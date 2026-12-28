import type { DesktopApi, FileKind, OpenedFile, RecoveryFile } from '../../electron/api';

declare global {
  interface Window {
    desktop?: DesktopApi;
  }
}

/* The app also runs in a plain browser tab, which is how it is developed and tested. Files are then picked and downloaded. */

const DB = 'house-design-studio';

type Shelf = 'files' | 'pictures';

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>, shelf: Shelf = 'files'): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 2);
    open.onupgradeneeded = () => {
      for (const s of ['files', 'pictures'] satisfies Shelf[]) if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(shelf, mode);
      const r = run(tx.objectStore(shelf));
      tx.oncomplete = () => {
        resolve(r.result);
        open.result.close();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

export function download(name: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function pick(kinds: FileKind[]): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kinds.flatMap((k) => k.ext.map((e) => `.${e}`)).join(',');
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { path: f.name, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

const web: DesktopApi = {
  platform: 'web',
  version: '',
  openFile: (kinds) => pick(kinds),
  saveAs: async (name, _kinds, bytes) => {
    download(name, bytes);
    return name;
  },
  write: async (path, bytes) => download(path, bytes),
  read: async (path) => {
    throw new Error(`${path} can only be reopened from the desktop app`);
  },
  reveal: async () => undefined,
  saveFolder: async (files) => {
    for (const f of files) download(f.name, f.bytes);
    return 'Downloads';
  },
  openCopy: async (name, bytes) => {
    const type = name.endsWith('.pdf') ? 'application/pdf' : '';
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  prefs: async () => localStorage.getItem('prefs'),
  setPrefs: async (json) => localStorage.setItem('prefs', json),
  keep: async (id, name, path, bytes) => {
    await store('readwrite', (s) => s.put({ id, name, path, at: Date.now(), bytes }, id));
  },
  recoverable: async () => {
    const all = await store('readonly', (s) => s.getAll() as IDBRequest<(RecoveryFile & { bytes: Uint8Array })[]>);
    return all.map(({ id, name, path, at }) => ({ id, name, path, at })).sort((a, b) => b.at - a.at);
  },
  recover: async (id) => (await store('readonly', (s) => s.get(id) as IDBRequest<{ bytes: Uint8Array }>)).bytes,
  forget: async (id) => {
    await store('readwrite', (s) => s.delete(id));
  },
  keepPicture: async (id, house, note, png) => {
    const old = png ? null : await store('readonly', (s) => s.get(id) as IDBRequest<{ png: Uint8Array } | undefined>, 'pictures');
    await store('readwrite', (s) => s.put({ house, note, png: png ?? old?.png }, id), 'pictures');
  },
  pictures: async (house) => (await store('readonly', (s) => s.getAll() as IDBRequest<{ house: string; note: string }[]>, 'pictures')).filter((p) => p.house === house).map((p) => p.note),
  picture: async (id) => (await store('readonly', (s) => s.get(id) as IDBRequest<{ png: Uint8Array }>, 'pictures')).png,
  dropPicture: async (id) => {
    await store('readwrite', (s) => s.delete(id), 'pictures');
  },
  gpu: async () => ({ name: '', software: false, webgpu: 'gpu' in navigator }),
  denoise: async () => null,
  setWindow: ({ title }) => {
    document.title = title;
  },
  quit: () => undefined,
  onCommand: () => () => undefined,
  onOpenPath: () => () => undefined,
};

export const desktop: DesktopApi = window.desktop ?? web;
export const isDesktop = Boolean(window.desktop);
