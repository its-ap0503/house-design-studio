import { useMemo } from 'react';
import { Armchair, Lightbulb } from 'lucide-react';
import { roomSpec } from '@/catalog/rooms';
import { levelGeom } from '@/geometry/level';
import { bounds } from '@/geometry/polygon';
import { get } from '@/model/edit';
import { setRoomType } from '@/model/rooms';
import type { CeilingDesign, CeilingStyle, Id, Room, RoomType } from '@/model/types';
import { formatArea, formatLength } from '@/model/units';
import { itemsIn } from '@/store/actions';
import { edit, openDialog, useStore } from '@/store/store';
import { FinishRow, LengthRow, SelectRow, usePatch } from '../fields';
import { Button, Num, Row, Section, Slider, Text, Toggle } from '../kit';

export const CEILINGS: [CeilingStyle, string][] = [
  ['plain', 'Flat'], ['tray', 'Tray, raised centre'], ['cove', 'Cove, floating border'], ['coffer', 'Coffers'], ['beams', 'Exposed beams'], ['slats', 'Timber slats'], ['open', 'Open to the roof'],
];
const TYPES = [
  { group: 'Living', items: ['living', 'family', 'dining', 'kitchen', 'foyer', 'theatre', 'bar', 'library', 'study', 'gym'] },
  { group: 'Sleeping', items: ['master', 'bedroom', 'kids', 'guest', 'dressing'] },
  { group: 'Water', items: ['bath', 'powder', 'utility'] },
  { group: 'Other', items: ['pooja', 'corridor', 'stair', 'lift', 'store', 'garage', 'other'] },
  { group: 'Open air', items: ['balcony', 'terrace', 'verandah', 'courtyard'] },
].map((g) => ({ group: g.group, items: g.items.map((t) => [t as RoomType, roomSpec(t as RoomType).label] as const) }));

