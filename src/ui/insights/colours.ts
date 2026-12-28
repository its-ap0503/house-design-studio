/* Colours for amounts on the plan. Each scale is one hue. More heat is a stronger colour, and more light is always a brighter one, as in the room itself. */

export interface Scale {
  /** From nothing to most, for light and for dark paper. */
  light: readonly string[];
  dark: readonly string[];
}

/** Light and sunshine. */
export const LIGHT: Scale = {
  light: ['#8a8271', '#a39771', '#bcac6e', '#d2be68', '#e6cf65', '#f5df72', '#fff0a0'],
  dark: ['#2b2a27', '#463f2b', '#665929', '#8b7730', '#b39637', '#d9b644', '#fbe07a'],
};
/** Heat. */
export const HEAT: Scale = {
  light: ['#fbf3ef', '#fadfd2', '#f5bfa6', '#ec9776', '#db6d47', '#b8482a', '#872e17'],
  dark: ['#28282a', '#452f28', '#6c3a29', '#954a2e', '#be6038', '#e18155', '#f9b292'],
};

const parse = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

/** Colour at a share between 0 and 1 of the scale. */
export function scaleColour(stops: readonly string[], t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const [a, b] = [parse(stops[i]!), parse(stops[i + 1]!)];
  const k = x - i;
  return [0, 1, 2].map((c) => Math.round(a[c]! + (b[c]! - a[c]!) * k)) as [number, number, number];
}
export const css = ([r, g, b]: readonly number[]): string => `rgb(${r} ${g} ${b})`;
export const isDark = (): boolean => document.documentElement.dataset.theme === 'dark';
export const stopsOf = (s: Scale): readonly string[] => (isDark() ? s.dark : s.light);

/** Share of the scale for a daylight factor in percent: the eye judges light by its doubling. */
export const daylightShare = (df: number): number => Math.min(1, Math.max(0, Math.log2(1 + df * 2) / Math.log2(25)));
export const DAYLIGHT_TICKS = [0, 0.5, 1, 2, 4, 8, 12];
export const sunShare = (h: number): number => Math.min(1, h / 8);
export const SUN_TICKS = [0, 2, 4, 6, 8];
/** W/m2 to be cooled away. */
export const heatShare = (w: number): number => Math.min(1, Math.max(0, (w - 60) / 340));
export const HEAT_TICKS = [60, 145, 230, 315, 400];

/** Marks that say good or not. Each also comes with a word. */
export const MARK = {
  good: { light: '#cfe8da', dark: '#23513a' },
  fine: { light: '#e8f3ec', dark: '#22372c' },
  plain: { light: '#f3f4f5', dark: '#292d31' },
  warn: { light: '#fbe6c4', dark: '#4d3914' },
  bad: { light: '#f8d3cf', dark: '#572a26' },
} as const;
export type MarkTone = keyof typeof MARK;
export const markColour = (t: MarkTone): string => MARK[t][isDark() ? 'dark' : 'light'];
