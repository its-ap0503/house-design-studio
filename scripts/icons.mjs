/*
 * Draws the app's icons from the SVG files in build/: `node scripts/icons.mjs`. The results are kept in the repository,
 * so this is only needed after a change to the drawings. Small sizes come from a simpler drawing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'msedge' });
const page = await browser.newPage();

async function png(svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${readFileSync(`build/${svg}.svg`, 'utf8')}`);
  return page.screenshot({ omitBackground: true });
}

/** Red, green, blue and cover of every pixel, from the top row down. */
const pixels = (shot) => page.evaluate(async (b64) => {
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob(), { premultiplyAlpha: 'none' });
  const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
  g.drawImage(img, 0, 0);
  return [...g.getImageData(0, 0, img.width, img.height).data];
}, shot.toString('base64'));

/** Parts of Windows and the installer cannot read small icons as PNG, so those are stored as bitmaps with an empty mask. */
async function bitmap(shot, size) {
  const px = await pixels(shot);
  const mask = Math.ceil(size / 32) * 4 * size;
  const out = Buffer.alloc(40 + size * size * 4 + mask);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = ((size - 1 - y) * size + x) * 4;
    const to = 40 + (y * size + x) * 4;
    [out[to], out[to + 1], out[to + 2], out[to + 3]] = [px[from + 2], px[from + 1], px[from], px[from + 3]];
  }
  return out;
}

/** An icon file for Windows is a list of pictures with a short table in front. */
function ico(pictures) {
  const head = Buffer.alloc(6 + pictures.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(({ size, bytes }, i) => {
    const o = 6 + i * 16;
    head[o] = head[o + 1] = size % 256;
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(bytes.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += bytes.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.bytes)]);
}

for (const [name, small] of [['icon', 'icon-small'], ['file', 'file']]) {
  const pictures = [];
  for (const size of SIZES) {
    const shot = await png(size <= 40 ? small : name, size);
    pictures.push({ size, bytes: size < 128 ? await bitmap(shot, size) : shot });
  }
  writeFileSync(`build/${name}.ico`, ico(pictures));
}
writeFileSync('build/icon.png', await png('icon', 512));

/** The installer takes plain bitmaps only: rows from the bottom up, blue first, each row filled up to four bytes. */
async function bmp(file, width, height, body) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>body{margin:0;width:${width}px;height:${height}px;overflow:hidden;position:relative;font:600 15px 'Segoe UI',sans-serif}</style>${body}`);
  const px = await pixels(await page.screenshot());
  const row = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * height);
  out.write('BM');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = ((height - 1 - y) * width + x) * 4;
    const to = 54 + y * row + x * 3;
    [out[to], out[to + 1], out[to + 2]] = [px[from + 2], px[from + 1], px[from]];
  }
  writeFileSync(`build/${file}.bmp`, out);
}

const drawing = (name, style) => readFileSync(`build/${name}.svg`, 'utf8').replace('<svg ', `<svg style="position:absolute;${style}" `);
const lines = 'background:linear-gradient(#ffffff1f 1px,transparent 1px) 0 0/20px 20px,linear-gradient(90deg,#ffffff1f 1px,transparent 1px) 0 0/20px 20px,linear-gradient(#1d5fb8,#0c3264)';
await bmp('sidebar', 164, 314, `<div style="position:absolute;inset:0;${lines}"></div>${drawing('icon', 'left:42px;top:66px;width:80px;height:80px')}<div style="position:absolute;top:164px;width:100%;text-align:center;color:#fff;line-height:1.35">House<br>Design Studio</div>`);
await bmp('header', 150, 57, `<div style="position:absolute;inset:0;background:#fff"></div>${drawing('icon', 'right:8px;top:8px;width:41px;height:41px')}`);
await browser.close();
