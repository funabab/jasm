// What a browser gets of a script that stands in web/ as TypeScript: the same lines without the types,
// so that the small servers here can hand out one module as it is. Node does the same for its own imports.
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

/** The bytes of a file as a browser is to have it. */
export const plain = (file: string): Buffer =>
  /\.m?ts$/.test(file) ? Buffer.from(stripTypeScriptTypes(fs.readFileSync(file, 'utf8'))) : fs.readFileSync(file);
