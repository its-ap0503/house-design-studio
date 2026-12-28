/*
 * Renders the pictures that ship with the app into `out/pictures`; `scripts/webp.mjs` then packs them into `public/pictures`.
 *   npx tsx --tsconfig tsconfig.json scripts/pictures.ts <designs|items|openings|interiors> [part/parts] [id,id,…]
 * Pictures that are there already are left alone, so a run can be stopped and taken up again.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { itemDef } from '@/catalog/items';
import { defaultItem } from '@/catalog/items';
import { VARIANTS } from '@/catalog/items/variants';
import { OPENING_STYLES } from '@/catalog/openings';
import { INTERIOR_STYLES } from '@/catalog/styles';
import { type Design, makeDesign } from '@/design/generate';
import { createProject, makeLevels } from '@/model/defaults';
import { Draft } from '@/model/draft';
import type { Project, Vec3 } from '@/model/types';
import { autoLook } from '@/render/tonemap';
import { cutout, picture } from './lib/render';

const [, , kind = 'designs', part = '1/1', only = ''] = process.argv;
const [nth, parts] = part.split('/').map(Number) as [number, number];
const wanted = only ? new Set(only.split(',')) : null;
const designs: Design[] = JSON.parse(readFileSync('src/data/designs.json', 'utf8'));
const folder = `out/pictures/${kind}`;
mkdirSync(folder, { recursive: true });

/** A bare plot with a pale floor, for pictures of single things. */
function studio(): { project: Project; draft: Draft } {
  const s = 400;
  const project = createProject({ levels: makeLevels(1, 0, 9), site: { boundary: [{ x: -s, y: -s }, { x: s, y: -s }, { x: s, y: s }, { x: -s, y: s }], setbacks: { front: 0, rear: 0, left: 0, right: 0 }, roadSide: 'south', roadWidth: 0, ground: 'paint:#f1f0ee:matt', surroundings: 'open' } });
  return { project, draft: new Draft(project) };
}

const orbit = (target: Vec3, turn: number, climb: number, far: number): Vec3 => {
  const [a, b] = [(turn * Math.PI) / 180, (climb * Math.PI) / 180];
  return [target[0] + Math.sin(a) * Math.cos(b) * far, target[1] + Math.sin(b) * far, target[2] + Math.cos(a) * Math.cos(b) * far];
};

const EVEN = { sky: 'studio' as const, hide: new Set(['roof', 'context', 'ceiling'] as const), look: 'natural' as const, exposure: -2.8, width: 224, height: 224, samples: 48 };

function item(key: string, file: string): void {
  const v = VARIANTS.find((x) => x.key === key)!;
  const def = itemDef(v.type)!;
  const base = defaultItem(v.type);
  const { project, draft } = studio();
  const [w, d, h] = base.size;
  const high = def.mount === 'ceiling';
  const wall = def.mount === 'wall';
  // Things on a wall need the wall, and things on a table stand on the floor for their portrait.
  if (wall) draft.wall('L0', { x: -9, y: d + 0.1 }, { x: 9, y: d + 0.1 }, 'interior', { thickness: 0.2, finishLeft: 'paint:#f1f0ee:matt', finishRight: 'paint:#f1f0ee:matt' });
  const z = high ? 0 : wall ? Math.max(0.6, base.z) : 0;
  draft.item('L0', v.type, { x: 0, y: d / 2 }, 0, base.size, { options: v.options, z, light: base.light });
  const level = project.levels[0]!;
  const middle = high ? level.height - level.slab - h / 2 : z + h / 2;
  const round = Math.hypot(w, d, h);
  const fov = 24;
  const target: Vec3 = [0, middle, -d / 2];
  const flat = h < 0.12 && !wall;
  const far = Math.max(0.5, (Math.max(h * 1.12, Math.hypot(w, d) * 0.93, round * 0.86) / 2 / Math.tan((fov * Math.PI) / 360)) * 1.04);
  const [turn, climb] = high ? [28, 6] : wall ? [w > 1.6 ? 14 : 24, 8] : flat ? [24, 42] : def.size[2] > 1.7 ? [30, 15] : [32, 24];
  cutout(project, { position: orbit(target, turn, climb, far), target, fov }, file, { ...EVEN, backdrop: ['site', 'wall', 'slab', 'floor'], floating: high });
}

function opening(id: string, file: string): void {
  const s = OPENING_STYLES.find((x) => x.id === id)!;
  const { project, draft } = studio();
  const wall = draft.wall('L0', { x: -9, y: 0 }, { x: 9, y: 0 }, 'exterior', { finishLeft: 'paint:#f1f0ee:matt', finishRight: 'paint:#f1f0ee:matt' });
  draft.opening(wall, 9, s.type, s.id, s.width, s.height, s.sill, {});
  const [w, h] = [s.width, s.height];
  const target: Vec3 = [0, s.sill + h / 2, 0];
  const far = (Math.max(h * 1.22, w * 1.16) / 2 / Math.tan((26 * Math.PI) / 360));
  cutout(project, { position: orbit(target, 16, 4, far + 0.3), target, fov: 26 }, file, { ...EVEN, backdrop: ['site', 'wall', 'slab', 'floor'] });
}

function design(id: string, file: string): void {
  const p = makeDesign(designs.find((d) => d.id === id)!)!;
  picture(p, p.cameras[0]!, file, { width: 432, height: 270, samples: 16, textureSize: 256, ...autoLook(false) });
}

/** The living room of a house that has this style inside. */
function interior(id: string, file: string): void {
  const d = designs.filter((x) => x.interior === id).sort((a, b) => Math.abs(a.area - 260) - Math.abs(b.area - 260))[0];
  const p = d ? makeDesign(d) : null;
  const v = p?.cameras.find((c) => /living|family/i.test(c.name)) ?? p?.cameras.find((c) => c.levelId);
  if (p && v) picture(p, v, file, { width: 480, height: 270, samples: 96, textureSize: 512, ...autoLook(true) });
}

const jobs: Record<string, { ids: string[]; make: (id: string, file: string) => void }> = {
  designs: { ids: designs.map((d) => d.id), make: design },
  items: { ids: VARIANTS.map((v) => v.key), make: item },
  openings: { ids: OPENING_STYLES.map((s) => s.id), make: opening },
  interiors: { ids: INTERIOR_STYLES.map((s) => s.id), make: interior },
};
const job = jobs[kind];
if (!job) throw new Error(`Unknown kind of picture: ${kind}`);
const start = performance.now();
let done = 0;
for (const [i, id] of job.ids.entries()) {
  if (i % parts !== nth - 1 || (wanted && !wanted.has(id))) continue;
  const file = `${folder}/${id}.png`;
  if (existsSync(file) || existsSync(`public/pictures/${kind}/${id}.webp`)) continue;
  job.make(id, file);
  if (++done % 20 === 0) console.log(done, 'pictures,', ((performance.now() - start) / 1000 / done).toFixed(2), 's each');
}
console.log('finished', kind, part, done, 'pictures in', Math.round((performance.now() - start) / 1000), 's');
