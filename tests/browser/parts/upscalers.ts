import type { Locator } from 'playwright-core';
import { must } from '../../../tools/lib/args.ts';
import { PHONE, WIDE } from '../browsers.ts';
import { site } from '../options.ts';
import { part } from '../runner.ts';
import type { Check } from '../../lib/checklist.ts';
import { eventually } from '../visitor.ts';
import type { Visitor } from '../visitor.ts';

const pictureOf = async (place: Locator) => (await place.screenshot()).toString('base64');

async function dragAcross(visitor: Visitor, place: Locator, from: number, to: number): Promise<void> {
  const box = must(await place.boundingBox(), 'the place of what is dragged');
  const y = box.y + box.height * 0.3;
  await visitor.mouse.move(box.x + box.width * from, y);
  await visitor.mouse.down();
  await visitor.mouse.move(box.x + box.width * to, y, { steps: 5 });
  await visitor.mouse.up();
}

async function compareOnLandingPage(visitor: Visitor, check: Check): Promise<void> {
  const halves = visitor.locator('.picture .halves');
  const chosen = visitor.locator('.picture .chooser-now');
  const list = visitor.locator('.picture .chooser-list');
  const divider = visitor.locator('.picture .divider');
  const partShown = visitor.locator('.whole i');
  const nameOfChosen = async () => (await chosen.textContent()) ?? '';
  const isDividerNear = (percent: number) =>
    eventually(async () => Math.abs(Number(await divider.getAttribute('aria-valuenow')) - percent) < 2);

  await visitor.goto(site);
  await halves.scrollIntoViewIfNeeded();
  await visitor.until(() => el('.made canvas', HTMLCanvasElement).width > 1000);
  await visitor.saveShot('compared');
  const partAtFirst = await partShown.getAttribute('style');
  await visitor.setViewportSize({ width: 1280, height: 640 });
  check(
    'the picture and all that changes it fit the window of a small laptop',
    await visitor.until(
      () =>
        el('.picture').offsetHeight <= innerHeight - el('.bar, header').offsetHeight &&
        ['.upscalers', '.part'].every(
          (control) => el(control).getBoundingClientRect().left >= el('.halves').getBoundingClientRect().right,
        ),
    ),
  );
  await visitor.setViewportSize({ width: 1440, height: 900 });

  const count = await visitor.locator('.picture [role=option]').count();
  await eventually(async () => (await partShown.getAttribute('style')) === partAtFirst);
  const pictures = new Set<string>();
  for (let i = 0; i < count; i++) {
    await eventually(async () => pictures.size < pictures.add(await pictureOf(halves)).size);
    await visitor.click('.picture .chooser > .key:nth-of-type(3)');
  }
  check(`seven upscalers can be compared, each makes its own picture (${count})`, count === 7 && pictures.size === 7);
  check(
    'going through them leaves the line and the part shown',
    (await isDividerNear(50)) &&
      (await partShown.getAttribute('style')) === partAtFirst &&
      /^ScaleFX/.test(await nameOfChosen()),
  );

  await chosen.click();
  await visitor.saveShot('list');
  await visitor.keyboard.press('x');
  await visitor.keyboard.press('Enter');
  check(
    'one is chosen from the list with the keyboard',
    /^xBR/.test(await nameOfChosen()) &&
      (await list.isHidden()) &&
      (await chosen.evaluate((button) => button === document.activeElement)),
  );
  await chosen.click();
  await visitor.locator('.picture h3').click();
  check('the list goes at a press beside it', await list.isHidden());

  await dragAcross(visitor, halves, 0.7, 0.25);
  check('the line goes where it is dragged', await isDividerNear(25));
  await divider.focus();
  await visitor.keyboard.press('ArrowRight');
  check('and by the arrow keys', await isDividerNear(27));
  await visitor.click('[data-zoom="4"]');
  await dragAcross(visitor, visitor.locator('.whole'), 0.5, 0.8);
  check(
    'zoom and map show another part, which fills the picture',
    (await partShown.getAttribute('style')) !== partAtFirst &&
      (await eventually(() =>
        visitor.locator('.halves > img').evaluate((image) => {
          const frame = image.parentElement;
          return frame && image.getBoundingClientRect().right >= frame.getBoundingClientRect().right - 1;
        }),
      )),
  );
  await visitor.saveShot('close');
}

