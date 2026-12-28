import type { Project } from '@/model/types';

/** Climate zones of the Indian energy code. Places abroad are put into the one that is most like them. */
export type ClimateZone = 'composite' | 'hot-dry' | 'warm-humid' | 'temperate' | 'cold';

export const ZONES: readonly { value: ClimateZone; label: string; text: string }[] = [
  { value: 'composite', label: 'Composite', text: 'Hot summer, humid monsoon and a cool winter' },
  { value: 'hot-dry', label: 'Hot and dry', text: 'Very hot days, cooler nights and little rain' },
  { value: 'warm-humid', label: 'Warm and humid', text: 'Warm and damp all year' },
  { value: 'temperate', label: 'Temperate', text: 'Mild all year' },
  { value: 'cold', label: 'Cold', text: 'Heating matters more than cooling' },
];

export interface Climate {
  zone: ClimateZone;
  /** Air on a hot summer afternoon and on a cold winter morning, °C. */
  hot: number;
  cool: number;
  /** Sunshine on a flat square metre on an average day, kWh. */
  sun: number;
  /** Rain in a year, mm. */
  rain: number;
  /** How warm the year is: degrees above 24 °C added up over all days. */
  warmth: number;
  /** Kilograms of CO2 for a kilowatt hour from the grid. */
  grid: number;
  /** What building costs compared with Delhi. */
  price: number;
}

const C = (zone: ClimateZone, hot: number, cool: number, sun: number, rain: number, warmth: number, price = 0.92, grid = 0.675): Climate => ({ zone, hot, cool, sun, rain, warmth, grid, price });

/**
 * Typical values, rounded: long-term means of temperature, rain and sunshine. The Indian grid figure is the weighted average for 2025-26 from the
 * CO2 database of the Central Electricity Authority, version 22. Price levels are rough guesses from published costs per square foot.
 */
const CLIMATES: Record<string, Climate> = {
  Agra: C('composite', 43, 6, 5.2, 690, 1500), Ahmedabad: C('hot-dry', 42, 12, 5.5, 800, 1750, 0.95), Amritsar: C('composite', 42, 3, 5, 680, 1150), Bengaluru: C('temperate', 34, 15, 5.3, 970, 420, 1),
  Bhopal: C('composite', 41, 10, 5.3, 1120, 1150), Bhubaneswar: C('warm-humid', 38, 14, 4.9, 1480, 1350), Chandigarh: C('composite', 41, 5, 5, 1060, 1150, 0.96), Chennai: C('warm-humid', 39, 20, 5.3, 1400, 1800, 0.97),
  Coimbatore: C('warm-humid', 37, 19, 5.4, 650, 1050), Dehradun: C('composite', 37, 5, 4.8, 2070, 650), Goa: C('warm-humid', 34, 20, 5.3, 2900, 1250, 1.02), Guwahati: C('warm-humid', 34, 11, 4.4, 1700, 750, 0.98),
  Hyderabad: C('composite', 41, 14, 5.4, 820, 1250, 0.95), Indore: C('composite', 41, 10, 5.4, 980, 1050), Jaipur: C('composite', 42, 8, 5.5, 600, 1400), Jodhpur: C('hot-dry', 42, 9, 5.8, 360, 1650),
  Kochi: C('warm-humid', 34, 23, 5.2, 3000, 1350, 1), Kolkata: C('warm-humid', 37, 13, 4.7, 1700, 1350, 0.95), Lucknow: C('composite', 42, 8, 5, 1000, 1300), Mumbai: C('warm-humid', 35, 18, 5, 2350, 1350, 1.25),
  Mysuru: C('temperate', 35, 16, 5.3, 800, 560), Nagpur: C('composite', 44, 12, 5.2, 1100, 1450), Nashik: C('composite', 39, 10, 5.4, 750, 800), 'New Delhi': C('composite', 43, 6, 5.1, 780, 1450, 1),
  Patna: C('composite', 41, 9, 4.9, 1130, 1250), Pune: C('warm-humid', 38, 11, 5.4, 740, 750, 0.97), Raipur: C('composite', 43, 12, 5.1, 1250, 1300), Ranchi: C('composite', 39, 9, 5, 1400, 750),
  Shimla: C('cold', 27, -1, 4.8, 1500, 20, 1.1), Srinagar: C('cold', 32, -4, 4.4, 710, 90, 1.05), Surat: C('hot-dry', 38, 15, 5.4, 1200, 1450, 0.95), Thiruvananthapuram: C('warm-humid', 34, 23, 5.4, 1800, 1300, 1),
  Udaipur: C('hot-dry', 40, 8, 5.7, 640, 1050), Varanasi: C('composite', 43, 9, 5, 1050, 1350), Visakhapatnam: C('warm-humid', 36, 18, 5.2, 1100, 1450),
  Kathmandu: C('temperate', 30, 2, 4.7, 1500, 120, 1.05, 0.02), Colombo: C('warm-humid', 32, 23, 5, 2400, 1350, 1.3, 0.55), Dhaka: C('warm-humid', 36, 13, 4.6, 2100, 1150, 0.95, 0.6),
  Dubai: C('hot-dry', 43, 14, 5.9, 95, 2300, 3.6, 0.4), Singapore: C('warm-humid', 33, 24, 4.5, 2350, 1350, 7.5, 0.41), London: C('cold', 29, -1, 2.8, 600, 10, 9.5, 0.18), 'New York': C('cold', 32, -8, 4, 1200, 180, 10, 0.29),
  'San Francisco': C('temperate', 28, 5, 4.9, 580, 10, 12, 0.2), Toronto: C('cold', 31, -15, 3.8, 830, 90, 8.5, 0.05), Sydney: C('temperate', 33, 7, 4.7, 1200, 190, 7, 0.63), Melbourne: C('temperate', 34, 4, 4.2, 650, 100, 7, 0.77),
  Berlin: C('cold', 30, -9, 2.9, 570, 20, 9, 0.35), Paris: C('cold', 31, -3, 3.2, 640, 30, 9, 0.05), Tokyo: C('temperate', 34, 1, 3.8, 1500, 330, 7.5, 0.43), Johannesburg: C('temperate', 30, 3, 5.5, 710, 40, 2.4, 0.9),
};

/** The climate of a place, or a guess from how far it lies from the equator. */
export function climateOf(project: Pick<Project, 'settings'>): Climate {
  const { name, lat } = project.settings.place;
  const known = CLIMATES[name];
  if (known) return known;
  const a = Math.abs(lat);
  const sun = Math.max(2.4, 5.6 - Math.max(0, a - 20) * 0.075);
  if (a < 14) return C('warm-humid', 35, 21, sun, 1600, 1300);
  if (a < 30) return C('composite', 41, 9, sun, 900, 1200);
  if (a < 42) return C('temperate', 34, 2, sun, 800, 250);
  return C('cold', 30, -8, sun, 700, 30);
}
