import fs from 'node:fs';

const repository = process.cwd().replace(/\/web$/, '');
const folder = `${repository}/web/pictures/`;
const bucket = process.env.SHARE_PICTURES?.replace(/\/+$/, '');
const PICTURE_OF_THE_PLAYER = 'og-play.png';

const namesInFolder = () =>
  fs.existsSync(folder)
    ? fs
        .readdirSync(folder)
        .filter((file) => file.endsWith('.png'))
        .map((file) => file.slice(0, -4))
    : [];

async function namesInBucket(address: string): Promise<string[]> {
  const answer = await fetch(`${address}/names.txt`);
  if (!answer.ok) throw new Error(`${address}/names.txt answered ${answer.status}`);
  return (await answer.text()).split('\n').filter((name) => /^[0-9a-f]{16}$/.test(name));
}

const names = new Set(bucket ? await namesInBucket(bucket) : namesInFolder());

export const isServedByTheSite = (name: string): boolean => !bucket && names.has(name);
export const readSharePicture = (name: string): Buffer<ArrayBuffer> => fs.readFileSync(`${folder}${name}.png`);

export function sharePictureAddress(name: string): string {
  if (!names.has(name)) return PICTURE_OF_THE_PLAYER;
  return bucket ? `${bucket}/${name}.png` : `og/${name}.png`;
}
