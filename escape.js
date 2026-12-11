'use strict';
// Escape mode (The Backrooms): every player is a hider, chased by server-run
// monsters ("Stalkers"). Find the red, blue and green keys (each unlocks the door
// to the next zone) and get out through the EXIT in the last zone.
//
// The layout comes from public/js/maps/backrooms-gen.mjs (same seed = same maze
// on the server and on every client). This file runs the monsters' AI, keys,
// doors, traps and escapes. server.js calls in here when the map's mode is 'escape'.

const ESC = {
  HEADSTART: 20,         // seconds before the Stalker wakes up (the 'hide' phase)
  TIME: 720,             // seconds to escape (the 'hunt' phase)
  WALK: 1.9, SEARCH: 2.6, LISTEN: 3.0, CHASE: 3.6, LUNGE: 4.2, // monster speeds (m/s); hiders walk 3.5, sprint 4.55
  KEY_SPEEDUP: 0.1,      // it gets faster with every key you find
  LUNGE_RANGE: 3,        // close + in sight: it lunges
  SIGHT: 19, SIGHT_DARK: 6, SIGHT_FLASH: 26, // how far it sees you (lit / in the dark / your flashlight on in the dark)
  FOV: 1.25,             // half-angle of its view (radians) unless already chasing
  SENSE: 2.6,            // it always notices you this close
  HEAR_WALK: 5, HEAR_RUN: 14,
  LOSE_AFTER: 1.1,       // seconds out of sight before it gives up the chase and searches
  GRAB: 0.95,            // reach (m)
  FEED_MS: 3000,         // after ripping something off it stops for this long (then searches, not chases)...
  SAFE_MS: 3500,         // ...and the victim can't be grabbed again for this long
  KEY_PTS: 100, ESCAPE_PTS: 300, KEY_COINS: 15, ESCAPE_COINS: 40,
  NOISE: { wet: 16, wire: 45, fake: 12, key: 34 },
};

let gen = null; // backrooms-gen.mjs (loaded by server.js)
const setGen = (g) => { gen = g; };

function newLayout(room) {
  const seed = (Math.random() * 0x7fffffff) | 0 || 1;
  room.esc = {
    seed, L: gen.genBackrooms(seed), keys: [], wires: new Set(), out: [], npcs: [], noise: [], fresh: true, startAt: 0,
  };
}

const r2 = (v) => Math.round(v * 100) / 100;

function state(room) {
  const E = room.esc;
  if (!E) return null;
  return { seed: E.seed, keys: E.keys, wires: [...E.wires], out: E.out, npcs: E.npcs.length };
}

// Spawn: around the start room.
function spawnPoint(room) {
  const s = room.esc.L.start;
  return { x: s.x + (Math.random() * 2 - 1) * 1.1, z: s.z + (Math.random() * 2 - 1) * 1.1, yaw: Math.random() * Math.PI * 2 };
}

// ------------------------------------------------------------ monsters
const STATE_CODE = { sleep: 0, wander: 1, listen: 2, search: 3, chase: 4, stun: 5, feed: 6 };

function spawnNpcs(room, n) {
  const E = room.esc, L = E.L;
  E.npcs = [];
  for (let k = 0; k < n; k++) {
    // the first one prowls the start zone around the red key, the others the next zones
    const zone = k % 3;
    let best = null;
    for (let tries = 0; tries < 60; tries++) {
      const x = Math.floor(Math.random() * L.N), z = Math.floor(Math.random() * L.N);
      if (L.zoneOf(x, z) !== zone) continue;
      const d = Math.abs(x - L.start.cell[0]) + Math.abs(z - L.start.cell[1]);
      if (zone === 0 && d < 9) continue;
      best = [x, z];
      break;
    }
    if (!best) best = [L.N - 1, L.N - 1];
    E.npcs.push({
      x: L.cellCentre(best[0]), z: L.cellCentre(best[1]), yaw: Math.random() * 6.28, state: 'wander',
      path: null, pathGoal: -1, pathAt: 0, goal: null, target: 0, lastSeen: null, searchUntil: 0,
      stunUntil: 0, frozenUntil: 0, feedUntil: 0, moving: 0,
    });
  }
}

