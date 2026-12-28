import mediumUrl from '@/assets/fonts/IBMPlexSansCondensed-Medium.ttf?url';
import regularUrl from '@/assets/fonts/IBMPlexSansCondensed-Regular.ttf?url';
import screenUrl from '@/assets/fonts/IBMPlexSansCondensed-Regular.woff2?url';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import type { Project } from '@/model/types';
import { LOOKS } from './canvas';
import { sheetDxf } from './dxf';
import { pdfFile } from './pdf';
import { base64 } from './png';
import { type Sheet, type SheetInfo, type SheetSet, drawSheet, sheetSet } from './sheets';
import { sheetSvg } from './svg';

/* Draws the sheets away from the window, so that zooming and typing stay smooth meanwhile. */

export type PressFile = 'pdf' | 'dxf' | 'svg';

export type PressAsk =
  /** What has changed of the project. The first message carries all of it. */
  | { t: 'project'; round: number; changed: Partial<Project> }
  | { t: 'sheet'; round: number; id: string }
  | { t: 'file'; job: number; kind: PressFile; ids: string[] }
  | { t: 'stop'; job: number };

export type PressSay =
  | { t: 'list'; round: number; list: SheetInfo[] }
  | { t: 'sheet'; round: number; id: string; sheet: Sheet }
  | { t: 'step'; job: number; done: number; title: string }
  | { t: 'file'; job: number; files: { name: string; bytes: Uint8Array }[] }
  | { t: 'failed'; job?: number; round?: number; id?: string; message: string };

const say = (m: PressSay): void => (self as unknown as Worker).postMessage(m);
const builder = new HouseBuilder(buildItem, buildSite);
let project: Project | null = null;
let set: SheetSet | null = null;
/** The same set in plain ink, for CAD files of coloured drawings. */
let ink: SheetSet | null = null;
let drawn = new Map<string, Sheet>();
let round = 0;
const stopped = new Set<number>();

const load = async (url: string): Promise<Uint8Array> => new Uint8Array(await (await fetch(url)).arrayBuffer());
let fonts: Promise<{ regular: Uint8Array; medium: Uint8Array }> | null = null;
const pdfFonts = (): NonNullable<typeof fonts> => (fonts ??= Promise.all([load(regularUrl), load(mediumUrl)]).then(([regular, medium]) => ({ regular, medium })));

function draw(id: string): Sheet {
  let s = drawn.get(id);
  if (!s) drawn.set(id, (s = drawSheet(set!, id)));
  return s;
}

const plainName = (s: string): string => s.replace(/[<>:"/\\|?*]/g, '-').trim();
/** Lets waiting messages in, so that a long job can be stopped. */
const breathe = (): Promise<void> => new Promise((r) => setTimeout(r));

async function file(job: number, kind: PressFile, ids: string[]): Promise<void> {
  const p = project!;
  const look = LOOKS[p.sheets.style];
  const files: { name: string; bytes: Uint8Array }[] = [];
  const pdf = kind === 'pdf' ? await pdfFile(look, await pdfFonts(), { title: p.name, author: p.meta.designer, subject: p.meta.address }) : null;
  const font = kind === 'svg' ? `data:font/woff2;base64,${base64(await load(screenUrl))}` : undefined;
  if (kind === 'dxf' && p.sheets.style === 'colour') ink ??= sheetSet(builder.build({ ...p, sheets: { ...p.sheets, style: 'ink' } }));
  for (const [i, id] of ids.entries()) {
    await breathe();
    if (stopped.delete(job)) return;
    const info = set!.list.find((s) => s.id === id);
    if (!info) continue;
    say({ t: 'step', job, done: i, title: info.title });
    const name = plainName(`${info.number} ${info.title}`);
    if (pdf) pdf.add(draw(id));
    else if (kind === 'dxf') files.push({ name: `${name}.dxf`, bytes: sheetDxf(p.sheets.style === 'colour' ? drawSheet(ink!, id) : draw(id), p.settings.units) });
    else files.push({ name: `${name}.svg`, bytes: new TextEncoder().encode(sheetSvg(draw(id), look, font)) });
  }
  if (pdf) files.push({ name: `${plainName(p.name) || 'House'}.pdf`, bytes: await pdf.save() });
  say({ t: 'file', job, files });
}

const waiting: PressAsk[] = [];
let busy = false;

async function work(): Promise<void> {
  if (busy) return;
  busy = true;
  for (let m = waiting.shift(); m; m = waiting.shift()) {
    try {
      if (m.t === 'project') {
        project = { ...project, ...m.changed } as Project;
        round = m.round;
        drawn = new Map();
        ink = null;
        set = sheetSet(builder.build(project));
        say({ t: 'list', round, list: set.list });
      } else if (m.t === 'sheet') {
        if (m.round === round) say({ t: 'sheet', round, id: m.id, sheet: draw(m.id) });
      } else if (m.t === 'file') await file(m.job, m.kind, m.ids);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      say({ t: 'failed', message, ...(m.t === 'file' ? { job: m.job } : m.t === 'sheet' ? { round: m.round, id: m.id } : { round: m.t === 'project' ? m.round : undefined }) });
    }
  }
  busy = false;
}

self.onmessage = (e: MessageEvent<PressAsk>): void => {
  if (e.data.t === 'stop') stopped.add(e.data.job);
  else waiting.push(e.data);
  void work();
};
