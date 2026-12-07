// Versioned recipes (principle 4) and usage expansion.
//
// Saving a recipe closes the current version (effective_to = now) and inserts a
// new one, so any past sale re-derives with the version in effect at its
// closed_at. A target's first version starts at -infinity so sales from before
// it was mapped can be backfilled.
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  ingredients,
  modifierRecipeLines,
  recipeLines,
  recipes,
} from "@/db/schema";
import { Decimal, DomainError, execRows, toQty, type Db, type OrgContext } from "./context";

export type RecipeTarget =
  | { menuItemVariationId: string }
  | { producesIngredientId: string; yieldQtyBase: Decimal.Value };

export type RecipeLineInput = {
  ingredientId: string;
  qtyBase: Decimal.Value;
  displayUnit?: string;
};

const MAX_PREP_DEPTH = 10;

/** Save a new recipe version for a menu variation or a prepped ingredient. */
export async function saveRecipe(
  db: Db,
  ctx: OrgContext,
  target: RecipeTarget,
  lines: RecipeLineInput[],
  at: Date = new Date(),
) {
  if (lines.length === 0) throw new DomainError("A recipe needs at least one ingredient");
  const isPrep = "producesIngredientId" in target;

  return db.transaction(async (tx) => {
    const targetFilter = isPrep
      ? eq(recipes.producesIngredientId, target.producesIngredientId)
      : eq(recipes.menuItemVariationId, target.menuItemVariationId);

    // Lock the current version so two saves can't both close it.
    const [current] = await tx
      .select({ id: recipes.id })
      .from(recipes)
      .where(
        and(
          eq(recipes.organizationId, ctx.organizationId),
          targetFilter,
          isNull(recipes.effectiveTo),
        ),
      )
      .for("update");
    const [{ any }] = await tx
      .select({ any: sql<boolean>`count(*) > 0` })
      .from(recipes)
      .where(and(eq(recipes.organizationId, ctx.organizationId), targetFilter));

    if (current) {
      await tx
        .update(recipes)
        .set({ effectiveTo: at })
        .where(eq(recipes.id, current.id));
    }

    const [recipe] = await tx
      .insert(recipes)
      .values({
        organizationId: ctx.organizationId,
        ...(isPrep
          ? {
              producesIngredientId: target.producesIngredientId,
              yieldQtyBase: toQty(target.yieldQtyBase),
            }
          : { menuItemVariationId: target.menuItemVariationId }),
        effectiveFrom: any ? at : sql`'-infinity'::timestamptz`,
      })
      .returning({ id: recipes.id });

    await tx.insert(recipeLines).values(
      lines.map((l) => ({
        organizationId: ctx.organizationId,
        recipeId: recipe.id,
        ingredientId: l.ingredientId,
        qtyBase: toQty(l.qtyBase),
        displayUnit: l.displayUnit,
      })),
    );

    if (isPrep) {
      await tx
        .update(ingredients)
        .set({ isPrepped: true })
        .where(
          and(
            eq(ingredients.organizationId, ctx.organizationId),
            eq(ingredients.id, target.producesIngredientId),
          ),
        );
      await assertNoPrepCycle(tx, ctx, recipe.id, target.producesIngredientId);
    }
    return recipe;
  });
}

/**
 * Recursive CTE: follow current prep recipes down from the new recipe's lines.
 * If we reach the ingredient this recipe produces, it would expand forever.
 */
async function assertNoPrepCycle(
  db: Db,
  ctx: OrgContext,
  recipeId: string,
  producesIngredientId: string,
) {
  const hits = await execRows(db, sql`
    with recursive reach (ingredient_id, depth) as (
      select rl.ingredient_id, 1
      from recipe_lines rl
      where rl.recipe_id = ${recipeId}::uuid
      union all
      select rl.ingredient_id, r.depth + 1
      from reach r
      join recipes p
        on p.organization_id = ${ctx.organizationId}::uuid
       and p.produces_ingredient_id = r.ingredient_id
       and p.effective_to is null
      join recipe_lines rl on rl.recipe_id = p.id
      where r.depth < ${MAX_PREP_DEPTH}
    )
    select 1 as hit from reach where ingredient_id = ${producesIngredientId}::uuid limit 1`);
  if (hits.length > 0) {
    throw new DomainError("This prep recipe uses itself (directly or through another prep recipe)");
  }
}

