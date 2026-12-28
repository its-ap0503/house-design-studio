import { FACADE_STYLES, type FacadeStyle, INTERIOR_STYLES, type Volume } from '@/catalog/styles';
import { Rng } from '@/model/rng';
import type { Site, SkyKind, Tier } from '@/model/types';
import { sunDirection, sunPosition } from '@/render/sky';
import type { Extra } from './programme';

/*
 * What decides how each house of the design library comes out. A recipe is a handful of numbers and choices:
 * the generator turns the same recipe into the same house every time.
 */

export interface Recipe {
  id: string;
  name: string;
  tier: Tier;
  seed: string;
  floors: number;
  beds: number;
  extras: Extra[];
  /** Largest building, m. */
  limit: [w: number, d: number];
  /** Floor to floor and ground floor above the ground, m. */
  storey: number;
  plinth: number;
  facade: string;
  /** Colour scheme of the facade style. */
  scheme: number;
  volume: Volume;
  interior: string;
  /** How far the living rooms open to each other, 0 to 1. */
  open: number;
  mirror: boolean;
  yard: [front: number, rear: number, left: number, right: number];
  roof: { pitch: number; overhang: number; parapet?: number; solar: number; chimney: boolean };
  pool: boolean;
  /** Degrees from the top of the plan to true north. */
  north: number;
  day: number;
  hour: number;
  sky: SkyKind;
  around: Site['surroundings'];
  /** Large panes to the sun: double glass that keeps the heat out. */
  cool?: boolean;
}

type Family = 'indian' | 'kerala' | 'rajasthan' | 'modern' | 'nordic' | 'classical' | 'medi' | 'farm' | 'tropical' | 'desert' | 'green';

