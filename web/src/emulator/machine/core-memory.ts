import type { Bytes } from '../../shared/bytes.ts';
import { isAbi, type Abi } from './abi.ts';

const ALIGNMENT = 16;
const NO_ADDRESS = 8;

export const decodeText = (bytes: Bytes): string => new TextDecoder().decode(bytes);

export class CoreMemory {
  readonly core: Abi;

  constructor(module: WebAssembly.Module) {
    const { exports } = new WebAssembly.Instance(module, {});
    if (!isAbi(exports)) throw new Error('this module is not the emulator');
    this.core = exports;
    exports.__wasm_call_ctors();
  }

  get buffer(): ArrayBuffer {
    const { buffer } = this.core.memory;
    if (!(buffer instanceof ArrayBuffer)) throw new Error('its memory is shared');
    return buffer;
  }

  allocate(size: number): number {
    return this.core.blood_alloc(size, ALIGNMENT);
  }

  bytesAt(address: number, size: number): Bytes {
    return new Uint8Array(this.buffer, address, size);
  }

  lend<T>(data: ArrayBuffer | ArrayBufferView | null | undefined, use: (address: number, size: number) => T): T {
    if (!data?.byteLength) return use(NO_ADDRESS, 0);
    const size = data.byteLength;
    const address = this.allocate(size);
    this.bytesAt(address, size).set(
      ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, size) : new Uint8Array(data),
    );
    try {
      return use(address, size);
    } finally {
      this.core.blood_free(address, size);
    }
  }

  collect(write: (address: number, room: number) => number, room = 256): Bytes {
    for (;;) {
      const address = this.allocate(room);
      const size = write(address, room) >>> 0;
      const written = size <= room ? this.bytesAt(address, size).slice() : null;
      this.core.blood_free(address, room);
      if (written) return written;
      room = size;
    }
  }
}
