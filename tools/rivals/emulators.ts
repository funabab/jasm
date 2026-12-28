import path from 'node:path';
import type { Message, WorkerMessages } from '../../web/src/emulator/messages.ts';
import { must } from '../lib/args.ts';
import type { Area, PlayerSettings, Tab } from './tab.ts';

export type PhoneKey = 'fire' | 'leftSoft' | 'rightSoft' | 'up' | 'down' | 'left' | 'right' | 'five';
export interface OpenOptions extends PlayerSettings {
  size: string;
  logsToConsole?: boolean;
}
export interface Emulator {
  url: string;
  canvas: string;
  gameArea?: Area;
  savesCanvasInsteadOfPage?: boolean;
  logWhenStarted?: RegExp;
  keys: Record<PhoneKey, string>;
  ready?(page: Tab): Promise<unknown>;
  focus?(page: Tab): Promise<unknown>;
  open(page: Tab, jar: string, options: OpenOptions): Promise<number>;
}

const OWN_SITE = process.env.JASM ?? 'http://localhost:8123';
const OWN_PREVIEWS = process.env.LIVE ? '' : '?live=0';
const PACKAGE = process.env.JASM_PACKAGE ?? 'http://localhost:8132';
const J2ME_WEB = process.env.J2ME_WEB ?? 'http://localhost:8131/';
const ARROWS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const USUAL_KEYS = { ...ARROWS, fire: 'Enter', leftSoft: 'q', rightSoft: 'w', five: '5' };

const clickEvenIfHidden = (selector: string) => {
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`there is no ${selector}`);
  element.click();
};

async function changeOwnSettings(page: Tab, { swift, look }: PlayerSettings): Promise<void> {
  const changes = { ...(swift && { swift }), ...(look && { look }) };
  await page.evaluate(async (settings) => {
    const database = await import('/raw/src/emulator/storage/database.ts');
    const kept = await database.getUnchecked('kv', 'settings');
    await database.put('kv', 'settings', { ...(typeof kept === 'object' && kept), ...settings });
  }, changes);
  await page.reload();
  await page.waitForSelector('html.ready #go');
}

const sendWorkerLogToConsole = () => {
  const RealWorker = Worker;
  const question: Message<WorkerMessages, 'log'> = { type: 'log', id: -1 };
  globalThis.Worker = class extends RealWorker {
    constructor(...parameters: ConstructorParameters<typeof Worker>) {
      super(...parameters);
      if (!/\/player-worker/.test(String(parameters[0]))) return;
      this.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
        if (typeof data !== 'object' || !data || !('id' in data) || data.id !== question.id) return;
        if ('value' in data && data.value) console.log(data.value);
      });
      setInterval(() => this.postMessage(question), 50);
    }
  };
};

const isShowingFile = () => {
  const place: unknown = JSON.parse(sessionStorage.getItem('jasm.at') ?? '{}');
  return typeof place === 'object' && place && 'id' in place && String(place.id).startsWith('mine');
};

const isAskingOrShowsGame = () => !!document.querySelector('#ask[open]') || !!sessionStorage.getItem('jasm.at');

const jasm: Emulator = {
  url: `${OWN_SITE}/play/${OWN_PREVIEWS}`,
  canvas: '#holder > canvas',
  keys: USUAL_KEYS,
  ready: (page) => page.waitForSelector('html.ready #go'),
  async open(page, jar, options) {
    if (options.swift || options.look) await changeOwnSettings(page, options);
    if (options.logsToConsole) await page.evaluate(sendWorkerLogToConsole);
    await page.evaluate(() => sessionStorage.removeItem('jasm.at'));
    await page.setInputFiles('#files', jar);
    await page.waitForFunction(isAskingOrShowsGame);
    if (await page.isVisible('#ask[open]')) {
      await page.click('#ask button:last-of-type');
      await page.waitForSelector('#ask .fit-size');
      await page.click('#ask .key.lit');
    }
    await page.waitForFunction(isShowingFile);
    const startedAt = Date.now();
    await page.click('#go');
    return startedAt;
  },
};

const preparePackagePage = async () => {
  document.head.innerHTML =
    '<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/player.css">';
  document.body.innerHTML = '<input type="file" id="chosen"><div id="place"></div>';
};

const startPackagePlayer = async ({ swift }: PlayerSettings) => {
  const jar = document.querySelector<HTMLInputElement>('#chosen')?.files?.[0];
  if (!jar) throw new Error('no game was chosen');
  const { createPlayer } = await import('/index.js');
  const player = createPlayer('#place', { settings: { fullProcessor: !!swift, screen: '240x320' } });
  await player.open(jar);
  await player.play();
};

const jasmPackage: Emulator = {
  url: `${PACKAGE}/empty-page`,
  canvas: '#place canvas',
  keys: USUAL_KEYS,
  ready: (page) => page.evaluate(preparePackagePage),
  async open(page, jar, options) {
    if (options.logsToConsole) await page.evaluate(sendWorkerLogToConsole);
    await page.setInputFiles('#chosen', jar);
    const startedAt = Date.now();
    await page.evaluate(startPackagePlayer, options);
    return startedAt;
  },
};

