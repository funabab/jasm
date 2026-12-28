import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const FOLDER = 'jasm-player';

export function findSavesFolder(platform = process.platform, environment = process.env, home = os.homedir()): string {
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', FOLDER);
  if (platform === 'win32') return path.join(environment.APPDATA ?? path.join(home, 'AppData', 'Roaming'), FOLDER);
  return path.join(environment.XDG_DATA_HOME || path.join(home, '.local', 'share'), FOLDER);
}

const fileNameOf = (key: string) =>
  encodeURIComponent(key).replaceAll(/[^\w%-]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
const isMissing = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'ENOENT';

export class SavesFolder {
  readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  private readonly pathOf = (key: string) => path.join(this.folder, fileNameOf(key));

  async load(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.pathOf(key));
    } catch (e) {
      if (isMissing(e)) return null;
      throw e;
    }
  }

  async save(key: string, value: Uint8Array): Promise<void> {
    await fs.mkdir(this.folder, { recursive: true });
    const unfinished = path.join(this.folder, `${randomUUID()}.unfinished`);
    try {
      await fs.writeFile(unfinished, value);
      await fs.rename(unfinished, this.pathOf(key));
    } catch (e) {
      await fs.rm(unfinished, { force: true });
      throw e;
    }
  }

  async remove(key: string): Promise<void> {
    await fs.rm(this.pathOf(key), { force: true });
  }

  async list(prefix: string): Promise<string[]> {
    const names = await fs.readdir(this.folder).catch((e: unknown) => {
      if (isMissing(e)) return [];
      throw e;
    });
    return names
      .filter((name) => !name.includes('.'))
      .map((name) => decodeURIComponent(name))
      .filter((key) => key.startsWith(prefix));
  }
}
