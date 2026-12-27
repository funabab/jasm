import { requestPersistence } from '../emulator/storage/database.ts';
import { h } from '../shared/elements.ts';
import type { Child } from '../shared/elements.ts';
import { SITE_ROOT } from './address.ts';

let installPrompt: BeforeInstallPromptEvent | null = null;
let isInstalled = false;
let updateSection = () => {};

export const registerServiceWorker = (): void =>
  void navigator.serviceWorker?.register(SITE_ROOT + 'sw.js').catch(() => {});

addEventListener('beforeinstallprompt', (e) => {
  installPrompt = e;
  updateSection();
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  isInstalled = true;
  registerServiceWorker();
  requestPersistence();
  updateSection();
});

const isOpenAsApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (isOpenAsApp) requestPersistence();

function askToInstall() {
  const prompt = installPrompt;
  installPrompt = null;
  registerServiceWorker();
  void prompt?.prompt();
  void prompt?.userChoice.then(() => updateSection());
}

function sectionContent(): Child[] {
  if (isInstalled) return [h('p.aside', { role: 'status' }, 'JASM is installed. You’ll find it with your other apps.')];
  if (installPrompt)
    return [
      h('button.key.small', { type: 'button', onclick: askToInstall }, h('span', null, 'Install JASM')),
      h('p.aside', null, 'It opens in its own window and plays downloaded games without a connection.'),
    ];
  const isSafariOnPhone = navigator.standalone === false;
  if (isSafariOnPhone)
    return [
      h(
        'p.aside',
        null,
        'To install JASM, open the Share menu and choose Add to Home Screen. It then plays downloaded games without a connection.',
      ),
    ];
  return [];
}

export function createInstallSection(): HTMLElement {
  const section = h('div.install');
  updateSection = () => section.replaceChildren(...sectionContent().filter((child) => child instanceof Node));
  updateSection();
  return section;
}
