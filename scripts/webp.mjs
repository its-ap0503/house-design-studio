/*
 * Packs the PNG pictures in `out/pictures` as WebP into `public/pictures`. Chrome does the packing.
 *   node scripts/webp.mjs [kind]   with CHROME set when Chrome is not found by itself
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const QUALITY = { designs: 0.72, items: 0.8, openings: 0.8, interiors: 0.76 };
const only = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined), channel: process.env.CHROME || existsSync('/usr/bin/google-chrome') ? undefined : 'chrome', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
let [n, bytes] = [0, 0];
for (const kind of Object.keys(QUALITY)) {
  const from = join('out/pictures', kind);
  if ((only && only !== kind) || !existsSync(from)) continue;
  const to = join('public/pictures', kind);
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from).filter((x) => x.endsWith('.png'))) {
    const target = join(to, f.replace(/\.png$/, '.webp'));
    if (existsSync(target) && statSync(target).mtimeMs > statSync(join(from, f)).mtimeMs) continue;
    const out = await page.evaluate(async ([data, quality]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const c = new OffscreenCanvas(bitmap.width, bitmap.height);
      c.getContext('2d').drawImage(bitmap, 0, 0);
      const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
      let s = '';
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      return btoa(s);
    }, [readFileSync(join(from, f)).toString('base64'), QUALITY[kind]]);
    const b = Buffer.from(out, 'base64');
    writeFileSync(target, b);
    n++;
    bytes += b.length;
  }
}
await browser.close();
console.log(n, 'pictures,', Math.round(bytes / 1024), 'KB');
