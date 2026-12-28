import { FACADE_STYLES, INTERIOR_STYLES, facadeStyle, interiorStyle } from '@/catalog/styles';
import type { Tier } from '@/model/types';
import type { Design } from './generate';

export const TIER_LABELS: Record<Tier, string> = { modest: 'Modest', medium: 'Medium', luxury: 'High-end' };

/** Bands of built-up area, m². */
export const SIZES: { id: string; label: string; from: number; to: number }[] = [
  { id: 's1', label: 'Up to 75 m²', from: 0, to: 75 },
  { id: 's2', label: '75 to 150 m²', from: 75, to: 150 },
  { id: 's3', label: '150 to 250 m²', from: 150, to: 250 },
  { id: 's4', label: '250 to 400 m²', from: 250, to: 400 },
  { id: 's5', label: 'Over 400 m²', from: 400, to: Infinity },
];

/** What someone is looking for in the library. */
export interface Wish {
  text: string;
  tier: Tier | 'all';
  /** 0 for any number, 5 for five and more. */
  beds: number;
  /** 0 for any number, 3 for three and more. */
  floors: number;
  size: string;
  facade: string;
  interior: string;
  has: string[];
  saved: boolean;
  sort: 'mixed' | 'small' | 'large' | 'name';
}

export const ANY: Wish = { text: '', tier: 'all', beds: 0, floors: 0, size: '', facade: '', interior: '', has: [], saved: false, sort: 'mixed' };

export const isAny = (w: Wish): boolean => !w.text.trim() && w.tier === 'all' && !w.beds && !w.floors && !w.size && !w.facade && !w.interior && !w.has.length && !w.saved;

let list: Promise<Design[]> | null = null;
/** The built-in designs. They are read once, the first time they are wanted. */
export const loadDesigns = (): Promise<Design[]> => (list ??= import('@/data/designs.json').then((m) => m.default as unknown as Design[]));

/** A steady shuffle, so that neighbours in the gallery look different. */
const mix = (d: Design): number => {
  let h = 2166136261;
  for (const c of `${d.seed}${d.id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};

const words = new WeakMap<Design, string>();
function textOf(d: Design): string {
  let t = words.get(d);
  if (!t) {
    const f = facadeStyle(d.facade)!;
    const i = interiorStyle(d.interior)!;
    t = [d.name, f.name, f.about, i.name, i.about, TIER_LABELS[d.tier], d.has.join(' '), 'bed bedroom bhk floor storey', d.floors === 1 ? 'single bungalow' : d.floors === 2 ? 'double duplex' : 'triple', `${d.area} m²`].join(' ').toLowerCase();
    words.set(d, t);
  }
  return t;
}

export function findDesigns(all: readonly Design[], w: Wish, saved: readonly string[] = []): Design[] {
  // Numbers with what they count, such as "3 bed" or "2 floors", have to match exactly.
  let text = w.text.toLowerCase();
  const number = (what: RegExp): number | undefined => {
    const m = what.exec(text);
    if (m) text = text.replace(m[0], ' ');
    return m ? Number(m[1]) : undefined;
  };
  const beds = number(/(\d+)\s*-?(?:bed\w*|bhk)/);
  const floors = number(/(\d+)\s*-?(?:floors?|store?ys?|stor(?:ies|eys))/);
  const tokens = text.split(/\s+/).filter(Boolean);
  const size = SIZES.find((s) => s.id === w.size);
  const out = all.filter((d) =>
    (w.tier === 'all' || d.tier === w.tier)
    && (beds === undefined || d.beds === beds) && (floors === undefined || d.floors === floors)
    && (!w.beds || (w.beds >= 5 ? d.beds >= 5 : d.beds === w.beds))
    && (!w.floors || (w.floors >= 3 ? d.floors >= 3 : d.floors === w.floors))
    && (!size || (d.area >= size.from && d.area < size.to))
    && (!w.facade || d.facade === w.facade)
    && (!w.interior || d.interior === w.interior)
    && w.has.every((h) => d.has.includes(h))
    && (!w.saved || saved.includes(d.id))
    && tokens.every((t) => textOf(d).includes(t)));
  if (w.sort === 'name') return out.sort((a, b) => a.name.localeCompare(b.name));
  if (w.sort === 'small') return out.sort((a, b) => a.area - b.area);
  if (w.sort === 'large') return out.sort((a, b) => b.area - a.area);
  return out.sort((a, b) => mix(a) - mix(b));
}

/** Designs that someone who likes this one may like too. */
export function similar(all: readonly Design[], d: Design, count = 6): Design[] {
  const score = (q: Design): number =>
    (q.facade === d.facade ? 3 : 0) + (q.interior === d.interior ? 2 : 0) + (q.tier === d.tier ? 1.5 : 0) + (q.floors === d.floors ? 1 : 0) + (q.beds === d.beds ? 1 : 0)
    + q.has.filter((h) => d.has.includes(h)).length * 0.35 - Math.abs(Math.log(q.area / d.area)) * 2;
  return all.filter((q) => q.id !== d.id).map((q) => ({ q, s: score(q) })).sort((a, b) => b.s - a.s).slice(0, count).map((x) => x.q);
}

/** Every feature that some design has, the most frequent first. */
export function features(all: readonly Design[]): string[] {
  const n = new Map<string, number>();
  for (const d of all) for (const h of d.has) n.set(h, (n.get(h) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([h]) => h);
}

export const styleOptions = (kind: 'facade' | 'interior', tier: Tier | 'all'): { group: string; items: [string, string][] }[] => {
  const all: readonly { id: string; name: string; tiers: readonly Tier[] }[] = kind === 'facade' ? FACADE_STYLES : INTERIOR_STYLES;
  const by = (a: [string, string], b: [string, string]): number => a[1].localeCompare(b[1]);
  const fit = all.filter((s) => tier === 'all' || s.tiers.includes(tier)).map((s): [string, string] => [s.id, s.name]).sort(by);
  const rest = all.filter((s) => tier !== 'all' && !s.tiers.includes(tier)).map((s): [string, string] => [s.id, s.name]).sort(by);
  return rest.length ? [{ group: 'Made for homes like this', items: fit }, { group: 'Other styles', items: rest }] : [{ group: 'Styles', items: fit }];
};
