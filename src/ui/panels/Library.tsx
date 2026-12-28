import { memo, useDeferredValue, useMemo, useState } from 'react';
import { Baseline, Columns3, Fence, Minus, MoveHorizontal, RectangleHorizontal, Scan, Search, Slice, SquareDashed, StickyNote, WandSparkles } from 'lucide-react';
import { GROUPS, VARIANTS, type Variant } from '@/catalog/items/variants';
import { OPENING_STYLES } from '@/catalog/openings';
import { SERVICES } from '@/drawings/services';
import { ROOF_LABELS, SLAB_DEFAULTS, STAIR_LABELS } from '@/model/create';
import { material } from '@/catalog/materials';
import type { MaterialRef, RoofStyle, ServiceType, SlabUse, StairShape } from '@/model/types';
import { type LeftPanel, type Tool, getState, setState, setTool, useStore } from '@/store/store';
import { Button, Section } from '../kit';
import { itemPicture, openingPicture, swatchStyle, useSwatches } from '../pictures';
import { removePoints, setOutPointsNow, usePoints } from '../points';
import { GlyphOf, PointGlyph } from './glyphs';
import { Layers } from './Layers';
import { MaterialBrowser } from './Materials';
import { Styles } from './Styles';

const TABS: [LeftPanel, string][] = [['build', 'Build'], ['furnish', 'Furnish'], ['materials', 'Finishes'], ['styles', 'Styles'], ['layers', 'Floors']];

export function Library() {
  const tab = useStore((s) => s.leftPanel);
  const width = useStore((s) => s.prefs.leftWidth);
  return (
    <aside className="side left" style={{ width }} aria-label="Library">
      <div className="panel-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setState({ leftPanel: id })}>{label}</button>)}
      </div>
      {tab === 'build' ? <Build /> : tab === 'furnish' ? <Furnish /> : tab === 'materials' ? <Finishes /> : tab === 'styles' ? <Styles /> : <Layers />}
    </aside>
  );
}

const same = (a: Tool, b: Tool): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Tile that picks up a tool. It can also be dragged straight onto the plan or the 3D view. */
function ToolTile({ tool, label, children, tip }: { tool: Tool; label: string; children: React.ReactNode; tip?: string }) {
  const on = useStore((s) => same(s.tool, tool));
  return (
    <button type="button" className={`tile ${on ? 'on' : ''}`} data-tip={tip} aria-pressed={on} onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.releasePointerCapture?.(e.pointerId); setTool(tool); } }}
      onClick={(e) => { if (e.detail === 0) setTool(on ? { id: 'select' } : tool); }}>
      <div className="pic">{children}</div>
      <span>{label}</span>
    </button>
  );
}

const Picture = ({ src }: { src: string }) => <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />;

