import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { BridgeError, checkAncestry } from './paths.js';
import { createTlsIdentity } from './tls-identity.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const privateAddress = value => /^(?:127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/u.test(value) && value.split('.').every(part => Number(part) <= 255);
const ipv4 = value => String(value ?? '').replace(/^::ffff:/u, '');
export function upstreamAddress(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || !/^\d+$/u.test(url.port) || Number(url.port) < 1024) throw new BridgeError('Juyodo must use an HTTP address on 127.0.0.1 with its local port.');
  return url.origin;
}
async function jsonBody(request) {
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) throw new BridgeError('Use JSON.', 415);
  const chunks = []; let bytes = 0;
  for await (const chunk of request) { bytes += chunk.length; if (bytes > 16000) throw new BridgeError('Message too large.', 413); chunks.push(chunk); }
  let body; try { body = JSON.parse(Buffer.concat(chunks)); } catch { throw new BridgeError('Invalid JSON.'); }
  if (!body || Array.isArray(body) || typeof body !== 'object') throw new BridgeError('Use a JSON object.');
  return body;
}
export class MobileBridge {
  constructor({ home, engine, registry = [], port = 22041, host = '0.0.0.0', fetchImpl = fetch, now = Date.now }) {
    this.home = home; this.engine = engine; this.registry = registry; this.port = port; this.host = host; this.fetch = fetchImpl; this.now = now;
    this.file = path.join(home, 'mobile-access.json'); this.queue = Promise.resolve(); this.attempts = new Map(); this.busy = new Set(); this.server = null; this.pairing = null;
    checkAncestry(this.file, { registry });
    this.text = fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : null;
    this.state = this.text ? JSON.parse(this.text) : { version: 1, enabled: false, upstream: 'http://127.0.0.1:8787', devices: [] };
    if (this.state.version !== 1 || typeof this.state.enabled !== 'boolean' || !Array.isArray(this.state.devices)) throw new BridgeError('Phone settings need inspection.', 409);
    this.state.upstream = upstreamAddress(this.state.upstream);
  }
  serialize(task) { const result = this.queue.then(task); this.queue = result.catch(() => {}); return result; }
  save() {
    checkAncestry(this.file, { registry: this.registry });
    const existing = fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : null;
    if (existing !== this.text) throw new BridgeError('Phone settings changed in another process. Preserve them and reopen Musubi.', 409);
    const next = JSON.stringify(this.state, null, 2) + '\n', temporary = this.file + '.new';
    checkAncestry(temporary, { registry: this.registry });
    fs.writeFileSync(temporary, next, { mode: 0o600, flag: 'wx' });
    try { fs.renameSync(temporary, this.file); this.text = next; }
    catch (error) { fs.unlinkSync(temporary); throw error; }
  }
  async start() {
    if (!this.state.enabled || this.server) return;
    this.identity = createTlsIdentity(this.home, this.registry);
    const server = https.createServer({ key: this.identity.key, cert: this.identity.cert, minVersion: 'TLSv1.2', maxHeaderSize: 8192 }, (request, response) => { void this.handle(request, response); });
    server.headersTimeout = 10000; server.requestTimeout = 15000; server.maxRequestsPerSocket = 50;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(this.port, this.host, resolve); });
    this.server = server;
    this.startError = null;
  }
  async stop() {
    this.pairing = null;
    if (!this.server) return;
    const server = this.server; this.server = null;
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
  async configure({ enabled, acknowledge = false, upstream }) {
    return this.serialize(async () => {
      if (typeof enabled !== 'boolean') throw new BridgeError('Choose whether phone access is enabled.');
      if (enabled && !this.state.enabled && acknowledge !== true) throw new BridgeError('Allow encrypted phone access before enabling it.', 403);
      const address = upstreamAddress(upstream ?? this.state.upstream);
      if (address !== this.state.upstream && this.state.devices.length) throw new BridgeError('Remove paired AI devices before changing the Juyodo endpoint.', 409);
      const before = { ...this.state }; this.state = { ...this.state, enabled, upstream: address };
      try { if (enabled) await this.start(); else await this.stop(); this.save(); }
      catch (error) { this.state = before; if (!before.enabled) await this.stop(); throw error; }
      return this.snapshot();
    });
  }
  addresses() {
    if (this.host === '127.0.0.1') return ['127.0.0.1'];
    const addresses = Object.values(os.networkInterfaces()).flat().filter(item => item.family === 'IPv4' && !item.internal && privateAddress(item.address)).map(item => item.address);
    return [...new Set(addresses)];
  }
  async health() {
    try { const result = await this.call('/api/health', undefined, 2500); return { available: result.ok === true }; }
    catch { return { available: false }; }
  }
  async snapshot() {
    return { enabled: this.state.enabled, listening: Boolean(this.server), port: this.port, upstream: this.state.upstream,
      fingerprint: this.identity?.fingerprint ?? null, certificateExpires: this.identity?.expires ?? null, addresses: this.addresses(),
      error: this.startError ?? null,
      devices: this.state.devices.map(({ id, name, addedAt }) => ({ id, name, addedAt })), juyodo: await this.health() };
  }
  pair({ address, acknowledge = false }) {
    if (acknowledge !== true) throw new BridgeError('Confirm that this phone may use Juyodo chat and see sync status.', 403);
    if (!this.server || !this.state.enabled) throw new BridgeError('Enable phone access first.', 409);
    if (!this.addresses().includes(address) && !(this.host === '127.0.0.1' && address === '127.0.0.1')) throw new BridgeError('Choose this PC’s private IPv4 address.');
    if (this.state.devices.length >= 8) throw new BridgeError('Remove a phone before pairing another.', 409);
    const secret = randomBytes(24).toString('hex');
    this.pairing = { digest: hash(secret), expires: this.now() + 300000 };
    return { link: `musubi://pair?host=${address}&port=${this.port}&pin=${this.identity.fingerprint}&code=${secret}`, expiresAt: new Date(this.pairing.expires).toISOString() };
  }
  async revoke({ id, acknowledge = false }) {
    return this.serialize(async () => {
      if (acknowledge !== true) throw new BridgeError('Confirm removing phone AI access.', 403);
      if (!this.state.devices.some(device => device.id === id)) throw new BridgeError('Choose an AI phone.');
      this.state.devices = this.state.devices.filter(device => device.id !== id); this.save(); return { removed: true };
    });
  }
  rate(address, limit = 60) {
    const old = this.attempts.get(address);
    const entry = !old || this.now() - old.since >= 60000 ? { since: this.now(), count: 0 } : old;
    if (!old && this.attempts.size > 512) this.attempts.clear();
    entry.count++; this.attempts.set(address, entry);
    if (entry.count > limit) throw new BridgeError('Too many requests. Wait a minute.', 429);
  }
  device(request) {
    const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/u)?.[1];
    if (!token) throw new BridgeError('Pair this phone again.', 401);
    const digest = hash(token), device = this.state.devices.find(item => equal(item.tokenHash, digest));
    if (!device) throw new BridgeError('Phone access was removed. Pair again on the PC.', 401);
    return device;
  }
  async call(route, body, timeout = 120000) {
    const response = await this.fetch(this.state.upstream + route, { method: body ? 'POST' : 'GET', redirect: 'error',
      headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new BridgeError('Juyodo could not answer this request. Open it on the PC and try again.', 502);
    if (Number(response.headers.get('content-length') ?? 0) > 1000000) throw new BridgeError('Juyodo response is too large.', 502);
    const reader = response.body.getReader(); const parts=[]; let size=0;
    try { while (true) { const { value, done } = await reader.read(); if (done) break; size+=value.length; if(size>1000000)throw new BridgeError('Juyodo response is too large.',502);parts.push(value); } }
    finally { await reader.cancel(); }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }
  async chat(device, { message, requestId }) {
    if (typeof message !== 'string' || !message.trim() || message.length > 6000 || typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/u.test(requestId)) throw new BridgeError('Send a message up to 6,000 characters with its request ID.');
    if (this.busy.has(device.id) || this.busy.size >= 2) throw new BridgeError('Juyodo is already answering. Wait for that reply.', 409);
    if (device.lastRequestId === requestId) throw new BridgeError('That request is already recorded. Read your conversation before sending again.', 409);
    this.busy.add(device.id);
    try {
      if (!device.conversationId) {
        const conversation = await this.call('/api/conversations', { title: 'Musubi · ' + device.name, mode: 'assistant' }, 10000);
        if (!Number.isSafeInteger(Number(conversation.id)) || Number(conversation.id) < 1) throw new BridgeError('Juyodo did not return a conversation.', 502);
        await this.serialize(async () => { if (!this.state.devices.includes(device)) throw new BridgeError('Phone access was removed.', 401); device.conversationId = Number(conversation.id); this.save(); });
      }
      // Persist the request before forwarding: interrupted work is never replayed automatically.
      await this.serialize(async () => { if (!this.state.devices.includes(device)) throw new BridgeError('Phone access was removed.',401);device.lastRequestId=requestId;delete device.lastResponse;this.save(); });
      const reply = await this.call('/api/assistant/chat', { message: message.trim(), conversationId: device.conversationId });
      if (!this.state.devices.includes(device)) throw new BridgeError('Phone access was removed.', 401);
      const result = { answer: String(reply.answer ?? reply.reply ?? reply.message ?? '').slice(0, 100000), source: String(reply.source ?? 'juyodo').slice(0, 100) };
      if (!result.answer) throw new BridgeError('Juyodo returned no answer.', 502);
      // Replies stay in Juyodo's conversation; the bridge stores no chat transcript.
      return result;
    } catch (error) { if (error instanceof BridgeError) throw error; throw new BridgeError('Juyodo is offline or the answer was interrupted. Reconnect and check the conversation; it will not be sent again automatically.', 503); }
    finally { this.busy.delete(device.id); }
  }
  async handle(request, response) {
    const send = (status, value) => { if (response.destroyed) return; response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); response.end(JSON.stringify(value)); };
    try {
      const address = ipv4(request.socket.remoteAddress);
      if (!privateAddress(address) || request.headers.origin || request.headers['sec-fetch-site']) throw new BridgeError('Use the paired Android app on your private network.', 403);
      const url = new URL(request.url, `https://${request.headers.host}`);
      if (!privateAddress(url.hostname) || Number(url.port) !== this.port) throw new BridgeError('Use this PC’s private address.',403);
      this.rate(address);
      if (!this.state.enabled) throw new BridgeError('Phone access is disabled.', 403);
      if (url.pathname === '/v1/pair' && request.method === 'POST') {
        const body = await jsonBody(request);
        return await this.serialize(async () => {
          if (!this.pairing || this.pairing.expires < this.now() || typeof body.code !== 'string' || !equal(hash(body.code), this.pairing.digest)) throw new BridgeError('Pairing link expired or was already used. Create another on the PC.', 401);
          if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 80) throw new BridgeError('Choose a phone name up to 80 characters.');
          const token = randomBytes(32).toString('hex'), id = randomUUID();
          this.state.devices.push({ id, name: body.name.trim(), tokenHash: hash(token), addedAt: new Date(this.now()).toISOString() });
          this.save(); this.pairing = null; send(201, { id, token });
        });
      }
      const device = this.device(request);
      if (url.pathname === '/v1/status' && request.method === 'GET') {
        const sync = await this.engine.snapshot();
        return send(200, { juyodo: await this.health(), sync: { ready: sync.ready, folders: sync.folders.map(({ id, label, state, paused, pendingFiles, connectedPeers }) => ({ id,label,state,paused,pendingFiles,connectedPeers })) } });
      }
      if (url.pathname === '/v1/chat' && request.method === 'POST') return send(200, await this.chat(device, await jsonBody(request)));
      if (url.pathname === '/v1/history' && request.method === 'GET') {
        if (!device.conversationId) return send(200, { messages: [] });
        const messages = await this.call('/api/conversations/' + device.conversationId + '/messages?limit=40', undefined, 10000);
        if (!this.state.devices.includes(device)) throw new BridgeError('Phone access was removed.',401);
        return send(200, { messages: Array.isArray(messages) ? messages.map(item => ({ role:item.role, content:String(item.content??item.message??'').slice(0,100000) })) : [] });
      }
      throw new BridgeError('This phone connection only supports pairing, status and Juyodo chat.', 404);
    } catch (error) { send(error.status ?? 503, { error: error.status ? error.message : 'The PC connection is unavailable. Reopen Musubi and try again.' }); }
  }
}
