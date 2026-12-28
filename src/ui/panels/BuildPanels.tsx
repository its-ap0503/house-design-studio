import { useState } from 'react';
import { FlipHorizontal2, FlipVertical2, Scissors } from 'lucide-react';
import { openingLook } from '@/build/house';
import { stairLayout } from '@/build/stairs';
import { ASSEMBLIES, assembly, assemblyThickness, uValue } from '@/catalog/assemblies';
import { OPENING_STYLES, openingStyle } from '@/catalog/openings';
import { SERVICES } from '@/drawings/services';
import { clearHeightOf, levelGeom } from '@/geometry/level';
import { ringArea } from '@/geometry/polygon';
import { dist, mad, norm, sub } from '@/geometry/vec';
import { ROOF_LABELS, SLAB_DEFAULTS, STAIR_LABELS, entityName } from '@/model/create';
import { get, moveNode, openingFits, splitWall } from '@/model/edit';
import type {
  Beam, Column, Dimension, Footing, Id, Opening, Railing, RailingStyle, Roof, SectionLine, ServicePoint, ServiceType, Slab, SlabUse, Stair, TextNote, Underlay, Wall, WallRole,
} from '@/model/types';
import { formatArea, formatLength } from '@/model/units';
import { edit, setState, setTool, toast, useStore } from '@/store/store';
import { FinishRow, LengthRow, SelectRow, plural, usePatch } from '../fields';
import { Button, Num, Row, Section, Slider, Text, Toggle } from '../kit';
import { openingPicture } from '../pictures';

const RAILINGS: [RailingStyle, string][] = [['glass', 'Glass'], ['metal', 'Metal bars'], ['cable', 'Steel cables'], ['wood', 'Timber'], ['baluster', 'Balusters'], ['mesh', 'Metal mesh'], ['solid', 'Solid wall'], ['none', 'None']];
const ROLES: [WallRole, string][] = [['exterior', 'Outside wall'], ['interior', 'Inside, load-bearing'], ['partition', 'Inside, light'], ['glass', 'Glass wall'], ['parapet', 'Low wall'], ['divider', 'Divider, no wall']];
const FACE = ['paint', 'masonry', 'stone', 'wallcovering', 'tile', 'wood', 'concrete'] as const;

