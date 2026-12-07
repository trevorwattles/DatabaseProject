import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { inventoryItems, purchaseOrderLines, purchaseOrders, stockMovements } from "@/db/schema";
import { ensureInventoryItems, reconcileCache } from "@/server/ledger";
import { receiveDelivery, runReorderCheck, sendPurchaseOrder } from "@/server/purchasing";
import { inventorySummary } from "@/server/dashboard";
import { pizzaShop, type Shop } from "./fixtures";

let s: Shop;
let poId: string;
let flourLineId: string;
let cheeseLineId: string;

beforeAll(async () => {
  s = await pizzaShop();
  await ensureInventoryItems(s.db, s.ctx, s.location.id, [s.i.flour, s.i.cheese]);
  await s.db.update(inventoryItems).set({ parLevel: "50000", reorderPoint: "20000" })
    .where(eq(inventoryItems.ingredientId, s.i.flour));
  await s.db.update(inventoryItems).set({ parLevel: "10000", reorderPoint: "4000" })
    .where(eq(inventoryItems.ingredientId, s.i.cheese));
});

describe("reorder check", () => {
  it("drafts one PO per supplier with enough packs to reach par", async () => {
    const result = await runReorderCheck(s.db, s.ctx, s.location.id);
    expect(result.purchaseOrderIds).toHaveLength(1);
    poId = result.purchaseOrderIds[0];

    const lines = await s.db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, poId));
    const flour = lines.find((l) => l.ingredientId === s.i.flour)!;
    const cheese = lines.find((l) => l.ingredientId === s.i.cheese)!;
    expect(flour.qtyPacks).toBe("2.000000"); // 50,000 g / 25,000 g sacks
    expect(cheese.qtyPacks).toBe("2.000000"); // 10,000 g / 5,000 g blocks
    flourLineId = flour.id;
    cheeseLineId = cheese.id;

    const summary = await inventorySummary(s.db, s.ctx, s.location.id);
    expect(summary.totals.lowCount).toBe(2);
    expect(summary.items.find((i) => i.ingredientId === s.i.flour)?.onOrder).toBe("50000.000000");
  });

  it("counts what's already on order, so re-running adds nothing", async () => {
    expect((await runReorderCheck(s.db, s.ctx, s.location.id)).linesAdded).toBe(0);
  });

  it("sends the draft", async () => {
    const po = await sendPurchaseOrder(s.db, s.ctx, poId);
    expect(po.status).toBe("sent");
    expect(po.expectedOn).not.toBeNull();
    await expect(sendPurchaseOrder(s.db, s.ctx, poId)).rejects.toThrow(/Only a draft/);
  });
});

describe("receiving", () => {
  it("resets avg cost when on-hand was zero, and ignores a double submit", async () => {
    const receipt = {
      locationId: s.location.id,
      supplierId: s.supplier.id,
      purchaseOrderId: poId,
      idempotencyKey: randomUUID(),
      lines: [{ ingredientId: s.i.flour, purchaseOrderLineId: flourLineId, qtyPacks: 1, qtyBase: 25000, lineTotal: 22 }],
    };
    expect((await receiveDelivery(s.db, s.ctx, receipt)).duplicate).toBe(false);
    expect((await receiveDelivery(s.db, s.ctx, receipt)).duplicate).toBe(true);

    const flour = await s.item(s.i.flour);
    expect(flour?.onHand).toBe("25000.000000");
    expect(flour?.avgCost).toBe("0.000880");

    const [po] = await s.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId));
    expect(po.status).toBe("partially_received");
  });

  it("updates weighted average cost and closes the PO when everything arrives", async () => {
    await receiveDelivery(s.db, s.ctx, {
      locationId: s.location.id,
      supplierId: s.supplier.id,
      purchaseOrderId: poId,
      idempotencyKey: randomUUID(),
      lines: [
        { ingredientId: s.i.flour, purchaseOrderLineId: flourLineId, qtyPacks: 1, qtyBase: 25000, lineTotal: 18 },
        { ingredientId: s.i.cheese, purchaseOrderLineId: cheeseLineId, qtyPacks: 2, qtyBase: 10000, lineTotal: 60 },
      ],
    });

    // (25,000 x 0.00088 + 25,000 x 0.00072) / 50,000
    expect((await s.item(s.i.flour))?.avgCost).toBe("0.000800");
    expect((await s.item(s.i.cheese))?.avgCost).toBe("0.006000");

    const [po] = await s.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId));
    expect(po.status).toBe("received");

    // Each delivery movement keeps its own receipt cost.
    const deliveries = await s.db.select().from(stockMovements).where(eq(stockMovements.movementType, "delivery"));
    expect(deliveries.map((d) => d.unitCost).sort()).toEqual(["0.000720", "0.000880", "0.006000"]);
    expect(await reconcileCache(s.db, s.ctx)).toEqual([]);
  });

  it("drafts nothing once stock is back at par", async () => {
    expect((await runReorderCheck(s.db, s.ctx, s.location.id)).linesAdded).toBe(0);
  });
});
