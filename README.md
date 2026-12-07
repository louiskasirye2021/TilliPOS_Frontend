# Tilli

Point of sale for bars and restaurants, by Kemlok Technologies.

```
backend/    Node + Express API, PostgreSQL with row-level security
            src/routes (endpoints), src/db (pool, migrations runner), db/migrations (SQL), test/
frontend/   React + Vite + Tailwind web app (landing page, owner dashboard, tills), Spatial theme
            src/pages, src/components, src/lib (API client, offline till), public/img
shared/     rules both sides use: money, bill totals, expected cash, business day, IDs, permissions
```

## Run it on your computer (VS Code + localhost)

You need three things installed once:

1. **Node.js 22 or newer** (nodejs.org, "LTS"). Check with `node -v`.
2. **PostgreSQL 16**, either
   - **Docker Desktop**, then in this folder run `docker compose up -d` (user `postgres`, password `postgres`), or
   - the **PostgreSQL 16 installer** for Windows/Mac. Remember the password you give the `postgres` user.
3. **VS Code** (optional extensions are suggested when you open the folder).

Then, in a VS Code terminal in this folder:

```bash
# 1. Settings for the API (Windows: copy backend\.env.example backend\.env)
cp backend/.env.example backend/.env
#    If you used the PostgreSQL installer, edit backend/.env and put your postgres
#    password in DATABASE_ADMIN_URL (postgres://postgres:YOUR_PASSWORD@localhost:5432/postgres).

# 2. Install packages and create the database
npm run setup

# 3. Start it: two terminals, or in VS Code press Ctrl+Shift+B ("Tilli: run both")
npm run dev:backend     # API on http://localhost:4000
npm run dev:frontend    # website on http://localhost:5173
```

Open **http://localhost:5173**. You'll see the landing page; click **Start free** to create a business.
The 6-digit SMS code is printed in the **backend terminal** (no real SMS is sent in development).

To try the till: finish setup, then in **Admin → Tills** click **Use this device as a till**, and sign
in with a staff PIN you created.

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
- Schema changes are new numbered files in `backend/db/migrations`. Never edit an applied one.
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