function npcSnap(room) {
  const E = room.esc;
  if (!E || !E.npcs.length) return undefined;
  return E.npcs.map((n) => [r2(n.x), r2(n.z), r2(n.yaw), STATE_CODE[n.state] || 0, r2(n.moving)]);
}

const inDark = (L, x, z) => L.dark.some((q) => x > q.minX && x < q.maxX && z > q.minZ && z < q.maxZ);
const alive = (room) => [...room.players.values()].filter((p) => p.role === 'hider');

function noise(room, x, z, r) {
  if (room.esc) room.esc.noise.push({ x, z, r });
}

// Thick line of sight: the monster can walk straight there without clipping a wall.
function clearWalk(L, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1, d = Math.hypot(dx, dz) || 1;
  const ox = (-dz / d) * 0.42, oz = (dx / d) * 0.42;
  return gen.losClear(L, x1, z1, x2, z2) && gen.losClear(L, x1 + ox, z1 + oz, x2 + ox, z2 + oz) && gen.losClear(L, x1 - ox, z1 - oz, x2 - ox, z2 - oz);
}

function randomCellNear(L, cx, cz, r) {
  for (let tries = 0; tries < 20; tries++) {
    const x = Math.max(0, Math.min(L.N - 1, cx + Math.round((Math.random() * 2 - 1) * r)));
    const z = Math.max(0, Math.min(L.N - 1, cz + Math.round((Math.random() * 2 - 1) * r)));
    if (x !== cx || z !== cz) return [x, z];
  }
  return [Math.floor(Math.random() * L.N), Math.floor(Math.random() * L.N)];
}

function setGoal(n, L, x, z) {
  n.goal = { x, z };
  n.path = null; // re-plan
}

// Walk towards n.goal along a grid path (cutting corners where it's clear).
function walk(n, L, speed, dt, t) {
  if (!n.goal) { n.moving = 0; return true; }
  const gx = L.cellOf(n.goal.x), gz = L.cellOf(n.goal.z);
  const gi = gz * L.N + gx;
  if (!n.path || n.pathGoal !== gi || t - n.pathAt > 600) {
    n.path = gen.findPath(L, L.cellOf(n.x), L.cellOf(n.z), gx, gz) || [];
    n.pathGoal = gi;
    n.pathAt = t;
  }
  // next point: skip ahead while there's a clear straight line
  let tx = n.goal.x, tz = n.goal.z;
  const pts = n.path.map(([x, z]) => [L.cellCentre(x), L.cellCentre(z)]);
  pts.push([n.goal.x, n.goal.z]);
  let k = 0;
  while (k + 1 < pts.length && k < 6 && clearWalk(L, n.x, n.z, pts[k + 1][0], pts[k + 1][1])) k++;
  if (pts.length) [tx, tz] = pts[k];
  const dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
  const step = Math.min(d, speed * dt);
  if (d > 1e-3) {
    n.x += (dx / d) * step;
    n.z += (dz / d) * step;
    const want = Math.atan2(-dx, -dz);
    n.yaw += Math.atan2(Math.sin(want - n.yaw), Math.cos(want - n.yaw)) * Math.min(1, dt * 8);
  }
  // drop path cells we've reached
  while (n.path.length && Math.hypot(L.cellCentre(n.path[0][0]) - n.x, L.cellCentre(n.path[0][1]) - n.z) < 0.6) n.path.shift();
  n.moving = d > 0.05 ? speed : 0;
  return Math.hypot(n.goal.x - n.x, n.goal.z - n.z) < 0.5;
}

