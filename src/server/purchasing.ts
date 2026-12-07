// Purchasing: low stock -> draft POs (one per supplier) -> send -> receive.
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  ingredients,
  inventoryItems,
  purchaseOrderLines,
  purchaseOrders,
  receiptLines,
  receipts,
  supplierItems,
  suppliers,
} from "@/db/schema";
import { Decimal, DomainError, execRows, toQty, type Db, type OrgContext } from "./context";
import { ensureInventoryItems, recordMovements } from "./ledger";

const OPEN_PO_STATUSES = ["draft", "sent", "partially_received"] as const;

/**
 * Base units still coming per ingredient: ordered on open POs (drafts included,
 * so re-running the check doesn't order twice) minus what's been received.
 */
export async function onOrder(db: Db, ctx: OrgContext, locationId: string) {
  const rows = await execRows<{ ingredient_id: string; qty: string }>(db, sql`
    select pol.ingredient_id,
           sum(pol.qty_packs * si.pack_qty_base
               - coalesce((select sum(rl.qty_base) from receipt_lines rl
                           where rl.purchase_order_line_id = pol.id), 0)) as qty
    from purchase_order_lines pol
    join purchase_orders po on po.id = pol.purchase_order_id
    join supplier_items si on si.id = pol.supplier_item_id
    where po.organization_id = ${ctx.organizationId}::uuid
      and po.location_id = ${locationId}::uuid
      and po.status in ('draft', 'sent', 'partially_received')
    group by pol.ingredient_id`);
  return new Map(
    rows.map((r) => [r.ingredient_id, Decimal.max(0, new Decimal(r.qty))] as const),
  );
}

async function nextPoNumber(db: Db, ctx: OrgContext) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.organizationId, ctx.organizationId));
  return `PO-${String(Number(n) + 1).padStart(4, "0")}`;
}

/**
 * For every item at or below its reorder point (counting what's already on
 * order), add packs to the supplier's draft PO to bring it back to par.
 */
export async function runReorderCheck(db: Db, ctx: OrgContext, locationId: string) {
  return db.transaction(async (tx) => {
    const candidates = await tx
      .select({
        ingredientId: inventoryItems.ingredientId,
        onHand: inventoryItems.onHand,
        parLevel: inventoryItems.parLevel,
        reorderPoint: inventoryItems.reorderPoint,
        supplierId: supplierItems.supplierId,
        supplierItemId: supplierItems.id,
        packQtyBase: supplierItems.packQtyBase,
        packPrice: supplierItems.packPrice,
      })
      .from(inventoryItems)
      .innerJoin(
        supplierItems,
        and(
          eq(supplierItems.organizationId, inventoryItems.organizationId),
          eq(supplierItems.ingredientId, inventoryItems.ingredientId),
          eq(supplierItems.isPreferred, true),
          isNull(supplierItems.archivedAt),
        ),
      )
      .innerJoin(
        suppliers,
        and(eq(suppliers.id, supplierItems.supplierId), isNull(suppliers.archivedAt)),
      )
      .where(
        and(
          eq(inventoryItems.organizationId, ctx.organizationId),
          eq(inventoryItems.locationId, locationId),
          sql`${inventoryItems.parLevel} > 0`,
        ),
      );

    const coming = await onOrder(tx, ctx, locationId);
    const toOrder = candidates.flatMap((c) => {
      const available = new Decimal(c.onHand).plus(coming.get(c.ingredientId) ?? 0);
      if (available.gt(c.reorderPoint)) return [];
      const need = new Decimal(c.parLevel).minus(available);
      if (need.lte(0)) return [];
      return [{ ...c, packs: need.div(c.packQtyBase).ceil() }];
    });

    const drafts = new Map<string, string>();
    for (const line of toOrder) {
      let poId = drafts.get(line.supplierId);
      if (!poId) {
        await tx
          .insert(purchaseOrders)
          .values({
            organizationId: ctx.organizationId,
            locationId,
            supplierId: line.supplierId,
            poNumber: await nextPoNumber(tx, ctx),
          })
          .onConflictDoNothing();
        const [draft] = await tx
          .select({ id: purchaseOrders.id })
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.organizationId, ctx.organizationId),
              eq(purchaseOrders.locationId, locationId),
              eq(purchaseOrders.supplierId, line.supplierId),
              eq(purchaseOrders.status, "draft"),
            ),
          );
        poId = draft.id;
        drafts.set(line.supplierId, poId);
      }
      await tx
        .insert(purchaseOrderLines)
        .values({
          organizationId: ctx.organizationId,
          purchaseOrderId: poId,
          supplierItemId: line.supplierItemId,
          ingredientId: line.ingredientId,
          qtyPacks: toQty(line.packs),
          packPrice: line.packPrice,
        })
        .onConflictDoUpdate({
          target: [purchaseOrderLines.purchaseOrderId, purchaseOrderLines.supplierItemId],
          set: { qtyPacks: sql`${purchaseOrderLines.qtyPacks} + excluded.qty_packs` },
        });
    }
    return { linesAdded: toOrder.length, purchaseOrderIds: [...drafts.values()] };
  });
}

