/** Data model of a house project. Plain JSON, no classes, so it can be saved, diffed and sent to workers. */

export type Id = string;

export interface Vec2 {
  x: number;
  y: number;
}

export type Vec3 = [number, number, number];

/**
 * A library id (`oak-plank`), a paint (`paint:#e8e2d6:matt`), a custom material id from the project,
 * or a part of the house's outside palette (`facade:accent`).
 */
export type MaterialRef = string;

export type UnitSystem = 'metric' | 'imperial';
export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'AUD' | 'CAD' | 'SGD';
export type CodeSet = 'IS' | 'ACI' | 'EC';
export type Tier = 'modest' | 'medium' | 'luxury';

export interface Level {
  id: Id;
  name: string;
  /** Finished floor above site datum, m. */
  elevation: number;
  /** Floor to floor, m. */
  height: number;
  /** Thickness of this level's own floor slab, hanging below its elevation, m. */
  slab: number;
}

export interface EntityBase {
  id: Id;
  levelId: Id;
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  groupId?: Id;
}

export type WallRole = 'exterior' | 'interior' | 'partition' | 'glass' | 'parapet' | 'divider';

export interface Wall extends EntityBase {
  kind: 'wall';
  a: Vec2;
  b: Vec2;
  thickness: number;
  /** Overrides the level's clear wall height. */
  height?: number;
  /** Raises the wall's foot above the floor. */
  base?: number;
  role: WallRole;
  /** Carries floors above it. */
  structural: boolean;
  /** Key into WALL_ASSEMBLIES. */
  assembly: string;
  /** Finish overrides. Left and right are seen when walking from a to b. */
  finishLeft?: MaterialRef;
  finishRight?: MaterialRef;
}

export type OpeningType = 'door' | 'window' | 'void';

export interface Opening extends EntityBase {
  kind: 'opening';
  wallId: Id;
  /** Centre of the opening along the wall's centre line from `a`, m. */
  t: number;
  type: OpeningType;
  /** Key into the door or window catalogue. */
  style: string;
  width: number;
  height: number;
  sill: number;
  /** Swings to the other side of the wall. */
  flipSide?: boolean;
  /** Hinged on the other jamb. */
  flipHand?: boolean;
  /** 0 closed to 1 fully open, for 3D. */
  open?: number;
  frame?: MaterialRef;
  panel?: MaterialRef;
  glass?: MaterialRef;
  /** One pane of a window can be opened, or none, whatever is usual for its style. */
  opens?: boolean;
  /** Safety grille. */
  grille?: boolean;
  /** Projecting sunshade over the opening, m. */
  sunshade?: number;
  curtain?: 'none' | 'sheer' | 'drape' | 'blind' | 'roman';
  curtainMaterial?: MaterialRef;
}

export type RoomType =
  | 'living' | 'dining' | 'kitchen' | 'bedroom' | 'master' | 'kids' | 'guest' | 'bath' | 'powder'
  | 'foyer' | 'corridor' | 'study' | 'pooja' | 'utility' | 'store' | 'garage' | 'balcony' | 'terrace'
  | 'stair' | 'dressing' | 'family' | 'theatre' | 'gym' | 'library' | 'bar' | 'courtyard' | 'lift'
  | 'verandah' | 'other';

export type CeilingStyle = 'plain' | 'tray' | 'cove' | 'coffer' | 'beams' | 'slats' | 'open';

export interface CeilingDesign {
  style: CeilingStyle;
  /** Depth of the dropped border, m. */
  drop: number;
  /** Width of the dropped border, m. */
  border: number;
  material?: MaterialRef;
  accent?: MaterialRef;
  /** Hidden strip light in the cove. */
  strip?: boolean;
  /** Recessed downlights. */
  downlights?: number;
}

export interface Room extends EntityBase {
  kind: 'room';
  /** Any point inside the room. */
  seed: Vec2;
  name: string;
  roomType: RoomType;
  floor: MaterialRef;
  wall: MaterialRef;
  ceiling: MaterialRef;
  /** Feature finish, used on the walls listed in `accentWalls`. */
  accent?: MaterialRef;
  accentWalls?: Id[];
  ceilingDesign?: CeilingDesign;
  skirting?: number;
  skirtingMaterial?: MaterialRef;
  /** Tiles or panels up to this height on every wall, m. */
  dado?: number;
  dadoMaterial?: MaterialRef;
  occupants?: number;
  /** `below`: no floor, looks down into the room underneath. `sky`: no ceiling or roof, an open court. */
  open?: 'below' | 'sky';
}

