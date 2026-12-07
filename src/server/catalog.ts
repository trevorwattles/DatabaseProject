// Catalog setup: onboarding, ingredients, conversions, suppliers, menu items.
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  ingredients,
  inventoryItems,
  locations,
  memberships,
  menuItemVariations,
  menuItems,
  modifierRecipeLines,
  modifiers,
  organizations,
  recipeLines,
  recipes,
  supplierItems,
  suppliers,
  unitConversions,
  units,
} from "@/db/schema";
import { Decimal, DomainError, toQty, type Db, type OrgContext } from "./context";
import { ensureInventoryItems } from "./ledger";
import { findFactor, loadUnits, toBaseQty } from "./units";

/** Onboarding: a new org, its first location, and the user as owner. */
export async function createOrganization(
  db: Db,
  userId: string,
  input: { name: string; locationName: string; timezone: string },
) {
  if (!input.name || !input.locationName) throw new DomainError("Name the business and its location");
  return db.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values({ name: input.name }).returning();
    await tx.insert(memberships).values({ organizationId: org.id, userId, role: "owner" });
    const [location] = await tx
      .insert(locations)
      .values({ organizationId: org.id, name: input.locationName, timezone: input.timezone })
      .returning();
    return { org, location };
  });
}

export async function listUnits(db: Db) {
  return db.select().from(units).orderBy(asc(units.dimension), asc(units.toDimensionBase));
}

/** Units each ingredient can be entered in (has a conversion path to base). */
export async function unitOptions(db: Db, ctx: OrgContext) {
  const unitMap = await loadUnits(db);
  const ings = await db
    .select({ id: ingredients.id, baseUnit: ingredients.baseUnit })
    .from(ingredients)
    .where(eq(ingredients.organizationId, ctx.organizationId));
  const convs = await db
    .select()
    .from(unitConversions)
    .where(eq(unitConversions.organizationId, ctx.organizationId));
  const out = new Map<string, string[]>();
  for (const ing of ings) {
    const mine = convs.filter((c) => c.ingredientId === ing.id);
    out.set(
      ing.id,
      [...unitMap.keys()].filter((code) => findFactor(unitMap, mine, code, ing.baseUnit) !== null),
    );
  }
  return out;
}

export async function createIngredient(
  db: Db,
  ctx: OrgContext,
  locationId: string,
  input: { name: string; baseUnit: string; category?: string },
) {
  if (!input.name) throw new DomainError("Give the ingredient a name");
  return db.transaction(async (tx) => {
    const [ing] = await tx
      .insert(ingredients)
      .values({ organizationId: ctx.organizationId, ...input })
      .returning();
    await ensureInventoryItems(tx, ctx, locationId, [ing.id]);
    return ing;
  });
}

/** Par, reorder point (entered in the count unit) and the count unit itself. */
export async function updateStockSettings(
  db: Db,
  ctx: OrgContext,
  locationId: string,
  ingredientId: string,
  input: { countUnit: string; parLevel: Decimal.Value; reorderPoint: Decimal.Value },
) {
  const par = await toBaseQty(db, ctx, ingredientId, input.parLevel, input.countUnit);
  const reorder = await toBaseQty(db, ctx, ingredientId, input.reorderPoint, input.countUnit);
  if (reorder.gt(par)) throw new DomainError("Reorder point should be at or below par");
  await ensureInventoryItems(db, ctx, locationId, [ingredientId]);
  await db
    .update(inventoryItems)
    .set({ countUnit: input.countUnit, parLevel: toQty(par), reorderPoint: toQty(reorder) })
    .where(
      and(
        eq(inventoryItems.organizationId, ctx.organizationId),
        eq(inventoryItems.locationId, locationId),
        eq(inventoryItems.ingredientId, ingredientId),
      ),
    );
}

export async function addConversion(
  db: Db,
  ctx: OrgContext,
  input: { ingredientId: string; fromQty: Decimal.Value; fromUnit: string; toQty: Decimal.Value; toUnit: string },
) {
  const from = new Decimal(input.fromQty);
  const to = new Decimal(input.toQty);
  if (from.lte(0) || to.lte(0)) throw new DomainError("Both amounts must be more than 0");
  if (input.fromUnit === input.toUnit) throw new DomainError("Pick two different units");
  await db.insert(unitConversions).values({
    organizationId: ctx.organizationId,
    ingredientId: input.ingredientId,
    fromUnit: input.fromUnit,
    toUnit: input.toUnit,
    factor: to.div(from).toDecimalPlaces(12).toString(),
  });
}

export async function createSupplier(
  db: Db,
  ctx: OrgContext,
  input: { name: string; email?: string; leadTimeDays: number },
) {
  if (!input.name) throw new DomainError("Give the supplier a name");
  if (!Number.isInteger(input.leadTimeDays) || input.leadTimeDays < 0)
    throw new DomainError("Lead time must be a whole number of days");
  const [s] = await db.insert(suppliers).values({ organizationId: ctx.organizationId, ...input }).returning();
  return s;
}

