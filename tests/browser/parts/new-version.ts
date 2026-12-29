import type { BrowserContext } from 'playwright-core';
import { WIDE } from '../browsers.ts';
import { site } from '../options.ts';
import { part } from '../runner.ts';
import type { Visitor } from '../visitor.ts';

const LANDING_PAGE = `${site}/`;
const ENTRY = /(\/_astro\/)([\w.-]+)(\.js"><\/script>)/;
const RIDE = /\/bus-ride\.[\w-]+\.js$/;
const PLAYER_WORKER = /\/player-worker-[\w-]+\.js$/;
const PATIENCE_WITH_SCRIPTS_MS = 12_000;

const hasRide = () => document.querySelector('.ride canvas') !== null;
const goToEnd = (visitor: Visitor) => visitor.evaluate(() => el('.end').scrollIntoView({ behavior: 'instant' }));

async function serveOldPageFirst(context: BrowserContext, missing: RegExp): Promise<{ loads(): number }> {
  let loads = 0;
  await context.route(LANDING_PAGE, async (route) => {
    const response = await route.fetch();
    const page = await response.text();
    if (route.request().isNavigationRequest()) loads++;
    const isOldPage = loads === 1 && route.request().isNavigationRequest();
    await route.fulfill({ response, body: isOldPage ? page.replace(ENTRY, '$1$2.js?old"></script>') : page });
  });
  await context.route(missing, (route) => (loads === 1 ? route.fulfill({ status: 404 }) : route.fallback()));
  return { loads: () => loads };
}

const PAGE = { ...WIDE, serviceWorkers: 'block' } as const;

export const newVersionParts = [
  part('a script comes late', PAGE, async (visitor, check, context) => {
    visitor.mayMissFiles = true;
    let requests = 0;
    await context.route(RIDE, (route) => (++requests < 3 ? route.fulfill({ status: 404 }) : route.fallback()));
    await visitor.visit('');
    await goToEnd(visitor);
    check('it is asked for again until it comes', await visitor.until(hasRide));
  }),
  part('a new version', PAGE, async (visitor, check, context) => {
    visitor.mayMissFiles = true;
    const { loads } = await serveOldPageFirst(context, RIDE);
    await visitor.visit('');
    await goToEnd(visitor);
    check('an old page loads itself again when a script is gone', await visitor.until(hasRide));
    check('and does so once', loads() === 2);
  }),
  part('a new version during a game', PAGE, async (visitor, check, context) => {
    visitor.mayMissFiles = true;
    const { loads } = await serveOldPageFirst(context, RIDE);
    await visitor.visit('');
    await visitor.evaluate(() => el('.end').classList.add('zen'));
    await goToEnd(visitor);
    await visitor.waitForTimeout(PATIENCE_WITH_SCRIPTS_MS);
    check('the page stays while a game is played', loads() === 1);
  }),
  part('a broken site', PAGE, async (visitor, check, context) => {
    visitor.mayMissFiles = true;
    let loads = 0;
    await context.route(LANDING_PAGE, (route) => {
      if (route.request().isNavigationRequest()) loads++;
      return route.fallback();
    });
    await context.route(RIDE, (route) => route.fulfill({ status: 404 }));
    await visitor.visit('');
    await goToEnd(visitor);
    await visitor.waitForTimeout(PATIENCE_WITH_SCRIPTS_MS);
    check('the page does not load itself again without a new version', loads === 1);
  }),
  part('a new version of the emulator', PAGE, async (visitor, check, context) => {
    visitor.mayMissFiles = true;
    const { loads } = await serveOldPageFirst(context, PLAYER_WORKER);
    await visitor.visit('');
    await visitor.evaluate(() => el('#play').scrollIntoView({ behavior: 'instant', block: 'end' }));
    check('an old page gets it', await visitor.until(() => el('#play').dataset.state === 'playing'));
    check('by loading itself again once', loads() === 2);
  }),
];
