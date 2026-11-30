// 4b. Menu items, versioned recipes, modifiers.
import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { money, orgId, pk, qty, tenantFk, timestamps, tstz } from "./_shared";
import { ingredients, units } from "./catalog";
import { organizations } from "./tenancy";

export const menuItems = pgTable(
  "menu_items",
  {
    id: pk(),
    organizationId: orgId().references(() => organizations.id),
    squareItemId: text("square_item_id"),
    name: text("name").notNull(),
    category: text("category"),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [
    unique("menu_items_org_id_uk").on(t.organizationId, t.id),
    unique("menu_items_square_uk").on(t.organizationId, t.squareItemId),
  ],
);

export const menuItemVariations = pgTable(
  "menu_item_variations",
  {
    id: pk(),
    organizationId: orgId(),
    menuItemId: uuid("menu_item_id").notNull(),
    squareVariationId: text("square_variation_id"),
    /** "Regular", "Large" */
    name: text("name").notNull(),
    price: money("price"),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [
    unique("menu_item_variations_org_id_uk").on(t.organizationId, t.id),
    unique("menu_item_variations_square_uk").on(
      t.organizationId,
      t.squareVariationId,
    ),
    ...tenantFk("menu_item_variations_item", t.organizationId, t.menuItemId, menuItems),
  ],
);

/**
 * A recipe version. Either a menu recipe (for a variation) or a prep recipe
 * (produces a prepped ingredient, scaled by yield_qty_base).
 *
 * Editing a recipe closes the current version (effective_to) and inserts a new
 * one, so past sales re-derive with the version in effect at closed_at.
 * Overlapping versions are blocked by exclusion constraints in migration 0001.
 */
export const recipes = pgTable(
  "recipes",
  {
    id: pk(),
    organizationId: orgId(),
    menuItemVariationId: uuid("menu_item_variation_id"),
    producesIngredientId: uuid("produces_ingredient_id"),
    yieldQtyBase: qty("yield_qty_base"),
    effectiveFrom: tstz("effective_from").notNull().defaultNow(),
    /** Null means current. */
    effectiveTo: tstz("effective_to"),
    ...timestamps,
  },
  (t) => [
    unique("recipes_org_id_uk").on(t.organizationId, t.id),
    ...tenantFk("recipes_variation", t.organizationId, t.menuItemVariationId, menuItemVariations),
    ...tenantFk("recipes_produces", t.organizationId, t.producesIngredientId, ingredients),
    check(
      "recipes_kind_ck",
      sql`num_nonnulls(${t.menuItemVariationId}, ${t.producesIngredientId}) = 1`,
    ),
    check(
      "recipes_yield_ck",
      sql`(${t.producesIngredientId} is null and ${t.yieldQtyBase} is null)
          or (${t.producesIngredientId} is not null and ${t.yieldQtyBase} > 0)`,
    ),
    check(
      "recipes_effective_ck",
      sql`${t.effectiveTo} is null or ${t.effectiveTo} > ${t.effectiveFrom}`,
    ),
  ],
);

export const recipeLines = pgTable(
  "recipe_lines",
  {
    id: pk(),
    organizationId: orgId(),
    recipeId: uuid("recipe_id").notNull(),
    ingredientId: uuid("ingredient_id").notNull(),
    qtyBase: qty("qty_base").notNull(),
    /** Unit shown in the UI; the quantity is always stored in base units. */
    displayUnit: text("display_unit").references(() => units.code),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("recipe_lines_recipe", t.organizationId, t.recipeId, recipes),
    ...tenantFk("recipe_lines_ingredient", t.organizationId, t.ingredientId, ingredients),
    unique("recipe_lines_uk").on(t.recipeId, t.ingredientId),
    check("recipe_lines_qty_ck", sql`${t.qtyBase} > 0`),
  ],
);

export const modifiers = pgTable(
  "modifiers",
  {
    id: pk(),
    organizationId: orgId().references(() => organizations.id),
    squareModifierId: text("square_modifier_id"),
    squareModifierListId: text("square_modifier_list_id"),
    /** "Extra cheese", "No onion" */
    name: text("name").notNull(),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [
    unique("modifiers_org_id_uk").on(t.organizationId, t.id),
    unique("modifiers_square_uk").on(t.organizationId, t.squareModifierId),
  ],
);

/**
 * How a modifier changes usage. Lines scoped to the sold variation win;
 * otherwise the generic lines (menu_item_variation_id null) apply.
 * Usage = qty_delta_base x modifier quantity x line quantity.
 */
export const modifierRecipeLines = pgTable(
  "modifier_recipe_lines",
  {
    id: pk(),
    organizationId: orgId(),
    modifierId: uuid("modifier_id").notNull(),
    /** Null means it applies to every item. */
    menuItemVariationId: uuid("menu_item_variation_id"),
    ingredientId: uuid("ingredient_id").notNull(),
    /** Signed: "No onion" is negative. */
    qtyDeltaBase: qty("qty_delta_base").notNull(),
    effectiveFrom: tstz("effective_from").notNull().defaultNow(),
    effectiveTo: tstz("effective_to"),
    ...timestamps,
  },
  (t) => [
    ...tenantFk("modifier_recipe_lines_modifier", t.organizationId, t.modifierId, modifiers),
    ...tenantFk("modifier_recipe_lines_variation", t.organizationId, t.menuItemVariationId, menuItemVariations),
    ...tenantFk("modifier_recipe_lines_ingredient", t.organizationId, t.ingredientId, ingredients),
    unique("modifier_recipe_lines_uk")
      .on(t.modifierId, t.menuItemVariationId, t.ingredientId, t.effectiveFrom)
      .nullsNotDistinct(),
    check("modifier_recipe_lines_qty_ck", sql`${t.qtyDeltaBase} <> 0`),
    check(
      "modifier_recipe_lines_effective_ck",
      sql`${t.effectiveTo} is null or ${t.effectiveTo} > ${t.effectiveFrom}`,
    ),
    index("modifier_recipe_lines_lookup_idx").on(t.modifierId, t.effectiveFrom),
  ],
);
