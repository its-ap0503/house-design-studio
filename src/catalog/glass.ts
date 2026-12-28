import type { MaterialRef, Project } from '@/model/types';
import { material } from './materials';

/** How a glass treats warmth and light. */
export interface GlassFacts {
  /** Heat transfer with its frame, W/m2K. */
  u: number;
  /** Share of the sun's heat and of daylight that comes through. */
  heat: number;
  light: number;
}

/** Usual values for 6 mm panes, and for two panes with a 12 mm gap. */
const KNOWN: Record<string, GlassFacts> = {
  glass: { u: 5.7, heat: 0.82, light: 0.88 },
  'glass-grey': { u: 5.7, heat: 0.6, light: 0.44 },
  'glass-bronze': { u: 5.7, heat: 0.62, light: 0.53 },
  'glass-blue': { u: 5.7, heat: 0.61, light: 0.57 },
  'glass-amber': { u: 5.7, heat: 0.66, light: 0.55 },
  'glass-frosted': { u: 5.7, heat: 0.76, light: 0.74 },
  'glass-double': { u: 2.9, heat: 0.7, light: 0.78 },
  'glass-cool': { u: 1.9, heat: 0.3, light: 0.52 },
};

export function glassFacts(ref: MaterialRef, project?: Project): GlassFacts {
  const known = KNOWN[ref];
  if (known) return known;
  // A glass of the user's own: the darker its colour, the less comes through.
  const c = material(ref, project).color;
  const tone = [1, 3, 5].reduce((s, i) => s + parseInt(c.slice(i, i + 2), 16), 0) / 765;
  return { u: 5.7, heat: 0.45 + 0.37 * tone, light: 0.88 * tone ** 1.6 };
}
