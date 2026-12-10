# Collaboration report

**Trevor Wattles · CS 452 final project: ParLevel · December 10, 2026**

Repo: https://github.com/trevorwattles/DatabaseProject

## Hours

| Activity | Who it helped | Hours |
|---|---|---:|
| Plan review and PR #1 with Easton Crowther | Me | [TODO: hours you spent on this together] |
| In-class pitch | [TODO] | [TODO: hours] |
| In-class final presentations, 12/10 | [TODO] | [TODO: hours] |
| Reviewing or helping classmates | Them | [TODO: hours] |
| Teams posts and replies | [TODO] | [TODO: hours] |
| **Total (at least 3 required)** | | **[TODO: total]** |

## How others contributed to my project

### Easton Crowther: plan review (PR #1)

Easton opened [pull request #1](https://github.com/trevorwattles/DatabaseProject/pull/1) on November 19, and I merged it on November 23. It changed five files (374 lines added, 130 removed), mostly the proposal and its ERD. The changes that mattered most:

- **Movement sources became real foreign keys.** My plan linked each stock movement to its cause with a `source_type` and `source_id` pair, which the database can't check. Easton replaced it with one foreign key column per source and a rule that exactly one is set.
- **Opening counts.** My plan had no starting balance, so the first variance report would have shown the entire stock as "found".
- **Refunds no longer restock.** The food has already been made, so putting it back would hide real usage.
- **Versioned recipes.** Editing a recipe no longer changes what past sales used.
- **Separate receipts.** One purchase order can arrive in several deliveries, and a double-clicked "Receive" can't count twice.
- **"Comped" was removed as a waste reason**, because comped meals are already recorded as sales.

These are some of the strongest parts of the final design, and all of them are in the schema today.

### Easton Crowther: building the app

Easton and I worked on the app together. The code was committed from Easton's account:

- **November 30** ([`e79cdf4`](https://github.com/trevorwattles/DatabaseProject/commit/e79cdf4)): the Next.js project, the 35-table schema, the migrations and 12 schema tests
- **December 7** ([`c89b842`](https://github.com/trevorwattles/DatabaseProject/commit/c89b842)): the ledger logic, sign-in, all the app screens and the rest of the 35 tests

[TODO: how you worked together, and one or two specific things each of you did on these two pieces]

### Feedback from classmates

[TODO: feedback from your in-class pitch. Who gave it, what they said, and what you changed because of it]

[TODO: questions or comments from the final presentation on 12/10]

## How I contributed to others

[TODO: whose project you reviewed or helped with, what you suggested or fixed, and what came of it. Repeat for each person]

[TODO: specific ways you helped Easton while building ParLevel]

[TODO: Teams posts or replies that helped classmates, with links]

## What I took from it

[TODO: one or two sentences in your own words. Easton's review is a good example to build on: an outside reader found gaps in a plan that already looked finished]
