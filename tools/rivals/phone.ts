import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isRecord, isString, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { must } from '../lib/args.ts';
import { DevTools } from '../lib/devtools.ts';
import type { Cost, LaunchedTab, Tab } from './tab.ts';

interface ListedPage {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}
interface ChromeProcess {
  pid: string;
  cpuSeconds: number;
  isTab: boolean;
}
interface ExceptionDetails {
  text: string;
  exception?: { description?: string };
}
type Adb = (...words: string[]) => string;
type KeyDescription = [key: string, code: string, keyCode: number, text?: string];

const DEVTOOLS_PORT = 9333;
const SERVED_PORTS = [8123, 8131, 8132];
const START_PAGE = 'http://localhost:8123/404#rivals';
const KEEP_AWAKE_EVERY_MS = 15_000;
const WAKE_UP_KEY = '224';
const HIGHEST_START_TEMPERATURE = Number(process.env.COOL ?? 0);
const CLOCK_TICKS_PER_SECOND = 100;
const SPECIAL_KEYS: Record<string, KeyDescription> = {
  Enter: ['Enter', 'Enter', 13, '\r'],
  Numpad5: ['5', 'Numpad5', 101, '5'],
  ShiftLeft: ['Shift', 'ShiftLeft', 16],
  ShiftRight: ['Shift', 'ShiftRight', 16],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
};

const isListedPage = recordOf<ListedPage>({ type: isString, url: isString, webSocketDebuggerUrl: isString }, {});
const isExceptionDetails = recordOf<ExceptionDetails>(
  { text: isString },
  { exception: recordOf<{ description?: string }>({}, { description: isString }) },
);
const errorFrom = (details: unknown): Error =>
  new Error(isExceptionDetails(details) ? (details.exception?.description ?? details.text) : 'the page failed');

function describeKey(key: string): KeyDescription {
  const special = SPECIAL_KEYS[key];
  if (special) return special;
  const upper = key.toUpperCase();
  return [key, `${/\d/.test(key) ? 'Digit' : 'Key'}${upper}`, upper.charCodeAt(0), key];
}

async function waitUntilCool(adb: Adb): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const report = adb('shell', 'dumpsys', 'thermalservice');
    const status = Number(/Thermal Status: (\d)/.exec(report)?.[1]);
    const skin = Number(/mValue=([\d.]+), mType=3/.exec(report)?.[1]);
    if (status < 2 && skin < HIGHEST_START_TEMPERATURE) {
      console.log(`starts at ${skin} degrees, status ${status}`);
      return;
    }
    if (attempt % 6 === 0) console.log(`cooling: status ${status}, ${skin} degrees`);
    await sleep(10_000);
  }
}

async function connectToStartPage(): Promise<DevTools> {
  const answer: unknown = await (await fetch(`http://localhost:${DEVTOOLS_PORT}/json/list`)).json();
  const pages: unknown[] = listOf(isRecord)(answer) ? answer : [];
  const page = pages.filter(isListedPage).find(({ type, url }) => type === 'page' && url === START_PAGE);
  if (!page) throw new Error(`open ${START_PAGE} on the phone first`);
  return DevTools.connect(page.webSocketDebuggerUrl.replace(/\/\/[^/]*/, `//localhost:${DEVTOOLS_PORT}`));
}

class PhoneTab implements Tab {
  readonly keyboard = {
    down: (key: string): Promise<unknown> => this.#dispatchKey('keyDown', key),
    up: (key: string): Promise<unknown> => this.#dispatchKey('keyUp', key),
  };
  readonly #devTools: DevTools;
  readonly #consoleListeners: ((message: { text(): string }) => void)[] = [];
  readonly #errorListeners: ((error: Error) => void)[] = [];
  readonly #storedItemsBefore = new Map<string, number>();
  #hasLoaded = () => {};

