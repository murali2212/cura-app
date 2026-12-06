# Cura

Desktop app for renting cloud Windows GPU machines in India: open Blender or DaVinci Resolve on a cloud GPU, keep files on Cloud Drive, run renders, pay per minute from a prepaid ₹ wallet.

**Status:** UI rebuilt from the "Cura — Desktop App UI" design (red + black). The cloud is **mocked**: GPU machines and renders are simulated, payments add test credits, and Cloud Drive stores files on your own disk (or AWS S3 if you set it up). Nothing costs money yet.

## Run it

You need [Node.js 20+](https://nodejs.org) and Git.

```bash
git clone https://github.com/murali2212/cura-app.git
cd cura-app
npm install
npm run dev
```

Then open http://localhost:5173. Create an account (you must be 18+), add test credits, create a project and press **Open in Blender**.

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
  electron/          Window, tray, single instance
  src/pages/         Home, Apps, Projects, Project, Cloud Drive, Renders, Billing, Settings, Sign-up
services/api/        Local control plane (Node + Express)
  src/engine.ts      Sessions, per-minute billing, auto-stop, render queue
  src/privacy.ts     DPDP notice, purposes, age check
  src/providers/     GPU provider (mock) and storage (local disk / S3)
brand.json           Company name, grievance officer, notice version (fill before launch)
.env.example         Settings; copy to .env. Never commit .env
```

Local data (accounts, wallet, files) lives in `services/api/data/`, which is git-ignored. Delete that folder to start fresh.

## Rules the app enforces

- Opening an app needs at least 15 minutes of credit. One app at a time.
- Billing is per minute. Sessions stop at ₹0 and at the project's monthly spending limit.
- Renders queue per user and bill per frame (₹1.20, placeholder price).

## Privacy (DPDP Act 2023)

- Sign-up blocks under-18s (no parental-consent flow). Date of birth is checked, never stored.
- Itemised privacy notice; separate consent per purpose, recorded with time and notice version. Optional consents can be withdrawn in **Settings › Privacy & data**.
- Data rights: download my data, correct name/email, nominate someone, raise a grievance, delete account (files and projects erased; tax and consent records kept with the person removed).
- Before launch: fill `brand.json`, have a lawyer review `services/api/src/privacy.ts`, and add real sign-in (email OTP).

## Cloud storage on AWS (optional)

Set in `.env`: `STORAGE=s3`, `S3_BUCKET=<your bucket>`, `AWS_REGION=ap-south-1`, and configure AWS keys with `aws configure`. `S3_ENDPOINT` points it at any S3-compatible store instead (e.g. IBEE object storage).

## Next steps

1. Real GPU provider adapter (IBEE Windows L4, AWS Mumbai g4dn fallback) behind `GpuProvider`.
2. Stream client so cloud apps open as native windows.
3. Cloud Drive as a real drive letter (WinFsp + rclone).
4. Real auth and database (e.g. Supabase), then Razorpay for UPI top-ups.
5. Signed Windows installer.
