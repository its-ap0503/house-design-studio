// Turns SVG drawings into one PNG with the drawing font: node scripts/look/shot.mjs out.png <width> <file.svg> [more.svg …]
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [out, width, ...files] = process.argv.slice(2);
const linux = '/usr/bin/google-chrome';
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : existsSync(linux) ? { executablePath: linux } : { channel: 'msedge' }), headless: true, args: ['--no-sandbox'] });
const face = (weight, file) => `@font-face{font-family:"Plex Condensed";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(`src/assets/fonts/${file}.woff2`).toString('base64')})}`;
const page = await browser.newPage({ viewport: { width: Number(width), height: 600 } });
await page.setContent(`<style>${face(400, 'IBMPlexSansCondensed-Regular')}${face(500, 'IBMPlexSansCondensed-Medium')}body{margin:0;background:#fff;display:grid;grid-template-columns:repeat(${Math.min(files.length, 3)},1fr);gap:8px}svg{width:100%;height:auto;display:block}</style>${files.map((f) => readFileSync(f, 'utf8')).join('')}`);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(150);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
