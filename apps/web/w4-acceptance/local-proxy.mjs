import { createServer, request } from 'node:http';
import { existsSync } from 'node:fs';

// The disposable API applies its global per-address floor (300 requests per 60 s) to everything this proxy forwards, and
// every browser in the suite arrives from this one address. The proxy therefore reports how many API requests it forwarded
// in the last 60 s, so a test can wait for the window to drain instead of starting inside another test's burst.
const WINDOW_MS = 60_000;
const forwarded = [];
const recent = () => {
  const cutoff = Date.now() - WINDOW_MS;
  while (forwarded.length > 0 && forwarded[0] <= cutoff) forwarded.shift();
  return forwarded.length;
};

createServer((incoming, outgoing) => {
  if (incoming.method === 'GET' && incoming.url === '/__w4/budget') {
    outgoing.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    outgoing.end(JSON.stringify({ recent: recent(), windowMs: WINDOW_MS }));
    return;
  }
  if ((incoming.url ?? '').startsWith('/api/')) forwarded.push(Date.now());
  // Only the local synthetic Messages read may receive a fault.
  if (incoming.method === 'GET' &&
      /^\/api\/v1\/messaging\/me\/conversations\/[^/]+\/messages\?/.test(incoming.url ?? '') &&
      existsSync('test-results/w4-unavailable')) {
    outgoing.writeHead(503, { 'Content-Type': 'application/json' });
    outgoing.end(JSON.stringify({ success: false, error: { code: 'W4_FIXTURE', message: 'Synthetic outage' } }));
    return;
  }
  const upstream = request({
    hostname: '127.0.0.1', port: 8787, path: incoming.url,
    method: incoming.method, headers: incoming.headers,
  }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  upstream.on('error', () => {
    outgoing.writeHead(502);
    outgoing.end();
  });
  incoming.pipe(upstream);
}).listen(8788, '127.0.0.1');