// Who can this monster see right now? (nearest visible hider)
function look(room, n, t) {
  const L = room.esc.L;
  let best = null, bd = Infinity;
  for (const p of alive(room)) {
    if (t < p.cloakUntil || t < p.stealthUntil || t < p.ripSafeUntil) continue;
    const dx = p.pos[0] - n.x, dz = p.pos[2] - n.z, d = Math.hypot(dx, dz);
    if (d > ESC.SIGHT_FLASH) continue;
    let ok = d < ESC.SENSE;
    if (!ok) {
      const dark = inDark(L, p.pos[0], p.pos[2]);
      const range = dark ? (p.flash ? ESC.SIGHT_FLASH : ESC.SIGHT_DARK) : (p.flash ? ESC.SIGHT_FLASH : ESC.SIGHT);
      if (d < range) {
        const fx = -Math.sin(n.yaw), fz = -Math.cos(n.yaw);
        const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / (d || 1))));
        if ((n.state === 'chase' || ang < ESC.FOV) && gen.losClear(L, n.x, n.z, p.pos[0], p.pos[2])) ok = true;
      }
    }
    if (ok && d < bd) { bd = d; best = p; }
  }
  return best;
}

// Rip something off: an arm, then a leg, then the head.
function grab(room, n, p, api, t) {
  const E = room.esc;
  const lost = 4 - [1, 2, 4, 8].filter((b) => p.limbs & b).length;
  const from = [r2(n.x), 2.2, r2(n.z)];
  n.feedUntil = t + ESC.FEED_MS;
  n.state = 'feed';
  if (lost < 2 && p.limbs) {
    const opts = lost === 0 ? ['armL', 'armR'] : ['legL', 'legR'];
    let part = opts.filter((k) => p.limbs & api.LIMBS[k])[Math.floor(Math.random() * 2)];
    if (!part) part = Object.keys(api.LIMBS).find((k) => p.limbs & api.LIMBS[k]);
    p.limbs &= ~api.LIMBS[part];
    p.ripSafeUntil = t + ESC.SAFE_MS;
    if (!(p.limbs & 3)) api.dropHeld(p);
    api.broadcast(room, { t: 'fx', kind: 'rip', id: p.id, part, from: 0, fromPos: from, limbs: p.limbs });
    api.broadcast(room, { t: 'event', kind: 'rip', id: p.id, part, msg: `The Stalker ripped off ${p.name}'s ${api.LIMB_NAME[part]}!` });
    api.broadcastGame(room);
    return;
  }
  api.broadcast(room, { t: 'fx', kind: 'rip', id: p.id, part: 'head', from: 0, fromPos: from, limbs: p.limbs });
  p.role = 'spectator';
  api.dropHeld(p);
  api.broadcast(room, { t: 'event', kind: 'caught', id: p.id, msg: `The Stalker got ${p.name}!` });
  api.broadcastGame(room);
  n.target = 0;
  checkEnd(room, api);
}

