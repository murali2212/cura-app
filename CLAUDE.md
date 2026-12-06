# Cura — notes for AI agents

- Monorepo with npm workspaces: `services/api` (Express, TypeScript run by tsx) and `apps/desktop` (Vite + React + Electron).
- Money is always integer paise. Never use floats for money.
- The cloud is mocked on purpose. Keep providers behind the interfaces in `services/api/src/providers/`; don't call cloud SDKs from routes.
- Privacy: no date of birth stored, under-18s blocked, consent records are append-only. Keep those rules and their tests in `services/api/test/api.test.ts`.
- UI follows the red + black design (Archivo, JetBrains Mono, accent #E3262F). Styles live in `apps/desktop/src/styles.css`.
- Check before commit: `npm test` and `npm run typecheck`.
- Payments: credit only through `applyPayment` (verified signature, once per payment id, exact amount). Never show a fake success; label anything mocked "Simulated".
- Auto-stops (₹0, 20 min idle, spending limit, 5 min offline) are in `engine.ts`; the desktop app sends heartbeats with idle seconds.
- Reduced motion is respected everywhere except the Home carousel (agreed with Murali). Only the two Home hero buttons use the chrome style; other buttons are plain glass.
- Never commit `.env` or `services/api/data/`.

## Working on Murali's Windows PC

Murali asks for changes in plain words and watches the result in the running app. Do the whole job yourself: edit, run the commands, restart the app. Never ask him to paste commands.

- The app lives in `C:\murali projects\cura-app` (clone of github.com/murali2212/cura-app, branch main). Murali prefers short, plain answers.
- PowerShell blocks `npm.ps1`, so always use `npm.cmd` (or run through `cmd /c`).
- Before starting work: `git pull`. If `node_modules\electron\dist\electron.exe` is missing, run `node node_modules\electron\install.js` (npm skips Electron's download script).
- Run the app: `npm.cmd run desktop` (API on 127.0.0.1:8787, Vite on 5173, Electron window). Start it in the background so you can keep working.
- Closing the Cura window only hides it to the tray. To restart, stop the old copy first:
  `Get-NetTCPConnection -LocalPort 8787,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; Get-Process electron -ErrorAction SilentlyContinue | Stop-Process -Force`
- Changes in `apps/desktop/src` (React, CSS) show at once (hot reload). Changes in `apps/desktop/electron/` (window, tray, title bar) or `services/api` need the full restart above.
- After a change: `npm.cmd run typecheck` (and `npm.cmd test` if you touched the API), then restart if needed, then tell Murali what changed in one or two lines.
- Commit after each change he's happy with (`git commit`, messages in plain English). Push to GitHub only when he says so.
- Window details: no grey Windows title bar (`titleBarStyle: 'hidden'` + transparent `titleBarOverlay`, 32 px). The top bar is the drag area; the account, bell, credits and search sit at the right edge just below the window buttons.
