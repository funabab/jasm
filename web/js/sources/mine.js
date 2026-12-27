// Files dropped on the page or picked one by one. Their bytes live in this browser.
import * as store from '../store.js';
import { Trouble } from '../trouble.js';

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const print = async (bytes) => hex(await crypto.subtle.digest('SHA-1', bytes)).slice(0, 16);
/** Whether this very file was added before. */
export const had = async (bytes) => !!(await facts(bytes).catch(() => null));
export async function add(name, bytes, facts) {
  const file = await print(bytes);
  await store.put('jars', 'mine/' + file, bytes);
  await store.put('games', 'file/' + file, { file, size: bytes.byteLength, added: Date.now(), ...facts });
  return file;
}
/** What is kept of this very file, or undefined. */
export const facts = async (bytes) => store.get('games', 'file/' + (await print(bytes)));
// A size without `sized` came from the file's name, as older versions had it: the game is asked instead.
export async function list() {
  return (await store.under('games', 'file/'))
    .map(([, g]) => (g.sized ? g : { ...g, screen: undefined }))
    .sort((a, b) => b.added - a.added);
}
export async function open(s, g) {
  const b = await store.get('jars', 'mine/' + g.file);
  if (!(b instanceof ArrayBuffer)) throw new Trouble('lost', 'The browser has cleared this file. Add it again.');
  return b;
}
export async function remove(file) {
  await store.del('jars', 'mine/' + file);
  await store.del('games', 'file/' + file);
}
