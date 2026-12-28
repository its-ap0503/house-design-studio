import type { DesktopApi, FileKind, OpenedFile, RecoveryFile } from '../../electron/api';

declare global {
  interface Window {
    desktop?: DesktopApi;
  }
}

/* The app also runs in a plain browser tab, which is how it is developed and tested. Files are then picked and downloaded. */

const DB = 'house-design-studio';

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode);
      const r = run(tx.objectStore('files'));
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
