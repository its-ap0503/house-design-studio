import { useEffect, useRef } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, Copy, FlipHorizontal2, Group, Lock, LockOpen,
  RotateCw, Trash2, Ungroup, X,
} from 'lucide-react';
import { itemDef } from '@/catalog/items';
import { entityName } from '@/model/create';
import type { Entity, EntityKind, Id } from '@/model/types';
import { alignSelected, duplicateSelected, flipSelected, groupSelected, joinWalls, removeSelected, rotateSelected, setFlag, ungroupSelected } from '@/store/actions';
import { edit, setState, useStore } from '@/store/store';
import { plural } from '../fields';
import { Button, IconButton, Section } from '../kit';
import { closePicker, usePicker } from '../picker';
import { BeamPanel, ColumnPanel, DimensionPanel, FootingPanel, OpeningPanel, RailingPanel, RoofPanel, SectionPanel, ServicePanel, SlabPanel, StairPanel, TextPanel, UnderlayPanel, WallPanel } from './BuildPanels';
import { HousePanel } from './HousePanel';
import { ItemPanel } from './ItemPanel';
import { MaterialBrowser } from './Materials';
import { RoomPanel } from './RoomPanel';

const PLURAL: Record<EntityKind, [string, string]> = {
  wall: ['wall', 'walls'], opening: ['opening', 'openings'], room: ['room', 'rooms'], slab: ['surface', 'surfaces'], roof: ['roof', 'roofs'], stair: ['stair', 'stairs'], column: ['column', 'columns'], beam: ['beam', 'beams'], footing: ['footing', 'footings'],
  item: ['piece', 'pieces'], railing: ['railing', 'railings'], dimension: ['dimension', 'dimensions'], text: ['note', 'notes'], section: ['section line', 'section lines'], underlay: ['plan image', 'plan images'], service: ['service point', 'service points'],
};

function Panel({ ids, first }: { ids: Id[]; first: Entity }) {
  switch (first.kind) {
    case 'room': return <RoomPanel ids={ids} room={first} />;
    case 'wall': return <WallPanel ids={ids} wall={first} />;
    case 'opening': return <OpeningPanel ids={ids} opening={first} />;
    case 'item': return <ItemPanel ids={ids} item={first} />;
    case 'slab': return <SlabPanel ids={ids} slab={first} />;
    case 'roof': return <RoofPanel ids={ids} roof={first} />;
    case 'stair': return <StairPanel ids={ids} stair={first} />;
    case 'column': return <ColumnPanel ids={ids} column={first} />;
    case 'beam': return <BeamPanel ids={ids} beam={first} />;
    case 'footing': return <FootingPanel ids={ids} footing={first} />;
    case 'railing': return <RailingPanel ids={ids} railing={first} />;
    case 'dimension': return <DimensionPanel ids={ids} dimension={first} />;
    case 'text': return <TextPanel key={first.id} ids={ids} text={first} />;
    case 'section': return <SectionPanel ids={ids} section={first} />;
    case 'underlay': return <UnderlayPanel ids={ids} underlay={first} />;
    case 'service': return <ServicePanel ids={ids} service={first} />;
  }
}

export function Properties() {
  const width = useStore((s) => s.prefs.rightWidth);
  const entities = useStore((s) => s.project.entities);
  const selection = useStore((s) => s.selection);
  const list = selection.map((id) => entities[id]).filter((e): e is Entity => Boolean(e));
  const key = selection.join();
  useEffect(() => closePicker, [key]);
  return (
    <aside className="side right" style={{ width }} aria-label="Properties">
      <div className="scroll">{list.length ? <Selected list={list} /> : <HousePanel />}</div>
    </aside>
  );
}

