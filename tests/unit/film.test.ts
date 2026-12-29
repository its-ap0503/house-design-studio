import { describe, expect, it } from 'vitest';
import { roomCamera, showRooms } from '@/design/cameras';
import { makeDesign } from '@/design/generate';
import designs from '@/data/designs.json';
import { levelGeom } from '@/geometry/level';
import { pointInRegion } from '@/geometry/polygon';
import type { FilmMove, FilmScene } from '@/model/types';
import { Script, between, dayLong, keysOf, lightOf, poseAt, roomToMove, tour } from '@/render/film';
import { imitated } from '@/render/gpu/imitated';
import { type Packet, writeMp4 } from '@/render/mp4';
import { sunHours } from '@/render/sky';
import { cardName } from '@/view3d/filmview';

const house = makeDesign((designs as unknown as Parameters<typeof makeDesign>[0][]).find((d) => d.id === 'h024')!)!;
const scene = (view: FilmScene['view'], over: Partial<FilmScene> = {}): FilmScene => ({ id: 's', name: 'Scene', view, move: 'slide', strength: 0.5, seconds: 4, ...over });
const rooms = showRooms(house).map((r) => ({ ...r, view: { ...roomCamera(house, r.levelId, r.id)!, inside: true, levelId: r.levelId } }));

describe('film', () => {
  it('keeps the camera in the room and off the walls, however far it is to move', () => {
    for (const r of rooms) for (const move of ['slide', 'push', 'round', 'rise'] as FilmMove[]) {
      const s = scene(r.view, { move, strength: 1 });
      const span = roomToMove(house, s);
      expect(span[1] - span[0]).toBeLessThanOrEqual(1.0001);
      const lg = levelGeom(house, r.levelId);
      const first = lg.rooms.find((g) => pointInRegion({ x: r.view.position[0], y: -r.view.position[2] }, g.region));
      for (let k = 0; k <= 1; k += 0.05) {
        const { position: [x, y, z] } = poseAt(s, k, span);
        const now = lg.rooms.find((g) => pointInRegion({ x, y: -z }, g.region));
        expect(now, `${r.name}, ${move} at ${k.toFixed(2)}`).toBeDefined();
        expect(y).toBeGreaterThan(lg.level.elevation);
        expect(y).toBeLessThan(lg.level.elevation + lg.clearHeight);
      }
      expect(first).toBeDefined();
    }
  });

  it('starts and stops softly, and runs backwards when asked to', () => {
    const s = scene(rooms[0]!.view, { move: 'push' });
    const at = (k: number, q = s): number => Math.hypot(...poseAt(q, k, [-0.5, 0.5]).position.map((v, i) => v - poseAt(q, 0, [-0.5, 0.5]).position[i]!));
    expect(at(0.02) / at(1)).toBeLessThan(0.01);
    expect(1 - at(0.98) / at(1)).toBeLessThan(0.01);
    const back = { ...s, back: true };
    poseAt(back, 0, [-0.5, 0.5]).position.forEach((v, i) => expect(v).toBeCloseTo(poseAt(s, 1, [-0.5, 0.5]).position[i]!, 6));
  });

  it('counts frames so that scenes overlap while they melt', () => {
    const s = scene(rooms[0]!.view);
    const f = new Script([s, { ...s, seconds: 3 }, { ...s, seconds: 5 }], 30, 0.8);
    expect(f.fade).toBe(24);
    expect(f.frames).toBe(120 + 90 + 150 - 2 * 24);
    expect(f.at(0)).toEqual({ scene: 0, k: 0 });
    expect(f.at(f.frames - 1)).toEqual({ scene: 2, k: 1 });
    // Three scenes never overlap, and a single one does not fade.
    expect(new Script([{ ...s, seconds: 1 }, s], 30, 5).fade).toBe(10);
    expect(new Script([s], 30, 1).fade).toBe(0);
  });

  it('lets the sun go round, with lamps after sunset and keys close together when it is low', () => {
    const s = dayLong(house, 'House', { ...rooms[0]!.view, inside: false });
    const { set, rise } = sunHours(house.settings.place.lat, house.settings.sun.day)!;
    const hours = Array.from({ length: 101 }, (_, i) => lightOf(house, s, i / 100).project.settings);
    for (let i = 1; i < hours.length; i++) expect(hours[i]!.sun.hour).toBeGreaterThan(hours[i - 1]!.sun.hour);
    expect(hours[0]!.sun.hour).toBeCloseTo(rise - 0.1, 5);
    expect(hours[100]!.sun.hour).toBeCloseTo(s.until!, 5);
    expect(hours[50]!.lamps).toBe(false);
    expect(hours[100]!.lamps).toBe(true);
    // Sunset is not over in a blink.
    expect(hours.filter((h) => h.sun.hour > set - 0.2).length).toBeGreaterThan(12);
    const keys = keysOf(house, s);
    expect(keys[0]).toBeCloseTo(0, 6);
    expect(keys.at(-1)).toBeCloseTo(1, 6);
    for (let i = 1; i < keys.length; i++) expect(keys[i]!).toBeGreaterThan(keys[i - 1]!);
    // Lamps never change between two keys that are far apart, or their light would creep in.
    const flip = keys.findIndex((k, i) => i > 0 && !lightOf(house, s, keys[i - 1]!).project.settings.lamps && lightOf(house, s, k).project.settings.lamps);
    expect(keys[flip]! - keys[flip - 1]!).toBeLessThan(0.02);
  });

  it('also runs time backwards', () => {
    const s = scene({ ...rooms[0]!.view, sun: { day: 80, hour: 20 } }, { until: 5 });
    const keys = keysOf(house, s);
    expect(keys[0]).toBeCloseTo(0, 6);
    expect(keys.at(-1)).toBeCloseTo(1, 6);
    for (let i = 1; i < keys.length; i++) expect(keys[i]!).toBeGreaterThan(keys[i - 1]!);
    expect(lightOf(house, s, 1).project.settings.sun.hour).toBeCloseTo(5, 5);
  });

  it('finds the place between keys', () => {
    expect(between([0, 0.25, 1], 0.1)).toEqual([0, 0.4]);
    expect(between([0, 0.25, 1], 1)).toEqual([1, 1]);
    expect(between([0], 0.5)).toEqual([0, 0]);
  });

  it('proposes a tour that begins and ends outside and shows no kind of room twice', () => {
    const t = tour(house, 16 / 9);
    expect(t[0]!.view.inside).toBe(false);
    expect(t.at(-1)!.view.lamps).toBe(true);
    expect(t.length).toBeGreaterThan(4);
    expect(t.filter((s) => /^(bedroom|guest|children)/i.test(s.name)).length).toBeLessThanOrEqual(1);
    expect(new Set(t.map((s) => s.id)).size).toBe(t.length);
  });
});

