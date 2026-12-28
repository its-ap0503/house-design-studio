import type { HouseContext } from '@/build/house';
import { bounds, pointInRegion } from '@/geometry/polygon';
import { cross, dist, dot, fromAngle, lerp2, nearestOnSegment, norm, rad, sub } from '@/geometry/vec';
import type { Beam, Column, Footing, Id, Vec2 } from '@/model/types';
import { framed } from './area';
import { STEEL_STIFFNESS, concreteStiffness, footTop, steelSection, steelValues, twist } from './materials';
import type { FrameBar, FrameNode } from './solve';

/** One beam or column of the project inside the frame. */
export interface Member {
  id: Id;
  kind: 'beam' | 'column';
  /** Beams: the floor they carry, 0 for ground beams. Columns: the level they stand on. */
  floor: number;
  entity: Beam | Column;
  length: number;
  /** Its bars in the frame, from start to end or from foot to head. */
  bars: number[];
  /** Where those bars start and end along the member, m. */
  stops: number[];
  /** Nodes at the stops. */
  nodes: number[];
  /** Stops that rest on a column. */
  onColumn: boolean[];
  /** Beams: whether the start and the end are held by something. */
  held: [boolean, boolean];
}

export interface FrameIssue {
  tone: 'bad' | 'warn' | 'info';
  text: string;
  ids: Id[];
}

export interface FrameModel {
  nodes: FrameNode[];
  bars: FrameBar[];
  members: Member[];
  /** Middle of every slab, for floors 1 and up. Filled in once the weights are known. */
  middles: { x: number; y: number }[];
  /** Height of the frame nodes of every floor, 0 is the plinth. */
  heights: number[];
  /** Beams by floor: the member and its line on the plan. */
  beamsOn: Member[][];
  issues: FrameIssue[];
  /** Columns that carry nothing below them and stand on a beam. */
  planted: Set<Id>;
}

/** How far a beam may miss the middle of a column and still rest on it. */
const REACH = 0.3;

const beamEnds = (b: Beam): { d: Vec2; l: number } => ({ d: norm(sub(b.b, b.a)), l: dist(b.a, b.b) });