function Selected({ list }: { list: Entity[] }) {
  const project = useStore((s) => s.project);
  const first = list[0]!;
  const one = list.length === 1;
  const kinds = new Map<EntityKind, Entity[]>();
  for (const e of list) kinds.set(e.kind, [...(kinds.get(e.kind) ?? []), e]);
  const same = kinds.size === 1 && (first.kind !== 'item' || list.every((e) => e.kind === 'item' && e.type === first.type));
  const locked = list.every((e) => e.locked);
  const grouped = !one && list.every((e) => e.groupId && e.groupId === first.groupId);
  const movable = first.kind !== 'room';
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const go = (): void => {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLTextAreaElement>('[data-focus-name]') ?? name.current;
        el?.focus();
        el?.select();
      });
    };
    window.addEventListener('focus-name', go);
    return () => window.removeEventListener('focus-name', go);
  }, []);
  const title = one ? entityName(project, first.id) : [...kinds].map(([k, v]) => plural(v.length, ...PLURAL[k])).join(', ');
  const kind = one ? (first.kind === 'item' ? (itemDef(first.type)?.group ?? 'Piece') : first.kind === 'room' ? 'Room' : null) : null;
  return (
    <>
      <div className="head" style={{ flexWrap: 'wrap', rowGap: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {one ? (
            <input ref={name} key={first.id} className="name-input" aria-label="Name" defaultValue={title} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = title; e.currentTarget.blur(); } }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== title) edit('Rename', (p) => { p.entities[first.id]!.name = v; }); }} />
          ) : <h2>{title}</h2>}
          {kind && <p>{kind}</p>}
        </div>
        <IconButton icon={<X size={16} />} label="Clear selection" keys="Esc" onClick={() => setState({ selection: [] })} />
        {movable && (
          <div style={{ display: 'flex', gap: 1, width: '100%', margin: '0 -6px' }}>
            <IconButton icon={<Copy size={16} />} label="Duplicate" keys="Ctrl+D" onClick={duplicateSelected} />
            <IconButton icon={<RotateCw size={16} />} label="Turn a quarter" keys="R" onClick={() => rotateSelected(-90)} />
            <IconButton icon={<FlipHorizontal2 size={16} />} label="Mirror" onClick={() => flipSelected('x')} />
            <IconButton icon={locked ? <Lock size={16} /> : <LockOpen size={16} />} label={locked ? 'Unlock' : 'Lock in place'} active={locked} onClick={() => setFlag('locked', !locked)} />
            {!one && <IconButton icon={grouped ? <Ungroup size={16} /> : <Group size={16} />} label={grouped ? 'Ungroup' : 'Group'} keys="Ctrl+G" onClick={grouped ? ungroupSelected : groupSelected} />}
            <span style={{ flex: 1 }} />
            <IconButton icon={<Trash2 size={16} />} label="Delete" keys="Del" onClick={removeSelected} />
          </div>
        )}
      </div>
      {!one && list.filter((e) => e.kind !== 'opening').length > 1 && movable && (
        <Section title="Line up" id="align">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 1, margin: '0 -6px' }}>
            {([['left', 'Left edges', AlignStartVertical], ['centre', 'Middles, side to side', AlignCenterVertical], ['right', 'Right edges', AlignEndVertical], ['top', 'Top edges', AlignStartHorizontal], ['middle', 'Middles, up and down', AlignCenterHorizontal], ['bottom', 'Bottom edges', AlignEndHorizontal], ['spread-x', 'Space evenly across', AlignHorizontalSpaceAround], ['spread-y', 'Space evenly up and down', AlignVerticalSpaceAround]] as const).map(([how, label, Icon]) => <IconButton key={how} icon={<Icon size={16} />} label={label} onClick={() => alignSelected(how)} />)}
          </div>
          {kinds.size === 1 && first.kind === 'wall' && list.length === 2 && <Button small onClick={joinWalls}>Join into one wall</Button>}
        </Section>
      )}
      {locked && <p className="note" style={{ padding: '10px 14px' }}>Locked. Unlock it to change or move it.</p>}
      {same ? <Panel key={first.kind === 'item' ? first.type : first.kind} ids={list.map((e) => e.id)} first={first} /> : (
        <Section title="Pick out" id="pick-out">
          {[...kinds].map(([k, v]) => <Button key={k} small onClick={() => setState({ selection: v.map((e) => e.id) })}>Only the {plural(v.length, ...PLURAL[k])}</Button>)}
        </Section>
      )}
    </>
  );
}

/** Materials for the finish that is being changed, beside the properties. */
export function PickerPanel() {
  const now = usePicker((s) => s.now);
  const right = useStore((s) => s.prefs.rightWidth);
  useEffect(() => {
    if (!now) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closePicker();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [now]);
  if (!now) return null;
  return (
    <div className="picker" style={{ right: right + 8 }} role="dialog" aria-label={now.title}>
      <header>
        <b>{now.title}</b>
        <IconButton small icon={<X size={15} />} label="Close" keys="Esc" onClick={closePicker} />
      </header>
      <MaterialBrowser key={now.id} value={now.value} first={now.first} pick={(ref) => { now.apply(ref); usePicker.setState((s) => (s.now ? { now: { ...s.now, value: ref } } : s)); }} />
    </div>
  );
}
