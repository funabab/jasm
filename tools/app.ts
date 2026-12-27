// Checks the built site in Chrome: the landing page, the library, the game view, links old and new,
// files of one's own, the phone's own screens, play without a connection, and that games come from
// nowhere but the list. The parts are in tools/app/, what they share in tools/app/visit.ts.
// usage: python3 tools/selftest.py --screens .blood/screens.jar; python3 tools/selftest.py --letters .blood/letters.jar
//        npm --prefix web run build && node tools/serve.ts 8123 &   node tools/app.ts [http://localhost:8123] [--shots DIR] [--only NAME,NAME] [--not NAME,NAME]
// Needs playwright-core (npm install in the folder of the repository) and Chrome.
import { controller } from './app/controller.ts';
import { faults } from './app/faults.ts';
import { files } from './app/files.ts';
import { game } from './app/game.ts';
import { landing } from './app/landing.ts';
import { library } from './app/library.ts';
import { offline } from './app/offline.ts';
import { typing } from './app/typing.ts';
import { upscalers } from './app/upscalers.ts';
import { go } from './app/visit.ts';

const bad = await go([
  ...landing,
  ...library,
  ...game,
  ...files,
  ...controller,
  ...typing,
  ...faults,
  ...offline,
  ...upscalers,
]);
process.exit(bad ? 1 : 0);