/** Mark a draft PO as sent (emailing it is a stretch goal). */
export async function sendPurchaseOrder(
  db: Db,
  ctx: OrgContext,
  purchaseOrderId: string,
  at: Date = new Date(),
) {
  const [po] = await db
    .update(purchaseOrders)
    .set({
      status: "sent",
      sentAt: at,
      expectedOn: sql`(${at.toISOString()}::timestamptz::date + (select s.lead_time_days from suppliers s where s.id = purchase_orders.supplier_id))`,
    })
    .where(
      and(
        eq(purchaseOrders.organizationId, ctx.organizationId),
        eq(purchaseOrders.id, purchaseOrderId),
        eq(purchaseOrders.status, "draft"),
        sql`exists (select 1 from purchase_order_lines l where l.purchase_order_id = purchase_orders.id)`,
      ),
    )
    .returning();
  if (!po) throw new DomainError("Only a draft PO with at least one line can be sent");
  return po;
}

export type ReceiptInput = {
  locationId: string;
  supplierId: string;
  purchaseOrderId?: string;
  /** Generated when the receive form opens; a double submit is a no-op. */
  idempotencyKey: string;
  receivedAt?: Date;
  lines: {
    ingredientId: string;
    purchaseOrderLineId?: string;
    qtyPacks: Decimal.Value;
    /** Base units received. */
    qtyBase: Decimal.Value;
    /** What the line cost in total, per the invoice. */
    lineTotal: Decimal.Value;
  }[];
};

/**
 * Receive a delivery: delivery movements at the receipt's cost, and weighted
 * average cost updated per item. If on-hand was <= 0, avg_cost resets to the
 * delivery's unit cost.
 */
export async function receiveDelivery(db: Db, ctx: OrgContext, input: ReceiptInput) {
  if (!ctx.userId) throw new DomainError("Deliveries must be received by a signed-in user");
  if (input.lines.length === 0) throw new DomainError("A receipt needs at least one line");
  const receivedAt = input.receivedAt ?? new Date();

  return db.transaction(async (tx) => {
    const [receipt] = await tx
      .insert(receipts)
      .values({
        organizationId: ctx.organizationId,
        locationId: input.locationId,
        supplierId: input.supplierId,
        purchaseOrderId: input.purchaseOrderId,
        idempotencyKey: input.idempotencyKey,
        receivedAt,
        receivedBy: ctx.userId!,
      })
      .onConflictDoNothing()
      .returning();
    if (!receipt) {
      const [existing] = await tx
        .select()
        .from(receipts)
        .where(
          and(
            eq(receipts.organizationId, ctx.organizationId),
            eq(receipts.idempotencyKey, input.idempotencyKey),
          ),
        );
      return { receipt: existing, duplicate: true };
    }

    await ensureInventoryItems(tx, ctx, input.locationId, input.lines.map((l) => l.ingredientId));

    for (const l of input.lines) {
      const qtyBase = new Decimal(l.qtyBase);
      if (qtyBase.lte(0)) throw new DomainError("Received quantity must be more than 0");
      const unitCost = new Decimal(l.lineTotal).div(qtyBase);

      const [line] = await tx
        .insert(receiptLines)
        .values({
          organizationId: ctx.organizationId,
          receiptId: receipt.id,
          purchaseOrderLineId: l.purchaseOrderLineId,
          ingredientId: l.ingredientId,
          qtyPacks: toQty(l.qtyPacks),
          qtyBase: toQty(qtyBase),
          unitCost: toQty(unitCost),
        })
        .returning({ id: receiptLines.id });

      // Lock the item, then update avg_cost from on-hand *before* this delivery.
      const itemFilter = and(
        eq(inventoryItems.organizationId, ctx.organizationId),
        eq(inventoryItems.locationId, input.locationId),
        eq(inventoryItems.ingredientId, l.ingredientId),
      );
      const [item] = await tx.select().from(inventoryItems).where(itemFilter).for("update");
      const onHand = new Decimal(item.onHand);
      const avgCost = onHand.lte(0)
        ? unitCost
        : onHand.times(item.avgCost).plus(qtyBase.times(unitCost)).div(onHand.plus(qtyBase));
      await tx.update(inventoryItems).set({ avgCost: toQty(avgCost) }).where(itemFilter);

      await recordMovements(tx, ctx, [
        {
          locationId: input.locationId,
          ingredientId: l.ingredientId,
          qtyDelta: qtyBase,
          movementType: "delivery",
          source: { receiptLineId: line.id },
          unitCost,
          occurredAt: receivedAt,
        },
      ]);
    }

    if (input.purchaseOrderId) await updatePoStatus(tx, ctx, input.purchaseOrderId);
    return { receipt, duplicate: false };
  });
}

