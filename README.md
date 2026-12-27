# Reanderly (formerly Cura)

Desktop app for renting cloud Windows GPU machines in India: open Blender or DaVinci Resolve on a cloud GPU, keep files on Cloud Drive, run renders, pay per minute from a prepaid ₹ wallet.

**Status:** UI rebuilt from the "Cura — Desktop App UI" design (red + black), with the changes agreed later: video previews, a Home carousel, glass buttons, search, notifications and no separate Apps tab. The cloud is **mocked**: GPU machines and renders are simulated, payments are simulated (you pick success or failure), sign-in codes are written to a local outbox, and Cloud Drive stores files on your own disk (or AWS S3 if you set it up). Nothing costs money yet. See [docs/CONNECT_PROVIDERS.md](docs/CONNECT_PROVIDERS.md).

## Private demo readiness branch

See [Windows setup and pilot modes](docs/DEMO-SETUP.md) for the current configuration, real Google OAuth and Cashfree sandbox paths, IBEE preflight and remaining launch blockers. The original description below applies to the default local simulation.

## Run it

You need [Node.js 22+](https://nodejs.org) and Git.

```bash
git clone https://github.com/murali2212/cura-app.git
cd cura-app
npm install
npm run dev
```

Then open http://localhost:5173. Create an account (you must be 18+). New accounts get six sample projects (Ravel Apartment, Lantern Short, Tidepool Spin…) with preview videos and ₹1,240.50 of test credit; untick that at sign-up, or remove them later in **Settings › Account**. Sign in again later with a one-time email code: while email is mocked the code is shown on screen and written to `services/api/data/outbox.log`.

Search with **Ctrl+K** or **/**.

As a desktop window (Electron, with tray icon):

```bash
npm run desktop
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | API tests (billing, auto-stop, renders, drive, DPDP rules) |
| `npm run typecheck` | Type-checks API and UI |
| `npm run build` | Builds the UI into `apps/desktop/dist` |

To make the simulated clock fast (1 second = 1 billed minute): `SIM_SPEED=60 npm run dev` (PowerShell: `$env:SIM_SPEED=60; npm run dev`).

## Layout

```
apps/desktop/        Electron + React UI (Vite)
  electron/          Window, tray (session time, cost, Stop), start with Windows, idle time, optional overlay
  public/previews/   Project preview videos and stills
  src/pages/         Home, Projects, Project, Cloud Drive, Renders, Billing, Settings, Sign-up
services/api/        Local control plane (Node + Express)
  src/engine.ts      Sessions, per-minute billing, auto-stop, render queue
  src/privacy.ts     DPDP notice (English + Hindi), purposes, age check
  src/erase.ts       Account erasure and the 3-year inactivity sweep
  src/seed.ts        Sample projects
  src/providers/     GPU (mock), storage (local disk / S3), payments (mock), email (outbox)
  scripts/           Operator scripts: breach notice, complaint replies
docs/                How to connect real providers
brand.json           Company name, grievance officer, notice version (fill before launch)
.env.example         Settings; copy to .env. Never commit .env
```

Local data (accounts, wallet, files) lives in `services/api/data/`, which is git-ignored. Delete that folder to start fresh.

## Rules the app enforces

- Opening an app needs at least 15 minutes of credit, otherwise a "Not enough credit" dialog. One app at a time: launching another asks "Stop X and launch Y?".
- Billing is per minute. Sessions stop at ₹0, after 20 minutes idle, at the project's monthly spending limit, and after 5 minutes without a heartbeat (offline). A dialog says why and what it cost. A warning shows when 15 minutes of credit are left.
- Cura lives in the system tray; closing the window keeps sessions running. The floating overlay is off by default.
- Renders queue per user and bill per frame (₹1.20, placeholder price).

## Privacy (DPDP Act 2023)

- Sign-up blocks under-18s (no parental-consent flow). Date of birth is checked, never stored.
- Itemised privacy notice; separate consent per purpose, recorded with time and notice version. Optional consents can be withdrawn in **Settings › Privacy & data**.
- Notice in English and Hindi (the Hindi text needs a check by a native speaker and the lawyer).
- Data rights: download my data (with a plain summary), correct name, change email only with a code sent to the new address, nominate someone, raise a complaint (ticket number, reply due in 30 days, tracked in Settings), delete account (files and projects erased; tax and consent records kept with the person removed).
- Accounts unused for 3 years get a 48-hour warning, then are erased.
- Breach notices reach users in the app and by email; `npm run breach` also drafts the 72-hour report for the Data Protection Board.
- Before launch: fill `brand.json`, and have a lawyer review `services/api/src/privacy.ts`.

## Cloud storage on AWS (optional)

Set in `.env`: `STORAGE=s3`, `S3_BUCKET=<your bucket>`, `AWS_REGION=ap-south-1`, and configure AWS keys with `aws configure`. `S3_ENDPOINT` points it at any S3-compatible store instead (e.g. IBEE object storage).

## Next steps

See [docs/CONNECT_PROVIDERS.md](docs/CONNECT_PROVIDERS.md): real GPU adapter (IBEE L4), stream client, drive letter (WinFsp), hosted database and sign-in, Razorpay, Amazon SES, signed installer.
