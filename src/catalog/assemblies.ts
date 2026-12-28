export interface Layer {
  name: string;
  /** m */
  thickness: number;
  /** Thermal conductivity, W/mK. */
  k: number;
  /** kg/m3 */
  density: number;
  /** J/kgK */
  heat: number;
}

export interface Assembly {
  id: string;
  name: string;
  use: 'wall' | 'roof' | 'floor';
  layers: Layer[];
  /** Weighted sound reduction, dB. */
  rw: number;
  /** Supply and build, INR per m2 of wall, finishes excluded. */
  cost: number;
  /** Embodied carbon, kgCO2e per m2. */
  carbon: number;
  structural: boolean;
}

const L = (name: string, mm: number, k: number, density: number, heat = 900): Layer => ({ name, thickness: mm / 1000, k, density, heat });
const plaster = (mm: number) => L('Cement plaster', mm, 0.72, 1760);
const gypsum = (mm: number) => L('Gypsum plaster', mm, 0.4, 1100, 1000);

/** Wall build-ups. Conductivities follow the reference tables of IS 3792 and ISO 10456. */
export const ASSEMBLIES: readonly Assembly[] = [
  { id: 'brick-230', name: 'Clay brick, 230 mm', use: 'wall', layers: [plaster(15), L('Clay brick', 230, 0.81, 1820), plaster(12)], rw: 52, cost: 2050, carbon: 62, structural: true },
  { id: 'brick-115', name: 'Clay brick, 115 mm', use: 'wall', layers: [plaster(12), L('Clay brick', 115, 0.81, 1820), plaster(12)], rw: 43, cost: 1180, carbon: 34, structural: false },
  { id: 'brick-cavity', name: 'Insulated cavity brick', use: 'wall', layers: [plaster(15), L('Clay brick', 115, 0.81, 1820), L('Mineral wool', 50, 0.036, 60, 840), L('Clay brick', 115, 0.81, 1820), plaster(12)], rw: 57, cost: 2900, carbon: 71, structural: true },
  { id: 'aac-200', name: 'Aerated concrete block, 200 mm', use: 'wall', layers: [plaster(15), L('Aerated concrete', 200, 0.16, 650, 1000), gypsum(10)], rw: 45, cost: 1720, carbon: 46, structural: false },
  { id: 'aac-100', name: 'Aerated concrete block, 100 mm', use: 'wall', layers: [gypsum(10), L('Aerated concrete', 100, 0.16, 650, 1000), gypsum(10)], rw: 38, cost: 980, carbon: 25, structural: false },
  { id: 'aac-insulated', name: 'Aerated block with outside insulation', use: 'wall', layers: [L('Render', 8, 0.7, 1700), L('Expanded polystyrene', 50, 0.035, 25, 1400), L('Aerated concrete', 200, 0.16, 650, 1000), gypsum(10)], rw: 47, cost: 2650, carbon: 58, structural: false },
  { id: 'concrete-150', name: 'Reinforced concrete, 150 mm', use: 'wall', layers: [L('Reinforced concrete', 150, 1.58, 2400), gypsum(10)], rw: 53, cost: 2900, carbon: 72, structural: true },
  { id: 'stone-400', name: 'Rubble stone, 400 mm', use: 'wall', layers: [L('Stone masonry', 400, 1.8, 2400), plaster(15)], rw: 60, cost: 4200, carbon: 56, structural: true },
  { id: 'laterite-230', name: 'Laterite block, 230 mm', use: 'wall', layers: [L('Laterite', 230, 0.75, 1700), plaster(12)], rw: 51, cost: 1650, carbon: 21, structural: true },
  { id: 'earth-300', name: 'Compressed earth, 300 mm', use: 'wall', layers: [L('Stabilised earth', 300, 0.8, 1900), L('Lime plaster', 15, 0.7, 1600)], rw: 55, cost: 1900, carbon: 24, structural: true },
  { id: 'timber-140', name: 'Insulated timber frame', use: 'wall', layers: [L('Cladding', 20, 0.14, 550, 1600), L('Sheathing', 12, 0.13, 600, 1600), L('Mineral wool', 140, 0.036, 40, 840), L('Plasterboard', 13, 0.21, 700)], rw: 45, cost: 3400, carbon: 22, structural: true },
  { id: 'stud-100', name: 'Plasterboard on studs, 100 mm', use: 'wall', layers: [L('Plasterboard', 13, 0.21, 700), L('Mineral wool', 74, 0.038, 30, 840), L('Plasterboard', 13, 0.21, 700)], rw: 44, cost: 1250, carbon: 14, structural: false },
  { id: 'glass-double', name: 'Double glazed wall', use: 'wall', layers: [L('Glass', 6, 1.0, 2500, 750), L('Air gap', 12, 0.07, 1.2, 1000), L('Glass', 6, 1.0, 2500, 750)], rw: 34, cost: 9800, carbon: 68, structural: false },
  { id: 'glass-single', name: 'Toughened glass partition', use: 'wall', layers: [L('Toughened glass', 12, 1.0, 2500, 750)], rw: 33, cost: 5200, carbon: 44, structural: false },
  { id: 'roof-rcc', name: 'Concrete slab with waterproofing', use: 'roof', layers: [L('Screed', 50, 0.72, 1900), L('Waterproofing', 4, 0.2, 1100), L('Reinforced concrete', 150, 1.58, 2400), gypsum(10)], rw: 55, cost: 3400, carbon: 88, structural: true },
  { id: 'roof-insulated', name: 'Insulated concrete slab', use: 'roof', layers: [L('Reflective tile', 20, 1.0, 2000), L('Extruded polystyrene', 60, 0.034, 35, 1400), L('Waterproofing', 4, 0.2, 1100), L('Reinforced concrete', 150, 1.58, 2400), gypsum(10)], rw: 57, cost: 4700, carbon: 102, structural: true },
  { id: 'roof-pitched', name: 'Tiled pitched roof with ceiling', use: 'roof', layers: [L('Clay tiles', 20, 0.8, 1900), L('Air space', 100, 0.6, 1.2, 1000), L('Mineral wool', 75, 0.038, 30, 840), L('Plasterboard', 13, 0.21, 700)], rw: 42, cost: 3900, carbon: 44, structural: true },
  { id: 'floor-ground', name: 'Ground floor on fill', use: 'floor', layers: [L('Tiles and bed', 45, 1.0, 2100), L('Plain concrete', 100, 1.4, 2300), L('Sand fill', 150, 0.6, 1600)], rw: 55, cost: 1750, carbon: 41, structural: true },
];

const BY_ID = new Map(ASSEMBLIES.map((a) => [a.id, a]));
export const assembly = (id: string): Assembly => BY_ID.get(id) ?? ASSEMBLIES[0]!;
export const assemblyThickness = (a: Assembly): number => a.layers.reduce((s, l) => s + l.thickness, 0);

/** Heat transfer through a build-up, W/m2K, with still-air films inside and wind outside. */
export function uValue(a: Assembly, films = a.use === 'roof' ? 0.14 : 0.17): number {
  return 1 / (films + a.layers.reduce((s, l) => s + l.thickness / l.k, 0));
}
