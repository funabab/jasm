import type { Bytes } from '../../shared/bytes.ts';
import { storedRuns } from '../machine/snapshot.ts';
import type { Snapshot } from '../machine/snapshot.ts';

export interface LetterRun {
  at: number;
  length: number;
  isSmall: boolean;
  before: number;
  after: number;
}

export const LETTERS_ON_KEYS = ['ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ'];

const LAST_KEY = LETTERS_ON_KEYS.length - 1;
const SMALL_LETTER_BIT = 32;
const LARGEST_FILE_TO_SEARCH = 400000;
const OTHER_MEDIA = /\.(png|gif|jpe?g|midi?|mmf|wav|amr|mp3|m3g|mbac|mtra)$|^META-INF/i;
const TWO_BYTES_PER_LETTER = /a\0b\0c/i;
const CHARACTERS_AT_ONCE = 32768;

const END_OF_ZIP_DIRECTORY = 0x06054b50;
const END_OF_ZIP_DIRECTORY_SIZE = 22;
const ZIP_DIRECTORY_ENTRY = 0x02014b50;
const ZIP_DIRECTORY_ENTRY_SIZE = 46;
const ZIP_FILE_HEADER_SIZE = 30;

const TABLE_IN_TEXT = [
  /abc(?!d)/i,
  /(?<!c)def(?!g)/i,
  /(?<!f)ghi(?!j)/i,
  /(?<!i)jkl(?!m)/i,
  /(?<!l)mno(?!p)/i,
  /(?<!s)tuv(?!w)/i,
];
const TABLE_IN_CODE = ['a', 'd', 'g', 'j', 'm', 't'].map(lettersPushedInTurn);

function lettersPushedInTurn(firstLetter: string): RegExp {
  const escaped = (code: number) => '\\x' + code.toString(16).padStart(2, '0');
  const pushLetter = (offset: number) => {
    const small = firstLetter.charCodeAt(0) + offset;
    const bipush = '\\x10';
    return `${bipush}[${escaped(small)}${escaped(small - SMALL_LETTER_BIT)}]`;
  };
  const otherCode = '[^]{1,5}?';
  return new RegExp(
    `${pushLetter(0)}${otherCode}${pushLetter(1)}${otherCode}${pushLetter(2)}(?!${otherCode}${pushLetter(3)})`,
  );
}

export async function hasLetterTable(jar: ArrayBuffer | Bytes): Promise<boolean> {
  const mayHoldTable = (name: string, size: number) => size < LARGEST_FILE_TO_SEARCH && !OTHER_MEDIA.test(name);
  for await (const file of unpackFiles(jar, mayHoldTable)) {
    let text = '';
    for (let i = 0; i < file.length; i += CHARACTERS_AT_ONCE)
      text += String.fromCharCode(...file.subarray(i, i + CHARACTERS_AT_ONCE));
    if (TWO_BYTES_PER_LETTER.test(text)) text += text.replace(/\0/g, '');
    if (TABLE_IN_TEXT.every((key) => key.test(text)) || TABLE_IN_CODE.every((key) => key.test(text))) return true;
  }
  return false;
}

async function* unpackFiles(
  zip: ArrayBuffer | Bytes,
  isWanted: (name: string, size: number) => boolean,
): AsyncGenerator<Bytes, void> {
  const bytes = new Uint8Array(zip);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let end = bytes.length - END_OF_ZIP_DIRECTORY_SIZE;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_ZIP_DIRECTORY) end--;
  if (end < 0) return;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== ZIP_DIRECTORY_ENTRY) return;
    const isCompressed = view.getUint16(at + 10, true) !== 0;
    const packedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const header = view.getUint32(at + 42, true);
    const nameAt = at + ZIP_DIRECTORY_ENTRY_SIZE;
    const name = new TextDecoder().decode(bytes.subarray(nameAt, nameAt + nameLength));
    at = nameAt + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!isWanted(name, size)) continue;
    const dataAt =
      header + ZIP_FILE_HEADER_SIZE + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    const packed = bytes.subarray(dataAt, dataAt + packedSize);
    const file = isCompressed ? await inflate(packed) : packed;
    if (file) yield file;
  }
}

async function inflate(packed: Bytes): Promise<Bytes | null> {
  try {
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

export function findLetterTable(snapshot: Snapshot): LetterRun[][] | null {
  const runsOfKeys = LETTERS_ON_KEYS.map((): LetterRun[] => []);
  for (const { start, bytes } of storedRuns(snapshot)) {
    const characters = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
    for (let i = 0; i < characters.length - 2; i++) {
      const first = characters[i] ?? 0;
      const capital = first & ~SMALL_LETTER_BIT;
      if (capital < 65 || capital > 87 || first > 122 || characters[i + 1] !== first + 1) continue;
      const key = LETTERS_ON_KEYS.findIndex((letters) => letters.charCodeAt(0) === capital);
      const run = key < 0 ? null : letterRunAt(characters, i, key);
      if (run) runsOfKeys[key]?.push({ ...run, at: start / 2 + i });
    }
  }
  return runsOfKeys.every((runs) => runs.length) ? runsOfKeys : null;
}

function letterRunAt(characters: Uint16Array, at: number, key: number): LetterRun | null {
  const letters = LETTERS_ON_KEYS[key] ?? '';
  const first = characters[at] ?? 0;
  const smallBit = first & SMALL_LETTER_BIT;
  let length = 2;
  while (length < letters.length && characters[at + length] === (letters.charCodeAt(length) | smallBit)) length++;
  const before = at ? (characters[at - 1] ?? 0) : 0;
  const after = characters[at + length] ?? 0;
  const alphabetGoesOn = length === letters.length && after === first + length && key < LAST_KEY;
  if (length < 3 || alphabetGoesOn || before === first - 1) return null;
  return { at, length, isSmall: smallBit !== 0, before, after };
}
