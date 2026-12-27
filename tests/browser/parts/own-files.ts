import type { CDPSession } from 'playwright-core';
import { WIDE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { PATIENCE_MS } from '../options.ts';
import { part } from '../runner.ts';
import { PHONE_SCREENS_JAR, README, RED_ROUTE_JAR } from '../test-files.ts';
import { eventually } from '../visitor.ts';
import type { Visitor } from '../visitor.ts';

declare global {
  var openWithInstalledApp: (launch: { files: { getFile(): Promise<File> }[] }) => void;
  var pictureWentAt: number;
}

const JAR_TYPE = 'application/java-archive';
const TIME_FOR_THE_PICTURE_TO_GO_MS = 700;

const countOwnFiles = (visitor: Visitor) =>
  visitor.evaluate(async () => {
    const { keys } = await import('/raw/src/emulator/storage/database.ts');
    return (await keys('jars')).filter((key) => key.startsWith('mine/')).length;
  });

const sizeOfAddedFile = (visitor: Visitor) =>
  visitor.evaluate(async () => {
    const { isRecord } = await import('/raw/src/shared/guards.ts');
    const { getByPrefix } = await import('/raw/src/emulator/storage/database.ts');
    return (await getByPrefix('games', 'file/', isRecord)).map(([, game]) => game.screen).join();
  });

async function openFolders(visitor: Visitor): Promise<void> {
  if (!(await visitor.isVisible('#drawer'))) await visitor.click('.add');
  await visitor.waitForSelector('#drawer .rows');
}

const createFolderToChoose = (visitor: Visitor, name: string) =>
  visitor.evaluate(async (name) => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    const file = await (await folder.getFileHandle('Red Route.jar', { create: true })).createWritable();
    await file.write(await (await fetch('/raw/demo/red-route.jar')).arrayBuffer());
    await file.close();
    window.showDirectoryPicker = async () => folder;
  }, name);

class DraggedFile {
  readonly #devTools: CDPSession;
  readonly #visitor: Visitor;
  readonly #file: string;

  constructor(devTools: CDPSession, visitor: Visitor, file: string) {
    this.#devTools = devTools;
    this.#visitor = visitor;
    this.#file = file;
  }

  enter = () => this.#send('dragEnter');
  moveTo = (x: number, y: number) => this.#send('dragOver', x, y);
  drop = () => this.#send('drop');
  takeAway = () => this.#send('dragCancel');

  async holdUntil(isSo: () => Promise<boolean>): Promise<boolean> {
    const end = Date.now() + PATIENCE_MS;
    for (let step = 1; Date.now() < end; step++) {
      if (await isSo()) return true;
      const chromeMayHaveLostIt = step % 20 === 0;
      if (chromeMayHaveLostIt) await this.enter();
      await this.moveTo(900 + (step % 9), 500);
      await this.#visitor.waitForTimeout(100);
    }
    return false;
  }

