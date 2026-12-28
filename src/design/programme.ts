import { Rng } from '@/model/rng';
import type { Tier } from '@/model/types';
import {
  type Frame, type Plan, type RoomWish, type Scheme, type Space, type Unit, arrange, bathUnit, courtUnit, gapUnit, hallStair, hallUnit, kitchenUnit, roomUnit, stairUnit, suiteUnit, takeOver,
} from './layout';

export type Extra = 'porch' | 'garage' | 'verandah' | 'study' | 'pooja' | 'theatre' | 'gym' | 'library' | 'bar' | 'court' | 'pool' | 'deck' | 'family' | 'utility' | 'dressing' | 'void' | 'terrace';

/** What a house should have. */
export interface Brief {
  seed: string;
  tier: Tier;
  floors: number;
  beds: number;
  /** Largest building, m. */
  limit: { w: number; d: number };
  extras: readonly Extra[];
  axis?: Frame['axis'];
  /** Makes all rooms larger or smaller. */
  scale?: number;
  /** Floor to floor, m. */
  storey: number;
}

/** Usual area, m², and least width, m, of each room. */
const SIZE: Record<Tier, Partial<Record<Space, readonly [number, number]>>> = {
  modest: {
    living: [14, 2.95], dining: [9, 2.5], kitchen: [6.4, 1.9], master: [12.2, 2.95], bedroom: [10.4, 2.75], kids: [10, 2.75], guest: [10, 2.75], bath: [3.1, 1.35], powder: [1.7, 1.1], foyer: [2.8, 1.3], study: [6.5, 2.1], pooja: [1.6, 1.15],
    utility: [2.3, 1.2], store: [1.8, 1.15], garage: [15, 2.9], porch: [13, 2.9], verandah: [5.5, 1.7], family: [11, 3], terrace: [10, 2.2], dressing: [3, 1.5],
  },
  medium: {
    living: [22, 3.6], dining: [14, 3], kitchen: [11, 2.5], master: [18, 3.6], bedroom: [14, 3.2], kids: [13.5, 3.2], guest: [13.5, 3.2], bath: [4.4, 1.6], powder: [2.2, 1.25], foyer: [6, 1.8], study: [10, 2.7], pooja: [2.8, 1.5],
    utility: [4, 1.5], store: [2.8, 1.3], garage: [18.5, 3.4], porch: [17, 3.2], verandah: [9, 2], family: [18, 3.6], terrace: [16, 2.5], dressing: [5, 1.7], gym: [13, 3.2], theatre: [18, 3.7], library: [12, 3], bar: [8, 2.4], deck: [14, 3],
  },
  luxury: {
    living: [40, 5], dining: [24, 4], kitchen: [20, 3.4], master: [30, 4.6], bedroom: [22, 4], kids: [21, 4], guest: [21, 4], bath: [8, 2.1], powder: [3.4, 1.5], foyer: [12, 2.6], study: [16, 3.4], pooja: [6, 2.1],
    utility: [8, 2], store: [5, 1.6], garage: [38, 5.8], porch: [30, 4.5], verandah: [18, 2.6], family: [30, 4.4], terrace: [30, 3.5], dressing: [10, 2.2], gym: [24, 4.2], theatre: [30, 4.6], library: [20, 3.8], bar: [14, 3], deck: [30, 4],
  },
};

export interface StairRoom {
  flight: number;
  tread: number;
  steps: number;
  well: number;
  width: number;
  depth: number;
}

/** Stair flight width, its going, and the space the whole stair needs in plan, from wall centre to wall centre. */
export function stairRoom(tier: Tier, storey: number): StairRoom {
  const flight = { modest: 0.9, medium: 1.05, luxury: 1.3 }[tier];
  const tread = { modest: 0.255, medium: 0.275, luxury: 0.295 }[tier];
  const well = tier === 'luxury' ? 0.2 : 0.1;
  const steps = Math.max(14, Math.round(storey / (tier === 'modest' ? 0.172 : 0.165)));
  const run = Math.max(Math.floor((steps - 1) / 2), steps - 2 - Math.floor((steps - 1) / 2)) * tread;
  return { flight, tread, steps, well, width: Math.ceil((flight * 2 + well + 0.24) * 20) / 20, depth: Math.ceil((run + flight + 0.16) * 20) / 20 };
}

