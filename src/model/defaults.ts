import { newId } from './ids';
import type { Facade, Level, Project, ProjectSettings, SheetSettings, Site, StructureSettings, Tier } from './types';

export const APP_NAME = 'House Design Studio';
export const APP_VERSION = '1.2.2';
export const FILE_EXTENSION = 'house';

export const DEFAULT_FACADE: Facade = {
  wall: 'stucco-white',
  accent: 'cladding-cedar',
  plinth: 'granite-grey',
  trim: 'paint:#eceae4:satin',
  frame: 'black-metal',
  door: 'teak',
  glass: 'glass',
};

export const DEFAULT_SETTINGS: ProjectSettings = {
  units: 'metric',
  currency: 'INR',
  codes: 'IS',
  north: 0,
  place: { name: 'New Delhi', lat: 28.61, lon: 77.21 },
  sun: { day: 80, hour: 15 },
  sky: 'clear',
  exposure: 0,
  look: 'auto',
  grid: 0.05,
  lamps: true,
};

export const DEFAULT_STRUCTURE: StructureSettings = {
  system: 'rcc-frame',
  concrete: 25,
  steel: 500,
  soil: 180,
  ground: 'medium',
  foundingDepth: 1.5,
  seismicZone: 'IV',
  ductile: true,
  wind: 47,
  terrain: 'suburb',
  liveFloor: 2,
  liveRoof: 1.5,
  finishes: 1.5,
  maxSpan: 5,
  columnMin: 0.3,
};

export const DEFAULT_SHEETS: SheetSettings = { size: 'A3', style: 'ink', excluded: [], revision: 'R0' };

export const defaultSite = (width = 15, depth = 20): Site => ({
  boundary: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: depth }, { x: 0, y: depth }],
  setbacks: { front: 3, rear: 1.5, left: 1.5, right: 1.5 },
  roadSide: 'south',
  roadWidth: 7.5,
  ground: 'lawn',
  surroundings: 'suburban',
});

export const levelName = (index: number): string =>
  index === 0 ? 'Ground floor' : index === 1 ? 'First floor' : index === 2 ? 'Second floor' : index === 3 ? 'Third floor' : `Floor ${index}`;

export function makeLevels(count: number, plinth = 0.6, height = 3.15, slab = 0.15): Level[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `L${i}`,
    name: levelName(i),
    elevation: Math.round((plinth + i * height) * 1000) / 1000,
    height,
    slab,
  }));
}

export interface NewProjectOptions {
  name?: string;
  levels?: Level[];
  site?: Site;
  tier?: Tier;
  facade?: Partial<Facade>;
  settings?: Partial<ProjectSettings>;
  now?: string;
}

export function createProject(opts: NewProjectOptions = {}): Project {
  const now = opts.now ?? new Date().toISOString();
  return {
    format: 1,
    id: newId('p'),
    name: opts.name ?? 'Untitled house',
    meta: { client: '', designer: '', address: '', number: '001', notes: '', createdAt: now, modifiedAt: now },
    settings: { ...structuredClone(DEFAULT_SETTINGS), ...opts.settings },
    design: { tier: opts.tier },
    site: opts.site ?? defaultSite(),
    facade: { ...DEFAULT_FACADE, ...opts.facade },
    levels: opts.levels ?? makeLevels(1),
    entities: {},
    materials: {},
    assets: {},
    cameras: [],
    structure: { ...DEFAULT_STRUCTURE },
    sheets: { ...DEFAULT_SHEETS, excluded: [] },
    rates: {},
  };
}
