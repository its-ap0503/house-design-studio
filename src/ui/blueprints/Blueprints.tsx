import { ChevronLeft, ChevronRight, Ellipsis, FileDown, Maximize, Minus, Pencil, Plus, Printer, WandSparkles } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PressFile } from '@/drawings/press.worker';
import { PAPER, scaleText, scalesOf } from '@/drawings/paper';
import type { Sheet, SheetGroup, SheetInfo } from '@/drawings/sheets';
import type { SheetSettings } from '@/model/types';
import { desktop, isDesktop } from '@/store/desktop';
import { edit, getState, setState, toast, useStore } from '@/store/store';
import { plural } from '../fields';
import { Button, IconButton, Row, Section, Seg, Select, Text, Toggle, useMenu } from '../kit';
import { setOutPointsNow, usePoints } from '../points';
import { setOutNow } from '../structure/engine';
import { leaveTable, print, setTable, show, stopJob, usePress } from './press';
import { SheetView, paintSheet, sheetPng } from './view';

const change = (label: string, f: (s: SheetSettings) => void, key?: string): void => edit(label, (p) => f(p.sheets), { key });

/** Small picture of a sheet for the list. */
const Thumb = memo(function Thumb({ sheet }: { sheet: Sheet | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !sheet) return;
    // Drawn at twice the size and shown smaller, which keeps thin lines thin.
    const zoom = 176 / sheet.w;
    c.width = 176;
    c.height = Math.round(sheet.h * zoom);
    paintSheet(c.getContext('2d')!, sheet, getState().project, 0, c.height, zoom, { w: c.width, h: c.height, ratio: 1 });
  }, [sheet]);
  return <canvas ref={ref} width={176} height={124} aria-hidden />;
});

function List() {
  const list = usePress((s) => s.list);
  const sheets = usePress((s) => s.sheets);
  const now = usePress((s) => s.now);
  const excluded = useStore((s) => s.project.sheets.excluded);
  const width = useStore((s) => s.prefs.leftWidth);
  const box = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const g = new Map<SheetGroup, SheetInfo[]>();
    for (const s of list) g.set(s.group, [...(g.get(s.group) ?? []), s]);
    return [...g];
  }, [list]);
  useEffect(() => {
    box.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [now]);
  const points = usePoints();
  const kept = list.filter((s) => !excluded.includes(s.id)).length;
  return (
    <aside className="side left" style={{ width }} aria-label="Sheets">
      <div className="head"><div><h2>Drawing set</h2><p>{list.length ? (kept === list.length ? plural(list.length, 'sheet') : `${kept} of ${plural(list.length, 'sheet')} go into the set`) : 'Getting the drawings ready'}</p></div></div>
      <div className="scroll set-list" ref={box}>
        {groups.map(([name, items]) => (
          <section key={name}>
            <h3>{name}</h3>
            {items.map((s) => {
              const out = excluded.includes(s.id);
              return (
                <div key={s.id} className={`set-row ${out ? 'out' : ''}`} aria-current={s.id === now}>
                  <button type="button" onClick={() => show(s.id)}><Thumb sheet={sheets[s.id]?.sheet} /><span><b>{s.number}</b>{s.title}</span></button>
                  <input type="checkbox" checked={!out} aria-label={`${s.title} goes into the set`} data-tip={out ? 'Not in the set' : 'In the set'}
                    onChange={() => change(out ? 'Add sheet' : 'Leave out sheet', (q) => { q.excluded = out ? q.excluded.filter((id) => id !== s.id) : [...q.excluded, s.id]; })} />
                </div>
              );
            })}
          </section>
        ))}
        {list.length > 0 && !groups.some(([name]) => name === 'Structure') && (
          <section className="set-more">
            <h3>Structure</h3>
            <p>Beam and column plans, schedules and the list of steel bars come with a frame. The app can work one out for you.</p>
            <Button wide icon={<WandSparkles size={15} />} onClick={() => void setOutNow()}>Set out the structure</Button>
          </section>
        )}
        {list.length > 0 && (!points.there || points.stale) && (
          <section className="set-more">
            <h3>Wiring and water</h3>
            <p>{points.there ? 'Rooms or furniture have changed since the sockets and taps were set out.' : 'Plans for the electrician and the plumber, with circuits, breakers and pipes. The app can set out every point for you.'}</p>
            <Button wide icon={<WandSparkles size={15} />} onClick={setOutPointsNow}>{points.there ? 'Set out again' : 'Set out wiring and water'}</Button>
          </section>
        )}
      </div>
    </aside>
  );
}