function updateNpc(room, n, dt, t, api) {
  const E = room.esc, L = E.L;
  if (t < n.stunUntil || t < n.frozenUntil) { n.state = 'stun'; n.moving = 0; n.target = 0; return; }
  if (n.state === 'stun') { n.state = 'search'; n.searchUntil = t + 6000; if (n.lastSeen) setGoal(n, L, n.lastSeen.x, n.lastSeen.z); }
  if (t < n.feedUntil) { n.moving = 0; return; }
  if (n.state === 'feed') { // done with the limb: it looks around for you (it doesn't know where you went)
    n.state = 'search';
    n.searchUntil = t + 7000;
    n.target = 0;
    n.goal = null;
  }

  const keys = E.keys.length;
  const seen = look(room, n, t);
  if (seen) {
    if (n.state !== 'chase') api.broadcast(room, { t: 'fx', kind: 'screech', x: r2(n.x), z: r2(n.z) });
    n.state = 'chase';
    n.target = seen.id;
    n.lastSeen = { x: seen.pos[0], z: seen.pos[2], t, vx: seen.vel ? seen.vel[0] : 0, vz: seen.vel ? seen.vel[1] : 0 };
  } else if (n.state === 'chase' && (!n.lastSeen || (t - n.lastSeen.t) / 1000 > ESC.LOSE_AFTER)) {
    // lost them: head for where they were going, then search around there
    n.state = 'search';
    n.searchUntil = t + 9000;
    const ls = n.lastSeen || { x: n.x, z: n.z, vx: 0, vz: 0 };
    const px = Math.max(-L.half + 1, Math.min(L.half - 1, ls.x + ls.vx * 1.5));
    const pz = Math.max(-L.half + 1, Math.min(L.half - 1, ls.z + ls.vz * 1.5));
    setGoal(n, L, px, pz);
    n.target = 0;
  }
  // hearing (only when not already chasing someone)
  if (n.state !== 'chase') {
    let heard = null, hd = Infinity;
    for (const s of E.noise) {
      const d = Math.hypot(s.x - n.x, s.z - n.z);
      if (d < s.r && d < hd) { hd = d; heard = s; }
    }
    for (const p of alive(room)) {
      if (t < p.cloakUntil) continue;
      const spd = p.speed || 0, d = Math.hypot(p.pos[0] - n.x, p.pos[2] - n.z);
      const r = spd > 3.9 ? ESC.HEAR_RUN : spd > 0.8 ? ESC.HEAR_WALK : 0;
      if (d < r && d < hd) { hd = d; heard = { x: p.pos[0], z: p.pos[2] }; }
    }
    if (heard) {
      if (n.state !== 'listen') api.broadcast(room, { t: 'fx', kind: 'growl', x: r2(n.x), z: r2(n.z) });
      n.state = 'listen';
      setGoal(n, L, heard.x + (Math.random() * 2 - 1) * 1.5, heard.z + (Math.random() * 2 - 1) * 1.5);
    }
  }

  switch (n.state) {
    case 'chase': {
      const p = room.players.get(n.target);
      if (!p || p.role !== 'hider') { n.state = 'search'; n.searchUntil = t + 6000; break; }
      const d = Math.hypot(p.pos[0] - n.x, p.pos[2] - n.z);
      const speed = (d < ESC.LUNGE_RANGE && seen ? ESC.LUNGE : ESC.CHASE) + keys * ESC.KEY_SPEEDUP;
      const tx = seen ? p.pos[0] : n.lastSeen.x, tz = seen ? p.pos[2] : n.lastSeen.z;
      if (!n.goal || Math.hypot(n.goal.x - tx, n.goal.z - tz) > 0.3) n.goal = { x: tx, z: tz };
      walk(n, L, speed, dt, t);
      break;
    }
    case 'listen':
      if (walk(n, L, ESC.LISTEN + keys * ESC.KEY_SPEEDUP, dt, t)) { n.state = 'search'; n.searchUntil = t + 6000; n.goal = null; }
      break;
    case 'search':
      if (t > n.searchUntil) { n.state = 'wander'; n.goal = null; break; }
      if (!n.goal || walk(n, L, ESC.SEARCH, dt, t)) {
        const [x, z] = randomCellNear(L, L.cellOf(n.x), L.cellOf(n.z), 3);
        setGoal(n, L, L.cellCentre(x), L.cellCentre(z));
      }
      break;
    default: { // wander: drifts towards where the players are, more and more as time runs out
      n.state = 'wander';
      if (!n.goal || walk(n, L, ESC.WALK + keys * ESC.KEY_SPEEDUP * 0.5, dt, t)) {
        const ps = alive(room);
        const frac = Math.min(1, (t - E.startAt) / (ESC.TIME * 1000));
        let cell;
        if (ps.length && Math.random() < 0.35 + 0.5 * frac) {
          const p = ps[Math.floor(Math.random() * ps.length)];
          cell = randomCellNear(L, L.cellOf(p.pos[0]), L.cellOf(p.pos[2]), Math.round(8 - 5 * frac));
        } else cell = [Math.floor(Math.random() * L.N), Math.floor(Math.random() * L.N)];
        setGoal(n, L, L.cellCentre(cell[0]), L.cellCentre(cell[1]));
      }
    }
  }
  // grab anyone in reach
  for (const p of alive(room)) {
    if (t < p.ripSafeUntil || t < p.cloakUntil) continue;
    if (Math.hypot(p.pos[0] - n.x, p.pos[2] - n.z) < ESC.GRAB) { grab(room, n, p, api, t); break; }
  }
}

