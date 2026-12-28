import { LOOKS, Painter } from '@/drawings/canvas';
import type { Sheet } from '@/drawings/sheets';
import type { Project } from '@/model/types';

/** Paints a sheet with its bottom left corner at x, y and `zoom` CSS pixels per paper millimetre. */
export function paintSheet(g: CanvasRenderingContext2D, sheet: Sheet, project: Project, x: number, y: number, zoom: number, size: { w: number; h: number; ratio: number }): void {
  const look = LOOKS[project.sheets.style];
  g.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
  g.fillStyle = look.paper;
  g.fillRect(x, y - sheet.h * zoom, sheet.w * zoom, sheet.h * zoom);
  g.save();
  g.beginPath();
  g.rect(x, y - sheet.h * zoom, sheet.w * zoom, sheet.h * zoom);
  g.clip();
  for (const p of sheet.parts) {
    const scale = zoom / p.mm;
    const view = { ...size, scale, cx: -(x + zoom * p.at.x - size.w / 2) / scale, cy: (y - zoom * p.at.y - size.h / 2) / scale };
    new Painter(g, view, look, zoom, project, 1.8).draw([p]);
  }
  g.restore();
}

/** Picture of a whole sheet, `dpi` dots an inch. */
export async function sheetPng(sheet: Sheet, project: Project, dpi: number): Promise<Uint8Array> {
  // Browsers refuse canvases beyond about 16,000 pixels a side.
  const zoom = Math.min(dpi / 25.4, 16_000 / Math.max(sheet.w, sheet.h));
  const c = document.createElement('canvas');
  c.width = Math.round(sheet.w * zoom);
  c.height = Math.round(sheet.h * zoom);
  paintSheet(c.getContext('2d')!, sheet, project, 0, c.height, zoom, { w: c.width, h: c.height, ratio: 1 });
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('The picture is too big for this PC');
  return new Uint8Array(await blob.arrayBuffer());
}

/** A sheet on the table that can be moved and zoomed. */
export class SheetView {
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly watcher: ResizeObserver;
  private size = { w: 0, h: 0, ratio: 1 };
  private sheet: Sheet | null = null;
  private project: Project | null = null;
  private at = { x: 0, y: 0, zoom: 1 };
  private fitted = true;
  private raf = 0;
  onZoom: (percent: number) => void = () => undefined;

  constructor(private readonly host: HTMLElement) {
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:none';
    host.append(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    this.canvas.addEventListener('pointerdown', (e) => this.press(e));
    this.canvas.addEventListener('dblclick', (e) => (this.fitted ? this.zoomBy(3, { x: e.offsetX, y: e.offsetY }) : this.fit()));
    void Promise.all(['400', '500'].map((w) => document.fonts.load(`${w} 12px "Plex Condensed"`))).then(() => this.redraw());
    this.resize();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.watcher.disconnect();
    this.canvas.remove();
  }

  show(sheet: Sheet, project: Project): void {
    const other = this.sheet?.id !== sheet.id || this.sheet.w !== sheet.w || this.sheet.h !== sheet.h;
    this.sheet = sheet;
    this.project = project;
    if (other) this.fit();
    else this.redraw();
  }

  fit(): void {
    const { w, h } = this.size;
    if (!this.sheet || !w) return;
    const s = this.sheet;
    const zoom = Math.max(0.05, Math.min((w - 56) / s.w, (h - 56) / s.h));
    this.at = { zoom, x: (w - s.w * zoom) / 2, y: (h + s.h * zoom) / 2 };
    this.fitted = true;
    this.redraw();
  }

  zoomBy(k: number, p = { x: this.size.w / 2, y: this.size.h / 2 }): void {
    const zoom = Math.min(60, Math.max(0.15, this.at.zoom * k));
    const f = zoom / this.at.zoom;
    this.at = { zoom, x: p.x + (this.at.x - p.x) * f, y: p.y + (this.at.y - p.y) * f };
    this.fitted = false;
    this.redraw();
  }

  /** Shows the sheet as big as it will be on paper. */
  real(): void {
    this.zoomBy(96 / 25.4 / this.at.zoom);
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    const ratio = devicePixelRatio || 1;
    this.size = { w, h, ratio };
    this.canvas.width = Math.max(1, Math.round(w * ratio));
    this.canvas.height = Math.max(1, Math.round(h * ratio));
    if (this.fitted) this.fit();
    // A resized canvas is empty; painting at once avoids a flash.
    this.paint();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const step = e.deltaMode === 1 ? 32 : 1;
    const pad = e.deltaMode === 0 && !e.ctrlKey && (Math.abs(e.deltaX) > 0 || (Math.abs(e.deltaY) < 40 && !Number.isInteger(e.deltaY / 100)));
    if (e.shiftKey || pad) {
      this.at.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * step;
      this.at.y -= e.shiftKey && !e.deltaX ? 0 : e.deltaY * step;
      this.fitted = false;
      this.redraw();
    } else this.zoomBy(Math.exp(-e.deltaY * step * (e.ctrlKey ? 0.01 : 0.0016)), { x: e.offsetX, y: e.offsetY });
  }

  private press(e: PointerEvent): void {
    if (e.button > 1) return;
    e.preventDefault();
    let [x, y] = [e.clientX, e.clientY];
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.style.cursor = 'grabbing';
    const move = (m: PointerEvent): void => {
      this.at.x += m.clientX - x;
      this.at.y += m.clientY - y;
      [x, y] = [m.clientX, m.clientY];
      this.fitted = false;
      this.redraw();
    };
    const up = (): void => {
      this.canvas.style.cursor = 'grab';
      this.canvas.removeEventListener('pointermove', move);
    };
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerup', up, { once: true });
    this.canvas.addEventListener('pointercancel', up, { once: true });
  }

  redraw(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.paint());
  }

  private paint(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    const { g, size, sheet, project, at } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!sheet || !project) return;
    g.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
    g.save();
    g.shadowColor = 'rgb(10 16 24 / 0.28)';
    g.shadowBlur = 18 * size.ratio;
    g.shadowOffsetY = 3 * size.ratio;
    g.fillStyle = '#fff';
    g.fillRect(at.x, at.y - sheet.h * at.zoom, sheet.w * at.zoom, sheet.h * at.zoom);
    g.restore();
    paintSheet(g, sheet, project, at.x, at.y, at.zoom, size);
    this.onZoom((at.zoom / (96 / 25.4)) * 100);
  }
}
