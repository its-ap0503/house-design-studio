import { ArrowLeft, Scan, Trash2, WandSparkles } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Beam, Column, Footing, UnitSystem } from '@/model/types';
import { formatLength } from '@/model/units';
import { edit, useStore } from '@/store/store';
import { removeSelected } from '@/store/actions';
import type { AnyDesign } from '@/structure/analyse';
import type { BeamDesign, Check } from '@/structure/beams';
import type { ColumnDesign } from '@/structure/columns';
import { columnSpots } from '@/structure/concrete';
import type { FootingDesign } from '@/structure/footings';
import { COVER } from '@/structure/materials';
import type { SlabDesign } from '@/structure/slabs';
import { bandOf } from '@/view3d/frame';
import { Button, IconButton, Num, Row, Section, Toggle } from '../kit';
import { BeamPanel, ColumnPanel, FootingPanel } from '../panels/BuildPanels';
import { usePatch } from '../fields';
import { type Found, pick, setOutNow } from './engine';
import { KINDS, kNText, sizeText, small, tonnes, whereText } from './words';

const percent = (use: number): string => `${Math.round(use * 100)} %`;

export function UseBar({ use }: { use: number }) {
  return <span className="use" aria-hidden><i style={{ width: `${Math.min(100, use * 100)}%`, background: bandOf(use).colour }} /></span>;
}