const j2meWeb: Emulator = {
  url: J2ME_WEB,
  canvas: '#canvas',
  keys: { ...USUAL_KEYS, rightSoft: 'e' },
  async open(page, jar, { size, logsToConsole }) {
    await page.setInputFiles('#upload', jar);
    const link = `a.app.local[href*="${encodeURIComponent(path.basename(jar))}"]:not(.pending)`;
    await page.waitForSelector(link);
    const address = await page.getAttribute(link, 'href');
    const startedAt = Date.now();
    await page.goto(`${J2ME_WEB}${address}&screen=${size}&scale=1${logsToConsole ? '&debug=1' : ''}`);
    return startedAt;
  },
};

const listFreej2meGames = (page: Tab): Promise<string[]> =>
  page.$$eval('a', (links) =>
    links.flatMap((link) => (link instanceof HTMLAnchorElement && /run\?app/.test(link.href) ? link.href : [])),
  );

const freej2me: Emulator = {
  url: 'https://zb3.me/freej2me-web/web/',
  canvas: '#display',
  keys: USUAL_KEYS,
  ready: (page) => page.waitForSelector('#main', { state: 'visible', timeout: 90000 }),
  async open(page, jar, { size }) {
    const gamesBefore = await listFreej2meGames(page);
    await page.setInputFiles('#game-file-input', jar);
    await page.waitForFunction(
      () =>
        ['#continue-without-jad', '#add-save-button'].some((selector) => {
          const button = document.querySelector(selector);
          if (!(button instanceof HTMLElement)) throw new Error(`there is no ${selector}`);
          return button.offsetParent;
        }),
      null,
      { timeout: 60000 },
    );
    if (await page.isVisible('#continue-without-jad')) {
      await page.click('#continue-without-jad');
      await page.waitForSelector('#add-save-button', { state: 'visible' });
    }
    await page.waitForTimeout(500);
    await page.evaluate((wanted) => {
      const sizes = document.getElementById('screenSize');
      if (!(sizes instanceof HTMLSelectElement)) throw new Error('there is no #screenSize');
      if (![...sizes.options].some(({ value }) => value === wanted)) return;
      sizes.value = wanted;
      sizes.dispatchEvent(new Event('change'));
    }, size);
    await page.evaluate(clickEvenIfHidden, '#add-save-button');
    let address: string | undefined;
    for (let attempt = 0; attempt < 100 && !address; attempt++) {
      await page.waitForTimeout(200);
      address = (await listFreej2meGames(page)).find((game) => !gamesBefore.includes(game));
    }
    const startedAt = Date.now();
    await page.goto(must(address, 'the address of the game'));
    return startedAt;
  },
};

const freej2mePlus: Emulator = {
  url: 'https://tasemulators.github.io/freej2me-plus/_html/webplayer.html',
  canvas: 'canvas',
  gameArea: [0, 0, 240, 320],
  savesCanvasInsteadOfPage: true,
  logWhenStarted: /Create Canvas|Loading MIDlet/,
  keys: { ...USUAL_KEYS, five: 'Numpad5' },
  focus: async (page) => page.mouse?.click(260, 500),
  async open(page, jar, { size }) {
    await page.waitForTimeout(800);
    await page.setInputFiles('#jarFileInput', jar);
    await page.waitForTimeout(1200);
    await page.evaluate(clickEvenIfHidden, '#skipDescFile');
    await page.waitForTimeout(1200);
    const sizes = await page.$$eval('#screenResSelector option', (options) =>
      options.map((option) => (option instanceof HTMLOptionElement ? option.text : '')),
    );
    if (sizes.includes(size)) await page.selectOption('#screenResSelector', size);
    const startedAt = Date.now();
    await page.evaluate(clickEvenIfHidden, '#startFreeJ2ME');
    return startedAt;
  },
};

const closeWieDialogs = (page: Tab): Promise<void> =>
  page.evaluate(() => {
    for (const dialog of document.querySelectorAll('dialog[open]'))
      [...dialog.querySelectorAll('button')]
        .find((button) => /^(close|닫기)$/i.test(button.textContent.trim()))
        ?.click();
  });

const wie: Emulator = {
  url: 'https://wie.dlunch.net/',
  canvas: 'canvas',
  keys: { ...ARROWS, fire: 'Enter', leftSoft: 'ShiftLeft', rightSoft: 'ShiftRight', five: 'w' },
  async ready(page) {
    await page.waitForSelector('dialog[open]', { timeout: 60000 });
    await page.waitForTimeout(300);
  },
  async open(page, jar) {
    await page.waitForTimeout(1500);
    await closeWieDialogs(page);
    await page.setInputFiles('#archive-input', jar);
    for (let attempt = 0; attempt < 120 && !(await page.$('button.app-launch')); attempt++) {
      await page.waitForTimeout(250);
      await closeWieDialogs(page);
    }
    await page.waitForTimeout(500);
    await closeWieDialogs(page);
    const startedAt = Date.now();
    await page.evaluate(clickEvenIfHidden, 'button.app-launch');
    await page.waitForTimeout(700);
    await closeWieDialogs(page);
    return startedAt;
  },
};

export const emulators: Record<string, Emulator> = {
  jasm,
  package: jasmPackage,
  j2meweb: j2meWeb,
  freej2me,
  plus: freej2mePlus,
  wie,
};
