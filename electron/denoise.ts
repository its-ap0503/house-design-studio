import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from 'electron';
import type { DenoiseInput } from './api';

/** Picture file with 32-bit floats, rows from the bottom up. */
function pfm(src: Float32Array, w: number, h: number): Buffer {
  const head = Buffer.from(`PF\n${w} ${h}\n-1.0\n`, 'latin1');
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) out.set(src.subarray(y * w * 3, (y + 1) * w * 3), (h - 1 - y) * w * 3);
  return Buffer.concat([head, Buffer.from(out.buffer)]);
}

function readPfm(b: Buffer, w: number, h: number): Float32Array {
  const bytes = w * h * 12;
  const all = new Float32Array(new Uint8Array(b.subarray(b.length - bytes)).buffer);
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) out.set(all.subarray((h - 1 - y) * w * 3, (h - y) * w * 3), y * w * 3);
  return out;
}

function tool(): string | null {
  const exe = process.platform === 'win32' ? 'oidnDenoise.exe' : 'oidnDenoise';
  const places = [join(process.resourcesPath ?? '', 'oidn', 'bin', exe), join(app.getAppPath(), 'vendor', 'oidn', 'bin', exe)];
  return places.find((p) => existsSync(p)) ?? null;
}

const running = new Set<ReturnType<typeof spawn>>();
export const stopDenoisers = (): void => running.forEach((p) => p.kill());

export async function denoise(i: DenoiseInput): Promise<Float32Array | null> {
  const exe = tool();
  const px = i.width * i.height * 3;
  if (!exe || !(i.width > 0 && i.height > 0) || i.color.length !== px || i.albedo.length !== px || i.normal.length !== px) return null;
  const dir = await mkdtemp(join(tmpdir(), 'house-design-'));
  try {
    const file = (n: string) => join(dir, `${n}.pfm`);
    await Promise.all([writeFile(file('color'), pfm(i.color, i.width, i.height)), writeFile(file('albedo'), pfm(i.albedo, i.width, i.height)), writeFile(file('normal'), pfm(i.normal, i.width, i.height))]);
    const run = (device: string) =>
      new Promise<boolean>((resolve) => {
        const lib = join(exe, '..', '..', 'lib');
        const p = spawn(exe, ['-d', device, '--hdr', file('color'), '--alb', file('albedo'), '--nrm', file('normal'), '-o', file('out')], {
          stdio: 'ignore', windowsHide: true, env: { ...process.env, LD_LIBRARY_PATH: lib },
        });
        running.add(p);
        const timer = setTimeout(() => p.kill(), 180_000);
        const done = (ok: boolean) => {
          clearTimeout(timer);
          running.delete(p);
          resolve(ok);
        };
        p.on('error', () => done(false));
        p.on('exit', (code) => done(code === 0));
      });
    // The graphics card first, then the processor, which always works.
    if (!(await run('default')) && !(await run('cpu'))) return null;
    return readPfm(await readFile(file('out')), i.width, i.height);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
