// Database client. Uses Neon's WebSocket Pool (not the HTTP driver) because the
// ledger needs interactive transactions: insert movements ... RETURNING, then
// update the on_hand cache in the same transaction.
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");

export const db = drizzle({ client: new Pool({ connectionString: url }), schema });
export type Db = typeof db;
export { schema };
