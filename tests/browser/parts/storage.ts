import { WIDE } from '../browsers.ts';
import { part } from '../runner.ts';
import type { Visitor } from '../visitor.ts';

const markSays = (visitor: Visitor, words: string) =>
  visitor.until((words) => el('.sill-mark').textContent.includes(words), words);

async function saveMoment(visitor: Visitor): Promise<boolean> {
  if (!(await visitor.settingsAreOpen())) await visitor.keyboard.press('Escape');
  await visitor.click('#panel [data-f=tabSaves]');
  await visitor.click('[data-f=keep]');
  return visitor.until(() => document.querySelectorAll('.moments .moment').length === 1);
}

const makeZumaLeaveTheList = (visitor: Visitor) =>
  visitor.evaluate(async () => {
    const store = await import('/raw/src/emulator/storage/database.ts');
    const { isRecord, isString } = await import('/raw/src/shared/guards.ts');
    const isGame = (v: unknown): v is { id: string } => isRecord(v) && isString(v.id);
    const [playedGame] = await store.getByPrefix('games', 'seen/', isGame);
    if (!playedGame) throw new Error('the game that was played is not kept');
    const [key, game] = playedGame;
    const oldId = 'archive/Old/Gone.jar';
    for (const [momentKey, moment] of await store.getByPrefix('states', `${game.id}/`, isRecord)) {
      await store.put('states', oldId + momentKey.slice(game.id.length), moment);
      await store.remove('states', momentKey);
    }
    await store.put('jars', oldId, await store.getUnchecked('jars', game.id));
    await store.put('saves', oldId, new Uint8Array([1, 2, 3]));
    const now = Date.now();
    const gone = { ...game, id: oldId, title: 'Gone', file: 'Old/Gone.jar', last: now };
    await store.put('games', `seen/${oldId}`, gone);
    const lost = { ...game, id: 'archive/Old/Lost.jar', title: 'Lost', file: 'Old/Lost.jar', sum: undefined };
    await store.put('games', `seen/${lost.id}`, { ...lost, last: now + 5 });
    await store.remove('games', key);
    await store.remove('jars', game.id);
    await store.remove('saves', game.id);
    sessionStorage.clear();
  });

const readWhatIsKept = (visitor: Visitor) =>
  visitor.evaluate(async () => {
    const store = await import('/raw/src/emulator/storage/database.ts');
    const { isRecord, isString } = await import('/raw/src/shared/guards.ts');
    const played = await store.getByPrefix('games', 'seen/', isRecord);
    const zuma = played.map(([, game]) => game).find((game) => game.title !== 'Lost');
    if (!zuma || !isString(zuma.id)) throw new Error('the game is not among those that were played');
    const save = await store.getUnchecked('saves', zuma.id);
    const keys = [...(await store.keys('jars')), ...(await store.keys('saves')), ...(await store.keys('states'))];
    return {
      playedGames: played.length,
      keysUnderOldName: keys.filter((key) => key.includes('Gone')),
      saveBytes: save instanceof Uint8Array ? save.length : 0,
      moments: (await store.getByPrefix('states', `${zuma.id}/`, isRecord)).length,
      hasFile: (await store.getUnchecked('jars', zuma.id)) !== undefined,
      hasFingerprint: isString(zuma.sum),
    };
  });

