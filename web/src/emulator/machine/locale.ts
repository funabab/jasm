const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_OF_DIRECTORY_SIZE = 22;
const ENTRY_HEADER_SIZE = 46;
const LONGEST_COMMENT = 65535;
const LANGUAGE_FILE = /(?:^|\/)lang\.([a-z]{2}(?:-[A-Z]{2})?)$/;

export function localeOf(jar: ArrayBuffer, language: string): string {
  const locale = likelyLocale(language);
  const full = locale.region ? `${locale.language}-${locale.region}` : 'en-US';
  const offered = languagesOffered(jar);
  if (!offered.length || offered.includes(full)) return full;
  return (
    offered.find((name) => name === locale.language) ??
    offered.find((name) => name.startsWith(`${locale.language}-`)) ??
    full
  );
}

function likelyLocale(language: string): Intl.Locale {
  try {
    return new Intl.Locale(language).maximize();
  } catch {
    return new Intl.Locale('en-US');
  }
}

function languagesOffered(jar: ArrayBuffer): string[] {
  try {
    return fileNames(jar).flatMap((name) => LANGUAGE_FILE.exec(name)?.[1] ?? []);
  } catch {
    return [];
  }
}

function fileNames(jar: ArrayBuffer): string[] {
  const view = new DataView(jar);
  const decoder = new TextDecoder();
  const names: string[] = [];
  const end = findEndOfDirectory(view);
  if (end === null) return names;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (at + ENTRY_HEADER_SIZE > jar.byteLength || view.getUint32(at, true) !== DIRECTORY_ENTRY) break;
    const nameLength = view.getUint16(at + 28, true);
    names.push(decoder.decode(new Uint8Array(jar, at + ENTRY_HEADER_SIZE, nameLength)));
    at += ENTRY_HEADER_SIZE + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return names;
}

function findEndOfDirectory(view: DataView): number | null {
  const last = view.byteLength - END_OF_DIRECTORY_SIZE;
  for (let at = last; at >= Math.max(0, last - LONGEST_COMMENT); at--)
    if (view.getUint32(at, true) === END_OF_DIRECTORY) return at;
  return null;
}
