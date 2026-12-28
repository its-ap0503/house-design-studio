# House Design Studio

Windows Electron app for designing whole houses: interiors, exteriors, structure, blueprints, photoreal pictures.
Read first: `docs/DESIGN.md` (purpose), `docs/CODE.md` (code), `docs/ROADMAP.md` (done, next), `docs/COMMANDS.md` (commands, code style). Update CODE and ROADMAP after each finished piece.

## Rules

- Owner: Alok Pandey. Commit in their name (this clone's git identity), straight to `main`; push small steps often.
- Stay inside this folder; no system-wide installs; tools go in `vendor/` (git-ignored).
- App: offline, files stay on owner's PC, no account, no telemetry.
- Ease of use first: plain words, sensible defaults, every value editable.
- Defaults metric, rupees, Indian Standards; all switchable.
- Structure and cost numbers are preliminary; app says so.
- Never re-ask settled choices. Open point: take sensible default, note it, carry on.
- Before a push `npm run typecheck` and `npm test` must pass. While fixing, run only what failed: `npx vitest run tests/unit/roof.test.ts`.
- `npx tsx -e "…"` hangs. Throwaway code: `.mts` file outside repo, run from repo with `npx tsx --tsconfig tsconfig.json <file.mts>`; `@/` imports work.
- No DOM outside `src/plan`, `src/view3d`, `src/ui`, `electron`.
