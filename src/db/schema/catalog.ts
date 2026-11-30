// 4a (continued). Units, ingredients, inventory items, suppliers.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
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
import { unitDimension } from "./enums";
import { locations, organizations } from "./tenancy";

/**
 * Global unit catalog (not tenant data). Generic conversions within a dimension
 * go through to_dimension_base: mass -> g, volume -> ml, count -> each.
 * Package units (case, bag) have no generic factor; they need a per-ingredient
 * row in unit_conversions. Seeded in migration 0001.
 */
export const units = pgTable(
  "units",
  {
    code: text("code").primaryKey(),
    dimension: unitDimension("dimension").notNull(),
    toDimensionBase: numeric("to_dimension_base", { precision: 24, scale: 12 }),
  },
  (t) => [
    check(
      "units_factor_ck",
      sql`(${t.dimension} = 'package') = (${t.toDimensionBase} is null)
          and (${t.toDimensionBase} is null or ${t.toDimensionBase} > 0)`,
    ),
  ],
);

export const ingredients = pgTable(
  "ingredients",
  {
    id: pk(),
    organizationId: orgId().references(() => organizations.id),
    name: text("name").notNull(),
    category: text("category"),
    baseUnit: text("base_unit")
      .notNull()
      .references(() => units.code),
    /** Made by a prep recipe; expanded to raw ingredients at sale time (MVP). */
    isPrepped: boolean("is_prepped").notNull().default(false),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [
    unique("ingredients_org_id_uk").on(t.organizationId, t.id),
    unique("ingredients_org_name_uk").on(t.organizationId, t.name),
    index("ingredients_base_unit_idx").on(t.baseUnit),
  ],
);

/**
 * Ingredient-specific conversions: across dimensions (1 cup flour = 4.25 oz)
 * or for packages (1 case of buns = 96 each).
 */
export const unitConversions = pgTable(
  "unit_conversions",
  {
    id: pk(),
    organizationId: orgId(),
    ingredientId: uuid("ingredient_id").notNull(),
    fromUnit: text("from_unit")
      .notNull()
      .references(() => units.code),
    toUnit: text("to_unit")
      .notNull()
      .references(() => units.code),
    factor: numeric("factor", { precision: 24, scale: 12 }).notNull(),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("unit_conversions_ingredient", t.organizationId, t.ingredientId, ingredients),
    unique("unit_conversions_uk").on(t.ingredientId, t.fromUnit, t.toUnit),
    check("unit_conversions_factor_ck", sql`${t.factor} > 0`),
    check("unit_conversions_distinct_ck", sql`${t.fromUnit} <> ${t.toUnit}`),
  ],
);

/**
 * An ingredient stocked at a location. on_hand is only a cache of
 * SUM(stock_movements.qty_delta); the ledger is the source of truth.
 * on_hand may go negative (sales recorded before the delivery is).
 */
export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: pk(),
    organizationId: orgId(),
    locationId: uuid("location_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    /** The unit staff count in. */
    countUnit: text("count_unit")
      .notNull()
      .references(() => units.code),
    parLevel: qty("par_level").notNull().default("0"),
    reorderPoint: qty("reorder_point").notNull().default("0"),
    onHand: qty("on_hand").notNull().default("0"),
    /** Weighted average cost per base unit. */
    avgCost: unitCost("avg_cost").notNull().default("0"),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("inventory_items_location", t.organizationId, t.locationId, locations),
    ...tenantFk("inventory_items_ingredient", t.organizationId, t.ingredientId, ingredients),
    // Target of stock_movements' FK, so every movement has a cache row.
    unique("inventory_items_loc_ingredient_uk").on(
      t.organizationId,
      t.locationId,
      t.ingredientId,
    ),
    index("inventory_items_count_unit_idx").on(t.countUnit),
    check(
      "inventory_items_nonneg_ck",
      sql`${t.parLevel} >= 0 and ${t.reorderPoint} >= 0 and ${t.avgCost} >= 0`,
    ),
  ],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: pk(),
    organizationId: orgId().references(() => organizations.id),
    name: text("name").notNull(),
    email: text("email"),
    leadTimeDays: integer("lead_time_days").notNull().default(1),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [
    unique("suppliers_org_id_uk").on(t.organizationId, t.id),
    unique("suppliers_org_name_uk").on(t.organizationId, t.name),
    check("suppliers_lead_time_ck", sql`${t.leadTimeDays} >= 0`),
  ],
);

/** What a supplier sells: one pack of an ingredient at a price. */
export const supplierItems = pgTable(
  "supplier_items",
  {
    id: pk(),
    organizationId: orgId(),
    supplierId: uuid("supplier_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    sku: text("sku"),
    /** e.g. "case of 6 cans" */
    packLabel: text("pack_label").notNull(),
    /** Base units per pack. */
    packQtyBase: qty("pack_qty_base").notNull(),
    packPrice: money("pack_price").notNull(),
    isPreferred: boolean("is_preferred").notNull().default(false),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [
    unique("supplier_items_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("supplier_items_supplier", t.organizationId, t.supplierId, suppliers),
    ...tenantFk("supplier_items_ingredient", t.organizationId, t.ingredientId, ingredients),
    // One preferred (active) supplier item per ingredient.
    uniqueIndex("supplier_items_preferred_uk")
      .on(t.ingredientId)
      .where(sql`is_preferred and archived_at is null`),
    check(
      "supplier_items_pack_ck",
      sql`${t.packQtyBase} > 0 and ${t.packPrice} >= 0`,
    ),
  ],
);
