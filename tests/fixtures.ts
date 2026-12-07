// A tiny pizza shop on a fresh PGlite database.
import type { PGlite } from "@electric-sql/pglite";
import {
  ingredients,
  inventoryItems,
  locations,
  memberships,
  menuItemVariations,
  menuItems,
  modifiers,
  organizations,
  posOrderLineModifiers,
  posOrderLines,
  posOrders,
  supplierItems,
  suppliers,
  unitConversions,
  users,
} from "@/db/schema";
import type { Db, OrgContext } from "@/server/context";
import { createTestDb } from "./test-db";

export async function pizzaShop() {
  const { client, db: pglite } = await createTestDb();
  const db = pglite as unknown as Db;

  const [org] = await db.insert(organizations).values({ name: "Tony's" }).returning();
  const [user] = await db.insert(users).values({ email: "tony@example.com" }).returning();
  await db.insert(memberships).values({ organizationId: org.id, userId: user.id, role: "owner" });
  const [location] = await db
    .insert(locations)
    .values({ organizationId: org.id, name: "Main St" })
    .returning();
  const ctx: OrgContext = { organizationId: org.id, userId: user.id };
  const system: OrgContext = { organizationId: org.id, userId: null };

  const ing = async (name: string, baseUnit: string) =>
    (
      await db
        .insert(ingredients)
        .values({ organizationId: org.id, name, baseUnit })
        .returning()
    )[0].id;
  const i = {
    flour: await ing("Flour", "g"),
    cheese: await ing("Mozzarella", "g"),
    tomatoes: await ing("Tomatoes", "g"),
    salt: await ing("Salt", "g"),
    sauce: await ing("Pizza sauce", "ml"),
    buns: await ing("Buns", "each"),
  };
  await db.insert(unitConversions).values([
    { organizationId: org.id, ingredientId: i.buns, fromUnit: "case", toUnit: "each", factor: "96" },
    { organizationId: org.id, ingredientId: i.flour, fromUnit: "cup", toUnit: "g", factor: "120" },
  ]);

  const [pizza] = await db
    .insert(menuItems)
    .values({ organizationId: org.id, name: "Cheese pizza", squareItemId: "sq-pizza" })
    .returning();
  const [regular] = await db
    .insert(menuItemVariations)
    .values({
      organizationId: org.id,
      menuItemId: pizza.id,
      name: "Regular",
      squareVariationId: "sq-pizza-reg",
      price: "12.00",
    })
    .returning();
  const [extraCheese] = await db
    .insert(modifiers)
    .values({ organizationId: org.id, name: "Extra cheese", squareModifierId: "sq-mod-cheese" })
    .returning();

  const [supplier] = await db
    .insert(suppliers)
    .values({ organizationId: org.id, name: "Sysco", leadTimeDays: 2 })
    .returning();
  // 25 kg sack of flour for $20 -> $0.0008/g. 5 kg block of cheese for $30 -> $0.006/g.
  const [flourItem] = await db
    .insert(supplierItems)
    .values({
      organizationId: org.id,
      supplierId: supplier.id,
      ingredientId: i.flour,
      packLabel: "25 kg sack",
      packQtyBase: "25000",
      packPrice: "20",
      isPreferred: true,
    })
    .returning();
  const [cheeseItem] = await db
    .insert(supplierItems)
    .values({
      organizationId: org.id,
      supplierId: supplier.id,
      ingredientId: i.cheese,
      packLabel: "5 kg block",
      packQtyBase: "5000",
      packPrice: "30",
      isPreferred: true,
    })
    .returning();

  /** Insert a completed raw order, like the webhook worker would. */
  async function order(
    closedAt: Date,
    lines: {
      squareVariationId?: string;
      menuItemVariationId?: string;
      name?: string;
      quantity?: number;
      modifiers?: { squareModifierId: string; modifierId?: string; name?: string }[];
    }[],
  ) {
    const [o] = await db
      .insert(posOrders)
      .values({
        organizationId: org.id,
        locationId: location.id,
        squareOrderId: `order-${Math.random()}`,
        state: "COMPLETED",
        squareVersion: 1,
        closedAt,
        raw: {},
      })
      .returning();
    for (const [n, l] of lines.entries()) {
      const [line] = await db
        .insert(posOrderLines)
        .values({
          organizationId: org.id,
          posOrderId: o.id,
          squareLineUid: `l${n}`,
          squareVariationId: l.squareVariationId,
          menuItemVariationId: l.menuItemVariationId,
          name: l.name ?? "Item",
          quantity: String(l.quantity ?? 1),
        })
        .returning();
      for (const [k, m] of (l.modifiers ?? []).entries()) {
        await db.insert(posOrderLineModifiers).values({
          organizationId: org.id,
          posOrderLineId: line.id,
          squareModifierUid: `m${k}`,
          squareModifierId: m.squareModifierId,
          modifierId: m.modifierId,
          name: m.name ?? "Modifier",
          quantity: "1",
        });
      }
    }
    return o.id;
  }

  async function item(ingredientId: string) {
    const rows = await db.select().from(inventoryItems);
    return rows.find((r) => r.ingredientId === ingredientId && r.locationId === location.id);
  }

  return {
    client: client as PGlite,
    db,
    ctx,
    system,
    org,
    user,
    location,
    i,
    regular,
    extraCheese,
    supplier,
    flourItem,
    cheeseItem,
    order,
    item,
  };
}

export type Shop = Awaited<ReturnType<typeof pizzaShop>>;

export const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);
