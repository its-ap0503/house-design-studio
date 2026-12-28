/*
 * Draws up the design library: finds a recipe that works for every design, names it, and writes the list the
 * gallery shows. Run with `npm run designs`. The houses themselves are made from their recipes when they are opened.
 * `npm run designs medium:40` tries the first 40 of a tier and writes nothing.
 */
import { type ChildProcess, fork } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { buildDesign, describe, type Design, makeDesign } from '@/design/generate';
import { faults, warnings } from '@/design/check';
import { landscape } from '@/design/outside';
import { COUNTS, Namer, draftRecipe } from '@/design/recipes';
import { Rng } from '@/model/rng';
import type { Tier } from '@/model/types';

const AREA: Record<Tier, [number, number]> = { modest: [32, 135], medium: [85, 340], luxury: [230, 1150] };
const TRIES = 240;

interface Ask { tier: Tier; i: number; from: number }
interface Found {
  /** Number of the try that worked, or -1. */
  k: number;
  /** Designs with the same mark look alike. */
  twin: string;
  design: Omit<Design, 'name'> | null;
  family: ReturnType<typeof draftRecipe>['family'];
  tries: number;
  why: string[];
}

/** The first recipe from a try on that makes a house without faults. */
function find({ tier, i, from }: Ask): Found {
  const why: string[] = [];
  /** Works, but the app has something to say about it. Better than no home at all. */
  let spare: Found | null = null;
  for (let k = from; k < TRIES; k++) {
    const { family, ...d } = draftRecipe(tier, i, k);
    const h = buildDesign({ ...d, name: '' });
    const bad = h ? faults(h)[0] : 'no plan';
    if (!h || bad) { why.push(bad!.replace(/[\d.]+/g, 'n')); continue; }
    const facts = describe(h);
    // After many tries a little more floor is better than no design.
    if (facts.area < AREA[tier][0] || facts.area > AREA[tier][1] * (k > 25 ? 1.12 : 1)) { why.push('size'); continue; }
    // The app checks its own homes: nobody should open one and find a room below the code or a dark kitchen.
    const check = (cool: boolean): { bad: string | undefined; hot: number } => {
      const list = warnings(makeDesign({ ...d, name: '', cool })!);
      return { bad: list.find((f) => f.topic !== 'comfort')?.title, hot: list.length };
    };
    const plain = check(false);
    if (plain.bad && spare) { why.push(plain.bad.replace(/[\d.]+/g, 'n')); continue; }
    if (plain.hot) {
      const cool = check(true);
      if (cool.hot < plain.hot && (!cool.bad || plain.bad)) d.cool = true;
    }
    const twin = [d.facade, d.scheme, d.volume, d.floors, d.beds, Math.round(facts.area / 12)].join();
    // The pool and the terrace come with the garden.
    landscape(h, { seed: d.seed, pool: d.pool });
    facts.has = describe(h).has;
    const found = { k, twin, design: { ...d, ...facts }, family, tries: k - from + 1, why };
    if (!plain.bad) return found;
    why.push(plain.bad.replace(/[\d.]+/g, 'n'));
    spare = found;
  }
  return spare ?? { k: -1, twin: '', design: null, family: draftRecipe(tier, i, 0).family, tries: TRIES - from, why };
}

async function lead(): Promise<void> {
  const only = process.argv[2]?.split(':');
  const jobs: Ask[] = (['modest', 'medium', 'luxury'] as const).flatMap((tier) => Array.from({ length: only ? (only[0] === tier ? Number(only[1]) : 0) : COUNTS[tier] }, (_, i) => ({ tier, i, from: 0 })));
  const start = performance.now();
  const hands = Array.from({ length: Math.min(jobs.length, availableParallelism()) }, () => fork(process.argv[1]!, ['hand'], { execArgv: process.execArgv }));
  const free = [...hands];
  const queue: { ask: Ask; done: (f: Found) => void }[] = [];
  const next = (): void => {
    while (free.length && queue.length) {
      const h: ChildProcess = free.pop()!;
      const { ask, done } = queue.shift()!;
      h.once('message', (f: Found) => { free.push(h); done(f); next(); });
      h.send(ask);
    }
  };
  const ask = (a: Ask): Promise<Found> => new Promise((done) => { queue.push({ ask: a, done }); next(); });
  for (const h of hands) h.on('exit', (code) => { if (code) { console.error('A helper has stopped with', code); process.exit(1); } });
  const answers = await Promise.all(jobs.map(ask));

  // Names and twins go in order, so that the list is the same however the work was shared out.
  const out: Design[] = [];
  const namer = new Namer();
  const twins = new Set<string>();
  const why = new Map<string, number>();
  const tries: Record<string, number> = {};
  for (const [n, job] of jobs.entries()) {
    let f = answers[n]!;
    const note = (): void => { tries[job.tier] = (tries[job.tier] ?? 0) + f.tries; for (const w of f.why) why.set(`${job.tier}: ${w}`, (why.get(`${job.tier}: ${w}`) ?? 0) + 1); };
    note();
    while (f.design && twins.has(f.twin)) {
      f = await ask({ ...job, from: f.k + 1 });
      f.why.push('twin');
      note();
    }
    if (!f.design) { console.log('gave up on', job.tier, job.i, JSON.stringify(draftRecipe(job.tier, job.i, 0))); continue; }
    twins.add(f.twin);
    out.push({ ...f.design, name: namer.name(f.family, job.tier, new Rng(`name:${f.design.id}`)) } as Design);
  }
  for (const h of hands) h.disconnect();
  for (const tier of Object.keys(tries)) console.log(tier, out.filter((d) => d.tier === tier).length, 'of', jobs.filter((j) => j.tier === tier).length, 'in', tries[tier], 'tries');
  console.log(Math.round((performance.now() - start) / 1000), 's');
  console.log([...why].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v} ${k}`).join('\n'));
  if (!only) writeFileSync('src/data/designs.json', `[\n${out.map((d) => JSON.stringify(d)).join(',\n')}\n]\n`);
  else for (const d of out.slice(0, 12)) console.log(d.id, d.name, d.facade, d.scheme, d.volume, d.interior, d.floors, d.beds, d.area, d.plot.join('x'), d.has.join(', '));
}

if (process.argv[2] === 'hand') process.on('message', (a: Ask) => process.send!(find(a)));
else await lead();
