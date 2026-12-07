"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { optStr, runAction, str, type ActionState } from "@/lib/action";
import { requireRole } from "@/lib/session";
import {
  addConversion,
  addSupplierItem,
  createIngredient,
  createMenuItem,
  createModifier,
  createSupplier,
  updateStockSettings,
} from "@/server/catalog";

export async function addIngredientAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx, location } = await requireRole("manager");
    await createIngredient(db, ctx, location.id, {
      name: str(form, "name"),
      baseUnit: str(form, "baseUnit"),
      category: optStr(form, "category"),
    });
    refresh();
    return "Ingredient added";
  });
}

export async function saveStockSettingsAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx, location } = await requireRole("manager");
    await updateStockSettings(db, ctx, location.id, str(form, "ingredientId"), {
      countUnit: str(form, "countUnit"),
      parLevel: str(form, "parLevel") || "0",
      reorderPoint: str(form, "reorderPoint") || "0",
    });
    refresh();
    return "Stock levels saved";
  });
}

export async function addConversionAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    await addConversion(db, ctx, {
      ingredientId: str(form, "ingredientId"),
      fromQty: str(form, "fromQty") || "1",
      fromUnit: str(form, "fromUnit"),
      toQty: str(form, "toQty"),
      toUnit: str(form, "toUnit"),
    });
    refresh();
    return "Conversion added";
  });
}

export async function addSupplierAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    await createSupplier(db, ctx, {
      name: str(form, "name"),
      email: optStr(form, "email"),
      leadTimeDays: Number(str(form, "leadTimeDays") || "1"),
    });
    refresh();
    return "Supplier added";
  });
}

export async function addSupplierItemAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    await addSupplierItem(db, ctx, {
      supplierId: str(form, "supplierId"),
      ingredientId: str(form, "ingredientId"),
      sku: optStr(form, "sku"),
      packLabel: str(form, "packLabel"),
      packQty: str(form, "packQty"),
      packUnit: str(form, "packUnit"),
      packPrice: str(form, "packPrice"),
      isPreferred: form.get("isPreferred") === "on",
    });
    refresh();
    return "Pack added";
  });
}

export async function addMenuItemAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    const names = str(form, "variations").split(",").map((v) => v.trim()).filter(Boolean);
    await createMenuItem(db, ctx, {
      name: str(form, "name"),
      category: optStr(form, "category"),
      variations: names.map((name) => ({ name })),
    });
    refresh();
    return "Menu item added";
  });
}

export async function addModifierAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    await createModifier(db, ctx, str(form, "name"));
    refresh();
    return "Modifier added";
  });
}