const NAMES: Partial<Record<Space, string>> = {
  living: 'Living', dining: 'Dining', kitchen: 'Kitchen', master: 'Master bedroom', bedroom: 'Bedroom', kids: "Children's room", guest: 'Guest bedroom', bath: 'Bath', powder: 'Powder room', foyer: 'Foyer', study: 'Study', pooja: 'Pooja', utility: 'Utility',
  store: 'Store', garage: 'Garage', porch: 'Car porch', verandah: 'Verandah', family: 'Family lounge', terrace: 'Terrace', dressing: 'Dressing', gym: 'Gym', theatre: 'Home theatre', library: 'Library', bar: 'Bar', deck: 'Deck', corridor: 'Passage', courtyard: 'Courtyard',
};

type Span = readonly [number, number];

/** Works out every floor of a house, the ground floor first. */
export function planHouse(b: Brief): { floors: Plan[]; stair: StairRoom | null } | null {
  const r = new Rng(b.seed);
  const { tier } = b;
  const has = (e: Extra): boolean => b.extras.includes(e);
  const scale = b.scale ?? 1;
  const stair = b.floors > 1 ? stairRoom(tier, b.storey) : null;
  let count = 0;
  const wish = (type: Space, opts: { key?: string; name?: string; k?: number } = {}): RoomWish => {
    const [area, min] = SIZE[tier][type] ?? SIZE.medium[type] ?? [10, 2.5];
    return { key: opts.key ?? `${type}${++count}`, type, name: opts.name ?? NAMES[type] ?? type, area: area * scale * (opts.k ?? 1) * r.range(0.92, 1.1), min: min * (scale < 1 ? 0.96 : 1) };
  };
  const single = b.floors === 1;
  const modest = tier === 'modest';
  const luxury = tier === 'luxury';

  // Who sleeps where: guests or parents downstairs, everyone else upstairs.
  const down = single ? b.beds : modest ? (b.beds > 2 ? 1 : 0) : luxury ? (b.beds > 5 ? 2 : 1) : b.beds > 2 ? 1 : 0;
  const upper = b.beds - down;
  const perFloor: number[] = [];
  for (let i = 1; i < b.floors; i++) perFloor.push(i === 1 && b.floors > 2 ? Math.ceil(upper * 0.6) : upper - perFloor.reduce((s, x) => s + x, 0));

  let master = false;
  let bedroom = 0;
  const suite = (kind: 'master' | 'bedroom' | 'kids' | 'guest', spare: RoomWish | null, extra: Partial<Unit> = {}): Unit => {
    const w = wish(kind, { name: kind === 'bedroom' ? `Bedroom ${++bedroom + (master ? 1 : 0)}` : undefined });
    const dress = (kind === 'master' && (has('dressing') || luxury)) || (luxury && r.chance(0.35)) ? wish('dressing', { k: kind === 'master' ? 1 : 0.55 }) : null;
    const bath = wish('bath', { name: kind === 'master' ? 'Master bath' : 'Bath', k: kind === 'master' ? (modest ? 1 : 1.35) : 0.95 });
    return suiteUnit(w, bath, dress, dress ? null : spare, { corner: 1, front: r.range(-0.3, 0.3), ...extra });
  };
  const kindOf = (i: number, n: number): 'master' | 'bedroom' | 'kids' | 'guest' => {
    if (!master) {
      master = true;
      return 'master';
    }
    return n > 1 && i === n - 1 && r.chance(0.5) ? 'kids' : 'bedroom';
  };

  // ---------- ground floor ----------
  // Cars need rows that are deep enough for them.
  const cars = has('garage') ? 0.8 : 0;
  const T: Span = modest ? [2.95, 3.75 + cars] : luxury ? [4.9, 6.6] : [3.6, 4.8 + cars];
  const thin: Span = modest ? [1.1, 1.3] : luxury ? [1.8, 2.6] : [1.25, 1.6];
  const wide: Span = modest ? [3, 3.7] : luxury ? [4.4, 5.6] : [3.3, 4.2];
  const schemes: Scheme[] = [];
  const stairs = (): Unit[] => (stair ? [stairUnit(stair.width, stair.depth, { front: 0 })] : []);
  const ground = (hallType: 'corridor' | 'dining' | 'living' | 'family', axis: Frame['axis']): Unit[] => {
    count = 0;
    bedroom = 0;
    master = false;
    const u: Unit[] = [];
    const guestBath = modest && down === 0;
    if (hallType !== 'living') u.push(roomUnit(wish('living'), { corner: 2, near: ['dining'] }));
    if (hallType !== 'dining' && !has('court') && !(modest && hallType === 'living')) u.push(roomUnit(wish('dining', { key: 'dining' }), { near: ['kitchen', 'living'] }));
    const utility = has('utility') || !modest ? wish('utility') : null;
    u.push(kitchenUnit(wish('kitchen', { key: 'kitchen' }), utility, luxury && r.chance(0.6) ? wish('store', { name: 'Pantry' }) : null, { corner: 1, front: -0.5 }));
    for (let i = 0; i < down; i++) {
      const kind = single ? kindOf(i, down) : i === 0 ? 'guest' : 'bedroom';
      // A small room for everyone sits between the first suite and the hall.
      const spare = i > 0 ? null : modest ? wish('bath', { key: 'common', name: 'Common bath', k: 0.85 }) : wish('powder', { key: 'common' });
      if (modest && i > 0) u.push(roomUnit(wish(kind, { name: kind === 'bedroom' ? `Bedroom ${i + 1}` : undefined }), { corner: 1 }));
      else u.push(suite(kind, spare, { front: single ? r.range(-0.4, 0.2) : 0 }));
    }
    if (guestBath) u.push(bathUnit(wish('bath', { key: 'common', name: 'Common bath' })));
    else if (!modest && down === 0) u.push(bathUnit(wish('powder', { key: 'common' })));
    if (has('study')) u.push(roomUnit(wish('study'), { front: 0.4 }));
    if (has('pooja')) u.push(bathUnit(wish('pooja', { key: 'pooja' })));
    if (has('library') && single) u.push(roomUnit(wish('library')));
    if (has('bar') && luxury) u.push(roomUnit(wish('bar'), { near: ['living1', 'dining'] }));
    if (has('theatre') && b.floors < 3 && luxury) u.push(roomUnit(wish('theatre')));
    if (has('gym') && single) u.push(roomUnit(wish('gym')));
    if (has('garage')) u.push(roomUnit(wish('garage'), { front: 2.2 }));
    if (has('porch')) u.push(gapUnit('porch', 'porch', 'Car porch', modest ? 2.9 : luxury ? 5 : 3.2, modest ? 3.6 : luxury ? 7 : 5.8, { front: 2.4, corner: 2 }));
    if (has('verandah') && axis === 'across') u.push(gapUnit('verandah', 'verandah', 'Verandah', modest ? 1.8 : 2.4, modest ? 3.4 : 5, { front: 2, corner: 1 }));
    if (has('deck')) u.push(gapUnit('deck', 'deck', 'Deck', 2.6, 6, { front: -1.4, corner: 1 }));
    if (axis === 'across' && !modest) u.push(roomUnit(wish('foyer', { key: 'foyer' }), { front: 2 }));
    u.push(...stairs());
    return u;
  };
  const middle = (type: 'corridor' | 'dining' | 'living' | 'family') => hallUnit('hall', type, type === 'corridor' ? 'Passage' : type === 'living' ? (modest ? 'Living and dining' : 'Living') : NAMES[type]!, (SIZE[tier][type === 'corridor' ? 'foyer' : type] ?? [8])[0] * (type === 'living' && modest ? 1.35 : 1), type === 'corridor' ? 2 : 3, true);
  const hallOf = (type: 'corridor' | 'dining' | 'living' | 'family', axis: Frame['axis'], h: Span, ends: boolean) => (q: Rng): Unit[] => {
    const parts: Unit[] = [];
    if (axis === 'along' && !modest) parts.push(hallUnit('foyer', 'foyer', 'Foyer', SIZE[tier].foyer![0], luxury ? 2.6 : 1.6, false));
    if (has('court') && h[1] > 5) parts.push(hallUnit('hall', 'corridor', 'Gallery', 6, 1.4, true), courtUnit(luxury ? 26 : 12, luxury ? 1.7 : 1.25), hallUnit('dining', 'dining', 'Dining', SIZE[tier].dining![0], 3, true));
    else {
      parts.push(middle(type));
      // A long hall is more than one room: the table and the sofas, or the sofas and a gallery, each have their part of it.
      if ((type === 'dining' || type === 'family') && (luxury || q.chance(0.4))) parts.push(type === 'dining' ? hallUnit('lounge', 'family', 'Lounge', SIZE[tier].family![0], 3, true) : hallUnit('gallery', 'corridor', 'Gallery', 16, 2.4, true));
    }
    if (ends && stair) {
      const e = hallStair(stair.depth, stair.width);
      if (axis === 'across' && q.chance(0.5)) parts.unshift(e);
      else parts.push(e);
    }
    return parts;
  };
  const add = (type: 'corridor' | 'dining' | 'living' | 'family', axis: Frame['axis'], a: Span, h: Span, c: Span, ends = false): void => {
    if (b.axis && b.axis !== axis) return;
    // A stair at the end of the hall is not needed again beside it.
    schemes.push({ axis, a, h, b: c, units: ground(type, axis).filter((u) => !ends || u.id !== 'stair'), hall: hallOf(type, axis, h, ends) });
  };
  const T2: Span = stair ? [Math.max(T[0], Math.min(T[1], stair.depth)), Math.max(T[1], stair.depth + 0.2)] : T;
  if (has('court')) {
    const court: Span = luxury ? [6.6, 8.4] : [5.4, 6.4];
    add('corridor', 'along', T2, court, T2);
    if (!schemes.length) add('corridor', 'across', T2, court, T2);
  } else if (modest) {
    // A ground floor with a single row of rooms is too small to carry two bedrooms.
    if (Math.max(0, ...perFloor) < 2) add('living', 'across', [0, 0], wide, T2);
    add('living', 'across', T, wide, T2);
    if (b.beds > 1) add('dining', 'across', T2, [2.6, 3.3], T);
    if (b.beds > 1) add('living', 'along', T2, wide, T);
  } else {
    add('dining', 'along', T2, wide, T2);
    add('corridor', 'along', T2, thin, T2);
    add('dining', 'across', T2, wide, T2);
    add('corridor', 'across', T2, thin, T2);
    if (luxury) add('family', 'across', T2, wide, T2);
  }
  if (stair && !has('court')) {
    const h: Span = [stair.width, stair.width + 0.5];
    if (modest) add('living', 'across', T, [Math.max(3, stair.width), 3.4], T, true);
    else {
      add('corridor', 'along', T, h, T, true);
      add('corridor', 'across', T, h, T, true);
      if (luxury) add('family', 'across', T, h, T, true);
    }
  }
  if (!schemes.length) return null;
  const mood = { livingFront: r.pick([-1, 0.4, -0.4, 1]) * (modest ? 0.5 : 1), compact: luxury ? 0.6 : 1 };
  const first = arrange({ r, schemes, limit: b.limit, entry: true, mood });
  if (!first) return null;

  // ---------- floors above ----------
  const floors = [first];
  for (let i = 1; i < b.floors; i++) {
    const f = first.frame;
    const n = perFloor[i - 1]!;
    const top = i === b.floors - 1;
    const taken = [...first.taken];
    const high = i === 1 && has('void') ? first.cells.find((c) => c.type === 'living' && c.key !== 'hall') : undefined;
    if (high) taken.push(takeOver(f, high.rect, { key: 'void', type: 'void', name: 'Open to below' }));
    const space = (f.a + f.b) * f.length - (high ? (high.rect.x1 - high.rect.x0) * (high.rect.y1 - high.rect.y0) : 0);
    const make = (): Unit[] => {
      count = i * 20;
      const before = { bedroom, master };
      const u: Unit[] = [];
      for (let k = 0; k < n; k++) {
        const kind = kindOf(k, n);
        // Small homes share a bath more often than not.
        if (modest && kind !== 'master' && (k !== 1 || r.chance(0.6))) u.push(roomUnit(wish(kind, { name: kind === 'bedroom' ? `Bedroom ${++bedroom + 1}` : undefined }), { corner: 1 }));
        else u.push(suite(kind, modest && k === 0 ? wish('bath', { key: `common${i}`, name: 'Common bath', k: 0.85 }) : null));
      }
      if (f.h < 2.8 && !has('court') && has('family') && i === 1) u.push(roomUnit(wish('family'), { near: ['stair'] }));
      const extra: Extra[] = i === 1 ? ['study', 'library'] : ['theatre', 'gym', 'bar', 'library', 'pooja'];
      for (const e of extra) if (has(e) && !(e === 'study') && (i > 1 || (e === 'library' && b.floors === 2 && luxury))) u.push(e === 'pooja' ? bathUnit(wish('pooja', { key: `pooja${i}` })) : roomUnit(wish(e as Space)));
      if (top && b.floors === 2 && has('gym') && luxury) u.push(roomUnit(wish('gym')));
      const load = u.reduce((s, q) => s + (q.make(f.a || f.b, r)?.ideal ?? 4) * (f.a || f.b), 0);
      const left = space - load;
      const wants = (top && has('terrace')) || left > space * 0.12;
      const small = modest ? 2 : 2.6;
      if (wants && left > small * 3) u.push(gapUnit(`terrace${i}`, 'terrace', 'Terrace', small, 40, { front: r.pick([1.2, -1.2]), corner: 2 }));
      if (left > space * 0.42) u.push(gapUnit(`terrace${i}b`, 'terrace', 'Terrace', small, 40, { front: r.pick([1, -1]), corner: 2 }));
      ({ bedroom, master } = before);
      return u;
    };
    const lounge = f.h >= 2.8;
    const plan = arrange({
      r, limit: b.limit, entry: false, mood, below: floors[i - 1]!.cells, fixed: { frame: f, taken },
      schemes: [0, 1, 2].map(() => ({ axis: f.axis, a: [f.a, f.a] as Span, h: [f.h, f.h] as Span, b: [f.b, f.b] as Span, units: make(), hall: () => (has('court') ? r.shuffle([hallUnit('hall', 'corridor', 'Gallery', 6, 0.5, true), hallUnit('lounge', 'family', 'Family lounge', 14, 0.5, true)]) : first.taken.some((t) => t.row === 'hall') ? [hallUnit('hall', 'corridor', 'Gallery', 6, 0.5, true)] : [hallUnit('hall', lounge ? 'family' : 'corridor', lounge ? 'Family lounge' : 'Passage', 6, 1, true), ...(lounge && f.h * f.length > 58 ? [hallUnit('gallery', 'corridor', 'Gallery', 16, 2.4, true)] : [])]) })),
    });
    if (!plan) return null;
    for (let k = 0; k < n; k++) {
      const kind = master ? 'bedroom' : 'master';
      if (kind === 'master') master = true;
      else bedroom++;
    }
    floors.push(plan);
  }
  return { floors, stair };
}
