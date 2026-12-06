# Cura — notes for AI agents

- Monorepo with npm workspaces: `services/api` (Express, TypeScript run by tsx) and `apps/desktop` (Vite + React + Electron).
- Money is always integer paise. Never use floats for money.
- The cloud is mocked on purpose. Keep providers behind the interfaces in `services/api/src/providers/`; don't call cloud SDKs from routes.
- Privacy: no date of birth stored, under-18s blocked, consent records are append-only. Keep those rules and their tests in `services/api/test/api.test.ts`.
- UI follows the red + black design (Archivo, JetBrains Mono, accent #E3262F). Styles live in `apps/desktop/src/styles.css`.
- Check before commit: `npm test` and `npm run typecheck`.
- Never commit `.env` or `services/api/data/`.
