import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { localeOf } from '../../web/src/emulator/machine/locale.ts';
import { Machine } from '../../web/src/emulator/machine/machine.ts';
import type { Bytes } from '../../web/src/shared/bytes.ts';
import { OPENING_START_TIME, STANDARD_KEYS, playScript } from '../../web/src/emulator/discovery/game-opening.ts';
import type { KeyScript } from '../../web/src/emulator/discovery/game-opening.ts';
import { MIN_PICTURE_SCORE, scorePicture } from '../../web/src/emulator/discovery/picture-score.ts';
import type { Pair } from '../../web/src/emulator/player/rotation.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { encodePng, shrinkToRgb } from '../lib/png.ts';

export interface Game {
  jar: ArrayBuffer;
  screen: Pair;
  attributes: string;
}
interface PossibleMoment {
  score: number;
  keys: string;
  at: number;
}
type PicturesByTime = Map<string, string>;

const ENGLISH = 'en-US';
const PHONE_SCREENS = 32;
const NEARLY_AS_GOOD = 0.88;
const LONGEST_SEARCH_MS = 3000;
const LONGEST_WAY_TO_PICTURE_MS = 8000;
const LONGEST_WALK_MS = 5000;
const LAST_MOMENT = 30000;
const LANGUAGE_IS_SEEN_BY = 20000;

const openMachine = ({ jar, screen: [width, height], attributes }: Game, locale = ENGLISH) =>
  new Machine({
    jar,
    width,
    height,
    now: OPENING_START_TIME,
    attrs: `${attributes}@microedition.locale: ${locale}\n`,
  });

function* playFor(machine: Machine, script: KeyScript, yieldEveryGameMs: number, longestMs: number) {
  const began = performance.now();
  for (const now of playScript(machine, script, { yieldEveryGameMs })) {
    yield now;
    if (performance.now() - began > longestMs) return;
  }
}

function timesOfPhoneScreens(game: Game, script: KeyScript): Set<number> {
  const times = new Set<number>();
  const machine = openMachine(game);
  try {
    machine.hostFeatures = PHONE_SCREENS;
    for (const now of playFor(machine, script, 500, LONGEST_SEARCH_MS)) if (machine.screenVersion) times.add(now);
  } finally {
    machine.close();
  }
  return times;
}

function scoreMoments(game: Game, keys: string, moments: PossibleMoment[]): void {
  const script = { keys: STANDARD_KEYS[keys], until: LAST_MOMENT };
  let machine: Machine | undefined;
  try {
    const phoneScreens = timesOfPhoneScreens(game, script);
    machine = openMachine(game);
    const pixels = new Uint8Array(machine.pictureBytes);
    let lastFrame = -1;
    for (const at of playFor(machine, script, 500, LONGEST_SEARCH_MS))
      if (machine.frame !== lastFrame && !phoneScreens.has(at)) {
        lastFrame = machine.frame;
        moments.push({ score: scorePicture(machine.pixels(pixels), game.screen[0]), keys, at });
      }
  } catch {
    moments.push({ score: 0, keys: 'a', at: 0 });
  }
  machine?.close();
}

export function findMoment(game: Game): { still: string; rate: number } {
  const moments: PossibleMoment[] = [];
  for (const keys of 'abc') {
    scoreMoments(game, keys, moments);
    if (moments.some(({ score }) => score >= NEARLY_AS_GOOD)) break;
  }
  const best = Math.max(0, ...moments.map(({ score }) => score));
  const [earliest] = moments.filter(({ score }) => score >= best * NEARLY_AS_GOOD).sort((a, b) => a.at - b.at);
  if (!earliest) return { still: '', rate: 0 };
  const { score, keys, at } = earliest;
  return { still: score < MIN_PICTURE_SCORE ? '' : `${keys}${at}`, rate: +score.toFixed(3) };
}

