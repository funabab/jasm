import type { ImagePixels, PhoneScreenImage } from './phone-screen-state.ts';

export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | null)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children.filter((child) => child != null));
  return element;
}

export function createButton(className: string, onClick: () => void, ...children: (Node | null)[]): HTMLButtonElement {
  const button = createElement('button', className, ...children);
  button.type = 'button';
  button.onclick = onClick;
  return button;
}

export function setIfChanged<E extends Element, K extends keyof E>(element: E, property: K, value: E[K]): void {
  if (element[property] !== value) element[property] = value;
}

export function setAttributeIfChanged(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

export class PhoneImages {
  private readonly images = new Map<number, ImagePixels>();
  private readonly shownOnCanvas = new WeakMap<Node, ImagePixels>();

  add(images: [number, ImagePixels][]): void {
    for (const [id, pixels] of images) this.images.set(id, pixels);
  }

  clear(): void {
    this.images.clear();
  }

  showIn(box: HTMLElement, image: PhoneScreenImage | undefined): void {
    box.hidden = !image;
    if (!image) {
      box.replaceChildren();
      return;
    }
    const pixels = this.images.get(image[0]);
    if (!pixels || (box.firstChild && this.shownOnCanvas.get(box.firstChild) === pixels)) return;
    const { width, height, rgba } = pixels;
    const canvas = createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.style.setProperty('--iw', String(width));
    canvas.setAttribute('aria-hidden', 'true');
    if (width && height) canvas.getContext('2d')?.putImageData(new ImageData(rgba, width, height), 0, 0);
    this.shownOnCanvas.set(canvas, pixels);
    box.replaceChildren(canvas);
  }
}
