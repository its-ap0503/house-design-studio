import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Columns2, Maximize, Square, X } from 'lucide-react';
import { message } from '@/store/files';
import { Button, IconButton, useMenu } from '../kit';
import { type Picture, again, pictureImage, stop, timeText, useRender } from './engine';
import { FilmPlayer } from './FilmPlayer';
import { RoundView } from './RoundView';

/** Widest quick look while its settings are being changed. */
const QUICK = 1600;

/** The picture as an image: at once in a smaller size, in full a moment later. */
function useImage(p: Picture | undefined): { image: ImageBitmap | null; error: string | null } {
  const [now, setNow] = useState<{ id: string; image: ImageBitmap } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lit = useRender((s) => (p ? s.lit.includes(p.id) : false));
  const held = useRef<ImageBitmap | null>(null);
  const ready = p?.state === 'done';
  const id = p?.id;
  const grade = p?.grade;
  useEffect(() => {
    if (!p || !ready || p.kind === 'film') return;
    let on = true;
    const show = (image: ImageBitmap): void => {
      if (!on) return image.close();
      const old = held.current;
      held.current = image;
      setNow({ id: p.id, image });
      // It is still on screen until the new one has been drawn.
      if (old) setTimeout(() => old.close(), 300);
    };
    const fail = (e: unknown): void => { if (on) setError(message(e)); };
    setError(null);
    if (lit && p.width > QUICK) void pictureImage(p, QUICK).then(show, fail);
    const timer = setTimeout(() => void pictureImage(p).then(show, fail), lit && p.width > QUICK ? 350 : 0);
    return () => {
      on = false;
      clearTimeout(timer);
    };
    // Its name or thumbnail may change without a new picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready, grade, lit]);
  useEffect(() => () => held.current?.close(), []);
  return { image: ready ? (now?.id === id ? now!.image : null) : (p?.face ?? null), error };
}

function Sheet({ image, label }: { image: ImageBitmap; label: string }) {
  const c = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = c.current!;
    el.width = image.width;
    el.height = image.height;
    el.getContext('2d')!.drawImage(image, 0, 0);
  }, [image]);
  return <canvas ref={c} role="img" aria-label={label} />;
}

function stageText(p: Picture): string {
  const share = `${Math.floor(p.done * 100)} %`;
  if (p.kind === 'film') return p.stage === 'scene' ? `Working out the light, ${share}` : p.stage === 'clean' ? 'Putting the film together' : `Drawing frames, ${share}`;
  return p.stage === 'scene' ? 'Getting ready' : p.stage === 'clean' ? 'Taking out the noise' : `Following the light, ${share}`;
}

