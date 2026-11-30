import { pgEnum } from "drizzle-orm/pg-core";

export const membershipRole = pgEnum("membership_role", [
  "owner",
  "manager",
  "staff",
]);

export const unitDimension = pgEnum("unit_dimension", [
  "mass",
  "volume",
  "count",
  "package",
]);

export const posProvider = pgEnum("pos_provider", ["square"]);

export const webhookStatus = pgEnum("webhook_status", [
  "pending",
  "processing",
  "processed",
  "failed",
  "ignored",
]);

export const unmappedKind = pgEnum("unmapped_kind", ["variation", "modifier"]);

export const movementType = pgEnum("movement_type", [
  "opening_balance",
  "sale",
  "waste",
  "count_adjustment",
  "delivery",
  "void",
]);

export const wasteReason = pgEnum("waste_reason", [
  "dropped",
  "expired",
  "burnt",
  "spoiled",
  "overproduced",
  "other",
]);

export const countKind = pgEnum("count_kind", ["opening", "regular"]);

export const countStatus = pgEnum("count_status", ["draft", "submitted"]);

export const purchaseOrderStatus = pgEnum("purchase_order_status", [
  "draft",
  "sent",
  "partially_received",
  "received",
  "canceled",
]);

export const invoiceStatus = pgEnum("invoice_status", [
  "pending_review",
  "confirmed",
]);
