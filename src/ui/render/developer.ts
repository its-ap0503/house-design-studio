import type { DevelopJob, DevelopSay } from '@/render/develop.worker';

/** Turns light into pictures in a worker of its own. */
class Developer {
  private worker: Worker | null = null;
  private n = 0;
  private readonly waiting = new Map<number, { yes: (s: DevelopSay) => void; no: (e: Error) => void }>();

  ask(job: Omit<DevelopJob, 'id'>): Promise<DevelopSay> {
    if (!this.worker) {
      this.worker = new Worker(new URL('../../render/develop.worker.ts', import.meta.url), { type: 'module', name: 'develop' });
      this.worker.onmessage = ({ data }: MessageEvent<DevelopSay>) => {
        const w = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.error) w?.no(new Error(data.error));
        else w?.yes(data);
      };
      this.worker.onerror = (e) => {
        for (const w of this.waiting.values()) w.no(new Error(e.message || 'The picture could not be developed'));
        this.waiting.clear();
        this.worker = null;
      };
    }
    const id = ++this.n;
    return new Promise((yes, no) => {
      this.waiting.set(id, { yes, no });
      this.worker!.postMessage({ ...job, id } satisfies DevelopJob);
    });
  }
}

/* One worker answers at once, the other does the large ones. */
export const quick = new Developer();
export const slow = new Developer();
