// Shared types for the data-access layer.
//
// Every server function takes an executor (the app's Neon db, a PGlite db in
// tests, or a transaction) and an OrgContext. Every query filters by
// ctx.organizationId, which is how tenancy is scoped (CLAUDE.md principle 7).
import Decimal from "decimal.js";
import type { SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "@/db/schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Run raw SQL and return its rows (Neon and PGlite both return { rows }). */
export async function execRows<T>(db: Db, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown as { rows: T[] };
  return result.rows;
}

export type OrgContext = {
  organizationId: string;
  /** Null for system work (webhook processing, the simulator). */
  userId: string | null;
};

// Quantities and money are NUMERIC in Postgres and strings in JS. Do arithmetic
// with Decimal, never with JS numbers.
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export { Decimal };

/** Format for a numeric(18, 6) column. */
export const toQty = (d: Decimal.Value) => new Decimal(d).toDecimalPlaces(6).toFixed(6);
/** Format for a numeric(14, 4) money column. */
export const toMoney = (d: Decimal.Value) => new Decimal(d).toDecimalPlaces(4).toFixed(4);

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainError";
  }
}
