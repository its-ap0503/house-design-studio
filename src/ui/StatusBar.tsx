import { useMemo } from 'react';
import { Cpu, Grid3x3, Magnet, Zap } from 'lucide-react';
import { entityName } from '@/model/create';
import { formatArea, formatLength } from '@/model/units';
import { levelGeom } from '@/geometry/level';
import { edit, setPlan, useStore } from '@/store/store';
import { liveIfAny } from '@/view3d/live';

const card = (name: string): string => /ANGLE \([^,]*, ([^,(]+?)(?: \(0x[^)]*\))?(?: Direct3D| OpenGL| Vulkan|,|\))/.exec(name)?.[1]?.trim() ?? name;

export function StatusBar() {
  const hint = useStore((s) => s.hint);
  const tool = useStore((s) => s.tool.id);
  const cursor = useStore((s) => s.cursor);
  const project = useStore((s) => s.project);
  const levelId = useStore((s) => s.levelId);
  const hover = useStore((s) => s.hover);
  const { snap, grid } = useStore((s) => s.prefs.plan);
  useStore((s) => s.viewMode);
  const units = project.settings.units;
  const area = useMemo(() => levelGeom(project, levelId).rooms.reduce((a, r) => a + r.area, 0), [project, levelId]);
  const live = liveIfAny();
  const text = tool !== 'select' ? hint : hover && project.entities[hover] ? entityName(project, hover) : 'Click to select, drag to move. Right-drag to slide the view, scroll to zoom.';
  return (
    <footer className="status">
      <span className="grow">{text}</span>
      {cursor && <span>{formatLength(cursor.x, units, { bare: true })}, {formatLength(cursor.y, units)}</span>}
      <span>Rooms on this floor {formatArea(area, units, 1)}</span>
      <button type="button" className="flat" aria-pressed={snap} data-tip="Snap to walls, corners and the grid" data-keys="Shift+S" onClick={() => setPlan({ snap: !snap })}><Magnet size={13} /> Snap</button>
      <button type="button" className="flat" aria-pressed={grid} data-tip="Grid on the plan" data-keys="G" onClick={() => setPlan({ grid: !grid })}><Grid3x3 size={13} /> Grid</button>
      <button type="button" className="flat" data-tip="Switch between metres and feet" onClick={() => edit('Change units', (p) => { p.settings.units = units === 'metric' ? 'imperial' : 'metric'; })}>{units === 'metric' ? 'Metres' : 'Feet and inches'}</button>
      {live && <span data-tip={live.software ? 'No graphics card was found, so the processor draws the 3D view. Pictures come out the same, only slower.' : 'Graphics card that draws the 3D view'} style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>{live.software ? <Cpu size={13} /> : <Zap size={13} />}{live.software ? 'Processor' : card(live.gpuName)}</span>}
    </footer>
  );
}
