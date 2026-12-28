import { type PlanView, toScreen } from '@/drawings/canvas';
import type { Vec2 } from '@/model/types';
import type { Guide } from './snap';

export interface OverlayColours {
  pick: string;
  ghost: string;
  guide: string;
  bad: string;
  paper: string;
  ink: string;
}

const FONT = '500 12px Plex, "Segoe UI", sans-serif';

/** Draws handles, guides and labels over the plan. Points are given in model coordinates, sizes in pixels. */
export class Overlay {
  constructor(readonly g: CanvasRenderingContext2D, readonly view: PlanView, readonly c: OverlayColours) {}

  begin(): void {
    const { g, view: v } = this;
    g.setTransform(v.ratio, 0, 0, v.ratio, 0, 0);
    g.clearRect(0, 0, v.w, v.h);
    g.lineJoin = 'round';
    g.lineCap = 'round';
  }

  at(p: Vec2): Vec2 {
    return toScreen(this.view, p);
  }

  path(pts: readonly Vec2[], closed: boolean): void {
    const { g } = this;
    g.beginPath();
    pts.forEach((q, i) => {
      const s = this.at(q);
      if (i) g.lineTo(s.x, s.y);
      else g.moveTo(s.x, s.y);
    });
    if (closed) g.closePath();
  }

  shape(pts: readonly Vec2[], o: { stroke?: string; width?: number; fill?: string; alpha?: number; dash?: number[]; open?: boolean }): void {
    const { g } = this;
    if (pts.length < 2) return;
    this.path(pts, !o.open);
    if (o.fill) {
      g.globalAlpha = o.alpha ?? 0.15;
      g.fillStyle = o.fill;
      g.fill();
      g.globalAlpha = 1;
    }
    if (o.stroke) {
      g.setLineDash(o.dash ?? []);
      g.strokeStyle = o.stroke;
      g.lineWidth = o.width ?? 1.5;
      g.stroke();
      g.setLineDash([]);
    }
  }

  line(a: Vec2, b: Vec2, stroke: string, width = 1.5, dash: number[] = []): void {
    this.shape([a, b], { stroke, width, dash, open: true });
  }

  guides(list: readonly Guide[]): void {
    for (const q of list) this.line(q.a, q.b, this.c.guide, 1, [4, 3]);
  }

  dot(p: Vec2, r: number, fill: string, stroke = this.c.pick, width = 1.5): void {
    const { g } = this;
    const s = this.at(p);
    g.beginPath();
    g.arc(s.x, s.y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke();
  }

  square(p: Vec2, size: number, angle: number, fill: string, stroke = this.c.pick): void {
    const { g } = this;
    const s = this.at(p);
    g.save();
    g.translate(s.x, s.y);
    g.rotate(-angle);
    g.beginPath();
    g.rect(-size / 2, -size / 2, size, size);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = 1.5;
    g.stroke();
    g.restore();
  }

  /** Small label on a patch. */
  tag(p: Vec2, text: string, o: { dx?: number; dy?: number; fill?: string; ink?: string } = {}): void {
    const { g } = this;
    const s = this.at(p);
    g.font = FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = g.measureText(text).width + 12;
    const x = Math.min(this.view.w - w / 2 - 4, Math.max(w / 2 + 4, s.x + (o.dx ?? 0)));
    const y = Math.min(this.view.h - 14, Math.max(14, s.y + (o.dy ?? 0)));
    g.fillStyle = o.fill ?? this.c.ghost;
    g.beginPath();
    g.roundRect(x - w / 2, y - 10, w, 20, 4);
    g.fill();
    g.fillStyle = o.ink ?? '#ffffff';
    g.fillText(text, x, y + 0.5);
  }

  /** Temporary dimension between two points, `off` pixels to the side. */
  measure(a: Vec2, b: Vec2, text: string, o: { off?: number; colour?: string } = {}): void {
    const { g } = this;
    const p = this.at(a);
    const q = this.at(b);
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l < 14) return;
    const nx = -(q.y - p.y) / l;
    const ny = (q.x - p.x) / l;
    const k = o.off ?? 0;
    const colour = o.colour ?? this.c.ghost;
    g.strokeStyle = colour;
    g.lineWidth = 1;
    g.beginPath();
    for (const e of [p, q]) {
      g.moveTo(e.x + nx * (k ? Math.sign(k) * 3 : -4), e.y + ny * (k ? Math.sign(k) * 3 : -4));
      g.lineTo(e.x + nx * (k + (Math.sign(k) || 1) * 4), e.y + ny * (k + (Math.sign(k) || 1) * 4));
    }
    g.moveTo(p.x + nx * k, p.y + ny * k);
    g.lineTo(q.x + nx * k, q.y + ny * k);
    g.stroke();
    g.font = FONT;
    const w = g.measureText(text).width + 8;
    if (w > l + 24) return;
    const x = (p.x + q.x) / 2 + nx * k;
    const y = (p.y + q.y) / 2 + ny * k;
    g.fillStyle = this.c.paper;
    g.beginPath();
    g.roundRect(x - w / 2, y - 9, w, 18, 3);
    g.fill();
    g.fillStyle = colour;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y + 0.5);
  }

  turn(p: Vec2, from: Vec2): void {
    const { g } = this;
    this.line(from, p, this.c.pick, 1);
    const s = this.at(p);
    g.beginPath();
    g.arc(s.x, s.y, 8, 0, Math.PI * 2);
    g.fillStyle = this.c.paper;
    g.fill();
    g.strokeStyle = this.c.pick;
    g.lineWidth = 1.5;
    g.stroke();
    g.beginPath();
    g.arc(s.x, s.y, 3.8, -0.4, Math.PI * 1.35);
    g.stroke();
    g.beginPath();
    g.moveTo(s.x + 1.2, s.y - 1.6);
    g.lineTo(s.x + 3.9, s.y - 0.6);
    g.lineTo(s.x + 4.9, s.y - 3.6);
    g.stroke();
  }
}
