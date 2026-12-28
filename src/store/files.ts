import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DEFAULT_FACADE, DEFAULT_SETTINGS, DEFAULT_SHEETS, DEFAULT_STRUCTURE, FILE_EXTENSION, defaultSite } from '@/model/defaults';
import type { Project } from '@/model/types';
import { desktop, isDesktop } from './desktop';
import { DEFAULT_PREFS, type Prefs, getState, isDirty, openDialog, openProject, setPrefs, setState, toast, useStore } from './store';

const KIND = [{ label: 'House design', ext: [FILE_EXTENSION] }];

/** A `.house` file is a zip with the design as JSON and a small picture of it. */
export function encode(p: Project, thumb?: Uint8Array | null): Uint8Array {
  const files: Record<string, Uint8Array> = { 'project.json': strToU8(JSON.stringify(p)) };
  if (thumb) files['preview.jpg'] = thumb;
  return zipSync(files, { level: 6 });
}

export function decode(bytes: Uint8Array): Project {
  let raw: unknown;
  try {
    const files = unzipSync(bytes, { filter: (f) => f.name === 'project.json' });
    raw = JSON.parse(strFromU8(files['project.json']!));
  } catch {
    throw new Error('This file is damaged or is not a house design');
  }
  return upgrade(raw);
}

/** Checks what was read and fills in anything an older version did not know about. */
export function upgrade(raw: unknown): Project {
  const p = raw as Partial<Project> | null;
  if (!p || typeof p !== 'object' || !p.entities || !Array.isArray(p.levels) || !p.levels.length) throw new Error('This file is not a house design');
  if ((p.format ?? 1) > 1) throw new Error('This design was made with a newer version of the app');
  const now = new Date().toISOString();
  const levels = new Set(p.levels.map((l) => l.id));
  const entities = Object.fromEntries(Object.entries(p.entities).filter(([, e]) => levels.has(e.levelId)));
  return {
    format: 1,
    id: p.id ?? 'p',
    name: p.name ?? 'Untitled house',
    meta: { client: '', designer: '', address: '', number: '001', notes: '', createdAt: now, modifiedAt: now, ...p.meta },
    settings: { ...DEFAULT_SETTINGS, ...p.settings },
    design: p.design ?? {},
    site: { ...defaultSite(), ...p.site },
    facade: { ...DEFAULT_FACADE, ...p.facade },
    levels: p.levels,
    entities,
    materials: p.materials ?? {},
    assets: p.assets ?? {},
    cameras: p.cameras ?? [],
    ...(p.film ? { film: p.film } : {}),
    structure: { ...DEFAULT_STRUCTURE, ...p.structure },
    sheets: { ...DEFAULT_SHEETS, ...p.sheets },
    rates: p.rates ?? {},
  };
}

/** Set by the 3D view so that saved files and the start page can show a picture of the house. */
let camera: (() => Promise<string | null>) | null = null;
export const provideThumbnail = (f: typeof camera): void => {
  camera = f;
};

const toBytes = (url: string): Uint8Array => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));

function remember(path: string, name: string, thumb?: string | null): void {
  if (!isDesktop) return;
  const { recent } = getState().prefs;
  const old = recent.find((r) => r.path === path);
  setPrefs({ recent: [{ path, name, at: Date.now(), thumb: thumb ?? old?.thumb }, ...recent.filter((r) => r.path !== path)].slice(0, 24) });
}

const fileName = (p: Project): string => `${p.name.replace(/[<>:"/\\|?*]/g, '-').trim() || 'House'}.${FILE_EXTENSION}`;

/** Saves to the file the design came from, or asks where. Resolves to false when the user backs out or it fails. `quiet` tells only of trouble. */
export async function save(as = false, quiet = false): Promise<boolean> {
  const s = getState();
  if (s.saving) return false;
  setState({ saving: true });
  const project = getState().project;
  try {
    const stamped: Project = { ...project, meta: { ...project.meta, modifiedAt: new Date().toISOString() } };
    const thumb = await camera?.().catch(() => null);
    const bytes = encode(stamped, thumb ? toBytes(thumb) : null);
    let path = s.path;
    if (path && !as) await desktop.write(path, bytes);
    else {
      path = await desktop.saveAs(fileName(project), KIND, bytes);
      if (!path) return false;
    }
    setState({ path, savedAs: project });
    remember(path, project.name, thumb);
    void desktop.forget(project.id);
    if (!quiet) toast(`Saved ${path.split(/[\\/]/).at(-1)}`, 'good');
    return true;
  } catch (err) {
    toast(`The design could not be saved. ${message(err)}`, 'bad', { label: 'Save as', run: () => void save(true) });
    return false;
  } finally {
    setState({ saving: false });
  }
}

