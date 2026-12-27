import fs from 'node:fs';
import { Args } from '../../tools/lib/args.ts';
import { Checklist } from '../lib/checklist.ts';
import { loadEmulator, readJar } from '../lib/test-phone.ts';
import { drawScreens } from './phone-screens/contact-sheet.ts';
import { checkScreensDrawnByCore } from './phone-screens/drawn-by-core.ts';
import { checkScreensShownByHost } from './phone-screens/shown-by-host.ts';

const USAGE = `usage: python3 tests/emulator/class_library.py --screens .blood/screens.jar
       node tests/emulator/phone-screens.ts .blood/screens.jar [OUT.png]
Plays tests/games/Screens.java both ways: with a host that shows the phone's own screens, and with the screens the core
draws, by keys and by finger. OUT.png gets a picture of the drawn ones.`;

const [jarFile = '', pictureFile] = new Args(USAGE).expectRest(1, 2);
const jar = readJar(jarFile);
const checklist = new Checklist();
await loadEmulator();
checkScreensShownByHost(jar, checklist.check);
checkScreensDrawnByCore(jar, checklist.check);
if (pictureFile) fs.writeFileSync(pictureFile, drawScreens(jar));
checklist.printSummary();
process.exit(checklist.hasFailures ? 1 : 0);