export const storageParts = [
  part('damaged', WIDE, async (visitor, check) => {
    const libraryOpens = () =>
      visitor.until(() => document.querySelector('html.ready') && el('#name').textContent.trim());
    await visitor.openLibrary();
    await visitor.evaluate(async () => {
      localStorage.setItem('jasm.prefs', '{');
      localStorage.setItem('jasm.languages', '[1');
      sessionStorage.setItem('jasm.grown', 'no');
      sessionStorage.setItem('jasm.at', '[[');
      const store = await import('/raw/src/emulator/storage/database.ts');
      await store.put('kv', 'settings', {
        volume: 'loud',
        look: 'none of these',
        dead: null,
        keyboard: 7,
        pad: 'x',
        speed: -4,
        keypad: 'digits',
      });
      await store.put('kv', 'sources', 'none');
      await store.put('kv', 'keep', 'much');
    });
    await visitor.reload();
    check('the library opens when what the browser kept is damaged', await libraryOpens());
    await visitor.click('#go');
    check('and a game plays', await visitor.gameStarts());
    await visitor.evaluate(() => {
      sessionStorage.setItem('jasm.grown', '{"a":1}');
      sessionStorage.setItem('jasm.at', '{"id":4,"section":[],"nth":"x"}');
      localStorage.setItem('jasm.prefs', '"text"');
    });
    await visitor.visit('/play/?live=0');
    check('it also opens when the browser kept something else', await libraryOpens());
  }),

  part('storage', { ...WIDE, hasProfileOnDisk: true }, async (visitor, check) => {
    const gamePlays = async () => {
      await visitor.locator('#play').scrollIntoViewIfNeeded();
      return visitor.until(() => el('#play').dataset.state === 'playing');
    };
    await visitor.visit('');
    check('a game plays on the first visit', await gamePlays());
    check(
      'large values are read back, all of them',
      await visitor.evaluate(async () => {
        const store = await import('/raw/src/emulator/storage/database.ts');
        const { isArrayBuffer } = await import('/raw/src/shared/guards.ts');
        const randomBytes = (length: number) => {
          const bytes = new Uint8Array(length);
          const mostAtOnce = 65536;
          for (let i = 0; i < length; i += mostAtOnce) crypto.getRandomValues(bytes.subarray(i, i + mostAtOnce));
          return bytes.buffer;
        };
        const sizes = [1e3, 7e4, 3e5, 1e6, 5e6];
        await Promise.all(sizes.map((size) => store.put('states', `large/${size}`, randomBytes(size))));
        const isWhole = async (size: number) => {
          const value = await store.getUnchecked('states', `large/${size}`);
          return isArrayBuffer(value) && value.byteLength === size;
        };
        const areAllListed = async () =>
          (await store.getByPrefix('states', 'large/', isArrayBuffer)).length === sizes.length;
        const canBeReplaced = async () => {
          await store.update('states', 'large/1000000', () => 1);
          return (await store.getUnchecked('states', 'large/1000000')) === 1;
        };
        const allDone = Promise.all([...sizes.map(isWhole), areAllListed(), canBeReplaced()]);
        const tooLate = new Promise<boolean[]>((resolve) => setTimeout(resolve, 5000, [false]));
        return (await Promise.race([allDone, tooLate])).every(Boolean);
      }),
    );
    await visitor.evaluate(async () => {
      const store = await import('/raw/src/emulator/storage/database.ts');
      await store.put('kv', 'dropped', [{ name: 'large.jar', bytes: new Uint8Array(5e6).buffer }]);
      sessionStorage.setItem('jasm.dropped', '1');
    });
    await visitor.visit('/play/');
    check(
      'the player opens when the landing page hands it a large file',
      await visitor.until(() => document.documentElement.classList.contains('ready')),
    );
    await visitor.visit('');
    check('a game plays on the next visit', await gamePlays());
  }),

  part('private Safari', { ...WIDE, usesSafari: true }, async (visitor, check) => {
    check('a game plays', await visitor.openGame('zuma'));
    check('a moment is saved', await saveMoment(visitor));
    check('with its picture', await visitor.until(() => el('.moments img', HTMLImageElement).naturalWidth > 0));
    await visitor.click('.moments .moment');
    await visitor.confirm();
    check('the game goes back to it', (await visitor.gameStarts()) && (await markSays(visitor, 'Back at the saved')));
    await visitor.leaveGame();
    await visitor.openLibrary();
    check(
      'the game is among the recent ones',
      await visitor.until(
        () => el('.top nav').textContent.includes('Recent') && el('#name').textContent.trim() === 'Zuma',
      ),
    );
    await visitor.click('#go');
    check(
      'and goes on where it was left',
      (await visitor.gameStarts()) && (await markSays(visitor, 'Back where you left')),
    );
    check(
      'a write that fails says so',
      await visitor.evaluate(async () => {
        const { put } = await import('/raw/src/emulator/storage/database.ts');
        const realPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (_value, key) {
          const refusedInPrivateWindows = new Blob(['x']);
          return realPut.call(this, refusedInPrivateWindows, key);
        };
        try {
          return await put('kv', 'x', { a: 1 }).then(
            () => false,
            (e: unknown) => /Error|refused/.test(String(e)),
          );
        } finally {
          IDBObjectStore.prototype.put = realPut;
        }
      }),
    );
  }),

  part('moved', { ...WIDE, hasProfileOnDisk: true }, async (visitor, check) => {
    await visitor.openGame('zuma');
    await saveMoment(visitor);
    await visitor.keyboard.press('Escape');
    await visitor.leaveGame();
    await makeZumaLeaveTheList(visitor);

    await visitor.openLibrary();
    check(
      'a game that left the list is still among the recent ones',
      await visitor.until(
        () => el('.top nav').textContent.includes('Recent') && el('#name').textContent.trim() === 'Gone',
      ),
    );
    visitor.archive.requestedFiles = [];
    check(
      'the game of the list that is the same file plays without another download',
      (await visitor.openGame('zuma')) && !visitor.archive.requestedFiles.some((file) => /zuma/i.test(file)),
    );
    const kept = await readWhatIsKept(visitor);
    check(
      `and has its save, its moments and its file (${JSON.stringify(kept)})`,
      kept.playedGames === 2 &&
        !kept.keysUnderOldName.length &&
        kept.saveBytes > 0 &&
        kept.moments >= 1 &&
        kept.hasFile &&
        kept.hasFingerprint,
    );
    await visitor.openSettings('Saves');
    await visitor.click('.moments .moment >> nth=0');
    await visitor.confirm();
    check('it goes back to its moment', (await visitor.gameStarts()) && !(await visitor.isVisible('#wait b')));

    await visitor.leaveGame();
    const changedPlaces = await visitor.evaluate(async () => {
      const store = await import('/raw/src/emulator/storage/database.ts');
      const { isRecord } = await import('/raw/src/shared/guards.ts');
      const placesLeft = (await store.getByPrefix('states', '', isRecord)).filter(([, moment]) => moment.auto);
      for (const [key, moment] of placesLeft) await store.put('states', key, { ...moment, size: '100x100' });
      return placesLeft.length;
    });
    await visitor.click('#go');
    check(
      'a place that was left at another screen size is not gone back to',
      changedPlaces === 1 && (await visitor.gameStarts()) && (await markSays(visitor, 'right size')),
    );
    check(
      'but kept among the moments',
      (await visitor.evaluate(async () => {
        const store = await import('/raw/src/emulator/storage/database.ts');
        const { isRecord } = await import('/raw/src/shared/guards.ts');
        const moments = (await store.getByPrefix('states', '', isRecord)).map(([, moment]) => moment);
        return moments.filter((moment) => !moment.auto && moment.size === '100x100').length;
      })) === 1,
    );
    await visitor.saveShot('size');
  }),
];
