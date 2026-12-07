// Physical counts and the variance report.
//
// - The first count at a location is the opening count: it writes
//   opening_balance movements and is excluded from variance.
// - Counts are blind: expected is computed at submit (counted_at), not shown
//   while counting.
// - A regular count writes count_adjustment movements for the variance, so the
//   ledger matches the shelf afterwards.
import { and, asc, desc, eq, isNull, lt, sql } from "drizzle-orm";
import {
  ingredients,
  inventoryCountLines,
  inventoryCounts,
  inventoryItems,
  supplierItems,
} from "@/db/schema";
import { Decimal, DomainError, toMoney, toQty, type Db, type OrgContext } from "./context";
import {
  ensureInventoryItems,
  movementTotals,
  onHandAsOf,
  recordMovements,
  type NewMovement,
} from "./ledger";
import { toBaseQty } from "./units";

/** Resume the location's open draft, or start one (opening if it's the first). */
export async function startCount(db: Db, ctx: OrgContext, locationId: string) {
  if (!ctx.userId) throw new DomainError("Counts must be started by a signed-in user");
  return db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(inventoryCounts)
      .where(
        and(
          eq(inventoryCounts.organizationId, ctx.organizationId),
          eq(inventoryCounts.locationId, locationId),
        ),
      );
    const draft = existing.find((c) => c.status === "draft");
    if (draft) return draft;

    const hasOpening = existing.some((c) => c.kind === "opening");
    const [count] = await tx
      .insert(inventoryCounts)
      .values({
        organizationId: ctx.organizationId,
        locationId,
        kind: hasOpening ? "regular" : "opening",
        countedBy: ctx.userId!,
      })
      .returning();
    return count;
  });
}

async function draftCount(db: Db, ctx: OrgContext, countId: string, lock = false) {
  const q = db
    .select()
    .from(inventoryCounts)
    .where(
      and(
        eq(inventoryCounts.organizationId, ctx.organizationId),
        eq(inventoryCounts.id, countId),
      ),
    );
  const [count] = lock ? await q.for("update") : await q;
  if (!count) throw new DomainError("Count not found");
  if (count.status !== "draft") throw new DomainError("This count was already submitted");
  return count;
}

/** Save (or overwrite) what was counted for one ingredient. */
export async function recordCountLine(
  db: Db,
  ctx: OrgContext,
  countId: string,
  ingredientId: string,
  enteredQty: Decimal.Value,
  enteredUnit: string,
) {
  await draftCount(db, ctx, countId);
  if (new Decimal(enteredQty).lt(0)) throw new DomainError("Counts can't be negative");
  const countedQty = await toBaseQty(db, ctx, ingredientId, enteredQty, enteredUnit);
  const values = {
    enteredQty: toQty(enteredQty),
    enteredUnit,
    countedQty: toQty(countedQty),
  };
  await db
    .insert(inventoryCountLines)
    .values({ organizationId: ctx.organizationId, inventoryCountId: countId, ingredientId, ...values })
    .onConflictDoUpdate({
      target: [inventoryCountLines.inventoryCountId, inventoryCountLines.ingredientId],
      set: values,
    });
}

/**
 * Submit a count. `drainPending` should process the location's pending webhook
 * events first, so expected on-hand includes every sale up to now.
 */
