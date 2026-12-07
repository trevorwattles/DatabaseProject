// Dropdown data shared by several pages.
import { db } from "@/db";
import type { IngredientOption } from "@/components/ingredient-picker";
import { listIngredients, listMenu, unitOptions } from "@/server/catalog";
import type { OrgContext } from "@/server/context";

export async function ingredientOptions(ctx: OrgContext, locationId: string, opts: { includePrepped?: boolean } = {}) {
  const [ings, units] = await Promise.all([listIngredients(db, ctx, locationId), unitOptions(db, ctx)]);
  return ings
    .filter((i) => opts.includePrepped !== false || !i.isPrepped)
    .map<IngredientOption>((i) => ({
      id: i.id,
      name: i.name,
      units: units.get(i.id) ?? [i.baseUnit],
      defaultUnit: i.countUnit ?? i.baseUnit,
    }));
}

export async function dishOptions(ctx: OrgContext) {
  const menu = await listMenu(db, ctx);
  return menu
    .filter((m) => m.mapped)
    .map((m) => ({ value: `dish:${m.variationId}`, label: `${m.item} (${m.variation})` }));
}
