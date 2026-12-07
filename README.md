# Tilli POS — Frontend

The web app for Tilli, Kemlok Technologies' POS for bars and restaurants: the landing page, sign-up and
setup wizard, the owner dashboard, and the tills (which keep working offline).
React + Vite + TypeScript + Tailwind, Spatial theme.

The API lives in the **TilliPOS_Backend** repository. Run it first: this app sends every `/api` request
to `http://localhost:4000` while you develop.

```
src/
  pages/        Landing, Auth (sign in, register, verify, reset), Setup, Till (staff PIN),
                Pos (Point of Sale, Waiting List), Inventory, EndDay, AppPages (dashboard, staff, admin, billing)
  components/   AppShell (sidebar, top bar, page hero), icons
  lib/          api (talks to the backend), till + idb (offline till and outbox), me, nav
  shared/       rules shared with the backend: money, bill totals, expected cash, business day, IDs,
                permissions (keep identical to the backend's src/shared)
  styles/       spatial.css (theme), landing.css
public/img/     logo and photos
```

## Run it on your computer

1. Start the backend first (see the TilliPOS_Backend README): `npm run dev` there.
2. In this folder:

```bash
npm install
npm run dev          # or Ctrl+Shift+B in VS Code
```

3. Open **http://localhost:5173**.

## Build

```bash
npm run build        # type-checks, then writes the site to dist/
```