  #send(type: 'dragEnter' | 'dragOver' | 'drop' | 'dragCancel', x = 900, y = 500): Promise<unknown> {
    const data = { items: [], files: [this.#file], dragOperationsMask: 1 };
    return this.#devTools.send('Input.dispatchDragEvent', { type, x, y, data });
  }
}

export const ownFileParts = [
  part('files', WIDE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await visitor.addInitScript(() => {
      const setConsumer = (consumer: typeof openWithInstalledApp) => {
        globalThis.openWithInstalledApp = consumer;
      };
      Object.defineProperty(window, 'launchQueue', { value: { setConsumer } });
    });
    await visitor.openLibrary();
    await visitor.addFile({ name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') });
    check('a file that is no .jar is refused', /Only \.jar/.test(await visitor.confirm()));
    await visitor.addFile({ name: 'Fake.jar', mimeType: JAR_TYPE, buffer: Buffer.from('no') });
    check('so is one that only has the name', /can’t be opened/.test(await visitor.confirm()));
    const zipWithoutGame = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(3000, 9)]);
    await visitor.addFile({ name: 'Hollow.jar', mimeType: JAR_TYPE, buffer: zipWithoutGame });
    await visitor.confirm();
    check('and one without a game in it', /can’t be opened/.test(await visitor.confirm()));

    const dialogCloses = () => visitor.until(() => !el('#ask', HTMLDialogElement).open);
    await visitor.addFile(PHONE_SCREENS_JAR);
    await visitor.waitForSelector('#ask[open]');
    await visitor.saveShot('warning');
    await visitor.keyboard.press('Escape');
    check(
      'a file is asked about first, and Escape keeps it out',
      (await dialogCloses()) && (await countOwnFiles(visitor)) === 0,
    );
    await visitor.addFile(PHONE_SCREENS_JAR);
    await visitor.confirm();
    await visitor.waitForSelector('#ask .fit-size', { timeout: PATIENCE_MS + 5000 });
    await visitor.saveShot('size');
    await visitor.keyboard.press('Escape');
    check(
      'then the size of its screen is asked, and Escape there keeps it out too',
      (await dialogCloses()) && (await countOwnFiles(visitor)) === 0,
    );
    await visitor.addFile(PHONE_SCREENS_JAR);
    await visitor.confirm();
    await visitor.waitForSelector('#ask .fit-size', { timeout: PATIENCE_MS + 5000 });
    await visitor.selectOption('#ask select', 'other');
    await visitor.fill('#ask .sides input >> nth=0', '200');
    await visitor.fill('#ask .sides input >> nth=1', '260');
    await visitor.keyboard.press('Tab');
    await visitor.selectOption('#ask select', '176x208');
    await visitor.confirmScreenSize();
    check('a file that was added is on the shelf', await visitor.ownFileIsChosen());
    check('it runs at the size that was chosen', (await sizeOfAddedFile(visitor)) === '176x208');

    await visitor.evaluate(() => {
      const picture = el('#wait');
      const observer = new MutationObserver(() => {
        if (!picture.classList.contains('gone')) return;
        globalThis.pictureWentAt = performance.now();
        observer.disconnect();
      });
      observer.observe(picture, { attributes: true });
    });
    await visitor.click('#go');
    check('it plays', await visitor.gameStarts());
    const hiddenMs = await visitor.evaluate(() => Math.round(pictureWentAt - (gameWorkers.at(-1)?.openedAt ?? 0)));
    check(`its picture does not hide it once it runs (${hiddenMs} ms)`, hiddenMs < TIME_FOR_THE_PICTURE_TO_GO_MS);
    check(
      "the phone's own screens cover the game's picture",
      await visitor.until(() => {
        const screen = document.querySelector('#holder > .ps:not([hidden])')?.getBoundingClientRect();
        const glass = el('.glass').getBoundingClientRect();
        return screen && Math.abs(screen.width - glass.width) < 2 && Math.abs(screen.height - glass.height) < 2;
      }),
    );
    await visitor.saveShot('form');
    await visitor.click('.ps-row >> nth=1');
    await visitor.waitForSelector('.ps[data-kind=form]');
    await visitor.click('.sill [data-key=softl]');
    check('a soft key opens their menu', await visitor.until(() => document.querySelector('.ps-menu')?.textContent));
    await visitor.saveShot('menu');
    await visitor.leaveGame();

    await visitor.evaluate(() => {
      const getFile = () => Promise.reject(new DOMException('it is gone', 'NotFoundError'));
      openWithInstalledApp({ files: [{ getFile }] });
    });
    check(
      'a file that is gone before the installed app can read it is told of',
      await visitor.until(() => /could not be read/.test(document.querySelector('#ask[open]')?.textContent ?? '')),
    );
    await visitor.keyboard.press('Escape');
    await dialogCloses();
    await visitor.evaluate(async () => {
      const bytes = await (await fetch('/raw/demo/red-route.jar')).arrayBuffer();
      const file = new File([bytes], 'Red Route.jar');
      openWithInstalledApp({ files: [{ getFile: async () => file }] });
    });
    await visitor.confirm();
    check('a game says which screen it was made for', /240 × 320/.test(await visitor.confirmScreenSize()));
    check(
      'a file opened with the installed app plays',
      (await visitor.gameStarts()) && /Red Route/.test(await visitor.textOf('#game-title')),
    );
    await visitor.reload();
    check('and plays again after a reload', await visitor.gameStarts());

    await visitor.openLibrary();
    await createFolderToChoose(visitor, 'Old phone');
    const folder = visitor.locator('#drawer .rows li', { hasText: 'Old phone' });
    await openFolders(visitor);
    await visitor.click('#drawer >> text=Choose a folder');
    await visitor.confirm();
    await visitor.until(() => !el('#drawer', HTMLDialogElement).open);
    await openFolders(visitor);
    check(
      'a folder is among the places games come from',
      await eventually(async () => /1 game/.test((await folder.textContent()) ?? '')),
    );
    await folder.locator('text=Remove').click();
    const question = await visitor.confirm();
    await openFolders(visitor);
    check(
      'it can be removed, once that is confirmed',
      /Remove .Old phone/.test(question) && (await eventually(async () => (await folder.count()) === 0)),
    );
  }),

