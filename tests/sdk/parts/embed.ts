import type { Frame, Page } from 'playwright-core';
import { must } from '../../../tools/lib/args.ts';
import { eventually } from '../../lib/eventually.ts';
import { JAR, PATIENCE_MS } from '../shopper.ts';
import type { Part, PartTools } from '../shopper.ts';

const RIGHTS = 'autoplay; fullscreen; gamepad; screen-wake-lock';

const frameOf = async (page: Page): Promise<Frame> => {
  const iframe = await page.waitForSelector('iframe');
  return must(await iframe.contentFrame(), 'the frame');
};

const isIn = (frame: Frame, state: string) =>
  frame.waitForSelector(`.jasm[data-state="${state}"]`).then(
    () => true,
    () => false,
  );

async function openFrame({ visit, site }: PartTools, address: string, attributes: Record<string, string> = {}) {
  const src = `${site.embedAddress}/embed/v1/${address}`;
  const { page, complaints } = await visit(`/frame?${new URLSearchParams({ ...attributes, src }).toString()}`);
  return { page, frame: await frameOf(page), complaints };
}

export const iframe: Part = {
  name: 'iframe',
  async run(tools) {
    const { check, shoot, site, visit } = tools;
    const { page, frame, complaints } = await openFrame(tools, `?jar=${JAR}&game-title=Red+Route`, {
      allow: RIGHTS,
    });
    await frame.click('.jasm-cover button');
    check('it plays a game of the website around it', await isIn(frame, 'running'));
    check('the console stays quiet', !complaints.length, [...complaints]);
    const kept = await frame.evaluate(async () => (await indexedDB.databases?.())?.length ?? 0);
    check('nothing is kept', kept === 0 && (await frame.isHidden('.jasm-button-keep')), kept);
    await shoot(page, 'iframe');

    const own = await openFrame(tools, '');
    await own.frame.setInputFiles('.jasm-cover input', 'web/demo/red-route.jar');
    check('without a game it plays a file of the visitor', await isIn(own.frame, 'running'));
    await own.frame.click('[title="Choose another game"]');
    check('and the cross goes back to choosing', await isIn(own.frame, 'empty'));
    await shoot(own.page, 'iframe-drop');

    const apart = await openFrame(tools, `?jar=${JAR}&autoplay`, { sandbox: 'allow-scripts' });
    check('it plays in a sandbox too', await isIn(apart.frame, 'running'), apart.complaints);

    const dark = await openFrame(tools, `?jar=${JAR}&theme=dark&accent=crimson&radius=20&autoplay&turn=left`);
    await isIn(dark.frame, 'running');
    const look = await dark.frame.evaluate(() => {
      const screen = getComputedStyle(document.querySelector('.jasm-screen') ?? document.body);
      return `${getComputedStyle(document.documentElement).color} ${screen.borderTopLeftRadius}`;
    });
    check('its address sets a few things of the look', /^rgb\(25\d, 25\d, 25\d\) 20px$/.test(look), look);
    await shoot(dark.page, 'iframe-dark');

    const { page: alone } = await visit('/');
    await alone.goto(`${site.embedAddress}/embed/v1/?jar=${JAR}`);
    const text = await alone.innerText('body');
    check('opened on its own it plays nothing', text === 'This player works only inside a website.', text);
  },
};

export const iframeRefusals: Part = {
  name: 'iframe refusals',
  async run(tools) {
    const { check, shoot, site } = tools;
    const other = new URL(JAR, site.otherAddress);
    const refusals = [
      ['a game of another website', `?jar=${encodeURIComponent(other.href)}`, 'plays only games of the website'],
      ['an address that only looks like a path', `?jar=//${other.host}${JAR}`, 'plays only games of the website'],
      ['an address that leads to another website', '?jar=/moved.jar', 'must not redirect'],
      ['a server that does not allow it', `?jar=/closed${JAR}`, `Access-Control-Allow-Origin: ${site.embedAddress}`],
      ['a file that is not there', '?jar=/missing.jar', 'answered 404'],
    ] as const;
    for (const [what, address, reason] of refusals) {
      const { page, frame } = await openFrame(tools, `${address}&autoplay`);
      const isRefused = await isIn(frame, 'failed');
      const text = await frame.innerText('.jasm-message').catch(() => 'nothing');
      check(`${what} is refused, and says why`, isRefused && text.includes(reason), text);
      if (what === 'a server that does not allow it') await shoot(page, 'iframe-refused');
      await page.close();
    }
    const { frame } = await openFrame(tools, `?jar=${JAR}&autoplay`, { referrerpolicy: 'no-referrer' });
    const outcome = await frame.waitForSelector('.jasm:is([data-state="running"], [data-state="failed"])');
    const text = await outcome.innerText();
    const isRunning = (await outcome.getAttribute('data-state')) === 'running';
    check('without a referrer it plays, or says what to change', isRunning || text.includes('referrerpolicy'), text);
  },
};

