/*
 * Collects the licences of everything that is built into the app: `node scripts/licences.mjs`. Run it after adding a
 * package. Texts that a package leaves out are in scripts/licences. Electron and the denoiser bring their own licence
 * files, which the installer copies.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const json = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
const found = new Map();

function add(name, from) {
  // Packages may have their own copy of another package, so the search goes outwards as Node's does.
  let dir = from;
  while (!existsSync(join(dir, 'node_modules', name, 'package.json'))) {
    if (dir === '.') return;
    dir = dir.slice(0, Math.max(0, dir.lastIndexOf('node_modules') - 1)) || '.';
  }
  const home = join(dir, 'node_modules', name);
  if (found.has(home)) return;
  const p = json(home);
  const files = readdirSync(home).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts)$/.test(f));
  const texts = files.map((f) => readFileSync(join(home, f), 'utf8').trim());
  const own = `scripts/licences/${name.replace('@', '').replace('/', '-')}.txt`;
  if (existsSync(own)) texts.splice(0, texts.length, readFileSync(own, 'utf8').trim());
  if (!texts.length) {
    const readme = readdirSync(home).find((f) => /^readme/i.test(f));
    const part = readme && readFileSync(join(home, readme), 'utf8').match(/#+\s*licen[cs]e[\s\S]*/i)?.[0];
    texts.push(part?.trim() ?? `Licence: ${typeof p.license === 'string' ? p.license : 'see the home page'}`);
  }
  found.set(home, { title: `${p.name} ${p.version}`, licence: typeof p.license === 'string' ? p.license : '', texts });
  for (const d of Object.keys({ ...p.dependencies })) add(d, home);
}

for (const d of Object.keys(json('.').dependencies)) add(d, '.');
const helpers = 'node_modules/pdfjs-dist/wasm';
for (const [title, file] of [['JBIG2 decoder', 'LICENSE_JBIG2'], ['OpenJPEG', 'LICENSE_OPENJPEG'], ['qcms', 'LICENSE_QCMS']]) found.set(file, { title: `${title} (in PDF reading)`, licence: '', texts: [readFileSync(join(helpers, file), 'utf8').trim()] });
for (const f of readdirSync('node_modules/pdfjs-dist/standard_fonts').filter((n) => /^LICENSE/.test(n))) found.set(f, { title: `Standard fonts, ${f.replace('LICENSE_', '')} (in PDF reading)`, licence: '', texts: [readFileSync(join('node_modules/pdfjs-dist/standard_fonts', f), 'utf8').trim()] });
found.set('plex', { title: 'IBM Plex', licence: 'OFL-1.1', texts: [readFileSync('src/assets/fonts/OFL.txt', 'utf8').trim()] });

const rule = '='.repeat(78);
const parts = [...found.values()].sort((a, b) => a.title.localeCompare(b.title));
writeFileSync('public/licences.txt', `House Design Studio is made with these open source parts, with thanks to the people who wrote them.
Electron and Chromium: see LICENSE.electron.txt and LICENSES.chromium.html beside the app.
Intel Open Image Denoise: see resources/oidn/doc beside the app.

${parts.map((p) => `${rule}\n${p.title}${p.licence ? `  (${p.licence})` : ''}\n${rule}\n\n${p.texts.join('\n\n')}`).join('\n\n\n')}\n`);
console.log(`${parts.length} parts written to public/licences.txt`);