/** A pack a supplier sells. The pack size is entered in any unit. */
export async function addSupplierItem(
  db: Db,
  ctx: OrgContext,
  input: {
    supplierId: string;
    ingredientId: string;
    sku?: string;
    packLabel: string;
    packQty: Decimal.Value;
    packUnit: string;
    packPrice: Decimal.Value;
    isPreferred: boolean;
  },
) {
  const packQtyBase = await toBaseQty(db, ctx, input.ingredientId, input.packQty, input.packUnit);
  if (packQtyBase.lte(0)) throw new DomainError("Pack size must be more than 0");
  if (new Decimal(input.packPrice).lt(0)) throw new DomainError("Price can't be negative");
  return db.transaction(async (tx) => {
    if (input.isPreferred) {
      // One preferred item per ingredient (partial unique index).
      await tx
        .update(supplierItems)
        .set({ isPreferred: false })
        .where(
          and(
            eq(supplierItems.organizationId, ctx.organizationId),
            eq(supplierItems.ingredientId, input.ingredientId),
          ),
        );
    }
    await tx.insert(supplierItems).values({
      organizationId: ctx.organizationId,
      supplierId: input.supplierId,
      ingredientId: input.ingredientId,
      sku: input.sku,
      packLabel: input.packLabel || `${input.packQty} ${input.packUnit}`,
      packQtyBase: toQty(packQtyBase),
      packPrice: new Decimal(input.packPrice).toFixed(4),
      isPreferred: input.isPreferred,
    });
  });
}

/** Manual menu entry (Square catalog import fills these in too). */
export async function createMenuItem(
  db: Db,
  ctx: OrgContext,
  input: { name: string; category?: string; variations: { name: string; price?: string }[] },
) {
  if (!input.name) throw new DomainError("Give the item a name");
  const variations = input.variations.filter((v) => v.name);
  if (variations.length === 0) variations.push({ name: "Regular" });
  return db.transaction(async (tx) => {
    const [item] = await tx
      .insert(menuItems)
      .values({ organizationId: ctx.organizationId, name: input.name, category: input.category })
      .returning();
    await tx.insert(menuItemVariations).values(
      variations.map((v) => ({
        organizationId: ctx.organizationId,
        menuItemId: item.id,
        name: v.name,
        price: v.price || undefined,
      })),
    );
    return item;
  });
}

export async function createModifier(db: Db, ctx: OrgContext, name: string) {
  if (!name) throw new DomainError("Give the modifier a name");
  const [m] = await db.insert(modifiers).values({ organizationId: ctx.organizationId, name }).returning();
  return m;
}

// --- Read models -------------------------------------------------------------

export async function listIngredients(db: Db, ctx: OrgContext, locationId: string) {
  return db
    .select({
      id: ingredients.id,
      name: ingredients.name,
      category: ingredients.category,
      baseUnit: ingredients.baseUnit,
      isPrepped: ingredients.isPrepped,
      countUnit: inventoryItems.countUnit,
      onHand: inventoryItems.onHand,
      parLevel: inventoryItems.parLevel,
      reorderPoint: inventoryItems.reorderPoint,
      avgCost: inventoryItems.avgCost,
    })
    .from(ingredients)
    .leftJoin(
      inventoryItems,
      and(
        eq(inventoryItems.organizationId, ingredients.organizationId),
        eq(inventoryItems.ingredientId, ingredients.id),
        eq(inventoryItems.locationId, locationId),
      ),
    )
    .where(and(eq(ingredients.organizationId, ctx.organizationId), isNull(ingredients.archivedAt)))
    .orderBy(asc(ingredients.name));
}

export async function getIngredient(db: Db, ctx: OrgContext, id: string) {
  const [ing] = await db
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.organizationId, ctx.organizationId), eq(ingredients.id, id)));
  if (!ing) return null;
  const conversions = await db
    .select()
    .from(unitConversions)
    .where(and(eq(unitConversions.organizationId, ctx.organizationId), eq(unitConversions.ingredientId, id)));
  const packs = await db
    .select({
      id: supplierItems.id,
      supplier: suppliers.name,
      packLabel: supplierItems.packLabel,
      packQtyBase: supplierItems.packQtyBase,
      packPrice: supplierItems.packPrice,
      isPreferred: supplierItems.isPreferred,
    })
    .from(supplierItems)
    .innerJoin(suppliers, eq(suppliers.id, supplierItems.supplierId))
    .where(
      and(
        eq(supplierItems.organizationId, ctx.organizationId),
        eq(supplierItems.ingredientId, id),
        isNull(supplierItems.archivedAt),
      ),
    );
  return { ...ing, conversions, packs };
}

