import { type LucideIcon, BadgeIndianRupee, Compass, Droplets, Footprints, Gauge, Leaf, Lightbulb, Ruler, Sun, Thermometer, Volume2, Zap } from 'lucide-react';
import type { Finding, FindingTone, Topic } from '@/analysis/findings';
import type { Insights } from '@/analysis/insights';
import { darkRoom } from '@/analysis/light';
import type { Project } from '@/model/types';
import { formatArea, formatMoney } from '@/model/units';
import { plural } from '../fields';
import type { Page } from './engine';

export const TOPICS: { id: Page; name: string; icon: LucideIcon }[] = [
  { id: 'overview', name: 'Overview', icon: Gauge },
  { id: 'cost', name: 'Cost', icon: BadgeIndianRupee },
  { id: 'areas', name: 'Areas and permits', icon: Ruler },
  { id: 'daylight', name: 'Daylight', icon: Lightbulb },
  { id: 'sun', name: 'Sunshine', icon: Sun },
  { id: 'comfort', name: 'Warmth and air', icon: Thermometer },
  { id: 'sound', name: 'Sound', icon: Volume2 },
  { id: 'ease', name: 'Ease of use', icon: Footprints },
  { id: 'vastu', name: 'Vastu', icon: Compass },
  { id: 'energy', name: 'Electricity', icon: Zap },
  { id: 'water', name: 'Water', icon: Droplets },
  { id: 'carbon', name: 'Carbon', icon: Leaf },
];

/** Vastu is offered where it is asked for. */
export const topicsFor = (p: Project): typeof TOPICS => TOPICS.filter((t) => t.id !== 'vastu' || p.settings.codes === 'IS');

const tons = (kw: number): string => `${(kw / 3517).toFixed(1)} tons`;

/** The one number that says most about a topic, and what it means. */
export function summaryOf(t: Topic, i: Insights, p: Project): { value: string; text: string; /** Both in one line, where they do not simply follow each other. */ line?: string } {
  const { units, currency } = p.settings;
  const money = (x: number): string => formatMoney(x, currency, { short: true });
  switch (t) {
    case 'cost': {
      const each = `${formatMoney(units === 'imperial' ? i.cost.perArea / 10.7639 : i.cost.perArea, currency)} per ${units === 'imperial' ? 'sq ft' : 'm²'}`;
      return { value: money(i.cost.build), text: each, line: `${money(i.cost.build)}, ${each}` };
    }
    case 'areas': return { value: formatArea(i.areas.builtUp, units, 0), text: `built up on ${plural(i.areas.floors.length, 'floor')}` };
    case 'daylight': {
      const rooms = i.light.rooms.filter((r) => r.wanted > 0.32);
      const fine = rooms.filter((r) => !darkRoom(r)).length;
      return { value: rooms.length ? `${fine} of ${rooms.length}` : 'None', text: rooms.length ? 'rooms have enough' : 'no rooms to live in yet' };
    }
    case 'sun': {
      const best = [...i.light.rooms].sort((a, b) => b.sun[0] - a.sun[0])[0];
      return best && best.sun[0] >= 0.5 ? { value: `${best.sun[0].toFixed(0)} hours`, text: `of winter sun in ${i.names[best.id]?.toLowerCase()}` } : { value: 'Little', text: 'winter sun' };
    }
    case 'comfort': return { value: tons(i.comfort.load), text: 'of cooling on the hottest day', line: `${tons(i.comfort.load)} of cooling` };
    case 'sound': {
      const loud = i.sound.walls.filter((w) => w.keeps < 35 && !w.door).length;
      return loud ? { value: plural(loud, 'thin wall'), text: 'next to rooms that need quiet' } : { value: 'Quiet', text: 'walls keep the noise out', line: 'Walls keep the noise out' };
    }
    case 'ease': {
      const n = i.ease.tight.length + i.ease.blocked.length + i.ease.shut.length;
      return n ? { value: plural(n, 'tight spot'), text: 'around doors and furniture', line: plural(n, 'tight spot') } : { value: 'Roomy', text: 'nothing is in the way', line: 'Nothing is in the way' };
    }
    case 'vastu': return { value: `${Math.round(i.vastu.score)} of 100`, text: 'by the usual rules' };
    case 'energy': return { value: (Math.round(i.energy.total / 10) * 10).toLocaleString('en-IN'), text: 'units (kWh) a year' };
    case 'water': return { value: `${i.water.day.toLocaleString('en-IN')} litres`, text: 'a day' };
    case 'carbon': return { value: `${Math.round(i.carbon.build)} t`, text: `of CO₂, ${Math.round((i.carbon.build * 1000) / Math.max(1, i.carbon.area))} kg per m²` };
  }
}

/** Worst thing said about a topic, for the mark in the list. */
export function worst(list: readonly Finding[]): FindingTone | null {
  return (['bad', 'warn', 'info', 'good'] as const).find((t) => list.some((f) => f.tone === t)) ?? null;
}
