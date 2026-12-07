import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { stockMovements } from "@/db/schema";
import { reconcileCache, voidMovement } from "@/server/ledger";
import { saveRecipe } from "@/server/recipes";
import { processOrder } from "@/server/sales";
import { recordCountLine, startCount, submitCount, varianceReport } from "@/server/counts";
import { logWaste, voidWaste } from "@/server/waste";
import { minutesAgo, pizzaShop, type Shop } from "./fixtures";

let s: Shop;
let regularCountId: string;

beforeAll(async () => {
  s = await pizzaShop();
  await saveRecipe(s.db, s.ctx, { menuItemVariationId: s.regular.id }, [
    { ingredientId: s.i.flour, qtyBase: 200 },
    { ingredientId: s.i.cheese, qtyBase: 100 },
  ]);
});

describe("opening count", () => {
  it("writes opening balances and seeds avg cost from the preferred supplier", async () => {
    const count = await startCount(s.db, s.ctx, s.location.id);
    expect(count.kind).toBe("opening");
    // Resuming returns the same draft.
    expect((await startCount(s.db, s.ctx, s.location.id)).id).toBe(count.id);

    await recordCountLine(s.db, s.ctx, count.id, s.i.flour, 10, "kg");
    await recordCountLine(s.db, s.ctx, count.id, s.i.cheese, 5000, "g");
    await submitCount(s.db, s.ctx, count.id, { at: minutesAgo(300) });

    const flour = await s.item(s.i.flour);
    expect(flour?.onHand).toBe("10000.000000");
    expect(flour?.avgCost).toBe("0.000800"); // $20 / 25,000 g
    expect((await s.item(s.i.cheese))?.avgCost).toBe("0.006000");

    await expect(recordCountLine(s.db, s.ctx, count.id, s.i.flour, 1, "kg")).rejects.toThrow(/already submitted/);
  });
});

describe("waste", () => {
  it("logs waste in any unit and voids it", async () => {
    await logWaste(s.db, s.ctx, {
      locationId: s.location.id,
      target: { ingredientId: s.i.cheese },
      enteredQty: 500,
      enteredUnit: "g",
      reason: "dropped",
      loggedAt: minutesAgo(150),
    });
    const mistake = await logWaste(s.db, s.ctx, {
      locationId: s.location.id,
      target: { ingredientId: s.i.flour },
      enteredQty: 200,
      enteredUnit: "g",
      reason: "spoiled",
      loggedAt: minutesAgo(140),
    });
    await voidWaste(s.db, s.ctx, mistake.id);
    await expect(voidWaste(s.db, s.ctx, mistake.id)).rejects.toThrow(/already voided/);

    expect((await s.item(s.i.flour))?.onHand).toBe("10000.000000");
    expect((await s.item(s.i.cheese))?.onHand).toBe("4500.000000");
  });
});

describe("regular count and variance", () => {
  it("computes variance against the ledger and adjusts on-hand", async () => {
    // 10 pizzas: -2000 g flour, -1000 g cheese.
    await processOrder(s.db, s.system, await s.order(minutesAgo(200), [
      { menuItemVariationId: s.regular.id, quantity: 10 },
    ]));

    const count = await startCount(s.db, s.ctx, s.location.id);
    expect(count.kind).toBe("regular");
    regularCountId = count.id;
    await recordCountLine(s.db, s.ctx, count.id, s.i.flour, 7.5, "kg"); // expected 8000
    await recordCountLine(s.db, s.ctx, count.id, s.i.cheese, 3400, "g"); // expected 3500

    let drained = false;
    await submitCount(s.db, s.ctx, count.id, {
      at: minutesAgo(100),
      drainPending: async () => { drained = true; },
    });
    expect(drained).toBe(true);

    const report = await varianceReport(s.db, s.ctx, count.id);
    expect(report.totals.varianceCost).toBe("-1.0000"); // -500 g x 0.0008 + -100 g x 0.006
    const [cheese, flour] = report.rows; // sorted by $ impact
    expect(cheese.name).toBe("Mozzarella");
    expect(cheese).toMatchObject({
      startQty: "5000.000000",
      sales: "1000.000000",
      waste: "500.000000",
      expectedQty: "3500.000000",
      countedQty: "3400.000000",
      varianceQty: "-100.000000",
      varianceCost: "-0.6000",
    });
    expect(flour).toMatchObject({
      sales: "2000.000000",
      waste: "200.000000", // the mistaken entry...
      voids: "200.000000", // ...and its void
      varianceQty: "-500.000000",
      varianceCost: "-0.4000",
    });
    expect(flour.varianceRate).toBe(-0.2273); // -500 / (2000 + 200)

    // The shelf is now the truth.
    expect((await s.item(s.i.flour))?.onHand).toBe("7500.000000");
    expect(await reconcileCache(s.db, s.ctx)).toEqual([]);
  });

  it("locks movements before the last count against voids", async () => {
    const [sale] = await s.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.movementType, "sale"))
      .limit(1);
    await expect(voidMovement(s.db, s.ctx, sale.id)).rejects.toThrow(/before the last submitted count/);
  });

  it("can waste a whole dish through its recipe", async () => {
    await logWaste(s.db, s.ctx, {
      locationId: s.location.id,
      target: { menuItemVariationId: s.regular.id },
      enteredQty: 1,
      enteredUnit: "each",
      reason: "burnt",
    });
    expect((await s.item(s.i.flour))?.onHand).toBe("7300.000000");
    expect((await s.item(s.i.cheese))?.onHand).toBe("3300.000000");
  });

  it("refuses variance for the opening count", async () => {
    expect(regularCountId).toBeTruthy();
    const opening = (await s.client.query<{ id: string }>(
      `select id from inventory_counts where kind = 'opening'`,
    )).rows[0];
    await expect(varianceReport(s.db, s.ctx, opening.id)).rejects.toThrow(/Opening counts/);
  });
});
