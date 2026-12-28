import { stairLayout } from '@/build/stairs';
import { roofLines, roofPlanes } from '@/geometry/roof';
import { bounds } from '@/geometry/polygon';
import { newStair } from '@/model/create';
import { createProject } from '@/model/defaults';
import { serviceSymbol } from '@/drawings/services';
import type { Column, RoofStyle, ServiceType, StairShape, Vec2 } from '@/model/types';

type Kind =
  | { kind: 'wall'; t: number; hatch?: boolean }
  | { kind: 'glass' | 'low' | 'hedge' }
  | { kind: 'stair'; shape: StairShape }
  | { kind: 'roof'; style: RoofStyle }
  | { kind: 'column'; shape: Column['shape'] };

const box = { width: 48, height: 48, viewBox: '0 0 48 48', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
const blank = createProject({ name: 'glyph' });

/** Small drawings for the build tiles, made by the same code that draws the plan. */
export function GlyphOf(p: Kind) {
  switch (p.kind) {
    case 'wall': {
      const h = p.t * 46;
      return (
        <svg {...box}>
          <rect x={5} y={24 - h / 2} width={38} height={h} fill={p.hatch ? 'none' : 'currentColor'} />
          {p.hatch && [0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${8 + i * 6} ${24 + h / 2}l5 ${-h}`} strokeWidth={1} />)}
        </svg>
      );
    }
    case 'glass':
      return <svg {...box}><rect x={5} y={20} width={38} height={8} /><path d="M5 24h38M17.7 20v8M30.3 20v8" strokeWidth={1} /></svg>;
    case 'low':
      return <svg {...box}><path d="M6 32V22h36v10zM6 27h36" /><path d="M6 22l4-5h36l-4 5M46 17v10l-4 5" /></svg>;
    case 'hedge':
      return <svg {...box}><path d="M6 33V22c0-3 3-4 5-3 1-3 5-3 7-1 2-3 6-2 7 0 2-3 6-2 7 1 3-2 8 0 8 4v10z" /><path d="M14 27l2 2m6-5l2 2m6 1l2 2" strokeWidth={1.1} /></svg>;
    case 'stair': {
      const s = newStair(blank, 'L0', { x: 0, y: 0 }, 90, p.shape, { steps: p.shape === 'spiral' ? 14 : 11, tread: 0.27 });
      const l = stairLayout(s, 3);
      const f = fit(l.steps.flatMap((q) => q.ring));
      const line = l.line.map((q) => f(q.p));
      return (
        <svg {...box} strokeWidth={1}>
          {l.steps.map((q, i) => <path key={i} d={`M${q.ring.map((v) => f(v)).map((v) => `${v.x} ${v.y}`).join('L')}Z`} />)}
          <path d={`M${line.map((v) => `${v.x} ${v.y}`).join('L')}`} stroke="var(--accent)" strokeWidth={1.6} />
        </svg>
      );
    }
    case 'roof': {
      const ring: Vec2[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 7 }, { x: 0, y: 7 }];
      const planes = roofPlanes(ring, p.style, p.style === 'flat' ? 0 : p.style === 'mansard' ? 65 : 32, p.style === 'shed' ? 90 : undefined);
      // Seen from a corner, a little from above.
      const see = (x: number, y: number, h: number): Vec2 => ({ x: x * 0.9 + y * 0.42, y: y * 0.36 + (h - x * 0.02) * 0.95 });
      const lift = p.style === 'flat' ? 0.9 : 0;
      const faces = planes.map((q) => ({ pts: q.points.map((v) => see(v.x, v.y, v.h + 2.4 + lift)), depth: Math.max(...q.points.map((v) => v.y)) })).sort((a, b) => b.depth - a.depth);
      const walls = [[ring[0]!, ring[1]!], [ring[1]!, ring[2]!]].map(([a, b]) => [see(a!.x, a!.y, 0), see(b!.x, b!.y, 0), see(b!.x, b!.y, 2.4 + lift), see(a!.x, a!.y, 2.4 + lift)]);
      const f = fit([...faces.flatMap((q) => q.pts), ...walls.flat()]);
      const d = (pts: Vec2[]): string => `M${pts.map((v) => f(v)).map((v) => `${v.x.toFixed(1)} ${v.y.toFixed(1)}`).join('L')}Z`;
      void roofLines;
      return (
        <svg {...box} strokeWidth={1.1}>
          {walls.map((w, i) => <path key={i} d={d(w)} />)}
          {faces.map((q, i) => <path key={i} d={d(q.pts)} fill="color-mix(in srgb, var(--accent) 26%, var(--raise))" />)}
        </svg>
      );
    }
    case 'column':
      return (
        <svg {...box}>
          {p.shape === 'rect' && <rect x={15} y={11} width={18} height={26} fill="currentColor" />}
          {p.shape === 'round' && <circle cx={24} cy={24} r={12} fill="currentColor" />}
          {p.shape === 'steel' && <path d="M12 12h24v4H26v16h10v4H12v-4h10V16H12z" fill="currentColor" />}
        </svg>
      );
  }
}

/** Fits plan points into the 48-pixel box, y up. */
function fit(pts: Vec2[]): (p: Vec2) => Vec2 {
  const b = bounds(pts);
  const k = 40 / Math.max(b.maxX - b.minX, b.maxY - b.minY);
  return (p) => ({ x: 24 + (p.x - (b.minX + b.maxX) / 2) * k, y: 24 - (p.y - (b.minY + b.maxY) / 2) * k });
}

/** The drawing symbol of a socket, a lamp or a tap. */
export function PointGlyph({ type, size = 34 }: { type: ServiceType; size?: number }) {
  const at = (p: Vec2): string => `${(p.x * 100).toFixed(1)} ${(-p.y * 100).toFixed(1)}`;
  const colour = (c: string | undefined): string => (c === 'paper' ? 'none' : 'currentColor');
  return (
    <svg width={size} height={size} viewBox="-22 -22 44 44" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      {serviceSymbol(type, 1.1).map((p, i) => {
        if (p.k === 'line') return <path key={i} d={`M${at(p.a)}L${at(p.b)}`} />;
        if (p.k === 'path') return <path key={i} d={`M${p.pts.map(at).join('L')}${p.closed ? 'Z' : ''}`} fill={p.fill ? colour(p.fill.color) : 'none'} stroke={p.pen ? undefined : 'none'} />;
        if (p.k === 'arc') return <circle key={i} cx={p.c.x * 100} cy={-p.c.y * 100} r={p.r * 100} fill={p.fill ? colour(p.fill.color) : 'none'} />;
        return p.k === 'text' ? <text key={i} x={0} y={0} fontSize={13} fontWeight={600} fill="currentColor" stroke="none" textAnchor="middle" dominantBaseline="central">{p.text}</text> : null;
      })}
    </svg>
  );
}
