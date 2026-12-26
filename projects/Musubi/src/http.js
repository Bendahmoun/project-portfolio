import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { BridgeError } from './paths.js';

export function createDashboard(engine, publicDir, onShutdown, settings, mobile) {
  const token = randomBytes(32).toString('hex');
  const server = http.createServer(async (request, response) => {
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    response.setHeader('cache-control', 'no-store');
    const json = (status, value) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(value)); };
    try {
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.socket.remoteAddress)) throw new BridgeError('Manage this bridge locally on the PC.', 403);
      const url = new URL(request.url, `http://${request.headers.host}`);
      if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || Number(url.port) !== server.address().port) throw new BridgeError('Use the bridge’s localhost address.', 403);
      if (request.headers.origin && request.headers.origin !== url.origin) throw new BridgeError('Cross-origin access is disabled.', 403);
      if (request.headers['sec-fetch-site'] === 'cross-site') throw new BridgeError('Cross-site access is disabled.', 403);
      const route = url.pathname;
      if (request.method === 'GET' && route === '/api/bootstrap') return json(200, { token });
      if (route.startsWith('/api/')) {
        const received = request.headers['x-bridge-token'];
        if (typeof received !== 'string' || !/^[a-f0-9]{64}$/u.test(received) || !timingSafeEqual(Buffer.from(received), Buffer.from(token))) throw new BridgeError('Reload the local bridge page to authorize this session.', 401);
        let body;
        if (['POST','PATCH'].includes(request.method)) {
          if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) throw new BridgeError('Use a JSON request body.', 415);
          let length = 0; const chunks = [];
          for await (const chunk of request) { length += chunk.length; if (length > 30_000) throw new BridgeError('Request too large.', 413); chunks.push(chunk); }
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new BridgeError('Invalid JSON.'); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BridgeError('Use a JSON object.');
        }
        if (mobile && route === '/api/mobile' && request.method === 'GET') return json(200, await mobile.snapshot());
        if (mobile && route === '/api/mobile' && request.method === 'POST') return json(200, await mobile.configure(body));
        if (mobile && route === '/api/mobile/pair' && request.method === 'POST') return json(201, mobile.pair(body));
        if (mobile && route === '/api/mobile/revoke' && request.method === 'POST') return json(200, await mobile.revoke(body));
        if (route === '/api/status' && request.method === 'GET') return json(200, await engine.snapshot());
        if (route === '/api/settings' && request.method === 'GET' && settings) return json(200, await settings.snapshot());
        if (route === '/api/settings' && request.method === 'POST' && settings) return json(200, await settings.set(body));
        if (route === '/api/shutdown' && request.method === 'POST' && onShutdown) {
          response.once('finish', onShutdown);
          return json(200, { stopping: true });
        }
        if (route === '/api/devices' && request.method === 'POST') return json(201, await engine.addDevice(body));
        if (route === '/api/devices/revoke' && request.method === 'POST') return json(200, await engine.removeDevice(body));
        if (route === '/api/folders/review' && request.method === 'POST') return json(200, engine.inspect(body.path));
        if (route === '/api/folders' && request.method === 'POST') return json(201, await engine.addFolder(body));
        if (route === '/api/folders' && request.method === 'PATCH') return json(200, await engine.changeFolder(body));
        throw new BridgeError('Route not found.', 404);
      }
      const files = { '/mobile.js': ['mobile.js','text/javascript; charset=utf-8'], '/vendor/qrcode.js': ['vendor/qrcode.js','text/javascript; charset=utf-8'], '/': ['index.html','text/html; charset=utf-8'], '/app.js': ['app.js','text/javascript; charset=utf-8'], '/style.css': ['style.css','text/css; charset=utf-8'], '/symbol.svg': ['symbol.svg','image/svg+xml'] };
      if (request.method !== 'GET' || !files[route]) throw new BridgeError('Not found.', 404);
      const [file, type] = files[route];
      response.writeHead(200, { 'content-type': type }); response.end(fs.readFileSync(path.join(publicDir, file)));
    } catch (error) {
      json(error.status ?? 500, { error: error.status ? error.message : 'The bridge could not complete this request. Check its terminal and separate engine log.' });
      if (!error.status) console.error('Bridge error:', error.message);
    }
  });
  return server;
}
