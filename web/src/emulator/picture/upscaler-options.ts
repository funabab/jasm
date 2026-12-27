export type UpscalerId = 'scalefx' | 'xbr' | 'artcnn' | 'superxbr' | 'omniscale' | 'crisp' | 'lcd' | 'pixels';

export interface UpscalerInfo {
  id: UpscalerId;
  name: string;
  by?: string;
  short: string;
}

export const UPSCALER_OPTIONS: readonly [UpscalerInfo, ...UpscalerInfo[]] = [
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

export const DEFAULT_UPSCALER = UPSCALER_OPTIONS[0].id;
export const findUpscaler = (id: unknown): UpscalerInfo | undefined =>
  UPSCALER_OPTIONS.find((option) => option.id === id);

export const toUpscalerId = (id: unknown): UpscalerId => findUpscaler(id)?.id ?? DEFAULT_UPSCALER;
