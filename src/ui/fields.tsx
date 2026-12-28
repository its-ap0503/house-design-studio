import type { Draft } from 'immer';
import { useMemo } from 'react';
import { material } from '@/catalog/materials';
import { get } from '@/model/edit';
import type { EntityKind, EntityOf, Id, MaterialCategory, MaterialRef } from '@/model/types';
import { edit, getState, useStore } from '@/store/store';
import { Num, Row, Select } from './kit';
import { swatchStyle, useSwatches } from './pictures';
import { openPicker, usePicker } from './picker';

/** Changes the same thing on every selected entity of one kind. */
export function usePatch<K extends EntityKind>(ids: readonly Id[], kind: K): (label: string, f: (e: Draft<EntityOf<K>>) => void, key?: string) => void {
  return useMemo(() => (label, f, key) => edit(label, (p) => {
    for (const id of ids) {
      const e = get(p, id, kind);
      if (!e || e.locked) continue;
      f(e as Draft<EntityOf<K>>);
      // What is changed by hand is kept when the structure is set out again.
      if ('auto' in e) delete e.auto;
    }
  }, { key: key && `${key}:${ids.join()}` }), [ids, kind]);
}

export function LengthRow({ label, value, onChange, min, max, mm, tip, step }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; mm?: boolean; tip?: string; step?: number }) {
  return (
    <Row label={label} tip={tip}>
      <Num label={label} value={value} onChange={onChange} unit={mm ? 'mm' : 'length'} min={min} max={max} step={step} />
    </Row>
  );
}

export function SelectRow<T extends string>({ label, value, options, onChange, tip }: { label: string; value: T; options: Parameters<typeof Select<T>>[0]['options']; onChange: (v: T) => void; tip?: string }) {
  return (
    <Row label={label} tip={tip}>
      <Select label={label} value={value} options={options} onChange={onChange} />
    </Row>
  );
}

/** Shows a finish and opens the material panel when pressed. */
export function FinishRow({ id, label, value, onChange, first, none }: { id: string; label: string; value: MaterialRef | undefined; onChange: (ref: MaterialRef) => void; first?: MaterialCategory[]; none?: string }) {
  useSwatches();
  const project = useStore((s) => s.project);
  const open = usePicker((s) => s.now?.id === id);
  const ref = value?.startsWith('facade:') ? project.facade[value.slice(7) as keyof typeof project.facade] : value;
  return (
    <Row label={label}>
      <button type="button" className="finish" aria-expanded={open} style={open ? { borderColor: 'var(--accent)' } : undefined}
        onClick={(e) => openPicker({ id, title: label, value: ref ?? '', apply: onChange, first, y: e.currentTarget.getBoundingClientRect().top })}>
        <i style={ref ? swatchStyle(ref, project) : { background: 'transparent' }} />
        <span>{ref ? material(ref, project).name : (none ?? 'Not set')}</span>
      </button>
    </Row>
  );
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const project = () => getState().project;
