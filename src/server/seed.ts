// Demo data: a pizza shop with weeks of history, built entirely through the
// same server functions the app uses (recipes, simulator -> processOrder,
// waste, counts, reorder -> receive). Mozzarella has injected loss, so the
// variance report has something to find.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  ingredients,
  inventoryItems,
  locations,
  memberships,
  menuItemVariations,
  menuItems,
  modifiers,
  organizations,
  purchaseOrderLines,
  purchaseOrders,
  supplierItems,
  suppliers,
  unitConversions,
  users,
} from "@/db/schema";
import { Decimal, type Db, type OrgContext } from "./context";
import { recordCountLine, startCount, submitCount } from "./counts";
import { lastCountAt, movementTotals, onHandAsOf } from "./ledger";
import { receiveDelivery, runReorderCheck, sendPurchaseOrder } from "./purchasing";
import { saveModifierLines, saveRecipe } from "./recipes";
import { rng, simulateOrders } from "./simulator";
import { logWaste } from "./waste";

export type SeedOptions = {
  ownerEmail: string;
  weeks?: number;
  ordersPerDay?: number;
  /** Share of mozzarella that goes missing (unrecorded) each week. */
  cheeseLoss?: number;
  now?: Date;
};

const DAY = 86_400_000;

export async function seedDemo(db: Db, opts: SeedOptions) {
  const weeks = opts.weeks ?? 4;
  const ordersPerDay = opts.ordersPerDay ?? 40;
  const cheeseLoss = opts.cheeseLoss ?? 0.08;
  const now = opts.now ?? new Date();
  // Midnight UTC, `weeks` weeks ago.
  const start = new Date(Math.floor((now.getTime() - weeks * 7 * DAY) / DAY) * DAY);
  const random = rng(42);

  // --- Tenant, user, location ---------------------------------------------
  const [org] = await db.insert(organizations).values({ name: "Slice of Provo (demo)" }).returning();
  const [user] = await db
    .insert(users)
    .values({ email: opts.ownerEmail, name: "Demo Owner" })
    .onConflictDoUpdate({ target: users.email, set: { name: "Demo Owner" } })
    .returning();
  await db.insert(memberships).values({ organizationId: org.id, userId: user.id, role: "owner" });
  const [location] = await db
    .insert(locations)
    .values({ organizationId: org.id, name: "Center St", timezone: "America/Denver" })
    .returning();
  const ctx: OrgContext = { organizationId: org.id, userId: user.id };
  const system: OrgContext = { organizationId: org.id, userId: null };

  // --- Ingredients ---------------------------------------------------------
  const ing = async (name: string, baseUnit: string, category: string) =>
    (await db.insert(ingredients).values({ organizationId: org.id, name, baseUnit, category }).returning())[0].id;
  const i = {
    flour: await ing("Flour, 00", "g", "Dry goods"),
    mozzarella: await ing("Mozzarella", "g", "Dairy"),
    parmesan: await ing("Parmesan", "g", "Dairy"),
    pepperoni: await ing("Pepperoni", "g", "Meat"),
    tomatoes: await ing("Crushed tomatoes", "g", "Canned"),
    oliveOil: await ing("Olive oil", "ml", "Dry goods"),
    salt: await ing("Salt", "g", "Dry goods"),
    garlic: await ing("Garlic", "g", "Produce"),
    romaine: await ing("Romaine", "g", "Produce"),
    dressing: await ing("Caesar dressing", "ml", "Sauces"),
    soda: await ing("Soda can", "each", "Beverages"),
    boxes: await ing("Pizza box", "each", "Packaging"),
    dough: await ing("Pizza dough", "g", "Prepped"),
    sauce: await ing("Pizza sauce", "ml", "Prepped"),
  };
  await db.insert(unitConversions).values([
    { organizationId: org.id, ingredientId: i.soda, fromUnit: "case", toUnit: "each", factor: "24" },
    { organizationId: org.id, ingredientId: i.boxes, fromUnit: "bag", toUnit: "each", factor: "50" },
    { organizationId: org.id, ingredientId: i.flour, fromUnit: "cup", toUnit: "g", factor: "120" },
  ]);

  // --- Menu (as if imported from Square) -----------------------------------
  const item = async (name: string, category: string, variations: [string, string][]) => {
    const [m] = await db
      .insert(menuItems)
      .values({ organizationId: org.id, name, category, squareItemId: `demo-${name}` })
      .returning();
    const out: Record<string, string> = {};
    for (const [vName, price] of variations) {
      const [v] = await db
        .insert(menuItemVariations)
        .values({
          organizationId: org.id,
          menuItemId: m.id,
          name: vName,
          price,
          squareVariationId: `demo-${name}-${vName}`,
        })
        .returning();
      out[vName] = v.id;
    }
    return out;
  };
  const cheesePizza = await item("Cheese pizza", "Pizza", [["Regular", "12.00"], ["Large", "16.00"]]);
  const pepPizza = await item("Pepperoni pizza", "Pizza", [["Regular", "14.00"]]);
  const knots = await item("Garlic knots", "Sides", [["6 pc", "5.00"]]);
  const salad = await item("Caesar salad", "Sides", [["Regular", "8.00"]]);
  const soda = await item("Soda", "Drinks", [["Can", "2.00"]]);
  // Sold on the POS but never mapped: shows up as unmapped on the dashboard.
  await item("Seasonal special", "Pizza", [["Regular", "15.00"]]);

  const mod = async (name: string) =>
    (await db
      .insert(modifiers)
      .values({ organizationId: org.id, name, squareModifierId: `demo-mod-${name}` })
      .returning())[0].id;
  const extraCheese = await mod("Extra cheese");
  const addPepperoni = await mod("Add pepperoni");
  const lightSauce = await mod("Light sauce");

  // --- Recipes (first versions start at -infinity) -------------------------
  const at = new Date(start.getTime() - DAY);
  await saveRecipe(db, ctx, { producesIngredientId: i.dough, yieldQtyBase: 1000 }, [
    { ingredientId: i.flour, qtyBase: 600 },
    { ingredientId: i.oliveOil, qtyBase: 15 },
    { ingredientId: i.salt, qtyBase: 12 },
  ], at);
  await saveRecipe(db, ctx, { producesIngredientId: i.sauce, yieldQtyBase: 1000 }, [
    { ingredientId: i.tomatoes, qtyBase: 900 },
    { ingredientId: i.oliveOil, qtyBase: 30 },
    { ingredientId: i.garlic, qtyBase: 15 },
    { ingredientId: i.salt, qtyBase: 8 },
  ], at);
  const pizza = (dough: number, sauce: number, cheese: number, extra: { ingredientId: string; qtyBase: number }[] = []) => [
    { ingredientId: i.dough, qtyBase: dough },
    { ingredientId: i.sauce, qtyBase: sauce },
    { ingredientId: i.mozzarella, qtyBase: cheese },
    { ingredientId: i.boxes, qtyBase: 1 },
    ...extra,
  ];
  await saveRecipe(db, ctx, { menuItemVariationId: cheesePizza.Regular }, pizza(250, 90, 120), at);
  await saveRecipe(db, ctx, { menuItemVariationId: cheesePizza.Large }, pizza(350, 120, 170), at);
  await saveRecipe(db, ctx, { menuItemVariationId: pepPizza.Regular }, pizza(250, 90, 110, [{ ingredientId: i.pepperoni, qtyBase: 45 }]), at);
  await saveRecipe(db, ctx, { menuItemVariationId: knots["6 pc"] }, [
    { ingredientId: i.dough, qtyBase: 180 },
    { ingredientId: i.garlic, qtyBase: 10 },
    { ingredientId: i.oliveOil, qtyBase: 15 },
    { ingredientId: i.parmesan, qtyBase: 10 },
  ], at);
  await saveRecipe(db, ctx, { menuItemVariationId: salad.Regular }, [
    { ingredientId: i.romaine, qtyBase: 150 },
    { ingredientId: i.dressing, qtyBase: 45 },
    { ingredientId: i.parmesan, qtyBase: 15 },
  ], at);
  await saveRecipe(db, ctx, { menuItemVariationId: soda.Can }, [{ ingredientId: i.soda, qtyBase: 1 }], at);
  await saveModifierLines(db, ctx, extraCheese, null, [{ ingredientId: i.mozzarella, qtyDeltaBase: 60 }], at);
  await saveModifierLines(db, ctx, addPepperoni, null, [{ ingredientId: i.pepperoni, qtyDeltaBase: 40 }], at);
  await saveModifierLines(db, ctx, lightSauce, null, [{ ingredientId: i.sauce, qtyDeltaBase: -40 }], at);

  // --- Suppliers -------------------------------------------------------------
  const supplier = async (name: string, leadTimeDays: number) =>
    (await db.insert(suppliers).values({ organizationId: org.id, name, leadTimeDays, email: `orders@${name.toLowerCase().replace(/\W/g, "")}.example` }).returning())[0].id;
  const sysco = await supplier("Sysco", 2);
  const bev = await supplier("Wasatch Beverage", 3);
  const depot = await supplier("Restaurant Depot", 1);
  // [ingredient, supplier, pack label, base units per pack, pack price, par, reorder point]
  const catalog: [string, string, string, number, number, number, number][] = [
    [i.flour, sysco, "50 lb sack", 22679.6, 24.5, 70000, 30000],
    [i.mozzarella, sysco, "4 x 5 lb case", 9071.85, 52, 45000, 18000],
    [i.parmesan, sysco, "5 lb tub", 2267.96, 38, 4000, 1500],
    [i.pepperoni, sysco, "12.5 lb case", 5669.9, 41, 12000, 5000],
    [i.tomatoes, sysco, "6 x #10 can", 16329.3, 29, 30000, 12000],
    [i.oliveOil, sysco, "3 L tin", 3000, 27, 6000, 2500],
    [i.salt, sysco, "25 lb bag", 11339.8, 9, 5000, 2000],
    [i.garlic, sysco, "5 lb jar", 2267.96, 17, 3000, 1000],
    [i.romaine, sysco, "24 ct case", 9000, 34, 20000, 8000],
    [i.dressing, sysco, "4 x 1 gal", 15141.6, 48, 8000, 3000],
    [i.soda, bev, "case of 24", 24, 11.5, 240, 96],
    [i.boxes, depot, "bundle of 50", 50, 21, 400, 150],
  ];
  for (const [ingredientId, supplierId, packLabel, packQtyBase, packPrice] of catalog) {
    await db.insert(supplierItems).values({
      organizationId: org.id,
      supplierId,
      ingredientId,
      packLabel,
      packQtyBase: String(packQtyBase),
      packPrice: String(packPrice),
      isPreferred: true,
    });
  }

  // --- Opening count -----------------------------------------------------------
  const opening = await startCount(db, ctx, location.id);
  for (const [ingredientId, , , , , par] of catalog) {
    await recordCountLine(db, ctx, opening.id, ingredientId, Math.round(par * 0.9), (await baseUnit(db, ingredientId)));
  }
  await submitCount(db, ctx, opening.id, { at: start });
  for (const [ingredientId, , , , , par, reorderPoint] of catalog) {
    await db
      .update(inventoryItems)
      .set({ parLevel: String(par), reorderPoint: String(reorderPoint) })
      .where(and(eq(inventoryItems.locationId, location.id), eq(inventoryItems.ingredientId, ingredientId)));
  }

  // --- Day by day ------------------------------------------------------------
  const wasteChoices: [string, string, "dropped" | "expired" | "burnt" | "spoiled" | "overproduced", number][] = [
    [i.romaine, "g", "spoiled", 400],
    [i.mozzarella, "g", "dropped", 250],
    [i.flour, "g", "overproduced", 900],
    [i.tomatoes, "g", "expired", 800],
  ];
  let day = new Date(start);
  for (let d = 0; d < weeks * 7; d++) {
    // 11am-9pm Mountain (UTC-7).
    const open = new Date(day.getTime() + 18 * 3600_000);
    const close = new Date(day.getTime() + 28 * 3600_000);
    if (close > now) break;

    // Deliveries arrive in the morning, from orders placed earlier.
    await receiveOpenOrders(db, ctx, location.id, new Date(day.getTime() + 16 * 3600_000), random);

    const weekend = [5, 6].includes(new Date(day).getUTCDay());
    await simulateOrders(db, system, {
      locationId: location.id,
      from: open,
      to: close,
      ordersPerDay: Math.round(ordersPerDay * (weekend ? 1.4 : 1)),
      seed: 1000 + d,
      modifierRate: 0.12,
    });

    // A little recorded waste most days.
    if (random() < 0.6) {
      const [ingredientId, unit, reason, qty] = wasteChoices[Math.floor(random() * wasteChoices.length)];
      await logWaste(db, ctx, {
        locationId: location.id,
        target: { ingredientId },
        enteredQty: Math.round(qty * (0.5 + random())),
        enteredUnit: unit,
        reason,
        loggedAt: new Date(close.getTime() + 30 * 60_000),
      });
    }

    // Reorder after close.
    const check = await runReorderCheck(db, ctx, location.id);
    for (const poId of check.purchaseOrderIds) await sendPurchaseOrder(db, ctx, poId, close);

    // Weekly count on the last night of each week, with unrecorded loss.
    if (d % 7 === 6) {
      const countAt = new Date(close.getTime() + 60 * 60_000);
      const count = await startCount(db, ctx, location.id);
      const expected = await onHandAsOf(db, ctx, location.id, countAt);
      const totals = await movementTotals(db, ctx, location.id, await lastCountAt(db, ctx, location.id), countAt);
      for (const [ingredientId] of catalog) {
        // Unrecorded loss as a share of the week's recorded usage.
        const usage = totals
          .filter((t) => t.ingredientId === ingredientId && (t.movementType === "sale" || t.movementType === "waste"))
          .reduce((sum, t) => sum.minus(t.qty ?? 0), new Decimal(0));
        const lossRate = ingredientId === i.mozzarella ? cheeseLoss : 0.015 * random();
        const exp = Decimal.max(0, expected.get(ingredientId) ?? 0);
        const counted = Decimal.max(0, exp.minus(usage.times(lossRate))).toDecimalPlaces(0);
        await recordCountLine(db, ctx, count.id, ingredientId, counted, await baseUnit(db, ingredientId));
      }
      await submitCount(db, ctx, count.id, { at: countAt });
    }
    day = new Date(day.getTime() + DAY);
  }

  return { organizationId: org.id, locationId: location.id, userId: user.id };
}