export type SlabUse =
  | 'floor' | 'balcony' | 'porch' | 'deck' | 'paving' | 'driveway' | 'lawn' | 'bed' | 'gravel' | 'pool' | 'pond' | 'canopy';

export type RailingStyle = 'none' | 'glass' | 'metal' | 'cable' | 'wood' | 'baluster' | 'solid' | 'mesh';

export interface Slab extends EntityBase {
  kind: 'slab';
  polygon: Vec2[];
  holes?: Vec2[][];
  use: SlabUse;
  thickness: number;
  /** Top of the slab relative to the level's elevation, m. */
  top: number;
  material: MaterialRef;
  edge?: MaterialRef;
  /** Underside finish, seen from below for canopies and balconies. */
  soffit?: MaterialRef;
  railing?: RailingStyle;
  /** Polygon edge indices that carry no railing. */
  openEdges?: number[];
  railingMaterial?: MaterialRef;
  /** Water depth for pools and ponds, m. */
  depth?: number;
}

export type RoofStyle = 'flat' | 'gable' | 'hip' | 'shed' | 'butterfly' | 'mansard' | 'pyramid' | 'barrel';

export interface Roof extends EntityBase {
  kind: 'roof';
  polygon: Vec2[];
  style: RoofStyle;
  /** Degrees. */
  pitch: number;
  overhang: number;
  thickness: number;
  /** Underside of the eaves relative to the level's elevation. Defaults to the top of the level. */
  base?: number;
  /** Direction the shed falls towards or the ridge runs along, degrees from plan +x. Auto when missing. */
  direction?: number;
  material: MaterialRef;
  soffit?: MaterialRef;
  fascia?: MaterialRef;
  /** Parapet height for flat roofs, m. */
  parapet?: number;
  parapetMaterial?: MaterialRef;
  gutter?: boolean;
  chimney?: boolean;
  skylights?: number;
  /** Solar panel count. */
  solar?: number;
}

export type StairShape = 'straight' | 'L' | 'U' | 'spiral' | 'winder';

export interface Stair extends EntityBase {
  kind: 'stair';
  /** Bottom centre of the first riser. */
  position: Vec2;
  /** Direction of climb, degrees from plan +x. */
  rotation: number;
  shape: StairShape;
  width: number;
  steps: number;
  tread: number;
  /** Climb. Defaults to the level's height. */
  rise?: number;
  turn: 'left' | 'right';
  structure: 'solid' | 'open' | 'stringer';
  railing: RailingStyle;
  treadMaterial: MaterialRef;
  riserMaterial: MaterialRef;
  railingMaterial?: MaterialRef;
  /** Gap between the two flights of a U stair, m. */
  well?: number;
}

export interface Rebar {
  /** Main bars. */
  main?: { count: number; dia: number };
  /** Extra top or second layer bars. */
  top?: { count: number; dia: number };
  ties?: { dia: number; spacing: number };
}

export interface Column extends EntityBase {
  kind: 'column';
  position: Vec2;
  shape: 'rect' | 'round' | 'steel';
  width: number;
  depth: number;
  rotation: number;
  material?: MaterialRef;
  rebar?: Rebar;
  /** Purely visual, ignored by the structural model. */
  decorative?: boolean;
  height?: number;
  /** Set out by the app. Goes away when the structure is set out again, unless it has been changed by hand. */
  auto?: boolean;
}

export interface Beam extends EntityBase {
  kind: 'beam';
  a: Vec2;
  b: Vec2;
  width: number;
  depth: number;
  shape: 'rect' | 'steel';
  material?: MaterialRef;
  rebar?: Rebar;
  /** Which end of the storey it belongs to: carries the floor above or ties the plinth. */
  position: 'top' | 'plinth';
  auto?: boolean;
}

