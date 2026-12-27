import { isArrayBuffer, isBlob, isRecord, isString } from '../../shared/guards.ts';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!isRecord(v)) return false;
  const prototype: unknown = Object.getPrototypeOf(v);
  return prototype === Object.prototype || prototype === null;
}

const packBlob = async (blob: Blob) => ({ blob: blob.type, bytes: await blob.arrayBuffer() });

const unpackBlob = (v: unknown): unknown =>
  isRecord(v) && isArrayBuffer(v.bytes) && isString(v.blob) ? new Blob([v.bytes], { type: v.blob }) : v;

export async function packBlobs(value: unknown): Promise<unknown> {
  if (isBlob(value)) return packBlob(value);
  if (!isPlainObject(value) || !Object.values(value).some(isBlob)) return value;
  const packed: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(value)) packed[name] = isBlob(field) ? await packBlob(field) : field;
  return packed;
}

export function unpackBlobs(value: unknown): unknown {
  const unpacked = unpackBlob(value);
  if (unpacked !== value || !isPlainObject(value)) return unpacked;
  for (const [name, field] of Object.entries(value)) value[name] = unpackBlob(field);
  return value;
}
