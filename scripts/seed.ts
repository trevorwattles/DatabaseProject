// Seed a demo organization into DATABASE_URL.
//   npm run db:seed                      # owner = SEED_OWNER_EMAIL or demo@parlevel.test
//   npm run db:seed -- --weeks 2 --orders 25
import { config } from "dotenv";
config({ path: ".env.local" });

async function main() {
  const { db } = await import("@/db");
  const { seedDemo } = await import("@/server/seed");
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? Number(process.argv[i + 1]) : undefined;
  };
  const started = Date.now();
  const result = await seedDemo(db, {
    ownerEmail: process.env.SEED_OWNER_EMAIL ?? "demo@parlevel.test",
    weeks: arg("weeks"),
    ordersPerDay: arg("orders"),
  });
  console.log(`Seeded in ${((Date.now() - started) / 1000).toFixed(1)}s`, result);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
