import { isNumber, isRecord } from '../../web/src/shared/guards.ts';

type Event = Record<string, unknown>;
interface Waiting {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

export class DevTools {
  readonly #socket: WebSocket;
  readonly #waiting = new Map<number, Waiting>();
  readonly #listeners: ((event: Event) => void)[] = [];
  #lastId = 0;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.onmessage = ({ data }: MessageEvent<unknown>) => this.#receive(JSON.parse(String(data)));
  }

  static async connect(url: string): Promise<DevTools> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error('no connection to Chrome'));
    });
    return new DevTools(socket);
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<unknown> {
    const id = ++this.#lastId;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  onEvent(listen: (event: Event) => void): void {
    this.#listeners.push(listen);
  }

  close(): void {
    this.#socket.close();
  }

  #receive(message: unknown): void {
    if (!isRecord(message)) return;
    if (!isNumber(message.id)) {
      for (const listen of this.#listeners) listen(message);
      return;
    }
    const waiting = this.#waiting.get(message.id);
    this.#waiting.delete(message.id);
    if (message.error)
      waiting?.reject(new Error(isRecord(message.error) ? String(message.error.message) : 'Chrome refused'));
    else waiting?.resolve(message.result);
  }
}
