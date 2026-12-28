import type { Facade, Id, Project, ProjectSettings, Vec2 } from '@/model/types';

export type Topic = 'cost' | 'areas' | 'daylight' | 'sun' | 'comfort' | 'sound' | 'ease' | 'vastu' | 'energy' | 'water' | 'carbon';
export type FindingTone = 'bad' | 'warn' | 'info' | 'good';

/** A change that the user can let the app make. */
export interface Fix {
  label: string;
  /** Properties to set on members of the house. */
  set?: { id: Id; to: Record<string, unknown> }[];
  settings?: Partial<ProjectSettings>;
  facade?: Partial<Facade>;
}

/** Something worth knowing about the house, in plain words. */
export interface Finding {
  topic: Topic;
  tone: FindingTone;
  title: string;
  text: string;
  /** Where the number comes from. */
  rule?: string;
  /** What it is about: these are lit up on the plan. */
  ids: Id[];
  levelId?: Id;
  at?: Vec2;
  fix?: Fix;
  /** Rupees that the change saves. */
  saves?: number;
}

const RANK: Record<FindingTone, number> = { bad: 0, warn: 1, info: 2, good: 3 };
export const byTone = (a: Finding, b: Finding): number => RANK[a.tone] - RANK[b.tone];

/** Makes the change of a fix on a project that may be written to. */
export function applyFix(p: Project, fix: Fix): void {
  for (const { id, to } of fix.set ?? []) {
    const e = p.entities[id];
    if (!e || e.locked) continue;
    Object.assign(e, to);
    if ('auto' in e) delete e.auto;
  }
  if (fix.settings) Object.assign(p.settings, fix.settings);
  if (fix.facade) Object.assign(p.facade, fix.facade);
}

/** `Kitchen, Study and Bath`. */
export function listed(names: readonly string[], most = 4): string {
  const seen = [...new Set(names)];
  if (seen.length > most) return `${seen.slice(0, most - 1).join(', ')} and ${seen.length - most + 1} more`;
  return seen.length < 2 ? (seen[0] ?? '') : `${seen.slice(0, -1).join(', ')} and ${seen[seen.length - 1]!}`;
}
