import { describe, expect, it } from 'vitest';
import { itemDef } from '@/catalog/items';
import { isLibraryMaterial } from '@/catalog/materials';
import { OPENING_STYLES } from '@/catalog/openings';
import { FACADE_STYLES, INTERIOR_STYLES, facadeStyle, facadeVariant, interiorStyle, pickFor } from '@/catalog/styles';
import designs from '@/data/designs.json';
import { faults, warnings } from '@/design/check';
import { type Design, buildDesign, describe as facts, makeDesign } from '@/design/generate';
import { ANY, features, findDesigns, similar } from '@/design/library';
import { levelGeom } from '@/geometry/level';
import { pointInRegion } from '@/geometry/polygon';
import type { Entity, Item, MaterialRef, Project } from '@/model/types';

const all = designs as unknown as Design[];

/** Material names anywhere inside a value. */
function refs(v: unknown, key = ''): string[] {
  if (typeof v === 'string') return /^(paint:|facade:)/.test(v) ? [v] : [];
  if (Array.isArray(v)) return v.flatMap((x) => refs(x, key));
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => refs(x, k));
  return [];
}

const known = (ref: MaterialRef): boolean => isLibraryMaterial(ref) || /^facade:(wall|accent|plinth|trim|frame|door|glass)$/.test(ref);

describe('styles', () => {
  it('only use materials that exist', () => {
    const bad: string[] = [];
    const check = (where: string, list: (MaterialRef | undefined)[]): void => { for (const m of list) if (m !== undefined && !known(m)) bad.push(`${where}: ${m}`); };
    for (const s of INTERIOR_STYLES) check(s.id, [s.wood, s.wood2, s.metal, s.stone, s.sofa, s.chair, s.bed, ...s.accents, s.rug, s.curtain, s.cabinet, s.upper, s.wardrobe, s.counter, s.splash, s.shade, s.pot, ...Object.values(s.floor), ...Object.values(s.wall), ...Object.values(s.feature), s.ceiling.material, ...s.art]);
    for (const s of FACADE_STYLES) {
      check(s.id, [...Object.values(s.facade), s.roof.material, s.roof.soffit, s.roof.fascia, s.roof.parapetMaterial, s.railing.material, s.column.material, s.outside.paving, s.outside.drive, s.outside.deck, s.outside.boundary]);
      for (let n = 1; n <= (s.schemes?.length ?? 0); n++) check(`${s.id} ${n}`, Object.values(facadeVariant(s, n).facade));
    }
    expect(bad).toEqual([]);
  });

  it('only use furniture, options and doors that exist', () => {
    const bad: string[] = [];
    const roles = Object.keys(INTERIOR_STYLES.reduce((a, s) => ({ ...a, ...s.picks }), {})) as Parameters<typeof pickFor>[1][];
    for (const s of INTERIOR_STYLES) for (const role of roles) {
      const pick = pickFor(s, role);
      const d = itemDef(pick.type);
      if (!d) { bad.push(`${s.id} ${role}: ${pick.type}`); continue; }
      for (const [k, v] of Object.entries(pick.options ?? {})) {
        const o = d.options?.[k];
        if (!o) bad.push(`${s.id} ${role}: ${pick.type} has no ${k}`);
        else if (o.type === 'choice' && !o.choices.some(([c]) => c === v)) bad.push(`${s.id} ${role}: ${pick.type} ${k} is never ${String(v)}`);
      }
    }
    const openings = new Set(OPENING_STYLES.map((o) => o.id));
    for (const s of FACADE_STYLES) for (const w of Object.values(s.windows)) if (!openings.has(w)) bad.push(`${s.id}: ${w}`);
    expect(bad).toEqual([]);
  });

  it('have enough of each level for every house', () => {
    for (const t of ['modest', 'medium', 'luxury'] as const) {
      expect(INTERIOR_STYLES.filter((s) => s.tiers.includes(t)).length).toBeGreaterThanOrEqual(6);
      expect(FACADE_STYLES.filter((s) => s.tiers.includes(t)).length).toBeGreaterThanOrEqual(6);
    }
  });
});