export async function listSuppliers(db: Db, ctx: OrgContext) {
  const rows = await db
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.organizationId, ctx.organizationId), isNull(suppliers.archivedAt)))
    .orderBy(asc(suppliers.name));
  const items = await db
    .select({
      id: supplierItems.id,
      supplierId: supplierItems.supplierId,
      ingredient: ingredients.name,
      baseUnit: ingredients.baseUnit,
      sku: supplierItems.sku,
      packLabel: supplierItems.packLabel,
      packQtyBase: supplierItems.packQtyBase,
      packPrice: supplierItems.packPrice,
      isPreferred: supplierItems.isPreferred,
    })
    .from(supplierItems)
    .innerJoin(ingredients, eq(ingredients.id, supplierItems.ingredientId))
    .where(and(eq(supplierItems.organizationId, ctx.organizationId), isNull(supplierItems.archivedAt)))
    .orderBy(asc(ingredients.name));
  return rows.map((s) => ({ ...s, items: items.filter((i) => i.supplierId === s.id) }));
}

/** Menu variations with whether each has a current recipe. */
export async function listMenu(db: Db, ctx: OrgContext) {
  return db
    .select({
      itemId: menuItems.id,
      item: menuItems.name,
      category: menuItems.category,
      variationId: menuItemVariations.id,
      variation: menuItemVariations.name,
      price: menuItemVariations.price,
      squareVariationId: menuItemVariations.squareVariationId,
      mapped: sql<boolean>`exists (
        select 1 from recipes r
        where r.menu_item_variation_id = ${menuItemVariations.id} and r.effective_to is null)`,
    })
    .from(menuItemVariations)
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariations.menuItemId))
    .where(
      and(
        eq(menuItemVariations.organizationId, ctx.organizationId),
        isNull(menuItemVariations.archivedAt),
        isNull(menuItems.archivedAt),
      ),
    )
    .orderBy(asc(menuItems.category), asc(menuItems.name), asc(menuItemVariations.name));
}

/** Every version of a recipe target, newest first, with lines. */
export async function recipeHistory(
  db: Db,
  ctx: OrgContext,
  target: { menuItemVariationId: string } | { producesIngredientId: string },
) {
  const versions = await db
    .select({
      id: recipes.id,
      yieldQtyBase: recipes.yieldQtyBase,
      from: sql<string | null>`case when ${recipes.effectiveFrom} = '-infinity' then null else ${recipes.effectiveFrom}::text end`,
      to: sql<string | null>`${recipes.effectiveTo}::text`,
    })
    .from(recipes)
    .where(
      and(
        eq(recipes.organizationId, ctx.organizationId),
        "menuItemVariationId" in target
          ? eq(recipes.menuItemVariationId, target.menuItemVariationId)
          : eq(recipes.producesIngredientId, target.producesIngredientId),
      ),
    )
    .orderBy(desc(recipes.createdAt));
  const lines = versions.length
    ? await db
        .select({
          recipeId: recipeLines.recipeId,
          ingredientId: recipeLines.ingredientId,
          name: ingredients.name,
          baseUnit: ingredients.baseUnit,
          qtyBase: recipeLines.qtyBase,
          displayUnit: recipeLines.displayUnit,
        })
        .from(recipeLines)
        .innerJoin(ingredients, eq(ingredients.id, recipeLines.ingredientId))
        .where(
          and(
            eq(recipeLines.organizationId, ctx.organizationId),
            inArray(recipeLines.recipeId, versions.map((v) => v.id)),
          ),
        )
    : [];
  return versions.map((v) => ({ ...v, lines: lines.filter((l) => l.recipeId === v.id) }));
}

export async function getVariation(db: Db, ctx: OrgContext, variationId: string) {
  const [row] = await db
    .select({ id: menuItemVariations.id, name: menuItemVariations.name, item: menuItems.name })
    .from(menuItemVariations)
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariations.menuItemId))
    .where(
      and(eq(menuItemVariations.organizationId, ctx.organizationId), eq(menuItemVariations.id, variationId)),
    );
  return row ?? null;
}

/** Modifiers with their current lines (generic and per-variation). */
export async function listModifiers(db: Db, ctx: OrgContext) {
  const mods = await db
    .select()
    .from(modifiers)
    .where(and(eq(modifiers.organizationId, ctx.organizationId), isNull(modifiers.archivedAt)))
    .orderBy(asc(modifiers.name));
  const lines = await db
    .select({
      modifierId: modifierRecipeLines.modifierId,
      variationId: modifierRecipeLines.menuItemVariationId,
      ingredientId: modifierRecipeLines.ingredientId,
      name: ingredients.name,
      baseUnit: ingredients.baseUnit,
      qtyDeltaBase: modifierRecipeLines.qtyDeltaBase,
    })
    .from(modifierRecipeLines)
    .innerJoin(ingredients, eq(ingredients.id, modifierRecipeLines.ingredientId))
    .where(
      and(
        eq(modifierRecipeLines.organizationId, ctx.organizationId),
        isNull(modifierRecipeLines.effectiveTo),
      ),
    );
  return mods.map((m) => ({ ...m, lines: lines.filter((l) => l.modifierId === m.id) }));
}
