import { AppError, errorKind, errorMessage, gameFaultKind } from '../../shared/errors.ts';
import { fetchSiteFile } from '../../shared/site-files.ts';
import { OPENING_START_TIME, playScript, RepeatingKeys } from '../discovery/game-opening.ts';
import type { Opening } from '../discovery/game-opening.ts';
import { loadCore, Machine } from '../machine/machine.ts';
import type { Snapshot } from '../machine/snapshot.ts';
import type { HostReply, HostRequest, Message, OpenOptions, WorkerMessages } from '../messages.ts';
import { canKeepFiles, GameFiles } from './game-files.ts';
import { LetterInput } from './letter-input.ts';
import { sendAnswer, sendToPage } from './page-messages.ts';
import { PhoneScreenOutput } from './phone-screen-output.ts';
import { PictureOutput } from './picture-output.ts';
import { SoundOutput } from './sound-output.ts';
import { TurnClock } from './turn-clock.ts';
import { TurnStatistics } from './turn-statistics.ts';
import { WakeTimer } from './wake-timer.ts';
import { supportsWasmSimd } from './wasm-simd.ts';
import { WORK_PER_PHONE_MS, WorkPacer } from './work-pacer.ts';

const CAN_KEEP_FILES = 4;
const CAN_USE_CAMERA = 8;
const SHOWS_PHONE_SCREENS = 32;
const POINTER_DOWN = 0;
const REQUEST_FAILED = -1;
const OPENING_YIELD_MS = 40;
const LONGEST_SLEEP_MS = 250;
const LONGEST_SLEEP_WITH_SOUND_MS = 12;
const SHORTEST_KEY_WAIT_MS = 4;
const REPORT_INTERVAL_MS = 200;
const SAVE_INTERVAL_MS = 1500;
const HIDING_NOTICE_MS = 100;
const HIDING_NOTICE_TURNS = 50;

let machine: Machine | null = null;
let clock = 0;
let speed = 1;
let mayUseFullCpu = false;
let isPaused = true;
let isPageHidden = false;
let isStoppedByHiding = false;
let runsInBackground = false;
let notifiesWhenHidden = true;
let files: GameFiles | null = null;
let picture: PictureOutput | null = null;
let letterInput: LetterInput | null = null;
let demoKeys: RepeatingKeys | null = null;
let demoStart: { opening: Opening; clock: number; machine: Snapshot } | null = null;
let lastFrame = -1;
let lastReportAt = 0;
let lastSaveAt = 0;
let sentState = '';
const sound = new SoundOutput();
const phoneScreen = new PhoneScreenOutput();
const pacer = new WorkPacer();
const statistics = new TurnStatistics();
const turnClock = new TurnClock();
const wakeTimer = new WakeTimer(() => {
  try {
    runTurn();
  } catch (e) {
    endAfterCrash(e);
  }
});