const followEvents = (page: Page) =>
  page.addInitScript(() => {
    for (const name of ['state', 'error', 'save', 'settings'])
      addEventListener(
        `jasm-${name}`,
        (e) => {
          const detail: unknown = e instanceof CustomEvent ? e.detail : null;
          const isError = detail instanceof Error;
          told.push([name, isError ? detail.message : String(detail)]);
        },
        true,
      );
  });

const isTold = (page: Page, name: string, detail: string) =>
  eventually(
    () =>
      page.evaluate(([name, detail]) => told.some((t) => t[0] === name && t[1].includes(detail)), [
        name,
        detail,
      ] as const),
    PATIENCE_MS,
  );

export const embedElement: Part = {
  name: 'embed element',
  async run({ visit, check, shoot, site }) {
    const { page, complaints } = await visit('/embed');
    await followEvents(page);
    const open = async (attributes: string) => {
      await page.goto(`${site.address}/embed?${attributes}`);
      return frameOf(page);
    };
    let frame = await open(`jar=/closed${JAR}&saves&stylesheet=/embed.css`);
    await frame.click('.jasm-cover button');
    check('it plays without any header of the website', await isIn(frame, 'running'), complaints);
    check('the page hears of it', await isTold(page, 'state', 'running'));
    const look = await frame.evaluate(() => {
      const { color, fontFamily } = getComputedStyle(document.querySelector('.jasm') ?? document.body);
      const button = getComputedStyle(document.querySelector('.jasm-bar button') ?? document.body);
      return `${color} ${fontFamily} ${button.backgroundColor}`;
    });
    check('it takes colour, font and stylesheet of the page', look === 'rgb(10, 20, 200) Georgia rgb(1, 2, 3)', look);
    const fits = () =>
      page
        .evaluate(() => document.querySelector('iframe')?.clientHeight)
        .then(async (height) => {
          const wanted = await frame.evaluate(
            () => document.querySelector('.jasm')?.getBoundingClientRect().height ?? 0,
          );
          return Math.abs(wanted - (height ?? 0)) <= 1;
        });
    check('it is as high as it needs to be', await eventually(fits, PATIENCE_MS));
    await shoot(page, 'embed');
    await frame.click('.jasm-button-keep');
    await frame.waitForSelector('text=Moment saved');
    await page.evaluate(async () => {
      const embed = document.querySelector('jasm-player');
      await embed?.changeSettings({ volume: 0.3 });
      await embed?.pause();
    });
    check('its methods work', await isIn(frame, 'paused'));
    const refused = await page.evaluate(async () => {
      const embed = document.querySelector('jasm-player');
      try {
        if (embed) await Promise.resolve(Reflect.apply(embed.press, embed, ['jump']));
        return 'nothing';
      } catch (e) {
        return e instanceof Error && 'code' in e ? String(e.code) : String(e);
      }
    });
    check('and fail with a code', refused === 'wrong-use', refused);
    check('nothing is kept in the frame', await frame.evaluate(async () => !(await indexedDB.databases?.())?.length));

    frame = await open(`jar=${JAR}&saves&autoplay`);
    await isIn(frame, 'running');
    await frame.click('.jasm-button-settings');
    await frame.click('text=Saves');
    check('a moment is still there after a reload', await frame.waitForSelector('.jasm-moment').then(() => true));
    await page.evaluate(() => {
      const embed = document.querySelector('jasm-player');
      embed?.addEventListener('jasm-settings', (e) => {
        const settings: unknown = e instanceof CustomEvent ? e.detail : null;
        if (settings && typeof settings === 'object' && 'volume' in settings)
          told.push(['volume', String(settings.volume)]);
      });
      void embed?.changeSettings({ muted: true });
    });
    check('and so is what the visitor chose', await isTold(page, 'volume', '0.3'));

    frame = await open(`jar=${JAR}&autoplay`);
    await isIn(frame, 'running');
    check('without saves there is no button for it', await frame.isHidden('.jasm-button-keep'));
    await page.evaluate(async (jar) => {
      const file = new File([await (await fetch(jar)).arrayBuffer()], 'mine.jar');
      await document.querySelector('jasm-player')?.open(file, { title: 'Mine' });
      await document.querySelector('jasm-player')?.play();
    }, JAR);
    check('the page can hand over a file', await isIn(frame, 'running'));

    frame = await open(`jar=${encodeURIComponent(site.otherAddress + JAR)}&autoplay`);
    check('a game of another website is refused', await isIn(frame, 'failed'));
    check('and the page is told why', await isTold(page, 'error', 'plays only games of its own website'));

    await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
    frame = await open(`jar=${JAR}&autoplay`);
    await isIn(frame, 'running');
    await frame.click('.jasm-button-full');
    const covers = () =>
      page.evaluate(() => {
        const box = document.querySelector('iframe')?.getBoundingClientRect();
        return box?.top === 0 && box.width === innerWidth && box.height === innerHeight;
      });
    check('where a page has no full screen, it covers the page', await eventually(covers, PATIENCE_MS));
    await shoot(page, 'embed-cover');
    await frame.click('.jasm-button-full');
    check('and goes back', await eventually(async () => !(await covers()), PATIENCE_MS));
  },
};
