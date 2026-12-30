// Factory Worker Simulator szerver: a közös játékállapotot a szerver tárolja, nincs szükség házigazdára.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));
const packed = zlib.gzipSync(page);
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') return res.end('ok');
  if (url !== '/' && url !== '/index.html') { res.writeHead(404); return res.end('404'); }
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...(gz && { 'Content-Encoding': 'gzip' }) });
  res.end(gz ? packed : page);
});

const MAX = 4, ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', KEEP = 12 * 3600e3;
const rooms = new Map();
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const cast = (r, m, except) => { for (const [id, ws] of r.socks) if (id !== except) send(ws, m); };
function publish(r) {
  r.w.car.el = (Date.now() - r.trackStart) / 1000;
  cast(r, { t: 'world', w: r.w });
}
function newRoom() {
  let code;
  do code = Array.from({ length: 5 }, () => ABC[Math.random() * ABC.length | 0]).join(''); while (rooms.has(code));
  const r = {
    code, socks: new Map(), trackStart: Date.now(), emptyAt: Date.now(),
    w: { players: [], st: [null, null, null, null], rack: {}, cart: [], scrap: [], score: Object.create(null), key: null,
      car: { seats: [null, null, null, null], trk: 0, el: 0, pos: null }, started: false },
  };
  rooms.set(code, r);
  return r;
}
const finished = (w, i) => w.cart.some(c => c.i === +i);
function grant(w, id, kind, i) {
  if (!Number.isInteger(i) || i < 0) return false;
  if (kind === 'rack') {
    if (w.rack[i] !== undefined) return false;
    if (Object.keys(w.rack).some(k => w.rack[k] === id && !finished(w, k))) return false;
    w.rack[i] = id;
  } else {
    if (i > 3 || (w.st[i] && w.st[i] !== id) || w.st.some((o, k) => o === id && k !== i)) return false;
    w.st[i] = id;
  }
  return true;
}
function drop(r, id) {
  const w = r.w, p = w.players.find(q => q.id === id);
  if (!p) return;
  r.socks.delete(id);
  w.players = w.players.filter(q => q !== p);
  w.st = w.st.map(o => (o === id ? null : o));
  let returned = false;
  for (const i in w.rack) if (w.rack[i] === id && !finished(w, i)) { delete w.rack[i]; returned = true; }
  const hadKey = w.key === id;
  if (hadKey) w.key = null;
  w.car.seats = w.car.seats.map(o => (o === id ? null : o));
  if (!w.players.length) r.emptyAt = Date.now();
  publish(r);
  cast(r, { t: 'note', text: p.name + ' lecsatlakozott.'
    + (returned ? ' A megkezdett kötege visszakerült a polcra.' : '')
    + (hadKey ? ' A kocsikulcs visszakerült az asztalra.' : '') });
}
function join(r, ws, name) {
  const w = r.w;
  if (w.players.length >= MAX) return send(ws, { t: 'full' });
  let slot = 0;
  while (w.players.some(p => p.slot === slot)) slot++;
  const base = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Játékos';
  let n = base, k = 2;
  while (w.players.some(p => p.name === n)) n = base.slice(0, 12) + ' ' + k++;
  ws.id = 'p' + Math.random().toString(36).slice(2, 10);
  ws.room = r;
  r.socks.set(ws.id, ws);
  w.players.push({ id: ws.id, name: n, slot, afk: false });
  w.score[n] ??= 0;
  send(ws, { t: 'joined', id: ws.id, code: r.code });
  publish(r);
}
function handle(ws, m) {
  const r = ws.room, id = ws.id;
  if (!r) {
    if (m.t === 'create') join(newRoom(), ws, m.name);
    else if (m.t === 'join') {
      const found = rooms.get(String(m.code));
      if (found) join(found, ws, m.name); else send(ws, { t: 'nocode' });
    }
    return;
  }
  const w = r.w, me = w.players.find(p => p.id === id), seats = w.car.seats;
  if (!me) return;
  switch (m.t) {
    case 'snap':
      if (seats[0] === id && Array.isArray(m.d?.car) && m.d.car.every(Number.isFinite)) w.car.pos = m.d.car;
      return cast(r, { t: 'snap', id, d: m.d }, id);
    case 'bye': return ws.close();
    case 'start': w.started = true; break;
    case 'afk': me.afk = !!m.v; break;
    case 'req': {
      const ok = grant(w, id, m.kind, m.i);
      send(ws, { t: 'res', ok });
      if (!ok) return;
      break;
    }
    case 'finish':
      if (w.st[m.st] !== id || w.rack[m.i] !== id || finished(w, m.i)) return;
      w.cart.push({ i: +m.i, side: m.side ? 1 : 0, n: +m.n || 0, s: [1, 2, 3].includes(m.s) ? m.s : 0 });
      w.st[m.st] = null;
      if (+m.n > 0) w.score[me.name]++;
      break;
    case 'scrap': w.scrap.push({ by: id, code: String(m.code).slice(0, 4), st: [1, 2, 3].includes(m.st) ? m.st : 0 }); break;
    case 'take': if (w.key) return; w.key = id; break;
    case 'give': {
      const to = w.players.find(p => p.id === m.to);
      if (w.key !== id || !to) return;
      w.key = to.id;
      cast(r, { t: 'note', text: me.name + ' átadta a kocsikulcsot: ' + to.name });
      break;
    }
    case 'enter': {
      if (seats.includes(id)) return;
      let s = w.key === id && !seats[0] ? 0 : seats.findIndex((o, i) => i > 0 && !o);
      if (s < 0) return send(ws, { t: 'note', text: 'Az autó megtelt.' });
      if (!seats.some(Boolean)) r.trackStart = Date.now();
      seats[s] = id;
      break;
    }
    case 'exit':
      if (seats[0] === id && w.car.pos) w.car.pos[3] = 0;
      w.car.seats = seats.map(o => (o === id ? null : o));
      break;
    case 'track':
      if (seats[0] !== id) return;
      w.car.trk = (w.car.trk + 1) % 2;
      r.trackStart = Date.now();
      break;
    default: return;
  }
  publish(r);
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
wss.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', raw => {
    try { const m = JSON.parse(raw); if (m) handle(ws, m); } catch (e) { console.error(e.message); }
  });
  ws.on('close', () => { if (ws.room) drop(ws.room, ws.id); });
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
  for (const [code, r] of rooms) if (!r.socks.size && Date.now() - r.emptyAt > KEEP) rooms.delete(code);
}, 15000).unref();
server.listen(PORT, () => console.log(`Fut: http://localhost:${PORT}`));
