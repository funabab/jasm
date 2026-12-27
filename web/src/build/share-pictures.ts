// Which games have a picture for shared links: the files in web/pictures, which are not in the repository
// but in releases (tools/emulator/release-files.ts pictures). A site built without them shows the player's own picture instead.
import fs from 'node:fs';
export const FOLDER = process.cwd().replace(/\/web$/, '') + '/web/pictures/';
export const pictures = new Set(
  fs.existsSync(FOLDER)
    ? fs
        .readdirSync(FOLDER)
        .filter((f) => f.endsWith('.png'))
        .map((f) => f.slice(0, -4))
    : [],
);
