import { material } from '@/catalog/materials';
import { buildOpening, openingMaterials, openingShape, openingStyle } from '@/catalog/openings';
import { type LevelGeom, type RoomGeom, type WallFace, type WallGeom, levelGeom, topSlabOf } from '@/geometry/level';
import {
  type Region, bounds, ccw, innerPoint, intersect, offsetRegions, orientedRect, pointInRegion, rectRing, region, simplifyRing, subtract, unionRegions, unionRings,
} from '@/geometry/polygon';
import { add, clamp, cross, dist, dot, fromAngle, mad, mul, norm, perp, rad, sub } from '@/geometry/vec';
import { edgeDepth } from '@/structure/footings';
import type {
  Beam, CeilingDesign, Column, Entity, Footing, Id, Item, Level, MaterialRef, Opening, Project, Railing, Roof, Room, Slab, Stair, Vec2, Vec3,
} from '@/model/types';
import { MeshBuilder } from './mesh';
import { type Chunk, PartSet, flat } from './parts';
import { buildPlates } from './plates';
import { buildRailing, railingMaterials } from './railing';
import { gutterPipes } from './gutters';
import { buildRoof, roofBase } from './roofs';
import { fenced } from './site';
import { buildStair, prism, stairLayout, stairMaterials } from './stairs';
import { GROUND_USES, lowestLevel, slabTop, supportHeight } from './support';

const WHITE = 'paint:#f3f0ea:matt';

/** Everything the parts of a house need to know about their surroundings, worked out once per build. */
export interface HouseContext {
  project: Project;
  levels: Level[];
  geoms: LevelGeom[];
  /** Holes in the floor of each level, plus one entry for the slab that closes the top. */
  voids: Region[][];
  /** Slab outline at each floor, plus the top slab. */
  slabs: Region[][];
  byKind: { [K in Entity['kind']]: Extract<Entity, { kind: K }>[] };
}

export function roomAt(geom: LevelGeom, id: string): Room | null {
  return geom.rooms.find((r) => r.id === id)?.room ?? null;
}

/** Swaps references into the outside palette for the real material. */
export function resolveRef(project: Project, ref: MaterialRef): MaterialRef {
  if (!ref.startsWith('facade:')) return ref;
  return project.facade[ref.slice(7) as keyof Project['facade']] ?? project.facade.wall;
}

/** Which finish a wall face shows, from most to least specific choice. */
export function faceFinish(project: Project, geom: LevelGeom, face: WallFace): MaterialRef {
  const wall = geom.walls.get(face.wallId)!.wall;
  const own = face.side === 'left' ? wall.finishLeft : face.side === 'right' ? wall.finishRight : undefined;
  if (own) return resolveRef(project, own);
  if (face.space === 'outside' || wall.role === 'parapet') return project.facade.wall;
  const room = roomAt(geom, face.space);
  if (!room) return WHITE;
  if (room.accent && room.accentWalls?.includes(wall.id)) return resolveRef(project, room.accent);
  return resolveRef(project, room.wall);
}

export function houseContext(project: Project): HouseContext {
  const byKind = {
    wall: [], opening: [], room: [], slab: [], roof: [], stair: [], column: [], beam: [], footing: [], item: [], railing: [],
    dimension: [], text: [], section: [], underlay: [], service: [],
  } as unknown as HouseContext['byKind'];
  for (const id in project.entities) {
    const e = project.entities[id]!;
    (byKind[e.kind] as Entity[]).push(e);
  }
  const levels = [...project.levels].sort((a, b) => a.elevation - b.elevation);
  const geoms = levels.map((l) => levelGeom(project, l.id));
  const voids: Region[][] = [];
  const slabs: Region[][] = [];
  for (let i = 0; i <= levels.length; i++) {
    const cuts: Vec2[][] = [];
    const below = levels[i - 1];
    if (below) {
      for (const s of byKind.stair) {
        if (s.levelId !== below.id || s.hidden) continue;
        if (i === levels.length && s.rise === undefined) continue;
        cuts.push(stairLayout(s, s.rise ?? below.height).void);
      }
      for (const r of geoms[i - 1]!.rooms) if (r.room?.open === 'sky') cuts.push(...offsetRegions([r.region], 0.02).map((x) => x.outer));
    }
    if (i < levels.length) for (const r of geoms[i]!.rooms) if (r.room?.open === 'below') cuts.push(r.region.outer);
    // An open court stays open all the way up.
    for (let k = 0; k < i - 1; k++) for (const r of geoms[k]!.rooms) if (r.room?.open === 'sky') cuts.push(r.region.outer);
    const hole = cuts.length ? unionRings(cuts) : [];
    voids.push(hole);
    const under = geoms[i - 1]?.footprint ?? [];
    const over = geoms[i]?.footprint ?? [];
    const whole = i === 0 ? over : i === levels.length ? under : unionRegions([...under, ...over]);
    slabs.push(hole.length && i > 0 ? subtract(whole, hole) : whole);
  }
  return { project, levels, geoms, voids, slabs, byKind };
}

const vertical = (p: Vec2, d: Vec2) => ({
  at: (q: Vec2): Vec3 => {
    const k = q.x - dot(p, d);
    return [p.x + d.x * k, q.y, -(p.y + d.y * k)];
  },
  normal: [d.y, 0, d.x] as Vec3,
});

