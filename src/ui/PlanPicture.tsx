import { useEffect, useMemo, useRef } from 'react';
import { LOOKS, Painter, type PlanView } from '@/drawings/canvas';
import { autoDimensions } from '@/drawings/dims';
import { type PlanOptions, drawPlan, planBox } from '@/drawings/plan';
import { onTiles } from '@/drawings/tiles';
import { levelGeom } from '@/geometry/level';
import { bounds } from '@/geometry/polygon';
import type { Id, Project } from '@/model/types';
import { useStore } from '@/store/store';

/** A floor of a house, drawn to fill the space it gets. */
export function PlanPicture({ project, levelId, look = 'colour', site = true, margin = 24, options }: {
  project: Project; levelId: Id; look?: 'colour' | 'ink' | 'blueprint'; site?: boolean; margin?: number; options?: Partial<PlanOptions>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useStore((s) => s.prefs.theme);
  const box = useMemo(() => (site ? planBox(project, levelId) : bounds(levelGeom(project, levelId).footprint.flatMap((r) => r.outer))), [project, levelId, site]);
  useEffect(() => {
    const el = canvas.current!;
    const host = el.parentElement!;
    let raf = 0;
    const paint = (): void => {
      raf = 0;
      const [w, h] = [host.clientWidth, host.clientHeight];
      if (w < 8 || h < 8) return;
      const ratio = devicePixelRatio || 1;
      el.width = Math.round(w * ratio);
      el.height = Math.round(h * ratio);
      const dims = options?.dimensions ?? true;
      const pad = margin + (dims ? 34 : 0);
      const scale = Math.min((w - pad * 2) / Math.max(1, box.maxX - box.minX), (h - pad * 2) / Math.max(1, box.maxY - box.minY));
      const view: PlanView = { cx: (box.minX + box.maxX) / 2, cy: (box.minY + box.maxY) / 2, scale, w, h, ratio };
      // One paper millimetre is a fixed number of pixels, so that lines and names stay readable.
      const px = 3.2;
      const o: PlanOptions = {
        rooms: look === 'colour' ? 'finish' : 'none', walls: look === 'colour' ? 'solid' : 'hatch', furniture: true, ceiling: false, dimensions: true, labels: true, services: false, columns: true, beams: false, footings: false, roof: false, site, below: false,
        units: project.settings.units, mm: px / scale, text: 1, ...options,
      };
      const dark = document.documentElement.dataset.theme === 'dark';
      const tones = look === 'blueprint' ? LOOKS.blueprint : LOOKS[`${look}${dark ? '-dark' : ''}` as keyof typeof LOOKS];
      const g = el.getContext('2d', { alpha: false })!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = tones.paper;
      g.fillRect(0, 0, el.width, el.height);
      const parts = drawPlan(project, levelId, o);
      if (dims) parts.push({ id: null, what: 'dimension', prims: autoDimensions(levelGeom(project, levelId), o.units, o.mm, { sides: ['south', 'west'], tiers: ['overall'], text: o.text }) });
      new Painter(g, view, tones, px, project).draw(parts);
    };
    const ask = (): void => { if (!raf) raf = requestAnimationFrame(paint); };
    paint();
    const watch = new ResizeObserver(ask);
    watch.observe(host);
    const stop = onTiles(ask);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      stop();
    };
  }, [project, levelId, look, box, margin, site, options, theme]);
  return <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />;
}
