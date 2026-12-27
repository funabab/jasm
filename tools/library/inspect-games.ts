import fs from 'node:fs';
import readline from 'node:readline';
import { detectScreenSizes } from '../../web/src/emulator/discovery/screen-size.ts';
import { standardScript } from '../../web/src/emulator/discovery/game-opening.ts';
import type { KeyScript } from '../../web/src/emulator/discovery/game-opening.ts';
import { loadCore } from '../../web/src/emulator/machine/machine.ts';
import type { Pair } from '../../web/src/emulator/player/rotation.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { isNumber, isString, isStringList, listOf, oneOf, recordOf } from '../../web/src/shared/guards.ts';
import { must } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { findMoment, findSelectableLanguages, takePicture, takePicturesOnTheWay } from './inspections.ts';

interface AboutGame {
  jar: string;
  screen: Pair;
  attributes: string;
}
interface ScreenQuestion extends Omit<AboutGame, 'screen'> {
  ask: 'screen';
}
interface MomentQuestion extends AboutGame {
  ask: 'moment';
}
interface PictureQuestion extends AboutGame {
  ask: 'picture';
  moment: string;
  keys?: string;
  until?: number;
  file: string;
}
interface LanguagesQuestion extends AboutGame {
  ask: 'languages';
  languages: string[];
}
interface ViewsQuestion extends AboutGame {
  ask: 'views';
  times: number[];
  file_prefix: string;
}

const isPair = (v: unknown): v is Pair => Array.isArray(v) && v.length === 2 && v.every(isNumber);
const aboutGame = { jar: isString, screen: isPair, attributes: isString };
const isScreenQuestion = recordOf<ScreenQuestion>({ ask: oneOf('screen'), jar: isString, attributes: isString }, {});
const isMomentQuestion = recordOf<MomentQuestion>({ ask: oneOf('moment'), ...aboutGame }, {});
const isPictureQuestion = recordOf<PictureQuestion>(
  { ask: oneOf('picture'), ...aboutGame, moment: isString, file: isString },
  { keys: isString, until: isNumber },
);
const isLanguagesQuestion = recordOf<LanguagesQuestion>(
  { ask: oneOf('languages'), ...aboutGame, languages: isStringList },
  {},
);
const isViewsQuestion = recordOf<ViewsQuestion>(
  { ask: oneOf('views'), ...aboutGame, times: listOf(isNumber), file_prefix: isString },
  {},
);

const USAGE = `usage: node tools/library/inspect-games.ts
Reads questions about games as JSON, one on a line, and answers each with a line:
  {"ask": "screen", "jar", "attributes"}                                   the screen sizes it was made for
  {"ask": "moment", "jar", "screen", "attributes"}                         the moment worth a picture
  {"ask": "picture", ..., "moment" or "keys" and "until", "file"}          writes the picture of a moment
  {"ask": "languages", ..., "languages"}                                   those the language of the phone selects
  {"ask": "views", ..., "times", "file_prefix"}                            writes pictures on the way into play`;

const readJar = (file: string) => new Uint8Array(fs.readFileSync(file)).buffer;
const readGame = ({ jar, screen, attributes }: AboutGame) => ({ jar: readJar(jar), screen, attributes });
const scriptOf = ({ keys, until, moment }: PictureQuestion): KeyScript =>
  keys ? { keys, until: must(until, 'until') } : standardScript(moment);

function answer(question: unknown): object {
  if (isScreenQuestion(question)) return detectScreenSizes({ jar: readJar(question.jar), attrs: question.attributes });
  if (isMomentQuestion(question)) return findMoment(readGame(question));
  if (isPictureQuestion(question)) return takePicture(readGame(question), scriptOf(question), question.file);
  if (isLanguagesQuestion(question)) return findSelectableLanguages(readGame(question), question.languages);
  if (isViewsQuestion(question)) return takePicturesOnTheWay(readGame(question), question.times, question.file_prefix);
  throw new Error(`not a question: ${JSON.stringify(question)}`);
}

function limitProcessorTimeInsteadOfTime(): void {
  performance.now = () => {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1000;
  };
}

if (process.argv.length > 2) {
  console.error(USAGE);
  process.exit(2);
}
limitProcessorTimeInsteadOfTime();
await loadCore(fs.readFileSync(inRoot('web/bin/jasm.wasm')));
for await (const line of readline.createInterface({ input: process.stdin })) {
  let result: object;
  try {
    result = answer(JSON.parse(line));
  } catch (e) {
    result = { bad: errorMessage(e).slice(0, 200) };
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
