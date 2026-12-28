/*
 * Draws up the design library: finds a recipe that works for every design, names it, and writes the list the
 * gallery shows. Run with `npm run designs`. The houses themselves are made from their recipes when they are opened.
 */
import { writeFileSync } from 'node:fs';
import { buildDesign, describe, type Design } from '@/design/generate';
import { faults } from '@/design/check';
import { landscape } from '@/design/outside';
import { COUNTS, Namer, draftRecipe } from '@/design/recipes';
import { Rng } from '@/model/rng';
import type { Tier } from '@/model/types';

const AREA: Record<Tier, [number, number]> = { modest: [32, 135], medium: [85, 340], luxury: [230, 1150] };
const only = process.argv[2]?.split(':');
const out: Design[] = [];
const namer = new Namer();
const why = new Map<string, number>();
const twins = new Set<string>();
for (const tier of ['modest', 'medium', 'luxury'] as const) {
  const n = only ? (only[0] === tier ? Number(only[1]) : 0) : COUNTS[tier];
  const start = performance.now();
  let tries = 0;
  for (let i = 0; i < n; i++) {
    let done = false;
    for (let k = 0; k < 60 && !done; k++) {
      tries++;
      const { family, ...d } = draftRecipe(tier, i, k);
      const h = buildDesign({ ...d, name: '' });
      const note = (s: string): void => { why.set(`${tier}: ${s.replace(/[\d.]+/g, 'n')}`, (why.get(`${tier}: ${s.replace(/[\d.]+/g, 'n')}`) ?? 0) + 1); };
      if (!h) { note('no plan'); continue; }
      const bad = faults(h);
      if (bad.length) { note(bad[0]!); continue; }
      const facts = describe(h);
      if (facts.area < AREA[tier][0] || facts.area > AREA[tier][1]) { note('size'); continue; }
      const twin = [d.facade, d.scheme, d.volume, d.floors, d.beds, Math.round(facts.area / 12)].join();
      if (twins.has(twin)) { note('twin'); continue; }
      twins.add(twin);
      // The pool and the terrace come with the garden.
      landscape(h, { seed: d.seed, pool: d.pool });
      facts.has = describe(h).has;
      out.push({ ...d, name: namer.name(family, tier, new Rng(`name:${d.id}`)), ...facts });
      done = true;
    }
    if (!done) console.log('gave up on', tier, i, draftRecipe(tier, i, 0));
  }
  if (n) console.log(tier, out.filter((d) => d.tier === tier).length, 'of', n, 'in', tries, 'tries,', Math.round((performance.now() - start) / 1000), 's');
}
console.log([...why].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v} ${k}`).join('\n'));
if (!only) writeFileSync('src/data/designs.json', `[\n${out.map((d) => JSON.stringify(d)).join(',\n')}\n]\n`);
else for (const d of out.slice(0, 12)) console.log(d.id, d.name, d.facade, d.scheme, d.volume, d.interior, d.floors, d.beds, d.area, d.plot.join('x'), d.has.join(', '));
