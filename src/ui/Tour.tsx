import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { openDialog, setPrefs, useStore } from '@/store/store';
import { Button } from './kit';

interface Stop {
  /** What the card points at. */
  at: string;
  title: string;
  text: string;
}

const STOPS: Stop[] = [
  { at: '.side.left', title: 'Everything you can add', text: 'Walls, doors, furniture, finishes and whole styles. Click a tile, then click in the plan or in 3D to place it.' },
  { at: '.stage', title: 'One house, two views', text: 'The plan and the 3D view show the same house, so change it in either. Scroll to zoom, right-drag to slide. The switch at the bottom shows one or both.' },
  { at: '.side.right', title: 'Change anything', text: 'Click a wall, a room or a chair and its sizes, materials and options appear here. With nothing selected you set the sun, the sky and the outside of the house.' },
  { at: '.rail', title: 'Drawing tools', text: 'The tools used most. Each has a key, such as W for a wall. Esc puts a tool down.' },
  { at: '.title .tabs', title: 'From idea to building', text: 'Structure sizes the columns and beams. Blueprints makes the sheets. Render takes photos and films. Insights shows cost, daylight, heat and vastu.' },
  { at: '.title .group:last-of-type', title: 'Find anything', text: 'Press Ctrl+K and type what you need: a command, a piece of furniture or a finish.' },
];

const WIDE = 320;
const GAP = 14;

/** Shows a newcomer round the drawing board, once. */
export function Tour() {
  const on = useStore((s) => !s.prefs.seenTips && s.workspace === 'design' && !s.dialog && !s.busy && s.tool.id === 'select');
  return on ? <Walk /> : null;
}

function Walk() {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const [tall, setTall] = useState(170);
  const card = useRef<HTMLDivElement>(null);
  const stop = STOPS[i]!;
  const end = (): void => setPrefs({ seenTips: true });

  useLayoutEffect(() => {
    const look = (): void => setBox(document.querySelector(stop.at)?.getBoundingClientRect() ?? null);
    look();
    setTall(card.current?.offsetHeight ?? 170);
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, [stop]);

  useEffect(() => {
    card.current?.querySelector<HTMLButtonElement>('.primary')?.focus();
    // Keys stay with the card, so that no tool is taken up behind it.
    const key = (e: KeyboardEvent): void => {
      e.stopPropagation();
      if (e.key === 'Escape') end();
      if (e.key !== 'Tab') return;
      const all = [...(card.current?.querySelectorAll('button') ?? [])];
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      all[(at + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [i, !box]);

  if (!box) return null;
  const [w, h] = [window.innerWidth, window.innerHeight];
  const clampX = (x: number): number => Math.min(w - WIDE - GAP, Math.max(GAP, x));
  const clampY = (y: number): number => Math.min(h - tall - GAP, Math.max(GAP, y));
  // Beside what it speaks of where there is room, below it for the bar at the top, and in the middle of large parts.
  const place = box.height < 80 ? { left: clampX(box.left + box.width / 2 - WIDE / 2), top: clampY(box.bottom + GAP) }
    : box.right + WIDE + GAP * 2 < w && box.width < w * 0.4 ? { left: box.right + GAP, top: clampY(box.top + 40) }
      : box.left - WIDE - GAP * 2 > 0 && box.width < w * 0.4 ? { left: box.left - WIDE - GAP, top: clampY(box.top + 40) }
        : { left: clampX(box.left + box.width / 2 - WIDE / 2), top: clampY(box.top + box.height / 2 - tall / 2) };
  const last = i === STOPS.length - 1;
  return (
    <div className="tour" role="dialog" aria-modal aria-label={stop.title}>
      <div className="tour-hole" style={{ left: box.left - 3, top: box.top - 3, width: box.width + 6, height: box.height + 6 }} />
      <div className="tour-card" ref={card} style={{ ...place, width: WIDE }}>
        <h2>{stop.title}</h2>
        <p>{stop.text}</p>
        <footer>
          <span className="note">{i + 1} of {STOPS.length}</span>
          {last ? <Button onClick={() => { end(); openDialog('guide'); }}>Open the guide</Button> : <Button onClick={end}>Skip</Button>}
          <Button kind="primary" onClick={() => (last ? end() : setI(i + 1))}>{last ? 'Start designing' : 'Next'}</Button>
        </footer>
      </div>
    </div>
  );
}
