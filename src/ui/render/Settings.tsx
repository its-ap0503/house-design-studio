import { type ReactNode, useEffect, useState } from 'react';
import { ChevronDown, Clapperboard, Copy, Download, Focus, RefreshCw, Trash2 } from 'lucide-react';
import { dayToDate, formatHour, formatLength } from '@/model/units';
import type { FilmScene } from '@/model/types';
import { fovOf, lensOf } from '@/render/lens';
import { DEFAULT_GRADE, type Grade, type Look } from '@/render/tonemap';
import { edit, setRender, useStore } from '@/store/store';
import { SelectRow } from '../fields';
import { Button, IconButton, Num, Row, Section, Seg, Slider, Text, Toggle, useMenu } from '../kit';
import { SKIES } from '../panels/HousePanel';
import { navigator3d } from '../panes';
import { type Card, type Picture, again, cardInfo, changeFraming, choose, copyPicture, currentFraming, guess, make, regrade, remove, rename, savePicture, timeText, useRender } from './engine';
import { FilmFooter, FilmSection, MovementSection } from './FilmSettings';
import { editFilm, openScene } from './films';
import { clock } from './Timeline';
import { HOURS, type Hour, isFloor, lightAt, viewsOf } from './views';

const signed = (v: number, d = 1): string => (v > 0 ? `+${v.toFixed(d)}` : v.toFixed(d).replace('-', '−'));
const percent = (v: number): string => `${Math.round(v * 100)} %`;

const LOOK_NAMES: [Look | 'auto', string][] = [['auto', 'Automatic'], ['natural', 'Natural'], ['punchy', 'Vivid'], ['soft', 'Soft'], ['mono', 'Black and white']];

/** How a picture is developed. The same for one that is finished and for those still to come. */
function LookRows({ grade, onChange }: { grade: Grade; onChange: (g: Grade) => void }) {
  const put = (f: Partial<Grade>): void => onChange({ ...grade, ...f });
  return (
    <>
      <SelectRow label="Look" value={grade.look} options={LOOK_NAMES} onChange={(look) => put({ look })} />
      <Row label="Brightness"><Slider label="Brightness" min={-3} max={3} step={0.1} value={grade.brightness} show={signed} onChange={(brightness) => put({ brightness })} /></Row>
      <Row label="Contrast"><Slider label="Contrast" min={0.6} max={1.6} step={0.02} value={grade.contrast} show={percent} onChange={(contrast) => put({ contrast })} /></Row>
      <Row label="Colour"><Slider label="Colour" min={0} max={2} step={0.02} value={grade.colour} show={percent} onChange={(colour) => put({ colour })} /></Row>
      <Row label="Warmth"><Slider label="Warmth" min={-1} max={1} step={0.05} value={grade.warmth} show={(v) => signed(v * 100, 0)} onChange={(warmth) => put({ warmth })} /></Row>
      <Row label="Glow" tip="Soft halo around lamps and sunlit windows"><Slider label="Glow" min={0} max={1} step={0.05} value={grade.glow} show={percent} onChange={(glow) => put({ glow })} /></Row>
      <Row label="Dark corners"><Slider label="Dark corners" min={0} max={1} step={0.05} value={grade.corners} show={percent} onChange={(corners) => put({ corners })} /></Row>
    </>
  );
}

const plain = (g: Grade): boolean => Object.entries(DEFAULT_GRADE).every(([k, v]) => g[k as keyof Grade] === v);

