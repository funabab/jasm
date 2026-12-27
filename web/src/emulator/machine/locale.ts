// Which language a phone says it is in. The property microedition.locale is `de-DE` on most, and that
// is what a game gets, except where its own files show that it knows only another spelling: Nokia's games
// look for lang.de, lang.fr and lang.it beside lang.es-ES, and speak English to a phone that says de-DE.

/** The names of all files in a JAR, out of the directory at its end. */
function names(jar: ArrayBuffer): string[] {
  const v = new DataView(jar);
  const text = new TextDecoder();
  const out: string[] = [];
  let e = jar.byteLength - 22;
  for (const least = Math.max(0, e - 65535); e >= least && v.getUint32(e, true) !== 0x06054b50; e--);
  if (e < 0 || v.getUint32(e, true) !== 0x06054b50) return out;
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n-- && p + 46 <= jar.byteLength && v.getUint32(p, true) === 0x02014b50;) {
    const l = v.getUint16(p + 28, true);
    out.push(text.decode(new Uint8Array(jar, p + 46, l)));
    p += 46 + l + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
/** What to tell this game of `language`, `de` or `pt-BR`. */
export function localeOf(jar: ArrayBuffer, language: string): string {
  let l: Intl.Locale;
  try {
    l = new Intl.Locale(language).maximize();
  } catch {
    l = new Intl.Locale('en-US');
  }
  const full = l.region ? `${l.language}-${l.region}` : 'en-US';
  let all: string[] = [];
  try {
    all = names(jar).flatMap((n) => /(?:^|\/)lang\.([a-z]{2}(?:-[A-Z]{2})?)$/.exec(n)?.[1] ?? []);
  } catch {
    /* no JAR; the emulator will say so */
  }
  return all.length && !all.includes(full)
    ? (all.find((x) => x === l.language) ?? all.find((x) => x.startsWith(l.language + '-')) ?? full)
    : full;
}
