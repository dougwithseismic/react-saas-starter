# PRD 86: A proper commissions table

## Goal

The user's words (2026-11-30): "proper table and feature to see commissions an allow filtering
etcetc sorting and actions for each", about Admin → Affiliates → Commissions.

Today the tab is a flat list of the latest 200 commissions with one status dropdown. Each row is a
sentence ("Testy McTestersome · Pending · earned 29 Nov 2026 · via newsletter · on US$29.00 after
tax · …"). An admin running a program with real volume can't:

- find a commission;
- total what they're looking at;
- sort by amount;
- get from a commission to the affiliate, the customer or the payout that covers it.

The tab should work like the best admin tables (Stripe's payments list, Rewardful's and
FirstPromoter's commission views): every filter in the URL, totals for what's filtered, sortable
columns, and a menu of actions on every row.

## Locked decisions

### Server

- `GET /api/admin/affiliates/commissions` gains:
  - filters: status (several), affiliate, group, campaign tag, earned-from and earned-to dates, and a search across the affiliate's name, email and code, the organisation's name and the invoice id;
  - `sort` and `dir` over earned, amount, affiliate, status, approves-on and paid-on;
  - pagination: `limit` (25 to 100, default 50) with an opaque cursor.
- The response carries `totals` for the whole filtered set: count and amount per currency and per status. The pager says "1–50 of 312".
- `GET /api/admin/affiliates/commissions/export` returns the same filtered set as CSV, every page, with an audit rule like the statement export.
- The list joins what the table needs:
  - the affiliate (id, name, group);
  - the organisation (id, name), when it still exists;
  - the payout (id, month, reference), when paid;
  - the refunded and disputed amounts, so a reduced commission says why.

### The table

- It is built on the admin list primitives (`ListToolbar`, `TableRow`, `SidePanel` in `features/admin/list.tsx`) and the shared `Table` and `Menu` from `@repo/ui`, so it matches Users, Organisations and the forms inbox.
- **Columns:**
  - Affiliate (name, group under it);
  - Customer;
  - Commission (amount; the earned amount struck through when refunds reduced it);
  - Invoice base;
  - Rate;
  - Status (badge, with "approves 29 Dec" or "paid 5 Nov" under it);
  - Campaign;
  - Earned.
- On phones, rows become cards with the same facts and the same menu.
- **Filters** sit in a bar above the table: status chips with counts, affiliate (a search picker), group, campaign, and date presets (this month, last month, last 90 days, all time, custom). There's a clear-all, and each active filter shows as a removable chip.
- **State in the URL.** All of the table's state lives in TanStack Router search params, so a filtered, sorted view survives reload and Back, and can be shared.
- **Totals bar:** the total commission for the filter, then pending, approved and owed, paid, and reversed, per currency.
- **Row menu:**
  - open the affiliate;
  - show only this affiliate's commissions;
  - open the customer's organisation in admin;
  - open the invoice in Stripe, when the invoice id is a Stripe id (test-mode aware);
  - copy the commission id;
  - for approved and unpaid commissions, "Record the payout", which opens the existing payout form for that affiliate's month;
  - for paid commissions, "View the payout".
- **The row's drawer.** Clicking a row opens a drawer with the commission's whole story: the invoice, tax, base, rate, earned, refunds and chargebacks, and when it was approved, paid or reversed and by whom.
- **Selection:** pick rows (shift-click for a range) to export just those, or to total them.

### Rules

- **Nothing new writes commissions.** AGENTS.md says only billing's invoice listeners write them, and recording a payout marks them paid. So there's no hand approve, hold or reverse: refunds reverse automatically. A hold, if the owner wants one, is a later decision, parked.
- Viewers (the read-only demo role) can filter, sort, open and export, but can't record a payout.
- **A read-only MCP agent tool**, `list_commissions`, takes the same filters and sort, so an agent can answer "what do we owe in December?".
- **Performance:** indexes for the default sort (earned) and the common filters, added in the migration if they're missing. 10,000 commissions should load the first page in under 200 ms locally.

## Acceptance criteria

- WHEN an admin filters by status, affiliate, group, campaign or dates THEN the table SHALL show only matching commissions, the totals SHALL cover the whole filtered set, and the URL SHALL hold the filter.
- WHEN an admin sorts by a column THEN the server SHALL order across every page, not just the one loaded.
- WHEN an admin opens a row's menu THEN they SHALL be able to open the affiliate, the customer, the invoice and (if paid) the payout.
- WHEN an approved and unpaid commission's menu offers "Record the payout" THEN the payout form SHALL open for that affiliate's month.
- WHEN an admin exports THEN the CSV SHALL hold every commission matching the filter.
- WHEN a viewer opens the tab THEN they SHALL read, filter and export, and SHALL NOT see payout actions.

## Implementation Notes

(Filled in after shipping.)
