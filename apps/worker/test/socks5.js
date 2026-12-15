// Minimal SOCKS5 server with username/password auth (RFC 1928/1929), for tests only.
import net from 'node:net';

export function startSocks5({ username, password }) {
  const log = { connects: [], authFailures: 0 };
  const server = net.createServer((client) => {
    client.once('data', (greet) => {
      if (greet[0] !== 5) return client.destroy();
      client.write(Buffer.from([5, 2])); // username/password
      client.once('data', (auth) => {
        const ulen = auth[1];
        const u = auth.subarray(2, 2 + ulen).toString();
        const p = auth.subarray(3 + ulen, 3 + ulen + auth[2 + ulen]).toString();
        if (u !== username || p !== password) {
          log.authFailures++;
          client.end(Buffer.from([1, 1]));
          return;
        }
        client.write(Buffer.from([1, 0]));
        client.once('data', (req) => {
          let host, off;
          if (req[3] === 1) { host = [...req.subarray(4, 8)].join('.'); off = 8; }
          else if (req[3] === 3) { host = req.subarray(5, 5 + req[4]).toString(); off = 5 + req[4]; }
          else return client.destroy();
          const port = req.readUInt16BE(off);
          log.connects.push(`${host}:${port}`);
          const up = net.connect(port, host, () => {
            client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
            client.pipe(up).pipe(client);
          });
          up.on('error', () => client.destroy());
          client.on('error', () => up.destroy());
        });
      });
    });
    client.on('error', () => {});
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, log, port: server.address().port })));
}
