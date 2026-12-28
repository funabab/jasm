import { STYLE_SHEET } from '../built/style-sheet.ts';

let sheet: CSSStyleSheet | null = null;

export function adoptStyles(element: Element): void {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE_SHEET);
  }
  const page = element.getRootNode();
  const owner = page instanceof ShadowRoot ? page : document;
  if (!owner.adoptedStyleSheets.includes(sheet)) owner.adoptedStyleSheets = [sheet, ...owner.adoptedStyleSheets];
}
