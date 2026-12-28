/*
 * Packs the built app for Windows into release/: an installer and a version that runs without installing.
 *   node scripts/installer.mjs          both
 *   node scripts/installer.mjs --dir    only the folder with the app in it, which is quick
 */
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { Platform, build } from 'electron-builder';
import config from '../electron-builder.mjs';

if (process.platform !== 'win32') {
  // An installer writes its own uninstaller by being run once, which takes Windows. The packer can also read it out of
  // the file, but does so only on one kind of Mac.
  const require = createRequire(import.meta.url);
  const { WineVmManager } = require('app-builder-lib/out/vm/WineVm');
  const { UninstallerReader } = require('app-builder-lib/out/targets/nsis/nsisUtil');
  WineVmManager.prototype.exec = async (file) => {
    await UninstallerReader.exec(file, join(dirname(file), `${basename(file, 'exe')}__uninstaller.exe`));
    return '';
  };
}

const files = await build({ targets: Platform.WINDOWS.createTarget(process.argv.includes('--dir') ? 'dir' : undefined), config, publish: 'never' });
console.log(files.join('\n'));
