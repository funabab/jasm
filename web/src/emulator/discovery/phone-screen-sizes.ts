import type { Pair } from '../player/rotation.ts';

export const DEFAULT_SCREEN: Pair = [240, 320];

export const PHONE_SCREENS = [
  '96x65',
  '101x80',
  '120x160',
  '128x96',
  '128x128',
  '128x149',
  '128x160',
  '130x130',
  '132x176',
  '176x144',
  '176x182',
  '176x204',
  '176x208',
  '176x220',
  '208x208',
  '208x320',
  '220x176',
  '240x260',
  '240x298',
  '240x320',
  '240x400',
  '240x432',
  '320x240',
  '320x480',
  '352x416',
  '360x480',
  '360x640',
  '400x240',
  '480x320',
  '480x800',
  '640x360',
];

export function parseSize(text: string): Pair | undefined {
  const [width = 0, height = 0] = text.split('x').map(Number);
  return width > 0 && height > 0 ? [width, height] : undefined;
}

export const formatSize = ([width, height]: Pair): string => `${width}x${height}`;