export interface Footing extends EntityBase {
  kind: 'footing';
  shape: 'pad' | 'strip' | 'raft' | 'pile';
  position: Vec2;
  width: number;
  length: number;
  depth: number;
  /** Underside of the footing below ground level, m. */
  founding: number;
  rotation: number;
  /** Columns that stand on it. */
  columns?: Id[];
  /** Bars along the width and along the length, bottom layer. */
  rebar?: Rebar;
  auto?: boolean;
}

export interface Item extends EntityBase {
  kind: 'item';
  /** Key into the item catalogue. */
  type: string;
  position: Vec2;
  /** Height of the item's base above the floor, m. */
  z: number;
  /** Degrees, counter-clockwise from its default facing. */
  rotation: number;
  /** Width, depth, height in metres. */
  size: Vec3;
  mirrored?: boolean;
  /** Material per slot, overriding the catalogue's default. */
  materials?: Record<string, MaterialRef>;
  /** Shape options, such as seats, doors or drawers. */
  options?: Record<string, number | string | boolean>;
  light?: { on: boolean; lumens: number; kelvin: number };
  /** Embedded custom model (glTF binary, base64) for imported pieces. */
  assetId?: Id;
}

export interface Railing extends EntityBase {
  kind: 'railing';
  path: Vec2[];
  closed?: boolean;
  height: number;
  style: RailingStyle;
  material?: MaterialRef;
  /** Masonry base below the railing or fence, m. */
  plinth?: number;
  plinthMaterial?: MaterialRef;
  base?: number;
  use: 'railing' | 'fence' | 'boundary' | 'hedge';
}

export interface Dimension extends EntityBase {
  kind: 'dimension';
  a: Vec2;
  b: Vec2;
  offset: number;
}

export interface TextNote extends EntityBase {
  kind: 'text';
  position: Vec2;
  text: string;
  size: number;
  rotation: number;
  leader?: Vec2;
}

export interface SectionLine extends EntityBase {
  kind: 'section';
  a: Vec2;
  b: Vec2;
  label: string;
  flip?: boolean;
}

export interface Underlay extends EntityBase {
  kind: 'underlay';
  /** Data URL of a scanned plan to trace. */
  image: string;
  position: Vec2;
  /** Metres per image pixel. */
  scale: number;
  rotation: number;
  opacity: number;
  pixelWidth: number;
  pixelHeight: number;
}

export type ServiceType =
  | 'socket' | 'socket-power' | 'switch' | 'light-point' | 'fan-point' | 'exhaust' | 'ac-point' | 'data' | 'tv' | 'bell' | 'db'
  | 'water' | 'hot-water' | 'drain' | 'floor-trap' | 'geyser-point' | 'gas' | 'smoke' | 'camera';

export interface ServicePoint extends EntityBase {
  kind: 'service';
  type: ServiceType;
  position: Vec2;
  z: number;
  rotation: number;
  /** Points that a switch turns on and off. */
  link?: Id[];
  /** The lamp, tap or machine it is for. */
  serves?: Id;
  /** Electricity it is planned for, W. The usual figure of its kind when missing. */
  watts?: number;
  /** Set out by the app, and replaced when it does so again. */
  auto?: boolean;
}

export type Entity =
  | Wall | Opening | Room | Slab | Roof | Stair | Column | Beam | Footing | Item | Railing
  | Dimension | TextNote | SectionLine | Underlay | ServicePoint;

export type EntityKind = Entity['kind'];
export type EntityOf<K extends EntityKind> = Extract<Entity, { kind: K }>;

export type TexturePattern =
  | 'none' | 'plaster' | 'wood' | 'planks' | 'herringbone' | 'chevron' | 'parquet' | 'marble' | 'travertine' | 'granite'
  | 'terrazzo' | 'tile' | 'hex' | 'subway' | 'mosaic' | 'moroccan' | 'checker' | 'brick' | 'stone' | 'ledge' | 'cobble'
  | 'slate' | 'concrete' | 'board-concrete' | 'fabric' | 'linen' | 'velvet' | 'leather' | 'carpet' | 'rug' | 'cane'
  | 'grass' | 'gravel' | 'soil' | 'asphalt' | 'paver' | 'roof-tile' | 'shingle' | 'standing-seam' | 'thatch'
  | 'cladding' | 'corrugated' | 'brushed' | 'hammered' | 'wallpaper' | 'stripe' | 'grasscloth' | 'fluted' | 'water'
  | 'art' | 'books' | 'screen' | 'leaf' | 'bark' | 'image';

