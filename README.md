# Noir Ledger

A premium, private household finance tracker for 3–4 people. Noir Ledger uses a black canvas, crisp white typography, and pale-orange accents. It runs entirely on your machine—no paid services, external APIs, or cloud account required.

## What works

- Household and per-person dashboard filtering
- Integer-paise money storage and Indian number formatting
- Add, edit, search, filter, and delete transactions
- Income, expenses, transfers, savings, investment, debt, loan, refund, and adjustment types
- Transfers and investment contributions excluded from income/expense calculations
- Accounts, categories, budgets, goals, investments, debts, and loan views
- Interactive cash-flow, spending, and reporting charts
- Four-person multi-month demo dataset
- CSV export, JSON backup, browser PDF printing, and SQLite persistence
- Responsive desktop, tablet, and mobile layouts
- Automated tests for core financial calculations

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The frontend proxies API calls to Express on port `3001`.

For a production build:

```bash
npm run build
npm start
```

Open [http://localhost:3001](http://localhost:3001).

## Run in Replit

1. Import this private GitHub repository into Replit.
2. Choose the Node.js template if prompted.
3. Run `npm install` in Shell.
4. Click **Run**, or run `npm run dev`.
5. Open the web preview for port `5173`.

The included `.replit` file configures the command automatically.

## Database

The SQLite database is created automatically at:

`data/finance.db`

WAL mode and foreign-key checks are enabled. The database file is deliberately ignored by Git so private household data cannot be committed accidentally.

## Backup and restore

From **Settings → Data safety**:

- **Download JSON backup** creates a complete portable snapshot.
- **Export all CSV** downloads transaction data for spreadsheets.

To make a raw database backup, stop the app and copy `data/finance.db` somewhere safe. To restore a raw backup, stop the app, replace that file, and restart. JSON imports are validated by the API but intentionally require a reviewed local restore to avoid accidental destructive replacement.

## Start with an empty database

Stop the app, move `data/finance.db` to a safe backup location, and restart. The current release seeds demo data when no people exist; to use an empty dataset immediately, delete demo rows in SQLite or adapt the seed block in `server/db.ts` before first launch.

## Known limitations

- Receipt metadata/storage, automated recurring-entry drafting, and full JSON overwrite restore are not yet exposed in the interface.
- PIN protection is a browser-level preference in this release, not cryptographic database encryption.
- Market prices and investment values are manual by design; no external finance API is used.
