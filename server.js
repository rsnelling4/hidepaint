'use strict';
// Hide & Paint - game server.
// Serves the static WebXR client from ./public and runs the authoritative game
// state (rounds, roles, timers, radar, catches, scores) over WebSockets.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const Escape = require('./escape.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const FAST = process.env.FAST === '1'; // short timers for testing

const CFG = {
  MIN_PLAYERS: Number(process.env.MIN_PLAYERS) || 2,
  PUSH_SPEED: 9, PUSH_UP: 5,     // admin PUSH: how hard (m/s sideways, m/s up)
  ADMIN_GIVE: 100, ADMIN_COIN_CAP: 1000000, // admin +100 coins button, and the most anyone can be given up to
  MAX_PLAYERS: 12,               // 1 monster + up to 11 hiders
  COUNTDOWN: FAST ? 2 : 10,      // seconds before a round starts
  VOTE: Number(process.env.VOTE_SECS) || (FAST ? 4 : 30), // lobby: map vote before a match (ends early once everyone voted)
  HIDE: FAST ? 3 : 45,           // hiders hide, monster is blindfolded in its cage
  HUNT: Number(process.env.HUNT_SECS) || (FAST ? 12 : 300),         // monster hunts
  BONUS_EVERY: FAST ? 5 : 120,   // hiders still free after every 2 minutes of hunting...
  BONUS_PTS: 100,                // ...get this many points
  CATCH_PTS: 100,                // monster: points per hider caught
  WIN_SCORE: Number(process.env.WIN_SCORE) || (FAST ? 300 : 1000),  // first player to this many points wins the match
  RADAR_SHOW: 6,                 // how long the monster's radar sweep shows blips (s)
  RADAR_DELAY: FAST ? 2 : 15,    // radar unlocks this long into the hunt (s)
  RADAR_FUZZ: 0.45,              // blips are off by up to this much (radians, ~25 deg): a general direction only
  STEALTH: 3,                    // when the radar fires, hiders get this long to slip away unseen + uncatchable (s)
  END: FAST ? 4 : 12,            // scoreboard
  TAG_RANGE: 2.5,                // server-side sanity check for catches (m)
  // ---- shop + coins (coins are separate from match points and are kept between rounds and matches)
  SHOP: Number(process.env.SHOP_SECS) || (FAST ? 8 : 20),           // pre-round shop (ends early when everyone presses Ready)
  START_COINS: Number(process.env.START_COINS) || 50,               // new players can afford one cheap item
  COIN_EVERY: FAST ? 2 : 30,     // hiders still free get COIN_TICK coins this often during the hunt
  COIN_TICK: 5,
  COIN_SURVIVE: 20,              // hiders still free when the timer runs out
  COIN_CATCH: 20,                // monster, per catch
  COIN_SWEEP: 30,                // monster caught everyone
  COIN_PLAY: 10,                 // everyone who played the round
  COIN_RIP: 5,                   // monster, per limb ripped off
  RIP_SAFE_MS: 1500,
  // ---- the monster picks hiders up: carry them, throw them (into a wall = caught) or pull their head off
  PICKUP_RANGE: 2.3, HOLD_MAX_MS: 15000, STRUGGLE_MIN_MS: 1200, FREE_SAFE_MS: 2000, THROW_MAX: 16, THROW_WINDOW_MS: 3500,             // after losing a limb, a hider can't be grabbed again for this long (time to run)
  FREEZE_MS: 3000, FREEZE_RANGE: 22,
  BLIND_MS: 4000, BLIND_RADIUS: 6, GRENADE_RANGE: 11, GRENADE_FUSE: 900,
  CLOAK_MS: 10000,
};
// What the shop sells. Gear lasts one round; "use" items work once.
const SHOP_ITEMS = [
  { id: 'flash', name: 'Flashlight', cost: 15, roles: ['hider', 'monster'], desc: 'See in the dark areas' },
  { id: 'jump', name: 'Jump Boots', cost: 30, roles: ['hider', 'monster'], desc: 'Jump almost twice as high' },
  { id: 'speed', name: 'Speed Boots', cost: 40, roles: ['hider', 'monster'], desc: 'Sprint (Shift / swing your arms)' },
  { id: 'radar', name: 'Radar', cost: 60, roles: ['monster'], desc: 'One ping: rough direction of hiders', use: true },
  { id: 'grenade', name: 'Blind Grenade', cost: 90, roles: ['hider'], desc: 'Throw it: blinds the monster 4s', use: true },
  { id: 'freeze', name: 'Freeze Gun', cost: 120, roles: ['hider', 'monster'], desc: 'One shot: freezes your target 3s', use: true },
  { id: 'cloak', name: 'Invisibility Cloak', cost: 200, roles: ['hider'], desc: 'Invisible to the monster for 10s', use: true },
];
const SHOP_BY_ID = new Map(SHOP_ITEMS.map((i) => [i.id, i]));
// The monster shop: bought once and kept (turn them on / off). Only work while you're the monster.
const MONSTER_ITEMS = [
  { id: 'hammer', name: 'Hammer Hand', cost: 500, bit: 1, desc: 'A hammer in your right hand: swing it into a monkey to flatten them' },
  { id: 'chainsaw', name: 'Chainsaw Hand', cost: 1000, bit: 2, desc: 'Hold the trigger to start it: cuts up monkeys, and bodies into pieces' },
];
const MONSTER_BY_ID = new Map(MONSTER_ITEMS.map((i) => [i.id, i]));
// Coins survive a reconnect (same browser) while the server keeps running.
const bank = new Map();
const vault = new Map(); // token -> Set of monster-shop items owned (kept like coins)
// Sandbox: everyone starts as a monster and can switch to a monkey; monsters can only kill monkeys.
const SANDBOX_SECS = Number(process.env.SANDBOX_SECS) || (FAST ? 60 : 600);
const SANDBOX_RESPAWN_MS = 3000;
const equipMask = (p) => MONSTER_ITEMS.reduce((m, it) => m | (p.equip.has(it.id) ? it.bit : 0), 0);
const TICK_MS = 1000 / 15;

// Maps (spawns, pick-up props, size) come from the file the client also uses:
// public/js/maps/meta.mjs. Loaded at startup (see the bottom of this file).
let MAPS = {}, LOBBY = 'hub', VOTABLE = [];
const mapOf = (room) => MAPS[room.map] || MAPS[LOBBY];
// Escape mode (The Backrooms): everyone vs server-run monsters. See escape.js.
const isEscape = (room) => mapOf(room).mode === 'escape';
const isSandbox = (room) => mapOf(room).mode === 'sandbox';
const isSchool = (room) => mapOf(room).mode === 'school';
const isSimon = (room) => mapOf(room).mode === 'simon';
const isLeaderMode = (room) => isSchool(room) || isSimon(room); // one leader (the monster), nobody gets hurt
const CLASS_SECS = Number(process.env.CLASS_SECS) || (FAST ? 90 : 480);
const SIMON_SECS = Number(process.env.SIMON_SECS) || (FAST ? 90 : 420);
const QUIZ_MS = 15000, SIMON_MS = 3500;
const WRONG_MS = 20000; // school: a student who got the quiz wrong (or didn't answer) can be killed by the teacher this long
// The Sandbox and the Backrooms can be played alone; the hide-and-seek maps need MIN_PLAYERS.
const isSoloMap = (id) => !!MAPS[id] && (MAPS[id].mode === 'sandbox' || MAPS[id].mode === 'escape');
function minNeeded(room) {
  if (room.map === LOBBY) { // everyone in the lobby voted for a map you can play alone: go with fewer
    const ps = [...room.players.values()].filter((p) => !p.bot);
    return ps.length && ps.every((p) => isSoloMap(room.votes.get(p.id))) ? 1 : CFG.MIN_PLAYERS;
  }
  return isEscape(room) || isSandbox(room) ? 1 : CFG.MIN_PLAYERS;
}
const ESC = Escape.ESC;
if (FAST) ESC.HEADSTART = 3;
ESC.TIME = Number(process.env.ESC_SECS) || (FAST ? 40 : ESC.TIME);
// Customisation: face colour (inside the paint image), hat and accessory (sent as numbers).
const LOOK_MAX = { skin: 8, hat: 8, extra: 5 };
// Limbs a hider still has (bits): 1 left arm, 2 right arm, 4 left leg, 8 right leg.
// The monster rips one off per grab; grabbing the head (or a hider with no limbs left) catches them.
const LIMBS = { armL: 1, armR: 2, legL: 4, legR: 8 };
const ALL_LIMBS = 15;
const LIMB_NAME = { armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg' };
const cleanLook = (l) => {
  const n = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : 0);
  return { skin: n(l && l.skin, LOOK_MAX.skin), hat: n(l && l.hat, LOOK_MAX.hat), extra: n(l && l.extra, LOOK_MAX.extra) };
};