/** One finished or growing picture. Wheel to come closer, drag to move. With another beside it, a line to slide between them. */
export function PictureStage({ picture: p, beside }: { picture: Picture; beside: Picture | undefined }) {
  const { image, error } = useImage(p);
  const other = useImage(beside);
  const pictures = useRender((s) => s.pictures);
  const mode = useRender((s) => s.mode);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 100, h: 100 });
  // `zoom` counts screen pixels per picture pixel; 0 fits the whole picture in.
  const [view, setView] = useState({ zoom: 0, x: 0, y: 0 });
  const [split, setSplit] = useState(0.5);
  const [menu, menuAt] = useMenu();
  useEffect(() => setView({ zoom: 0, x: 0, y: 0 }), [p.id]);
  useEffect(() => {
    const el = box.current!;
    const size = (): void => setRoom({ w: el.clientWidth, h: el.clientHeight });
    size();
    const watch = new ResizeObserver(size);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const fit = Math.min((room.w - 32) / p.width, (room.h - 32) / p.height);
  const zoom = view.zoom || fit;
  const [w, h] = [p.width * zoom, p.height * zoom];
  const hold = (v: { zoom: number; x: number; y: number }): typeof v => {
    const z = v.zoom || fit;
    const [mx, my] = [Math.max(0, (p.width * z - room.w) / 2 + 40), Math.max(0, (p.height * z - room.h) / 2 + 40)];
    return z <= fit * 1.001 ? { zoom: 0, x: 0, y: 0 } : { zoom: z, x: Math.max(-mx, Math.min(mx, v.x)), y: Math.max(-my, Math.min(my, v.y)) };
  };
  const wheel = useRef<(e: WheelEvent) => void>(() => undefined);
  wheel.current = (e) => {
    e.preventDefault();
    if ((p.kind === 'panorama' || p.kind === 'film') && p.state === 'done') return;
    const b = box.current!.getBoundingClientRect();
    const next = Math.min(4, Math.max(fit, zoom * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 30 : 1) * 0.0016)));
    // What is under the cursor stays there.
    const [cx, cy] = [e.clientX - b.left - room.w / 2, e.clientY - b.top - room.h / 2];
    const k = next / zoom;
    setView(hold({ zoom: next, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k }));
  };
  useEffect(() => {
    const el = box.current!;
    const f = (e: WheelEvent): void => wheel.current(e);
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  }, []);
  const drag = useRef<{ x: number; y: number; line: boolean } | null>(null);
  const mates = pictures.filter((q) => q.id !== p.id && q.house === p.house && q.state === 'done' && q.kind !== 'panorama' && q.kind !== 'film' && Math.abs(q.width / q.height - p.width / p.height) < 0.02);
  const working = p.state === 'working' || p.state === 'waiting';
  const film = p.kind === 'film' && p.state === 'done';
  const round = p.kind === 'panorama' && p.state === 'done' && image;
  const at = { left: room.w / 2 + view.x - w / 2, top: room.h / 2 + view.y - h / 2, width: w, height: h };
  return (
    <div className="picture-stage">
      <div className="framing-bar">
        <Button small icon={<ArrowLeft size={14} />} onClick={() => useRender.setState({ open: null, beside: null })}>{mode === 'film' ? 'Scenes' : 'Views'}</Button>
        <b className="picture-name">{p.name}</b>
        <span style={{ flex: 1 }} />
        {!round && !film && p.state === 'done' && (
          <>
            {beside ? <Button small icon={<X size={14} />} onClick={() => useRender.setState({ beside: null })}>Stop comparing</Button>
              : <Button small icon={<Columns2 size={14} />} disabled={!mates.length} title={mates.length ? undefined : 'Make a second picture of the same shape first'}
                  onClick={() => { const b = box.current!.getBoundingClientRect(); menuAt({ x: b.right - 260, y: b.top + 4 }, [{ heading: 'Compare with' }, ...mates.slice(0, 14).map((q) => ({ label: q.name, run: () => useRender.setState({ beside: q.id }) }))]); }}>Compare</Button>}
            <Button small onClick={() => setView(hold({ zoom: 1 / (devicePixelRatio || 1), x: 0, y: 0 }))} title="One pixel of the picture on one of the screen">100 %</Button>
            <IconButton small icon={<Maximize size={14} />} label="Show the whole picture" onClick={() => setView({ zoom: 0, x: 0, y: 0 })} />
          </>
        )}
      </div>
      <div className={`picture-room ${zoom > fit * 1.001 ? 'closer' : ''}`} ref={box}
        onPointerDown={(e) => {
          if (round || film || e.button > 1) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, line: Boolean((e.target as HTMLElement).closest('.split-line')) };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (d.line) setSplit(Math.min(1, Math.max(0, (e.clientX - box.current!.getBoundingClientRect().left - at.left) / w)));
          else setView(hold({ zoom: view.zoom, x: view.x + e.clientX - d.x, y: view.y + e.clientY - d.y }));
          [d.x, d.y] = [e.clientX, e.clientY];
        }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => !round && !film && setView(view.zoom ? { zoom: 0, x: 0, y: 0 } : hold({ zoom: 1 / (devicePixelRatio || 1), x: 0, y: 0 }))}>
        {film ? <FilmPlayer picture={p} /> : round ? <RoundView image={image} label={p.name} /> : (
          <>
            <div className="picture-sheet" style={at}>{image && <Sheet image={image} label={p.name} />}</div>
            {beside && other.image && (
              <>
                <div className="picture-sheet" style={{ ...at, clipPath: `inset(0 0 0 ${split * 100}%)`, boxShadow: 'none' }}><Sheet image={other.image} label={beside.name} /></div>
                <div className="split-line" style={{ left: at.left + w * split, top: Math.max(0, at.top), height: Math.min(room.h, h) }} role="slider" aria-label="Slide between the two pictures" aria-valuenow={Math.round(split * 100)} aria-valuemin={0} aria-valuemax={100} tabIndex={0}
                  onKeyDown={(e) => { const k = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0; if (k) { e.preventDefault(); setSplit(Math.min(1, Math.max(0, split + k))); } }}><i /></div>
                <span className="badge" style={{ left: 12, bottom: 12 }}>{p.name}</span>
                <span className="badge" style={{ right: 12, bottom: 12 }}>{beside.name}</span>
              </>
            )}
          </>
        )}
        {working && !image && <p className="empty wait"><span className="spin" /> {p.state === 'waiting' ? 'Waiting for the pictures before it' : p.kind === 'film' ? 'Working out the light of the first scene' : 'Putting the house on the set'}</p>}
        {p.state === 'done' && !film && !image && !error && <span className="spin corner" aria-label="Loading the picture" />}
        {error && <p className="empty">The picture could not be shown. {error}</p>}
        {p.state === 'failed' && <div className="empty" role="alert" style={{ margin: 'auto' }}><p style={{ marginBottom: 10 }}>This {p.kind === 'film' ? 'film' : 'picture'} could not be made. {p.error}</p><Button onClick={() => again(p)}>Try again</Button></div>}
      </div>
      {working && (
        <div className="making">
          <span>{p.state === 'waiting' ? 'Waiting' : stageText(p)}{p.state === 'working' && p.left !== null && p.stage === 'trace' ? `, about ${timeText(p.left)} left` : ''}</span>
          <div className="bar"><i style={{ width: `${Math.max(2, p.done * 100)}%` }} /></div>
          <Button small icon={<Square size={12} fill="currentColor" />} onClick={() => stop(p.id)}>Stop</Button>
        </div>
      )}
      {menu}
    </div>
  );
}
