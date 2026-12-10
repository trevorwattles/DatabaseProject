# Final Project Log

Target: 30–40 hours total.

Partway through the semester we switched project ideas, so this log covers two repos: **Vouchy** ([trevorwattles/Vouchy](https://github.com/trevorwattles/Vouchy)) and **ParLevel** ([trevorwattles/DatabaseProject](https://github.com/trevorwattles/DatabaseProject)). The same log is kept in both repos.

Easton Crowther and Trevor Wattles worked together on every session and every commit below, in both repos, regardless of whose account made the commit.

| Date       | Repo     | What | Hours |
| ---------- | -------- | ---- | ----: |
| 10/06/2026 | Vouchy   | Project setup, design system, sample data, home and deal screens | 2 |
| 11/17/2026 | ParLevel | Created GitHub repo and project log | 1 |
| 11/19/2026 | ParLevel | Initial planning: proposal, ERD, system design, key flows, UX wireframes, daily schedule ([PROPOSAL.md](https://github.com/trevorwattles/DatabaseProject/blob/main/docs/PROPOSAL.md)) | 3 |
| 11/19/2026 | ParLevel | Plan review: filled schema and flow gaps (opening balance, exclusive-arc movement sources, versioned recipes, receipts, on-order-aware reordering, refunds, tenancy constraints, variance definition) | 2 |
| 11/23/2026 | ParLevel | Merged the plan revision (PR #1); wrote the slide deck prompt | 2 |
| 11/30/2026 | ParLevel | Scaffolded Next.js 16 + Tailwind + shadcn/ui; Drizzle + Neon client; schema v1 for the full ERD (35 tables, composite tenant FKs, exclusive-arc ledger); hand-written migration (append-only + void triggers, recipe exclusion constraints, unit seed); 12 schema tests on PGlite | 5 |
| 12/06/2026 | ParLevel | Server-side ledger layer: org-scoped data access, unit conversion, versioned recipes with modifier and sub-recipe expansion, processOrder → sale movements, unmapped items + backfill, sales simulator, waste with voids, opening/regular counts + variance report, on-order-aware reorder check, receipts with weighted average cost, demo seed; 35 tests | 10 |
| 12/07/2026 | ParLevel | Local Postgres in Docker; switched to node-postgres driver; Auth.js (Google + local dev sign-in) with database sessions; app screens: dashboard, waste, counts + variance report, purchase orders + receiving, recipes + modifiers, ingredients, suppliers; browser click-through of each flow | 6 |
| 12/10/2026 | Vouchy   | Deal filters, database planning, Supabase schema with access rules, deal search and redemption, app connected to live data | 5 |
| 12/10/2026 | ParLevel | Final report, diagrams, setup check and stress tests | 2 |
| 12/10/2026 | Both     | Slides and presentation practice _(estimate, to confirm)_ | 2 |
| 12/10/2026 | Both     | In-class pitch _(estimate, date and hours to confirm)_ | 0.5 |
| 12/10/2026 | Both     | In-class final presentation _(estimate, to confirm)_ | 1 |
| **Total**  |          | | **41.5** |
