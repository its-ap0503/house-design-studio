import { facadeStyle, facadeVariant, interiorStyle } from '@/catalog/styles';
import { levelGeom } from '@/geometry/level';
import { regionArea } from '@/geometry/polygon';
import type { CameraView, Id, Item, Project, RoomType } from '@/model/types';
import { type Shell, buildHouse } from './building';
import { houseCamera, roomCamera, showRooms } from './cameras';
import { furnishRoom, furnishSlab } from './furnish';
import { landscape } from './outside';
import { planHouse } from './programme';
import type { Recipe } from './recipes';
import { applyInterior } from './style';

/** What people can change before they open a design. */
export interface Choice {
  interior?: string;
  facade?: string;
  scheme?: number;
  /** Floor to floor, m. */
  storey?: number;
  mirror?: boolean;
  /** Leaves the rooms empty. */
  bare?: boolean;
}

/** A design of the library with what the gallery shows about it. */
export interface Design extends Recipe {
  /** Closed floor area of all floors, m². */
  area: number;
  baths: number;
  /** Plot, m. */
  plot: [w: number, d: number];
  /** Highest point of the walls above the ground, m. */
  top: number;
  /** Things worth knowing: pool, court, garage, theatre… */
  has: string[];
}

/** Builds the house of a recipe without furniture. Null when its plan does not work out. */
export function buildDesign(d: Recipe, c: Choice = {}): Shell | null {
  const base = facadeStyle(c.facade ?? d.facade);
  const interior = interiorStyle(c.interior ?? d.interior);
  if (!base || !interior) return null;
  const facade = facadeVariant(base, c.facade && c.facade !== d.facade ? (c.scheme ?? 0) : (c.scheme ?? d.scheme));
  const storey = c.storey ?? d.storey;
  // The plan is worked out for the height the recipe was made for, so that another height keeps the same rooms when the stair still fits.
  const plan = planHouse({ seed: d.seed, tier: d.tier, floors: d.floors, beds: d.beds, extras: d.extras, limit: { w: d.limit[0], d: d.limit[1] }, storey }) ?? (storey !== d.storey ? planHouse({ seed: d.seed, tier: d.tier, floors: d.floors, beds: d.beds, extras: d.extras, limit: { w: d.limit[0], d: d.limit[1] }, storey: d.storey }) : null);
  if (!plan) return null;
  const flat = facade.roof.styles[0] === 'flat';
  const same = base.id === d.facade;
  const [front, rear, left, right] = d.yard;
  return buildHouse({
    name: d.name, seed: d.seed, tier: d.tier, floors: plan.floors, stair: plan.stair, storey, plinth: d.plinth, facade, interior, mirror: c.mirror ?? d.mirror, yard: { front, rear, left, right }, open: d.open,
    volume: same ? d.volume : (base.volumes?.[0] ?? 'none'),
    roof: same ? d.roof : { pitch: flat ? 0 : (facade.roof.pitch[0] + facade.roof.pitch[1]) / 2, overhang: facade.roof.overhang[1], solar: d.roof.solar, chimney: false },
  });
}

/** Furniture for every room, terrace and balcony of a house. */
export function furnishHouse(h: Shell): void {
  const { project: p, spec } = h;
  let n = 0;
  const base = { style: spec.interior, tier: spec.tier, nextId: () => `f${++n}` };
  const put = (list: readonly { id: Id }[]): void => {
    for (const it of list) p.entities[it.id] = it as Project['entities'][string];
  };
  for (const x of h.places) if (x.id) put(furnishRoom(p, p.levels[x.level]!.id, x.id, { ...base, seed: `${spec.seed}-${x.id}` }));
  for (const [place, slabs] of h.slabs) {
    const kind = place.type === 'deck' || place.type === 'verandah' || place.type === 'terrace' ? place.type : null;
    if (kind) for (const s of slabs) if (s.use !== 'canopy') put(furnishSlab(p, s, kind, { ...base, seed: `${spec.seed}-${s.id}` }));
  }
  for (const b of h.balconies) put(furnishSlab(p, b.slab, 'balcony', { ...base, seed: `${spec.seed}-${b.slab.id}` }));
}

const LABEL: Partial<Record<RoomType, string>> = { bath: 'Master bath', master: 'Master bedroom' };

/** Saved views: the house from outside and its best rooms. */
export function designCameras(p: Project): CameraView[] {
  const out: CameraView[] = [];
  const add = (name: string, v: Pick<CameraView, 'position' | 'target' | 'fov'> | null, levelId?: Id): void => {
    if (!v) return;
    const f = (x: number): number => Math.round(x * 1000) / 1000;
    out.push({ id: `view-${out.length + 1}`, name, position: v.position.map(f) as CameraView['position'], target: v.target.map(f) as CameraView['target'], fov: Math.round(v.fov * 10) / 10, proposed: true, ...(levelId ? { levelId } : {}) });
  };
  add('Street view', houseCamera(p, bestCorner(p)));
  add('Front', houseCamera(p, 'front'));
  add('Garden side', houseCamera(p, 'back'));
  add('From above', houseCamera(p, 'above'));
  for (const r of showRooms(p).slice(0, 10)) add(LABEL[(p.entities[r.id] as { roomType?: RoomType }).roomType ?? 'other'] ?? r.name, roomCamera(p, r.levelId, r.id), r.levelId);
  return out;
}

