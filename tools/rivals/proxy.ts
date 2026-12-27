import http from 'node:http';
import net from 'node:net';
import type { Duplex, Readable, Writable } from 'node:stream';
import { must } from '../lib/args.ts';

interface SlowLine {
  url: string;
  received: { bytes: number };
  close(): void;
}

const BYTES_PER_SECOND = 20e6 / 8;
const ROUND_TRIP_MS = 50;
const MOST_WAITING_MS = 100;

function passOnLater(from: Readable, to: Writable, delayOf: (piece: Buffer | null) => number): void {
  const queue: { due: number; piece: Buffer | null }[] = [];
  let timer: NodeJS.Timeout | null = null;
  const sendDue = () => {
    timer = null;
    for (let next = queue[0]; next && next.due <= performance.now() + 0.5; next = queue[0]) {
      queue.shift();
      if (to.destroyed) continue;
      if (next.piece) to.write(next.piece);
      else to.end();
    }
    if (queue[0]) timer = setTimeout(sendDue, Math.max(queue[0].due - performance.now(), 1));
  };
  const enqueue = (piece: Buffer | null) => {
    const due = Math.max(performance.now() + delayOf(piece), queue.at(-1)?.due ?? 0);
    queue.push({ due, piece });
    timer ??= setTimeout(sendDue, 0);
  };
  from.on('data', enqueue);
  from.on('end', () => enqueue(null));
}

const sendUp = (from: Readable, to: Writable): void => passOnLater(from, to, () => ROUND_TRIP_MS / 2);

function destroyAllOnError(...streams: Duplex[]): void {
  for (const stream of streams) stream.on('error', () => streams.forEach((other) => other.destroy()));
}

export async function startSlowProxy(): Promise<SlowLine> {
  const received = { bytes: 0 };
  let lineIsFreeAt = 0;
  const sendDown = (from: Readable, to: Writable) =>
    passOnLater(from, to, (piece) => {
      if (!piece) return ROUND_TRIP_MS / 2;
      const now = performance.now();
      received.bytes += piece.length;
      lineIsFreeAt = Math.max(lineIsFreeAt, now) + (piece.length / BYTES_PER_SECOND) * 1000;
      const waiting = lineIsFreeAt - now;
      if (waiting > MOST_WAITING_MS) {
        from.pause();
        setTimeout(() => from.resume(), waiting - MOST_WAITING_MS / 2);
      }
      return waiting + ROUND_TRIP_MS / 2;
    });

  const server = http.createServer((request, response) => {
    const { hostname, port, pathname, search } = new URL(must(request.url, 'an address'));
    const { method, headers } = request;
    const onward = http.request(
      { host: hostname, port: port || 80, path: pathname + search, method, headers },
      (answer) => {
        setTimeout(() => {
          response.writeHead(must(answer.statusCode, 'a status'), answer.headers);
          sendDown(answer, response);
        }, ROUND_TRIP_MS);
      },
    );
    onward.on('error', () => response.destroy());
    request.pipe(onward);
  });
  server.on('connect', (request, client, firstBytes) => {
    const address = must(request.url, 'an address');
    const colon = address.lastIndexOf(':');
    const remote = net.connect(+address.slice(colon + 1), address.slice(0, colon), () => {
      setTimeout(() => client.write('HTTP/1.1 200 OK\r\n\r\n'), ROUND_TRIP_MS);
      if (firstBytes.length) remote.write(firstBytes);
      sendDown(remote, client);
      sendUp(client, remote);
    });
    destroyAllOnError(client, remote);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('the proxy has no port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    received,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
