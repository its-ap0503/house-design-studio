import { existsSync, globSync } from 'node:fs';
import { dirname } from 'node:path';

// On Linux the Windows build of the denoiser is kept beside the one for Linux (`node scripts/tools.mjs --installer`).
const denoiser = ['vendor/oidn-windows', 'vendor/oidn'].find((d) => existsSync(`${d}/bin/oidnDenoise.exe`));
if (!denoiser) throw new Error('The denoiser for Windows is missing. Run: node scripts/tools.mjs --installer');

// The denoiser needs three files of Microsoft's C++ runtime, which a new PC may not have. Visual Studio keeps the ones
// that may be passed on in a folder of their own. Without it the app uses its own filter on such PCs.
const runtime = process.platform === 'win32' ? globSync('C:/Program Files*/Microsoft Visual Studio/*/*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT/vcruntime140_1.dll').sort().at(-1) : undefined;
console.log(runtime ? `C++ runtime from ${dirname(runtime)}` : 'No C++ runtime to pack, so the denoiser needs the one of the PC');

/** @type {import('electron-builder').Configuration} */
export default {
  appId: 'in.housedesign.studio',
  productName: 'House Design Studio',
  copyright: `© ${new Date().getFullYear()} Alok Pandey`,
  directories: { output: 'release', buildResources: 'build' },
  // Vite and esbuild have put all code into the two folders, so no packages go in.
  files: ['dist/**/*', 'dist-electron/**/*', 'package.json', '!node_modules/**/*'],
  extraResources: [
    { from: `${denoiser}/bin`, to: 'oidn/bin', filter: ['*.dll', 'oidnDenoise.exe'] },
    { from: `${denoiser}/doc`, to: 'oidn/doc', filter: ['LICENSE.txt', 'third-party*.txt'] },
    ...(runtime ? [{ from: dirname(runtime), to: 'oidn/bin', filter: ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'] }] : []),
  ],
  // Beside the app, next to the licences of Electron and Chromium.
  extraFiles: [{ from: 'LICENSE', to: 'LICENSE.txt' }, { from: 'NOTICE', to: 'NOTICE.txt' }],
  asar: true,
  npmRebuild: false,
  compression: 'normal',
  // The app never looks for updates or anything else on the internet.
  publish: null,
  electronLanguages: ['en-US', 'en-GB', 'hi'],
  fileAssociations: [{ ext: 'house', name: 'House design', description: 'House design', icon: 'build/file.ico', role: 'Editor' }],
  win: {
    icon: 'build/icon.ico',
    target: [{ target: 'nsis', arch: ['x64'] }, { target: 'portable', arch: ['x64'] }],
    // The files are not signed, as that takes a paid certificate.
    signAndEditExecutable: true,
  },
  nsis: {
    artifactName: 'House-Design-Studio-Setup-${version}.${ext}',
    oneClick: false,
    perMachine: false,
    allowElevation: true,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'House Design Studio',
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    installerSidebar: 'build/sidebar.bmp',
    uninstallerSidebar: 'build/sidebar.bmp',
    installerHeader: 'build/header.bmp',
    // Houses, pictures and settings stay when the app is removed.
    deleteAppDataOnUninstall: false,
    differentialPackage: false,
  },
  portable: { artifactName: 'House-Design-Studio-${version}-portable.${ext}' },
};
