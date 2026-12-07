// Sales: raw POS orders -> sale movements. The webhook worker and the sales
// simulator both call processOrder, so the demo exercises the real path.
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import {
  menuItemVariations,
  modifiers,
  posOrderLineModifiers,
  posOrderLines,
  posOrders,
  stockMovements,
  unmappedPosItems,
} from "@/db/schema";
import type { Db, OrgContext } from "./context";
import { lastCountAt, recordMovements, type NewMovement } from "./ledger";
import { loadRecipeBook, type RecipeBook } from "./recipes";

type LineRow = {
  id: string;
  squareVariationId: string | null;
  menuItemVariationId: string | null;
  name: string;
  quantity: string;
};
type ModRow = {
  posOrderLineId: string;
  squareModifierId: string | null;
  modifierId: string | null;
  name: string;
  quantity: string;
};
type Unmapped = { kind: "variation" | "modifier"; squareObjectId: string; name: string; count: number };

/** Square ids -> our ids, so lines stored before a catalog import still map. */
async function loadCatalogIds(db: Db, ctx: OrgContext) {
  const vars = await db
    .select({ id: menuItemVariations.id, squareId: menuItemVariations.squareVariationId })
    .from(menuItemVariations)
    .where(eq(menuItemVariations.organizationId, ctx.organizationId));
  const mods = await db
    .select({ id: modifiers.id, squareId: modifiers.squareModifierId })
    .from(modifiers)
    .where(eq(modifiers.organizationId, ctx.organizationId));
  return {
    variation: new Map(vars.filter((v) => v.squareId).map((v) => [v.squareId!, v.id])),
    modifier: new Map(mods.filter((m) => m.squareId).map((m) => [m.squareId!, m.id])),
    modifierSquareId: new Map(mods.map((m) => [m.id, m.squareId])),
  };
}
type CatalogIds = Awaited<ReturnType<typeof loadCatalogIds>>;

/**
 * Expand one order line into sale movements and any unmapped items.
 * Usage from the base recipe and modifiers is summed per ingredient first, so
 * it fits the (pos_order_line_id, ingredient_id) unique index.
 */
function expandLine(
  book: RecipeBook,
  catalog: CatalogIds,
  line: LineRow,
  mods: ModRow[],
  locationId: string,
  closedAt: Date,
) {
  const movements: NewMovement[] = [];
  const unmapped: Unmapped[] = [];
  const count = Math.max(1, Math.ceil(Number(line.quantity)));

  const variationId =
    line.menuItemVariationId ??
    (line.squareVariationId ? catalog.variation.get(line.squareVariationId) : undefined);
  const variationKey = line.squareVariationId ?? variationId ?? `name:${line.name}`;

  if (!variationId) {
    unmapped.push({ kind: "variation", squareObjectId: variationKey, name: line.name, count });
    return { movements, unmapped };
  }

  const known: { modifierId: string; quantity: string }[] = [];
  for (const m of mods) {
    const modifierId =
      m.modifierId ?? (m.squareModifierId ? catalog.modifier.get(m.squareModifierId) : undefined);
    if (modifierId) known.push({ modifierId, quantity: m.quantity });
    else
      unmapped.push({
        kind: "modifier",
        squareObjectId: m.squareModifierId ?? `name:${m.name}`,
        name: m.name,
        count,
      });
  }

  const result = book.expand({
    menuItemVariationId: variationId,
    quantity: line.quantity,
    modifiers: known,
    at: closedAt,
  });

  if (!result.mapped) {
    unmapped.push({ kind: "variation", squareObjectId: variationKey, name: line.name, count });
  }
  for (const id of result.unmappedModifierIds) {
    const m = mods.find(
      (x) => (x.modifierId ?? catalog.modifier.get(x.squareModifierId ?? "")) === id,
    );
    unmapped.push({
      kind: "modifier",
      squareObjectId: catalog.modifierSquareId.get(id) ?? id,
      name: m?.name ?? "Modifier",
      count,
    });
  }

  for (const [ingredientId, qty] of result.usage) {
    movements.push({
      locationId,
      ingredientId,
      qtyDelta: qty.neg(),
      movementType: "sale",
      source: { posOrderLineId: line.id },
      occurredAt: closedAt,
    });
  }
  return { movements, unmapped };
}

