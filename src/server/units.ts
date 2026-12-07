// Unit conversion to an ingredient's base unit (principle 2).
//
// Two kinds of edges:
// - Generic: any two units in the same dimension (lb -> g) via to_dimension_base.
// - Ingredient-specific: unit_conversions rows (1 case of buns = 96 each,
//   1 cup flour = 4.25 oz), usable in both directions.
// A breadth-first search finds a path from the entered unit to the base unit.
import { and, eq } from "drizzle-orm";
import { ingredients, unitConversions, units } from "@/db/schema";
import { Decimal, DomainError, type Db, type OrgContext } from "./context";

type Unit = { code: string; dimension: string; toDimensionBase: string | null };
type Edge = { to: string; factor: Decimal };

export async function loadUnits(db: Db) {
  const rows: Unit[] = await db.select().from(units);
  return new Map(rows.map((u) => [u.code, u]));
}

/** Factor f such that qty_in_`from` x f = qty_in_`to`, or null if no path. */
export function findFactor(
  unitMap: Map<string, Unit>,
  conversions: { fromUnit: string; toUnit: string; factor: string }[],
  from: string,
  to: string,
): Decimal | null {
  if (from === to) return new Decimal(1);

  const edges = (code: string): Edge[] => {
    const out: Edge[] = [];
    const u = unitMap.get(code);
    if (u?.toDimensionBase) {
      for (const v of unitMap.values()) {
        if (v.code !== code && v.dimension === u.dimension && v.toDimensionBase) {
          out.push({
            to: v.code,
            factor: new Decimal(u.toDimensionBase).div(v.toDimensionBase),
          });
        }
      }
    }
    for (const c of conversions) {
      if (c.fromUnit === code) out.push({ to: c.toUnit, factor: new Decimal(c.factor) });
      if (c.toUnit === code) out.push({ to: c.fromUnit, factor: new Decimal(1).div(c.factor) });
    }
    return out;
  };

  const seen = new Map<string, Decimal>([[from, new Decimal(1)]]);
  const queue = [from];
  while (queue.length) {
    const code = queue.shift()!;
    for (const e of edges(code)) {
      if (seen.has(e.to)) continue;
      const f = seen.get(code)!.times(e.factor);
      if (e.to === to) return f;
      seen.set(e.to, f);
      queue.push(e.to);
    }
  }
  return null;
}

/** Convert a quantity in `unit` to the ingredient's base unit. */
export async function toBaseQty(
  db: Db,
  ctx: OrgContext,
  ingredientId: string,
  qty: Decimal.Value,
  unit: string,
) {
  const [ingredient] = await db
    .select({ baseUnit: ingredients.baseUnit, name: ingredients.name })
    .from(ingredients)
    .where(
      and(
        eq(ingredients.organizationId, ctx.organizationId),
        eq(ingredients.id, ingredientId),
      ),
    );
  if (!ingredient) throw new DomainError("Ingredient not found");

  const conversions = await db
    .select({
      fromUnit: unitConversions.fromUnit,
      toUnit: unitConversions.toUnit,
      factor: unitConversions.factor,
    })
    .from(unitConversions)
    .where(
      and(
        eq(unitConversions.organizationId, ctx.organizationId),
        eq(unitConversions.ingredientId, ingredientId),
      ),
    );

  const factor = findFactor(await loadUnits(db), conversions, unit, ingredient.baseUnit);
  if (!factor) {
    throw new DomainError(
      `No conversion from ${unit} to ${ingredient.baseUnit} for ${ingredient.name}. Add one under unit conversions.`,
    );
  }
  return new Decimal(qty).times(factor);
}