type Handlers = { [K in keyof WorkerMessages]: (message: WorkerMessages[K]) => void | Promise<void> };
const handlers: Handlers = {
  async init({ canvas, core, upscaler }) {
    if (!supportsWasmSimd()) throw new AppError('browser-too-old');
    await loadCore(typeof core === 'string' ? fetchSiteFile(core) : core);
    picture = new PictureOutput(canvas, upscaler);
    sendToPage('ready', {});
  },
  async open(options) {
    const opened = options.moment ? Machine.restore(options.moment) : await openFromStart(options);
    if (options.moment) clock = options.moment.clock;
    machine = opened;
    opened.frameMs = options.frameMs ?? 0;
    offerAbilities(opened, options);
    if (picture) picture.turn = options.turn ?? '';
    notifiesWhenHidden = options.notifiesWhenHidden !== false;
    mayUseFullCpu = !!options.mayUseFullCpu;
    runsInBackground = !!options.runsInBackground;
    isStoppedByHiding = isPageHidden && !runsInBackground;
    if (opened.fault) {
      report(opened, performance.now());
      return;
    }
    isPaused = false;
    sendToPage('opened', { width: opened.width, height: opened.height });
    wakeTimer.wakeAfter(0, isPageHidden);
  },
  configure(options) {
    if (machine && options.frameMs !== undefined) machine.frameMs = options.frameMs;
    speed = options.speed ?? speed;
    mayUseFullCpu = options.mayUseFullCpu ?? mayUseFullCpu;
    if (options.runsInBackground !== undefined) setVisibility(isPageHidden, options.runsInBackground);
  },
  setPicture(options) {
    picture?.setOptions(options);
  },
  setTurn({ turn }) {
    if (!picture) return;
    picture.turn = turn;
    if (machine) picture.show(machine.pixels(), machine);
  },
  pictureShown() {
    picture?.pictureShown();
  },
  resize({ width, height }) {
    picture?.resize(width, height);
  },
  setSpeaker(speaker) {
    sound.setSpeaker(speaker);
  },
  key({ code, down }) {
    if (isPaused) return;
    letterInput?.noteKey(code, !!down);
    endDemo();
    machine?.key(code, down);
    wakeTimer.wakeNow();
  },
  typeLetter({ character }) {
    if (!isPaused && machine) letterInput?.type(character);
  },
  pointer({ x, y, what }) {
    if (isPaused) return;
    if (what === POINTER_DOWN) endDemo();
    machine?.pointer(x, y, what);
    wakeTimer.wakeNow();
  },
  phoneScreenAction(action) {
    if (isPaused || !machine) return;
    endDemo();
    machine.actOnScreen(action);
    phoneScreen.noteAction(action);
    wakeTimer.wakeNow();
  },
  pause({ on }) {
    isPaused = on;
    stopOrContinue();
  },
  setHidden({ isHidden }) {
    setVisibility(isHidden, runsInBackground);
  },
  hostReply({ id, status, data }) {
    if (machine) replyToGame(machine, id, [status, data]);
  },
  decodedSound({ track, samples, channels, rate }) {
    machine?.fillTrack(track, samples, channels, rate);
  },
  snapshot({ id }) {
    if (!machine) {
      sendAnswer('snapshot', id);
      return;
    }
    const moment = { ...machine.snapshot(), clock };
    sendAnswer('snapshot', id, moment, [moment.memory.buffer]);
  },
  screenshot({ id }) {
    if (!machine || !picture) {
      sendAnswer('screenshot', id);
      return;
    }
    const screenshot = picture.screenshot(machine);
    sendAnswer('screenshot', id, screenshot, [screenshot.pixels.buffer]);
  },
  ping({ id }) {
    sendAnswer('ping', id, true);
  },
  log({ id }) {
    sendAnswer('log', id, machine?.log ?? '');
  },
  close({ id }) {
    sendUnsavedData();
    machine?.close();
    machine = null;
    letterInput?.close();
    sendAnswer('close', id, true);
  },
};

let lastMessage = Promise.resolve();
let hasFailedToStart = false;

const handle = <K extends keyof WorkerMessages>(message: { [P in K]: { type: P } & WorkerMessages[P] }[K]) =>
  handlers[message.type](message);

function answerWithNothing(message: Message<WorkerMessages>) {
  switch (message.type) {
    case 'snapshot':
    case 'screenshot':
    case 'ping':
    case 'log':
    case 'close':
      sendAnswer(message.type, message.id);
      break;
    default:
  }
}

onmessage = ({ data }: MessageEvent<Message<WorkerMessages>>) => {
  lastMessage = lastMessage
    .then(() => {
      if (!hasFailedToStart) return handle(data);
      answerWithNothing(data);
      return undefined;
    })
    .catch((e: unknown) => {
      if (data.type === 'init') {
        hasFailedToStart = true;
        console.error(e);
        sendToPage('state', { fault: errorMessage(e), errorKind: errorKind(e) ?? 'site-file-missing' });
      } else endAfterCrash(e);
      answerWithNothing(data);
    });
};

async function openFromStart(options: OpenOptions): Promise<Machine> {
  const { jar, width, height, save, attrs, maker, opening } = options;
  const now = opening ? OPENING_START_TIME : Date.now();
  const zone = opening ? 0 : options.timeZoneOffset;
  const opened = await Machine.open({ jar, width, height, now, zone, save, attrs });
  clock = now;
  if (maker) opened.keyMaker = maker;
  if (opening) await playOpening(opened, opening);
  return opened;
}

