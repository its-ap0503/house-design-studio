import { useEffect, useRef } from 'react';
import { Pause, Play } from 'lucide-react';
import { begin, drag, end, useStore } from '@/store/store';
import { useRender } from './engine';
import { openScene, pause, play, scenesOf, scriptOf, seek } from './films';

export const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** The film from left to right. Drag along it to look at any moment, drag the end of a scene to make it longer. */
export function Timeline() {
  const project = useStore((s) => s.project);
  useStore((s) => s.prefs.render.film);
  const { key, playhead, playing, snaps } = useRender();
  const track = useRef<HTMLDivElement>(null);
  const hold = useRef<{ kind: 'seek' } | { kind: 'end'; id: string; x: number; seconds: number; perPx: number } | null>(null);
  // Whoever comes back starts with the scene that is open.
  useEffect(() => () => { pause(); useRender.setState({ playhead: null }); }, []);
  const scenes = scenesOf(project);
  if (!scenes.length) return null;
  const script = scriptOf(project);
  const total = script.seconds;
  const time = (x: number): number => {
    const b = track.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total, ((x - b.left) / b.width) * total));
  };
  const share = (frames: number): string => `${(frames / script.frames) * 100}%`;
  return (
    <div className="timeline">
      <button type="button" className="icon" aria-label={playing ? 'Pause' : 'Play the film'} data-tip={playing ? 'Pause' : 'Play the film'} data-keys="Space" onClick={() => (playing ? pause() : play(playhead ?? 0))}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
      <span className="clock">{clock(playhead ?? 0)}<em> / {clock(total)}</em></span>
      <div className="track" ref={track} role="slider" tabIndex={0} aria-label="Place in the film" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(playhead ?? 0)} aria-valuetext={clock(playhead ?? 0)}
        onKeyDown={(e) => {
          const by = e.key === 'ArrowLeft' ? -0.5 : e.key === 'ArrowRight' ? 0.5 : 0;
          if (by) { e.preventDefault(); seek(Math.max(0, Math.min(total, (playhead ?? 0) + by))); }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-end]');
          const s = grip && scenes.find((q) => q.id === grip.dataset.end);
          if (s) {
            begin('Length of scene');
            hold.current = { kind: 'end', id: s.id, x: e.clientX, seconds: s.seconds, perPx: total / track.current!.clientWidth };
          } else {
            hold.current = { kind: 'seek' };
            seek(time(e.clientX));
          }
        }}
        onPointerMove={(e) => {
          const h = hold.current;
          if (h?.kind === 'seek') seek(time(e.clientX));
          if (h?.kind === 'end') drag((p) => { const s = p.film?.scenes.find((q) => q.id === h.id); if (s) s.seconds = Math.round(Math.max(1, Math.min(120, h.seconds + (e.clientX - h.x) * h.perPx)) * 2) / 2; });
        }}
        onPointerUp={() => { if (hold.current?.kind === 'end') end(); hold.current = null; }} onPointerCancel={() => { if (hold.current?.kind === 'end') end(); hold.current = null; }}>
        {scenes.map((s, i) => {
          const part = script.parts[i]!;
          const frames = part.count - (i < scenes.length - 1 ? script.fade : 0);
          return (
            <div key={s.id} className={`cut ${key === `film:${s.id}` ? 'on' : ''}`} style={{ left: share(part.from), width: share(frames), backgroundImage: snaps[s.id] ? `url(${snaps[s.id]})` : undefined }} onDoubleClick={() => openScene(s.id)}>
              <span>{s.name}</span>
              <i data-end={s.id} aria-hidden="true" />
            </div>
          );
        })}
        {playhead !== null && <b className="playhead" style={{ left: `${(playhead / total) * 100}%` }} />}
      </div>
    </div>
  );
}