// ---------------------------------------------------------------- static files
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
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
// ---------------------------------------------------------------- admin
// Only one name can be admin, and only with the secret password (ADMIN_KEY, set
// on the host, never in the code). Anyone else using that name gets renamed.
// No ADMIN_KEY set = the built-in password (only its hash is stored here).
const ADMIN_NAME = (process.env.ADMIN_NAME || 'leolove565').toLowerCase();
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const ADMIN_KEY_HASH = ADMIN_KEY ? null : Buffer.from('ffd33f577660793809c7070ed3509cdcaf1db683996f19fb10b96ca33268a5cb', 'hex');
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();
// Names only the admin can wear (anyone else typing one joins as "Player"), so nobody can fake the OWNER tag.
const isReservedName = (name) => { const n = name.toLowerCase().replace(/[^a-z0-9]/g, ''); return n === ADMIN_NAME.replace(/[^a-z0-9]/g, '') || /owner|admin|moderator/.test(n); };
const isAdminLogin = (name, key) => name.toLowerCase() === ADMIN_NAME && typeof key === 'string' && crypto.timingSafeEqual(sha(key), ADMIN_KEY_HASH || sha(ADMIN_KEY));
// Banned players (by device token and by internet address). Kept in memory: a redeploy clears the list.
const bans = new Map(); // ban id -> { name, token, ip, at }
let nextBan = 1;
const isBanned = (token, ip) => [...bans.values()].some((b) => (token && b.token === token) || (ip && b.ip === ip));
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
    room = { name, players: new Map(), phase: 'lobby', phaseEnd: 0, nextBonus: 0, radarAt: 0, radarUsed: false, matchOver: false, winner: null, lastGameSend: 0, items: [], map: LOBBY, votes: new Map(), itemSeq: 0 };
    setMap(room, LOBBY, false);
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
// Switch the room to another map: new pick-up props (fresh ids so clients rebuild them).
function setMap(room, id, send = true) {
  room.map = MAPS[id] ? id : LOBBY;
  if (isEscape(room)) Escape.newLayout(room); else room.esc = null;
  room.items =mapOf(room).items.map(([type, x, z, yaw]) => ({ id: ++room.itemSeq, type, sx: x, sz: z, syaw: yaw }));
  resetItems(room, send);
}
// Most votes wins (ties: random among the leaders; nobody voted: random map).
function pickMap(room) {
  const counts = voteCounts(room);
  let best = [], top = 0;
  for (const id of VOTABLE) {
    const c = counts[id] || 0;
    if (c > top) { top = c; best = [id]; } else if (c === top) best.push(id);
  }
  return best[Math.floor(Math.random() * best.length)];
}
function voteCounts(room) {
  const counts = {};
  for (const [pid, id] of room.votes) if (room.players.has(pid)) counts[id] = (counts[id] || 0) + 1;
  return counts;
}
// ---------------------------------------------------------------- NPC monkeys (sandbox)
// A bot is a player with no connection. The player who added it moves it (their browser
// knows the walls) and sends its position; if they leave, someone else takes it over.
const MAX_BOTS = 6;
const deadSocket = { readyState: 3, send() {}, close() {} };
let botSeq = 0;
function addBot(room, owner) {
  if (!isSandbox(room) || room.phase !== 'hunt') return;
  const bots = [...room.players.values()].filter((o) => o.bot);
  if (bots.length >= MAX_BOTS) { send(owner.ws, { t: 'event', kind: 'deny', msg: `Already ${MAX_BOTS} NPC monkeys` }); return; }
  if (room.players.size >= CFG.MAX_PLAYERS) { send(owner.ws, { t: 'event', kind: 'deny', msg: 'The room is full' }); return; }
  const id = nextId++;
  const S = mapOf(room).spawns.hider, a = Math.random() * Math.PI * 2, r = S.r0 + Math.random() * (S.r1 - S.r0);
  const x = S.x + Math.cos(a) * r, z = S.z + Math.sin(a) * r;
  const b = {
    id, ws: deadSocket, room, bot: true, owner: owner.id,
    name: `NPC Monkey ${++botSeq % 100}`, admin: false, ip: '',
    role: 'hider', look: { skin: Math.floor(Math.random() * LOOK_MAX.skin), hat: Math.floor(Math.random() * LOOK_MAX.hat), extra: 0 },
    pos: [x, 1.5, z], yaw: 0, l: [x, 1, z], r: [x, 1, z], paint: null,
    lastTag: 0, score: 0, roundPts: 0, roundCoins: 0, playedRound: room.round,
    token: 'bot' + id, limbs: ALL_LIMBS, ripSafeUntil: 0,
    owned: new Set(), equip: new Set(), coins: 0, gear: new Set(), uses: {}, ready: true,
    cloakUntil: 0, frozenUntil: 0, blindUntil: 0, flash: false, fd: [0, 0, -1], g: 0, stealthUntil: 0, monsterRound: Infinity,
  };
  room.players.set(id, b);
  broadcast(room, { t: 'look', id, look: b.look });
  broadcast(room, { t: 'bot', id, owner: owner.id, x, z });
  broadcast(room, { t: 'event', kind: 'join', msg: `${owner.name} added ${b.name}` });
  broadcastGame(room);
}
function removeBots(room) {
  for (const b of [...room.players.values()].filter((o) => o.bot)) {
    release(room, b.id);
    room.players.delete(b.id);
    broadcast(room, { t: 'leave', id: b.id });
  }
}
// The bot's owner left: hand its bots to another player (or remove them if nobody is left).
function rehomeBots(room, leaverId) {
  const human = [...room.players.values()].find((o) => !o.bot && o.id !== leaverId);
  for (const b of room.players.values()) {
    if (!b.bot || b.owner !== leaverId) continue;
    if (!human) continue;
    b.owner = human.id;
    broadcast(room, { t: 'bot', id: b.id, owner: human.id, x: b.pos[0], z: b.pos[2] });
  }
}

// Back to the lobby hub to vote for the next map.
function goLobby(room) {
  removeBots(room);
  room.votes.clear();
  setMap(room, LOBBY, false);
  for (const p of room.players.values()) {
    p.role = 'lobby';
    clearGear(p);
  }
  room.winner = null;
  room.matchOver = false;
  if (room.players.size >= minNeeded(room)) setPhase(room, 'countdown', CFG.VOTE);
  else setPhase(room, 'lobby', 0);
  broadcast(room, itemsMsg(room));
  for (const p of room.players.values()) { wallet(p); spawnPlayer(p, 'hider'); }
}

// Drop whatever this player is carrying where they stand.
function dropHeld(p, send = true) {
  const it = p.room.items.find((i) => i.holder === p.id);
  if (!it) return;
  Object.assign(it, { x: p.pos[0], z: p.pos[2], holder: null, placedBy: null });
  if (send) broadcast(p.room, itemsMsg(p.room));
}

// ---------------------------------------------------------------- carrying hiders
// room.holds: victim id -> { by: monster id, hand: 'l' | 'r', at: time picked up }
function holdOf(room, id) { return room.holds && room.holds.get(id); }
function holdingWho(room, monsterId) {
  if (room.holds) for (const [vid, h] of room.holds) if (h.by === monsterId) return vid;
  return 0;
}
// Let go of a carried hider. how: 'drop' (fell out of your hands), 'free' (they struggled loose)
function release(room, victimId, how = 'drop') {
  if (!room.holds || !room.holds.delete(victimId)) return;
  broadcast(room, { t: 'fx', kind: 'release', id: victimId, how });
}
function releaseAll(room) { if (room.holds) for (const id of [...room.holds.keys()]) release(room, id); }

const inRound = (room) => room.phase === 'shop' || room.phase === 'hide' || room.phase === 'hunt';
// You can shop in the pre-round shop, and also in the lobby / countdown before a round.
const canShop = (room) => room.phase === 'shop' || room.phase === 'lobby' || room.phase === 'countdown';

// ---------------------------------------------------------------- coins + gear
// Outside a round (lobby, countdown, scoreboard) the basics are free to try out.
const hasGear = (p, id) => !inRound(p.room) || p.gear.has(id) || (id === 'flash' && isEscape(p.room)); // flashlights are free in the Backrooms
function wallet(p, extra) {
  send(p.ws, { t: 'wallet', coins: p.coins, gear: [...p.gear], uses: p.uses, ready: p.ready, owned: [...p.owned], equip: [...p.equip], ...extra });
}
function coin(p, n, why) {
  p.coins += n;
  p.roundCoins += n;
  bank.delete(p.token);
  bank.set(p.token, p.coins);
  if (bank.size > 5000) bank.delete(bank.keys().next().value);
  wallet(p, { gain: n, why });
}
function clearGear(p) {
  p.limbs = ALL_LIMBS; // limbs grow back every round
  p.ripSafeUntil = 0;
  p.gear = new Set();
  p.uses = {};
  p.ready = false;
  p.cloakUntil = p.frozenUntil = p.blindUntil = 0;
}
const opposite = (a, b) => (a.role === 'monster' && b.role === 'hider') || (a.role === 'hider' && b.role === 'monster');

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
    radarIn: room.phase === 'hunt' ? Math.max(0, room.radarAt - t) : null, // ms until the radar unlocks
    winner: room.winner,
    min: CFG.MIN_PLAYERS,
    solo: VOTABLE.filter(isSoloMap), // maps you can play alone
    target: CFG.WIN_SCORE,
    map: room.map,
    votes: room.map === LOBBY ? voteCounts(room) : null,
    esc: isEscape(room) ? Escape.state(room) : undefined, // the Backrooms: maze seed, keys found, tripped wires, who got out
    // [id, name, role, score, ready in the shop, map voted for, limbs left, monster gear on (1 hammer, 2 chainsaw), NPC, owner (the admin)]
    players: [...room.players.values()].map((p) => [p.id, p.name, p.role, p.score, p.ready ? 1 : 0, room.votes.get(p.id) || '', p.limbs, equipMask(p), p.bot ? 1 : 0, p.admin ? 1 : 0]),
    sandbox: isSandbox(room) || undefined,
    mode: isLeaderMode(room) ? mapOf(room).mode : undefined, // 'school' | 'simon'
  });
}

