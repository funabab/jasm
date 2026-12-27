// How to give each web emulator a JAR and its keys, the way a visitor would: with its own file
// button. `open` answers with the time at which the game was started: when the file was handed
// over, or, where starting is a separate step, when that step was taken.
import { must } from '../lib/args.ts';
import type { Part, Tab, Taste } from './tab.ts';

/** The keys of the phone that the tools here press. */
export type Press = 'fire' | 'left' | 'right' | 'up' | 'down' | 'west' | 'east' | 'five';
/** What a game is opened with: its screen as `240x320`, and whether what it prints goes to the console. */
export interface Wish extends Taste {
  size: string;
  log?: boolean;
}
export interface Emulator {
  name: string;
  page: string;
  /** The game's canvas; `part` is where a game of 240 x 320 lies in it, if that is not the whole. */
  view: string;
  part?: Part;
  /** The canvas itself is kept, not a picture of the page. */
  whole?: boolean;
  /** What is pressed on a keyboard for each key. */
  keys: Record<Press, string>;
  /** The first line of its log that says the game runs, where its canvas cannot be read. */
  up?: RegExp;
  ready?(p: Tab): Promise<unknown>;
  focus?(p: Tab): Promise<unknown>;
  open(p: Tab, jar: string, o: Wish): Promise<number>;
}
const wait = (p: Tab, ms: number) => p.waitForTimeout(ms);
/** In the page: presses what `q` stands for, in sight or not. */
const press = (q: string) => {
  const e = document.querySelector(q);
  if (!(e instanceof HTMLElement)) throw new Error(`there is no ${q}`);
  e.click();
};
const file = (jar: string) => must(jar.split('/').pop(), 'the name of the JAR');
export const emulators: Record<string, Emulator> = {
  jasm: {
    name: 'Jasm',
    page: (process.env.JASM ?? 'http://localhost:8123') + '/play/' + (process.env.LIVE ? '' : '?live=0'),
    view: '#holder > canvas', // LIVE=1: with previews, as a visitor has it; JASM: another copy of the site
    keys: {
      fire: 'Enter',
      left: 'q',
      right: 'w',
      up: 'ArrowUp',
      down: 'ArrowDown',
      west: 'ArrowLeft',
      east: 'ArrowRight',
      five: '5',
    },
    ready: (p) => p.waitForSelector('html.ready #go'),
    async open(p, jar, o) {
      // The setting `Let it use the whole processor`: the others have no limit either.
      if (o.swift || o.look) {
        await p.evaluate(
          async (o) => {
            const store = await import('/raw/src/emulator/storage/database.ts');
            const had = await store.raw('kv', 'settings');
            await store.put('kv', 'settings', {
              ...(typeof had === 'object' && had),
              ...(o.swift && { swift: true }),
              ...(o.look && { look: o.look }),
            });
          },
          { swift: o.swift, look: o.look },
        );
        await p.reload();
        await this.ready?.(p);
      }
      if (o.log)
        await p.evaluate(async () => {
          // The player is one file by now, so its worker is asked past it. After the page was loaded anew, or it would be forgotten.
          const W = Worker;
          globalThis.Worker = class extends W {
            constructor(...a: ConstructorParameters<typeof Worker>) {
              super(...a);
              if (!/\/player-worker/.test(String(a[0]))) return;
              this.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
                if (typeof data !== 'object' || !data || !('id' in data) || data.id !== 'log') return;
                if ('value' in data && data.value) console.log(data.value);
              });
              setInterval(() => this.postMessage({ t: 'log', id: 'log' }), 500);
            }
          };
        });
      await p.setInputFiles('#files', jar);
      // It asks whether to open the file, and for which screen; what it found itself is taken.
      await p.waitForSelector('#ask[open]');
      await p.click('#ask button:last-of-type');
      await p.waitForSelector('#ask .fit-size');
      await p.click('#ask .key.lit');
      await p.waitForFunction(() => {
        const at: unknown = JSON.parse(sessionStorage.getItem('jasm.at') ?? '{}');
        return typeof at === 'object' && at && 'id' in at && /^mine/.test(String(at.id));
      });
      const t0 = Date.now();
      await p.click('#go');
      return t0;
    },
  },
  j2meweb: {
    // `python3 server.py 8131` in a clone of https://github.com/MyHoldFast/j2me-web
    name: 'j2me-web (Mozilla pluotsorbet)',
    page: 'http://localhost:8131/',
    view: '#canvas',
    keys: {
      fire: 'Enter',
      left: 'q',
      right: 'e',
      up: 'ArrowUp',
      down: 'ArrowDown',
      west: 'ArrowLeft',
      east: 'ArrowRight',
      five: '5',
    },
    async open(p, jar, o) {
      await p.setInputFiles('#upload', jar);
      // Its list may hold games from an earlier run.
      const mine = `a.app.local[href*="${encodeURIComponent(file(jar))}"]:not(.pending)`;
      await p.waitForSelector(mine);
      const h = await p.getAttribute(mine, 'href');
      const t0 = Date.now();
      await p.goto(`http://localhost:8131/${h}&screen=${o.size}&scale=1${o.log ? '&debug=1' : ''}`);
      return t0;
    },
  },
  freej2me: {
    name: 'freej2me-web',
    page: 'https://zb3.me/freej2me-web/web/',
    view: '#display',
    keys: {
      fire: 'Enter',
      left: 'q',
      right: 'w',
      up: 'ArrowUp',
      down: 'ArrowDown',
      west: 'ArrowLeft',
      east: 'ArrowRight',
      five: '5',
    },
    ready: (p) => p.waitForSelector('#main', { state: 'visible', timeout: 90000 }),
    async open(p, jar, o) {
      const games = () =>
        p.$$eval('a', (a) =>
          a.flatMap((x) => (x instanceof HTMLAnchorElement && /run\?app/.test(x.href) ? x.href : [])),
        );
      const had = await games();
      await p.setInputFiles('#game-file-input', jar);
      await p.waitForFunction(
        () =>
          ['#continue-without-jad', '#add-save-button'].some((q) => {
            const e = document.querySelector(q);
            if (!(e instanceof HTMLElement)) throw new Error(`there is no ${q}`);
            return e.offsetParent;
          }),
        null,
        { timeout: 60000 },
      );
      if (await p.isVisible('#continue-without-jad')) {
        await p.click('#continue-without-jad');
        await p.waitForSelector('#add-save-button', { state: 'visible' });
      }
      await wait(p, 500);
      await p.evaluate((size) => {
        const e = document.getElementById('screenSize');
        if (!(e instanceof HTMLSelectElement)) throw new Error('there is no #screenSize');
        if ([...e.options].some((x) => x.value === size)) {
          e.value = size;
          e.dispatchEvent(new Event('change'));
        }
      }, o.size);
      await p.evaluate(press, '#add-save-button');
      let h: string | undefined;
      for (let i = 0; i < 100 && !h; i++) {
        await wait(p, 200);
        h = (await games()).find((x) => !had.includes(x));
      }
      const t0 = Date.now();
      await p.goto(must(h, 'the address of the game'));
      return t0;
    },
  },
  plus: {
    name: 'FreeJ2ME-Plus (web player)',
    page: 'https://tasemulators.github.io/freej2me-plus/_html/webplayer.html',
    view: 'canvas',
    whole: true, // its page enlarges the canvas twice, so part of a game can lie out of sight: the canvas itself is kept
    focus: (p) => must(p.mouse, 'a mouse, which a phone has not').click(260, 500), // it hears no key before a click
    up: /Create Canvas|Loading MIDlet/, // the first line of its log that says so
    part: [0, 0, 240, 320], // where a 240 x 320 game lies in its canvas
    keys: {
      fire: 'Enter',
      left: 'q',
      right: 'w',
      up: 'ArrowUp',
      down: 'ArrowDown',
      west: 'ArrowLeft',
      east: 'ArrowRight',
      five: 'Numpad5',
    },
    async open(p, jar, o) {
      await wait(p, 800);
      await p.setInputFiles('#jarFileInput', jar);
      await wait(p, 1200);
      await p.evaluate(press, '#skipDescFile');
      await wait(p, 1200);
      if (
        (
          await p.$$eval('#screenResSelector option', (x) =>
            x.map((y) => (y instanceof HTMLOptionElement ? y.text : '')),
          )
        ).includes(o.size)
      )
        await p.selectOption('#screenResSelector', o.size);
      const t0 = Date.now();
      await p.evaluate(press, '#startFreeJ2ME');
      return t0;
    },
  },
  wie: {
    name: 'wie',
    page: 'https://wie.dlunch.net/',
    view: 'canvas',
    keys: {
      fire: 'Enter',
      left: 'ShiftLeft',
      right: 'ShiftRight',
      up: 'ArrowUp',
      down: 'ArrowDown',
      west: 'ArrowLeft',
      east: 'ArrowRight',
      five: 'w',
    },
    ready: (p) => p.waitForSelector('dialog[open]', { timeout: 60000 }).then(() => wait(p, 300)),
    async open(p, jar) {
      const close = () =>
        p.evaluate(() => {
          for (const d of document.querySelectorAll('dialog[open]'))
            [...d.querySelectorAll('button')].find((b) => /^(close|닫기)$/i.test(b.textContent.trim()))?.click();
        });
      await wait(p, 1500);
      await close();
      await p.setInputFiles('#archive-input', jar);
      for (let i = 0; i < 120 && !(await p.$('button.app-launch')); i++) {
        await wait(p, 250);
        await close();
      }
      await wait(p, 500);
      await close();
      const t0 = Date.now();
      await p.evaluate(press, 'button.app-launch');
      await wait(p, 700);
      await close();
      return t0;
    },
  },
  js2me: {
    // a clone of https://github.com/szatkus/js2me on port 8132; j2me.online runs the same, when its server is well
    name: 'js2me (j2me.online)',
    page: 'http://localhost:8132/index.html',
    view: '#screen',
    keys: {
      fire: ' ',
      left: 'z',
      right: 'x',
      up: 'ArrowUp',
      down: 'ArrowDown',
      west: 'ArrowLeft',
      east: 'ArrowRight',
      five: '5',
    },
    async open(p, jar) {
      const pick = must(p.waitForEvent?.('filechooser'), 'a file dialog, which a phone does not hand over');
      await p.click('#file-selector');
      const f = await pick;
      const t0 = Date.now();
      await f.setFiles(jar);
      return t0;
    },
  },
};
