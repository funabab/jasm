import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Locator } from 'playwright-core';
import { must } from '../../tools/lib/args.ts';
import { part, PHONE, WIDE, site, soon } from './visitor.ts';

export const upscalers = (
  [
    ['upscalers', WIDE],
    ['upscalers on a phone', PHONE],
  ] as const
).map(([name, how]) =>
  part(name, how, async (p, ok) => {
    // Safari runs a worker's own file a second time when a part it loads later imports from it, and that copy has no game.
    const built = path.join(import.meta.dirname, '../../web/dist/_astro');
    const names = fs.readdirSync(built).filter((f) => f.endsWith('.js'));
    ok(
      'nothing imports a worker’s own file',
      !names.some((f) =>
        /from\s*["']\.\/(audio-worklet|[\w-]+-worker)-/.test(fs.readFileSync(path.join(built, f), 'utf8')),
      ),
    );
    // What a place on the screen looks like, as a number.
    const print = async (el: Locator) =>
      createHash('sha256')
        .update(await el.screenshot())
        .digest('hex');
    const fresh = async (el: Locator, seen: Set<string>) => {
      for (let i = 0; i < 40; i++) {
        const n = await print(el);
        if (!seen.has(n)) {
          seen.add(n);
          return;
        }
        await p.waitForTimeout(100);
      }
    };
    const drag = async (el: Locator, from: number, to: number) => {
      const r = must(await el.boundingBox(), 'the place of what is dragged');
      const y = r.y + r.height * 0.3;
      await p.mouse.move(r.x + r.width * from, y);
      await p.mouse.down();
      await p.mouse.move(r.x + r.width * to, y, { steps: 5 });
      await p.mouse.up();
    };
    await p.goto(site);
    const halves = p.locator('.picture .halves');
    const now = p.locator('.picture .chooser-now');
    const slider = p.locator('.picture .divider');
    const at = async () => +((await slider.getAttribute('aria-valuenow')) ?? 0);
    await halves.scrollIntoViewIfNeeded();
    await p.until(() => el('.made canvas', HTMLCanvasElement).width > 1000);
    await p.waitForTimeout(800);
    await p.shot('compared');
    if (how === WIDE) {
      await p.setViewportSize({ width: 1280, height: 640 });
      ok(
        'the picture and all that changes it fit a small laptop’s window',
        await p.evaluate(
          () =>
            el('.picture').offsetHeight <= innerHeight - el('.bar, header').offsetHeight &&
            ['.upscalers', '.part'].every(
              (q) => el(q).getBoundingClientRect().left >= el('.halves').getBoundingClientRect().right,
            ),
        ),
      );
      await p.setViewportSize(WIDE.viewport);
      await p.waitForTimeout(300);
    }
    const count = await p.locator('.picture [role=option]').count();
    const seen = new Set<string>();
    const view = await p.locator('.whole i').getAttribute('style');
    for (let i = 0; i < count; i++) {
      await fresh(halves, seen);
      await p.click('.picture .chooser > .key:nth-of-type(3)');
    }
    ok(`the landing page has seven, each its own picture (${seen.size})`, count === 7 && seen.size === 7);
    ok(
      'going through them leaves the line and the part shown',
      (await at()) === 50 &&
        (await p.locator('.whole i').getAttribute('style')) === view &&
        /^ScaleFX/.test((await now.textContent()) ?? ''),
    );
    await now.click();
    await p.waitForTimeout(100);
    await p.shot('list');
    await p.keyboard.press('x');
    await p.keyboard.press('Enter');
    ok(
      'the list is worked with the keyboard',
      /^xBR/.test((await now.textContent()) ?? '') &&
        (await p.locator('.picture .chooser-list').isHidden()) &&
        (await now.evaluate((e) => e === document.activeElement)),
    );
    await now.click();
    await p.locator('.picture h3').click();
    ok('and goes at a press beside it', await p.locator('.picture .chooser-list').isHidden());
    await drag(halves, 0.7, 0.25);
    ok('the line goes where it is dragged', Math.abs((await at()) - 25) < 2);
    await slider.focus();
    await p.keyboard.press('ArrowRight');
    ok('and by the arrow keys', Math.abs((await at()) - 27) < 2);
    await p.click('[data-zoom="4"]');
    await drag(p.locator('.whole'), 0.5, 0.8);
    await p.waitForTimeout(300);
    await p.shot('close');
    ok(
      'a zoom and the map show another part',
      (await p.locator('.whole i').getAttribute('style')) !== view &&
        (await p.locator('.halves > img').evaluate((e) => {
          const round = e.parentElement;
          return round && e.getBoundingClientRect().right >= round.getBoundingClientRect().right - 1;
        })),
    );
    // A setting kept from when the site had a network of its own.
    await p.evaluate(async () => {
      const store = await import('/raw/src/emulator/storage/database.ts');
      await store.put('kv', 'settings', { look: 'detail', strength: 0.5, tier: 'high' });
    });
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabPicture]');
    const mine = p.locator('#panel .chooser-now');
    const over = p.locator('#play .halves');
    const split = p.locator('#play .divider');
    ok('the old setting becomes ScaleFX-Hybrid', /^ScaleFX-Hybrid1 of 8/.test((await mine.textContent()) ?? ''));
    ok(
      'the held game is compared with the original',
      (await over.evaluate(
        (e) => e instanceof HTMLElement && e.offsetHeight > 0 && e.offsetHeight === e.parentElement?.offsetHeight,
      )) && (await p.isVisible('#halved')),
    );
    await p.waitForTimeout(500);
    await p.shot('settings');
    await split.evaluate((e) => {
      e.style.opacity = '0';
    });
    await split.focus();
    await p.keyboard.press('Home');
    const whole = await print(over);
    await p.keyboard.press('End');
    const own = await print(over);
    ok('the line has the original on its left', whole !== own);
    await split.evaluate((e) => {
      e.style.opacity = '';
    });
    const says: string[] = [];
    for (let i = 0; i < 8; i++) {
      const t = await p.says('#said');
      says.push(t);
      if (/^The pixels/.test(t))
        ok('the original is not compared with itself', (await over.isHidden()) && (await p.isHidden('#halved')));
      await p.click('#panel [data-f=look-after]');
      await p.waitForTimeout(300);
    }
    ok(
      'the settings have eight, and all of them work here',
      new Set(says).size === 8 && !says.some((t) => /is shown/.test(t)),
    );
    await mine.click();
    await p.waitForTimeout(100);
    await p.shot('settings-list');
    await p.keyboard.press('Escape');
    ok(
      'Escape closes the list and not the settings',
      (await p.locator('#panel .chooser-list').isHidden()) && (await p.isVisible('#panel')),
    );
    await mine.click();
    await p.click('#panel [data-f=lookxbr]');
    await p.waitForTimeout(200);
    ok(
      'a choice from the list is used',
      /^xBR/.test((await mine.textContent()) ?? '') && /xBR|Hyllian/.test(await p.says('#said')),
    );
    await p.click('#panel [data-f=tabSound]');
    ok('the line goes with its settings', await over.isHidden());
    await p.click('#panel [data-f=tabPicture]');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(400);
    ok(
      'and with the settings, and the game goes on',
      await soon(
        async () => (await over.isHidden()) && !(await p.evaluate(() => el('#play').classList.contains('held'))),
      ),
    );
  }),
);
