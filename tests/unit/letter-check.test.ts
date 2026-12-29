import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { inRoot } from '../../tools/lib/paths.ts';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import { packMemory, unpackIntoZeros } from '../../web/src/emulator/machine/snapshot.ts';
import { LetterInput } from '../../web/src/emulator/workers/letter-input.ts';

const PAGE = 4096;

function storedZip(name: string, content: string): ArrayBuffer {
  const [nameBytes, data] = [Buffer.from(name), Buffer.from(content)];
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50);
  header.writeUInt16LE(nameBytes.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50);
  entry.writeUInt32LE(data.length, 20);
  entry.writeUInt32LE(data.length, 24);
  entry.writeUInt16LE(nameBytes.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(header.length + nameBytes.length + data.length, 16);
  return new Uint8Array(Buffer.concat([header, nameBytes, data, entry, nameBytes, end])).buffer;
}

test('the worker of the game only hands over a copy to look for letters', async (t) => {
  const jobs: string[] = [];
  const messages: string[] = [];
  Object.assign(globalThis, {
    Worker: class {
      postMessage = ({ type }: { type: string }) => jobs.push(type);
      terminate = () => jobs.push('terminated');
    },
    postMessage: ({ type }: { type: string }) => messages.push(type),
  });
  t.after(() => ['Worker', 'postMessage'].forEach((name) => Reflect.deleteProperty(globalThis, name)));
  await loadCore(fs.readFileSync(inRoot('web/bin/jasm.wasm')));
  const jar = new Uint8Array(fs.readFileSync(inRoot('web/demo/red-route.jar'))).buffer;
  const machine = new Machine({ jar, width: 240, height: 320, now: 0 });
  const input = new LetterInput(storedZip('keys.txt', 'abc def ghi jkl mno pqrs tuv wxyz'), () => {});
  while (!messages.length) await new Promise((resolve) => setTimeout(resolve, 5));
  t.mock.method(Machine, 'restore', () => assert.fail('the game was copied into this worker'));
  t.mock.method(machine, 'advance', () => assert.fail('the game was played on'));
  input.checkWhenQuiet(machine, 0, performance.now() + 5000);
  input.checkWhenQuiet(machine, 0, performance.now() + 60_000);
  assert.deepEqual(jobs, ['start', 'look']);
  input.noteKey(50, true);
  input.close();
  assert.deepEqual(jobs, ['start', 'look', 'stop', 'terminated']);
});

test('a copy of the memory leaves out empty pages and nothing else', () => {
  const memory = new Uint8Array(12 * PAGE);
  for (let page = 0; page < 12; page++) if (page % 3) memory[page * PAGE + ((page * 997) % PAGE)] = page;
  memory[6 * PAGE - 1] = 1;
  const packed = packMemory(memory);
  assert.ok(packed.length < 9 * PAGE);
  const unpacked = new Uint8Array(memory.length);
  unpackIntoZeros({ width: 0, height: 0, h: 0n, px: 0, sound: 0, memory: packed }, unpacked);
  assert.deepEqual(unpacked, memory);
});
