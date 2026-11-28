/*
 * Sticker Farm server: serves the static app and relays shared-board rooms over WebSocket.
 *   npm install && npm start      ->  http://localhost:3000
 *
 * A room holds the board (list of stickers) and the current drawing prompt (+ countdown).
 * Everything lives in memory; rooms vanish when the server restarts.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const FILES = {
  '/': 'index.html', '/index.html': 'index.html',
  '/app.js': 'app.js', '/sticker.js': 'sticker.js', '/style.css': 'style.css',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const MAX_PEERS = 12;
const MAX_STICKERS = 100;
const ROOM_RE = /^[A-Z0-9]{3,12}$/;
const IMG_PREFIX = 'data:image/png;base64,';

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = FILES[url.pathname];
  if (!file) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(path.join(__dirname, file), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Error'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

/* ---------- validation: never trust what a client sends ---------- */
const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const cleanName = (n) => String(n || 'Guest').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 20) || 'Guest';

function cleanItem(it, requireSrc) {
  if (!it || typeof it !== 'object' || typeof it.id !== 'string' || it.id.length > 64) return null;
  const out = {
    id: it.id,
    x: num(it.x, 0, 1, 0.5), y: num(it.y, 0, 1, 0.5),
    scale: num(it.scale, 0.3, 4, 1), rot: num(it.rot, -100000, 100000, 0),
    z: num(it.z, 0, 1e9, 1),
  };
  if (it.src !== undefined || requireSrc) {
    if (typeof it.src !== 'string' || !it.src.startsWith(IMG_PREFIX) || it.src.length > 1.5e6) return null;
    out.src = it.src;
    out.w = num(it.w, 20, 1200, 200); out.h = num(it.h, 20, 1200, 200);
    out.by = cleanName(it.by);
  }
  return out;
}

/* ---------- rooms ---------- */
const rooms = new Map();
function getRoom(code) {
  let r = rooms.get(code);
  if (!r) { r = { board: [], idea: null, clients: new Set(), cleanup: null }; rooms.set(code, r); }
  clearTimeout(r.cleanup);
  return r;
}
const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
const broadcast = (room, msg, except) => room.clients.forEach((c) => { if (c !== except) send(c, msg); });
const peerList = (room) => [...room.clients].map((c) => c.name);

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4 * 1024 * 1024 });

// The HTTP server's startup errors (e.g. port in use) are re-emitted here; listen() below handles them.
wss.on('error', () => {});

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const code = (url.searchParams.get('room') || '').toUpperCase();
  if (!ROOM_RE.test(code)) return ws.close(1008, 'bad room');
  const room = getRoom(code);
  if (room.clients.size >= MAX_PEERS) { send(ws, { t: 'full' }); return ws.close(1008, 'full'); }

  ws.name = cleanName(url.searchParams.get('name'));
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  room.clients.add(ws);

  const idea = room.idea && {
    text: room.idea.text,
    endIn: room.idea.endAt ? Math.max(0, room.idea.endAt - Date.now()) : null,
  };
  send(ws, { t: 'state', board: room.board, idea, peers: peerList(room) });
  broadcast(room, { t: 'peers', peers: peerList(room), joined: ws.name }, ws);

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    switch (m.t) {
      case 'put': { // add or replace a sticker
        const it = cleanItem(m.item, true);
        if (!it) return;
        const i = room.board.findIndex((s) => s.id === it.id);
        if (i >= 0) room.board[i] = it;
        else if (room.board.length < MAX_STICKERS) room.board.push(it);
        else return;
        broadcast(room, { t: 'put', item: it }, ws);
        break;
      }
      case 'patch': { // move / resize / rotate / reorder
        const it = cleanItem(m.item, false);
        const cur = it && room.board.find((s) => s.id === it.id);
        if (!cur) return;
        Object.assign(cur, it);
        broadcast(room, { t: 'patch', item: it }, ws);
        break;
      }
      case 'remove':
        if (typeof m.id !== 'string') return;
        room.board = room.board.filter((s) => s.id !== m.id);
        broadcast(room, { t: 'remove', id: m.id }, ws);
        break;
      case 'clear':
        room.board = [];
        broadcast(room, { t: 'clear', by: ws.name }, ws);
        break;
      case 'idea': { // shared prompt, optionally with a countdown
        if (typeof m.text !== 'string') return;
        const text = m.text.slice(0, 120);
        const secs = typeof m.secs === 'number' ? Math.min(600, Math.max(5, m.secs)) : null;
        room.idea = { text, endAt: secs ? Date.now() + secs * 1000 : null };
        broadcast(room, { t: 'idea', text, endIn: secs ? secs * 1000 : null, by: ws.name }, ws);
        break;
      }
    }
  });

  ws.on('close', () => {
    room.clients.delete(ws);
    broadcast(room, { t: 'peers', peers: peerList(room), left: ws.name });
    if (!room.clients.size) room.cleanup = setTimeout(() => rooms.delete(code), 60 * 60 * 1000); // keep an empty room for an hour
  });
});

// drop dead connections so "who's here" stays accurate
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

// If the port is taken (another dev server, or a previous copy of this one), try the next few.
let triesLeft = 10;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && triesLeft-- > 0 && !process.env.PORT) {
    console.log(`Port ${err.port} is busy, trying ${err.port + 1}...`);
    server.listen(err.port + 1);
  } else {
    console.error(`\nCouldn't start the server: ${err.message}`);
    if (err.code === 'EADDRINUSE') console.error(`Port ${err.port} is in use. Close the other program, or run:  PORT=4000 npm start`);
    process.exit(1);
  }
});
server.on('listening', () => {
  console.log(`\nSticker Farm is running. Open this in your browser:\n\n    http://localhost:${server.address().port}\n\n(Keep this terminal window open. Press Ctrl+C to stop.)`);
});
server.listen(Number(PORT));
