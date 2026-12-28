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
  lock?(to: 'landscape' | 'portrait'): Promise<void>;
}
interface Window {
  showDirectoryPicker?(o?: DiskMode & { id?: string }): Promise<FileSystemDirectoryHandle>;
  GestureEvent?: object;
  readonly launchQueue?: {
    setConsumer(consumer: (launch: { readonly files: readonly FileSystemFileHandle[] }) => void): void;
  };
}
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<unknown>;
}
interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}
interface DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null>;
}
interface Navigator {
  readonly connection?: { readonly saveData?: boolean };
  readonly standalone?: boolean;
}
interface Document {
  readonly featurePolicy?: { allowsFeature(name: string): boolean };
}
