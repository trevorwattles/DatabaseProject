import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { menuItemVariations, menuItems, stockMovements, unmappedPosItems } from "@/db/schema";
import { reconcileCache } from "@/server/ledger";
import { saveModifierLines, saveRecipe } from "@/server/recipes";
import { backfillUnmapped, processOrder } from "@/server/sales";
import { simulateOrders } from "@/server/simulator";
import { toBaseQty } from "@/server/units";
import { minutesAgo, pizzaShop, type Shop } from "./fixtures";

let s: Shop;

/** Net movement qty per ingredient for one order's lines. */
async function usageFor(orderId: string) {
  const rows = await s.client.query<{ ingredient_id: string; qty: string }>(
    `select m.ingredient_id, sum(m.qty_delta)::text as qty
     from stock_movements m join pos_order_lines l on l.id = m.pos_order_line_id
     where l.pos_order_id = $1 group by 1`,
    [orderId],
  );
  return Object.fromEntries(rows.rows.map((r) => [r.ingredient_id, Number(r.qty)]));
}

beforeAll(async () => {
  s = await pizzaShop();
  // Sauce: 1000 ml from 800 g tomatoes + 10 g salt.
  await saveRecipe(s.db, s.ctx, { producesIngredientId: s.i.sauce, yieldQtyBase: 1000 }, [
    { ingredientId: s.i.tomatoes, qtyBase: 800 },
    { ingredientId: s.i.salt, qtyBase: 10 },
  ]);
  // Pizza: 200 g flour, 100 g cheese, 50 ml sauce. Extra cheese: +50 g.
  await saveRecipe(s.db, s.ctx, { menuItemVariationId: s.regular.id }, [
    { ingredientId: s.i.flour, qtyBase: 200 },
    { ingredientId: s.i.cheese, qtyBase: 100 },
    { ingredientId: s.i.sauce, qtyBase: 50 },
  ]);
  await saveModifierLines(s.db, s.ctx, s.extraCheese.id, null, [
    { ingredientId: s.i.cheese, qtyDeltaBase: 50 },
  ]);
});

describe("unit conversion", () => {
  it("converts within a dimension, through packages, and across dimensions", async () => {
    expect((await toBaseQty(s.db, s.ctx, s.i.flour, 2, "lb")).toString()).toBe("907.18474");
    expect((await toBaseQty(s.db, s.ctx, s.i.buns, 2, "case")).toString()).toBe("192");
    // tbsp -> cup (generic volume) -> g (flour-specific): 1/16 cup = 7.5 g
    expect((await toBaseQty(s.db, s.ctx, s.i.flour, 1, "tbsp")).toDecimalPlaces(6).toString()).toBe("7.5");
  });

  it("explains a missing conversion", async () => {
    await expect(toBaseQty(s.db, s.ctx, s.i.cheese, 1, "case")).rejects.toThrow(/No conversion from case to g/);
  });
});

describe("processOrder", () => {
  it("expands recipes, modifiers and sub-recipes into sale movements", async () => {
    const orderId = await s.order(minutesAgo(30), [
      { squareVariationId: "sq-pizza-reg", menuItemVariationId: s.regular.id, quantity: 2,
        modifiers: [{ squareModifierId: "sq-mod-cheese", modifierId: s.extraCheese.id }] },
    ]);
    expect(await processOrder(s.db, s.system, orderId)).toEqual({ movements: 4, unmapped: 0 });

    const usage = await usageFor(orderId);
    expect(usage[s.i.flour]).toBe(-400);
    expect(usage[s.i.cheese]).toBe(-300); // 2 x (100 + 50)
    expect(usage[s.i.tomatoes]).toBe(-80); // 2 x 50 ml / 1000 ml x 800 g
    expect(usage[s.i.salt]).toBe(-1);
    expect(usage[s.i.sauce]).toBeUndefined(); // prepped: expanded, not stocked

    expect((await s.item(s.i.flour))?.onHand).toBe("-400.000000");
  });

  it("applies an order only once", async () => {
    const orderId = await s.order(minutesAgo(29), [{ menuItemVariationId: s.regular.id }]);
    expect(await processOrder(s.db, s.system, orderId)).not.toBeNull();
    expect(await processOrder(s.db, s.system, orderId)).toBeNull();
    expect(await reconcileCache(s.db, s.ctx)).toEqual([]);
  });

  it("maps lines stored before the catalog import by Square id", async () => {
    const orderId = await s.order(minutesAgo(28), [{ squareVariationId: "sq-pizza-reg" }]);
    await processOrder(s.db, s.system, orderId);
    expect((await usageFor(orderId))[s.i.flour]).toBe(-200);
  });

  it("uses the recipe version in effect when the order closed", async () => {
    const changedAt = minutesAgo(20);
    await saveRecipe(s.db, s.ctx, { menuItemVariationId: s.regular.id }, [
      { ingredientId: s.i.flour, qtyBase: 250 },
    ], changedAt);

    const before = await s.order(minutesAgo(25), [{ menuItemVariationId: s.regular.id }]);
    const after = await s.order(minutesAgo(15), [{ menuItemVariationId: s.regular.id }]);
    await processOrder(s.db, s.system, before);
    await processOrder(s.db, s.system, after);

    expect((await usageFor(before))[s.i.flour]).toBe(-200);
    expect((await usageFor(after))[s.i.flour]).toBe(-250);
  });

  it("rejects a prep recipe that uses itself", async () => {
    await expect(
      saveRecipe(s.db, s.ctx, { producesIngredientId: s.i.tomatoes, yieldQtyBase: 1 }, [
        { ingredientId: s.i.sauce, qtyBase: 1 },
      ]),
    ).rejects.toThrow(/uses itself/);
  });
});