/** Turns the columns and beams of the project into a frame of nodes and bars. */
export function frameModel(house: HouseContext): FrameModel {
  const ctx = framed(house);
  const { project, levels } = ctx;
  const s = project.structure;
  const code = project.settings.codes;
  const Ec = concreteStiffness(code, s.concrete);
  const nodes: FrameNode[] = [];
  const bars: FrameBar[] = [];
  const members: Member[] = [];
  const issues: FrameIssue[] = [];
  const planted = new Set<Id>();
  const n = levels.length;
  const heights = [levels[0]!.elevation - levels[0]!.slab, ...levels.map((l) => l.elevation + l.height)];
  const beamsOn: Member[][] = Array.from({ length: n + 1 }, () => []);
  const middles = Array.from({ length: n }, (_x, i) => {
    const pts = (ctx.slabs[i + 1] ?? []).flatMap((r) => r.outer);
    const b = pts.length ? bounds(pts) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  });
  const levelOf = (id: Id): number => levels.findIndex((l) => l.id === id);
  const columns = ctx.byKind.column.filter((c) => !c.decorative && levelOf(c.levelId) >= 0);
  const beams = ctx.byKind.beam.filter((b) => levelOf(b.levelId) >= 0 && dist(b.a, b.b) > 0.1);
  const footings = new Map<Id, Footing>();
  for (const f of ctx.byKind.footing) for (const c of f.columns ?? []) footings.set(c, f);

  const at: number[][] = heights.map(() => []);
  const slabHere = (floor: number, p: Vec2): boolean => floor > 0 && (ctx.slabs[floor] ?? []).some((r) => pointInRegion(p, r) || r.outer.some((q, i) => nearestOnSegment(p, q, r.outer[(i + 1) % r.outer.length]!).distance < 0.35));
  const nodeAt = (floor: number, p: Vec2, reach = 0.12): number => {
    const hit = at[floor]!.find((i) => dist(nodes[i] as Vec2, p) < reach);
    if (hit !== undefined) return hit;
    nodes.push({ x: p.x, y: p.y, z: heights[floor]!, slab: slabHere(floor, p) ? floor - 1 : -1 });
    at[floor]!.push(nodes.length - 1);
    return nodes.length - 1;
  };

  // Columns first: beams then find them. Every column gets a node at its foot and at its head.
  const heads: { floor: number; node: number; c: Column }[] = [];
  const hasGround = beams.some((b) => floorOf(ctx, b) === 0);
  const feet = new Map<number, number[]>();
  for (const c of [...columns].sort((a, b) => levelOf(a.levelId) - levelOf(b.levelId))) {
    const level = levelOf(c.levelId);
    const head = nodeAt(level + 1, c.position, 0.2);
    heads.push({ floor: level + 1, node: head, c });
    const stops = [0];
    const list: number[] = [];
    if (level === 0) {
      const z = Math.min(footTop(s, footings.get(c.id)), heights[0]! - 0.3);
      nodes.push({ x: c.position.x, y: c.position.y, z, slab: -1, fixed: true });
      list.push(nodes.length - 1);
      feet.set(nodes.length - 1, []);
      if (hasGround) {
        const g = nodeAt(0, c.position, 0.2);
        heads.push({ floor: 0, node: g, c });
        list.push(g);
        stops.push(heights[0]! - z);
      }
      list.push(head);
      stops.push(heights[1]! - z);
    } else {
      const foot = nodeAt(level, c.position, 0.2);
      if (!heads.some((h) => h.floor === level && h.c !== c && levelOf(h.c.levelId) === level - 1 && h.node === foot)) planted.add(c.id);
      heads.push({ floor: level, node: foot, c });
      list.push(foot, head);
      stops.push(heights[level + 1]! - heights[level]!);
    }
    const side = fromAngle(rad(c.rotation));
    const m: Member = { id: c.id, kind: 'column', floor: level, entity: c, length: stops[stops.length - 1]!, bars: [], stops, nodes: list, onColumn: list.map(() => true), held: [true, true] };
    const props = columnProps(c, Ec, code);
    for (let i = 0; i + 1 < list.length; i++) {
      m.bars.push(bars.length);
      bars.push({ a: list[i]!, b: list[i + 1]!, side, ...props });
    }
    members.push(m);
  }

  for (let floor = 0; floor <= n; floor++) {
    const here = beams.filter((b) => floorOf(ctx, b) === floor).map((b) => ({ b, ...beamEnds(b) }));
    const props = here.map(({ b }) => beamProps(b, Ec, code));
    const found = here.map(({ b, d, l }) => {
      const list: { s: number; node: number; column: boolean }[] = [];
      for (const h of heads) {
        if (h.floor !== floor) continue;
        const p = nodes[h.node]!;
        const v = sub(p, b.a);
        const s = dot(v, d);
        const off = Math.abs(cross(d, v));
        const half = Math.max(h.c.width, h.c.depth) / 2;
        if (off > Math.max(REACH, half + b.width / 2) - 0.02 || s < -Math.max(REACH, half + 0.05) || s > l + Math.max(REACH, half + 0.05)) continue;
        if (!list.some((q) => q.node === h.node)) list.push({ s: Math.min(l, Math.max(0, s)), node: h.node, column: true });
      }
      return list;
    });
    for (let i = 0; i < here.length; i++) {
      for (let j = i + 1; j < here.length; j++) {
        const p = here[i]!;
        const q = here[j]!;
        const k = cross(p.d, q.d);
        if (Math.abs(k) < 0.05) {
          // Two beams in one line meet at their ends.
          for (const [e, sp] of [[p.b.a, 0], [p.b.b, p.l]] as const) for (const [f, sq] of [[q.b.a, 0], [q.b.b, q.l]] as const) {
            if (dist(e, f) > 0.25 || found[i]!.some((x) => Math.abs(x.s - sp) < REACH) || found[j]!.some((x) => Math.abs(x.s - sq) < REACH)) continue;
            const node = nodeAt(floor, lerp2(e, f, 0.5));
            found[i]!.push({ s: sp, node, column: false });
            found[j]!.push({ s: sq, node, column: false });
          }
          continue;
        }
        const v = sub(q.b.a, p.b.a);
        const sp = cross(v, q.d) / k;
        const sq = cross(v, p.d) / k;
        if (sp < -0.25 || sp > p.l + 0.25 || sq < -0.25 || sq > q.l + 0.25) continue;
        const x = { x: p.b.a.x + p.d.x * sp, y: p.b.a.y + p.d.y * sp };
        // Both already rest on one column here.
        const both = found[i]!.find((c) => c.column && dist(nodes[c.node] as Vec2, x) < 0.45 && found[j]!.some((o) => o.node === c.node));
        if (both) continue;
        const node = nodeAt(floor, x);
        if (!found[i]!.some((o) => o.node === node)) found[i]!.push({ s: Math.min(p.l, Math.max(0, sp)), node, column: false });
        if (!found[j]!.some((o) => o.node === node)) found[j]!.push({ s: Math.min(q.l, Math.max(0, sq)), node, column: false });
      }
    }
    for (const [i, { b, l }] of here.entries()) {
      const list = found[i]!;
      const held: [boolean, boolean] = [list.some((q) => q.s < REACH), list.some((q) => q.s > l - REACH)];
      if (!held[0]) list.push({ s: 0, node: nodeAt(floor, b.a, 0.05), column: false });
      if (!held[1]) list.push({ s: l, node: nodeAt(floor, b.b, 0.05), column: false });
      list.sort((p, q) => p.s - q.s);
      const m: Member = { id: b.id, kind: 'beam', floor, entity: b, length: l, bars: [], stops: [], nodes: [], onColumn: [], held };
      for (const q of list) {
        const last = m.nodes[m.nodes.length - 1];
        if (last !== undefined && (last === q.node || q.s - m.stops[m.stops.length - 1]! < 0.03)) {
          if (q.column) m.onColumn[m.onColumn.length - 1] = true;
          continue;
        }
        if (last !== undefined) {
          m.bars.push(bars.length);
          bars.push({ a: last, b: q.node, ...props[i]! });
        }
        m.nodes.push(q.node);
        m.stops.push(q.s);
        m.onColumn.push(q.column);
      }
      if (!m.bars.length) continue;
      members.push(m);
      beamsOn[floor]!.push(m);
    }
    // Steel beams that end on another beam are bolted to its web and turn freely there. Where no beam runs on past the spot, those in
    // one line are joined stiffly, or all of them when none is: with every end free to turn, nothing would hold the spot up.
    const wayOf = (m: Member): Vec2 => beamEnds(m.entity as Beam).d;
    const lined = (o: Member, q: Member): boolean => q !== o && Math.abs(cross(wayOf(o), wayOf(q))) < 0.05;
    // A beam that sticks out from its only support would swing down if it could turn there. It runs on into the beam in line with it.
    const swings = new Set(beamsOn[floor]!.filter((m) => m.nodes.filter((n, i) => m.onColumn[i] || beamsOn[floor]!.some((o) => o !== m && o.nodes.includes(n))).length < 2));
    for (const m of beamsOn[floor]!) {
      if ((m.entity as Beam).shape !== 'steel' || swings.has(m)) continue;
      for (const [end, i] of [[0, 0], [1, m.nodes.length - 1]] as const) {
        if (m.onColumn[i] || !m.held[end]) continue;
        const others = beamsOn[floor]!.filter((o) => o !== m && o.nodes.includes(m.nodes[i]!));
        if (others.some((o) => swings.has(o) && lined(m, o))) continue;
        const through = others.some((o) => o.nodes[0] !== m.nodes[i] && o.nodes[o.nodes.length - 1] !== m.nodes[i]);
        const meets = [m, ...others];
        const inLine = (o: Member): boolean => meets.some((q) => lined(o, q));
        if (!through && (inLine(m) || !meets.some(inLine))) continue;
        const bar = bars[m.bars[end ? m.bars.length - 1 : 0]!]!;
        if (end) bar.pinB = true;
        else bar.pinA = true;
      }
    }
  }
  return dropLoose({ nodes, bars, members, middles, heights, beamsOn, issues, planted });
}

