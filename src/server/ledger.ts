// The only code that writes stock_movements.
//
// Principle 1: the ledger is append-only and on_hand is a cache. The cache is
// updated in the same transaction, atomically, and only for rows the insert
// actually created (INSERT ... ON CONFLICT DO NOTHING RETURNING).
import { and, eq, inArray, lte, max, sql, sum } from "drizzle-orm";
import {
  inventoryCounts,
  inventoryItems,
  stockMovements,
} from "@/db/schema";
import {
  Decimal,
  DomainError,
  execRows,
  toQty,
  type Db,
  type OrgContext,
} from "./context";

type Source =
  | { posOrderLineId: string }
  | { wasteLogId: string }
  | { inventoryCountLineId: string }
  | { receiptLineId: string };

export type NewMovement = {
  locationId: string;
  ingredientId: string;
  qtyDelta: Decimal.Value;
  movementType: "sale" | "waste" | "opening_balance" | "count_adjustment" | "delivery";
  source: Source;
  /** Per base unit. Defaults to the item's current avg_cost. */
  unitCost?: Decimal.Value;
  occurredAt: Date;
  notes?: string;
};

/**
 * Make sure an inventory_items row exists for each (location, ingredient), so
 * every movement has a cache row (stock_movements has an FK to it). New rows
 * count in the ingredient's base unit until a manager changes it.
 */
export async function ensureInventoryItems(
  db: Db,
  ctx: OrgContext,
  locationId: string,
  ingredientIds: string[],
) {
  if (ingredientIds.length === 0) return;
  const ids = sql.join(
    ingredientIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  await db.execute(sql`
    insert into inventory_items (organization_id, location_id, ingredient_id, count_unit)
    select i.organization_id, ${locationId}::uuid, i.id, i.base_unit
    from ingredients i
    where i.organization_id = ${ctx.organizationId}::uuid and i.id in (${ids})
    on conflict do nothing`);
}

/**
 * Insert movements and update the on_hand cache for the rows actually inserted.
 * Retries are safe: a movement whose source was already applied is skipped by
 * its unique index. Returns the inserted rows.
 *
 * Call inside a transaction (it opens one if you don't).
 */
export async function recordMovements(
  db: Db,
  ctx: OrgContext,
  movements: NewMovement[],
) {
  const rows = movements.filter((m) => !new Decimal(m.qtyDelta).isZero());
  if (rows.length === 0) return [];

  return db.transaction(async (tx) => {
    // Cache rows first (FK target), grouped by location.
    const byLocation = new Map<string, Set<string>>();
    for (const m of rows) {
      const set = byLocation.get(m.locationId) ?? new Set();
      set.add(m.ingredientId);
      byLocation.set(m.locationId, set);
    }
    const costs = new Map<string, string>();
    for (const [locationId, ids] of byLocation) {
      await ensureInventoryItems(tx, ctx, locationId, [...ids]);
      const items = await tx
        .select({
          ingredientId: inventoryItems.ingredientId,
          avgCost: inventoryItems.avgCost,
        })
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.organizationId, ctx.organizationId),
            eq(inventoryItems.locationId, locationId),
            inArray(inventoryItems.ingredientId, [...ids]),
          ),
        );
      for (const i of items) costs.set(`${locationId}:${i.ingredientId}`, i.avgCost);
    }

    const inserted = await tx
      .insert(stockMovements)
      .values(
        rows.map((m) => ({
          organizationId: ctx.organizationId,
          locationId: m.locationId,
          ingredientId: m.ingredientId,
          qtyDelta: toQty(m.qtyDelta),
          movementType: m.movementType,
          ...m.source,
          unitCost: toQty(
            m.unitCost ?? costs.get(`${m.locationId}:${m.ingredientId}`) ?? 0,
          ),
          occurredAt: m.occurredAt,
          createdBy: ctx.userId,
          notes: m.notes,
        })),
      )
      .onConflictDoNothing()
      .returning();

    await applyToCache(tx, ctx, inserted);
    return inserted;
  });
}

/** on_hand = on_hand + delta, summed per item, for inserted rows only. */
async function applyToCache(
  tx: Db,
  ctx: OrgContext,
  inserted: { locationId: string; ingredientId: string; qtyDelta: string }[],
) {
  const deltas = new Map<string, Decimal>();
  for (const r of inserted) {
    const key = `${r.locationId}:${r.ingredientId}`;
    deltas.set(key, (deltas.get(key) ?? new Decimal(0)).plus(r.qtyDelta));
  }
  for (const [key, delta] of deltas) {
    const [locationId, ingredientId] = key.split(":");
    await tx
      .update(inventoryItems)
      .set({ onHand: sql`${inventoryItems.onHand} + ${toQty(delta)}` })
      .where(
        and(
          eq(inventoryItems.organizationId, ctx.organizationId),
          eq(inventoryItems.locationId, locationId),
          eq(inventoryItems.ingredientId, ingredientId),
        ),
      );
  }
}

