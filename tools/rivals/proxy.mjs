// An HTTP proxy that gives every emulator the same line (20 Mbit/s down, 50 ms there and back)
// and counts what comes in over it, whatever a page loads and from wherever.
import http from 'node:http';
import net from 'node:net';
export async function proxy({ rate = 20e6 / 8, delay = 50 } = {}) {
  const seen = { bytes: 0, last: 0 };
  let free = 0; // when the line has carried all it was given
  const carry = (from, to) => {
    from.on('data', (d) => {
      seen.bytes += d.length; seen.last = Date.now();
      const now = performance.now();
      free = Math.max(free, now) + d.length / rate * 1000;
      from.pause(); // no more is taken in than the line can carry
      setTimeout(() => from.resume(), free - now);
      setTimeout(() => to.destroyed || to.write(d), free - now + delay / 2);
    });
    from.on('end', () => setTimeout(() => to.end(), Math.max(free - performance.now(), 0) + delay / 2 + 5));
  };
  const up = (from, to) => { from.on('data', (d) => setTimeout(() => to.destroyed || to.write(d), delay / 2)); from.on('end', () => setTimeout(() => to.end(), delay / 2)); };
  const quiet = (...s) => s.forEach((x) => x.on('error', () => s.forEach((y) => y.destroy())));
  const server = http.createServer((q, a) => {
    const u = new URL(q.url);
    const r = http.request({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: q.method, headers: q.headers }, (s) => {
      setTimeout(() => { a.writeHead(s.statusCode, s.headers); carry(s, a); }, delay);
    });
    r.on('error', () => a.destroy()); q.pipe(r);
  });
  server.on('connect', (q, client, head) => {
    const i = q.url.lastIndexOf(':'), s = net.connect(+q.url.slice(i + 1), q.url.slice(0, i), () => {
      setTimeout(() => client.write('HTTP/1.1 200 OK\r\n\r\n'), delay);
      if (head.length) s.write(head);
      carry(s, client); up(client, s);
    });
    quiet(client, s);
  });
  await new Promise((f) => server.listen(0, '127.0.0.1', f));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => { server.closeAllConnections(); server.close(); } };
}
