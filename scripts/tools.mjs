/*
 * Fetches and builds what `scripts/pictures-all.mjs` needs, all inside the `vendor` folder: the command line renderer
 * and Intel's denoiser. On Windows a portable compiler (Zig) is used, so nothing has to be installed.
 *   node scripts/tools.mjs
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const windows = process.platform === 'win32';
const ZIG = { url: 'https://files.pythonhosted.org/packages/c8/6c/2013114fa780f0cf490cdc98bdd5bf7dce706a5dbd86e50ec4132cf7d4b1/ziglang-0.17.1-py3-none-win_amd64.whl', sha256: '69c3dfc3aff6a297ec4017aa904782c0e450eb988982d7f675d83edce27526fb' };
const OIDN = windows ? 'https://github.com/RenderKit/oidn/releases/download/v2.5.1/oidn-2.5.1.x64.windows.zip' : 'https://github.com/RenderKit/oidn/releases/download/v2.5.1/oidn-2.5.1.x86_64.linux.tar.gz';

mkdirSync('vendor', { recursive: true });

async function fetchFile(url, to, sha256) {
  if (existsSync(to)) return;
  console.log('Fetching', url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  const data = Buffer.from(await r.arrayBuffer());
  if (sha256 && createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`${url} is not the file it should be`);
  writeFileSync(`${to}.part`, data);
  renameSync(`${to}.part`, to);
}

/** Unpacks an archive with the tar that both Windows 11 and Linux have. */
function unpack(archive, to) {
  mkdirSync(to, { recursive: true });
  execFileSync(windows ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', resolve(archive), '-C', resolve(to)], { stdio: 'inherit' });
}

export const RENDERER = join('vendor', windows ? 'hds-render.exe' : 'hds-render');

async function denoiser() {
  if (existsSync(join('vendor', 'oidn', 'bin'))) return;
  const file = join('vendor', OIDN.split('/').pop());
  await fetchFile(OIDN, file);
  const tmp = join('vendor', 'oidn-unpacked');
  unpack(file, tmp);
  renameSync(join(tmp, readdirSync(tmp)[0]), join('vendor', 'oidn'));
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
      await fetchFile(ZIG.url, wheel, ZIG.sha256);
      unpack(wheel, join('vendor', 'zig'));
      rmSync(wheel);
    }
    execFileSync(resolve(zig), ['cc', '-target', 'x86_64-windows-gnu', '-mcpu=x86_64_v3', ...flags], { cwd: 'native', stdio: 'inherit', env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: resolve('vendor/zig-cache'), ZIG_LOCAL_CACHE_DIR: resolve('vendor/zig-cache') } });
    rmSync(RENDERER.replace(/\.exe$/, '.pdb'), { force: true });
  } else execFileSync('clang', ['-march=native', ...flags, '-lpthread', '-lm'], { cwd: 'native', stdio: 'inherit' });
}

await Promise.all([denoiser(), renderer()]);
console.log('Ready:', RENDERER, 'and vendor/oidn');
