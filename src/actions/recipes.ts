"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { runAction, str, type ActionState } from "@/lib/action";
import { requireRole } from "@/lib/session";
import type { Db, OrgContext } from "@/server/context";
import { DomainError } from "@/server/context";
import { saveModifierLines, saveRecipe } from "@/server/recipes";
import { toBaseQty } from "@/server/units";

/** Rows named ingredient_N / qty_N / unit_N, converted to base units. */
async function parseLines(db: Db, ctx: OrgContext, form: FormData, signed = false) {
  const rows: { ingredientId: string; qtyBase: string; displayUnit: string }[] = [];
  for (let n = 0; n < 40; n++) {
    const ingredientId = str(form, `ingredient_${n}`);
    const qty = str(form, `qty_${n}`);
    if (!ingredientId || !qty) continue;
    const unit = str(form, `unit_${n}`);
    const base = await toBaseQty(db, ctx, ingredientId, qty, unit);
    if (!signed && base.lte(0)) throw new DomainError("Quantities must be more than 0");
    if (rows.some((r) => r.ingredientId === ingredientId))
      throw new DomainError("Each ingredient can appear once; combine the rows");
    rows.push({ ingredientId, qtyBase: base.toString(), displayUnit: unit });
  }
  return rows;
}

export async function saveMenuRecipeAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    const lines = await parseLines(db, ctx, form);
    await saveRecipe(db, ctx, { menuItemVariationId: str(form, "variationId") }, lines);
    refresh();
    return "Saved as a new recipe version";
  });
}

export async function savePrepRecipeAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    const ingredientId = str(form, "ingredientId");
    const yieldBase = await toBaseQty(db, ctx, ingredientId, str(form, "yieldQty"), str(form, "yieldUnit"));
    const lines = await parseLines(db, ctx, form);
    await saveRecipe(db, ctx, { producesIngredientId: ingredientId, yieldQtyBase: yieldBase }, lines);
    refresh();
    return "Prep recipe saved";
  });
}

export async function saveModifierAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    const lines = await parseLines(db, ctx, form, true);
    await saveModifierLines(
      db,
      ctx,
      str(form, "modifierId"),
      str(form, "variationId") || null,
      lines.map((l) => ({ ingredientId: l.ingredientId, qtyDeltaBase: l.qtyBase })),
    );
    refresh();
    return "Modifier saved";
  });
}
