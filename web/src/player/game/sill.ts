import { $ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { sill } from './game-elements.ts';
import { state } from './game-state.ts';

interface NoticeOptions {
  action?: [label: string, run: () => void];
  isLasting?: boolean;
}

const NOTICE_MS = 12000;
const noticeElement = $('.sill-mark', sill);
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let isNoticeLasting = false;

export function hideNotice(): void {
  clearTimeout(hideTimer);
  isNoticeLasting = false;
  noticeElement.replaceChildren();
  noticeElement.classList.remove('on');
}

export function showNotice(text: string, { action, isLasting = false }: NoticeOptions = {}): void {
  clearTimeout(hideTimer);
  isNoticeLasting = isLasting;
  noticeElement.replaceChildren(h('span', null, text));
  if (action) {
    const [label, run] = action;
    const onclick = () => {
      hideNotice();
      run();
    };
    noticeElement.append(h('button.link', { type: 'button', onclick }, label));
  }
  noticeElement.classList.add('on');
  if (!isLasting) hideTimer = setTimeout(hideNotice, NOTICE_MS);
}

export function hideNoticeSoon(): void {
  if (noticeElement.classList.contains('on') && !isNoticeLasting) setTimeout(hideNotice, 1500);
}

let softKeyLabels: (string | undefined)[] = [];

export function labelSoftKeys(labels: (string | undefined)[] = softKeyLabels): void {
  softKeyLabels = labels;
  const [left, right] = state.player?.turnsKeys ? [labels[1], labels[0]] : labels;
  labelSoftKey('softl', 'Left', left);
  labelSoftKey('softr', 'Right', right);
}

function labelSoftKey(key: 'softl' | 'softr', side: string, label: string | undefined) {
  const button = $(`[data-key="${key}"]`, sill);
  $('span', button).textContent = label || '';
  button.setAttribute('aria-label', `${side} soft key${label ? ': ' + label : ''}`);
}