export function WallPanel({ ids, wall }: { ids: Id[]; wall: Wall }) {
  const project = useStore((s) => s.project);
  const patch = usePatch(ids, 'wall');
  const level = project.levels.find((l) => l.id === wall.levelId)!;
  const clear = clearHeightOf(project, level);
  const a = assembly(wall.assembly);
  const length = dist(wall.a, wall.b);
  const one = ids.length === 1;
  return (
    <>
      <Section title="Wall" id="wall">
        <SelectRow label="Kind" value={wall.role} options={ROLES} onChange={(v) => patch('Change wall', (w) => { w.role = v; w.structural = v === 'exterior' || v === 'interior'; if (v === 'parapet') w.height ??= 1; else if (w.height === 1) delete w.height; if (v === 'glass') { w.thickness = 0.1; w.assembly = 'glass-double'; } else if (w.assembly.startsWith('glass')) { w.thickness = v === 'partition' ? 0.115 : 0.23; w.assembly = v === 'partition' ? 'brick-115' : 'brick-230'; } })} />
        {one && <LengthRow label="Length" value={length} min={0.1} onChange={(v) => edit('Change length', (p) => { const w = get(p, wall.id, 'wall')!; moveNode(p, JSON.parse(JSON.stringify(project)) as typeof project, w.levelId, wall.b, mad(wall.a, norm(sub(wall.b, wall.a)), v)); }, { key: `length:${wall.id}` })} />}
        <LengthRow label="Thickness" value={wall.thickness} min={0.05} max={0.8} mm onChange={(v) => patch('Change thickness', (w) => { w.thickness = v; }, 'thickness')} />
        <LengthRow label="Height" value={wall.height ?? clear} min={0.1} max={15} onChange={(v) => patch('Change height', (w) => { if (Math.abs(v - clear) < 0.005) delete w.height; else w.height = v; }, 'height')} />
        {wall.height !== undefined && wall.role !== 'parapet' && <Button small onClick={() => patch('Reset height', (w) => { delete w.height; })}>Up to the ceiling again</Button>}
        <LengthRow label="Starts above floor" value={wall.base ?? 0} min={-3} max={6} onChange={(v) => patch('Raise wall', (w) => { if (v) w.base = v; else delete w.base; }, 'base')} />
        <Toggle label="Carries the floor above" value={wall.structural} onChange={(v) => patch('Change wall', (w) => { w.structural = v; })} />
        {one && (
          <div className="pair">
            <Button small icon={<Scissors size={14} />} onClick={() => { let made: Id | null = null; edit('Split wall', (p) => { made = splitWall(p, wall.id, length / 2); }); if (made) setState({ selection: [wall.id, made] }); else toast('A door or window is in the middle. Move it first.'); }}>Split in two</Button>
            <Button small icon={<FlipHorizontal2 size={14} />} onClick={() => patch('Swap sides', (w) => { const l = w.finishLeft; w.finishLeft = w.finishRight; w.finishRight = l; })}>Swap sides</Button>
          </div>
        )}
      </Section>
      <Section title="Finishes" id="wall-finish">
        <FinishRow id="wall.left" label="Left side" value={wall.finishLeft} none="From the room" first={[...FACE]} onChange={(m) => patch('Change wall finish', (w) => { w.finishLeft = m; })} />
        <FinishRow id="wall.right" label="Right side" value={wall.finishRight} none="From the room" first={[...FACE]} onChange={(m) => patch('Change wall finish', (w) => { w.finishRight = m; })} />
        {(wall.finishLeft || wall.finishRight) && <Button small onClick={() => patch('Reset wall finish', (w) => { delete w.finishLeft; delete w.finishRight; })}>Use the room's finishes</Button>}
        <p className="note">Left and right are as you walk along the arrow on the plan.</p>
      </Section>
      <Section title="Construction" id="wall-build">
        <SelectRow label="Built of" value={wall.assembly} options={ASSEMBLIES.filter((q) => q.use === 'wall').map((q) => [q.id, q.name] as const)} onChange={(v) => patch('Change construction', (w) => { w.assembly = v; if (!v.startsWith('glass')) w.thickness = Math.round((assemblyThickness(assembly(v))) * 200) / 200; })} />
        <div style={{ display: 'flex', height: 20, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--line)' }} aria-hidden>
          {a.layers.map((l, i) => <i key={i} data-tip={`${l.name}, ${Math.round(l.thickness * 1000)} mm`} style={{ flex: Math.max(l.thickness, 0.012), background: ['var(--line-2)', 'var(--ink-3)', 'var(--accent-line)', 'var(--sunk)'][i % 4], borderRight: '1px solid var(--panel)' }} />)}
        </div>
        <p className="note">Heat loss {uValue(a).toFixed(2)} W/m²K, blocks {a.rw} dB of sound.</p>
      </Section>
    </>
  );
}

const STYLE_GROUPS = (['Doors', 'Glazed doors', 'Windows', 'Garage doors', 'Openings'] as const).map((g) => ({ group: g, items: OPENING_STYLES.filter((o) => o.group === g).map((o) => [o.id, o.name] as const) }));

export function OpeningPanel({ ids, opening: o }: { ids: Id[]; opening: Opening }) {
  const project = useStore((s) => s.project);
  const patch = usePatch(ids, 'opening');
  const wall = get(project, o.wallId, 'wall');
  const length = wall ? dist(wall.a, wall.b) : 0;
  const m = openingLook(project, levelGeom(project, o.levelId), o).materials;
  const st = openingStyle(o.style);
  const place = (t: number): void => {
    if (wall && !openingFits(project, wall, t, o.width, o.id)) return toast('It does not fit there.');
    patch('Move opening', (e) => { e.t = t; }, 'place');
  };
  const wide = (v: number): void => patch('Change width', (e) => { const w = get(project, e.wallId, 'wall'); if (!w || openingFits(project, w, e.t, v, e.id)) e.width = v; }, 'width');
  return (
    <>
      <Section title={st.type === 'window' ? 'Window' : st.type === 'door' ? 'Door' : 'Opening'} id="opening">
        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', gap: 10, alignItems: 'center' }}>
          <div className="tile" style={{ padding: 0 }}><div className="pic"><img src={openingPicture(o.style)} alt="" draggable={false} /></div></div>
          <div className="row stack"><SelectRow label="Style" value={o.style} options={STYLE_GROUPS} onChange={(v) => patch('Change style', (e) => { const n = openingStyle(v); if (n.type !== e.type) { e.width = n.width; e.height = n.height; e.sill = n.sill; } e.style = v; e.type = n.type; delete e.frame; delete e.panel; })} /></div>
        </div>
        <LengthRow label="Width" value={o.width} min={0.25} max={12} onChange={wide} />
        <LengthRow label="Height" value={o.height} min={0.25} max={6} onChange={(v) => patch('Change height', (e) => { e.height = v; }, 'oheight')} />
        <LengthRow label="Sill height" value={o.sill} min={0} max={5} onChange={(v) => patch('Change sill', (e) => { e.sill = v; }, 'sill')} />
        {ids.length === 1 && wall && (
          <Row label="Distance to ends">
            <div className="pair">
              <Num label="From start" value={o.t - o.width / 2} min={0} onChange={(v) => place(v + o.width / 2)} />
              <Num label="From end" value={length - o.t - o.width / 2} min={0} onChange={(v) => place(length - v - o.width / 2)} />
            </div>
          </Row>
        )}
      </Section>
      {st.leaves > 0 && (
        <Section title="Opening" id="opening-swing">
          <Row label="Shown open"><Slider label="Shown open" value={o.open ?? 0} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch('Open or close', (e) => { e.open = v; }, 'open')} /></Row>
          <div className="pair">
            <Button small icon={<FlipHorizontal2 size={14} />} onClick={() => patch('Swap hinge side', (e) => { e.flipHand = !e.flipHand; })}>Hinge side</Button>
            <Button small icon={<FlipVertical2 size={14} />} onClick={() => patch('Swap swing', (e) => { e.flipSide = !e.flipSide; })}>Swing side</Button>
          </div>
        </Section>
      )}
      <Section title="Finishes" id="opening-finish">
        <FinishRow id="o.frame" label="Frame" value={o.frame ?? m.frame} first={['wood', 'metal', 'paint']} onChange={(v) => patch('Change frame', (e) => { e.frame = v; })} />
        {st.type !== 'void' && st.glazed < 0.7 && <FinishRow id="o.panel" label="Door leaf" value={o.panel ?? m.panel} first={['wood', 'paint', 'metal', 'glass']} onChange={(v) => patch('Change door leaf', (e) => { e.panel = v; })} />}
        {st.glazed > 0 && st.type !== 'void' && <FinishRow id="o.glass" label="Glass" value={o.glass ?? m.glass ?? 'glass'} first={['glass']} onChange={(v) => patch('Change glass', (e) => { e.glass = v; })} />}
      </Section>
      {st.type !== 'void' && (
        <Section title="Curtains, grille and shade" id="opening-dress">
          <SelectRow label="Curtain" value={o.curtain ?? 'none'} options={[['none', 'None'], ['sheer', 'Sheer'], ['drape', 'Full drapes'], ['blind', 'Roller blind'], ['roman', 'Roman blind']]} onChange={(v) => patch('Change curtain', (e) => { e.curtain = v; if (v !== 'none') e.curtainMaterial ??= v === 'sheer' ? 'sheer-white' : 'linen-natural'; })} />
          {o.curtain && o.curtain !== 'none' && <FinishRow id="o.curtain" label="Cloth" value={o.curtainMaterial ?? 'linen-natural'} first={['fabric']} onChange={(v) => patch('Change curtain', (e) => { e.curtainMaterial = v; })} />}
          {st.type === 'window' && <Toggle label="Can be opened" tip="A large fixed pane opens above 1 m and stays shut below, so that nobody can fall out" value={o.opens ?? st.opens > 0} onChange={(v) => patch('Let the window open', (e) => { if (v === openingStyle(e.style).opens > 0) delete e.opens; else e.opens = v; })} />}
          {st.type === 'window' && <Toggle label="Safety grille" value={Boolean(o.grille)} onChange={(v) => patch('Grille', (e) => { e.grille = v; })} />}
          <LengthRow label="Sunshade" value={o.sunshade ?? 0} min={0} max={2} onChange={(v) => patch('Change sunshade', (e) => { if (v) e.sunshade = v; else delete e.sunshade; }, 'shade')} />
        </Section>
      )}
    </>
  );
}

export function SlabPanel({ ids, slab: s }: { ids: Id[]; slab: Slab }) {
  const units = useStore((q) => q.project.settings.units);
  const patch = usePatch(ids, 'slab');
  const wet = s.use === 'pool' || s.use === 'pond';
  return (
    <>
      <Section title="Shape" id="slab">
        <SelectRow label="Used as" value={s.use} options={(Object.keys(SLAB_DEFAULTS) as SlabUse[]).map((u) => [u, SLAB_DEFAULTS[u].label] as const)} onChange={(v) => patch('Change use', (e) => { const { label, ...d } = SLAB_DEFAULTS[v]; void label; Object.assign(e, d, { use: v }); })} />
        <LengthRow label="Thickness" value={s.thickness} min={0.02} max={2} mm onChange={(v) => patch('Change thickness', (e) => { e.thickness = v; }, 'thick')} />
        <LengthRow label="Top above floor" tip="Ground surfaces are measured from the ground, others from this floor" value={s.top} min={-3} max={12} onChange={(v) => patch('Change height', (e) => { e.top = v; }, 'top')} />
        {wet && <LengthRow label="Water depth" value={s.depth ?? 1.2} min={0.1} max={4} onChange={(v) => patch('Change depth', (e) => { e.depth = v; }, 'depth')} />}
        <p className="note">Covers {formatArea(ringArea(s.polygon) - (s.holes ?? []).reduce((a, h) => a + ringArea(h), 0), units)}. Drag a corner on the plan to reshape it. Hold Alt and click an edge to add a corner.</p>
      </Section>
      <Section title="Finishes" id="slab-finish">
        <FinishRow id="slab.m" label={wet ? 'Lining' : 'Surface'} value={s.material} first={['ground', 'stone', 'tile', 'wood']} onChange={(m) => patch('Change surface', (e) => { e.material = m; })} />
        <FinishRow id="slab.e" label="Edge" value={s.edge} none="Same as surface" first={['stone', 'concrete', 'paint']} onChange={(m) => patch('Change edge', (e) => { e.edge = m; })} />
        {['balcony', 'canopy', 'porch', 'floor'].includes(s.use) && <FinishRow id="slab.s" label="Underside" value={s.soffit} none="White" first={['paint', 'wood']} onChange={(m) => patch('Change underside', (e) => { e.soffit = m; })} />}
      </Section>
      {!['lawn', 'driveway', 'gravel', 'bed', 'pool', 'pond', 'paving'].includes(s.use) && (
        <Section title="Railing" id="slab-rail">
          <SelectRow label="Railing" value={s.railing ?? 'none'} options={RAILINGS} onChange={(v) => patch('Change railing', (e) => { e.railing = v; })} />
          {s.railing && s.railing !== 'none' && (
            <>
              <FinishRow id="slab.r" label="Material" value={s.railingMaterial} none="Usual for this style" first={['metal', 'wood', 'glass', 'stone']} onChange={(m) => patch('Change railing', (e) => { e.railingMaterial = m; })} />
              {ids.length === 1 && (
                <Row label="Sides with railing" stack>
                  <div className="chips" style={{ padding: 0 }}>
                    {s.polygon.map((_, i) => {
                      const on = !s.openEdges?.includes(i);
                      return <button key={i} type="button" className="chip" aria-pressed={on} onClick={() => patch('Change railing', (e) => { e.openEdges = on ? [...(e.openEdges ?? []), i] : (e.openEdges ?? []).filter((q) => q !== i); })}>{i + 1}</button>;
                    })}
                  </div>
                </Row>
              )}
            </>
          )}
        </Section>
      )}
    </>
  );
}

export function RoofPanel({ ids, roof: r }: { ids: Id[]; roof: Roof }) {
  const patch = usePatch(ids, 'roof');
  const flat = r.style === 'flat';
  const level = useStore((s) => s.project.levels.find((l) => l.id === r.levelId));
  return (
    <>
      <Section title="Roof" id="roof">
        <SelectRow label="Shape" value={r.style} options={(Object.keys(ROOF_LABELS) as Roof['style'][]).map((k) => [k, ROOF_LABELS[k]] as const)} onChange={(v) => patch('Change roof', (e) => { const was = e.style; e.style = v; if (v === 'flat') { e.pitch = 0; e.parapet ??= 1; e.material = 'roof-terrace'; } else { if (was === 'flat') { e.material = v === 'shed' || v === 'butterfly' || v === 'barrel' ? 'seam-charcoal' : 'tile-clay'; delete e.parapet; } e.pitch = v === 'mansard' ? 65 : v === 'shed' || v === 'butterfly' ? 8 : e.pitch > 5 && e.pitch < 50 ? e.pitch : 28; } })} />
        {!flat && r.style !== 'barrel' && <Row label="Slope"><Slider label="Slope" min={2} max={r.style === 'mansard' ? 80 : 60} step={1} value={r.pitch} show={(v) => `${v}°`} onChange={(v) => patch('Change slope', (e) => { e.pitch = v; }, 'pitch')} /></Row>}
        <LengthRow label="Overhang" value={r.overhang} min={0} max={3} onChange={(v) => patch('Change overhang', (e) => { e.overhang = v; }, 'overhang')} />
        <LengthRow label="Thickness" value={r.thickness} min={0.05} max={0.6} mm onChange={(v) => patch('Change thickness', (e) => { e.thickness = v; }, 'thick')} />
        <LengthRow label="Eaves above floor" value={r.base ?? level?.height ?? 3} min={0} max={15} onChange={(v) => patch('Change roof height', (e) => { if (level && Math.abs(v - level.height) < 0.005) delete e.base; else e.base = v; }, 'base')} />
        {['shed', 'gable', 'butterfly', 'barrel'].includes(r.style) && <Row label="Direction"><Num label="Direction" unit="deg" step={15} value={r.direction ?? 0} onChange={(v) => patch('Turn roof', (e) => { e.direction = ((v % 360) + 360) % 360; }, 'dir')} /></Row>}
        {flat && <LengthRow label="Parapet" value={r.parapet ?? 0} min={0} max={3} onChange={(v) => patch('Change parapet', (e) => { e.parapet = v; }, 'parapet')} />}
      </Section>
      <Section title="Finishes" id="roof-finish">
        <FinishRow id="roof.m" label="Covering" value={r.material} first={['roofing', 'metal', 'concrete', 'ground']} onChange={(m) => patch('Change covering', (e) => { e.material = m; })} />
        <FinishRow id="roof.s" label="Under the eaves" value={r.soffit} none="White" first={['wood', 'paint']} onChange={(m) => patch('Change eaves', (e) => { e.soffit = m; })} />
        <FinishRow id="roof.f" label="Edge board" value={r.fascia} none="Same as trim" first={['paint', 'wood', 'metal']} onChange={(m) => patch('Change edge', (e) => { e.fascia = m; })} />
        {flat && Boolean(r.parapet) && <FinishRow id="roof.p" label="Parapet" value={r.parapetMaterial} none="Same as walls" first={['paint', 'masonry', 'stone']} onChange={(m) => patch('Change parapet', (e) => { e.parapetMaterial = m; })} />}
      </Section>
      <Section title="On the roof" id="roof-extra">
        {!flat && <Toggle label="Gutters" value={Boolean(r.gutter)} onChange={(v) => patch('Gutters', (e) => { e.gutter = v; })} />}
        <Toggle label="Chimney" value={Boolean(r.chimney)} onChange={(v) => patch('Chimney', (e) => { e.chimney = v; })} />
        <Row label="Skylights"><Num label="Skylights" unit="int" min={0} max={12} value={r.skylights ?? 0} onChange={(v) => patch('Skylights', (e) => { e.skylights = v; }, 'sky')} /></Row>
        <Row label="Solar panels"><Num label="Solar panels" unit="int" min={0} max={60} value={r.solar ?? 0} onChange={(v) => patch('Solar panels', (e) => { e.solar = v; }, 'solar')} /></Row>
      </Section>
    </>
  );
}

export function StairPanel({ ids, stair: s }: { ids: Id[]; stair: Stair }) {
  const project = useStore((q) => q.project);
  const units = project.settings.units;
  const patch = usePatch(ids, 'stair');
  const rise = s.rise ?? project.levels.find((l) => l.id === s.levelId)?.height ?? 3;
  const { riser } = stairLayout(s, rise);
  const step = 2 * riser + s.tread;
  const good = riser <= 0.18 && s.tread >= 0.25 && step > 0.58 && step < 0.66;
  return (
    <>
      <Section title="Stairs" id="stair">
        <SelectRow label="Shape" value={s.shape} options={(Object.keys(STAIR_LABELS) as Stair['shape'][]).map((k) => [k, STAIR_LABELS[k]] as const)} onChange={(v) => patch('Change stairs', (e) => { e.shape = v; if (v === 'U') e.well ??= 0.1; if (v === 'spiral') { e.structure = 'stringer'; } })} />
        <LengthRow label="Width" value={s.width} min={0.55} max={4} onChange={(v) => patch('Change width', (e) => { e.width = v; }, 'width')} />
        <Row label="Steps"><Num label="Steps" unit="int" value={s.steps} min={2} max={60} onChange={(v) => patch('Change steps', (e) => { e.steps = v; }, 'steps')} /></Row>
        <LengthRow label="Tread depth" value={s.tread} min={0.18} max={0.5} mm onChange={(v) => patch('Change treads', (e) => { e.tread = v; }, 'tread')} />
        <LengthRow label="Climbs" value={rise} min={0.2} max={12} onChange={(v) => patch('Change climb', (e) => { e.rise = v; }, 'rise')} />
        {s.shape === 'U' && <LengthRow label="Gap between" value={s.well ?? 0.1} min={0} max={3} onChange={(v) => patch('Change gap', (e) => { e.well = v; }, 'well')} />}
        {s.shape !== 'straight' && <SelectRow label="Turns" value={s.turn} options={[['left', 'To the left'], ['right', 'To the right']]} onChange={(v) => patch('Change turn', (e) => { e.turn = v; })} />}
        <p className={`note ${good ? '' : 'warn'}`}>Each step rises {formatLength(riser, units, { mm: true })}. {good ? 'Comfortable to climb.' : riser > 0.18 ? 'That is steep. Add steps.' : s.tread < 0.25 ? 'The treads are shallow for a foot.' : 'The stride is uneven. Twice the rise plus the tread should be about 630 mm.'}</p>
      </Section>
      <Section title="Finishes" id="stair-finish">
        <SelectRow label="Built as" value={s.structure} options={[['solid', 'Solid, closed below'], ['open', 'Open treads'], ['stringer', 'Side beams']]} onChange={(v) => patch('Change stairs', (e) => { e.structure = v; })} />
        <FinishRow id="st.t" label="Treads" value={s.treadMaterial} first={['wood', 'stone', 'tile']} onChange={(m) => patch('Change treads', (e) => { e.treadMaterial = m; })} />
        <FinishRow id="st.r" label="Risers and sides" value={s.riserMaterial} first={['paint', 'wood', 'stone']} onChange={(m) => patch('Change risers', (e) => { e.riserMaterial = m; })} />
        <SelectRow label="Railing" value={s.railing} options={RAILINGS} onChange={(v) => patch('Change railing', (e) => { e.railing = v; })} />
        {s.railing !== 'none' && <FinishRow id="st.l" label="Handrail" value={s.railingMaterial} none="Usual for this style" first={['wood', 'metal']} onChange={(m) => patch('Change handrail', (e) => { e.railingMaterial = m; })} />}
      </Section>
    </>
  );
}

export function ColumnPanel({ ids, column: c }: { ids: Id[]; column: Column }) {
  const patch = usePatch(ids, 'column');
  return (
    <Section title="Column" id="column">
      <SelectRow label="Section" value={c.shape} options={[['rect', 'Rectangular concrete'], ['round', 'Round concrete'], ['steel', 'Steel I-section']]} onChange={(v) => patch('Change column', (e) => { e.shape = v; if (v === 'round') e.depth = e.width; })} />
      <LengthRow label={c.shape === 'round' ? 'Diameter' : 'Width'} value={c.width} min={0.08} max={1.5} mm onChange={(v) => patch('Change width', (e) => { e.width = v; if (e.shape === 'round') e.depth = v; }, 'w')} />
      {c.shape !== 'round' && <LengthRow label="Depth" value={c.depth} min={0.08} max={2} mm onChange={(v) => patch('Change depth', (e) => { e.depth = v; }, 'd')} />}
      <Row label="Turned"><Num label="Turned" unit="deg" step={15} value={c.rotation} onChange={(v) => patch('Turn', (e) => { e.rotation = v; }, 'turn')} /></Row>
      <LengthRow label="Height" value={c.height ?? 0} min={0} max={15} tip="0 reaches the ceiling" onChange={(v) => patch('Change height', (e) => { if (v) e.height = v; else delete e.height; }, 'h')} />
      <FinishRow id="col.m" label="Finish" value={c.material} none="Concrete" first={['concrete', 'metal', 'stone', 'wood', 'paint']} onChange={(m) => patch('Change finish', (e) => { e.material = m; })} />
      <Toggle label="Only for looks" tip="Left out of the structural checks" value={Boolean(c.decorative)} onChange={(v) => patch('Change column', (e) => { e.decorative = v; })} />
    </Section>
  );
}

export function BeamPanel({ ids, beam: b }: { ids: Id[]; beam: Beam }) {
  const units = useStore((s) => s.project.settings.units);
  const patch = usePatch(ids, 'beam');
  return (
    <Section title="Beam" id="beam">
      <SelectRow label="Section" value={b.shape} options={[['rect', 'Concrete'], ['steel', 'Steel I-section']]} onChange={(v) => patch('Change beam', (e) => { e.shape = v; })} />
      <LengthRow label="Width" value={b.width} min={0.08} max={1} mm onChange={(v) => patch('Change width', (e) => { e.width = v; }, 'w')} />
      <LengthRow label="Depth" value={b.depth} min={0.1} max={1.5} mm onChange={(v) => patch('Change depth', (e) => { e.depth = v; }, 'd')} />
      <SelectRow label="Carries" value={b.position} options={[['top', 'The floor above'], ['plinth', 'The walls of this floor']]} onChange={(v) => patch('Change beam', (e) => { e.position = v; })} />
      <FinishRow id="beam.m" label="Finish" value={b.material} none="Concrete" first={['concrete', 'metal', 'wood', 'paint']} onChange={(m) => patch('Change finish', (e) => { e.material = m; })} />
      <p className="note">Spans {formatLength(dist(b.a, b.b), units)}.</p>
    </Section>
  );
}

export function FootingPanel({ ids, footing: f }: { ids: Id[]; footing: Footing }) {
  const patch = usePatch(ids, 'footing');
  return (
    <Section title="Footing" id="footing">
      <SelectRow label="Type" value={f.shape} options={[['pad', 'Pad'], ['strip', 'Strip'], ['raft', 'Raft'], ['pile', 'Pile']]} onChange={(v) => patch('Change footing', (e) => { e.shape = v; })} />
      <LengthRow label="Width" value={f.width} min={0.2} max={30} onChange={(v) => patch('Change width', (e) => { e.width = v; }, 'w')} />
      <LengthRow label="Length" value={f.length} min={0.2} max={40} onChange={(v) => patch('Change length', (e) => { e.length = v; }, 'l')} />
      <LengthRow label="Thickness" value={f.depth} min={0.15} max={12} mm onChange={(v) => patch('Change thickness', (e) => { e.depth = v; }, 'd')} />
      <LengthRow label="Depth in ground" value={f.founding} min={0.3} max={15} onChange={(v) => patch('Change founding depth', (e) => { e.founding = v; }, 'f')} />
      <Row label="Turned"><Num label="Turned" unit="deg" step={15} value={f.rotation} onChange={(v) => patch('Turn', (e) => { e.rotation = v; }, 'turn')} /></Row>
    </Section>
  );
}

export function RailingPanel({ ids, railing: r }: { ids: Id[]; railing: Railing }) {
  const patch = usePatch(ids, 'railing');
  return (
    <Section title={r.use === 'hedge' ? 'Hedge' : r.use === 'railing' ? 'Railing' : 'Fence'} id="railing">
      <SelectRow label="Kind" value={r.use} options={[['railing', 'Railing'], ['fence', 'Fence'], ['boundary', 'Boundary wall'], ['hedge', 'Hedge']]} onChange={(v) => patch('Change kind', (e) => { e.use = v; })} />
      {r.use !== 'hedge' && <SelectRow label="Style" value={r.style} options={RAILINGS} onChange={(v) => patch('Change style', (e) => { e.style = v; })} />}
      <LengthRow label="Height" value={r.height} min={0.1} max={4} onChange={(v) => patch('Change height', (e) => { e.height = v; }, 'h')} />
      <FinishRow id="rl.m" label="Material" value={r.material} none="Usual for this style" first={['metal', 'wood', 'glass', 'stone']} onChange={(m) => patch('Change material', (e) => { e.material = m; })} />
      {r.use !== 'railing' && r.use !== 'hedge' && (
        <>
          <LengthRow label="Wall below" value={r.plinth ?? 0} min={0} max={3} onChange={(v) => patch('Change base wall', (e) => { e.plinth = v; }, 'p')} />
          {Boolean(r.plinth) && <FinishRow id="rl.p" label="Wall finish" value={r.plinthMaterial} none="Same as house" first={['masonry', 'paint', 'stone']} onChange={(m) => patch('Change base wall', (e) => { e.plinthMaterial = m; })} />}
        </>
      )}
      <LengthRow label="Lifted by" value={r.base ?? 0} min={-3} max={10} onChange={(v) => patch('Lift', (e) => { if (v) e.base = v; else delete e.base; }, 'b')} />
      <Toggle label="Closed ring" value={Boolean(r.closed)} onChange={(v) => patch('Close ring', (e) => { e.closed = v; })} />
    </Section>
  );
}

export function DimensionPanel({ ids, dimension: d }: { ids: Id[]; dimension: Dimension }) {
  const units = useStore((s) => s.project.settings.units);
  const patch = usePatch(ids, 'dimension');
  return (
    <Section title="Dimension" id="dimension">
      <p className="note">Measures {formatLength(dist(d.a, d.b), units)}.</p>
      <LengthRow label="Set off by" value={d.offset} min={-20} max={20} onChange={(v) => patch('Move dimension', (e) => { e.offset = v; }, 'o')} />
    </Section>
  );
}

export function TextPanel({ ids, text: t }: { ids: Id[]; text: TextNote }) {
  const patch = usePatch(ids, 'text');
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Section title="Note" id="text">
      <textarea className="box" data-focus-name aria-label="Text" value={draft ?? t.text} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.stopPropagation()} onBlur={() => { if (draft !== null && draft !== t.text) patch('Change note', (e) => { e.text = draft; }); setDraft(null); }} />
      <Row label="Size"><Num label="Size" unit="none" post="mm on paper" min={1} max={20} step={0.5} value={t.size} onChange={(v) => patch('Change size', (e) => { e.size = v; }, 's')} /></Row>
      <Row label="Turned"><Num label="Turned" unit="deg" step={15} value={t.rotation} onChange={(v) => patch('Turn', (e) => { e.rotation = v; }, 'turn')} /></Row>
      <Toggle label="Arrow" value={Boolean(t.leader)} onChange={(v) => patch('Arrow', (e) => { if (v) e.leader = { x: e.position.x - 1, y: e.position.y - 1 }; else delete e.leader; })} />
    </Section>
  );
}

