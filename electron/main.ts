import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join, normalize, sep } from 'node:path';
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, net, protocol, screen, session, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import { imitated } from '../src/render/gpu/imitated';
import type { DenoiseInput, FileKind, GpuInfo, OpenedFile, RecoveryFile } from './api';
import { denoise, stopDenoisers } from './denoise';

const DEV = process.env.HDS_DEV_URL;
const EXT = '.house';

// Laptops with two graphics chips start on the slow one unless told otherwise.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
// Keeps the 3D view alive on machines with no usable graphics driver. Windows draws it itself then, about five times as fast, unless somebody asks for this, as the tool that runs the tests does.
if (process.platform === 'win32') app.commandLine.removeSwitch('enable-unsafe-swiftshader');
else app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');
// The app works without the internet. These keep the browser inside it from looking for updates of its own.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('no-pings');
// It asks for a spelling dictionary before the app can switch that off, so no name on the internet can be looked up at all.
if (!DEV) app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
if (process.env.HDS_USER_DATA) app.setPath('userData', process.env.HDS_USER_DATA);
if (process.env.HDS_NO_GPU) app.disableHardwareAcceleration();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

let win: BrowserWindow | null = null;
let dirty = false;
let quitting = false;
let ready = false;
let waiting: string | null = null;

const data = (...p: string[]): string => join(app.getPath('userData'), ...p);
const recoveryDir = (): string => data('recovery');

/** Files the user picked in a dialog, opened from Explorer or used before. The page cannot reach any others. */
const allowed = new Set<string>();
const allowList = (): string => data('files.json');

function allow(path: string): void {
  if (allowed.has(path)) return;
  allowed.add(path);
  void writeFile(allowList(), JSON.stringify([...allowed].slice(-200))).catch(() => undefined);
}

function fromArgs(args: readonly string[]): string | null {
  const p = args.slice(1).find((a) => extname(a).toLowerCase() === EXT && existsSync(a));
  return p ?? null;
}

function openPath(path: string): void {
  allow(path);
  if (ready && win) win.webContents.send('open-path', path);
  else waiting = path;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.bin': 'application/octet-stream',
};

const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self' data:", "worker-src 'self' blob:",
  "connect-src 'self' blob: data:", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

/** Serves the built app from disk with the headers that allow memory to be shared between threads. */
function serve(): void {
  const root = join(app.getAppPath(), 'dist');
  protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    const file = normalize(join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (!file.startsWith(root + sep)) return new Response('Not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString()).catch(() => null);
    if (!res?.ok) return new Response('Not found', { status: 404 });
    return new Response(res.body, {
      headers: {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': CSP,
      },
    });
  });
}

interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

function windowState(): WindowState {
  const fallback: WindowState = { width: 1440, height: 900, maximized: true };
  try {
    const s = JSON.parse(readFileSync(data('window.json'), 'utf8')) as WindowState;
    const seen = screen.getAllDisplays().some((d) => (s.x ?? 0) >= d.bounds.x - 50 && (s.x ?? 0) < d.bounds.x + d.bounds.width - 100 && (s.y ?? 0) >= d.bounds.y - 20 && (s.y ?? 0) < d.bounds.y + d.bounds.height - 100);
    return seen && s.width > 400 && s.height > 300 ? s : { ...fallback, maximized: s.maximized };
  } catch {
    return fallback;
  }
}

const bar = (dark: boolean): Electron.TitleBarOverlay => ({ color: dark ? '#191b1e' : '#f4f5f6', symbolColor: dark ? '#d5d8db' : '#2c3136', height: 43 });

function createWindow(): void {
  const s = windowState();
  win = new BrowserWindow({
    x: s.x, y: s.y, width: s.width, height: s.height, minWidth: 1024, minHeight: 640, show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#191b1e' : '#f4f5f6',
    title: 'House Design Studio', titleBarStyle: 'hidden', titleBarOverlay: bar(false),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  if (s.maximized) win.maximize();
  win.once('ready-to-show', () => win?.show());

  const keep = () => {
    if (!win || win.isMinimized()) return;
    const b = win.getNormalBounds();
    void writeFile(data('window.json'), JSON.stringify({ ...b, maximized: win.isMaximized() })).catch(() => undefined);
  };
  win.on('resized', keep);
  win.on('moved', keep);
  win.on('close', (e) => {
    keep();
    if (dirty && !quitting) {
      e.preventDefault();
      win?.webContents.send('command', 'quit-request');
    }
  });
  win.on('closed', () => {
    win = null;
  });

  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || quitting) return;
    ready = false;
    // Work up to the last autosave comes back from the recovery folder after the reload.
    setTimeout(() => win?.reload(), 300);
  });
  void win.loadURL(DEV ?? 'app://studio/');
}

