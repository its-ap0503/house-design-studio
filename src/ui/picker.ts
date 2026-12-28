import { create } from 'zustand';
import type { MaterialCategory, MaterialRef } from '@/model/types';

/** The finish that is being chosen, shown in a panel next to the properties. */
export interface Picking {
  /** Tells one choice from another, so that a second click closes it. */
  id: string;
  title: string;
  value: MaterialRef;
  apply: (ref: MaterialRef) => void;
  /** Kinds of material to offer first. */
  first?: MaterialCategory[];
  y: number;
}

export const usePicker = create<{ now: Picking | null }>()(() => ({ now: null }));
export const closePicker = (): void => usePicker.setState({ now: null });
export function openPicker(p: Picking): void {
  usePicker.setState((s) => ({ now: s.now?.id === p.id ? null : p }));
}
