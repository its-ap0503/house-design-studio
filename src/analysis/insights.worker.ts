import type { Project } from '@/model/types';
import { analyse } from '@/structure/analyse';
import { type FrameTake } from './cost';
import { type Insights, frameTake, insights, look } from './insights';

/* Works out the insights away from the window. The frame takes longest, so everything else is told first. */

export interface InsightAsk {
  round: number;
  /** Only the parts of the project that changed since the last time. */
  changed: Partial<Project>;
}

export type InsightSay =
  | { t: 'told'; round: number; insights: Insights; /** Nothing more follows for this round. */ last: boolean }
  | { t: 'error'; round: number; message: string };

const scope = self as unknown as { onmessage: (e: MessageEvent<InsightAsk>) => void; postMessage: (m: InsightSay) => void };
let project = {} as Project;
let round = 0;
/** What the last frame took, kept while only colours, furniture or rates change. */
let frame: { id: string; of: string; take: FrameTake } | null = null;

/** Everything that the weight and strength of the frame hang on. */
const shape = (p: Project): string => JSON.stringify([p.structure, p.levels, p.settings.place, Object.values(p.entities).filter((e) => ['wall', 'column', 'beam', 'footing', 'slab', 'stair', 'roof', 'opening'].includes(e.kind))]);

scope.onmessage = ({ data: m }) => {
  project = { ...project, ...m.changed };
  round = m.round;
  try {
    const seen = look(project);
    const framed = seen.ctx.byKind.column.some((c) => !c.decorative) || seen.ctx.byKind.beam.length > 0;
    const of = framed ? shape(project) : '';
    const known = framed && frame?.of === of;
    // Until the new frame is worked out, the last one of the same house is nearer than a guess.
    const last = framed && frame?.id === project.id ? frame.take : null;
    scope.postMessage({ t: 'told', round, insights: insights(seen, last), last: !framed || known });
    if (!framed || known) return;
    // Lets a newer question through before the long part starts.
    setTimeout(() => {
      if (round !== m.round) return;
      try {
        frame = { id: project.id, of, take: frameTake(analyse(seen.ctx).quantities) };
        scope.postMessage({ t: 'told', round: m.round, insights: insights(seen, frame.take), last: true });
      } catch {
        scope.postMessage({ t: 'told', round: m.round, insights: insights(seen), last: true });
      }
    }, 30);
  } catch (e) {
    scope.postMessage({ t: 'error', round, message: e instanceof Error ? e.message : String(e) });
  }
};
