# ParLevel and Vouchy

*BYU CS 452 (Database Modeling Concepts) final project report. Trevor Wattles, December 10, 2026.*

This report covers two projects. Each section below answers for both.

| | ParLevel | Vouchy |
|---|---|---|
| What it is | Web app: ingredient inventory for small restaurants | Mobile app: deals from local businesses |
| Repo | This one | [trevorwattles/Vouchy](https://github.com/trevorwattles/Vouchy) |
| Built with | Next.js, Drizzle, PostgreSQL | Expo (React Native), Supabase (PostgreSQL and PostGIS) |
| Database | 35 tables | 16 tables |
| Status | Full loop works on simulated sales, runs locally | Browsing works on a live development database. No sign-in or redeem screen yet |

**Why there are two:** we started Vouchy in October, then built ParLevel in November and early December. We switched back to Vouchy because we want to go forward with it as a business.

**Who built them:** Trevor Wattles and Easton Crowther worked on both together, including on each commit. The commit history shows who pushed each piece, not who did all the work on it. Most of the work on Vouchy also went uncommitted for a while, because we weren't sure it would be submitted with this project. In ParLevel, the original plan, ERD, flows and wireframes were committed from Trevor's account. The plan revision ([PR #1](https://github.com/trevorwattles/DatabaseProject/pull/1)), the schema ([`e79cdf4`](https://github.com/trevorwattles/DatabaseProject/commit/e79cdf4)) and the app code ([`c89b842`](https://github.com/trevorwattles/DatabaseProject/commit/c89b842)) were committed from Easton's. The Vouchy commits are from Trevor's account.

**Contents:** [Summary](#1-project-summary) · [Demo](#2-demo) · [Diagrams](#3-diagrams) · [What we learned](#4-what-we-learned) · [AI in the apps](#5-does-it-integrate-with-ai) · [How we used AI](#6-how-we-used-ai-to-build-it) · [Why they interest us](#7-why-these-projects-interest-us) · [Failover, scaling and more](#8-failover-scaling-performance-authentication-concurrency) · [Running it](#9-running-it-locally) · [More documents](#10-more-documents)

## 1. Project summary

### ParLevel

ParLevel tracks ingredient inventory for small restaurants. Each sale is expanded through the dish's recipe into ingredient usage in an append-only stock ledger, so the app can show what should be on the shelf, how much money is missing when someone counts it, and what to reorder.

**What works today:** the full loop runs on simulated sales: recipes, sales, waste, counts, the variance report, purchase orders and receiving.
**What doesn't exist yet:** the live Square connection (OAuth, menu import, webhooks), scheduled jobs, AI features, and a hosted deployment.

### Vouchy

Vouchy is a mobile app that shows people discounts, buy-one-get-one offers and freebies from local businesses, closest first. Anyone can browse, and paying members will redeem deals in the store, with the database enforcing limits like "once per month".

**What works today:** browsing, filters for category, food type, offer and "open now", and sorting by distance, all on a live Supabase database. The rules for redeeming are built and tested in the database. The businesses in it are made up.
**What doesn't exist yet:** sign-in, the redeem screen, saved deals tied to an account, payments, and an admin tool for entering deals.

## 2. Demo

### Vouchy

https://github.com/user-attachments/assets/0d237498-1132-4898-86c2-b0dc034f90af

## 3. Diagrams

### ParLevel

#### Entity relationship diagram

The schema has 35 tables. These two diagrams show the 24 that matter most, drawn from the [current Drizzle schema](src/db/schema/) rather than the proposal. Tables that appear in both are the same table.

To keep the boxes readable:

- Every tenant table also has `organization_id`. Foreign keys between tenant tables are composite, `(organization_id, x_id)` → `(organization_id, id)`.
- Timestamps, notes and display-only columns are left out.

**The ledger and everything that writes to it**

```mermaid
erDiagram
    locations ||--o{ inventory_items : stocks
    ingredients ||--o{ inventory_items : "stocked as"
    inventory_items ||--o{ stock_movements : "ledger for"
    pos_order_lines |o--o{ stock_movements : "source of sale"
    waste_logs |o--o{ stock_movements : "source of waste"
    inventory_count_lines |o--o| stock_movements : "source of count"
    receipt_lines |o--o| stock_movements : "source of delivery"
    stock_movements |o--o| stock_movements : "voided by"
    inventory_counts ||--o{ inventory_count_lines : contains
    suppliers ||--o{ supplier_items : sells
    ingredients ||--o{ supplier_items : "sold as"
    suppliers ||--o{ purchase_orders : "ordered from"
    purchase_orders ||--o{ purchase_order_lines : contains
    supplier_items ||--o{ purchase_order_lines : "ordered as"
    purchase_orders |o--o{ receipts : "fulfilled by"
    receipts ||--o{ receipt_lines : contains
    purchase_order_lines |o--o{ receipt_lines : "received as"

    stock_movements {
        uuid id PK
        uuid location_id FK
        uuid ingredient_id FK
        numeric qty_delta "signed, base units"
        enum movement_type "sale, waste, delivery, etc"
        uuid pos_order_line_id FK "arc: sale"
        uuid waste_log_id FK "arc: waste"
        uuid inventory_count_line_id FK "arc: count or opening"
        uuid receipt_line_id FK "arc: delivery"
        uuid voids_movement_id FK "arc: void"
        numeric unit_cost
        timestamptz occurred_at
        timestamptz created_at
    }
    inventory_items {
        uuid id PK
        uuid location_id FK
        uuid ingredient_id FK
        numeric on_hand "cache of the ledger sum"
        numeric avg_cost "weighted average"
        numeric par_level
        numeric reorder_point
    }
    ingredients {
        uuid id PK
        text name "unique per org"
        text base_unit FK
        boolean is_prepped
    }
    locations {
        uuid id PK
        text name
        text timezone
    }
    pos_order_lines {
        uuid id PK
        uuid pos_order_id FK
        uuid menu_item_variation_id FK "null if unknown"
        numeric quantity
    }
    waste_logs {
        uuid id PK
        uuid ingredient_id FK "this or a dish"
        uuid menu_item_variation_id FK "this or an ingredient"
        numeric entered_qty
        enum reason
        timestamptz voided_at
    }
    inventory_counts {
        uuid id PK
        uuid location_id FK
        enum kind "opening or regular"
        enum status "draft or submitted"
        timestamptz counted_at
    }
    inventory_count_lines {
        uuid id PK
        uuid inventory_count_id FK
        uuid ingredient_id FK
        numeric counted_qty
        numeric expected_qty
        numeric variance_qty
        numeric variance_cost
    }
    suppliers {
        uuid id PK
        text name "unique per org"
        integer lead_time_days
    }
    supplier_items {
        uuid id PK
        uuid supplier_id FK
        uuid ingredient_id FK
        numeric pack_qty_base
        numeric pack_price
        boolean is_preferred
    }
    purchase_orders {
        uuid id PK
        uuid location_id FK
        uuid supplier_id FK
        text po_number "unique per org"
        enum status
    }
    purchase_order_lines {
        uuid id PK
        uuid purchase_order_id FK
        uuid supplier_item_id FK
        uuid ingredient_id FK
        numeric qty_packs
        numeric pack_price
    }
    receipts {
        uuid id PK
        uuid supplier_id FK
        uuid purchase_order_id FK "optional"
        uuid idempotency_key UK
        timestamptz received_at
    }
    receipt_lines {
        uuid id PK
        uuid receipt_id FK
        uuid purchase_order_line_id FK "optional"
        uuid ingredient_id FK
        numeric qty_base
        numeric unit_cost
    }
```

The five `arc` columns are an **exclusive arc**: a check constraint requires exactly one to be set, and a second one ties each `movement_type` to its own column and sign.

**Tenancy, menu, recipes and raw sales**

```mermaid
erDiagram
    organizations ||--o{ locations : has
    organizations ||--o{ memberships : has
    users ||--o{ memberships : holds
    organizations ||--o{ ingredients : catalogs
    organizations ||--o{ menu_items : sells
    menu_items ||--o{ menu_item_variations : has
    menu_item_variations |o--o{ recipes : "versions of"
    ingredients |o--o{ recipes : "made by prep"
    recipes ||--o{ recipe_lines : contains
    ingredients ||--o{ recipe_lines : "used in"
    modifiers ||--o{ modifier_recipe_lines : adjusts
    menu_item_variations |o--o{ modifier_recipe_lines : "scoped to"
    ingredients ||--o{ modifier_recipe_lines : "changed by"
    locations ||--o{ pos_orders : has
    pos_orders ||--o{ pos_order_lines : contains
    menu_item_variations |o--o{ pos_order_lines : "sold as"

    organizations {
        uuid id PK
        text name
    }
    locations {
        uuid id PK
        uuid organization_id FK
        text name
    }
    users {
        uuid id PK
        text email UK
    }
    memberships {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        enum role "owner, manager, staff"
        timestamptz removed_at
    }
    ingredients {
        uuid id PK
        uuid organization_id FK
        text base_unit FK
    }
    menu_items {
        uuid id PK
        uuid organization_id FK
        text square_item_id "unique per org"
        text name
    }
    menu_item_variations {
        uuid id PK
        uuid menu_item_id FK
        text square_variation_id "unique per org"
        text name
        numeric price
    }
    recipes {
        uuid id PK
        uuid menu_item_variation_id FK "this or a prep item"
        uuid produces_ingredient_id FK "this or a dish"
        numeric yield_qty_base "prep recipes only"
        timestamptz effective_from
        timestamptz effective_to "null means current"
    }
    recipe_lines {
        uuid id PK
        uuid recipe_id FK
        uuid ingredient_id FK
        numeric qty_base
    }
    modifiers {
        uuid id PK
        uuid organization_id FK
        text name
    }
    modifier_recipe_lines {
        uuid id PK
        uuid modifier_id FK
        uuid menu_item_variation_id FK "null means all dishes"
        uuid ingredient_id FK
        numeric qty_delta_base "signed"
        timestamptz effective_from
        timestamptz effective_to
    }
    pos_orders {
        uuid id PK
        uuid location_id FK
        text square_order_id "unique per org"
        text state
        timestamptz closed_at
        timestamptz inventory_applied_at "claimed once"
        jsonb raw
    }
    pos_order_lines {
        uuid id PK
        uuid pos_order_id FK
        uuid menu_item_variation_id FK
        numeric quantity
    }
```

**The other 11 tables**

| Area | Tables |
|---|---|
| Auth | `accounts`, `sessions` |
| Units | `units`, `unit_conversions` |
| Raw POS data, in use | `pos_order_line_modifiers`, `unmapped_pos_items` |
| In the schema, but no code uses them yet | `pos_connections`, `webhook_events`, `pos_refunds`, `invoices`, `invoice_lines` |

#### System architecture

Solid lines and boxes are built. Dashed ones are planned.

```mermaid
flowchart LR
    BROWSER["Browser or phone"]

    subgraph APP["Next.js app"]
        PROXY["proxy.ts<br/>redirects signed-out visitors"]
        PAGES["Pages<br/>server components"]
        ACTIONS["Server actions<br/>role checks"]
        AUTH["Auth.js<br/>Google or local dev sign-in"]
        DOMAIN["src/server<br/>org-scoped domain logic"]
        SIM["Sales simulator"]
        WH["Webhook endpoint"]
        WORKER["Webhook worker"]
    end

    subgraph PG["PostgreSQL"]
        TABLES[("Business tables<br/>and stock ledger")]
        SESSIONS[("users and sessions")]
        QUEUE[("webhook_events queue")]
    end

    SQUARE["Square POS<br/>OAuth, Catalog, Orders, webhooks"]
    CRON["Scheduled cron job"]

    BROWSER --> PROXY --> PAGES
    BROWSER --> ACTIONS
    BROWSER --> AUTH --> SESSIONS
    PAGES --> DOMAIN
    ACTIONS --> DOMAIN
    ACTIONS --> SIM --> DOMAIN
    DOMAIN -->|"SQL through Drizzle"| TABLES

    SQUARE -.->|"signed event"| WH
    WH -.->|"store once per event_id"| QUEUE
    QUEUE -.-> WORKER
    CRON -.->|"retry sweep, nightly reorder"| WORKER
    WORKER -.->|"fetch full order"| SQUARE
    WORKER -.->|"same processOrder path"| DOMAIN

    classDef planned stroke-dasharray: 5 5
    class WH,WORKER,QUEUE,SQUARE,CRON planned
```

The `webhook_events` table itself exists, with its unique `event_id` and a partial index for the queue. Nothing writes to it or reads from it yet.

#### Core flow: from a sale to a draft purchase order

```mermaid
sequenceDiagram
    autonumber
    participant POS as Sales simulator, later Square
    participant SO as processOrder
    participant DB as Postgres
    actor M as Manager
    participant RC as runReorderCheck

    POS->>DB: Insert pos_orders, lines and modifiers as received
    POS->>SO: Process this order
    SO->>DB: BEGIN, set inventory_applied_at where it is null
    alt Already applied or not completed
        DB-->>SO: No row, so stop
    else Claimed
        SO->>DB: Load recipes and modifiers
        SO->>SO: Expand the version in effect at closed_at
        SO->>SO: Apply modifiers, expand prep recipes, sum per ingredient
        SO->>DB: Insert sale movements, skip duplicates, return new rows
        SO->>DB: Subtract only the returned rows from on_hand
        SO->>DB: Upsert unmapped_pos_items for anything with no recipe
        SO->>DB: COMMIT
    end
    M->>RC: Click the reorder check button
    RC->>DB: Read on_hand plus what is already on order
    RC->>RC: Below reorder point: round up packs to reach par
    RC->>DB: Add lines to the one draft PO per supplier
    M->>DB: Review the draft and mark it sent
```

The reorder check runs when a manager clicks the button. Running it automatically every night is planned.

#### Wireframes

These are the original sketches from the planning phase, not screenshots.

| Desktop | Mobile |
|---|---|
| [Dashboard](docs/ux/dashboard.svg) | [Physical count](docs/ux/count-mobile.svg) |
| [Recipe mapping](docs/ux/recipe-mapping.svg) | [Waste log](docs/ux/waste-mobile.svg) |
| [Variance report](docs/ux/variance-report.svg) | |
| [Purchase order](docs/ux/purchase-order.svg) | |

![Variance report wireframe](docs/ux/variance-report.svg)

### Vouchy

#### Entity relationship diagrams

There are 16 tables, drawn from the [migrations](https://github.com/trevorwattles/Vouchy/tree/main/supabase/migrations). `users` below is Supabase's own `auth.users` table. Tables that appear in both diagrams are the same table, and some plain columns are left out.

##### Businesses, locations and deals

```mermaid
erDiagram
    categories ||--o{ subcategories : "divided into"
    categories ||--o{ businesses : "main category"
    businesses ||--o{ business_subcategories : "tagged with"
    subcategories ||--o{ business_subcategories : "applied as"
    areas ||--o{ locations : contains
    businesses ||--o{ locations : operates
    locations ||--o{ location_hours : "open during"
    businesses ||--o{ deals : offers
    deals ||--o{ deal_locations : "limited to"
    locations ||--o{ deal_locations : honors
    businesses ||--o| business_private : "staff-only details"

    areas {
        text id PK
        text name
        text time_zone
        float latitude
        float longitude
        boolean is_active
    }
    categories {
        text id PK
        text name
        integer sort_order
        boolean is_active
    }
    subcategories {
        text id PK
        text category_id FK
        text name
        boolean is_active
    }
    businesses {
        uuid id PK
        text category_id FK
        text name
        text tagline
        text image_path
        text status "draft, active, paused, ended"
    }
    business_subcategories {
        uuid business_id PK, FK
        text subcategory_id PK, FK
        text category_id FK "must match on both sides"
    }
    locations {
        uuid id PK
        uuid business_id FK
        text area_id FK
        text street
        float latitude
        float longitude
        boolean is_active
    }
    location_hours {
        bigint id PK
        uuid location_id FK
        smallint weekday "0 is Sunday"
        time opens_at
        time closes_at "can be the next day"
    }
    deals {
        uuid id PK
        uuid business_id FK
        text title
        text kind "bogo, free, percent_off, amount_off"
        integer percent_off "percent_off deals only"
        integer amount_off_cents "amount_off deals only"
        integer max_redemptions
        text limit_period "day, week, month, lifetime"
        smallint_array blackout_days
        timestamptz starts_at
        timestamptz expires_at "null means no end date"
        boolean all_locations
        text status "draft, active, paused, ended"
    }
    deal_locations {
        uuid deal_id PK, FK
        uuid location_id PK, FK
        uuid business_id FK "must match on both sides"
    }
    business_private {
        uuid business_id PK, FK
        text contact_name
        text contact_email
        date agreement_signed_on
        date agreement_ends_on
    }
```

Two tables carry an extra column so the database can catch bad links:

- `deal_locations.business_id` means a deal can only be honored at its own business's locations.
- `business_subcategories.category_id` means a business can only be tagged with types from its own category.

##### Members and redemptions

```mermaid
erDiagram
    users ||--|| profiles : has
    users ||--o{ memberships : "pays for"
    users ||--o{ saved_deals : saves
    deals ||--o{ saved_deals : "saved as"
    users |o--o{ redemptions : redeems
    deals ||--o{ redemptions : "redeemed as"
    locations ||--o{ redemptions : "redeemed at"
    users ||--o| staff : "may be"
    users |o--o{ change_log : "changed by"

    users {
        uuid id PK
        text email
    }
    profiles {
        uuid id PK, FK
        text display_name
    }
    memberships {
        uuid id PK
        uuid user_id FK
        text plan "monthly, yearly, complimentary"
        text status "active, past_due, canceled, expired"
        timestamptz current_period_end
        text provider
        text provider_subscription_id
    }
    saved_deals {
        uuid user_id PK, FK
        uuid deal_id PK, FK
        timestamptz created_at
    }
    redemptions {
        uuid id PK
        uuid user_id FK "cleared if the account is deleted"
        uuid deal_id FK
        uuid location_id FK
        uuid business_id FK
        uuid request_id "unique per user, makes retries safe"
        text confirmation_code
        date local_date "limits count by this"
        text deal_title "copied, so history never changes"
        timestamptz redeemed_at
    }
    staff {
        uuid user_id PK, FK
        text role "admin, editor"
    }
    change_log {
        bigint id PK
        uuid changed_by FK
        text table_name
        uuid row_id
        text action
        timestamptz changed_at
    }
    deals {
        uuid id PK
        uuid business_id FK
    }
    locations {
        uuid id PK
        uuid business_id FK
    }
```

#### System architecture

Solid lines and boxes are built. Dashed ones are planned.

```mermaid
flowchart LR
    GPS["Phone location"]

    subgraph APP["Expo app for iOS and Android"]
        SCREENS["Screens<br/>Home, Food, Deal Detail, Saved"]
        ORIGIN["Search origin<br/>position or center of Summerlin"]
        REPO["Deals repository"]
        MOCK["Sample data<br/>works offline"]
        ACCOUNT["Sign-in and<br/>redeem screen"]
    end

    subgraph SUPA["Supabase"]
        RULES["Row level security<br/>and grants"]
        SEARCH["search_deals"]
        REDEEM["redeem_deal"]
        DB[("Postgres and PostGIS")]
        PHOTOS[("Photos bucket")]
        LOGIN["Supabase Auth"]
    end

    TEAM["Vouchy team"]
    DASH["Supabase dashboard"]
    ADMIN["Admin tool"]
    PAY["Payment processor"]

    GPS --> ORIGIN --> SCREENS
    SCREENS --> REPO
    REPO -->|"find deals"| SEARCH --> RULES
    REPO -->|"areas, categories, food types"| RULES
    REPO -->|"when set to mock"| MOCK
    RULES --> DB
    TEAM -->|"enters deals by hand"| DASH --> DB

    ACCOUNT -.-> LOGIN
    ACCOUNT -.-> REDEEM
    REDEEM -->|"does its own checks"| DB
    SCREENS -->|"photos"| PHOTOS
    TEAM -.-> ADMIN -.-> RULES
    PAY -.->|"membership status"| DB

    classDef planned stroke-dasharray: 5 5
    class ACCOUNT,ADMIN,PAY planned
```

The app only holds the publishable key, so the access rules decide what it can reach. The photos bucket is ready, but the sample deals use images from the web.

#### Core flows

##### Finding deals (built)

```mermaid
sequenceDiagram
    autonumber
    actor P as Person
    participant APP as Vouchy app
    participant S as search_deals
    participant DB as Postgres

    P->>APP: Open the app
    alt Location shared and within 50 miles of an area
        APP->>APP: Use their position, rounded to about 100 m
    else Not shared, unavailable or too far away
        APP->>APP: Use the center of Summerlin
    end
    P->>APP: Pick a category, food type, offer or Open Now
    APP->>S: Search with position and filters
    S->>DB: Find live deals at active locations that honor them
    opt Open Now is on
        S->>DB: Drop closed locations, using the area's time zone
    end
    S->>S: Keep the closest location for each deal
    S-->>APP: Deals, closest first
    APP-->>P: Show deals with distances
```

The position is sent with each search and never stored.

##### Redeeming a deal (database built, screen planned)

```mermaid
sequenceDiagram
    autonumber
    actor M as Member
    participant APP as Redeem screen, planned
    participant R as redeem_deal
    participant DB as Postgres
    actor C as Cashier

    M->>APP: Tap Redeem at the counter
    APP->>R: Deal, location and a new request ID
    R->>R: Stop if not signed in
    R->>DB: Lock this member and deal
    R->>DB: Look for this request ID
    alt Request already recorded
        R-->>APP: Same confirmation as before
    else New request
        R->>DB: Check membership, live deal, location, excluded days and limit
        alt A check fails
            R-->>APP: The reason, and nothing is recorded
        else All checks pass
            R->>DB: Record the redemption with a copy of the deal
            R-->>APP: Confirmation code and server time
        end
    end
    APP-->>M: Show the result
    M->>C: Show the confirmation screen
```

The lock means two phones on one account can't beat the limit, and the request ID means a retry on a bad signal never counts twice.

## 4. What we learned

### From ParLevel

**1. Store what happened, not just the current number.** The obvious design is an `on_hand` column that goes up and down. That tells you the number but never why it changed, and "why" is the whole point of a variance report. In ParLevel every change is a row in `stock_movements`, and on-hand is the sum. Triggers reject `UPDATE`, `DELETE` and `TRUNCATE`, so a mistake is fixed by adding a `void` row that exactly reverses the bad one. `on_hand` still exists, but only as a cache updated in the same transaction.

**2. A `source_type` + `source_id` pair isn't a real foreign key.** The first ERD linked movements to their cause that way, and nothing would have stopped a movement from pointing at a row that doesn't exist. The exclusive arc uses one real foreign key column per source plus `CHECK (num_nonnulls(...) = 1)`. It looks clunkier, but each source also gets its own unique index, and that index is what makes retries safe.

**3. Constraints can enforce rules that usually live in app code.** Two examples:
   - Composite foreign keys on `(organization_id, id)` make it impossible for one restaurant's recipe to use another's ingredient, even if a query has a bug.
   - A recipe edit creates a new version, and an exclusion constraint on the time range stops two versions from overlapping. Last week's sales still use last week's recipe.

**4. Units and cost are harder than they look.** Everything is stored in one base unit per ingredient as `NUMERIC`. Getting there can take several steps, like case → can → oz → g, so the converter searches for a path through generic and ingredient-specific conversions. Weighted average cost has its own trap: the formula breaks when on-hand is zero or negative, which is normal when sales get recorded before a delivery does. In that case the average resets to the delivery's cost.

**5. "Never double-counts" and "works under load" are different claims.** The constraints do stop double-counting. But a stress test run for this report showed that orders processed at the same time can still deadlock. Details are in [Concurrency](#concurrency).

### From Vouchy

**6. A phone app can't be trusted to enforce rules.** Anyone can pull the key out of the app and call the database directly, so hiding a button protects nothing. In Vouchy the rules live in Postgres. Grants decide which operations are allowed at all, and row level security decides which rows. Both have to be right, and new tables need to start locked.

**7. Checking a limit and recording its use have to be one step.** "Count the redemptions, then insert one" looks fine until two requests count at the same time. A lock fixes that. It doesn't fix retries, which need a separate request ID, because a retry after a lost signal isn't a race. They're two different problems.

**8. "Once per month" is a time zone question.** Limits reset on the business's local calendar, so each redemption stores the local date as well as the exact time. "Open now" has the same problem, plus places that close after midnight, so a closing time can belong to the next day.

**9. Pick the database from the shape of the data.** We compared Supabase, Firebase and Convex. Firestore is better offline, but businesses, locations, deals and redemptions are all linked, and "closest first" needs location queries. Postgres with PostGIS handles both.

## 5. Does it integrate with AI?

### ParLevel

**No, not today.** The app makes no AI calls. AI was always a stretch goal, and the core loop came first.

The plan, in order:

1. **Invoice scanning.** Take a photo of a supplier invoice, have the Claude API pull out the line items, and have a person confirm each one before it counts. The `invoices` and `invoice_lines` tables are ready for this, with `image_url`, `ai_confidence` and `confirmed` columns. Invoices would never write stock themselves. Only a receipt does, so a misread invoice couldn't corrupt the ledger.
2. **Plain-English questions**, such as "what did I waste most last week?"
3. **Usage forecasting** to suggest better par levels.

### Vouchy

**No.** Vouchy makes no AI calls. Search and filtering are ordinary SQL. We did use AI to build it, which is covered next.

## 6. How we used AI to build it

### ParLevel

**Planning.** We started from a [detailed prompt](claude-code-planning-prompt.md) covering the problem, the data-design rules and the scope. It told Claude Code not to write any application code yet. Claude Code produced the proposal, ERD, system design, sequence diagrams and wireframes on November 19 ([`707457b`](https://github.com/trevorwattles/DatabaseProject/commit/707457b), [`78ca803`](https://github.com/trevorwattles/DatabaseProject/commit/78ca803)). It also ended with a list of open questions, which we settled in [`deb5fb5`](https://github.com/trevorwattles/DatabaseProject/commit/deb5fb5): hide expected quantities during counts, measure variance as of submit time, and use Google sign-in with database sessions.

**Giving it rules.** [CLAUDE.md](CLAUDE.md) holds the design principles every AI session has to follow, such as "ledger, not a counter", "never float" and "every query is scoped to an organization". [AGENTS.md](AGENTS.md) tells it to read the installed Next.js docs instead of trusting its training data.

**Where the AI-drafted plan was wrong.** The first draft looked finished, but Easton's review in [PR #1](https://github.com/trevorwattles/DatabaseProject/pull/1) found real problems. Some came from our own prompt:

| First draft | Problem | Fix |
|---|---|---|
| Movements linked by `source_type` + `source_id` | No referential integrity | Exclusive arc |
| Refunds add stock back | The food was already made, so this hides real usage | Refunds are stored raw and never restock |
| "Comped" as a waste reason | Comps are already rung up as sales, so they'd count twice | Removed |
| No starting balance | The first variance report would show the whole stock as "found" | An opening count, excluded from variance |
| One editable recipe per dish | Editing it would change the meaning of past sales | Versioned recipes |

**Checking the result.** For this report we had Claude Code read the code, run the tests and build, set the app up from scratch, and stress-test order processing on real Postgres. All 35 tests passed, but the stress test still found two concurrency problems the tests don't cover. Our takeaway is that AI gets to a convincing version fast, and the useful work is trying to break it.

### Vouchy

**What AI did.** Claude Code wrote most of the code: the app's first version in October, and the filters, database and live data connection on December 10. Our part was deciding what to build, choosing between options and approving plans before they were built.

**Planning before code.** For the database, we described the business model and asked for a plan before anything was built. Claude Code compared three database options and asked questions that changed the design. Our answers were:

| Question | Decision | Effect on the design |
|---|---|---|
| How do people get access? | Paid membership | A `memberships` table that only the payment system can write to |
| How is a deal confirmed in the store? | Show the screen and tap | `redeem_deal` returns a code and the server's time |
| When is an account needed? | Only to save or redeem | Visitors can read live deals without signing in |
| Can a business have several locations? | Yes | Address and hours moved from the business to its locations |

**Where we changed its ideas.** It proposed a long list of filter categories. We cut that down to a few food types, combined all drinks and sweets, and made activities, health and beauty, and services one category each. We also decided that only Food should open its own screen, since it's the only one with types inside it.

**Checking the result.** The design was first run in a temporary Postgres database. After it went live, a [test script](https://github.com/trevorwattles/Vouchy/blob/main/scripts/check-database.ts) tried to break the rules: reading drafts, editing deals as a visitor, giving yourself a membership, and redeeming five times at once. One check failed on the first live run. The mistake turned out to be in the AI-written test, not the database, so a failing test needs reviewing as much as the code does.

## 7. Why these projects interest us

### ParLevel

Small restaurants run on thin margins, and a lot of money leaks out through food cost: over-portioning, spoilage, waste nobody writes down. Most owners can tell it's happening but can't say where. We wanted to build something we could actually sell to small businesses and franchise owners, and connecting to a real point-of-sale system makes it a real-world data problem instead of a class exercise.

### Vouchy

This is the one we want to go forward with as a business. The plan is to sign up local businesses, starting in Summerlin in Las Vegas, enter their deals ourselves, and charge customers for a membership. That makes the database decisions real: a business has to trust that a once-a-month deal is only used once a month, and a member has to trust that a deal in the app is still good when they walk in.

## 8. Failover, scaling, performance, authentication, concurrency

ParLevel currently runs locally against Postgres in Docker. It has not been deployed. Vouchy runs in the iOS simulator against a hosted Supabase development database. It isn't in an app store.

### Failover

#### ParLevel

**Implemented**
- Each ledger write is a single transaction. If the app or database dies partway, Postgres rolls everything back, including the claim on the order, so it can be processed again.
- Raw orders are saved before they are processed, so a failure there doesn't lose the sale.
- `on_hand` can be checked against the ledger at any time with `reconcileCache`, and the tests do this.

**Planned**
- Managed Postgres on Neon, which would handle backups and failover. The database driver was chosen to work with both Docker and Neon.
- A queue worker that retries failed events. Today nothing automatically picks up an order whose processing failed.
- Reconnect handling. The connection pool has no error handler or retry logic yet, so a database failover would show up as errors.

#### Vouchy

**Implemented**
- Redeeming a deal is one transaction inside the database. It either fully happens or leaves nothing behind.
- Every redemption carries a request ID, so the app can safely retry after losing signal and get the original confirmation back.
- If a request fails, the deal screens show an error with a retry button. If the phone's location is off or slow, the app measures distance from the center of Summerlin instead.

**Planned**
- A separate production database on Supabase's paid plan, which includes daily backups. The development database is on the free plan, which can pause after a week without use.
- Offline support. Nothing is cached on the phone today, so no signal means no deals. The app has a sample data mode, but it's a developer setting, not a fallback.

### Scaling

#### ParLevel

**Implemented**
- The app server holds no user state. Sessions and data live in Postgres, so several copies could run behind a load balancer.
- Every business row carries `organization_id`, so data could later be partitioned by customer.

**Planned**
- Hosting on Vercel with Neon's pooled connections. Each app instance opens up to 5 connections, so the database's connection limit is likely the first bottleneck.
- Processing sales from a queue, so a lunch rush doesn't slow down page loads.
- The ledger only grows. At a large enough size it would need partitioning by date, or balance snapshots at each count.

#### Vouchy

**Implemented**
- There's no server of our own to scale. The phone calls Supabase's API, which manages the database connections.
- New cities and categories are rows in `areas` and `categories`, so expanding past Summerlin doesn't need a new app release.
- A search returns at most 200 deals by default and never more than 500.

**Planned**
- A radius limit and a spatial index. Today a search works out the distance to every live deal, which is fine for one area but not for many cities.
- Loading deals in pages. The app currently takes everything in one response.

### Performance

#### ParLevel

**Implemented**
- The dashboard reads the cached `on_hand` instead of summing the ledger.
- `stock_movements (location_id, ingredient_id, occurred_at)` supports "on hand as of this time", which every count and variance report uses. `(organization_id, movement_type, occurred_at)` is there for usage and waste reports.
- Nearly every foreign key column is indexed, and partial indexes keep small sets small: open unmapped items and the pending webhook queue.
- Recipes load once and expand in memory when many orders are processed together.

**Measured:** the demo seed pushed 1,248 orders through the real processing path, creating 11,474 sale movements, in about 5 seconds. That's one run on a laptop with a local database, so treat it as a rough number.

**Known limit:** processing a single order loads every recipe in the organization. That's fine for one menu, but it should be cached before handling live webhooks.

#### Vouchy

**Implemented**
- `search_deals` does the filtering, distances, opening hours and sorting in the database, so a screen gets its list in one request instead of one per deal.
- `redemptions (user_id, deal_id, local_date)` is indexed to match the limit check.
- Photos show a blurred placeholder while they load.

**Measured:** ten searches against the live development database each returned all 25 sample deals. The first took 1.0 second and the other nine took 0.10 to 0.15 seconds. That's from a laptop with very little data, so it says nothing about heavy load.

**Known limit:** Supabase's advisor gives 12 performance warnings about overlapping access policies on the same tables. They don't matter at this size but should be merged before launch.

### Authentication

#### ParLevel

**Implemented**
- Auth.js with Google sign-in and **database sessions**, so deleting a session row signs that person out.
- `proxy.ts` redirects visitors with no session cookie. That's only a convenience. The real check is `requireMember()`, which looks up the session and membership on every page and action.
- Actions check roles. Recipes, suppliers, purchase orders and receiving need a manager or owner. Staff can log waste and do counts.
- Server functions take an organization context and filter by it, and composite foreign keys back that up in the database.
- The local dev sign-in only works with `DEV_LOGIN=1` and is always off in production.

**Not done:** Google sign-in needs real OAuth keys, so for this report we only tested the dev sign-in. Postgres row-level security and encrypted Square token storage are planned.

#### Vouchy

**Implemented in the database**
- **Row level security on all 16 tables**, plus explicit grants. Visitors can only read live deals and the businesses behind them. Members can only read their own profile, saved deals, membership and redemptions.
- Members can't write to `memberships` or `redemptions` at all. The only way to add a redemption is `redeem_deal`, which checks the membership itself.
- Staff have `admin` and `editor` roles, and only admins can change the staff list.
- The app ships with only the publishable key, which is limited by the rules above.

**Not done:** the app has no sign-in screen yet. We tested the rules with temporary accounts on the live development database. They couldn't give themselves a membership or a staff role, or see each other's data.

### Concurrency

#### ParLevel

**Implemented**
- **Orders apply once.** `processOrder` claims an order with a conditional `UPDATE`, so a second worker gets nothing back.
- **Constraints are the safety net.** The unique index on `(pos_order_line_id, ingredient_id)` means a repeated sale can't be inserted twice, and each other source has its own. Delivery receipts also carry an idempotency key, so a double-clicked "Receive" does nothing.
- **The cache can't drift.** `on_hand = on_hand + delta` is atomic and only runs for rows that were really inserted.
- **Row locks** (`SELECT ... FOR UPDATE`) protect average cost during receiving, count submission and recipe edits.

**Stress test on Postgres 17, five connections**

| Test | Result |
|---|---|
| Same order processed 5 times at once | Applied once, skipped 4 times |
| 200 different orders, 20 at a time | 144 applied. **56 hit a deadlock** and rolled back cleanly |
| Cache compared to the ledger afterwards | No drift |
| Reorder check run 3 times at once | **Ordered about three times what was needed** |

**Known problems**
- **Deadlocks.** Two orders that share ingredients can lock the same inventory rows in opposite order. Updating rows in a fixed order should prevent this, and a retry would cover whatever is left. This has to be fixed before live webhooks.
- **Over-ordering.** Simultaneous reorder checks each see the same shortage and all add to the draft. A lock per location would fix it. Running the check twice in a row is safe and tested.

**Planned:** `webhook_events.event_id` is already unique, so a repeated Square webhook would be dropped on insert. The worker would claim events with `FOR UPDATE SKIP LOCKED`.

#### Vouchy

**Implemented**
- **A lock per member and deal.** `redeem_deal` takes an advisory lock before counting past redemptions. Without it, two phones on one account could both see "0 used" and both redeem.
- **A request ID per tap.** A unique constraint on `(user_id, request_id)` and a lookup inside the lock mean a double tap or a retry returns the first redemption.
- **No blocking between customers.** The lock only covers one member and one deal, so different people can redeem at the same time.

**Tested on the live development database**

| Test | Result |
|---|---|
| Five simultaneous redemptions of a once-a-month deal | Exactly one went through |
| Same request sent again | Returned the original redemption |

**Not tested:** many different members redeeming at once.

## 9. Running it locally

### ParLevel

You need Node 24+ and Docker.

```bash
npm install

docker run -d --name parlevel-db -e POSTGRES_USER=parlevel -e POSTGRES_PASSWORD=parlevel \
  -e POSTGRES_DB=parlevel -p 5433:5432 -v parlevel-pgdata:/var/lib/postgresql/data postgres:17

cp .env.example .env.local
```

Edit `.env.local`. [.env.example](.env.example) explains every variable, but these are the only ones you need to run it locally:

| Variable | Set it to |
|---|---|
| `DATABASE_URL` and `DATABASE_URL_UNPOOLED` | The local Docker URL shown at the top of `.env.example` |
| `AUTH_SECRET` | Any long random string (`openssl rand -base64 32`) |
| `DEV_LOGIN` | `1`, to sign in without Google keys |
| `SEED_OWNER_EMAIL` | The email you'll sign in with |
| `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` | Empty, unless you have Google keys |

The Square and token encryption variables aren't used yet.

```bash
npm run db:migrate   # create the schema
npm run db:seed      # demo pizza shop with 4 weeks of history
npm run dev          # http://localhost:3000, sign in with SEED_OWNER_EMAIL
```

| Command | What it does |
|---|---|
| `npm test` | 35 tests against an in-process Postgres. No database needed |
| `npm run typecheck`, `npm run lint`, `npm run build` | Code checks and production build |
| `npm run db:generate` | Create a migration after a schema change |
| `npm run db:studio` | Browse the database |

### Vouchy

You need Node 20+ and either Xcode or Android Studio. This uses the built-in sample data, so no keys are needed:

```bash
git clone https://github.com/trevorwattles/Vouchy.git
cd Vouchy
npm install
cp .env.example .env.local   # then set EXPO_PUBLIC_DATA_SOURCE=mock
npm run ios                  # or: npm run android
```

The [Vouchy README](https://github.com/trevorwattles/Vouchy#getting-started) covers connecting it to a Supabase project.

## 10. More documents

- [Project log](PROJECT_LOG.md): dates, work and hours
- [Original proposal](docs/PROPOSAL.md): full ERD, flows, decisions and schedule. Some of what it describes isn't built, and this report is the current status
- [Collaboration report](docs/COLLABORATION.md)
- [Vouchy repo](https://github.com/trevorwattles/Vouchy): code, migrations, design system and setup