/**
 * Save how a modifier changes usage, for one variation or (null) for every
 * item. Closes the scope's current lines and inserts new ones.
 */
export async function saveModifierLines(
  db: Db,
  ctx: OrgContext,
  modifierId: string,
  menuItemVariationId: string | null,
  lines: { ingredientId: string; qtyDeltaBase: Decimal.Value }[],
  at: Date = new Date(),
) {
  return db.transaction(async (tx) => {
    const scope = and(
      eq(modifierRecipeLines.organizationId, ctx.organizationId),
      eq(modifierRecipeLines.modifierId, modifierId),
      menuItemVariationId
        ? eq(modifierRecipeLines.menuItemVariationId, menuItemVariationId)
        : isNull(modifierRecipeLines.menuItemVariationId),
    );
    const [{ any }] = await tx
      .select({ any: sql<boolean>`count(*) > 0` })
      .from(modifierRecipeLines)
      .where(scope);
    await tx
      .update(modifierRecipeLines)
      .set({ effectiveTo: at })
      .where(and(scope, isNull(modifierRecipeLines.effectiveTo)));
    if (lines.length === 0) return;
    await tx.insert(modifierRecipeLines).values(
      lines.map((l) => ({
        organizationId: ctx.organizationId,
        modifierId,
        menuItemVariationId,
        ingredientId: l.ingredientId,
        qtyDeltaBase: toQty(l.qtyDeltaBase),
        effectiveFrom: any ? at : sql`'-infinity'::timestamptz`,
      })),
    );
  });
}

// --- Expansion -------------------------------------------------------------

type Window = { from: number | null; to: number | null };
const inEffect = (w: Window, at: number) =>
  (w.from === null || w.from <= at) && (w.to === null || w.to > at);

/** -infinity comes back as null; other times as epoch milliseconds. */
const epochMs = (column: unknown) =>
  sql<string | null>`case when ${column} = '-infinity' then null else extract(epoch from ${column}) * 1000 end`;
const toMs = (v: string | number | null) => (v === null ? null : Number(v));

export type ExpandInput = {
  menuItemVariationId: string;
  quantity: Decimal.Value;
  modifiers: { modifierId: string; quantity: Decimal.Value }[];
  at: Date;
};

export type ExpandResult = {
  /** Ingredient id -> usage in base units (positive). */
  usage: Map<string, Decimal>;
  /** False when the variation had no recipe at `at`. */
  mapped: boolean;
  /** Modifiers that have never been given recipe lines. */
  unmappedModifierIds: string[];
};

/**
 * Every recipe version, modifier line, and prepped flag for an org, loaded
 * once. Expansion is then in memory, so processing many orders (the simulator,
 * a backfill) doesn't query per line.
 */
