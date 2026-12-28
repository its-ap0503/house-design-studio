import { existsSync } from 'node:fs';

// On Linux the Windows build of the denoiser is kept beside the one for Linux (`node scripts/tools.mjs --installer`).
const denoiser = ['vendor/oidn-windows', 'vendor/oidn'].find((d) => existsSync(`${d}/bin/oidnDenoise.exe`));
if (!denoiser) throw new Error('The denoiser for Windows is missing. Run: node scripts/tools.mjs --installer');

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
  ],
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
    artifactName: 'House Design Studio Setup ${version}.${ext}',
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
  portable: { artifactName: 'House Design Studio ${version} portable.${ext}' },
};