describe('design library', () => {
  it('holds 100 modest, 500 medium and 460 high-end homes, all with their own name', () => {
    expect(all.filter((d) => d.tier === 'modest')).toHaveLength(100);
    expect(all.filter((d) => d.tier === 'medium')).toHaveLength(500);
    expect(all.filter((d) => d.tier === 'luxury')).toHaveLength(460);
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
    expect(new Set(all.map((d) => d.name)).size).toBe(all.length);
    for (const d of all) expect(facadeStyle(d.facade) && interiorStyle(d.interior), d.id).toBeTruthy();
  });

  for (const d of all.filter((_, i) => i % 41 === 7)) {
    it(`builds ${d.id} ${d.name} as the list says`, () => {
      const h = buildDesign(d)!;
      expect(h).toBeTruthy();
      expect(faults(h)).toEqual([]);
      expect(facts(h).area).toBe(d.area);
      const p = makeDesign(d)!;
      sound(p);
      expect(Object.values(p.entities).filter((e) => e.kind === 'item').length).toBeGreaterThan(20);
      expect(p.cameras.length).toBeGreaterThan(5);
    });
  }

  it('has homes that the app itself finds nothing wrong with, but for a little sun', () => {
    const bad = all.filter((_, i) => i % 97 === 11).flatMap((d) => warnings(makeDesign(d)!).filter((f) => f.topic !== 'comfort').map((f) => `${d.id}: ${f.title}`));
    expect(bad).toEqual([]);
  });

  it('takes other choices for any house', () => {
    for (const d of all.filter((_, i) => i % 211 === 3)) {
      const p = makeDesign(d, { facade: 'stone-glass', scheme: 2, interior: 'scandi', storey: 3.9, mirror: !d.mirror, bare: true })!;
      expect(p, d.id).toBeTruthy();
      sound(p);
      expect(p.levels[0]!.height).toBeCloseTo(3.9, 2);
      expect(p.design.facadeStyle).toBe('stone-glass');
      const indoors = Object.values(p.entities).filter((e): e is Item => e.kind === 'item' && inside(p, e));
      expect(indoors.filter((e) => /^(sofa|bed|dining-table)/.test(e.type))).toEqual([]);
    }
  });

  it('makes the same house from the same recipe every time', () => {
    const d = all[300]!;
    expect(JSON.stringify(makeDesign(d)!.entities)).toBe(JSON.stringify(makeDesign(d)!.entities));
  });
});

const inside = (p: Project, e: Item): boolean => levelGeom(p, e.levelId).rooms.some((r) => pointInRegion(e.position, r.region));

/** Nothing points at something that is not there, and every number is a number. */
function sound(p: Project): void {
  const levels = new Set(p.levels.map((l) => l.id));
  const bad: string[] = [];
  const numbers = (v: unknown, at: string): void => {
    if (typeof v === 'number' && !Number.isFinite(v)) bad.push(at);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) numbers(x, `${at}.${k}`);
  };
  for (const e of Object.values(p.entities) as Entity[]) {
    if (!levels.has(e.levelId)) bad.push(`${e.id} is on no floor`);
    if (e.kind === 'opening' && !p.entities[e.wallId]) bad.push(`${e.id} has no wall`);
    if (e.kind === 'item' && !itemDef(e.type)) bad.push(`${e.id}: ${e.type}`);
    for (const m of refs(e)) if (!known(m)) bad.push(`${e.id}: ${m}`);
    numbers(e, e.id);
  }
  expect(bad).toEqual([]);
}

describe('finding designs', () => {
  it('narrows the list down', () => {
    const w = { ...ANY, tier: 'luxury' as const, beds: 5, has: ['Pool'] };
    const list = findDesigns(all, w);
    expect(list.length).toBeGreaterThan(5);
    for (const d of list) expect(d.tier === 'luxury' && d.beds >= 5 && d.has.includes('Pool')).toBe(true);
    const brick = findDesigns(all, { ...ANY, text: 'brick 3 bed' });
    expect(brick.length).toBeGreaterThan(3);
    expect(brick.every((d) => d.beds === 3)).toBe(true);
    expect(findDesigns(all, { ...ANY, text: '2 storey villa' }).every((d) => d.floors === 2)).toBe(true);
    expect(findDesigns(all, { ...ANY, saved: true }, ['m001', 'h004']).map((d) => d.id).sort()).toEqual(['h004', 'm001']);
    const sizes = findDesigns(all, { ...ANY, sort: 'large' }).map((d) => d.area);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  it('offers homes that are alike', () => {
    const d = all[700]!;
    const list = similar(all, d, 5);
    expect(list).toHaveLength(5);
    expect(list.map((q) => q.id)).not.toContain(d.id);
    expect(features(all)[0]).toBeTruthy();
  });
});
