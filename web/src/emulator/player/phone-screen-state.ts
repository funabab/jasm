import { isNumber, isRecord, isString } from '../../shared/guards.ts';

export type PhoneScreenImage = [id: number, width: number, height: number];
export interface PhoneScreenRow {
  on?: number;
  text?: string;
  image?: PhoneScreenImage;
}
export interface PhoneScreenItem {
  kind: 'text' | 'image' | 'field' | 'choice' | 'gauge' | 'date' | 'space';
  label?: string;
  commands?: string[];
  place?: number;
  text?: string;
  image?: PhoneScreenImage;
  max?: number;
  rule?: number;
  type?: number;
  row?: number;
  rows?: PhoneScreenRow[];
  value?: number;
  live?: number;
  mode?: number;
  time?: number;
  height?: number;
}
export interface PhoneScreen {
  id: number;
  kind: 'form' | 'list' | 'text' | 'alert' | 'canvas';
  title?: string;
  ticker?: string;
  focus?: number;
  commands?: string[];
  back?: number;
  menu?: number;
  text?: string;
  image?: PhoneScreenImage;
  items?: PhoneScreenItem[];
}
export interface PhoneScreenAction {
  id: number;
  what: number;
  item: number;
  value: number;
  text?: string;
  textRevision?: number;
}
export interface ImagePixels {
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

export const isPhoneScreen = (v: unknown): v is PhoneScreen => isRecord(v) && isNumber(v.id) && isString(v.kind);

export function imagesOf(screen: PhoneScreen): PhoneScreenImage[] {
  const images = [screen.image];
  for (const item of screen.items ?? []) images.push(item.image, ...(item.rows ?? []).map((row) => row.image));
  return images.filter((image) => image !== undefined);
}

export const TEXT_RULE_MASK = 0xffff;
export const TEXT_IS_SECRET = 0x10000;
export const TEXT_IS_FIXED = 0x20000;
export const TextRule = { email: 1, numeric: 2, phone: 3, url: 4, decimal: 5 } as const;

export const PhoneScreenEvent = {
  focus: 0,
  command: 1,
  text: 2,
  pick: 3,
  unpick: 4,
  gauge: 5,
  date: 6,
  close: 7,
} as const;
