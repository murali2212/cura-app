# Reanderly: Windows demo setup and acceptance gate

This branch is a **private demo foundation**, not a production-ready paid GPU service. The default is a fully runnable local simulation. Real provider configuration is deliberately separate. No account keys are committed.

## 1. Windows local checkout and installation

Use the latest Node.js 22 LTS patch, Git, and PowerShell. In your existing project:
```powershell
Set-Location 'C:\murali projects\cura-app'
git status --short
git fetch origin
git switch reanderly-demo-readiness
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run desktop
```

Before switching, checkpoint your own uncommitted work. Do not reset or overwrite local changes. The original main branch remains untouched. If the Electron executable was omitted by a previous install with scripts disabled, run `node node_modules/electron/install.js` and retry desktop.

The browser alternative is `npm.cmd run dev`, then visit http://localhost:5173. API health: http://127.0.0.1:8787/health. If either port is occupied, close the other known Reanderly instance; do not kill unrelated processes. The API is intentionally bound to loopback for this private test.

### Windows verification and recovery

- `npm.cmd run build` compiles the API and builds the desktop renderer. To run the compiled API, use `npm.cmd run start:built -w services/api`.
- Start the demo API, then run `npm.cmd run test:electron -w apps/desktop`. It opens the real built renderer in a disposable profile, verifies the onboarding API and preload bridge, and checks the Windows encrypted session store. Set `REANDERLY_SMOKE_PROFILE` to a dedicated profile directory if you want to control cleanup.
- To isolate ports, set `API_PORT` and the matching `VITE_API_URL` before starting or building, and `CURA_DEV_PORT` for the desktop development server. The renderer accepts one configured loopback HTTP API origin. If a port is occupied, choose a free port or stop your own known process.
- Windows desktop sessions use OS-protected storage. The browser demo uses browser local storage. An Electron environment without supported key storage keeps its active token in memory.
- First startup imports `db.json` into `db.json.sqlite`, if a legacy file exists. The legacy file contains sensitive historical data and stays intact. Keep both under restricted access. The SQLite revision check stops a stale writer from replacing newer state. Run operator scripts that modify metadata with the API stopped.
- To back up committed metadata, run `npm.cmd run backup:local -w services/api -- demo '<new-absolute-backup-file>'`. Use `pilot` for isolated pilot metadata. Back up local drive files separately with the API stopped for a consistent recovery point. Protect the outbox according to the applicable retention plan.
- Rehearse restoration in a disposable checkout. Put the backup at the corresponding `services/api/data[/pilot]/db.json.sqlite`, copy the matching drive snapshot, start in the correct mode on spare ports and verify project, wallet and file records. Keep a copy of the destination before replacing any production or pilot data. Reverting to the previous branch uses its original JSON at the migration point. Changes made afterward in SQLite require an explicit export and reconciliation before rollback.

## 2. Configuration modes

Copy the repository's `.env.example` into an untracked root `.env` (or update your existing file by hand; do not overwrite secrets). Stop and restart the API after changing environment variables. In local mode, the .env file is loaded by the API from the repository root.

| Mode | Configuration | Result |
|---|---|---|
| Local demo | APP_MODE=demo, AUTH_MODE=demo, GPU_PROVIDER=mock, STORAGE=local, PAYMENT_PROVIDER=mock | Simulated email sign-in, simulated GPU sessions/renders and test credits; real local uploads and persistence |
| Private identity pilot | APP_MODE=pilot, AUTH_MODE=google, valid Google OAuth credentials, GPU_PROVIDER=mock, PAYMENT_PROVIDER=disabled | Real Google identity, isolated local pilot database, no live charge |
| Cashfree sandbox pilot | As previous; PAYMENT_PROVIDER=cashfree_sandbox; sandbox client ID, secret and designated test phone | Actual test payment link via Cashfree sandbox; authenticated server-side read-back verifies exact amount; credits are non-cash. Draft policy acknowledgement in Settings required. |
| IBEE preflight | As identity pilot; GPU_PROVIDER=ibee; scoped read token + workspace ID | Read-only provider diagnostics. All GPU launches and renders stay blocked. |

Separate private pilot data is stored under `services/api/data/pilot/`. The API commits a versioned SQLite snapshot and uses a local file outbox. Run one API process per data directory. Production database constraints, hosted backups and real email delivery are still open. Google account configuration is explained in [GOOGLE_AUTH.md](GOOGLE_AUTH.md), IBEE in [IBEE-PILOT.md](IBEE-PILOT.md), and the draft policy review in [POLICY-REGISTER.md](POLICY-REGISTER.md).

If configuring S3, use a dedicated private test bucket and verify endpoint, credentials, encryption and actual region. The current adapter supports S3 or compatible object storage; guest filesystem/D: drive mounting, versioned-object deletion and real VM persistence are not validated. Never use customer data in the demo.

## 3. Live test sequence and limits

1. Start local demo without credentials; verify /health identifies mock GPU/payment and local storage. Sign in, inspect draft policies, upload a small non-sensitive file, download it, restart API and verify persisted data; launch and stop a **simulated** session.
2. Configure Google's **test** OAuth client and exact loopback callback. Verify real sign-in, cancel, logout and account isolation. Do not paste credentials in source, chat or logs.
3. Review/acknowledge the draft policies in Settings. This does not constitute legally binding Terms acceptance.
4. Only if the operator has approved Cashfree sandbox access: open a test link in the system browser and check payment status. Only exact INR link payment verified via server API credits the sandbox wallet. No live credentials, payout, money movement, or paid VM authorization.
5. Only if the operator has approved IBEE read-only access: run the preflight script. No VM is created. Confirm provider's real plan/image catalog, billing and licensing.
6. Live Run remains blocked until licensed image + GPU app, secure streaming, durable project sync, verified cost cap and provider cleanup are implemented/tested. This is an intentional safety gate, not a connection failure.
7. Before public launch: hosted DB/database migrations, reviewed public policy pages, registered operator details, Google branding, real email, monitoring, deployment and verified billing. Live payments remain disabled.

## 4. Git and review

The review branch preserves the main branch and existing media assets. Pulling the branch does not copy your local .env or data; both remain local, and the branch build/test checks must be rerun on your Windows laptop. The cloud CI/build does not prove actual Windows Electron behavior or third-party account configuration.

No developer can guarantee zero bugs. A release is considered ready only after the relevant tests and the actual Windows demo checklist pass.
