import type { Material, MaterialCategory, MaterialRef, Project, TexturePattern } from '@/model/types';
import { oklab, shade } from './colour';

/** Sheen of a paint, from flat to mirror-like. */
export type PaintFinish = 'matt' | 'eggshell' | 'satin' | 'gloss';

const PAINT: Record<PaintFinish, { roughness: number; clearcoat: number; label: string }> = {
  matt: { roughness: 0.92, clearcoat: 0, label: 'Matt' },
  eggshell: { roughness: 0.62, clearcoat: 0, label: 'Eggshell' },
  satin: { roughness: 0.36, clearcoat: 0.15, label: 'Satin' },
  gloss: { roughness: 0.14, clearcoat: 0.7, label: 'High gloss' },
};
export const PAINT_FINISHES = Object.keys(PAINT) as PaintFinish[];
export const paintFinishLabel = (f: PaintFinish): string => PAINT[f].label;

export const paint = (hex: string, finish: PaintFinish = 'matt'): MaterialRef => `paint:${hex.toLowerCase()}:${finish}`;

type Row = [
  id: string,
  name: string,
  category: MaterialCategory,
  pattern: TexturePattern,
  scale: number,
  roughness: number,
  color: string,
  color2?: string,
  color3?: string,
  extra?: Partial<Material>,
];

const v = (variation: number, extra: Partial<Material> = {}): Partial<Material> => ({ variation, ...extra });