async function playOpening(opened: Machine, opening: Opening) {
  for (const playedMs of playScript(opened, opening, { yieldAfterMs: OPENING_YIELD_MS })) {
    sendToPage('opening', { progress: playedMs / opening.until });
    await new Promise((resolve) => setTimeout(resolve));
  }
  clock = OPENING_START_TIME + opening.until;
  opened.takeVibrationMs();
  startDemo(opened, opening);
}

function startDemo(game: Machine, opening: Opening) {
  demoKeys = opening.again ? new RepeatingKeys(game, opening, clock) : null;
  if (demoKeys) demoStart ??= { opening, clock, machine: game.snapshot() };
}

function restartDemo(played: Machine, start: NonNullable<typeof demoStart>): Machine {
  played.close();
  const restarted = Machine.restore(start.machine);
  machine = restarted;
  clock = start.clock;
  lastFrame = -1;
  startDemo(restarted, start.opening);
  return restarted;
}

function endDemo() {
  if (!demoKeys) return;
  demoKeys.stop();
  demoKeys = demoStart = null;
  sendToPage('takenOver', {});
}

function offerAbilities(game: Machine, { abilities, filesFolder, jar }: OpenOptions) {
  const offered = (canKeepFiles ? CAN_KEEP_FILES : 0) | CAN_USE_CAMERA | SHOWS_PHONE_SCREENS;
  const granted = abilities & offered;
  if (granted & CAN_KEEP_FILES) files = new GameFiles(filesFolder ?? 'shared');
  game.hostFeatures = granted;
  if (granted & SHOWS_PHONE_SCREENS) letterInput = new LetterInput(jar, typeWaitingLetters);
}

function serveHostRequest(game: Machine, request: HostRequest) {
  const { id, what } = request;
  const isForFiles = what >= 20 && what < 30;
  const isForCamera = what >= 30 && what < 40;
  if (isForFiles && files)
    files
      .serve(request)
      .then((reply) => {
        if (game === machine) replyToGame(game, id, reply);
      })
      .catch(endAfterCrash);
  else if (isForCamera) sendToPage('hostRequest', { request: { ...request, data: null } });
  else replyToGame(game, id, [REQUEST_FAILED]);
}

function replyToGame(game: Machine, id: number, [status, data]: HostReply) {
  if (!id) return;
  game.answer(id, status, data);
  if (!isPaused && !isStoppedByHiding) wakeTimer.wakeNow();
}

function endAfterCrash(e: unknown) {
  console.error(e);
  isPaused = true;
  wakeTimer.cancel();
  machine = null;
  letterInput?.close();
  sendToPage('state', { fault: errorMessage(e), errorKind: 'emulator-crash' });
}

function setVisibility(isHidden: boolean, continuesWhenHidden: boolean) {
  const isStopped = isHidden && !continuesWhenHidden;
  const hasChanged = isStopped !== isStoppedByHiding;
  isPageHidden = isHidden;
  runsInBackground = continuesWhenHidden;
  if (machine && notifiesWhenHidden && hasChanged && !isPaused) {
    machine.isAside = isStopped;
    if (isStopped) letGameReactToHiding(machine);
  }
  isStoppedByHiding = isStopped;
  if (hasChanged) stopOrContinue();
}

function letGameReactToHiding(game: Machine) {
  const until = clock + HIDING_NOTICE_MS;
  for (let turn = 0; turn < HIDING_NOTICE_TURNS && clock < until; turn++)
    clock = Math.min(until, clock + Math.max(game.advance(clock, WORK_PER_PHONE_MS), 1));
}

function stopOrContinue() {
  turnClock.restart();
  if (!isPaused && !isStoppedByHiding) {
    wakeTimer.wakeAfter(0, isPageHidden);
    return;
  }
  wakeTimer.cancel();
  sendUnsavedData();
  sound.stop();
}

function sendUnsavedData() {
  if (!machine?.hasUnsavedData) return;
  const data = machine.save();
  sendToPage('save', { data }, [data.buffer]);
}