  part('dropped', WIDE, async (visitor, check, context) => {
    const devTools = await context.newCDPSession(visitor);
    const jar = new DraggedFile(devTools, visitor, RED_ROUTE_JAR);
    const text = new DraggedFile(devTools, visitor, README);
    const pageAsksForDrop = () => visitor.evaluate(() => el('.hero').classList.contains('holding'));

    await visitor.visit('');
    await jar.enter();
    for (const [x, y] of [
      [700, 300],
      [160, 300],
      [900, 300],
    ] as const)
      await jar.moveTo(x, y);
    check('a file held over the page changes the first screen', await jar.holdUntil(pageAsksForDrop));
    check(
      'which says what to do',
      await jar.holdUntil(async () => (await visitor.isVisible('.held-big')) && !(await visitor.isVisible('#title'))),
    );
    await visitor.saveShot('held');
    await jar.takeAway();
    check(
      'taken away, all is as before',
      await eventually(
        async () =>
          !(await pageAsksForDrop()) && (await visitor.isVisible('#title')) && !(await visitor.isVisible('.held-big')),
      ),
    );

    await visitor.evaluate(() => scrollTo({ top: 1800, behavior: 'instant' }));
    await jar.enter();
    check(
      'from further down, the first screen comes to the file',
      await jar.holdUntil(async () => (await pageAsksForDrop()) && (await visitor.evaluate(() => scrollY === 0))),
    );
    await jar.takeAway();
    check('and the page goes back to where it was', await visitor.until(() => scrollY === 1800));
    await visitor.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

    await text.enter();
    await text.moveTo(900, 500);
    await text.drop();
    check(
      'a file that is no .jar is refused',
      (await visitor.until(() => /not a \.jar/.test(el('.sign').textContent))) &&
        visitor.path() === '/' &&
        !(await pageAsksForDrop()),
    );
    await jar.enter();
    await jar.moveTo(900, 500);
    await jar.drop();
    check('a .jar is asked about first', /^Open “.+\.jar”\?$/.test(await visitor.confirm()));
    await visitor.confirmScreenSize();
    check(
      'then it plays, and nothing of it was sent anywhere',
      (await visitor.gameStarts()) &&
        /Red Route/.test(await visitor.textOf('#game-title')) &&
        visitor.path().includes('game=mine') &&
        !visitor.archive.requestedFiles.length,
    );
    await visitor.leaveGame();
    check(
      'behind it is the library, at this file',
      await visitor.until(() => el('#go').checkVisibility() && el('#name').textContent.trim() === 'Red Route'),
    );

    await visitor.visit('');
    let timesAskedForFile = 0;
    visitor.on('filechooser', () => timesAskedForFile++);
    for (const [x, y] of [
      [900, 500],
      [300, 300],
      [1000, 120],
      [700, 460],
      [100, 700],
    ] as const)
      await visitor.mouse.click(x, y);
    await visitor.click('.sign');
    check(
      'a click on the sign asks for a file, one beside it does not',
      (await eventually(async () => timesAskedForFile > 0)) && timesAskedForFile === 1 && visitor.path() === '/',
    );
    await visitor.setInputFiles('#jar', [RED_ROUTE_JAR, PHONE_SCREENS_JAR]);
    await visitor.waitForURL(/play/);
    await visitor.waitForSelector('html.ready #go');
    check('of two files only the new one is asked about', /screens\.jar/.test(await visitor.confirm()));
    await visitor.confirmScreenSize();
    check(
      'both are on the shelf, and none starts',
      (await visitor.until(() => /Added files/.test(el('.top nav').textContent))) &&
        !(await visitor.isVisible('#play.shown')),
    );
  }),
];
