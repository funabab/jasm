// Checks the built site in Chrome: the landing page, the library, the game view, links old and new,
// files of one's own, the phone's own screens, play without a connection, and that games come from
// nowhere but the list. The parts are in tools/app/, what they share in tests/browser/visitor.ts.
// usage: python3 tests/emulator/class_library.py --screens .blood/screens.jar; python3 tests/emulator/class_library.py --letters .blood/letters.jar
//        npm --prefix web run build && node tools/website/serve.ts 8123 &   node tests/browser/run.ts [http://localhost:8123] [--shots DIR] [--only NAME,NAME] [--not NAME,NAME]
// Needs playwright-core (npm install in the folder of the repository) and Chrome.
import { controller } from './controller.ts';
import { faults } from './errors.ts';
import { files } from './files.ts';
import { game } from './game.ts';
import { landing } from './landing.ts';
import { library } from './library.ts';
import { offline } from './offline.ts';
import { typing } from './typing.ts';
import { upscalers } from './upscalers.ts';
import { go } from './visitor.ts';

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