const SHAPES: { value: string; k: number; tip: string }[] = [
  { value: '16:9', k: 16 / 9, tip: 'Screens and slides' }, { value: '3:2', k: 3 / 2, tip: 'Photo prints' }, { value: '4:3', k: 4 / 3, tip: 'Tablets and boards' },
  { value: '1:1', k: 1, tip: 'Square' }, { value: '4:5', k: 4 / 5, tip: 'Instagram' }, { value: '9:16', k: 9 / 16, tip: 'Phones, upright' },
];
const SIZES: [string, string][] = [['1280', 'Small, 1280'], ['1920', 'Full HD, 1920'], ['2560', 'Large, 2560'], ['3840', '4K, 3840'], ['5120', '5K, 5120'], ['7680', '8K, 7680']];
const ROUNDS: [string, string][] = [['4096', '4096 × 2048'], ['6144', '6144 × 3072'], ['8192', '8192 × 4096']];
const QUALITIES: { value: number; label: string; tip: string }[] = [
  { value: 32, label: 'Draft', tip: 'To judge the view and the light' }, { value: 128, label: 'Good', tip: 'Right for most pictures' }, { value: 400, label: 'Fine', tip: 'Dark rooms and glass' }, { value: 1500, label: 'Best', tip: 'Prints, when time does not matter' },
];
const even = (n: number): number => Math.max(64, Math.round(n / 2) * 2);

function SizeSection({ round }: { round: boolean }) {
  const r = useStore((s) => s.prefs.render);
  const long = Math.max(r.width, r.height);
  const k = r.width / r.height;
  const fit = (edge: number, shape: number): { width: number; height: number } => (shape >= 1 ? { width: edge, height: even(edge / shape) } : { width: even(edge * shape), height: edge });
  if (round) return <Section title="Size" id="r-size"><SelectRow label="Pixels" value={String(r.round)} options={ROUNDS.some(([v]) => Number(v) === r.round) ? ROUNDS : [[String(r.round), `${r.round} × ${r.round / 2}`], ...ROUNDS]} onChange={(v) => setRender({ round: Number(v) })} /></Section>;
  const known = SIZES.some(([v]) => Number(v) === long);
  return (
    <Section title="Size" id="r-size">
      <Seg wide value={r.shape} options={SHAPES.map((s) => ({ value: s.value, label: s.value, tip: s.tip }))} onChange={(shape) => setRender({ shape, ...fit(long, SHAPES.find((s) => s.value === shape)!.k) })} />
      <SelectRow label="Pixels" value={known ? String(long) : 'own'} options={known ? SIZES : [['own', `Own size, ${long}`], ...SIZES]} onChange={(v) => { if (v !== 'own') setRender(fit(Number(v), k)); }} />
      <Row label="Exactly">
        <div className="pair">
          <Num label="Width" pre="W" unit="int" min={64} max={8192} step={10} value={r.width} onChange={(v) => setRender({ width: even(v), shape: 'free' })} />
          <Num label="Height" pre="H" unit="int" min={64} max={8192} step={10} value={r.height} onChange={(v) => setRender({ height: even(v), shape: 'free' })} />
        </div>
      </Row>
    </Section>
  );
}

function QualitySection({ card }: { card: Card | null }) {
  const r = useStore((s) => s.prefs.render);
  const { engine } = r;
  return (
    <Section title="Quality" id="r-quality">
      <Seg wide value={r.samples} options={QUALITIES} onChange={(samples) => setRender({ samples })} />
      <Row label="Light paths" tip="Paths of light that are followed for each pixel. Four times as many halve the noise."><Num label="Light paths" unit="int" min={1} max={20000} step={16} value={r.samples} onChange={(samples) => setRender({ samples })} /></Row>
      <SelectRow label="Made by" value={engine} options={[['auto', 'Whatever is faster'], ['gpu', 'Graphics card'], ['cpu', 'Processor']]} onChange={(v) => setRender({ engine: v })} />
      <p className={`note ${engine === 'gpu' && card && !card.name ? 'warn' : ''}`}>{!card ? 'Looking for a graphics card' : card.name ? `Graphics card: ${card.name}` : `${card.trouble ?? 'No graphics card was found'}. The processor makes the same pictures, only slower.`}</p>
      <Toggle label="Clay model" tip="Everything in one light grey, to judge the shape and the light" value={r.clay} onChange={(clay) => setRender({ clay })} />
    </Section>
  );
}

