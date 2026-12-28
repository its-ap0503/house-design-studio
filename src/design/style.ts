import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { openingStyle } from '@/catalog/openings';
import { isBedroom } from '@/catalog/rooms';
import { type FacadeStyle, type InteriorStyle, type Role, pickFor } from '@/catalog/styles';
import { type RoomGeom, type WallFace, levelGeom } from '@/geometry/level';
import { pointInRegion } from '@/geometry/polygon';
import { dist, dot, mad, nearestOnSegment, norm, perp, rad, rotate, sub } from '@/geometry/vec';
import { Rng } from '@/model/rng';
import type { CeilingDesign, Id, Item, MaterialRef, Opening, Project, Room, RoomType, Tier, Wall } from '@/model/types';

const isTop = (s: InteriorStyle): boolean => !s.tiers.includes('medium') && !s.tiers.includes('modest');
const WARM_TAPS = new Set(['brass', 'brass-polished', 'gold', 'bronze', 'copper', 'black-metal', 'gunmetal', 'iron']);

/** Finishes of one piece of furniture in a style, by part. Parts the style has no opinion on are left out. */
export function itemFinishes(type: string, s: InteriorStyle, room: RoomType | null, r: Rng): Record<string, MaterialRef> {
  const d = itemDef(type);
  if (!d || ['Vehicles', 'Services', 'Electronics', 'Leisure', 'Pooja', 'Kids', 'Outdoor'].includes(d.group)) return {};
  const out: Record<string, MaterialRef> = {};
  const put = (slot: string, ref: MaterialRef | undefined): void => {
    if (ref && slot in d.materials) out[slot] = ref;
  };
  const byKind = (slots: readonly string[], wood: MaterialRef = s.wood): void => {
    for (const k of slots) {
      const def = d.materials[k];
      if (!def) continue;
      const c = material(def).category;
      if (c === 'wood') out[k] = wood;
      else if (c === 'metal') out[k] = s.metal;
      else if (c === 'paint') out[k] = s.upper;
    }
  };
  const cushions = (): void => {
    put('cushion', s.accents[0]);
    put('cushion2', s.accents[1]);
    put('throw', s.accents[2]);
  };
  const soft = (ref: MaterialRef): MaterialRef => (material(ref).category === 'fabric' && ref !== 'cane' && ref !== 'jute' ? ref : 'linen-white');

  switch (d.group) {
    case 'Seating':
      byKind(['legs', 'wood', 'frame', 'shell', 'metal', 'trim', 'base']);
      if (/^sofa|^diwan|^swing/.test(type)) put('fabric', soft(s.sofa));
      else if (/^dining|^bar-stool|^bench/.test(type)) put('fabric', soft(s.chair));
      else put('fabric', soft(r.pick(s.accents)));
      cushions();
      break;
    case 'Beds':
      byKind(['frame', 'legs', 'wood'], type === 'bunk-bed' || type === 'crib' ? s.wood2 : s.wood);
      put('head', soft(s.bed));
      put('duvet', isTop(s) ? 'linen-white' : 'cotton-white');
      cushions();
      break;
    case 'Tables':
      byKind(['legs', 'wood', 'base', 'metal', 'frame', 'body', 'shelf', 'trim', 'handle']);
      if (type === 'dining-table' || type === 'dining-set') {
        put('top', isTop(s) && /marble|travertine/.test(s.stone) ? s.stone : s.wood);
        put('fabric', soft(s.chair));
      } else if (type === 'desk' || type === 'dressing-table') {
        put('top', s.wood);
        put('front', s.wood);
        put('body', s.wood);
      } else put('top', r.chance(isTop(s) ? 0.75 : 0.35) ? s.stone : s.wood);
      break;
    case 'Storage':
      if (type === 'wardrobe') {
        put('front', s.wardrobe);
        put('body', s.wardrobe);
        put('plinth', s.wardrobe);
      } else {
        for (const k of ['front', 'body', 'wood', 'shelf', 'slats', 'top', 'frame']) if (d.materials[k] && material(d.materials[k]!).category !== 'metal') out[k] = s.wood;
        if (isTop(s) && /sideboard|console|drawers|nightstand/.test(type)) put('top', s.stone);
        if (type === 'tv-wall') put('panel', /^paint|^wallpaper|^limewash/.test(s.feature.living) ? s.stone : s.feature.living);
        put('seat', soft(s.chair));
      }
      byKind(['handle', 'trim', 'legs', 'metal']);
      break;
    case 'Kitchen':
      put('front', s.cabinet);
      put('body', type === 'kitchen-island' ? s.cabinet : undefined);
      put('panel', type === 'bar-counter' ? s.wood : /kitchen/.test(type) ? s.cabinet : undefined);
      put('upper', s.upper);
      put('counter', s.counter);
      put('splash', s.splash);
      put('handle', /kitchen|bar/.test(type) ? s.metal : undefined);
      put('tap', WARM_TAPS.has(s.metal) ? s.metal : 'chrome');
      if (type === 'kitchen-wall') put('front', s.upper);
      break;
    case 'Bathroom':
      if (type === 'vanity') {
        put('front', s.wood);
        put('body', s.wood);
        put('counter', s.stone);
        put('handle', s.metal);
      }
      if (/^(vanity|basin|bathtub|shower|bath-mirror|towel-rail)$/.test(type)) {
        const m = WARM_TAPS.has(s.metal) ? s.metal : 'chrome';
        put('tap', m);
        put('trim', m);
        put('rail', m);
      }
      put('towel', 'cotton-white');
      break;
    case 'Lighting':
      if (!/^(ceiling-light|garden-light|string-lights|track-light)$/.test(type)) byKind(['metal', 'trim']);
      if (/^(pendant|pendant-row|floor-lamp|table-lamp|wall-light)$/.test(type)) {
        const metalShade = material(s.shade).category === 'metal';
        put('shade', metalShade ? s.shade : s.metal);
        if (!metalShade && s.shade !== 'cane') put('linen', s.shade);
      }
      if (type === 'ceiling-fan') put('blade', s.wood);
      byKind(['wood']);
      break;
    case 'Decor':
      put('rug', s.rug);
      put('cloth', s.curtain);
      put('rail', s.metal);
      put('stone', type === 'fireplace' ? s.stone : undefined);
      if (type === 'wall-art') {
        const first = r.pick(s.art);
        const n = Number(first.slice(4));
        put('art', first);
        for (let i = 2; i <= 5; i++) put(`art${i}`, `art-${((n + i * 3 - 1) % 12) + 1}`);
        put('frame', r.chance(0.5) ? s.wood : material(s.metal).id);
      }
      if (type === 'wall-panel' || type === 'screen') byKind(['panel', 'frame', 'infill']);
      if (type === 'wall-panel' && /mould/.test(String(d.options?.style?.value))) put('panel', s.wall.main);
      if (/^(clock|mirror)/.test(type)) byKind(['trim', 'frame']);
      break;
    case 'Plants':
      if (type === 'potted-plant' || type === 'planter' || type === 'hanging-plant') put('pot', s.pot);
      put('stand', s.wood);
      break;
    case 'Study':
      byKind(['top', 'body', 'front', 'wood', 'legs', 'metal', 'handle', 'frame']);
      break;
  }
  void room;
  return out;
}

