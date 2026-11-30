// 4c. Operations that write to the ledger: waste, counts, purchasing, receiving.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  numeric,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  money,
  orgId,
  pk,
  qty,
  tenantFk,
  timestamps,
  tstz,
  unitCost,
} from "./_shared";
import { ingredients, supplierItems, suppliers, units } from "./catalog";
import {
  countKind,
  countStatus,
  invoiceStatus,
  purchaseOrderStatus,
  wasteReason,
} from "./enums";
import { menuItemVariations } from "./menu";
import { locations, memberFk } from "./tenancy";

/** One waste entry: either a single ingredient or a whole dish. */
export const wasteLogs = pgTable(
  "waste_logs",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    ingredientId: uuid("ingredient_id"),
    menuItemVariationId: uuid("menu_item_variation_id"),
    /** What the person typed, before conversion to base units. */
    enteredQty: qty("entered_qty").notNull(),
    enteredUnit: text("entered_unit")
      .notNull()
      .references(() => units.code),
    reason: wasteReason("reason").notNull(),
    notes: text("notes"),
    photoUrl: text("photo_url"),
    loggedBy: uuid("logged_by").notNull(),
    loggedAt: tstz("logged_at").notNull().defaultNow(),
    voidedAt: tstz("voided_at"),
    ...timestamps,
  },
  (t) => [
    unique("waste_logs_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("waste_logs_location", t.organizationId, t.locationId, locations),
    ...tenantFk("waste_logs_ingredient", t.organizationId, t.ingredientId, ingredients),
    ...tenantFk("waste_logs_variation", t.organizationId, t.menuItemVariationId, menuItemVariations),
    ...memberFk("waste_logs_logged_by", t.organizationId, t.loggedBy),
    check(
      "waste_logs_target_ck",
      sql`num_nonnulls(${t.ingredientId}, ${t.menuItemVariationId}) = 1`,
    ),
    check("waste_logs_qty_ck", sql`${t.enteredQty} > 0`),
  ],
);

/**
 * A physical count. The first one at a location is the opening count: it writes
 * opening_balance movements and is excluded from variance. Counts are blind;
 * expected_qty is captured at submit time (counted_at).
 */
export const inventoryCounts = pgTable(
  "inventory_counts",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    kind: countKind("kind").notNull(),
    status: countStatus("status").notNull().default("draft"),
    startedAt: tstz("started_at").notNull().defaultNow(),
    /** Set on submit. Expected on-hand is measured as of this time. */
    countedAt: tstz("counted_at"),
    countedBy: uuid("counted_by").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("inventory_counts_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("inventory_counts_location", t.organizationId, t.locationId, locations),
    ...memberFk("inventory_counts_counted_by", t.organizationId, t.countedBy),
    uniqueIndex("inventory_counts_one_opening_uk")
      .on(t.locationId)
      .where(sql`kind = 'opening'`),
    check(
      "inventory_counts_submitted_ck",
      sql`(${t.status} = 'submitted') = (${t.countedAt} is not null)`,
    ),
  ],
);

