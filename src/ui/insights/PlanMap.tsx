import { Maximize, Minus, Plus } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Grid } from '@/analysis/light';
import { LOOKS, Painter, type PlanView, toModel, toScreen } from '@/drawings/canvas';
import { type PlanOptions, drawPlan } from '@/drawings/plan';
import { levelBounds, levelGeom } from '@/geometry/level';
import { type Region, bounds, pointInRegion } from '@/geometry/polygon';
import { outline } from '@/model/edit';
import type { Id, Project, Vec2 } from '@/model/types';
import { useStore } from '@/store/store';
import { IconButton } from '../kit';
import { css, isDark } from './colours';

export interface RoomNote {
  /** Second line under the name of the room. */
  text: string;
  /** Fill of the whole room. */
  fill?: string;
}

/** Values over the floor, coloured cell by cell. */
export interface Heat {
  grid: Grid;
  colour: (value: number) => [number, number, number];
}

/** Draws something of its own over the plan, in screen pixels. `size` is that of the whole picture. */
export type Extra = (g: CanvasRenderingContext2D, at: (p: Vec2) => Vec2, size: Vec2) => void;

const trace = (g: CanvasRenderingContext2D, pts: readonly Vec2[], at: (p: Vec2) => Vec2): void => {
  pts.forEach((p, i) => { const q = at(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
  g.closePath();
};

/** Cells as a small picture. Colours run on under the walls, so that no pale rim shows when it is stretched. */
function heatPicture(h: Heat): HTMLCanvasElement {
  const { nx, ny, values } = h.grid;
  const c = document.createElement('canvas');
  c.width = nx;
  c.height = ny;
  const v = Float32Array.from(values);
  for (let pass = 0; pass < 3; pass++) {
    const was = Float32Array.from(v);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      if (was[y * nx + x]! >= 0) continue;
      let [s, n] = [0, 0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
        const [a, b] = [x + dx, y + dy];
        const q = a < 0 || b < 0 || a >= nx || b >= ny ? -1 : was[b * nx + a]!;
        if (q >= 0) { s += q; n++; }
      }
      if (n) v[y * nx + x] = s / n;
    }
  }
  const img = new ImageData(nx, ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const q = v[y * nx + x]!;
    if (q < 0) continue;
    const [r, g, b] = h.colour(q);
    const i = ((ny - 1 - y) * nx + x) * 4;
    img.data.set([r, g, b, 255], i);
  }
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

/** One floor of the house with colours, words and highlights on it. Wheel zooms, dragging moves. */
export function PlanMap({ project, levelId, notes = {}, heat, extra, lit = [], furniture = true, tip, onPick, children }: {
  project: Project; levelId: Id; notes?: Record<Id, RoomNote>; heat?: Heat | null; extra?: Extra | null; lit?: readonly Id[]; furniture?: boolean;
  tip?: (at: Vec2, room: Id | null) => ReactNode; onPick?: (room: Id | null) => void; children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<{ cx: number; cy: number; scale: number; own: boolean }>({ cx: 0, cy: 0, scale: 40, own: false });
  const theme = useStore((s) => s.prefs.theme);
  const [hover, setHover] = useState<{ x: number; y: number; at: Vec2; room: Id | null } | null>(null);
  const geom = useMemo(() => levelGeom(project, levelId), [project, levelId]);
  const picture = useMemo(() => (heat ? heatPicture(heat) : null), [heat]);
  const box = useMemo(() => {
    const b = levelBounds(geom);
    // Balconies and terraces belong to the picture, the garden does not.
    const more = Object.values(project.entities).flatMap((e) => (e.kind === 'slab' && e.levelId === levelId && ['balcony', 'porch'].includes(e.use) ? e.polygon : []));
    return more.length ? bounds([{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }, ...more]) : b;
  }, [geom, project, levelId]);

  const paint = useCallback(() => {
    const el = canvas.current;
    const h = host.current;
    if (!el || !h) return;
    const [w, hh] = [h.clientWidth, h.clientHeight];
    if (w < 20 || hh < 20) return;
    const ratio = devicePixelRatio || 1;
    if (el.width !== Math.round(w * ratio) || el.height !== Math.round(hh * ratio)) { el.width = Math.round(w * ratio); el.height = Math.round(hh * ratio); }
    const s = view.current;
    if (!s.own) {
      s.scale = Math.min((w - 90) / Math.max(1, box.maxX - box.minX), (hh - 130) / Math.max(1, box.maxY - box.minY), 130);
      s.cx = (box.minX + box.maxX) / 2;
      s.cy = (box.minY + box.maxY) / 2;
    }
    const v: PlanView = { cx: s.cx, cy: s.cy, scale: s.scale, w, h: hh, ratio };
    const at = (p: Vec2): Vec2 => toScreen(v, p);
    const tones = LOOKS[isDark() ? 'colour-dark' : 'colour'];
    const styles = getComputedStyle(document.documentElement);
    const token = (n: string): string => styles.getPropertyValue(n).trim();
    const g = el.getContext('2d', { alpha: false })!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = tones.paper;
    g.fillRect(0, 0, w, hh);
    const px = 3.2;
    const o: PlanOptions = { rooms: 'none', walls: 'solid', furniture, ceiling: false, dimensions: false, labels: false, services: false, columns: true, beams: false, footings: false, roof: false, site: false, below: false, units: project.settings.units, mm: px / s.scale };
    const parts = drawPlan(project, levelId, o);
    const rooms = geom.rooms.filter((r) => r.room);
    const clip = (list: readonly Region[]): void => { g.beginPath(); for (const r of list) { trace(g, r.outer, at); for (const q of r.holes) trace(g, q, at); } };

    // Colours lie on the floor, below everything else.
    if (heat && picture && heat.grid.levelId === levelId) {
      g.save();
      clip(rooms.map((r) => r.region));
      g.clip('evenodd');
      const { x0, y0, step, nx, ny } = heat.grid;
      const p = at({ x: x0, y: y0 + ny * step });
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(picture, p.x, p.y, nx * step * s.scale, ny * step * s.scale);
      g.restore();
    }
    for (const r of rooms) {
      const fill = notes[r.id]?.fill;
      if (!fill) continue;
      clip([r.region]);
      g.fillStyle = fill;
      g.fill('evenodd');
    }
    // Furniture stays faint, so that the colours can be read.
    const near = (q: { id: Id | null }): boolean => {
      const e = q.id ? project.entities[q.id] : undefined;
      return e?.kind === 'item' && e.position.x > box.minX - 0.3 && e.position.x < box.maxX + 0.3 && e.position.y > box.minY - 0.3 && e.position.y < box.maxY + 0.3;
    };
    const things = parts.filter((q) => (q.what === 'item' && near(q)) || q.what === 'stair');
    if (things.length) {
      const layer = document.createElement('canvas');
      layer.width = el.width;
      layer.height = el.height;
      new Painter(layer.getContext('2d')!, v, { ...tones, paper: 'rgba(0,0,0,0)', textures: false }, px, project).draw(things);
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 0.42;
      g.drawImage(layer, 0, 0);
      g.restore();
    }
    new Painter(g, v, tones, px, project).draw(parts.filter((q) => !['item', 'stair', 'slab', 'room', 'railing'].includes(q.what) || (q.what === 'slab' && q.id && ['balcony', 'porch'].includes((project.entities[q.id] as { use?: string }).use ?? ''))));
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (extra) { g.save(); extra(g, at, { x: w, y: hh }); g.restore(); }

    // What a tip is about.
    if (lit.length) {
      const own = new Set(lit);
      g.lineJoin = 'round';
      for (const r of rooms) {
        if (!own.has(r.id)) continue;
        clip([r.region]);
        g.strokeStyle = token('--pick');
        g.lineWidth = 2.5;
        g.stroke();
      }
      for (const id of lit) {
        const e = project.entities[id];
        if (!e || e.kind === 'room' || e.levelId !== levelId) continue;
        const ring = outline(project, e);
        if (ring.length < 3) continue;
        g.beginPath();
        trace(g, ring, at);
        g.fillStyle = token('--pick');
        g.globalAlpha = 0.22;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = token('--pick');
        g.lineWidth = 2;
        g.stroke();
      }
    }

    // Names and values, on paper so that they read on any colour.
    g.textAlign = 'center';
    const size = Math.min(14, Math.max(10.5, s.scale * 0.24));
    for (const r of rooms) {
      const note = notes[r.id];
      if (r.area * s.scale * s.scale < 1700) continue;
      const c = at(r.center);
      const name = r.room!.name;
      g.font = `600 ${size}px Plex, sans-serif`;
      const room = r.clear * 2 * s.scale - 6;
      const small = g.measureText(name).width > Math.max(room, 40) * 1.6;
      const lines = [...(small && note ? [] : [name]), ...(note?.text ? [note.text] : [])];
      if (!lines.length) continue;
      const wide = Math.max(...lines.map((t, i) => { g.font = `${i || small ? 400 : 600} ${size}px Plex, sans-serif`; return g.measureText(t).width; }));
      const hi = lines.length * size * 1.3;
      g.globalAlpha = 0.86;
      g.fillStyle = tones.paper;
      g.beginPath();
      g.roundRect(c.x - wide / 2 - 6, c.y - hi / 2 - 3, wide + 12, hi + 6, 5);
      g.fill();
      g.globalAlpha = 1;
      lines.forEach((t, i) => {
        g.font = `${i || (small && note) ? 400 : 600} ${size}px Plex, sans-serif`;
        g.fillStyle = token(i ? '--ink-2' : '--ink');
        g.fillText(t, c.x, c.y - hi / 2 + size * (1.02 + i * 1.3));
      });
    }
  }, [box, extra, furniture, geom, heat, levelId, lit, notes, picture, project]);

  useEffect(() => { view.current.own = false; }, [levelId, project.id]);
  useEffect(() => {
    let raf = requestAnimationFrame(paint);
    const again = (): void => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); };
    const watch = new ResizeObserver(again);
    watch.observe(host.current!);
    void document.fonts.ready.then(again);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, [paint, theme]);

  const zoom = useCallback((k: number, x?: number, y?: number): void => {
    const h = host.current!;
    const s = view.current;
    const v: PlanView = { cx: s.cx, cy: s.cy, scale: s.scale, w: h.clientWidth, h: h.clientHeight, ratio: 1 };
    const p = toModel(v, x ?? v.w / 2, y ?? v.h / 2);
    const scale = Math.min(600, Math.max(6, s.scale * k));
    s.cx = p.x - (p.x - s.cx) * (s.scale / scale);
    s.cy = p.y - (p.y - s.cy) * (s.scale / scale);
    s.scale = scale;
    s.own = true;
    paint();
  }, [paint]);
  useEffect(() => {
    const h = host.current!;
    const wheel = (e: WheelEvent): void => { e.preventDefault(); const b = h.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.0014), e.clientX - b.left, e.clientY - b.top); };
    h.addEventListener('wheel', wheel, { passive: false });
    return () => h.removeEventListener('wheel', wheel);
  }, [zoom]);

  const point = (e: React.PointerEvent): { x: number; y: number; at: Vec2; room: Id | null } => {
    const b = host.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - b.left, e.clientY - b.top];
    const s = view.current;
    const at = toModel({ cx: s.cx, cy: s.cy, scale: s.scale, w: b.width, h: b.height, ratio: 1 }, x, y);
    return { x, y, at, room: geom.rooms.find((r) => r.room && pointInRegion(at, r.region))?.id ?? null };
  };
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const words = hover && tip ? tip(hover.at, hover.room) : null;
  return (
    <div ref={host} className="plan-map"
      onPointerDown={(e) => { if (e.button === 2) return; drag.current = { x: e.clientX, y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return setHover(point(e));
        const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        d.moved = true;
        d.x = e.clientX;
        d.y = e.clientY;
        const s = view.current;
        s.cx -= dx / s.scale;
        s.cy += dy / s.scale;
        s.own = true;
        setHover(null);
        paint();
      }}
      onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d && !d.moved) onPick?.(point(e).room); }}
      onPointerLeave={() => setHover(null)}>
      <canvas ref={canvas} aria-label="Floor plan" />
      <div className="float" style={{ left: 12, bottom: 12 }} onPointerDown={(e) => e.stopPropagation()}>
        <IconButton small icon={<Minus size={15} />} label="Zoom out" onClick={() => zoom(1 / 1.3)} />
        <IconButton small icon={<Plus size={15} />} label="Zoom in" onClick={() => zoom(1.3)} />
        <IconButton small icon={<Maximize size={14} />} label="Show the whole floor" onClick={() => { view.current.own = false; paint(); }} />
      </div>
      {children}
      {hover && words && <div className="hover-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>{words}</div>}
    </div>
  );
}

/** Colour scale with its numbers. */
export function ScaleLegend({ stops, ticks, share, unit }: { stops: readonly string[]; ticks: readonly number[]; share: (v: number) => number; unit: string }) {
  return (
    <div className="badge scale-box">
      <i style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} />
      <div>{ticks.map((t) => <span key={t} style={{ left: `${share(t) * 100}%` }}>{t}</span>)}</div>
      <em>{unit}</em>
    </div>
  );
}
export { css };
