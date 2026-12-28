# House Design Studio

Windows desktop app (Electron) for designing whole houses: interiors, exteriors, structure, blueprints, photoreal pictures.
Read `docs/DESIGN.md` for what it is for, `docs/CODE.md` for how the code hangs together, and `docs/ROADMAP.md` for what is
done and what comes next. Keep the last two up to date when you finish something.

## Working rules

- The owner is Alok Pandey. Commits go out in their name with the git identity set in this clone, straight to `main`.
  Commit and push small steps often, so that nothing is ever lost.
- Everything stays inside this folder. Nothing is installed system-wide. Tools that are needed go into `vendor/` (git-ignored).
- The finished app works offline, keeps every file on the owner's PC, has no account and no telemetry.
- Easy to use comes first: plain words, sensible defaults, every value editable afterwards.
- Defaults are metric, rupees and Indian Standards; all three can be switched.
- Numbers from structure and cost are preliminary and the app says so.
- Settled choices are not asked again. Where something is open, take the sensible default, note it, and carry on.

## Commands

| Command | What it does |
|---|---|
| `npm ci` then `node node_modules/electron/install.js` | set up a fresh clone |
| `npm run dev:web` | the app in a browser, on port 5173 or the one Vite prints |
| `npm run dev` | the app in Electron, from source |
| `npm run typecheck`, `npm test` | must both pass before a push |
| `npx vitest run tests/unit/roof.test.ts` | one test file; run only what failed while fixing |
| `npm run designs` | draws up the design library again (about 2 minutes) into `src/data/designs.json` |
| `npm run tools`, then `npm run pictures` | renders the pictures that ship with the app; can be stopped and started again |
| `npm run dist` | Windows installer |

`npx tsx -e "…"` hangs in this project. Put throwaway code in a `.mts` file outside the repo and run it from the repo with
`npx tsx --tsconfig tsconfig.json <file.mts>`; imports such as `@/model/types` work.

## Style of the code

Two spaces, single quotes, lines up to about 170 characters, short doc comments in plain English that say why, not what.
TypeScript is strict with unchecked index access. No DOM outside `src/plan`, `src/view3d`, `src/ui` and `electron`.
Text in the app is in sentence case, in the words of someone who is not a CAD user.
