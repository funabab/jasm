import { buildId } from '../../../emulator/machine/core-file.ts';
import { controllerId } from '../../../shared/button-marks.ts';
import { h } from '../../../shared/elements.ts';
import type { Child } from '../../../shared/elements.ts';
import { ask } from '../../interface/dialog.ts';
import { runningPlayer, state } from '../game-state.ts';
import { returnToMoment, saveMomentAndTell } from '../moment-actions.ts';
import { readMoments, removeMoment } from '../saved-moments.ts';
import type { StoredMoment } from '../saved-moments.ts';
import { drawPanel } from '../settings-panel.ts';
import { explanation } from './setting-controls.ts';

async function confirmReturn(moment: StoredMoment) {
  const losesCurrentPlace = moment.build === (await buildId()) && runningPlayer();
  if (
    losesCurrentPlace &&
    !(await ask({
      title: 'Go back to this moment?',
      text: 'Where you are now is lost, unless you save it first.',
      yes: 'Go back',
    }))
  )
    return;
  void returnToMoment(moment);
}

async function confirmRemoval(key: string) {
  if (
    !(await ask({
      title: 'Delete this moment?',
      text: 'It cannot be brought back. The game’s own saves stay.',
      yes: 'Delete',
      isDestructive: true,
    }))
  )
    return;
  await removeMoment(key);
  drawPanel();
}

const momentRow = (key: string, moment: StoredMoment) =>
  h(
    'li',
    null,
    h(
      'button.moment',
      { type: 'button', onclick: () => confirmReturn(moment) },
      h('img', { ...(moment.thumb && { src: URL.createObjectURL(moment.thumb) }), alt: '' }),
      h(
        'span',
        null,
        h('b', null, moment.auto ? 'Where you left off' : 'Saved moment'),
        h(
          'small',
          null,
          new Date(moment.when ?? NaN).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
        ),
      ),
    ),
    h(
      'button.key.small',
      { type: 'button', 'aria-label': 'Delete this moment', onclick: () => confirmRemoval(key) },
      'Delete',
    ),
  );

async function fillMomentList(list: HTMLElement) {
  const moments = state.game ? await readMoments(state.game).catch(() => []) : [];
  if (moments.length) list.replaceChildren(...moments.reverse().map(([key, moment]) => momentRow(key, moment)));
  else list.replaceChildren(h('li.none', null, 'No moments yet.'));
}

export function savesPage(): Child[] {
  const list = h('ul.moments');
  void fillMomentList(list);
  const shortcuts = controllerId() ? '' : ' B saves a moment, L goes back to the latest.';
  return [
    h(
      'div.row2',
      null,
      h('button.key.lit', { type: 'button', 'data-f': 'keep', onclick: saveMomentAndTell }, 'Save this moment'),
    ),
    explanation('The game keeps its own saves without this.' + shortcuts),
    list,
  ];
}
