# Noir Ledger

Noir Ledger is a private, self-hosted personal-finance application for a small group of friends. It runs from one Mac, stores data in SQLite on that Mac, and is shared privately through Tailscale.

Each login has a completely separate financial workspace. The master account can create, disable, or permanently delete users, but cannot see another user's transactions, balances, goals, investments, debts, reports, or backups.

## What is included in v2.1.0

- Premium one-screen dashboard with cash flow, spending mix, financial health, net worth, goals, and loan commitments
- Unified Activity ledger for income, expenses, transfers, savings, investments, debts, and loans
- Manual bank, cash, and credit-card accounts with live balances and no bank connection
- Personal goals and recurring monthly funds linked to the account holding the money
- Personal debts and structured loans with repayments, EMIs, foreclosure, and live outstanding balances
- Aggregate stock portfolios, mutual funds, SIPs, deposits, bonds, valuations, dividends, and payouts
- Interactive reports with date filters, category and account charts, tag intelligence, icons, and financial insights
- Apple Silicon desktop application and private browser access through the host Mac

## Privacy model

- No public registration
- One first-run master account
- Master-created usernames and temporary six-digit PINs
- Salted `scrypt` PIN hashes; raw PINs are never stored
- Private, HTTP-only, same-site session cookies
- Login throttling after repeated failures
- Database-level ownership checks on every financial query and mutation
- Personal exports and backups never include another user’s records
- Maximum of five active accounts

## Install on the host Mac

Download `Noir-Ledger-2.1.1-arm64.dmg` from the latest GitHub Release, open it, and drag **Noir Ledger** into **Applications**.

The app is not Apple-notarized. For the first launch, Control-click **Noir Ledger**, choose **Open**, then confirm.

On first launch:

1. Create your master display name, username, and six-digit PIN.
2. Open **User Management**.
3. Create one username and temporary six-digit PIN for each friend.
4. Give credentials to each friend privately.
5. Ask each friend to sign in and change the temporary PIN under **Settings**.

The desktop database is stored at:

`~/Library/Application Support/Noir Ledger/data/finance.db`

## Private access with Tailscale

Tailscale is the recommended free hosting method. The Mac remains the server and source of truth. It must stay powered on, awake, connected to the internet, signed into Tailscale, and running Noir Ledger.

1. Install Tailscale on the host Mac and create a Personal tailnet.
2. Invite each friend to the tailnet.
3. Have each friend install Tailscale and accept the invitation.
4. Launch Noir Ledger on the Mac.
5. In Terminal on the Mac, run:

   ```bash
   tailscale serve --bg 3219
   ```

6. Tailscale prints a private HTTPS URL similar to:

   `https://your-mac.your-tailnet.ts.net`

7. Share that URL with the invited friends. It is accessible only while connected to the tailnet.

To inspect or disable sharing:

```bash
tailscale serve status
tailscale serve reset
```

## User roles

### Master

- Uses a normal private finance workspace
- Creates personal usernames and temporary PINs
- Enables or disables access
- Permanently deletes a user only after typing the exact username
- Cannot inspect or export another user's finance data

### Personal user

- Signs in with username and six-digit PIN
- Sees only their own dashboard and financial records
- Can change their PIN
- Can export their own CSV and JSON backup

There is no household dashboard, combined reporting, shared transaction view, or anonymous/public information.

## Backups

Every user can download a personal JSON backup and CSV export. For a complete server backup:

1. Quit Noir Ledger.
2. Copy `finance.db` to Google Drive or another safe location.
3. Restart Noir Ledger.

Do not run the live SQLite database directly from a Google Drive-synchronised folder. Use Drive only for stopped/snapshot backup copies.

## Local development

Requires Node.js 20+ and pnpm.

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173`. The frontend proxies the Express API on `127.0.0.1:3001`.

Use a temporary database during authentication testing:

```bash
NOIR_DATA_DIR=/tmp/noir-ledger-test pnpm start
```

## Build the macOS app

```bash
pnpm desktop:dist
```

Installers are written to `release/`. The local command and GitHub workflow build the Apple Silicon installer only.

## Limitations

- The host Mac must stay online for friends to connect.
- Users cannot recover forgotten PINs themselves; the master must replace or recreate the account.
- The installer is not code-signed or notarized until an Apple Developer certificate is configured.
- Automatic Google Drive backups, receipt uploads, and recurring-entry generation are future enhancements.