/** Floor a beam carries: 0 is the plinth. */
export function floorOf(ctx: HouseContext, b: Beam): number {
  const level = ctx.levels.findIndex((l) => l.id === b.levelId);
  return b.position === 'plinth' ? level : level + 1;
}

function columnProps(c: Column, Ec: number, code: 'IS' | 'ACI' | 'EC'): Omit<FrameBar, 'a' | 'b'> {
  if (c.shape === 'steel') {
    const v = steelValues(steelSection(code, 'columns', c.width, c.depth));
    return { E: STEEL_STIFFNESS, G: STEEL_STIFFNESS / 2.6, A: v.A, Iy: v.I, Iz: v.Iw, J: v.J };
  }
  if (c.shape === 'round') {
    const I = (Math.PI * c.width ** 4) / 64;
    return { E: Ec, G: Ec / 2.4, A: (Math.PI * c.width ** 2) / 4, Iy: 0.7 * I, Iz: 0.7 * I, J: 0.6 * I };
  }
  return { E: Ec, G: Ec / 2.4, A: c.width * c.depth, Iy: (0.7 * c.width * c.depth ** 3) / 12, Iz: (0.7 * c.depth * c.width ** 3) / 12, J: 0.3 * twist(c.width, c.depth) };
}

function beamProps(b: Beam, Ec: number, code: 'IS' | 'ACI' | 'EC'): Omit<FrameBar, 'a' | 'b'> {
  if (b.shape === 'steel') {
    const v = steelValues(steelSection(code, 'beams', b.width, b.depth));
    // The slab on top keeps the beam from bending sideways.
    return { E: STEEL_STIFFNESS, G: STEEL_STIFFNESS / 2.6, A: v.A, Iy: v.I, Iz: v.Iw, J: v.J };
  }
  // Cracked concrete keeps about a third of its stiffness in bending and little of it in twisting.
  return { E: Ec, G: Ec / 2.4, A: b.width * b.depth, Iy: (0.35 * b.width * b.depth ** 3) / 12, Iz: (0.35 * b.depth * b.width ** 3) / 12, J: 0.05 * twist(b.width, b.depth) };
}