export function RoomPanel({ ids, room }: { ids: Id[]; room: Room }) {
  const project = useStore((s) => s.project);
  const units = project.settings.units;
  const g = levelGeom(project, room.levelId).rooms.find((r) => r.room?.id === room.id);
  const patch = usePatch(ids, 'room');
  const c: CeilingDesign = room.ceilingDesign ?? { style: 'plain', drop: 0, border: 0, downlights: 0 };
  const ceiling = (label: string, f: (d: CeilingDesign) => void, key?: string): void => patch(label, (r) => { const d = r.ceilingDesign ?? { style: 'plain' as const, drop: 0, border: 0, downlights: 0 }; f(d); r.ceilingDesign = d; }, key);
  const box = g && bounds(g.region.outer);
  const spec = roomSpec(room.roomType);
  const small = g && spec.habitable && g.area < spec.minArea;
  const lamps = useMemo(() => itemsIn(project, room.id).filter((e) => e.light), [project, room.id]);
  const lit = lamps.some((e) => e.light!.on);
  return (
    <>
      <Section title="Room" id="room">
        <SelectRow label="Used as" value={room.roomType} options={TYPES} onChange={(t) => edit('Change room type', (p) => ids.forEach((id) => { const r = get(p, id, 'room'); if (r) setRoomType(p, r, t); }))} />
        {ids.length === 1 && <Row label="Name"><Text label="Room name" value={room.name} onChange={(v) => patch('Rename room', (r) => { r.name = v; })} /></Row>}
        {g && box && ids.length === 1 && (
          <p className={`note ${small ? 'warn' : ''}`}>
            {formatArea(g.area, units)}, about {formatLength(box.maxX - box.minX, units)} by {formatLength(box.maxY - box.minY, units)}.
            {small ? ` A ${spec.label.toLowerCase()} is comfortable from ${formatArea(spec.minArea, units)}.` : ''}
          </p>
        )}
        <Button icon={<Armchair size={15} />} onClick={() => openDialog('furnish', { rooms: ids })}>Furnish this room</Button>
      </Section>
      <Section title="Finishes" id="room-finish">
        <FinishRow id="room.floor" label="Floor" value={room.floor} first={['tile', 'wood', 'stone', 'fabric', 'concrete']} onChange={(m) => patch('Change floor', (r) => { r.floor = m; })} />
        <FinishRow id="room.wall" label="Walls" value={room.wall} first={['paint', 'wallcovering', 'masonry', 'stone', 'tile']} onChange={(m) => patch('Change walls', (r) => { r.wall = m; })} />
        <FinishRow id="room.ceiling" label="Ceiling" value={room.ceiling} first={['paint', 'wood', 'concrete', 'wallcovering']} onChange={(m) => patch('Change ceiling', (r) => { r.ceiling = m; })} />
        <FinishRow id="room.accent" label="Feature wall" value={room.accent} none="None" first={['wallcovering', 'paint', 'stone', 'wood', 'masonry']} onChange={(m) => patch('Change feature wall', (r) => { r.accent = m; if (!r.accentWalls?.length && g) r.accentWalls = longest(g.faces); })} />
        {room.accent && g && ids.length === 1 && <RoomMap room={room} />}
      </Section>
      <Section title="Ceiling" id="room-ceiling">
        <SelectRow label="Design" value={c.style} options={CEILINGS} onChange={(v) => ceiling('Change ceiling design', (d) => { d.style = v; Object.assign(d, v === 'plain' || v === 'open' ? { drop: 0, border: 0 } : v === 'beams' ? { drop: 0.16, border: 0.14 } : v === 'slats' ? { drop: 0.06, border: 0.05 } : v === 'coffer' ? { drop: 0.16, border: 0.22 } : { drop: 0.15, border: 0.5, strip: true }); })} />
        {c.style !== 'plain' && c.style !== 'open' && (
          <>
            <LengthRow label="Drop" value={c.drop} min={0.03} max={0.6} mm onChange={(v) => ceiling('Change drop', (d) => { d.drop = v; }, 'drop')} />
            <LengthRow label={c.style === 'beams' || c.style === 'slats' ? 'Width of each' : 'Border'} value={c.border} min={0.02} max={1.5} mm onChange={(v) => ceiling('Change border', (d) => { d.border = v; }, 'border')} />
            <FinishRow id="room.cm" label="Material" value={c.material ?? room.ceiling} first={['wood', 'paint', 'metal']} onChange={(m) => ceiling('Change ceiling', (d) => { d.material = m; })} />
          </>
        )}
        {['tray', 'cove', 'coffer'].includes(c.style) && (
          <>
            <FinishRow id="room.ca" label="Centre" value={c.accent ?? room.ceiling} first={['paint', 'wallcovering', 'wood', 'special']} onChange={(m) => ceiling('Change ceiling centre', (d) => { d.accent = m; })} />
            <Toggle label="Hidden light strip" value={Boolean(c.strip)} onChange={(v) => ceiling('Light strip', (d) => { d.strip = v; })} />
          </>
        )}
        <Row label="Downlights"><Num label="Downlights" unit="int" value={c.downlights ?? 0} min={0} max={40} onChange={(v) => ceiling('Change downlights', (d) => { d.downlights = v; }, 'downlights')} /></Row>
      </Section>
      {lamps.length > 0 && (
        <Section title="Lamps in this room" id="room-lamps">
          <Toggle label={lit ? 'Switched on' : 'Switched off'} value={lit} onChange={(v) => edit(v ? 'Lamps on' : 'Lamps off', (p) => lamps.forEach((l) => { const e = get(p, l.id, 'item'); if (e?.light) e.light.on = v; }))} />
          <Row label="Colour of light"><Slider label="Colour of light" min={2200} max={6500} step={100} value={lamps[0]!.light!.kelvin} show={(v) => `${v} K`} onChange={(v) => edit('Change lamp colour', (p) => lamps.forEach((l) => { const e = get(p, l.id, 'item'); if (e?.light) e.light.kelvin = v; }), { key: `kelvin:${room.id}` })} /></Row>
          <p className="note"><Lightbulb size={13} style={{ verticalAlign: -2 }} /> {lamps.length} {lamps.length === 1 ? 'lamp gives' : 'lamps give'} {lamps.reduce((s, e) => s + (e.light!.on ? e.light!.lumens : 0), 0).toLocaleString('en-IN')} lumens.</p>
        </Section>
      )}
      <Section title="Tiles, panels and skirting" id="room-dado" start={Boolean(room.dado)}>
        <LengthRow label="Tiled up to" value={room.dado ?? 0} min={0} max={6} onChange={(v) => patch('Change tile height', (r) => { r.dado = v; r.dadoMaterial ??= 'tile-white'; }, 'dado')} />
        {Boolean(room.dado) && <FinishRow id="room.dado" label="Tile or panel" value={room.dadoMaterial} first={['tile', 'stone', 'wallcovering', 'wood']} onChange={(m) => patch('Change tiles', (r) => { r.dadoMaterial = m; })} />}
        <LengthRow label="Skirting" value={room.skirting ?? 0.1} min={0} max={0.4} mm onChange={(v) => patch('Change skirting', (r) => { r.skirting = v; }, 'skirting')} />
        {(room.skirting ?? 0.1) > 0 && <FinishRow id="room.skirt" label="Skirting finish" value={room.skirtingMaterial} none="Matches the floor" first={['wood', 'stone', 'paint']} onChange={(m) => patch('Change skirting', (r) => { r.skirtingMaterial = m; })} />}
      </Section>
      <Section title="Height and air" id="room-open" start={Boolean(room.open)}>
        <SelectRow label="Opens to" value={room.open ?? 'none'} options={[['none', 'Nothing, a normal room'], ['below', 'The room below'], ['sky', 'The sky, a courtyard']]} onChange={(v) => patch('Change openness', (r) => { if (v === 'none') delete r.open; else r.open = v; })} />
        <Row label="People"><Num label="People" unit="int" value={room.occupants ?? (spec.habitable ? 2 : 0)} min={0} max={60} onChange={(v) => patch('Change people', (r) => { r.occupants = v; }, 'people')} /></Row>
      </Section>
    </>
  );
}

