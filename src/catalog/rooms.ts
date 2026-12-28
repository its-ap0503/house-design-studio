import type { MaterialRef, RoomType } from '@/model/types';

/** What the app knows about each kind of room. */
export interface RoomSpec {
  type: RoomType;
  label: string;
  /** Tint on coloured plans. */
  tint: string;
  /** Counts as a room to live in for area, daylight and air rules. */
  habitable: boolean;
  /** Has water on the floor. */
  wet: boolean;
  /** Open to the air. */
  outdoor?: boolean;
  /** Smallest comfortable area, m2, and width, m. */
  minArea: number;
  minWidth: number;
  /** Light to aim for in the evening, lux. */
  lux: number;
  /** Finishes for a new room of this kind. */
  floor: MaterialRef;
  wall: MaterialRef;
  ceiling: MaterialRef;
  dado?: { height: number; material: MaterialRef };
}

const W = 'paint:#f3f0ea:matt';
const R = (
  type: RoomType, label: string, tint: string, habitable: boolean, wet: boolean, minArea: number, minWidth: number, lux: number,
  floor: MaterialRef, wall: MaterialRef = 'paint:#f2ede2:matt', extra: Partial<RoomSpec> = {},
): RoomSpec => ({ type, label, tint, habitable, wet, minArea, minWidth, lux, floor, wall, ceiling: W, ...extra });

export const ROOM_SPECS: readonly RoomSpec[] = [
  R('living', 'Living room', '#f3dfc1', true, false, 12, 3, 200, 'tile-ivory'),
  R('dining', 'Dining', '#f6e3b4', true, false, 9, 2.7, 200, 'tile-ivory'),
  R('kitchen', 'Kitchen', '#f8d9b0', true, true, 6, 2.1, 400, 'tile-antiskid', undefined, { dado: { height: 1.5, material: 'subway-white' } }),
  R('master', 'Master bedroom', '#cfdcec', true, false, 13, 3.3, 150, 'oak-plank'),
  R('bedroom', 'Bedroom', '#d8e3ef', true, false, 9.5, 2.7, 150, 'tile-ivory'),
  R('kids', "Children's room", '#dfe3f4', true, false, 9.5, 2.7, 200, 'oak-pale-plank'),
  R('guest', 'Guest bedroom', '#d5e0e4', true, false, 9.5, 2.7, 150, 'tile-ivory'),
  R('bath', 'Bathroom', '#c5e3e4', false, true, 2.8, 1.35, 200, 'tile-antiskid', undefined, { dado: { height: 2.1, material: 'tile-white' } }),
  R('powder', 'Powder room', '#cde7e4', false, true, 1.4, 1, 200, 'tile-antiskid', undefined, { dado: { height: 1.2, material: 'tile-white' } }),
  R('foyer', 'Foyer', '#efe3d3', false, false, 2.5, 1.5, 150, 'tile-ivory'),
  R('corridor', 'Passage', '#efebe3', false, false, 1, 0.95, 100, 'tile-ivory'),
  R('study', 'Study', '#dfe5cf', true, false, 7, 2.4, 400, 'oak-plank'),
  R('pooja', 'Pooja room', '#fbe4c8', false, false, 1.4, 1.1, 150, 'marble-makrana'),
  R('utility', 'Utility', '#dcdfe0', false, true, 2, 1.2, 200, 'kota'),
  R('store', 'Store', '#e0ddd6', false, false, 1.5, 1.1, 100, 'tile-ivory'),
  R('garage', 'Garage', '#d9d9d9', false, false, 15, 2.8, 100, 'concrete-polished'),
  R('balcony', 'Balcony', '#d9ead0', false, true, 2, 1.1, 50, 'deck-teak', undefined, { outdoor: true }),
  R('terrace', 'Terrace', '#dcebd2', false, true, 8, 2, 50, 'kota', undefined, { outdoor: true }),
  R('verandah', 'Verandah', '#e2edd4', false, true, 5, 1.8, 50, 'kota', undefined, { outdoor: true }),
  R('courtyard', 'Courtyard', '#cfe6c1', false, true, 4, 2, 50, 'kota', undefined, { outdoor: true }),
  R('stair', 'Staircase', '#e8e6e1', false, false, 5, 2, 100, 'tile-ivory'),
  R('lift', 'Lift', '#d3d3d3', false, false, 1.4, 1.1, 100, 'granite-black'),
  R('dressing', 'Dressing', '#e4dcea', false, false, 3, 1.6, 200, 'oak-plank'),
  R('family', 'Family lounge', '#f1e0cb', true, false, 10, 3, 200, 'oak-plank'),
  R('theatre', 'Home theatre', '#cbc7d8', true, false, 15, 3.5, 100, 'carpet-grey'),
  R('gym', 'Gym', '#dbe6d9', true, false, 10, 3, 300, 'rubber'),
  R('library', 'Library', '#e2dcc6', true, false, 9, 2.7, 300, 'walnut-plank'),
  R('bar', 'Bar', '#e6d3c4', false, false, 5, 2, 100, 'walnut-plank'),
  R('other', 'Room', '#ececec', true, false, 6, 2.1, 200, 'tile-ivory'),
];

const BY_TYPE = new Map(ROOM_SPECS.map((r) => [r.type, r]));
export const roomSpec = (t: RoomType): RoomSpec => BY_TYPE.get(t) ?? BY_TYPE.get('other')!;
export const isBedroom = (t: RoomType): boolean => t === 'bedroom' || t === 'master' || t === 'kids' || t === 'guest';