/** Walls of one level: faces, skirting, reveals, thresholds, tops. */
function buildWalls(ctx: HouseContext, index: number): Chunk {
  const { project } = ctx;
  const geom = ctx.geoms[index]!;
  const level = ctx.levels[index]!;
  const set = new PartSet(level.id);
  const elev = level.elevation;

  for (const group of geom.groups) {
    const first = geom.walls.get(group.faces[0]?.wallId ?? '');
    if (!first) continue;
    if (first.wall.role === 'glass') {
      buildGlassWall(set, ctx, geom, first, elev);
      continue;
    }
    const y0 = elev + group.base;
    const y1 = y0 + group.height;
    const low = group.height + group.base < geom.clearHeight - 0.03;
    for (const face of group.faces) {
      const g = geom.walls.get(face.wallId)!;
      if (g.wall.hidden) continue;
      const d = norm(sub(face.p1, face.p0));
      const u0 = dot(face.p0, d);
      const u1 = dot(face.p1, d);
      if (u1 - u0 < 1e-3) continue;
      const { at, normal } = vertical(face.p0, d);
      const cuts: Region[] = [];
      for (const o of g.openings) {
        if (o.hidden) continue;
        const c = mad(g.wall.a, g.dir, o.t);
        const uc = dot(c, d);
        const flip = dot(g.dir, d) < 0 ? -1 : 1;
        if (uc + o.width / 2 < u0 || uc - o.width / 2 > u1) continue;
        cuts.push(region(openingShape(o).map((q) => ({ x: uc + q.x * flip, y: elev + (o.sill < 0.02 && q.y < 0.02 ? q.y - 0.01 : q.y) }))));
      }
      const room = face.space === 'outside' ? null : roomAt(geom, face.space);
      const finish = faceFinish(project, geom, face);
      const dado = room?.dado && room.dado > 0.05 ? elev + room.dado : null;
      const bands: [number, number, MaterialRef][] =
        dado && dado > y0 && dado < y1 - 0.02
          ? [[y0, dado, resolveRef(project, room!.dadoMaterial ?? 'tile-white')], [dado, y1, finish]]
          : [[y0, y1, dado && dado >= y1 - 0.02 ? resolveRef(project, room!.dadoMaterial ?? 'tile-white') : finish]];
      const extra = { space: face.space, side: face.side };
      for (const [a, b, mat] of bands) {
        const ring = rectRing(u0, a, u1, b);
        const pieces = cuts.length ? subtract([region(ring)], cuts) : [region(ring)];
        const mesh = set.mesh('wall', mat, g.wall.id, extra);
        for (const piece of pieces) mesh.face(piece.outer, piece.holes, at, normal);
      }
      if (dado && dado < y1 - 0.05 && room) {
        // Thin trim on top of tiles or panels.
        const trim = set.mesh('wall', dadoTrim(resolveRef(project, room.dadoMaterial ?? 'tile-white')), g.wall.id, extra);
        for (const [a, b] of spansClear(u0, u1, g, elev, dado - 0.01, d)) strip(trim, face.p0, d, u0, a, b, dado - 0.004, 0.016, 0.01);
      }
      const skirt = room ? (room.skirting ?? 0.1) : 0;
      if (skirt > 0.01 && group.base < 0.01 && !(dado && room!.dado! > 0.9) && face.side !== 'cap') {
        const mesh = set.mesh('wall', resolveRef(project, room!.skirtingMaterial ?? 'paint:#f2efe8:satin'), g.wall.id, extra);
        for (const [a, b] of spansClear(u0, u1, g, elev, elev + skirt * 0.5, d)) {
          strip(mesh, face.p0, d, u0, a === u0 ? a - 0.013 : a, b === u1 ? b + 0.013 : b, y0, skirt, 0.013);
        }
      }
    }
    for (const r of group.solid) {
      const outer = simplifyRing(r.outer);
      const holes = r.holes.map((h) => simplifyRing(h));
      if (low) {
        const parapet = first.wall.role === 'parapet';
        const mat = parapet ? project.facade.trim : faceFinish(project, geom, group.faces[0]!);
        const space = parapet ? 'outside' : group.faces[0]!.space;
        flat(set.mesh('wall', mat, first.wall.id, { space }), outer, holes, y1, true);
        if (parapet) for (const q of offsetRegions([{ outer, holes }], 0.025)) prism(set.mesh('wall', mat, first.wall.id, { space }), q.outer, y1, y1 + 0.045, 0, q.holes);
      } else flat(set.mesh('cap', 'wall-core', null, { space: 'outside' }), outer, holes, y1, true);
      if (group.base > 0.02) flat(set.mesh('wall', faceFinish(project, geom, group.faces[0]!), first.wall.id, { space: group.faces[0]!.space }), outer, holes, y0, false);
    }
  }

  for (const g of geom.walls.values()) {
    if (g.wall.role === 'glass' || g.wall.hidden) continue;
    for (const o of g.openings) {
      if (o.hidden) continue;
      const left = sideInfo(ctx, geom, g, 'left', o.t);
      const right = sideInfo(ctx, geom, g, 'right', o.t);
      const c = mad(g.wall.a, g.dir, o.t);
      const shape = openingShape(o);
      const l3: Vec3 = [g.normal.x, 0, -g.normal.y];
      const half = g.half;
      const put = (q: Vec2, k: number): Vec3 => {
        const p = mad(c, g.dir, q.x);
        return [p.x + l3[0] * k, elev + q.y, -p.y + l3[2] * k];
      };
      for (let i = 0; i < shape.length; i++) {
        const p = shape[i]!;
        const q = shape[(i + 1) % shape.length]!;
        if (o.sill < 0.02 && p.y < 0.02 && q.y < 0.02) continue;
        // The outline runs counter-clockwise seen from the right-hand side; reveals look inwards.
        const along = dist(p, q);
        const wide = Math.abs(p.y - q.y) < 1e-6;
        const uv = (s: number, k: number): Vec2 => (wide ? { x: s, y: k } : { x: k, y: p.y + ((q.y - p.y) * s) / along });
        for (const [k0, k1, look] of [[-half, 0, right], [0, half, left]] as const) {
          set.mesh('wall', look.finish, g.wall.id, { space: look.space }).quad(put(p, k0), put(p, k1), put(q, k1), put(q, k0), [uv(0, k0), uv(0, k1), uv(along, k1), uv(along, k0)]);
        }
      }
      if (o.sill < 0.02) {
        const a = mad(c, g.dir, -o.width / 2);
        const b = mad(c, g.dir, o.width / 2);
        const outer = [mad(a, g.normal, -half), mad(b, g.normal, -half), mad(b, g.normal, half), mad(a, g.normal, half)];
        const outside = left.outside !== right.outside;
        const mat = outside ? 'granite-black' : (o.type === 'void' ? left.floor : harder(left.floor, right.floor));
        flat(set.mesh('floor', mat, null, { space: left.outside ? right.space : left.space }), outer, [], elev + 0.0015, true);
      }
    }
  }
  return set.finish(`walls:${level.id}`);
}

const dadoTrim = (tile: MaterialRef): MaterialRef => (tile.startsWith('fluted') || material(tile).category === 'wood' ? tile : 'steel');
const harder = (a: MaterialRef, b: MaterialRef): MaterialRef => (['wood', 'fabric'].includes(material(a).category) ? b : a);

/** Parts of a wall face that no opening interrupts at a given height. */
function spansClear(u0: number, u1: number, g: WallGeom, elev: number, y: number, d: Vec2): [number, number][] {
  let spans: [number, number][] = [[u0, u1]];
  for (const o of g.openings) {
    if (o.hidden || elev + o.sill > y || elev + o.sill + o.height < y) continue;
    const uc = dot(mad(g.wall.a, g.dir, o.t), d);
    const pad = o.type === 'door' && openingStyle(o.style).group === 'Doors' ? 0.06 : 0;
    const a = uc - o.width / 2 - pad;
    const b = uc + o.width / 2 + pad;
    spans = spans.flatMap(([s, e]): [number, number][] => {
      if (b <= s || a >= e) return [[s, e]];
      const out: [number, number][] = [];
      if (a - s > 0.02) out.push([s, a]);
      if (e - b > 0.02) out.push([b, e]);
      return out;
    });
  }
  return spans;
}

/** Slim board on the face of a wall: front, top, underside and both ends. */
function strip(b: MeshBuilder, p0: Vec2, d: Vec2, u0: number, a: number, e: number, y: number, h: number, t: number): void {
  const out: Vec2 = { x: d.y, y: -d.x };
  const at = (u: number, k: number, yy: number): Vec3 => {
    const p = mad(mad(p0, d, u - u0), out, k);
    return [p.x, yy, -p.y];
  };
  b.quad(at(a, t, y), at(e, t, y), at(e, t, y + h), at(a, t, y + h), [{ x: a, y: 0 }, { x: e, y: 0 }, { x: e, y: h }, { x: a, y: h }]);
  b.quad(at(a, t, y + h), at(e, t, y + h), at(e, 0, y + h), at(a, 0, y + h), [{ x: a, y: 0 }, { x: e, y: 0 }, { x: e, y: t }, { x: a, y: t }]);
  b.quad(at(a, 0, y), at(e, 0, y), at(e, t, y), at(a, t, y));
  b.quad(at(a, 0, y), at(a, t, y), at(a, t, y + h), at(a, 0, y + h));
  b.quad(at(e, t, y), at(e, 0, y), at(e, 0, y + h), at(e, t, y + h));
}

interface SideInfo {
  outside: boolean;
  finish: MaterialRef;
  floor: MaterialRef;
  space: string;
}

/** What lies on one side of a wall `t` metres along it. Where nothing begins there, its longest face tells. */
function sideInfo(ctx: Pick<HouseContext, 'project'>, geom: LevelGeom, g: WallGeom, side: 'left' | 'right', t: number): SideInfo {
  let best: WallFace | null = null;
  const worth = (f: WallFace): number => Math.abs(f.s1 - f.s0) + (Math.min(f.s0, f.s1) <= t && t <= Math.max(f.s0, f.s1) ? 1e3 : 0);
  for (const gr of geom.groups) for (const f of gr.faces) {
    if (f.wallId === g.wall.id && f.side === side && (!best || worth(f) > worth(best))) best = f;
  }
  if (!best) {
    const p = mad(add(g.wall.a, mul(g.dir, g.length / 2)), g.normal, (side === 'left' ? 1 : -1) * (g.half + 0.05));
    const r = geom.rooms.find((q) => pointInRegion(p, q.region));
    const outside = !r;
    return { outside, space: r?.id ?? 'outside', finish: outside ? ctx.project.facade.wall : (r?.room?.wall ?? WHITE), floor: r?.room?.floor ?? 'granite-grey' };
  }
  const room = roomAt(geom, best.space);
  return {
    outside: best.space === 'outside' || room?.open === 'sky',
    space: best.space,
    finish: faceFinish(ctx.project, geom, best),
    floor: room ? resolveRef(ctx.project, room.floor) : 'granite-grey',
  };
}

/** Room that most corners of a railing are in. One that runs around the house is outside, though its middle is indoors. */
function standsIn(geom: LevelGeom, path: readonly Vec2[]): string {
  // A guard on the edge of a room lies on its outline, so look a hand's width around it.
  const near = (p: Vec2, r: Region): boolean => [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]].some(([x, y]) => pointInRegion({ x: p.x + x!, y: p.y + y! }, r));
  return geom.rooms.find((r) => path.filter((p) => near(p, r.region)).length > path.length / 2)?.id ?? 'outside';
}

/** Space on each side of an opening, looked up right at the opening. */
export function openingSides(geom: LevelGeom, g: WallGeom, o: Opening): { left: string; right: string } {
  const c = mad(g.wall.a, g.dir, o.t);
  const look = (k: number) => {
    const p = mad(c, g.normal, k * (g.half + 0.08));
    return geom.rooms.find((r) => pointInRegion(p, r.region))?.id ?? 'outside';
  };
  return { left: look(1), right: look(-1) };
}

