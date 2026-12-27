import type { Bytes } from '../../shared/bytes.ts';
import { OPENING_START_TIME, standardScript } from '../discovery/game-opening.ts';
import { scorePicture } from '../discovery/picture-score.ts';
import { withEnglishLocale } from '../discovery/trial-run.ts';
import { Machine } from '../machine/machine.ts';
import type { PreviewJob, PreviewMoment, PreviewResult } from '../messages.ts';
import { LOOK_INTERVAL_MS, PreviewRun } from './preview-run.ts';
import type { Checkpoint, RunResult } from './preview-run.ts';
import {
  CELL_COLUMNS,
  CELL_COUNT,
  changeFromNearest,
  coarseColourShares,
  colourDifference,
  hashCells,
  hashFrame,
  isNearlyEmpty,
  isPageOfText,
  nameScreen,
  shareOfChangedCells,
} from './screen-cells.ts';

type MomentKind = PreviewMoment['kind'];
type Log = NonNullable<PreviewResult['log']>;
type Motion = 'play' | 'moving';

export interface FoundMoment extends PreviewMoment {
  picture: Bytes;
}
export interface PreviewSearchResult {
  best: FoundMoment | null;
  log: Log;
  searchMs: number;
  openMs: number;
  gameMs: number;
  fault: string;
}
interface Glance {
  at: number;
  cells: Uint32Array;
  frameHash: number;
  changedCells: Uint8Array;
  changedShare: number;
}
interface StillScreen {
  kind: 'menu' | 'title' | 'still' | 'text';
  checkpoint: Checkpoint;
  frames: Uint32Array[];
  triedKeys: number;
}
interface KeyEffect {
  cells: Uint32Array;
  change: number;
  isSmallPatch: boolean;
}

const MAX_SEARCH_MS = 4000;
const MAX_GAME_MS = 60000;
const STILL_MS = 1000;
const LOOP_MS = STILL_MS * 1.5;
const MOTION_MS = 2000;
const KEY_EFFECT_MS = 1500;
const EXTRA_KEY_MS = 300;
const SETTLING_AFTER_KEY_MS = 300;
const BETTER_MOMENT_MS = 2000;
const OFFER_INTERVAL_MS = 300;
const COMPARISON_MS = 2000;
const SHORT_COMPARISON_MS = 500;

const FIRE = -5;
const LEFT_SOFT_KEY = -6;
const RIGHT_SOFT_KEY = -7;
const DOWN = -2;
const LEFT = -3;
const RIGHT = -4;
const DIGIT_5 = 53;
const KEYS_TO_TRY = [[FIRE], [LEFT_SOFT_KEY], [RIGHT_SOFT_KEY], [DIGIT_5], [DOWN, FIRE]];

const KIND_RANK: Record<MomentKind, number> = { play: 3, moving: 2, still: 1.5, title: 1 };
const CLEARLY_BETTER = 1.08;
const RICH_PICTURE_SCORE = 0.3;
const PLAYABLE_PICTURE_SCORE = 0.15;
const ANOTHER_SCREEN = 0.25;
const NOTHING_CHANGED = -1;
const MAX_MOVING_MENUS_IN_A_ROW = 2;

export function searchPreview(job: PreviewJob): PreviewSearchResult {
  const search = new PreviewSearch(job);
  const outcome = search.search();
  const result = search.finish();
  const wasMisledByKnownMoment = outcome === 'over at once' && job.knownMoment;
  return wasMisledByKnownMoment ? searchPreview({ ...job, knownMoment: undefined }) : result;
}

function shareOfMarked(cells: Uint8Array): number {
  return cells.reduce((sum, mark) => sum + mark, 0) / cells.length;
}

function cellsChangedIn(glances: Glance[]): Uint8Array {
  const changed = new Uint8Array(CELL_COUNT);
  for (const { changedCells } of glances) for (let i = 0; i < CELL_COUNT; i++) if (changedCells[i]) changed[i] = 1;
  return changed;
}

function isSmallPatch(cells: Uint32Array, frames: Uint32Array[]): boolean {
  const columns: number[] = [];
  const rows: number[] = [];
  for (const [i, cell] of cells.entries()) {
    if (frames.some((frame) => frame[i] === cell)) continue;
    columns.push(i % CELL_COLUMNS);
    rows.push(Math.floor(i / CELL_COLUMNS));
  }
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  return columns.length > 0 && spread(columns) < 3 && spread(rows) < 3;
}