const PALE = new Set(['scandi', 'compact', 'cottage', 'coastal', 'farmhouse', 'mediterranean', 'neoclassical']);

/** Leaf and frame of doors between rooms. Bright styles have painted doors, the others wood like the furniture. */
export function innerDoorFinish(style: string, s: InteriorStyle): Pick<Opening, 'frame' | 'panel'> {
  const st = openingStyle(style);
  if (st.type !== 'door') return {};
  if (/glass-steel/.test(style)) return { frame: s.metal === 'gunmetal' ? 'gunmetal' : 'black-metal' };
  const painted = PALE.has(s.id);
  const colour = s.wall.main.startsWith('paint:') ? 'paint:#fbfaf6:satin' : 'paint:#f3eee4:satin';
  if (/^(glass|french|sliding|bifold)/.test(style)) return { frame: painted ? colour : s.wood };
  if (painted) return { frame: colour, panel: colour };
  return { frame: s.wood, panel: s.wood };
}

/** Which job a piece does, so that a style can swap it for its own favourite. */
const JOBS: [Role, RegExp][] = [
  ['sofa', /^(sofa|sofa-classic|sofa-wood|diwan)$/], ['corner', /^sofa-corner$/], ['armchair', /^(armchair|lounge-chair|accent-chair)$/], ['coffee', /^coffee-table$/], ['side', /^side-table$/], ['tv', /^tv-(unit|wall)$/],
  ['dining', /^dining-table$/], ['diningChair', /^dining-chair$/], ['bed', /^bed$/], ['masterBed', /^bed-poster$/], ['nightstand', /^nightstand$/], ['wardrobe', /^wardrobe$/], ['dresser', /^dressing-table$/], ['desk', /^desk$/],
  ['shelf', /^bookshelf$/], ['sideboard', /^sideboard$/], ['console', /^console$/], ['floorLamp', /^floor-lamp$/], ['tableLamp', /^table-lamp$/], ['wallLight', /^wall-light$/], ['mirror', /^mirror-standing$/], ['vanity', /^vanity$/],
  ['bath', /^bathtub$/], ['bathMirror', /^bath-mirror$/], ['plant', /^potted-plant$/], ['wallPanel', /^wall-panel$/], ['pouf', /^pouf$/],
];
const HANGING = /^(pendant|pendant-row|chandelier|ceiling-light|track-light)$/;