/** Boxes of an MP4 file, one level deep. */
function boxes(b: Uint8Array, from = 0, to = b.length): { name: string; at: number; end: number }[] {
  const v = new DataView(b.buffer, b.byteOffset);
  const out = [];
  for (let o = from; o < to; o += v.getUint32(o)) out.push({ name: String.fromCharCode(...b.subarray(o + 4, o + 8)), at: o + 8, end: o + v.getUint32(o) });
  return out;
}

describe('name of the graphics card', () => {
  it('leaves out what only drivers care about', () => {
    expect(cardName('ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU (0x000028E1) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 4050 Laptop GPU');
    expect(cardName('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('Intel Iris Xe Graphics');
    expect(cardName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe('Processor');
    // What Windows says on a PC without a card: once for the 3D view, once for tracing pictures.
    expect(cardName('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('Processor');
    expect(imitated('microsoft warp ')).toBe(true);
    expect(imitated('nvidia lovelace ')).toBe(false);
    expect(cardName('AMD Radeon RX 6600')).toBe('AMD Radeon RX 6600');
  });
});

describe('MP4 file', () => {
  const packets: Packet[] = [0, 2, 1, 3].map((at, i) => ({ at, key: i === 0, bytes: Uint8Array.from({ length: 10 + i }, () => 100 + i) }));
  const file = writeMp4({ codec: 'avc1.640028', width: 1280, height: 720, fps: 30, description: Uint8Array.of(1, 100, 0, 40) }, packets);
  const inside = (path: string[]): { at: number; end: number } => path.reduce((b, name) => boxes(file, b.at, b.end).find((q) => q.name === name)!, { at: 0, end: file.length });

  it('puts what players need first, and says where the pictures are', () => {
    expect(boxes(file).map((b) => b.name)).toEqual(['ftyp', 'moov', 'mdat']);
    const stbl = ['moov', 'trak', 'mdia', 'minf', 'stbl'];
    const v = new DataView(file.buffer);
    const at = v.getUint32(inside([...stbl, 'stco']).at + 8);
    expect(file[at]).toBe(100);
    expect(at).toBe(inside(['mdat']).at);
    const sizes = inside([...stbl, 'stsz']);
    expect([0, 1, 2, 3].map((i) => v.getUint32(sizes.at + 12 + i * 4))).toEqual([10, 11, 12, 13]);
    // Only the first can be shown by itself.
    const keys = inside([...stbl, 'stss']);
    expect([v.getUint32(keys.at + 4), v.getUint32(keys.at + 8)]).toEqual([1, 1]);
  });

  it('notes frames that are shown in another order than they are stored', () => {
    const v = new DataView(file.buffer);
    const b = inside(['moov', 'trak', 'mdia', 'minf', 'stbl', 'ctts']);
    const n = v.getUint32(b.at + 4);
    const shift = Array.from({ length: n }, (_, i) => [v.getUint32(b.at + 8 + i * 8), v.getInt32(b.at + 12 + i * 8)]);
    expect(shift).toEqual([[1, 0], [1, 1000], [1, -1000], [1, 0]]);
  });
});
