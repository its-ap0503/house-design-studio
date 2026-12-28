import { Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatHour } from '@/model/units';
import { MOVES } from '@/render/film';
import { getState, setRender, useStore } from '@/store/store';
import { SelectRow } from '../fields';
import { Button, Num, Row, Section, Seg, Slider, Text, Toggle } from '../kit';
import { type Card, guessFilm, shoot, timeText, useRender } from './engine';
import { editFilm, filmSize, sceneOf, scriptOf, setScene, tryScene } from './films';
import { encoderFor } from './recorder';
import { clock } from './Timeline';

const percent = (v: number): string => `${Math.round(v * 100)} %`;

/** How the camera moves in the scene that is open, and how long. */
export function MovementSection() {
  const project = useStore((s) => s.project);
  const key = useRender((s) => s.key);
  const s = sceneOf(project, key);
  if (!s) return null;
  const from = (s.view.sun ?? project.settings.sun).hour;
  const put = (label: string, f: Partial<typeof s>, group?: string): void => setScene(s.id, label, (q) => void Object.assign(q, f), group);
  return (
    <Section title="Scene" id="r-scene" action={<button type="button" className="btn flat small" onClick={() => tryScene(s.id)}><Play size={12} fill="currentColor" />Play it</button>}>
      <Row label="Name"><Text label="Name of the scene" value={s.name} onChange={(name) => { if (name.trim()) put('Rename scene', { name: name.trim() }); }} /></Row>
      <SelectRow label="Camera" value={s.move} options={MOVES.map((m) => [m.id, m.name] as const)} onChange={(move) => put('Move the camera', { move })} />
      <p className="note">{MOVES.find((m) => m.id === s.move)!.about}. The view you set up is the middle of it.</p>
      {s.move !== 'still' && (
        <>
          <Row label="How far"><Slider label="How far the camera moves" min={0.05} max={1} step={0.05} value={s.strength} show={percent} onChange={(strength) => put('Move the camera', { strength }, 'film-far')} /></Row>
          <Toggle label="The other way round" value={Boolean(s.back)} onChange={(back) => put('Move the camera', { back })} />
        </>
      )}
      <Row label="Lasts"><Num label="Seconds" unit="none" post="s" min={1} max={120} step={0.5} value={s.seconds} onChange={(seconds) => put('Length of scene', { seconds }, 'film-long')} /></Row>
      <Toggle label="Time passes" tip="The sun moves on while the scene plays, and the lamps come on when it has set" value={s.until !== undefined} onChange={(on) => put('Let time pass', { until: on ? Math.min(24, from + 6) : undefined })} />
      {s.until !== undefined && <Row label="Until"><Slider label="Time at the end of the scene" min={0} max={24} step={0.25} value={s.until} show={formatHour} onChange={(until) => put('Let time pass', { until }, 'film-until')} /></Row>}
    </Section>
  );
}

const LINES: [string, string][] = [['720', 'HD, 720 lines'], ['1080', 'Full HD, 1080 lines'], ['1440', 'Large, 1440 lines'], ['2160', '4K, 2160 lines']];

export function FilmSection() {
  const project = useStore((s) => s.project);
  const f = useStore((s) => s.prefs.render.film);
  const put = (v: Partial<typeof f>): void => setRender({ film: { ...getState().prefs.render.film, ...v } });
  return (
    <Section title="Film" id="r-film">
      <Seg wide value={f.quality} options={[{ value: 'quick', label: 'Quick', tip: 'Drawn like the live view. Ready in minutes.' }, { value: 'photo', label: 'Photo', tip: 'Every frame is made like a picture. Can take hours.' }]} onChange={(quality) => put({ quality })} />
      {f.quality === 'photo' && <Row label="Light paths" tip="Paths of light that are followed for each pixel of each frame"><Num label="Light paths" unit="int" min={16} max={2000} step={16} value={f.samples} onChange={(samples) => put({ samples })} /></Row>}
      <Seg wide value={f.shape} options={[{ value: '16:9', label: '16:9', tip: 'Screens and YouTube' }, { value: '1:1', label: '1:1', tip: 'Square' }, { value: '9:16', label: '9:16', tip: 'Phones, upright' }]} onChange={(shape) => put({ shape })} />
      <SelectRow label="Size" value={String(f.lines)} options={LINES} onChange={(v) => put({ lines: Number(v) })} />
      <SelectRow label="Frames" value={String(f.fps)} options={[['24', '24 a second, like cinema'], ['30', '30 a second'], ['60', '60 a second, very smooth']]} onChange={(v) => put({ fps: Number(v) })} />
      <Row label="Cross-fade" tip="How long one scene fades into the next"><Slider label="Seconds in which scenes fade into each other" min={0} max={2} step={0.1} value={f.fade} show={(v) => (v ? `${v.toFixed(1)} s` : 'Off')} onChange={(fade) => put({ fade })} /></Row>
      <Toggle label="Fade in and out" tip="Comes out of black and goes back into it" value={f.ends} onChange={(ends) => put({ ends })} />
      <Row label="Title"><Text label="Title at the start" placeholder="None" value={project.film?.title ?? project.name} onChange={(v) => editFilm('Change title', (q) => { if (v.trim() === getState().project.name) delete q.title; else q.title = v.trim(); })} /></Row>
    </Section>
  );
}

export function FilmFooter({ card }: { card: Card | null }) {
  const project = useStore((s) => s.project);
  const f = useStore((s) => s.prefs.render.film);
  useStore((s) => s.prefs.render.speed);
  const [can, setCan] = useState<boolean | null>(null);
  const { width, height } = filmSize(f.shape, f.lines);
  useEffect(() => {
    let on = true;
    void encoderFor(width, height, f.fps).then((c) => { if (on) setCan(Boolean(c)); });
    return () => { on = false; };
  }, [width, height, f.fps]);
  const script = scriptOf(project);
  const time = script.frames > 0 && project.film?.scenes.length ? guessFilm(script.frames, Boolean(card?.name)) : null;
  return (
    <footer className="make">
      <Button kind="primary" wide disabled={!project.film?.scenes.length || can === false} onClick={shoot}>Make film</Button>
      <p className={`note ${can === false ? 'warn' : ''}`}>{can === false ? 'This computer cannot make films of this size. Choose a smaller one.' : `${width} × ${height}${project.film?.scenes.length ? `, ${clock(script.seconds)} long${time ? `, takes about ${timeText(time)}` : ''}` : ''}`}</p>
    </footer>
  );
}
