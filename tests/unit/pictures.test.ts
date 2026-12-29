import { describe, expect, it } from 'vitest';
import designs from '@/data/designs.json';
import { floorCamera, houseCamera, roundCamera, showRooms } from '@/design/cameras';
import { makeDesign } from '@/design/generate';
import { levelGeom } from '@/geometry/level';
import { pointInRegion } from '@/geometry/polygon';
import { markPanorama, reduce } from '@/render/develop.worker';
import { type Shot, fovOf, lensOf, straighten } from '@/render/lens';
import { DEFAULT_GRADE, develop, developed } from '@/render/tonemap';
import { HOURS, asSaved, framingOf, inLightOf, isFloor, lightAt, viewsOf } from '@/ui/render/views';

const house = makeDesign((designs as unknown as Parameters<typeof makeDesign>[0][]).find((d) => d.id === 'h024')!)!;

/** Where a point lands in the picture: 0 in the middle, 1 at the top and right edges. `ahead` is its distance along the view. */
function project(v: Shot, p: readonly number[], aspect: number, shift = 0): { x: number; y: number; ahead: number } {
  const sub = (a: readonly number[], b: readonly number[]): number[] => a.map((x, i) => x - b[i]!);
  const dot = (a: number[], b: number[]): number => a.reduce((s, x, i) => s + x * b[i]!, 0);
  const unit = (a: number[]): number[] => a.map((x) => x / Math.hypot(...a));
  const f = unit(sub(v.target, v.position));
  const r = unit([-f[2]!, 0, f[0]!]);
  const u = [r[1]! * f[2]! - r[2]! * f[1]!, r[2]! * f[0]! - r[0]! * f[2]!, r[0]! * f[1]! - r[1]! * f[0]!];
  const d = sub(p, v.position);
  const k = Math.tan((v.fov * Math.PI) / 360);
  const ahead = dot(d, f);
  return { x: dot(d, r) / ahead / k / aspect, y: dot(d, u) / ahead / k - shift, ahead };
}

describe('lens', () => {
  const v: Shot = { position: [0, 2, 0], target: [0, 3.5, -10], fov: 40, focus: 10, aperture: 0.02 };

  it('keeps upright edges upright and the middle in the middle', () => {
    const { view, shift } = straighten(v);
    expect(view.target[1]).toBeCloseTo(view.position[1], 6);
    const [low, high] = [project(view, [3, 0, -10], 1.5, shift), project(view, [3, 6, -10], 1.5, shift)];
    expect(low.x).toBeCloseTo(high.x, 6);
    expect(project(view, v.target, 1.5, shift).y).toBeCloseTo(0, 6);
    // What was sharp stays sharp.
    expect(view.focus!).toBeCloseTo(10 * Math.cos(Math.atan2(1.5, 10)), 4);
  });

  it('changes smoothly into an ordinary view when the camera is tilted a lot', () => {
    const at = (tilt: number): { shift: number; rest: number } => {
      const s = straighten({ ...v, target: [0, 2 + Math.tan(tilt) * 10, -10] });
      return { shift: s.shift, rest: Math.atan2(s.view.target[1] - 2, 10) };
    };
    expect(at(-1).shift).toBe(0);
    let last = at(-0.3);
    for (let t = -0.3; t > -0.9; t -= 0.01) {
      const now = at(t);
      expect(Math.abs(now.rest - last.rest)).toBeLessThan(0.06);
      last = now;
    }
  });

  it('counts focal length as photographers do', () => {
    expect(lensOf(fovOf(35))).toBeCloseTo(35, 6);
    expect(fovOf(24)).toBeCloseTo(53.1, 1);
  });
});

describe('developing', () => {
  const light = Float32Array.from({ length: 300 }, (_, i) => 0.05 + (i % 3) * 0.1 + Math.floor(i / 60) * 0.1);
  const mean = (g: Partial<typeof DEFAULT_GRADE>): number[] => {
    const px = develop(light, 10, 10, developed({ ...DEFAULT_GRADE, glow: 0, corners: 0, ...g }, 0, true));
    const s = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) s[k]! += px[i + k]! / 100;
    return s;
  };

  it('follows every setting', () => {
    const [r, , b] = mean({}) as [number, number, number];
    const warm = mean({ warmth: 1 }) as [number, number, number];
    expect(warm[0]).toBeGreaterThan(r);
    expect(warm[2]).toBeLessThan(b);
    expect(mean({ brightness: 1 })[1]).toBeGreaterThan(mean({})[1]!);
    const grey = mean({ look: 'mono' }) as [number, number, number];
    expect(Math.abs(grey[0] - grey[2])).toBeLessThan(1);
    const dull = mean({ colour: 0.5 }) as [number, number, number];
    expect(dull[2] - dull[0]).toBeLessThan(b - r);
    const spread = (g: Partial<typeof DEFAULT_GRADE>): number => {
      const px = develop(light, 10, 10, developed({ ...DEFAULT_GRADE, glow: 0, corners: 0, ...g }, 0, true));
      return Math.log(px[391]! + 1) - Math.log(px[1]! + 1) || Math.log(px[393]! + 1) - Math.log(px[1]! + 1);
    };
    expect(spread({ contrast: 1.4 })).toBeGreaterThan(spread({ contrast: 0.8 }));
  });

  it("starts from the design's own look and brightness", () => {
    const o = developed(DEFAULT_GRADE, 2, false, { look: 'mono', exposure: 0.5 });
    expect((o.look as { sat: number }).sat).toBe(0);
    expect(o.exposure).toBeCloseTo(3.1, 6);
    expect((developed({ ...DEFAULT_GRADE, look: 'soft' }, 2, false, { look: 'mono', exposure: 0 }).look as { sat: number }).sat).toBe(1);
  });

  it('shrinks light without changing how bright it is', () => {
    const big = new Float32Array(400 * 200 * 3).map((_, i) => (i % 7) + 1);
    const s = reduce(big, 400, 200, 150);
    expect([s.width, s.height]).toEqual([133, 66]);
    const avg = (a: Float32Array | Float16Array): number => Array.from(a).reduce((t, x) => t + x, 0) / a.length;
    expect(avg(s.light)).toBeCloseTo(avg(big), 1);
    expect(reduce(big, 400, 200, 400).light).toBe(big);
  });

  it('marks all-round pictures so that phones turn them', () => {
    const out = markPanorama(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]), 4096, 2048);
    expect([...out.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe1]);
    const length = (out[4]! << 8) | out[5]!;
    // The next segment starts right after the note.
    expect([...out.subarray(4 + length)]).toEqual([0xff, 0xe0, 1, 2]);
    expect(new TextDecoder().decode(out)).toContain('FullPanoWidthPixels="4096"');
  });
});

