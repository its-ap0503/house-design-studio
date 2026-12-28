/*
 * Writes a few designs of the library as files: `npx tsx --tsconfig tsconfig.json scripts/samples.mts <folder> <id> …`
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Design, makeDesign } from '@/design/generate';

// The file code belongs to the window, of which it only looks for one thing while loading.
Object.assign(globalThis, { window: {} });
const { encode } = await import('@/store/files');

const [folder = 'out/samples', ...ids] = process.argv.slice(2);
const designs: Design[] = JSON.parse(readFileSync('src/data/designs.json', 'utf8'));
mkdirSync(folder, { recursive: true });
for (const id of ids) {
  const p = makeDesign(designs.find((d) => d.id === id)!)!;
  writeFileSync(join(folder, `${p.name}.house`), encode(p));
  console.log(p.name);
}
