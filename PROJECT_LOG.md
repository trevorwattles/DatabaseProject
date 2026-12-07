# Final Project Log

Commit and push a new entry each time I work on the project. Target: 30–40 hours total.

| Date | What | Hours |
|------|------|------:|
| 11/17/2026 | Created GitHub repo and project log | 0.25 |
| 11/19/2026 | Initial planning: proposal, ERD, system design, key flows, UX wireframes, daily schedule ([PROPOSAL.md](docs/PROPOSAL.md)) | 1.5 |
| 11/19/2026 | Plan review: filled schema and flow gaps (opening balance, exclusive-arc movement sources, versioned recipes, receipts, on-order-aware reordering, refunds, tenancy constraints, variance definition) | 0.5 |
| 11/30/2026 | Scaffolded Next.js 16 + Tailwind + shadcn/ui; Drizzle + Neon client; schema v1 for the full ERD (35 tables, composite tenant FKs, exclusive-arc ledger); hand-written migration (append-only + void triggers, recipe exclusion constraints, unit seed); 12 schema tests on PGlite | 2.5 |
| 12/06/2026 | Server-side ledger layer: org-scoped data access, unit conversion, versioned recipes with modifier and sub-recipe expansion, processOrder → sale movements, unmapped items + backfill, sales simulator, waste with voids, opening/regular counts + variance report, on-order-aware reorder check, receipts with weighted average cost, demo seed; 35 tests | 10 |
| 12/07/2026 | Local Postgres in Docker; switched to node-postgres driver; Auth.js (Google + local dev sign-in) with database sessions; app screens: dashboard, waste, counts + variance report, purchase orders + receiving, recipes + modifiers, ingredients, suppliers; browser click-through of each flow | 5 |
| **Total** | | **19.75** |
