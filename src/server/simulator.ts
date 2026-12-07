// Sales simulator: writes fake orders as raw POS rows, then sends each through
// processOrder, the same path as a real Square webhook.
import { and, eq, isNull, isNotNull, sql } from "drizzle-orm";
import {
  menuItems,
  menuItemVariations,
  modifiers,
  posOrderLineModifiers,
  posOrderLines,
  posOrders,
} from "@/db/schema";
import type { Db, OrgContext } from "./context";
import { preloadForOrders, processOrder } from "./sales";

/** Small seeded PRNG (mulberry32), so a seed always makes the same history. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SimulateInput = {
  locationId: string;
  from: Date;
  to: Date;
  ordersPerDay: number;
  seed?: number;
  /** Chance each line gets each modifier. */
  modifierRate?: number;
};

export async function simulateOrders(db: Db, ctx: OrgContext, input: SimulateInput) {
  const random = rng(input.seed ?? 1);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];

  const variations = await db
    .select({
      id: menuItemVariations.id,
      squareId: menuItemVariations.squareVariationId,
      // Square names a line "Item (Variation)".
      name: sql<string>`${menuItems.name} || ' (' || ${menuItemVariations.name} || ')'`,
    })
    .from(menuItemVariations)
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariations.menuItemId))
    .where(
      and(
        eq(menuItemVariations.organizationId, ctx.organizationId),
        isNull(menuItemVariations.archivedAt),
        isNotNull(menuItemVariations.squareVariationId),
      ),
    );
  const mods = await db
    .select({ id: modifiers.id, squareId: modifiers.squareModifierId, name: modifiers.name })
    .from(modifiers)
    .where(and(eq(modifiers.organizationId, ctx.organizationId), isNull(modifiers.archivedAt)));
  if (variations.length === 0) return { orders: 0, movements: 0 };

  const preloaded = await preloadForOrders(db, ctx);
  const dayMs = 86_400_000;
  const days = Math.max(1, Math.round((input.to.getTime() - input.from.getTime()) / dayMs));
  const total = days * input.ordersPerDay;
  let movements = 0;

  for (let i = 0; i < total; i++) {
    const closedAt = new Date(
      input.from.getTime() + random() * (input.to.getTime() - input.from.getTime()),
    );
    const squareOrderId = `sim-${input.seed ?? 1}-${closedAt.getTime()}-${i}`;
    const lines = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, n) => {
      const v = pick(variations);
      return {
        uid: `${squareOrderId}-l${n}`,
        variation: v,
        quantity: random() < 0.85 ? 1 : 2,
        mods: mods.filter(() => random() < (input.modifierRate ?? 0.15)),
      };
    });

    const orderId = await db.transaction(async (tx) => {
      const [order] = await tx
        .insert(posOrders)
        .values({
          organizationId: ctx.organizationId,
          locationId: input.locationId,
          squareOrderId,
          state: "COMPLETED",
          squareVersion: 1,
          closedAt,
          raw: { simulated: true, seed: input.seed ?? 1 },
        })
        .returning({ id: posOrders.id });
      const inserted = await tx
        .insert(posOrderLines)
        .values(
          lines.map((l) => ({
            organizationId: ctx.organizationId,
            posOrderId: order.id,
            squareLineUid: l.uid,
            squareVariationId: l.variation.squareId,
            menuItemVariationId: l.variation.id,
            name: l.variation.name,
            quantity: String(l.quantity),
          })),
        )
        .returning({ id: posOrderLines.id, uid: posOrderLines.squareLineUid });
      const modRows = lines.flatMap((l) => {
        const lineId = inserted.find((x) => x.uid === l.uid)!.id;
        return l.mods.map((m, k) => ({
          organizationId: ctx.organizationId,
          posOrderLineId: lineId,
          squareModifierUid: `${l.uid}-m${k}`,
          squareModifierId: m.squareId,
          modifierId: m.id,
          name: m.name,
          quantity: "1",
        }));
      });
      if (modRows.length) await tx.insert(posOrderLineModifiers).values(modRows);
      return order.id;
    });

    const result = await processOrder(db, ctx, orderId, preloaded);
    movements += result?.movements ?? 0;
  }
  return { orders: total, movements };
}
