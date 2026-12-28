import { $$, findElement, focusedElement } from '../../../web/src/shared/dom.ts';
import { h, targetOf } from '../../../web/src/shared/elements.ts';
import type { Child } from '../../../web/src/shared/elements.ts';
import { focus } from '../../../web/src/shared/focus-navigation.ts';
import type { PlayerHost } from './host.ts';
import { assignKey, controlsPage } from './settings/controls-page.ts';
import type { AwaitedKey } from './settings/controls-page.ts';
import { gamePage } from './settings/game-page.ts';
import { picturePage } from './settings/picture-page.ts';
import { savesPage } from './settings/saves-page.ts';

const TABS = ['Picture', 'Controls', 'Game', 'Saves'] as const;
type Tab = (typeof TABS)[number];

const focusPressedButton = (e: Event) => targetOf(e)?.closest('button')?.focus({ preventScroll: true });

export class SettingsPanel {
  isOpen = false;
  private readonly host: PlayerHost;
  private tab: Tab = 'Picture';
  private awaited: AwaitedKey | null = null;
  private isSliding = false;

  constructor(host: PlayerHost) {
    this.host = host;
    host.view.settings.addEventListener('keydown', (e) => this.takeKeyboardKey(e), true);
    host.view.settings.addEventListener('click', focusPressedButton, true);
    for (const isBefore of [true, false])
      host.view.settings.addEventListener(
        'input',
        (e) => {
          this.isSliding = isBefore && e.target instanceof HTMLInputElement;
        },
        isBefore,
      );
  }

  private get element() {
    return this.host.view.settings;
  }

  private get tabs(): readonly Tab[] {
    return this.host.hasStorage ? TABS : TABS.filter((tab) => tab !== 'Saves');
  }

  private readonly awaitKey = (key: AwaitedKey | null) => {
    this.awaited = key;
    this.redraw();
  };

  toggle(on: boolean): void {
    this.isOpen = on;
    this.awaited = null;
    this.element.hidden = !on;
    this.host.view.buttons.settings.setAttribute('aria-expanded', String(on));
    if (on) this.redraw();
    else this.element.replaceChildren();
  }

  redraw(): void {
    if (!this.isOpen || this.isSliding) return;
    const { element } = this;
    const active = focusedElement();
    const isFocused = active instanceof HTMLElement && element.contains(active);
    const focusName = isFocused ? active.dataset.focus : undefined;
    const { scrollTop } = element;
    element.replaceChildren(this.createTabs(), h('div.jasm-page', { role: 'tabpanel', 'aria-label': this.tab }));
    element.lastElementChild?.append(...this.createPage());
    element.scrollTop = scrollTop;
    if (!isFocused) return;
    const same = focusName && $$('[data-focus]', element).find((el) => el.dataset.focus === focusName);
    if (same) focus(same, { preventScroll: true });
    else this.focusOpenTab();
  }

  redrawTab(tab: Tab): void {
    if (this.tab === tab) this.redraw();
  }

  focusOpenTab(): void {
    focus(findElement('[aria-selected="true"]', this.element));
  }

  showNeighbourTab(step: -1 | 1): void {
    const { tabs } = this;
    this.showTab(tabs[(tabs.indexOf(this.tab) + step + tabs.length) % tabs.length] ?? 'Picture');
  }

  takeControllerInput(input: string, isFirstPress: boolean): boolean {
    if (this.awaited?.device !== 'controller') return false;
    if (isFirstPress) this.assign(input);
    return true;
  }

  private takeKeyboardKey(e: KeyboardEvent) {
    if (!this.awaited || e.metaKey) return;
    const isLeaving = e.code === 'Escape' || e.code === 'Tab' || this.awaited.device === 'controller';
    e.preventDefault();
    e.stopPropagation();
    if (isLeaving) this.awaitKey(null);
    else this.assign(e.code);
  }

  private assign(input: string) {
    const { awaited } = this;
    this.awaited = null;
    if (awaited) assignKey(this.host, awaited, input);
    this.redraw();
  }

  private showTab(tab: Tab) {
    this.tab = tab;
    this.awaited = null;
    this.element.scrollTop = 0;
    this.redraw();
    this.focusOpenTab();
  }

  private createTabs() {
    if (!this.tabs.includes(this.tab)) this.tab = 'Picture';
    const buttons = this.tabs.map((tab) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': String(tab === this.tab),
          dataset: { focus: `tab ${tab}` },
          onclick: () => this.showTab(tab),
        },
        tab,
      ),
    );
    return h('div.jasm-tabs', { role: 'tablist', 'aria-label': 'Settings' }, buttons);
  }

  private createPage(): Node[] {
    const { host } = this;
    const pages: Record<Tab, () => Child[]> = {
      Picture: () => picturePage(host),
      Controls: () => controlsPage(host, this.awaited, this.awaitKey),
      Game: () => gamePage(host),
      Saves: () => savesPage(host),
    };
    return [...h('div', null, pages[this.tab]()).childNodes];
  }
}
