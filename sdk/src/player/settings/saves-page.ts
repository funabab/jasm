import { h } from '../../../../web/src/shared/elements.ts';
import type { Child } from '../../../../web/src/shared/elements.ts';
import type { SavedMoment } from '../../types.ts';
import { TEXT_FOR_VISITORS } from '../errors.ts';
import type { PlayerHost } from '../host.ts';
import { action, confirmedAction, hint } from './controls.ts';

const pictureAddresses = new WeakMap<Blob, string>();
function addressOf(picture: Blob): string {
  const address = pictureAddresses.get(picture) ?? URL.createObjectURL(picture);
  pictureAddresses.set(picture, address);
  return address;
}

function momentRow(host: PlayerHost, { id, when, picture, isOutdated }: SavedMoment, refresh: () => void) {
  const time = when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const open = h(
    'button.jasm-moment',
    {
      type: 'button',
      disabled: isOutdated,
      dataset: { focus: `open ${id}` },
      onclick: () => host.openMomentForVisitor(id),
    },
    picture && h('img', { src: addressOf(picture), alt: '' }),
    h('span', null, time, isOutdated && hint('From another version of the player')),
  );
  const remove = confirmedAction(
    'Delete',
    { question: 'It cannot be brought back.', confirm: 'Delete', focus: `delete ${id}` },
    () => host.api.removeMoment(id).then(refresh, (e: unknown) => host.reportStorageFailure(e)),
  );
  return h('li', null, open, remove);
}

function createMomentList(host: PlayerHost): HTMLElement {
  const list = h('ul.jasm-moments');
  const fill = async () => {
    try {
      const moments = await host.api.moments();
      list.replaceChildren(...moments.map((moment) => momentRow(host, moment, () => void fill())));
      if (!moments.length) list.append(h('li', null, hint('No moments yet.')));
    } catch {
      list.replaceChildren(h('li', null, hint(TEXT_FOR_VISITORS['storage-failed'])));
    }
  };
  void fill();
  return list;
}

export const savesPage = (host: PlayerHost): Child[] => [
  action('Save this moment', () => host.saveMomentForVisitor(), 'keep'),
  hint('Opening a moment brings the game back to where it was then.'),
  createMomentList(host),
];
