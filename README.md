# Noir Ledger

Noir Ledger is a premium private household-finance tracker with a black, white, and pale-orange interface. The same source produces:

1. A browser app hosted by GitHub Pages, with data stored privately in that browser.
2. A standalone macOS desktop app, with an Express API and local SQLite database.

## Open the web app

After GitHub Pages is enabled, open:

**https://dalton-rohil.github.io/Personal_finance_dashboard/**

The web edition is fully static and needs no server account. Its data is stored in the browser's local storage on that device. Use **Settings → Download JSON backup** regularly. Clearing browser/site data also clears the working copy.

## Install on macOS

Download the latest `Noir-Ledger-*.dmg` from the repository's **Actions** artifact or a GitHub Release, open it, and drag **Noir Ledger** into **Applications**.

Because the current build is not Apple-notarized, macOS may block the first launch. Control-click the app, choose **Open**, then confirm **Open** once. Future launches work normally.

Desktop data is stored separately from the app in the standard macOS Application Support folder:

`~/Library/Application Support/Noir Ledger/data/finance.db`

## Features

- Household and individual dashboards for up to four people
- Indian rupee and lakh/crore number formatting
- Integer-paise calculations to avoid floating-point money errors
- Income, expense, transfer, savings, investment, debt, loan, refund, and adjustment records
- Transaction add, edit, delete, search, and per-person/month filtering
- Accounts, categories, budgets, savings goals, investments, debts, and reports
- Interactive cash-flow, category, and monthly comparison charts
- CSV export, JSON backup, and print-to-PDF reports
- Responsive desktop, tablet, and mobile interface
- Demo household covering multiple months

## Local web development

Requires Node.js 20+ and pnpm.

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173`. Express runs on port `3001`; SQLite is created at `data/finance.db`.

Build and run the production web/server edition:

```bash
pnpm build:web
pnpm start
```

Then open `http://127.0.0.1:3001`.

## Build the browser-hosted edition

```bash
pnpm build:pages
```

This creates a static `dist/` bundle configured for the `/Personal_finance_dashboard/` GitHub Pages path. The workflow in `.github/workflows/pages.yml` builds and deploys it on every push to `main`.

In GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions** once. Deployment status appears in the **Actions** tab.

## Build the macOS app

Launch a development desktop build:

```bash
pnpm desktop:dev
```

Create `.dmg` installers:

```bash
pnpm desktop:dist
```

Installers are written to `release/`. The macOS workflow can also build them on GitHub: open **Actions → Build macOS desktop app → Run workflow** and download the `Noir-Ledger-macOS` artifact after it completes.

## Backups

- Web edition: use **Settings → Download JSON backup** or **Export all CSV**.
- Desktop edition: use the same in-app actions, or quit the app and copy the SQLite database from Application Support.
- Never commit `data/finance.db`; database files are excluded by `.gitignore`.

## Privacy model

Noir Ledger has no analytics, paid services, external finance APIs, or cloud database. GitHub Pages hosts only the application code. Financial data remains on the browser/device where it was entered.

## Current limitations

- Browser data does not automatically sync between devices.
- macOS installers are not code-signed or notarized until an Apple Developer certificate is configured.
- Receipt attachments and automatic recurring-entry generation remain future enhancements.