export async function loadRecipeBook(db: Db, ctx: OrgContext) {
  const recipeRows = await db
    .select({
      id: recipes.id,
      variationId: recipes.menuItemVariationId,
      producesId: recipes.producesIngredientId,
      yieldQtyBase: recipes.yieldQtyBase,
      from: epochMs(recipes.effectiveFrom),
      to: epochMs(recipes.effectiveTo),
    })
    .from(recipes)
    .where(eq(recipes.organizationId, ctx.organizationId));
  const lineRows = await db
    .select({
      recipeId: recipeLines.recipeId,
      ingredientId: recipeLines.ingredientId,
      qtyBase: recipeLines.qtyBase,
    })
    .from(recipeLines)
    .where(eq(recipeLines.organizationId, ctx.organizationId));
  const modRows = await db
    .select({
      modifierId: modifierRecipeLines.modifierId,
      variationId: modifierRecipeLines.menuItemVariationId,
      ingredientId: modifierRecipeLines.ingredientId,
      qtyDeltaBase: modifierRecipeLines.qtyDeltaBase,
      from: epochMs(modifierRecipeLines.effectiveFrom),
      to: epochMs(modifierRecipeLines.effectiveTo),
    })
    .from(modifierRecipeLines)
    .where(eq(modifierRecipeLines.organizationId, ctx.organizationId));
  const prepped = await db
    .select({ id: ingredients.id })
    .from(ingredients)
    .where(
      and(eq(ingredients.organizationId, ctx.organizationId), eq(ingredients.isPrepped, true)),
    );

  const linesByRecipe = new Map<string, { ingredientId: string; qty: Decimal }[]>();
  for (const l of lineRows) {
    const list = linesByRecipe.get(l.recipeId) ?? [];
    list.push({ ingredientId: l.ingredientId, qty: new Decimal(l.qtyBase) });
    linesByRecipe.set(l.recipeId, list);
  }
  const versions = recipeRows.map((r) => ({
    ...r,
    window: { from: toMs(r.from), to: toMs(r.to) },
    lines: linesByRecipe.get(r.id) ?? [],
  }));
  const modLines = modRows.map((m) => ({
    ...m,
    window: { from: toMs(m.from), to: toMs(m.to) },
    qty: new Decimal(m.qtyDeltaBase),
  }));
  const modifiersWithLines = new Set(modLines.map((m) => m.modifierId));
  const preppedIds = new Set(prepped.map((p) => p.id));

  const menuRecipeAt = (variationId: string, at: number) =>
    versions.find((v) => v.variationId === variationId && inEffect(v.window, at));
  const prepRecipeAt = (ingredientId: string, at: number) =>
    versions.find((v) => v.producesId === ingredientId && inEffect(v.window, at));

  function expand(input: ExpandInput): ExpandResult {
    const at = input.at.getTime();
    const usage = new Map<string, Decimal>();
    const add = (id: string, qty: Decimal) =>
      usage.set(id, (usage.get(id) ?? new Decimal(0)).plus(qty));

    const recipe = menuRecipeAt(input.menuItemVariationId, at);
    const lineQty = new Decimal(input.quantity);
    for (const l of recipe?.lines ?? []) add(l.ingredientId, l.qty.times(lineQty));

    // Modifier precedence: lines scoped to this variation win; otherwise the
    // generic lines apply. Usage = qty_delta_base x modifier qty x line qty.
    const unmappedModifierIds: string[] = [];
    for (const m of input.modifiers) {
      if (!modifiersWithLines.has(m.modifierId)) {
        unmappedModifierIds.push(m.modifierId);
        continue;
      }
      const active = modLines.filter(
        (l) => l.modifierId === m.modifierId && inEffect(l.window, at),
      );
      const scoped = active.filter((l) => l.variationId === input.menuItemVariationId);
      const applied = scoped.length > 0 ? scoped : active.filter((l) => l.variationId === null);
      for (const l of applied) {
        add(l.ingredientId, l.qty.times(m.quantity).times(lineQty));
      }
    }

    // Sub-recipes: replace prepped ingredients with their prep recipe's raw
    // ingredients, scaled by yield. A prepped ingredient with no prep recipe
    // in effect stays as itself.
    for (let depth = 0; depth < MAX_PREP_DEPTH; depth++) {
      const expandable = [...usage.keys()].filter(
        (id) => preppedIds.has(id) && prepRecipeAt(id, at),
      );
      if (expandable.length === 0) break;
      for (const id of expandable) {
        const prep = prepRecipeAt(id, at)!;
        const scale = usage.get(id)!.div(prep.yieldQtyBase!);
        usage.delete(id);
        for (const l of prep.lines) add(l.ingredientId, l.qty.times(scale));
      }
    }

    // "No onion" can't take usage below zero.
    for (const [id, qty] of usage) if (qty.lte(0)) usage.delete(id);

    return { usage, mapped: Boolean(recipe), unmappedModifierIds };
  }

  return { expand, hasRecipeHistory: (variationId: string) =>
    versions.some((v) => v.variationId === variationId) };
}

export type RecipeBook = Awaited<ReturnType<typeof loadRecipeBook>>;