/** Interiors that go with each facade, and where its names and surroundings come from. */
const MATCH: Record<string, { family: Family; inside: readonly string[]; around: readonly Site['surroundings'][] }> = {
  'cream-band': { family: 'indian', inside: ['everyday', 'warm-minimal', 'compact', 'kerala', 'boho', 'contemporary'], around: ['suburban', 'suburban', 'urban', 'open'] },
  'white-blue': { family: 'indian', inside: ['scandi', 'compact', 'boho', 'everyday', 'coastal', 'cottage'], around: ['suburban', 'coast', 'urban'] },
  'red-tile': { family: 'kerala', inside: ['kerala', 'everyday', 'cottage', 'boho', 'tropical', 'biophilic', 'heritage', 'warm-minimal'], around: ['hills', 'suburban', 'coast', 'open'] },
  'honest-brick': { family: 'indian', inside: ['industrial', 'mid-century', 'contemporary', 'japandi', 'boho', 'farmhouse', 'warm-minimal', 'noir'], around: ['suburban', 'open', 'urban'] },
  laterite: { family: 'kerala', inside: ['kerala', 'boho', 'tropical', 'wabi-sabi', 'biophilic', 'heritage', 'everyday'], around: ['hills', 'coast', 'open'] },
  village: { family: 'indian', inside: ['everyday', 'kerala', 'boho', 'cottage'], around: ['open', 'hills', 'suburban'] },
  'pastel-row': { family: 'indian', inside: ['cottage', 'scandi', 'boho', 'everyday', 'compact', 'coastal'], around: ['urban', 'suburban', 'suburban'] },
  'grey-minimal': { family: 'modern', inside: ['contemporary', 'scandi', 'compact', 'japandi', 'industrial', 'metropolitan', 'warm-minimal'], around: ['suburban', 'suburban', 'urban', 'open'] },
  'timber-white': { family: 'modern', inside: ['scandi', 'japandi', 'warm-minimal', 'contemporary', 'biophilic', 'quiet-luxury', 'mid-century'], around: ['suburban', 'open', 'hills'] },
  'stone-glass': { family: 'modern', inside: ['contemporary', 'quiet-luxury', 'modern-luxury', 'metropolitan', 'wabi-sabi', 'japandi', 'noir'], around: ['hills', 'suburban', 'open'] },
  'nordic-black': { family: 'nordic', inside: ['scandi', 'japandi', 'industrial', 'noir', 'warm-minimal', 'wabi-sabi'], around: ['hills', 'open', 'hills'] },
  'white-farmhouse': { family: 'farm', inside: ['farmhouse', 'cottage', 'coastal', 'scandi', 'neoclassical'], around: ['open', 'suburban', 'hills'] },
  craftsman: { family: 'farm', inside: ['farmhouse', 'mid-century', 'cottage', 'contemporary', 'biophilic'], around: ['suburban', 'hills', 'open'] },
  mediterranean: { family: 'medi', inside: ['mediterranean', 'coastal', 'boho', 'warm-minimal', 'desert', 'quiet-luxury'], around: ['coast', 'hills', 'suburban', 'open'] },
  santorini: { family: 'medi', inside: ['mediterranean', 'coastal', 'wabi-sabi', 'boho', 'scandi'], around: ['coast', 'coast', 'hills'] },
  haveli: { family: 'rajasthan', inside: ['rajasthani', 'heritage', 'boho', 'desert', 'art-deco'], around: ['desert', 'suburban', 'open'] },
  jaisalmer: { family: 'rajasthan', inside: ['rajasthani', 'desert', 'heritage', 'contemporary', 'quiet-luxury'], around: ['desert', 'desert', 'open'] },
  colonial: { family: 'classical', inside: ['heritage', 'neoclassical', 'cottage', 'farmhouse', 'contemporary', 'mid-century'], around: ['open', 'hills', 'suburban'] },
  georgian: { family: 'classical', inside: ['neoclassical', 'art-deco', 'heritage', 'modern-luxury'], around: ['open', 'suburban', 'hills'] },
  neoclassical: { family: 'classical', inside: ['neoclassical', 'art-deco', 'heritage', 'modern-luxury'], around: ['open', 'suburban'] },
  concrete: { family: 'modern', inside: ['industrial', 'wabi-sabi', 'contemporary', 'japandi', 'noir', 'metropolitan', 'mid-century'], around: ['hills', 'suburban', 'open'] },
  corten: { family: 'desert', inside: ['noir', 'industrial', 'desert', 'metropolitan', 'wabi-sabi'], around: ['open', 'hills', 'desert'] },
  travertine: { family: 'modern', inside: ['quiet-luxury', 'modern-luxury', 'desert', 'metropolitan'], around: ['suburban', 'open', 'coast'] },
  'tropical-resort': { family: 'tropical', inside: ['tropical', 'kerala', 'biophilic', 'wabi-sabi'], around: ['coast', 'hills', 'coast'] },
  prairie: { family: 'farm', inside: ['mid-century', 'biophilic', 'japandi', 'farmhouse', 'quiet-luxury'], around: ['open', 'suburban', 'hills'] },
  zinc: { family: 'nordic', inside: ['scandi', 'japandi', 'mid-century', 'industrial', 'warm-minimal'], around: ['open', 'hills', 'suburban'] },
  'desert-modern': { family: 'desert', inside: ['desert', 'boho', 'warm-minimal', 'mediterranean', 'wabi-sabi', 'quiet-luxury'], around: ['desert', 'open', 'desert', 'hills'] },
  'green-terraces': { family: 'green', inside: ['biophilic', 'tropical', 'japandi', 'modern-luxury', 'quiet-luxury'], around: ['hills', 'suburban', 'urban'] },
  monochrome: { family: 'modern', inside: ['noir', 'contemporary', 'metropolitan', 'scandi', 'modern-luxury', 'art-deco', 'japandi'], around: ['suburban', 'open', 'urban'] },
  'warm-stucco': { family: 'desert', inside: ['desert', 'contemporary', 'warm-minimal', 'mid-century', 'boho', 'modern-luxury'], around: ['suburban', 'suburban', 'open'] },
};

