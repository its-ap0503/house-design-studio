/** Shape of `window.desktop`, shared by the preload script and the app. */

export interface OpenedFile {
  path: string;
  name: string;
  bytes: Uint8Array;
}

export interface FileKind {
  /** Label shown in the dialog, such as `PDF drawing set`. */
  label: string;
  ext: string[];
}

export interface RecoveryFile {
  id: string;
  name: string;
  path: string | null;
  at: number;
}

export interface GpuInfo {
  /** Name of the graphics card in use, when Windows tells. */
  name: string;
  software: boolean;
  webgpu: boolean;
}

export interface DenoiseInput {
  width: number;
  height: number;
  /** Three floats a pixel, linear light. */
  color: Float32Array;
  albedo: Float32Array;
  normal: Float32Array;
}

export type MenuCommand = 'new' | 'open' | 'save' | 'save-as' | 'undo' | 'redo' | 'quit-request';

export interface DesktopApi {
  platform: string;
  version: string;
  openFile(kinds: FileKind[], title: string): Promise<OpenedFile | null>;
  /** Asks where to save, writes there and returns the path. */
  saveAs(name: string, kinds: FileKind[], bytes: Uint8Array): Promise<string | null>;
  /** Writes to a file that was opened or saved before. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  read(path: string): Promise<OpenedFile>;
  reveal(path: string): Promise<void>;
  /** Asks for a folder and writes several files into it. */
  saveFolder(files: { name: string; bytes: Uint8Array }[]): Promise<string | null>;
  /** Opens a copy in the program Windows uses for such files, for printing. */
  openCopy(name: string, bytes: Uint8Array): Promise<void>;
  prefs(): Promise<string | null>;
  setPrefs(json: string): Promise<void>;
  keep(id: string, name: string, path: string | null, bytes: Uint8Array): Promise<void>;
  recoverable(): Promise<RecoveryFile[]>;
  recover(id: string): Promise<Uint8Array>;
  forget(id: string): Promise<void>;
  /** Finished pictures and films stay in the app's own folder, as PNG and MP4. `note` is what the app wants to remember about one, as JSON. */
  keepPicture(id: string, house: string, note: string, bytes: Uint8Array | null): Promise<void>;
  pictures(house: string): Promise<string[]>;
  picture(id: string, house: string): Promise<Uint8Array>;
  dropPicture(id: string, house: string): Promise<void>;
  gpu(): Promise<GpuInfo>;
  /** Cleans noise with Open Image Denoise. Null when it is not installed or fails. */
  denoise(input: DenoiseInput): Promise<Float32Array | null>;
  setWindow(state: { title: string; dirty: boolean; dark: boolean }): void;
  quit(): void;
  onCommand(cb: (c: MenuCommand) => void): () => void;
  onOpenPath(cb: (path: string) => void): () => void;
}