/** What the load combinations are called in everyday words. */
function comboText(from: string): string {
  const words: string[] = ['own weight'];
  if (/\bL\b/.test(from)) words.push('people');
  if (/E|quake/i.test(from)) words.push('earthquake');
  if (/W|wind/i.test(from)) words.push('wind');
  return words.length < 2 ? words[0]! : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function Checks({ list }: { list: readonly Check[] }) {
  return (
    <div className="checks">
      {list.map((c) => (
        <div key={c.title} data-tip={c.from ? `Ruled by ${comboText(c.from)}: ${c.from}` : undefined}>
          <b>{c.title}</b><em style={c.use > 1.001 ? { color: 'var(--bad)' } : undefined}>{percent(c.use)}</em>
          <UseBar use={c.use} />
          <span>{c.acts}, it takes {c.takes}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- cross sections ----------

const Dot = ({ x, y, dia }: { x: number; y: number; dia: number }) => <circle cx={x} cy={y} r={Math.max(7, dia / 2 + 1)} className="bar" />;

function Cut({ w, h, children, label }: { w: number; h: number; children: React.ReactNode; label?: string }) {
  const pad = 14;
  return (
    <figure>
      <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} role="img" aria-label={label}>{children}</svg>
      {label && <figcaption>{label}</figcaption>}
    </figure>
  );
}

/** Spots of bars in a row between two ties, in mm. */
const row = (n: number, w: number, inset: number): number[] => Array.from({ length: n }, (_x, i) => (n < 2 ? w / 2 : inset + ((w - 2 * inset) * i) / (n - 1)));

function BeamCut({ d, end }: { d: BeamDesign; end: boolean }) {
  const [w, h] = [d.width * 1000, d.depth * 1000];
  const c = COVER.beam * 1000;
  const t = d.ties.dia;
  const inset = c + t;
  const more = end ? (d.start && d.end ? (d.start.count * d.start.dia ** 2 > d.end.count * d.end.dia ** 2 ? d.start : d.end) : (d.start ?? d.end)) : null;
  const per = (dia: number): number => Math.max(2, Math.floor((w - 2 * inset + Math.max(25, dia)) / (dia + Math.max(25, dia))));
  const layer = (sets: { count: number; dia: number }[], y: number, dir: 1 | -1): React.ReactNode => {
    const all = sets.flatMap((s) => Array.from({ length: s.count }, () => s.dia));
    const big = Math.max(...all);
    const n = Math.min(all.length, per(big));
    return all.map((dia, i) => {
      const second = i >= n;
      const k = second ? all.length - n : n;
      const j = second ? i - n : i;
      return <Dot key={i} x={row(k, w, inset + big / 2)[j]!} y={y + dir * (dia / 2 + (second ? big + 25 : 0))} dia={dia} />;
    });
  };
  return (
    <Cut w={w} h={h} label={end ? 'Over a support' : 'In the middle'}>
      <rect width={w} height={h} className="conc" />
      <rect x={c + t / 2} y={c + t / 2} width={w - 2 * c - t} height={h - 2 * c - t} rx={t * 2} className="tie" strokeWidth={t} />
      {d.ties.legs > 2 && <rect x={w * 0.3} y={c + t / 2} width={w * 0.4} height={h - 2 * c - t} rx={t * 2} className="tie" strokeWidth={t} />}
      {/* The bars that run through sit in the corners, so they come first and last. */}
      {layer(more ? [{ count: 1, dia: d.top.dia }, more, { count: d.top.count - 1, dia: d.top.dia }] : [d.top], inset, 1)}
      {layer([d.bottom], h - inset, -1)}
      {d.side && Array.from({ length: d.side.count / 2 }, (_x, i) => [inset + 5, w - inset - 5].map((x) => <Dot key={`${i}-${x}`} x={x} y={(h * (i + 1)) / (d.side!.count / 2 + 1)} dia={d.side!.dia} />))}
    </Cut>
  );
}

function ColumnCut({ d }: { d: ColumnDesign }) {
  const [w, h] = [d.width * 1000, (d.shape === 'round' ? d.width : d.depth) * 1000];
  const c = COVER.column * 1000;
  const t = d.ties.dia;
  const spots = columnSpots(d.shape === 'round' ? 'round' : 'rect', d.width, d.depth, d.bars, (c + t + d.bars.dia / 2) / 1000);
  const links = d.shape === 'round' ? [] : [
    ...spots.filter((s, i) => i % 2 === 0 && i > 0 && i < d.bars.across * 2 - 2).map((s) => ({ x1: s.x, x2: s.x, y1: -h / 2000 + (c + t / 2) / 1000, y2: h / 2000 - (c + t / 2) / 1000 })),
    ...spots.slice(d.bars.across * 2).filter((_s, i) => i % 2 === 0).map((s) => ({ x1: -w / 2000 + (c + t / 2) / 1000, x2: w / 2000 - (c + t / 2) / 1000, y1: s.y, y2: s.y })),
  ];
  return (
    <Cut w={w} h={h}>
      {d.shape === 'round' ? <><circle cx={w / 2} cy={h / 2} r={w / 2} className="conc" /><circle cx={w / 2} cy={h / 2} r={w / 2 - c - t / 2} className="tie" strokeWidth={t} /></>
        : <><rect width={w} height={h} className="conc" /><rect x={c + t / 2} y={c + t / 2} width={w - 2 * c - t} height={h - 2 * c - t} rx={t * 2} className="tie" strokeWidth={t} /></>}
      {links.map((l, i) => <line key={i} x1={w / 2 + l.x1 * 1000} x2={w / 2 + l.x2 * 1000} y1={h / 2 + l.y1 * 1000} y2={h / 2 + l.y2 * 1000} className="tie" strokeWidth={t} />)}
      {spots.map((s, i) => <Dot key={i} x={w / 2 + s.x * 1000} y={h / 2 + s.y * 1000} dia={d.bars.dia} />)}
    </Cut>
  );
}

function SteelCut({ w, h }: { w: number; h: number }) {
  const [W, H] = [w * 1000, h * 1000];
  const [f, t] = [Math.max(9, H * 0.05), Math.max(7, H * 0.03)];
  return <Cut w={W} h={H}><path d={`M0 0H${W}V${f}H${W / 2 + t / 2}V${H - f}H${W}V${H}H0V${H - f}H${W / 2 - t / 2}V${f}H0Z`} className="iron" /></Cut>;
}

// ---------- force diagrams ----------

interface Curve { values: readonly number[]; className: string; name: string }

/** One line along a beam, with what it can take. Values above the line pull at the top of the beam. */
function Diagram({ d, title, unit, areas, limits, units }: { d: BeamDesign; title: string; unit: string; areas: Curve[]; limits?: { x: [number, number]; v: number }[]; units: UnitSystem }) {
  const box = useRef<SVGSVGElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [W, H] = [300, 104];
  const s = d.forces.s;
  const all = [...areas.flatMap((a) => a.values), ...(limits ?? []).map((l) => l.v), 0];
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const span = hi - lo || 1;
  const x = (v: number): number => (v / d.length) * W;
  const y = (v: number): number => 6 + ((v - lo) / span) * (H - 12);
  const path = (v: readonly number[]): string => v.map((q, i) => `${i ? 'L' : 'M'}${x(s[i]!).toFixed(1)} ${y(q).toFixed(1)}`).join('');
  const move = (e: React.PointerEvent): void => {
    const b = box.current!.getBoundingClientRect();
    const want = ((e.clientX - b.left) / b.width) * d.length;
    let best = 0;
    for (let i = 1; i < s.length; i++) if (Math.abs(s[i]! - want) < Math.abs(s[best]! - want)) best = i;
    setAt(best);
  };
  return (
    <div className="diagram">
      <h4>{title}<span>{at === null ? '' : `${areas.map((a) => `${a.name} ${Math.abs(a.values[at]!).toFixed(1)}`).join(', ')} ${unit} at ${formatLength(s[at]!, units)}`}</span></h4>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onPointerMove={move} onPointerLeave={() => setAt(null)} role="img" aria-label={title}>
        {areas.map((a) => <path key={a.name} d={`${path(a.values)}L${x(s[s.length - 1]!)} ${y(0)}L${x(s[0]!)} ${y(0)}Z`} className={`fill ${a.className}`} />)}
        {areas.map((a) => <path key={a.name} d={path(a.values)} className={`edge ${a.className}`} />)}
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="zero" />
        {limits?.map((l, i) => <line key={i} x1={x(l.x[0])} x2={x(l.x[1])} y1={y(l.v)} y2={y(l.v)} className="limit" />)}
        {at !== null && <line x1={x(s[at]!)} x2={x(s[at]!)} y1={0} y2={H} className="hair" />}
      </svg>
    </div>
  );
}

function Forces({ d, units }: { d: BeamDesign; units: UnitSystem }) {
  const f = d.forces;
  const L = d.length;
  return (
    <Section title="Forces along it" id="m-forces">
      <Diagram d={d} units={units} title="Bending" unit="kNm" areas={[{ values: f.hog.map((v) => -v), className: 'hog', name: 'over supports' }, { values: f.sag, className: 'sag', name: 'in the middle' }]}
        limits={[{ x: [0, L * 0.25], v: -d.strength.hogStart }, { x: [L * 0.75, L], v: -d.strength.hogEnd }, { x: [L * 0.1, L * 0.9], v: d.strength.sag }]} />
      <Diagram d={d} units={units} title="Shear" unit="kN" areas={[{ values: f.shear.map((v) => -v), className: 'sag', name: 'up to' }]} />
      <p className="note legend"><i className="hog" />Pulls at the top<i className="sag" />Pulls at the bottom<i className="limit" />What it takes</p>
    </Section>
  );
}

// ---------- bars ----------

function Lines({ items }: { items: [string, string][] }) {
  return <dl className="facts">{items.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>;
}

const bars = (b: { count: number; dia: number }): string => `${b.count} × ${b.dia} mm`;
const mm = (m: number): string => `${Math.round(m * 1000)} mm`;
const mesh = (m: { dia: number; spacing: number }): string => `${m.dia} mm every ${mm(m.spacing)}`;

function BeamBars({ d }: { d: BeamDesign }) {
  return (
    <>
      <div className="cuts"><BeamCut d={d} end /><BeamCut d={d} end={false} /></div>
      <Lines items={[
        ['Bottom', `${bars(d.bottom)}, all along`],
        ['Top', `${bars(d.top)}, all along`],
        ...(d.start ? [['First support', `${bars(d.start)} more at the top`] as [string, string]] : []),
        ...(d.end ? [['Second support', `${bars(d.end)} more at the top`] as [string, string]] : []),
        ...(d.side ? [['Sides', bars(d.side)] as [string, string]] : []),
        ['Ties', `${d.ties.dia} mm${d.ties.legs > 2 ? `, ${d.ties.legs} legs` : ''}, every ${mm(d.ties.ends)} within ${d.ties.zone.toFixed(2)} m of the supports, every ${mm(d.ties.middle)} between`],
      ]} />
    </>
  );
}

function ColumnBars({ d }: { d: ColumnDesign }) {
  return (
    <>
      <div className="cuts"><ColumnCut d={d} /></div>
      <Lines items={[
        ['Main bars', `${bars(d.bars)}, ${(d.steel * 100).toFixed(1)} % of the concrete`],
        [d.shape === 'round' ? 'Rings' : 'Ties', `${d.ties.dia} mm, every ${mm(d.ties.ends)} over ${d.ties.zone.toFixed(2)} m at the foot and head, every ${mm(d.ties.middle)} between`],
      ]} />
    </>
  );
}

function SlabBars({ d }: { d: SlabDesign }) {
  return d.type === 'cantilever'
    ? <Lines items={[['Top', `${mesh(d.top)}, reaching back into the house`], ['Across', mesh(d.bottom[1])]]} />
    : <Lines items={[['Bottom, short way', mesh(d.bottom[0])], ['Bottom, long way', mesh(d.bottom[1])], ['Top, over beams', mesh(d.top)]]} />;
}

function FootingBars({ d }: { d: FootingDesign }) {
  return <Lines items={[['Bottom, across', mesh(d.bottom[0])], ['Bottom, along', mesh(d.bottom[1])], ...(d.top ? [['Top, along', mesh(d.top)] as [string, string]] : [])]} />;
}

/** Bars chosen by hand in place of the calculated ones. */
function OwnBars({ d, e }: { d: BeamDesign | ColumnDesign; e: Beam | Column }) {
  const patch = usePatch(useMemo(() => [e.id], [e.id]), e.kind);
  const own = e.rebar;
  const start = d.kind === 'beam' ? { main: { ...d.bottom }, top: { ...d.top } } : { main: { count: d.bars.count, dia: d.bars.dia } };
  const line = (label: string, k: 'main' | 'top'): React.ReactNode => own?.[k] && (
    <Row label={label}>
      <div className="pair">
        <Num label={`${label}, number`} unit="int" post="×" min={2} max={24} value={own[k].count} onChange={(v) => patch('Change bars', (q) => { q.rebar![k]!.count = Math.round(v); }, `${k}n`)} />
        <Num label={`${label}, thickness`} unit="int" post="mm" min={8} max={40} value={own[k].dia} onChange={(v) => patch('Change bars', (q) => { q.rebar![k]!.dia = v; }, `${k}d`)} />
      </div>
    </Row>
  );
  return (
    <>
      <Toggle label="Choose the bars myself" value={Boolean(own?.main)} onChange={(on) => patch(on ? 'Choose bars' : 'Calculated bars', (q) => { if (on) q.rebar = start; else delete q.rebar; })} />
      {line(d.kind === 'beam' ? 'Bottom' : 'Main bars', 'main')}
      {d.kind === 'beam' && line('Top', 'top')}
    </>
  );
}

// ---------- the panel ----------

export function MemberPanel({ found, design: d, onClose, onLook }: { found: Found; design: AnyDesign; onClose: () => void; onLook: () => void }) {
  const units = useStore((s) => s.project.settings.units);
  const e = useStore((s) => s.project.entities[d.id]) as Column | Beam | Footing | undefined;
  const ids = useMemo(() => [d.id], [d.id]);
  const good = d.use <= 1.001;
  const byHand = e && !e.auto;
  const giveBack = (): void => {
    edit('Let the app size it', (p) => {
      const q = p.entities[d.id];
      if (q?.kind === 'column' || q?.kind === 'beam' || q?.kind === 'footing') {
        q.auto = true;
        delete q.rebar;
      }
    });
    void setOutNow();
  };
  return (
    <>
      <div className="head">
        <IconButton small icon={<ArrowLeft size={16} />} label="Back to the whole frame" keys="Esc" onClick={onClose} />
        <div style={{ flex: 1, minWidth: 0 }}><h2>{KINDS[d.kind]} {found.marks.of[d.id]}</h2><p>{whereText(d, found.project.levels)}</p></div>
        <span className={`pill ${good ? 'good' : 'bad'}`}>{good ? `Holds, ${percent(d.use)} used` : `Too weak, ${percent(d.use)}`}</span>
        <IconButton small icon={<Scan size={15} />} label="Look at it closely" onClick={onLook} />
      </div>
      <div className="scroll">
        <Section title="Checks" id="m-checks">
          <Checks list={d.checks} />
          {'tooSmall' in d && d.tooSmall && <p className="note warn">It is too small for the bars it needs. Make it larger.</p>}
        </Section>
        {d.kind === 'beam' && !d.section && <Section title="Bars" id="m-bars"><BeamBars d={d} />{e?.kind === 'beam' && <OwnBars d={d} e={e} />}</Section>}
        {d.kind === 'column' && !d.section && <Section title="Bars" id="m-bars"><ColumnBars d={d} />{e?.kind === 'column' && <OwnBars d={d} e={e} />}</Section>}
        {(d.kind === 'beam' || d.kind === 'column') && d.section && <Section title="Section" id="m-bars"><div className="cuts"><SteelCut w={d.width} h={d.depth} /></div><p className="note">Rolled section {d.section}.</p></Section>}
        {d.kind === 'slab' && <Section title="Bars" id="m-bars"><SlabBars d={d} /></Section>}
        {d.kind === 'footing' && <Section title="Bars" id="m-bars"><FootingBars d={d} /></Section>}
        {d.kind === 'beam' && <Forces d={d} units={units} />}
        <Section title="Facts" id="m-facts">
          {d.kind === 'beam' && <Lines items={[['Size', sizeText(d, units)], ['Between middles', formatLength(d.length, units)], ['Clear span', formatLength(d.clear, units)]]} />}
          {d.kind === 'column' && <Lines items={[['Carries every day', `${kNText(d.load.usual)}, about ${tonnes(d.load.usual)}`], ['At the worst moment', kNText(d.load.most)], ...(d.load.least < 0 ? [['Lifted by up to', kNText(-d.load.least)] as [string, string]] : []), ['Size', sizeText(d, units)], ['Length', formatLength(d.length, units)]]} />}
          {d.kind === 'slab' && <Lines items={[['Thickness', small(d.thickness, units)], ['Spans', d.type === 'cantilever' ? `sticks out ${formatLength(d.short, units)}` : `${formatLength(d.short, units)} by ${formatLength(d.long, units)}, carries ${d.type}`], ['Weighs', `${d.load.dead.toFixed(1)} kN/m²`], ['People and things', `${d.load.live.toFixed(1)} kN/m²`]]} />}
          {d.kind === 'footing' && <Lines items={[['Size', sizeText(d, units)], ['Thickness', small(d.depth, units)], ['Carries every day', `${kNText(d.load)}, about ${tonnes(d.load)}`], ['Presses on the soil', `${Math.round(d.pressure)} kN/m²`], ...(d.columns.length > 1 ? [['Under columns', d.columns.map((c) => found.marks.of[c]).join(', ')] as [string, string]] : [])]} />}
          {d.kind === 'slab' && !d.slabId && d.floor < found.project.levels.length && (
            <Row label="Whole floor" tip="Thickness of the slab of this floor"><Num label="Slab thickness" unit="mm" min={0.08} max={0.5} value={found.project.levels[d.floor]!.slab} onChange={(v) => edit('Change slab thickness', (p) => { p.levels[d.floor]!.slab = v; }, { key: `slab${d.floor}` })} /></Row>
          )}
        </Section>
        {e?.kind === 'column' && <ColumnPanel ids={ids} column={e} />}
        {e?.kind === 'beam' && <BeamPanel ids={ids} beam={e} />}
        {e?.kind === 'footing' && <FootingPanel ids={ids} footing={e} />}
        {e && (
          <div className="member-end">
            {byHand && <><p className="note">You have changed or drawn this part, so it stays as it is when the structure is set out again.</p><Button small icon={<WandSparkles size={14} />} onClick={giveBack}>Let the app size it</Button></>}
            <Button small kind="danger" icon={<Trash2 size={14} />} onClick={() => { removeSelected(); pick(null); }}>Delete</Button>
          </div>
        )}
      </div>
    </>
  );
}
