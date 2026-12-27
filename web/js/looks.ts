// The ways to draw a small picture large, best first. The player's settings and the landing page
// both read this list; upscalers.ts holds the shaders, by the same names.
export type Look = 'scalefx' | 'xbr' | 'artcnn' | 'superxbr' | 'omniscale' | 'crisp' | 'lcd' | 'pixels';
export interface LookInfo {
  id: Look;
  name: string;
  by?: string;
  short: string;
}
export const LOOKS: readonly [LookInfo, ...LookInfo[]] = [
  {
    id: 'scalefx',
    name: 'ScaleFX-Hybrid',
    by: 'Sp00kyFox',
    short: 'Redraws outlines at three times the size and leaves flat colour as it was.',
  },
  {
    id: 'xbr',
    name: 'xBR',
    by: 'Hyllian',
    short: 'Finds the edges between colours and redraws them as straight lines and curves.',
  },
  {
    id: 'artcnn',
    name: 'ArtCNN',
    by: 'Artoriuz',
    short:
      'A small neural network trained on drawn art. Best on shaded sprites and portraits, and the most work for a phone.',
  },
  {
    id: 'superxbr',
    name: 'Super-xBR',
    by: 'Hyllian',
    short: 'Softer than xBR: it blends along each edge, which suits photographs and smooth shading.',
  },
  {
    id: 'omniscale',
    name: 'OmniScale',
    by: 'Lior Halphon',
    short: 'Rounds the corners of pixels in a single step. From the SameBoy emulator.',
  },
  {
    id: 'crisp',
    name: 'Smooth',
    short:
      'Sharp squares of an even size. Where they do not fit your screen exactly, their edges are blended over one pixel.',
  },
  { id: 'lcd', name: 'LCD', short: 'The stripes and the grid of a phone’s own screen, seen close up.' },
  {
    id: 'pixels',
    name: 'None (Pixels)',
    short:
      'The pixels the game drew. Where they do not fit your screen exactly, some come out a pixel wider than others.',
  },
];
export const FIRST = LOOKS[0].id;
export const named = (id: unknown): LookInfo | undefined => LOOKS.find((l) => l.id === id);
/** A look this version has; settings kept from an earlier one may name another. */
export const known = (id: unknown): Look => named(id)?.id ?? FIRST;
