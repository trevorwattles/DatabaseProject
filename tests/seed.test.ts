import { describe, expect, it } from "vitest";
import type { Db } from "@/server/context";
import { inventorySummary } from "@/server/dashboard";
import { reconcileCache } from "@/server/ledger";
import { varianceReport } from "@/server/counts";
import { seedDemo } from "@/server/seed";
import { createTestDb } from "./test-db";

describe("demo seed", () => {
  it("builds weeks of consistent history with mozzarella loss", async () => {
    const { client, db: pglite } = await createTestDb();
    const db = pglite as unknown as Db;
    const r = await seedDemo(db, { ownerEmail: "demo@example.com", weeks: 2, ordersPerDay: 30 });
    const ctx = { organizationId: r.organizationId, userId: r.userId };

    expect(await reconcileCache(db, ctx)).toEqual([]);

    const counts = (await client.query<{ id: string }>(
      `select id from inventory_counts where kind = 'regular' and status = 'submitted' order by counted_at`,
    )).rows;
    expect(counts.length).toBe(2);

    const report = await varianceReport(db, ctx, counts[1].id);
    expect(report.rows[0].name).toBe("Mozzarella"); // biggest $ loss
    expect(report.rows[0].varianceRate).toBeCloseTo(-0.08, 2);

    const summary = await inventorySummary(db, ctx, r.locationId);
    expect(summary.unmapped.map((u) => u.name)).toEqual(["Seasonal special (Regular)"]);
    const received = (await client.query(`select 1 from receipts`)).rows.length;
    expect(received).toBeGreaterThan(0);
  }, 120_000);
});
