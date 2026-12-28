import type { CeilingStyle, Facade, MaterialRef, RailingStyle, RoofStyle, Tier, Vec3 } from '@/model/types';
import type { OptionValue } from './items/kit';

type R = MaterialRef;

/** A piece of furniture in the shape a style prefers. */
export interface Pick {
  type: string;
  options?: Record<string, OptionValue>;
  size?: Vec3;
}

/** What a piece is for. Styles say which piece does the job. */
export type Role =
  | 'sofa' | 'corner' | 'armchair' | 'coffee' | 'side' | 'tv' | 'dining' | 'diningChair' | 'bed' | 'masterBed' | 'nightstand' | 'wardrobe' | 'dresser' | 'desk' | 'deskChair'
  | 'shelf' | 'sideboard' | 'console' | 'bench' | 'livingLight' | 'diningLight' | 'bedLight' | 'floorLamp' | 'tableLamp' | 'wallLight' | 'mirror' | 'vanity' | 'bath' | 'bathMirror'
  | 'island' | 'plant' | 'wallPanel' | 'pouf';

export interface InteriorStyle {
  id: string;
  name: string;
  /** One line for the card. */
  about: string;
  tiers: readonly Tier[];
  /** Main and second wood, metal parts, and stone for table tops. */
  wood: R;
  wood2: R;
  metal: R;
  stone: R;
  /** Covers of sofas, chairs and beds. */
  sofa: R;
  chair: R;
  bed: R;
  /** Cushions, throws and armchairs, the strongest colour first. */
  accents: readonly [R, R, R];
  rug: R;
  curtain: R;
  /** Kitchen base units, wall units, wardrobes, worktop and splashback. */
  cabinet: R;
  upper: R;
  wardrobe: R;
  counter: R;
  splash: R;
  shade: R;
  pot: R;
  floor: { main: R; bed: R; wet: R; bath: R };
  wall: { main: R; bed: R; kids: R; study: R; bath: R };
  /** Feature walls. */
  feature: { living: R; dining?: R; bed: R; study?: R };
  ceiling: { living: CeilingStyle; bed: CeilingStyle; material?: R; strip?: boolean };
  /** Colour of the light, kelvin. */
  kelvin: number;
  art: readonly R[];
  picks: Partial<Record<Role, Pick>>;
  kitchen: { face: 'plain' | 'shaker' | 'slat' | 'cane'; handles: 'bar' | 'knob' | 'none' | 'cup'; uppers: 'closed' | 'glass' | 'shelf' | 'none'; hood: 'chimney' | 'slant' };
}

const p = (hex: string, finish = 'matt'): R => `paint:#${hex}:${finish}`;
const pick = (type: string, options?: Record<string, OptionValue>, size?: Vec3): Pick => ({ type, options, size });

const BASIC: Record<Role, Pick> = {
  sofa: pick('sofa', { arms: 'slim', legs: 'taper' }), corner: pick('sofa-corner', { legs: 'taper' }), armchair: pick('armchair', { style: 'square' }), coffee: pick('coffee-table', { shape: 'rect' }), side: pick('side-table', { style: 'drum' }),
  tv: pick('tv-unit', { base: 'legs' }), dining: pick('dining-table', { shape: 'rect', base: 'legs' }), diningChair: pick('dining-chair', { style: 'upholstered' }), bed: pick('bed', { style: 'wood' }), masterBed: pick('bed', { style: 'panel' }),
  nightstand: pick('nightstand', { style: 'two' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'plain' }), dresser: pick('dressing-table', { mirror: 'round' }), desk: pick('desk', { drawers: 'right' }), deskChair: pick('dining-chair', { style: 'shell' }),
  shelf: pick('bookshelf', { style: 'closed' }), sideboard: pick('sideboard'), console: pick('console', { style: 'slim' }), bench: pick('bench'), livingLight: pick('ceiling-light', { style: 'disc' }), diningLight: pick('pendant', { style: 'dome' }),
  bedLight: pick('ceiling-light', { style: 'disc' }), floorLamp: pick('floor-lamp', { style: 'drum' }), tableLamp: pick('table-lamp', { style: 'ceramic' }), wallLight: pick('wall-light', { style: 'updown' }), mirror: pick('mirror-standing', { shape: 'rect' }),
  vanity: pick('vanity', { bowl: 'round', base: 'float' }), bath: pick('bathtub', { style: 'alcove' }), bathMirror: pick('bath-mirror', { shape: 'rect' }), island: pick('kitchen-island', { kind: 'plain' }), plant: pick('potted-plant', { style: 'areca', pot: 'round' }),
  wallPanel: pick('wall-panel', { style: 'slats' }), pouf: pick('pouf', { shape: 'round' }),
};

/** The piece a style uses for a job. */
export const pickFor = (s: InteriorStyle, role: Role): Pick => s.picks[role] ?? BASIC[role];

const ALL: readonly Tier[] = ['modest', 'medium', 'luxury'];
const LOW: readonly Tier[] = ['modest', 'medium'];
const HIGH: readonly Tier[] = ['medium', 'luxury'];
const TOP: readonly Tier[] = ['luxury'];