async function upsertUnmapped(db: Db, ctx: OrgContext, locationId: string, items: Unmapped[]) {
  // Merge duplicates within the batch first (one INSERT can't touch a row twice).
  const merged = new Map<string, Unmapped>();
  for (const u of items) {
    const key = `${u.kind}:${u.squareObjectId}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, count: prev.count + u.count } : u);
  }
  if (merged.size === 0) return;
  await db
    .insert(unmappedPosItems)
    .values(
      [...merged.values()].map((u) => ({
        organizationId: ctx.organizationId,
        locationId,
        kind: u.kind,
        squareObjectId: u.squareObjectId,
        name: u.name,
        timesSold: u.count,
      })),
    )
    .onConflictDoUpdate({
      target: [unmappedPosItems.locationId, unmappedPosItems.kind, unmappedPosItems.squareObjectId],
      set: {
        timesSold: sql`${unmappedPosItems.timesSold} + excluded.times_sold`,
        name: sql`excluded.name`,
        // Sold again while still unmapped: show it again.
        resolvedAt: null,
      },
    });
}

async function loadLines(db: Db, ctx: OrgContext, lineFilter: ReturnType<typeof and>) {
  const lines: LineRow[] = await db
    .select({
      id: posOrderLines.id,
      squareVariationId: posOrderLines.squareVariationId,
      menuItemVariationId: posOrderLines.menuItemVariationId,
      name: posOrderLines.name,
      quantity: posOrderLines.quantity,
    })
    .from(posOrderLines)
    .where(and(eq(posOrderLines.organizationId, ctx.organizationId), lineFilter));
  const mods: ModRow[] =
    lines.length === 0
      ? []
      : await db
          .select({
            posOrderLineId: posOrderLineModifiers.posOrderLineId,
            squareModifierId: posOrderLineModifiers.squareModifierId,
            modifierId: posOrderLineModifiers.modifierId,
            name: posOrderLineModifiers.name,
            quantity: posOrderLineModifiers.quantity,
          })
          .from(posOrderLineModifiers)
          .where(
            and(
              eq(posOrderLineModifiers.organizationId, ctx.organizationId),
              inArray(
                posOrderLineModifiers.posOrderLineId,
                lines.map((l) => l.id),
              ),
            ),
          );
  return { lines, mods };
}

/**
 * Apply a completed order to inventory, once. Returns null if the order isn't
 * completed or was already applied. Pass a preloaded RecipeBook when
 * processing many orders.
 */
export async function processOrder(
  db: Db,
  ctx: OrgContext,
  posOrderId: string,
  preloaded?: { book: RecipeBook; catalog: CatalogIds },
) {
  return db.transaction(async (tx) => {
    // Claim the order. A retry or a concurrent worker gets nothing back.
    const [order] = await tx
      .update(posOrders)
      .set({ inventoryAppliedAt: new Date() })
      .where(
        and(
          eq(posOrders.organizationId, ctx.organizationId),
          eq(posOrders.id, posOrderId),
          eq(posOrders.state, "COMPLETED"),
          sql`${posOrders.closedAt} is not null`,
          isNull(posOrders.inventoryAppliedAt),
        ),
      )
      .returning({ locationId: posOrders.locationId, closedAt: posOrders.closedAt });
    if (!order) return null;

    const book = preloaded?.book ?? (await loadRecipeBook(tx, ctx));
    const catalog = preloaded?.catalog ?? (await loadCatalogIds(tx, ctx));
    const { lines, mods } = await loadLines(tx, ctx, eq(posOrderLines.posOrderId, posOrderId));

    const movements: NewMovement[] = [];
    const unmapped: Unmapped[] = [];
    for (const line of lines) {
      const r = expandLine(
        book,
        catalog,
        line,
        mods.filter((m) => m.posOrderLineId === line.id),
        order.locationId,
        order.closedAt!,
      );
      movements.push(...r.movements);
      unmapped.push(...r.unmapped);
    }

    const inserted = await recordMovements(tx, ctx, movements);
    await upsertUnmapped(tx, ctx, order.locationId, unmapped);
    return { movements: inserted.length, unmapped: unmapped.length };
  });
}

/** Load the recipe book and catalog once, for processing many orders. */
export async function preloadForOrders(db: Db, ctx: OrgContext) {
  return { book: await loadRecipeBook(db, ctx), catalog: await loadCatalogIds(db, ctx) };
}

/**
 * After an unmapped variation gets a recipe: write sale movements for its
 * lines that have none yet, and mark it resolved.
 *
 * Only sales after the location's last submitted count are backfilled, so
 * submitted variance reports never change. (Modifiers are resolved without a
 * backfill: their lines already have sale movements for the base recipe.)
 */
export async function backfillUnmapped(db: Db, ctx: OrgContext, unmappedId: string) {
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(unmappedPosItems)
      .where(
        and(
          eq(unmappedPosItems.organizationId, ctx.organizationId),
          eq(unmappedPosItems.id, unmappedId),
        ),
      )
      .for("update");
    if (!item) return null;

    let backfilled = 0;
    if (item.kind === "variation") {
      const since = await lastCountAt(tx, ctx, item.locationId);
      const { book, catalog } = await preloadForOrders(tx, ctx);
      const variationId = catalog.variation.get(item.squareObjectId) ?? item.squareObjectId;

      const orders = await tx
        .select({ id: posOrders.id, closedAt: posOrders.closedAt })
        .from(posOrders)
        .where(
          and(
            eq(posOrders.organizationId, ctx.organizationId),
            eq(posOrders.locationId, item.locationId),
            eq(posOrders.state, "COMPLETED"),
            since ? gt(posOrders.closedAt, since) : undefined,
          ),
        );
      const closedAt = new Map(orders.map((o) => [o.id, o.closedAt!]));

      const candidates = await tx
        .select({ id: posOrderLines.id, posOrderId: posOrderLines.posOrderId })
        .from(posOrderLines)
        .where(
          and(
            eq(posOrderLines.organizationId, ctx.organizationId),
            sql`(${posOrderLines.squareVariationId} = ${item.squareObjectId}
                 or ${posOrderLines.menuItemVariationId}::text = ${variationId})`,
            sql`not exists (select 1 from ${stockMovements} m where m.pos_order_line_id = ${posOrderLines.id})`,
          ),
        );
      const lineIds = candidates.filter((c) => closedAt.has(c.posOrderId)).map((c) => c.id);
      if (lineIds.length > 0) {
        const { lines, mods } = await loadLines(tx, ctx, inArray(posOrderLines.id, lineIds));
        const movements: NewMovement[] = [];
        for (const line of lines) {
          const order = candidates.find((c) => c.id === line.id)!;
          const r = expandLine(
            book,
            catalog,
            line,
            mods.filter((m) => m.posOrderLineId === line.id),
            item.locationId,
            closedAt.get(order.posOrderId)!,
          );
          movements.push(...r.movements);
        }
        backfilled = (await recordMovements(tx, ctx, movements)).length;
      }
    }

    await tx
      .update(unmappedPosItems)
      .set({ resolvedAt: new Date() })
      .where(eq(unmappedPosItems.id, item.id));
    return { backfilled };
  });
}
