import { ITEMS } from './index';
import type { ItemDef, ItemGroup, OptionValue } from './kit';

/** One thing to choose in the furniture library: a type in one of its main styles. */
export interface Variant {
  /** Also the name of its picture. */
  key: string;
  type: string;
  group: ItemGroup;
  name: string;
  /** Style, when the type comes in several. */
  style?: string;
  options?: Record<string, OptionValue>;
  search: string;
}

/** The option that changes a type the most, tried in this order. */
const MAIN = ['style', 'shape', 'kind', 'uppers', 'doors', 'arms', 'side', 'sides', 'mirror', 'base', 'drawers', 'bowl'];

export const mainOption = (d: ItemDef): string | undefined => MAIN.find((k) => d.options?.[k]?.type === 'choice');

export function variantsOf(d: ItemDef): Variant[] {
  const k = mainOption(d);
  const o = k ? d.options![k]! : undefined;
  const words = `${d.name} ${d.group} ${(d.tags ?? []).join(' ')}`.toLowerCase();
  if (!k || o?.type !== 'choice') return [{ key: d.id, type: d.id, group: d.group, name: d.name, search: words }];
  // The default comes first and carries no option, so that a plain search finds the usual one.
  const list = [...o.choices].sort((a, b) => Number(b[0] === o.value) - Number(a[0] === o.value));
  return list.map(([v, label]) => ({ key: `${d.id}-${v}`, type: d.id, group: d.group, name: d.name, style: label, options: { [k]: v }, search: `${words} ${label.toLowerCase()}` }));
}

export const VARIANTS: readonly Variant[] = ITEMS.flatMap(variantsOf);
export const GROUPS: readonly ItemGroup[] = [...new Set(ITEMS.map((d) => d.group))];