const WORDS: Record<Family, string> = {
  indian: 'Neem|Tulsi|Gulmohar|Champa|Mogra|Amaltas|Kadamba|Peepal|Banyan|Jasmine|Marigold|Lotus|Saffron|Sandal|Indigo|Monsoon|Mango Grove|Chandan|Kesar|Parijat|Ashoka|Juhi|Kusum|Madhavi|Bakul|Palash|Shirish|Turmeric|Mehndi|Koel',
  kerala: 'Malabar|Areca|Pepper Vine|Cardamom|Coconut Grove|Backwater|Laterite|Jackfruit|Nila|Tamarind|Cinnamon|Paddy Field|Nutmeg|Teak Hill|Palmyra|Betel|Clove|Monsoon Rain|Ferry|Cashew|Spice Hill|Kingfisher|Red Earth|Rubber Tree|Plantain',
  rajasthan: 'Amber|Thar|Marwar|Jharokha|Sona|Aravalli|Mewar|Desert Rose|Chandni|Zari|Rohida|Golden Sand|Sunehri|Kesariya|Khejri|Jali|Gulab|Peacock|Ghoomar|Camel Trail|Moonlit|Rose Stone',
  modern: 'Axis|Meridian|Linear|Prism|Vector|Slate|Graphite|Plane|Monolith|Cantilever|Horizon|Datum|Tangent|Module|Orbit|Contour|Parallel|Quartz|Cobalt|Lattice|Span|Strata|Offset|Fold|Vertex|Halo|Lumen|Nova|Atlas|Apex|Onyx|Silhouette|Studio|Skyline|Mirror Line',
  nordic: 'Cedar|Larch|Fjord|Birch|Juniper|Pinewood|Alder|Aspen|Hearth|Lichen|Spruce|Rowan|Tundra|Northlight|Driftwood|Woodsmoke|Timberline|First Snow|Raven|Pine Ridge',
  classical: 'Regent|Laurel|Magnolia|Wisteria|Hawthorne|Kingsley|Aldridge|Whitmore|Ellington|Beaumont|Montclair|Sterling|Ashbourne|Camellia|Primrose|Hollyhock|Evermore|Grandview|Ivory|Rosemont|Heathcote|Wetherby',
  medi: 'Olive|Cypress|Lavender|Azure|Siena|Bougainvillea|Sol|Cala|Portico|Limonaia|Adriatic|Verano|Luna|Palma|Citrus|Rosemary|Terra|Sea Breeze|Blue Door|Fig Tree|White Harbour|Oleander|Marina',
  farm: 'Barley|Willow|Maple|Meadow|Orchard|Heather|Clover|Bramble|Hollow Oak|Fernhill|Larkspur|Millstone|Harvest|Wheatfield|Hazel|Thistle|Bluebell|Foxglove|Applewood|Long Barn|Sycamore|Prairie Wind|Copper Beech',
  tropical: 'Frangipani|Canopy|Rainfall|Heliconia|Lagoon|Orchid|Bamboo Grove|Palm|Hibiscus|Lotus Pond|Mangrove|Tide|Pandan|Coral|Papaya Leaf|Ginger Lily|Torch Lily|Turtle Bay|Teak Pavilion',
  desert: 'Dune|Mirage|Oasis|Mesa|Adobe|Canyon|Cactus Flower|Sandstone|Siesta|Zephyr|Ochre|Sirocco|Terracotta|Sundial|Kiln|Solstice|Agave|Sage|Ember|Copper Sky|Clay|Red Rock|Sunbaked|Rust',
  green: 'Verdant|Fern|Ivy|Arbor|Evergreen|Sylvan|Vine|Green Fold|Hanging Garden|Leafline|Moss|Terrace Garden|Treehouse|Birdsong|Rainforest|Green Ribbon',
};

const NOUNS: Record<Tier, string> = {
  modest: 'Cottage|Nest|Home|House|Nook|Corner|Hideaway|Abode|Bungalow|Kutir|Niwas|Dwelling',
  medium: 'House|Residence|Villa|Court|Home|Bungalow|Terrace|Gardens|Place|Lodge|Niwas|View',
  luxury: 'Villa|Manor|Estate|Pavilion|Mansion|Court|Retreat|Residence|Hall|Sanctuary|House|Heights',
};
const MAHAL: Partial<Record<Family, string>> = { rajasthan: 'Haveli|Mahal|Mansion|Palace|Court|Villa|Residence|Estate|Retreat|Niwas', kerala: 'Tharavad|Villa|Estate|Retreat|Manor|Court|Residence|Hall|Sanctuary|House' };

/** Gives out names that nobody else has, spreading the words evenly. */
export class Namer {
  private readonly used = new Set<string>();
  private readonly counts = new Map<string, number>();

