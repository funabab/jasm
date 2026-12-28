import { isString, recordOf } from '../../../web/src/shared/guards.ts';

export interface Look {
  scheme?: string;
  color?: string;
  font?: string;
  accent?: string;
  radius?: string;
  css?: string;
}

const LARGEST_RADIUS = 40;
const SCHEMES = new Set(['light', 'dark', 'light dark']);

export const isLook = recordOf<Look>(
  {},
  { scheme: isString, color: isString, font: isString, accent: isString, radius: isString, css: isString },
);

export function lookFromAddress(address: URLSearchParams): Look {
  const theme = address.get('theme');
  const radius = Number(address.get('radius') ?? NaN);
  return {
    scheme: theme === 'dark' ? 'dark' : theme === 'auto' ? 'light dark' : 'light',
    accent: address.get('accent') ?? undefined,
    radius: radius >= 0 && radius <= LARGEST_RADIUS ? `${radius}px` : undefined,
  };
}

export function wearLook({ scheme, color, font, accent, radius, css }: Look, player: HTMLElement): void {
  const { style } = document.documentElement;
  if (scheme && SCHEMES.has(scheme)) style.colorScheme = scheme;
  style.color = color ?? 'CanvasText';
  if (font) style.fontFamily = font;
  if (accent && CSS.supports('color', accent)) player.style.setProperty('--jasm-accent', accent);
  if (radius) player.style.setProperty('--jasm-radius', radius);
  if (css === undefined) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
