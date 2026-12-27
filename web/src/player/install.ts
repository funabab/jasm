// The player as an app of its own. Chrome and Edge hand their question over, and the settings ask it
// when Install is pressed; on an iPhone or iPad only the Share menu can do it, so they say where it is.
// Other browsers have it in a menu, or not at all, and nothing is shown.
import { h } from '../shared/elements.ts';
import { TOP } from './address.ts';
import { requestPersistence } from '../emulator/storage/database.ts';

let ask: BeforeInstallPromptEvent | null = null;
let done = false;
let again = () => {};
/** Keeps the player in this browser, for days without a connection (sw.js). */
export const keep = (): void => void navigator.serviceWorker?.register(TOP + 'sw.js').catch(() => {});
addEventListener('beforeinstallprompt', (e) => {
  ask = e;
  again();
});
addEventListener('appinstalled', () => {
  ask = null;
  done = true;
  keep();
  requestPersistence();
  again();
});
// An app's saves should last as long as the app.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) requestPersistence();

/** Its part of the settings. It changes by itself when the browser is ready to install, or has. */
export function install(): HTMLElement {
  const box = h('div.install');
  again = () =>
    box.replaceChildren(
      ...(done
        ? [h('p.aside', { role: 'status' }, 'JASM is installed. You’ll find it with your other apps.')]
        : ask
          ? [
              h(
                'button.key.small',
                {
                  type: 'button',
                  onclick: () => {
                    const e = ask;
                    ask = null;
                    keep();
                    void e?.prompt();
                    void e?.userChoice.then(() => again());
                  },
                },
                h('span', null, 'Install JASM'),
              ),
              h('p.aside', null, 'It opens in its own window and plays downloaded games without a connection.'),
            ]
          : navigator.standalone === false
            ? [
                h(
                  'p.aside',
                  null,
                  'To install JASM, open the Share menu and choose Add to Home Screen. It then plays downloaded games without a connection.',
                ),
              ]
            : []),
    );
  again();
  return box;
}
