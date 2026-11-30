# ParLevel

![Status: in development](https://img.shields.io/badge/status-in%20development-yellow)

**POS-driven inventory tracking and auto-reordering for small restaurants.** Connect Square, map your recipes once, and ParLevel depletes inventory with every sale, shows exactly where food cost is leaking, and drafts your supplier orders.

*BYU CS 452 (Database Modeling Concepts) final project.*

## 📄 Planning docs

- **[Project proposal](docs/PROPOSAL.md)**: purpose, ERD, system design, key flows, UX sketches, MVP scope, and daily schedule
- [Project log](PROJECT_LOG.md): hours worked

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, PWA |
| Backend | Next.js route handlers + server actions |
| Database | PostgreSQL (Neon) + Drizzle ORM, versioned migrations |
| POS integration | Square sandbox: OAuth, Catalog, Orders, webhooks |
| Background jobs | `webhook_events` queue + Vercel Cron |
| Auth | Auth.js |
| AI (stretch) | Claude API (invoice scanning, natural-language questions) |
| Email (stretch) | Resend |
| Hosting | Vercel + Neon |

## Getting started

Requires Node 24+.

```bash
npm install
cp .env.example .env.local   # fill in DATABASE_URL and DATABASE_URL_UNPOOLED from Neon
npm run db:migrate           # apply migrations in ./drizzle
npm run dev                  # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm test` | Schema and ledger tests on an in-process Postgres (PGlite). No database needed |
| `npm run typecheck` | Generate Next.js route types, then `tsc` |
| `npm run db:generate` | Create a migration from changes in `src/db/schema/` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL_UNPOOLED` |
| `npm run db:studio` | Browse the database |

The schema lives in [`src/db/schema/`](src/db/schema/). Rules that Drizzle can't express (the append-only ledger trigger, void checks, recipe exclusion constraints, unit seed data) are in the hand-written migration [`drizzle/0001_ledger_rules.sql`](drizzle/0001_ledger_rules.sql).

## Status

**Building.** Schema v1 is done and tested. See the [daily goals](docs/PROPOSAL.md#9-daily-goals) for the schedule.
