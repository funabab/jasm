import fs from 'node:fs';

const repository = process.cwd().replace(/\/web$/, '');
const folder = `${repository}/web/pictures/`;

export const sharePictures = new Set(
  fs.existsSync(folder)
    ? fs
        .readdirSync(folder)
        .filter((file) => file.endsWith('.png'))
        .map((file) => file.slice(0, -4))
    : [],
);

export const readSharePicture = (name: string): Buffer<ArrayBuffer> => fs.readFileSync(`${folder}${name}.png`);