function LightSection() {
  const project = useStore((s) => s.project);
  useRender();
  const f = currentFraming(project);
  if (!f) return null;
  const { settings: set } = project;
  const sun = f.sun ?? set.sun;
  const own = Boolean(f.sun || f.sky || f.lamps !== undefined);
  const hour = HOURS.find((h) => { const l = lightAt(project, h.id, sun.day); return l.sky === (f.sky ?? set.sky) && Math.abs(l.sun.hour - sun.hour) < 0.01 && l.lamps === (f.lamps ?? set.lamps); });
  return (
    <Section title="Light" id="r-light" action={own ? <button type="button" className="btn flat small" data-tip="Use the light of the design again" onClick={() => changeFraming(({ sun: _s, sky: _k, lamps: _l, ...q }) => q)}>As in the design</button> : undefined}>
      <Seg wide value={hour?.id} options={HOURS.map((h) => ({ value: h.id, label: h.name, tip: `As it is ${h.title}` }))} onChange={(h) => changeFraming((q) => ({ ...q, ...lightAt(project, h, sun.day) }))} />
      <Row label="Time"><Slider label="Time" min={0} max={24} step={0.25} value={sun.hour} show={formatHour} onChange={(hour) => changeFraming((q) => ({ ...q, sun: { ...sun, hour } }))} /></Row>
      <Row label="Date"><Slider label="Date" min={1} max={365} step={1} value={sun.day} show={(v) => dayToDate(v).label.replace(/(\d+ \w{3}).*/, '$1')} onChange={(day) => changeFraming((q) => ({ ...q, sun: { ...sun, day } }))} /></Row>
      <SelectRow label="Sky" value={f.sky ?? set.sky} options={SKIES} onChange={(sky) => changeFraming((q) => ({ ...q, sky }))} />
      <Toggle label="Lamps on" value={f.lamps ?? set.lamps} onChange={(lamps) => changeFraming((q) => ({ ...q, lamps }))} />
    </Section>
  );
}

function CameraSection({ round }: { round: boolean }) {
  const project = useStore((s) => s.project);
  const r = useStore((s) => s.prefs.render);
  const { key, focusing } = useRender();
  const f = currentFraming(project);
  if (!f) return null;
  const saved = project.cameras.find((c) => `saved:${c.id}` === key);
  const level = project.levels.find((l) => l.id === f.levelId);
  const blur = f.aperture ?? 0;
  return (
    <Section title="Camera" id="r-camera">
      {saved && <Row label="Name"><Text label="Name of the view" value={saved.name} onChange={(name) => edit('Rename view', (p) => { const c = p.cameras.find((q) => q.id === saved.id); if (c && name.trim()) c.name = name.trim(); })} /></Row>}
      {!round && <Row label="Lens" tip="Short lenses see much and stretch the edges. Longer ones look calmer."><Slider label="Lens" min={14} max={120} step={1} value={Math.round(lensOf(f.fov))} show={(v) => `${v} mm`} onChange={(v) => navigator3d().zoomTo(fovOf(v))} /></Row>}
      {f.inside && level && <Row label="Height" tip="Of the camera above the floor"><Slider label="Height" min={0.3} max={3} step={0.05} value={Math.round((f.position[1] - level.elevation) * 20) / 20} show={(v) => formatLength(v, project.settings.units)} onChange={(v) => navigator3d().raise(v)} /></Row>}
      {!round && !isFloor(key) && <Toggle label="Keep walls upright" tip="Shifts the lens instead of tilting the camera, as architecture photographers do" value={r.straight} onChange={(straight) => setRender({ straight })} />}
      {!round && (
        <>
          <Row label="Soft background" tip="Only what the lens focuses on is sharp. Shows in the finished picture."><Slider label="Soft background" min={0} max={0.12} step={0.005} value={blur} show={(v) => (v ? percent(v / 0.12) : 'Off')} onChange={(aperture) => changeFraming((q) => ({ ...q, aperture, focus: q.focus ?? Math.hypot(...q.target.map((x, i) => x - q.position[i]!)) }))} /></Row>
          {blur > 0 && <Row label="Sharp at"><div className="pair" style={{ gridTemplateColumns: '1fr auto' }}><Num label="Distance that is sharp" min={0.2} max={500} value={f.focus ?? 3} onChange={(focus) => changeFraming((q) => ({ ...q, focus }))} /><IconButton small icon={<Focus size={15} />} label="Click what should be sharp" active={focusing} onClick={() => useRender.setState({ focusing: !focusing })} /></div></Row>}
        </>
      )}
    </Section>
  );
}

