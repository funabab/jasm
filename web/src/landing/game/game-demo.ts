import { Showcase } from '../../emulator/discovery/showcase.ts';
import type { ShowcaseGame, ShowcasePhase } from '../../emulator/discovery/showcase.ts';
import { KEY_CODES } from '../../emulator/player/keys.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { dissolve } from '../../shared/dither.ts';
import { $, getElementOf } from '../../shared/dom.ts';
import { BROWSER_REQUIREMENTS } from '../../shared/errors.ts';
import { reloadIfOutdated } from '../../shared/late-scripts.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { createDemoKeys } from './demo-keys.ts';
import { createGameFocus } from './game-focus.ts';
import { createGameGlow } from './game-glow.ts';
import { startGameInput } from './game-input.ts';
import { createGameSound } from './game-sound.ts';
import { createKeypad } from './keypad.ts';
import { createLoadingScreen } from './loading-screen.ts';
import { createPhasePacer } from './phase-pacer.ts';
import { createTakeOverHand } from './take-over-hand.ts';

type State = 'idle' | 'taken' | ShowcasePhase['name'];

const VEIL_MS = 900;
const LAST_PICTURE_MS = 420;
const SEEN_SHARE = 0.15;
const NO_TEXT = '\u00a0';

const formatKilobytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
const showsGame = (state: State) => state === 'playing' || state === 'taken';

async function examplePhase(name: string): Promise<ShowcasePhase | undefined> {
  const games = await Showcase.loadGames();
  const game = games[Math.floor(Math.random() * games.length)] ?? null;
  const phases: Record<string, ShowcasePhase> = {
    fetching: { name: 'fetching', game, progress: 0.42 },
    starting: { name: 'starting', game, progress: 0.8 },
    failed: { name: 'failed', game },
    broken: { name: 'broken', game, kind: 'browser-too-old' },
  };
  return phases[name];
}