describe("unmapped items", () => {
  it("surfaces unmapped sales, then backfills them once mapped", async () => {
    const calzone = { squareVariationId: "sq-calzone", name: "Calzone" };
    await processOrder(s.db, s.system, await s.order(minutesAgo(10), [calzone]));
    await processOrder(s.db, s.system, await s.order(minutesAgo(9), [{ ...calzone, quantity: 2 }]));

    const [item] = await s.db
      .select()
      .from(unmappedPosItems)
      .where(eq(unmappedPosItems.squareObjectId, "sq-calzone"));
    expect(item.timesSold).toBe(3);
    expect(item.kind).toBe("variation");

    // Import it and map a recipe, then backfill.
    const [menuItem] = await s.db
      .insert(menuItems)
      .values({ organizationId: s.org.id, name: "Calzone" })
      .returning();
    const [variation] = await s.db
      .insert(menuItemVariations)
      .values({ organizationId: s.org.id, menuItemId: menuItem.id, name: "Regular", squareVariationId: "sq-calzone" })
      .returning();
    await saveRecipe(s.db, s.ctx, { menuItemVariationId: variation.id }, [
      { ingredientId: s.i.flour, qtyBase: 300 },
    ]);

    expect(await backfillUnmapped(s.db, s.ctx, item.id)).toEqual({ backfilled: 2 });
    // Running it again finds nothing left to backfill.
    expect(await backfillUnmapped(s.db, s.ctx, item.id)).toEqual({ backfilled: 0 });

    const [resolved] = await s.db.select().from(unmappedPosItems).where(eq(unmappedPosItems.id, item.id));
    expect(resolved.resolvedAt).not.toBeNull();
    expect(await reconcileCache(s.db, s.ctx)).toEqual([]);
  });

  it("flags modifiers with no recipe lines", async () => {
    await processOrder(s.db, s.system, await s.order(minutesAgo(5), [
      { menuItemVariationId: s.regular.id, modifiers: [{ squareModifierId: "sq-mod-olives", name: "Olives" }] },
    ]));
    const rows = await s.db
      .select()
      .from(unmappedPosItems)
      .where(eq(unmappedPosItems.squareObjectId, "sq-mod-olives"));
    expect(rows[0]?.kind).toBe("modifier");
  });
});

describe("simulator", () => {
  it("drives the same processing path and keeps the cache in sync with the ledger", async () => {
    const before = (await s.db.select().from(stockMovements)).length;
    const result = await simulateOrders(s.db, s.system, {
      locationId: s.location.id,
      from: minutesAgo(60 * 24 * 2),
      to: minutesAgo(60),
      ordersPerDay: 5,
      seed: 7,
    });
    expect(result.orders).toBe(10);
    expect(result.movements).toBeGreaterThan(0);
    expect((await s.db.select().from(stockMovements)).length).toBe(before + result.movements);
    expect(await reconcileCache(s.db, s.ctx)).toEqual([]);
  });
});