/** Takes the scenes of a film that was made before. */
function backTo(scenes: readonly FilmScene[]): void {
  editFilm('Scenes of an earlier film', (f) => { f.scenes = structuredClone(scenes) as FilmScene[]; });
  useRender.setState({ mode: 'film', round: false });
  openScene(scenes[0]?.id);
}

function PictureSettings({ picture: p }: { picture: Picture }) {
  const lit = useRender((s) => s.lit.includes(p.id));
  const project = useStore((s) => s.project);
  const { film } = p;
  const facts: [string, ReactNode][] = [
    ['Size', `${p.width} × ${p.height}`],
    ...(film ? [['Length', `${clock(film.length)}, ${film.setup.fps} frames a second`], ['Quality', film.setup.quality === 'photo' ? `Photo, ${p.samples} light paths` : 'Quick']] as [string, ReactNode][] : [['Light paths', p.samples], ['Light', `${formatHour((p.framing.sun ?? project.settings.sun).hour)}, ${SKIES.find(([k]) => k === (p.framing.sky ?? project.settings.sky))?.[1].toLowerCase() ?? ''}`]] as [string, ReactNode][]),
    ...(p.state === 'done' ? [['Made by', p.device], ['Took', timeText(p.seconds)], ['On', new Date(p.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })]] as [string, ReactNode][] : []),
  ];
  return (
    <div className="scroll">
      {p.state === 'done' && !film && (
        <Section title="Look" id="r-look" action={lit && !plain(p.grade) ? <button type="button" className="btn flat small" onClick={() => regrade(p.id, DEFAULT_GRADE)}>Reset</button> : undefined}>
          {lit ? (
            <>
              <LookRows grade={p.grade} onChange={(g) => regrade(p.id, g)} />
              <Button small onClick={() => setRender({ grade: p.grade })} title="Pictures made from now on start with this look">Use this look for new pictures</Button>
            </>
          ) : (
            <>
              <p className="note">The look can be changed until the app is closed. To change it now, make the picture again.</p>
              <Button small icon={<RefreshCw size={14} />} onClick={() => again(p)}>Make it again</Button>
            </>
          )}
        </Section>
      )}
      <Section title={film ? 'This film' : 'This picture'} id="r-this">
        <Row label="Name"><Text label="Name" value={p.name} onChange={(name) => { if (name.trim()) rename(p.id, name.trim()); }} /></Row>
        {facts.map(([k, v]) => <Row key={k} label={k}><span className="fact">{v}</span></Row>)}
      </Section>
      <div className="actions">
        {p.state === 'done' && (lit || film) && <Button small icon={<RefreshCw size={14} />} onClick={() => again(p)} title="With the design as it is now">Make it again</Button>}
        {film ? <Button small icon={<Clapperboard size={14} />} title="The film goes back to the scenes this one was made of" onClick={() => backTo(film.scenes)}>Use its scenes</Button>
          : <Button small icon={<Clapperboard size={14} />} onClick={() => { choose(p.key); useRender.setState({ round: p.kind === 'panorama' }); changeFraming(() => p.framing); }}>Set up this view</Button>}
        {p.state !== 'working' && <Button small kind="danger" icon={<Trash2 size={14} />} onClick={() => remove(p.id)}>Delete</Button>}
      </div>
    </div>
  );
}