/** Which side of an opening is outdoors, and what it is made of: in outside walls it follows the facade unless it has finishes of its own. */
export function openingLook(project: Project, geom: LevelGeom, o: Opening): { outside: 1 | -1 | 0; materials: Record<string, MaterialRef> } {
  const g = geom.walls.get(o.wallId);
  const sides = g ? openingSides(geom, g, o) : { left: '', right: '' };
  const isOut = (id: string): boolean => id === 'outside' || roomAt(geom, id)?.open === 'sky';
  const outside = isOut(sides.right) && !isOut(sides.left) ? 1 : isOut(sides.left) && !isOut(sides.right) ? -1 : 0;
  const materials = openingMaterials(o);
  if (outside !== 0) {
    const st = openingStyle(o.style);
    if (st.type === 'window' || st.group === 'Glazed doors') {
      materials.frame = o.frame ?? project.facade.frame;
      materials.panel = o.panel ?? o.frame ?? project.facade.frame;
      materials.glass = o.glass ?? project.facade.glass;
    } else if (st.group === 'Doors') {
      materials.frame = o.frame ?? project.facade.door;
      materials.panel = o.panel ?? project.facade.door;
    }
    materials.shade = project.facade.trim;
  }
  for (const k of Object.keys(materials)) materials[k] = resolveRef(project, materials[k]!);
  return { outside, materials };
}

function buildOpenings(ctx: HouseContext, index: number): Chunk[] {
  const { project } = ctx;
  const geom = ctx.geoms[index]!;
  const level = ctx.levels[index]!;
  const chunks: Chunk[] = [];
  for (const g of geom.walls.values()) {
    if (g.wall.hidden) continue;
    for (const o of g.openings) {
      if (o.hidden) continue;
      const { outside, materials: mats } = openingLook(project, geom, o);
      const b = new MeshBuilder('frame');
      buildOpening(b, o, { thickness: g.wall.thickness, outside, ceiling: geom.clearHeight });
      const set = new PartSet(level.id);
      const c = mad(g.wall.a, g.dir, o.t);
      const angle = Math.atan2(g.dir.y, g.dir.x);
      const parts = b.finish();
      if (parts.length) {
        const cs = Math.cos(angle);
        const sn = Math.sin(angle);
        set.instances.push({
          key: `opening:${JSON.stringify([o.style, o.width, o.height, o.sill, o.flipSide, o.flipHand, o.open, o.opens, o.grille, o.sunshade, o.curtain, g.wall.thickness, outside, geom.clearHeight])}`,
          entityId: o.id,
          levelId: level.id,
          cls: 'opening',
          parts,
          matrix: [cs, 0, -sn, 0, 0, 1, 0, 0, sn, 0, cs, 0, c.x, level.elevation, -c.y, 1],
          materials: mats,
        });
      }
      chunks.push(set.finish(`opening:${o.id}`));
    }
  }
  return chunks;
}

/** Framed glazing over a whole wall. */
function buildGlassWall(set: PartSet, ctx: HouseContext, geom: LevelGeom, g: WallGeom, elev: number): void {
  const b = new MeshBuilder('frame');
  const h = g.height;
  const y = elev + g.base;
  const s0 = Math.min(dot(sub(g.startLeft, g.wall.a), g.dir), dot(sub(g.startRight, g.wall.a), g.dir));
  const s1 = Math.max(dot(sub(g.endLeft, g.wall.a), g.dir), dot(sub(g.endRight, g.wall.a), g.dir));
  const fr = 0.05;
  const dp = Math.min(0.09, g.wall.thickness);
  const place = (s: number, k: number, yy: number): Vec3 => {
    const p = mad(mad(g.wall.a, g.dir, s), g.normal, k);
    return [p.x, yy, -p.y];
  };
  const post = (a: number, c: number, lo: number, hi: number) => {
    const p = (s: number, k: number, yy: number) => place(s, k * (dp / 2), yy);
    b.quad(p(a, -1, lo), p(c, -1, lo), p(c, -1, hi), p(a, -1, hi));
    b.quad(p(c, 1, lo), p(a, 1, lo), p(a, 1, hi), p(c, 1, hi));
    b.quad(p(a, 1, lo), p(a, -1, lo), p(a, -1, hi), p(a, 1, hi));
    b.quad(p(c, -1, lo), p(c, 1, lo), p(c, 1, hi), p(c, -1, hi));
    b.quad(p(a, -1, hi), p(c, -1, hi), p(c, 1, hi), p(a, 1, hi));
    b.quad(p(a, 1, lo), p(c, 1, lo), p(c, -1, lo), p(a, -1, lo));
  };
  const pane = (a: number, c: number, lo: number, hi: number) => {
    b.slot('frame');
    post(a, c, lo, lo + fr);
    post(a, c, hi - fr, hi);
    post(a, a + fr / 2, lo + fr, hi - fr);
    post(c - fr / 2, c, lo + fr, hi - fr);
    b.slot('glass');
    const p = (s: number, k: number, yy: number) => place(s, k * 0.005, yy);
    b.quad(p(a, -1, lo + fr), p(c, -1, lo + fr), p(c, -1, hi - fr), p(a, -1, hi - fr));
    b.quad(p(c, 1, lo + fr), p(a, 1, lo + fr), p(a, 1, hi - fr), p(c, 1, hi - fr));
  };
  const bays = (a: number, c: number, lo: number, hi: number) => {
    if (c - a < 0.04 || hi - lo < 0.1) return;
    const n = Math.max(1, Math.round((c - a) / 1.25));
    for (let i = 0; i < n; i++) pane(a + ((c - a) * i) / n, a + ((c - a) * (i + 1)) / n, lo, hi);
  };
  let at = s0;
  for (const o of g.openings) {
    const a = o.t - o.width / 2;
    const c = o.t + o.width / 2;
    bays(at, a, y, y + h);
    if (o.sill > 0.1) bays(a, c, y, elev + o.sill);
    bays(a, c, elev + o.sill + o.height, y + h);
    at = c;
  }
  bays(at, s1, y, y + h);
  const f = ctx.project.facade;
  set.add('wall', g.wall.id, b, { frame: resolveRef(ctx.project, g.wall.finishLeft ?? f.frame), glass: f.glass });
  void geom;
}

/** Floors and ceilings of one level. */
function buildRooms(ctx: HouseContext, index: number): Chunk {
  const { project } = ctx;
  const geom = ctx.geoms[index]!;
  const level = ctx.levels[index]!;
  const set = new PartSet(level.id);
  const holeHere = index > 0 ? ctx.voids[index]! : [];
  const holeAbove = ctx.voids[index + 1]!;
  const elev = level.elevation;
  const top = elev + geom.clearHeight;
  for (const r of geom.rooms) {
    const room = r.room;
    const floor = room ? resolveRef(project, room.floor) : 'tile-ivory';
    if (room?.open !== 'below') {
      const pieces = holeHere.length ? subtract([r.region], holeHere) : [r.region];
      const m = set.mesh('floor', floor, room?.id ?? null, { space: r.id });
      const center = r.center;
      const unit = ['rug', 'art'].includes(material(floor, project).pattern);
      for (const p of pieces) flat(m, p.outer, p.holes, elev, true, unit ? undefined : (q) => ({ x: q.x - center.x, y: q.y - center.y }));
    }
    if (room?.open === 'sky') continue;
    const ceil = holeAbove.length ? subtract([r.region], holeAbove) : [r.region];
    buildCeiling(set, project, room, r.id, ceil, top);
  }
  return set.finish(`rooms:${level.id}`);
}