/* eslint-disable max-len */
const ROWS: Row[] = [
  // Timber for furniture, joinery and doors.
  ['oak', 'Natural oak', 'wood', 'wood', 1.2, 0.5, '#c39d6e', '#93693f', , v(0.4, { cost: 2600, carbon: 9 })],
  ['oak-light', 'Pale oak', 'wood', 'wood', 1.2, 0.55, '#d9bf98', '#b3936a', , v(0.35, { cost: 2700, carbon: 9 })],
  ['oak-smoked', 'Smoked oak', 'wood', 'wood', 1.2, 0.5, '#7b5c41', '#4c3625', , v(0.4, { cost: 3100, carbon: 10 })],
  ['walnut', 'Walnut', 'wood', 'wood', 1.2, 0.45, '#7a5236', '#432a1b', , v(0.5, { cost: 4200, carbon: 11 })],
  ['teak', 'Teak', 'wood', 'wood', 1.2, 0.48, '#a8733f', '#6d4422', , v(0.45, { cost: 3900, carbon: 12 })],
  ['sheesham', 'Sheesham', 'wood', 'wood', 1.2, 0.42, '#7a4e33', '#412a1c', , v(0.6, { cost: 2900, carbon: 10 })],
  ['mango-wood', 'Mango wood', 'wood', 'wood', 1.2, 0.55, '#b98d5b', '#7f5a35', , v(0.6, { cost: 2100, carbon: 8 })],
  ['maple', 'Maple', 'wood', 'wood', 1.2, 0.45, '#e2c9a2', '#c5a477', , v(0.3, { cost: 2800, carbon: 9 })],
  ['ash', 'Ash', 'wood', 'wood', 1.2, 0.52, '#d8c4a3', '#ad9672', , v(0.4, { cost: 2600, carbon: 9 })],
  ['birch-ply', 'Birch plywood', 'wood', 'wood', 1.2, 0.6, '#e0cba4', '#c4a97c', , v(0.25, { cost: 1500, carbon: 12 })],
  ['cherry', 'Cherry', 'wood', 'wood', 1.2, 0.42, '#a7603a', '#713a21', , v(0.35, { cost: 3500, carbon: 11 })],
  ['mahogany', 'Mahogany', 'wood', 'wood', 1.2, 0.36, '#6b3d2a', '#3f2218', , v(0.35, { cost: 4300, carbon: 13 })],
  ['wenge', 'Wenge', 'wood', 'wood', 1.0, 0.48, '#3a2b22', '#1d1510', , v(0.4, { cost: 3900, carbon: 12 })],
  ['ebony', 'Blackened ash', 'wood', 'wood', 1.0, 0.5, '#23211f', '#100f0e', , v(0.3, { cost: 3400, carbon: 11 })],
  ['pine', 'Pine', 'wood', 'wood', 1.2, 0.58, '#dcb67d', '#b7894d', , v(0.45, { cost: 1300, carbon: 7 })],
  ['driftwood', 'Driftwood', 'wood', 'wood', 1.2, 0.72, '#a79c8c', '#766b5d', , v(0.5, { cost: 2400, carbon: 8 })],
  ['bamboo', 'Bamboo', 'wood', 'wood', 0.8, 0.45, '#d3b272', '#b08c4c', , v(0.25, { cost: 1700, carbon: 5 })],
  ['whitewash-wood', 'Whitewashed wood', 'wood', 'wood', 1.2, 0.7, '#e3ddd2', '#c3baa9', , v(0.4, { cost: 2300, carbon: 8 })],

  // Timber floors.
  ['oak-plank', 'Oak boards', 'wood', 'planks', 1.85, 0.42, '#c6a176', '#966f48', , v(0.5, { cost: 2900, carbon: 10, tags: ['floor'] })],
  ['oak-pale-plank', 'Pale oak boards', 'wood', 'planks', 1.85, 0.48, '#dcc5a1', '#b99d76', , v(0.4, { cost: 3100, carbon: 10, tags: ['floor'] })],
  ['walnut-plank', 'Walnut boards', 'wood', 'planks', 1.85, 0.36, '#7d573c', '#4b301f', , v(0.6, { cost: 4600, carbon: 12, tags: ['floor'] })],
  ['teak-plank', 'Teak boards', 'wood', 'planks', 1.85, 0.38, '#aa7644', '#734a27', , v(0.5, { cost: 4200, carbon: 13, tags: ['floor'] })],
  ['smoked-plank', 'Smoked oak boards', 'wood', 'planks', 1.85, 0.44, '#75593f', '#463325', , v(0.5, { cost: 3500, carbon: 11, tags: ['floor'] })],
  ['grey-plank', 'Grey wash boards', 'wood', 'planks', 1.85, 0.5, '#a89f93', '#7d7368', , v(0.45, { cost: 2400, carbon: 10, tags: ['floor'] })],
  ['laminate-oak', 'Laminate, oak look', 'wood', 'planks', 1.85, 0.4, '#c9a57a', '#a07c54', , v(0.35, { cost: 950, carbon: 7, tags: ['floor'] })],
  ['oak-herringbone', 'Oak herringbone', 'wood', 'herringbone', 1.2, 0.4, '#c09a6c', '#8e673f', , v(0.5, { cost: 3900, carbon: 11, rotation: 45, tags: ['floor'] })],
  ['walnut-herringbone', 'Walnut herringbone', 'wood', 'herringbone', 1.2, 0.34, '#7b553a', '#492e1e', , v(0.55, { cost: 5400, carbon: 12, rotation: 45, tags: ['floor'] })],
  ['oak-chevron', 'Oak chevron', 'wood', 'chevron', 1.8, 0.4, '#c5a074', '#936c44', , v(0.45, { cost: 4300, carbon: 11, tags: ['floor'] })],
  ['walnut-chevron', 'Walnut chevron', 'wood', 'chevron', 1.8, 0.34, '#76503a', '#462c1d', , v(0.5, { cost: 5800, carbon: 12, tags: ['floor'] })],
  ['teak-parquet', 'Teak basket parquet', 'wood', 'parquet', 1.2, 0.38, '#a87342', '#6c4423', , v(0.5, { cost: 3600, carbon: 12, tags: ['floor'] })],
  ['deck-teak', 'Teak decking', 'wood', 'cladding', 1.4, 0.68, '#a27a50', '#6f4f30', , v(0.5, { cost: 3700, carbon: 12, tags: ['floor', 'outdoor'] })],
  ['deck-grey', 'Composite decking', 'wood', 'cladding', 1.4, 0.75, '#8b847b', '#68625a', , v(0.3, { cost: 2900, carbon: 16, tags: ['floor', 'outdoor'] })],

  // Stone.
  ['marble-carrara', 'Carrara marble', 'stone', 'marble', 2.4, 0.09, '#efeeec', '#9da0a6', '#b9b4aa', v(0.5, { cost: 3800, carbon: 32, tags: ['floor'] })],
  ['marble-statuario', 'Statuario marble', 'stone', 'marble', 3.0, 0.07, '#f5f3f0', '#84868c', '#a89468', v(0.75, { cost: 7800, carbon: 36, seed: 4, tags: ['floor'] })],
  ['marble-calacatta', 'Calacatta gold', 'stone', 'marble', 3.0, 0.07, '#f4f0e8', '#a99a82', '#c39a4c', v(0.8, { cost: 9200, carbon: 36, seed: 7, tags: ['floor'] })],
  ['marble-makrana', 'Makrana white marble', 'stone', 'marble', 2.4, 0.12, '#f2f0ec', '#cfcac1', '#bdb5a6', v(0.3, { cost: 3200, carbon: 26, seed: 2, tags: ['floor'] })],
  ['marble-nero', 'Nero marquina', 'stone', 'marble', 2.8, 0.07, '#1b1b1d', '#d9d5cd', '#a98a58', v(0.45, { cost: 6100, carbon: 35, seed: 3, tags: ['floor'] })],
  ['marble-emperador', 'Emperador brown', 'stone', 'marble', 2.4, 0.1, '#5b4132', '#c2a98b', '#d8c4a5', v(0.45, { cost: 5200, carbon: 34, seed: 5, tags: ['floor'] })],
  ['marble-verde', 'Udaipur green marble', 'stone', 'marble', 2.4, 0.1, '#1f3f33', '#8fae98', '#c7d2c2', v(0.6, { cost: 2900, carbon: 26, seed: 6, tags: ['floor'] })],
  ['marble-botticino', 'Botticino beige', 'stone', 'marble', 2.4, 0.12, '#e2d3ba', '#bda482', '#a98d68', v(0.35, { cost: 4200, carbon: 33, seed: 8, tags: ['floor'] })],
  ['onyx-honey', 'Honey onyx', 'stone', 'marble', 1.8, 0.06, '#e3b56d', '#a8652b', '#f7e6bf', v(0.9, { cost: 14500, carbon: 40, seed: 9, clearcoat: 0.4 })],
  ['travertine', 'Ivory travertine', 'stone', 'travertine', 1.6, 0.42, '#ddcdb1', '#bba685', , v(0.5, { cost: 3900, carbon: 28, tags: ['floor'] })],
  ['travertine-silver', 'Silver travertine', 'stone', 'travertine', 1.6, 0.42, '#bdb6ac', '#938b80', , v(0.5, { cost: 4300, carbon: 29, tags: ['floor'] })],
  ['granite-black', 'Black granite', 'stone', 'granite', 0.7, 0.1, '#232426', '#0f0f11', '#55585c', v(0.4, { cost: 2400, carbon: 24, tags: ['floor', 'counter'] })],
  ['granite-grey', 'Steel grey granite', 'stone', 'granite', 0.8, 0.16, '#8d8b88', '#474747', '#d3cfc8', v(0.5, { cost: 1800, carbon: 22, tags: ['floor', 'counter'] })],
  ['granite-tan', 'Tan brown granite', 'stone', 'granite', 0.9, 0.12, '#5b3a2c', '#1f1816', '#8f6650', v(0.6, { cost: 2100, carbon: 23, tags: ['counter'] })],
  ['granite-white', 'River white granite', 'stone', 'granite', 0.9, 0.14, '#dcd8d1', '#a9a49c', '#7a3f39', v(0.4, { cost: 2300, carbon: 24, tags: ['counter'] })],
  ['quartz-white', 'White quartz', 'stone', 'marble', 2.6, 0.12, '#f3f2ef', '#d7d4cf', '#c9c5be', v(0.2, { cost: 4900, carbon: 38, seed: 11, tags: ['counter'] })],
  ['quartz-grey', 'Grey quartz', 'stone', 'terrazzo', 0.5, 0.16, '#a9a7a3', '#8f8d89', '#c6c4c0', v(0.3, { cost: 4300, carbon: 38, tags: ['counter'] })],
  ['kota', 'Kota stone', 'stone', 'slate', 1.8, 0.34, '#7f8c80', '#65726a', '#8b8066', v(0.4, { cost: 750, carbon: 12, relief: 0.35, tags: ['floor', 'outdoor'] })],
  ['jaisalmer', 'Jaisalmer yellow stone', 'stone', 'travertine', 1.6, 0.38, '#d9ab58', '#b9863a', , v(0.35, { cost: 2100, carbon: 18, tags: ['floor'] })],
  ['sandstone', 'Dholpur sandstone', 'stone', 'travertine', 2.2, 0.8, '#d3bfa1', '#b99f7d', , v(0.4, { cost: 1500, carbon: 14, tags: ['outdoor'] })],
  ['sandstone-red', 'Agra red sandstone', 'stone', 'travertine', 2.2, 0.82, '#a85d44', '#854230', , v(0.4, { cost: 1500, carbon: 14, tags: ['outdoor'] })],
  ['slate', 'Black slate', 'stone', 'slate', 1.8, 0.55, '#4a5055', '#2f3437', '#66574a', v(0.6, { cost: 1900, carbon: 16, tags: ['floor', 'outdoor'] })],
  ['terrazzo-white', 'White terrazzo', 'stone', 'terrazzo', 1.0, 0.18, '#ebe7e0', '#b9a28a', '#5f6a6a', v(0.4, { cost: 2200, carbon: 26, tags: ['floor'] })],
  ['terrazzo-blush', 'Blush terrazzo', 'stone', 'terrazzo', 1.0, 0.2, '#ecdcd0', '#c57f5f', '#5a6967', v(0.4, { cost: 2400, carbon: 26, tags: ['floor'] })],
  ['terrazzo-dark', 'Charcoal terrazzo', 'stone', 'terrazzo', 1.0, 0.18, '#3c3e40', '#b7b2a8', '#8d6a50', v(0.4, { cost: 2400, carbon: 26, tags: ['floor'] })],

  // Tiles.
  ['tile-ivory', 'Ivory vitrified tile', 'tile', 'tile', 2.4, 0.12, '#e8e1d5', '#d5c9b6', '#cfc8bb', v(0.35, { cost: 850, carbon: 14, tags: ['floor'] })],
  ['tile-white', 'White vitrified tile', 'tile', 'tile', 2.4, 0.08, '#f1f0ed', '#dddbd6', '#d2d0cb', v(0.25, { cost: 900, carbon: 14, tags: ['floor'] })],
  ['tile-grey', 'Grey porcelain tile', 'tile', 'tile', 2.4, 0.38, '#b4b2ae', '#9a9894', '#8d8b87', v(0.4, { cost: 1100, carbon: 15, tags: ['floor'] })],
  ['tile-charcoal', 'Charcoal porcelain tile', 'tile', 'tile', 2.4, 0.4, '#4c4e51', '#3a3c3e', '#2f3133', v(0.4, { cost: 1200, carbon: 15, tags: ['floor'] })],
  ['tile-sand', 'Sand porcelain tile', 'tile', 'tile', 2.4, 0.42, '#d3c3a8', '#bca98b', '#a99a81', v(0.45, { cost: 1100, carbon: 15, tags: ['floor'] })],
  ['tile-marble', 'Marble-look porcelain', 'tile', 'tile', 3.2, 0.07, '#f1efeb', '#a8a8ab', '#d6d3cd', v(0.7, { cost: 1500, carbon: 16, tags: ['floor'] })],
  ['tile-antiskid', 'Anti-skid grey tile', 'tile', 'tile', 1.2, 0.72, '#a09d97', '#88857f', '#75726d', v(0.35, { cost: 650, carbon: 13, tags: ['floor', 'wet'] })],
  ['tile-terracotta', 'Terracotta tile', 'tile', 'tile', 1.2, 0.68, '#b9694a', '#96503a', '#cdb79c', v(0.7, { cost: 780, carbon: 11, tags: ['floor'] })],
  ['hex-white', 'White hexagon', 'tile', 'hex', 0.7, 0.2, '#f3f3f0', '#e0e0dc', '#a9a9a5', v(0.4, { cost: 1500, carbon: 14, tags: ['floor', 'wet'] })],
  ['hex-charcoal', 'Charcoal hexagon', 'tile', 'hex', 0.9, 0.4, '#45474a', '#35373a', '#86888a', v(0.6, { cost: 1500, carbon: 14, tags: ['floor', 'wet'] })],
  ['hex-sage', 'Sage hexagon', 'tile', 'hex', 0.8, 0.28, '#9fae97', '#86977f', '#e3e5de', v(0.7, { cost: 1600, carbon: 14, tags: ['wet'] })],
  ['subway-white', 'White metro tile', 'tile', 'subway', 0.8, 0.08, '#f5f5f2', '#e8e8e4', '#cfcfca', v(0.4, { cost: 1200, carbon: 14, tags: ['wet', 'splash'] })],
  ['subway-green', 'Bottle green metro tile', 'tile', 'subway', 0.8, 0.07, '#1f4d3e', '#2c6551', '#c9cfc8', v(0.7, { cost: 1500, carbon: 14, tags: ['wet', 'splash'] })],
  ['subway-navy', 'Navy metro tile', 'tile', 'subway', 0.8, 0.07, '#1e2f4a', '#2b4163', '#c8ccd2', v(0.7, { cost: 1500, carbon: 14, tags: ['wet', 'splash'] })],
  ['zellige-white', 'Hand-glazed white tile', 'tile', 'subway', 0.8, 0.1, '#efeae0', '#d9d0bf', '#d8d2c5', v(1, { cost: 2600, carbon: 13, relief: 1.8, tags: ['wet', 'splash'] })],
  ['zellige-sage', 'Hand-glazed sage tile', 'tile', 'subway', 0.8, 0.1, '#93a68e', '#728a70', '#d8d6c8', v(1, { cost: 2700, carbon: 13, relief: 1.8, tags: ['wet', 'splash'] })],
  ['zellige-blue', 'Hand-glazed blue tile', 'tile', 'subway', 0.8, 0.1, '#3f6f8c', '#285069', '#d3d8da', v(1, { cost: 2700, carbon: 13, relief: 1.8, tags: ['wet', 'splash'] })],
  ['mosaic-aqua', 'Aqua glass mosaic', 'tile', 'mosaic', 0.6, 0.08, '#4fa3b5', '#a9d9dc', '#e6efee', v(0.7, { cost: 1900, carbon: 15, tags: ['wet', 'pool'] })],
  ['mosaic-deep', 'Deep blue mosaic', 'tile', 'mosaic', 0.6, 0.08, '#1d4e74', '#3f86a8', '#cfdbe0', v(0.8, { cost: 1900, carbon: 15, tags: ['wet', 'pool'] })],
  ['mosaic-gold', 'Gold mosaic', 'tile', 'mosaic', 0.5, 0.16, '#c79a4a', '#e6cb8a', '#6b5530', v(0.7, { cost: 4900, carbon: 18, metalness: 0.75, tags: ['wet'] })],
  ['cement-star', 'Cement tile, star', 'tile', 'moroccan', 0.8, 0.5, '#ece6d9', '#2f5d82', '#c68a3e', v(0.4, { cost: 1700, carbon: 12, seed: 0, tags: ['floor'] })],
  ['cement-petal', 'Cement tile, petal', 'tile', 'moroccan', 0.8, 0.5, '#e6e2d8', '#4f5654', '#a8b0a2', v(0.4, { cost: 1700, carbon: 12, seed: 1, tags: ['floor'] })],
  ['cement-ring', 'Cement tile, ring', 'tile', 'moroccan', 0.8, 0.5, '#efe9dd', '#a6573d', '#2f4a48', v(0.4, { cost: 1700, carbon: 12, seed: 2, tags: ['floor'] })],
  ['checker-classic', 'Black and white squares', 'tile', 'checker', 2.0, 0.1, '#f0eeea', '#232326', , v(0.4, { cost: 2100, carbon: 20, tags: ['floor'] })],
  ['checker-warm', 'Cream and olive squares', 'tile', 'checker', 2.0, 0.22, '#eae1cf', '#7f8060', , v(0.4, { cost: 1700, carbon: 18, tags: ['floor'] })],

  // Metals.
  ['brass', 'Brushed brass', 'metal', 'brushed', 0.8, 0.28, '#c9a35c', '#a8833f', , v(0.3, { metalness: 1, cost: 5200, carbon: 45 })],
  ['brass-polished', 'Polished brass', 'metal', 'none', 1, 0.1, '#d8b265', , , { metalness: 1, cost: 5600, carbon: 45 }],
  ['gold', 'Gold leaf', 'metal', 'hammered', 0.9, 0.24, '#d9ab4f', '#b98832', , v(0.3, { metalness: 1, relief: 0.3, cost: 9800, carbon: 60 })],
  ['copper', 'Copper', 'metal', 'brushed', 0.8, 0.26, '#c77f56', '#a3603b', , v(0.3, { metalness: 1, cost: 5400, carbon: 42 })],
  ['bronze', 'Dark bronze', 'metal', 'brushed', 0.8, 0.36, '#5f4a37', '#3f3024', , v(0.3, { metalness: 1, cost: 4600, carbon: 40 })],
  ['steel', 'Brushed steel', 'metal', 'brushed', 0.8, 0.28, '#b9babb', '#9c9d9f', , v(0.3, { metalness: 1, cost: 3300, carbon: 38 })],
  ['chrome', 'Chrome', 'metal', 'none', 1, 0.05, '#d7d9db', , , { metalness: 1, cost: 3600, carbon: 40 }],
  ['black-metal', 'Black metal', 'metal', 'none', 1, 0.42, '#1f2022', , , { metalness: 0.6, cost: 2600, carbon: 30 }],
  ['white-metal', 'White metal', 'metal', 'none', 1, 0.36, '#eceae6', , , { metalness: 0.1, cost: 2600, carbon: 30 }],
  ['gunmetal', 'Gunmetal', 'metal', 'brushed', 0.8, 0.34, '#54575b', '#3d4043', , v(0.3, { metalness: 1, cost: 3300, carbon: 38 })],
  ['aluminium', 'Anodised aluminium', 'metal', 'none', 1, 0.34, '#a9adb0', , , { metalness: 0.95, cost: 3000, carbon: 48 }],
  ['corten', 'Weathering steel', 'metal', 'concrete', 1.6, 0.85, '#6f3d26', '#472518', , v(0.9, { metalness: 0.2, cost: 3400, carbon: 34 })],
  ['iron', 'Wrought iron', 'metal', 'hammered', 0.6, 0.55, '#2a2a2b', '#161617', , v(0.3, { metalness: 0.7, cost: 2200, carbon: 28 })],

  // Glass.
  ['glass', 'Clear glass', 'glass', 'none', 1, 0.0, '#f4faf8', , , { transmission: 1, ior: 1.5, cost: 1400, carbon: 18 }],
  ['glass-grey', 'Grey tinted glass', 'glass', 'none', 1, 0.0, '#9aa2a6', , , { transmission: 1, ior: 1.5, cost: 1800, carbon: 19 }],
  ['glass-bronze', 'Bronze tinted glass', 'glass', 'none', 1, 0.0, '#b39a82', , , { transmission: 1, ior: 1.5, cost: 1900, carbon: 19 }],
  ['glass-blue', 'Blue tinted glass', 'glass', 'none', 1, 0.0, '#a9c4d2', , , { transmission: 1, ior: 1.5, cost: 1800, carbon: 19 }],
  ['glass-frosted', 'Frosted glass', 'glass', 'none', 1, 0.45, '#eef4f3', , , { transmission: 0.9, ior: 1.5, cost: 1900, carbon: 20 }],
  ['glass-double', 'Double glass', 'glass', 'none', 1, 0.0, '#eef6f3', , , { transmission: 1, ior: 1.5, cost: 3400, carbon: 38 }],
  ['glass-cool', 'Double glass against the sun', 'glass', 'none', 1, 0.0, '#c3d0cf', , , { transmission: 1, ior: 1.5, cost: 4300, carbon: 41 }],
  ['glass-amber', 'Amber glass', 'glass', 'none', 1, 0.02, '#e0a050', , , { transmission: 0.95, ior: 1.5, cost: 2100, carbon: 20 }],
  ['mirror', 'Mirror', 'glass', 'none', 1, 0.01, '#e9edee', , , { metalness: 1, cost: 1500, carbon: 20 }],
  ['mirror-smoked', 'Smoked mirror', 'glass', 'none', 1, 0.02, '#6d6863', , , { metalness: 1, cost: 2100, carbon: 20 }],

  // Fabric, leather and rugs.
  ['linen-natural', 'Natural linen', 'fabric', 'linen', 0.3, 0.95, '#d5c8b0', '#b5a586', , v(0.5, { sheen: 0.3, cost: 900, carbon: 4 })],
  ['linen-white', 'White linen', 'fabric', 'linen', 0.3, 0.95, '#efebe3', '#dcd5c7', , v(0.4, { sheen: 0.3, cost: 900, carbon: 4 })],
  ['linen-grey', 'Grey linen', 'fabric', 'linen', 0.3, 0.95, '#a19e98', '#84817b', , v(0.5, { sheen: 0.3, cost: 900, carbon: 4 })],
  ['linen-sage', 'Sage linen', 'fabric', 'linen', 0.3, 0.95, '#a5ae97', '#8a947c', , v(0.5, { sheen: 0.3, cost: 950, carbon: 4 })],
  ['linen-blue', 'Dusty blue linen', 'fabric', 'linen', 0.3, 0.95, '#8c9fad', '#6f8493', , v(0.5, { sheen: 0.3, cost: 950, carbon: 4 })],
  ['linen-clay', 'Clay linen', 'fabric', 'linen', 0.3, 0.95, '#bd8467', '#a06a4e', , v(0.5, { sheen: 0.3, cost: 950, carbon: 4 })],
  ['linen-charcoal', 'Charcoal linen', 'fabric', 'linen', 0.3, 0.95, '#4b4a49', '#363534', , v(0.5, { sheen: 0.3, cost: 950, carbon: 4 })],
  ['cotton-white', 'White cotton', 'fabric', 'fabric', 0.3, 0.95, '#f4f2ee', '#e6e2da', , v(0.3, { sheen: 0.2, cost: 500, carbon: 5 })],
  ['cotton-cream', 'Cream cotton', 'fabric', 'fabric', 0.3, 0.95, '#ebe0ca', '#d8caae', , v(0.3, { sheen: 0.2, cost: 500, carbon: 5 })],
  ['cotton-indigo', 'Indigo cotton', 'fabric', 'fabric', 0.3, 0.95, '#33476b', '#22314d', , v(0.6, { sheen: 0.2, cost: 600, carbon: 5 })],
  ['cotton-marigold', 'Marigold cotton', 'fabric', 'fabric', 0.3, 0.95, '#d99a2b', '#ba7f1e', , v(0.5, { sheen: 0.2, cost: 600, carbon: 5 })],
  ['cotton-madder', 'Madder red cotton', 'fabric', 'fabric', 0.3, 0.95, '#a23a2c', '#7f2a20', , v(0.5, { sheen: 0.2, cost: 600, carbon: 5 })],
  ['boucle-cream', 'Cream boucle', 'fabric', 'carpet', 0.5, 1, '#ede6d9', '#d6ccbb', , v(0.4, { sheen: 0.5, cost: 1900, carbon: 6 })],
  ['boucle-grey', 'Grey boucle', 'fabric', 'carpet', 0.5, 1, '#aba7a0', '#8d8982', , v(0.4, { sheen: 0.5, cost: 1900, carbon: 6 })],
  ['velvet-emerald', 'Emerald velvet', 'fabric', 'velvet', 1.0, 0.72, '#1d5b49', '#0f3a2d', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['velvet-navy', 'Navy velvet', 'fabric', 'velvet', 1.0, 0.72, '#22304f', '#141d33', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['velvet-rust', 'Rust velvet', 'fabric', 'velvet', 1.0, 0.72, '#a24f2c', '#74351b', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['velvet-blush', 'Blush velvet', 'fabric', 'velvet', 1.0, 0.72, '#d3a496', '#b58173', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['velvet-mustard', 'Mustard velvet', 'fabric', 'velvet', 1.0, 0.72, '#c18f2f', '#94691c', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['velvet-grey', 'Dove velvet', 'fabric', 'velvet', 1.0, 0.72, '#8f8b86', '#6c6863', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['velvet-plum', 'Plum velvet', 'fabric', 'velvet', 1.0, 0.72, '#53283f', '#351726', , v(0.5, { sheen: 1, cost: 1700, carbon: 6 })],
  ['wool-charcoal', 'Charcoal wool', 'fabric', 'fabric', 0.35, 1, '#474644', '#2f2e2d', , v(0.8, { sheen: 0.4, cost: 1500, carbon: 9 })],
  ['wool-oat', 'Oat wool', 'fabric', 'fabric', 0.35, 1, '#d1c3aa', '#b3a386', , v(0.8, { sheen: 0.4, cost: 1500, carbon: 9 })],
  ['leather-tan', 'Tan leather', 'fabric', 'leather', 0.8, 0.42, '#a7683a', '#7c4623', , v(0.6, { cost: 3400, carbon: 17 })],
  ['leather-cognac', 'Cognac leather', 'fabric', 'leather', 0.8, 0.36, '#845033', '#5b3420', , v(0.6, { cost: 3600, carbon: 17 })],
  ['leather-black', 'Black leather', 'fabric', 'leather', 0.8, 0.36, '#242322', '#131212', , v(0.5, { cost: 3400, carbon: 17 })],
  ['leather-cream', 'Cream leather', 'fabric', 'leather', 0.8, 0.4, '#e2d5bf', '#c8b699', , v(0.5, { cost: 3500, carbon: 17 })],
  ['cane', 'Woven cane', 'fabric', 'cane', 0.4, 0.6, '#d8b680', '#5b4429', , v(0.3, { cost: 1300, carbon: 3 })],
  ['jute', 'Jute weave', 'fabric', 'linen', 0.5, 1, '#b99a6a', '#8f7346', , v(0.9, { cost: 700, carbon: 2, relief: 1.6 })],
  ['sheer-white', 'White sheer', 'fabric', 'fabric', 0.3, 0.95, '#fbfaf7', '#f1efe9', , v(0.2, { transmission: 0.55, cost: 450, carbon: 3 })],
  ['carpet-oat', 'Oat carpet', 'fabric', 'carpet', 0.6, 1, '#cbbfa9', '#a89a82', , v(0.5, { cost: 1400, carbon: 15, tags: ['floor'] })],
  ['carpet-grey', 'Grey carpet', 'fabric', 'carpet', 0.6, 1, '#8f8d8a', '#6f6d6a', , v(0.5, { cost: 1400, carbon: 15, tags: ['floor'] })],
  ['carpet-navy', 'Navy carpet', 'fabric', 'carpet', 0.6, 1, '#2c3750', '#1d2538', , v(0.5, { cost: 1600, carbon: 15, tags: ['floor'] })],
  ['carpet-burgundy', 'Burgundy carpet', 'fabric', 'carpet', 0.6, 1, '#5c2230', '#3d141e', , v(0.5, { cost: 1600, carbon: 15, tags: ['floor'] })],
  ['rug-heritage', 'Heritage rug', 'fabric', 'rug', 1, 1, '#7d2b2b', '#1f2f4a', '#dcbd8e', { seed: 0, sheen: 0.3, cost: 4200, carbon: 8 }],
  ['rug-heritage-blue', 'Heritage rug, indigo', 'fabric', 'rug', 1, 1, '#2f4a68', '#7c3029', '#dcc79d', { seed: 6, sheen: 0.3, cost: 4200, carbon: 8 }],
  ['rug-atlas', 'Atlas diamond rug', 'fabric', 'rug', 1, 1, '#ece5d6', '#3d3835', '#c5794f', { seed: 1, sheen: 0.4, cost: 3600, carbon: 8 }],
  ['rug-abstract', 'Abstract rug', 'fabric', 'rug', 1, 1, '#e7dccb', '#b8694b', '#5a6f63', { seed: 2, sheen: 0.3, cost: 3200, carbon: 7 }],
  ['rug-abstract-cool', 'Abstract rug, sea', 'fabric', 'rug', 1, 1, '#e4e2da', '#4f6d7c', '#c3a26b', { seed: 8, sheen: 0.3, cost: 3200, carbon: 7 }],
  ['rug-stripe', 'Dhurrie stripe rug', 'fabric', 'rug', 1, 1, '#e8decd', '#a65a3a', '#2f4a56', { seed: 3, sheen: 0.2, cost: 1600, carbon: 4 }],
  ['rug-faded', 'Faded vintage rug', 'fabric', 'rug', 1, 1, '#d2c8b8', '#6b7f90', '#a98f73', { seed: 4, sheen: 0.3, cost: 3900, carbon: 8 }],
  ['rug-faded-rose', 'Faded vintage rug, rose', 'fabric', 'rug', 1, 1, '#d9cbbd', '#a5685c', '#7c7468', { seed: 10, sheen: 0.3, cost: 3900, carbon: 8 }],
  ['rug-arch', 'Arch rug', 'fabric', 'rug', 1, 1, '#ece4d4', '#c5794f', '#7f8f78', { seed: 5, sheen: 0.3, cost: 2300, carbon: 6 }],

  // Masonry.
  ['brick-red', 'Red brick', 'masonry', 'brick', 0.96, 0.88, '#a4573d', '#7c3d2c', '#b8afa2', v(0.6, { cost: 1500, carbon: 38, tags: ['facade'] })],
  ['brick-buff', 'Buff brick', 'masonry', 'brick', 0.96, 0.88, '#c9a877', '#a98659', '#d0c6b4', v(0.6, { cost: 1700, carbon: 38, tags: ['facade'] })],
  ['brick-white', 'White painted brick', 'masonry', 'brick', 0.96, 0.8, '#ebe8e2', '#dcd8d0', '#dedad2', v(0.4, { cost: 1500, carbon: 40, tags: ['facade'] })],
  ['brick-dark', 'Charcoal brick', 'masonry', 'brick', 0.96, 0.85, '#474443', '#2f2d2d', '#6d6965', v(0.7, { cost: 2100, carbon: 40, tags: ['facade'] })],
  ['stone-rubble', 'Rubble stone', 'masonry', 'stone', 1.6, 0.9, '#a49a89', '#7a7261', '#bfa680', v(0.6, { cost: 1900, carbon: 16, tags: ['facade'] })],
  ['stone-basalt', 'Black basalt rubble', 'masonry', 'stone', 1.6, 0.9, '#55534f', '#393836', '#6f665a', v(0.6, { cost: 1700, carbon: 15, tags: ['facade'] })],
  ['ledge-grey', 'Grey ledge stone', 'masonry', 'ledge', 1.0, 0.88, '#96918a', '#66625c', '#b09a7c', v(0.6, { cost: 2300, carbon: 18, tags: ['facade'] })],
  ['ledge-sand', 'Sand ledge stone', 'masonry', 'ledge', 1.0, 0.88, '#c7b08c', '#9b835f', '#d8c7a7', v(0.6, { cost: 2300, carbon: 18, tags: ['facade'] })],
  ['ledge-black', 'Black ledge stone', 'masonry', 'ledge', 1.0, 0.82, '#45474a', '#2b2d2f', '#5e5a55', v(0.6, { cost: 2500, carbon: 18, tags: ['facade'] })],
  ['laterite', 'Laterite block', 'masonry', 'brick', 1.92, 0.95, '#9b4f35', '#743622', '#8f6a55', v(0.7, { cost: 1300, carbon: 9, tags: ['facade'] })],
  ['stucco-white', 'White textured render', 'masonry', 'plaster', 2.4, 0.95, '#efece5', , , v(0.4, { cost: 420, carbon: 7, relief: 2, tags: ['facade'] })],
  ['stucco-sand', 'Sand textured render', 'masonry', 'plaster', 2.4, 0.95, '#d8c6a5', , , v(0.4, { cost: 420, carbon: 7, relief: 2, tags: ['facade'] })],
  ['stucco-terracotta', 'Terracotta render', 'masonry', 'plaster', 2.4, 0.95, '#b9704f', , , v(0.5, { cost: 440, carbon: 7, relief: 2, tags: ['facade'] })],
  ['limewash', 'Limewash', 'masonry', 'plaster', 2.8, 0.95, '#ded5c5', , , v(1.6, { cost: 520, carbon: 5, relief: 0.6, tags: ['wall'] })],
  ['limewash-clay', 'Clay limewash', 'masonry', 'plaster', 2.8, 0.95, '#c09a7d', , , v(1.6, { cost: 520, carbon: 5, relief: 0.6, tags: ['wall'] })],
  ['limewash-olive', 'Olive limewash', 'masonry', 'plaster', 2.8, 0.95, '#8d8f74', , , v(1.6, { cost: 520, carbon: 5, relief: 0.6, tags: ['wall'] })],

  // Concrete.
  ['concrete', 'Fair-faced concrete', 'concrete', 'concrete', 2.4, 0.72, '#b5b3ae', '#918f8b', , v(0.5, { cost: 1100, carbon: 42, tags: ['facade', 'floor'] })],
  ['concrete-dark', 'Dark concrete', 'concrete', 'concrete', 2.4, 0.68, '#6d6c6a', '#50504e', , v(0.5, { cost: 1300, carbon: 42, tags: ['facade', 'floor'] })],
  ['concrete-polished', 'Polished concrete', 'concrete', 'concrete', 3.0, 0.2, '#a9a7a2', '#86847f', , v(0.6, { cost: 1500, carbon: 42, tags: ['floor'] })],
  ['microcement', 'Warm microcement', 'concrete', 'concrete', 3.0, 0.46, '#cdc2b2', '#b3a796', , v(0.4, { cost: 2100, carbon: 20, tags: ['floor', 'wall', 'wet'] })],
  ['board-concrete', 'Board-marked concrete', 'concrete', 'board-concrete', 1.6, 0.82, '#aeaba5', '#86837e', , v(0.5, { cost: 1700, carbon: 46, tags: ['facade'] })],

  // Roofs.
  ['tile-clay', 'Clay roof tiles', 'roofing', 'roof-tile', 1.6, 0.82, '#b5613d', '#803f28', , v(0.6, { cost: 1500, carbon: 22 })],
  ['tile-clay-dark', 'Dark clay roof tiles', 'roofing', 'roof-tile', 1.6, 0.8, '#6d4a3b', '#472e25', , v(0.6, { cost: 1600, carbon: 22 })],
  ['tile-concrete', 'Grey concrete roof tiles', 'roofing', 'roof-tile', 1.6, 0.82, '#6f7173', '#505254', , v(0.4, { cost: 1200, carbon: 19 })],
  ['slate-roof', 'Slate roof', 'roofing', 'shingle', 1.4, 0.62, '#525960', '#343a40', , v(0.6, { cost: 3200, carbon: 15 })],
  ['shingle-charcoal', 'Charcoal shingles', 'roofing', 'shingle', 1.4, 0.95, '#48494c', '#2e2f32', , v(0.6, { cost: 950, carbon: 14 })],
  ['shingle-brown', 'Brown shingles', 'roofing', 'shingle', 1.4, 0.95, '#6b5444', '#45352a', , v(0.7, { cost: 950, carbon: 14 })],
  ['shingle-cedar', 'Cedar shakes', 'roofing', 'shingle', 1.4, 0.9, '#a37c56', '#6e4f34', , v(0.8, { cost: 2700, carbon: 5 })],
  ['seam-charcoal', 'Charcoal standing seam', 'roofing', 'standing-seam', 1.26, 0.36, '#3e4448', '#2c3135', , v(0.4, { metalness: 0.5, cost: 2300, carbon: 30 })],
  ['seam-zinc', 'Zinc standing seam', 'roofing', 'standing-seam', 1.26, 0.42, '#8e9599', '#737a7e', , v(0.5, { metalness: 0.7, cost: 3600, carbon: 28 })],
  ['seam-copper', 'Aged copper seam', 'roofing', 'standing-seam', 1.26, 0.5, '#6f9d8c', '#4f7d6d', , v(0.8, { metalness: 0.3, cost: 6400, carbon: 34 })],
  ['seam-white', 'White standing seam', 'roofing', 'standing-seam', 1.26, 0.4, '#e6e5e1', '#d2d1cc', , v(0.3, { metalness: 0.1, cost: 2300, carbon: 30 })],
  ['thatch', 'Thatch', 'roofing', 'thatch', 1.5, 1, '#b79c66', '#7d653a', , v(0.5, { cost: 1900, carbon: 2 })],
  ['corrugated', 'Corrugated sheet', 'roofing', 'corrugated', 0.76, 0.42, '#a7acb0', '#878d91', , v(0.6, { metalness: 0.7, cost: 700, carbon: 24 })],
  ['roof-membrane', 'White cool-roof coating', 'roofing', 'plaster', 2.4, 0.8, '#ecebe6', , , v(0.5, { cost: 380, carbon: 6 })],
  ['roof-terrace', 'Terracotta terrace tile', 'roofing', 'tile', 1.2, 0.75, '#a3705b', '#8a5844', '#bfae9a', v(0.7, { cost: 620, carbon: 10 })],
  ['green-roof', 'Planted roof', 'roofing', 'grass', 2.4, 1, '#6d8344', '#4a5d2e', '#a3a55d', v(0.8, { cost: 2900, carbon: -4 })],

  // Ground.
  ['lawn', 'Lawn', 'ground', 'grass', 2.4, 1, '#5d7442', '#43552f', '#8b9a5c', v(0.5, { cost: 180, carbon: -1 })],
  ['lawn-dry', 'Dry grass', 'ground', 'grass', 2.8, 1, '#98955a', '#73713f', '#bdb478', v(0.7, { cost: 60, carbon: -1 })],
  ['meadow', 'Meadow grass', 'ground', 'grass', 3.0, 1, '#737f50', '#525f36', '#a5a56a', v(0.9, { cost: 90, carbon: -2 })],
  ['gravel', 'Grey gravel', 'ground', 'gravel', 1.0, 0.95, '#a39d94', '#77726a', '#d4cec3', v(0.5, { cost: 320, carbon: 3 })],
  ['gravel-golden', 'Golden gravel', 'ground', 'gravel', 1.0, 0.95, '#c6a877', '#96794c', '#e4d3ae', v(0.5, { cost: 380, carbon: 3 })],
  ['pebble-white', 'White pebbles', 'ground', 'gravel', 1.6, 0.7, '#e7e4dd', '#c4c0b7', '#f5f3ee', v(0.4, { cost: 520, carbon: 3 })],
  ['soil', 'Garden soil', 'ground', 'soil', 1.5, 1, '#5b4230', '#3a291c', , v(0.5, { cost: 120, carbon: 1 })],
  ['mulch', 'Bark mulch', 'ground', 'gravel', 1.0, 1, '#6b452c', '#45291a', '#8a5f3e', v(0.7, { cost: 180, carbon: -1 })],
  ['sand', 'Sand', 'ground', 'soil', 2.0, 1, '#dcc79e', '#c3aa7c', , v(0.3, { cost: 150, carbon: 1 })],
  ['asphalt', 'Asphalt', 'ground', 'asphalt', 1.5, 0.92, '#4b4b4d', '#2f2f31', , v(0.4, { cost: 700, carbon: 13 })],
  ['paver-grey', 'Grey pavers', 'ground', 'paver', 1.76, 0.88, '#a49e95', '#827c73', , v(0.6, { cost: 850, carbon: 16 })],
  ['paver-red', 'Red clay pavers', 'ground', 'paver', 1.76, 0.88, '#a8604a', '#7f4433', , v(0.6, { cost: 900, carbon: 18 })],
  ['paver-sand', 'Sandstone pavers', 'ground', 'tile', 2.4, 0.85, '#cdb993', '#b19b73', '#8f8163', v(0.8, { cost: 1400, carbon: 12 })],
  ['cobble', 'Cobblestones', 'ground', 'cobble', 1.2, 0.85, '#8d8981', '#615e58', '#b2a999', v(0.6, { cost: 1700, carbon: 12 })],
  ['stone-crazy', 'Crazy paving', 'ground', 'stone', 2.4, 0.85, '#b0a896', '#8a8371', '#c8b594', v(0.5, { cost: 1200, carbon: 10, relief: 0.4 })],

  // Wall coverings and panelling.
  ['wallpaper-leaf', 'Leaf wallpaper', 'wallcovering', 'wallpaper', 1.4, 0.85, '#efe9dc', '#7c9180', '#c9906c', { seed: 0, cost: 900, carbon: 3 }],
  ['wallpaper-forest', 'Night garden wallpaper', 'wallcovering', 'wallpaper', 1.6, 0.85, '#22323a', '#7d9c8b', '#d0a562', { seed: 1, cost: 1100, carbon: 3 }],
  ['wallpaper-damask', 'Damask wallpaper', 'wallcovering', 'wallpaper', 1.2, 0.75, '#ddd4c5', '#bcac90', '#a08e63', { seed: 2, cost: 1200, carbon: 3 }],
  ['wallpaper-scallop', 'Gold scallop wallpaper', 'wallcovering', 'wallpaper', 0.9, 0.6, '#1f3a49', '#c7a360', '#c7a360', { seed: 3, cost: 1300, carbon: 3 }],
  ['wallpaper-scallop-pale', 'Pale scallop wallpaper', 'wallcovering', 'wallpaper', 0.9, 0.7, '#eee7da', '#c9b48c', '#c9b48c', { seed: 3, cost: 1300, carbon: 3 }],
  ['wallpaper-blush', 'Blush leaf wallpaper', 'wallcovering', 'wallpaper', 1.4, 0.85, '#efddd3', '#b88474', '#7f9080', { seed: 4, cost: 900, carbon: 3 }],
  ['stripe-sky', 'Sky stripe wallpaper', 'wallcovering', 'stripe', 0.96, 0.85, '#f2efe7', '#b8c7cd', , { cost: 700, carbon: 3 }],
  ['stripe-sand', 'Sand stripe wallpaper', 'wallcovering', 'stripe', 0.96, 0.85, '#f1ebdf', '#d9c8a9', , { cost: 700, carbon: 3 }],
  ['grasscloth', 'Grasscloth', 'wallcovering', 'grasscloth', 0.8, 0.95, '#cbbb97', '#a3916a', , v(0.6, { cost: 1500, carbon: 2 })],
  ['grasscloth-ink', 'Ink grasscloth', 'wallcovering', 'grasscloth', 0.8, 0.95, '#3a4448', '#262e31', , v(0.6, { cost: 1500, carbon: 2 })],
  ['fluted-oak', 'Fluted oak panel', 'wallcovering', 'fluted', 0.8, 0.5, '#c09668', '#8d653d', , v(0.3, { cost: 3400, carbon: 9 })],
  ['fluted-walnut', 'Fluted walnut panel', 'wallcovering', 'fluted', 0.8, 0.45, '#77513a', '#472d1e', , v(0.3, { cost: 4100, carbon: 10 })],
  ['fluted-white', 'Fluted white panel', 'wallcovering', 'fluted', 0.8, 0.6, '#efece6', '#e4e0d8', , v(0.1, { cost: 2400, carbon: 9 })],
  ['fluted-charcoal', 'Fluted charcoal panel', 'wallcovering', 'fluted', 0.8, 0.5, '#3f4041', '#2d2e2f', , v(0.2, { cost: 2700, carbon: 9 })],
  ['cladding-cedar', 'Cedar cladding', 'wallcovering', 'cladding', 1.4, 0.7, '#a8703f', '#754824', , v(0.6, { cost: 3200, carbon: 7, tags: ['facade'] })],
  ['cladding-black', 'Charred timber cladding', 'wallcovering', 'cladding', 1.4, 0.75, '#2b2928', '#171615', , v(0.5, { cost: 3900, carbon: 7, tags: ['facade'] })],
  ['cladding-white', 'White weatherboard', 'wallcovering', 'cladding', 1.4, 0.6, '#eeece6', '#e0ddd5', , v(0.2, { cost: 2100, carbon: 9, tags: ['facade'] })],
  ['cladding-grey', 'Silvered timber cladding', 'wallcovering', 'cladding', 1.4, 0.82, '#9c958a', '#777066', , v(0.6, { cost: 3000, carbon: 7, tags: ['facade'] })],

  // Everyday solids.
  ['ceramic', 'White ceramic', 'plastic', 'none', 1, 0.08, '#f6f6f4', , , { clearcoat: 0.6, cost: 1200, carbon: 14 }],
  ['ceramic-sand', 'Sand ceramic', 'plastic', 'none', 1, 0.5, '#d8c8ae', , , { cost: 900, carbon: 12 }],
  ['ceramic-black', 'Black ceramic', 'plastic', 'none', 1, 0.35, '#262627', , , { cost: 900, carbon: 12 }],
  ['ceramic-blue', 'Blue glazed ceramic', 'plastic', 'none', 1, 0.12, '#2c5a86', , , { clearcoat: 0.8, cost: 1100, carbon: 12 }],
  ['ceramic-green', 'Celadon glazed ceramic', 'plastic', 'none', 1, 0.14, '#7fa08a', , , { clearcoat: 0.8, cost: 1100, carbon: 12 }],
  ['terracotta', 'Terracotta', 'plastic', 'plaster', 0.8, 0.9, '#b8694a', , , v(0.7, { cost: 500, carbon: 8 })],
  ['plastic-white', 'White plastic', 'plastic', 'none', 1, 0.38, '#efefed', , , { cost: 600, carbon: 10 }],
  ['plastic-black', 'Black plastic', 'plastic', 'none', 1, 0.34, '#1b1b1c', , , { cost: 600, carbon: 10 }],
  ['appliance-black', 'Black glass front', 'plastic', 'none', 1, 0.04, '#101113', , , { clearcoat: 1, cost: 3000, carbon: 30 }],
  ['rubber', 'Rubber', 'plastic', 'none', 1, 0.85, '#212121', , , { cost: 500, carbon: 9 }],

  // Things that glow, grow or show a picture.
  ['bulb', 'Lit lamp', 'special', 'none', 1, 0.5, '#ffe2b8', , , { emission: 1 }],
  ['shade-linen', 'Lit linen shade', 'special', 'linen', 0.3, 0.95, '#f3e3c6', '#e2cda6', , { emission: 0.22, transmission: 0.2 }],
  ['shade-paper', 'Lit paper shade', 'special', 'none', 1, 0.95, '#fbeed6', , , { emission: 0.3 }],
  ['flame', 'Flame', 'special', 'none', 1, 1, '#ff9a3c', , , { emission: 2.5 }],
  ['screen', 'Television picture', 'special', 'screen', 1, 0.08, '#101010', , , { emission: 0.35 }],
  ['screen-off', 'Screen, off', 'special', 'none', 1, 0.05, '#0b0c0e', , , { clearcoat: 1 }],
  ['books', 'Books', 'special', 'books', 1, 0.75, '#7a3b2e', '#2f4a56', '#c9a45f', { cost: 0 }],
  ['leaf', 'Green leaf', 'special', 'leaf', 0.5, 0.55, '#4d7a3a', '#2f5626', , {}],
  ['leaf-dark', 'Dark leaf', 'special', 'leaf', 0.5, 0.42, '#2f5a37', '#1b3b24', , {}],
  ['leaf-olive', 'Olive leaf', 'special', 'leaf', 0.5, 0.65, '#7d8a5c', '#5b6841', , {}],
  ['leaf-lime', 'Bright leaf', 'special', 'leaf', 0.5, 0.55, '#7da044', '#56782d', , {}],
  ['leaf-autumn', 'Autumn leaf', 'special', 'leaf', 0.5, 0.65, '#b7672b', '#8a431c', , {}],
  ['blossom-pink', 'Pink blossom', 'special', 'leaf', 0.5, 0.7, '#e58aa6', '#c9607f', , {}],
  ['blossom-white', 'White blossom', 'special', 'leaf', 0.5, 0.7, '#f5f1ea', '#e2dbcf', , {}],
  ['blossom-orange', 'Orange blossom', 'special', 'leaf', 0.5, 0.7, '#e8842c', '#c9641a', , {}],
  ['blossom-purple', 'Purple blossom', 'special', 'leaf', 0.5, 0.7, '#8c5fae', '#6b4390', , {}],
  ['bark', 'Tree bark', 'special', 'bark', 0.8, 0.95, '#7c6552', '#45372c', , {}],
  ['bark-pale', 'Pale bark', 'special', 'bark', 0.8, 0.9, '#b3a591', '#80725f', , {}],
  ['water', 'Water', 'special', 'water', 3, 0.02, '#5fa8b8', '#3f8699', , { transmission: 0.9, ior: 1.33 }],
  ['art-1', 'Print: hills', 'special', 'art', 1, 0.8, '#c96f4a', '#2f4f5a', '#e0b25c', { seed: 0 }],
  ['art-2', 'Print: arches', 'special', 'art', 1, 0.8, '#7f8f78', '#c96f4a', '#2f3f4a', { seed: 1 }],
  ['art-3', 'Painting: two fields', 'special', 'art', 1, 0.85, '#b98a72', '#2f4a56', '#d6a14a', { seed: 2 }],
  ['art-4', 'Print: grid', 'special', 'art', 1, 0.8, '#c23b2c', '#24508c', '#e3b23c', { seed: 3 }],
  ['art-5', 'Painting: poured colour', 'special', 'art', 1, 0.7, '#2f5a68', '#d8b98f', '#c7974a', { seed: 4 }],
  ['art-6', 'Print: stem', 'special', 'art', 1, 0.85, '#4f6f58', '#2f4636', '#a8b59a', { seed: 5 }],
  ['art-7', 'Painting: evening sea', 'special', 'art', 1, 0.8, '#6d7f9c', '#2f5166', '#e8a876', { seed: 6 }],
  ['art-8', 'Painting: brush marks', 'special', 'art', 1, 0.85, '#2f3f4a', '#b86a4a', '#c9b48a', { seed: 7 }],
  ['art-9', 'Print: circles', 'special', 'art', 1, 0.8, '#d98a6a', '#4f7280', '#e2bd62', { seed: 8 }],
  ['art-10', 'Print: contours', 'special', 'art', 1, 0.85, '#efe9dc', '#33414a', '#c97a4c', { seed: 9 }],
  ['art-11', 'Painting: gold and ink', 'special', 'art', 1, 0.6, '#1f2a33', '#c39a4c', '#e9dcc0', { seed: 14 }],
  ['art-12', 'Painting: soft clay', 'special', 'art', 1, 0.85, '#e3cdb8', '#b9785a', '#8f8a6c', { seed: 12 }],
  ['structure-concrete', 'Structural concrete', 'concrete', 'concrete', 2.4, 0.85, '#a7a5a0', '#878580', , v(0.4, { cost: 0, carbon: 0 })],
  ['structure-steel', 'Reinforcement steel', 'metal', 'none', 1, 0.5, '#7d5a48', , , { metalness: 0.8 }],
  ['wall-core', 'Cut wall', 'special', 'none', 1, 0.95, '#3a3d41', , , {}],
];
/* eslint-enable max-len */

const LIBRARY = new Map<string, Material>();
for (const [id, name, category, pattern, scale, roughness, color, color2, color3, extra] of ROWS) {
  if (LIBRARY.has(id)) throw new Error(`Two materials are called ${id}`);
  LIBRARY.set(id, { id, name, category, pattern, scale, roughness, metalness: 0, color, color2, color3, ...extra });
}

export const MATERIALS: readonly Material[] = [...LIBRARY.values()];

/** Named wall paints, grouped the way a colour card is. */
export const PAINTS: { family: string; colours: [name: string, hex: string][] }[] = [
  { family: 'Whites', colours: [['Chalk', '#f5f3ee'], ['Rice paper', '#f2ede2'], ['Milk', '#f3efe6'], ['Cloud', '#eceeee'], ['Porcelain', '#eef0ed'], ['Shell', '#f1e8dd'], ['Pearl', '#ebe6dc'], ['Snowdrop', '#f7f7f3']] },
  { family: 'Neutrals', colours: [['Oat', '#e0d6c4'], ['Linen', '#d9cfbe'], ['Sandbank', '#d2c1a3'], ['Mushroom', '#bfb3a4'], ['Stone', '#c3bcb0'], ['Putty', '#b3a893'], ['Taupe', '#998b7b'], ['Driftwood', '#a59a88']] },
  { family: 'Greys', colours: [['Mist', '#d9dcdc'], ['Pebble', '#c1c4c3'], ['Dove', '#a9adad'], ['Pewter', '#868b8d'], ['Slate', '#636a6e'], ['Graphite', '#44494d'], ['Charcoal', '#33363a'], ['Ink', '#24272b']] },
  { family: 'Earth', colours: [['Blush clay', '#dcb9a4'], ['Adobe', '#c9957a'], ['Terracotta', '#b86f50'], ['Rust', '#a0522f'], ['Cinnamon', '#8c5236'], ['Umber', '#6a4a37'], ['Cocoa', '#513a2e'], ['Henna', '#7a3b2b']] },
  { family: 'Yellows', colours: [['Buttermilk', '#f2e3bd'], ['Straw', '#e5cf96'], ['Turmeric', '#d9a53a'], ['Marigold', '#dd9327'], ['Honey', '#cf9f56'], ['Ochre', '#bb8636'], ['Mustard', '#a88433'], ['Wheat', '#e8d5ab']] },
  { family: 'Greens', colours: [['Pistachio', '#d3dcbe'], ['Sage', '#aab59b'], ['Eucalyptus', '#93a791'], ['Olive', '#7c8159'], ['Moss', '#66724a'], ['Fern', '#54724f'], ['Forest', '#2f4c3b'], ['Bottle', '#1f3a30']] },
  { family: 'Blues', colours: [['Powder', '#cfdce2'], ['Rain', '#a9c0ca'], ['Duck egg', '#b5cfcb'], ['Teal', '#3f7a7d'], ['Peacock', '#1f5d68'], ['Denim', '#4d6b8a'], ['Indigo', '#2f4468'], ['Midnight', '#1f2c44']] },
  { family: 'Pinks and reds', colours: [['Petal', '#efd6d0'], ['Rose', '#d9a8a3'], ['Dusty pink', '#c98f88'], ['Coral', '#dd8069'], ['Brick', '#a4503d'], ['Pomegranate', '#8c2f33'], ['Mulberry', '#6b2f45'], ['Aubergine', '#3f2434']] },
  { family: 'Lilacs', colours: [['Lavender', '#d6d0de'], ['Wisteria', '#b8aec9'], ['Heather', '#9b8ea6'], ['Plum', '#634c66']] },
];

/** Name of the nearest library paint, pale or deep where the colour is clearly lighter or darker. */
export function paintName(hex: string): string {
  const [l, a, b] = oklab(hex);
  let best = '';
  let near = Infinity;
  let diff = 0;
  for (const { colours } of PAINTS) for (const [name, c] of colours) {
    const [l2, a2, b2] = oklab(c);
    // Hue counts for more than lightness, which the words pale and deep make up for.
    const d = Math.hypot((l - l2) * 0.6, (a - a2) * 1.8, (b - b2) * 1.8);
    if (d >= near) continue;
    near = d;
    best = name;
    diff = l - l2;
  }
  return diff > 0.055 ? `Pale ${best.toLowerCase()}` : diff < -0.055 ? `Deep ${best.toLowerCase()}` : best;
}

const paintCache = new Map<string, Material>();

function paintMaterial(ref: string): Material {
  let m = paintCache.get(ref);
  if (m) return m;
  const [, hex = '#e8e2d6', finish = 'matt'] = ref.split(':');
  const f = PAINT[finish as PaintFinish] ?? PAINT.matt;
  m = {
    id: ref,
    name: `${paintName(hex)}, ${f.label.toLowerCase()} paint`,
    category: 'paint',
    pattern: finish === 'gloss' || finish === 'satin' ? 'none' : 'plaster',
    color: hex,
    roughness: f.roughness,
    metalness: 0,
    clearcoat: f.clearcoat,
    scale: 2.4,
    relief: 0.5,
    variation: 0.05,
    cost: { matt: 180, eggshell: 220, satin: 280, gloss: 420 }[finish as PaintFinish] ?? 180,
    carbon: 1.2,
  };
  paintCache.set(ref, m);
  return m;
}

const MISSING: Material = {
  id: 'missing', name: 'Missing material', category: 'special', pattern: 'none', color: '#c9c4bb', roughness: 0.8, metalness: 0, scale: 1,
};

/** Looks up a material reference: project materials first, then paints, then the library. */
export function material(ref: MaterialRef, project?: Pick<Project, 'materials'> | null): Material {
  return project?.materials[ref] ?? (ref.startsWith('paint:') ? paintMaterial(ref) : (LIBRARY.get(ref) ?? MISSING));
}

export const isLibraryMaterial = (ref: MaterialRef): boolean => LIBRARY.has(ref) || ref.startsWith('paint:');

export const CATEGORY_LABELS: Record<MaterialCategory, string> = {
  paint: 'Paint', wood: 'Wood', stone: 'Stone', tile: 'Tile', metal: 'Metal', glass: 'Glass', fabric: 'Fabric', masonry: 'Brick and render',
  concrete: 'Concrete', roofing: 'Roofing', ground: 'Ground', wallcovering: 'Wall coverings', plastic: 'Ceramic and plastic', special: 'Special',
};

/** Colour used for quick swatches and flat plan tints. */
export function swatch(m: Material): string {
  if (m.pattern === 'none' || !m.color2) return m.color;
  return m.pattern === 'marble' ? shade(m.color, -0.03) : shade(m.color, -0.08);
}
