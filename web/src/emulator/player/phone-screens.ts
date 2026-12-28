import { focusedElement } from '../../shared/dom.ts';
import type { GameEvents } from '../messages.ts';
import type { PhoneKey } from './keys.ts';
import { createButton, createElement, PhoneImages, setIfChanged } from './phone-screen-elements.ts';
import { createItem } from './phone-screen-items.ts';
import type { ShownItem } from './phone-screen-items.ts';
import { PhoneScreenEvent, TEXT_IS_FIXED, TEXT_IS_SECRET } from './phone-screen-state.ts';
import type { PhoneScreen, PhoneScreenItem } from './phone-screen-state.ts';
import type { Player } from './player.ts';

interface ScreenParts {
  title: HTMLElement;
  ticker: HTMLElement;
  tickerText: HTMLElement;
  softKeyBar: HTMLElement;
  menu: HTMLElement;
  menuBackground: HTMLElement;
  itemList: HTMLElement;
  alert: { picture: HTMLElement; text: HTMLElement } | null;
}
interface SoftKey {
  label: string;
  press(): void;
}
interface Command {
  label: string;
  number: number;
}

const KEYS_FOR_THE_PAGE = ['Escape', 'F1', 'F2'];
const FOCUSABLE_KINDS = ['field', 'choice', 'date'];
const TEXT_INPUTS = 'input, textarea';
const TICKER_SECONDS_PER_LETTER = 0.22;
const TICKER_EXTRA_SECONDS = 5;
const SHORTEST_TICKER_SECONDS = 6;

const isTextInput = (element: EventTarget | null) => element instanceof Element && element.matches(TEXT_INPUTS);

const firstFocusableItem = (items: PhoneScreenItem[]) =>
  items.findIndex((item) => FOCUSABLE_KINDS.includes(item.kind) || item.live || item.commands?.length);

const itemStructure = ({ kind, type, mode, rule = 0, live, commands = [] }: PhoneScreenItem) =>
  [kind, type, mode, rule & (TEXT_IS_SECRET | TEXT_IS_FIXED), !!live, commands.length].join(' ');

export class PhoneScreens {
  readonly root: HTMLElement;
  screen: PhoneScreen | undefined;
  items: ShownItem[] = [];
  private readonly player: Player;
  private readonly images = new PhoneImages();
  private readonly closing = new AbortController();
  private readonly stayAboveKeyboard = () => this.updateKeyboardCover();
  private parts: ScreenParts | undefined;
  private shownId: number | null = null;
  private shownKind: PhoneScreen['kind'] | undefined;
  private shownStructure: string | null = null;
  private shownFocus: string | null = null;
  private softKeys: (SoftKey | null)[] = [];
  private keyboardCover: number | undefined;
  private textRevision = 0;
  private hasLatestText = false;

  constructor(holder: Element, player: Player) {
    this.player = player;
    this.root = createElement('div', 'ps');
    this.root.hidden = true;
    this.root.setAttribute('role', 'group');
    holder.append(this.root);
    for (const type of ['keydown', 'keyup'] as const)
      this.root.addEventListener(type, (e) => {
        if (isTextInput(e.target) && !KEYS_FOR_THE_PAGE.includes(e.key)) e.stopPropagation();
      });
    globalThis.visualViewport?.addEventListener('resize', this.stayAboveKeyboard);
    this.root.addEventListener('focusin', this.stayAboveKeyboard);
    this.root.addEventListener('focusout', () => setTimeout(this.stayAboveKeyboard));
    player.on('phoneScreen', (change) => this.show(change), { signal: this.closing.signal });
    player.on('close', () => this.close(), { once: true });
  }

  close(): void {
    this.closing.abort();
    globalThis.visualViewport?.removeEventListener('resize', this.stayAboveKeyboard);
    this.root.remove();
  }

  get isWriting(): boolean {
    const focused = focusedElement();
    return !this.root.hidden && this.root.contains(focused) && isTextInput(focused);
  }

