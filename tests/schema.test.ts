// Schema-level tests for the data-design principles in CLAUDE.md.
// These use raw SQL on purpose: the database itself must enforce these rules,
// no matter what application code does.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, q } from "./test-db";

let client: PGlite;

// One fixture org; ids are filled in beforeAll.
const ids = {} as {
  org: string;
  otherOrg: string;
  user: string;
  location: string;
  otherLocation: string;
  flour: string;
  order: string;
  line: string;
  line2: string;
};

/** Insert a row and return its id. */
async function insert(sql: string, params: unknown[] = []) {
  const [row] = await q<{ id: string }>(client, `${sql} RETURNING id`, params);
  return row.id;
}

/** A sale movement for one order line (100 g of flour unless overridden). */
function sale(lineId: string, qtyDelta = "-100") {
  return q<{ id: string }>(
    client,
    `INSERT INTO stock_movements
       (organization_id, location_id, ingredient_id, qty_delta, movement_type,
        pos_order_line_id, unit_cost, occurred_at)
     VALUES ($1, $2, $3, $4, 'sale', $5, 0.002, now())
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [ids.org, ids.location, ids.flour, qtyDelta, lineId],
  );
}

beforeAll(async () => {
  ({ client } = await createTestDb());

  ids.org = await insert(`INSERT INTO organizations (name) VALUES ('Cafe A')`);
  ids.otherOrg = await insert(`INSERT INTO organizations (name) VALUES ('Cafe B')`);
  ids.user = await insert(`INSERT INTO users (email) VALUES ('owner@example.com')`);
  await q(client, `INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, 'owner')`, [ids.org, ids.user]);
  ids.location = await insert(`INSERT INTO locations (organization_id, name) VALUES ($1, 'Main')`, [ids.org]);
  ids.otherLocation = await insert(`INSERT INTO locations (organization_id, name) VALUES ($1, 'B Main')`, [ids.otherOrg]);
  ids.flour = await insert(`INSERT INTO ingredients (organization_id, name, base_unit) VALUES ($1, 'Flour', 'g')`, [ids.org]);
  await q(client, `INSERT INTO inventory_items (organization_id, location_id, ingredient_id, count_unit) VALUES ($1, $2, $3, 'lb')`, [ids.org, ids.location, ids.flour]);
  ids.order = await insert(
    `INSERT INTO pos_orders (organization_id, location_id, square_order_id, state, square_version, closed_at, raw)
     VALUES ($1, $2, 'sq-order-1', 'COMPLETED', 1, now(), '{}')`,
    [ids.org, ids.location],
  );
  ids.line = await insert(
    `INSERT INTO pos_order_lines (organization_id, pos_order_id, square_line_uid, name, quantity)
     VALUES ($1, $2, 'uid-1', 'Bread', 1)`,
    [ids.org, ids.order],
  );
  ids.line2 = await insert(
    `INSERT INTO pos_order_lines (organization_id, pos_order_id, square_line_uid, name, quantity)
     VALUES ($1, $2, 'uid-2', 'Bread', 1)`,
    [ids.org, ids.order],
  );
});

afterAll(async () => {
  await client?.close();
});

describe("units", () => {
  it("seeds the unit catalog with generic factors", async () => {
    const [lb] = await q<{ to_dimension_base: string }>(client, `SELECT to_dimension_base FROM units WHERE code = 'lb'`);
    expect(lb.to_dimension_base).toBe("453.592370000000");
  });

  it("requires package units to have no generic factor", async () => {
    await expect(q(client, `INSERT INTO units VALUES ('crate', 'package', 10)`)).rejects.toThrow(/units_factor_ck/);
  });
});

describe("stock_movements ledger", () => {
  it("is idempotent per (order line, ingredient)", async () => {
    expect(await sale(ids.line)).toHaveLength(1);
    // A webhook retry inserts nothing, so the on_hand cache is not touched twice.
    expect(await sale(ids.line)).toHaveLength(0);
  });

  it("rejects UPDATE, DELETE and TRUNCATE", async () => {
    await expect(q(client, `UPDATE stock_movements SET qty_delta = -1`)).rejects.toThrow(/append-only/);
    await expect(q(client, `DELETE FROM stock_movements`)).rejects.toThrow(/append-only/);
    await expect(q(client, `TRUNCATE stock_movements`)).rejects.toThrow(/append-only/);
  });

  it("enforces the sign for each movement type", async () => {
    await expect(sale(ids.line2, "100")).rejects.toThrow(/stock_movements_type_source_ck/);
  });

  it("requires exactly one source (exclusive arc)", async () => {
    const [m] = await q<{ id: string }>(client, `SELECT id FROM stock_movements LIMIT 1`);
    await expect(
      q(
        client,
        `INSERT INTO stock_movements (organization_id, location_id, ingredient_id, qty_delta, movement_type,
           pos_order_line_id, voids_movement_id, unit_cost, occurred_at)
         VALUES ($1, $2, $3, -1, 'sale', $4, $5, 0, now())`,
        [ids.org, ids.location, ids.flour, ids.line2, m.id],
      ),
    ).rejects.toThrow(/stock_movements_one_source_ck/);
  });

  it("requires an inventory_items row for the location and ingredient", async () => {
    const sugar = await insert(`INSERT INTO ingredients (organization_id, name, base_unit) VALUES ($1, 'Sugar', 'g')`, [ids.org]);
    await expect(
      q(
        client,
        `INSERT INTO stock_movements (organization_id, location_id, ingredient_id, qty_delta, movement_type,
           pos_order_line_id, unit_cost, occurred_at)
         VALUES ($1, $2, $3, -1, 'sale', $4, 0, now())`,
        [ids.org, ids.location, sugar, ids.line2],
      ),
    ).rejects.toThrow(/stock_movements_inventory_item_fk/);
  });

  describe("voids", () => {
    const voidOf = (targetId: string, qtyDelta: string) =>
      q<{ id: string }>(
        client,
        `INSERT INTO stock_movements (organization_id, location_id, ingredient_id, qty_delta, movement_type,
           voids_movement_id, unit_cost, occurred_at)
         VALUES ($1, $2, $3, $4, 'void', $5, 0.002, now())
         RETURNING id`,
        [ids.org, ids.location, ids.flour, qtyDelta, targetId],
      );

    it("must exactly reverse the target", async () => {
      const [m] = await sale(ids.line2, "-40");
      await expect(voidOf(m.id, "30")).rejects.toThrow(/must reverse/);

      const [v] = await voidOf(m.id, "40");
      expect(v.id).toBeTruthy();

      const [{ sum }] = await q<{ sum: string }>(
        client,
        `SELECT sum(qty_delta) FROM stock_movements WHERE pos_order_line_id = $1 OR voids_movement_id = $2`,
        [ids.line2, m.id],
      );
      expect(Number(sum)).toBe(0);

      // A movement can only be voided once.
      await expect(voidOf(m.id, "40")).rejects.toThrow(/stock_movements_void_uk/);
      // And a void can't be voided.
      await expect(voidOf(v.id, "-40")).rejects.toThrow(/cannot void a void/);
    });
  });
});

describe("tenancy", () => {
  it("blocks references to another organization's rows", async () => {
    // Org A's ingredient stocked at org B's location.
    await expect(
      q(
        client,
        `INSERT INTO inventory_items (organization_id, location_id, ingredient_id, count_unit) VALUES ($1, $2, $3, 'g')`,
        [ids.org, ids.otherLocation, ids.flour],
      ),
    ).rejects.toThrow(/inventory_items_location_fk/);
  });

  it("requires actors to be members of the row's organization", async () => {
    const outsider = await insert(`INSERT INTO users (email) VALUES ('outsider@example.com')`);
    await expect(
      q(
        client,
        `INSERT INTO waste_logs (organization_id, location_id, ingredient_id, entered_qty, entered_unit, reason, logged_by)
         VALUES ($1, $2, $3, 1, 'lb', 'dropped', $4)`,
        [ids.org, ids.location, ids.flour, outsider],
      ),
    ).rejects.toThrow(/waste_logs_logged_by_fk/);
  });
});

describe("recipes", () => {
  it("rejects overlapping versions for the same variation", async () => {
    const item = await insert(`INSERT INTO menu_items (organization_id, name) VALUES ($1, 'Bread')`, [ids.org]);
    const variation = await insert(
      `INSERT INTO menu_item_variations (organization_id, menu_item_id, name) VALUES ($1, $2, 'Regular')`,
      [ids.org, item],
    );
    await q(
      client,
      `INSERT INTO recipes (organization_id, menu_item_variation_id, effective_from, effective_to)
       VALUES ($1, $2, '-infinity', '2026-12-01')`,
      [ids.org, variation],
    );
    // Starts exactly when the previous version ends: allowed ([from, to) ranges).
    await q(
      client,
      `INSERT INTO recipes (organization_id, menu_item_variation_id, effective_from) VALUES ($1, $2, '2026-12-01')`,
      [ids.org, variation],
    );
    // Overlaps the open-ended current version: rejected.
    await expect(
      q(
        client,
        `INSERT INTO recipes (organization_id, menu_item_variation_id, effective_from) VALUES ($1, $2, '2026-12-05')`,
        [ids.org, variation],
      ),
    ).rejects.toThrow(/recipes_variation_no_overlap_ex/);
  });
});

describe("purchasing", () => {
  it("allows only one draft PO per supplier per location", async () => {
    const supplier = await insert(`INSERT INTO suppliers (organization_id, name) VALUES ($1, 'Sysco')`, [ids.org]);
    const po = (n: string) =>
      q(client, `INSERT INTO purchase_orders (organization_id, location_id, supplier_id, po_number) VALUES ($1, $2, $3, $4)`, [
        ids.org,
        ids.location,
        supplier,
        n,
      ]);
    await po("PO-1");
    await expect(po("PO-2")).rejects.toThrow(/purchase_orders_one_draft_uk/);
  });
});