export function startGameDemo(section: HTMLElement): void {
  const screen = $('.screen', section);
  const holder = $('.holder', section);
  const veil = $('.veil', section);
  const lastPicture = getElementOf(HTMLCanvasElement, '.last', section);
  const titleLine = $('.now-name', section);
  const makerLine = $('.now-maker', section);
  const playKey = $('.take', section);
  const muteButton = $('.sound', section);
  const keypadSwitch = $('.pad-open', section);

  let state: State = 'idle';
  let game: ShowcaseGame | null = null;
  let isVisible = false;
  const showcase = new Showcase(holder);

  const showLoading = createLoadingScreen(section);
  const offerPlay = createTakeOverHand($('.over', section), takeOver);
  const setGlow = createGameGlow(getElementOf(HTMLCanvasElement, '.glow', section), screen);
  const demoKeys = createDemoKeys(section, () => isVisible);
  const keypad = createKeypad(section);
  const sound = createGameSound(muteButton);
  const focus = createGameFocus(section, returnToDemo);

  function setState(next: State) {
    const showedGame = showsGame(state);
    state = next;
    const isReturning = section.classList.contains('resume');
    const mayLastPictureStay = next === 'starting';
    section.dataset.state = next;
    if (isReturning && !mayLastPictureStay) {
      section.classList.remove('resume');
      dissolve(veil, !showsGame(next), 0);
      void dissolve(lastPicture, false, showsGame(next) ? LAST_PICTURE_MS : 0).then(() => {
        lastPicture.hidden = !section.classList.contains('resume');
      });
    } else if (showsGame(next) !== showedGame) dissolve(veil, showedGame, VEIL_MS);
    showState();
  }

  function showState() {
    const isTaken = state === 'taken';
    const isDemo = state === 'playing';
    offerPlay(isDemo);
    setGlow(isTaken ? 'coloured' : isDemo ? 'grey' : 'dark');
    if (!isDemo) demoKeys.stop();
    if (isTaken) enterFocus();
    else leaveFocus();
    const maker = game?.maker ?? '';
    makerLine.textContent = !game ? NO_TEXT : isDemo ? `${maker} · Running live` : maker;
    playKey.setAttribute('aria-label', `Play ${game?.title ?? ''}`);
  }

  function letHear() {
    if (showcase.player) sound.letHear(showcase.player);
  }

  function takeOver() {
    if (state !== 'playing' || !showcase.player) return;
    letHear();
    showcase.player.pause(false);
    const releaseOfUnheldKey = { code: KEY_CODES.hash, down: false };
    showcase.player.post('key', releaseOfUnheldKey);
    screen.focus({ preventScroll: true });
  }

  function enterFocus() {
    if (focus.isOpen) return;
    letHear();
    focus.open(game?.title ?? 'Game');
  }

  function leaveFocus() {
    if (!focus.isOpen) return;
    keypad.close();
    sound.silence();
    focus.close();
  }

  function holdLastPicture() {
    const picture = holder.querySelector('canvas');
    if (!picture?.width) return;
    lastPicture.width = picture.width;
    lastPicture.height = picture.height;
    try {
      getContext2d(lastPicture).drawImage(picture, 0, 0);
    } catch {
      return;
    }
    lastPicture.hidden = false;
    dissolve(lastPicture, true, 0);
    section.classList.add('resume');
  }

  function returnToDemo() {
    if (!focus.isOpen) return;
    holdLastPicture();
    leaveFocus();
    void showcase.open(game ?? undefined);
  }

  function setGame(next: ShowcaseGame) {
    game = next;
    const [width = 240, height = 320] = next.screen.split('x').map(Number);
    screen.style.setProperty('--aspect-ratio', String(width / height));
    titleLine.textContent = next.title;
  }

  function showBroken(kind: ShowcasePhase['kind']) {
    titleLine.textContent = NO_TEXT;
    if (kind === 'browser-too-old') showLoading('This browser can’t run the player.', null, BROWSER_REQUIREMENTS);
    else if (navigator.onLine) showLoading('The player did not load.', null, 'Load the page again.');
    else showLoading('No connection.', null, 'Connect, then load the page again.');
  }

  function showPhase({ name, game: phaseGame, progress = 0, kind }: ShowcasePhase) {
    if (!phaseGame) return;
    if (phaseGame !== game) setGame(phaseGame);
    const { title, size } = phaseGame;
    setState(name);
    if (kind === 'site-file-missing') void reloadIfOutdated();
    switch (name) {
      case 'fetching':
        showLoading(title, progress, `${formatKilobytes(progress * size)} of ${formatKilobytes(size)}`);
        break;
      case 'starting':
        showLoading(title, 1, 'Starting');
        break;
      case 'playing':
        demoKeys.start(phaseGame.opening);
        showcase.player?.pause(reducedMotion.matches || !isVisible);
        break;
      case 'failed': {
        const reason = navigator.onLine ? 'Didn’t arrive.' : 'Offline.';
        showLoading(title, null, `${reason} Trying another game.`);
        break;
      }
      case 'broken':
        showBroken(kind);
        break;
    }
  }

  const shownExample = import.meta.env.DEV && new URLSearchParams(location.search).get('state');
  if (shownExample && shownExample !== 'playing') {
    void examplePhase(shownExample).then((phase) => phase && showPhase(phase));
    return;
  }

  showcase.on('phase', createPhasePacer(showPhase));
  showcase.on('taken', () => setState('taken'));
  void showcase.open();

  new IntersectionObserver(
    ([entry]) => {
      isVisible = !!entry?.isIntersecting;
      const isMoving = state === 'taken' || (state === 'playing' && !reducedMotion.matches);
      if (isMoving) showcase.player?.pause(!isVisible);
    },
    { threshold: SEEN_SHARE },
  ).observe(screen);

  $('.close', section).addEventListener('click', returnToDemo);
  keypadSwitch.addEventListener('click', () => keypad.toggle());
  for (const button of [keypadSwitch, muteButton])
    button.addEventListener('click', ({ detail }) => {
      const isByPointer = detail > 0;
      if (isByPointer) screen.focus({ preventScroll: true });
    });
  startGameInput(section, {
    hasGame: () => !!showcase.player,
    canPlay: () => isVisible && (focus.isOpen || state === 'playing'),
    hasFocus: () => focus.isOpen,
    onEscape: returnToDemo,
    press(key, source, isDown) {
      const { player } = showcase;
      if (!player) return;
      if (isDown) letHear();
      if (isDown && player.isPaused && isVisible) player.pause(false);
      player.press(key, source, isDown);
    },
  });
}
