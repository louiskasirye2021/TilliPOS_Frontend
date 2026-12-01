# Tilli

Point of sale for bars and restaurants, by Kemlok Technologies.

```
packages/core   shared rules: money, expected cash, business day, IDs, permissions (runs in browser and server)
apps/api        Node + Express API, PostgreSQL with row-level security
apps/web        React + Vite + Tailwind web app (owner dashboard and tills), Spatial theme
```

## Run it locally

You need Node 22+ and PostgreSQL 16 (`docker compose up -d` starts one).

```bash
npm install
cp apps/api/.env.example apps/api/.env     # then edit the values
export $(grep -v '^#' apps/api/.env | xargs)
npm run migrate                            # creates the database, the tilli_app role and the tables
npm run dev:api                            # http://localhost:4000/api/v1
npm run dev:web                            # http://localhost:5173
```

In development, SMS codes are printed in the API console.

## Tests

```bash
DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm test
```

Runs the core rules tests, the API tests against a throwaway database (including the
cross-business isolation tests), then builds the web app. CI runs the same on every push.

## How data is kept apart

Every business table has `business_id`. The API connects as `tilli_app`, which is not the
table owner and cannot bypass row-level security. Each request runs in a transaction that
sets `app.business_id`; the policies then show and accept only that business's rows.

## Rules

- Money is whole shillings (integers). Never floats.
- Schema changes are new numbered files in `apps/api/db/migrations`. Never edit an applied one.
- Never commit `.env`, database files or backups (`.gitignore` blocks them).

## Round 1 (done)

Sign-up with phone verification and a 30-day trial · owner sign-in, refresh, sign-out, password
reset · lockout after 5 wrong passwords or PINs · registering tills · staff with roles and PINs ·
PIN sign-in on a till · activity log · the app shell (sidebar, top bar, page hero) with the menu
filtered by role.

## Round 2 (done)

- **Menu and stock:** categories (with the station their tickets go to), items with price, cost, unit and
  reorder level, branch prices, opening stock, restock and damaged stock with a reason. Stock only changes
  through recorded movements, so every number has a history.
- **Tables:** added in ranges (1–8 Yellow, Terrace…).
- **Offline till:** the menu, tables and open bills are kept on the device (IndexedDB). Everything staff do is
  applied at once and queued; the queue is sent in order when the connection is there. Each operation has an
  id made on the till, so a resend never doubles a sale or the stock taken.
- **Selling:** open a bill on a table or by name, add rounds, quick add (“3 nile” + Enter), void lines (needs
  permission and a reason), pay with cash, MTN, Airtel, card, bank or credit, split payments, change worked out,
  discounts limited by role. Bill totals come from one shared calculation (`@tilli/core` `billTotals`).
- **Waiting List:** open bills; a table opened twice on two offline tills is flagged.
- **Business day and End of Day:** open with a float; End of Day shows each till's sync state, expected cash
  (same `expectedCash` rule everywhere), counted cash, short/over, MoMo totals and who collected what.
  It waits until every till has sent its sales (a manager can override). Bills still open move to the next day.

## Round 3 (done)

- **Landing page** at `/` for visitors: hero, photos, features, offline story, pricing (monthly/yearly), questions.
- **Setup wizard** at `/setup`, opened straight after a new owner confirms their phone (and from the
  dashboard until finished): business details and TIN, table naming (numbers, number + colour, area +
  number, names, rooms, no tables) with tables created for you, a ready-made bar or restaurant menu,
  staff and PINs, receipt text and paper width with a live preview, and which payment methods the till
  offers. Progress is saved, so the owner can finish later.
- The till only offers the payment methods the business switched on, and asks for the transaction ID
  for Mobile Money, card and bank (the server checks the same rules).

## Next (round 4)

Staff switching on a till while offline · kitchen and bar tickets · receipts and printing · refunds and
reopening a sale · Sales, Credit Sales and Reports pages · EFRIS · subscription payments.
