import { errorKind } from '../../shared/errors.ts';
import { describeError } from '../error-messages.ts';
import { checkJars, readIncomingGames } from '../games/incoming-games.ts';
import type { IncomingGame } from '../games/incoming-games.ts';
import { ask, tell } from '../interface/dialog.ts';
import { chooseScreenSizes } from './screen-size-step.ts';

export interface ConfirmedFiles {
  games: IncomingGame[];
  screens: Map<IncomingGame, string>;
}
type Named = { name: string };

const JAR_NAME = /\.jar$/i;
const JAD_NAME = /\.jad$/i;

const namesOf = (files: Named[]) => files.map((file) => file.name).join(', ');

async function explainNothingToOpen(files: File[], unreadable: File[]): Promise<void> {
  if (unreadable.length)
    await tell({
      title: unreadable.length === 1 ? `“${unreadable[0]?.name}” can’t be opened` : 'These files can’t be opened',
      text: 'This is not a working .jar file. It may be damaged, or something else under that name.',
    });
  else
    await tell({
      title: 'Only .jar files can be opened',
      text: files.some((file) => JAD_NAME.test(file.name))
        ? 'A .jad file only describes a game. Choose the .jar file that belongs to it as well.'
        : 'Java phone games come as files that end in .jar.',
    });
}

function askForTrust(newFiles: File[], folders: Named[]): Promise<boolean> {
  const count = newFiles.length + folders.length;
  const isSingle = count === 1;
  const hasFolders = folders.length > 0;
  const responsibility = `JASM has not checked ${isSingle && !hasFolders ? 'this file' : 'these files'}. Open only what you trust and have the right to use; what you open is your own responsibility.`;
  const whatHappens = hasFolders
    ? 'The games are read from your disk and sent nowhere.'
    : `${isSingle ? 'It is' : 'They are'} copied into this browser and sent nowhere.`;
  const text = [responsibility, whatHappens];
  if (!isSingle) return ask({ title: `Open ${count} files${hasFolders ? ' and folders' : ''}?`, text, yes: 'Open' });
  return hasFolders
    ? ask({ title: `Add the folder “${folders[0]?.name}”?`, text, yes: 'Add folder' })
    : ask({ title: `Open “${newFiles[0]?.name}”?`, text, yes: 'Open file' });
}

async function readGames(files: File[], firstName: string): Promise<IncomingGame[] | null> {
  try {
    return await readIncomingGames(files);
  } catch (e) {
    console.warn(e);
    const { head, text } = describeError(errorKind(e) ?? 'site-file-missing', { title: firstName });
    await tell({ title: head, text });
    return null;
  }
}

const explainNoGameIn = (files: Named[]) =>
  files.length === 1
    ? tell({
        title: `“${files[0]?.name}” can’t be opened`,
        text: 'There is no phone game in it, or the file is damaged.',
      })
    : tell({
        title: `${files.length} files can’t be opened`,
        text: `${namesOf(files)}: there is no phone game in them, or the files are damaged.`,
      });

export async function confirmFiles(files: File[], folders: Named[] = []): Promise<ConfirmedFiles | null> {
  const jars = files.filter((file) => JAR_NAME.test(file.name));
  const { bad: unreadable, fresh: newFiles } = await checkJars(jars);
  if (!folders.length && unreadable.length === jars.length) {
    await explainNothingToOpen(files, unreadable);
    return null;
  }
  if ((newFiles.length || folders.length) && !(await askForTrust(newFiles, folders))) return null;
  if (unreadable.length)
    await tell({
      title: `${unreadable.length === 1 ? 'One file' : `${unreadable.length} files`} can’t be opened`,
      text: `${namesOf(unreadable)}: not a working .jar file. The others are added.`,
    });

  const readable = files.filter((file) => !unreadable.includes(file));
  const incoming = await readGames(readable, jars[0]?.name ?? '');
  if (!incoming) return null;
  const withoutGame = incoming.filter((game) => game.hasNoDescription);
  const games = incoming.filter((game) => !game.hasNoDescription);
  if (withoutGame.length) {
    await explainNoGameIn(withoutGame.map((game) => game.file));
    if (!games.length && !folders.length) return null;
  }
  const screens = await chooseScreenSizes(games.filter((game) => newFiles.includes(game.file)));
  return screens && { games, screens };
}
