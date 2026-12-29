import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ImageUp, Search } from 'lucide-react';
import { GROUPS, VARIANTS } from '@/catalog/items/variants';
import { CATEGORY_LABELS, MATERIALS } from '@/catalog/materials';
import { OPENING_STYLES } from '@/catalog/openings';
import { INTERIOR_STYLES, interiorStyle } from '@/catalog/styles';
import { dist } from '@/geometry/vec';
import { APP_NAME, APP_VERSION } from '@/model/defaults';
import { boundsOf } from '@/model/edit';
import { newId } from '@/model/ids';
import type { PdfFile } from './pdf';
import type { Id, Room, Tier, Underlay, Vec2 } from '@/model/types';
import { formatLength } from '@/model/units';
import type { GpuInfo, RecoveryFile } from '../../electron/api';
import { desktop, isDesktop } from '@/store/desktop';
import { furnishRooms } from '@/store/actions';
import { message, restore, save } from '@/store/files';
import { type Theme, closeDialog, edit, getState, setPlan, setPrefs, setState, setTool, setView, toast, undo, useStore } from '@/store/store';
import { cardName } from '@/render/gpu/imitated';
import { liveIfAny } from '@/view3d/live';
import { COMMANDS, type Command } from './commands';
import { Guide } from './Guide';
import { Button, Dialog, Num, Row, Section, Seg, Select, Slider, Toggle } from './kit';
import { itemPicture, openingPicture, swatchStyle } from './pictures';
import { Mark } from './TitleBar';

function Unsaved({ next }: { next: () => void }) {
  const name = useStore((s) => s.project.name);
  const go = async (): Promise<void> => {
    if (await save()) {
      closeDialog();
      next();
    }
  };
  return (
    <Dialog title={`Save “${name}”?`} width={430} onClose={closeDialog} footer={
      <>
        <Button onClick={() => { const { project } = getState(); void desktop.forget(project.id); setState({ savedAs: project, dialog: null }); next(); }}>Don't save</Button>
        <span style={{ flex: 1 }} />
        <Button onClick={closeDialog}>Cancel</Button>
        <Button kind="primary" onClick={() => void go()}>Save</Button>
      </>
    }>
      <p>It has changes that are not in a file yet. Without saving, they are lost.</p>
    </Dialog>
  );
}

function Calibrate({ underlay, a, b }: { underlay: Id; a: Vec2; b: Vec2 }) {
  const units = useStore((s) => s.project.settings.units);
  const now = dist(a, b);
  const [length, setLength] = useState(Math.round(now * 100) / 100);
  const done = (): void => {
    edit('Set the scale of the picture', (p) => {
      const u = p.entities[underlay] as Underlay | undefined;
      if (!u) return;
      const k = length / now;
      // The first point stays where it was, everything else moves around it.
      u.position = { x: a.x + (u.position.x - a.x) * k, y: a.y + (u.position.y - a.y) * k };
      u.scale *= k;
      u.locked = true;
    });
    closeDialog();
    setState((s) => ({ fitRequest: s.fitRequest + 1 }));
    toast('The scale is set and the picture is locked. Now draw over it.', 'good');
  };
  return (
    <Dialog title="How long is this in reality?" width={380} onClose={closeDialog} footer={<><Button onClick={closeDialog}>Cancel</Button><Button kind="primary" onClick={done} disabled={!(length > 0.05)}>Set scale</Button></>}>
      <p className="note" style={{ marginBottom: 10 }}>Between the two points you clicked it is now {formatLength(now, units)}. Type the length that is written on the drawing.</p>
      <Row label="Real length"><Num value={length} min={0.01} max={500} onChange={setLength} label="Real length" /></Row>
    </Dialog>
  );
}

/** Most pixels along the longer edge of a picture that is traced. */
const TRACED = 3000;