function buildCeiling(set: PartSet, project: Project, room: Room | null, space: string, pieces: Region[], top: number): void {
  const finish = room ? resolveRef(project, room.ceiling) : WHITE;
  const design = room?.ceilingDesign;
  const id = room?.id ?? null;
  const main = set.mesh('ceiling', finish, id, { space });
  if (!design || design.style === 'plain') {
    for (const p of pieces) flat(main, p.outer, p.holes, top, false);
  } else if (design.style === 'open') {
    const m = set.mesh('ceiling', 'structure-concrete', id, { space });
    for (const p of pieces) flat(m, p.outer, p.holes, top, false);
  } else if (design.style === 'tray' || design.style === 'cove') {
    const inner = offsetRegions(pieces, -design.border).filter((r) => r.outer.length >= 3);
    for (const p of pieces) flat(main, p.outer, p.holes, top, false);
    const y = top - design.drop;
    const border = set.mesh('ceiling', design.material ? resolveRef(project, design.material) : finish, id, { space });
    for (const p of subtract(pieces, inner)) flat(border, p.outer, p.holes, y, false);
    const recess = design.style === 'cove' ? 0.12 : 0;
    const lip = 0.06;
    for (const r of inner) {
      const ring = ccw(r.outer);
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        const h = recess ? lip : design.drop;
        // The upstand faces the middle of the room.
        border.quad([q.x, y, -q.y], [p.x, y, -p.y], [p.x, y + h, -p.y], [q.x, y + h, -q.y]);
      }
      if (recess) {
        const back = offsetRegions([r], recess)[0];
        if (back) {
          flat(border, back.outer, [r.outer], y + 0.012, true);
          if (design.strip !== false) {
            const strip = offsetRegions([r], recess * 0.6)[0]!;
            const strip2 = offsetRegions([r], recess * 0.35)[0]!;
            const m = set.mesh('light', 'bulb', id, { space });
            flat(m, strip.outer, [strip2.outer], y + 0.03, true);
            const b = bounds(r.outer);
            const lm = 700 * 2 * (b.maxX - b.minX + b.maxY - b.minY);
            set.lights.push({ entityId: id, levelId: room!.levelId, position: [(b.minX + b.maxX) / 2, top - 0.1, -(b.minY + b.maxY) / 2], lumens: lm * 0.6, kelvin: 3000, on: true });
          }
        }
      }
    }
  } else {
    for (const p of pieces) flat(main, p.outer, p.holes, top, false);
    const wood = resolveRef(project, design.accent ?? design.material ?? 'oak');
    const m = set.mesh('ceiling', design.style === 'coffer' ? resolveRef(project, design.material ?? room!.ceiling) : wood, id, { space });
    for (const p of pieces) {
      const b = bounds(p.outer);
      const wide = b.maxX - b.minX >= b.maxY - b.minY;
      const gap = design.style === 'slats' ? 0.11 : design.style === 'beams' ? 0.9 : 1.25;
      const w = design.style === 'slats' ? 0.045 : design.style === 'beams' ? 0.12 : 0.18;
      const run = (alongX: boolean) => {
        const from = alongX ? b.minY : b.minX;
        const to = alongX ? b.maxY : b.maxX;
        const n = Math.max(1, Math.round((to - from) / gap));
        const step = (to - from) / n;
        const bars: Vec2[][] = [];
        for (let i = design.style === 'coffer' ? 0 : 0; i <= n; i++) {
          const c = design.style === 'coffer' ? from + step * i : from + step * (i + 0.5);
          if (c > to + 0.01) continue;
          bars.push(alongX ? rectRing(b.minX - 0.01, c - w / 2, b.maxX + 0.01, c + w / 2) : rectRing(c - w / 2, b.minY - 0.01, c + w / 2, b.maxY + 0.01));
        }
        return bars;
      };
      const bars = design.style === 'coffer' ? [...run(true), ...run(false)] : run(wide === (design.style === 'slats') ? true : !wide ? true : false);
      const solids = intersect(design.style === 'coffer' ? unionRings(bars) : bars.map((r) => region(r)), [p]);
      const grain = design.style === 'coffer' ? 0 : bounds(bars[0] ?? p.outer).maxX - bounds(bars[0] ?? p.outer).minX > bounds(bars[0] ?? p.outer).maxY - bounds(bars[0] ?? p.outer).minY ? 0 : Math.PI / 2;
      for (const s of solids) prism(m, s.outer, top - design.drop, top - 0.001, grain, s.holes);
    }
  }

  const count = design?.downlights ?? 0;
  if (count > 0 && room) {
    const y = design && (design.style === 'tray' || design.style === 'cove') ? top - design.drop : design && design.style !== 'plain' && design.style !== 'open' ? top - 0.001 : top;
    const spots = lightGrid(pieces, count, spotInset(design));
    for (const p of spots) {
      const ring = set.mesh('light', 'white-metal', room.id, { space });
      ring.lathe(p.x, y - 0.006, -p.y, [[0.036, 0.006], [0.036, 0.001], [0.05, 0], [0.052, 0.006]], { seg: 20 });
      set.mesh('light', 'bulb', room.id, { space }).lathe(p.x, y - 0.002, -p.y, [[0, 0], [0.036, 0], [0.036, 0.001]], { seg: 16 });
      set.lights.push({ entityId: room.id, levelId: room.levelId, position: [p.x, y - 0.02, -p.y], direction: [0, -1, 0], lumens: 650, kelvin: 3200, on: true });
    }
  }
}

/** How far from the walls the small lamps in a ceiling sit. */
const spotInset = (design: CeilingDesign | undefined): number => (design && (design.style === 'tray' || design.style === 'cove') ? design.border / 2 : 0.7);

/** Where the small lamps set into a room's ceiling are. */
export const roomSpots = (r: RoomGeom): Vec2[] => (r.room?.ceilingDesign?.downlights ? lightGrid([r.region], r.room.ceilingDesign.downlights, spotInset(r.room.ceilingDesign)) : []);

/** Spreads lamps evenly around a room, a set distance from the walls. */
export function lightGrid(pieces: readonly Region[], count: number, inset: number): Vec2[] {
  const ring = offsetRegions(pieces, -inset).sort((a, b) => b.outer.length - a.outer.length)[0]?.outer ?? pieces[0]?.outer ?? [];
  if (ring.length < 3) return [];
  let total = 0;
  for (let i = 0; i < ring.length; i++) total += dist(ring[i]!, ring[(i + 1) % ring.length]!);
  const out: Vec2[] = [];
  const step = total / count;
  let goal = step / 2;
  let at = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const l = dist(p, q);
    while (goal < at + l && out.length < count) {
      const k = (goal - at) / l;
      out.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
      goal += step;
    }
    at += l;
  }
  return out;
}

/** The floor plate at one height: terraces on top, soffits underneath and the edge all round. */
function buildSlab(ctx: HouseContext, index: number): Chunk {
  const { project, levels, geoms } = ctx;
  const top = index === levels.length;
  const level = top ? levels[levels.length - 1]! : levels[index]!;
  const set = new PartSet(level.id);
  const y1 = top ? level.elevation + level.height : level.elevation;
  const t = top ? topSlabOf(project) : level.slab;
  const y0 = y1 - t;
  const whole = ctx.slabs[index]!;
  const facade = project.facade;

  if (index === 0) {
    // Plinth around the ground floor.
    if (y1 > 0.03) {
      for (const r of offsetRegions(geoms[0]!.footprint, 0.03)) {
        ringWalls(set.mesh('slab', facade.plinth), r.outer, -0.4, y1 - 0.012, true);
        const inner = offsetRegions(geoms[0]!.footprint, -0.02);
        for (const p of subtract([r], inner)) flat(set.mesh('slab', facade.plinth), p.outer, p.holes, y1 - 0.012, true);
      }
    }
    return set.finish(`slab:${index}`);
  }

  const over = geoms[index]?.footprint ?? [];
  const under = geoms[index - 1]!.footprint;
  const deck = over.length ? subtract(whole, over) : whole;
  const roofed = ctx.byKind.roof.filter((r) => !r.hidden && Math.abs(roofBase(ctx, r) - y1) < 0.05).map((r) => region(r.polygon));
  const bare = roofed.length ? subtract(deck, offsetRegions(roofed, 0.01)) : deck;
  const deckMat = top ? 'roof-membrane' : 'roof-terrace';
  for (const p of bare) flat(set.mesh(top ? 'roof' : 'slab', deckMat), p.outer, p.holes, y1, true);
  if (roofed.length && top) for (const p of intersect(deck, roofed)) flat(set.mesh('roof', 'structure-concrete'), p.outer, p.holes, y1, true);
  const hang = subtract(whole, under);
  for (const p of hang) flat(set.mesh(top ? 'roof' : 'slab', facade.trim), p.outer, p.holes, y0, false);

  const faces = [...(geoms[index]?.groups ?? []), ...geoms[index - 1]!.groups].flatMap((g) => g.faces.filter((f) => f.space === 'outside'));
  const finishOf = (f: WallFace): MaterialRef => {
    const geom = geoms[index]?.walls.has(f.wallId) ? geoms[index]! : geoms[index - 1]!;
    return faceFinish(project, geom, f);
  };
  for (const r of whole) {
    const ring = simplifyRing(r.outer);
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      const d = norm(sub(q, p));
      const l = dist(p, q);
      let spans: [number, number][] = [[0, l]];
      const emit = (a: number, b: number, mat: MaterialRef) => {
        const pa = mad(p, d, a);
        const pb = mad(p, d, b);
        const ua = dot(pa, d);
        set.mesh(top ? 'roof' : 'slab', mat).quad([pa.x, y0, -pa.y], [pb.x, y0, -pb.y], [pb.x, y1, -pb.y], [pa.x, y1, -pa.y], [
          { x: ua, y: y0 }, { x: ua + b - a, y: y0 }, { x: ua + b - a, y: y1 }, { x: ua, y: y1 },
        ]);
      };
      for (const f of faces) {
        if (!spans.length) break;
        const fd = norm(sub(f.p1, f.p0));
        if (dot(fd, d) < 0.999 || Math.abs(cross(d, sub(f.p0, p))) > 0.01) continue;
        const a = dot(sub(f.p0, p), d);
        const b = dot(sub(f.p1, p), d);
        spans = spans.flatMap(([s, e]): [number, number][] => {
          const from = Math.max(s, a);
          const to = Math.min(e, b);
          if (to - from < 1e-3) return [[s, e]];
          emit(from, to, finishOf(f));
          const rest: [number, number][] = [];
          if (from - s > 1e-3) rest.push([s, from]);
          if (e - to > 1e-3) rest.push([to, e]);
          return rest;
        });
      }
      for (const [a, b] of spans) emit(a, b, facade.wall);
    }
    // Edges of stairwells and double-height spaces.
    for (const h of r.holes) {
      const c = simplifyRing(ccw(h));
      const near = geoms[index - 1]!.rooms.find((g) => pointInRegion(c[0]!, { outer: offsetRegions([g.region], 0.05)[0]?.outer ?? g.region.outer, holes: [] }));
      const mat = near?.room ? resolveRef(project, near.room.wall) : WHITE;
      ringWalls(set.mesh('ceiling', mat), h, y0, y1, false);
    }
  }
  return set.finish(`slab:${index}`);
}