const rounded = (value: number) => +value.toFixed(2);

class PreviewSearch {
  private readonly job: PreviewJob;
  private readonly startedAt = performance.now();
  private readonly openedAt: number;
  private readonly run: PreviewRun;
  private readonly log: Log = [];
  private readonly stillScreens = new Map<string, StillScreen>();
  private best: FoundMoment | null = null;
  private lastStillScreen: StillScreen | null = null;
  private hasPressedKey = false;
  private hasLeftMenu = false;
  private triedIntroKeys = 0;
  private movingMenusInARow = 0;
  private glances: Glance[] = [];
  private lastCells: Uint32Array = new Uint32Array(CELL_COUNT);
  private watchStartedAt = 0;

  constructor(job: PreviewJob) {
    this.job = job;
    const { jar, attrs, width, height } = job;
    this.run = new PreviewRun(
      new Machine({ jar, attrs: withEnglishLocale(attrs), width, height, now: OPENING_START_TIME }),
    );
    this.openedAt = performance.now();
  }

  search(): 'done' | 'over at once' {
    const { run, log } = this;
    if (this.job.knownMoment) this.playKnownMoment(this.job.knownMoment);
    this.startWatching();
    while (!this.isOutOfTime()) {
      const { result, motion } = this.watch();
      if (motion) {
        if (this.followMotion(motion)) continue;
        return 'done';
      }
      if (result === 'over') {
        log.push(['over', run.now, ...run.ending]);
        const canGoBack = this.lastStillScreen && this.lastStillScreen.triedKeys < KEYS_TO_TRY.length;
        if (!canGoBack || !this.lastStillScreen) return this.stillScreens.size ? 'done' : 'over at once';
        run.returnTo(this.lastStillScreen.checkpoint);
        this.startWatching();
      }
      if (result === 'time' || this.isOutOfTime()) {
        log.push(['end', result, run.now, Math.round(performance.now() - this.openedAt)]);
        return 'done';
      }
      if (result === 'over' && this.lastStillScreen) this.pressOn(this.lastStillScreen, this.lastStillScreen.frames);
      else this.pressOnFromHere();
    }
    return 'done';
  }

  finish(): PreviewSearchResult {
    const { fault } = this.run.machine;
    this.run.machine.close();
    return {
      best: this.best,
      log: this.log,
      searchMs: Math.round(performance.now() - this.startedAt),
      openMs: Math.round(this.openedAt - this.startedAt),
      gameMs: this.run.now,
      fault,
    };
  }

  private isOutOfTime(): boolean {
    return performance.now() - this.openedAt > MAX_SEARCH_MS || this.run.now > MAX_GAME_MS;
  }

  private currentCells(): Uint32Array {
    return hashCells(this.run.screen(), this.job.width, this.job.height);
  }

  private playKnownMoment(moment: string) {
    this.run.playNoted(standardScript(moment));
    this.hasPressedKey = this.run.notedKeys.length > 0;
    this.log.push(['note', this.run.now]);
  }

  private startWatching() {
    this.glances = [];
    this.watchStartedAt = this.run.now;
    this.lastCells = this.currentCells();
  }

  private watch(): { result: RunResult; motion: Motion | null } {
    const seen: { motion: Motion | null } = { motion: null };
    const result = this.run.advance(MAX_GAME_MS, () => {
      this.glance();
      const quietMs = this.run.now - Math.max(this.run.lastKeyAt, this.watchStartedAt);
      if (quietMs >= STILL_MS && this.standsStill(quietMs)) return true;
      if (quietMs >= MOTION_MS && this.movesALot()) {
        seen.motion = this.hasPressedKey ? 'play' : 'moving';
        return true;
      }
      return this.isOutOfTime();
    });
    return { result, motion: seen.motion };
  }

  private glance() {
    const cells = this.currentCells();
    const changedCells = new Uint8Array(CELL_COUNT);
    for (let i = 0; i < CELL_COUNT; i++) if (cells[i] !== this.lastCells[i]) changedCells[i] = 1;
    this.lastCells = cells;
    this.glances.push({
      at: this.run.now,
      cells,
      frameHash: hashFrame(cells),
      changedCells,
      changedShare: shareOfMarked(changedCells),
    });
    while (this.glances[0] && this.glances[0].at < this.run.now - MOTION_MS) this.glances.shift();
  }

