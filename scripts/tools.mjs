/*
 * Fetches and builds what the app and `scripts/pictures-all.mjs` need, all inside this folder: Electron, the command
 * line renderer and Intel's denoiser. On Windows a portable compiler (Zig) is used, so nothing has to be installed.
 *   node scripts/tools.mjs
 * With --installer on Linux it fetches the denoiser for Windows as well, which goes into the installer.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
/** Programs that come with Windows 10 and 11, by full path so that nothing else of the same name is picked up. */
const system = (name) => (windows ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', `${name}.exe`) : name);

const ZIG = { url: 'https://files.pythonhosted.org/packages/c8/6c/2013114fa780f0cf490cdc98bdd5bf7dce706a5dbd86e50ec4132cf7d4b1/ziglang-0.17.1-py3-none-win_amd64.whl', sha256: '69c3dfc3aff6a297ec4017aa904782c0e450eb988982d7f675d83edce27526fb' };
const OIDN_WINDOWS = { url: 'https://github.com/RenderKit/oidn/releases/download/v2.5.1/oidn-2.5.1.x64.windows.zip', sha256: 'f11f91bc072a5e3a564515724cb72ab8fcfbc445c84a84c197ff9b16cc01396f' };
const OIDN = windows ? OIDN_WINDOWS : { url: 'https://github.com/RenderKit/oidn/releases/download/v2.5.1/oidn-2.5.1.x86_64.linux.tar.gz' };

const sum = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const run = (cmd, args) => new Promise((done) => spawn(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] }).on('error', () => done(1)).on('exit', (code) => done(code ?? 1)));

/**
 * Fetches a file with curl. Node gives up when a secure connection takes longer than ten seconds to start, which
 * happens on slow lines, and starts again from nothing; curl waits and goes on where the last try stopped.
 */
export async function fetchFile({ url, sha256 }, to) {
  if (existsSync(to) && (!sha256 || sum(to) === sha256)) return;
  console.log('Fetching', url);
  const part = `${to}.part`;
  let left = 40;
  while (await run(system('curl'), ['-fsSL', '--connect-timeout', '60', '--speed-limit', '1000', '--speed-time', '60', '-C', '-', '-o', part, url])) {
    if (!--left) throw new Error(`${url} could not be fetched. Run this again to go on from where it stopped.`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (sha256 && sum(part) !== sha256) {
    rmSync(part);
    throw new Error(`${url} is not the file it should be`);
  }
  renameSync(part, to);
}

/** Unpacks an archive with the tar that both Windows and Linux have. */
function unpack(archive, to) {
  mkdirSync(to, { recursive: true });
  execFileSync(system('tar'), ['-xf', resolve(archive), '-C', resolve(to)], { stdio: 'inherit' });
}

export const RENDERER = join('vendor', windows ? 'hds-render.exe' : 'hds-render');

/** Electron's own program, unpacked to the place where its npm package looks for it. */
async function electron() {
  const dir = join('node_modules', 'electron');
  if (!existsSync(dir)) throw new Error('Run npm ci first');
  if (!windows) return void execFileSync(process.execPath, [join(dir, 'install.js')], { stdio: 'inherit' });
  const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const mark = join(dir, 'dist', 'version');
  if (existsSync(join(dir, 'path.txt')) && existsSync(mark) && readFileSync(mark, 'utf8').trim().replace(/^v/, '') === version) return;
  const name = `electron-v${version}-win32-${process.arch}.zip`;
  const file = join('vendor', name);
  await fetchFile({ url: `https://github.com/electron/electron/releases/download/v${version}/${name}`, sha256: JSON.parse(readFileSync(join(dir, 'checksums.json'), 'utf8'))[name] }, file);
  rmSync(join(dir, 'dist'), { recursive: true, force: true });
  unpack(file, join(dir, 'dist'));
  writeFileSync(join(dir, 'path.txt'), 'electron.exe');
  rmSync(file);
}

async function denoiser(source, name) {
  if (existsSync(join('vendor', name, 'bin'))) return;
  const file = join('vendor', source.url.split('/').pop());
  await fetchFile(source, file);
  const tmp = join('vendor', `${name}-unpacked`);
  rmSync(tmp, { recursive: true, force: true });
  if (!windows && file.endsWith('.zip')) execFileSync('unzip', ['-q', file, '-d', tmp], { stdio: 'inherit' });
  else unpack(file, tmp);
  renameSync(join(tmp, readdirSync(tmp)[0]), join('vendor', name));
  rmSync(tmp, { recursive: true });
  rmSync(file);
}

async function renderer() {
  const newest = Math.max(...readdirSync('native').map((f) => statSync(join('native', f)).mtimeMs));
  if (existsSync(RENDERER) && statSync(RENDERER).mtimeMs > newest) return;
  const flags = ['-O3', '-ffp-contract=fast', '-fno-math-errno', '-w', 'main.c', '-o', resolve(RENDERER)];
  if (windows) {
    const zig = join('vendor', 'zig', 'ziglang', 'zig.exe');
    if (!existsSync(zig)) {
      const wheel = join('vendor', 'zig.zip');
      await fetchFile(ZIG, wheel);
      unpack(wheel, join('vendor', 'zig'));
      rmSync(wheel);
    }
    execFileSync(resolve(zig), ['cc', '-target', 'x86_64-windows-gnu', '-mcpu=x86_64_v3', ...flags], { cwd: 'native', stdio: 'inherit', env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: resolve('vendor/zig-cache'), ZIG_LOCAL_CACHE_DIR: resolve('vendor/zig-cache') } });
    rmSync(RENDERER.replace(/\.exe$/, '.pdb'), { force: true });
  } else execFileSync('clang', ['-march=native', ...flags, '-lpthread', '-lm'], { cwd: 'native', stdio: 'inherit' });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync('vendor', { recursive: true });
  if (process.argv.includes('--installer')) await denoiser(OIDN_WINDOWS, windows ? 'oidn' : 'oidn-windows');
  else {
    await Promise.all([electron(), denoiser(OIDN, 'oidn'), renderer()]);
    console.log('Ready: Electron,', RENDERER, 'and vendor/oidn');
  }
}