/** Vertical band around a ring, facing out of it or into it. */
function ringWalls(b: MeshBuilder, ring: readonly Vec2[], y0: number, y1: number, outward: boolean): void {
  const r = outward ? ccw(ring) : ccw(ring).reverse();
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    const d = norm(sub(q, p));
    const u0 = dot(p, d);
    const u1 = dot(q, d);
    if (u1 - u0 < 1e-5) continue;
    b.quad([p.x, y0, -p.y], [q.x, y0, -q.y], [q.x, y1, -q.y], [p.x, y1, -p.y], [{ x: u0, y: y0 }, { x: u1, y: y0 }, { x: u1, y: y1 }, { x: u0, y: y1 }]);
  }
}

function buildSlabEntity(ctx: HouseContext, s: Slab): Chunk {
  const { project } = ctx;
  const set = new PartSet(s.levelId);
  const y1 = slabTop(project, s);
  const mat = resolveRef(project, s.material);
  const edge = s.edge ? resolveRef(project, s.edge) : GROUND_USES.has(s.use) ? mat : project.facade.trim;
  const ring = simplifyRing(ccw(s.polygon));
  if (ring.length < 3) return set.finish(`slab-entity:${s.id}`);
  const holes = s.holes ?? [];

  if (s.use === 'pool' || s.use === 'pond') {
    const depth = s.depth ?? (s.use === 'pool' ? 1.4 : 0.5);
    const cope = s.use === 'pool' ? 0.35 : 0.2;
    const rim = offsetRegions([region(ring)], cope)[0]!;
    const coping = set.mesh('site', edge === mat ? 'travertine' : edge, s.id);
    prism(coping, rim.outer, -0.12, y1 + 0.03, 0, [ring]);
    const inside = set.mesh('site', mat, s.id);
    ringWalls(inside, ring, -depth, y1 + 0.02, false);
    flat(inside, ring, [], -depth, true);
    flat(set.mesh('water', 'water', s.id), ring, [], y1 - 0.08, true);
    return set.finish(`slab-entity:${s.id}`);
  }

  const y0 = GROUND_USES.has(s.use) ? Math.min(y1 - 0.02, -0.02) : y1 - s.thickness;
  const cls = GROUND_USES.has(s.use) ? 'site' : 'slab';
  const angle = longestAngle(ring);
  const uv = (p: Vec2): Vec2 => ({ x: p.x * Math.cos(angle) + p.y * Math.sin(angle), y: -p.x * Math.sin(angle) + p.y * Math.cos(angle) });
  flat(set.mesh(cls, mat, s.id), ring, holes, y1, true, uv);
  if (cls === 'slab' || y1 > 0.06) {
    ringWalls(set.mesh(cls, edge, s.id), ring, s.use === 'porch' || s.use === 'deck' ? Math.min(y0, -0.05) : y0, y1, true);
    for (const h of holes) ringWalls(set.mesh(cls, edge, s.id), h, y0, y1, false);
  }
  if (cls === 'slab' && y0 > 0.05) flat(set.mesh(cls, s.soffit ? resolveRef(project, s.soffit) : project.facade.trim, s.id), ring, holes, y0, false);

  if (s.railing && s.railing !== 'none') {
    const level = ctx.levels.findIndex((l) => l.id === s.levelId);
    const geom = ctx.geoms[level];
    const b = new MeshBuilder('rail');
    const runs: Vec2[][] = [];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      const wanted = originalEdge(s.polygon, p, q);
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const d = norm(sub(q, p));
      const out: Vec2 = { x: d.y, y: -d.x };
      const blocked = geom?.solid.some((r) => pointInRegion(mad(m, out, 0.06), r) || pointInRegion(mad(m, out, -0.04), r)) || geom?.footprint.some((r) => pointInRegion(mad(m, out, 0.06), r));
      if (blocked || (wanted !== null && s.openEdges?.includes(wanted))) continue;
      const inset = 0.05;
      const a = mad(p, out, -inset);
      const c = mad(q, out, -inset);
      const last = runs[runs.length - 1];
      if (last && dist(last[last.length - 1]!, a) < 0.12) {
        last[last.length - 1] = corner(last, a, c);
        last.push(c);
      } else runs.push([a, c]);
    }
    if (runs.length > 1 && dist(runs[0]![0]!, runs[runs.length - 1]!.at(-1)!) < 0.12) {
      const tail = runs.pop()!;
      runs[0] = [...tail.slice(0, -1), ...runs[0]!];
    }
    for (const run of runs) buildRailing(b, run.map((p): Vec3 => [p.x, y1, -p.y]), { style: s.railing, height: 1.05 });
    const mats = railingMaterials(s.railing, s.railingMaterial && resolveRef(project, s.railingMaterial));
    if (s.railing === 'solid' && !s.railingMaterial) mats.base = project.facade.wall;
    set.add('railing', s.id, b, mats, geom ? standsIn(geom, ring) : 'outside');
  }
  return set.finish(`slab-entity:${s.id}`);
}

const corner = (run: Vec2[], a: Vec2, c: Vec2): Vec2 => {
  const p = run[run.length - 2]!;
  const q = run[run.length - 1]!;
  const d = sub(q, p);
  const e = sub(c, a);
  const den = cross(d, e);
  if (Math.abs(den) < 1e-6) return a;
  const t = cross(sub(a, p), e) / den;
  return mad(p, d, t);
};

function originalEdge(poly: readonly Vec2[], p: Vec2, q: Vec2): number | null {
  const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const d = norm(sub(b, a));
    const s = dot(sub(m, a), d);
    if (Math.abs(cross(d, sub(m, a))) < 0.01 && s > -0.01 && s < dist(a, b) + 0.01) return i;
  }
  return null;
}

function longestAngle(ring: readonly Vec2[]): number {
  let best = 0;
  let angle = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const l = dist(p, q);
    if (l > best + 1e-6) {
      best = l;
      angle = Math.atan2(q.y - p.y, q.x - p.x);
    }
  }
  // Keep right angles as they are so that neighbouring surfaces line up.
  const quarter = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(angle - quarter) < 0.01 ? 0 : angle;
}

function inSolid(geom: LevelGeom | undefined, p: Vec2): boolean {
  return !!geom?.solid.some((r) => pointInRegion(p, r));
}