// ------------------------------------------------------------ round flow
function startRound(room, api) {
  if (!room.esc || !room.esc.fresh) newLayout(room);
  room.esc.fresh = false;
  room.esc.keys = []; room.esc.wires = new Set(); room.esc.out = []; room.esc.npcs = []; room.esc.noise = [];
  for (const p of room.players.values()) p.escaped = false;
}

function startHunt(room) {
  const E = room.esc;
  E.startAt = Date.now();
  const n = alive(room).length;
  spawnNpcs(room, Math.min(3, 1 + Math.floor((n - 1) / 4))); // 1-4 players: one Stalker, 5-8: two, 9+: three
}

function tick(room, api, dt) {
  const E = room.esc;
  if (!E) return;
  const t = Date.now(), L = E.L;
  // how fast is everyone moving? (for hearing)
  for (const p of room.players.values()) {
    if (p.lastPos) {
      const vx = (p.pos[0] - p.lastPos[0]) / dt, vz = (p.pos[2] - p.lastPos[2]) / dt;
      const s = Math.hypot(vx, vz);
      if (s < 12) { p.speed = (p.speed || 0) * 0.6 + s * 0.4; p.vel = [vx, vz]; }
    }
    p.lastPos = [p.pos[0], p.pos[2]];
  }
  if (room.phase !== 'hunt' && room.phase !== 'hide') { E.noise.length = 0; return; }
  // keys: walk into one to pick it up (it's shared by the team)
  for (const k of L.keys) {
    if (E.keys.includes(k.color)) continue;
    const p = alive(room).find((q) => Math.hypot(q.pos[0] - k.x, q.pos[2] - k.z) < 1.3);
    if (!p) continue;
    E.keys.push(k.color);
    api.award(p, ESC.KEY_PTS);
    api.coin(p, ESC.KEY_COINS, `found the ${k.color} key`);
    const door = L.doors.find((d) => d.color === k.color);
    api.broadcast(room, { t: 'event', kind: 'key', id: p.id, color: k.color, msg: `${p.name} found the ${k.color.toUpperCase()} key! The ${k.color} door is unlocked` });
    api.broadcastGame(room);
    noise(room, door.x, door.z, ESC.NOISE.key); // the door clanks open: it heard that
  }
  // the exit (only reachable once all three doors are open)
  for (const p of alive(room)) {
    if (Math.hypot(p.pos[0] - L.exit.x, p.pos[2] - L.exit.z) > 1.5) continue;
    p.role = 'spectator';
    p.escaped = true;
    E.out.push(p.id);
    api.award(p, ESC.ESCAPE_PTS);
    api.coin(p, ESC.ESCAPE_COINS, 'escaped!');
    api.broadcast(room, { t: 'event', kind: 'escaped', id: p.id, msg: `${p.name} ESCAPED the Backrooms! +${ESC.ESCAPE_PTS}` });
    api.broadcastGame(room);
    if (checkEnd(room, api)) return;
  }
  if (room.phase === 'hunt') for (const n of E.npcs) { updateNpc(room, n, dt, t, api); if (room.phase !== 'hunt') break; }
  E.noise.length = 0;
}

// Everyone is out (escaped or caught)? Returns true if the round ended.
function checkEnd(room, api) {
  if (room.phase === 'end') return true;
  if (alive(room).length > 0) return false;
  const E = room.esc;
  const out = E.out.map((id) => room.players.get(id)).filter(Boolean);
  if (out.length) api.endRound(room, 'hiders', `${out.map((p) => p.name).join(', ')} escaped!`);
  else api.endRound(room, 'monster', 'Nobody escaped. The Stalker got everyone...');
  return true;
}