/** Puts a drawing under the plan, to draw over. `scale` is the size of its pixels in metres, where that is known. */
function placePlan(c: HTMLCanvasElement, name: string, scale?: number): void {
  const { project, levelId } = getState();
  const own = boundsOf(project, Object.values(project.entities).filter((e) => e.levelId === levelId).map((e) => e.id));
  const id = newId('u');
  const at = own ? { x: (own.minX + own.maxX) / 2, y: (own.minY + own.maxY) / 2 } : { x: 7.5, y: 9 };
  edit('Add plan image', (p) => {
    // Until the scale is set, the picture is taken to show about 15 m across.
    p.entities[id] = { id, kind: 'underlay', levelId, name: name.replace(/\.\w+$/, ''), image: c.toDataURL('image/jpeg', 0.86), position: at, scale: scale ?? 15 / c.width, rotation: 0, opacity: 0.55, pixelWidth: c.width, pixelHeight: c.height };
  }, { select: [id] });
  setState((s) => ({ workspace: 'design', viewMode: s.viewMode === '3d' ? 'split' : s.viewMode, fitRequest: s.fitRequest + 1, dialog: null }));
  // Floors and grass in colour would hide the picture.
  setPlan({ look: 'ink' });
  setTool({ id: 'calibrate', underlay: id });
}

/** A scanned plan or a photo of a drawing. */
export async function addPlanImage(bytes: Uint8Array, name: string): Promise<void> {
  const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
  const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const k = Math.min(1, TRACED / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * k);
  c.height = Math.round(bitmap.height * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bitmap, 0, 0, c.width, c.height);
  placePlan(c, name);
}

/** One page of a PDF file as a small button. */
function PdfPage({ file, page, onPick }: { file: PdfFile; page: number; onPick: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let on = true;
    void file.draw(page, 260).then((c) => { if (on) setUrl(c.canvas.toDataURL('image/webp', 0.8)); });
    return () => { on = false; };
  }, [file, page]);
  return <button type="button" className="pdf-page" onClick={onPick} aria-label={`Page ${page}`}>{url ? <img src={url} alt="" /> : <span className="spin" />}<span>{page}</span></button>;
}

function PlanImage() {
  const [over, setOver] = useState(false);
  const [pdf, setPdf] = useState<{ file: PdfFile; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => pdf?.file.close(), [pdf]);
  const tried = async (f: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await f();
    } catch (err) {
      toast(`That plan could not be read. ${message(err)}`, 'bad');
    } finally {
      setBusy(false);
    }
  };
  // Architects print house plans at 1:100 more often than at any other scale, so that is the first guess.
  const page = async (file: PdfFile, n: number, name: string): Promise<void> => {
    const { canvas, metres } = await file.draw(n, TRACED);
    placePlan(canvas, name, metres * 100);
  };
  const take = (f: { name: string; bytes: Uint8Array } | null): void => {
    if (!f) return;
    void tried(async () => {
      if (!/\.pdf$/i.test(f.name)) return addPlanImage(f.bytes, f.name);
      const file = await (await import('./pdf')).openPdf(f.bytes);
      if (file.pages === 1) await page(file, 1, f.name).finally(() => file.close());
      else setPdf({ file, name: f.name });
    });
  };
  return (
    <Dialog title="Trace a plan" width={pdf ? 640 : 460} onClose={closeDialog}>
      {pdf ? (
        <>
          <p className="note" style={{ marginBottom: 12 }}>Which page shows the floor plan?</p>
          <div className="pdf-pages">{Array.from({ length: Math.min(60, pdf.file.pages) }, (_, i) => <PdfPage key={i} file={pdf.file} page={i + 1} onPick={() => void tried(() => page(pdf.file, i + 1, pdf.name))} />)}</div>
        </>
      ) : (
        <>
          <p className="note" style={{ marginBottom: 12 }}>Choose a PDF, a scan, a screenshot or a photo of a floor plan. Next you click two points whose distance you know, and the drawing takes on its true size. Then draw the walls over it.</p>
          <button type="button" className={`drop ${over ? 'on' : ''}`} disabled={busy} onClick={() => void desktop.openFile([{ label: 'Plans', ext: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }], 'Choose a plan').then(take)}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void f.arrayBuffer().then((b) => take({ name: f.name, bytes: new Uint8Array(b) })); }}>
            {busy ? <span className="spin" /> : <ImageUp size={26} strokeWidth={1.5} />}
            <b>{busy ? 'Reading the plan' : 'Choose a PDF or a picture'}</b>
            <span>or drop one here</span>
          </button>
        </>
      )}
    </Dialog>
  );
}