function buildStairEntity(ctx: HouseContext, s: Stair): Chunk {
  const { project } = ctx;
  const set = new PartSet(s.levelId);
  const li = ctx.levels.findIndex((l) => l.id === s.levelId);
  const level = ctx.levels[li] ?? ctx.levels[0]!;
  const rise = s.rise ?? level.height;
  const layout = stairLayout(s, rise);
  const geom = ctx.geoms[li];
  const b = new MeshBuilder('tread');
  const outsideHouse = s.rise !== undefined && !geom?.footprint.some((r) => pointInRegion(s.position, r));
  const y = outsideHouse ? supportHeight(project, s.levelId, s.position) : level.elevation;
  buildStair(b, s, layout, y, (side) => {
    const p = side.path[Math.floor(side.path.length / 2)]!.p;
    const q = side.path[0]!.p;
    const m = side.path.length === 2 ? { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } : p;
    if (side.out.x === 0 && side.out.y === 0) return true;
    return !inSolid(geom, mad(m, side.out, 0.09)) && dist(side.path[0]!.p, side.path.at(-1)!.p) > 0.2;
  });
  const mats = stairMaterials(s);
  for (const k of Object.keys(mats)) mats[k] = resolveRef(project, mats[k]!);
  set.add('stair', s.id, b, mats);

  // Guard around the opening on the floor above.
  const above = ctx.levels[li + 1];
  const upper = ctx.geoms[li + 1];
  if (above && upper && s.railing !== 'none' && !outsideHouse) {
    const g = new MeshBuilder('rail');
    const ring = simplifyRing(ccw(layout.void));
    // Open where this stair arrives and where the next one starts.
    const gaps: [Vec2, Vec2][] = [layout.arrival];
    for (const n of ctx.byKind.stair) {
      if (n.levelId !== above.id || n.hidden || n.shape === 'spiral') continue;
      const side = mul(fromAngle(rad(n.rotation + 90)), n.width / 2);
      gaps.push([sub(n.position, side), add(n.position, side)]);
    }
    guardRing(g, ring, above.elevation, upper, s.railing, gaps);
    set.add('stair', s.id, g, { ...railingMaterials(s.railing, s.railingMaterial && resolveRef(project, s.railingMaterial)) });
  }
  return set.finish(`stair:${s.id}`);
}

/** Railing around a hole in the floor, left out along walls and at the gaps. */
function guardRing(b: MeshBuilder, ring: Vec2[], y: number, geom: LevelGeom, style: Stair['railing'], gaps: readonly (readonly [Vec2, Vec2])[] = []): void {
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const d = norm(sub(q, p));
    const out: Vec2 = { x: d.y, y: -d.x };
    const l = dist(p, q);
    let spans: [number, number][] = [[0, l]];
    for (const gap of gaps) {
      if (Math.abs(cross(d, sub(gap[0], p))) > 0.05 || Math.abs(cross(d, sub(gap[1], p))) > 0.05) continue;
      const a = dot(sub(gap[0], p), d);
      const c = dot(sub(gap[1], p), d);
      const lo = Math.max(0, Math.min(a, c) - 0.02);
      const hi = Math.min(l, Math.max(a, c) + 0.02);
      if (hi > lo) spans = spans.flatMap(([s, e]): [number, number][] => (hi <= s || lo >= e ? [[s, e]] : [[s, Math.min(e, lo)], [Math.max(s, hi), e]]));
    }
    for (const [s, e] of spans) {
      if (e - s < 0.25) continue;
      // Leave out stretches that run along a wall.
      const n = Math.max(2, Math.ceil((e - s) / 0.25));
      let from: number | null = null;
      for (let k = 0; k <= n; k++) {
        const t0 = s + ((e - s) * k) / n;
        const free = k < n && !inSolid(geom, mad(mad(p, d, t0 + (e - s) / n / 2), out, 0.09));
        if (free && from === null) from = t0;
        if (!free && from !== null) {
          if (t0 - from > 0.25) {
            const g0 = mad(mad(p, d, from), out, 0.05);
            const g1 = mad(mad(p, d, t0), out, 0.05);
            buildRailing(b, [[g0.x, y, -g0.y], [g1.x, y, -g1.y]], { style, height: 1.05 });
          }
          from = null;
        }
      }
    }
  }
}

/** Guards where a floor looks down into a double-height room without a wall in between. */
function buildVoidGuards(ctx: HouseContext, index: number): Chunk {
  const level = ctx.levels[index]!;
  const set = new PartSet(level.id);
  const geom = ctx.geoms[index]!;
  for (const r of geom.rooms) {
    if (r.room?.open !== 'below') continue;
    const style = ctx.byKind.stair[0]?.railing ?? 'glass';
    const b = new MeshBuilder('rail');
    guardRing(b, simplifyRing(ccw(r.region.outer)), level.elevation, geom, style === 'none' ? 'glass' : style);
    set.add('railing', r.room.id, b, railingMaterials(style === 'none' ? 'glass' : style, ctx.byKind.stair[0]?.railingMaterial), r.id);
  }
  return set.finish(`guards:${level.id}`);
}

/** Outline of a column on the plan. */
export function columnRing(c: Pick<Column, 'position' | 'shape' | 'width' | 'depth' | 'rotation'>, grow = 0): Vec2[] {
  if (c.shape !== 'round') return orientedRect(c.position, c.width + 2 * grow, c.depth + 2 * grow, rad(c.rotation));
  return Array.from({ length: 36 }, (_x, i) => mad(c.position, fromAngle((i * Math.PI) / 18), c.width / 2 + grow));
}

function buildColumn(ctx: HouseContext, c: Column): Chunk {
  const { project } = ctx;
  const set = new PartSet(c.levelId);
  const li = ctx.levels.findIndex((l) => l.id === c.levelId);
  const level = ctx.levels[li] ?? ctx.levels[0]!;
  const geom = ctx.geoms[li] ?? ctx.geoms[0]!;
  const y = c.decorative ? supportHeight(project, c.levelId, c.position) : level.elevation;
  const h = c.height ?? (c.decorative ? level.elevation + geom.clearHeight - y : level.height);
  const draw = (b: MeshBuilder, low: number, high: number) => {
    b.group((g) => {
      g.move(c.position.x, 0, -c.position.y).rotY(c.rotation);
      if (c.shape === 'round') {
        if (c.decorative && c.width > 0.2) {
          const r = c.width / 2;
          const top = high - low;
          g.move(0, low, 0);
          g.box(0, 0, 0, r * 2.7, 0.08, r * 2.7, { r: 0.008 });
          g.lathe(0, 0.08, 0, [
            [r * 1.28, 0], [r * 1.3, 0.05], [r * 1.12, 0.09], [r * 1.18, 0.14], [r, 0.19], [r * 0.99, top * 0.33], [r * 0.86, top - 0.36],
            [r * 1.0, top - 0.33], [r * 0.9, top - 0.3], [r * 1.22, top - 0.2], [r * 1.24, top - 0.17],
          ], { crease: 45, seg: 32 });
          g.box(0, top - 0.1, 0, r * 2.6, 0.1, r * 2.6, { r: 0.006 });
        } else g.cylinder(0, low, 0, c.width / 2, high - low, { seg: 36 });
      } else if (c.shape === 'steel') {
        const w = c.width;
        const d = c.depth;
        const t = Math.max(0.008, w * 0.06);
        for (const s of [-1, 1]) g.box(0, low, s * (d / 2 - t / 2), w, high - low, t);
        g.box(0, low, 0, t * 0.8, high - low, d - 2 * t);
      } else g.box(0, low, 0, c.width, high - low, c.depth, { r: c.decorative ? 0.006 : 0, upright: true });
    });
  };
  const finishAt = (p: Vec2): MaterialRef => {
    if (c.material) return c.material;
    if (!geom.footprint.some((r) => pointInRegion(p, r))) return project.facade.trim;
    return geom.rooms.find((r) => pointInRegion(p, r.region))?.room?.wall ?? WHITE;
  };
  const top = y + Math.min(h, c.height ?? level.elevation + geom.clearHeight - y);
  if (c.decorative || c.shape === 'steel') {
    if (c.decorative || !inSolid(geom, c.position)) draw(set.mesh('column', resolveRef(project, finishAt(c.position)), c.id), y, top);
  } else {
    // Only what sticks out of the walls and out of dressed posts is seen, each side in the finish of its own room.
    const ring = columnRing(c);
    const posts = ctx.byKind.column.filter((q) => q.decorative && q.levelId === c.levelId && dist(q.position, c.position) < 1).map((q) => region(columnRing(q, 0.01)));
    for (const r of subtract([region(ring)], [...geom.solid, ...posts])) {
      const { point, radius } = innerPoint(r);
      if (radius < 0.004) continue;
      const wall = finishAt(point);
      set.mesh('column', resolveRef(project, wall === project.facade.trim && !c.material && ring.some((p) => inSolid(geom, p)) ? project.facade.wall : wall), c.id).plate(r.outer, r.holes, y, top - y, { smooth: c.shape === 'round' });
    }
  }
  if (!c.decorative) {
    const foot = li === 0 ? ctx.byKind.footing.find((f) => f.columns?.includes(c.id)) : undefined;
    draw(set.mesh('structure', c.shape === 'steel' ? 'structure-steel' : 'structure-concrete', c.id), li ? y : Math.min(y, foot ? foot.depth - foot.founding : -0.35), level.elevation + level.height);
  }
  return set.finish(`column:${c.id}`);
}