function timeUp(room, api) {
  const E = room.esc;
  const lost = alive(room);
  for (const p of lost) p.role = 'spectator';
  const out = E.out.map((id) => room.players.get(id)).filter(Boolean);
  if (out.length) api.endRound(room, 'hiders', `${out.map((p) => p.name).join(', ')} escaped! ${lost.length ? 'The rest are lost forever.' : ''}`);
  else api.endRound(room, 'monster', 'Time is up - you are lost in the Backrooms forever');
}

// A trap went off (reported by the player who set it off).
function trap(room, p, m, api) {
  const E = room.esc;
  if (!E || p.role !== 'hider' || (room.phase !== 'hunt' && room.phase !== 'hide')) return;
  const L = E.L;
  const i = Number.isInteger(m.i) ? m.i : -1;
  // where the player says they were when it went off (their last update can lag a little behind)
  const at = Array.isArray(m.at) && m.at.length === 2 && m.at.every((v) => typeof v === 'number' && Math.abs(v) < 500) ? m.at : [p.pos[0], p.pos[2]];
  if (Math.hypot(at[0] - p.pos[0], at[1] - p.pos[2]) > 8) return;
  const near = (o, r) => o && Math.hypot(at[0] - o.x, at[1] - o.z) < r;
  if (m.kind === 'wet' && near(L.wet[i], 4)) noise(room, p.pos[0], p.pos[2], ESC.NOISE.wet);
  else if (m.kind === 'fake' && near(L.fakes[i], 4)) noise(room, p.pos[0], p.pos[2], ESC.NOISE.fake);
  else if (m.kind === 'wire' && near(L.wires[i], 4) && !E.wires.has(i)) {
    E.wires.add(i);
    noise(room, L.wires[i].x, L.wires[i].z, ESC.NOISE.wire);
    api.broadcast(room, { t: 'fx', kind: 'alarm', i, x: L.wires[i].x, z: L.wires[i].z, by: p.id });
    api.broadcastGame(room);
  } else if (m.kind === 'hole' && near(L.holes[i], 3)) {
    // you fall through the floor... and wake up somewhere else in the same zone
    const hole = L.holes[i];
    p.ripSafeUntil = Date.now() + 2500;
    api.broadcast(room, { t: 'fx', kind: 'fall', id: p.id, x: hole.x, z: hole.z });
    let dest = null;
    for (let tries = 0; tries < 80 && !dest; tries++) {
      const x = Math.floor(Math.random() * L.N), z = Math.floor(Math.random() * L.N);
      if (L.zoneOf(x, z) !== hole.zone) continue;
      if (Math.abs(x - hole.cell[0]) + Math.abs(z - hole.cell[1]) < 6) continue;
      if (L.holes.some((q) => q.cell[0] === x && q.cell[1] === z)) continue;
      dest = { x: L.cellCentre(x), z: L.cellCentre(z) };
    }
    if (!dest) dest = { x: L.start.x, z: L.start.z };
    setTimeout(() => {
      if (!room.players.has(p.id)) return;
      api.send(p.ws, { t: 'spawn', x: dest.x, z: dest.z, yaw: Math.random() * Math.PI * 2, fell: 1 });
    }, 900);
  }
}

// Blind grenade / freeze gun against the monsters.
function blindNpcs(room, x, z, radius, ms) {
  const E = room.esc;
  if (!E) return 0;
  let n = 0;
  for (const m of E.npcs) {
    if (Math.hypot(m.x - x, m.z - z) <= radius) { m.stunUntil = Date.now() + ms; m.target = 0; n++; }
  }
  return n;
}
function freezeNpc(room, idx, from, range, ms) {
  const E = room.esc;
  const m = E && E.npcs[idx];
  if (!m || Math.hypot(m.x - from[0], m.z - from[2]) > range) return false;
  m.frozenUntil = Date.now() + ms;
  return true;
}

module.exports = { ESC, setGen, newLayout, state, spawnPoint, npcSnap, startRound, startHunt, tick, checkEnd, timeUp, trap, blindNpcs, freezeNpc, noise };