  private glancesOfLast(ms: number): Glance[] {
    return this.glances.filter(({ at }) => at > this.run.now - ms);
  }

  private standsStill(quietMs: number): boolean {
    const recent = this.glancesOfLast(STILL_MS);
    if (recent.every(({ changedShare }) => changedShare <= 0.08) && shareOfMarked(cellsChangedIn(recent)) <= 0.12)
      return true;
    const loop = this.glancesOfLast(LOOP_MS);
    const differentFrames = new Set(loop.map(({ frameHash }) => frameHash)).size;
    return quietMs >= LOOP_MS && loop.length >= 8 && differentFrames <= loop.length * 0.4;
  }

  private movesALot(): boolean {
    const recent = this.glancesOfLast(MOTION_MS);
    const moving = recent.filter(({ changedShare }) => changedShare > 0.01).length;
    return shareOfMarked(cellsChangedIn(recent)) >= 0.12 && moving >= recent.length * 0.6;
  }

  private offer(kind: MomentKind, rate: number, picture: Bytes) {
    const { run, best } = this;
    if (run.now - run.lastKeyAt < SETTLING_AFTER_KEY_MS) return;
    const isInMotion = kind === 'play' || kind === 'moving';
    if (isInMotion && (isNearlyEmpty(picture) || isPageOfText(picture))) return;
    const rankGain = best ? KIND_RANK[kind] - KIND_RANK[best.kind] : 1;
    if (best && (rankGain < 0 || (rankGain === 0 && rate <= best.rate * CLEARLY_BETTER))) return;
    this.best = {
      kind,
      rate,
      until: run.now,
      keys: run.notedKeys.map(([at, key]) => `${at}:${key}`).join(' '),
      picture: picture.slice(),
    };
  }

  private offerCurrentScreen(kind: MomentKind) {
    const picture = this.run.screen();
    this.offer(kind, scorePicture(picture, this.job.width), picture);
  }

  private changeAfterKey(keys = [FIRE, LEFT_SOFT_KEY, RIGHT_SOFT_KEY]): number {
    const { run } = this;
    const checkpoint = run.checkpoint();
    run.advance(COMPARISON_MS);
    const cellsWithoutKey = this.currentCells();
    const coloursWithoutKey = coarseColourShares(run.screen());
    let change = NOTHING_CHANGED;
    for (const key of keys) {
      run.returnTo(checkpoint);
      run.tap([key], false);
      run.advance(COMPARISON_MS);
      if (shareOfChangedCells(this.currentCells(), cellsWithoutKey) === 0) continue;
      change = colourDifference(coloursWithoutKey, coarseColourShares(run.screen()));
      break;
    }
    run.returnTo(checkpoint);
    return change;
  }

  private followMotion(motion: Motion): boolean {
    const { run, log } = this;
    let kind = motion;
    if (kind === 'play') {
      const change = this.changeAfterKey();
      log.push(['leads', run.now, rounded(change)]);
      const mayBeMenu = this.movingMenusInARow < MAX_MOVING_MENUS_IN_A_ROW || isPageOfText(run.screen());
      if (change > ANOTHER_SCREEN && mayBeMenu) {
        this.leaveMovingMenu(change);
        return true;
      }
      if (change === NOTHING_CHANGED) kind = 'moving';
    }
    log.push([kind, run.now]);
    this.offerBestMomentNearby(kind);
    return kind === 'moving' && this.leaveIntro();
  }

  private leaveMovingMenu(change: number) {
    this.movingMenusInARow++;
    this.log.push(['menu~', this.run.now, rounded(change)]);
    this.run.tap([FIRE]);
    this.hasLeftMenu = true;
    this.startWatching();
  }

  private offerBestMomentNearby(kind: Motion) {
    const { run } = this;
    const from = run.now;
    this.offerCurrentScreen(kind);
    run.advance(BETTER_MOMENT_MS, () => {
      if ((run.now - from) % OFFER_INTERVAL_MS < LOOK_INTERVAL_MS) this.offerCurrentScreen(kind);
      return this.isOutOfTime();
    });
  }