const longest = (faces: { wallId: Id; side: string; p0: { x: number; y: number }; p1: { x: number; y: number } }[]): Id[] => {
  const f = faces.filter((q) => q.side !== 'cap').sort((a, b) => Math.hypot(b.p1.x - b.p0.x, b.p1.y - b.p0.y) - Math.hypot(a.p1.x - a.p0.x, a.p1.y - a.p0.y))[0];
  return f ? [f.wallId] : [];
};

/** Small map of the room. Clicking a wall makes it a feature wall, or plain again. */
function RoomMap({ room }: { room: Room }) {
  const project = useStore((s) => s.project);
  const lg = levelGeom(project, room.levelId);
  const g = lg.rooms.find((r) => r.room?.id === room.id);
  if (!g) return null;
  const b = bounds(g.region.outer);
  const W = 250;
  const H = 118;
  const k = Math.min((W - 28) / (b.maxX - b.minX), (H - 28) / (b.maxY - b.minY));
  const x = (v: number): number => W / 2 + (v - (b.minX + b.maxX) / 2) * k;
  const y = (v: number): number => H / 2 - (v - (b.minY + b.maxY) / 2) * k;
  const toggle = (id: Id): void => edit('Change feature wall', (p) => {
    const r = get(p, room.id, 'room')!;
    const on = r.accentWalls ?? [];
    r.accentWalls = on.includes(id) ? on.filter((q) => q !== id) : [...on, id];
  });
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block', background: 'var(--sunk)', borderRadius: 5 }} role="group" aria-label="Walls of this room">
        <path d={`M${g.region.outer.map((p) => `${x(p.x)} ${y(p.y)}`).join('L')}Z`} fill="var(--raise)" />
        {g.faces.filter((f) => f.side !== 'cap').map((f, i) => {
          const on = room.accentWalls?.includes(f.wallId);
          return (
            <g key={i} role="button" tabIndex={0} aria-pressed={on} aria-label={`Wall ${i + 1}`} style={{ cursor: 'pointer' }} onClick={() => toggle(f.wallId)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') toggle(f.wallId); }}>
              <line x1={x(f.p0.x)} y1={y(f.p0.y)} x2={x(f.p1.x)} y2={y(f.p1.y)} stroke={on ? 'var(--pick)' : 'var(--line-2)'} strokeWidth={on ? 6 : 4} strokeLinecap="square" />
              <line x1={x(f.p0.x)} y1={y(f.p0.y)} x2={x(f.p1.x)} y2={y(f.p1.y)} stroke="transparent" strokeWidth={16} />
            </g>
          );
        })}
      </svg>
      <p className="note" style={{ marginTop: 4 }}>Click a wall to put the feature finish on it.</p>
    </div>
  );
}

