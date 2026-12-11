'use strict';
// Hide & Paint - game server.
// Serves the static WebXR client from ./public and runs the authoritative game
// state (rounds, roles, timers, radar, catches, scores) over WebSockets.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const FAST = process.env.FAST === '1'; // short timers for testing

const CFG = {
  MIN_PLAYERS: Number(process.env.MIN_PLAYERS) || 2,
  MAX_PLAYERS: 12,               // 1 monster + up to 11 hiders
  COUNTDOWN: FAST ? 2 : 10,      // seconds before a round starts
  HIDE: FAST ? 3 : 45,           // hiders hide, monster is blindfolded in its cage
  HUNT: FAST ? 12 : 300,         // monster hunts
  BONUS_EVERY: FAST ? 5 : 120,   // hiders still free after every 2 minutes of hunting...
  BONUS_PTS: 100,                // ...get this many points
  CATCH_PTS: 100,                // monster: points per hider caught
  WIN_SCORE: FAST ? 300 : 1000,  // first player to this many points wins the match
  RADAR_SHOW: 6,                 // how long the monster's radar sweep shows blips (s)
  RADAR_DELAY: FAST ? 2 : 15,    // radar unlocks this long into the hunt (s)
  RADAR_FUZZ: 0.45,              // blips are off by up to this much (radians, ~25 deg): a general direction only
  STEALTH: 3,                    // when the radar fires, hiders get this long to slip away unseen + uncatchable (s)
  END: FAST ? 4 : 12,            // scoreboard
  TAG_RANGE: 2.5,                // server-side sanity check for catches (m)
};
const TICK_MS = 1000 / 15;
const SPAWN = { monster: { x: 0, z: 27, yaw: 0 }, hider: { x: 0, z: 0 } };

// Pick-up props: [type, x, z, yaw]. Wearable disguises sit next to the real
// props they copy (crates by the crate yard, hay in the barn, barrels by the shed).
const ITEM_SPAWNS = [
  ['crate', 4.2, -20, 0], ['crate', -4.3, -22.5, 0], ['crate', 4.0, -24.2, 0],
  ['hay', -18.5, -12.5, 0], ['hay', -13.5, -16, 0],
  ['barrel', 12.8, 14.2, 0], ['barrel', 21.2, 15.8, 0],
  ['bush', 6, 6.5, 0], ['bush', -6.5, -6.5, 0], ['bush', 7.5, -8, 0],
  ['branch', 3.9, 1.6, 0.5], ['branch', -3.9, -1.6, 2], ['branch', -1.6, 3.9, 1], ['branch', 1.6, -3.9, 4],
  ['decoy', 5, 0.6, 1.57], ['decoy', -5, -0.6, -1.57], ['decoy', 0.6, 5, 3.14],
  ['bush', -7.4, 19.6, 0], ['crate', -4.0, -15.4, 0.3], ['barrel', 17.4, -32.4, 0], ['hay', 26, 11.0, 1.57],
  ['bush', 32.8, 35.4, 0], ['crate', -36, -4, 0.4],
];
const WEARABLE = new Set(['crate', 'hay', 'barrel', 'bush']);

