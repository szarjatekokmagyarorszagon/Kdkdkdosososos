// Factory Worker Simulator – webszerver + többjátékos továbbító (WebSocket)
// A játék logikáját továbbra is a házigazda böngészője futtatja, a szerver csak az üzeneteket adja át.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

// A net.js-t induláskor szúrjuk be, így az index.html bármikor lecserélhető egy újabb verzióra.
const game = Buffer.from(
  fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
    .replace('<script', () => '<script src="net.js"></script>\n<script')
);
const files = {
  '/': ['text/html; charset=utf-8', game],
  '/net.js': ['text/javascript; charset=utf-8', fs.readFileSync(path.join(__dirname, 'net.js'))],
};
files['/index.html'] = files['/'];
for (const f of new Set(Object.values(files))) f.push(zlib.gzipSync(f[1]));

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') return res.end('ok');
  const f = files[url];
  if (!f) { res.writeHead(404); return res.end('404'); }
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, {
    'Content-Type': f[0],
    'Cache-Control': 'no-cache',
    ...(gz && { 'Content-Encoding': 'gzip' }),
  });
  res.end(gz ? f[2] : f[1]);
});

const peers = new Map(); // azonosító -> socket
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
wss.on('connection', ws => {
  ws.alive = true;
  ws.links = new Set(); // akikkel ez a kliens beszélhet
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'register') {
      if (ws.id) return;
      const id = m.id == null ? 'p-' + Math.random().toString(36).slice(2, 12) : String(m.id).slice(0, 64);
      if (peers.has(id)) return send(ws, { t: 'error', type: 'unavailable-id' });
      ws.id = id;
      peers.set(id, ws);
      return send(ws, { t: 'open', id });
    }
    if (!ws.id) return;

    const other = peers.get(String(m.to));
    if (m.t === 'connect') {
      if (!other || other === ws) return send(ws, { t: 'error', type: 'peer-unavailable' });
      ws.links.add(other.id);
      other.links.add(ws.id);
      send(other, { t: 'connection', from: ws.id });
      send(ws, { t: 'connected', from: other.id });
    } else if (!other || !ws.links.has(other.id)) {
      return;
    } else if (m.t === 'data') {
      send(other, { t: 'data', from: ws.id, data: m.data });
    } else if (m.t === 'close') {
      ws.links.delete(other.id);
      other.links.delete(ws.id);
      send(other, { t: 'close', from: ws.id });
    }
  });

  ws.on('close', () => {
    if (!ws.id) return;
    peers.delete(ws.id);
    for (const id of ws.links) {
      const other = peers.get(id);
      if (!other) continue;
      other.links.delete(ws.id);
      send(other, { t: 'close', from: ws.id });
    }
  });
});

// Halott kapcsolatok takarítása
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 30000).unref();

server.listen(PORT, () => console.log(`Fut: http://localhost:${PORT}`));