function Build() {
  const groups = ['Doors', 'Glazed doors', 'Windows', 'Garage doors', 'Openings'] as const;
  return (
    <div className="scroll">
      <Section title="Rooms and walls" id="b-walls">
        <div className="tiles" style={{ padding: 0 }}>
          <ToolTile tool={{ id: 'room' }} label="Room" tip="Drag out a room with all its walls"><RectangleHorizontal size={26} strokeWidth={1.5} /></ToolTile>
          <ToolTile tool={{ id: 'wall', role: 'exterior' }} label="Outside wall"><GlyphOf kind="wall" t={0.23} /></ToolTile>
          <ToolTile tool={{ id: 'wall', role: 'partition' }} label="Inside wall"><GlyphOf kind="wall" t={0.12} /></ToolTile>
          <ToolTile tool={{ id: 'wall', role: 'interior' }} label="Load-bearing inside wall"><GlyphOf kind="wall" t={0.23} hatch /></ToolTile>
          <ToolTile tool={{ id: 'wall', role: 'glass' }} label="Glass wall"><GlyphOf kind="glass" /></ToolTile>
          <ToolTile tool={{ id: 'wall', role: 'parapet' }} label="Low wall"><GlyphOf kind="low" /></ToolTile>
          <ToolTile tool={{ id: 'wall', role: 'divider' }} label="Room divider" tip="Splits one open space into two rooms without a wall"><SquareDashed size={24} strokeWidth={1.5} /></ToolTile>
        </div>
      </Section>
      {groups.map((g) => (
        <Section key={g} title={g} id={`b-${g}`} start={g === 'Doors' || g === 'Windows'}>
          <div className="tiles" style={{ padding: 0 }}>
            {OPENING_STYLES.filter((o) => o.group === g).map((o) => <ToolTile key={o.id} tool={{ id: 'opening', style: o.id }} label={o.name}><Picture src={openingPicture(o.id)} /></ToolTile>)}
          </div>
        </Section>
      ))}
      <Section title="Stairs" id="b-stairs">
        <div className="tiles" style={{ padding: 0 }}>
          {(Object.keys(STAIR_LABELS) as StairShape[]).map((s) => <ToolTile key={s} tool={{ id: 'stair', shape: s }} label={STAIR_LABELS[s]}><GlyphOf kind="stair" shape={s} /></ToolTile>)}
        </div>
      </Section>
      <Section title="Roofs" id="b-roofs">
        <div className="tiles" style={{ padding: 0 }}>
          {(Object.keys(ROOF_LABELS) as RoofStyle[]).map((s) => <ToolTile key={s} tool={{ id: 'roof', style: s }} label={ROOF_LABELS[s]}><GlyphOf kind="roof" style={s} /></ToolTile>)}
        </div>
      </Section>
      <Section title="Balconies, ground and pool" id="b-slabs">
        <div className="tiles" style={{ padding: 0 }}>
          {(Object.keys(SLAB_DEFAULTS) as SlabUse[]).map((u) => <SlabTile key={u} use={u} />)}
        </div>
      </Section>
      <Section title="Railings and fences" id="b-rails">
        <div className="tiles" style={{ padding: 0 }}>
          <ToolTile tool={{ id: 'railing', use: 'railing' }} label="Railing"><Columns3 size={24} strokeWidth={1.5} /></ToolTile>
          <ToolTile tool={{ id: 'railing', use: 'boundary' }} label="Boundary wall"><GlyphOf kind="low" /></ToolTile>
          <ToolTile tool={{ id: 'railing', use: 'fence' }} label="Fence"><Fence size={24} strokeWidth={1.5} /></ToolTile>
          <ToolTile tool={{ id: 'railing', use: 'hedge' }} label="Hedge"><GlyphOf kind="hedge" /></ToolTile>
        </div>
      </Section>
      <Section title="Columns and beams" id="b-columns">
        <div className="tiles" style={{ padding: 0 }}>
          <ToolTile tool={{ id: 'column', shape: 'rect' }} label="Concrete column"><GlyphOf kind="column" shape="rect" /></ToolTile>
          <ToolTile tool={{ id: 'column', shape: 'round' }} label="Round column"><GlyphOf kind="column" shape="round" /></ToolTile>
          <ToolTile tool={{ id: 'column', shape: 'steel' }} label="Steel column"><GlyphOf kind="column" shape="steel" /></ToolTile>
          <ToolTile tool={{ id: 'beam' }} label="Beam"><Minus size={28} strokeWidth={4} /></ToolTile>
        </div>
      </Section>
      <Points />
      <Section title="Notes and measures" id="b-notes">
        <div className="tiles" style={{ padding: 0 }}>
          <ToolTile tool={{ id: 'dimension' }} label="Dimension"><MoveHorizontal size={24} strokeWidth={1.5} /></ToolTile>
          <ToolTile tool={{ id: 'text' }} label="Note"><StickyNote size={24} strokeWidth={1.5} /></ToolTile>
          <ToolTile tool={{ id: 'section' }} label="Section line"><Slice size={24} strokeWidth={1.5} /></ToolTile>
          <ToolTile tool={{ id: 'measure' }} label="Measure"><Baseline size={24} strokeWidth={1.5} /></ToolTile>
        </div>
      </Section>
    </div>
  );
}