export const inventoryCountLines = pgTable(
  "inventory_count_lines",
  {
    id: pk(),
    organizationId: orgId(),
    inventoryCountId: uuid("inventory_count_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    enteredQty: qty("entered_qty").notNull(),
    enteredUnit: text("entered_unit")
      .notNull()
      .references(() => units.code),
    /** Base units. */
    countedQty: qty("counted_qty").notNull(),
    /** Ledger snapshot at submit. Null on drafts and opening counts. */
    expectedQty: qty("expected_qty"),
    varianceQty: qty("variance_qty"),
    /** avg_cost at submit. */
    unitCost: unitCost("unit_cost"),
    varianceCost: money("variance_cost"),
    ...timestamps,
  },
  (t) => [
    unique("inventory_count_lines_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("inventory_count_lines_count", t.organizationId, t.inventoryCountId, inventoryCounts),
    ...tenantFk("inventory_count_lines_ingredient", t.organizationId, t.ingredientId, ingredients),
    unique("inventory_count_lines_uk").on(t.inventoryCountId, t.ingredientId),
    check(
      "inventory_count_lines_qty_ck",
      sql`${t.enteredQty} >= 0 and ${t.countedQty} >= 0`,
    ),
    check(
      "inventory_count_lines_variance_ck",
      sql`${t.varianceQty} is null
          or ${t.varianceQty} = ${t.countedQty} - ${t.expectedQty}`,
    ),
  ],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    poNumber: text("po_number").notNull(),
    status: purchaseOrderStatus("status").notNull().default("draft"),
    sentAt: tstz("sent_at"),
    expectedOn: date("expected_on"),
    ...timestamps,
  },
  (t) => [
    unique("purchase_orders_org_id_uk").on(t.organizationId, t.id),
    unique("purchase_orders_number_uk").on(t.organizationId, t.poNumber),
    ...tenantFk("purchase_orders_location", t.organizationId, t.locationId, locations),
    ...tenantFk("purchase_orders_supplier", t.organizationId, t.supplierId, suppliers),
    // One open draft per supplier per location (the reorder check appends to it).
    uniqueIndex("purchase_orders_one_draft_uk")
      .on(t.locationId, t.supplierId)
      .where(sql`status = 'draft'`),
  ],
);

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: pk(),
    organizationId: orgId(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    supplierItemId: uuid("supplier_item_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    qtyPacks: qty("qty_packs").notNull(),
    packPrice: money("pack_price").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("purchase_order_lines_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("purchase_order_lines_po", t.organizationId, t.purchaseOrderId, purchaseOrders),
    ...tenantFk("purchase_order_lines_supplier_item", t.organizationId, t.supplierItemId, supplierItems),
    ...tenantFk("purchase_order_lines_ingredient", t.organizationId, t.ingredientId, ingredients),
    unique("purchase_order_lines_uk").on(t.purchaseOrderId, t.supplierItemId),
    check(
      "purchase_order_lines_qty_ck",
      sql`${t.qtyPacks} > 0 and ${t.packPrice} >= 0`,
    ),
  ],
);

export const receipts = pgTable(
  "receipts",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    /** Optional: a delivery may arrive without a PO. */
    purchaseOrderId: uuid("purchase_order_id"),
    /** Client-generated form token; blocks a double submit. */
    idempotencyKey: uuid("idempotency_key")
      .notNull()
      .unique("receipts_idempotency_uk"),
    receivedAt: tstz("received_at").notNull().defaultNow(),
    receivedBy: uuid("received_by").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("receipts_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("receipts_location", t.organizationId, t.locationId, locations),
    ...tenantFk("receipts_supplier", t.organizationId, t.supplierId, suppliers),
    ...tenantFk("receipts_po", t.organizationId, t.purchaseOrderId, purchaseOrders),
    ...memberFk("receipts_received_by", t.organizationId, t.receivedBy),
  ],
);

export const receiptLines = pgTable(
  "receipt_lines",
  {
    id: pk(),
    organizationId: orgId(),
    receiptId: uuid("receipt_id").notNull(),
    purchaseOrderLineId: uuid("purchase_order_line_id"),
    ingredientId: uuid("ingredient_id").notNull(),
    qtyPacks: qty("qty_packs").notNull(),
    qtyBase: qty("qty_base").notNull(),
    /** Per base unit. Feeds the weighted average cost. */
    unitCost: unitCost("unit_cost").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("receipt_lines_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("receipt_lines_receipt", t.organizationId, t.receiptId, receipts),
    ...tenantFk("receipt_lines_po_line", t.organizationId, t.purchaseOrderLineId, purchaseOrderLines),
    ...tenantFk("receipt_lines_ingredient", t.organizationId, t.ingredientId, ingredients),
    check(
      "receipt_lines_qty_ck",
      sql`${t.qtyPacks} >= 0 and ${t.qtyBase} > 0 and ${t.unitCost} >= 0`,
    ),
  ],
);

export const invoices = pgTable(
  "invoices",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    receiptId: uuid("receipt_id"),
    invoiceNumber: text("invoice_number"),
    /** Stretch: AI invoice scanning. */
    imageUrl: text("image_url"),
    status: invoiceStatus("status").notNull().default("pending_review"),
    ...timestamps,
  },
  (t) => [
    unique("invoices_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("invoices_location", t.organizationId, t.locationId, locations),
    ...tenantFk("invoices_supplier", t.organizationId, t.supplierId, suppliers),
    ...tenantFk("invoices_receipt", t.organizationId, t.receiptId, receipts),
  ],
);

export const invoiceLines = pgTable(
  "invoice_lines",
  {
    id: pk(),
    organizationId: orgId(),
    invoiceId: uuid("invoice_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    qtyBase: qty("qty_base").notNull(),
    unitCost: unitCost("unit_cost").notNull(),
    /** Stretch: model confidence, 0 to 1. */
    aiConfidence: numeric("ai_confidence", { precision: 4, scale: 3 }),
    confirmed: boolean("confirmed").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("invoice_lines_invoice", t.organizationId, t.invoiceId, invoices),
    ...tenantFk("invoice_lines_ingredient", t.organizationId, t.ingredientId, ingredients),
    check(
      "invoice_lines_qty_ck",
      sql`${t.qtyBase} > 0 and ${t.unitCost} >= 0`,
    ),
    check(
      "invoice_lines_confidence_ck",
      sql`${t.aiConfidence} is null or ${t.aiConfidence} between 0 and 1`,
    ),
  ],
);