  name(family: Family, tier: Tier, r: Rng): string {
    const words = WORDS[family].split('|');
    const nouns = (tier === 'luxury' ? MAHAL[family] ?? NOUNS.luxury : NOUNS[tier]).split('|').filter((n) => family === 'indian' || family === 'kerala' || !/Kutir|Niwas/.test(n));
    for (let i = 0; i < 400; i++) {
      const w = r.shuffle([...words]).sort((a, b) => (this.counts.get(a) ?? 0) - (this.counts.get(b) ?? 0))[i < 40 ? 0 : r.int(0, words.length - 1)]!;
      const n = r.pick(nouns);
      if (this.used.has(`${w} ${n}`) || w.toLowerCase().includes(n.toLowerCase()) || (/Garden/.test(w) && /Garden/.test(n))) continue;
      this.used.add(`${w} ${n}`);
      this.counts.set(w, (this.counts.get(w) ?? 0) + 1);
      return `${w} ${n}`;
    }
    throw new Error(`No name left for ${family} ${tier}`);
  }
}

export const COUNTS: Record<Tier, number> = { modest: 100, medium: 500, luxury: 460 };
const PREFIX: Record<Tier, string> = { modest: 'm', medium: 'd', luxury: 'h' };

const interiors = (f: FacadeStyle, tier: Tier): string[] => {
  const all = MATCH[f.id]!.inside.filter((id) => INTERIOR_STYLES.find((s) => s.id === id)?.tiers.includes(tier));
  return all.length ? all : INTERIOR_STYLES.filter((s) => s.tiers.includes(tier)).map((s) => s.id);
};

/** Facade style and colour scheme of every design of a level, evenly spread and in mixed order. */
function facades(tier: Tier, n: number): { style: FacadeStyle; scheme: number; turn: number }[] {
  const r = new Rng(`facades:${tier}`);
  const styles = FACADE_STYLES.filter((s) => s.tiers.includes(tier));
  // The new styles of the top level come up more often there.
  const weight = (s: FacadeStyle): number => (tier === 'luxury' ? (s.tiers.length === 1 ? 5 : s.tiers.length === 2 ? 4 : 2) : tier === 'medium' ? (s.tiers.length === 3 ? 5 : 4) : 1);
  const deck = styles.flatMap((s) => Array.from({ length: weight(s) }, () => s));
  const seen = new Map<string, number>();
  const out: { style: FacadeStyle; scheme: number; turn: number }[] = [];
  while (out.length < n) for (const style of r.shuffle([...deck])) {
    if (out.length >= n) break;
    if (out.at(-1)?.style === style) continue;
    const k = seen.get(style.id) ?? 0;
    seen.set(style.id, k + 1);
    out.push({ style, scheme: k % ((style.schemes?.length ?? 0) + 1), turn: k });
  }
  return out;
}

const odds = <T>(r: Rng, values: readonly T[], weights: readonly number[]): T => r.weighted(values.map((v, i) => [v, weights[i]!] as const));
const round = (v: number, step: number): number => Math.round(Math.round(v / step) * step * 1000) / 1000;

/** Sun that lights the front from one side, and where it stands in the year and the day. */
function light(north: number, side: 1 | -1, r: Rng, lat: number, low = false): { day: number; hour: number; face: number } {
  let best = { day: 80, hour: 15, k: -9, face: 0 };
  const [least, most, ideal] = low ? [3, 9, 6] : [18, 62, 36];
  for (const day of [80, 172, 265, 340, 20]) for (let hour = 5.5; hour <= 19; hour += low ? 0.25 : 0.5) {
    const s = sunPosition(lat, { day, hour });
    if (s.altitude < least || s.altitude > most) continue;
    const [x, , z] = sunDirection(s, north);
    const l = Math.hypot(x, z) || 1;
    // The front faces plan south, which is +z in the model.
    const face = z / l;
    const from = Math.sign(x) === side ? 0.25 : 0;
    const k = 1 - Math.abs(face - 0.72) * 1.6 - Math.abs(s.altitude - ideal) / 60 + from + r.next() * 0.12;
    if (k > best.k) best = { day, hour, k, face };
  }
  return { day: best.day, hour: best.hour, face: best.face };
}