const CURRENCIES = [['INR', 'Indian rupee (₹)'], ['USD', 'US dollar ($)'], ['EUR', 'Euro (€)'], ['GBP', 'British pound (£)'], ['AED', 'UAE dirham'], ['AUD', 'Australian dollar'], ['CAD', 'Canadian dollar'], ['SGD', 'Singapore dollar']] as const;

function SettingsDialog() {
  const prefs = useStore((s) => s.prefs);
  const settings = useStore((s) => s.project.settings);
  const [gpu, setGpu] = useState<GpuInfo | null>(null);
  useEffect(() => void desktop.gpu().then(setGpu), []);
  const live = liveIfAny();
  const software = live?.software ?? gpu?.software;
  const name = gpu?.name || cardName(live?.gpuName ?? '');
  return (
    <Dialog title="Settings" width={520} onClose={closeDialog} footer={<Button kind="primary" onClick={closeDialog}>Done</Button>}>
      <div className="plain-sections">
        <Section title="App" id="set-app">
          <Row label="Appearance"><Seg wide value={prefs.theme} onChange={(theme: Theme) => setPrefs({ theme })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'As Windows' }]} /></Row>
          {isDesktop && <Row label="Save by itself"><Select label="Save by itself" value={String(prefs.autosaveMinutes)} onChange={(v) => setPrefs({ autosaveMinutes: Number(v) })} options={[['0', 'Never'], ['1', 'Every minute'], ['2', 'Every 2 minutes'], ['5', 'Every 5 minutes'], ['10', 'Every 10 minutes']]} /></Row>}
          <p className="note">Unsaved work is also kept in the background, so a power cut does not lose it.</p>
        </Section>
        <Section title="This design" id="set-design">
          <Row label="Units"><Seg wide value={settings.units} onChange={(v) => edit('Change units', (p) => { p.settings.units = v; })} options={[{ value: 'metric', label: 'Metres' }, { value: 'imperial', label: 'Feet and inches' }]} /></Row>
          <Row label="Currency"><Select label="Currency" value={settings.currency} onChange={(v) => edit('Change currency', (p) => { p.settings.currency = v; })} options={CURRENCIES} /></Row>
          <Row label="Building code"><Select label="Building code" value={settings.codes} onChange={(v) => edit('Change building code', (p) => { p.settings.codes = v; })} options={[['IS', 'Indian Standards (IS 456, 875, 1893)'], ['ACI', 'American (ACI 318, ASCE 7)'], ['EC', 'European (Eurocodes)']]} /></Row>
          <Row label="Snap to steps of"><Num unit="length" value={settings.grid} min={0.005} max={1} step={0.005} label="Snap step" onChange={(v) => edit('Change snap step', (p) => { p.settings.grid = v; })} /></Row>
        </Section>
        <Section title="3D view" id="set-view">
          <Row label="Detail"><Seg wide value={prefs.view.quality} onChange={(quality) => setView({ quality })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'balanced', label: 'Balanced' }, { value: 'high', label: 'High' }]} /></Row>
          <Toggle label="Photo quality when the view rests" value={prefs.view.refine} onChange={(refine) => setView({ refine })} />
          <Toggle label="Shadows" value={prefs.view.shadows} onChange={(shadows) => setView({ shadows })} />
          <p className="note">{software === undefined ? 'The graphics card shows here once the 3D view has been opened.' : software ? 'No usable graphics card was found. The processor draws everything instead: the pictures are the same, they only take longer.' : `Drawing with ${name.replace(/^ANGLE \([^,]*, (.+?)(?: \(0x.*)?(?: Direct3D.*)?\)?$/, '$1')}.`}</p>
        </Section>
        <Section title="Plan" id="set-plan">
          <Toggle label="Snapping" value={prefs.plan.snap} onChange={(snap) => setPlan({ snap })} />
          <Toggle label="Grid" value={prefs.plan.grid} onChange={(grid) => setPlan({ grid })} />
          <Row label="Brightness of 3D"><Slider label="Brightness" min={-2} max={2} step={0.1} value={settings.exposure} show={(v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1))} onChange={(v) => edit('Change brightness', (p) => { p.settings.exposure = v; }, { key: 'exposure' })} /></Row>
        </Section>
      </div>
    </Dialog>
  );
}

