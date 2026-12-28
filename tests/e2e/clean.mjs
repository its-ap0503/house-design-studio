/*
 * Cleans a small noisy picture with the denoiser that came with the app, to see that it starts and does its work.
 *   node tests/e2e/clean.mjs <path of oidnDenoise>
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'hds-clean-'));
const [from, to] = [join(dir, 'in.pfm'), join(dir, 'out.pfm')];
const SIZE = 128;
const head = Buffer.from(`PF\n${SIZE} ${SIZE}\n-1.0\n`);
let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2;
writeFileSync(from, Buffer.concat([head, Buffer.from(Float32Array.from({ length: SIZE * SIZE * 3 }, noise).buffer)]));

/** How far neighbouring points lie apart. */
const roughness = (file) => {
  const all = readFileSync(file);
  const data = all.subarray(all.length - SIZE * SIZE * 12);
  let sum = 0;
  for (let i = 0; i + 15 < data.length; i += 12) sum += Math.abs(data.readFloatLE(i) - data.readFloatLE(i + 12 > data.length - 4 ? i : i + 12));
  return sum / (SIZE * SIZE);
};
const run = spawnSync(process.argv[2], ['--hdr', from, '-o', to], { encoding: 'utf8', windowsHide: true });
if (run.status !== 0) {
  console.log('FAIL  the denoiser does not run', run.status, run.error?.message ?? '', run.stdout, run.stderr);
  process.exit(1);
}
const [before, after] = [roughness(from), roughness(to)];
const ok = after < before / 4;
console.log(ok ? 'ok   ' : 'FAIL ', `the denoiser makes a picture smooth (${before.toFixed(3)} to ${after.toFixed(3)})`);
process.exit(ok ? 0 : 1);
