import { describe, expect, it } from 'vitest';
import { computeLevel, openPlan } from '@/geometry/level';
import { regionArea } from '@/geometry/polygon';
import type { Level, Opening, Room, Vec2, Wall } from '@/model/types';

const level: Level = { id: 'L0', name: 'Ground', elevation: 0, height: 3, slab: 0.15 };
let n = 0;
const wall = (ax: number, ay: number, bx: number, by: number, thickness = 0.2, extra: Partial<Wall> = {}): Wall => ({
  kind: 'wall', id: `w${n++}`, levelId: 'L0', a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness,
  role: 'exterior', structural: true, assembly: 'brick-230', ...extra,
});
const box = (x: number, y: number, w: number, d: number, t = 0.2) => [
  wall(x, y, x + w, y, t), wall(x + w, y, x + w, y + d, t), wall(x + w, y + d, x, y + d, t), wall(x, y + d, x, y, t),
];
const room = (id: string, seed: Vec2): Room => ({
  kind: 'room', id, levelId: 'L0', seed, name: id, roomType: 'other', floor: 'f', wall: 'w', ceiling: 'c',
});
const none: Opening[] = [];

describe('room detection', () => {
  it('finds one room with its net area inside a rectangle of walls', () => {
    const g = computeLevel(level, 2.85, box(0, 0, 5, 4), none, [room('r', { x: 1, y: 1 })]);
    expect(g.rooms).toHaveLength(1);
    expect(g.rooms[0]!.area).toBeCloseTo(4.8 * 3.8, 3);
    expect(g.rooms[0]!.id).toBe('r');
    expect(regionArea(g.footprint[0]!)).toBeCloseTo(5.2 * 4.2, 3);
  });

  it('splits a room at a T junction and keeps both areas right', () => {
    const g = computeLevel(level, 2.85, [...box(0, 0, 6, 4), wall(2, 0, 2, 4, 0.1)], none, []);
    const areas = g.rooms.map((r) => r.area).sort((a, b) => a - b);
    expect(areas).toHaveLength(2);
    expect(areas[0]).toBeCloseTo((2 - 0.1 - 0.05) * 3.8, 3);
    expect(areas[1]).toBeCloseTo((4 - 0.1 - 0.05) * 3.8, 3);
  });

  it('still closes a room when a wall stops at the face instead of the centre line', () => {
    const g = computeLevel(level, 2.85, [...box(0, 0, 6, 4), wall(3, 0.1, 3, 3.9, 0.1)], none, []);
    expect(g.rooms).toHaveLength(2);
  });

  it('treats a free-standing block of walls as a hole in the room around it', () => {
    const g = computeLevel(level, 2.85, [...box(0, 0, 8, 8), ...box(3, 3, 2, 2)], none, []);
    const areas = g.rooms.map((r) => r.area).sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(1.8 * 1.8, 3);
    expect(areas[1]).toBeCloseTo(7.8 * 7.8 - 2.2 * 2.2, 3);
  });

  it('splits open space along a divider without building a wall', () => {
    const g = computeLevel(level, 2.85, [...box(0, 0, 8, 4), wall(4, 0, 4, 4, 0.1, { role: 'divider' })], none, []);
    expect(g.rooms).toHaveLength(2);
    expect(g.groups.flatMap((x) => x.faces).some((f) => Math.abs(f.p0.x - 4) < 0.1 && Math.abs(f.p1.x - 4) < 0.1)).toBe(false);
  });

  it('knows which rooms are open to each other', () => {
    const line = { role: 'divider' } as const;
    const walls = [...box(0, 0, 12, 4), wall(3, 0, 3, 4, 0.1, line), wall(6, 0, 6, 4, 0.1, line), wall(9, 0, 9, 4, 0.1)];
    const g = computeLevel(level, 2.85, walls, none, [room('hall', { x: 1, y: 2 }), room('dining', { x: 4, y: 2 }), room('kitchen', { x: 7, y: 2 }), room('bath', { x: 10, y: 2 })]);
    expect([...openPlan(g, 'hall')].sort()).toEqual(['dining', 'hall', 'kitchen']);
    expect([...openPlan(g, 'bath')]).toEqual(['bath']);
  });

  it('handles walls that meet at an angle', () => {
    const pts = [[0, 0], [6, 0], [8, 3], [6, 6], [0, 6]] as const;
    const walls = pts.map((p, i) => wall(p[0], p[1], pts[(i + 1) % pts.length]![0], pts[(i + 1) % pts.length]![1]));
    const g = computeLevel(level, 2.85, walls, none, []);
    expect(g.rooms).toHaveLength(1);
    expect(g.rooms[0]!.region.outer).toHaveLength(5);
  });
});

describe('wall faces', () => {
  it('assigns every face to a wall and a side, and covers the whole outline', () => {
    const walls = [...box(0, 0, 6, 4), wall(2, 0, 2, 4, 0.1)];
    const g = computeLevel(level, 2.85, walls, none, [room('a', { x: 1, y: 2 }), room('b', { x: 4, y: 2 })]);
    const faces = g.groups.flatMap((x) => x.faces);
    const total = faces.reduce((s, f) => s + Math.hypot(f.p1.x - f.p0.x, f.p1.y - f.p0.y), 0);
    const expected = 2 * (6.2 + 4.2) + 2 * (1.85 + 3.8) + 2 * (3.85 + 3.8);
    expect(total).toBeCloseTo(expected, 2);
    expect(faces.every((f) => f.side !== 'cap')).toBe(true);
    expect(new Set(faces.map((f) => f.space))).toEqual(new Set(['a', 'b', 'outside']));
  });
});