export async function submitCount(
  db: Db,
  ctx: OrgContext,
  countId: string,
  opts: { drainPending?: () => Promise<void>; at?: Date } = {},
) {
  await opts.drainPending?.();

  return db.transaction(async (tx) => {
    const count = await draftCount(tx, ctx, countId, true);
    const countedAt = opts.at ?? new Date();
    const lines = await tx
      .select()
      .from(inventoryCountLines)
      .where(
        and(
          eq(inventoryCountLines.organizationId, ctx.organizationId),
          eq(inventoryCountLines.inventoryCountId, countId),
        ),
      );
    if (lines.length === 0) throw new DomainError("Count at least one item before submitting");

    const ids = lines.map((l) => l.ingredientId);
    await ensureInventoryItems(tx, ctx, count.locationId, ids);
    if (count.kind === "opening") await seedAvgCosts(tx, ctx, count.locationId);

    const items = await tx
      .select({ ingredientId: inventoryItems.ingredientId, avgCost: inventoryItems.avgCost })
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.organizationId, ctx.organizationId),
          eq(inventoryItems.locationId, count.locationId),
        ),
      );
    const avgCost = new Map(items.map((i) => [i.ingredientId, i.avgCost]));
    const expected = await onHandAsOf(tx, ctx, count.locationId, countedAt, ids);

    const movements: NewMovement[] = [];
    for (const line of lines) {
      const exp = expected.get(line.ingredientId) ?? new Decimal(0);
      const delta = new Decimal(line.countedQty).minus(exp);
      const cost = avgCost.get(line.ingredientId) ?? "0";

      if (count.kind === "opening") {
        await tx
          .update(inventoryCountLines)
          .set({ unitCost: cost })
          .where(eq(inventoryCountLines.id, line.id));
      } else {
        await tx
          .update(inventoryCountLines)
          .set({
            expectedQty: toQty(exp),
            varianceQty: toQty(delta),
            unitCost: cost,
            varianceCost: toMoney(delta.times(cost)),
          })
          .where(eq(inventoryCountLines.id, line.id));
      }

      movements.push({
        locationId: count.locationId,
        ingredientId: line.ingredientId,
        qtyDelta: delta,
        movementType: count.kind === "opening" ? "opening_balance" : "count_adjustment",
        source: { inventoryCountLineId: line.id },
        unitCost: cost,
        occurredAt: countedAt,
      });
    }
    await recordMovements(tx, ctx, movements);

    const [submitted] = await tx
      .update(inventoryCounts)
      .set({ status: "submitted", countedAt })
      .where(eq(inventoryCounts.id, countId))
      .returning();
    return submitted;
  });
}

/** Opening count: start avg_cost at the preferred supplier's price per base unit. */
async function seedAvgCosts(db: Db, ctx: OrgContext, locationId: string) {
  const preferred = await db
    .select({
      ingredientId: supplierItems.ingredientId,
      packPrice: supplierItems.packPrice,
      packQtyBase: supplierItems.packQtyBase,
    })
    .from(supplierItems)
    .where(
      and(
        eq(supplierItems.organizationId, ctx.organizationId),
        eq(supplierItems.isPreferred, true),
      ),
    );
  for (const p of preferred) {
    await db
      .update(inventoryItems)
      .set({ avgCost: toQty(new Decimal(p.packPrice).div(p.packQtyBase)) })
      .where(
        and(
          eq(inventoryItems.organizationId, ctx.organizationId),
          eq(inventoryItems.locationId, locationId),
          eq(inventoryItems.ingredientId, p.ingredientId),
          eq(inventoryItems.avgCost, "0"),
        ),
      );
  }
}

/**
 * Variance for a submitted regular count, with how each ingredient got from
 * the previous count to expected: start + deliveries - sales - waste (+ voids).
 * Sorted by dollar impact.
 */
