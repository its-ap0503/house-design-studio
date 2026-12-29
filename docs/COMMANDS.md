# Commands and code style

## Commands

| Command | What it does |
|---|---|
| `npm ci`, then `npm run tools` | set up a fresh clone: packages, Electron, the renderer and the denoiser |
| `npm run dev:web` | the app in a browser, on port 5183 |
| `npm run dev` | the app in Electron, from source |
| `npm run typecheck`, `npm test` | must both pass before a push |
| `npm run test:pictures` | compares pictures of the processor and the graphics card, and strips with whole ones, in Edge |
| `npm run test:view` | checks in Edge that the 3D view does no needless work; `-- --soft` as on a PC without a graphics card |
| `npx vitest run tests/unit/roof.test.ts` | one test file; run only what failed while fixing |
| `npm run designs` | draws up the design library again (about 7 minutes) into `src/data/designs.json` |
| `npm run pictures` | renders the pictures that ship with the app; can be stopped and started again |
| `npm run build`, then `node tests/e2e/app.mjs` | uses the real app from start to end, about 2 minutes; on Linux under `xvfb-run -a` |
| `node tests/e2e/portable.mjs <exe> <folder>` | starts a packed app with the first `.house` file of a folder and looks at its window |
| `npm run dist` | Windows installer and portable version in `release/`; works on Windows and Linux |
| `npm run dist:dir` | only the folder with the packed app, which is quicker |
| `npm run icons`, `npm run licences` | after a change to the drawings in `build/`, or to the packages |

On GitHub, Actions, *Windows* packs, installs, uses and removes the app on a Windows machine. It is started by hand, as it uses the owner's free minutes.

`npx tsx -e "…"` hangs in this project. Put throwaway code in a `.mts` file outside the repo and run it from the repo with
`npx tsx --tsconfig tsconfig.json <file.mts>`; imports such as `@/model/types` work.

## Style of the code

Two spaces, single quotes, lines up to about 170 characters, short doc comments in plain English that say why, not what.
TypeScript is strict with unchecked index access. No DOM outside `src/plan`, `src/view3d`, `src/ui` and `electron`.
Text in the app is in sentence case, in the words of someone who is not a CAD user.