export function SectionPanel({ ids, section: x }: { ids: Id[]; section: SectionLine }) {
  const patch = usePatch(ids, 'section');
  return (
    <Section title="Section line" id="section">
      <Row label="Letter"><Text label="Letter" value={x.label} onChange={(v) => patch('Change letter', (e) => { e.label = v.slice(0, 3).toUpperCase() || 'A'; })} /></Row>
      <Button small icon={<FlipVertical2 size={14} />} onClick={() => patch('Look the other way', (e) => { e.flip = !e.flip; })}>Look the other way</Button>
      <p className="note">The house is cut open along this line. The drawing is under Blueprints.</p>
    </Section>
  );
}

export function UnderlayPanel({ ids, underlay: u }: { ids: Id[]; underlay: Underlay }) {
  const patch = usePatch(ids, 'underlay');
  const units = useStore((s) => s.project.settings.units);
  return (
    <Section title="Plan image" id="underlay">
      <Row label="Visibility"><Slider label="Visibility" value={u.opacity} min={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch('Change visibility', (e) => { e.opacity = v; }, 'o')} /></Row>
      <Row label="Turned"><Num label="Turned" unit="deg" value={u.rotation} step={1} onChange={(v) => patch('Turn', (e) => { e.rotation = v; }, 'turn')} /></Row>
      <Button onClick={() => { setState({ tool: { id: 'calibrate', underlay: u.id } }); toast('Click two points whose real distance you know.'); }}>Set the scale</Button>
      <p className="note">Now {formatLength(u.pixelWidth * u.scale, units)} wide. Lock it once it is in place, then trace the walls over it.</p>
    </Section>
  );
}