const keepSettingOfEarlierVersion = (visitor: Visitor) =>
  visitor.evaluate(async () => {
    const store = await import('/raw/src/emulator/storage/database.ts');
    await store.put('kv', 'settings', { look: 'detail', strength: 0.5, tier: 'high' });
  });

async function compareInSettings(visitor: Visitor, check: Check): Promise<void> {
  const chosen = visitor.locator('#panel .chooser-now');
  const list = visitor.locator('#panel .chooser-list');
  const comparison = visitor.locator('#play .halves');
  const divider = visitor.locator('#play .divider');
  const nameOfChosen = async () => (await chosen.textContent()) ?? '';

  await visitor.openLibrary();
  await keepSettingOfEarlierVersion(visitor);
  await visitor.openGame('zuma');
  await visitor.openSettings('Picture');
  check('a setting of an earlier version becomes ScaleFX-Hybrid', /^ScaleFX-Hybrid1 of 8/.test(await nameOfChosen()));
  check(
    'the game that is held is compared with the original',
    (await eventually(() =>
      comparison.evaluate(
        (element) =>
          element instanceof HTMLElement &&
          element.offsetHeight > 0 &&
          element.offsetHeight === element.parentElement?.offsetHeight,
      ),
    )) && (await visitor.isVisible('#halved')),
  );
  await visitor.saveShot('settings');
  await divider.evaluate((element) => {
    element.style.opacity = '0';
  });
  await divider.focus();
  await visitor.keyboard.press('Home');
  const upscaled = await pictureOf(comparison);
  await visitor.keyboard.press('End');
  check(
    'the line parts two different pictures',
    await eventually(async () => upscaled !== (await pictureOf(comparison))),
  );
  await divider.evaluate((element) => {
    element.style.opacity = '';
  });

  const descriptions = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const before = await visitor.textOf('#said');
    descriptions.add(before);
    if (before.startsWith('The pixels'))
      check(
        'the original is not compared with itself',
        await eventually(async () => (await comparison.isHidden()) && (await visitor.isHidden('#halved'))),
      );
    await visitor.click('#panel [data-f=look-after]');
    await visitor.until((before) => el('#said').textContent.trim() !== before, before);
  }
  check(
    'the settings have eight upscalers, and all of them work here',
    descriptions.size === 8 && ![...descriptions].some((description) => description.includes('is shown')),
  );

  await chosen.click();
  await visitor.saveShot('settings-list');
  await visitor.keyboard.press('Escape');
  check('Escape closes the list and not the settings', (await list.isHidden()) && (await visitor.settingsAreOpen()));
  await chosen.click();
  await visitor.click('#panel [data-f=lookxbr]');
  check(
    'one that is chosen from the list is used',
    /^xBR/.test(await nameOfChosen()) && (await visitor.until(() => /xBR|Hyllian/.test(el('#said').textContent))),
  );
  await visitor.click('#panel [data-f=tabSound]');
  check('the comparison goes when another tab is opened', await eventually(() => comparison.isHidden()));
  await visitor.click('#panel [data-f=tabPicture]');
  await visitor.keyboard.press('Escape');
  check(
    'and when the settings are closed, and the game goes on',
    await eventually(
      async () =>
        (await comparison.isHidden()) && !(await visitor.evaluate(() => el('#play').classList.contains('held'))),
    ),
  );
}

export const upscalerParts = [
  part('upscalers', WIDE, async (visitor, check) => {
    await compareOnLandingPage(visitor, check);
    await compareInSettings(visitor, check);
  }),
  part('upscalers on a phone', PHONE, compareInSettings),
];
