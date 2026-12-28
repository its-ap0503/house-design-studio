import type { ServiceType, Vec2 } from '@/model/types';
import { type Prim, Sketch } from './prims';

export interface ServiceSpec {
  label: string;
  short: string;
  group: 'electrical' | 'water' | 'safety';
  /** Usual height above the floor, m. */
  z: number;
  /** Typical price of the point with its wires or pipes, INR. */
  cost: number;
  /** Electricity to plan for, W, as IS 732 and SP 30 suggest for points whose machine is not known. */
  watts?: number;
}

export const SERVICES: Record<ServiceType, ServiceSpec> = {
  socket: { label: 'Socket, 6 A', short: 'S', group: 'electrical', z: 0.3, cost: 950, watts: 100 },
  'socket-power': { label: 'Power socket, 16 A', short: 'P', group: 'electrical', z: 0.3, cost: 1450, watts: 1000 },
  switch: { label: 'Switch board', short: 'SB', group: 'electrical', z: 1.25, cost: 1250 },
  'light-point': { label: 'Light point', short: 'L', group: 'electrical', z: 2.4, cost: 850, watts: 10 },
  'fan-point': { label: 'Fan point', short: 'F', group: 'electrical', z: 2.7, cost: 950, watts: 60 },
  exhaust: { label: 'Exhaust fan', short: 'EF', group: 'electrical', z: 2.2, cost: 950, watts: 40 },
  'ac-point': { label: 'AC point, 20 A', short: 'AC', group: 'electrical', z: 2.2, cost: 2100, watts: 1800 },
  data: { label: 'Data point', short: 'D', group: 'electrical', z: 0.3, cost: 1300 },
  tv: { label: 'TV point', short: 'TV', group: 'electrical', z: 0.9, cost: 1100, watts: 100 },
  bell: { label: 'Bell push', short: 'B', group: 'electrical', z: 1.25, cost: 700, watts: 5 },
  db: { label: 'Distribution board', short: 'DB', group: 'electrical', z: 1.6, cost: 14500 },
  water: { label: 'Cold water', short: 'CW', group: 'water', z: 0.6, cost: 1850 },
  'hot-water': { label: 'Hot water', short: 'HW', group: 'water', z: 0.6, cost: 2100 },
  drain: { label: 'Waste outlet', short: 'WO', group: 'water', z: 0.1, cost: 1700 },
  'floor-trap': { label: 'Floor trap', short: 'FT', group: 'water', z: 0, cost: 1200 },
  'geyser-point': { label: 'Water heater point', short: 'WH', group: 'electrical', z: 2.0, cost: 1900, watts: 2000 },
  gas: { label: 'Gas point', short: 'G', group: 'water', z: 0.6, cost: 2600 },
  smoke: { label: 'Smoke alarm', short: 'SA', group: 'safety', z: 2.7, cost: 1800, watts: 2 },
  camera: { label: 'Camera', short: 'CC', group: 'safety', z: 2.4, cost: 5200, watts: 10 },
};

/** Drawing symbol of a service point. The wall is behind it, in the direction of +y. Sizes are in metres at 1:100. */
export function serviceSymbol(type: ServiceType, scale = 1): Prim[] {
  const s = new Sketch({ layer: SERVICES[type].group === 'water' ? 'plumbing' : 'electrical', weight: 0.25, color: 'accent' });
  const r = 0.12 * scale;
  const paper = { color: 'paper' as const };
  const tri = (pts: Vec2[], color: 'accent' | 'paper' = 'accent') => s.fill({ color }).path(pts, true).fill();
  switch (type) {
    case 'socket':
    case 'socket-power':
      s.fill(type === 'socket-power' ? { color: 'accent' } : paper).path([...Array.from({ length: 13 }, (_, i) => ({ x: Math.cos(Math.PI + (i / 12) * Math.PI) * r, y: r + Math.sin(Math.PI + (i / 12) * Math.PI) * r }))], true).fill();
      s.line(0, 0, 0, -r * 0.6).line(-r, r, r, r);
      break;
    case 'switch':
      s.fill({ color: 'accent' }).circle(0, r * 0.5, r * 0.38).fill().line(0, r * 0.5, r * 0.9, -r * 0.7).line(r * 0.9, -r * 0.7, r * 1.25, -r * 0.35);
      break;
    case 'light-point':
      s.fill(paper).circle(0, 0, r).fill().line(-r * 0.7, -r * 0.7, r * 0.7, r * 0.7).line(-r * 0.7, r * 0.7, r * 0.7, -r * 0.7);
      break;
    case 'fan-point':
      s.fill(paper).circle(0, 0, r * 0.3).fill();
      for (const a of [90, 210, 330]) {
        const c = Math.cos((a * Math.PI) / 180);
        const q = Math.sin((a * Math.PI) / 180);
        s.path([{ x: c * r * 0.3, y: q * r * 0.3 }, { x: c * r * 1.7 - q * r * 0.25, y: q * r * 1.7 + c * r * 0.25 }, { x: c * r * 1.8, y: q * r * 1.8 }, { x: c * r * 1.7 + q * r * 0.25, y: q * r * 1.7 - c * r * 0.25 }], true);
      }
      break;
    case 'floor-trap':
      s.fill(paper).rect(0, 0, r * 1.7, r * 1.7).fill().line(-r * 0.85, -r * 0.85, r * 0.85, r * 0.85).line(-r * 0.85, r * 0.85, r * 0.85, -r * 0.85);
      break;
    case 'water':
    case 'hot-water':
      s.fill(type === 'hot-water' ? { color: 'accent' } : paper).circle(0, 0, r * 0.55).fill().line(0, r * 0.55, 0, r);
      break;
    case 'drain':
      s.fill(paper).circle(0, 0, r * 0.6).fill().circle(0, 0, r * 0.25);
      break;
    case 'db':
      s.fill(paper).rect(0, 0, r * 2.6, r * 1.1).fill();
      tri([{ x: -r * 1.3, y: -r * 0.55 }, { x: r * 1.3, y: -r * 0.55 }, { x: r * 1.3, y: r * 0.55 }]);
      break;
    case 'camera':
      s.fill(paper).rect(0, 0, r * 1.3, r * 0.9).fill();
      tri([{ x: 0, y: -r * 0.45 }, { x: r * 0.55, y: -r * 1.1 }, { x: -r * 0.55, y: -r * 1.1 }], 'paper');
      break;
    case 'smoke':
      s.fill(paper).circle(0, 0, r).fill().circle(0, 0, r * 0.5);
      break;
    default:
      s.fill(paper).rect(0, 0, r * 2.2, r * 1.5, r * 0.2).fill();
      s.prims.push({ k: 'text', at: { x: 0, y: 0 }, text: SERVICES[type].short, size: 1.3, pen: { layer: 'electrical', weight: 0.18, color: 'accent' }, align: 'center', base: 'middle' });
  }
  return s.prims;
}