  constructor(devTools: DevTools) {
    this.#devTools = devTools;
    devTools.onEvent(({ method, params }) => this.#receive(method, isRecord(params) ? params : {}));
  }

  on(event: 'console', listen: (message: { text(): string }) => void): void;
  on(event: 'pageerror', listen: (error: Error) => void): void;
  on(
    ...[event, listen]: ['console', (message: { text(): string }) => void] | ['pageerror', (error: Error) => void]
  ): void {
    if (event === 'console') this.#consoleListeners.push(listen);
    else this.#errorListeners.push(listen);
  }

  waitForTimeout(ms: number): Promise<unknown> {
    return sleep(ms);
  }

  evaluate<R, A>(run: (argument: A) => R | Promise<R>, argument?: A): Promise<R> {
    return this.#evaluateSource<R>(callWith(run, argument));
  }

  addInitScript<A>(run: (argument: A) => void, argument?: A): Promise<unknown> {
    return this.#devTools.send('Page.addScriptToEvaluateOnNewDocument', { source: callWith(run, argument) });
  }

  reload(): Promise<void> {
    return this.#load('Page.reload', {});
  }

  async goto(url: string, { timeout }: { timeout?: number } = {}): Promise<void> {
    await this.#load('Page.navigate', { url }, timeout);
    const { origin } = new URL(url);
    if (this.#storedItemsBefore.has(origin)) return;
    const countStoredItems = async () => (await indexedDB.databases()).length + localStorage.length;
    this.#storedItemsBefore.set(origin, await this.evaluate(countStoredItems).catch(() => 1));
  }

  async waitForFunction<A>(
    run: (argument: A) => unknown,
    argument?: A,
    { timeout = 30_000 }: { timeout?: number } = {},
  ): Promise<void> {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(100))
      if (await this.evaluate(run, argument).catch(() => false)) return;
    throw new Error('waited in vain');
  }

  waitForSelector(selector: string, { state, timeout }: { state?: 'visible'; timeout?: number } = {}): Promise<void> {
    return this.waitForFunction(
      (wanted) => {
        const element = document.querySelector(wanted.selector);
        return !!element && (!wanted.isVisible || element.getClientRects().length > 0);
      },
      { selector, isVisible: state === 'visible' },
      { timeout },
    );
  }

  isVisible(selector: string): Promise<boolean> {
    return this.evaluate((wanted) => !!document.querySelector(wanted)?.getClientRects().length, selector);
  }

  $(selector: string): Promise<boolean> {
    return this.evaluate((wanted) => !!document.querySelector(wanted), selector);
  }

  $$eval<R>(selector: string, run: (elements: Element[]) => R): Promise<R> {
    return this.#evaluateSource(`(${String(run)})([...document.querySelectorAll(${JSON.stringify(selector)})])`);
  }

  getAttribute(selector: string, name: string): Promise<string | null> {
    return this.evaluate(
      (wanted) => {
        const element = document.querySelector(wanted.selector);
        if (!element) throw new Error(`there is no ${wanted.selector}`);
        return element.getAttribute(wanted.name);
      },
      { selector, name },
    );
  }

  click(selector: string): Promise<void> {
    return this.evaluate((wanted) => {
      const element = document.querySelector(wanted);
      if (!(element instanceof HTMLElement)) throw new Error(`there is no ${wanted}`);
      element.click();
    }, selector);
  }

  selectOption(selector: string, value: string): Promise<void> {
    return this.evaluate(
      (wanted) => {
        const element = document.querySelector(wanted.selector);
        if (!(element instanceof HTMLSelectElement)) throw new Error(`there is no ${wanted.selector}`);
        const option = [...element.options].find((o) => o.text === wanted.value || o.value === wanted.value);
        if (!option) throw new Error(`${wanted.selector} has no ${wanted.value}`);
        element.value = option.value;
        element.dispatchEvent(new Event('change', { bubbles: true }));
      },
      { selector, value },
    );
  }

  setInputFiles(selector: string, file: string): Promise<void> {
    return this.evaluate(
      (chosen) => {
        const input = document.querySelector(chosen.selector);
        if (!(input instanceof HTMLInputElement)) throw new Error(`there is no ${chosen.selector}`);
        const transfer = new DataTransfer();
        const content = Uint8Array.from(atob(chosen.content), (character) => character.charCodeAt(0));
        transfer.items.add(new File([content], chosen.name, { type: 'application/java-archive' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      },
      { selector, name: path.basename(file), content: fs.readFileSync(file, 'base64') },
    );
  }

  async screenshot({ path: file }: { path: string }): Promise<void> {
    const result = await this.#devTools.send('Page.captureScreenshot', { format: 'png' });
    const png = must(isRecord(result) && isString(result.data) ? result.data : null, 'a picture');
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
  }

  async removeWhatPagesStored(): Promise<void> {
    for (const [origin, storedBefore] of this.#storedItemsBefore)
      if (!storedBefore)
        await this.#devTools.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }).catch(() => undefined);
  }

  #receive(method: unknown, params: Record<string, unknown>): void {
    if (method === 'Page.loadEventFired') this.#hasLoaded();
    if (method === 'Runtime.consoleAPICalled') {
      const values: unknown = params.args;
      const words = (listOf(isRecord)(values) ? values : []).map((value) =>
        String(value.value ?? value.description ?? ''),
      );
      for (const listen of this.#consoleListeners) listen({ text: () => words.join(' ') });
    }
    if (method === 'Runtime.exceptionThrown')
      for (const listen of this.#errorListeners) listen(errorFrom(params.exceptionDetails));
    if (method === 'Page.javascriptDialogOpening')
      void this.#devTools.send('Page.handleJavaScriptDialog', { accept: true });
  }

  async #evaluateSource<R>(expression: string): Promise<R> {
    const answer = await this.#devTools.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (!isRecord(answer) || answer.exceptionDetails)
      throw errorFrom(isRecord(answer) ? answer.exceptionDetails : answer);
    const { value } = isRecord(answer.result) ? answer.result : {};
    return new Promise<R>((resolve) => {
      const typedByCaller: { resolve(result: unknown): void } = { resolve };
      typedByCaller.resolve(value);
    });
  }

  async #load(method: string, params: { url?: string }, timeout = 60_000): Promise<void> {
    const loaded = new Promise<void>((resolve) => {
      this.#hasLoaded = resolve;
    });
    const answer = await this.#devTools.send(method, params);
    if (isRecord(answer) && answer.errorText) throw new Error(String(answer.errorText));
    const outcome = await Promise.race([loaded.then(() => 'loaded'), sleep(timeout, 'late', { ref: false })]);
    if (outcome === 'late') throw new Error(`the page did not load: ${params.url ?? 'once more'}`);
  }

  #dispatchKey(type: 'keyDown' | 'keyUp', name: string): Promise<unknown> {
    const [key, code, windowsVirtualKeyCode, text] = describeKey(name);
    const typed = type === 'keyDown' && text ? { text } : {};
    return this.#devTools.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode, ...typed });
  }
}

const callWith = <A>(run: (argument: A) => unknown, argument?: A): string =>
  `(${String(run)})(${JSON.stringify(argument) ?? 'undefined'})`;

function readChromeProcesses(adb: Adb): ChromeProcess[] {
  const listing = adb(
    'shell',
    'for p in $(pgrep -f com.android.chrome); do echo "$(cat /proc/$p/stat) | $(tr "\\0" " " < /proc/$p/cmdline)"; done',
  );
  return listing
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [pid = ''] = line.split(' ');
      const commandAt = line.indexOf(' | ');
      const statistics = line.slice(line.lastIndexOf(')', commandAt) + 2).split(' ');
      const ticks = Number(statistics[11]) + Number(statistics[12]);
      return {
        pid,
        cpuSeconds: ticks / CLOCK_TICKS_PER_SECOND,
        isTab: line.slice(commandAt).includes('sandboxed'),
      };
    });
}

function createCostMeter(adb: Adb): () => Promise<Cost> {
  let secondsBefore = new Map<string, number>();
  const megabytesOf = ({ pid }: ChromeProcess) =>
    Number(/TOTAL PSS:\s+(\d+)/.exec(adb('shell', 'dumpsys', 'meminfo', pid))?.[1] ?? 0) / 1024;
  return () => {
    const processes = readChromeProcesses(adb);
    const spent = ({ pid, cpuSeconds }: ChromeProcess) => cpuSeconds - (secondsBefore.get(pid) ?? 0);
    const tabs = processes.filter(({ isTab }) => isTab).sort((a, b) => spent(b) - spent(a));
    const busiestTab = must(tabs[0], 'a tab of Chrome on the phone');
    const counted = [...processes.filter(({ isTab }) => !isTab), busiestTab];
    secondsBefore = new Map(processes.map(({ pid, cpuSeconds }) => [pid, cpuSeconds]));
    return Promise.resolve({
      cpuSeconds: counted.reduce((sum, { cpuSeconds }) => sum + cpuSeconds, 0),
      memory(types?: string[]) {
        const asked = types?.length === 1 ? [busiestTab] : counted;
        return Math.round(asked.reduce((sum, process) => sum + megabytesOf(process), 0));
      },
    });
  };
}

export async function launchOnPhone(serial: string, runBeforePage: () => void): Promise<LaunchedTab> {
  const adb: Adb = (...words) => spawnSync('adb', ['-s', serial, ...words], { encoding: 'utf8' }).stdout;
  adb('forward', `tcp:${DEVTOOLS_PORT}`, 'localabstract:chrome_devtools_remote');
  for (const port of SERVED_PORTS) adb('reverse', `tcp:${port}`, `tcp:${port}`);
  const keepAwake = setInterval(
    () => spawn('adb', ['-s', serial, 'shell', 'input', 'keyevent', WAKE_UP_KEY]),
    KEEP_AWAKE_EVERY_MS,
  );
  if (HIGHEST_START_TEMPERATURE) await waitUntilCool(adb);
  const devTools = await connectToStartPage();
  const page = new PhoneTab(devTools);
  for (const domain of ['Page', 'Runtime', 'Network']) await devTools.send(`${domain}.enable`);
  if (await page.evaluate(() => document.hidden)) throw new Error(`bring ${START_PAGE} to the front on the phone`);
  await page.addInitScript(runBeforePage);
  return {
    page,
    cost: createCostMeter(adb),
    async close() {
      clearInterval(keepAwake);
      await devTools.send('Page.navigate', { url: START_PAGE });
      await sleep(500);
      await page.removeWhatPagesStored();
      devTools.close();
    },
  };
}