function swapPiece(e: Item, s: InteriorStyle, room: RoomType | null): void {
  let role = JOBS.find(([, re]) => re.test(e.type))?.[0];
  if (HANGING.test(e.type)) role = room === 'dining' ? 'diningLight' : room && isBedroom(room) ? 'bedLight' : room === 'living' || room === 'family' ? 'livingLight' : undefined;
  if (role === 'bed' && room === 'master') role = 'masterBed';
  if (!role) return;
  const want = pickFor(s, role);
  const now = itemDef(e.type)!;
  const next = itemDef(want.type);
  if (!next) return;
  if (want.type === e.type) {
    e.options = { ...e.options, ...want.options };
    return;
  }
  const mountNow = now.mount ?? 'floor';
  const mountNext = next.mount ?? 'floor';
  if (mountNow !== mountNext) return;
  // Keeps the room the old piece took up, as far as the new one can be made that size.
  const fit = (i: 0 | 1 | 2): number => {
    const lo = next.min?.[i] ?? next.size[i] * 0.7;
    const hi = next.max?.[i] ?? next.size[i] * 1.3;
    return Math.min(hi, Math.max(lo, i === 2 ? next.size[2] : Math.min(e.size[i] * 1.05, next.size[i] * 1.2)));
  };
  e.type = want.type;
  e.size = [fit(0), fit(1), fit(2)];
  e.options = want.options ? { ...want.options } : undefined;
  e.z = next.z ?? 0;
  if (next.light) e.light = { on: true, ...next.light };
  else delete e.light;
}

/** The wall to put the feature finish on: behind the bed, the television or the sofa, or else the longest plain one. */
export function featureWall(g: RoomGeom, items: readonly Item[], walls: ReadonlyMap<Id, { openings: readonly Opening[]; wall: Wall }>): Id | null {
  const anchor = items.find((e) => /^bed/.test(e.type)) ?? items.find((e) => /^tv-/.test(e.type)) ?? items.find((e) => /^sofa|^diwan/.test(e.type)) ?? items.find((e) => /^(sideboard|desk|mandir|fireplace)$/.test(e.type));
  const flat = g.faces.filter((f) => f.side !== 'cap');
  if (anchor) {
    const up = rotate({ x: 0, y: 1 }, rad(anchor.rotation));
    const back = mad(anchor.position, up, anchor.size[1] / 2);
    let best: WallFace | null = null;
    let near = 0.45;
    for (const f of flat) {
      const n = perp(norm(sub(f.p1, f.p0)));
      if (dot(n, up) < 0.9) continue;
      const d = nearestOnSegment(back, f.p0, f.p1).distance;
      if (d < near) {
        near = d;
        best = f;
      }
    }
    if (best) return best.wallId;
  }
  const plain = flat.filter((f) => walls.get(f.wallId)?.wall.role !== 'glass' && !walls.get(f.wallId)?.openings.some((o) => o.t > Math.min(f.s0, f.s1) && o.t < Math.max(f.s0, f.s1)));
  return plain.sort((a, b) => dist(b.p0, b.p1) - dist(a.p0, a.p1))[0]?.wallId ?? null;
}

const LIVING = new Set<RoomType>(['living', 'family', 'dining', 'foyer', 'bar', 'theatre']);

