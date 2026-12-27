// What is on the phone's own screen, as the core tells it (docs/ports.md, "The phone's own screens").
import { isNumber, isRecord, isText } from '../../shared/guards.ts';

/** An image a screen names: its number, width and height. */
export type FaceImage = [number, number, number];
export interface FaceRow {
  on?: number;
  text?: string;
  image?: FaceImage;
}
export interface FaceItem {
  kind: 'text' | 'image' | 'field' | 'choice' | 'gauge' | 'date' | 'space';
  label?: string;
  commands?: string[];
  /** 1 left, 2 right, 3 centre. */
  place?: number;
  text?: string;
  image?: FaceImage;
  max?: number;
  rule?: number;
  type?: number;
  row?: number;
  rows?: FaceRow[];
  value?: number;
  live?: number;
  mode?: number;
  time?: number;
  height?: number;
}
export interface Face {
  id: number;
  kind: 'form' | 'list' | 'text' | 'alert' | 'canvas';
  title?: string;
  ticker?: string;
  focus?: number;
  commands?: string[];
  back?: number;
  menu?: number;
  text?: string;
  image?: FaceImage;
  items?: FaceItem[];
}
/** What the player did on it: `what` is one of the numbers in docs/ports.md. */
export interface Deed {
  id: number;
  what: number;
  item: number;
  value: number;
  /** What was written, and which writing this is, so that an older answer is known. */
  text?: string;
  n?: number;
}
/** The core made it, and this build of the core (abi.ts), so a look at the outside will do. */
export const isFace = (v: unknown): v is Face => isRecord(v) && isNumber(v.id) && isText(v.kind);
/** Every image a screen names. */
export function imagesOf(f: Face): FaceImage[] {
  const all = [f.image];
  for (const i of f.items ?? []) all.push(i.image, ...(i.rows ?? []).map((r) => r.image));
  return all.filter((x) => x !== undefined);
}
/** The pixels of an image, red first. */
export interface Pixels {
  w: number;
  h: number;
  px: Uint8ClampedArray<ArrayBuffer>;
}