/** Leaves out what nothing holds up, and says so. */
function dropLoose(m: FrameModel): FrameModel {
  const next: number[][] = m.nodes.map(() => []);
  for (const b of m.bars) {
    next[b.a]!.push(b.b);
    next[b.b]!.push(b.a);
  }
  const safe = new Set<number>();
  const list = m.nodes.flatMap((p, i) => (p.fixed ? [i] : []));
  for (let i = 0; i < list.length; i++) {
    if (safe.has(list[i]!)) continue;
    safe.add(list[i]!);
    list.push(...next[list[i]!]!);
  }
  const loose = m.members.filter((q) => !safe.has(q.nodes[0]!));
  const free = new Set(loose.map((q) => q.id));
  if (loose.some((q) => q.kind === 'beam')) m.issues.push({ tone: 'bad', text: 'These beams rest on nothing. Put a column under them or run them on to another beam.', ids: loose.filter((q) => q.kind === 'beam').map((q) => q.id) });
  if (loose.some((q) => q.kind === 'column')) m.issues.push({ tone: 'bad', text: 'These columns stand on nothing. Put a column or a beam below them.', ids: loose.filter((q) => q.kind === 'column').map((q) => q.id) });
  // Nodes that nothing uses would leave holes in the equations.
  const keep = m.nodes.map((_p, i) => safe.has(i) && (m.nodes[i]!.fixed || next[i]!.length > 0));
  const index = new Map<number, number>();
  const nodes = m.nodes.filter((_p, i) => {
    if (keep[i]) index.set(i, index.size);
    return keep[i];
  });
  const barIndex = new Map<number, number>();
  const bars = m.bars.filter((b, i) => {
    const ok = index.has(b.a) && index.has(b.b);
    if (ok) barIndex.set(i, barIndex.size);
    return ok;
  }).map((b) => ({ ...b, a: index.get(b.a)!, b: index.get(b.b)! }));
  const members = m.members.filter((q) => !free.has(q.id)).map((q) => ({ ...q, bars: q.bars.map((i) => barIndex.get(i)!), nodes: q.nodes.map((i) => index.get(i)!) }));
  const byId = new Map(members.map((q) => [q.id, q]));
  return { ...m, nodes, bars, members, beamsOn: m.beamsOn.map((l) => l.map((q) => byId.get(q.id)).filter((q) => q !== undefined)) };
}