export const message = (err: unknown): string => (err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));

export async function openFile(path?: string): Promise<void> {
  const go = async () => {
    try {
      const f = path ? await desktop.read(path) : await desktop.openFile(KIND, 'Open a house design');
      if (!f) return;
      const p = decode(f.bytes);
      openProject(p, isDesktop ? f.path : null);
      remember(f.path, p.name);
    } catch (err) {
      toast(`The design could not be opened. ${message(err)}`, 'bad');
      if (path) setPrefs({ recent: getState().prefs.recent.filter((r) => r.path !== path) });
    }
  };
  guard(() => void go());
}

/** Runs something that would throw the current design away, asking first when it has unsaved changes. */
export function guard(next: () => void): void {
  const s = getState();
  if (isDirty(s) && s.past.length) openDialog('unsaved', next);
  else next();
}

export async function restore(id: string): Promise<void> {
  try {
    const p = decode(await desktop.recover(id));
    const list = await desktop.recoverable();
    openProject(p, list.find((r) => r.id === id)?.path ?? null, false);
  } catch (err) {
    toast(`That copy could not be read. ${message(err)}`, 'bad');
  }
}

/** Loads settings and starts the background jobs: autosave, window title and leaving safely. */
export async function boot(): Promise<void> {
  try {
    const saved = JSON.parse((await desktop.prefs()) ?? '{}') as Partial<Prefs>;
    setState({ prefs: { ...DEFAULT_PREFS, ...saved, view: { ...DEFAULT_PREFS.view, ...saved.view }, plan: { ...DEFAULT_PREFS.plan, ...saved.plan }, render: { ...DEFAULT_PREFS.render, ...saved.render, grade: { ...DEFAULT_PREFS.render.grade, ...saved.render?.grade }, film: { ...DEFAULT_PREFS.render.film, ...saved.render?.film } } } });
  } catch {
    // Damaged settings are replaced by the defaults.
  }
  let prefs = getState().prefs;
  let prefTimer: ReturnType<typeof setTimeout> | undefined;
  let keepTimer: ReturnType<typeof setTimeout> | undefined;
  let title = '';
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const sync = () => {
    const s = getState();
    if (s.prefs !== prefs) {
      prefs = s.prefs;
      clearTimeout(prefTimer);
      prefTimer = setTimeout(() => void desktop.setPrefs(JSON.stringify(getState().prefs)), 500);
    }
    const unsaved = isDirty(s) && s.past.length > 0;
    const t = `${s.workspace === 'start' && !unsaved ? '' : `${unsaved ? '• ' : ''}${s.project.name} - `}House Design Studio|${dark()}`;
    if (t !== title) {
      title = t;
      desktop.setWindow({ title: t.split('|')[0]!, dirty: unsaved, dark: dark() });
    }
  };
  let project = getState().project;
  useStore.subscribe((s) => {
    sync();
    if (s.project === project || s.gesture) return;
    project = s.project;
    if (!isDirty(s) || !s.past.length) return;
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => {
      const now = getState();
      if (isDirty(now)) void desktop.keep(now.project.id, now.project.name, now.path, encode(now.project)).catch(() => undefined);
    }, 4000);
  });
  sync();
  // A design that has a file is written to it now and then. New ones wait until the user has said where to.
  let tried = Date.now();
  if (isDesktop) setInterval(() => {
    const s = getState();
    if (s.savedAs === s.project || !isDirty(s) || !s.past.length) tried = Math.max(tried, Date.now() - 1000);
    else if (s.path && s.prefs.autosaveMinutes > 0 && !s.gesture && !s.busy && Date.now() - tried > s.prefs.autosaveMinutes * 60_000) {
      tried = Date.now();
      void save(false, true);
    }
  }, 5000);
  desktop.onOpenPath((p) => void openFile(p));
  desktop.onCommand((c) => {
    if (c !== 'quit-request') return;
    openDialog('unsaved', () => {
      void desktop.forget(getState().project.id).finally(() => desktop.quit());
    });
  });
}