export type MaterialCategory =
  | 'paint' | 'wood' | 'stone' | 'tile' | 'metal' | 'glass' | 'fabric' | 'masonry' | 'concrete' | 'roofing'
  | 'ground' | 'wallcovering' | 'plastic' | 'special';

export interface Material {
  id: MaterialRef;
  name: string;
  category: MaterialCategory;
  /** Main colour, #rrggbb. */
  color: string;
  /** Second and third colours used by the pattern. */
  color2?: string;
  color3?: string;
  /** 0 mirror to 1 fully matt. */
  roughness: number;
  metalness: number;
  /** 0 opaque to 1 clear. */
  transmission?: number;
  ior?: number;
  /** Extra clear lacquer layer, 0 to 1. */
  clearcoat?: number;
  /** Soft edge glow of cloth, 0 to 1. */
  sheen?: number;
  /** Emitted light, W/m2/sr relative scale. */
  emission?: number;
  pattern: TexturePattern;
  /** Size of one repeat of the texture, m. */
  scale: number;
  /** Degrees. */
  rotation?: number;
  /** Strength of the relief, 0 to 2. */
  relief?: number;
  /** How much the tone varies from piece to piece, 0 to 1. */
  variation?: number;
  /** Picks one of the variants of a pattern (artworks, rugs, wallpapers) and shuffles the rest. */
  seed?: number;
  /** Data URL for imported textures. */
  image?: string;
  tags?: string[];
  /** Supply and lay cost index in INR per m2. */
  cost?: number;
  /** Kilograms of CO2e per m2. */
  carbon?: number;
}

export interface Site {
  /** Plot boundary. */
  boundary: Vec2[];
  setbacks: { front: number; rear: number; left: number; right: number };
  /** Side the road runs along. */
  roadSide: 'south' | 'north' | 'east' | 'west';
  roadWidth: number;
  ground: MaterialRef;
  surroundings: 'open' | 'suburban' | 'urban' | 'hills' | 'desert' | 'coast';
}

/** Outside finishes shared by the whole house. A wall can still override its own. */
export interface Facade {
  wall: MaterialRef;
  accent: MaterialRef;
  plinth: MaterialRef;
  trim: MaterialRef;
  frame: MaterialRef;
  door: MaterialRef;
  glass: MaterialRef;
}

export interface SunSetting {
  /** Day of the year, 1 to 365. */
  day: number;
  /** Local solar time in hours. */
  hour: number;
}

export type SkyKind = 'clear' | 'hazy' | 'cloudy' | 'overcast' | 'golden' | 'dusk' | 'night' | 'studio';

export interface CameraView {
  id: Id;
  name: string;
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
  levelId?: Id;
  sun?: SunSetting;
  sky?: SkyKind;
  lamps?: boolean;
  /** Stops brighter or darker than the rest of the design. */
  exposure?: number;
  /** Lens aperture diameter in m for depth of field; 0 keeps everything sharp. */
  aperture?: number;
  focus?: number;
  /** Came with a design of the library. The app proposes the same views itself, so lists leave it out. */
  proposed?: boolean;
}

export type FilmMove = 'slide' | 'push' | 'round' | 'rise' | 'look' | 'still';

/** One shot of a film: a view that the camera moves through. */
export interface FilmScene {
  id: Id;
  name: string;
  /** Middle of the movement. `inside` is at eye level in a room. */
  view: Omit<CameraView, 'id' | 'name' | 'proposed'> & { inside: boolean };
  move: FilmMove;
  /** 0 to 1. */
  strength: number;
  /** The other way round: out instead of in, from right to left. */
  back?: boolean;
  seconds: number;
  /** Hour at the end, when time passes in this scene. It starts at the hour of its view. */
  until?: number;
}