  show({ screen, images, textRevision }: GameEvents['phoneScreen']): void {
    this.images.add(images);
    if (!screen) {
      this.hide();
      return;
    }
    this.hasLatestText = textRevision === this.textRevision;
    if (screen.id !== this.shownId || screen.kind !== this.shownKind) {
      this.parts = this.build(screen.kind);
      this.shownId = screen.id;
      this.shownKind = screen.kind;
    }
    if (screen.kind === 'form' && screen.focus !== undefined && screen.focus < 0) {
      screen.focus = firstFocusableItem(screen.items ?? []);
      if (screen.focus >= 0) this.send(PhoneScreenEvent.focus, screen.focus);
    }
    this.root.hidden = false;
    this.root.style.setProperty('--gw', String(this.player.shownSize[0]));
    if (this.parts) this.update(screen, this.parts);
    this.screen = screen;
  }

  private hide() {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.shownId = null;
    this.images.clear();
  }

  private send(what: number, item = -1, value = 0, text?: string) {
    if (what === PhoneScreenEvent.text) this.textRevision++;
    this.player.actOnPhoneScreen({
      id: this.shownId ?? 0,
      what,
      item,
      value,
      text,
      textRevision: this.textRevision,
    });
  }

  private tapKey(key: PhoneKey) {
    this.player.press(key, 'phone screen', true);
    this.player.press(key, 'phone screen', false);
  }

  private updateKeyboardCover() {
    const viewport = globalThis.visualViewport;
    const { bottom } = this.player.canvas.getBoundingClientRect();
    const cover =
      viewport && this.isWriting ? Math.max(0, Math.round(bottom - viewport.offsetTop - viewport.height)) : 0;
    if (cover === this.keyboardCover) return;
    this.keyboardCover = cover;
    this.root.style.setProperty('--under', cover + 'px');
    this.root.classList.toggle('raised', cover > 0);
    if (cover) focusedElement()?.scrollIntoView({ block: 'nearest' });
  }

  private build(kind: PhoneScreen['kind']): ScreenParts {
    const { root } = this;
    root.dataset.kind = kind;
    root.replaceChildren();
    this.items = [];
    this.shownStructure = this.shownFocus = null;
    const title = createElement('h2', 'ps-title');
    const tickerText = createElement('span');
    const ticker = createElement('p', 'ps-ticker', tickerText);
    const body = createElement('div', 'ps-body');
    const softKeyBar = createElement('div', 'ps-bar');
    const menu = createElement('div', 'ps-menu');
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    const menuBackground = createElement('div', 'ps-shade');
    menuBackground.hidden = true;
    menuBackground.onclick = () => this.send(PhoneScreenEvent.close);
    const parts: ScreenParts = {
      title,
      ticker,
      tickerText,
      softKeyBar,
      menu,
      menuBackground,
      itemList: body,
      alert: null,
    };
    if (kind === 'canvas') {
      root.append(menuBackground, menu);
      return parts;
    }
    if (kind === 'alert') {
      const picture = createElement('div', 'ps-picture');
      const text = createElement('p', 'ps-text');
      parts.alert = { picture, text };
      parts.itemList = createElement('div', 'ps-items');
      body.append(picture, title, text, parts.itemList);
      root.append(ticker, body, softKeyBar, menuBackground, menu);
    } else root.append(createElement('header', '', title, ticker), body, softKeyBar, menuBackground, menu);
    this.restartEntranceAnimation();
    return parts;
  }

  private restartEntranceAnimation() {
    this.root.classList.remove('in');
    void this.root.offsetWidth;
    this.root.classList.add('in');
  }

  private update(screen: PhoneScreen, parts: ScreenParts) {
    const commands = (screen.commands ?? []).map((label, number) => ({ label, number }));
    const backCommand = screen.back ? commands.pop() : undefined;
    this.updateMenu(screen.menu, commands, parts);
    if (screen.kind === 'canvas') return;
    this.updateHeader(screen, parts);
    this.updateSoftKeys(screen.kind, commands, backCommand, parts);
    this.updateItems(screen, parts);
    this.updateFocus(screen);
    this.updateKeyboardCover();
  }

  private updateMenu(chosen: number | undefined, commands: Command[], { menu, menuBackground }: ScreenParts) {
    menu.hidden = menuBackground.hidden = chosen == null;
    if (chosen == null) return;
    if (menu.childElementCount !== commands.length)
      menu.replaceChildren(
        ...commands.map(({ number }) => {
          const button = createButton('', () => this.send(PhoneScreenEvent.command, -1, number));
          button.tabIndex = -1;
          button.setAttribute('role', 'menuitem');
          return button;
        }),
      );
    for (const [i, { label }] of commands.entries()) {
      const button = menu.children[i];
      if (!button) continue;
      setIfChanged(button, 'textContent', label);
      const isChosen = i === chosen;
      if (isChosen && !button.classList.contains('on')) button.scrollIntoView({ block: 'nearest' });
      button.classList.toggle('on', isChosen);
    }
  }

