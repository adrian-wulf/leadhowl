import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { checkProxy } from '../src/proxynet.js';
import { startSocks5 } from '../../worker/test/socks5.js';

// Target answering 204, an HTTP CONNECT proxy that wants Basic auth, and a SOCKS5 proxy.
const target = http.createServer((req, res) => { res.statusCode = 204; res.end(); });
await new Promise((r) => target.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${target.address().port}/generate_204`;

const AUTH = 'Basic ' + Buffer.from('user:pa:ss').toString('base64');
const httpProxy = http.createServer();
httpProxy.on('connect', (req, sock) => {
  if (req.headers['proxy-authorization'] !== AUTH) return sock.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
  const [host, port] = req.url.split(':');
  const up = net.connect(Number(port), host, () => { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); up.pipe(sock).pipe(up); });
  up.on('error', () => sock.destroy());
});
await new Promise((r) => httpProxy.listen(0, '127.0.0.1', r));
const socks = await startSocks5({ username: 'u', password: 'p' });
after(() => { target.close(); httpProxy.close(); socks.server.close(); });

const hp = { scheme: 'http', host: '127.0.0.1', port: httpProxy.address().port, username: 'user', password: 'pa:ss' };

test('a working HTTP proxy with a password passes and reports latency', async () => {
  const r = await checkProxy(hp, { url });
  assert.equal(r.ok, true, r.error);
  assert.equal(typeof r.ms, 'number');
});

test('a wrong password and a dead proxy fail with a reason', async () => {
  const bad = await checkProxy({ ...hp, password: 'nope' }, { url });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /407/);
  const dead = await checkProxy({ scheme: 'http', host: '127.0.0.1', port: 1, username: null, password: null }, { url, timeoutMs: 3000 });
  assert.equal(dead.ok, false);
  assert.ok(dead.error);
});

test('SOCKS5 with a password is checked too', async () => {
  const sp = { scheme: 'socks5', host: '127.0.0.1', port: socks.port, username: 'u', password: 'p' };
  assert.equal((await checkProxy(sp, { url })).ok, true);
  assert.equal((await checkProxy({ ...sp, password: 'x' }, { url, timeoutMs: 3000 })).ok, false);
});