async function baseUnit(db: Db, ingredientId: string) {
  const [row] = await db.select({ u: ingredients.baseUnit }).from(ingredients).where(eq(ingredients.id, ingredientId));
  return row.u;
}

/** Receive every sent PO in full on its expected date. */
async function receiveOpenOrders(
  db: Db,
  ctx: OrgContext,
  locationId: string,
  at: Date,
  random: () => number,
) {
  const sent = await db
    .select()
    .from(purchaseOrders)
    .where(
      and(
        eq(purchaseOrders.organizationId, ctx.organizationId),
        eq(purchaseOrders.locationId, locationId),
        eq(purchaseOrders.status, "sent"),
      ),
    );
  for (const po of sent) {
    if (!po.expectedOn || po.expectedOn > at.toISOString().slice(0, 10)) continue;
    const lines = await db
      .select({
        id: purchaseOrderLines.id,
        ingredientId: purchaseOrderLines.ingredientId,
        qtyPacks: purchaseOrderLines.qtyPacks,
        packPrice: purchaseOrderLines.packPrice,
        packQtyBase: supplierItems.packQtyBase,
      })
      .from(purchaseOrderLines)
      .innerJoin(supplierItems, eq(supplierItems.id, purchaseOrderLines.supplierItemId))
      .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
    await receiveDelivery(db, ctx, {
      locationId,
      supplierId: po.supplierId,
      purchaseOrderId: po.id,
      idempotencyKey: randomUUID(),
      receivedAt: at,
      lines: lines.map((l) => ({
        ingredientId: l.ingredientId,
        purchaseOrderLineId: l.id,
        qtyPacks: l.qtyPacks,
        qtyBase: new Decimal(l.qtyPacks).times(l.packQtyBase),
        // Prices drift a little week to week, which moves avg cost.
        lineTotal: new Decimal(l.qtyPacks).times(l.packPrice).times(0.95 + random() * 0.1),
      })),
    });
  }
}
