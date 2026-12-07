"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { optStr, runAction, str, type ActionState } from "@/lib/action";
import { requireMember, requireRole } from "@/lib/session";
import { DomainError } from "@/server/context";
import { recordCountLine, startCount, submitCount } from "@/server/counts";
import { receiveDelivery, runReorderCheck, sendPurchaseOrder } from "@/server/purchasing";
import { backfillUnmapped } from "@/server/sales";
import { simulateOrders } from "@/server/simulator";
import { logWaste, voidWaste, type WasteInput } from "@/server/waste";

export async function logWasteAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx, location } = await requireMember();
    const [kind, id] = str(form, "target").split(":");
    if (!id) throw new DomainError("Pick what was wasted");
    await logWaste(db, ctx, {
      locationId: location.id,
      target: kind === "dish" ? { menuItemVariationId: id } : { ingredientId: id },
      enteredQty: str(form, "qty"),
      enteredUnit: kind === "dish" ? "each" : str(form, "unit"),
      reason: str(form, "reason") as WasteInput["reason"],
      notes: optStr(form, "notes"),
    });
    refresh();
    return "Waste logged";
  });
}

export async function voidWasteAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    await voidWaste(db, ctx, str(form, "wasteLogId"));
    refresh();
    return "Voided";
  });
}

export async function startCountAction() {
  const { ctx, location } = await requireMember();
  const count = await startCount(db, ctx, location.id);
  redirect(`/counts/${count.id}`);
}

/** Saves every filled-in line; with intent=submit, also submits the count. */
export async function saveCountAction(_: ActionState, form: FormData) {
  const countId = str(form, "countId");
  const submit = str(form, "intent") === "submit";
  const result = await runAction(async () => {
    const { ctx } = await requireMember();
    let saved = 0;
    for (const [key, value] of form.entries()) {
      if (!key.startsWith("qty_") || String(value).trim() === "") continue;
      const ingredientId = key.slice(4);
      await recordCountLine(db, ctx, countId, ingredientId, String(value).trim(), str(form, `unit_${ingredientId}`));
      saved++;
    }
    if (submit) {
      // Webhook processing isn't built yet; when it is, drain this location's
      // pending events here so expected includes every sale up to now.
      await submitCount(db, ctx, countId, { drainPending: async () => {} });
      return "Submitted";
    }
    refresh();
    return `Saved ${saved} item${saved === 1 ? "" : "s"}`;
  });
  if (submit && result?.ok) redirect(`/counts/${countId}/report`);
  return result;
}

export async function backfillAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    const result = await backfillUnmapped(db, ctx, str(form, "unmappedId"));
    refresh();
    return result?.backfilled ? `Backfilled ${result.backfilled} movements` : "Marked resolved";
  });
}

export async function reorderCheckAction(_: ActionState, form: FormData) {
  void form;
  return runAction(async () => {
    const { ctx, location } = await requireRole("manager");
    const result = await runReorderCheck(db, ctx, location.id);
    refresh();
    return result.linesAdded
      ? `Added ${result.linesAdded} line${result.linesAdded === 1 ? "" : "s"} to draft orders`
      : "Nothing needs ordering";
  });
}

export async function sendPoAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx } = await requireRole("manager");
    await sendPurchaseOrder(db, ctx, str(form, "purchaseOrderId"));
    refresh();
    return "Marked as sent";
  });
}

export async function receiveAction(_: ActionState, form: FormData) {
  const poId = str(form, "purchaseOrderId");
  const result = await runAction(async () => {
    const { ctx, location } = await requireRole("manager");
    const lines = [];
    for (const [key, value] of form.entries()) {
      if (!key.startsWith("packs_") || Number(value) <= 0) continue;
      const lineId = key.slice(6);
      const packs = String(value);
      lines.push({
        purchaseOrderLineId: lineId,
        ingredientId: str(form, `ingredient_${lineId}`),
        qtyPacks: packs,
        qtyBase: (Number(packs) * Number(str(form, `packbase_${lineId}`))).toString(),
        lineTotal: str(form, `total_${lineId}`),
      });
    }
    if (lines.length === 0) throw new DomainError("Enter what arrived");
    const r = await receiveDelivery(db, ctx, {
      locationId: location.id,
      supplierId: str(form, "supplierId"),
      purchaseOrderId: poId,
      idempotencyKey: str(form, "idempotencyKey"),
      lines,
    });
    return r.duplicate ? "Already received" : "Received";
  });
  if (result?.ok) redirect(`/orders/${poId}`);
  return result;
}

/** Demo helper: simulate today's sales so far through the real order path. */
export async function simulateSalesAction(_: ActionState, form: FormData) {
  return runAction(async () => {
    const { ctx, location } = await requireRole("manager");
    const hours = Number(str(form, "hours") || "3");
    const to = new Date();
    const from = new Date(to.getTime() - hours * 3600_000);
    const result = await simulateOrders(db, { ...ctx, userId: null }, {
      locationId: location.id,
      from,
      to,
      ordersPerDay: Math.max(1, Math.round(5 * hours)),
      seed: Date.now() % 100000,
    });
    refresh();
    return `Simulated ${result.orders} orders`;
  });
}
