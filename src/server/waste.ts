// Waste logging: one ingredient, or a whole dish expanded through its recipe.
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  ingredients,
  menuItemVariations,
  menuItems,
  stockMovements,
  users,
  wasteLogs,
} from "@/db/schema";
import { Decimal, DomainError, toQty, type Db, type OrgContext } from "./context";
import { recordMovements, voidMovement, type NewMovement } from "./ledger";
import { loadRecipeBook } from "./recipes";
import { toBaseQty } from "./units";

export type WasteInput = {
  locationId: string;
  target: { ingredientId: string } | { menuItemVariationId: string };
  enteredQty: Decimal.Value;
  /** For a dish, always "each". */
  enteredUnit: string;
  reason: "dropped" | "expired" | "burnt" | "spoiled" | "overproduced" | "other";
  notes?: string;
  loggedAt?: Date;
};

export async function logWaste(db: Db, ctx: OrgContext, input: WasteInput) {
  if (!ctx.userId) throw new DomainError("Waste must be logged by a signed-in user");
  if (new Decimal(input.enteredQty).lte(0)) throw new DomainError("Quantity must be more than 0");
  const loggedAt = input.loggedAt ?? new Date();

  return db.transaction(async (tx) => {
    const [log] = await tx
      .insert(wasteLogs)
      .values({
        organizationId: ctx.organizationId,
        locationId: input.locationId,
        ...input.target,
        enteredQty: toQty(input.enteredQty),
        enteredUnit: input.enteredUnit,
        reason: input.reason,
        notes: input.notes,
        loggedBy: ctx.userId!,
        loggedAt,
      })
      .returning();

    let usage: Map<string, Decimal>;
    if ("ingredientId" in input.target) {
      const qty = await toBaseQty(tx, ctx, input.target.ingredientId, input.enteredQty, input.enteredUnit);
      usage = new Map([[input.target.ingredientId, qty]]);
    } else {
      if (input.enteredUnit !== "each") throw new DomainError("Dishes are wasted by the each");
      const book = await loadRecipeBook(tx, ctx);
      const result = book.expand({
        menuItemVariationId: input.target.menuItemVariationId,
        quantity: input.enteredQty,
        modifiers: [],
        at: loggedAt,
      });
      if (!result.mapped) throw new DomainError("Map this dish's recipe before logging it as waste");
      usage = result.usage;
    }

    const movements: NewMovement[] = [...usage].map(([ingredientId, qty]) => ({
      locationId: input.locationId,
      ingredientId,
      qtyDelta: qty.neg(),
      movementType: "waste",
      source: { wasteLogId: log.id },
      occurredAt: loggedAt,
    }));
    await recordMovements(tx, ctx, movements);
    return log;
  });
}

/** Void a waste entry: mark it voided and reverse each of its movements. */
export async function voidWaste(db: Db, ctx: OrgContext, wasteLogId: string) {
  return db.transaction(async (tx) => {
    const [log] = await tx
      .update(wasteLogs)
      .set({ voidedAt: new Date() })
      .where(
        and(
          eq(wasteLogs.organizationId, ctx.organizationId),
          eq(wasteLogs.id, wasteLogId),
          isNull(wasteLogs.voidedAt),
        ),
      )
      .returning();
    if (!log) throw new DomainError("Waste entry not found or already voided");

    const movements = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.organizationId, ctx.organizationId),
          eq(stockMovements.wasteLogId, wasteLogId),
        ),
      );
    for (const m of movements) await voidMovement(tx, ctx, m.id, "Waste entry voided");
    return log;
  });
}

/** Recent waste entries with their cost (from the movements' unit_cost). */
export async function recentWaste(db: Db, ctx: OrgContext, locationId: string, limit = 25) {
  return db
    .select({
      id: wasteLogs.id,
      ingredient: ingredients.name,
      dish: sql<string | null>`case when ${menuItems.name} is null then null else ${menuItems.name} || ' (' || ${menuItemVariations.name} || ')' end`,
      enteredQty: wasteLogs.enteredQty,
      enteredUnit: wasteLogs.enteredUnit,
      reason: wasteLogs.reason,
      notes: wasteLogs.notes,
      loggedAt: wasteLogs.loggedAt,
      voidedAt: wasteLogs.voidedAt,
      loggedBy: users.email,
      cost: sql<string>`coalesce((select -sum(m.qty_delta * m.unit_cost) from stock_movements m where m.waste_log_id = ${wasteLogs.id}), 0)`,
    })
    .from(wasteLogs)
    .leftJoin(ingredients, eq(ingredients.id, wasteLogs.ingredientId))
    .leftJoin(menuItemVariations, eq(menuItemVariations.id, wasteLogs.menuItemVariationId))
    .leftJoin(menuItems, eq(menuItems.id, menuItemVariations.menuItemId))
    .leftJoin(users, eq(users.id, wasteLogs.loggedBy))
    .where(and(eq(wasteLogs.organizationId, ctx.organizationId), eq(wasteLogs.locationId, locationId)))
    .orderBy(desc(wasteLogs.loggedAt))
    .limit(limit);
}
