import { turnedSize } from '../../emulator/player/rotation.ts';
import type { Pair } from '../../emulator/player/rotation.ts';
import { $ } from '../../shared/dom.ts';
import { setIcon } from '../../shared/elements.ts';
import { coarsePointer } from '../../shared/media-queries.ts';
import { settings } from '../settings.ts';
import { announce, keypad, root, sill, toolbar } from './game-elements.ts';
import { isPanelOpen, pictureTurn, state } from './game-state.ts';
import { textEntry } from './text-entry-mode.ts';
import { showToolbar } from './toolbar.ts';

interface Room {
  width: number;
  height: number;
}
interface Edges {
  left: number;
  right: number;
  top: number;
  bottom: number;
  rim: number;
}

const KEYPAD_WIDTH = 190;
const PHONE_COLUMN_WIDTH = 146;
const LETTER_PICKER_WIDTH = 250;
const MIN_SHARE_BESIDE_KEYPAD = 0.85;
const SMALL_PICTURE_SHARE = 0.6;

const fullScreenButton = $('#full');
const keypadButton = $('#keyset');
let pixelFit = { gameHeight: 0, filling: 1, whole: 1 };

const shownPictureSize = (): Pair => state.player?.shownSize ?? turnedSize(pictureTurn(), ...state.listedScreen);

function isPictureWide(): boolean {
  const [width, height] = shownPictureSize();
  return width > height;
}

function setLengths(lengths: Record<string, number>) {
  for (const [name, length] of Object.entries(lengths)) root.style.setProperty(name, length + 'px');
}

function updateFullScreenButton() {
  const isFull = state.isOnItsSide || !!document.fullscreenElement;
  fullScreenButton.hidden = !document.fullscreenEnabled && !(coarsePointer.matches && isPictureWide()) && !isFull;
  if (fullScreenButton.classList.contains('in') === isFull) return;
  fullScreenButton.classList.toggle('in', isFull);
  setIcon(fullScreenButton, isFull ? 'small' : 'full');
  fullScreenButton.setAttribute('aria-label', isFull ? 'Leave full screen' : 'Full screen');
}

function readEdges(): Edges {
  const style = getComputedStyle(root);
  const read = (property: string) => parseFloat(style.getPropertyValue(property)) || 0;
  return {
    left: read('padding-left'),
    right: read('padding-right'),
    top: read('padding-top'),
    bottom: read('padding-bottom'),
    rim: read('--rim'),
  };
}

function roomOnTallPhone(page: Room, edges: Edges): Room {
  const keypadHeight = keypad.offsetHeight;
  setLengths({ '--under': keypadHeight });
  return {
    width: page.width - 16 - edges.left - edges.right,
    height: page.height - toolbar.offsetHeight - sill.offsetHeight - keypadHeight - edges.bottom - edges.top - 6,
  };
}

function roomOnWideScreen(page: Room, { rim }: Edges, [gameWidth, gameHeight]: Pair): Room {
  const margin = 6 + rim;
  const width = page.width - 2 * margin;
  const height = page.height - 2 * margin - sill.offsetHeight;
  const widthBesideKeypad = page.width - 2 * (KEYPAD_WIDTH + rim);
  const leavesRoomForKeypad =
    widthBesideKeypad < width &&
    widthBesideKeypad / gameWidth > MIN_SHARE_BESIDE_KEYPAD * Math.min(width / gameWidth, height / gameHeight);
  return { width: leavesRoomForKeypad ? widthBesideKeypad : width, height };
}

function fitPicture(room: Room, [gameWidth, gameHeight]: Pair): Room {
  const filling = Math.max(0.25, Math.min(room.width / gameWidth, room.height / gameHeight));
  const whole = Math.max(1, Math.floor(filling * devicePixelRatio)) / devicePixelRatio;
  pixelFit = { gameHeight, filling, whole };
  const scale = settings.fit === 'whole' ? whole : settings.fit === 'half' ? filling * SMALL_PICTURE_SHARE : filling;
  const toDevicePixels = (length: number) => Math.round(length * scale * devicePixelRatio) / devicePixelRatio;
  return { width: toDevicePixels(gameWidth), height: toDevicePixels(gameHeight) };
}

function layOutPhoneColumns(room: Room, pictureWidth: number, leftColumn: number) {
  const spare = (room.width - pictureWidth) / 2;
  const left = leftColumn + spare;
  const right = PHONE_COLUMN_WIDTH + spare;
  const keysWidth = Math.min(left, right) - 10;
  const keysHeight = room.height - 100;
  setLengths({
    '--left': left,
    '--right': right,
    '--side': left,
    '--ring': Math.min(176, keysWidth, keysHeight),
    '--cell': Math.min(58, (keysWidth - 16) / 3),
    '--row': Math.min(44, (keysHeight - 27) / 4),
    '--gap': Math.min(11, Math.max(6, (keysHeight - 160) / 8)),
  });
}

