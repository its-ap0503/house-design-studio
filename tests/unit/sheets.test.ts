import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { houseAreas } from '@/analysis/areas';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import designs from '@/data/designs.json';
import { type Design, makeDesign } from '@/design/generate';
import { LOOKS } from '@/drawings/canvas';
import { sheetDxf } from '@/drawings/dxf';
import { layerOf } from '@/drawings/layers';
import { pdfFile } from '@/drawings/pdf';
import { PAPER, scaleText, scalesOf } from '@/drawings/paper';
import { type Sheet, drawSheet, sheetBounds, sheetSet } from '@/drawings/sheets';
import { sheetSvg } from '@/drawings/svg';
import type { Project } from '@/model/types';

const design = (id: string, sheets: Partial<Project['sheets']> = {}, units: 'metric' | 'imperial' = 'metric'): Project => {
  const p = makeDesign((designs as unknown as Design[]).find((d) => d.id === id)!)!;
  return { ...p, settings: { ...p.settings, units }, sheets: { ...p.sheets, ...sheets } };
};
const setOf = (p: Project) => sheetSet(new HouseBuilder(buildItem, buildSite).build(p));
const set = setOf(design('m020', { size: 'A3', style: 'ink' }));
/** Drawn once for all tests below. */
const sheets = new Map(set.list.map((s) => [s.id, drawSheet(set, s.id)]));
const by = (number: string): Sheet => [...sheets.values()].find((s) => s.number === number)!;

describe('sheet sets', () => {
  it('has a cover, plans, elevations, sections and schedules, each with a number of its own', () => {
    const numbers = set.list.map((s) => s.number);
    for (const n of ['G-00', 'A-01', 'A-11', 'A-21', 'A-31', 'A-41', 'A-51', 'A-61', 'A-71', 'A-81', 'A-82', 'A-83']) expect(numbers).toContain(n);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(new Set(set.list.map((s) => s.title)).size).toBe(numbers.length);
  });

  it.each(set.list.map((s) => [s.number, s.title, s.id]))('keeps %s %s on its paper', (_n, _t, id) => {
    const s = sheets.get(id)!;
    const b = sheetBounds(s);
    expect(b.minX).toBeGreaterThan(5);
    expect(b.minY).toBeGreaterThan(5);
    expect(b.maxX).toBeLessThan(PAPER.A3.w - 5);
    expect(b.maxY).toBeLessThan(PAPER.A3.h - 5);
  });

  it('uses scales from the usual list and names them', () => {
    const plan = by('A-11');
    expect(plan.scale).toBe('1:50');
    expect(plan.parts.some((p) => p.mm === 0.05)).toBe(true);
    const p = design('m020', {}, 'imperial');
    expect(scalesOf(p)).toContain(48);
    expect(scaleText(48, p)).toBe('¼″ = 1′-0″');
  });

  it('fits every paper size', () => {
    const p = design('m020', { style: 'blueprint' });
    const built = new HouseBuilder(buildItem, buildSite).build(p);
    for (const size of Object.keys(PAPER) as (keyof typeof PAPER)[]) {
      p.sheets = { ...p.sheets, size };
      const one = sheetSet(built);
      for (const s of one.list.filter((q) => ['site', 'roof', 'rooms', 'openings'].includes(q.id) || q.id.startsWith('plan'))) {
        const b = sheetBounds(drawSheet({ ...one, settings: p.sheets }, s.id));
        expect(b.minX >= 0 && b.minY >= 0 && b.maxX <= PAPER[size].w && b.maxY <= PAPER[size].h, `${s.title} on ${size}`).toBe(true);
      }
    }
  });

  it('takes a scale the user has fixed', () => {
    const p = design('m020', { size: 'A3', style: 'ink', scales: { roof: 200 } });
    expect(drawSheet(setOf(p), 'roof').scale).toBe('1:200');
  });

  it('counts areas that add up', () => {
    const a = houseAreas(set.built.ctx);
    expect(a.builtUp).toBeCloseTo(a.floors.reduce((s, f) => s + f.builtUp, 0));
    expect(a.carpet).toBeLessThan(a.builtUp);
    expect(a.coverage).toBeGreaterThan(0.1);
    expect(a.coverage).toBeLessThan(1);
  });
});

describe('files', () => {
  const fonts = { regular: readFileSync('src/assets/fonts/IBMPlexSansCondensed-Regular.ttf'), medium: readFileSync('src/assets/fonts/IBMPlexSansCondensed-Medium.ttf') };

  it('writes a PDF with one page a sheet at its real size', async () => {
    const file = await pdfFile(LOOKS.ink, fonts, { title: 'Test house' });
    for (const n of ['A-11', 'A-82']) file.add(by(n));
    const doc = await PDFDocument.load(await file.save());
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getTitle()).toBe('Test house');
    expect((doc.getPage(0).getWidth() * 25.4) / 72).toBeCloseTo(420, 3);
    expect((doc.getPage(0).getHeight() * 25.4) / 72).toBeCloseTo(297, 3);
    expect(doc.catalog.getOrCreateViewerPreferences().getPrintScaling()).toBe('None');
  });

  it('writes a DXF in real millimetres with a handle of its own for everything', () => {
    const bytes = sheetDxf(by('A-11'), 'metric');
    const codes = [...bytes].map((b) => String.fromCharCode(b)).join('').split('\r\n');
    const pairs = Array.from({ length: Math.floor(codes.length / 2) }, (_, i) => [Number(codes[i * 2]), codes[i * 2 + 1]!] as const);
    const handles = pairs.filter(([c]) => c === 5).map(([, v]) => v);
    // The header names the next free handle, which is no object.
    expect(new Set(handles).size).toBe(handles.length);
    expect(pairs.at(-1)).toEqual([0, 'EOF']);
    const layers = new Set(pairs.filter(([c]) => c === 8).map(([, v]) => v));
    expect(layers).toContain('A-WALL');
    expect(layers).toContain('A-ANNO-DIMS');
    // The paper at 1:50.
    const size = pairs.findIndex(([, v]) => v === '$EXTMAX');
    expect(Number(pairs[size + 1]![1])).toBeCloseTo(21000);
    expect(pairs.some(([c, v]) => c === 1 && v.includes('×'))).toBe(true);
  });

  it('writes an SVG and has a name for every layer in use', () => {
    const svg = sheetSvg(by('A-11'), LOOKS.ink);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="420mm"');
    const used = new Set([...sheets.values()].flatMap((s) => s.parts.flatMap((p) => p.prims.flatMap((q) => ('pen' in q && q.pen ? [q.pen.layer] : [])))));
    const symbol = layerOf('symbol');
    expect([...used].filter((l) => l !== 'symbol' && layerOf(l) === symbol)).toEqual([]);
  });
});
