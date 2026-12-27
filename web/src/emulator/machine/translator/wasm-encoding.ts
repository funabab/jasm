export const WASM_HEADER = [0, 97, 115, 109, 1, 0, 0, 0];
export const SECTION_TYPES = 1;
export const SECTION_IMPORTS = 2;
export const SECTION_FUNCTIONS = 3;
export const SECTION_EXPORTS = 7;
export const SECTION_CODE = 10;

export function appendUnsigned(out: number[], value: number): void {
  value >>>= 0;
  while (value > 127) {
    out.push((value & 127) | 128);
    value >>>= 7;
  }
  out.push(value);
}

export function appendSigned(out: number[], value: number): void {
  value |= 0;
  for (;;) {
    const bits = value & 127;
    value >>= 7;
    if ((value === 0 && !(bits & 64)) || (value === -1 && bits & 64)) {
      out.push(bits);
      return;
    }
    out.push(bits | 128);
  }
}

export function appendSignedBig(out: number[], value: bigint): void {
  for (;;) {
    const bits = Number(value & 127n);
    value >>= 7n;
    if ((value === 0n && !(bits & 64)) || (value === -1n && bits & 64)) {
      out.push(bits);
      return;
    }
    out.push(bits | 128);
  }
}

export function appendAll(out: number[], more: number[]): void {
  for (let i = 0; i < more.length; i++) out.push(more[i]!);
}

export function appendSection(out: number[], id: number, content: number[]): void {
  out.push(id);
  appendUnsigned(out, content.length);
  appendAll(out, content);
}

export const encodeName = (name: string): number[] => [name.length, ...new TextEncoder().encode(name)];