function layOutWideScreen(page: Room, pictureWidth: number, rim: number) {
  const side = (page.width - pictureWidth - 2 * rim) / 2;
  const keypadScale = Math.min(1.25, (side - 56) / 212, (page.height - 140) / 446);
  setLengths({ '--side': side });
  root.style.setProperty('--ks', Math.max(0.5, keypadScale).toFixed(3));
  root.classList.toggle('cramped', keypadScale < 0.62);
  root.classList.toggle('small', keypadScale < 0.9);
  root.classList.toggle('narrow', side < 300);
}

export function layOutGameView(): void {
  if (root.hidden) return;
  const hasTouchKeyboard = textEntry.isOn && textEntry.usesTouchKeyboard;
  const viewport = hasTouchKeyboard ? visualViewport : null;
  root.style.height = viewport ? viewport.height + 'px' : '';
  root.style.top = viewport ? viewport.offsetTop + 'px' : '';

  const isDrawnOnItsSide =
    state.isOnItsSide && innerHeight > innerWidth && !hasTouchKeyboard && !state.phoneScreens?.isWriting;
  document.documentElement.classList.toggle('spun', isDrawnOnItsSide);
  setLengths({ '--long': innerHeight, '--short': innerWidth });
  const page: Room = isDrawnOnItsSide
    ? { width: innerHeight, height: innerWidth }
    : { width: innerWidth, height: viewport?.height ?? innerHeight };
  const isPhone = coarsePointer.matches || page.width < 700 || page.height < 480;
  const isTall = !isDrawnOnItsSide && innerHeight >= page.width;
  updateFullScreenButton();
  for (const [name, isOn] of Object.entries({
    phone: isPhone,
    tall: isPhone && isTall,
    flat: isPhone && !isTall,
    bare: settings.keypad === 'none' || state.isControllerUsed,
    few: settings.keypad === 'few',
    tuning: isPanelOpen(),
  }))
    root.classList.toggle(name, isOn);
  if (isPhone) showToolbar(0);

  const edges = readEdges();
  const gameSize = shownPictureSize();
  let picture: Room;
  if (isPhone && !isTall) {
    const leftColumn = textEntry.isOn && textEntry.letterPicker ? LETTER_PICKER_WIDTH : PHONE_COLUMN_WIDTH;
    const room = {
      width: page.width - edges.left - edges.right - leftColumn - PHONE_COLUMN_WIDTH,
      height: page.height - edges.top - edges.bottom,
    };
    picture = fitPicture(room, gameSize);
    layOutPhoneColumns(room, picture.width, leftColumn);
  } else if (isPhone) {
    picture = fitPicture(roomOnTallPhone(page, edges), gameSize);
    setLengths({ '--side': (page.width - picture.width) / 2 - edges.rim });
  } else {
    picture = fitPicture(roomOnWideScreen(page, edges, gameSize), gameSize);
    layOutWideScreen(page, picture.width, edges.rim);
  }
  setLengths({ '--gw': picture.width, '--gh': picture.height });
  root.dataset.share = (picture.height / page.height).toFixed(3);
  state.library?.glassMoved();
}

export function describeWholePixels(): string {
  const { gameHeight, filling, whole } = pixelFit;
  if (Math.abs(whole - filling) < 0.01) return 'At this size the game already has whole pixels.';
  return `Whole pixels give every game pixel the same number of screen pixels. Here that makes the game ${Math.round(gameHeight * whole)} px high instead of ${Math.round(gameHeight * filling)}.`;
}

export function applyKeypadSetting(): void {
  const isShown = settings.keypad !== 'none';
  keypadButton.setAttribute('aria-pressed', String(isShown));
  keypadButton.setAttribute('aria-label', isShown ? 'Hide the keypad' : 'Show the keypad');
  layOutGameView();
}

export async function toggleFullScreen(): Promise<void> {
  if (document.fullscreenElement || state.isOnItsSide) {
    await leaveFullScreen();
    return;
  }
  const usesPhoneLength = coarsePointer.matches && isPictureWide();
  if (document.fullscreenEnabled)
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      announce('The browser allows full screen only after a key or a click.');
      if (!usesPhoneLength) return;
    }
  if (!usesPhoneLength) return;
  await lockDisplaySideways().catch(() => {});
  state.isOnItsSide = state.isOpen;
  layOutGameView();
}

async function lockDisplaySideways() {
  await globalThis.screen.orientation.lock?.('landscape');
}

export async function leaveFullScreen(): Promise<void> {
  if (!state.isOnItsSide && !document.fullscreenElement) return;
  state.isOnItsSide = false;
  if (document.fullscreenElement) {
    const resized = new Promise((resolve) => {
      addEventListener('resize', resolve, { once: true });
      setTimeout(resolve, 400);
    });
    await document.exitFullscreen().catch(() => {});
    await resized;
  }
  layOutGameView();
}