function typeWaitingLetters() {
  if (!machine || !letterInput) return;
  const clockAfterTyping = letterInput.typeWaiting(machine, clock);
  if (clockAfterTyping === null) return;
  clock = clockAfterTyping;
  machine.audio();
  machine.takeVibrationMs();
  turnClock.endTurn({ startedAt: performance.now(), missedMs: 0, sleepMs: 0 });
  wakeTimer.wakeNow();
}

function runTurn() {
  if (!machine || isPaused || isStoppedByHiding) return;
  const now = performance.now();
  const isDemoOver = demoKeys && demoKeys.laps >= (demoStart?.opening.rounds ?? Infinity);
  const game = isDemoOver && demoStart ? restartDemo(machine, demoStart) : machine;
  const msToNextKey = demoKeys ? demoKeys.pressDueKeys(clock) : Infinity;
  const until = clock + turnClock.msToPlay(now) * speed;
  const turn = pacer.runUntil(game, { from: clock, until, startedAt: now, speed, mayUseFullCpu });
  clock = turn.clock;
  const hasFailedAtOnce = game.fault && lastFrame < 0;
  if (hasFailedAtOnce) {
    report(game, now);
    return;
  }
  for (let request; (request = game.nextRequest());) serveHostRequest(game, request);
  sendForeignSounds(game);
  if (game.frame !== lastFrame && !isPageHidden) showFrame(game);
  phoneScreen.sendChanges(game);
  const isSounding = sound.send(game, speed);
  const vibrationMs = game.takeVibrationMs();
  if (vibrationMs > 0) sendToPage('vibrate', { ms: vibrationMs });
  if (now - lastReportAt > REPORT_INTERVAL_MS) report(game, now);
  statistics.addTurn(performance.now() - now);
  if (isPaused) return;
  if (turn.isLate) {
    turnClock.endTurn({ startedAt: now, missedMs: (until - clock) / speed, sleepMs: 0 });
    wakeTimer.wakeNow();
    return;
  }
  const longestSleepMs = isSounding ? LONGEST_SLEEP_WITH_SOUND_MS : LONGEST_SLEEP_MS;
  const keyWaitMs = Math.max(SHORTEST_KEY_WAIT_MS, msToNextKey / speed);
  const sleepMs = Math.min(turn.idleMs / speed, longestSleepMs, keyWaitMs);
  turnClock.endTurn({ startedAt: now, missedMs: 0, sleepMs });
  wakeTimer.wakeAfter(sleepMs, isPageHidden);
}

function sendForeignSounds(game: Machine) {
  for (let track; (track = game.nextForeignTrack);) {
    const data = game.trackData(track);
    sendToPage('decodeSound', { track, data }, [data.buffer]);
  }
}

function showFrame(game: Machine) {
  lastFrame = game.frame;
  statistics.pictures++;
  const changedPixels = game.changedPicture();
  if (!changedPixels || !picture) return;
  picture.show(changedPixels, game);
  picture.announceContent(changedPixels);
}

function report(game: Machine, now: number) {
  const { fault, hasEnded, isTyping, url } = game;
  const [leftSoftKey, rightSoftKey] = game.softKeys;
  const state = JSON.stringify([fault, hasEnded, leftSoftKey, rightSoftKey, isTyping]);
  if (state !== sentState) {
    sentState = state;
    sendToPage('state', {
      fault,
      hasEnded,
      leftSoftKey,
      rightSoftKey,
      isTyping,
      ...(fault ? { errorKind: gameFaultKind(fault) } : hasEnded && { errorKind: 'game-ended' }),
    });
  }
  if (url) sendToPage('openUrl', { url });
  sendToPage('stats', statistics.take(now - lastReportAt, clock, pacer, picture));
  lastReportAt = now;
  if (now - lastSaveAt > SAVE_INTERVAL_MS) {
    lastSaveAt = now;
    sendUnsavedData();
  }
  if (!demoKeys) letterInput?.checkWhenQuiet(game, clock, now);
  if (fault || hasEnded) {
    isPaused = true;
    sendUnsavedData();
  }
}
