import { createButtonHint } from '../../shared/button-marks.ts';
import { $, findElement } from '../../shared/dom.ts';
import { dissolve } from '../../shared/dither.ts';
import { h } from '../../shared/elements.ts';
import type { Child } from '../../shared/elements.ts';
import { focus } from '../interface/focus-navigation.ts';
import { releaseControllerKeys } from './controller-keys.ts';
import { focusGame, settingsPanel } from './game-elements.ts';
import { layOutGameView } from './game-layout.ts';
import { isPanelOpen, isTabOpen, runningPlayer, SETTINGS_TABS, state } from './game-state.ts';
import type { SettingsTab } from './game-state.ts';
import { hideNotice } from './sill.ts';
import { showToolbarForNow } from './toolbar.ts';
import { updateComparison } from './upscaler-comparison.ts';

export type SettingsPages = Record<SettingsTab, () => Child[]>;

const openButton = $('#tune');
let pages: SettingsPages | null = null;

export function registerSettingsPages(all: SettingsPages): void {
  pages = all;
}

export const focusOpenTab = (): void => focus(findElement('[aria-selected=true]', settingsPanel));

export function drawPanel(): void {
  const focused = document.activeElement;
  const focusId = focused instanceof HTMLElement ? focused.dataset.f : undefined;
  const { scrollTop } = settingsPanel;
  const { settingsTab } = state;
  settingsPanel.replaceChildren(
    h(
      'div.tabs',
      { role: 'tablist', 'aria-label': 'Settings' },
      SETTINGS_TABS.map((tab) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(tab === settingsTab),
            'data-f': 'tab' + tab,
            onclick: () => showTab(tab),
          },
          tab,
        ),
      ),
    ),
    h('div.tab', { role: 'tabpanel', 'aria-label': settingsTab }, pages?.[settingsTab]()),
    h(
      'button.key.done',
      { type: 'button', 'data-f': 'done', onclick: () => togglePanel(false) },
      createButtonHint('b1'),
      'Back to the game',
    ),
  );
  if (focusId) focus(findElement(`[data-f="${focusId}"]`, settingsPanel));
  settingsPanel.scrollTop = scrollTop;
  updateComparison();
}

export function drawPanelIfOpen(tab?: SettingsTab): void {
  if (tab ? isTabOpen(tab) : isPanelOpen()) drawPanel();
}

function showTab(tab: SettingsTab) {
  state.settingsTab = tab;
  drawPanel();
  settingsPanel.scrollTop = 0;
  focusOpenTab();
}

export function showNeighbourTab(step: 1 | -1): void {
  const next = (SETTINGS_TABS.indexOf(state.settingsTab) + step + SETTINGS_TABS.length) % SETTINGS_TABS.length;
  showTab(SETTINGS_TABS[next] ?? state.settingsTab);
}

export function togglePanel(on = !isPanelOpen()): void {
  if (on === isPanelOpen()) return;
  settingsPanel.hidden = !on;
  openButton.setAttribute('aria-expanded', String(on));
  settingsPanel.classList.toggle('leaving', !on);
  settingsPanel.inert = !on;
  void dissolve(settingsPanel, on, on ? 360 : 300).then(() => {
    if (!isPanelOpen()) settingsPanel.classList.remove('leaving');
  });
  releaseControllerKeys();
  if (on) drawPanel();
  runningPlayer()?.pause(on);
  if (on) hideNotice();
  layOutGameView();
  showToolbarForNow();
  updateComparison();
  if (on) focusOpenTab();
  else focusGame();
}

export function openPanelAt(tab: SettingsTab): void {
  state.settingsTab = tab;
  togglePanel(true);
}