  private updateHeader(screen: PhoneScreen, { title, ticker, tickerText, alert }: ScreenParts) {
    setIfChanged(title, 'textContent', screen.title ?? '');
    title.hidden = !screen.title;
    setIfChanged(tickerText, 'textContent', screen.ticker ?? '');
    ticker.hidden = !screen.ticker;
    if (screen.ticker) {
      const seconds = screen.ticker.length * TICKER_SECONDS_PER_LETTER + TICKER_EXTRA_SECONDS;
      ticker.style.setProperty('--n', Math.max(SHORTEST_TICKER_SECONDS, seconds) + 's');
    }
    if (alert) {
      setIfChanged(alert.text, 'textContent', screen.text ?? '');
      this.images.showIn(alert.picture, screen.image);
    }
  }

  private leftSoftKey(kind: PhoneScreen['kind'], commands: Command[], hasBackCommand: boolean): SoftKey | null {
    const [first] = commands;
    if (first && commands.length === 1) return this.commandKey(first);
    if (first) return { label: 'Menu', press: () => this.tapKey('softl') };
    if (kind !== 'alert' || hasBackCommand) return null;
    return { label: 'OK', press: () => this.send(PhoneScreenEvent.close) };
  }

  private commandKey({ label, number }: Command): SoftKey {
    return { label: label || '…', press: () => this.send(PhoneScreenEvent.command, -1, number) };
  }

  private updateSoftKeys(
    kind: PhoneScreen['kind'],
    commands: Command[],
    backCommand: Command | undefined,
    { softKeyBar }: ScreenParts,
  ) {
    this.softKeys = [
      this.leftSoftKey(kind, commands, !!backCommand),
      backCommand ? this.commandKey(backCommand) : null,
    ];
    softKeyBar.hidden = !this.softKeys.some(Boolean);
    if (softKeyBar.childElementCount !== this.softKeys.length)
      softKeyBar.replaceChildren(...this.softKeys.map((_, i) => createButton('', () => this.softKeys[i]?.press())));
    for (const [i, softKey] of this.softKeys.entries()) {
      const button = softKeyBar.children[i];
      if (!(button instanceof HTMLButtonElement)) continue;
      setIfChanged(button, 'textContent', softKey?.label ?? '');
      setIfChanged(button, 'disabled', !softKey);
    }
  }

  private updateItems({ kind, items = [] }: PhoneScreen, { itemList, title }: ScreenParts) {
    const structure = items.map(itemStructure).join();
    if (structure !== this.shownStructure) {
      this.shownStructure = structure;
      const context = {
        screenKind: kind,
        title,
        images: this.images,
        currentScreen: () => this.screen,
        hasLatestText: () => this.hasLatestText,
        send: (what: number, item: number, value?: number, text?: string) => this.send(what, item, value, text),
        tapKey: (key: PhoneKey) => this.tapKey(key),
      };
      this.items = items.map((item, i) => createItem(item, i, context));
      itemList.replaceChildren(...this.items.map((item) => item.root));
    }
    for (const [i, item] of items.entries()) this.items[i]?.update(item);
  }

  private updateFocus({ focus = -1, items = [] }: PhoneScreen) {
    for (const [i, { root }] of this.items.entries()) root.classList.toggle('on', i === focus);
    const focusAndRow = `${focus} ${items[focus]?.row}`;
    if (focusAndRow === this.shownFocus) return;
    this.shownFocus = focusAndRow;
    const focused = this.items[focus];
    if (!focused) return;
    (focused.focusedPart?.() ?? focused.root).scrollIntoView({ block: 'nearest' });
    const opensOnScreenKeyboard = !matchMedia('(pointer: fine)').matches;
    if (!opensOnScreenKeyboard) this.moveKeyboardFocus(focused);
  }

  private moveKeyboardFocus({ textInput }: ShownItem) {
    const active = focusedElement();
    if (textInput) {
      if (active !== textInput) textInput.focus({ preventScroll: true });
    } else if (this.isWriting && active instanceof HTMLElement) active.blur();
  }
}