/** counted_at of the location's last submitted count, or null. */
export async function lastCountAt(db: Db, ctx: OrgContext, locationId: string) {
  const [row] = await db
    .select({ at: max(inventoryCounts.countedAt) })
    .from(inventoryCounts)
    .where(
      and(
        eq(inventoryCounts.organizationId, ctx.organizationId),
        eq(inventoryCounts.locationId, locationId),
        eq(inventoryCounts.status, "submitted"),
      ),
    );
  return row?.at ?? null;
}

/**
 * Reverse a movement with a `void` row (same occurred_at, opposite qty).
 * Movements on or before the location's last submitted count are locked: that
 * count already reconciled them, so voiding would double-correct.
 */
export async function voidMovement(
  db: Db,
  ctx: OrgContext,
  movementId: string,
  notes?: string,
) {
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.organizationId, ctx.organizationId),
          eq(stockMovements.id, movementId),
        ),
      );
    if (!target) throw new DomainError("Movement not found");

    const lockedUntil = await lastCountAt(tx, ctx, target.locationId);
    if (lockedUntil && target.occurredAt <= lockedUntil) {
      throw new DomainError(
        "This movement is before the last submitted count and can't be voided",
      );
    }

    const inserted = await tx
      .insert(stockMovements)
      .values({
        organizationId: ctx.organizationId,
        locationId: target.locationId,
        ingredientId: target.ingredientId,
        qtyDelta: toQty(new Decimal(target.qtyDelta).neg()),
        movementType: "void",
        voidsMovementId: target.id,
        unitCost: target.unitCost,
        occurredAt: target.occurredAt,
        createdBy: ctx.userId,
        notes,
      })
      .onConflictDoNothing()
      .returning();

    await applyToCache(tx, ctx, inserted);
    return inserted[0] ?? null;
  });
}

/** Ledger on-hand per ingredient as of a time: SUM(qty_delta) up to `at`. */
export async function onHandAsOf(
  db: Db,
  ctx: OrgContext,
  locationId: string,
  at: Date,
  ingredientIds?: string[],
) {
  const rows = await db
    .select({
      ingredientId: stockMovements.ingredientId,
      qty: sum(stockMovements.qtyDelta),
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.organizationId, ctx.organizationId),
        eq(stockMovements.locationId, locationId),
        lte(stockMovements.occurredAt, at),
        ingredientIds ? inArray(stockMovements.ingredientId, ingredientIds) : undefined,
      ),
    )
    .groupBy(stockMovements.ingredientId);
  return new Map(rows.map((r) => [r.ingredientId, new Decimal(r.qty ?? 0)]));
}

/** Net qty per (ingredient, movement type) in (from, to]. */
export async function movementTotals(
  db: Db,
  ctx: OrgContext,
  locationId: string,
  from: Date | null,
  to: Date,
) {
  return db
    .select({
      ingredientId: stockMovements.ingredientId,
      movementType: stockMovements.movementType,
      qty: sum(stockMovements.qtyDelta),
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.organizationId, ctx.organizationId),
        eq(stockMovements.locationId, locationId),
        from ? sql`${stockMovements.occurredAt} > ${from}` : undefined,
        lte(stockMovements.occurredAt, to),
      ),
    )
    .groupBy(stockMovements.ingredientId, stockMovements.movementType);
}

/** Compare the on_hand cache to the ledger. Returns items that drifted. */
export async function reconcileCache(db: Db, ctx: OrgContext) {
  const rows = await execRows<{
    location_id: string;
    ingredient_id: string;
    cached: string;
    ledger: string;
  }>(db, sql`
    select i.location_id, i.ingredient_id, i.on_hand as cached,
           coalesce(sum(m.qty_delta), 0) as ledger
    from inventory_items i
    left join stock_movements m
      on m.organization_id = i.organization_id
     and m.location_id = i.location_id
     and m.ingredient_id = i.ingredient_id
    where i.organization_id = ${ctx.organizationId}::uuid
    group by i.id
    having i.on_hand <> coalesce(sum(m.qty_delta), 0)`);
  return rows.map((r) => ({
    locationId: r.location_id,
    ingredientId: r.ingredient_id,
    cached: r.cached,
    ledger: r.ledger,
  }));
}
