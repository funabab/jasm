import type { Page } from 'playwright-core';
import { JAR, open, play, reaches } from '../shopper.ts';
import type { Part } from '../shopper.ts';

const SLOW_DRAWING = `{
  const { texSubImage2D } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.texSubImage2D = function (...picture) {
    const until = performance.now() + 1000;
    while (performance.now() < until);
    return texSubImage2D.apply(this, picture);
  };
}
`;

const coverText = (page: Page) => page.innerText('#first .jasm-cover');
const lastError = (page: Page) => page.evaluate(() => told.findLast(([name]) => name === 'error')?.[1]);

export const failures: Part = {
  name: 'failures',
  async run({ site, visit, check, shoot }) {
    const { page, context } = await visit();
    const fail = async (jar: string) => {
      await page.evaluate(() => globalThis.firstPlayer?.close());
      await open(page, { jar, autoplay: true });
      await reaches(page, 'failed');
      return { code: await lastError(page), text: await coverText(page) };
    };
    const missing = await fail('/missing.jar');
    check('a missing file is told', missing.code === 'jar-missing' && missing.text.includes('was not found'), missing);
    await shoot(page, 'missing');
    const blocked = await fail(`${site.otherAddress}/closed${JAR}`);
    check(
      'a refusing server is told',
      blocked.code === 'jar-blocked' && blocked.text.includes('cannot be loaded'),
      blocked,
    );
    check(
      'the owner reads the header it takes',
      blocked.text.includes(`Access-Control-Allow-Origin: ${site.address}`),
      blocked,
    );
    await shoot(page, 'blocked');
    const picture = await fail('/photo.jar');
    check('a picture is no game', picture.code === 'jar-damaged' && /not a phone game/.test(picture.text), picture);
    check('and is not tried again', await page.isHidden('#first .jasm-cover button'));

    await context.setOffline(true);
    const offline = await fail(JAR);
    check('being offline is told', offline.code === 'offline' && offline.text.includes('No connection'), offline);
    await context.setOffline(false);
    await page.click('#first .jasm-cover button');
    check('Try again plays once there is a connection', await reaches(page, 'running'));

    const rejection = await page.evaluate(async () => {
      return firstPlayer.open('/missing.jar').then(
        () => 'nothing',
        (e: unknown) => (e instanceof JASM.JasmError ? e.code : String(e)),
      );
    });
    check('open() rejects with the reason when it plays at once', rejection === 'jar-missing', rejection);
    const without = await page.evaluate(() => {
      const codes: string[] = [];
      for (const target of ['#nowhere', '#first']) {
        try {
          const empty = JASM.createPlayer(target);
          void empty.play().catch((e: unknown) => codes.push(e instanceof JASM.JasmError ? e.code : 'other'));
        } catch (e) {
          codes.push(e instanceof JASM.JasmError ? e.code : 'other');
        }
      }
      return new Promise<string>((resolve) => {
        setTimeout(() => resolve(codes.toSorted().join()), 50);
      });
    });
    check('wrong use is told to the developer', without === 'wrong-use,wrong-use', without);
  },
};

export const missingFiles: Part = {
  name: 'missing files',
  async run({ visit, check }) {
    for (const file of [
      'jasm.wasm',
      'player-worker.js',
      'screen-size-worker.js',
      'snapshot-worker.js',
      'letter-worker.js',
      'audio-worklet.js',
    ]) {
      const { page, context } = await visit();
      await context.route(`**/files/${file}`, (route) => route.fulfill({ status: 404, body: 'Not found' }));
      await open(page, { jar: JAR, autoplay: true });
      const isNeeded = file === 'jasm.wasm' || file === 'player-worker.js';
      const isAsExpected = await reaches(page, isNeeded ? 'failed' : 'running');
      const code = await lastError(page);
      check(
        `without ${file} ${isNeeded ? 'it says what is missing' : 'the game still runs'}`,
        isAsExpected && (!isNeeded || code === 'files-missing'),
        code,
      );
      if (file === 'jasm.wasm')
        check('and how to mend it', (await coverText(page)).includes('setFilesFolder'), await coverText(page));
      await context.close();
    }
  },
};

export const crashes: Part = {
  name: 'crashes',
  async run({ visit, check, shoot }) {
    const { page } = await visit();
    await play(page);
    await Promise.all(
      page.workers().map((worker) =>
        worker.evaluate(() => {
          setTimeout(() => {
            throw new Error('made to fail');
          });
        }),
      ),
    );
    check('a crash is told', await reaches(page, 'failed'));
    check('as what it is', (await lastError(page)) === 'emulator-crash', await lastError(page));
    await page.waitForTimeout(300);
    await shoot(page, 'crashed');
    await page.click('#first .jasm-cover button');
    check('Start again does', await reaches(page, 'running'));
  },
};

export const damagedWhereDrawingIsSlow: Part = {
  name: 'damaged file with slow drawing',
  async run({ visit, check }) {
    const { page, context } = await visit();
    await context.route('**/damaged.jar', (route) => route.fulfill({ body: 'PK\u0003\u0004 META-INF/MANIFEST.MF' }));
    await context.route('**/files/player-worker.js', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: SLOW_DRAWING + (await response.text()) });
    });
    await open(page, { jar: '/damaged.jar', autoplay: true });
    check('a damaged file is told', await reaches(page, 'failed'), await lastError(page));
    const states = await page.evaluate(() => told.filter(([name]) => name === 'state').map(([, state]) => state));
    check('and never counts as a running game', !states.includes('running'), states);
  },
};
