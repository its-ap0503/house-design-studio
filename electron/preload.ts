import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi, MenuCommand } from './api';

const listen = <T>(channel: string, cb: (x: T) => void): (() => void) => {
  const f = (_: unknown, x: T) => cb(x);
  ipcRenderer.on(channel, f);
  return () => void ipcRenderer.removeListener(channel, f);
};

const api: DesktopApi = {
  platform: process.platform,
  version: process.versions.electron ?? '',
  openFile: (kinds, title) => ipcRenderer.invoke('file:open', kinds, title),
  saveAs: (name, kinds, bytes) => ipcRenderer.invoke('file:save-as', name, kinds, bytes),
  write: (path, bytes) => ipcRenderer.invoke('file:write', path, bytes),
  read: (path) => ipcRenderer.invoke('file:read', path),
  reveal: (path) => ipcRenderer.invoke('file:reveal', path),
  saveFolder: (files) => ipcRenderer.invoke('file:folder', files),
  openCopy: (name, bytes) => ipcRenderer.invoke('file:open-copy', name, bytes),
  prefs: () => ipcRenderer.invoke('prefs:get'),
  setPrefs: (json) => ipcRenderer.invoke('prefs:set', json),
  keep: (id, name, path, bytes) => ipcRenderer.invoke('recovery:keep', id, name, path, bytes),
  recoverable: () => ipcRenderer.invoke('recovery:list'),
  recover: (id) => ipcRenderer.invoke('recovery:read', id),
  forget: (id) => ipcRenderer.invoke('recovery:forget', id),
  keepPicture: (id, house, note, bytes) => ipcRenderer.invoke('pictures:keep', id, house, note, bytes),
  pictures: (house) => ipcRenderer.invoke('pictures:list', house),
  picture: (id, house) => ipcRenderer.invoke('pictures:read', id, house),
  dropPicture: (id, house) => ipcRenderer.invoke('pictures:drop', id, house),
  gpu: () => ipcRenderer.invoke('gpu:info'),
  denoise: (input) => ipcRenderer.invoke('render:denoise', input),
  setWindow: (state) => ipcRenderer.send('window:state', state),
  quit: () => ipcRenderer.send('window:quit'),
  onCommand: (cb) => listen<MenuCommand>('command', cb),
  onOpenPath: (cb) => listen<string>('open-path', cb),
};

contextBridge.exposeInMainWorld('desktop', api);
