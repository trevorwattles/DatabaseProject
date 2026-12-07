// 4b (continued). Raw Square data, stored as received. Stock movements are
// derived from these rows and must be reproducible from them.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { money, orgId, pk, qty, tenantFk, timestamps, tstz } from "./_shared";
import { unmappedKind, webhookStatus } from "./enums";
import { menuItemVariations, modifiers } from "./menu";
import { locations, organizations } from "./tenancy";

/**
 * Every Square webhook, verified and stored before processing. Also the job
 * queue: workers claim pending rows with FOR UPDATE SKIP LOCKED.
 */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: pk(),
    /** Null until routed to an org by merchant_id. */
    organizationId: uuid("organization_id").references(() => organizations.id),
    /** Null for merchant-level events. */
    locationId: uuid("location_id"),
    merchantId: text("merchant_id"),
    /** Square's event id. UNIQUE, so duplicate deliveries are dropped. */
    eventId: text("event_id").notNull().unique("webhook_events_event_uk"),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: webhookStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    receivedAt: tstz("received_at").notNull().defaultNow(),
    processedAt: tstz("processed_at"),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("webhook_events_location", t.organizationId, t.locationId, locations),
    index("webhook_events_org_idx").on(t.organizationId),
    index("webhook_events_queue_idx")
      .on(t.receivedAt)
      .where(sql`status in ('pending', 'failed')`),
  ],
);

export const posOrders = pgTable(
  "pos_orders",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    squareOrderId: text("square_order_id").notNull(),
    /** Square's state as received: OPEN, COMPLETED, CANCELED, DRAFT. */
    state: text("state").notNull(),
    squareVersion: integer("square_version").notNull(),
    closedAt: tstz("closed_at"),
    /** A newer version arrived after COMPLETED. MVP flags it (decision 6). */
    editedAfterCompletion: boolean("edited_after_completion")
      .notNull()
      .default(false),
    raw: jsonb("raw").notNull(),
    /**
     * Set when processOrder claims the order. Movements are idempotent on their
     * own; this keeps unmapped_pos_items.times_sold from double-counting.
     */
    inventoryAppliedAt: tstz("inventory_applied_at"),
    ...timestamps,
  },
  (t) => [
    unique("pos_orders_org_id_uk").on(t.organizationId, t.id),
    unique("pos_orders_square_uk").on(t.organizationId, t.squareOrderId),
    ...tenantFk("pos_orders_location", t.organizationId, t.locationId, locations),
    index("pos_orders_closed_idx").on(t.locationId, t.closedAt),
  ],
);

export const posOrderLines = pgTable(
  "pos_order_lines",
  {
    id: pk(),
    organizationId: orgId(),
    posOrderId: uuid("pos_order_id").notNull(),
    squareLineUid: text("square_line_uid").notNull(),
    /** Square catalog_object_id as received, even if not imported yet. */
    squareVariationId: text("square_variation_id"),
    /** Null if the variation is unknown (surfaced via unmapped_pos_items). */
    menuItemVariationId: uuid("menu_item_variation_id"),
    name: text("name").notNull(),
    quantity: qty("quantity").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("pos_order_lines_org_id_uk").on(t.organizationId, t.id),
    unique("pos_order_lines_uk").on(t.posOrderId, t.squareLineUid),
    ...tenantFk("pos_order_lines_order", t.organizationId, t.posOrderId, posOrders),
    ...tenantFk("pos_order_lines_variation", t.organizationId, t.menuItemVariationId, menuItemVariations),
    check("pos_order_lines_qty_ck", sql`${t.quantity} >= 0`),
  ],
);

export const posOrderLineModifiers = pgTable(
  "pos_order_line_modifiers",
  {
    id: pk(),
    organizationId: orgId(),
    posOrderLineId: uuid("pos_order_line_id").notNull(),
    squareModifierUid: text("square_modifier_uid").notNull(),
    /** Square catalog_object_id as received. */
    squareModifierId: text("square_modifier_id"),
    /** Null if the modifier is unknown. */
    modifierId: uuid("modifier_id"),
    name: text("name").notNull(),
    quantity: qty("quantity").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("pos_order_line_modifiers_uk").on(
      t.posOrderLineId,
      t.squareModifierUid,
    ),
    ...tenantFk("pos_order_line_modifiers_line", t.organizationId, t.posOrderLineId, posOrderLines),
    ...tenantFk("pos_order_line_modifiers_modifier", t.organizationId, t.modifierId, modifiers),
    check("pos_order_line_modifiers_qty_ck", sql`${t.quantity} >= 0`),
  ],
);

/** Stored raw. Refunds never restock (decision: food was already made). */
export const posRefunds = pgTable(
  "pos_refunds",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    /** Null if the order is unknown. */
    posOrderId: uuid("pos_order_id"),
    squareRefundId: text("square_refund_id").notNull(),
    amount: money("amount").notNull(),
    status: text("status").notNull(),
    reason: text("reason"),
    raw: jsonb("raw").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("pos_refunds_square_uk").on(t.organizationId, t.squareRefundId),
    ...tenantFk("pos_refunds_location", t.organizationId, t.locationId, locations),
    ...tenantFk("pos_refunds_order", t.organizationId, t.posOrderId, posOrders),
  ],
);

/** Sold items with no recipe. Surfaced on the dashboard, never dropped. */
export const unmappedPosItems = pgTable(
  "unmapped_pos_items",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    kind: unmappedKind("kind").notNull(),
    squareObjectId: text("square_object_id").notNull(),
    name: text("name").notNull(),
    timesSold: integer("times_sold").notNull().default(0),
    firstSeenAt: tstz("first_seen_at").notNull().defaultNow(),
    resolvedAt: tstz("resolved_at"),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("unmapped_pos_items_location", t.organizationId, t.locationId, locations),
    unique("unmapped_pos_items_uk").on(t.locationId, t.kind, t.squareObjectId),
    index("unmapped_pos_items_open_idx")
      .on(t.locationId)
      .where(sql`resolved_at is null`),
    check("unmapped_pos_items_times_ck", sql`${t.timesSold} >= 0`),
  ],
);
