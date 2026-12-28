import { AppWindow, BrickWall, Columns3, DoorOpen, House, MousePointer2, MoveHorizontal, PaintRoller, Ruler, SquareDashed, StickyNote } from 'lucide-react';
import type { ReactNode } from 'react';
import { type Tool, useStore } from '@/store/store';
import { command } from './commands';
import { IconButton } from './kit';

const StairIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d="M3 20h4.5v-4H12v-4h4.5V8H21V4" /></svg>
);

const TOOLS: (readonly [string, Tool['id'], ReactNode] | null)[] = [
  ['select', 'select', <MousePointer2 key="i" size={18} />],
  null,
  ['room', 'room', <SquareDashed key="i" size={18} />],
  ['wall', 'wall', <BrickWall key="i" size={18} />],
  ['door', 'opening', <DoorOpen key="i" size={18} />],
  ['window', 'opening', <AppWindow key="i" size={18} />],
  ['stair', 'stair', <StairIcon key="i" />],
  ['roof', 'roof', <House key="i" size={18} />],
  ['column', 'column', <Columns3 key="i" size={18} />],
  null,
  ['paint', 'paint', <PaintRoller key="i" size={18} />],
  null,
  ['dimension', 'dimension', <MoveHorizontal key="i" size={18} />],
  ['note', 'text', <StickyNote key="i" size={18} />],
  ['measure', 'measure', <Ruler key="i" size={18} />],
];

/** The tools used most, always in the same place. */
export function Rail() {
  const tool = useStore((s) => s.tool);
  const type = useStore((s) => (s.tool.id === 'opening' ? s.tool.style : ''));
  const isWindow = /casement|window|picture|full-height|steel-grid|georgian|arched|awning|clerestory|slit|round/.test(type);
  return (
    <nav className="rail" aria-label="Tools">
      {TOOLS.map((t, i) => {
        if (!t) return <hr key={i} />;
        const c = command(t[0]);
        const on = tool.id === t[1] && (t[1] !== 'opening' || (t[0] === 'window') === isWindow);
        return <IconButton key={t[0]} icon={t[2]} label={c.label} keys={c.keys} active={on} onClick={c.run} />;
      })}
    </nav>
  );
}