export const INTERIOR_STYLES: readonly InteriorStyle[] = [
  {
    id: 'warm-minimal', name: 'Warm Minimal', about: 'Oat, oak and soft white, with nothing extra', tiers: ALL,
    wood: 'oak', wood2: 'oak-light', metal: 'black-metal', stone: 'travertine', sofa: 'linen-natural', chair: 'linen-white', bed: 'linen-natural', accents: ['linen-clay', 'wool-oat', 'linen-sage'], rug: 'rug-arch', curtain: 'linen-white',
    cabinet: p('e4dccd', 'satin'), upper: 'oak-light', wardrobe: p('ece6da', 'satin'), counter: 'quartz-white', splash: 'zellige-white', shade: 'shade-linen', pot: 'terracotta',
    floor: { main: 'oak-pale-plank', bed: 'oak-pale-plank', wet: 'tile-sand', bath: 'tile-sand' }, wall: { main: p('f3eee4'), bed: p('ebe3d6'), kids: p('e9e4d4'), study: p('e6dfd2'), bath: 'tile-sand' },
    feature: { living: 'limewash', bed: 'fluted-oak', study: p('cfc4b1') }, ceiling: { living: 'plain', bed: 'plain' }, kelvin: 3000, art: ['art-3', 'art-7'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'block' }), coffee: pick('coffee-table', { shape: 'round' }), dining: pick('dining-table', { shape: 'round', base: 'pedestal' }), diningChair: pick('dining-chair', { style: 'wishbone' }), masterBed: pick('bed', { style: 'slats' }), livingLight: pick('pendant', { style: 'drum' }), diningLight: pick('pendant', { style: 'drum' }), floorLamp: pick('floor-lamp', { style: 'paper' }), plant: pick('potted-plant', { style: 'olive', pot: 'round' }), armchair: pick('armchair', { style: 'barrel' }), bathMirror: pick('bath-mirror', { shape: 'arch' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'shelf', hood: 'slant' },
  },
  {
    id: 'everyday', name: 'Everyday Indian', about: 'Sheesham wood, cream walls and easy-care tiles', tiers: LOW,
    wood: 'sheesham', wood2: 'mango-wood', metal: 'brass', stone: 'granite-black', sofa: 'cotton-cream', chair: 'cotton-madder', bed: 'cotton-cream', accents: ['cotton-marigold', 'cotton-indigo', 'cotton-madder'], rug: 'rug-heritage', curtain: 'cotton-cream',
    cabinet: 'laminate-oak', upper: p('f0e7d5', 'satin'), wardrobe: 'laminate-oak', counter: 'granite-black', splash: 'tile-white', shade: 'shade-linen', pot: 'terracotta',
    floor: { main: 'tile-ivory', bed: 'tile-ivory', wet: 'tile-antiskid', bath: 'tile-antiskid' }, wall: { main: p('f6ecd8'), bed: p('f0e3c8'), kids: p('d9e6ea'), study: p('e8e2ce'), bath: 'tile-ivory' },
    feature: { living: p('d99a4e'), bed: p('b8693f') }, ceiling: { living: 'plain', bed: 'plain' }, kelvin: 3500, art: ['art-8', 'art-2'],
    picks: { sofa: pick('sofa-wood'), armchair: pick('accent-chair'), dining: pick('dining-table', { shape: 'rect', base: 'legs' }), diningChair: pick('dining-chair', { style: 'spindle' }), bed: pick('bed', { style: 'wood' }), masterBed: pick('bed', { style: 'wood', storage: true }), livingLight: pick('ceiling-light', { style: 'disc' }), plant: pick('potted-plant', { style: 'money', pot: 'round' }) },
    kitchen: { face: 'plain', handles: 'bar', uppers: 'closed', hood: 'chimney' },
  },
  {
    id: 'scandi', name: 'Scandinavian', about: 'White walls, pale birch and a touch of blue-grey', tiers: ALL,
    wood: 'birch-ply', wood2: 'ash', metal: 'white-metal', stone: 'marble-carrara', sofa: 'linen-grey', chair: 'wool-oat', bed: 'linen-white', accents: ['linen-blue', 'velvet-mustard', 'wool-oat'], rug: 'rug-abstract-cool', curtain: 'linen-white',
    cabinet: p('f4f4f1', 'satin'), upper: 'birch-ply', wardrobe: p('f4f4f1', 'satin'), counter: 'ash', splash: 'subway-white', shade: 'shade-linen', pot: 'ceramic',
    floor: { main: 'oak-pale-plank', bed: 'oak-pale-plank', wet: 'tile-grey', bath: 'hex-white' }, wall: { main: p('f7f7f4'), bed: p('eef0ef'), kids: p('e3ecef'), study: p('e6ebe6'), bath: 'subway-white' },
    feature: { living: p('c9d3d6'), bed: p('a9bac0'), study: 'cladding-white' }, ceiling: { living: 'plain', bed: 'plain' }, kelvin: 3200, art: ['art-1', 'art-5'],
    picks: { sofa: pick('sofa', { arms: 'slim', legs: 'taper' }), coffee: pick('coffee-table', { shape: 'nest' }), dining: pick('dining-table', { shape: 'oval', base: 'legs' }), diningChair: pick('dining-chair', { style: 'wishbone' }), masterBed: pick('bed', { style: 'panel' }), diningLight: pick('pendant', { style: 'cone' }), livingLight: pick('pendant', { style: 'globe' }), floorLamp: pick('floor-lamp', { style: 'tripod' }), tableLamp: pick('table-lamp', { style: 'wood' }), plant: pick('potted-plant', { style: 'fig', pot: 'basket' }), shelf: pick('bookshelf', { style: 'ladder' }) },
    kitchen: { face: 'plain', handles: 'knob', uppers: 'shelf', hood: 'slant' },
  },
  {
    id: 'compact', name: 'Fresh and Compact', about: 'Bright laminates and storage that make small rooms work', tiers: LOW,
    wood: 'laminate-oak', wood2: 'birch-ply', metal: 'aluminium', stone: 'quartz-grey', sofa: 'linen-charcoal', chair: 'linen-grey', bed: 'linen-grey', accents: ['velvet-mustard', 'linen-blue', 'linen-sage'], rug: 'rug-stripe', curtain: 'linen-grey',
    cabinet: p('5f7f86', 'satin'), upper: p('f3f3ef', 'satin'), wardrobe: p('f3f3ef', 'satin'), counter: 'granite-grey', splash: 'subway-white', shade: 'shade-linen', pot: 'plastic-white',
    floor: { main: 'tile-grey', bed: 'laminate-oak', wet: 'tile-antiskid', bath: 'tile-antiskid' }, wall: { main: p('f4f3ef'), bed: p('e8ecec'), kids: p('f3e7c4'), study: p('e4e9e4'), bath: 'tile-white' },
    feature: { living: p('5f7f86'), bed: p('7c98a3') }, ceiling: { living: 'plain', bed: 'plain' }, kelvin: 4000, art: ['art-4', 'art-9'],
    picks: { sofa: pick('sofa', { arms: 'none', legs: 'metal' }), coffee: pick('coffee-table', { shape: 'nest' }), bed: pick('bed', { style: 'panel', storage: true }), masterBed: pick('bed', { style: 'panel', storage: true }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'plain', loft: true }), livingLight: pick('ceiling-light', { style: 'panel' }), bedLight: pick('ceiling-light', { style: 'panel' }), desk: pick('desk', { drawers: 'slim' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'closed', hood: 'slant' },
  },
  {
    id: 'kerala', name: 'Kerala Timber', about: 'Teak, terracotta floors and lime-washed walls', tiers: ALL,
    wood: 'teak', wood2: 'mahogany', metal: 'brass', stone: 'granite-black', sofa: 'cotton-white', chair: 'cane', bed: 'cotton-white', accents: ['cotton-madder', 'cotton-marigold', 'linen-sage'], rug: 'jute', curtain: 'cotton-white',
    cabinet: 'teak', upper: 'teak', wardrobe: 'teak', counter: 'granite-black', splash: 'zellige-sage', shade: 'shade-paper', pot: 'brass',
    floor: { main: 'tile-terracotta', bed: 'teak-plank', wet: 'kota', bath: 'kota' }, wall: { main: p('f7f1e3'), bed: p('f4ecdb'), kids: p('eee6cf'), study: p('efe5cf'), bath: 'zellige-white' },
    feature: { living: 'laterite', bed: 'limewash-clay' }, ceiling: { living: 'beams', bed: 'beams', material: 'teak' }, kelvin: 2900, art: ['art-6', 'art-8'],
    picks: { sofa: pick('sofa-wood'), armchair: pick('accent-chair'), side: pick('side-table', { style: 'stump' }), dining: pick('dining-table', { shape: 'rect', base: 'trestle' }), diningChair: pick('dining-chair', { style: 'cane' }), bed: pick('bed', { style: 'cane' }), masterBed: pick('bed-poster', { carved: true }), livingLight: pick('pendant', { style: 'weave' }), diningLight: pick('pendant', { style: 'weave' }), wallLight: pick('wall-light', { style: 'lantern' }), plant: pick('potted-plant', { style: 'areca', pot: 'round' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'cane' }) },
    kitchen: { face: 'shaker', handles: 'knob', uppers: 'closed', hood: 'chimney' },
  },
  {
    id: 'cottage', name: 'Country Cottage', about: 'Sage cupboards, florals and well-worn timber', tiers: LOW,
    wood: 'pine', wood2: 'whitewash-wood', metal: 'brass', stone: 'marble-botticino', sofa: 'linen-white', chair: 'linen-sage', bed: 'cotton-cream', accents: ['velvet-blush', 'linen-sage', 'linen-blue'], rug: 'rug-faded-rose', curtain: 'cotton-cream',
    cabinet: p('9aab91', 'satin'), upper: p('f1ecdd', 'satin'), wardrobe: 'whitewash-wood', counter: 'pine', splash: 'subway-green', shade: 'shade-linen', pot: 'ceramic-sand',
    floor: { main: 'oak-plank', bed: 'oak-pale-plank', wet: 'checker-warm', bath: 'hex-sage' }, wall: { main: p('f5efdf'), bed: p('ecdfd2'), kids: p('dfe7d6'), study: p('d5dccb'), bath: 'cladding-white' },
    feature: { living: 'wallpaper-leaf', dining: p('b4c0a6'), bed: 'wallpaper-blush' }, ceiling: { living: 'beams', bed: 'plain', material: 'whitewash-wood' }, kelvin: 2900, art: ['art-10', 'art-6'],
    picks: { sofa: pick('sofa-classic'), armchair: pick('armchair', { style: 'wing' }), coffee: pick('coffee-table', { shape: 'oval' }), dining: pick('dining-table', { shape: 'rect', base: 'trestle' }), diningChair: pick('dining-chair', { style: 'spindle' }), masterBed: pick('bed', { style: 'slats' }), bed: pick('bed', { style: 'slats' }), diningLight: pick('pendant', { style: 'drum' }), tableLamp: pick('table-lamp', { style: 'ceramic' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'shaker' }), vanity: pick('vanity', { bowl: 'oval', base: 'floor' }), bath: pick('bathtub', { style: 'slipper' }), livingLight: pick('chandelier', { style: 'classic' }), sideboard: pick('sideboard', { face: 'shaker' }) },
    kitchen: { face: 'shaker', handles: 'cup', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'contemporary', name: 'Contemporary', about: 'Clean lines in walnut, grey stone and ivory', tiers: ALL,
    wood: 'walnut', wood2: 'oak-smoked', metal: 'black-metal', stone: 'marble-carrara', sofa: 'linen-grey', chair: 'linen-charcoal', bed: 'linen-grey', accents: ['velvet-rust', 'linen-charcoal', 'velvet-mustard'], rug: 'rug-abstract', curtain: 'linen-grey',
    cabinet: 'walnut', upper: p('f1eee8', 'satin'), wardrobe: p('d9d3c8', 'satin'), counter: 'quartz-white', splash: 'marble-carrara', shade: 'shade-linen', pot: 'ceramic-black',
    floor: { main: 'tile-marble', bed: 'oak-plank', wet: 'tile-grey', bath: 'tile-grey' }, wall: { main: p('f2efe9'), bed: p('e7e2da'), kids: p('dfe7e6'), study: p('d8d5cd'), bath: 'tile-marble' },
    feature: { living: 'fluted-walnut', dining: p('8f8a80'), bed: p('6f6a63') }, ceiling: { living: 'cove', bed: 'tray', strip: true }, kelvin: 3000, art: ['art-3', 'art-11'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'plinth' }), tv: pick('tv-wall', { sides: 'slats', glow: true }), coffee: pick('coffee-table', { shape: 'block' }), dining: pick('dining-table', { shape: 'rect', base: 'slab' }), masterBed: pick('bed', { style: 'channel' }), diningLight: pick('pendant-row', { style: 'tube' }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'plain' }), floorLamp: pick('floor-lamp', { style: 'arc' }), plant: pick('potted-plant', { style: 'fig', pot: 'cube' }), bathMirror: pick('bath-mirror', { shape: 'rect', lit: true }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'closed', hood: 'slant' },
  },
  {
    id: 'japandi', name: 'Japandi', about: 'Low furniture, slatted oak and calm clay tones', tiers: ALL,
    wood: 'oak', wood2: 'oak-smoked', metal: 'black-metal', stone: 'microcement', sofa: 'linen-natural', chair: 'linen-charcoal', bed: 'linen-natural', accents: ['linen-charcoal', 'linen-sage', 'linen-clay'], rug: 'rug-abstract', curtain: 'linen-natural',
    cabinet: 'fluted-oak', upper: p('ebe4d7', 'satin'), wardrobe: 'oak', counter: 'microcement', splash: 'microcement', shade: 'shade-paper', pot: 'ceramic-black',
    floor: { main: 'oak-plank', bed: 'oak-plank', wet: 'microcement', bath: 'slate' }, wall: { main: p('efe8dc'), bed: p('e2d8c8'), kids: p('e5dfce'), study: p('cdbfa9'), bath: 'microcement' },
    feature: { living: 'limewash-clay', bed: 'fluted-oak', study: 'grasscloth' }, ceiling: { living: 'slats', bed: 'plain', material: 'oak' }, kelvin: 2800, art: ['art-7', 'art-12'],
    picks: { sofa: pick('sofa', { arms: 'none', legs: 'plinth' }), coffee: pick('coffee-table', { shape: 'organic' }), side: pick('side-table', { style: 'stump' }), dining: pick('dining-table', { shape: 'oval', base: 'slab' }), diningChair: pick('dining-chair', { style: 'wishbone' }), bed: pick('bed', { style: 'slats' }), masterBed: pick('bed', { style: 'slats' }), livingLight: pick('pendant', { style: 'drum' }), diningLight: pick('pendant', { style: 'drum' }), floorLamp: pick('floor-lamp', { style: 'paper' }), plant: pick('potted-plant', { style: 'bonsai', pot: 'round' }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'slat' }), bath: pick('bathtub', { style: 'free' }), pouf: pick('pouf', { shape: 'knit' }) },
    kitchen: { face: 'slat', handles: 'none', uppers: 'shelf', hood: 'slant' },
  },
  {
    id: 'mid-century', name: 'Mid-century Modern', about: 'Teak on slim legs, with mustard, teal and rust', tiers: HIGH,
    wood: 'teak', wood2: 'walnut', metal: 'brass', stone: 'terrazzo-white', sofa: 'velvet-mustard', chair: 'velvet-emerald', bed: 'linen-white', accents: ['velvet-rust', 'velvet-emerald', 'velvet-navy'], rug: 'rug-abstract', curtain: 'linen-white',
    cabinet: 'teak', upper: p('f2ead9', 'satin'), wardrobe: 'teak', counter: 'quartz-white', splash: 'zellige-sage', shade: 'shade-linen', pot: 'ceramic',
    floor: { main: 'teak-parquet', bed: 'teak-parquet', wet: 'terrazzo-white', bath: 'terrazzo-blush' }, wall: { main: p('f6f0e2'), bed: p('efe4cf'), kids: p('f0dfb5'), study: p('c8cfae'), bath: 'zellige-sage' },
    feature: { living: p('2f5d59'), dining: 'wallpaper-scallop', bed: p('c1662f') }, ceiling: { living: 'plain', bed: 'plain' }, kelvin: 2900, art: ['art-4', 'art-9'],
    picks: { sofa: pick('sofa', { arms: 'slim', legs: 'taper' }), armchair: pick('lounge-chair'), coffee: pick('coffee-table', { shape: 'oval' }), dining: pick('dining-table', { shape: 'round', base: 'pedestal' }), diningChair: pick('dining-chair', { style: 'shell' }), masterBed: pick('bed', { style: 'cane' }), tv: pick('tv-unit', { base: 'legs', face: 'slat' }), sideboard: pick('sideboard', { base: 'legs' }), livingLight: pick('chandelier', { style: 'sputnik' }), diningLight: pick('pendant', { style: 'globe' }), floorLamp: pick('floor-lamp', { style: 'tripod' }), tableLamp: pick('table-lamp', { style: 'mushroom' }) },
    kitchen: { face: 'plain', handles: 'knob', uppers: 'closed', hood: 'chimney' },
  },
  {
    id: 'boho', name: 'Bohemian', about: 'Rattan, block prints, plants and layered rugs', tiers: ALL,
    wood: 'mango-wood', wood2: 'bamboo', metal: 'brass', stone: 'terrazzo-blush', sofa: 'cotton-cream', chair: 'cane', bed: 'cotton-white', accents: ['cotton-madder', 'cotton-indigo', 'cotton-marigold'], rug: 'rug-atlas', curtain: 'sheer-white',
    cabinet: p('c98a5e', 'satin'), upper: 'cane', wardrobe: 'mango-wood', counter: 'mango-wood', splash: 'cement-petal', shade: 'cane', pot: 'terracotta',
    floor: { main: 'cement-star', bed: 'oak-plank', wet: 'cement-ring', bath: 'cement-petal' }, wall: { main: p('f8f1e4'), bed: p('f0dfcb'), kids: p('f3dcc0'), study: p('d9c7a4'), bath: 'zellige-white' },
    feature: { living: 'limewash-clay', bed: p('b5654a') }, ceiling: { living: 'beams', bed: 'plain', material: 'mango-wood' }, kelvin: 2700, art: ['art-10', 'art-12'],
    picks: { sofa: pick('diwan'), armchair: pick('accent-chair'), coffee: pick('coffee-table', { shape: 'round' }), side: pick('side-table', { style: 'stump' }), dining: pick('dining-table', { shape: 'live', base: 'cross' }), diningChair: pick('dining-chair', { style: 'cane' }), masterBed: pick('bed-poster', { drapes: true }), bed: pick('bed', { style: 'cane' }), livingLight: pick('pendant', { style: 'weave' }), diningLight: pick('pendant-row', { style: 'weave' }), bedLight: pick('pendant', { style: 'weave' }), plant: pick('potted-plant', { style: 'monstera', pot: 'basket' }), pouf: pick('pouf', { shape: 'knit' }), mirror: pick('mirror-standing', { shape: 'arch' }) },
    kitchen: { face: 'cane', handles: 'knob', uppers: 'shelf', hood: 'chimney' },
  },
  {
    id: 'coastal', name: 'Coastal', about: 'Driftwood, white boards and sea blues', tiers: HIGH,
    wood: 'driftwood', wood2: 'whitewash-wood', metal: 'white-metal', stone: 'marble-carrara', sofa: 'linen-white', chair: 'linen-blue', bed: 'linen-white', accents: ['linen-blue', 'velvet-navy', 'wool-oat'], rug: 'jute', curtain: 'sheer-white',
    cabinet: p('d9e4e6', 'satin'), upper: p('fbfbf8', 'satin'), wardrobe: 'whitewash-wood', counter: 'quartz-white', splash: 'zellige-blue', shade: 'shade-linen', pot: 'ceramic-blue',
    floor: { main: 'oak-pale-plank', bed: 'oak-pale-plank', wet: 'mosaic-aqua', bath: 'mosaic-aqua' }, wall: { main: p('fafaf6'), bed: p('e4eef0'), kids: p('d3e6ea'), study: p('dce8e8'), bath: 'subway-white' },
    feature: { living: 'cladding-white', dining: 'stripe-sky', bed: p('8fb0ba') }, ceiling: { living: 'beams', bed: 'plain', material: 'whitewash-wood' }, kelvin: 3200, art: ['art-5', 'art-2'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'plinth' }), armchair: pick('accent-chair'), dining: pick('dining-table', { shape: 'rect', base: 'cross' }), diningChair: pick('dining-chair', { style: 'cross' }), masterBed: pick('bed-poster', { drapes: true }), bed: pick('bed', { style: 'slats' }), livingLight: pick('pendant', { style: 'weave' }), diningLight: pick('pendant-row', { style: 'globe' }), plant: pick('potted-plant', { style: 'areca', pot: 'basket' }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'oval', base: 'floor' }) },
    kitchen: { face: 'shaker', handles: 'cup', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'industrial', name: 'Industrial Loft', about: 'Exposed brick, concrete, steel and leather', tiers: HIGH,
    wood: 'oak-smoked', wood2: 'driftwood', metal: 'gunmetal', stone: 'concrete-polished', sofa: 'leather-cognac', chair: 'leather-black', bed: 'linen-charcoal', accents: ['leather-tan', 'velvet-rust', 'linen-charcoal'], rug: 'rug-faded', curtain: 'linen-charcoal',
    cabinet: p('2d3033', 'satin'), upper: 'oak-smoked', wardrobe: 'black-metal', counter: 'concrete-polished', splash: 'subway-white', shade: 'black-metal', pot: 'concrete',
    floor: { main: 'concrete-polished', bed: 'smoked-plank', wet: 'slate', bath: 'hex-charcoal' }, wall: { main: p('e3e0da'), bed: p('c9c5bd'), kids: p('d8d4c8'), study: p('5c5f60'), bath: 'subway-white' },
    feature: { living: 'brick-red', dining: 'board-concrete', bed: 'brick-dark', study: 'brick-red' }, ceiling: { living: 'open', bed: 'plain', material: 'concrete' }, kelvin: 2700, art: ['art-11', 'art-4'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'metal' }), armchair: pick('lounge-chair'), coffee: pick('coffee-table', { shape: 'rect', shelf: true }), dining: pick('dining-table', { shape: 'live', base: 'trestle' }), diningChair: pick('dining-chair', { style: 'cross' }), masterBed: pick('bed', { style: 'panel' }), tv: pick('tv-unit', { base: 'metal' }), shelf: pick('bookshelf', { style: 'metal' }), livingLight: pick('track-light'), diningLight: pick('pendant-row', { style: 'dome' }), bedLight: pick('pendant', { style: 'dome' }), floorLamp: pick('floor-lamp', { style: 'arc' }), wallLight: pick('wall-light', { style: 'globe' }), bathMirror: pick('bath-mirror', { shape: 'round' }), plant: pick('potted-plant', { style: 'snake', pot: 'cube' }) },
    kitchen: { face: 'plain', handles: 'bar', uppers: 'shelf', hood: 'chimney' },
  },
  {
    id: 'farmhouse', name: 'Modern Farmhouse', about: 'Panelled whites, black fittings and wide boards', tiers: HIGH,
    wood: 'oak-smoked', wood2: 'pine', metal: 'black-metal', stone: 'marble-carrara', sofa: 'linen-white', chair: 'linen-charcoal', bed: 'linen-natural', accents: ['linen-sage', 'linen-charcoal', 'velvet-mustard'], rug: 'rug-faded', curtain: 'linen-white',
    cabinet: p('3f4a4a', 'satin'), upper: p('f5f3ee', 'satin'), wardrobe: p('f5f3ee', 'satin'), counter: 'quartz-white', splash: 'subway-white', shade: 'black-metal', pot: 'ceramic-sand',
    floor: { main: 'oak-plank', bed: 'oak-plank', wet: 'checker-classic', bath: 'hex-white' }, wall: { main: p('f6f4ee'), bed: p('eae7df'), kids: p('dbe4df'), study: p('49575a'), bath: 'cladding-white' },
    feature: { living: 'cladding-white', dining: p('49575a'), bed: 'cladding-grey' }, ceiling: { living: 'beams', bed: 'tray', material: 'oak-smoked' }, kelvin: 3000, art: ['art-6', 'art-1'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'block' }), armchair: pick('armchair', { style: 'wing' }), dining: pick('dining-table', { shape: 'rect', base: 'trestle' }), diningChair: pick('dining-chair', { style: 'cross' }), masterBed: pick('bed', { style: 'panel' }), livingLight: pick('chandelier', { style: 'classic' }), diningLight: pick('pendant-row', { style: 'dome' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'shaker' }), vanity: pick('vanity', { bowl: 'square', base: 'floor' }), bath: pick('bathtub', { style: 'slipper' }), sideboard: pick('sideboard', { face: 'shaker' }), wallLight: pick('wall-light', { style: 'lantern' }) },
    kitchen: { face: 'shaker', handles: 'bar', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'rajasthani', name: 'Rajasthani', about: 'Jaipur pinks, carved wood and patterned tiles', tiers: HIGH,
    wood: 'mahogany', wood2: 'sheesham', metal: 'brass-polished', stone: 'marble-makrana', sofa: 'velvet-rust', chair: 'velvet-emerald', bed: 'cotton-cream', accents: ['cotton-marigold', 'velvet-emerald', 'cotton-madder'], rug: 'rug-heritage', curtain: 'cotton-madder',
    cabinet: p('a4553d', 'satin'), upper: 'sheesham', wardrobe: 'sheesham', counter: 'marble-makrana', splash: 'cement-star', shade: 'shade-linen', pot: 'brass',
    floor: { main: 'marble-makrana', bed: 'checker-warm', wet: 'cement-star', bath: 'cement-ring' }, wall: { main: p('f7e8d8'), bed: p('efcdb8'), kids: p('f4d9a8'), study: p('d8b98a'), bath: 'marble-makrana' },
    feature: { living: p('c25b43'), dining: 'wallpaper-damask', bed: 'wallpaper-damask' }, ceiling: { living: 'coffer', bed: 'tray', strip: true }, kelvin: 2800, art: ['art-8', 'art-10'],
    picks: { sofa: pick('sofa-classic'), armchair: pick('armchair', { style: 'wing' }), coffee: pick('coffee-table', { shape: 'oval' }), dining: pick('dining-table', { shape: 'rect', base: 'fluted' }), masterBed: pick('bed-poster', { carved: true, drapes: true }), bed: pick('bed', { style: 'wood' }), livingLight: pick('chandelier', { style: 'classic' }), diningLight: pick('chandelier', { style: 'classic' }), wallLight: pick('wall-light', { style: 'lantern' }), mirror: pick('mirror-standing', { shape: 'arch' }), bathMirror: pick('bath-mirror', { shape: 'arch' }), wallPanel: pick('wall-panel', { style: 'mould' }), dresser: pick('dressing-table', { mirror: 'arch' }) },
    kitchen: { face: 'shaker', handles: 'knob', uppers: 'closed', hood: 'chimney' },
  },
  {
    id: 'mediterranean', name: 'Mediterranean', about: 'Lime plaster, arches, terracotta and olive', tiers: HIGH,
    wood: 'oak', wood2: 'pine', metal: 'bronze', stone: 'travertine', sofa: 'linen-white', chair: 'cane', bed: 'linen-white', accents: ['linen-clay', 'linen-blue', 'velvet-mustard'], rug: 'rug-faded', curtain: 'linen-white',
    cabinet: p('d8c8a8', 'satin'), upper: 'oak', wardrobe: 'whitewash-wood', counter: 'travertine', splash: 'zellige-blue', shade: 'shade-linen', pot: 'terracotta',
    floor: { main: 'tile-terracotta', bed: 'tile-terracotta', wet: 'cement-petal', bath: 'zellige-blue' }, wall: { main: p('f9f4e9'), bed: p('f2e6d3'), kids: p('dce7e6'), study: p('e9d7b9'), bath: 'zellige-white' },
    feature: { living: 'limewash', bed: 'limewash-clay' }, ceiling: { living: 'beams', bed: 'beams', material: 'oak' }, kelvin: 2800, art: ['art-7', 'art-2'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'plinth' }), coffee: pick('coffee-table', { shape: 'organic' }), dining: pick('dining-table', { shape: 'rect', base: 'trestle' }), diningChair: pick('dining-chair', { style: 'cane' }), masterBed: pick('bed', { style: 'slats' }), livingLight: pick('pendant', { style: 'weave' }), diningLight: pick('chandelier', { style: 'ring' }), mirror: pick('mirror-standing', { shape: 'arch' }), bathMirror: pick('bath-mirror', { shape: 'arch' }), plant: pick('potted-plant', { style: 'olive', pot: 'round' }), bath: pick('bathtub', { style: 'free' }) },
    kitchen: { face: 'shaker', handles: 'knob', uppers: 'shelf', hood: 'chimney' },
  },
  {
    id: 'wabi-sabi', name: 'Wabi-sabi', about: 'Rough plaster, aged timber and quiet imperfection', tiers: HIGH,
    wood: 'driftwood', wood2: 'oak-smoked', metal: 'iron', stone: 'travertine-silver', sofa: 'boucle-cream', chair: 'linen-clay', bed: 'linen-natural', accents: ['linen-clay', 'wool-charcoal', 'linen-natural'], rug: 'rug-faded', curtain: 'linen-natural',
    cabinet: 'microcement', upper: 'driftwood', wardrobe: 'driftwood', counter: 'travertine-silver', splash: 'microcement', shade: 'shade-paper', pot: 'ceramic-sand',
    floor: { main: 'microcement', bed: 'grey-plank', wet: 'microcement', bath: 'microcement' }, wall: { main: 'limewash', bed: 'limewash-clay', kids: p('e3d9c8'), study: 'limewash-olive', bath: 'microcement' },
    feature: { living: 'limewash-clay', bed: 'limewash-olive' }, ceiling: { living: 'beams', bed: 'plain', material: 'driftwood' }, kelvin: 2700, art: ['art-12', 'art-7'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'plinth' }), armchair: pick('armchair', { style: 'barrel' }), coffee: pick('coffee-table', { shape: 'organic' }), side: pick('side-table', { style: 'stump' }), dining: pick('dining-table', { shape: 'live', base: 'slab' }), diningChair: pick('dining-chair', { style: 'wishbone' }), masterBed: pick('bed', { style: 'slats' }), livingLight: pick('pendant', { style: 'drum' }), diningLight: pick('pendant', { style: 'drum' }), floorLamp: pick('floor-lamp', { style: 'paper' }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'stone', base: 'open' }), bathMirror: pick('bath-mirror', { shape: 'pebble' }), plant: pick('potted-plant', { style: 'olive', pot: 'round' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'shelf', hood: 'slant' },
  },
  {
    id: 'biophilic', name: 'Garden Room', about: 'Leafy greens, warm timber and plants everywhere', tiers: HIGH,
    wood: 'oak', wood2: 'teak', metal: 'brass', stone: 'marble-verde', sofa: 'linen-sage', chair: 'linen-natural', bed: 'linen-white', accents: ['velvet-emerald', 'linen-natural', 'velvet-mustard'], rug: 'jute', curtain: 'linen-white',
    cabinet: p('4e6350', 'satin'), upper: 'oak', wardrobe: 'oak', counter: 'marble-carrara', splash: 'zellige-sage', shade: 'cane', pot: 'terracotta',
    floor: { main: 'oak-herringbone', bed: 'oak-plank', wet: 'hex-sage', bath: 'hex-sage' }, wall: { main: p('f2f0e4'), bed: p('dfe3d0'), kids: p('d6e2c8'), study: p('71836a'), bath: 'zellige-sage' },
    feature: { living: 'wallpaper-forest', dining: p('5d7159'), bed: 'wallpaper-leaf' }, ceiling: { living: 'slats', bed: 'plain', material: 'oak' }, kelvin: 3000, art: ['art-10', 'art-6'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'block' }), armchair: pick('accent-chair'), coffee: pick('coffee-table', { shape: 'organic' }), dining: pick('dining-table', { shape: 'live', base: 'cross' }), diningChair: pick('dining-chair', { style: 'cane' }), masterBed: pick('bed', { style: 'cane' }), livingLight: pick('pendant', { style: 'weave' }), diningLight: pick('pendant-row', { style: 'weave' }), plant: pick('potted-plant', { style: 'monstera', pot: 'stand' }), bath: pick('bathtub', { style: 'free' }), bathMirror: pick('bath-mirror', { shape: 'round' }) },
    kitchen: { face: 'shaker', handles: 'knob', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'tropical', name: 'Tropical Modern', about: 'Dark timber, stone and open-air ease', tiers: HIGH,
    wood: 'teak', wood2: 'wenge', metal: 'bronze', stone: 'marble-emperador', sofa: 'linen-white', chair: 'cane', bed: 'linen-white', accents: ['linen-sage', 'cotton-indigo', 'linen-clay'], rug: 'jute', curtain: 'sheer-white',
    cabinet: 'teak', upper: 'cane', wardrobe: 'teak', counter: 'granite-tan', splash: 'zellige-sage', shade: 'cane', pot: 'ceramic-green',
    floor: { main: 'travertine', bed: 'teak-plank', wet: 'slate', bath: 'pebble-white' }, wall: { main: p('f6f2e8'), bed: p('ede5d5'), kids: p('dfe8dc'), study: p('cdbb9c'), bath: 'stone-rubble' },
    feature: { living: 'ledge-sand', dining: 'cladding-cedar', bed: 'grasscloth' }, ceiling: { living: 'slats', bed: 'tray', material: 'teak', strip: true }, kelvin: 2800, art: ['art-6', 'art-12'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'plinth' }), armchair: pick('accent-chair'), coffee: pick('coffee-table', { shape: 'block' }), dining: pick('dining-table', { shape: 'live', base: 'slab' }), diningChair: pick('dining-chair', { style: 'cane' }), masterBed: pick('bed-poster', { drapes: true }), livingLight: pick('pendant', { style: 'weave' }), diningLight: pick('pendant-row', { style: 'weave' }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'stone', base: 'float' }), plant: pick('potted-plant', { style: 'areca', pot: 'round' }) },
    kitchen: { face: 'slat', handles: 'none', uppers: 'shelf', hood: 'chimney' },
  },
  {
    id: 'desert', name: 'Desert Modern', about: 'Sand, clay and sun-baked stone', tiers: HIGH,
    wood: 'mango-wood', wood2: 'oak-light', metal: 'copper', stone: 'travertine', sofa: 'boucle-cream', chair: 'leather-tan', bed: 'linen-clay', accents: ['velvet-rust', 'linen-clay', 'leather-tan'], rug: 'rug-arch', curtain: 'linen-natural',
    cabinet: p('c7a383', 'satin'), upper: 'oak-light', wardrobe: p('dcc7ab', 'satin'), counter: 'travertine', splash: 'zellige-white', shade: 'shade-linen', pot: 'terracotta',
    floor: { main: 'travertine', bed: 'travertine', wet: 'tile-sand', bath: 'tile-sand' }, wall: { main: p('f1e4d0'), bed: p('e6cfb3'), kids: p('efdcb9'), study: p('cda481'), bath: 'travertine' },
    feature: { living: 'limewash-clay', bed: p('b26f4b') }, ceiling: { living: 'cove', bed: 'cove', strip: true }, kelvin: 2800, art: ['art-3', 'art-7'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'plinth' }), armchair: pick('armchair', { style: 'barrel' }), coffee: pick('coffee-table', { shape: 'organic' }), side: pick('side-table', { style: 'drum' }), dining: pick('dining-table', { shape: 'oval', base: 'fluted' }), diningChair: pick('dining-chair', { style: 'upholstered' }), masterBed: pick('bed', { style: 'wing' }), livingLight: pick('chandelier', { style: 'ring' }), diningLight: pick('chandelier', { style: 'ring' }), plant: pick('potted-plant', { style: 'cactus', pot: 'round' }), mirror: pick('mirror-standing', { shape: 'arch' }), bathMirror: pick('bath-mirror', { shape: 'pebble' }), bath: pick('bathtub', { style: 'free' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'shelf', hood: 'slant' },
  },
  {
    id: 'quiet-luxury', name: 'Quiet Luxury', about: 'Travertine, bouclé and pale oak, perfectly made', tiers: TOP,
    wood: 'oak', wood2: 'oak-light', metal: 'bronze', stone: 'travertine', sofa: 'boucle-cream', chair: 'leather-cream', bed: 'boucle-cream', accents: ['wool-oat', 'velvet-rust', 'boucle-grey'], rug: 'carpet-oat', curtain: 'linen-natural',
    cabinet: 'oak', upper: p('e9e1d4', 'satin'), wardrobe: 'fluted-oak', counter: 'marble-botticino', splash: 'marble-botticino', shade: 'shade-linen', pot: 'ceramic-sand',
    floor: { main: 'travertine', bed: 'oak-herringbone', wet: 'travertine', bath: 'travertine' }, wall: { main: p('f0e9dd'), bed: p('e6dccb'), kids: p('e7e1d0'), study: 'grasscloth', bath: 'travertine' },
    feature: { living: 'travertine', dining: 'fluted-oak', bed: 'grasscloth', study: 'fluted-oak' }, ceiling: { living: 'cove', bed: 'cove', strip: true }, kelvin: 2900, art: ['art-3', 'art-12'],
    picks: { sofa: pick('sofa-corner', { legs: 'plinth' }), armchair: pick('armchair', { style: 'barrel' }), coffee: pick('coffee-table', { shape: 'block' }), tv: pick('tv-wall', { sides: 'shelves', glow: true }), dining: pick('dining-table', { shape: 'oval', base: 'fluted' }), masterBed: pick('bed', { style: 'wing' }), bed: pick('bed', { style: 'channel' }), nightstand: pick('nightstand', { style: 'round' }), livingLight: pick('chandelier', { style: 'ring' }), diningLight: pick('chandelier', { style: 'bubble' }), bedLight: pick('pendant', { style: 'drum' }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'slat' }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'stone', base: 'float', basins: 2 }), bathMirror: pick('bath-mirror', { shape: 'pill', lit: true }), wallPanel: pick('wall-panel', { style: 'round' }), plant: pick('potted-plant', { style: 'olive', pot: 'round' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'none', hood: 'slant' },
  },
  {
    id: 'modern-luxury', name: 'Modern Luxury', about: 'Statuario marble, walnut and brushed brass', tiers: TOP,
    wood: 'walnut', wood2: 'wenge', metal: 'brass', stone: 'marble-statuario', sofa: 'velvet-grey', chair: 'velvet-navy', bed: 'velvet-grey', accents: ['velvet-emerald', 'velvet-mustard', 'velvet-navy'], rug: 'rug-abstract', curtain: 'linen-grey',
    cabinet: 'fluted-walnut', upper: p('efebe3', 'gloss'), wardrobe: 'walnut', counter: 'marble-calacatta', splash: 'marble-calacatta', shade: 'shade-linen', pot: 'brass',
    floor: { main: 'marble-statuario', bed: 'walnut-herringbone', wet: 'marble-carrara', bath: 'marble-statuario' }, wall: { main: p('f3efe7'), bed: p('dfd7cb'), kids: p('dfe5e6'), study: 'grasscloth-ink', bath: 'marble-statuario' },
    feature: { living: 'marble-calacatta', dining: 'fluted-walnut', bed: 'fluted-walnut', study: 'walnut' }, ceiling: { living: 'cove', bed: 'tray', strip: true }, kelvin: 3000, art: ['art-11', 'art-3'],
    picks: { sofa: pick('sofa-corner', { legs: 'metal' }), armchair: pick('armchair', { style: 'barrel' }), coffee: pick('coffee-table', { shape: 'nest' }), side: pick('side-table', { style: 'cee' }), tv: pick('tv-wall', { sides: 'slats', glow: true }), dining: pick('dining-table', { shape: 'rect', base: 'slab' }), masterBed: pick('bed', { style: 'channel' }), bed: pick('bed', { style: 'panel' }), livingLight: pick('chandelier', { style: 'ring' }), diningLight: pick('chandelier', { style: 'bubble' }), bedLight: pick('chandelier', { style: 'ring' }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'glass' }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'square', base: 'float', basins: 2 }), bathMirror: pick('bath-mirror', { shape: 'rect', lit: true }), wallPanel: pick('wall-panel', { style: 'slats' }), floorLamp: pick('floor-lamp', { style: 'arc' }), wallLight: pick('wall-light', { style: 'bar' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'glass', hood: 'slant' },
  },
  {
    id: 'art-deco', name: 'Art Deco', about: 'Emerald velvet, fans, fluting and gold', tiers: TOP,
    wood: 'ebony', wood2: 'walnut', metal: 'gold', stone: 'marble-nero', sofa: 'velvet-emerald', chair: 'velvet-blush', bed: 'velvet-emerald', accents: ['velvet-blush', 'velvet-mustard', 'velvet-navy'], rug: 'rug-arch', curtain: 'velvet-emerald',
    cabinet: p('1f3d36', 'gloss'), upper: 'ebony', wardrobe: 'ebony', counter: 'marble-nero', splash: 'mosaic-gold', shade: 'shade-linen', pot: 'brass-polished',
    floor: { main: 'checker-classic', bed: 'walnut-chevron', wet: 'marble-nero', bath: 'marble-nero' }, wall: { main: p('efe6d6'), bed: p('24443c'), kids: p('e8d3cf'), study: p('1d2f44'), bath: 'marble-nero' },
    feature: { living: 'wallpaper-scallop', dining: p('1f3d36'), bed: 'wallpaper-scallop', study: 'ebony' }, ceiling: { living: 'tray', bed: 'tray', strip: true, material: undefined }, kelvin: 2800, art: ['art-9', 'art-11'],
    picks: { sofa: pick('sofa', { arms: 'wide', legs: 'metal' }), armchair: pick('armchair', { style: 'barrel' }), coffee: pick('coffee-table', { shape: 'round' }), side: pick('side-table', { style: 'tripod' }), dining: pick('dining-table', { shape: 'oval', base: 'fluted' }), masterBed: pick('bed', { style: 'channel' }), livingLight: pick('chandelier', { style: 'crystal' }), diningLight: pick('chandelier', { style: 'bubble' }), bedLight: pick('chandelier', { style: 'crystal' }), sideboard: pick('sideboard', { face: 'slat' }), mirror: pick('mirror-standing', { shape: 'arch' }), bathMirror: pick('bath-mirror', { shape: 'round', lit: true }), bath: pick('bathtub', { style: 'free' }), wallPanel: pick('wall-panel', { style: 'chevron' }), wallLight: pick('wall-light', { style: 'globe' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'glass', fluted: true }) },
    kitchen: { face: 'plain', handles: 'bar', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'neoclassical', name: 'Neo-classical', about: 'Panelled walls, crystal and symmetrical grandeur', tiers: TOP,
    wood: 'cherry', wood2: 'mahogany', metal: 'brass-polished', stone: 'marble-botticino', sofa: 'velvet-grey', chair: 'velvet-blush', bed: 'velvet-blush', accents: ['velvet-blush', 'velvet-mustard', 'velvet-navy'], rug: 'rug-heritage-blue', curtain: 'velvet-grey',
    cabinet: p('ece6da', 'satin'), upper: p('ece6da', 'satin'), wardrobe: p('ece6da', 'satin'), counter: 'marble-carrara', splash: 'marble-carrara', shade: 'shade-linen', pot: 'marble-carrara',
    floor: { main: 'marble-botticino', bed: 'oak-herringbone', wet: 'checker-classic', bath: 'marble-carrara' }, wall: { main: p('f1ebdf'), bed: p('e2d9cf'), kids: p('e3e3ea'), study: p('5a6670'), bath: 'marble-carrara' },
    feature: { living: p('d8cdbb'), dining: 'wallpaper-damask', bed: 'wallpaper-damask', study: 'mahogany' }, ceiling: { living: 'coffer', bed: 'tray', strip: true }, kelvin: 2900, art: ['art-1', 'art-8'],
    picks: { sofa: pick('sofa-classic'), armchair: pick('armchair', { style: 'wing' }), coffee: pick('coffee-table', { shape: 'oval' }), side: pick('side-table', { style: 'tripod' }), dining: pick('dining-table', { shape: 'oval', base: 'pedestal' }), diningChair: pick('dining-chair', { style: 'upholstered' }), masterBed: pick('bed', { style: 'tufted' }), bed: pick('bed', { style: 'tufted' }), livingLight: pick('chandelier', { style: 'crystal' }), diningLight: pick('chandelier', { style: 'crystal' }), bedLight: pick('chandelier', { style: 'classic' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'shaker' }), console: pick('console', { style: 'arch' }), bath: pick('bathtub', { style: 'slipper' }), vanity: pick('vanity', { bowl: 'oval', base: 'floor', basins: 2 }), bathMirror: pick('bath-mirror', { shape: 'arch' }), wallPanel: pick('wall-panel', { style: 'mould' }), wallLight: pick('wall-light', { style: 'shade' }), dresser: pick('dressing-table', { mirror: 'arch' }) },
    kitchen: { face: 'shaker', handles: 'knob', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'noir', name: 'Dark Luxe', about: 'Smoked oak, black stone and low golden light', tiers: TOP,
    wood: 'oak-smoked', wood2: 'ebony', metal: 'brass', stone: 'marble-nero', sofa: 'leather-black', chair: 'velvet-rust', bed: 'linen-charcoal', accents: ['velvet-rust', 'leather-cognac', 'velvet-plum'], rug: 'carpet-grey', curtain: 'linen-charcoal',
    cabinet: p('26282a', 'satin'), upper: 'oak-smoked', wardrobe: 'oak-smoked', counter: 'marble-nero', splash: 'marble-nero', shade: 'shade-linen', pot: 'ceramic-black',
    floor: { main: 'smoked-plank', bed: 'smoked-plank', wet: 'tile-charcoal', bath: 'slate' }, wall: { main: p('cfc8bd'), bed: p('4a4744'), kids: p('b9c0c0'), study: p('2c3133'), bath: 'slate' },
    feature: { living: 'fluted-charcoal', dining: 'marble-nero', bed: 'oak-smoked', study: 'ebony' }, ceiling: { living: 'cove', bed: 'cove', strip: true }, kelvin: 2700, art: ['art-11', 'art-12'],
    picks: { sofa: pick('sofa-corner', { legs: 'plinth' }), armchair: pick('lounge-chair'), coffee: pick('coffee-table', { shape: 'block' }), tv: pick('tv-wall', { sides: 'slats', glow: true }), dining: pick('dining-table', { shape: 'rect', base: 'slab' }), masterBed: pick('bed', { style: 'panel' }), livingLight: pick('track-light'), diningLight: pick('pendant-row', { style: 'tube' }), bedLight: pick('pendant', { style: 'tube' }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'glass' }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'stone', base: 'float' }), bathMirror: pick('bath-mirror', { shape: 'round', lit: true }), wallPanel: pick('wall-panel', { style: 'slats' }), wallLight: pick('wall-light', { style: 'updown' }), floorLamp: pick('floor-lamp', { style: 'arc' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'closed', hood: 'slant' },
  },
  {
    id: 'heritage', name: 'Royal Heritage', about: 'Carved mahogany, Makrana marble and jewel tones', tiers: TOP,
    wood: 'mahogany', wood2: 'ebony', metal: 'brass-polished', stone: 'marble-makrana', sofa: 'velvet-plum', chair: 'velvet-mustard', bed: 'velvet-rust', accents: ['velvet-mustard', 'velvet-rust', 'velvet-emerald'], rug: 'rug-heritage', curtain: 'velvet-rust',
    cabinet: 'mahogany', upper: 'mahogany', wardrobe: 'mahogany', counter: 'marble-emperador', splash: 'marble-botticino', shade: 'shade-linen', pot: 'brass-polished',
    floor: { main: 'marble-makrana', bed: 'walnut-herringbone', wet: 'marble-emperador', bath: 'marble-emperador' }, wall: { main: p('f3e6cc'), bed: p('e4c9a4'), kids: p('ead9b7'), study: p('6a3b2c'), bath: 'marble-botticino' },
    feature: { living: 'wallpaper-damask', dining: p('7a2e2b'), bed: 'wallpaper-damask', study: 'mahogany' }, ceiling: { living: 'coffer', bed: 'coffer', strip: true }, kelvin: 2700, art: ['art-8', 'art-1'],
    picks: { sofa: pick('sofa-classic'), armchair: pick('armchair', { style: 'wing' }), coffee: pick('coffee-table', { shape: 'oval' }), dining: pick('dining-table', { shape: 'rect', base: 'fluted' }), diningChair: pick('dining-chair', { style: 'upholstered' }), masterBed: pick('bed-poster', { carved: true, drapes: true }), bed: pick('bed', { style: 'tufted' }), livingLight: pick('chandelier', { style: 'classic' }), diningLight: pick('chandelier', { style: 'crystal' }), bedLight: pick('chandelier', { style: 'classic' }), wardrobe: pick('wardrobe', { doors: 'hinged', face: 'shaker' }), console: pick('console', { style: 'arch' }), bath: pick('bathtub', { style: 'slipper' }), vanity: pick('vanity', { bowl: 'oval', base: 'floor', basins: 2 }), bathMirror: pick('bath-mirror', { shape: 'arch' }), wallPanel: pick('wall-panel', { style: 'mould' }), wallLight: pick('wall-light', { style: 'lantern' }), dresser: pick('dressing-table', { mirror: 'arch' }) },
    kitchen: { face: 'shaker', handles: 'knob', uppers: 'glass', hood: 'chimney' },
  },
  {
    id: 'metropolitan', name: 'Metropolitan', about: 'Cool greys, smoked mirror and polished steel', tiers: TOP,
    wood: 'oak-smoked', wood2: 'ash', metal: 'chrome', stone: 'marble-carrara', sofa: 'boucle-grey', chair: 'velvet-navy', bed: 'velvet-navy', accents: ['velvet-navy', 'boucle-grey', 'velvet-plum'], rug: 'rug-abstract-cool', curtain: 'linen-grey',
    cabinet: p('565c62', 'gloss'), upper: p('eceeef', 'gloss'), wardrobe: p('8d9499', 'satin'), counter: 'quartz-white', splash: 'mirror-smoked', shade: 'shade-linen', pot: 'gunmetal',
    floor: { main: 'marble-carrara', bed: 'grey-plank', wet: 'tile-charcoal', bath: 'marble-carrara' }, wall: { main: p('eceded'), bed: p('cdd2d5'), kids: p('d5dfe5'), study: 'grasscloth-ink', bath: 'marble-carrara' },
    feature: { living: 'marble-statuario', dining: 'mirror-smoked', bed: 'fluted-charcoal', study: 'fluted-charcoal' }, ceiling: { living: 'cove', bed: 'tray', strip: true }, kelvin: 3500, art: ['art-5', 'art-11'],
    picks: { sofa: pick('sofa-corner', { legs: 'sled' }), armchair: pick('armchair', { style: 'barrel' }), coffee: pick('coffee-table', { shape: 'nest' }), side: pick('side-table', { style: 'cee' }), tv: pick('tv-wall', { sides: 'plain', glow: true }), dining: pick('dining-table', { shape: 'round', base: 'pedestal' }), masterBed: pick('bed', { style: 'channel' }), bed: pick('bed', { style: 'panel' }), livingLight: pick('chandelier', { style: 'ring' }), diningLight: pick('pendant-row', { style: 'globe' }), bedLight: pick('chandelier', { style: 'bubble' }), wardrobe: pick('wardrobe', { doors: 'sliding', face: 'glass', mirror: true }), bath: pick('bathtub', { style: 'free' }), vanity: pick('vanity', { bowl: 'square', base: 'float', basins: 2 }), bathMirror: pick('bath-mirror', { shape: 'rect', lit: true }), wallLight: pick('wall-light', { style: 'bar' }) },
    kitchen: { face: 'plain', handles: 'none', uppers: 'closed', hood: 'slant' },
  },
];

const INTERIORS = new Map(INTERIOR_STYLES.map((s) => [s.id, s]));
export const interiorStyle = (id: string | undefined): InteriorStyle | undefined => (id ? INTERIORS.get(id) : undefined);

/** Extra parts that give a house its character from the street. */
export type FacadeFeature =
  | 'band' | 'frame' | 'fins' | 'slats' | 'jali' | 'stone' | 'arches' | 'pergola' | 'canopy' | 'shutters' | 'columns' | 'planters' | 'greenwall' | 'brickpiers' | 'cornice' | 'lightlines';

export interface FacadeStyle {
  id: string;
  name: string;
  about: string;
  tiers: readonly Tier[];
  facade: Facade;
  roof: { styles: readonly RoofStyle[]; pitch: readonly [number, number]; material: R; soffit: R; fascia: R; overhang: readonly [number, number]; parapet: number; parapetMaterial?: R };
  /** Opening styles: usual window, big window, small window for wet rooms, garden door, front door. */
  windows: { usual: string; big: string; small: string; garden: string; door: string };
  railing: { style: RailingStyle; material: R };
  column: { shape: 'rect' | 'round'; material: R };
  outside: { paving: R; drive: R; deck: R; boundary: R; gate: 'slats' | 'bars' | 'panel' | 'classic'; fence: RailingStyle };
  features: readonly FacadeFeature[];
  garden: 'simple' | 'lush' | 'formal' | 'dry' | 'tropical';
  /** Ways to clad a part of the house differently, so that it reads as more than one box. */
  volumes?: readonly Volume[];
  /** Looks right with a thin roof that reaches far out instead of a parapet. */
  thin?: boolean;
  /** The same style in other colours. */
  schemes?: readonly Partial<Facade>[];
}

/** `box`: one room at the front. `upper`: the top floor. `base`: the ground floor. */
export type Volume = 'none' | 'box' | 'upper' | 'base';

const facade = (wall: R, accent: R, plinth: R, trim: R, frame: R, door: R, glass: R = 'glass'): Facade => ({ wall, accent, plinth, trim, frame, door, glass });
const FLAT = (parapet: number, parapetMaterial?: R, material: R = 'roof-terrace'): FacadeStyle['roof'] => ({ styles: ['flat'], pitch: [0, 0], material, soffit: p('f4f2ec'), fascia: p('f4f2ec'), overhang: [0, 0.45], parapet, parapetMaterial });
const PITCHED = (styles: readonly RoofStyle[], pitch: readonly [number, number], material: R, soffit: R, fascia: R, overhang: readonly [number, number] = [0.5, 0.8]): FacadeStyle['roof'] => ({ styles, pitch, material, soffit, fascia, overhang, parapet: 0 });

export const FACADE_STYLES: readonly FacadeStyle[] = [
  {
    id: 'cream-band', name: 'Cream and Clay', about: 'Painted plaster with a warm colour band', tiers: LOW,
    facade: facade(p('f1e6cf', 'eggshell'), p('b5623c', 'eggshell'), 'stone-basalt', p('fbf7ec', 'satin'), p('6b4a34', 'satin'), 'sheesham'), roof: FLAT(0.9),
    windows: { usual: 'casement-3', big: 'casement-3', small: 'awning', garden: 'french', door: 'main' }, railing: { style: 'metal', material: 'black-metal' }, column: { shape: 'rect', material: p('f1e6cf', 'eggshell') },
    outside: { paving: 'paver-red', drive: 'paver-grey', deck: 'kota', boundary: p('f1e6cf', 'eggshell'), gate: 'bars', fence: 'solid' }, features: ['band', 'canopy'], garden: 'simple',
    volumes: ['none', 'box', 'base'],
    schemes: [
      { wall: p('f3e3b5', 'eggshell'), accent: p('7a8b4f', 'eggshell'), frame: p('5b4a33', 'satin') },
      { wall: p('efe1d2', 'eggshell'), accent: p('8a4f3d', 'eggshell'), plinth: 'brick-dark' },
      { wall: p('f8f1e4', 'eggshell'), accent: p('3d7a78', 'eggshell'), frame: p('fbf7ec', 'satin'), door: 'teak' },
      { wall: p('f4d6b8', 'eggshell'), accent: p('7b3f35', 'eggshell') },
    ],
  },
  {
    id: 'white-blue', name: 'White and Blue', about: 'Bright white with blue frames, cool in the sun', tiers: LOW,
    facade: facade(p('fafaf6', 'eggshell'), p('3f6f94', 'eggshell'), p('8f9aa0', 'eggshell'), p('ffffff', 'satin'), p('2f5f86', 'satin'), p('2f5f86', 'satin')), roof: FLAT(0.75),
    windows: { usual: 'casement', big: 'casement-3', small: 'louvre-window', garden: 'french', door: 'main' }, railing: { style: 'metal', material: 'white-metal' }, column: { shape: 'rect', material: p('fafaf6', 'eggshell') },
    outside: { paving: 'paver-grey', drive: 'paver-grey', deck: 'tile-ivory', boundary: p('fafaf6', 'eggshell'), gate: 'bars', fence: 'solid' }, features: ['band', 'shutters'], garden: 'simple',
    volumes: ['none', 'none', 'box'],
    schemes: [
      { accent: p('3d7257', 'eggshell'), frame: p('2f6048', 'satin'), door: p('2f6048', 'satin') },
      { accent: p('d9a441', 'eggshell'), frame: p('4a4a48', 'satin'), door: 'teak' },
      { wall: p('eaf2f5', 'eggshell'), accent: p('2b4a66', 'eggshell'), frame: p('ffffff', 'satin'), door: p('2b4a66', 'satin') },
      { accent: p('a8503f', 'eggshell'), frame: p('8c4032', 'satin'), door: p('8c4032', 'satin') },
    ],
  },
  {
    id: 'red-tile', name: 'Red Tile Bungalow', about: 'Hipped clay-tile roof over a shady verandah', tiers: ALL,
    facade: facade(p('f7f0e0', 'eggshell'), 'brick-red', 'stone-rubble', p('fffaf0', 'satin'), 'teak', 'teak'), roof: PITCHED(['hip', 'gable'], [24, 32], 'tile-clay', 'teak', 'teak', [0.6, 0.9]),
    windows: { usual: 'casement-3', big: 'casement-3', small: 'awning', garden: 'french', door: 'main-double' }, railing: { style: 'wood', material: 'teak' }, column: { shape: 'round', material: 'teak' },
    outside: { paving: 'paver-red', drive: 'gravel-golden', deck: 'tile-terracotta', boundary: 'laterite', gate: 'classic', fence: 'solid' }, features: ['columns', 'shutters'], garden: 'lush',
    volumes: ['none', 'none', 'base'],
    schemes: [
      { wall: p('f3e3c3', 'eggshell'), accent: 'laterite' },
      { wall: p('ead9c4', 'eggshell'), accent: 'brick-dark', frame: 'mahogany', door: 'mahogany' },
      { wall: p('dfe6d4', 'eggshell'), accent: 'stone-rubble' },
      { wall: p('fbfaf5', 'eggshell'), accent: 'brick-red', frame: p('2f5648', 'satin'), door: p('2f5648', 'satin') },
    ],
  },
  {
    id: 'honest-brick', name: 'Honest Brick', about: 'Exposed brick, concrete lintels, slim steel', tiers: ALL,
    facade: facade('brick-red', 'concrete', 'concrete-dark', 'concrete', 'black-metal', 'oak'), roof: FLAT(0.9, 'brick-red'),
    windows: { usual: 'steel-grid', big: 'steel-grid', small: 'clerestory', garden: 'glass-steel', door: 'main-sidelight' }, railing: { style: 'metal', material: 'black-metal' }, column: { shape: 'rect', material: 'concrete' },
    outside: { paving: 'paver-red', drive: 'concrete', deck: 'kota', boundary: 'brick-red', gate: 'slats', fence: 'solid' }, features: ['jali', 'canopy', 'planters'], garden: 'lush',
    volumes: ['box', 'upper', 'none'], thin: true,
    schemes: [
      { wall: 'brick-buff', door: 'teak' },
      { wall: 'brick-white', accent: 'concrete-dark', door: 'teak' },
      { wall: 'brick-dark', accent: 'cladding-cedar' },
      { wall: 'brick-red', accent: p('f2ede2', 'eggshell'), trim: p('f2ede2', 'satin') },
    ],
  },
  {
    id: 'laterite', name: 'Laterite Coast', about: 'Rust-red stone, dark tiles and deep eaves', tiers: ALL,
    facade: facade('laterite', p('f6efe0', 'eggshell'), 'stone-basalt', p('f6efe0', 'satin'), 'teak', 'teak'), roof: PITCHED(['hip', 'gable'], [26, 36], 'tile-clay-dark', 'teak', 'mahogany', [0.7, 1]),
    windows: { usual: 'casement-3', big: 'casement-3', small: 'louvre-window', garden: 'french', door: 'main-double' }, railing: { style: 'wood', material: 'teak' }, column: { shape: 'round', material: 'mahogany' },
    outside: { paving: 'cobble', drive: 'laterite', deck: 'tile-terracotta', boundary: 'laterite', gate: 'classic', fence: 'solid' }, features: ['columns', 'jali'], garden: 'tropical',
    volumes: ['none', 'upper'],
    schemes: [
      { accent: p('ecd6b0', 'eggshell'), trim: p('ecd6b0', 'satin') },
      { wall: 'stone-rubble', accent: p('f6efe0', 'eggshell') },
      { wall: p('f6efe0', 'eggshell'), accent: 'laterite' },
    ],
  },
  {
    id: 'village', name: 'Village Home', about: 'Mud-coloured plaster, low walls, a tulsi court', tiers: ['modest'],
    facade: facade(p('dcb58a'), p('8f4d2f'), 'stone-rubble', p('f7ecd8'), p('5e4632', 'satin'), 'mango-wood'), roof: PITCHED(['gable', 'shed'], [18, 26], 'tile-clay', 'bamboo', 'mango-wood', [0.5, 0.7]),
    windows: { usual: 'casement', big: 'casement-3', small: 'awning', garden: 'double', door: 'double' }, railing: { style: 'wood', material: 'mango-wood' }, column: { shape: 'round', material: 'mango-wood' },
    outside: { paving: 'soil', drive: 'gravel', deck: 'kota', boundary: p('dcb58a'), gate: 'bars', fence: 'solid' }, features: ['band', 'columns'], garden: 'simple',
    volumes: ['none'],
    schemes: [
      { wall: p('c98f63'), accent: p('f7ecd8'), trim: p('f7ecd8') },
      { wall: p('efe2cc'), accent: p('4f6d8a') },
      { wall: p('b4b48c'), accent: p('6b4a34') },
      { wall: p('f4efe4'), accent: p('a8472f') },
    ],
  },
  {
    id: 'pastel-row', name: 'Pastel Townhouse', about: 'Soft coral and mint with white mouldings', tiers: LOW,
    facade: facade(p('f0b9a0', 'eggshell'), p('9cc3b2', 'eggshell'), p('7d6a60', 'eggshell'), p('fffaf2', 'satin'), p('fffaf2', 'satin'), p('3c6e63', 'satin')), roof: FLAT(0.9),
    windows: { usual: 'georgian', big: 'casement-3', small: 'awning', garden: 'french', door: 'main' }, railing: { style: 'metal', material: 'white-metal' }, column: { shape: 'round', material: p('fffaf2', 'satin') },
    outside: { paving: 'checker-warm', drive: 'paver-sand', deck: 'tile-ivory', boundary: p('f0b9a0', 'eggshell'), gate: 'classic', fence: 'metal' }, features: ['cornice', 'shutters', 'band'], garden: 'simple',
    volumes: ['none'],
    schemes: [
      { wall: p('a9cbb9', 'eggshell'), accent: p('f0b9a0', 'eggshell'), door: p('b5503c', 'satin') },
      { wall: p('f2d98a', 'eggshell'), accent: p('7aa4a8', 'eggshell'), door: p('2f5f86', 'satin') },
      { wall: p('b7c3dc', 'eggshell'), accent: p('f4e3c4', 'eggshell'), door: p('7d3b47', 'satin') },
      { wall: p('e7b7bf', 'eggshell'), accent: p('f7efe2', 'eggshell'), door: p('3c4e63', 'satin') },
    ],
  },
  {
    id: 'grey-minimal', name: 'Grey Minimal', about: 'Cool greys, a timber-look panel, wide glass', tiers: ALL,
    facade: facade(p('e6e6e2', 'eggshell'), p('565c60', 'eggshell'), 'stone-basalt', p('f7f7f4', 'satin'), 'black-metal', 'walnut'), roof: FLAT(0.9, undefined, 'roof-membrane'),
    windows: { usual: 'sliding-window', big: 'picture', small: 'awning', garden: 'sliding', door: 'main' }, railing: { style: 'glass', material: 'steel' }, column: { shape: 'rect', material: p('565c60', 'eggshell') },
    outside: { paving: 'paver-grey', drive: 'paver-grey', deck: 'deck-grey', boundary: p('e6e6e2', 'eggshell'), gate: 'slats', fence: 'solid' }, features: ['frame', 'slats'], garden: 'simple',
    volumes: ['box', 'upper', 'base', 'none'], thin: true,
    schemes: [
      { wall: p('d3d5d2', 'eggshell'), accent: 'cladding-cedar', door: 'oak' },
      { wall: p('f2f2ee', 'eggshell'), accent: p('2f4550', 'eggshell'), door: 'oak' },
      { wall: p('979c9b', 'eggshell'), accent: p('f2f2ee', 'eggshell'), door: 'oak' },
      { wall: p('ece6db', 'eggshell'), accent: p('7b4b36', 'eggshell'), door: 'teak' },
    ],
  },
  {
    id: 'timber-white', name: 'White and Timber', about: 'Crisp white volumes warmed by cedar', tiers: HIGH,
    facade: facade(p('f8f7f3', 'eggshell'), 'cladding-cedar', 'concrete-dark', p('ffffff', 'satin'), 'black-metal', 'oak'), roof: FLAT(0.6, undefined, 'roof-membrane'),
    windows: { usual: 'picture', big: 'full-height', small: 'clerestory', garden: 'sliding', door: 'pivot' }, railing: { style: 'glass', material: 'steel' }, column: { shape: 'rect', material: 'cladding-cedar' },
    outside: { paving: 'paver-grey', drive: 'concrete', deck: 'deck-teak', boundary: p('f8f7f3', 'eggshell'), gate: 'slats', fence: 'solid' }, features: ['frame', 'slats', 'lightlines'], garden: 'lush',
    volumes: ['box', 'box', 'upper', 'base'], thin: true,
    schemes: [
      { accent: 'cladding-black' },
      { accent: 'cladding-grey', door: 'walnut' },
      { wall: p('ece9e2', 'eggshell'), accent: 'fluted-walnut', door: 'walnut' },
      { wall: 'concrete', accent: 'cladding-cedar' },
    ],
  },
  {
    id: 'stone-glass', name: 'Stone and Glass', about: 'Ledge stone walls against tall glazing', tiers: HIGH,
    facade: facade(p('efebe2', 'eggshell'), 'ledge-grey', 'stone-basalt', p('faf8f2', 'satin'), 'gunmetal', 'walnut'), roof: FLAT(0.6, undefined, 'gravel'),
    windows: { usual: 'picture', big: 'full-height', small: 'slit', garden: 'sliding-wide', door: 'pivot' }, railing: { style: 'glass', material: 'steel' }, column: { shape: 'rect', material: 'ledge-grey' },
    outside: { paving: 'granite-grey', drive: 'paver-grey', deck: 'deck-teak', boundary: 'ledge-grey', gate: 'slats', fence: 'solid' }, features: ['stone', 'canopy', 'lightlines'], garden: 'formal',
    volumes: ['box', 'base', 'base'], thin: true,
    schemes: [
      { wall: p('f3ecdf', 'eggshell'), accent: 'ledge-sand', door: 'oak' },
      { wall: p('f5f4f0', 'eggshell'), accent: 'ledge-black', frame: 'black-metal' },
      { wall: p('e9e2d4', 'eggshell'), accent: 'stone-rubble', door: 'teak' },
      { wall: 'travertine', accent: 'ledge-grey', frame: 'bronze' },
    ],
  },
  {
    id: 'nordic-black', name: 'Nordic Black', about: 'Charred timber gable with crisp openings', tiers: HIGH,
    facade: facade('cladding-black', 'cladding-cedar', 'concrete-dark', 'black-metal', 'black-metal', 'oak'), roof: PITCHED(['gable'], [35, 45], 'seam-charcoal', 'cladding-cedar', 'black-metal', [0.05, 0.3]),
    windows: { usual: 'picture', big: 'full-height', small: 'awning', garden: 'sliding', door: 'glass-steel' }, railing: { style: 'cable', material: 'black-metal' }, column: { shape: 'rect', material: 'black-metal' },
    outside: { paving: 'gravel', drive: 'gravel', deck: 'deck-grey', boundary: 'cladding-black', gate: 'slats', fence: 'wood' }, features: ['slats'], garden: 'dry',
    volumes: ['none', 'box', 'base'],
    schemes: [
      { wall: 'cladding-grey' },
      { wall: 'cladding-black', accent: 'cladding-white', door: p('d9a441', 'satin') },
      { wall: 'cladding-cedar', accent: 'cladding-black' },
      { wall: 'cladding-white', accent: 'cladding-black', trim: 'black-metal' },
    ],
  },
  {
    id: 'white-farmhouse', name: 'Modern Farmhouse', about: 'White boards, black windows, a metal porch roof', tiers: HIGH,
    facade: facade('cladding-white', p('3f4748', 'eggshell'), 'stone-rubble', p('fbfbf8', 'satin'), 'black-metal', 'oak-smoked'), roof: PITCHED(['gable'], [32, 40], 'shingle-charcoal', p('fbfbf8', 'satin'), p('fbfbf8', 'satin'), [0.3, 0.5]),
    windows: { usual: 'georgian', big: 'steel-grid', small: 'awning', garden: 'french', door: 'main-sidelight' }, railing: { style: 'wood', material: 'white-metal' }, column: { shape: 'rect', material: p('fbfbf8', 'satin') },
    outside: { paving: 'stone-crazy', drive: 'gravel', deck: 'deck-grey', boundary: p('fbfbf8', 'satin'), gate: 'panel', fence: 'wood' }, features: ['columns', 'shutters'], garden: 'lush',
    volumes: ['none', 'none', 'box'],
    schemes: [
      { wall: 'cladding-grey', accent: p('2f3a3b', 'eggshell'), door: 'oak' },
      { accent: p('7a8f85', 'eggshell'), door: p('7a8f85', 'satin') },
      { wall: 'cladding-white', accent: 'brick-white', door: 'cherry' },
      { wall: p('66756f', 'eggshell'), accent: 'cladding-white', door: 'oak' },
    ],
  },
  {
    id: 'craftsman', name: 'Craftsman', about: 'Olive boards, tapered piers and wide gables', tiers: HIGH,
    facade: facade(p('7c8468', 'eggshell'), 'shingle-cedar', 'stone-rubble', p('f0e8d4', 'satin'), p('f0e8d4', 'satin'), 'cherry'), roof: PITCHED(['gable'], [22, 30], 'shingle-brown', p('f0e8d4', 'satin'), p('f0e8d4', 'satin'), [0.6, 0.9]),
    windows: { usual: 'georgian', big: 'casement-3', small: 'awning', garden: 'french', door: 'main-sidelight' }, railing: { style: 'wood', material: p('f0e8d4', 'satin') }, column: { shape: 'rect', material: p('f0e8d4', 'satin') },
    outside: { paving: 'stone-crazy', drive: 'concrete', deck: 'deck-teak', boundary: 'stone-rubble', gate: 'panel', fence: 'wood' }, features: ['columns', 'brickpiers'], garden: 'lush',
    volumes: ['none', 'base', 'none'],
    schemes: [
      { wall: p('5f7078', 'eggshell') },
      { wall: p('b59b73', 'eggshell'), door: 'mahogany' },
      { wall: p('8d5a4a', 'eggshell'), door: 'oak' },
      { wall: p('4d5a52', 'eggshell') },
    ],
  },
  {
    id: 'mediterranean', name: 'Mediterranean Villa', about: 'Lime-washed walls, arches and barrel tiles', tiers: HIGH,
    facade: facade('stucco-white', 'stucco-sand', 'stone-rubble', p('f7ecd6', 'satin'), 'oak', 'oak'), roof: PITCHED(['hip', 'gable'], [18, 24], 'tile-clay', 'oak', 'oak', [0.4, 0.6]),
    windows: { usual: 'arched', big: 'french', small: 'round', garden: 'french', door: 'main-double' }, railing: { style: 'metal', material: 'iron' }, column: { shape: 'round', material: 'sandstone' },
    outside: { paving: 'stone-crazy', drive: 'paver-sand', deck: 'tile-terracotta', boundary: 'stucco-white', gate: 'classic', fence: 'solid' }, features: ['arches', 'pergola', 'shutters'], garden: 'dry',
    volumes: ['none', 'none', 'base'],
    schemes: [
      { wall: 'stucco-sand', accent: 'stucco-terracotta' },
      { wall: p('f3dcc0', 'matt'), accent: 'stucco-white' },
      { wall: p('e9c9a0', 'matt'), accent: 'stone-rubble', frame: p('4f6a72', 'satin'), door: p('4f6a72', 'satin') },
      { wall: 'stucco-white', accent: 'stone-rubble', frame: p('52683f', 'satin'), door: 'oak' },
    ],
  },
  {
    id: 'santorini', name: 'Island White', about: 'Rounded white forms, deep shade and blue doors', tiers: HIGH,
    facade: facade('stucco-white', p('1f5f99', 'satin'), 'stucco-white', p('ffffff', 'satin'), p('1f5f99', 'satin'), p('1f5f99', 'satin')), roof: { styles: ['flat', 'barrel'], pitch: [0, 0], material: 'stucco-white', soffit: 'stucco-white', fascia: 'stucco-white', overhang: [0, 0.1], parapet: 0.7, parapetMaterial: 'stucco-white' },
    windows: { usual: 'arched', big: 'french', small: 'round', garden: 'french', door: 'main' }, railing: { style: 'solid', material: 'stucco-white' }, column: { shape: 'round', material: 'stucco-white' },
    outside: { paving: 'stone-crazy', drive: 'pebble-white', deck: 'pebble-white', boundary: 'stucco-white', gate: 'panel', fence: 'solid' }, features: ['arches', 'pergola', 'planters'], garden: 'dry',
    volumes: ['none'],
    schemes: [
      { accent: p('3f7f73', 'satin'), frame: p('3f7f73', 'satin'), door: p('3f7f73', 'satin') },
      { accent: 'teak', frame: 'teak', door: 'teak' },
      { wall: 'stucco-sand', accent: 'driftwood', frame: 'driftwood', door: 'driftwood' },
    ],
  },
  {
    id: 'haveli', name: 'Jaipur Haveli', about: 'Pink sandstone, jali screens and cornices', tiers: HIGH,
    facade: facade(p('d98e73', 'matt'), 'sandstone-red', 'sandstone-red', p('f6e4cd', 'matt'), 'sheesham', 'sheesham'), roof: FLAT(1.05, 'sandstone-red'),
    windows: { usual: 'arched', big: 'arched', small: 'awning', garden: 'french', door: 'main-double' }, railing: { style: 'baluster', material: 'sandstone' }, column: { shape: 'round', material: 'sandstone' },
    outside: { paving: 'sandstone', drive: 'paver-red', deck: 'sandstone', boundary: 'sandstone-red', gate: 'classic', fence: 'solid' }, features: ['jali', 'arches', 'cornice', 'columns'], garden: 'formal',
    volumes: ['none'],
    schemes: [
      { wall: p('e3b86c', 'matt'), accent: 'sandstone' },
      { wall: p('f0dfc4', 'matt') },
      { wall: p('c9785a', 'matt'), trim: p('fbeedb', 'matt') },
      { wall: 'sandstone', accent: 'sandstone-red' },
    ],
  },
  {
    id: 'jaisalmer', name: 'Golden Sandstone', about: 'Honeyed Jaisalmer stone with carved screens', tiers: HIGH,
    facade: facade('jaisalmer', 'sandstone', 'sandstone-red', 'sandstone', 'bronze', 'teak'), roof: FLAT(0.9, 'jaisalmer', 'sandstone'),
    windows: { usual: 'casement-3', big: 'full-height', small: 'slit', garden: 'sliding', door: 'main-double' }, railing: { style: 'baluster', material: 'sandstone' }, column: { shape: 'rect', material: 'jaisalmer' },
    outside: { paving: 'jaisalmer', drive: 'paver-sand', deck: 'sandstone', boundary: 'jaisalmer', gate: 'panel', fence: 'solid' }, features: ['jali', 'cornice', 'fins'], garden: 'dry',
    volumes: ['none', 'box'], thin: true,
    schemes: [
      { wall: 'sandstone', accent: 'jaisalmer' },
      { accent: 'stucco-sand', trim: 'stucco-sand' },
      { wall: 'stucco-sand', accent: 'jaisalmer', trim: 'jaisalmer' },
    ],
  },
  {
    id: 'colonial', name: 'Colonial', about: 'Symmetry, shutters and a white-columned porch', tiers: HIGH,
    facade: facade(p('f3ead2', 'eggshell'), p('fdfaf2', 'satin'), 'stone-rubble', p('fdfaf2', 'satin'), p('fdfaf2', 'satin'), 'mahogany'), roof: PITCHED(['hip'], [28, 36], 'slate-roof', p('fdfaf2', 'satin'), p('fdfaf2', 'satin'), [0.4, 0.6]),
    windows: { usual: 'georgian', big: 'georgian', small: 'awning', garden: 'french', door: 'main-double' }, railing: { style: 'baluster', material: p('fdfaf2', 'satin') }, column: { shape: 'round', material: p('fdfaf2', 'satin') },
    outside: { paving: 'brick-red', drive: 'gravel-golden', deck: 'marble-botticino', boundary: 'brick-red', gate: 'classic', fence: 'metal' }, features: ['columns', 'shutters', 'cornice'], garden: 'formal',
    volumes: ['none'],
    schemes: [
      { wall: p('e7c98f', 'eggshell') },
      { wall: p('cfdcd2', 'eggshell'), door: p('2f4a3c', 'satin') },
      { wall: p('dba896', 'eggshell') },
      { wall: p('fbfaf5', 'eggshell'), door: p('2f4a3c', 'satin') },
    ],
  },
  {
    id: 'georgian', name: 'Georgian Brick', about: 'Red brick, white sashes and a stone doorcase', tiers: TOP,
    facade: facade('brick-red', 'marble-botticino', 'sandstone', p('fbf8ef', 'satin'), p('fbf8ef', 'satin'), p('1f2f2a', 'gloss')), roof: PITCHED(['hip'], [32, 40], 'slate-roof', p('fbf8ef', 'satin'), p('fbf8ef', 'satin'), [0.3, 0.45]),
    windows: { usual: 'georgian', big: 'georgian', small: 'awning', garden: 'french', door: 'main-double' }, railing: { style: 'baluster', material: 'sandstone' }, column: { shape: 'round', material: p('fbf8ef', 'satin') },
    outside: { paving: 'sandstone', drive: 'gravel-golden', deck: 'sandstone', boundary: 'brick-red', gate: 'classic', fence: 'metal' }, features: ['cornice', 'columns'], garden: 'formal',
    volumes: ['none', 'none', 'base'],
    schemes: [
      { wall: 'brick-buff', door: p('2a3f5c', 'gloss') },
      { wall: 'stucco-white', accent: 'sandstone', door: p('1d1f22', 'gloss') },
      { wall: 'brick-dark', door: p('7a2b2b', 'gloss') },
    ],
  },
  {
    id: 'neoclassical', name: 'Classical Mansion', about: 'Limestone, tall columns and a balustraded roof', tiers: TOP,
    facade: facade('marble-botticino', 'travertine', 'sandstone', 'marble-botticino', p('fdfaf2', 'satin'), 'mahogany'), roof: FLAT(0.95, 'marble-botticino', 'roof-membrane'),
    windows: { usual: 'arched', big: 'french', small: 'awning', garden: 'french', door: 'main-double' }, railing: { style: 'baluster', material: 'marble-botticino' }, column: { shape: 'round', material: 'marble-botticino' },
    outside: { paving: 'marble-botticino', drive: 'gravel-golden', deck: 'travertine', boundary: 'marble-botticino', gate: 'classic', fence: 'metal' }, features: ['cornice', 'columns', 'arches', 'lightlines'], garden: 'formal',
    volumes: ['none', 'none', 'base'],
    schemes: [
      { wall: 'travertine', accent: 'marble-botticino' },
      { wall: p('f6f2e8', 'eggshell'), accent: 'sandstone', trim: p('ffffff', 'satin') },
      { wall: 'sandstone', accent: 'travertine', trim: 'marble-botticino' },
    ],
  },
  {
    id: 'concrete', name: 'Board-marked Concrete', about: 'Bold cantilevers in raw concrete and glass', tiers: HIGH,
    facade: facade('board-concrete', 'cladding-cedar', 'concrete-dark', 'concrete', 'black-metal', 'walnut'), roof: FLAT(0.5, 'board-concrete', 'gravel'),
    windows: { usual: 'picture', big: 'full-height', small: 'slit', garden: 'sliding-wide', door: 'pivot' }, railing: { style: 'glass', material: 'steel' }, column: { shape: 'rect', material: 'concrete' },
    outside: { paving: 'concrete', drive: 'concrete', deck: 'deck-teak', boundary: 'board-concrete', gate: 'slats', fence: 'solid' }, features: ['frame', 'slats', 'lightlines', 'planters'], garden: 'lush',
    volumes: ['box', 'box', 'upper', 'none'], thin: true,
    schemes: [
      { wall: 'concrete', accent: 'corten', door: 'corten' },
      { accent: 'ledge-black' },
      { wall: 'microcement', door: 'oak' },
      { wall: 'concrete', accent: 'fluted-walnut' },
    ],
  },
  {
    id: 'corten', name: 'Corten and Glass', about: 'Weathered steel against pale render', tiers: TOP,
    facade: facade(p('ece7dd', 'eggshell'), 'corten', 'concrete-dark', 'gunmetal', 'gunmetal', 'corten'), roof: FLAT(0.5, undefined, 'gravel'),
    windows: { usual: 'picture', big: 'full-height', small: 'slit', garden: 'sliding-wide', door: 'pivot' }, railing: { style: 'cable', material: 'gunmetal' }, column: { shape: 'rect', material: 'corten' },
    outside: { paving: 'granite-grey', drive: 'gravel', deck: 'deck-teak', boundary: 'corten', gate: 'panel', fence: 'solid' }, features: ['frame', 'fins', 'lightlines'], garden: 'dry',
    volumes: ['box', 'upper', 'none'], thin: true,
    schemes: [
      { wall: 'concrete' },
      { wall: p('fbfaf6', 'eggshell') },
      { wall: 'board-concrete' },
    ],
  },
  {
    id: 'travertine', name: 'Travertine Modern', about: 'Long travertine planes, bronze and still water', tiers: TOP,
    facade: facade('travertine', 'fluted-walnut', 'travertine-silver', 'bronze', 'bronze', 'walnut', 'glass-bronze'), roof: FLAT(0.45, 'travertine', 'gravel'),
    windows: { usual: 'picture', big: 'full-height', small: 'slit', garden: 'sliding-wide', door: 'pivot' }, railing: { style: 'glass', material: 'bronze' }, column: { shape: 'rect', material: 'travertine' },
    outside: { paving: 'travertine', drive: 'paver-sand', deck: 'travertine', boundary: 'travertine', gate: 'slats', fence: 'solid' }, features: ['frame', 'canopy', 'slats', 'lightlines'], garden: 'formal',
    volumes: ['box', 'base', 'none'], thin: true,
    schemes: [
      { wall: 'travertine-silver', accent: 'fluted-charcoal', frame: 'gunmetal', trim: 'gunmetal', glass: 'glass-grey' },
      { wall: 'marble-botticino', accent: 'fluted-oak', door: 'oak' },
      { accent: 'ledge-sand', glass: 'glass' },
    ],
  },
  {
    id: 'tropical-resort', name: 'Tropical Resort', about: 'Deep roofs, dark stone and timber screens', tiers: TOP,
    facade: facade(p('f3ede0', 'eggshell'), 'cladding-cedar', 'stone-basalt', 'teak', 'teak', 'teak'), roof: PITCHED(['hip', 'pyramid'], [28, 36], 'shingle-cedar', 'teak', 'teak', [0.9, 1.3]),
    windows: { usual: 'casement-3', big: 'full-height', small: 'louvre-window', garden: 'bifold', door: 'main-double' }, railing: { style: 'wood', material: 'teak' }, column: { shape: 'round', material: 'teak' },
    outside: { paving: 'stone-basalt', drive: 'cobble', deck: 'deck-teak', boundary: 'stone-basalt', gate: 'slats', fence: 'solid' }, features: ['slats', 'columns', 'stone', 'pergola'], garden: 'tropical',
    volumes: ['box', 'base', 'none'],
    schemes: [
      { wall: 'stone-basalt', plinth: 'stone-rubble' },
      { wall: p('e8dcc4', 'eggshell'), accent: 'fluted-oak' },
      { wall: 'laterite', accent: 'cladding-cedar' },
    ],
  },
  {
    id: 'prairie', name: 'Prairie', about: 'Long low roofs, brick bands and ribbon windows', tiers: TOP,
    facade: facade('brick-buff', p('8a5a3c', 'eggshell'), 'stone-rubble', p('5b4232', 'satin'), 'walnut', 'walnut'), roof: PITCHED(['hip'], [14, 20], 'shingle-brown', 'cladding-cedar', 'walnut', [1, 1.5]),
    windows: { usual: 'casement-3', big: 'picture', small: 'clerestory', garden: 'sliding', door: 'main-sidelight' }, railing: { style: 'solid', material: 'brick-buff' }, column: { shape: 'rect', material: 'brick-buff' },
    outside: { paving: 'paver-sand', drive: 'concrete', deck: 'paver-sand', boundary: 'brick-buff', gate: 'panel', fence: 'solid' }, features: ['brickpiers', 'planters', 'band'], garden: 'lush',
    volumes: ['none', 'upper', 'none'],
    schemes: [
      { wall: 'brick-red', accent: p('f0e3c8', 'eggshell') },
      { wall: 'ledge-sand', accent: p('5b4232', 'eggshell') },
      { wall: 'brick-dark', accent: p('c9a66b', 'eggshell') },
    ],
  },
  {
    id: 'zinc', name: 'Zinc and Larch', about: 'Folded zinc roofs over pale timber', tiers: TOP,
    facade: facade('cladding-cedar', 'seam-zinc', 'concrete', 'gunmetal', 'gunmetal', 'oak'), roof: PITCHED(['shed', 'gable', 'butterfly'], [12, 28], 'seam-zinc', 'cladding-cedar', 'gunmetal', [0.2, 0.7]),
    windows: { usual: 'picture', big: 'full-height', small: 'clerestory', garden: 'sliding-wide', door: 'pivot' }, railing: { style: 'cable', material: 'gunmetal' }, column: { shape: 'rect', material: 'gunmetal' },
    outside: { paving: 'gravel', drive: 'concrete', deck: 'deck-grey', boundary: 'cladding-cedar', gate: 'slats', fence: 'wood' }, features: ['slats', 'fins'], garden: 'lush',
    volumes: ['upper', 'upper', 'box'],
    schemes: [
      { wall: 'cladding-grey' },
      { wall: 'cladding-black', accent: 'seam-copper' },
      { wall: 'cladding-white', accent: 'seam-charcoal' },
    ],
  },
  {
    id: 'desert-modern', name: 'Desert Modern', about: 'Clay-coloured walls and long shaded edges', tiers: HIGH,
    facade: facade('stucco-sand', 'stucco-terracotta', 'ledge-sand', 'sandstone', 'bronze', 'mango-wood'), roof: FLAT(0.6, 'stucco-sand', 'roof-membrane'),
    windows: { usual: 'picture', big: 'full-height', small: 'slit', garden: 'sliding', door: 'pivot' }, railing: { style: 'metal', material: 'bronze' }, column: { shape: 'rect', material: 'stucco-sand' },
    outside: { paving: 'sandstone', drive: 'gravel-golden', deck: 'sandstone', boundary: 'stucco-terracotta', gate: 'panel', fence: 'solid' }, features: ['pergola', 'stone', 'fins'], garden: 'dry',
    volumes: ['box', 'base', 'none'], thin: true,
    schemes: [
      { wall: 'stucco-terracotta', accent: 'stucco-sand', door: 'teak' },
      { wall: 'stucco-white', accent: 'stucco-terracotta', door: 'oak' },
      { wall: 'limewash-clay', accent: 'corten', door: 'corten' },
    ],
  },
  {
    id: 'green-terraces', name: 'Hanging Gardens', about: 'Stepped terraces wrapped in planting', tiers: TOP,
    facade: facade(p('f5f3ec', 'eggshell'), 'cladding-cedar', 'stone-basalt', 'concrete', 'gunmetal', 'teak'), roof: FLAT(0.6, undefined, 'green-roof'),
    windows: { usual: 'picture', big: 'full-height', small: 'awning', garden: 'bifold', door: 'pivot' }, railing: { style: 'glass', material: 'steel' }, column: { shape: 'round', material: 'concrete' },
    outside: { paving: 'granite-grey', drive: 'paver-grey', deck: 'deck-teak', boundary: p('f5f3ec', 'eggshell'), gate: 'slats', fence: 'solid' }, features: ['planters', 'greenwall', 'slats', 'pergola'], garden: 'tropical',
    volumes: ['box', 'base', 'none'], thin: true,
    schemes: [
      { wall: 'concrete', door: 'oak' },
      { accent: 'stone-basalt' },
      { wall: p('e9e4d8', 'eggshell'), accent: 'cladding-black', door: 'oak' },
    ],
  },
  {
    id: 'monochrome', name: 'Black and White', about: 'Sharp contrast, folded frames and light lines', tiers: HIGH,
    facade: facade(p('fbfbf9', 'eggshell'), p('222426', 'eggshell'), 'granite-black', p('222426', 'satin'), 'black-metal', p('222426', 'gloss')), roof: FLAT(0.75, undefined, 'gravel'),
    windows: { usual: 'picture', big: 'full-height', small: 'slit', garden: 'sliding', door: 'pivot' }, railing: { style: 'glass', material: 'black-metal' }, column: { shape: 'rect', material: p('222426', 'eggshell') },
    outside: { paving: 'granite-black', drive: 'paver-grey', deck: 'deck-grey', boundary: p('fbfbf9', 'eggshell'), gate: 'slats', fence: 'solid' }, features: ['frame', 'fins', 'lightlines'], garden: 'formal',
    volumes: ['box', 'box', 'upper', 'base'], thin: true,
    schemes: [
      { wall: p('2f3133', 'eggshell'), accent: p('fbfbf9', 'eggshell'), door: 'oak' },
      { accent: 'cladding-black', door: 'oak' },
      { wall: p('d7d8d6', 'eggshell') },
      { accent: 'granite-black', door: 'walnut' },
    ],
  },
  {
    id: 'warm-stucco', name: 'Terracotta Modern', about: 'Warm render, timber fins and copper light', tiers: HIGH,
    facade: facade(p('efe2cf', 'eggshell'), p('a95c3f', 'eggshell'), 'ledge-sand', p('f9f1e3', 'satin'), 'bronze', 'teak'), roof: FLAT(0.75),
    windows: { usual: 'casement-3', big: 'full-height', small: 'awning', garden: 'sliding', door: 'main-sidelight' }, railing: { style: 'metal', material: 'bronze' }, column: { shape: 'rect', material: p('a95c3f', 'eggshell') },
    outside: { paving: 'paver-sand', drive: 'paver-red', deck: 'tile-terracotta', boundary: p('efe2cf', 'eggshell'), gate: 'slats', fence: 'solid' }, features: ['frame', 'fins', 'jali', 'canopy'], garden: 'lush',
    volumes: ['box', 'upper', 'none'], thin: true,
    schemes: [
      { wall: p('f3e2c8', 'eggshell'), accent: p('6d7b5a', 'eggshell') },
      { wall: p('d9b38c', 'eggshell'), accent: p('7a3f2b', 'eggshell') },
      { wall: p('f6efe4', 'eggshell'), accent: 'cladding-cedar' },
      { wall: p('f6e9da', 'eggshell'), accent: p('b98a3c', 'eggshell') },
    ],
  },
];

/** The style in another of its colour schemes. 0 is the usual one. */
export function facadeVariant(s: FacadeStyle, n: number): FacadeStyle {
  const scheme = n > 0 ? s.schemes?.[n - 1] : undefined;
  if (!scheme) return s;
  const next: Facade = { ...s.facade, ...scheme };
  // Parts that share a colour with the walls or the trim change along with them.
  const swap = <T extends R | undefined>(ref: T): T => {
    for (const k of ['wall', 'accent', 'trim', 'frame', 'door'] as const) if (ref && ref === s.facade[k]) return next[k] as T;
    return ref;
  };
  return {
    ...s, facade: next, railing: { ...s.railing, material: swap(s.railing.material) }, column: { ...s.column, material: swap(s.column.material) },
    roof: { ...s.roof, soffit: swap(s.roof.soffit), fascia: swap(s.roof.fascia), parapetMaterial: swap(s.roof.parapetMaterial) },
    outside: { ...s.outside, boundary: swap(s.outside.boundary) },
  };
}

const FACADES = new Map(FACADE_STYLES.map((s) => [s.id, s]));
export const facadeStyle = (id: string | undefined): FacadeStyle | undefined => (id ? FACADES.get(id) : undefined);
