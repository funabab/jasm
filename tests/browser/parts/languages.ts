import { WIDE } from '../browsers.ts';
import { part } from '../runner.ts';
import { eventually } from '../visitor.ts';
import type { Visitor } from '../visitor.ts';

const LANGUAGE_LIST = '#panel select[data-f=tongue]';

const titleBecomes = (visitor: Visitor, title: string) =>
  visitor.until((title) => el('#game-title').textContent === title, title);

const chosenLanguage = (visitor: Visitor) =>
  visitor.evaluate((selector) => el(selector, HTMLSelectElement).selectedOptions[0]?.text, LANGUAGE_LIST);

async function openLanguages(visitor: Visitor): Promise<void> {
  await visitor.openSettings();
  await visitor.waitForSelector(LANGUAGE_LIST);
}

async function switchLanguage(visitor: Visitor, language: string, isConfirmed = true): Promise<string> {
  await visitor.selectOption(LANGUAGE_LIST, language);
  await visitor.click('[data-f=speak]');
  await visitor.waitForSelector('#ask[open]');
  const question = await visitor.textOf('#ask');
  await visitor.click(isConfirmed ? '#ask .key.lit' : '#ask .key:not(.lit)');
  return question;
}

const keptLanguages = (visitor: Visitor) => visitor.evaluate(() => localStorage.getItem('jasm.languages') ?? '');

export const languageParts = [
  part('Italian', { ...WIDE, locale: 'it-IT' }, async (visitor, check) => {
    await visitor.openGame('1-vs-100');
    check(
      'a game comes in the language of the browser, under the same address',
      (await titleBecomes(visitor, '1Contro 100')) &&
        visitor.archive.requestedFiles.some((file) => file.includes('1Contro100')) &&
        visitor.path().startsWith('/play/1-vs-100/'),
    );
    await visitor.leaveGame();
    for (const typed of ['1 vs 100', '1contro']) {
      await visitor.keyboard.press('/');
      await visitor.fill('#q', typed);
      await visitor.until(() => /1Contro 100/.test(document.querySelector('#hits li')?.textContent ?? ''));
      const results = await visitor.evaluate(() => els('#hits li').map((row) => row.textContent));
      check(`“${typed}” finds it once`, results.filter((title) => title.includes('1Contro 100')).length === 1);
      await visitor.keyboard.press('Escape');
    }
  }),

  part('language', { ...WIDE, locale: 'en-GB' }, async (visitor, check) => {
    const { archive } = visitor;
    await visitor.openGame('1-vs-100');
    await openLanguages(visitor);
    check(
      'the settings say which language a game is in',
      (await chosenLanguage(visitor)) === 'English' && !(await visitor.isVisible('[data-f=speak]')),
    );
    await visitor.saveShot('row');

    archive.requestedFiles = [];
    const warning = await switchLanguage(visitor, 'it', false);
    check(
      'before another language it is said that this is another copy, and Cancel changes nothing',
      /in Italian/.test(warning) &&
        /saves of its own/.test(warning) &&
        /beginning/.test(warning) &&
        !archive.requestedFiles.length &&
        (await titleBecomes(visitor, '1 vs 100')),
    );
    check(
      'the other copy is fetched and plays under the same address',
      (await visitor.startsAgainAfter(() => switchLanguage(visitor, 'it'))) &&
        (await titleBecomes(visitor, '1Contro 100')) &&
        archive.requestedFiles.some((file) => file.includes('1Contro100')) &&
        visitor.path().startsWith('/play/1-vs-100/'),
    );
    await openLanguages(visitor);
    check('the settings say so', (await chosenLanguage(visitor)) === 'Italian');

    let question = '';
    const hasSwitchedBack = await visitor.startsAgainAfter(async () => {
      question = await switchLanguage(visitor, 'en');
    });
    check(
      'back in the first language, the game goes on where it was left',
      hasSwitchedBack &&
        question.includes('goes on where') &&
        (await titleBecomes(visitor, '1 vs 100')) &&
        (await visitor.until(() => /Back where you left off/.test(el('.sill-mark').textContent))),
    );
    await openLanguages(visitor);
    await visitor.startsAgainAfter(() => switchLanguage(visitor, 'it'));
    await visitor.leaveGame();
    check('the shelf has the copy that was played last', (await visitor.textOf('#name')) === '1Contro 100');
    await visitor.openLibrary();
    check(
      'Recent has the game once',
      (await visitor.until(() => el('#name').textContent.trim() === '1Contro 100')) &&
        !/1 vs 100/.test((await visitor.getAttribute('#next', 'aria-label')) ?? ''),
    );

    await visitor.openGame('1-vs-100');
    check('the address of the game leads to the chosen copy', await titleBecomes(visitor, '1Contro 100'));
    await openLanguages(visitor);
    archive.isOffline = true;
    await switchLanguage(visitor, 'zh');
    check(
      'a copy that cannot be fetched is said',
      await visitor.until(() => /did not come/.test(document.querySelector('#ask h2')?.textContent ?? '')),
    );
    await visitor.click('#ask .key.lit');
    check(
      'and leaves the game and its settings as they were',
      (await eventually(async () => (await chosenLanguage(visitor)) === 'Italian')) &&
        (await visitor.settingsAreOpen()) &&
        (await keptLanguages(visitor)).includes('"1-vs-100":"it"'),
    );
    archive.isOffline = false;

    await visitor.openGame('snake-iii');
    await openLanguages(visitor);
    archive.requestedFiles = [];
    const hasStartedAgain = await visitor.startsAgainAfter(async () => {
      question = await switchLanguage(visitor, 'de');
    });
    check(
      'a file with several languages starts again in another, without a download',
      hasStartedAgain &&
        question.includes('starts again') &&
        (await keptLanguages(visitor)).includes('"snake-iii":"de"') &&
        !archive.requestedFiles.length,
    );
    await openLanguages(visitor);
    check('and the settings say which', (await chosenLanguage(visitor)) === 'German');
  }),
];
