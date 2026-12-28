import { useEffect, useReducer } from 'react';
import { material, swatch } from '@/catalog/materials';
import { hexToRgb } from '@/catalog/colour';
import { onTiles, tileUrl } from '@/drawings/tiles';
import type { MaterialRef, Project } from '@/model/types';
import { getState } from '@/store/store';

const BASE = import.meta.env.BASE_URL;

/** Rendered pictures that ship with the app. */
export const itemPicture = (key: string): string => `${BASE}pictures/items/${key}.webp`;
export const openingPicture = (id: string): string => `${BASE}pictures/openings/${id}.webp`;
export const interiorPicture = (id: string): string => `${BASE}pictures/interiors/${id}.webp`;
export const designPicture = (id: string): string => `${BASE}pictures/designs/${id}.webp`;

/** Background for a small sample of a material: its texture once that is ready, its colour until then. */
export function swatchStyle(ref: MaterialRef, project: Pick<Project, 'materials'> = getState().project): React.CSSProperties {
  const m = material(ref, project);
  const colour = swatch(m);
  if (m.category === 'paint') {
    const [, , finish] = ref.split(':');
    const light = finish === 'gloss' ? 0.55 : finish === 'satin' ? 0.28 : finish === 'eggshell' ? 0.12 : 0;
    return { background: light ? `linear-gradient(135deg, rgb(255 255 255 / ${light}) 0%, rgb(255 255 255 / 0) 42%), ${colour}` : colour };
  }
  if (m.category === 'metal') {
    const [r, g, b] = hexToRgb(m.color).map((c) => Math.round(c * 255));
    return { background: `linear-gradient(125deg, rgb(${r} ${g} ${b}) 0%, color-mix(in srgb, ${m.color} 45%, white) 32%, rgb(${r} ${g} ${b}) 55%, color-mix(in srgb, ${m.color} 70%, black) 100%)` };
  }
  if (m.category === 'glass') return { background: `linear-gradient(135deg, rgb(255 255 255 / 0.85) 0%, color-mix(in srgb, ${m.color} 60%, white) 45%, ${m.color} 100%)` };
  const url = tileUrl(m);
  return url ? { backgroundImage: `url(${url})`, backgroundColor: colour } : { background: colour };
}

/** Draws the component again when more material pictures have been made. */
export function useSwatches(): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onTiles(tick), []);
}