/** The front corner from where trees hide the least of the house. */
export function bestCorner(p: Project): 'corner' | 'corner2' {
  const trees = Object.values(p.entities).filter((e): e is Item => e.kind === 'item' && /^(tree|palm|conifer|bamboo|banana)$/.test(e.type) && e.size[2] > 1.8);
  // Trees in front of the house all stand on one side, so it is seen best from the other.
  const foot = levelGeom(p, p.levels[0]!.id).footprint.flatMap((r) => r.outer);
  if (foot.length) {
    const front = Math.min(...foot.map((q) => q.y));
    const mid = (Math.min(...foot.map((q) => q.x)) + Math.max(...foot.map((q) => q.x))) / 2;
    const lean = trees.filter((e) => e.position.y < front + 1).reduce((s, e) => s + Math.sign(e.position.x - mid) * e.size[0] * e.size[2], 0);
    if (Math.abs(lean) > 3) return lean < 0 ? 'corner' : 'corner2';
  }
  const cost = (side: 'corner' | 'corner2'): number => {
    const v = houseCamera(p, side);
    const eye = { x: v.position[0], y: -v.position[2] };
    const to = { x: v.target[0], y: -v.target[2] };
    const l = Math.hypot(to.x - eye.x, to.y - eye.y);
    let k = 0;
    for (const e of trees) {
      // How much of the view a crown covers.
      const t = ((e.position.x - eye.x) * (to.x - eye.x) + (e.position.y - eye.y) * (to.y - eye.y)) / (l * l);
      if (t <= 0.05 || t > 0.95) continue;
      const off = Math.abs((e.position.x - eye.x) * (to.y - eye.y) - (e.position.y - eye.y) * (to.x - eye.x)) / l;
      const cover = (e.size[0] / 2 / (t * l)) * (off / (t * l) < Math.tan(((v.fov * 0.8) * Math.PI) / 180) ? 1 : 0);
      k += cover * (off < e.size[0] ? 2 : 1);
    }
    return k;
  };
  return cost('corner') <= cost('corner2') + 0.02 ? 'corner' : 'corner2';
}

/** The finished design as a normal project, ready to be changed. */
export function makeDesign(d: Recipe, c: Choice = {}): Project | null {
  const h = buildDesign(d, c);
  if (!h) return null;
  const { project: p } = h;
  landscape(h, { seed: d.seed, pool: d.pool });
  if (!c.bare) furnishHouse(h);
  applyInterior(p, h.places.filter((x) => x.id).map((x) => x.id), h.spec.interior, d.tier, { surfaces: true, pieces: false, shapes: false });
  // Light blocks between the columns and foam under the roof tiles keep the heat out; brick alone would not.
  for (const e of Object.values(p.entities)) if (e.kind === 'wall' && e.role === 'exterior' && e.assembly === 'brick-230') e.assembly = 'aac-200';
  p.settings.roofInsulation = 0.05;
  if (d.cool && p.facade.glass === 'glass') p.facade.glass = 'glass-cool';
  p.settings.north = d.north;
  p.settings.sun = { day: d.day, hour: d.hour };
  p.settings.sky = d.sky;
  p.site.surroundings = d.around;
  p.design = { id: d.id, tier: d.tier, interiorStyle: h.spec.interior.id, facadeStyle: h.spec.facade.id, facadeScheme: c.scheme ?? (c.facade && c.facade !== d.facade ? 0 : d.scheme) };
  p.cameras = designCameras(p);
  return p;
}

const TAGS: [string, (h: Shell) => boolean][] = [
  ['Pool', (h) => Object.values(h.project.entities).some((e) => e.kind === 'slab' && e.use === 'pool')],
  ...([['Courtyard', 'courtyard'], ['Garage', 'garage'], ['Car porch', 'porch'], ['Pooja room', 'pooja'], ['Home theatre', 'theatre'], ['Gym', 'gym'], ['Library', 'library'], ['Bar', 'bar'], ['Study', 'study'], ['Family lounge', 'family'], ['Double height', 'void'], ['Verandah', 'verandah'], ['Terrace', 'terrace'], ['Deck', 'deck']] as const)
    .map(([name, type]): [string, (h: Shell) => boolean] => [name, (h) => h.places.some((p) => p.type === type) || (type === 'deck' && Object.values(h.project.entities).some((e) => e.kind === 'slab' && e.use === 'deck'))]),
  ['Balcony', (h) => h.balconies.length > 0],
  ['Solar panels', (h) => Object.values(h.project.entities).some((e) => e.kind === 'roof' && !!e.solar)],
];

/** Facts about a house for the gallery. */
export function describe(h: Shell): Omit<Design, keyof Recipe> {
  const { project: p } = h;
  const b = p.site.boundary;
  const last = p.levels.at(-1)!;
  return {
    area: Math.round(p.levels.reduce((s, l) => s + levelGeom(p, l.id).footprint.reduce((q, r) => q + regionArea(r), 0), 0)),
    baths: h.places.filter((x) => x.type === 'bath' || x.type === 'powder').length,
    plot: [Math.max(...b.map((q) => q.x)), Math.max(...b.map((q) => q.y))],
    top: Math.round((last.elevation + last.height) * 100) / 100,
    has: TAGS.filter(([, test]) => test(h)).map(([name]) => name),
  };
}