const MOUSE: [string, string][] = [
  ['Click', 'Select. Click a selected wall again for its room'], ['Shift + click', 'Add to the selection'], ['Drag', 'Move what is selected, or draw a box around several'], ['Alt while dragging', 'Move freely, without snapping'], ['Right-drag or Space + drag', 'Slide the view'],
  ['Scroll', 'Zoom to the cursor'], ['Double-click in 3D', 'Fly to a thing, or walk there'], ['Right-click', 'Menu for what is under the cursor'],
];

function Shortcuts() {
  const groups = ['Draw', 'Edit', 'View', 'File', 'Go to', 'Help'] as const;
  const line = (k: string, v: string) => <div key={v} className="key-line"><span>{v}</span><kbd>{k}</kbd></div>;
  return (
    <Dialog title="Keyboard and mouse" width={860} onClose={closeDialog}>
      <div className="key-cols">
        <section><h3>Mouse</h3>{MOUSE.map(([k, v]) => line(k, v))}</section>
        <section><h3>Walking through</h3>{line('W A S D', 'Walk')}{line('Shift', 'Walk faster')}{line('Drag', 'Look around')}{line('Scroll', 'Wider or closer')}</section>
        {groups.map((g) => <section key={g}><h3>{g}</h3>{COMMANDS.filter((c) => c.group === g && c.keys).map((c) => line(c.keys!, c.label))}</section>)}
      </div>
    </Dialog>
  );
}

function About() {
  const [licences, setLicences] = useState<string | null>(null);
  if (licences !== null) return (
    <Dialog title="Open source parts" width={760} onClose={closeDialog} footer={<Button onClick={() => setLicences(null)}>Back</Button>}>
      <pre className="licences">{licences}</pre>
    </Dialog>
  );
  return (
    <Dialog title={`About ${APP_NAME}`} width={440} onClose={closeDialog} footer={<Button kind="primary" onClick={closeDialog}>Close</Button>}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 14 }}>
        <Mark size={40} />
        <div><b style={{ fontSize: 15 }}>{APP_NAME}</b><p className="note">Version {APP_VERSION}, by Alok Pandey</p></div>
      </div>
      <p className="note">Everything runs on this computer. Designs are kept in the files you save and are never sent anywhere.</p>
      <p className="note" style={{ marginTop: 8 }}>Structural sizes, costs and code checks are estimates for early design. A licensed engineer has to confirm them before building.</p>
      <p className="note" style={{ marginTop: 8 }}>Free software under the GNU General Public License 3, without any warranty. Source code: github.com/its-ap0503/house-design-studio</p>
      <p className="note" style={{ marginTop: 8 }}>Built with open source software, including Electron, React, three.js, Intel Open Image Denoise and IBM Plex. <button type="button" className="link" onClick={() => void fetch('licences.txt').then((r) => r.text()).then(setLicences)}>Read their licences</button></p>
    </Dialog>
  );
}

function Recover({ files }: { files: RecoveryFile[] }) {
  const [left, setLeft] = useState(files);
  const drop = (id: string): void => {
    void desktop.forget(id);
    const rest = left.filter((f) => f.id !== id);
    setLeft(rest);
    if (!rest.length) closeDialog();
  };
  return (
    <Dialog title="Unsaved work was kept" width={520} onClose={closeDialog} footer={<Button onClick={closeDialog}>Decide later</Button>}>
      <p className="note" style={{ marginBottom: 10 }}>The app closed before these were saved.</p>
      {left.map((f) => (
        <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--line)' }}>
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontWeight: 600 }}>{f.name}</b><p className="note">{new Date(f.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
          <Button small onClick={() => drop(f.id)}>Discard</Button>
          <Button small kind="primary" onClick={() => void restore(f.id)}>Open</Button>
        </div>
      ))}
    </Dialog>
  );
}

