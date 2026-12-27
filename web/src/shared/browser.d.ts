// What some browsers have and TypeScript's own lists do not, because it is no standard yet or no longer.
// Everything here may be missing, so it is asked for before it is used.

type DiskMode = { mode?: 'read' | 'readwrite' };
interface FileSystemHandle {
  queryPermission(o?: DiskMode): Promise<PermissionState>;
  requestPermission(o?: DiskMode): Promise<PermissionState>;
}
interface FileSystemFileHandle {
  move?(name: string): Promise<void>;
}
interface FileSystemDirectoryHandle {
  move?(name: string): Promise<void>;
}
interface ScreenOrientation {
  /** Chrome on Android, in full screen: turns the display. */
  lock?(to: 'landscape' | 'portrait'): Promise<void>;
}
interface Window {
  /** Chrome and its like: a folder of the visitor's own. */
  showDirectoryPicker?(o?: DiskMode & { id?: string }): Promise<FileSystemDirectoryHandle>;
  /** Only WebKit has it. */
  GestureEvent?: object;
  /** Chrome and its like: files opened with the installed app. */
  readonly launchQueue?: { setConsumer(f: (p: { readonly files: readonly FileSystemFileHandle[] }) => void): void };
}
/** Chrome and its like: the browser would install the page, and lets it ask when. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<unknown>;
}
interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}
interface DataTransferItem {
  /** Not in Firefox: what was dropped, which may be a folder. */
  getAsFileSystemHandle?(): Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null>;
}
interface Navigator {
  /** Whether the visitor asked their browser to save data. */
  readonly connection?: { readonly saveData?: boolean };
  /** Safari on a phone: opened from the home screen. */
  readonly standalone?: boolean;
}