function spawnPlayer(p, kind) {
  const S = mapOf(p.room).spawns;
  if (p.room.esc) {
    send(p.ws, { t: 'spawn', ...Escape.spawnPoint(p.room) });
  } else if (kind === 'monster') {
    send(p.ws, { t: 'spawn', ...S.monster });
  } else {
    const a = Math.random() * Math.PI * 2;
    const r = S.hider.r0 + Math.random() * (S.hider.r1 - S.hider.r0); // ring around the middle (well, fountain...)
    const yaw = isLeaderMode(p.room) ? 0 : Math.random() * Math.PI * 2; // school / Simon Says: face the front
    send(p.ws, { t: 'spawn', x: S.hider.x + Math.cos(a) * r, z: S.hider.z + Math.sin(a) * r, yaw });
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

// Sandbox: no shop, no hiding, no scores. Everyone is a monster to start with and can
// switch to a monkey (and back) any time. Monsters can only kill monkeys; a killed
// monkey gets back up a few seconds later. Ends after SANDBOX_SECS, back to the lobby.
function startSandbox(room) {
  room.round = (room.round || 0) + 1;
  room.winner = null;
  resetItems(room);
  for (const p of room.players.values()) {
    clearGear(p);
    p.role = 'monster';
    p.roundPts = 0; p.roundCoins = 0;
    p.playedRound = room.round;
    spawnPlayer(p, 'hider');
  }
  room.nextBonus = Infinity;
  room.nextCoin = Infinity;
  room.radarAt = Infinity;
  setPhase(room, 'hunt', SANDBOX_SECS);
  for (const p of room.players.values()) wallet(p);
  broadcast(room, { t: 'event', kind: 'start', msg: 'SANDBOX! Everyone is a monster. Open the menu to become a monkey' });
}
// ---------------------------------------------------------------- school + Simon Says
// One leader (picked like the monster): the teacher / Simon. Everyone else plays.
// Nobody can be hurt. One round, then back to the lobby.
function startLeaderMode(room) {
  room.round = (room.round || 0) + 1;
  room.winner = null;
  room.quiz = null; room.simon = null;
  room.startPlayers = room.players.size - 1; // Simon Says: how many played (a lone player isn't the "last one in")
  resetItems(room);
  const lead = pickMonster(room);
  lead.monsterRound = room.round;
  for (const p of room.players.values()) {
    clearGear(p);
    p.role = p === lead ? 'monster' : 'hider';
    p.score = 0; p.roundPts = 0; p.roundCoins = 0;
    p.playedRound = room.round;
    spawnPlayer(p, p.role === 'monster' ? 'monster' : 'hider');
  }
  room.nextBonus = Infinity;
  room.nextCoin = Infinity;
  room.radarAt = Infinity;
  setPhase(room, 'hunt', isSchool(room) ? CLASS_SECS : SIMON_SECS);
  for (const p of room.players.values()) wallet(p);
  broadcast(room, { t: 'event', kind: 'start', msg: isSchool(room) ? `${lead.name} is the TEACHER! Class is in session` : `${lead.name} is SIMON! Do what Simon says...` });
}

const QUIZ_KINDS = ['math1', 'math2', 'tf', 'spell'];
const TRUE_FALSE = [
  ['The sun is a star', 0], ['Spiders have 6 legs', 1], ['Water freezes at 0 degrees C', 0], ['A week has 8 days', 1],
  ['The moon makes its own light', 1], ['Penguins can fly', 1],
  ['A triangle has 3 sides', 0], ['Fish breathe with gills', 0], ['The Pacific is the biggest ocean', 0], ['Sound travels faster than light', 1],
  ['Monkeys are mammals', 0], ['10 x 10 = 1000', 1], ['A year has 12 months', 0], ['Plants need sunlight to grow', 0],
  ['Snakes have legs', 1], ['Earth goes around the sun', 0], ['A spider is an insect', 1], ['Ice is lighter than water', 0], ['The Earth is flat', 1],
];
const SPELLING = [
  ['because', 'becuase', 'becaus', 'beacause'], ['friend', 'freind', 'frend', 'friennd'], ['school', 'skool', 'schol', 'shcool'],
  ['monkey', 'monkee', 'munkey', 'mokney'], ['banana', 'bananna', 'bannana', 'banan'], ['separate', 'seperate', 'seprate', 'separete'],
  ['necessary', 'neccessary', 'necesary', 'nesessary'], ['beautiful', 'beutiful', 'beautifull', 'butiful'], ['library', 'libary', 'liberry', 'librery'],
  ['Wednesday', 'Wensday', 'Wednsday', 'Wendesday'], ['jungle', 'jungel', 'jungal', 'jungl'], ['teacher', 'teecher', 'techer', 'teachur'],
];
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function makeQuestion(kind) {
  const R = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const numbers = (ans) => { // the right answer and three close wrong ones
    const set = new Set([ans]);
    while (set.size < 4) { const w = ans + R(-10, 10); if (w >= 0 && w !== ans) set.add(w); }
    const choices = shuffle([...set]).map(String);
    return { choices, answer: choices.indexOf(String(ans)) };
  };
  if (kind === 'math1') {
    const a = R(2, 30), b = R(2, 30);
    if (Math.random() < 0.5) return { q: `${a} + ${b} = ?`, ...numbers(a + b) };
    return { q: `${Math.max(a, b)} - ${Math.min(a, b)} = ?`, ...numbers(Math.max(a, b) - Math.min(a, b)) };
  }
  if (kind === 'math2') {
    const a = R(2, 12), b = R(2, 12);
    if (Math.random() < 0.5) return { q: `${a} x ${b} = ?`, ...numbers(a * b) };
    return { q: `${a * b} ÷ ${b} = ?`, ...numbers(a) };
  }
  if (kind === 'tf') {
    const [q, wrong] = TRUE_FALSE[R(0, TRUE_FALSE.length - 1)];
    return { q: `True or false: ${q}`, choices: ['TRUE', 'FALSE'], answer: wrong };
  }
  const words = SPELLING[R(0, SPELLING.length - 1)];
  const choices = shuffle([...words]);
  return { q: 'Which one is spelled right?', choices, answer: choices.indexOf(words[0]) };
}
function startQuiz(room, teacher, kind) {
  const q = makeQuestion(kind);
  room.quiz = { id: (room.quizSeq = (room.quizSeq || 0) + 1), kind, ...q, endsAt: now() + QUIZ_MS, answers: new Map() };
  broadcast(room, { t: 'quiz', id: room.quiz.id, kind, q: q.q, choices: q.choices, ms: QUIZ_MS, by: teacher.name });
}
function updateQuiz(room) {
  const z = room.quiz;
  if (!z) return;
  const kids = [...room.players.values()].filter((p) => p.role === 'hider');
  if (now() >= z.endsAt || (kids.length && kids.every((p) => z.answers.has(p.id)))) finishQuiz(room);
}
// Right answers: +100 points and 10 coins; the fastest right answer +50 more.
function finishQuiz(room) {
  const z = room.quiz;
  room.quiz = null;
  const right = [...z.answers].filter(([, a]) => a.c === z.answer).sort((a, b) => a[1].t - b[1].t).map(([id]) => id);
  // wrong answer or no answer: the teacher can get them for a while
  const wrong = [...room.players.values()].filter((p) => p.role === 'hider' && !right.includes(p.id)).map((p) => p.id);
  for (const id of wrong) room.players.get(id).wrongUntil = now() + WRONG_MS;
  right.forEach((id, i) => { const p = room.players.get(id); if (p) { award(p, i === 0 ? 150 : 100); coin(p, 10, 'right answer'); } });
  const teacher = [...room.players.values()].find((p) => p.role === 'monster');
  if (teacher) coin(teacher, 5, 'gave a quiz');
  const first = right.length ? room.players.get(right[0]) : null;
  broadcast(room, { t: 'quizres', id: z.id, answer: z.answer, right, wrong, ms: WRONG_MS, fastest: right[0] || 0 });
  broadcast(room, { t: 'event', kind: 'quiz', msg: `Answer: ${z.choices[z.answer]} - ${right.length} got it right${first ? ` (fastest: ${first.name})` : ''}` });
  if (wrong.length) broadcast(room, { t: 'event', kind: 'wrong', msg: `WRONG: ${wrong.map((id) => room.players.get(id).name).join(', ')} - the teacher can get you for ${WRONG_MS / 1000} s!` });
  broadcastGame(room);
}
function endClass(room) {
  const kids = [...room.players.values()].filter((p) => p.role === 'hider').sort((a, b) => b.roundPts - a.roundPts);
  const top = kids[0];
  if (top && top.roundPts > 0) coin(top, 50, 'top of the class');
  endRound(room, 'hiders', top && top.roundPts > 0 ? `Class dismissed! Top of the class: ${top.name}` : 'Class dismissed!');
}

const SIMON_CMDS = ['jump', 'crouch', 'hands', 'spin', 'freeze'];
// After the command's time (plus a moment for answers to arrive): who got it wrong is out.
// Simon says X: you had to do it. No "Simon says": you must NOT do it.
function updateSimon(room) {
  const s = room.simon;
  if (!s || now() < s.endsAt + 700) return;
  room.simon = null;
  const out = [];
  for (const p of room.players.values()) {
    if (p.role !== 'hider') continue;
    const did = s.did.get(p.id) || false;
    if (s.says ? !did : did) { p.role = 'spectator'; out.push(p); }
  }
  const lead = [...room.players.values()].find((p) => p.role === 'monster');
  if (lead && out.length) coin(lead, 5 * out.length, 'players out');
  for (const p of room.players.values()) if (p.role === 'hider') award(p, 20);
  broadcast(room, { t: 'simon', act: 'res', id: s.id, out: out.map((p) => p.id) });
  broadcast(room, { t: 'event', kind: 'simon', msg: out.length ? `OUT: ${out.map((p) => p.name).join(', ')}` : 'Nobody is out!' });
  broadcastGame(room);
  const left = [...room.players.values()].filter((p) => p.role === 'hider');
  if (left.length === 1 && room.startPlayers >= 2) {
    award(left[0], 300);
    coin(left[0], 50, 'won Simon Says');
    endRound(room, 'hiders', `${left[0].name} wins Simon Says!`);
  } else if (left.length === 0) endRound(room, 'monster', 'Everyone is out - Simon wins!');
}

// Sandbox: switch yourself between monster and monkey.
function sandboxRole(room, p, role) {
  if (!isSandbox(room) || room.phase !== 'hunt' || (role !== 'monster' && role !== 'hider') || p.role === role) return;
  if (p.role === 'spectator') return; // dead: wait to get back up
  release(room, p.id);
  const vid = holdingWho(room, p.id);
  if (vid) release(room, vid);
  dropHeld(p);
  p.role = role;
  p.limbs = ALL_LIMBS;
  p.ripSafeUntil = now() + CFG.RIP_SAFE_MS;
  broadcastGame(room);
  broadcast(room, { t: 'event', kind: 'role', id: p.id, msg: `${p.name} is now a ${role === 'monster' ? 'MONSTER' : 'monkey'}` });
}

function startRound(room) {
  if (isSandbox(room)) { startSandbox(room); return; }
  if (isLeaderMode(room)) { startLeaderMode(room); return; }
  const list = [...room.players.values()];
  room.round = (room.round || 0) + 1;
  const escape = isEscape(room);
  // Escape mode: no player monster (the server runs it), and a fresh maze every round
  const monster = escape ? null : pickMonster(room);
  if (monster) monster.monsterRound = room.round;
  room.winner = null;
  resetItems(room);
  if (escape) { Escape.startRound(room, api); broadcastGame(room); } // clients build the new maze before they're moved into it
  for (const p of list) {
    p.role = p === monster ? 'monster' : 'hider';
    p.roundPts = 0;
    p.roundCoins = 0;
    p.playedRound = room.round;
    // Gear bought before the round is kept if your role can use it, refunded if not.
    const refund = [...p.gear].map((id) => SHOP_BY_ID.get(id)).filter((it) => it && !it.roles.includes(p.role));
    const keep = new Set([...p.gear].filter((id) => !refund.some((it) => it.id === id)));
    const uses = {};
    for (const id of keep) if (SHOP_BY_ID.get(id).use) uses[id] = 1;
    clearGear(p);
    p.gear = keep;
    p.uses = uses;
    if (refund.length) {
      p.coins += refund.reduce((a, it) => a + it.cost, 0);
      bank.set(p.token, p.coins);
      send(p.ws, { t: 'event', kind: 'refund', msg: `Refunded ${refund.map((it) => it.name).join(', ')} (${p.role === 'monster' ? 'hiders' : 'monster'} only)` });
    }
    spawnPlayer(p, p.role);
  }
  setPhase(room, 'shop', CFG.SHOP);
  for (const p of list) wallet(p);
  broadcast(room, { t: 'event', kind: 'shop', msg: escape ? 'Escape the Backrooms! Shop is open (flashlights are free here)' : `${monster.name} is the MONSTER! Shop is open` });
}

function startHide(room) {
  if (isEscape(room)) {
    setPhase(room, 'hide', ESC.HEADSTART);
    broadcast(room, { t: 'event', kind: 'start', msg: 'Find the RED key. Something down here is waking up...' });
    return;
  }
  setPhase(room, 'hide', CFG.HIDE);
  broadcast(room, { t: 'event', kind: 'start', msg: 'Hide! The monster is released soon' });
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
  const escape = isEscape(room);
  room.winner = winner;
  room.matchOver = !!matchWinner || escape || isSandbox(room) || isLeaderMode(room);
  room.quiz = null; room.simon = null; // an escape attempt / a sandbox is one round, then back to the lobby
  setPhase(room, 'end', CFG.END);
  for (const p of room.players.values()) if (p.playedRound === room.round) coin(p, CFG.COIN_PLAY, 'for playing');
  const rows = [...room.players.values()]
    .sort((a, b) => b.score - a.score || b.roundPts - a.roundPts)
    .map((p) => [p.id, p.name, p.score, p.roundPts, p.role, p.playedRound === room.round ? p.roundCoins : 0,
      !escape || p.playedRound !== room.round ? '' : p.escaped ? 'escaped' : 'caught']);
  let title = null;
  if (escape) {
    const n = room.esc.out.length;
    title = n ? `${n} ESCAPED!` : 'NOBODY ESCAPED';
  }
  broadcast(room, { t: 'scores', rows, winner, msg, title, target: CFG.WIN_SCORE, match: matchWinner ? [matchWinner.id, matchWinner.name] : null });
  broadcast(room, { t: 'event', kind: 'end', msg: matchWinner ? `${matchWinner.name} WINS THE MATCH!` : msg });
}

// Returns true if the round ended.
function checkEnd(room) {
  if (isEscape(room)) return Escape.checkEnd(room, api);
  if (isSandbox(room)) return false; // the sandbox only ends when its time is up
  if (isLeaderMode(room)) {
    if (room.phase !== 'hunt') return false;
    const lead = [...room.players.values()].some((p) => p.role === 'monster');
    if (!lead) { endRound(room, 'hiders', isSchool(room) ? 'The teacher left - class dismissed!' : 'Simon left - game over!'); return true; }
    if (![...room.players.values()].some((p) => p.role === 'hider')) { endRound(room, 'monster', isSchool(room) ? 'No students left!' : 'Everyone is out - Simon wins!'); return true; }
    return false;
  }
  let hiders = 0, monsters = 0;
  for (const p of room.players.values()) {
    if (p.role === 'hider') hiders++;
    else if (p.role === 'monster') monsters++;
  }
  if (hiders === 0) {
    if (room.phase === 'hunt') for (const p of room.players.values()) if (p.role === 'monster') coin(p, CFG.COIN_SWEEP, 'caught everyone');
    endRound(room, 'monster', 'The monster caught everyone!');
    return true;
  }
  if (monsters === 0) { endRound(room, 'hiders', 'The monster left - hiders win!'); return true; }
  return false;
}

function updateRoom(room) {
  const n = room.players.size;
  const left = room.phaseEnd - now();
  switch (room.phase) {
    case 'lobby':
      if (n >= minNeeded(room)) setPhase(room, 'countdown', room.map === LOBBY ? (n < CFG.MIN_PLAYERS ? 5 : CFG.VOTE) : CFG.COUNTDOWN); // playing alone: go soon
      break;
    case 'countdown':
      if (n < minNeeded(room)) {
        if (room.map !== LOBBY) goLobby(room);
        else setPhase(room, 'lobby', 0);
      } else if (room.map === LOBBY && left > 5000 && [...room.players.values()].every((p) => room.votes.has(p.id))) {
        setPhase(room, 'countdown', 5); // everyone voted: go soon
      } else if (left <= 0) {
        if (room.map === LOBBY) {
          const id = pickMap(room);
          setMap(room, id);
          for (const p of room.players.values()) p.score = 0; // a new match on the new map
          broadcastGame(room); // clients build the new map before they're moved onto it
          broadcast(room, { t: 'event', kind: 'map', msg: `Next map: ${MAPS[id].name}!` });
        }
        startRound(room);
      }
      break;
    case 'shop': {
      if (checkEnd(room)) break;
      const shoppers = [...room.players.values()].filter((p) => p.role === 'hider' || p.role === 'monster');
      if (left <= 0 || shoppers.every((p) => p.ready)) startHide(room);
      break;
    }
    case 'hide':
      if (checkEnd(room)) break;
      if (left <= 0 && isEscape(room)) {
        Escape.startHunt(room);
        setPhase(room, 'hunt', ESC.TIME);
        room.nextBonus = Infinity;
        room.nextCoin = now() + CFG.COIN_EVERY * 1000;
        broadcast(room, { t: 'event', kind: 'hunt', msg: `It's awake. ${room.esc.npcs.length > 1 ? `${room.esc.npcs.length} of them.` : 'Keep moving.'}` });
      } else if (left <= 0) {
        setPhase(room, 'hunt', CFG.HUNT);
        room.nextBonus = now() + CFG.BONUS_EVERY * 1000;
        room.radarAt = now() + CFG.RADAR_DELAY * 1000;
        room.nextCoin = now() + CFG.COIN_EVERY * 1000;
        broadcastGame(room);
        broadcast(room, { t: 'event', kind: 'hunt', msg: 'The monster is loose!' });
      }
      break;
    case 'hunt':
      if (checkEnd(room)) break;
      if (now() >= room.nextCoin) {
        room.nextCoin += CFG.COIN_EVERY * 1000;
        for (const p of room.players.values()) if (p.role === 'hider') coin(p, CFG.COIN_TICK, room.esc ? 'still alive' : 'still hidden');
      }
      if (isSchool(room)) { updateQuiz(room); if (left <= 0) { endClass(room); break; } }
      if (isSimon(room)) {
        updateSimon(room);
        if (room.phase !== 'hunt') break;
        if (left <= 0) { const still = [...room.players.values()].filter((p) => p.role === 'hider'); endRound(room, 'hiders', `Time is up! Still in: ${still.map((p) => p.name).join(', ')}`); break; }
      }
      if (isLeaderMode(room)) break;
      if (room.esc) {
        if (left <= 0) Escape.timeUp(room, api);
        break;
      }
      if (now() >= room.nextBonus) {
        const free = [...room.players.values()].filter((p) => p.role === 'hider');
        for (const p of free) award(p, CFG.BONUS_PTS);
        room.nextBonus += CFG.BONUS_EVERY * 1000;
        const span = CFG.BONUS_EVERY >= 60 ? `${CFG.BONUS_EVERY / 60} minutes` : `${CFG.BONUS_EVERY}s`;
        broadcast(room, { t: 'event', kind: 'bonus', ids: free.map((p) => p.id), msg: `Hidden for another ${span}: hiders +${CFG.BONUS_PTS}!` });
        broadcastGame(room);
        if (checkMatch(room)) break;
      }
      if (left <= 0 && isSandbox(room)) { endRound(room, null, 'Sandbox time is up!'); break; }
      if (left <= 0) {
        const survivors = [...room.players.values()].filter((p) => p.role === 'hider');
        for (const p of survivors) coin(p, CFG.COIN_SURVIVE, 'survived the round');
        endRound(room, 'hiders', `Hiders survive! (${survivors.map((p) => p.name).join(', ')})`);
      }
      break;
    case 'end':
      if (left <= 0 && (room.matchOver || n < minNeeded(room))) {
        // match over (or not enough players left): everyone back to the lobby to vote
        if (room.matchOver) for (const p of room.players.values()) p.score = 0;
        broadcast(room, { t: 'event', kind: 'match', msg: room.matchOver ? 'Back to the lobby - vote for the next map!' : 'Not enough players - back to the lobby' });
        goLobby(room);
      } else if (left <= 0) {
        // next round on the same map
        for (const p of room.players.values()) {
          p.role = 'lobby';
          clearGear(p); // gear only lasts one round
          wallet(p);
          spawnPlayer(p, 'hider');
        }
        room.winner = null;
        resetItems(room);
        setPhase(room, 'countdown', CFG.COUNTDOWN);
      }
      break;
  }
}

// What escape.js may call back into.
const api = {
  LIMBS, LIMB_NAME, broadcast, broadcastGame, send, dropHeld, award, coin,
  endRound: (room, winner, msg) => endRound(room, winner, msg),
};

function tick() {
  for (const room of rooms.values()) {
    updateRoom(room);
    if (room.esc && rooms.get(room.name) === room) Escape.tick(room, api, TICK_MS / 1000);
    // carried hiders: let go when the hunt is over, someone changed role, they drifted apart or it took too long
    if (room.holds && room.holds.size) {
      for (const [vid, h] of [...room.holds]) {
        const v = room.players.get(vid), mon = room.players.get(h.by);
        if (room.phase !== 'hunt' || !v || !mon || v.role !== 'hider' || mon.role !== 'monster'
          || dist2D(v.pos, mon.pos) > 5 || now() - h.at > CFG.HOLD_MAX_MS) {
          if (v && now() - h.at > CFG.HOLD_MAX_MS) v.ripSafeUntil = now() + CFG.FREE_SAFE_MS;
          release(room, vid);
        }
      }
    }
    const ps = [];
    for (const p of room.players.values()) {
      // [id, head xyz, yaw, left hand xyz, right hand xyz, flashlight on, flashlight dir xyz, feet height, in VR]
      ps.push([p.id, r2(p.pos[0]), r2(p.pos[1]), r2(p.pos[2]), r2(p.yaw),
        r2(p.l[0]), r2(p.l[1]), r2(p.l[2]), r2(p.r[0]), r2(p.r[1]), r2(p.r[2]),
        p.flash ? 1 : 0, r2(p.fd[0]), r2(p.fd[1]), r2(p.fd[2]), r2(p.g), p.vr ? 1 : 0,
        p.saw ? 1 : 0, ...(p.rq || [0, 0, 0, 0])]); // chainsaw running, weapon hand turn
    }
    // npc: the Backrooms monsters [x, z, yaw, state, speed]
    const npc = room.esc && room.phase === 'hunt' ? Escape.npcSnap(room) : undefined;
    // hold: who is being carried [victim id, monster id, hand]
    const hold = room.holds && room.holds.size ? [...room.holds].map(([vid, h]) => [vid, h.by, h.hand]) : undefined;
    if (ps.length) broadcast(room, { t: 'snap', ps, npc, hold });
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
  const token = typeof m.token === 'string' && /^[a-z0-9]{8,40}$/.test(m.token) ? m.token : '';
  let name = cleanName(m.name);
  const admin = isAdminLogin(name, m.adminKey);
  if (!admin && isReservedName(name)) name = 'Player'; // the admin's name (and "owner", "admin") are reserved
  if (!admin && isBanned(token, ws.ip)) {
    send(ws, { t: 'banned' });
    ws.close();
    return null;
  }
  const room = pickRoom(cleanRoom(m.room));
  if (room.players.size >= CFG.MAX_PLAYERS) {
    send(ws, { t: 'full' });
    ws.close();
    return null;
  }
  const p = {
    id: nextId++, ws, room,
    name, admin, ip: ws.ip,
    role: isSandbox(room) && room.phase === 'hunt' ? 'monster' : inRound(room) ? 'spectator' : 'lobby', // sandbox: join in as a monster
    look: cleanLook(m.look),
    pos: [0, 1.6, 0], yaw: 0, l: [0, 1, 0], r: [0, 1, 0],
    paint: validPaint(m.paint),
    lastTag: 0, score: 0, roundPts: 0, roundCoins: 0, playedRound: -1,
    token: token || 'anon' + nextId,
    limbs: ALL_LIMBS, ripSafeUntil: 0,
    owned: new Set(vault.get(token) || []), equip: new Set(), // monster shop: owned for good, turned on / off
    coins: CFG.START_COINS, gear: new Set(), uses: {}, ready: false, cloakUntil: 0, frozenUntil: 0, blindUntil: 0,
    flash: false, fd: [0, 0, -1], // flashlight on + pointing direction
    g: 0, // feet height (standing on crates, up a tree, ...)
    stealthUntil: 0,
    monsterRound: -1, // last round this player was the monster (-1 = never)
  };
  if (bank.has(p.token)) p.coins = bank.get(p.token);
  p.equip = new Set([...p.owned].slice(-1)); // one weapon on at a time (the last one bought)
  room.players.set(p.id, p);
  send(ws, { t: 'welcome', id: p.id, room: room.name, cfg: CFG, shop: SHOP_ITEMS, monsterShop: MONSTER_ITEMS, map: room.map, seed: room.esc ? room.esc.seed : undefined, admin, name });
  if (admin) adminInfo(p);
  if (!admin && cleanName(m.name).toLowerCase() === ADMIN_NAME) {
    const msg = !m.adminKey ? 'Type the admin password on the start screen'
      : 'Wrong admin password';
    send(ws, { t: 'event', kind: 'deny', msg });
  } else if (!admin && m.adminKey) {
    send(ws, { t: 'event', kind: 'deny', msg: `The owner password only works with the owner's name (you typed "${cleanName(m.name)}")` });
  } else if (!admin && isReservedName(cleanName(m.name))) {
    send(ws, { t: 'event', kind: 'deny', msg: 'That name is only for the owner - you joined as "Player"' });
  }
  wallet(p);
  for (const o of room.players.values()) {
    if (o === p) continue;
    if (o.paint) send(ws, { t: 'paint', id: o.id, d: o.paint });
    send(ws, { t: 'look', id: o.id, look: o.look });
  }
  broadcast(room, { t: 'look', id: p.id, look: p.look }, p.id);
  if (p.paint) broadcast(room, { t: 'paint', id: p.id, d: p.paint }, p.id);
  send(ws, itemsMsg(room));
  spawnPlayer(p, 'hider');
  broadcastGame(room);
  broadcast(room, { t: 'event', kind: 'join', msg: `${p.name} joined${p.role === 'spectator' ? ' (spectating until next round)' : ''}` });
  return p;
}

// The admin panel's list: players in the admin's room and everyone banned.
function adminInfo(p) {
  send(p.ws, { t: 'admin', players: [...p.room.players.values()].filter((o) => o !== p).map((o) => [o.id, o.name, o.role, o.bot ? 1 : 0]),
    bans: [...bans].map(([id, b]) => [id, b.name]) });
}
// Admin kill: the head comes off. In a round a hider becomes a ghost and a killed
// monster ends the round; outside a round they get back up a moment later.
function adminKill(room, admin, o) {
  if (o.role === 'spectator') return;
  const sandbox = isSandbox(room) && room.phase === 'hunt';
  release(room, o.id);
  const vid = holdingWho(room, o.id);
  if (vid) release(room, vid);
  broadcast(room, { t: 'fx', kind: 'rip', id: o.id, part: 'head', from: admin.id, limbs: o.limbs });
  broadcast(room, { t: 'event', kind: 'killed', id: o.id, msg: `${o.name} was killed by the admin` });
  if (sandbox) {
    sandboxDeath(room, o);
  } else if (inRound(room) && o.role === 'hider') {
    o.role = 'spectator';
    dropHeld(o);
    broadcastGame(room);
    checkEnd(room);
  } else if (inRound(room) && o.role === 'monster') {
    endRound(room, 'hiders', `The admin killed the monster (${o.name})! Hiders win the round.`);
  } else {
    setTimeout(() => { if (room.players.get(o.id) === o) spawnPlayer(o, 'hider'); }, 1500);
  }
}

// A hider is out: ghost until the next round, points + coins to the monster.
// Sandbox: dead for a few seconds, then back up as a monkey at the start.
function sandboxDeath(room, o) {
  const was = o.role;
  o.role = 'spectator';
  release(room, o.id);
  const vid = holdingWho(room, o.id);
  if (vid) release(room, vid);
  o.thrownUntil = 0;
  dropHeld(o);
  broadcastGame(room);
  setTimeout(() => {
    if (room.players.get(o.id) !== o || !isSandbox(room) || room.phase !== 'hunt' || o.role !== 'spectator') return;
    o.role = was === 'monster' ? 'monster' : 'hider';
    o.limbs = ALL_LIMBS;
    o.ripSafeUntil = now() + CFG.FREE_SAFE_MS;
    spawnPlayer(o, 'hider');
    broadcastGame(room);
  }, SANDBOX_RESPAWN_MS);
}

function catchHider(room, p, target, msg) {
  if (isSandbox(room)) { // no points or coins in the sandbox: they just get back up
    sandboxDeath(room, target);
    broadcast(room, { t: 'event', kind: 'caught', id: target.id, msg: msg.replace(/ \+\d+$/, '') });
    return;
  }
  target.role = 'spectator'; // caught: watch the rest of the round as a ghost (only ever 1 monster)
  release(room, target.id);
  target.thrownUntil = 0;
  dropHeld(target);
  award(p, CFG.CATCH_PTS);
  coin(p, CFG.COIN_CATCH, 'catch');
  broadcast(room, { t: 'event', kind: 'caught', id: target.id, msg });
  broadcastGame(room);
  if (!checkMatch(room)) checkEnd(room);
}

function handle(p, m) {
  const room = p.room;
  switch (m.t) {
    case 's':
      if (isVec(m.p)) p.pos = m.p;
      if (isNum(m.y)) p.yaw = m.y;
      if (isVec(m.l)) p.l = m.l;
      p.flash = m.f === 1 && hasGear(p, 'flash');
      if (isVec(m.fd)) p.fd = m.fd;
      if (isVec(m.r)) p.r = m.r;
      if (isNum(m.g)) p.g = Math.max(0, Math.min(12, m.g));
      p.vr = m.v === 1; // VR players have no legs (they move with their arms)
      p.saw = m.w === 1 && p.role === 'monster' && p.equip.has('chainsaw'); // chainsaw running
      if (p.saw) p.sawAt = now();
      p.rq = Array.isArray(m.rq) && m.rq.length === 4 && m.rq.every(isNum) ? m.rq : null; // weapon hand turn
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
      if (room.phase !== 'hunt' || p.role !== 'monster' || isSimon(room)) break; // Simon Says: no hurting
      if (now() - p.lastTag < 300 || now() < p.frozenUntil) break;
      const target = room.players.get(m.id);
      if (!target || target.role !== 'hider') break;
      if (isSchool(room) && !(now() < (target.wrongUntil || 0))) break; // school: only students who got the quiz wrong
      if (dist2D(p.pos, target.pos) > CFG.TAG_RANGE) break;
      if (Math.abs(p.pos[1] - target.pos[1]) > CFG.TAG_RANGE + 0.5) break; // they're up on something
      if (now() < target.stealthUntil || now() < target.ripSafeUntil) break; // slipping away (radar ping / just lost a limb)
      // Monster-shop weapons: the hammer hand flattens, the chainsaw hand cuts them up. Either one kills.
      if (m.part === 'smash' || m.part === 'saw') {
        if (!p.equip.has(m.part === 'smash' ? 'hammer' : 'chainsaw')) break;
        if (m.part === 'saw' && (dist2D(p.pos, target.pos) > 1.6 || !(now() - (p.sawAt || 0) < 1000))) break; // the saw has to be running
        p.lastTag = now();
        broadcast(room, { t: 'fx', kind: m.part, id: target.id, from: p.id, limbs: target.limbs, yaw: r2(target.yaw) });
        catchHider(room, p, target, m.part === 'smash' ? `${p.name} flattened ${target.name} with the HAMMER! +${CFG.CATCH_PTS}`
          : `${p.name} cut ${target.name} up with the CHAINSAW! +${CFG.CATCH_PTS}`);
        break;
      }
      p.lastTag = now();
      // Grabbed an arm or a leg: it comes off (if they have any left). The head: caught.
      let part = m.part in LIMBS ? m.part : m.part === 'head' ? 'head' : null;
      if (part !== 'head' && target.limbs) {
        if (!part || !(target.limbs & LIMBS[part])) part = Object.keys(LIMBS).find((k) => target.limbs & LIMBS[k]);
        target.limbs &= ~LIMBS[part];
        target.ripSafeUntil = now() + CFG.RIP_SAFE_MS;
        if (!(target.limbs & 3)) dropHeld(target); // no arms: can't hold anything
        coin(p, CFG.COIN_RIP, 'ripped off a limb');
        broadcast(room, { t: 'fx', kind: 'rip', id: target.id, part, from: p.id, limbs: target.limbs });
        broadcast(room, { t: 'event', kind: 'rip', id: target.id, part, msg: `${p.name} ripped off ${target.name}'s ${LIMB_NAME[part]}!` });
        broadcastGame(room);
        break;
      }
      broadcast(room, { t: 'fx', kind: 'rip', id: target.id, part: 'head', from: p.id, limbs: target.limbs });
      catchHider(room, p, target, `${p.name} ripped off ${target.name}'s head! +${CFG.CATCH_PTS}`);
      break;
    }
    // ---- school: the teacher gives quizzes, gold stars and detention; students answer
    case 'school': {
      if (!isSchool(room) || room.phase !== 'hunt') break;
      if (p.role === 'monster') {
        if (m.act === 'quiz' && !room.quiz && QUIZ_KINDS.includes(m.kind)) startQuiz(room, p, m.kind);
        else if (m.act === 'end' && room.quiz) finishQuiz(room);
        else if (m.act === 'kill') { // a student who got the quiz wrong: gone
          const o = room.players.get(m.id);
          if (!o || o.role !== 'hider' || !(now() < (o.wrongUntil || 0))) break;
          o.wrongUntil = 0;
          broadcast(room, { t: 'fx', kind: 'rip', id: o.id, part: 'head', from: p.id, limbs: o.limbs });
          catchHider(room, p, o, `The teacher got ${o.name} for a wrong answer! +${CFG.CATCH_PTS}`);
        } else if (m.act === 'star' || m.act === 'detention') {
          const o = room.players.get(m.id);
          if (!o || o.role !== 'hider' || now() < (o.teacherAt || 0)) break;
          o.teacherAt = now() + 8000; // one per student every 8 s
          if (m.act === 'star') {
            award(o, 25);
            coin(o, 10, 'a gold star from the teacher');
            broadcast(room, { t: 'event', kind: 'star', id: o.id, msg: `${o.name} got a GOLD STAR!` });
            broadcastGame(room);
          } else {
            o.frozenUntil = now() + 6000;
            broadcast(room, { t: 'fx', kind: 'zap', from: p.id, to: o.pos, hit: o.id, ms: 6000 });
            broadcast(room, { t: 'event', kind: 'detention', id: o.id, msg: `${o.name} got DETENTION! (frozen 6 s)` });
          }
        }
      } else if (p.role === 'hider' && m.act === 'answer' && room.quiz && m.id === room.quiz.id && !room.quiz.answers.has(p.id)) {
        const c = Number(m.choice);
        if (!(c >= 0 && c < room.quiz.choices.length)) break;
        room.quiz.answers.set(p.id, { c, t: now() });
        const lead = [...room.players.values()].find((o) => o.role === 'monster');
        if (lead) send(lead.ws, { t: 'quizprog', id: room.quiz.id, n: room.quiz.answers.size, of: [...room.players.values()].filter((o) => o.role === 'hider').length });
      }
      break;
    }
    // ---- Simon Says: Simon gives a command; players say whether they did it
    case 'simon': {
      if (!isSimon(room) || room.phase !== 'hunt') break;
      if (m.act === 'cmd' && p.role === 'monster' && !room.simon && SIMON_CMDS.includes(m.cmd)) {
        room.simon = { id: (room.simonSeq = (room.simonSeq || 0) + 1), cmd: m.cmd, says: !!m.says, endsAt: now() + SIMON_MS, did: new Map() };
        broadcast(room, { t: 'simon', act: 'cmd', id: room.simon.id, cmd: m.cmd, says: room.simon.says, ms: SIMON_MS });
      } else if (m.act === 'did' && p.role === 'hider' && room.simon && m.id === room.simon.id) {
        room.simon.did.set(p.id, !!m.did);
      }
      break;
    }
    // ---- bodies: the monster carries them and cuts them up (each browser has its own copy: pass it on)
    case 'body': {
      if (p.role !== 'monster' || !isNum(m.id)) break;
      const out = { t: 'body', id: m.id, from: p.id, act: m.act };
      if (m.act === 'hold') out.hand = m.hand === 'l' ? 'l' : 'r';
      else if (m.act === 'drop') { if (!isVec(m.at)) break; out.at = m.at.map(r2); out.yaw = isNum(m.yaw) ? r2(m.yaw) : 0; }
      else if (m.act === 'cut') { if (!['head', 'armL', 'armR', 'legL', 'legR', 'torso'].includes(m.part)) break; out.part = m.part; }
      else break;
      broadcast(room, out, p.id);
      break;
    }
    // ---- sandbox: become a monkey / a monster
    // ---- sandbox: add an NPC monkey (you move it), and its position updates
    case 'addbot':
      addBot(room, p);
      break;
    case 'bots': { // [[id, head xyz, yaw, feet, left hand xyz, right hand xyz], ...]
      if (!Array.isArray(m.b)) break;
      for (const row of m.b.slice(0, MAX_BOTS)) {
        if (!Array.isArray(row) || row.length !== 12 || !row.every(isNum)) continue;
        const b = room.players.get(row[0]);
        if (!b || !b.bot || b.owner !== p.id) continue;
        b.pos = [row[1], row[2], row[3]]; b.yaw = row[4]; b.g = Math.max(0, Math.min(12, row[5]));
        b.l = [row[6], row[7], row[8]]; b.r = [row[9], row[10], row[11]];
      }
      break;
    }
    case 'botsplat': { // a thrown NPC monkey hit a wall (its owner's browser saw it)
      const b = room.players.get(m.id);
      if (!b || !b.bot || b.owner !== p.id || room.phase !== 'hunt' || b.role !== 'hider' || !(now() < b.thrownUntil)) break;
      b.thrownUntil = 0;
      const by = room.players.get(b.thrownBy);
      const n = Array.isArray(m.n) && m.n.length === 2 && m.n.every(isNum) ? m.n.map(r2) : null;
      broadcast(room, { t: 'fx', kind: 'splat', id: b.id, at: isVec(m.at) ? m.at.map(r2) : b.pos, n, limbs: b.limbs, yaw: r2(b.yaw) });
      if (by && by.role === 'monster') catchHider(room, by, b, `${by.name} threw ${b.name} into a wall!`);
      break;
    }
    case 'sbrole':
      sandboxRole(room, p, m.role);
      break;
    // ---- the monster shop: buy once, keep for good; turn each one on / off
    case 'mbuy': {
      const it = MONSTER_BY_ID.get(m.item);
      if (!it) break;
      if (p.owned.has(it.id)) { wallet(p, { deny: 'You already own that' }); break; }
      if (p.coins < it.cost) { wallet(p, { deny: `Not enough coins (need ${it.cost - p.coins} more)` }); break; }
      p.coins -= it.cost;
      bank.set(p.token, p.coins);
      p.owned.add(it.id);
      p.equip = new Set([it.id]); // only one weapon in your hand: the new one
      vault.set(p.token, [...p.owned]);
      if (vault.size > 5000) vault.delete(vault.keys().next().value);
      wallet(p, { bought: it.id });
      broadcastGame(room);
      break;
    }
    case 'mequip': {
      const it = MONSTER_BY_ID.get(m.item);
      if (!it || !p.owned.has(it.id)) break;
      if (m.on) p.equip = new Set([it.id]); else p.equip.delete(it.id); // only one at a time
      wallet(p);
      broadcastGame(room);
      break;
    }
    // ---- admin panel (only for the admin)
    case 'admin': {
      if (!p.admin) break;
      if (m.act === 'kill' || m.act === 'killall') {
        const ids = m.act === 'killall' ? [...room.players.keys()].filter((id) => id !== p.id) : [m.id];
        for (const id of ids) { const o = room.players.get(id); if (o && o !== p) adminKill(room, p, o); }
      } else if (m.act === 'ban') {
        const o = room.players.get(m.id);
        if (o && o !== p && !o.admin && !o.bot) {
          bans.set(nextBan++, { name: o.name, token: o.token.startsWith('anon') ? '' : o.token, ip: o.ip || '', at: now() });
          broadcast(room, { t: 'event', kind: 'ban', msg: `${o.name} was banned` });
          send(o.ws, { t: 'banned' });
          o.ws.close();
        }
      } else if (m.act === 'push' || m.act === 'pushall') {
        // shove them away from you (up and out); nobody gets hurt
        const ids = m.act === 'pushall' ? [...room.players.keys()].filter((id) => id !== p.id) : [m.id];
        for (const id of ids) {
          const o = room.players.get(id);
          if (!o || o === p || o.role === 'spectator' || holdOf(room, o.id)) continue;
          let dx = o.pos[0] - p.pos[0], dz = o.pos[2] - p.pos[2];
          const d = Math.hypot(dx, dz);
          if (d < 0.05) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); } else { dx /= d; dz /= d; }
          broadcast(room, { t: 'fx', kind: 'pushed', id: o.id, by: p.id, v: [r2(dx * CFG.PUSH_SPEED), CFG.PUSH_UP, r2(dz * CFG.PUSH_SPEED)] });
        }
        if (m.act === 'push') { const o = room.players.get(m.id); if (o) send(p.ws, { t: 'event', kind: 'info', msg: `You pushed ${o.name}` }); }
      } else if (m.act === 'coins' || m.act === 'coinsme') {
        // give coins (to a player, or to yourself); kept like coins you earn
        const o = m.act === 'coinsme' ? p : room.players.get(m.id);
        if (o && !o.bot) {
          const n = Math.min(CFG.ADMIN_GIVE, CFG.ADMIN_COIN_CAP - o.coins);
          if (n > 0) {
            o.coins += n;
            bank.delete(o.token); bank.set(o.token, o.coins);
            wallet(o, { gain: n, why: o === p ? 'admin' : 'a gift from the OWNER' });
            if (o !== p) send(p.ws, { t: 'event', kind: 'info', msg: `You gave ${o.name} ${n} coins` });
          }
        }
      } else if (m.act === 'unban') {
        bans.delete(m.ban);
      }
      adminInfo(p);
      break;
    }
    // ---- the monster picks a hider up (VR: grip near them, desktop: G)
    case 'pickup': {
      if (room.phase !== 'hunt' || p.role !== 'monster' || room.esc || isLeaderMode(room)) break;
      if (now() < p.frozenUntil || now() < p.blindUntil || holdingWho(room, p.id)) break;
      const target = room.players.get(m.id);
      if (!target || target.role !== 'hider' || holdOf(room, target.id)) break;
      if (now() < target.stealthUntil || now() < target.cloakUntil) break;
      if (dist2D(p.pos, target.pos) > CFG.PICKUP_RANGE || Math.abs(p.pos[1] - target.pos[1]) > CFG.TAG_RANGE) break;
      if (!room.holds) room.holds = new Map();
      room.holds.set(target.id, { by: p.id, hand: m.hand === 'l' ? 'l' : 'r', at: now() });
      target.thrownUntil = 0;
      dropHeld(target);
      broadcast(room, { t: 'fx', kind: 'pickup', id: target.id, by: p.id, hand: m.hand === 'l' ? 'l' : 'r' });
      broadcast(room, { t: 'event', kind: 'pickup', id: target.id, msg: `${p.name} grabbed ${target.name}! Struggle to get free!` });
      break;
    }
    // ---- a carried hider wriggled loose: a moment of safety to run
    case 'struggle': {
      const h = holdOf(room, p.id);
      if (!h || now() - h.at < CFG.STRUGGLE_MIN_MS) break;
      p.ripSafeUntil = now() + CFG.FREE_SAFE_MS;
      release(room, p.id, 'free');
      broadcast(room, { t: 'event', kind: 'free', id: p.id, msg: `${p.name} broke free! RUN!` });
      break;
    }
    // ---- the monster throws (or just drops) whoever it is carrying
    case 'throw': {
      const vid = holdingWho(room, p.id);
      if (!vid) break;
      let v = isVec(m.v) ? m.v.map(Number) : [0, 0, 0];
      const sp = Math.hypot(...v);
      if (sp > CFG.THROW_MAX) v = v.map((c) => c * CFG.THROW_MAX / sp);
      room.holds.delete(vid);
      const target = room.players.get(vid);
      if (target) { target.thrownUntil = now() + CFG.THROW_WINDOW_MS; target.thrownBy = p.id; }
      broadcast(room, { t: 'fx', kind: 'thrown', id: vid, by: p.id, v: v.map(r2) });
      break;
    }
    // ---- a thrown hider hit a wall hard: caught
    case 'splat': {
      if (room.phase !== 'hunt' || p.role !== 'hider' || !(now() < p.thrownUntil)) break;
      p.thrownUntil = 0;
      const by = room.players.get(p.thrownBy); // whoever threw them (the sandbox has lots of monsters)
      const mon = by && by.role === 'monster' ? by : [...room.players.values()].find((o) => o.role === 'monster');
      const n = Array.isArray(m.n) && m.n.length === 2 && m.n.every(isNum) ? m.n.map(r2) : null; // the wall's normal (for the blood)
      broadcast(room, { t: 'fx', kind: 'splat', id: p.id, at: isVec(m.at) ? m.at.map(r2) : p.pos, n, limbs: p.limbs, yaw: r2(p.yaw) });
      if (mon) catchHider(room, mon, p, `${mon.name} threw ${p.name} into a wall! +${CFG.CATCH_PTS}`);
      break;
    }
    case 'radar': {
      // One sonar sweep per round, unlocked RADAR_DELAY into the hunt. Only the
      // monster receives positions, already fuzzed: a general direction, no distance.
      // Every hider gets STEALTH seconds to slip away (faded out + can't be caught).
      if (room.phase !== 'hunt' || p.role !== 'monster' || !p.uses.radar || now() < room.radarAt) break;
      p.uses.radar = 0;
      wallet(p);
      const spots = [];
      const fuzz = (x, z) => {
        const dx = x - p.pos[0], dz = z - p.pos[2], d = Math.hypot(dx, dz);
        const a = Math.atan2(dx, dz) + (Math.random() * 2 - 1) * CFG.RADAR_FUZZ;
        return [r2(p.pos[0] + Math.sin(a) * d), r2(p.pos[2] + Math.cos(a) * d)];
      };
      const until = now() + CFG.STEALTH * 1000;
      for (const o of room.players.values()) {
        if (o.role !== 'hider') continue;
        if (now() >= o.cloakUntil) spots.push(fuzz(o.pos[0], o.pos[2])); // the cloak hides you from radar too
        o.stealthUntil = until;
      }
      for (const it of room.items) if (it.type === 'decoy' && it.placedBy && !it.holder) spots.push(fuzz(it.x, it.z)); // decoys fool it
      send(p.ws, { t: 'radar', spots, dur: CFG.RADAR_SHOW, stealth: CFG.STEALTH * 1000 });
      broadcast(room, { t: 'event', kind: 'radar', stealth: CFG.STEALTH * 1000, msg: 'RADAR PING! You have 3 seconds of stealth - move!' }, p.id);
      broadcastGame(room);
      break;
    }
    // ---- voice chat: pass WebRTC connection setup (offer/answer/ICE) to another
    // player in the same room. The audio itself goes directly between players.
    case 'rtc': {
      const target = room.players.get(m.to);
      if (!target || target === p || !m.data || typeof m.data !== 'object') break;
      if (JSON.stringify(m.data).length > 16000) break;
      send(target.ws, { t: 'rtc', from: p.id, data: m.data });
      break;
    }
    // ---- the Backrooms: a trap went off (damp carpet, tripwire, hole in the floor, fake exit)
    case 'trap':
      if (typeof m.kind === 'string') Escape.trap(room, p, m, api);
      break;
    // ---- lobby: map vote + customisation
    case 'vote': {
      if (room.map !== LOBBY || (room.phase !== 'lobby' && room.phase !== 'countdown')) break;
      if (!VOTABLE.includes(m.map) || room.votes.get(p.id) === m.map) break;
      room.votes.set(p.id, m.map);
      broadcastGame(room);
      break;
    }
    case 'look': {
      p.look = cleanLook(m.look);
      broadcast(room, { t: 'look', id: p.id, look: p.look }, p.id);
      break;
    }
    // ---- shop (pre-round, or in the lobby / countdown before a round)
    case 'buy': {
      const item = SHOP_BY_ID.get(m.item);
      if (!canShop(room) || !item || (p.role !== 'hider' && p.role !== 'monster' && p.role !== 'lobby')) break;
      let deny = null;
      if (room.phase === 'shop' && !item.roles.includes(p.role)) deny = p.role === 'monster' ? 'Hiders only' : 'Monster only';
      else if (p.gear.has(item.id)) deny = 'You already have that';
      else if (p.coins < item.cost) deny = `Not enough coins (need ${item.cost - p.coins} more)`;
      if (deny) { wallet(p, { deny }); break; }
      p.coins -= item.cost;
      bank.set(p.token, p.coins);
      p.gear.add(item.id);
      if (item.use) p.uses[item.id] = 1;
      wallet(p, { bought: item.id });
      break;
    }
    case 'sell': { // changed your mind: full refund while the shop is open
      const item = SHOP_BY_ID.get(m.item);
      if (!canShop(room) || !item || !p.gear.has(item.id)) break;
      p.coins += item.cost;
      bank.set(p.token, p.coins);
      p.gear.delete(item.id);
      delete p.uses[item.id];
      wallet(p, { sold: item.id });
      break;
    }
    case 'ready': {
      if (room.phase !== 'shop' || (p.role !== 'hider' && p.role !== 'monster')) break;
      p.ready = m.v !== false;
      wallet(p);
      broadcastGame(room);
      break;
    }
    // ---- active items
    case 'use': {
      if (room.phase !== 'hunt' || !p.uses[m.item] || now() < p.frozenUntil) { wallet(p); break; } // resync the client
      if (m.item === 'cloak' && p.role === 'hider') {
        p.uses.cloak = 0;
        p.cloakUntil = now() + CFG.CLOAK_MS;
        broadcast(room, { t: 'fx', kind: 'cloak', id: p.id, ms: CFG.CLOAK_MS });
      } else if (m.item === 'freeze' && p.role === 'hider' && room.esc && Number.isInteger(m.id) && m.id < 0) {
        // the Backrooms: freeze a Stalker (ids -1, -2, ...)
        p.uses.freeze = 0;
        const hit = Escape.freezeNpc(room, -m.id - 1, p.pos, CFG.FREEZE_RANGE, CFG.FREEZE_MS) ? m.id : 0;
        const to = isVec(m.to) ? m.to.map(r2) : p.pos;
        broadcast(room, { t: 'fx', kind: 'zap', from: p.id, to, hit, ms: CFG.FREEZE_MS });
        if (hit) broadcast(room, { t: 'event', kind: 'frozen', id: hit, msg: `${p.name} froze the Stalker! Run!` });
      } else if (m.item === 'freeze' && (p.role === 'hider' || p.role === 'monster')) {
        p.uses.freeze = 0;
        const target = room.players.get(m.id);
        let hit = 0;
        if (target && opposite(p, target) && dist2D(p.pos, target.pos) <= CFG.FREEZE_RANGE
          && now() >= target.stealthUntil && !(p.role === 'monster' && now() < target.cloakUntil)) {
          target.frozenUntil = now() + CFG.FREEZE_MS;
          hit = target.id;
          const vid = holdingWho(room, target.id); // frozen monster drops whoever it was carrying
          if (vid) { release(room, vid); const o = room.players.get(vid); if (o) o.ripSafeUntil = now() + CFG.FREE_SAFE_MS; }
        }
        const to = isVec(m.to) ? m.to.map(r2) : p.pos;
        broadcast(room, { t: 'fx', kind: 'zap', from: p.id, to, hit, ms: CFG.FREEZE_MS });
        if (hit) broadcast(room, { t: 'event', kind: 'frozen', id: hit, msg: `${p.name} froze ${target.name}!` });
      } else if (m.item === 'grenade' && p.role === 'hider') {
        p.uses.grenade = 0;
        let x = isNum(m.x) ? m.x : p.pos[0], z = isNum(m.z) ? m.z : p.pos[2];
        const d = Math.hypot(x - p.pos[0], z - p.pos[2]);
        if (d > CFG.GRENADE_RANGE) { x = p.pos[0] + (x - p.pos[0]) * CFG.GRENADE_RANGE / d; z = p.pos[2] + (z - p.pos[2]) * CFG.GRENADE_RANGE / d; }
        x = r2(x); z = r2(z);
        broadcast(room, { t: 'fx', kind: 'throw', from: p.id, x, z, fuse: CFG.GRENADE_FUSE });
        setTimeout(() => {
          if (rooms.get(room.name) !== room || room.phase !== 'hunt') return;
          const ids = [];
          for (const o of room.players.values()) {
            if (o.role === 'monster' && Math.hypot(o.pos[0] - x, o.pos[2] - z) <= CFG.BLIND_RADIUS) {
              o.blindUntil = now() + CFG.BLIND_MS;
              ids.push(o.id);
              const vid = holdingWho(room, o.id); // blinded: lets go
              if (vid) { release(room, vid); const v = room.players.get(vid); if (v) v.ripSafeUntil = now() + CFG.FREE_SAFE_MS; }
            }
          }
          const npcs = Escape.blindNpcs(room, x, z, CFG.BLIND_RADIUS, CFG.BLIND_MS);
          broadcast(room, { t: 'fx', kind: 'bang', x, z, ids, ms: CFG.BLIND_MS });
          if (ids.length || npcs) broadcast(room, { t: 'event', kind: 'blinded', msg: `The ${npcs ? 'Stalker' : 'monster'} is BLINDED - run!` });
        }, CFG.GRENADE_FUSE);
      } else break;
      wallet(p);
      break;
    }
    case 'grab': {
      if (p.role !== 'hider' && p.role !== 'lobby') break;
      if (!(p.limbs & 3)) break; // no arms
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
      const lim = mapOf(room).half - 0.5;
      it.x = Math.max(-lim, Math.min(lim, x));
      it.z = Math.max(-lim, Math.min(lim, z));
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
  rehomeBots(room, p.id);
  dropHeld(p, false);
  release(room, p.id);
  const vid = holdingWho(room, p.id);
  if (vid) release(room, vid);
  for (const it of room.items) if (it.placedBy === p.id) it.placedBy = null;
  room.players.delete(p.id);
  room.votes.delete(p.id);
  broadcast(room, itemsMsg(room));
  if (![...room.players.values()].some((o) => !o.bot)) { // only NPC monkeys left: close the room
    room.players.clear();
    rooms.delete(room.name);
    return;
  }
  broadcast(room, { t: 'leave', id: p.id });
  broadcast(room, { t: 'event', kind: 'leave', msg: `${p.name} left` });
  if (inRound(room)) checkEnd(room);
  broadcastGame(room);
}

const wss = new WebSocketServer({ server, maxPayload: 256 * 1024 });
wss.on('connection', (ws, req) => {
  let player = null;
  ws.ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || '';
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

Promise.all([import('./public/js/maps/meta.mjs'), import('./public/js/maps/backrooms-gen.mjs')]).then(([meta, gen]) => {
  ({ MAPS, LOBBY, VOTABLE } = meta);
  Escape.setGen(gen);
  server.listen(PORT, () => {
    console.log(`Hide & Paint server running on http://localhost:${PORT}${FAST ? '  (FAST test timers)' : ''}`);
  });
}).catch((err) => { console.error('Could not load the map list:', err); process.exit(1); });