/** received when every line is fully received, else partially_received. */
async function updatePoStatus(db: Db, ctx: OrgContext, purchaseOrderId: string) {
  const rows = await execRows<{ ordered: string; received: string }>(db, sql`
    select pol.qty_packs * si.pack_qty_base as ordered,
           coalesce((select sum(rl.qty_base) from receipt_lines rl
                     where rl.purchase_order_line_id = pol.id), 0) as received
    from purchase_order_lines pol
    join supplier_items si on si.id = pol.supplier_item_id
    where pol.organization_id = ${ctx.organizationId}::uuid
      and pol.purchase_order_id = ${purchaseOrderId}::uuid`);
  const done = rows.every((r) => new Decimal(r.received).gte(r.ordered));
  await db
    .update(purchaseOrders)
    .set({ status: done ? "received" : "partially_received" })
    .where(
      and(
        eq(purchaseOrders.organizationId, ctx.organizationId),
        eq(purchaseOrders.id, purchaseOrderId),
        inArray(purchaseOrders.status, [...OPEN_PO_STATUSES]),
      ),
    );
}

export async function listPurchaseOrders(db: Db, ctx: OrgContext, locationId: string) {
  return db
    .select({
      id: purchaseOrders.id,
      poNumber: purchaseOrders.poNumber,
      status: purchaseOrders.status,
      supplier: suppliers.name,
      sentAt: purchaseOrders.sentAt,
      expectedOn: purchaseOrders.expectedOn,
      createdAt: purchaseOrders.createdAt,
      total: sql<string>`coalesce((select sum(l.qty_packs * l.pack_price) from purchase_order_lines l where l.purchase_order_id = ${purchaseOrders.id}), 0)`,
      lines: sql<number>`(select count(*)::int from purchase_order_lines l where l.purchase_order_id = ${purchaseOrders.id})`,
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(eq(purchaseOrders.organizationId, ctx.organizationId), eq(purchaseOrders.locationId, locationId)))
    .orderBy(sql`case ${purchaseOrders.status} when 'draft' then 0 when 'sent' then 1 when 'partially_received' then 2 else 3 end`, desc(purchaseOrders.createdAt));
}

export async function getPurchaseOrder(db: Db, ctx: OrgContext, id: string) {
  const [po] = await db
    .select({
      id: purchaseOrders.id,
      poNumber: purchaseOrders.poNumber,
      status: purchaseOrders.status,
      supplierId: purchaseOrders.supplierId,
      supplier: suppliers.name,
      supplierEmail: suppliers.email,
      sentAt: purchaseOrders.sentAt,
      expectedOn: purchaseOrders.expectedOn,
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(eq(purchaseOrders.organizationId, ctx.organizationId), eq(purchaseOrders.id, id)));
  if (!po) return null;
  const lines = await db
    .select({
      id: purchaseOrderLines.id,
      ingredientId: purchaseOrderLines.ingredientId,
      ingredient: ingredients.name,
      baseUnit: ingredients.baseUnit,
      packLabel: supplierItems.packLabel,
      packQtyBase: supplierItems.packQtyBase,
      qtyPacks: purchaseOrderLines.qtyPacks,
      packPrice: purchaseOrderLines.packPrice,
      receivedBase: sql<string>`coalesce((select sum(rl.qty_base) from receipt_lines rl where rl.purchase_order_line_id = ${purchaseOrderLines.id}), 0)`,
    })
    .from(purchaseOrderLines)
    .innerJoin(supplierItems, eq(supplierItems.id, purchaseOrderLines.supplierItemId))
    .innerJoin(ingredients, eq(ingredients.id, purchaseOrderLines.ingredientId))
    .where(and(eq(purchaseOrderLines.organizationId, ctx.organizationId), eq(purchaseOrderLines.purchaseOrderId, id)))
    .orderBy(asc(ingredients.name));
  return { ...po, lines };
}