/** Floor, walls and ceiling of a room in a style. */
export function finishRoom(room: Room, g: RoomGeom | undefined, s: InteriorStyle, tier: Tier, feature: Id | null): void {
  const t = room.roomType;
  const top = tier === 'luxury';
  const white = 'paint:#f7f5f0:matt';
  room.ceiling = white;
  delete room.accent;
  delete room.accentWalls;
  delete room.ceilingDesign;
  delete room.dado;
  delete room.dadoMaterial;
  if (room.open === 'sky' || ['balcony', 'terrace', 'verandah', 'courtyard'].includes(t)) return;
  const accent = (ref: MaterialRef | undefined): void => {
    if (!ref || !feature) return;
    room.accent = ref;
    room.accentWalls = [feature];
  };
  room.skirting = 0.1;
  delete room.skirtingMaterial;
  if (isBedroom(t) || t === 'dressing') {
    room.floor = s.floor.bed;
    room.wall = t === 'kids' ? s.wall.kids : s.wall.bed;
    if (t === 'kids') accent(s.wall.study);
    else if (t !== 'dressing') accent(s.feature.bed);
  } else if (t === 'kitchen') {
    room.floor = s.floor.wet;
    room.wall = s.wall.main;
    room.dado = 0;
  } else if (t === 'bath' || t === 'powder') {
    room.floor = s.floor.bath;
    room.wall = t === 'powder' ? s.wall.study : s.wall.main;
    room.dado = t === 'powder' ? 1.1 : top ? 2.4 : 2.1;
    room.dadoMaterial = s.wall.bath;
    room.skirting = 0;
  } else if (t === 'utility') {
    room.floor = 'tile-antiskid';
    room.wall = s.wall.main;
    room.dado = 1.2;
    room.dadoMaterial = 'tile-white';
  } else if (t === 'garage') {
    room.floor = 'concrete-polished';
    room.wall = white;
  } else if (t === 'store') {
    room.floor = s.floor.wet;
    room.wall = white;
  } else if (t === 'study' || t === 'library') {
    room.floor = s.floor.bed;
    room.wall = s.wall.study;
    accent(s.feature.study);
  } else if (t === 'pooja') {
    room.floor = 'marble-makrana';
    room.wall = 'marble-makrana';
  } else if (t === 'gym') {
    room.floor = 'rubber';
    room.wall = s.wall.main;
    accent(s.wall.study);
  } else if (t === 'theatre') {
    // Cloth on the walls, as in a cinema: with paint the sound would ring.
    room.floor = 'carpet-grey';
    room.wall = 'linen-charcoal';
    room.ceiling = 'paint:#2f2e31:matt';
    accent('fluted-charcoal');
  } else {
    room.floor = s.floor.main;
    room.wall = s.wall.main;
    if (t === 'living' || t === 'family') accent(s.feature.living);
    else if (t === 'dining') accent(s.feature.dining);
  }
  if (s.ceiling.living === 'open' && (LIVING.has(t) || t === 'kitchen')) room.ceiling = s.ceiling.material ?? 'concrete';
  const style = LIVING.has(t) ? s.ceiling.living : isBedroom(t) ? s.ceiling.bed : 'plain';
  const area = g?.area ?? 12;
  const narrow = (g?.clear ?? 1.5) < 1.15;
  const lights = tier === 'modest' && !LIVING.has(t) ? 0 : Math.min(16, Math.max(t === 'bath' || t === 'powder' || t === 'corridor' ? 2 : 4, 2 * Math.round(area / (top ? 3.2 : 4.6))));
  if (tier === 'modest' && style !== 'beams' && style !== 'open') {
    if (lights && t === 'living') room.ceilingDesign = { style: 'plain', drop: 0, border: 0, downlights: lights };
    return;
  }
  const design: CeilingDesign = { style: narrow ? 'plain' : style, drop: 0, border: 0, downlights: ['garage', 'store', 'utility'].includes(t) ? 0 : lights };
  if (design.style === 'cove' || design.style === 'tray') Object.assign(design, { drop: top ? 0.18 : 0.12, border: Math.min(0.65, (g?.clear ?? 1.6) * 0.3), strip: s.ceiling.strip ?? true });
  if (design.style === 'coffer') Object.assign(design, { drop: 0.16, border: 0.22, strip: s.ceiling.strip });
  if (design.style === 'beams') Object.assign(design, { drop: 0.16, border: 0.14, material: s.ceiling.material ?? s.wood, downlights: 0 });
  if (design.style === 'slats') Object.assign(design, { drop: 0.06, border: 0.05, material: s.ceiling.material ?? s.wood });
  room.ceilingDesign = design;
}

export interface StyleChoice {
  /** Floors, walls and ceilings. */
  surfaces: boolean;
  /** Colours and materials of furniture. */
  pieces: boolean;
  /** Changes pieces for the shapes this style prefers. */
  shapes: boolean;
}