/** Sky over the house. Some of the better homes are shown in the evening, with their lamps lit. */
function weather(tier: Tier, north: number, side: 1 | -1, r: Rng): Pick<Recipe, 'sky' | 'day' | 'hour'> {
  const kind = odds(r, ['clear', 'hazy', 'golden', 'dusk'] as const, tier === 'modest' ? [80, 14, 4, 2] : tier === 'medium' ? [76, 10, 7, 7] : [66, 6, 11, 17]);
  if (kind === 'golden') {
    const s = light(north, side, r, 28.61, true);
    if (s.face > 0.3) return { sky: 'golden', day: s.day, hour: s.hour };
    return { sky: 'dusk', day: 265, hour: 18.5 };
  }
  if (kind === 'dusk') return { sky: 'dusk', day: 265, hour: 18.5 };
  const s = light(north, side, r, 28.61);
  return { sky: kind, day: s.day, hour: s.hour };
}

/** Draws up the recipes of one level. `attempt` picks another house for a recipe that did not work out. */
export function draftRecipe(tier: Tier, index: number, attempt: number): Omit<Recipe, 'name'> & { family: Family } {
  const seed = `${PREFIX[tier]}${index + 1}${attempt ? `-${attempt}` : ''}`;
  const { style, scheme, turn } = CACHE[tier]![index]!;
  const r = new Rng(`${tier}:${index}:${attempt}`);
  const steady = new Rng(`${tier}:${index}`);
  const flat = style.roof.styles[0] === 'flat';
  const m = MATCH[style.id]!;
  const inside = interiors(style, tier);
  const modest = tier === 'modest';
  const luxury = tier === 'luxury';
  // Where nothing fits after many tries, the house may become a little larger.
  const ease = Math.min(3, Math.max(0, attempt - 25) * 0.1);

  const floors = modest ? odds(steady, [1, 2], [6, 4]) : luxury ? odds(steady, [1, 2, 3], [2.4, 5.2, flat ? 2.4 : 1.4]) : odds(steady, [1, 2, 3], [2.4, 5.6, flat ? 2 : 1]);
  const beds = modest ? odds(steady, [1, 2, 3], floors === 1 ? [3, 6, 1.4] : [0, 3, 6]) : luxury ? odds(steady, [3, 4, 5, 6, 7], floors === 1 ? [3, 4, 1, 0, 0] : floors === 2 ? [0.6, 4, 4, 1.4, 0] : [0, 1, 4, 4, 2]) : odds(steady, [2, 3, 4, 5], floors === 1 ? [3, 4, 0.6, 0] : floors === 2 ? [0.4, 5, 4, 0.6] : [0, 1, 5, 3]);
  const most: [number, number] = modest ? [round(r.range(beds > 1 ? 6.4 : 5.6, 9.5), 0.1), round(r.range(9, 13.5), 0.1)] : luxury ? [round(r.range(16, 28), 0.1), round(r.range(16, 28), 0.1)] : [round(r.range(8.5, 16), 0.1), round(r.range(10.5, 18), 0.1)];
  const limit: [number, number] = [round(most[0] + ease, 0.1), round(most[1] + ease, 0.1)];

  const extras: Extra[] = [];
  const add = (e: Extra, chance: number, ok = true): void => {
    if (ok && steady.chance(chance)) extras.push(e);
  };
  if (modest) {
    add('porch', 0.4);
    add('verandah', style.id === 'village' || style.id === 'red-tile' || style.id === 'laterite' ? 0.8 : 0.35, !extras.includes('porch'));
    add('pooja', 0.35);
    add('study', 0.18, beds < 3);
    add('utility', 0.35);
    add('terrace', 0.6, floors > 1);
  } else {
    const court = flat && floors < 3 && steady.chance(luxury ? 0.24 : 0.13);
    if (court) extras.push('court');
    add('garage', luxury ? 0.62 : 0.36);
    add('porch', luxury ? 0.7 : 0.6, !extras.includes('garage'));
    add('verandah', ['red-tile', 'laterite', 'colonial', 'tropical-resort', 'white-farmhouse', 'craftsman'].includes(style.id) ? 0.7 : 0.12);
    add('pooja', 0.45);
    add('study', luxury ? 0.6 : 0.42);
    add('family', luxury ? 0.75 : 0.55, floors > 1);
    add('deck', luxury ? 0.42 : 0.32, !court);
    add('void', luxury ? 0.42 : 0.08, floors > 1 && !court);
    add('terrace', 0.45, floors > 1);
    add('utility', 0.5);
    add('gym', luxury ? 0.45 : 0.12, luxury || floors > 2);
    add('library', luxury ? 0.34 : 0.1);
    add('theatre', luxury ? 0.42 : 0.1, luxury || floors > 2);
    add('bar', 0.35, luxury);
    add('dressing', luxury ? 0.8 : 0.3);
  }
  // Where it still does not fit, the house has to do without some of its extra rooms, one after the other.
  for (let left = attempt - 40; left > 0; left -= 15) {
    const spare = extras.filter((e) => e !== 'court' && e !== 'garage' && e !== 'porch');
    if (spare.length) extras.splice(extras.indexOf(r.pick(spare)), 1);
  }
  const pool = luxury && steady.chance(0.66);

  const thin = flat && !!style.thin && !modest && steady.chance(0.42);
  const volumes = style.volumes ?? ['none'];
  const side: 1 | -1 = steady.chance(0.5) ? 1 : -1;
  const north = odds(steady, [90, 180, 270, 0], [4, 1.4, 1.8, 2.8]) + steady.pick([0, 0, 0, -12, 9, 15, -7]);
  const around = m.around[turn % m.around.length]!;
  const yard: Recipe['yard'] = modest
    ? [round(r.range(1.8, 3.2), 0.1), round(r.range(1, 1.8), 0.1), round(r.range(1, 1.4), 0.1), round(r.range(1, 1.4), 0.1)]
    : luxury
      ? [round(r.range(7, 11), 0.1), round(pool ? r.range(11, 14.5) : r.range(7, 11), 0.1), round(r.range(2.8, 5.5), 0.1), round(r.range(2.8, 5.5), 0.1)]
      : [round(r.range(3.4, 6.2), 0.1), round(r.range(2.6, 6), 0.1), round(r.range(1.2, 2.6), 0.1), round(r.range(1.2, 2.6), 0.1)];
  return {
    id: `${PREFIX[tier]}${String(index + 1).padStart(3, '0')}`, family: m.family, tier, seed, floors, beds, extras, limit,
    storey: steady.pick(modest ? [2.9, 3, 3.05, 3.1] : luxury ? [3.4, 3.5, 3.6, 3.6, 3.8, 4] : [3.05, 3.1, 3.15, 3.2, 3.3, 3.4]),
    plinth: steady.pick(modest ? [0.3, 0.45, 0.45] : luxury ? [0.45, 0.6, 0.6, 0.75] : [0.45, 0.45, 0.6]),
    facade: style.id, scheme, volume: volumes[(turn + Math.floor(turn / ((style.schemes?.length ?? 0) + 1))) % volumes.length]!, interior: inside[(turn * 3 + Math.floor(turn / inside.length)) % inside.length]!,
    open: round(steady.next(), 0.01), mirror: r.chance(0.5), yard,
    roof: {
      pitch: flat ? 0 : round(steady.range(...style.roof.pitch), 0.5), overhang: round(thin ? steady.range(0.6, 1.15) : steady.range(...style.roof.overhang), 0.05),
      ...(thin ? { parapet: 0.12 } : flat && modest && floors === 1 ? { parapet: 0.6 } : {}), solar: steady.chance(0.36) ? (modest ? 4 : luxury ? steady.int(12, 24) : steady.int(6, 12)) : 0,
      chimney: ['white-farmhouse', 'craftsman', 'nordic-black', 'georgian', 'colonial'].includes(style.id) && steady.chance(0.4),
    },
    pool, north: ((north % 360) + 360) % 360, ...weather(tier, north, side, new Rng(`sky:${tier}:${index}`)), around,
  };
}

const CACHE: Record<Tier, ReturnType<typeof facades>> = { modest: facades('modest', COUNTS.modest), medium: facades('medium', COUNTS.medium), luxury: facades('luxury', COUNTS.luxury) };

export type { Family };