// ---------------------------------------------------------------- static files
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ---------------------------------------------------------------- helpers
const now = () => Date.now();
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 500;
const isVec = (a) => Array.isArray(a) && a.length === 3 && a.every(isNum);
const r2 = (v) => Math.round(v * 100) / 100;
const dist2D = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const cleanName = (s) => String(s || '').replace(/[^\w \-.!?']/g, '').trim().slice(0, 16) || 'Player';
const cleanRoom = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'public';
const validPaint = (d) => (typeof d === 'string' && d.startsWith('data:image/') && d.length < 150000 ? d : null);

function send(ws, obj) {
  if (ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch { /* ignore */ }
  }
}
function broadcast(room, obj, exceptId) {
  const msg = JSON.stringify(obj);
  for (const p of room.players.values()) {
    if (p.id !== exceptId && p.ws.readyState === 1) {
      try { p.ws.send(msg); } catch { /* ignore */ }
    }
  }
}

// ---------------------------------------------------------------- rooms
const rooms = new Map();
let nextId = 1;

function getRoom(name) {
  let room = rooms.get(name);
  if (!room) {
    room = { name, players: new Map(), phase: 'lobby', phaseEnd: 0, nextBonus: 0, radarAt: 0, radarUsed: false, matchOver: false, winner: null, lastGameSend: 0, items: [] };
    room.items = ITEM_SPAWNS.map(([type, x, z, yaw], i) => ({ id: i + 1, type, sx: x, sz: z, syaw: yaw }));
    resetItems(room, false);
    rooms.set(name, room);
  }
  return room;
}

// ---------------------------------------------------------------- items
function itemsMsg(room) {
  return {
    t: 'items',
    items: room.items.map((it) => [it.id, it.type, r2(it.x), r2(it.z), r2(it.yaw), it.holder || 0, it.hand, it.placedBy || 0]),
  };
}
function resetItems(room, send = true) {
  for (const it of room.items) {
    Object.assign(it, { x: it.sx, z: it.sz, yaw: it.syaw, holder: null, hand: 'r', placedBy: null });
  }
  if (send) broadcast(room, itemsMsg(room));
}
// Drop whatever this player is carrying where they stand.
function dropHeld(p, send = true) {
  const it = p.room.items.find((i) => i.holder === p.id);
  if (!it) return;
  Object.assign(it, { x: p.pos[0], z: p.pos[2], holder: null, placedBy: null });
  if (send) broadcast(p.room, itemsMsg(p.room));
}

const inRound = (room) => room.phase === 'hide' || room.phase === 'hunt';

function setPhase(room, phase, seconds) {
  room.phase = phase;
  room.phaseEnd = now() + seconds * 1000;
  broadcastGame(room);
}

function broadcastGame(room) {
  const t = now();
  room.lastGameSend = t;
  broadcast(room, {
    t: 'game',
    phase: room.phase,
    left: Math.max(0, room.phaseEnd - t),
    bonus: room.phase === 'hunt' ? Math.max(0, room.nextBonus - t) : null, // ms until hiders' next +100
    radar: room.radarUsed ? 0 : 1, // monster's radar still available this round
    radarIn: room.phase === 'hunt' ? Math.max(0, room.radarAt - t) : null, // ms until the radar unlocks
    winner: room.winner,
    min: CFG.MIN_PLAYERS,
    target: CFG.WIN_SCORE,
    // [id, name, role, score]
    players: [...room.players.values()].map((p) => [p.id, p.name, p.role, p.score]),
  });
}

function spawnPlayer(p, kind) {
  if (kind === 'monster') {
    send(p.ws, { t: 'spawn', ...SPAWN.monster });
  } else {
    const a = Math.random() * Math.PI * 2;
    const r = 1.8 + Math.random() * 2; // the well is in the middle
    send(p.ws, { t: 'spawn', x: SPAWN.hider.x + Math.cos(a) * r, z: SPAWN.hider.z + Math.sin(a) * r, yaw: Math.random() * Math.PI * 2 });
  }
}

// Monster rotation: whoever has gone longest without being the monster is next
// (never-been-monster first, then the longest-connected player). Fair across joins/leaves.
function pickMonster(room) {
  let best = null;
  for (const p of room.players.values()) {
    if (!best || p.monsterRound < best.monsterRound || (p.monsterRound === best.monsterRound && p.id < best.id)) best = p;
  }
  return best;
}

function startRound(room) {
  const list = [...room.players.values()];
  room.round = (room.round || 0) + 1;
  const monster = pickMonster(room);
  monster.monsterRound = room.round;
  room.winner = null;
  room.radarUsed = false;
  resetItems(room);
  for (const p of list) {
    p.role = p === monster ? 'monster' : 'hider';
    p.roundPts = 0;
    spawnPlayer(p, p.role);
  }
  setPhase(room, 'hide', CFG.HIDE);
  broadcast(room, { t: 'event', kind: 'start', msg: `${monster.name} is the MONSTER! Hide!` });
}

// ---------------------------------------------------------------- scoring
function award(p, pts) {
  p.score += pts;
  p.roundPts += pts;
}

// First to WIN_SCORE wins the match: end the round now and crown them.
function checkMatch(room) {
  let best = null;
  for (const p of room.players.values()) if (!best || p.score > best.score) best = p;
  if (best && best.score >= CFG.WIN_SCORE) {
    endRound(room, best.role === 'monster' ? 'monster' : 'hiders', `${best.name} reached ${CFG.WIN_SCORE} points!`, best);
    return true;
  }
  return false;
}

function endRound(room, winner, msg, matchWinner = null) {
  room.winner = winner;
  room.matchOver = !!matchWinner;
  setPhase(room, 'end', CFG.END);
  const rows = [...room.players.values()]
    .sort((a, b) => b.score - a.score || b.roundPts - a.roundPts)
    .map((p) => [p.id, p.name, p.score, p.roundPts, p.role]);
  broadcast(room, { t: 'scores', rows, winner, msg, target: CFG.WIN_SCORE, match: matchWinner ? [matchWinner.id, matchWinner.name] : null });
  broadcast(room, { t: 'event', kind: 'end', msg: matchWinner ? `${matchWinner.name} WINS THE MATCH!` : msg });
}

// Returns true if the round ended.
function checkEnd(room) {
  let hiders = 0, monsters = 0;
  for (const p of room.players.values()) {
    if (p.role === 'hider') hiders++;
    else if (p.role === 'monster') monsters++;
  }
  if (hiders === 0) { endRound(room, 'monster', 'The monster caught everyone!'); return true; }
  if (monsters === 0) { endRound(room, 'hiders', 'The monster left - hiders win!'); return true; }
  return false;
}

function updateRoom(room) {
  const n = room.players.size;
  const left = room.phaseEnd - now();
  switch (room.phase) {
    case 'lobby':
      if (n >= CFG.MIN_PLAYERS) setPhase(room, 'countdown', CFG.COUNTDOWN);
      break;
    case 'countdown':
      if (n < CFG.MIN_PLAYERS) setPhase(room, 'lobby', 0);
      else if (left <= 0) startRound(room);
      break;
    case 'hide':
      if (checkEnd(room)) break;
      if (left <= 0) {
        setPhase(room, 'hunt', CFG.HUNT);
        room.nextBonus = now() + CFG.BONUS_EVERY * 1000;
        room.radarAt = now() + CFG.RADAR_DELAY * 1000;
        broadcastGame(room);
        broadcast(room, { t: 'event', kind: 'hunt', msg: 'The monster is loose!' });
      }
      break;
    case 'hunt':
      if (checkEnd(room)) break;
      if (now() >= room.nextBonus) {
        const free = [...room.players.values()].filter((p) => p.role === 'hider');
        for (const p of free) award(p, CFG.BONUS_PTS);
        room.nextBonus += CFG.BONUS_EVERY * 1000;
        const span = CFG.BONUS_EVERY >= 60 ? `${CFG.BONUS_EVERY / 60} minutes` : `${CFG.BONUS_EVERY}s`;
        broadcast(room, { t: 'event', kind: 'bonus', ids: free.map((p) => p.id), msg: `Hidden for another ${span}: hiders +${CFG.BONUS_PTS}!` });
        broadcastGame(room);
        if (checkMatch(room)) break;
      }
      if (left <= 0) {
        const survivors = [...room.players.values()].filter((p) => p.role === 'hider').map((p) => p.name);
        endRound(room, 'hiders', `Hiders survive! (${survivors.join(', ')})`);
      }
      break;
    case 'end':
      if (left <= 0) {
        for (const p of room.players.values()) {
          p.role = 'lobby';
          if (room.matchOver) p.score = 0; // new match
          spawnPlayer(p, 'hider');
        }
        if (room.matchOver) broadcast(room, { t: 'event', kind: 'match', msg: 'New match! First to ' + CFG.WIN_SCORE + ' wins' });
        room.matchOver = false;
        room.winner = null;
        resetItems(room);
        if (n >= CFG.MIN_PLAYERS) setPhase(room, 'countdown', CFG.COUNTDOWN);
        else setPhase(room, 'lobby', 0);
      }
      break;
  }
}

function tick() {
  for (const room of rooms.values()) {
    updateRoom(room);
    const ps = [];
    for (const p of room.players.values()) {
      // [id, head xyz, yaw, left hand xyz, right hand xyz, flashlight on, flashlight dir xyz, feet height]
      ps.push([p.id, r2(p.pos[0]), r2(p.pos[1]), r2(p.pos[2]), r2(p.yaw),
        r2(p.l[0]), r2(p.l[1]), r2(p.l[2]), r2(p.r[0]), r2(p.r[1]), r2(p.r[2]),
        p.flash ? 1 : 0, r2(p.fd[0]), r2(p.fd[1]), r2(p.fd[2]), r2(p.g)]);
    }
    if (ps.length) broadcast(room, { t: 'snap', ps });
    if (now() - room.lastGameSend > 1000) broadcastGame(room);
  }
}
setInterval(tick, TICK_MS);

// ---------------------------------------------------------------- connections
// Quick play: the default 'public' room overflows into public-2, public-3, ...
// Named (private) rooms are hard-capped.
function pickRoom(name) {
  if (name !== 'public') return getRoom(name);
  for (let i = 1; ; i++) {
    const n = i === 1 ? 'public' : 'public-' + i;
    const r = rooms.get(n);
    if (!r || r.players.size < CFG.MAX_PLAYERS) return getRoom(n);
  }
}

function join(ws, m) {
  const room = pickRoom(cleanRoom(m.room));
  if (room.players.size >= CFG.MAX_PLAYERS) {
    send(ws, { t: 'full' });
    ws.close();
    return null;
  }
  const p = {
    id: nextId++, ws, room,
    name: cleanName(m.name),
    role: inRound(room) ? 'spectator' : 'lobby',
    pos: [0, 1.6, 0], yaw: 0, l: [0, 1, 0], r: [0, 1, 0],
    paint: validPaint(m.paint),
    lastTag: 0, score: 0, roundPts: 0,
    flash: false, fd: [0, 0, -1], // flashlight on + pointing direction
    g: 0, // feet height (standing on crates, up a tree, ...)
    stealthUntil: 0,
    monsterRound: -1, // last round this player was the monster (-1 = never)
  };
  room.players.set(p.id, p);
  send(ws, { t: 'welcome', id: p.id, room: room.name, cfg: CFG });
  for (const o of room.players.values()) {
    if (o !== p && o.paint) send(ws, { t: 'paint', id: o.id, d: o.paint });
  }
  if (p.paint) broadcast(room, { t: 'paint', id: p.id, d: p.paint }, p.id);
  send(ws, itemsMsg(room));
  spawnPlayer(p, 'hider');
  broadcastGame(room);
  broadcast(room, { t: 'event', kind: 'join', msg: `${p.name} joined${p.role === 'spectator' ? ' (spectating until next round)' : ''}` });
  return p;
}

function handle(p, m) {
  const room = p.room;
  switch (m.t) {
    case 's':
      if (isVec(m.p)) p.pos = m.p;
      if (isNum(m.y)) p.yaw = m.y;
      if (isVec(m.l)) p.l = m.l;
      p.flash = m.f === 1;
      if (isVec(m.fd)) p.fd = m.fd;
      if (isVec(m.r)) p.r = m.r;
      if (isNum(m.g)) p.g = Math.max(0, Math.min(12, m.g));
      break;
    case 'paint': {
      const d = validPaint(m.d);
      if (d) {
        p.paint = d;
        broadcast(room, { t: 'paint', id: p.id, d }, p.id);
      }
      break;
    }
    case 'tag': {
      if (room.phase !== 'hunt' || p.role !== 'monster') break;
      if (now() - p.lastTag < 300) break;
      const target = room.players.get(m.id);
      if (!target || target.role !== 'hider') break;
      if (dist2D(p.pos, target.pos) > CFG.TAG_RANGE) break;
      if (Math.abs(p.pos[1] - target.pos[1]) > CFG.TAG_RANGE + 0.5) break; // they're up on something
      if (now() < target.stealthUntil) break; // slipping away after the radar ping
      p.lastTag = now();
      target.role = 'spectator'; // caught: watch the rest of the round as a ghost (only ever 1 monster)
      dropHeld(target);
      award(p, CFG.CATCH_PTS);
      broadcast(room, { t: 'event', kind: 'caught', id: target.id, msg: `${p.name} caught ${target.name}! +${CFG.CATCH_PTS}` });
      broadcastGame(room);
      if (!checkMatch(room)) checkEnd(room);
      break;
    }
    case 'radar': {
      // One sonar sweep per round, unlocked RADAR_DELAY into the hunt. Only the
      // monster receives positions, already fuzzed: a general direction, no distance.
      // Every hider gets STEALTH seconds to slip away (faded out + can't be caught).
      if (room.phase !== 'hunt' || p.role !== 'monster' || room.radarUsed || now() < room.radarAt) break;
      room.radarUsed = true;
      const spots = [];
      const fuzz = (x, z) => {
        const dx = x - p.pos[0], dz = z - p.pos[2], d = Math.hypot(dx, dz);
        const a = Math.atan2(dx, dz) + (Math.random() * 2 - 1) * CFG.RADAR_FUZZ;
        return [r2(p.pos[0] + Math.sin(a) * d), r2(p.pos[2] + Math.cos(a) * d)];
      };
      const until = now() + CFG.STEALTH * 1000;
      for (const o of room.players.values()) {
        if (o.role !== 'hider') continue;
        spots.push(fuzz(o.pos[0], o.pos[2]));
        o.stealthUntil = until;
      }
      for (const it of room.items) if (it.type === 'decoy' && it.placedBy && !it.holder) spots.push(fuzz(it.x, it.z)); // decoys fool it
      send(p.ws, { t: 'radar', spots, dur: CFG.RADAR_SHOW, stealth: CFG.STEALTH * 1000 });
      broadcast(room, { t: 'event', kind: 'radar', stealth: CFG.STEALTH * 1000, msg: 'RADAR PING! You have 3 seconds of stealth - move!' }, p.id);
      broadcastGame(room);
      break;
    }
    case 'grab': {
      if (p.role !== 'hider' && p.role !== 'lobby') break;
      if (room.items.some((i) => i.holder === p.id)) break;
      const it = room.items.find((i) => i.id === m.id);
      if (!it || it.holder) break;
      if (Math.hypot(p.pos[0] - it.x, p.pos[2] - it.z) > 3.2) break;
      it.holder = p.id;
      it.hand = m.hand === 'l' ? 'l' : 'r';
      it.placedBy = null;
      broadcast(room, itemsMsg(room));
      break;
    }
    case 'drop': {
      const it = room.items.find((i) => i.holder === p.id);
      if (!it) break;
      let x = isNum(m.x) ? m.x : p.pos[0];
      let z = isNum(m.z) ? m.z : p.pos[2];
      if (Math.hypot(x - p.pos[0], z - p.pos[2]) > 3) { x = p.pos[0]; z = p.pos[2]; }
      it.x = Math.max(-45.5, Math.min(45.5, x)); // map is 92 x 92 m
      it.z = Math.max(-45.5, Math.min(45.5, z));
      it.yaw = isNum(m.yaw) ? m.yaw : 0;
      it.holder = null;
      it.placedBy = it.type === 'decoy' ? p.id : null;
      broadcast(room, itemsMsg(room));
      break;
    }
    case 'decoy': {
      if (room.phase !== 'hunt' || p.role !== 'monster') break;
      const it = room.items.find((i) => i.id === m.id);
      if (!it || it.type !== 'decoy' || !it.placedBy || it.holder) break;
      if (Math.hypot(p.pos[0] - it.x, p.pos[2] - it.z) > CFG.TAG_RANGE) break;
      Object.assign(it, { x: it.sx, z: it.sz, yaw: it.syaw, placedBy: null });
      broadcast(room, { t: 'event', kind: 'decoy', msg: `${p.name} grabbed a DECOY!` });
      broadcast(room, itemsMsg(room));
      break;
    }
  }
}

function leave(p) {
  const room = p.room;
  dropHeld(p, false);
  for (const it of room.items) if (it.placedBy === p.id) it.placedBy = null;
  room.players.delete(p.id);
  broadcast(room, itemsMsg(room));
  if (room.players.size === 0) {
    rooms.delete(room.name);
    return;
  }
  broadcast(room, { t: 'leave', id: p.id });
  broadcast(room, { t: 'event', kind: 'leave', msg: `${p.name} left` });
  if (inRound(room)) checkEnd(room);
  broadcastGame(room);
}

const wss = new WebSocketServer({ server, maxPayload: 256 * 1024 });
wss.on('connection', (ws) => {
  let player = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (!player) {
      if (m.t === 'hello') player = join(ws, m);
      return;
    }
    handle(player, m);
  });
  ws.on('close', () => {
    if (player) leave(player);
    player = null;
  });
  ws.on('error', () => {});
});

// Drop dead connections (e.g. headset went to sleep).
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 10000);

server.listen(PORT, () => {
  console.log(`Hide & Paint server running on http://localhost:${PORT}${FAST ? '  (FAST test timers)' : ''}`);
});