/** Puts an interior style on rooms and on everything in them. */
export function applyInterior(p: Project, roomIds: readonly Id[], s: InteriorStyle, tier: Tier = p.design.tier ?? 'medium', what: StyleChoice = { surfaces: true, pieces: true, shapes: false }): void {
  const ids = new Set(roomIds);
  for (const level of p.levels) {
    const lg = levelGeom(p, level.id);
    const items = Object.values(p.entities).filter((e): e is Item => e.kind === 'item' && e.levelId === level.id);
    const touched = new Set<Id>();
    const finish: [Room, RoomGeom, Id | null][] = [];
    for (const g of lg.rooms) {
      if (!g.room || !ids.has(g.room.id)) continue;
      const own = items.filter((e) => pointInRegion(e.position, g.region));
      const room = p.entities[g.room.id] as Room;
      if (what.surfaces) finish.push([room, g, featureWall(g, own, lg.walls)]);
      for (const e of own) {
        const it = p.entities[e.id] as Item;
        if (it.locked) continue;
        if (what.shapes) swapPiece(it, s, room.roomType);
        if (what.pieces) {
          const fresh = itemFinishes(it.type, s, room.roomType, new Rng(`${s.id}:${it.id}`));
          if (Object.keys(fresh).length) it.materials = { ...(what.shapes ? {} : it.materials), ...fresh };
          if (it.light) it.light.kelvin = s.kelvin;
        }
      }
      if (what.pieces) {
        for (const f of g.faces) for (const o of lg.walls.get(f.wallId)?.openings ?? []) {
          if (touched.has(o.id) || o.t < Math.min(f.s0, f.s1) || o.t > Math.max(f.s0, f.s1)) continue;
          touched.add(o.id);
          const op = p.entities[o.id] as Opening;
          if (op.curtain && op.curtain !== 'none') op.curtainMaterial = op.curtain === 'sheer' ? 'sheer-white' : s.curtain;
          if (lg.walls.get(f.wallId)!.wall.role !== 'exterior') Object.assign(op, innerDoorFinish(op.style, s));
        }
      }
    }
    // Last, because every change of a room makes the level's geometry be worked out again.
    for (const [room, g, feature] of finish) if (!room.locked) finishRoom(room, g, s, tier, feature);
  }
}

/** Puts an exterior style on the house. `openings` also changes the kind of windows and doors in the outside walls. */
export function applyFacade(p: Project, s: FacadeStyle, openings: boolean): void {
  p.facade = { ...s.facade };
  const pitched = s.roof.styles.some((q) => q !== 'flat');
  for (const id in p.entities) {
    const e = p.entities[id]!;
    if (e.locked) continue;
    if (e.kind === 'roof') {
      if (e.style === 'flat') {
        e.material = pitched ? 'roof-terrace' : s.roof.material;
        if (e.parapet && s.roof.parapet) e.parapet = Math.max(e.parapet > 0.95 ? 1 : 0, s.roof.parapet);
        if (s.roof.parapetMaterial) e.parapetMaterial = s.roof.parapetMaterial;
        else delete e.parapetMaterial;
      } else e.material = pitched ? s.roof.material : 'seam-charcoal';
      e.soffit = s.roof.soffit;
      e.fascia = s.roof.fascia;
    } else if (e.kind === 'slab') {
      const o = s.outside;
      if (e.use === 'paving') e.material = o.paving;
      else if (e.use === 'driveway') e.material = o.drive;
      else if (e.use === 'deck' || e.use === 'balcony' || e.use === 'porch') e.material = o.deck;
      else if (e.use === 'canopy') e.soffit = s.roof.soffit;
      if (e.railing && e.railing !== 'none') {
        e.railing = s.railing.style;
        e.railingMaterial = s.railing.material;
      }
    } else if (e.kind === 'railing') {
      if (e.use === 'boundary') {
        e.plinthMaterial = s.outside.boundary;
        e.style = s.outside.fence;
        e.material = s.facade.frame;
      } else if (e.use === 'railing') {
        e.style = s.railing.style;
        e.material = s.railing.material;
      }
    } else if (e.kind === 'column' && e.decorative) {
      e.material = s.column.material;
      if (e.shape !== 'steel') e.shape = s.column.shape;
    } else if (e.kind === 'item' && e.type === 'gate') {
      e.options = { ...e.options, style: s.outside.gate };
      e.materials = { ...e.materials, post: s.outside.boundary };
    } else if (e.kind === 'opening') {
      const w = p.entities[e.wallId];
      if (w?.kind !== 'wall' || (w.role !== 'exterior' && w.role !== 'glass')) continue;
      delete e.frame;
      delete e.panel;
      delete e.glass;
      if (!openings) continue;
      const now = openingStyle(e.style);
      if (e.type === 'window') e.style = e.width * e.height < 0.75 ? s.windows.small : e.width * e.height > 3.2 ? s.windows.big : s.windows.usual;
      else if (e.type === 'door' && now.group === 'Glazed doors') e.style = s.windows.garden;
      else if (e.type === 'door' && e.style.startsWith('main')) e.style = e.width > 1.5 ? 'main-double' : s.windows.door;
    }
  }
}
