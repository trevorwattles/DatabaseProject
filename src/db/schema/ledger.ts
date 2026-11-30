// 4c. The stock ledger. Append-only: a trigger (migration 0001) rejects UPDATE,
// DELETE and TRUNCATE. On-hand = SUM(qty_delta). Mistakes are fixed with a
// `void` movement plus a new correct entry.
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, orgId, pk, qty, tenantFk, tstz, unitCost } from "./_shared";
import { inventoryItems } from "./catalog";
import { movementType } from "./enums";
import { inventoryCountLines, receiptLines, wasteLogs } from "./operations";
import { posOrderLines } from "./pos";
import { memberFk } from "./tenancy";

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    /** Base units, signed. */
    qtyDelta: qty("qty_delta").notNull(),
    movementType: movementType("movement_type").notNull(),

    // Exclusive arc: exactly one source column is set.
    posOrderLineId: uuid("pos_order_line_id"),
    wasteLogId: uuid("waste_log_id"),
    inventoryCountLineId: uuid("inventory_count_line_id"),
    receiptLineId: uuid("receipt_line_id"),
    voidsMovementId: uuid("voids_movement_id"),

    /** Per base unit at the time: receipt cost for deliveries, avg_cost otherwise. */
    unitCost: unitCost("unit_cost").notNull(),
    /** When it physically happened (a sale's closed_at). */
    occurredAt: tstz("occurred_at").notNull(),
    /** When it was recorded. */
    ...createdAt,
    /** Null for system-written movements (webhooks, simulator). */
    createdBy: uuid("created_by"),
    notes: text("notes"),
  },
  (t) => [
    unique("stock_movements_org_id_uk").on(t.organizationId, t.id),

    // Every movement has an inventory_items row whose on_hand cache it updates.
    foreignKey({
      name: "stock_movements_inventory_item_fk",
      columns: [t.organizationId, t.locationId, t.ingredientId],
      foreignColumns: [
        inventoryItems.organizationId,
        inventoryItems.locationId,
        inventoryItems.ingredientId,
      ],
    }),

    ...tenantFk("stock_movements_pos_order_line", t.organizationId, t.posOrderLineId, posOrderLines, { index: false }),
    ...tenantFk("stock_movements_waste_log", t.organizationId, t.wasteLogId, wasteLogs, { index: false }),
    ...tenantFk("stock_movements_count_line", t.organizationId, t.inventoryCountLineId, inventoryCountLines, { index: false }),
    ...tenantFk("stock_movements_receipt_line", t.organizationId, t.receiptLineId, receiptLines, { index: false }),
    ...tenantFk("stock_movements_voids", t.organizationId, t.voidsMovementId, {
      organizationId: t.organizationId,
      id: t.id,
    }, { index: false }),
    ...memberFk("stock_movements_created_by", t.organizationId, t.createdBy),

    check(
      "stock_movements_one_source_ck",
      sql`num_nonnulls(${t.posOrderLineId}, ${t.wasteLogId}, ${t.inventoryCountLineId}, ${t.receiptLineId}, ${t.voidsMovementId}) = 1`,
    ),
    // Each type uses its own source column and sign. Void sign and target are
    // checked by a trigger (migration 0001), since they depend on another row.
    check(
      "stock_movements_type_source_ck",
      sql`case ${t.movementType}
            when 'sale' then ${t.posOrderLineId} is not null and ${t.qtyDelta} < 0
            when 'waste' then ${t.wasteLogId} is not null and ${t.qtyDelta} < 0
            when 'delivery' then ${t.receiptLineId} is not null and ${t.qtyDelta} > 0
            when 'opening_balance' then ${t.inventoryCountLineId} is not null
            when 'count_adjustment' then ${t.inventoryCountLineId} is not null and ${t.qtyDelta} <> 0
            when 'void' then ${t.voidsMovementId} is not null
            else false
          end`,
    ),
    check("stock_movements_cost_ck", sql`${t.unitCost} >= 0`),

    // Idempotency: one unique index per source.
    uniqueIndex("stock_movements_sale_uk").on(t.posOrderLineId, t.ingredientId),
    uniqueIndex("stock_movements_waste_uk").on(t.wasteLogId, t.ingredientId),
    uniqueIndex("stock_movements_count_uk").on(t.inventoryCountLineId),
    uniqueIndex("stock_movements_delivery_uk").on(t.receiptLineId),
    uniqueIndex("stock_movements_void_uk").on(t.voidsMovementId),

    // As-of on-hand and period sums (variance report).
    index("stock_movements_asof_idx").on(t.locationId, t.ingredientId, t.occurredAt),
    // Waste and usage reports.
    index("stock_movements_type_idx").on(t.organizationId, t.movementType, t.occurredAt),
  ],
);