const filters = (kinds: FileKind[]): Electron.FileFilter[] => kinds.map((k) => ({ name: k.label, extensions: k.ext }));

/** Writes next to the target first, so that a crash or power cut never leaves half a file. */
async function safeWrite(path: string, bytes: Uint8Array): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, bytes);
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    // Some network drives refuse to replace a file by renaming.
    if (existsSync(path)) await writeFile(path, bytes);
    else throw err;
  }
}

const SAFE_ID = /^[\w-]{1,64}$/;
const cleanName = (n: string): string => basename(n).replace(/[<>:"/\\|?*]/g, '-').slice(0, 120) || 'file';

function handlers(): void {
  const check = (path: unknown): string => {
    if (typeof path !== 'string' || !allowed.has(path)) throw new Error('That file has not been opened in this app');
    return path;
  };
  const load = async (path: string): Promise<OpenedFile> => ({ path, name: basename(path), bytes: new Uint8Array(await readFile(path)) });

  ipcMain.handle('file:open', async (_e, kinds: FileKind[], title: string) => {
    const r = await dialog.showOpenDialog(win!, { title, properties: ['openFile'], filters: filters(kinds) });
    const path = r.filePaths[0];
    if (r.canceled || !path) return null;
    allow(path);
    app.addRecentDocument(path);
    return load(path);
  });
  ipcMain.handle('file:save-as', async (_e, name: string, kinds: FileKind[], bytes: Uint8Array) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), cleanName(name)), filters: filters(kinds) });
    if (r.canceled || !r.filePath) return null;
    await safeWrite(r.filePath, bytes);
    allow(r.filePath);
    if (extname(r.filePath).toLowerCase() === EXT) app.addRecentDocument(r.filePath);
    return r.filePath;
  });
  ipcMain.handle('file:write', async (_e, path: unknown, bytes: Uint8Array) => safeWrite(check(path), bytes));
  ipcMain.handle('file:read', async (_e, path: unknown) => load(check(path)));
  ipcMain.handle('file:reveal', async (_e, path: unknown) => {
    const p = check(path);
    if (statSync(p).isDirectory()) await shell.openPath(p);
    else shell.showItemInFolder(p);
  });
  ipcMain.handle('file:folder', async (_e, files: { name: string; bytes: Uint8Array }[]) => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose a folder', properties: ['openDirectory', 'createDirectory'] });
    const dir = r.filePaths[0];
    if (r.canceled || !dir) return null;
    for (const f of files) {
      const path = join(dir, cleanName(f.name));
      await safeWrite(path, f.bytes);
      allow(path);
    }
    allow(dir);
    return dir;
  });
  ipcMain.handle('file:open-copy', async (_e, name: string, bytes: Uint8Array) => {
    const clean = cleanName(name);
    const ext = extname(clean).toLowerCase();
    // Only documents. Nothing that Windows would run.
    if (ext !== '.pdf') throw new Error('Only PDF files can be opened this way');
    const dir = join(app.getPath('temp'), 'House Design Studio');
    await mkdir(dir, { recursive: true });
    for (let i = 1; i < 20; i++) {
      const path = join(dir, i === 1 ? clean : `${basename(clean, extname(clean))} (${i})${ext}`);
      try {
        await writeFile(path, bytes);
      } catch {
        // PDF programs keep a file locked while it is open. The next name is free.
        continue;
      }
      const problem = await shell.openPath(path);
      if (problem) throw new Error(problem);
      return;
    }
    throw new Error('Close some of the drawings that are open and try again');
  });

  ipcMain.handle('prefs:get', () => readFile(data('prefs.json'), 'utf8').catch(() => null));
  ipcMain.handle('prefs:set', (_e, json: string) => safeWrite(data('prefs.json'), Buffer.from(String(json))));

  ipcMain.handle('recovery:keep', async (_e, id: string, name: string, path: string | null, bytes: Uint8Array) => {
    if (!SAFE_ID.test(id)) return;
    await mkdir(recoveryDir(), { recursive: true });
    await safeWrite(join(recoveryDir(), `${id}${EXT}`), bytes);
    await safeWrite(join(recoveryDir(), `${id}.json`), Buffer.from(JSON.stringify({ name, path })));
  });
  ipcMain.handle('recovery:list', async (): Promise<RecoveryFile[]> => {
    const names = await readdir(recoveryDir()).catch(() => [] as string[]);
    const out: RecoveryFile[] = [];
    for (const n of names.filter((x) => x.endsWith('.json'))) {
      const id = n.slice(0, -5);
      try {
        const info = JSON.parse(await readFile(join(recoveryDir(), n), 'utf8')) as { name: string; path: string | null };
        out.push({ id, name: info.name, path: info.path, at: statSync(join(recoveryDir(), `${id}${EXT}`)).mtimeMs });
      } catch {
        // A damaged note is not worth stopping for.
      }
    }
    return out.sort((a, b) => b.at - a.at);
  });
  ipcMain.handle('recovery:read', async (_e, id: string) => {
    if (!SAFE_ID.test(id)) throw new Error('Unknown file');
    return new Uint8Array(await readFile(join(recoveryDir(), `${id}${EXT}`)));
  });
  ipcMain.handle('recovery:forget', async (_e, id: string) => {
    if (!SAFE_ID.test(id)) return;
    await rm(join(recoveryDir(), `${id}${EXT}`), { force: true });
    await rm(join(recoveryDir(), `${id}.json`), { force: true });
  });

  const shelf = (house: unknown, ...p: string[]): string => {
    if (typeof house !== 'string' || !SAFE_ID.test(house)) throw new Error('Unknown house');
    return data('pictures', house, ...p);
  };
  const frame = (id: unknown): string => {
    if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new Error('Unknown picture');
    return id;
  };
  // Films tell themselves apart by the first box of an MP4 file.
  const isFilm = (b: Uint8Array): boolean => Buffer.from(b.buffer, b.byteOffset + 4, 4).toString('latin1') === 'ftyp';
  const kept = (house: unknown, name: string): string | undefined => ['png', 'mp4'].map((ext) => shelf(house, `${name}.${ext}`)).find((f) => existsSync(f));
  ipcMain.handle('pictures:keep', async (_e, id: unknown, house: unknown, note: string, bytes: Uint8Array | null) => {
    const name = frame(id);
    await mkdir(shelf(house), { recursive: true });
    // The picture first: a note without its picture would show an empty frame.
    if (bytes) await safeWrite(shelf(house, `${name}.${isFilm(bytes) ? 'mp4' : 'png'}`), bytes);
    await safeWrite(shelf(house, `${name}.json`), Buffer.from(String(note)));
  });
  ipcMain.handle('pictures:list', async (_e, house: unknown): Promise<string[]> => {
    const dir = shelf(house);
    const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.json') && kept(house, n.slice(0, -5)) !== undefined);
    return Promise.all(names.map((n) => readFile(join(dir, n), 'utf8')));
  });
  ipcMain.handle('pictures:read', async (_e, id: unknown, house: unknown) => new Uint8Array(await readFile(kept(house, frame(id)) ?? shelf(house, `${frame(id)}.png`))));
  ipcMain.handle('pictures:drop', async (_e, id: unknown, house: unknown) => {
    for (const ext of ['json', 'png', 'mp4']) await rm(shelf(house, `${frame(id)}.${ext}`), { force: true });
  });

  ipcMain.handle('gpu:info', async (): Promise<GpuInfo> => {
    const status = app.getGPUFeatureStatus() as unknown as Record<string, string>;
    const info = (await app.getGPUInfo('complete').catch(() => null)) as { gpuDevice?: { active: boolean; deviceString?: string }[]; auxAttributes?: { glRenderer?: string } } | null;
    const name = info?.gpuDevice?.find((d) => d.active)?.deviceString || info?.auxAttributes?.glRenderer || '';
    return { name, software: imitated(info?.auxAttributes?.glRenderer ?? name), webgpu: (status.webgpu ?? '').startsWith('enabled') };
  });
  ipcMain.handle('render:denoise', (_e, input: DenoiseInput) => denoise(input));

  ipcMain.on('window:state', (_e, s: { title: string; dirty: boolean; dark: boolean }) => {
    dirty = Boolean(s.dirty);
    win?.setTitle(String(s.title));
    if (process.platform !== 'darwin') win?.setTitleBarOverlay?.(bar(Boolean(s.dark)));
    if (!ready) {
      ready = true;
      if (waiting) openPath(waiting);
      waiting = null;
    }
  });
  ipcMain.on('window:quit', () => {
    quitting = true;
    app.quit();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, args) => {
    const p = fromArgs(args);
    if (p) openPath(p);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.on('open-file', (e, path) => {
    e.preventDefault();
    openPath(path);
  });
  void app.whenReady().then(() => {
    try {
      for (const p of JSON.parse(readFileSync(allowList(), 'utf8')) as string[]) allowed.add(p);
    } catch {
      // First start.
    }
    app.setAppUserModelId('in.housedesign.studio');
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, what, done) => done(what === 'clipboard-sanitized-write'));
    if (!DEV) {
      session.defaultSession.setSpellCheckerEnabled(false);
      session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, done) => done({ cancel: true }));
      serve();
    }
    handlers();
    createWindow();
    const p = fromArgs(process.argv);
    if (p) openPath(p);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', stopDenoisers);
}
