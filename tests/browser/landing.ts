import { part, WIDE, query, site } from './visitor.ts';

export const landing = [
  part('landing', WIDE, async (p, ok) => {
    await p.goto(site);
    await p.shot('top');
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok('a game plays by itself', await p.until(() => el('#play').dataset.state === 'playing'));
    await p.shot('game');
    const cells = () =>
      p.evaluate(() =>
        els('.board [data-art]', HTMLCanvasElement).map((c) => {
          const g = c.getContext('2d');
          const about = c.closest('article');
          if (!g || !about) throw new Error('a feature without a picture or without words');
          const d = g.getImageData(0, 0, c.width, c.height).data;
          let drawn = false;
          for (let i = 0; i < d.length && !drawn; i += 4) drawn = d[i]! > 170;
          return (
            drawn &&
            [c, ...about.querySelectorAll('h3, p')].every(
              (e) =>
                e instanceof HTMLElement &&
                getComputedStyle(e).opacity === '1' &&
                getComputedStyle(e).visibility === 'visible' &&
                !e.style.mask,
            )
          );
        }),
      );
    await p.evaluate(() => el('#play').scrollIntoView({ behavior: 'instant', block: 'end' }));
    await p.until(() => document.querySelector('.pad-place canvas'));
    const early = await cells();
    const pic = () => p.evaluate(() => el('.pad-place canvas', HTMLCanvasElement).toDataURL());
    const make = () => p.textContent('[data-make][aria-pressed=true]');
    await p.evaluate(() => el('.by-pad').scrollIntoView({ behavior: 'instant', block: 'center' }));
    const was = await pic();
    ok(
      'the controller plays by itself',
      await p.until((was) => el('.pad-place canvas', HTMLCanvasElement).toDataURL() !== was, was),
    );
    const shapes = new Set();
    for (const m of ['PlayStation', 'Xbox', 'Nintendo', 'Controller']) {
      await p.click(`[data-make=${m}]`);
      shapes.add(await p.evaluate(() => el('.pad-place canvas', HTMLCanvasElement).toDataURL()));
    }
    ok('it is drawn in four kinds', shapes.size === 4 && (await make()) === 'Generic');
    const pad = (id: string | null, ...down: number[]) =>
      p.evaluate(
        ({ id, down }) => {
          const all = id ? [newPad(id)] : [];
          for (const one of all) for (const i of down) one.buttons[i] = { pressed: true, value: 1 };
          playPads(() => all);
          dispatchEvent(
            Object.assign(new Event(id ? 'gamepadconnected' : 'gamepaddisconnected'), { gamepad: { index: 0 } }),
          );
        },
        { id, down },
      );
    await pad('Wireless Controller (Vendor: 054c)', 1);
    await p.waitForTimeout(250);
    const held = await pic();
    await p.waitForTimeout(900);
    const holds = held === (await pic()) && (await make()) === 'PlayStation';
    await pad('Wireless Controller (Vendor: 054c)', 3);
    await p.waitForTimeout(250);
    ok("the visitor's own controller takes its place", holds && held !== (await pic()));
    await pad(null);
    for (let i = 0; i < 6; i++) {
      await p.evaluate((n) => els('.board [data-art]')[n]?.scrollIntoView({ behavior: 'instant', block: 'center' }), i);
      await p.waitForTimeout(150);
    }
    let come: boolean[] = [];
    for (let i = 0; i < 20 && !(come.length && come.every(Boolean)); i++) {
      await p.waitForTimeout(200);
      come = await cells();
    }
    ok(
      'the six features wait to be seen, then all come',
      !early.some(Boolean) && come.length === 6 && come.every(Boolean),
    );
    for (const q of ['#features', '#speed', '#start', '.foot']) {
      await p.evaluate((x) => el(x).scrollIntoView(), q);
      await p.waitForTimeout(500);
    }
    ok(
      'its links lead to games that are there',
      await p.evaluate(async () => {
        const { GAMES } = await import('/raw/src/landing/billboard-games.ts');
        const { assignSlugs: address } = await import('/raw/src/emulator/games/game-addresses.ts');
        const { isString: isText, listOf, recordOf } = await import('/raw/src/shared/guards.ts');
        type Named = { title: string; maker?: string };
        const isGame = recordOf<Named>({ title: isText }, { maker: isText });
        const isList = recordOf<{ games: Named[] }>({ games: listOf(isGame) }, {});
        const list: unknown = await (await fetch('/raw/catalog/archive.json')).json();
        if (!isList(list)) throw new Error('archive.json is no list of games');
        const all = new Set(address(list.games).map((g) => g.slug));
        return GAMES.length > 5 && GAMES.every((g) => all.has(/^play\/([^/]+)\/$/.exec(g.href)?.[1] ?? ''));
      }),
    );
    const field = () => p.evaluate(() => el('.snake', HTMLCanvasElement).toDataURL());
    const foot = () => p.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
    const away = async () => {
      await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      return p.until(() => parseInt(el('.snake-score').textContent) === 0 && document.activeElement === document.body);
    };
    const eats = () => p.until(() => parseInt(el('.snake-score').textContent) > 2);
    await foot();
    const ran = await eats();
    await p.focus('.snake');
    await p.keyboard.press('ArrowUp');
    await p.waitForTimeout(300);
    const back = await away();
    const one = await field();
    await p.waitForTimeout(500);
    const still = (await field()) === one;
    ok(
      `the snake stops out of sight and is back at its beginning (ran ${ran}, back ${back}, still ${still})`,
      ran && back && still,
    );
    await foot();
    ok('seen again it starts anew', (await eats()) && (await field()) !== one);
    ok('and every dot is back', (await away()) && (await field()) === one);
    await p.click('.hero .cta');
    await p.waitForSelector('#go');
    ok('Open game library opens the library', query(p) === '/play/');
  }),
];