export async function varianceReport(db: Db, ctx: OrgContext, countId: string) {
  const [count] = await db
    .select()
    .from(inventoryCounts)
    .where(
      and(eq(inventoryCounts.organizationId, ctx.organizationId), eq(inventoryCounts.id, countId)),
    );
  if (!count || count.status !== "submitted") throw new DomainError("Count not submitted");
  if (count.kind === "opening") throw new DomainError("Opening counts have no variance");

  const [previous] = await db
    .select({ countedAt: inventoryCounts.countedAt })
    .from(inventoryCounts)
    .where(
      and(
        eq(inventoryCounts.organizationId, ctx.organizationId),
        eq(inventoryCounts.locationId, count.locationId),
        eq(inventoryCounts.status, "submitted"),
        lt(inventoryCounts.countedAt, count.countedAt!),
      ),
    )
    .orderBy(desc(inventoryCounts.countedAt))
    .limit(1);
  const from = previous?.countedAt ?? null;

  const lines = await db
    .select({
      ingredientId: inventoryCountLines.ingredientId,
      name: ingredients.name,
      baseUnit: ingredients.baseUnit,
      countedQty: inventoryCountLines.countedQty,
      expectedQty: inventoryCountLines.expectedQty,
      varianceQty: inventoryCountLines.varianceQty,
      unitCost: inventoryCountLines.unitCost,
      varianceCost: inventoryCountLines.varianceCost,
    })
    .from(inventoryCountLines)
    .innerJoin(
      ingredients,
      and(
        eq(ingredients.organizationId, inventoryCountLines.organizationId),
        eq(ingredients.id, inventoryCountLines.ingredientId),
      ),
    )
    .where(
      and(
        eq(inventoryCountLines.organizationId, ctx.organizationId),
        eq(inventoryCountLines.inventoryCountId, countId),
      ),
    );

  const start = from
    ? await onHandAsOf(db, ctx, count.locationId, from)
    : new Map<string, Decimal>();
  const totals = await movementTotals(db, ctx, count.locationId, from, count.countedAt!);
  const byType = (ingredientId: string, type: string) =>
    new Decimal(
      totals.find((t) => t.ingredientId === ingredientId && t.movementType === type)?.qty ?? 0,
    );

  const rows = lines.map((l) => {
    const sales = byType(l.ingredientId, "sale").neg();
    const waste = byType(l.ingredientId, "waste").neg();
    const usage = sales.plus(waste);
    const variance = new Decimal(l.varianceQty ?? 0);
    return {
      ...l,
      startQty: toQty(start.get(l.ingredientId) ?? 0),
      deliveries: toQty(byType(l.ingredientId, "delivery")),
      sales: toQty(sales),
      waste: toQty(waste),
      voids: toQty(byType(l.ingredientId, "void")),
      /** Variance as a share of recorded usage, e.g. -0.08 = 8% unexplained loss. */
      varianceRate: usage.isZero() ? null : variance.div(usage).toDecimalPlaces(4).toNumber(),
    };
  });
  rows.sort((a, b) =>
    new Decimal(a.varianceCost ?? 0).abs().cmp(new Decimal(b.varianceCost ?? 0).abs()) * -1,
  );

  const totalCost = rows.reduce((s, r) => s.plus(r.varianceCost ?? 0), new Decimal(0));
  const shrinkCost = rows.reduce(
    (s, r) => (new Decimal(r.varianceCost ?? 0).isNeg() ? s.plus(r.varianceCost!) : s),
    new Decimal(0),
  );
  return {
    count: { id: count.id, locationId: count.locationId, countedAt: count.countedAt!, periodStart: from },
    totals: { varianceCost: toMoney(totalCost), shrinkCost: toMoney(shrinkCost) },
    rows,
  };
}

/** Counts at a location, newest first, with total variance $. */
export async function listCounts(db: Db, ctx: OrgContext, locationId: string) {
  return db
    .select({
      id: inventoryCounts.id,
      kind: inventoryCounts.kind,
      status: inventoryCounts.status,
      startedAt: inventoryCounts.startedAt,
      countedAt: inventoryCounts.countedAt,
      lines: sql<number>`(select count(*)::int from inventory_count_lines l where l.inventory_count_id = ${inventoryCounts.id})`,
      varianceCost: sql<string | null>`(select sum(l.variance_cost) from inventory_count_lines l where l.inventory_count_id = ${inventoryCounts.id})`,
    })
    .from(inventoryCounts)
    .where(and(eq(inventoryCounts.organizationId, ctx.organizationId), eq(inventoryCounts.locationId, locationId)))
    .orderBy(desc(inventoryCounts.startedAt));
}

/**
 * A count sheet: every stocked (non-prepped) ingredient at the location with
 * what's been entered so far. Deliberately no expected quantities (blind).
 */
export async function countSheet(db: Db, ctx: OrgContext, countId: string) {
  const [count] = await db
    .select()
    .from(inventoryCounts)
    .where(and(eq(inventoryCounts.organizationId, ctx.organizationId), eq(inventoryCounts.id, countId)));
  if (!count) return null;
  const rows = await db
    .select({
      ingredientId: ingredients.id,
      name: ingredients.name,
      category: ingredients.category,
      countUnit: inventoryItems.countUnit,
      enteredQty: inventoryCountLines.enteredQty,
      enteredUnit: inventoryCountLines.enteredUnit,
    })
    .from(inventoryItems)
    .innerJoin(ingredients, eq(ingredients.id, inventoryItems.ingredientId))
    .leftJoin(
      inventoryCountLines,
      and(
        eq(inventoryCountLines.inventoryCountId, countId),
        eq(inventoryCountLines.ingredientId, inventoryItems.ingredientId),
      ),
    )
    .where(
      and(
        eq(inventoryItems.organizationId, ctx.organizationId),
        eq(inventoryItems.locationId, count.locationId),
        eq(ingredients.isPrepped, false),
        isNull(ingredients.archivedAt),
      ),
    )
    .orderBy(asc(ingredients.category), asc(ingredients.name));
  return { count, rows };
}