/** Right side of the page: everything about the view that is set up, or about the picture that is open. */
export function Settings({ picture }: { picture: Picture | undefined }) {
  const project = useStore((s) => s.project);
  const r = useStore((s) => s.prefs.render);
  const { mode, key, round, ticks } = useRender();
  const [card, setCard] = useState<Card | null>(null);
  const [menu, menuAt] = useMenu();
  useEffect(() => void cardInfo().then(setCard), []);
  if (picture) {
    return (
      <>
        <PictureSettings picture={picture} />
        {picture.state === 'done' && picture.kind === 'film' && <footer className="make"><Button kind="primary" wide icon={<Download size={15} />} onClick={() => void savePicture(picture)}>Save as MP4</Button></footer>}
        {picture.state === 'done' && picture.kind !== 'film' && (
          <footer className="make">
            <Button kind="primary" wide icon={<Download size={15} />} onClick={() => void savePicture(picture, 'jpeg')}>Save as JPEG</Button>
            <div className="pair">
              <Button icon={<Download size={14} />} onClick={() => void savePicture(picture, 'png')} title="Without any loss, larger file">PNG</Button>
              <Button icon={<Copy size={14} />} onClick={() => void copyPicture(picture)}>Copy</Button>
            </div>
          </footer>
        )}
      </>
    );
  }
  if (mode === 'film') {
    return (
      <>
        <div className="scroll">
          <MovementSection />
          <LightSection />
          <CameraSection round={false} />
          <FilmSection />
          <Section title="Look" id="r-look-new" start={false} action={!plain(r.grade) ? <button type="button" className="btn flat small" onClick={() => setRender({ grade: DEFAULT_GRADE })}>Reset</button> : undefined}>
            <LookRows grade={r.grade} onChange={(grade) => setRender({ grade })} />
          </Section>
        </div>
        <FilmFooter card={card} />
      </>
    );
  }
  const entries = viewsOf(project).flatMap((g) => g.items);
  const all = round && !isFloor(key);
  const chosen = entries.filter((e) => ticks.includes(e.key));
  const one = entries.find((e) => e.key === key);
  const list = chosen.length ? chosen : one ? [one] : [];
  const time = guess(list.length, all, r.engine !== 'cpu' && Boolean(card?.name));
  const hours = (ids: Hour[]): void => make(list.flatMap((entry) => ids.map((hour) => ({ entry, hour }))));
  return (
    <>
      <div className="scroll">
        <LightSection />
        <CameraSection round={all} />
        <SizeSection round={all} />
        <QualitySection card={card} />
        <Section title="Look" id="r-look-new" start={false} action={!plain(r.grade) ? <button type="button" className="btn flat small" onClick={() => setRender({ grade: DEFAULT_GRADE })}>Reset</button> : undefined}>
          <LookRows grade={r.grade} onChange={(grade) => setRender({ grade })} />
          <p className="note">All of this can still be changed once a picture is finished.</p>
        </Section>
      </div>
      <footer className="make">
        <div className="split-button">
          <Button kind="primary" wide disabled={!list.length} onClick={() => make(list.map((entry) => ({ entry })))}>{list.length > 1 ? `Make ${list.length} pictures` : 'Make picture'}</Button>
          <button type="button" className="btn primary" aria-label="More ways to make pictures" onClick={(e) => menuAt(e, [
            { heading: list.length > 1 ? `The ${list.length} views` : 'This view' },
            { label: 'In the morning, at noon, golden hour and night', run: () => hours(['morning', 'noon', 'golden', 'night']) },
            ...HOURS.map((h) => ({ label: `Only ${h.title}`, run: () => hours([h.id]) })),
            { heading: 'The house' },
            { label: 'Every room', run: () => make(entries.filter((q) => q.key.startsWith('room:')).map((entry) => ({ entry }))) },
            { label: 'Every side outside', run: () => make(entries.filter((q) => q.key.startsWith('outside:')).map((entry) => ({ entry }))) },
            { label: 'Every floor from above', run: () => make(entries.filter((q) => isFloor(q.key)).map((entry) => ({ entry }))) },
          ])}><ChevronDown size={15} /></button>
        </div>
        <p className="note">{all ? `${r.round} × ${r.round / 2}` : `${r.width} × ${r.height}`}{time ? `, takes about ${timeText(time)}` : ', the first one tells how long it takes'}</p>
        {menu}
      </footer>
    </>
  );
}