function Table() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SheetView | null>(null);
  const [zoom, setZoom] = useState(100);
  const { list, now, round, error } = usePress();
  const entry = usePress((s) => s.sheets[s.now]);
  const i = list.findIndex((s) => s.id === now);
  useEffect(() => {
    const v = new SheetView(host.current!);
    v.onZoom = (p) => setZoom(Math.round(p));
    view.current = v;
    return () => v.dispose();
  }, []);
  useEffect(() => {
    if (entry) view.current?.show(entry.sheet, getState().project);
  }, [entry]);
  const go = (by: number): void => {
    const s = list[i + by];
    if (s) show(s.id);
  };
  const keys = useRef(go);
  keys.current = go;
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.altKey || getState().dialog || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const step = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 }[e.key];
      if (step) keys.current(step);
      else if (e.key === 'f' || e.key === 'F') view.current?.fit();
      else if (e.key === '+' || e.key === '=') view.current?.zoomBy(1.3);
      else if (e.key === '-') view.current?.zoomBy(1 / 1.3);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);
  return (
    <main className="stage" style={{ overflow: 'hidden' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {error ? <div className="badge" role="alert" style={{ left: '50%', top: 12, transform: 'translateX(-50%)', color: 'var(--bad)' }}>This sheet could not be drawn: {error}</div>
        : (!entry || entry.round !== round) && <div className="badge" role="status" style={{ left: '50%', top: 12, transform: 'translateX(-50%)', display: 'flex', gap: 8, alignItems: 'center' }}><span className="spin" style={{ width: 13, height: 13 }} />{entry ? 'Updating' : 'Drawing'}</div>}
      <div className="float" style={{ left: 12, bottom: 12 }}>
        <IconButton small icon={<Minus size={15} />} label="Zoom out" keys="-" onClick={() => view.current?.zoomBy(1 / 1.3)} />
        <button type="button" className="btn small" style={{ border: 0, background: 'none', minWidth: 54, padding: 0 }} data-tip="Show at the size of the paper" onClick={() => view.current?.real()}>{zoom} %</button>
        <IconButton small icon={<Plus size={15} />} label="Zoom in" keys="+" onClick={() => view.current?.zoomBy(1.3)} />
        <IconButton small icon={<Maximize size={14} />} label="Show the whole sheet" keys="F" onClick={() => view.current?.fit()} />
      </div>
      <div className="float" style={{ left: '50%', bottom: 12, transform: 'translateX(-50%)' }}>
        <IconButton small icon={<ChevronLeft size={16} />} label="Sheet before" keys="Page up" disabled={i <= 0} onClick={() => go(-1)} />
        <span style={{ padding: '0 6px', color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>{i >= 0 ? `${i + 1} of ${list.length}` : ' '}</span>
        <IconButton small icon={<ChevronRight size={16} />} label="Next sheet" keys="Page down" disabled={i < 0 || i >= list.length - 1} onClick={() => go(1)} />
      </div>
    </main>
  );
}

const KINDS: Record<PressFile, string> = { pdf: 'PDF drawing set', dxf: 'CAD drawing', svg: 'SVG picture' };

/** Makes files and asks where to put them. */
async function save(kind: PressFile, ids: string[]): Promise<void> {
  if (!ids.length) return toast('Tick at least one sheet in the list first', 'bad');
  try {
    const files = await print(kind, ids);
    const path = files.length === 1 ? await desktop.saveAs(files[0]!.name, [{ label: KINDS[kind], ext: [kind] }], files[0]!.bytes) : await desktop.saveFolder(files);
    if (path) saved(files.length === 1 ? 'Saved the drawing' : `Saved ${plural(files.length, 'drawing')}`, path);
  } catch (e) {
    toast(`The drawings could not be saved. ${e instanceof Error ? e.message : ''}`, 'bad');
  }
}

const saved = (text: string, path: string): void => toast(text, 'good', isDesktop ? { label: 'Show in folder', run: () => void desktop.reveal(path) } : undefined);

async function picture(sheet: Sheet): Promise<void> {
  try {
    const bytes = await sheetPng(sheet, getState().project, 200);
    const path = await desktop.saveAs(`${sheet.number} ${sheet.title}.png`, [{ label: 'PNG picture', ext: ['png'] }], bytes);
    if (path) saved('Saved the picture', path);
  } catch (e) {
    toast(`The picture could not be saved. ${e instanceof Error ? e.message : ''}`, 'bad');
  }
}

/** Opens the set in the program for PDF files, from which it prints at its real size. */
async function toPrinter(ids: string[]): Promise<void> {
  if (!ids.length) return toast('Tick at least one sheet in the list first', 'bad');
  try {
    const [f] = await print('pdf', ids);
    if (f) await desktop.openCopy(f.name, f.bytes);
  } catch (e) {
    toast(`The drawings could not be opened for printing. ${e instanceof Error ? e.message : ''}`, 'bad');
  }
}

const SIZES = [{ group: 'Metric', items: (['A4', 'A3', 'A2', 'A1', 'A0'] as const).map((k) => [k, `${k}, ${PAPER[k].w} × ${PAPER[k].h} mm`] as const) }, { group: 'Inches', items: (['ARCH-B', 'ARCH-C', 'ARCH-D'] as const).map((k) => [k, PAPER[k].label] as const) }];

function Options() {
  const project = useStore((s) => s.project);
  const width = useStore((s) => s.prefs.rightWidth);
  const { list, now, job } = usePress();
  const sheet = usePress((s) => s.sheets[s.now]?.sheet);
  const [menu, open] = useMenu();
  const { sheets: set, meta } = project;
  const info = list.find((s) => s.id === now);
  const kept = list.filter((s) => !set.excluded.includes(s.id)).map((s) => s.id);
  const level = /^(?:plan|furniture|ceiling)-(.+)$/.exec(now)?.[1];
  const fixed = set.scales?.[now];
  const detail = (k: 'client' | 'designer' | 'address' | 'number', label: string) => <Row label={label}><Text label={label} value={meta[k]} onChange={(v) => edit('Change details', (p) => { p.meta[k] = v; })} /></Row>;
  return (
    <aside className="side right" style={{ width }} aria-label="Drawing options">
      <div className="head"><div style={{ minWidth: 0 }}><h2>{info?.title ?? 'Blueprints'}</h2><p>{info ? [info.number, sheet?.scale, info.group].filter(Boolean).join(', ') : ' '}</p></div></div>
      <div className="scroll">
        <Section title="All sheets" id="b-all">
          <Row label="Look" stack><Seg wide value={set.style} options={[{ value: 'ink', label: 'Drawing' }, { value: 'colour', label: 'Colour' }, { value: 'blueprint', label: 'Blueprint' }]} onChange={(v) => change('Change look of the drawings', (s) => { s.style = v; })} /></Row>
          <Row label="Paper"><Select label="Paper" value={set.size} options={SIZES} onChange={(v) => change('Change paper', (s) => { s.size = v; })} /></Row>
          <Toggle label="Furniture in sections and room views" value={set.furniture ?? true} onChange={(v) => change('Furniture on drawings', (s) => { s.furniture = v; })} />
          <Toggle label="Trees and shrubs in front of the house" value={set.plants ?? set.style === 'colour'} onChange={(v) => change('Plants on drawings', (s) => { s.plants = v; })} />
          {set.style !== 'colour' && <Toggle label="Fill cut walls instead of hatching them" value={set.solid ?? false} onChange={(v) => change('Change cut walls', (s) => { s.solid = v; })} />}
        </Section>
        {info && (sheet?.scale || level) && (
          <Section title="This sheet" id="b-one">
            {sheet?.scale && now !== 'openings' && (
              <Row label="Scale"><Select label="Scale" value={String(fixed ?? '')} options={[['', `Best fit, ${fixed ? 'chosen for you' : sheet.scale}`], ...scalesOf(project).map((n) => [String(n), scaleText(n, project)] as const)]}
                onChange={(v) => change('Change scale', (s) => { const { [now]: _old, ...rest } = s.scales ?? {}; s.scales = v ? { ...rest, [now]: Number(v) } : rest; })} /></Row>
            )}
            {level && <Button small icon={<Pencil size={13} />} onClick={() => setState({ workspace: 'design', levelId: level, selection: [], tool: { id: 'select' } })}>Change this floor</Button>}
          </Section>
        )}
        <Section title="Title block" id="b-title">
          <Row label="Project"><Text label="Project" value={project.name} onChange={(v) => { if (v.trim()) edit('Rename the design', (p) => { p.name = v.trim(); }); }} /></Row>
          {detail('client', 'Client')}
          {detail('address', 'Address')}
          {detail('designer', 'Drawn by')}
          {detail('number', 'Project no.')}
          <Row label="Revision"><Text label="Revision" value={set.revision} placeholder="R0" onChange={(v) => change('Change revision', (s) => { s.revision = v; })} /></Row>
        </Section>
        <Section title="Your notes" id="b-notes" start={Boolean(set.notes)}>
          <textarea className="box" key={set.notes ?? ''} aria-label="Notes on every sheet" defaultValue={set.notes ?? ''} placeholder="Printed on every sheet, one note a line" onKeyDown={(e) => e.stopPropagation()}
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (set.notes ?? '')) change('Change notes', (s) => { s.notes = v; }); }} />
        </Section>
      </div>
      <footer className="press">
        {job ? (
          <>
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={job.of} aria-valuenow={job.done}><i style={{ width: `${(job.done / Math.max(1, job.of)) * 100}%` }} /></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="note" style={{ flex: 1 }}>{job.title ? `Sheet ${job.done + 1} of ${job.of}: ${job.title}` : 'Starting'}</span><Button small onClick={stopJob}>Stop</Button></div>
          </>
        ) : (
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn primary" style={{ flex: 1 }} disabled={!list.length} onClick={() => void save('pdf', kept)}><FileDown size={15} />Save as PDF</button>
            <Button icon={<Printer size={15} />} disabled={!list.length} title="Opens the set in your PDF program, ready to print at its real size" onClick={() => void toPrinter(kept)}>Print</Button>
            <IconButton icon={<Ellipsis size={17} />} label="More ways to save" disabled={!list.length} onClick={(e) => open(e, [
              { heading: 'This sheet' }, { label: 'PDF', run: () => void save('pdf', [now]) }, { label: 'CAD drawing (DXF)', run: () => void save('dxf', [now]) }, { label: 'Picture (PNG)', disabled: !sheet, run: () => void picture(sheet!) }, { label: 'Picture that stays sharp (SVG)', run: () => void save('svg', [now]) },
              { heading: `The set, ${plural(kept.length, 'sheet')}` }, { label: 'CAD drawings (DXF)', run: () => void save('dxf', kept) }, { label: 'Pictures that stay sharp (SVG)', run: () => void save('svg', kept) },
            ])} />
          </div>
        )}
      </footer>
      {menu}
    </aside>
  );
}

/** The set of drawings: list on the left, the sheet in the middle, options and files on the right. */
export function Blueprints() {
  const project = useStore((s) => s.project);
  const empty = useStore((s) => !Object.values(s.project.entities).some((e) => e.kind === 'wall'));
  useEffect(() => {
    if (!empty) setTable(project);
  }, [project, empty]);
  useEffect(() => leaveTable, []);
  if (empty) return <div className="empty" style={{ margin: 'auto' }}><p style={{ marginBottom: 12 }}>Draw some walls first. Plans, elevations, sections and schedules then make themselves.</p><Button onClick={() => setState({ workspace: 'design' })}>Go to Design</Button></div>;
  return (
    <div className="cols">
      <List />
      <Table />
      <Options />
    </div>
  );
}

