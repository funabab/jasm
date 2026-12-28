import type { Bytes } from '../../../web/src/shared/bytes.ts';
import { compress, decompress } from '../../../web/src/shared/compression.ts';
import { errorMessage } from '../../../web/src/shared/errors.ts';
import { isBoolean, isNumber, isString, recordOf } from '../../../web/src/shared/guards.ts';
import type { Moment } from '../../../web/src/emulator/messages.ts';
import type { JasmStorage, PlayerSettings, SavedMoment } from '../types.ts';
import { JasmError } from './jasm-error.ts';
import { validSettings } from './settings/values.ts';

interface MomentNote {
  build: string;
  width: number;
  height: number;
  address: string;
  picture: number;
  sound: number;
  clock: number;
  screen: string;
}

const isMomentNote = recordOf<MomentNote & { hasThumb?: boolean }>(
  {
    build: isString,
    width: isNumber,
    height: isNumber,
    address: (v): v is string => isString(v) && /^\d+$/.test(v),
    picture: isNumber,
    sound: isNumber,
    clock: isNumber,
    screen: isString,
  },
  { hasThumb: isBoolean },
);

const NOTE = '/note';
const MEMORY = '/memory';
const PICTURE = '/picture';
const toBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function fromBytes(bytes: Uint8Array | null | undefined): unknown {
  if (!bytes?.length) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

const bytesOf = async (blob: Blob): Promise<Bytes> => new Uint8Array(await blob.arrayBuffer());

const latestChange = new WeakMap<JasmStorage, Promise<void>>();

function afterOtherChanges(storage: JasmStorage, change: () => Promise<void>): Promise<void> {
  const done = (latestChange.get(storage) ?? Promise.resolve()).then(change);
  latestChange.set(
    storage,
    done.catch(() => {}),
  );
  return done;
}

export class Keeper {
  private readonly storage: JasmStorage;
  private readonly waiting = new Map<string, Uint8Array>();
  private readonly writing = new Map<string, Promise<void>>();
  private readonly waitingChanges = new Map<string, { changes: Partial<PlayerSettings>; written: Promise<void> }>();

  constructor(storage: JasmStorage) {
    this.storage = storage;
  }

  private async ask<T>(what: string, answer: () => Promise<T>): Promise<T> {
    try {
      return await answer();
    } catch (e) {
      throw new JasmError('storage-failed', `The storage could not ${what}: ${errorMessage(e)}`, e);
    }
  }

  private load(key: string): Promise<Uint8Array | null | undefined> {
    return this.ask(`load ${key}`, () => this.storage.load(key));
  }

  private save(key: string, value: Uint8Array): Promise<void> {
    this.waiting.set(key, value);
    const running = this.writing.get(key);
    if (running) return running;
    const writeLatest = async () => {
      try {
        for (let next = this.waiting.get(key); next; next = this.waiting.get(key)) {
          this.waiting.delete(key);
          const latest = next;
          await this.ask(`save ${key}`, () => this.storage.save(key, latest));
        }
      } finally {
        this.writing.delete(key);
      }
    };
    const written = Promise.resolve().then(writeLatest);
    this.writing.set(key, written);
    return written;
  }

  private async remove(key: string): Promise<void> {
    await this.ask(`remove ${key}`, () => this.storage.remove(key));
  }

  async loadSettings(gameId: string): Promise<Record<'shared' | 'own', Partial<PlayerSettings>>> {
    const [shared, own] = await Promise.all([this.load('settings'), this.load(`${gameId}/settings`)]);
    return { shared: validSettings(fromBytes(shared)), own: validSettings(fromBytes(own)) };
  }

  changeSettings(gameId: string | null, changes: Partial<PlayerSettings>): Promise<void> {
    const key = gameId ? `${gameId}/settings` : 'settings';
    const waiting = this.waitingChanges.get(key);
    if (waiting) {
      Object.assign(waiting.changes, changes);
      return waiting.written;
    }
    const all = { ...changes };
    const written = afterOtherChanges(this.storage, async () => {
      const kept = await this.load(key).finally(() => this.waitingChanges.delete(key));
      await this.save(key, toBytes({ ...validSettings(fromBytes(kept)), ...all }));
    });
    this.waitingChanges.set(key, { changes: all, written });
    return written;
  }

  async loadScreen(gameId: string): Promise<string | undefined> {
    const screen = fromBytes(await this.load(`${gameId}/screen`));
    return isString(screen) ? screen : undefined;
  }

  saveScreen(gameId: string, screen: string): Promise<void> {
    return this.save(`${gameId}/screen`, toBytes(screen));
  }

  async loadGameSave(gameId: string): Promise<Bytes | undefined> {
    const save = await this.load(`${gameId}/save`);
    return save?.length ? new Uint8Array(save) : undefined;
  }

  saveGameSave(gameId: string, save: Uint8Array): Promise<void> {
    return this.save(`${gameId}/save`, save);
  }

  async saveMoment(gameId: string, moment: Moment, build: string, thumb: Blob | null): Promise<SavedMoment> {
    const when = new Date();
    const id = String(when.getTime());
    const key = `${gameId}/moments/${id}`;
    const { memory, h, px, width, height, sound, clock } = moment;
    const note: MomentNote = {
      build,
      width,
      height,
      address: String(h),
      picture: px,
      sound,
      clock,
      screen: `${width}x${height}`,
    };
    await this.save(key + MEMORY, await bytesOf(await compress(memory)));
    if (thumb) await this.save(key + PICTURE, await bytesOf(thumb));
    await this.save(key + NOTE, toBytes({ ...note, hasThumb: !!thumb }));
    return { id, when, picture: thumb, isOutdated: false };
  }

  async listMoments(gameId: string, build: string): Promise<SavedMoment[]> {
    const prefix = `${gameId}/moments/`;
    const keys = await this.ask(`list ${prefix}`, () => this.storage.list(prefix));
    const ids = keys.filter((key) => key.endsWith(NOTE)).map((key) => key.slice(prefix.length, -NOTE.length));
    const moments = await Promise.all(
      ids.map(async (id): Promise<SavedMoment> => {
        const note = fromBytes(await this.load(prefix + id + NOTE));
        const isReadable = isMomentNote(note);
        const picture = isReadable && note.hasThumb ? await this.load(prefix + id + PICTURE) : null;
        return {
          id,
          when: new Date(Number(id)),
          picture: picture ? new Blob([new Uint8Array(picture)], { type: 'image/webp' }) : null,
          isOutdated: !isReadable || note.build !== build,
        };
      }),
    );
    return moments.sort((a, b) => b.when.getTime() - a.when.getTime());
  }

  async loadMoment(gameId: string, id: string, build: string): Promise<{ moment: Moment; screen: string }> {
    const key = `${gameId}/moments/${id}`;
    const note = fromBytes(await this.load(key + NOTE));
    if (!isMomentNote(note)) throw new JasmError('storage-failed', `The moment ${id} is missing or damaged.`);
    if (note.build !== build)
      throw new JasmError('moment-outdated', `The moment ${id} was saved by another version of jasm-player.`);
    const packed = await this.load(key + MEMORY);
    if (!packed?.length) throw new JasmError('storage-failed', `The memory of the moment ${id} is missing.`);
    const memory = await this.ask(`unpack the moment ${id}`, () => decompress(new Blob([new Uint8Array(packed)])));
    const { width, height, address, picture, sound, clock, screen } = note;
    return { moment: { width, height, h: BigInt(address), px: picture, sound, clock, memory }, screen };
  }

  async removeMoment(gameId: string, id: string): Promise<void> {
    for (const part of [NOTE, PICTURE, MEMORY]) await this.remove(`${gameId}/moments/${id}${part}`);
  }

  async finishWriting(): Promise<void> {
    await latestChange.get(this.storage);
    await Promise.allSettled(this.writing.values());
  }
}