/** The house's film. */
export interface Film {
  scenes: FilmScene[];
  /** Shown at the start. The name of the house when left out, nothing when empty. */
  title?: string;
}

export interface StructureSettings {
  system: 'rcc-frame' | 'steel-frame';
  /** Characteristic strength, MPa: of cubes with the Indian codes, of cylinders with the others. */
  concrete: number;
  /** Yield strength of the bars, MPa. */
  steel: number;
  /** Safe bearing capacity of the soil, kN/m2. */
  soil: number;
  /** What the ground does to an earthquake. */
  ground: 'hard' | 'medium' | 'soft';
  /** Underside of the footings below ground level, m. */
  foundingDepth: number;
  seismicZone: 'II' | 'III' | 'IV' | 'V' | 'none';
  /** Bars detailed so that the frame bends without breaking in an earthquake. */
  ductile: boolean;
  /** Basic wind speed, m/s. */
  wind: number;
  terrain: 'open' | 'country' | 'suburb' | 'city';
  /** kN/m2 */
  liveFloor: number;
  liveRoof: number;
  finishes: number;
  /** Longest span to aim for when the frame is set out, m. */
  maxSpan: number;
  /** Smallest side of a column, m. */
  columnMin: number;
  /** Sizes of beams and columns go up in steps of 10 cm (few sizes, few moulds; also when left out) or of 5 cm (least concrete). */
  sizes?: 'few' | 'exact';
  /** Outline of the walls and slabs when the structure was last set out. */
  setOutFor?: string;
}

export interface ProjectMeta {
  client: string;
  designer: string;
  address: string;
  number: string;
  notes: string;
  createdAt: string;
  modifiedAt: string;
}

export interface ProjectSettings {
  units: UnitSystem;
  currency: CurrencyCode;
  codes: CodeSet;
  /** Degrees clockwise from the top of the plan to true north. */
  north: number;
  place: { name: string; lat: number; lon: number };
  sun: SunSetting;
  sky: SkyKind;
  /** Stops brighter or darker than the camera would choose. */
  exposure: number;
  look: 'auto' | 'natural' | 'punchy' | 'soft' | 'mono';
  grid: number;
  /** Lamps lit in the live view. */
  lamps: boolean;
  /** People who live here. Guessed from the bedrooms when missing. */
  people?: number;
  /** Insulation on the flat roofs, m. */
  roofInsulation?: number;
  /** What the plot allows, when the user has looked it up: built-up area over plot area, share of the plot and height in m. */
  limits?: { far?: number; coverage?: number; height?: number };
}

export interface SheetSettings {
  size: 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'ARCH-B' | 'ARCH-C' | 'ARCH-D';
  style: 'ink' | 'blueprint' | 'colour';
  /** Sheet ids switched off by the user. */
  excluded: string[];
  revision: string;
  /** Scales fixed by the user, by sheet id: 100 means 1:100. Others are chosen to fit. */
  scales?: Record<string, number>;
  /** Furniture on sections and room walls. */
  furniture?: boolean;
  /** Trees and shrubs on elevations. */
  plants?: boolean;
  /** Dark cut walls instead of hatched ones. */
  solid?: boolean;
  /** Own notes, printed on every sheet. */
  notes?: string;
}

export interface DesignInfo {
  /** Library design this project started from. */
  id?: string;
  tier?: Tier;
  interiorStyle?: string;
  facadeStyle?: string;
  /** Colour scheme of the facade style. */
  facadeScheme?: number;
}

export interface Project {
  format: 1;
  id: Id;
  name: string;
  meta: ProjectMeta;
  settings: ProjectSettings;
  design: DesignInfo;
  site: Site;
  facade: Facade;
  levels: Level[];
  entities: Record<Id, Entity>;
  materials: Record<Id, Material>;
  /** Imported models and images, base64, keyed by id. */
  assets: Record<Id, { name: string; mime: string; data: string }>;
  cameras: CameraView[];
  film?: Film;
  structure: StructureSettings;
  /** Wiring and water. `setOutFor` says for which rooms and furniture the app set out the points. */
  services?: { setOutFor?: string };
  sheets: SheetSettings;
  /** Unit rates edited by the user, keyed by cost item. */
  rates: Record<string, number>;
}
