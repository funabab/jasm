import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { inRoot } from '../../tools/lib/paths.ts';
import { localeOf } from '../../web/src/emulator/machine/locale.ts';

function zipDirectory(...fileNames: string[]): ArrayBuffer {
  const entries = fileNames.map((fileName) => {
    const name = Buffer.from(fileName);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50);
    header.writeUInt16LE(name.length, 28);
    return Buffer.concat([header, name]);
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(fileNames.length, 10);
  const { buffer, byteOffset, length } = Buffer.concat([...entries, end]);
  return buffer.slice(byteOffset, byteOffset + length);
}

test('a game is told the language it knows', () => {
  assert.equal(localeOf(zipDirectory('a.class'), 'de'), 'de-DE');
  assert.equal(localeOf(zipDirectory('lang.de', 'lang.es-ES'), 'de'), 'de');
  assert.equal(localeOf(zipDirectory('lang.de', 'lang.es-ES'), 'es-MX'), 'es-ES');
  assert.equal(localeOf(zipDirectory('lang.de'), 'de-AT'), 'de');
  assert.equal(localeOf(zipDirectory('lang.pt-PT'), 'pt-BR'), 'pt-PT');
  assert.equal(localeOf(zipDirectory('lang.de'), 'fr'), 'fr-FR');
  assert.equal(localeOf(new ArrayBuffer(3), 'pt-BR'), 'pt-BR');
  assert.equal(localeOf(zipDirectory(), '!!'), 'en-US');
});

test('Red Route is a JAR that can be read', () => {
  const { buffer, byteOffset, length } = fs.readFileSync(inRoot('web/demo/red-route.jar'));
  assert.equal(localeOf(buffer.slice(byteOffset, byteOffset + length), 'it'), 'it-IT');
});
