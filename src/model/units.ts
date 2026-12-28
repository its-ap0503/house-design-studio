import type { CurrencyCode, UnitSystem } from './types';

const FT = 0.3048;
const IN = 0.0254;

/** 3.6 becomes `3.60 m`, or `11′ 10″` in imperial. */
export function formatLength(m: number, units: UnitSystem = 'metric', opts: { bare?: boolean; mm?: boolean } = {}): string {
  if (!Number.isFinite(m)) return '';
  if (units === 'imperial') return feetInches(m);
  if (opts.mm) return `${Math.round(m * 1000)}${opts.bare ? '' : ' mm'}`;
  const s = (Math.round(m * 1000) / 1000).toFixed(Math.abs(m * 100 - Math.round(m * 100)) > 0.049 ? 3 : 2);
  return opts.bare ? s : `${s} m`;
}

/** Sizes of parts in millimetres, or in inches where those are used. */
export function formatSmall(m: number, units: UnitSystem = 'metric', opts: { bare?: boolean } = {}): string {
  if (units === 'imperial') return `${Math.round((m / IN) * 2) / 2}${opts.bare ? '″' : ' in'}`;
  return `${Math.round(m * 1000)}${opts.bare ? '' : ' mm'}`;
}

export function feetInches(m: number): string {
  const sign = m < 0 ? '-' : '';
  let halves = Math.round((Math.abs(m) / IN) * 2);
  const ft = Math.floor(halves / 24);
  halves -= ft * 24;
  const inch = Math.floor(halves / 2);
  const half = halves % 2 ? '½' : '';
  if (!ft) return `${sign}${inch || !half ? inch : ''}${half}″`;
  return `${sign}${ft}′${inch || half ? ` ${inch || !half ? inch : ''}${half}″` : ''}`;
}

/** Reads `3.2`, `320cm`, `3200 mm`, `10'6"`, `10 ft 6 in` or `10-6` (feet and inches). Plain numbers follow the project's units. */
export function parseLength(text: string, units: UnitSystem = 'metric'): number | null {
  const s = text.trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”“]/g, '"').replace(/½/g, '.5').replace(/,/g, '');
  if (!s) return null;
  const sum = /^([^+*/()]+)([+*/])([^+*/()]+)$/.exec(s);
  if (sum) {
    const a = parseLength(sum[1]!, units);
    if (a === null) return null;
    if (sum[2] === '+') {
      const b = parseLength(sum[3]!, units);
      return b === null ? null : a + b;
    }
    const b = Number(sum[3]);
    return Number.isFinite(b) && b !== 0 ? (sum[2] === '*' ? a * b : a / b) : null;
  }
  const metric = /^(-?\d*\.?\d+)\s*(mm|cm|m)$/.exec(s);
  if (metric) return Number(metric[1]) * { mm: 0.001, cm: 0.01, m: 1 }[metric[2] as 'mm' | 'cm' | 'm'];
  const feet = /^(-?)(?:(\d*\.?\d+)\s*(?:'|ft|feet|-))?\s*(?:(\d*\.?\d+)\s*(?:"|''|in|inch|inches)?)?$/.exec(s);
  const bare = /^-?\d*\.?\d+$/.test(s);
  if (bare) return units === 'imperial' ? Number(s) * FT : Number(s);
  if (feet && (feet[2] || feet[3])) return (feet[1] ? -1 : 1) * ((Number(feet[2] ?? 0) || 0) * FT + (Number(feet[3] ?? 0) || 0) * IN);
  return null;
}

export function formatArea(m2: number, units: UnitSystem = 'metric', digits = 1): string {
  return units === 'imperial' ? `${Math.round(m2 / (FT * FT)).toLocaleString('en-IN')} sq ft` : `${m2.toFixed(digits)} m²`;
}

const MONEY: Record<CurrencyCode, { locale: string; perInr: number }> = {
  INR: { locale: 'en-IN', perInr: 1 },
  USD: { locale: 'en-US', perInr: 0.0113 },
  EUR: { locale: 'en-IE', perInr: 0.0098 },
  GBP: { locale: 'en-GB', perInr: 0.0085 },
  AED: { locale: 'en-AE', perInr: 0.0415 },
  AUD: { locale: 'en-AU', perInr: 0.0172 },
  CAD: { locale: 'en-CA', perInr: 0.0158 },
  SGD: { locale: 'en-SG', perInr: 0.0147 },
};

/** Rates are kept in rupees; other currencies use a fixed, rough conversion that the user can override per rate. */
export const fromInr = (inr: number, c: CurrencyCode): number => inr * MONEY[c].perInr;
export const toInr = (x: number, c: CurrencyCode): number => x / MONEY[c].perInr;

export function formatMoney(inr: number, c: CurrencyCode = 'INR', opts: { short?: boolean } = {}): string {
  const x = fromInr(inr, c);
  if (opts.short && c === 'INR') {
    if (Math.abs(x) >= 1e7) return `₹${(x / 1e7).toFixed(2)} crore`;
    if (Math.abs(x) >= 1e5) return `₹${(x / 1e5).toFixed(1)} lakh`;
  }
  return new Intl.NumberFormat(MONEY[c].locale, { style: 'currency', currency: c, maximumFractionDigits: Math.abs(x) < 100 ? 2 : 0, notation: opts.short && Math.abs(x) >= 1e6 ? 'compact' : 'standard' }).format(x);
}

const MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function dayToDate(day: number): { month: number; date: number; label: string } {
  let d = Math.max(1, Math.min(365, Math.round(day)));
  let m = 0;
  while (d > MONTHS[m]!) d -= MONTHS[m++]!;
  return { month: m, date: d, label: `${d} ${NAMES[m]}` };
}

export function formatHour(h: number): string {
  const m = Math.round(h * 60);
  const hh = Math.floor(m / 60) % 24;
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(m % 60).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
}
