// An in-process Postgres (PGlite) with every migration in ./drizzle applied,
// so schema rules (checks, FKs, triggers, exclusion constraints) are tested
// against real Postgres without needing Neon.
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

export async function createTestDb() {
  const client = new PGlite({ extensions: { btree_gist } });
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return { client, db };
}

/** Run SQL and return rows. */
export async function q<T = Record<string, unknown>>(
  client: PGlite,
  sql: string,
  params: unknown[] = [],
) {
  return (await client.query<T>(sql, params)).rows;
}