const writePicture = (file: string, pixels: Bytes, [width, height]: Pair) =>
  fs.writeFileSync(file, encodePng(width, height, shrinkToRgb(pixels, width, height)));

export function takePicture(game: Game, script: KeyScript, file: string): { rate: number } {
  const machine = openMachine(game);
  try {
    for (const at of playFor(machine, script, 500, LONGEST_WAY_TO_PICTURE_MS)) if (at >= script.until) break;
    const pixels = machine.pixels();
    writePicture(`${file}.part`, pixels, game.screen);
    fs.renameSync(`${file}.part`, file);
    return { rate: +scorePicture(pixels, game.screen[0]).toFixed(3) };
  } finally {
    machine.close();
  }
}

function picturesInLanguage(game: Game, language: string, keys: string): PicturesByTime {
  const pictures: PicturesByTime = new Map();
  let machine: Machine | undefined;
  try {
    machine = openMachine(game, localeOf(game.jar, language));
    machine.hostFeatures = PHONE_SCREENS;
    const pixels = new Uint8Array(machine.pictureBytes);
    const script = { keys: STANDARD_KEYS[keys], until: LANGUAGE_IS_SEEN_BY };
    let lastFrame = -1;
    let checksum = '';
    for (const at of playFor(machine, script, 500, LONGEST_SEARCH_MS)) {
      if (machine.frame !== lastFrame) {
        lastFrame = machine.frame;
        checksum = createHash('md5').update(machine.pixels(pixels)).digest('hex');
      }
      pictures.set(`${keys}${at}`, checksum);
    }
  } catch (e) {
    pictures.set('stopped', errorMessage(e));
  }
  machine?.close();
  return pictures;
}

function areDifferent(one: PicturesByTime, other: PicturesByTime): boolean {
  let differences = 0;
  for (const [time, picture] of one) if (other.has(time) && other.get(time) !== picture) differences++;
  return differences > 1;
}

export function findSelectableLanguages(game: Game, languages: string[]): { follows: string[] } {
  const others = languages.filter((language) => language !== 'en');
  const found = new Set<string>();
  for (const keys of 'ab') {
    const english = picturesInLanguage(game, 'en', keys);
    if (areDifferent(english, picturesInLanguage(game, 'en', keys))) return { follows: [...found] };
    const translated = others
      .filter((language) => !found.has(language))
      .map((language) => ({ language, pictures: picturesInLanguage(game, language, keys) }))
      .filter(({ pictures }) => areDifferent(english, pictures));
    for (const { language, pictures } of translated) {
      const isUnlikeAllOthers = translated.every(
        (other) => other.language === language || areDifferent(pictures, other.pictures),
      );
      if (isUnlikeAllOthers) found.add(language);
    }
    if (found.size === others.length) break;
  }
  return { follows: languages.filter((language) => found.has(language) || (language === 'en' && found.size > 0)) };
}

export function takePicturesOnTheWay(game: Game, times: number[], filePrefix: string): { views: string[] } {
  const machine = openMachine(game);
  machine.hostFeatures = PHONE_SCREENS;
  const views: string[] = [];
  try {
    const pixels = new Uint8Array(machine.pictureBytes);
    const script = { keys: STANDARD_KEYS.a, until: times.at(-1) ?? 0 };
    const due = [...times];
    let lastFrame = -1;
    for (const now of playFor(machine, script, 100, LONGEST_WALK_MS)) {
      const isDue = now >= (due[0] ?? Infinity);
      while (now >= (due[0] ?? Infinity)) due.shift();
      if (isDue && machine.frame !== lastFrame) {
        lastFrame = machine.frame;
        machine.pixels(pixels);
        if (scorePicture(pixels, game.screen[0]) > 0) {
          writePicture(`${filePrefix}${now}.png`, pixels, game.screen);
          views.push(`${filePrefix}${now}.png`);
        }
      }
      if (!due.length) break;
    }
  } finally {
    machine.close();
  }
  return { views };
}
