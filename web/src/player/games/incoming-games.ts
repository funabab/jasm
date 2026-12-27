import { addFile, findAddedFile, wasAdded } from '../../emulator/games/added-files.ts';
import { titleFromPath } from '../../emulator/games/game-addresses.ts';
import { emulatorReady } from '../../emulator/machine/core-file.ts';
import { probeJar } from '../../emulator/machine/machine.ts';

export interface IncomingGame {
  file: File;
  jar: ArrayBuffer;
  title: string;
  maker?: string;
  attrs?: string;
  hasNoDescription?: boolean;
}

const JAR_NAME = /\.jar$/i;
const JAD_NAME = /\.jad$/i;
const WEB_ADDRESS = /\w\.(ru|com|net|org|ua|cn)\b/i;

function startsLikeZip(bytes: ArrayBuffer): boolean {
  const [first, second] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  return first === 0x50 && second === 0x4b;
}

export async function checkJars(files: File[]): Promise<{ bad: File[]; fresh: File[] }> {
  const bad: File[] = [];
  const fresh: File[] = [];
  for (const file of files.filter(({ name }) => JAR_NAME.test(name))) {
    const bytes = await file.arrayBuffer();
    if (!startsLikeZip(bytes)) bad.push(file);
    else if (!(await wasAdded(bytes))) fresh.push(file);
  }
  return { bad, fresh };
}

function describeJar(jar: ArrayBuffer, fileName: string): Pick<IncomingGame, 'title' | 'maker' | 'hasNoDescription'> {
  const titleFromFile = titleFromPath(fileName);
  try {
    const { manifest } = probeJar(jar);
    const read = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'mi').exec(manifest)?.[1]?.trim();
    const title = read('MIDlet-Name');
    return {
      title: title && !WEB_ADDRESS.test(title) ? title : titleFromFile,
      maker: read('MIDlet-Vendor'),
      hasNoDescription: !manifest.trim(),
    };
  } catch {
    return { title: titleFromFile, hasNoDescription: true };
  }
}

export async function readIncomingGames(files: File[]): Promise<IncomingGame[]> {
  await emulatorReady();
  const jads = files.filter(({ name }) => JAD_NAME.test(name));
  const jars = files.filter(({ name }) => JAR_NAME.test(name));
  const nameWithoutEnding = (file: File) => file.name.toLowerCase().slice(0, -4);
  const games: IncomingGame[] = [];
  for (const file of jars) {
    const jar = await file.arrayBuffer();
    const { hasNoDescription, ...description } = describeJar(jar, file.name);
    const jad =
      jads.find((other) => nameWithoutEnding(other) === nameWithoutEnding(file)) ??
      (jars.length === 1 && jads.length === 1 ? jads[0] : undefined);
    games.push({
      file,
      jar,
      ...description,
      ...(jad ? { attrs: await jad.text() } : hasNoDescription && { hasNoDescription }),
    });
  }
  return games;
}

export async function addIncomingGames(
  games: IncomingGame[],
  chosenScreens: Map<IncomingGame, string>,
): Promise<string[]> {
  const ids: string[] = [];
  for (const game of games) {
    const { jar, title, maker, attrs } = game;
    const added = await findAddedFile(jar);
    const screen = chosenScreens.get(game) ?? (added?.sized ? added.screen : undefined);
    ids.push('mine/' + (await addFile(jar, { title, maker, attrs, ...(screen && { screen, sized: true }) })));
  }
  return ids;
}
