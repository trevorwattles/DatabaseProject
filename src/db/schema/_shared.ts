// Shared column builders and tenancy helpers for the ParLevel schema.
//
// Rules (see CLAUDE.md "Data-design principles"):
// - Every quantity is NUMERIC in the ingredient's base unit. Never float.
// - Every business row carries organization_id. FKs between tenant tables are
//   composite (organization_id, x_id) -> (organization_id, id), so a row can
//   never reference another organization's data.
import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  numeric,
  timestamp,
  uuid,
  type PgColumn,
} from "drizzle-orm/pg-core";

export const pk = () =>
  uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`);

export const orgId = () => uuid("organization_id").notNull();

export const tstz = (name: string) => timestamp(name, { withTimezone: true });

/** created_at only: for immutable rows. */
export const createdAt = {
  createdAt: tstz("created_at").notNull().defaultNow(),
};

/** created_at + updated_at: for mutable rows. */
export const timestamps = {
  ...createdAt,
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** A quantity in base units. Exact decimal, 6 places (e.g. 0.000125 lb). */
export const qty = (name: string) => numeric(name, { precision: 18, scale: 6 });

/** A cost per base unit. Can be tiny (e.g. $0.002 per gram). */
export const unitCost = (name: string) =>
  numeric(name, { precision: 18, scale: 6 });

/** A money amount in dollars. */
export const money = (name: string) =>
  numeric(name, { precision: 14, scale: 4 });

type Referenced = { organizationId: PgColumn; id: PgColumn };

/**
 * Composite tenant FK (organization_id, column) -> target (organization_id, id),
 * plus an index on the referencing column. Returns both so a table can spread
 * them into its extras array.
 *
 * With MATCH SIMPLE (the default), a nullable column skips the check when it is
 * null, which is what optional relationships need.
 */
export function tenantFk(
  name: string,
  orgColumn: PgColumn,
  column: PgColumn,
  target: Referenced,
  /** Skip the index when a unique index already leads with this column. */
  opts: { index?: boolean } = {},
) {
  const fk = foreignKey({
    name: `${name}_fk`,
    columns: [orgColumn, column],
    foreignColumns: [target.organizationId, target.id],
  });
  return opts.index === false ? [fk] : [fk, index(`${name}_idx`).on(column)];
}
