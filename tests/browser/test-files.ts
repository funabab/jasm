import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inRoot } from '../../tools/lib/paths.ts';

const END_OF_DIRECTORY_COMMENT = 2;

const fingerprintOf = (file: Buffer) =>
  createHash('sha256').update(file).digest().subarray(0, 16).toString('base64url');

function withZipComment(jar: Buffer): Buffer {
  const longer = Buffer.concat([jar, Buffer.from('.')]);
  longer.writeUInt16LE(1, jar.length - END_OF_DIRECTORY_COMMENT);
  return longer;
}

export const README: string = inRoot('README.md');
export const RED_ROUTE_JAR: string = inRoot('web/demo/red-route.jar');
export const PHONE_SCREENS_JAR: string = inRoot('.blood/screens.jar');
export const NAME_ENTRY_JAR: string = inRoot('.blood/letters.jar');

export const redRoute: Buffer = readFileSync(RED_ROUTE_JAR);
export const redRouteFingerprint: string = fingerprintOf(redRoute);
export const otherRedRoute: Buffer = withZipComment(redRoute);
export const otherRedRouteFingerprint: string = fingerprintOf(otherRedRoute);
export const tamperedRedRoute: Buffer = Buffer.concat([redRoute.subarray(0, -1), Buffer.from([1])]);
