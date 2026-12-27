// An HTTP proxy that gives every emulator the same line (20 Mbit/s down, 50 ms there and back)
// and counts what comes in over it, whatever a page loads and from wherever.
import http from 'node:http';
import net from 'node:net';
import type { Duplex, Readable, Writable } from 'node:stream';
import { must } from '../lib/args.ts';
/** `url` is where it listens. `seen`: how many bytes came in, and when the last did. */
export interface Line {
  url: string;
  seen: { bytes: number; last: number };
  close(): void;
}
export async function proxy({ rate = 20e6 / 8, delay = 50 } = {}): Promise<Line> {
  const seen = { bytes: 0, last: 0 };
  let free = 0; // when the line has carried all it was given
  /** Hands on what `from` gives, in order, each piece `when()` milliseconds from now at the earliest. */
  const pass = (from: Readable, to: Writable, when: (d: Buffer | null) => number) => {
    const queue: [at: number, d: Buffer | null][] = [];
    let timer: NodeJS.Timeout | null = null;
    const pump = () => {
      timer = null;
      let next = queue[0];
      while (next && next[0] <= performance.now() + 0.5) {
        const [, d] = next;
        queue.shift();
        if (!to.destroyed) {
          if (d) to.write(d);
          else to.end();
        }
        next = queue[0];
      }
      if (next) timer = setTimeout(pump, Math.max(next[0] - performance.now(), 1));
    };
    const put = (d: Buffer | null) => {
      const at = performance.now() + when(d);
      queue.push([Math.max(at, queue.at(-1)?.[0] ?? 0), d]);
      timer ??= setTimeout(pump, 0);
    };
    from.on('data', put);
    from.on('end', () => put(null));
  };
  const carry = (from: Readable, to: Writable) =>
    pass(from, to, (d) => {
      const now = performance.now();
      if (!d) return delay / 2;
      seen.bytes += d.length;
      seen.last = Date.now();
      free = Math.max(free, now) + (d.length / rate) * 1000;
      if (free - now > 100) {
        from.pause();
        setTimeout(() => from.resume(), free - now - 50);
      } // no more is taken in than the line can carry
      return free - now + delay / 2;
    });
  const up = (from: Readable, to: Writable) => pass(from, to, () => delay / 2);
  const quiet = (...s: Duplex[]) => s.forEach((x) => x.on('error', () => s.forEach((y) => y.destroy())));
  const server = http.createServer((q, a) => {
    const u = new URL(must(q.url, 'an address'));
    const r = http.request(
      { host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: q.method, headers: q.headers },
      (s) => {
        setTimeout(() => {
          a.writeHead(must(s.statusCode, 'a status'), s.headers);
          carry(s, a);
        }, delay);
      },
    );
    r.on('error', () => a.destroy());
    q.pipe(r);
  });
  server.on('connect', (q, client, head) => {
    const to = must(q.url, 'an address');
    const i = to.lastIndexOf(':');
    const s = net.connect(+to.slice(i + 1), to.slice(0, i), () => {
      setTimeout(() => client.write('HTTP/1.1 200 OK\r\n\r\n'), delay);
      if (head.length) s.write(head);
      carry(s, client);
      up(client, s);
    });
    quiet(client, s);
  });
  await new Promise<void>((f) => server.listen(0, '127.0.0.1', f));
  const at = server.address();
  if (!at || typeof at === 'string') throw new Error('the proxy has no port');
  return {
    url: `http://127.0.0.1:${at.port}`,
    seen,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