function buildBeam(ctx: HouseContext, e: Beam): Chunk {
  const { project } = ctx;
  const set = new PartSet(e.levelId);
  const li = ctx.levels.findIndex((l) => l.id === e.levelId);
  const level = ctx.levels[li] ?? ctx.levels[0]!;
  const geom = ctx.geoms[li] ?? ctx.geoms[0]!;
  const y1 = e.position === 'plinth' ? level.elevation - level.slab : level.elevation + level.height;
  const y0 = y1 - e.depth;
  const draw = (b: MeshBuilder, low: number, high: number, grow = 0) => {
    const d = norm(sub(e.b, e.a));
    const l = dist(e.a, e.b);
    const m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    b.group((g) => {
      g.move(m.x, 0, -m.y).rotY((Math.atan2(d.y, d.x) * 180) / Math.PI);
      if (e.shape === 'steel') {
        const t = Math.max(0.009, e.width * 0.07);
        g.box(0, low, 0, l, t, e.width);
        g.box(0, high - t, 0, l, t, e.width);
        g.box(0, low + t, 0, l, high - low - 2 * t, t * 0.8);
      } else g.box(0, low, 0, l, high - low, e.width + grow * 2);
    });
  };
  draw(set.mesh('structure', e.shape === 'steel' ? 'structure-steel' : 'structure-concrete', e.id), y0, y1);
  const under = level.elevation + geom.clearHeight;
  if (e.position === 'top' && y0 < under - 0.02) {
    // Only the part that shows below the ceiling and away from walls.
    const m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    if (!inSolid(geom, m)) {
      const room = geom.rooms.find((r) => pointInRegion(m, r.region))?.room;
      const mat = e.material ?? room?.ceiling ?? project.facade.trim;
      draw(set.mesh('column', resolveRef(project, mat), e.id), y0 - 0.01, under - 0.001, 0.01);
    }
  }
  return set.finish(`beam:${e.id}`);
}

function buildFooting(e: Footing): Chunk {
  const set = new PartSet(e.levelId);
  const b = set.mesh('structure', 'structure-concrete', e.id);
  const y0 = -e.founding;
  b.group((g) => {
    g.move(e.position.x, 0, -e.position.y).rotY(e.rotation);
    if (e.shape === 'pile') {
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.cylinder(dx! * e.width * 0.3, y0 - 4, dz! * e.length * 0.3, 0.2, 4, { seg: 20 });
      g.box(0, y0, 0, e.width, e.depth, e.length);
    } else if (e.shape === 'pad') {
      const edge = edgeDepth(e.depth);
      g.box(0, y0 - 0.075, 0, e.width + 0.15, 0.075, e.length + 0.15);
      g.box(0, y0, 0, e.width, edge, e.length);
      const w = e.width / 2;
      const l = e.length / 2;
      const k = 0.22;
      const top = y0 + e.depth;
      const lo = y0 + edge;
      g.quad([-w, lo, l], [w, lo, l], [k, top, k], [-k, top, k]);
      g.quad([w, lo, l], [w, lo, -l], [k, top, -k], [k, top, k]);
      g.quad([w, lo, -l], [-w, lo, -l], [-k, top, -k], [k, top, -k]);
      g.quad([-w, lo, -l], [-w, lo, l], [-k, top, k], [-k, top, -k]);
      g.quad([-k, top, k], [k, top, k], [k, top, -k], [-k, top, -k]);
    } else {
      g.box(0, y0 - 0.075, 0, e.width + 0.15, 0.075, e.length + 0.15);
      g.box(0, y0, 0, e.width, e.depth, e.length);
    }
  });
  return set.finish(`footing:${e.id}`);
}

function buildRailingEntity(ctx: HouseContext, r: Railing): Chunk {
  const { project } = ctx;
  const set = new PartSet(r.levelId);
  const path = r.path;
  if (path.length < 2) return set.finish(`railing:${r.id}`);
  const y = r.base ?? supportHeight(project, r.levelId, path[0]!);
  const b = new MeshBuilder('rail');
  const mats = railingMaterials(r.style, r.material && resolveRef(project, r.material));
  const wall = resolveRef(project, r.plinthMaterial ?? project.facade.wall);
  const geom = ctx.geoms[ctx.levels.findIndex((l) => l.id === r.levelId)];
  const space = geom && r.use === 'railing' ? standsIn(geom, path) : 'outside';
  if (r.use === 'hedge') {
    const m = set.mesh('site', r.material ?? 'leaf-dark', r.id);
    const n = r.closed ? path.length : path.length - 1;
    for (let i = 0; i < n; i++) {
      const p = path[i]!;
      const q = path[(i + 1) % path.length]!;
      const d = norm(sub(q, p));
      const l = dist(p, q);
      m.group((g) => {
        g.move((p.x + q.x) / 2, y, -(p.y + q.y) / 2).rotY((Math.atan2(d.y, d.x) * 180) / Math.PI);
        hedgeBlock(g, l + 0.45, r.height, 0.5);
      });
    }
    return set.finish(`railing:${r.id}`);
  }
  if (r.use === 'boundary' || (r.plinth ?? 0) > 0.05) {
    const base = r.style === 'solid' || r.style === 'none' ? r.height : Math.min(r.height, r.plinth ?? 0.6);
    const th = 0.15;
    const n = r.closed ? path.length : path.length - 1;
    const body = set.mesh('railing', wall, r.id, { space });
    const cope = set.mesh('railing', project.facade.trim, r.id, { space });
    for (let i = 0; i < n; i++) {
      const p = path[i]!;
      const q = path[(i + 1) % path.length]!;
      const d = norm(sub(q, p));
      const l = dist(p, q);
      const place = (m: MeshBuilder, fn: (g: MeshBuilder) => void) => m.group((g) => {
        g.move((p.x + q.x) / 2, y, -(p.y + q.y) / 2).rotY((Math.atan2(d.y, d.x) * 180) / Math.PI);
        fn(g);
      });
      place(body, (g) => g.box(0, -0.2, 0, l, base + 0.2, th, { upright: true }));
      place(cope, (g) => g.box(0, base, 0, l + 0.02, 0.05, th + 0.06, { r: 0.006 }));
      const posts = Math.max(1, Math.round(l / 3));
      const start = i === 0 || !r.closed ? 0 : 0;
      for (let k = start; k <= posts; k++) {
        const s = -l / 2 + (l * k) / posts;
        const tall = r.height + 0.12;
        place(body, (g) => g.box(s, -0.2, 0, 0.26, tall + 0.2, 0.26, { upright: true }));
        place(cope, (g) => g.box(s, tall, 0, 0.34, 0.06, 0.34, { r: 0.01 }));
      }
    }
    if (r.style !== 'solid' && r.style !== 'none' && r.height - base > 0.15) {
      buildRailing(b, (r.closed ? [...path, path[0]!] : path).map((p): Vec3 => [p.x, y + base + 0.05, -p.y]), { style: r.style, height: r.height - base - 0.05 });
    }
  } else buildRailing(b, path.map((p): Vec3 => [p.x, y, -p.y]), { style: r.style, height: r.height, closed: r.closed });
  if (r.style === 'solid' && !r.material) mats.base = project.facade.wall;
  set.add('railing', r.id, b, mats, space);
  return set.finish(`railing:${r.id}`);
}