interface Found {
  key: string;
  label: string;
  sub: string;
  keys?: string;
  pic?: string;
  style?: React.CSSProperties;
  run: () => void;
}

/** One box that finds everything: commands, pieces, doors, finishes and rooms. */
function Finder() {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const query = useDeferredValue(text.trim().toLowerCase());
  const list = useRef<HTMLDivElement>(null);
  const found = useMemo(() => {
    const words = query.split(/\s+/).filter(Boolean);
    const start = getState().workspace === 'start';
    const hit = (s: string): boolean => words.every((w) => s.includes(w));
    const cmd = (c: Command): Found => ({ key: `c-${c.id}`, label: c.label, sub: c.group, keys: c.keys, run: c.run });
    const cmds = COMMANDS.filter((c) => c.id !== 'search' && (!start || c.group === 'File' || c.group === 'Help'));
    if (!words.length) return cmds.slice(0, 14).map(cmd);
    const out: Found[] = cmds.filter((c) => hit(`${c.label} ${c.group} ${c.words ?? ''}`.toLowerCase())).map(cmd);
    if (start) return out;
    const { project } = getState();
    for (const r of Object.values(project.entities)) if (r.kind === 'room' && hit(`${r.name} ${r.roomType} room`.toLowerCase())) out.push({ key: r.id, label: r.name, sub: 'Room', run: () => setState({ selection: [r.id], levelId: r.levelId }) });
    for (const o of OPENING_STYLES) if (hit(`${o.name} ${o.group} ${o.type}`.toLowerCase())) out.push({ key: `o-${o.id}`, label: o.name, sub: o.group, pic: openingPicture(o.id), run: () => setTool({ id: 'opening', style: o.id }) });
    for (const v of VARIANTS) if (hit(v.search)) out.push({ key: v.key, label: v.style ? `${v.name}, ${v.style.toLowerCase()}` : v.name, sub: v.group, pic: itemPicture(v.key), run: () => setTool({ id: 'item', type: v.type, ...(v.options ? { options: v.options } : {}) }) });
    for (const m of MATERIALS) if (hit(`${m.name} ${m.category} finish`.toLowerCase())) out.push({ key: `m-${m.id}`, label: m.name, sub: CATEGORY_LABELS[m.category], style: swatchStyle(m.id), run: () => { setTool({ id: 'paint', material: m.id }); setState({ leftPanel: 'materials' }); } });
    return out.slice(0, 60);
  }, [query]);
  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a clean-up function.
    void list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at]);
  const go = (f: Found | undefined): void => {
    if (!f) return;
    closeDialog();
    f.run();
  };
  return (
    <div className="veil finder-veil" onPointerDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <div className="dialog finder" role="dialog" aria-modal aria-label="Find a command or a piece">
        <div className="find-box">
          <Search size={18} />
          <input autoFocus aria-label="Search" placeholder={`Search commands, ${VARIANTS.length} pieces, finishes and rooms`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') closeDialog();
            else if (e.key === 'Enter') go(found[at]);
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % Math.max(1, found.length)); }
          }} />
        </div>
        <div className="find-list" ref={list} role="listbox">
          {found.map((f, i) => (
            <button key={f.key} type="button" role="option" aria-selected={i === at} className={i === at ? 'on' : ''} onPointerMove={() => i !== at && setAt(i)} onClick={() => go(f)}>
              {f.pic ? <img src={f.pic} alt="" /> : f.style ? <i style={f.style} /> : <i className="none" />}
              <span>{f.label}</span>
              <em>{f.sub}</em>
              {f.keys && <kbd>{f.keys}</kbd>}
            </button>
          ))}
          {!found.length && <p className="empty">Nothing found for “{text}”. {GROUPS.length ? 'Try a shorter word.' : ''}</p>}
        </div>
      </div>
    </div>
  );
}

const TIERS: { value: Tier; label: string }[] = [{ value: 'modest', label: 'Modest' }, { value: 'medium', label: 'Medium' }, { value: 'luxury', label: 'High-end' }];
/** What was chosen last, so that the next room is furnished to match. */
let furnishing: { style?: string; tier?: Tier; keep: boolean; surfaces: boolean } = { keep: false, surfaces: true };