  private leaveIntro(): boolean {
    const keys = KEYS_TO_TRY[this.triedIntroKeys++];
    if (!keys) return false;
    this.run.tap(keys);
    this.hasPressedKey = true;
    this.log.push(['key', this.run.now, keys.join('+')]);
    this.startWatching();
    return true;
  }

  private pressOnFromHere() {
    const picture = this.run.screen().slice();
    const cells = this.currentCells();
    const loopFrames = new Map(this.glances.slice(-LOOP_MS / LOOK_INTERVAL_MS).map((g) => [g.frameHash, g.cells]));
    const frames = [cells, ...loopFrames.values()];
    const unsteady = cellsChangedIn(this.glances.slice(-STILL_MS / LOOK_INTERVAL_MS));
    const name = nameScreen(picture, this.job.width, this.job.height, unsteady);
    let screen = this.stillScreens.get(name);
    if (!screen) {
      screen = this.examineStillScreen(picture, frames);
      this.stillScreens.set(name, screen);
    }
    this.pressOn(screen, frames);
  }

  private examineStillScreen(picture: Bytes, frames: Uint32Array[]): StillScreen {
    const checkpoint = this.run.checkpoint();
    const rate = scorePicture(picture, this.job.width);
    const afterDown = this.effectOfKey(DOWN, checkpoint, frames);
    const kind = this.kindOfStillScreen(rate, afterDown, checkpoint, frames);
    this.log.push([kind, this.run.now, rounded(rate), rounded(afterDown.change)]);
    if (kind === 'title' || kind === 'still') this.offer(kind, rate, picture);
    return { kind, checkpoint, frames, triedKeys: 0 };
  }

  private effectOfKey(key: number | null, checkpoint: Checkpoint, frames: Uint32Array[]): KeyEffect {
    const { run } = this;
    if (key !== null) run.tap([key], false);
    run.advance(SHORT_COMPARISON_MS);
    const cells = this.currentCells();
    run.returnTo(checkpoint);
    return { cells, change: changeFromNearest(cells, frames), isSmallPatch: isSmallPatch(cells, frames) };
  }

  private kindOfStillScreen(
    rate: number,
    afterDown: KeyEffect,
    checkpoint: Checkpoint,
    frames: Uint32Array[],
  ): StillScreen['kind'] {
    const { change } = afterDown;
    if (change <= 0.01 || change > 0.35) return rate >= RICH_PICTURE_SCORE ? 'title' : 'text';
    const mayBePlay = afterDown.isSmallPatch && this.hasLeftMenu && rate >= PLAYABLE_PICTURE_SCORE;
    if (mayBePlay && this.changeAfterKey() <= ANOTHER_SCREEN) return 'still';
    if (change > 0.1) return 'menu';
    const withoutKey = this.effectOfKey(null, checkpoint, frames).cells;
    const movesSomethingSmall = ({ cells }: KeyEffect) => {
      const moved = shareOfChangedCells(cells, withoutKey);
      return moved > 0 && moved <= 0.1;
    };
    const movesSideways = () =>
      [LEFT, RIGHT].some((key) => movesSomethingSmall(this.effectOfKey(key, checkpoint, frames)));
    const isPieceInPlay =
      movesSomethingSmall(afterDown) && movesSideways() && this.changeAfterKey([FIRE]) <= ANOTHER_SCREEN;
    return isPieceInPlay ? 'still' : 'menu';
  }

  private pressOn(screen: StillScreen, frames: Uint32Array[]) {
    const { run, log } = this;
    this.lastStillScreen = screen;
    let hasMovedOn = false;
    for (let keys; !hasMovedOn && (keys = KEYS_TO_TRY[screen.triedKeys]) && !this.isOutOfTime();) {
      screen.triedKeys++;
      run.tap(keys);
      const effectMs = KEY_EFFECT_MS + EXTRA_KEY_MS * (keys.length - 1);
      const result = run.advance(effectMs, () => changeFromNearest(this.currentCells(), frames) > 0.1);
      if (result === 'over') run.returnTo(screen.checkpoint);
      if (result !== 'stop') continue;
      hasMovedOn = true;
      this.hasPressedKey = true;
      if (screen.kind === 'menu') this.hasLeftMenu = true;
      log.push(['key', run.now, keys.join('+')]);
    }
    if (hasMovedOn) this.movingMenusInARow = 0;
    else log.push(['wait', run.now]);
    this.startWatching();
  }
}