const GROUP_NAMES = { electrical: 'Electricity', water: 'Water', safety: 'Safety' } as const;

export function ServicePanel({ ids, service: v }: { ids: Id[]; service: ServicePoint }) {
  const patch = usePatch(ids, 'service');
  const project = useStore((s) => s.project);
  const linking = useStore((s) => s.tool.id === 'link' && s.tool.board === v.id);
  const spec = SERVICES[v.type];
  const served = v.serves ? project.entities[v.serves] : undefined;
  const linked = (v.link ?? []).flatMap((id) => { const e = project.entities[id]; return e?.kind === 'service' ? [e] : []; });
  const count = (t: ServiceType): number => linked.filter((e) => e.type === t).length;
  const what = [count('light-point') && plural(count('light-point'), 'lamp'), count('fan-point') && plural(count('fan-point'), 'fan'), count('exhaust') && plural(count('exhaust'), 'exhaust fan')].filter(Boolean).join(', ');
  return (
    <Section title={spec.label} id="service">
      <SelectRow label="Type" value={v.type} options={(['electrical', 'water', 'safety'] as const).map((g) => ({ group: GROUP_NAMES[g], items: (Object.keys(SERVICES) as ServiceType[]).filter((k) => SERVICES[k].group === g).map((k) => [k, SERVICES[k].label] as const) }))} onChange={(t) => patch('Change point', (e) => { e.type = t; e.z = SERVICES[t].z; if (t !== 'switch') delete e.link; delete e.watts; })} />
      <LengthRow label="Height" value={v.z} min={0} max={6} tip="From the floor" onChange={(z) => patch('Change height', (e) => { e.z = z; }, 'z')} />
      {spec.watts !== undefined && <Row label="Power" tip="What the circuits are planned for"><Num label="Power" unit="int" post="W" step={10} min={0} max={20000} value={v.watts ?? spec.watts} onChange={(w) => patch('Change power', (e) => { e.watts = w; }, 'watts')} /></Row>}
      <Row label="Turned"><Num label="Turned" unit="deg" step={90} value={v.rotation} onChange={(r) => patch('Turn', (e) => { e.rotation = r; }, 'turn')} /></Row>
      {served && <Row label="For"><span className="val">{entityName(project, served.id)}</span></Row>}
      {v.type === 'switch' && ids.length === 1 && (
        <>
          <Row label="Turns on"><span className="val">{what || 'Nothing yet'}</span></Row>
          <Button wide kind={linking ? 'primary' : ''} onClick={() => setTool(linking ? { id: 'select' } : { id: 'link', board: v.id })}>{linking ? 'Done' : 'Choose lamps and fans'}</Button>
        </>
      )}
      <p className="note">{v.auto ? 'Set out by the app. Once you move or change it, it stays as it is when points are set out again.' : 'Yours: it stays as it is when points are set out again.'}</p>
    </Section>
  );
}