/** Sockets, switches, lamps, taps and drains: all at once, or one by one. */
function Points() {
  const { there, stale } = usePoints();
  return (
    <Section title="Electricity and water" id="b-points" start={false}>
      <p className="note" style={{ margin: '0 0 8px' }}>{!there ? 'The app can mark every switch, socket, lamp, tap and drain for you. Change any of them afterwards.' : stale ? 'Rooms or furniture have changed since the points were set out. What you placed or moved yourself stays.' : `${there} points are on the plans. Drag them, or add more below.`}</p>
      <div className="btn-row" style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        <Button small kind={!there || stale ? 'primary' : ''} icon={<WandSparkles size={14} />} onClick={setOutPointsNow}>{there ? 'Set out again' : 'Set out all points'}</Button>
        {there > 0 && <Button small onClick={removePoints}>Remove all</Button>}
      </div>
      <div className="tiles" style={{ padding: 0 }}>
        {(Object.keys(SERVICES) as ServiceType[]).map((t) => <ToolTile key={t} tool={{ id: 'service', type: t }} label={SERVICES[t].label}><PointGlyph type={t} /></ToolTile>)}
      </div>
    </Section>
  );
}

function SlabTile({ use }: { use: SlabUse }) {
  useSwatches();
  const d = SLAB_DEFAULTS[use];
  return (
    <ToolTile tool={{ id: 'slab', use }} label={d.label}>
      {use === 'canopy' ? <Scan size={24} strokeWidth={1.5} /> : <div style={{ width: '78%', height: '78%', borderRadius: 4, ...swatchStyle(d.material) }} />}
    </ToolTile>
  );
}

const Piece = memo(function Piece({ v }: { v: Variant }) {
  return (
    <ToolTile tool={{ id: 'item', type: v.type, ...(v.options ? { options: v.options } : {}) }} label={v.style ? `${v.name}, ${v.style.toLowerCase()}` : v.name}>
      <Picture src={itemPicture(v.key)} />
    </ToolTile>
  );
});

function Furnish() {
  const [group, setGroup] = useState<string>('Seating');
  const [text, setText] = useState('');
  const query = useDeferredValue(text.trim().toLowerCase());
  const list = useMemo(() => {
    const words = query.split(/\s+/).filter(Boolean);
    return VARIANTS.filter((v) => (words.length ? words.every((w) => v.search.includes(w)) : v.group === group));
  }, [query, group]);
  return (
    <>
      <div className="search">
        <div className="field">
          <Search size={15} />
          <input placeholder="Search furniture, lamps, plants" aria-label="Search furniture" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </div>
      </div>
      {!query && <div className="chips">{GROUPS.map((g) => <button key={g} type="button" className="chip" aria-pressed={g === group} onClick={() => setGroup(g)}>{g}</button>)}</div>}
      <div className="scroll">
        <div className="tiles big">{list.map((v) => <Piece key={v.key} v={v} />)}</div>
        {!list.length && <p className="empty">Nothing is called “{text}”. Try a simpler word, such as chair or lamp.</p>}
      </div>
    </>
  );
}

function Finishes() {
  const tool = useStore((s) => s.tool);
  const [value, setValue] = useState<MaterialRef>(tool.id === 'paint' ? tool.material : 'paint:#e8e2d6:matt');
  const take = (ref: MaterialRef): void => {
    setValue(ref);
    setTool({ id: 'paint', material: ref });
  };
  return (
    <>
      <p className="note" style={{ padding: '10px 14px 0' }}>
        {tool.id === 'paint' ? `${material(value, getState().project).name}: now click a surface on the plan or in 3D.` : 'Choose a finish, then click the surfaces that should have it.'}
      </p>
      <MaterialBrowser value={tool.id === 'paint' ? value : ''} pick={take} drag={take} />
    </>
  );
}