describe('views for pictures', () => {
  const groups = viewsOf(house);
  const all = groups.flatMap((g) => g.items);

  it('offers the outside, the rooms and the floors, each by a name of its own', () => {
    expect(groups.map((g) => g.id)).toEqual(['outside', 'rooms', 'floors']);
    expect(new Set(all.map((e) => e.title)).size).toBe(all.length);
    for (const e of all) for (const round of [false, true]) {
      const f = framingOf(house, e.key, 16 / 9, round && !isFloor(e.key));
      expect(f, e.key).not.toBeNull();
      expect([...f!.position, ...f!.target, f!.fov].every(Number.isFinite), e.key).toBe(true);
    }
    expect(framingOf(house, 'room:gone', 1.5, false)).toBeNull();
  });

  it('shows the whole plot before anything is built, and later the whole house', () => {
    const empty = { ...house, entities: {} };
    for (const aspect of [0.5, 16 / 9]) {
      const v = houseCamera(empty, 'corner', aspect, aspect < 1);
      for (const q of empty.site.boundary) {
        const p = project(v, [q.x, 0, -q.y], aspect);
        expect(p.ahead).toBeGreaterThan(0);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(1);
      }
      const h = houseCamera(house, 'corner', aspect, aspect < 1);
      for (const r of levelGeom(house, house.levels[0]!.id).footprint) for (const q of r.outer) expect(Math.abs(project(h, [q.x, 0, -q.y], aspect).x)).toBeLessThan(1);
    }
  });

  it('fits a whole floor into the picture, whatever its shape', () => {
    for (const l of house.levels) for (const aspect of [16 / 9, 1, 9 / 16]) {
      const v = floorCamera(house, l.id, aspect);
      for (const r of levelGeom(house, l.id).footprint) for (const q of r.outer) for (const y of [l.elevation, l.elevation + l.height]) {
        const p = project(v, [q.x, y, -q.y], aspect);
        expect(p.ahead).toBeGreaterThan(0);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(1);
      }
    }
  });

  it('calls every view after its own room, and no two alike', () => {
    const names = house.cameras.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    const rooms = Object.values(house.entities).flatMap((e) => (e.kind === 'room' ? [e.name] : []));
    for (const c of house.cameras) if (c.levelId) expect(rooms, c.name).toContain(c.name.replace(/ \d+$/, '').replace(/^Bedroom$/, c.name));
  });

  it('stands inside the room for a picture all round', () => {
    for (const r of showRooms(house)) {
      const v = roundCamera(house, r.levelId, r.id)!;
      const g = levelGeom(house, r.levelId).rooms.find((q) => q.room?.id === r.id)!;
      expect(pointInRegion({ x: v.position[0], y: -v.position[2] }, g.region), r.name).toBe(true);
    }
  });

  it('gives a view light of its own without touching the design', () => {
    expect(inLightOf(house, {})).toBe(house);
    const before = JSON.stringify(house.settings);
    for (const { id } of HOURS) {
      const l = lightAt(house, id);
      expect(inLightOf(house, l).settings).toMatchObject(l);
    }
    expect(JSON.stringify(house.settings)).toBe(before);
    expect(lightAt(house, 'morning').sun.hour).toBeLessThan(12);
    expect(lightAt(house, 'night').lamps).toBe(true);
  });

  it('comes back from the design as it was saved', () => {
    const f = { ...framingOf(house, `room:${showRooms(house)[0]!.id}`, 1.5, false)!, ...lightAt(house, 'dusk'), aperture: 0.03, focus: 3 };
    const p = { ...house, cameras: [...house.cameras, { ...asSaved(f), id: 'mine', name: 'Mine' }] };
    expect(framingOf(p, 'saved:mine', 1.5, false)).toEqual(f);
    expect(viewsOf(p)[0]!.items.map((e) => e.name)).toEqual(['Mine']);
  });
});
