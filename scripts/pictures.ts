/*
 * Renders the pictures that ship with the app into `out/pictures`; `scripts/webp.mjs` then packs them into `public/pictures`.
 *   npx tsx --tsconfig tsconfig.json scripts/pictures.ts <designs|items|openings|interiors> [part/parts] [id,id,…]
 * Pictures that are there already are left alone, so a run can be stopped and taken up again.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import type { PartClass } from '@/build/parts';
import { buildSite } from '@/build/site';
import { itemDef } from '@/catalog/items';
import { defaultItem } from '@/catalog/items';
import { VARIANTS } from '@/catalog/items/variants';
import { OPENING_STYLES } from '@/catalog/openings';
import { INTERIOR_STYLES } from '@/catalog/styles';
import { type Design, makeDesign } from '@/design/generate';
import { createProject, makeLevels } from '@/model/defaults';
import { Draft } from '@/model/draft';
import type { CameraView, Project, Vec3 } from '@/model/types';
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

/** The view along a direction that has every point of the parts named in a square picture, in the middle and with a little air round it. */
function fit(project: Project, turn: number, climb: number, fov: number, of: PartClass[]): Pick<CameraView, 'position' | 'target' | 'fov'> {
  const [bx, by, bz] = orbit([0, 0, 0], turn, climb, 1);
  const flat = Math.hypot(bx, bz);
  const ahead: Vec3 = [-bx, -by, -bz];
  const right: Vec3 = [bz / flat, 0, -bx / flat];
  const up: Vec3 = [(-bx * by) / flat, flat, (-bz * by) / flat];
  const t = Math.tan((fov * Math.PI) / 360) * 0.9;
  // For each direction across the picture: the two edge planes that touch the thing.
  const edge = [[-Infinity, Infinity], [-Infinity, Infinity]] as [[number, number], [number, number]];
  let [near, far] = [Infinity, -Infinity];
  const add = (x: number, y: number, z: number): void => {
    const deep = x * ahead[0] + y * ahead[1] + z * ahead[2];
    near = Math.min(near, deep);
    far = Math.max(far, deep);
    for (const [i, a] of [right, up].entries()) {
      const across = x * a[0] + y * a[1] + z * a[2];
      edge[i]![0] = Math.max(edge[i]![0], across - deep * t);
      edge[i]![1] = Math.min(edge[i]![1], across + deep * t);
    }
  };
  for (const c of new HouseBuilder(buildItem, buildSite).build(project).chunks) {
    for (const p of c.parts) if (of.includes(p.cls)) for (let i = 0; i < p.mesh.positions.length; i += 3) add(p.mesh.positions[i]!, p.mesh.positions[i + 1]!, p.mesh.positions[i + 2]!);
    for (const n of c.instances) if (of.includes(n.cls)) for (const { positions: v } of n.parts) for (let i = 0; i < v.length; i += 3) {
      const at = (r: number): number => n.matrix[r]! * v[i]! + n.matrix[4 + r]! * v[i + 1]! + n.matrix[8 + r]! * v[i + 2]! + n.matrix[12 + r]!;
      add(at(0), at(1), at(2));
    }
  }
  if (!Number.isFinite(near)) throw new Error('There is nothing to look at');
  const [r, u] = edge.map(([a, b]) => (a + b) / 2) as [number, number];
  const deep = Math.min(...edge.map(([a, b]) => (b - a) / 2 / t));
  const place = (d: number): Vec3 => [0, 1, 2].map((i) => right[i]! * r + up[i]! * u + ahead[i]! * d) as unknown as Vec3;
  return { position: place(deep), target: place((near + far) / 2), fov };
}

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
  const flat = h < 0.12 && !wall;
  const [turn, climb] = high ? [28, 6] : wall ? [w > 1.6 ? 14 : 24, 8] : flat ? [24, 42] : def.size[2] > 1.7 ? [30, 15] : [32, 24];
  cutout(project, fit(project, turn!, climb!, 24, ['item']), file, { ...EVEN, backdrop: ['site', 'wall', 'slab', 'floor'], floating: high });
}

function opening(id: string, file: string): void {
  const s = OPENING_STYLES.find((x) => x.id === id)!;
  const { project, draft } = studio();
  // An opening without a frame is nothing by itself, so it comes with a piece of its wall.
  const bare = s.type === 'void';
  const half = bare ? s.width / 2 + 0.45 : 9;
  const paint = bare ? 'paint:#d8cdbd:matt' : 'paint:#f1f0ee:matt';
  const wall = draft.wall('L0', { x: -half, y: 0 }, { x: half, y: 0 }, 'exterior', { finishLeft: paint, finishRight: paint, ...(bare && { height: s.sill + s.height + 0.4 }) });
  draft.opening(wall, half, s.type, s.id, s.width, s.height, s.sill, {});
  const shown: PartClass[] = bare ? ['wall', 'cap', 'opening'] : ['opening'];
  cutout(project, fit(project, bare ? 24 : 16, 4, 26, shown), file, { ...EVEN, backdrop: bare ? ['site', 'slab', 'floor'] : ['site', 'wall', 'slab', 'floor'], floating: bare });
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