/** Clipped hedge: a lumpy rounded block that catches light like foliage. */
export function hedgeBlock(b: MeshBuilder, l: number, h: number, d: number): void {
  const nu = Math.max(8, Math.round(l / 0.09));
  const bump = (x: number, y: number, z: number) =>
    0.028 * Math.sin(x * 23 + z * 7) * Math.sin(y * 19 + x * 5) + 0.02 * Math.sin(x * 47 + y * 31) * Math.sin(z * 41 + 1.3);
  const outline: Vec2[] = [];
  const r = Math.min(0.09, d / 4);
  outline.push({ x: d / 2, y: 0 });
  for (let i = 0; i <= 4; i++) outline.push({ x: d / 2 - r + Math.cos((i * Math.PI) / 8) * r, y: h - r + Math.sin((i * Math.PI) / 8) * r });
  for (let i = 0; i <= 4; i++) outline.push({ x: -d / 2 + r + Math.cos(((i + 4) * Math.PI) / 8) * r, y: h - r + Math.sin(((i + 4) * Math.PI) / 8) * r });
  outline.push({ x: -d / 2, y: 0 });
  const path = outline.flatMap((p, i) => {
    if (!i) return [p];
    const q = outline[i - 1]!;
    const n = Math.max(1, Math.round(dist(p, q) / 0.09));
    return Array.from({ length: n }, (_, k) => ({ x: q.x + ((p.x - q.x) * (k + 1)) / n, y: q.y + ((p.y - q.y) * (k + 1)) / n }));
  });
  const nv = path.length - 1;
  b.surface(nu, nv, (u, v) => {
    const f = v * nv;
    const i = Math.min(nv - 1, Math.floor(f));
    const p = path[i]!;
    const q = path[i + 1]!;
    const k = f - i;
    const x = (u - 0.5) * l;
    const y = p.y + (q.y - p.y) * k;
    const z = p.x + (q.x - p.x) * k;
    const e = bump(x, y, z);
    const s = 1 + e / (d / 2);
    return [x, y * (1 + e * 0.6), z * s];
  }, (u, v) => ({ x: u * l, y: v * (2 * h + d) }));
  for (const s of [-1, 1]) {
    b.group((g) => {
      g.move((s * l) / 2, 0, 0).rotY(s * 90);
      g.surface(8, 8, (u, v) => {
        const x = (u - 0.5) * d;
        const y = v * h * (1 - 0.06 * Math.abs(u - 0.5) * 2);
        return [x, y, bump(x * 3, y, s * 2)];
      }, (u, v) => ({ x: u * d, y: v * h }));
    });
  }
}

export type ItemBuilder = (ctx: HouseContext, item: Item) => Chunk;

/**
 * Turns a project into geometry. Keeps every group of geometry it made and only rebuilds a group
 * when something it depends on has changed, so that editing stays quick.
 */
export class HouseBuilder {
  private memo = new Map<string, { deps: unknown[]; value: Chunk }>();

  constructor(private readonly items: ItemBuilder, private readonly site: (ctx: HouseContext) => Chunk[]) {}

  private use(id: string, deps: unknown[], make: () => Chunk): Chunk {
    const hit = this.memo.get(id);
    if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value;
    const value = make();
    this.memo.set(id, { deps, value });
    return value;
  }

  build(project: Project): { chunks: Chunk[]; ctx: HouseContext } {
    const ctx = houseContext(project);
    const chunks: Chunk[] = [];
    const { facade, materials } = project;
    const voidDeps = ctx.byKind.stair;
    ctx.levels.forEach((level, i) => {
      const geom = ctx.geoms[i]!;
      const near = [geom, ctx.geoms[i - 1], ctx.geoms[i + 1], level, facade, materials];
      chunks.push(this.use(`walls:${level.id}`, [geom, level, facade, materials], () => buildWalls(ctx, i)));
      chunks.push(this.use(`rooms:${level.id}`, [...near, ...voidDeps], () => buildRooms(ctx, i)));
      chunks.push(this.use(`slab:${i}`, [...near, ...voidDeps, ...ctx.byKind.roof], () => buildSlab(ctx, i)));
      chunks.push(this.use(`guards:${level.id}`, [geom, level, ...voidDeps], () => buildVoidGuards(ctx, i)));
      const key = `openings:${level.id}`;
      const hit = this.openings.get(key);
      const deps = [geom, level, facade];
      if (hit && hit.deps.every((d, k) => d === deps[k])) chunks.push(...hit.value);
      else {
        const fresh = buildOpenings(ctx, i);
        const old = new Map(hit?.value.map((c) => [c.id, c]));
        // Untouched doors and windows keep their old geometry.
        const value = fresh.map((c) => {
          const o = old.get(c.id);
          return o && sameInstances(o, c) ? o : c;
        });
        this.openings.set(key, { deps, value });
        chunks.push(...value);
      }
    });
    const n = ctx.levels.length;
    if (n) chunks.push(this.use(`slab:${n}`, [ctx.geoms[n - 1], ctx.levels[n - 1], facade, ...voidDeps, ...ctx.byKind.roof], () => buildSlab(ctx, n)));
    const base = [facade, project.levels, ...ctx.geoms];
    for (const e of ctx.byKind.slab) if (!e.hidden) chunks.push(this.use(e.id, [e, ...base], () => buildSlabEntity(ctx, e)));
    for (const e of ctx.byKind.roof) if (!e.hidden) chunks.push(this.use(e.id, [e, facade, project.levels, project.settings, project.site.roadSide, ...ctx.geoms, ...ctx.byKind.roof], () => this.roof(ctx, e)));
    for (const e of ctx.byKind.stair) if (!e.hidden) chunks.push(this.use(e.id, [e, ...base], () => buildStairEntity(ctx, e)));
    const posts = ctx.byKind.column.filter((c) => c.decorative);
    for (const e of ctx.byKind.column) if (!e.hidden) chunks.push(this.use(e.id, [e, ...base, ...(e.decorative ? [] : [...posts, ctx.byKind.footing.find((f) => f.columns?.includes(e.id))])], () => buildColumn(ctx, e)));
    for (const e of ctx.byKind.beam) if (!e.hidden) chunks.push(this.use(e.id, [e, ...base], () => buildBeam(ctx, e)));
    for (const e of ctx.byKind.footing) if (!e.hidden) chunks.push(this.use(e.id, [e], () => buildFooting(e)));
    for (const e of ctx.byKind.railing) if (!e.hidden) chunks.push(this.use(e.id, [e, ...base], () => buildRailingEntity(ctx, e)));
    const ground = [project.levels, ctx.geoms[0], ...ctx.byKind.slab.filter((s) => !s.hidden)];
    for (const e of ctx.byKind.item) if (!e.hidden) chunks.push(this.use(e.id, [e, ...ground, ctx.geoms.find((g) => g.level.id === e.levelId)], () => this.items(ctx, e)));
    ctx.levels.forEach((level, i) => {
      const points = ctx.byKind.service.filter((s) => s.levelId === level.id && !s.hidden);
      if (points.length) chunks.push(this.use(`plates:${level.id}`, [ctx.geoms[i], level, ...points], () => buildPlates(ctx, i, points)));
    });
    const site = [project.site, facade, ctx.geoms[0], fenced(ctx), ...ctx.byKind.slab];
    const old = this.siteMemo;
    if (old && old.deps.length === site.length && old.deps.every((d, i) => d === site[i])) chunks.push(...old.value);
    else {
      this.siteMemo = { deps: site, value: this.site(ctx) };
      chunks.push(...this.siteMemo.value);
    }
    // Forget geometry of things that are gone.
    const live = new Set(chunks.map((c) => c));
    for (const [k, v] of this.memo) if (!live.has(v.value)) this.memo.delete(k);
    return { chunks, ctx };
  }

  private openings = new Map<string, { deps: unknown[]; value: Chunk[] }>();
  private siteMemo: { deps: unknown[]; value: Chunk[] } | null = null;

  private roof(ctx: HouseContext, r: Roof): Chunk {
    const { project } = ctx;
    const set = new PartSet(r.levelId);
    const f = project.facade;
    buildRoof(set, r, roofBase(ctx, r), topSlabOf(project), {
      wall: f.wall,
      trim: f.trim,
      soffit: resolveRef(project, r.soffit ?? f.trim),
      fascia: resolveRef(project, r.fascia ?? f.trim),
      north: project.settings.north,
      south: project.settings.place.lat >= 0,
      courts: ctx.geoms.flatMap((g) => (g.level.elevation < roofBase(ctx, r) - 0.5 ? g.rooms.filter((q) => q.room?.open === 'sky').map((q) => q.region.outer) : [])),
      pipes: gutterPipes(ctx, r),
    }, lowestLevel(project).elevation > 0 ? 0 : lowestLevel(project).elevation);
    return set.finish(`roof:${r.id}`);
  }
}

function sameInstances(a: Chunk, b: Chunk): boolean {
  if (a.instances.length !== b.instances.length) return false;
  return a.instances.every((x, i) => {
    const y = b.instances[i]!;
    return x.key === y.key && x.matrix.every((m, k) => Math.abs(m - y.matrix[k]!) < 1e-7) && Object.keys(y.materials).every((k) => x.materials[k] === y.materials[k]);
  });
}

export { clamp, perp };