/** Lays out furniture for one room, a floor or the whole house. */
function Furnish({ rooms }: { rooms?: Id[] }) {
  const project = useStore((s) => s.project);
  const levelId = useStore((s) => s.levelId);
  const all = Object.values(project.entities).filter((e): e is Room => e.kind === 'room');
  const [where, setWhere] = useState<'room' | 'floor' | 'house'>(rooms ? 'room' : 'floor');
  const [style, setStyle] = useState(furnishing.style ?? project.design.interiorStyle ?? 'warm-minimal');
  const [tier, setTier] = useState<Tier>(furnishing.tier ?? project.design.tier ?? 'medium');
  const [keep, setKeep] = useState(furnishing.keep);
  const [surfaces, setSurfaces] = useState(furnishing.surfaces);
  const ids = where === 'room' ? (rooms ?? []) : all.filter((r) => where === 'house' || r.levelId === levelId).map((r) => r.id);
  const s = interiorStyle(style) ?? INTERIOR_STYLES[0]!;
  const go = (): void => {
    furnishing = { style, tier, keep, surfaces };
    closeDialog();
    setState({ busy: ids.length > 1 ? 'Furnishing the rooms' : null });
    const run = (seed: number): void => {
      const n = furnishRooms(ids, { style: s, tier, keep, surfaces, seed: String(seed) });
      setState({ busy: null });
      if (!n) return toast('There is nothing to put in here. Check what kind of room it is set to.');
      toast(n === 1 ? 'The room is furnished.' : `${n} rooms are furnished.`, 'good', { label: 'Try another layout', run: () => { undo(); run(seed + 1); } });
    };
    setTimeout(() => run(Math.floor(Math.random() * 1e6)), 40);
  };
  const name = rooms?.length === 1 ? (project.entities[rooms[0]!] as Room | undefined)?.name : undefined;
  return (
    <Dialog title={name ? `Furnish ${name}` : 'Furnish rooms'} width={440} onClose={closeDialog} footer={<><Button onClick={closeDialog}>Cancel</Button><Button kind="primary" disabled={!ids.length} onClick={go}>Furnish{ids.length > 1 ? ` ${ids.length} rooms` : ''}</Button></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {!name && <Row label="Where"><Seg wide value={where} onChange={setWhere} options={[...(rooms ? [{ value: 'room' as const, label: 'These rooms' }] : []), { value: 'floor', label: 'This floor' }, { value: 'house', label: 'Whole house' }]} /></Row>}
        <Row label="Style"><Select label="Style" value={style} onChange={setStyle} options={INTERIOR_STYLES.map((x) => [x.id, x.name] as [string, string])} /></Row>
        <p className="note" style={{ paddingLeft: 112 }}>{s.about}</p>
        <Row label="Level"><Seg wide value={tier} onChange={setTier} options={TIERS} /></Row>
        <Toggle label="Keep the furniture that is there" value={keep} onChange={setKeep} />
        <Toggle label="Finish floors, walls and ceilings in this style" value={surfaces} onChange={setSurfaces} />
        {!ids.length && <p className="note warn">There are no rooms here yet. Draw some walls first.</p>}
      </div>
    </Dialog>
  );
}

export function Dialogs() {
  const d = useStore((s) => s.dialog);
  if (!d) return null;
  switch (d.id) {
    case 'unsaved': return <Unsaved next={d.data as () => void} />;
    case 'calibrate': return <Calibrate {...(d.data as { underlay: Id; a: Vec2; b: Vec2 })} />;
    case 'plan-image': return <PlanImage />;
    case 'settings': return <SettingsDialog />;
    case 'shortcuts': return <Shortcuts />;
    case 'guide': return <Guide />;
    case 'about': return <About />;
    case 'recover': return <Recover files={d.data as RecoveryFile[]} />;
    case 'search': return <Finder />;
    case 'furnish': return <Furnish {...(d.data as { rooms?: Id[] })} />;
    default: return null;
  }
}
