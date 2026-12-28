import { createServer } from 'node:https';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';

// D12-TRANSITION-FINAL-R02 (Phase D): a local TLS front so a browser (WebKit in particular, which refuses Secure cookies over plain http) reaches the
// production-mode web server over HTTPS. Disposable certificate supplied by the caller; the Host header is preserved so Server Action origin checks hold.
const [, , listen = '3443', target = '3000'] = process.argv;
const key = readFileSync(process.env.W4_TLS_KEY ?? 'w4-key.pem');
const cert = readFileSync(process.env.W4_TLS_CERT ?? 'w4-cert.pem');

createServer({ key, cert }, (incoming, outgoing) => {
  if (incoming.url === '/__tls-front/health') { outgoing.writeHead(200).end('ok'); return; }
  const upstream = request({ host: '127.0.0.1', port: Number(target), method: incoming.method, path: incoming.url, headers: { ...incoming.headers, 'x-forwarded-proto': 'https' } }, (res) => {
    outgoing.writeHead(res.statusCode ?? 502, res.headers);
    res.pipe(outgoing);
  });
  upstream.on('error', () => { outgoing.writeHead(502).end(); });
  incoming.pipe(upstream);
}).listen(Number(listen), '127.0.0.1');
