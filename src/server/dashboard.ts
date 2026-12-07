// Read models for the inventory dashboard.
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { ingredients, inventoryItems, posOrders, unmappedPosItems } from "@/db/schema";
import { Decimal, toMoney, type Db, type OrgContext } from "./context";
import { lastCountAt } from "./ledger";
import { onOrder } from "./purchasing";

export async function inventorySummary(db: Db, ctx: OrgContext, locationId: string) {
  const items = await db
    .select({
      ingredientId: inventoryItems.ingredientId,
      name: ingredients.name,
      category: ingredients.category,
      baseUnit: ingredients.baseUnit,
      countUnit: inventoryItems.countUnit,
      onHand: inventoryItems.onHand,
      parLevel: inventoryItems.parLevel,
      reorderPoint: inventoryItems.reorderPoint,
      avgCost: inventoryItems.avgCost,
    })
    .from(inventoryItems)
    .innerJoin(
      ingredients,
      and(
        eq(ingredients.organizationId, inventoryItems.organizationId),
        eq(ingredients.id, inventoryItems.ingredientId),
      ),
    )
    .where(
      and(
        eq(inventoryItems.organizationId, ctx.organizationId),
        eq(inventoryItems.locationId, locationId),
        isNull(ingredients.archivedAt),
      ),
    )
    .orderBy(asc(ingredients.name));

  const coming = await onOrder(db, ctx, locationId);
  const rows = items.map((i) => {
    const onHand = new Decimal(i.onHand);
    return {
      ...i,
      onOrder: (coming.get(i.ingredientId) ?? new Decimal(0)).toFixed(6),
      value: toMoney(Decimal.max(0, onHand).times(i.avgCost)),
      isLow: new Decimal(i.reorderPoint).gt(0) && onHand.lte(i.reorderPoint),
      isNegative: onHand.isNeg(),
    };
  });

  const unmapped = await db
    .select()
    .from(unmappedPosItems)
    .where(
      and(
        eq(unmappedPosItems.organizationId, ctx.organizationId),
        eq(unmappedPosItems.locationId, locationId),
        isNull(unmappedPosItems.resolvedAt),
      ),
    )
    .orderBy(desc(unmappedPosItems.timesSold));

  const editedOrders = await db
    .select({ id: posOrders.id, squareOrderId: posOrders.squareOrderId, closedAt: posOrders.closedAt })
    .from(posOrders)
    .where(
      and(
        eq(posOrders.organizationId, ctx.organizationId),
        eq(posOrders.locationId, locationId),
        eq(posOrders.editedAfterCompletion, true),
      ),
    );

  return {
    items: rows,
    totals: {
      value: toMoney(rows.reduce((s, r) => s.plus(r.value), new Decimal(0))),
      lowCount: rows.filter((r) => r.isLow).length,
    },
    unmapped,
    editedOrders,
    lastCountAt: await lastCountAt(db, ctx, locationId),
  };
}
