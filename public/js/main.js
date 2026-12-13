// Hide & Paint - client entry point.
import * as THREE from 'three';
import { buildWorld, resolveCollision, groundHeight, climbAt, mantleTarget, ceilingAt, footDist } from './world.js';
import { Avatar, cleanLook, DEFAULT_LOOK, HAMMER_TIP, SAW_TIPS } from './avatar.js';
import { LobbyMenu } from './lobby.js';
import { MAPS, VOTABLE, LOBBY } from './maps/meta.mjs';
import { Net } from './net.js';
import { Hud } from './hud.js';
import { PaintMode } from './paint.js';
import { Sfx } from './audio.js';
import { Flashlights } from './flashlight.js';
import { Radar, Inventory, Scoreboard, Shop } from './ui.js';
import { inDarkZone } from './lighting.js';
import { Items, ITEM_INFO } from './items.js';
import { Fx } from './fx.js';
import { Voice } from './voice.js';
import { EscapeClient } from './escape.js';
import { TouchControls, isTouchDevice } from './touch.js';
import { Gore } from './gore.js';
import { SandboxStand } from './sandbox.js';
import { ModePanel, teacherSpec, studentSpec, simonSpec, SIMON_CMDS } from './modes.js';

const $ = (id) => document.getElementById(id);
const UP = new THREE.Vector3(0, 1, 0);
const HEAD_RADIUS = 0.3;

// ------------------------------------------------------------ renderer & scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouchDevice() ? 1.5 : 2)); // phones: fewer pixels, smoother frames
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 300);
camera.position.set(0, 1.6, 0);
const rig = new THREE.Group(); // moving the rig moves the player
// In VR your real head + hands sit a bit lower than in the room (a short, long-armed
// monkey): hands hanging at your sides are near the ground, ready to push off it.
// How far down depends on how tall you are: your standing eye height is measured
// as you play, and the floor is put about 10 cm under your hanging hands.
const vrCal = { eye: 0 };
function vrDrop(dt) {
  const y = camera.position.y; // real eye height above your real floor
  if (y > 0.5) {
    if (y > vrCal.eye) vrCal.eye = y;                          // stood up taller
    else vrCal.eye += (y - vrCal.eye) * Math.min(1, dt * 0.05); // crouching barely changes it
  }
  const eye = vrCal.eye || 1.6;
  return THREE.MathUtils.clamp(0.47 * eye - 0.1, 0.25, 0.95); // hands hang at ~47% of eye height
}
const vrBody = new THREE.Group();
rig.add(vrBody);
vrBody.add(camera);
rig.position.set(0, 0, 7);
scene.add(rig);

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// The map: the lobby hub until the server says otherwise. ?map=farm previews a map (before joining).
const qsMap = new URLSearchParams(location.search).get('map');
let world = buildWorld(scene, MAPS[qsMap] ? qsMap : LOBBY, { seed: Number(new URLSearchParams(location.search).get('seed')) || 1 });
// seed: the Backrooms maze changes every round (the server picks the seed)
function loadMap(id, seed) {
  if (!MAPS[id]) return;
  const escapeMap = MAPS[id].mode === 'escape';
  if (world.id === id && (!escapeMap || !seed || world.seed === seed)) return;
  if (escapeMap && !seed) return; // wait for the seed
  world.dispose();
  gore.clear();
  world = buildWorld(scene, id, { seed });
  body.vy = 0; body.climb = null; body.mantle = null;
  if (id === LOBBY) autoMenu = true;
  escape.setWorld(world);
  stand.visible = MAPS[id].mode === 'sandbox';
  if (stand.visible) stand.place(0, 7.5, Math.PI); // the sandbox button stand, facing the middle
  if (!stand.visible) myBots.clear();
}
const isEscape = () => !!(MAPS[world.id] && MAPS[world.id].mode === 'escape');
const hud = new Hud(camera);
const sfx = new Sfx();
const torches = new Flashlights(scene);
const radar = new Radar(camera, scene, sfx);
const inventory = new Inventory(camera);
const scoreboard = new Scoreboard(camera);
const shop = new Shop(scene);
const fx = new Fx(scene);
let adminSpeed = 1, adminListAt = 0, adminData = { players: [], bans: [] }; // the ADMIN tab of the menu (admin only)
const gore = new Gore(scene); // bodies, bones and blood left behind until the round ends
const stand = new SandboxStand(scene); // sandbox: BE A MONSTER / BE A MONKEY / + NPC MONKEY buttons
const leaderPanel = new ModePanel(scene);      // school: the teacher's desk panel / Simon Says: Simon's commands
const quizPanel = new ModePanel(scene, 1009);  // school: a student's pop quiz
fx.onKeep = (o) => gore.items.push(o); // ripped-off limbs and heads stay where they land
const escape = new EscapeClient(scene, sfx, fx, { send: (m) => net.send(m), flash: (t, ms) => flashMsg(t, ms), haptic: (a, b) => haptic(a, b) });
escape.setWorld(world);
let flashOn = false;
const flashPos = new THREE.Vector3(), flashDir = new THREE.Vector3(0, 0, -1);
const net = new Net();
const items = new Items(scene);
const voice = new Voice(net, sfx);
let cfg = { HUNT: 300 };
let dusk = 0;

// ------------------------------------------------------------ local player
const me = { id: null, role: 'lobby', name: '', limbs: 15 };
// Limbs (bits): 1 left arm, 2 right arm, 4 left leg, 8 right leg. The monster rips them off.
const LIMB_BIT = { armL: 1, armR: 2, legL: 4, legR: 8 };
const LIMB_NAME = { armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg' };
const legsLeft = () => ((me.limbs >> 2) & 1) + ((me.limbs >> 3) & 1);
const hasArm = (hand) => !!(me.limbs & (hand === 'l' ? 1 : 2));
const myAvatar = new Avatar(true);
scene.add(myAvatar.root);
try {
  const saved = localStorage.getItem('hp.paint');
  if (saved) myAvatar.loadPaint(saved);
} catch { /* storage unavailable */ }

let paintTimer = 0;
const paint = new PaintMode(scene, myAvatar, sfx, () => {
  clearTimeout(paintTimer);
  paintTimer = setTimeout(() => {
    const d = myAvatar.getPaint();
    try { localStorage.setItem('hp.paint', d); } catch { /* ignore */ }
    net.send({ t: 'paint', d });
  }, 600);
});

// ------------------------------------------------------------ your monkey's look + the lobby menu
let look = { ...DEFAULT_LOOK };
let fur = '#7a5230';
try {
  look = cleanLook(JSON.parse(localStorage.getItem('hp.look') || '{}'));
  fur = localStorage.getItem('hp.fur') || fur;
} catch { /* ignore */ }
const menu = new LobbyMenu(scene, myAvatar.material);
function applyLook() {
  myAvatar.setLook(look);
  paint.setLook(look);
  menu.setLook(look);
}
applyLook();
function setLook(part) {
  const before = look.skin;
  look = cleanLook({ ...look, ...part });
  try { localStorage.setItem('hp.look', JSON.stringify(look)); } catch { /* ignore */ }
  applyLook();
  if (look.skin !== before) paint.changed(); // the face colour travels inside the paint image
  net.send({ t: 'look', look });
  sfx.pick();
}
let autoMenu = true; // open the menu by itself when you arrive in the lobby
const menuAllowed = () => joined && me.id && (game.phase === 'lobby' || game.phase === 'countdown' || (game.sandbox && game.phase === 'hunt')) && !paint.active && !shop.open; // sandbox: pick your side any time
function toggleMenu(tab) {
  if (!tab && isLeader() && !menu.open) { toggleLeaderPanel(); return; } // teacher / Simon: their panel
  if (menu.open) { menu.hide(); sfx.click(); return; }
  if (tab === 'admin' && me.admin && !paint.active && !shop.open) { // the admin's tab opens any time
    updateHead();
    menu.show(head, fwd, 'admin', rig.position.y);
    net.send({ t: 'admin', act: 'list' });
    adminListAt = performance.now();
    sfx.pick();
    return;
  }
  if (!menuAllowed()) { flashMsg('The menu opens in the lobby and between rounds'); return; }
  updateHead();
  menu.show(head, fwd, tab || (world.id === LOBBY || game.sandbox ? 'map' : 'shop'), rig.position.y); // sandbox: opens on pick-your-side
  sfx.pick();
}
function menuClick(a) {
  if (!a) return;
  if (a.close) { menu.hide(); sfx.click(); return; }
  if (a.tab) {
    if (a.tab !== 'admin' && !menuAllowed()) { flashMsg('The other tabs open in the lobby and between rounds'); sfx.deny(); return; }
    menu.tab = a.tab; sfx.click();
    if (a.tab === 'admin') { net.send({ t: 'admin', act: 'list' }); adminListAt = performance.now(); }
    return;
  }
  if (a.admin) { adminAct(a.admin); return; }
  if (a.vote) { vote(a.vote); return; }
  if (a.item) {
    if (!me.id) return;
    net.send({ t: wallet.gear.has(a.item) ? 'sell' : 'buy', item: a.item });
    return;
  }
  if (a.fur) {
    fur = a.fur;
    try { localStorage.setItem('hp.fur', fur); } catch { /* ignore */ }
    paint.fillColor(fur);
    sfx.pick();
    return;
  }
  if ('skin' in a || 'hat' in a || 'extra' in a) setLook(a);
  if (a.side) { net.send({ t: 'sbrole', role: a.side }); sfx.pick(); }
  if (a.addbot) { net.send({ t: 'addbot' }); sfx.pick(); }                       // sandbox: monkey / monster
  if (a.mbuy) { net.send({ t: 'mbuy', item: a.mbuy }); sfx.click(); }                        // monster shop
  if (a.equip) { net.send({ t: 'mequip', item: a.equip, on: a.on }); sfx.click(); }
  if (a.resetSize) {
    vrCal.eye = camera.position.y > 0.5 ? camera.position.y : 0; // your height right now
    flashMsg('Size reset - let your arms hang to touch the ground', 3500);
    sfx.pick();
    haptic(0.3, 40);
  }
}
// Map vote (lobby only). Standing on a glowing pad votes too.
let myVote = '';
function vote(id) {
  if (world.id !== LOBBY) { flashMsg('Map voting happens in the lobby between matches'); return; }
  if (myVote === id) return;
  net.send({ t: 'vote', map: id });
  myVote = id;
  sfx.pick(); haptic(0.3, 40);
  flashMsg(`You voted for ${MAPS[id].name}`, 2500);
  if (world.setVotes) world.setVotes(game.votes, myVote);
}
const pad = { id: null, since: 0 };
function updatePads(now) {
  if (!world.pads || !me.id || (game.phase !== 'lobby' && game.phase !== 'countdown')) { pad.id = null; return; }
  const p = world.pads.find((q) => Math.hypot(head.x - q.x, head.z - q.z) < q.r);
  if (!p) { pad.id = null; return; }
  if (pad.id !== p.id) { pad.id = p.id; pad.since = now; }
  else if (now - pad.since > 600 && myVote !== p.id) vote(p.id);
}

const game = { phase: 'lobby', endsAt: 0, bonusAt: null, radarAt: 0, target: 1000, winner: null, min: 2, hiders: 0, total: 0, myScore: 0, ready: 0, max: 12, map: LOBBY, votes: {} };
// Stealth: after the monster's radar pings, every hider gets a few seconds faded out + uncatchable.
let myStealthUntil = 0;
const isStealthed = (r) => r.role === 'hider' && performance.now() < r.stealthUntil;
// Cloak of invisibility: the monster can't see a cloaked hider (but can still catch them by touch).
const isCloaked = (r) => r.role === 'hider' && performance.now() < r.cloakUntil;
const hiddenFromMe = (r) => me.role === 'monster' && (isStealthed(r) || isCloaked(r));

// ------------------------------------------------------------ coins, shop and gear
// Coins are earned by playing (hiders: staying hidden, monster: catching) and are
// kept between rounds; gear bought in the pre-round shop lasts one round.
const wallet = { coins: 0, gear: new Set(), uses: {}, ready: false };
let shopItems = [];
let monsterItems = []; // the monster shop (hammer hand, chainsaw hand): bought once, kept
const SHORT = { flash: 'Flashlight', jump: 'Jump Boots', speed: 'Speed Boots', radar: 'Radar', grenade: 'Grenade', freeze: 'Freeze Gun', cloak: 'Cloak' };
const ACTIVE = ['radar', 'freeze', 'grenade', 'cloak']; // one-use items, in inventory order
const inRound = () => game.phase === 'shop' || game.phase === 'hide' || game.phase === 'hunt';
// Outside a round (lobby, countdown, scoreboard) the basics are free to try out.
const hasGear = (id) => !inRound() || game.sandbox || wallet.gear.has(id) || (id === 'flash' && isEscape()); // flashlights are free in the Backrooms
let myCloakUntil = 0, myFrozenUntil = 0, myBlindUntil = 0, blindMs = 4000;
let selected = null; // VR: which one-use item the right trigger fires
let token = '';
try {
  token = localStorage.getItem('hp.token') || '';
  if (!/^[a-z0-9]{8,40}$/.test(token)) { token = (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 24); localStorage.setItem('hp.token', token); }
} catch { token = ''; }
let flash = { text: '', until: 0 };
const flashMsg = (text, ms = 3500) => { flash = { text, until: performance.now() + ms }; };

// Per-frame head/hand state
const head = new THREE.Vector3();
const fwd = new THREE.Vector3();
let headYaw = 0;
const lPos = new THREE.Vector3();
const rPos = new THREE.Vector3();

function updateHead() {
  camera.getWorldPosition(head);
  camera.getWorldDirection(fwd);
  headYaw = Math.atan2(-fwd.x, -fwd.z);
}

// ------------------------------------------------------------ carrying hiders
// The monster can pick a hider up (VR: grip near them, desktop: G), carry them,
// throw them (let go of grip / G again; into a wall = caught) or pull their head
// off (VR: grab their head with your other hand and pull, desktop: 6).
// A carried hider hangs from the monster's hand and struggles to break free.
const CARRY_UP = 0.42; // a carried hider's head is this far above the monster's hand
const SPLAT_SPEED = 3.2; // hitting a wall faster than this (m/s) when thrown = caught
const carry = { by: 0, hand: 'r', since: 0, struggle: 0, sent: 0 }; // I am being carried (by = monster id)
const holding = { id: 0, hand: 'r', rip: null, at: 0 };            // I am the monster, carrying someone
let flight = null;                                                  // I was thrown: { v, until }
const handVel = { l: new THREE.Vector3(), r: new THREE.Vector3(), pl: new THREE.Vector3(), pr: new THREE.Vector3(), ok: false };
const _hold = new THREE.Vector3(), _hold2 = new THREE.Vector3();
function holderHand(id, hand, out) {
  if (id === me.id) return out.copy(hand === 'l' ? lPos : rPos);
  const r = remotes.get(id);
  return r && r.has ? out.copy(hand === 'l' ? r.l : r.r) : null;
}
function setCarried(by, hand) {
  if (by && !carry.by) {
    carry.since = performance.now(); carry.struggle = 0; carry.sent = 0;
    if (paint.active) paint.close();
    haptic(1, 300); sfx.roar();
    flashMsg(renderer.xr.isPresenting ? 'GRABBED! Struggle: swing your arms and wiggle the stick!' : 'GRABBED! Struggle: wiggle WASD and mash SPACE!', 3000);
  }
  if (!by && carry.by) { body.vy = 0; body.grounded = false; }
  carry.by = by; carry.hand = hand || 'r';
}
function setHolding(id, hand) {
  if (id && !holding.id) {
    holding.at = performance.now(); holding.rip = null;
    haptic(0.8, 120); sfx.grab();
    flashMsg(renderer.xr.isPresenting ? 'Got one! Let go of grip to THROW (into a wall!) - grab their head with your other hand and PULL to rip it off'
      : 'Got one! G = THROW (aim at a wall!) - 6 = rip their head off', 4500);
  }
  if (holding.id && !id) lastHeld = { id: holding.id, hand: holding.hand, at: performance.now() }; // see keepBody
  holding.id = id; holding.hand = hand || 'r';
  if (!id) holding.rip = null;
}
// You killed the monkey you were carrying: its body stays in your hand.
let lastHeld = { id: 0, hand: 'r', at: 0 };
function keepBody(victim, by) {
  if (by !== me.id || me.role !== 'monster') return;
  const hand = holding.id === victim ? holding.hand : lastHeld.id === victim && performance.now() - lastHeld.at < 2000 ? lastHeld.hand : null;
  const b = hand && gore.bodies.get(victim);
  if (!b || bodyHold) return;
  if (holding.id === victim) setHolding(0);
  grabBody(b, hand);
}
// Who the monster could pick up right now (VR: near that hand, desktop: in front of you).
function pickupTarget(hand, presenting) {
  if (me.role !== 'monster' || game.phase !== 'hunt' || isEscape() || holding.id || performance.now() < myFrozenUntil || performance.now() < myBlindUntil) return null;
  let best = null, bestD = Infinity;
  const hp = hand === 'l' ? lPos : rPos;
  for (const r of remotes.values()) {
    if (r.role !== 'hider' || !r.has || r.heldBy || hiddenFromMe(r)) continue;
    let d;
    if (presenting) {
      const cy = THREE.MathUtils.clamp(hp.y, r.g + 0.1, r.head.y);
      d = Math.hypot(hp.x - r.head.x, hp.y - cy, hp.z - r.head.z);
      if (d > 0.6) continue;
    } else {
      const dx = r.head.x - head.x, dz = r.head.z - head.z;
      d = Math.hypot(dx, dz);
      const f = Math.hypot(fwd.x, fwd.z) || 1;
      if (d > 2.0 || Math.abs(r.head.y - head.y) > 1.9 || (dx * fwd.x + dz * fwd.z) / (d * f || 1) < 0.55) continue;
    }
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}
function throwHeld() {
  if (!holding.id) return;
  const presenting = renderer.xr.isPresenting;
  let v;
  if (presenting) { // fling with your arm: the hand's speed (walking adds to it)
    v = (holding.hand === 'l' ? handVel.l : handVel.r).clone().multiplyScalar(1.5);
  } else {           // desktop: a hard shove where you're looking
    v = new THREE.Vector3(fwd.x, Math.max(fwd.y, -0.2) + 0.4, fwd.z).normalize().multiplyScalar(12);
  }
  net.send({ t: 'throw', v: [v.x, v.y, v.z].map((c) => Math.round(c * 100) / 100) });
  sfx.swipe(); haptic(0.9, 150);
  setHolding(0);
}
function ripHeldHead() {
  if (!holding.id) return;
  net.send({ t: 'tag', id: holding.id, part: 'head' });
  haptic(1, 300);
  holding.rip = null;
}
// The monster's grip / G: pick someone up, throw (desktop), or start a head rip (VR). true = handled.
function monsterGrip(hand, presenting) {
  if (me.role !== 'monster' || game.phase !== 'hunt') return false;
  if (holding.id) {
    if (!presenting) { throwHeld(); return true; }
    if (hand !== holding.hand) {
      const r = remotes.get(holding.id);
      const hp = hand === 'l' ? lPos : rPos;
      if (r && hp.distanceTo(r.head) < 0.4) { holding.rip = { hand, start: lPos.distanceTo(rPos) }; haptic(0.6, 60); return true; }
    }
    return false;
  }
  if (bodyHold && !presenting) { dropBody(); return true; } // desktop: G drops it (VR: let go of grip)
  const t = pickupTarget(hand, presenting);
  if (t) { net.send({ t: 'pickup', id: t.id, hand }); return true; }
  const b = !bodyHold && bodyTarget(hand, presenting);
  if (b) { grabBody(b, hand); return true; }
  if (!presenting && !isEscape()) { flashMsg('Get right up close to a hider to grab them (G)', 1500); return true; }
  return false; // VR: grip on something else = climb
}
// Every frame for the monster: VR throw on letting go, head rip by pulling the hands apart.
function updateHolding(dt, presenting) {
  if (dt > 0 && presenting) {
    if (handVel.ok) {
      const k = Math.min(1, dt * 18);
      handVel.l.lerp(_hold.subVectors(lPos, handVel.pl).divideScalar(dt), k);
      handVel.r.lerp(_hold.subVectors(rPos, handVel.pr).divideScalar(dt), k);
    }
    handVel.pl.copy(lPos); handVel.pr.copy(rPos); handVel.ok = true;
  }
  if (!holding.id) return;
  if (me.role !== 'monster' || game.phase !== 'hunt') { setHolding(0); return; }
  if (!presenting) return;
  const gripHeld = holding.hand === 'l' ? inp.gripLHeld : inp.gripRHeld;
  if (!gripHeld && performance.now() - holding.at > 150) { throwHeld(); return; }
  if (holding.rip) {
    const other = holding.rip.hand === 'l' ? inp.gripLHeld : inp.gripRHeld;
    if (!other) holding.rip = null;
    else {
      const pull = lPos.distanceTo(rPos) - holding.rip.start;
      haptic(Math.min(1, 0.2 + pull * 2), 20);
      if (pull > 0.3) ripHeldHead();
    }
  }
}
// Every frame for a carried hider: hang from the monster's hand and struggle.
function updateCarried(dt, presenting) {
  if (!holderHand(carry.by, carry.hand, _hold)) return false;
  _hold.y += CARRY_UP;
  const hp = { x: _hold.x, z: _hold.z }; // never dangle inside a wall (or out past the edge of the map)
  resolveCollision(hp, HEAD_RADIUS, world.colliders, Math.max(0, _hold.y - 1.4), 1.4);
  _hold.x = hp.x; _hold.z = hp.z;
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(head);
  rig.position.add(_hold.sub(head));
  rig.updateMatrixWorld(true);
  updateHead();
  body.vy = 0; body.climb = null; body.mantle = null; body.hand = null;
  updateSprint(dt, presenting, false); // VR: tracks how hard you swing your arms
  const wiggle = (inp.mx || inp.my ? 0.2 : 0) + (presenting ? Math.min(1, sprint.swing / 2) * 0.45 : 0);
  carry.struggle = Math.min(1, carry.struggle + dt * wiggle + (inp.jumpEdge ? 0.085 : 0) + (inp.triggerEdge ? 0.05 : 0));
  const now = performance.now();
  if (carry.struggle >= 1 && now - carry.since > 1200 && now - carry.sent > 600) { net.send({ t: 'struggle' }); carry.sent = now; }
  if (wiggle || inp.jumpEdge) haptic(0.25, 20);
  flashMsg(`STRUGGLE! ${Math.round(carry.struggle * 100)}%`, 300);
  return true;
}
// Every frame after being thrown: fly; a hard hit against a wall = caught.
function updateFlight(dt) {
  const f = flight;
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(head);
  const headH = head.y - rig.position.y;
  let feet = rig.position.y + f.v.y * dt - 0.5 * GRAVITY * dt * dt;
  f.v.y -= GRAVITY * dt;
  const wx = head.x + f.v.x * dt, wz = head.z + f.v.z * dt;
  const p = { x: wx, z: wz };
  resolveCollision(p, HEAD_RADIUS, world.colliders, feet, headH);
  const hs = Math.hypot(f.v.x, f.v.z);
  if (Math.hypot(p.x - wx, p.z - wz) > 0.01) {
    if (hs > SPLAT_SPEED && me.role === 'hider' && !f.push) { // a push never kills
      const nl = Math.hypot(p.x - wx, p.z - wz) || 1;
      net.send({ t: 'splat', at: [p.x, feet + 1.1, p.z].map((c) => Math.round(c * 100) / 100), n: [(p.x - wx) / nl, (p.z - wz) / nl] });
      sfx.rip(p.x, feet + 1, p.z); haptic(1, 400);
      flight = null;
    } else { f.v.x *= 0.3; f.v.z *= 0.3; } // glanced off
  }
  const ground = groundHeight(p.x, p.z, feet, world.colliders);
  if (feet <= ground && f.v.y <= 0) {
    feet = ground;
    if (flight) { flight = null; sfx.step(); haptic(0.6, 100); flashMsg('You landed - RUN!', 2000); }
    body.vy = 0; body.grounded = true;
  }
  const ceil = ceilingAt(p.x, p.z, world.ceilings);
  if (feet + headH > ceil) { feet = Math.max(ground, ceil - headH); if (flight) f.v.y = Math.min(0, f.v.y); }
  if (flight && performance.now() > f.until) flight = null;
  rig.position.x += p.x - head.x;
  rig.position.z += p.z - head.z;
  rig.position.y = feet;
  body.prevY = feet;
  rig.updateMatrixWorld(true);
  updateHead();
}

// ------------------------------------------------------------ remote players
const remotes = new Map();
function getRemote(id) {
  let r = remotes.get(id);
  if (!r) {
    r = {
      id, name: '', role: 'lobby', has: false, avatar: new Avatar(false),
      head: new THREE.Vector3(), tHead: new THREE.Vector3(), yaw: 0, tYaw: 0,
      l: new THREE.Vector3(), tL: new THREE.Vector3(), r: new THREE.Vector3(), tR: new THREE.Vector3(),
      flash: false, fd: new THREE.Vector3(0, 0, -1), g: 0, tG: 0, stealthUntil: 0, cloakUntil: 0, frozenUntil: 0,
    };
    r.avatar.root.visible = false;
    r.bubble = new THREE.Sprite(bubbleMat);
    r.bubble.scale.setScalar(0.24);
    r.bubble.position.y = 0.5;
    r.bubble.visible = false;
    r.bubble.userData.bubble = true;
    r.avatar.headGroup.add(r.bubble);
    r.ownerTag = new THREE.Sprite(ownerTagMat);
    r.ownerTag.scale.set(0.5, 0.125, 1);
    r.ownerTag.position.y = 0.36;
    r.ownerTag.visible = false;
    r.avatar.headGroup.add(r.ownerTag);
    scene.add(r.avatar.root);
    remotes.set(id, r);
  }
  return r;
}
function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  sfx.sawLoop('r' + id, false);
  scene.remove(r.avatar.root);
  r.avatar.dispose();
  torches.forget(id);
  fx.setIce(id, false);
  remotes.delete(id);
}
// Speech bubble texture (drawn once)
// The OWNER name tag over the admin's head (only the server can turn it on).
const ownerTagMat = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(20, 14, 4, 0.85)'; g.beginPath(); g.roundRect(4, 4, 248, 56, 18); g.fill();
  g.strokeStyle = '#ffd34d'; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#ffd34d'; g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('OWNER', 128, 34);
  return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true });
})();
const bubbleMat = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.ellipse(64, 54, 54, 40, 0, 0, 7); g.fill();
  g.beginPath(); g.moveTo(40, 84); g.lineTo(30, 116); g.lineTo(66, 90); g.fill();
  g.fillStyle = '#2b8a3e';
  for (const x of [40, 64, 88]) { g.beginPath(); g.arc(x, 54, 9, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false });
})();
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

// ------------------------------------------------------------ networking
net.on('welcome', (m) => {
  me.id = m.id;
  me.admin = !!m.admin;
  if (m.name) me.name = m.name;
  if (me.admin) setTimeout(() => flashMsg(`Admin: ${renderer.xr.isPresenting ? 'hold B' : touch.enabled ? 'ADMIN button' : 'press O'} for the admin menu`, 5000), 1500);
  if (m.cfg) cfg = m.cfg;
  if (m.shop) shopItems = m.shop;
  if (m.monsterShop) monsterItems = m.monsterShop;
  if (cfg.MAX_PLAYERS) game.max = cfg.MAX_PLAYERS;
  for (const id of [...remotes.keys()]) removeRemote(id);
  if (m.map) loadMap(m.map, m.seed);
  flashMsg(`Joined room "${m.room}"`);
});
net.on('look', (m) => getRemote(m.id).avatar.setLook(m.look));
net.on('full', () => flashMsg('That room is full. Try another room name.', 8000));
net.on('admin', (m) => { adminData = m; });
net.on('banned', () => {
  net.stopped = true;
  me.id = null;
  const s = renderer.xr.getSession();
  if (s) s.end();
  document.exitPointerLock && document.exitPointerLock();
  touch.setEnabled(false);
  $('overlay').classList.remove('hidden');
  $('overlay').querySelector('.card').innerHTML = '<h1>Banned</h1><p class="tag">You have been banned from this game.</p>';
});
net.on('rtc', (m) => voice.signal(m.from, m.data));
net.on('close', () => { me.id = null; voice.sync(null, []); flashMsg('Disconnected - reconnecting...', 5000); });

net.on('game', (m) => {
  const now = performance.now();
  const prevPhase = game.phase, prevRole = me.role;
  game.phase = m.phase;
  game.endsAt = now + m.left;
  game.bonusAt = m.bonus == null ? null : now + m.bonus;
  game.radarAt = m.radarIn == null ? 0 : now + m.radarIn;
  game.target = m.target || 1000;
  game.winner = m.winner;
  game.min = m.min;
  game.hiders = 0;
  game.ready = 0;
  game.total = m.players.length;
  if (m.map) { game.map = m.map; loadMap(m.map, m.esc && m.esc.seed); }
  game.votes = m.votes || {};
  game.sandbox = !!m.sandbox;
  game.solo = m.solo || [];
  const prevMode = game.mode;
  game.mode = m.mode || '';
  // school / Simon Says: the leader's panel opens by itself when class starts
  if (game.mode && m.phase === 'hunt' && (prevPhase !== 'hunt' || prevMode !== game.mode)) setTimeout(() => { if (isLeader() && !leaderPanel.open) toggleLeaderPanel(); }, 600);
  if (!game.mode || m.phase !== 'hunt') { leaderPanel.hide(); quizPanel.hide(); quiz = null; simonCmd = null; simonActive = null; wrongUntil.clear(); }
  escape.sync(m.esc);
  const seen = new Set();
  for (const [id, name, role, score, ready, voted, limbs = 15, eq = 0, , owner = 0] of m.players) {
    if (role === 'hider') game.hiders++;
    if (ready) game.ready++;
    if (id === me.id) {
      me.role = role;
      game.myScore = score;
      myVote = voted || '';
      if (me.limbs !== limbs) { me.limbs = limbs; myAvatar.setLimbs(limbs); }
      me.eq = eq;
      myAvatar.setGear(eq);
      continue;
    }
    const r = getRemote(id);
    r.name = name;
    r.score = score;
    r.ownerTag.visible = !!owner; // the admin wears an OWNER tag
    if (r.avatar.limbs !== limbs) r.avatar.setLimbs(limbs);
    if (r.role !== role) { r.role = role; r.avatar.setRole(role); }
    r.avatar.setGear(eq); // hammer hand / chainsaw hand (shown while they're the monster)
    seen.add(id);
  }
  for (const id of [...remotes.keys()]) if (!seen.has(id)) removeRemote(id);
  if (world.setVotes) world.setVotes(game.votes, myVote);
  voice.sync(me.id, m.players.filter((p) => !p[8]).map((p) => p[0])); // not the NPC monkeys
  if (me.role !== prevRole) {
    myAvatar.setRole(me.role);
    if ((me.role === 'monster' || me.role === 'spectator') && paint.active) paint.close();
  }
  if (prevPhase !== game.phase) {
    if (game.phase === 'countdown' || game.phase === 'hide') sfx.beep();
    if (game.phase === 'hunt') sfx.roar();
    if (game.phase === 'end') sfx.win();
    if (game.phase !== 'end') scoreboard.hide();
    if (['lobby', 'countdown', 'shop', 'hide'].includes(game.phase)) gore.clear(); // new round: clean up the bodies
    if (game.phase !== 'lobby' && game.phase !== 'countdown' && menu.tab !== 'admin') menu.hide();
    if (game.phase === 'shop' && (me.role === 'hider' || me.role === 'monster')) {
      if (paint.active) paint.close();
      updateHead();
      shop.show(head, fwd);
      selected = null;
    } else if (game.phase !== 'shop') shop.hide();
  }
  if (game.phase === 'shop' && me.role !== 'hider' && me.role !== 'monster') shop.hide();
  if (inRound() && !hasGear('flash')) flashOn = false;
});

net.on('wallet', (m) => {
  wallet.coins = m.coins;
  wallet.gear = new Set(m.gear || []);
  wallet.uses = m.uses || {};
  wallet.ready = !!m.ready;
  wallet.owned = m.owned || [];
  wallet.equip = m.equip || [];
  if (m.gain) { sfx.coin(); flashMsg(`+${m.gain} coins - ${m.why} (${m.coins})`, 2500); }
  if (m.deny) { sfx.deny(); flashMsg(m.deny, 2500); }
  if (m.bought) { sfx.buy(); haptic(0.4, 50); }
  if (m.sold) sfx.drop();
  if (selected && !wallet.uses[selected]) selected = null;
  if (inRound() && !hasGear('flash')) flashOn = false;
});

// Item effects, sent to everyone in the room.
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const headOf = (id, out) => {
  if (id === me.id) return out.copy(head);
  const r = remotes.get(id);
  return r && r.has ? out.copy(r.head) : null;
};
net.on('fx', (m) => {
  const now = performance.now();
  if (m.kind === 'cloak') {
    if (m.id === me.id) { myCloakUntil = now + m.ms; sfx.cloak(); haptic(0.5, 120); }
    else { const r = remotes.get(m.id); if (r) r.cloakUntil = now + m.ms; }
  } else if (m.kind === 'zap') {
    const from = headOf(m.from, _a);
    if (from) {
      from.y -= 0.25;
      _b.set(m.to[0], m.to[1], m.to[2]);
      fx.beam(from, _b);
      sfx.zap();
    }
    if (m.hit < 0) escape.freeze(-m.hit - 1, m.ms); // a Stalker
    else if (m.hit === me.id) { myFrozenUntil = now + m.ms; sfx.freeze(); haptic(1, 300); flashMsg('FROZEN!', m.ms); }
    else if (m.hit) { const r = remotes.get(m.hit); if (r) r.frozenUntil = now + m.ms; }
  } else if (m.kind === 'throw') {
    const from = headOf(m.from, _a);
    if (from) fx.lob(from, _b.set(m.x, 0.15, m.z), m.fuse);
    sfx.swipe();
  } else if (m.kind === 'rip') {
    // a body part flies off, away from the monster
    const av = m.id === me.id ? myAvatar : remotes.get(m.id) && remotes.get(m.id).avatar;
    const r = remotes.get(m.id);
    const at = m.id === me.id ? head : r && r.has ? r.head : null;
    if (av && at) {
      const piece = av.detach(m.part);
      const from = m.fromPos ? _a.fromArray(m.fromPos) : headOf(m.from, _a);
      fx.fling(piece, from ? _b.copy(at).sub(from) : _b.set(0, 0, 0));
      sfx.rip(at.x, at.y - 0.5, at.z);
      if (m.part !== 'head') av.setLimbs(m.limbs);
      else { // the body stays where it fell, headless, bone sticking out of the neck
        const x = at.x, z = at.z, feet = m.id === me.id ? rig.position.y : r.g;
        const y = groundHeight(x, z, feet + 0.3, world.colliders);
        gore.corpse(av, x, y, z, m.id === me.id ? headYaw : r.yaw, { headless: true, limbs: m.limbs, id: m.id });
        gore.burst(_b.set(x, at.y - 0.25, z), null, 14);
        keepBody(m.id, m.from);
      }
    }
    if (m.id === me.id && m.part !== 'head') {
      me.limbs = m.limbs;
      haptic(1, 250);
      const legs = legsLeft(), arms = (me.limbs & 1) + ((me.limbs >> 1) & 1);
      flashMsg(`The monster ripped off your ${LIMB_NAME[m.part]}! RUN! ${legs < 2 && m.part.startsWith('leg') ? '(slower now)' : arms === 0 ? '(no arms: no climbing or props)' : ''}`, 3500);
    }
  } else if (m.kind === 'screech' || m.kind === 'growl' || m.kind === 'alarm' || m.kind === 'fall') {
    escape.onFx(m);
  } else if (m.kind === 'pickup') {
    if (m.id === me.id) setCarried(m.by, m.hand);
    else { const r = remotes.get(m.id); if (r) { r.heldBy = m.by; r.holdHand = m.hand; } }
    if (m.by === me.id) setHolding(m.id, m.hand);
    if (m.id !== me.id && m.by !== me.id) sfx.swipe();
  } else if (m.kind === 'pushed') { // the owner shoved someone (nobody gets hurt)
    const v = new THREE.Vector3().fromArray(m.v);
    if (myBots.has(m.id)) myBots.get(m.id).flight = { v, until: now + 3500 }; // my NPC monkey
    if (m.id === me.id) { flight = { v, until: now + 3500, push: true }; sfx.swipe(); haptic(1, 200); flashMsg('The OWNER pushed you!', 2000); }
  } else if (m.kind === 'release' || m.kind === 'thrown') {
    if (m.kind === 'thrown' && myBots.has(m.id)) myBots.get(m.id).flight = { v: new THREE.Vector3().fromArray(m.v), until: now + 3500 }; // my NPC monkey
    if (m.id === me.id) {
      setCarried(0);
      if (m.kind === 'thrown') { flight = { v: new THREE.Vector3().fromArray(m.v), until: now + 3500 }; sfx.swipe(); haptic(1, 200); flashMsg('THROWN!', 1500); }
      else if (m.how === 'free') { sfx.bonus(); flashMsg('You broke free! RUN!', 2500); }
    } else { const r = remotes.get(m.id); if (r) r.heldBy = 0; }
    if (holding.id === m.id) setHolding(0);
  } else if (m.kind === 'splat') {
    // thrown into a wall: blood up the wall, a smashed body at its foot with bones showing
    sfx.rip(m.at[0], m.at[1], m.at[2]);
    const n = m.n || [0, 0];
    gore.wall(_b.set(m.at[0], m.at[1], m.at[2]), m.n);
    gore.burst(_b.set(m.at[0], m.at[1], m.at[2]), m.n, 34);
    const av = m.id === me.id ? myAvatar : remotes.get(m.id) && remotes.get(m.id).avatar;
    if (av) {
      const x = m.at[0] + n[0] * 0.7, z = m.at[2] + n[1] * 0.7;
      const y = groundHeight(x, z, m.at[1], world.colliders);
      gore.corpse(av, x, y, z, n[0] || n[1] ? Math.atan2(-n[0], -n[1]) : m.yaw || 0, { broken: true, limbs: m.limbs == null ? 15 : m.limbs, id: m.id });
    }
  } else if (m.kind === 'smash' || m.kind === 'saw') {
    // monster shop kills: the hammer flattens them, the chainsaw cuts them up
    const av = m.id === me.id ? myAvatar : remotes.get(m.id) && remotes.get(m.id).avatar;
    const r = remotes.get(m.id);
    const at = m.id === me.id ? head : r && r.has ? r.head : null;
    if (av && at) {
      const x = at.x, z = at.z, feet = m.id === me.id ? rig.position.y : r.g;
      const y = groundHeight(x, z, feet + 0.3, world.colliders);
      const yaw = m.id === me.id ? headYaw : r.yaw;
      if (m.kind === 'smash') {
        const body = gore.corpse(av, x, y, z, yaw, { broken: true, limbs: m.limbs == null ? 15 : m.limbs, id: m.id });
        body.scale.set(1.25, 0.22, 1.15); // flat as a pancake
        gore.pool(x, y, z, 2.6);
        gore.burst(_b.set(x, y + 0.3, z), null, 40);
        sfx.bang(x, y + 0.3, z);
      } else {
        // the head flies off, the body is torn open
        fx.fling(av.detach('head'), _b.set(Math.random() - 0.5, 1.2, Math.random() - 0.5));
        gore.corpse(av, x, y, z, yaw, { broken: true, headless: true, limbs: m.limbs == null ? 15 : m.limbs, id: m.id });
        gore.burst(_b.set(x, at.y - 0.3, z), null, 60);
        gore.pool(x, y, z, 2.8);
      }
      sfx.rip(x, at.y - 0.5, z);
      if (m.id === me.id) { haptic(1, 400); flashMsg(m.kind === 'smash' ? 'SMASHED!' : 'CHAINSAWED!', 2500); }
      if (m.from === me.id) haptic(1, 200);
      keepBody(m.id, m.from);
    }
  } else if (m.kind === 'bang') {
    fx.bang(_b.set(m.x, 1.2, m.z));
    sfx.bang(m.x, 1.2, m.z);
    if (m.ids.includes(me.id)) { myBlindUntil = now + m.ms; blindMs = m.ms; haptic(1, 400); flashMsg('BLINDED!', m.ms); }
  }
});

net.on('snap', (m) => {
  escape.snap(m.npc);
  // who is carrying whom
  let myBy = 0, myHand = 'r', myVictim = 0, victimHand = 'r';
  for (const r of remotes.values()) r.heldBy = 0;
  for (const [vid, by, hand] of m.hold || []) {
    if (vid === me.id) { myBy = by; myHand = hand; } else { const r = remotes.get(vid); if (r) { r.heldBy = by; r.holdHand = hand; } }
    if (by === me.id) { myVictim = vid; victimHand = hand; }
  }
  setCarried(myBy, myHand);
  if (myVictim) setHolding(myVictim, victimHand);
  else if (holding.id && performance.now() - holding.at > 500) setHolding(0);
  for (const s of m.ps) {
    if (s[0] === me.id) continue;
    const r = getRemote(s[0]);
    r.tHead.set(s[1], s[2], s[3]);
    r.tYaw = s[4];
    r.tL.set(s[5], s[6], s[7]);
    r.tR.set(s[8], s[9], s[10]);
    r.flash = s[11] === 1;
    if (r.flash) r.fd.set(s[12], s[13], s[14]);
    r.tG = s[15] || 0;
    r.sawOn = s[17] === 1; // their chainsaw is running
    if (s.length > 21 && Math.hypot(s[18], s[19], s[20], s[21]) > 0.5) { (r.tRq || (r.tRq = new THREE.Quaternion())).set(s[18], s[19], s[20], s[21]).normalize(); r.rqAt = performance.now(); }
    if (!r.has) {
      r.has = true;
      r.g = r.tG;
      r.head.copy(r.tHead); r.yaw = r.tYaw; r.l.copy(r.tL); r.r.copy(r.tR);
    }
  }
});

net.on('paint', (m) => getRemote(m.id).avatar.loadPaint(m.d));
net.on('items', (m) => {
  const before = items.heldBy(me.id);
  items.sync(m.items);
  const after = items.heldBy(me.id);
  if (!before && after) { sfx.grab(); haptic(0.5, 60); flashMsg(after.info.wear ? `Wearing: ${after.info.name}. Crouch to hide!` : `Holding: ${after.info.name}`, 2500); }
  else if (before && !after) sfx.drop();
});
net.on('leave', (m) => { removeRemote(m.id); myBots.delete(m.id); });

// Monster's radar sweep result: positions only ever come to the monster.
function startStealth(ms) {
  const until = performance.now() + (ms || 0);
  for (const r of remotes.values()) if (r.role === 'hider') r.stealthUntil = until;
  if (me.role === 'hider') myStealthUntil = until;
}
net.on('radar', (m) => {
  radar.start(m.spots, m.dur, head);
  startStealth(m.stealth);
  haptic(0.6, 200);
  flashMsg(m.spots.length ? 'Radar: red smears show roughly which way they went' : 'Radar: nothing out there...', 4000);
});

net.on('scores', (m) => { shop.hide(); menu.hide(); scoreboard.show(m, me.id, wallet.coins); });

net.on('event', (m) => {
  flashMsg(m.msg, 4000);
  if (m.kind === 'caught') {
    if (m.id === me.id) {
      sfx.caught(); haptic(1, 500);
      flashMsg(isEscape() ? "The Stalker got you. You're a ghost now - watch the others." : "The monster ripped your head off! You're a ghost until the next round.", 6000);
    } else sfx.swipe();
  }
  if (m.kind === 'killed' && m.id === me.id) { sfx.caught(); haptic(1, 500); flashMsg('The admin killed you!', 5000); }
  if (m.kind === 'key') {
    sfx.bonus();
    const d = world.doors && world.doors.find((q) => q.color === m.color);
    if (d) sfx.unlock(d.x, 1.2, d.z);
  }
  if (m.kind === 'escaped') {
    if (m.id === me.id) { sfx.win(); escape.onEscaped(); flashMsg('YOU ESCAPED THE BACKROOMS!', 6000); }
    else sfx.bonus();
  }
  if (m.kind === 'decoy') sfx.drop();
  if (m.kind === 'radar') { sfx.distantPing(); haptic(0.6, 250); startStealth(m.stealth); }
  if (m.kind === 'bonus' && m.ids && m.ids.includes(me.id)) { sfx.bonus(); flashMsg(`+100! Still hidden (${game.myScore + 100} pts)`, 4000); }
});

net.on('spawn', (m) => { teleport(m.x, m.z, m.yaw); escape.onSpawn(m); });

// ------------------------------------------------------------ movement helpers
function snapTurn(angle) {
  camera.getWorldPosition(head);
  rig.position.sub(head).applyAxisAngle(UP, angle).add(head);
  rig.rotation.y += angle;
  rig.updateMatrixWorld(true);
}

function teleport(x, z, yaw) {
  rig.position.y = 0;
  body.vy = 0; body.climb = null; body.mantle = null;
  if (yaw != null) {
    if (renderer.xr.isPresenting) { updateHead(); snapTurn(yaw - headYaw); }
    else rig.rotation.y = yaw;
  }
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(head);
  rig.position.x += x - head.x;
  rig.position.z += z - head.z;
  rig.updateMatrixWorld(true);
}

function haptic(intensity, ms, hand) { // hand: 'left' / 'right' (default both)
  const session = renderer.xr.getSession();
  if (!session) return;
  for (const src of session.inputSources) {
    if (hand && src.handedness !== hand) continue;
    const act = src.gamepad && src.gamepad.hapticActuators && src.gamepad.hapticActuators[0];
    if (act && act.pulse) act.pulse(intensity, ms).catch(() => {});
  }
}

// ------------------------------------------------------------ XR controllers
const hands = { left: null, right: null };
for (let i = 0; i < 2; i++) {
  const ray = renderer.xr.getController(i);
  const grip = renderer.xr.getControllerGrip(i);
  vrBody.add(ray, grip);
  ray.addEventListener('connected', (e) => { if (e.data.handedness) hands[e.data.handedness] = { ray, grip }; });
  ray.addEventListener('disconnected', () => {
    for (const k of ['left', 'right']) if (hands[k] && hands[k].ray === ray) hands[k] = null;
  });
}
const laser = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
  new THREE.LineBasicMaterial({ color: 0xffffff }),
);
laser.visible = false;

// ------------------------------------------------------------ desktop controls
const keys = new Set();
let jumpTapped = false;
let mouseHeld = false;
let pitch = 0;
let joined = false;
// Phones / tablets: on-screen joystick, drag to look, buttons (see touch.js)
const touch = new TouchControls((dx, dy) => {
  rig.rotation.y -= dx;
  pitch = THREE.MathUtils.clamp(pitch - dy, -1.4, 1.4);
  camera.rotation.x = pitch;
});
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Tab' && joined) e.preventDefault();
  if (e.code === 'Space' && !e.repeat) jumpTapped = true; // a quick tap still counts on a slow frame
  if (e.code === 'Space' && joined) e.preventDefault();
  if (!joined || e.repeat) return;
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyO') { toggleAdmin(); return; } // admin panel (admin only)
  if (e.code === 'Tab') { e.preventDefault(); toggleMenu(); return; }
  if (quizPanel.open && quiz && /^Digit[1-4]$/.test(e.code)) { answerQuiz(Number(e.code[5]) - 1); return; } // pop quiz: keys 1-4
  // Lobby menu shop tab: 1-7 buy (or refund)
  if (menu.open) {
    const n = /^Digit([1-9])$/.exec(e.code);
    if (n && menu.tab === 'shop' && shopItems[Number(n[1]) - 1]) menuClick({ item: shopItems[Number(n[1]) - 1].id });
    return;
  }
  // Shop: 1-7 buy (or refund), Enter = ready
  if (shop.open) {
    const n = /^Digit([1-9])$/.exec(e.code);
    if (n) shopClick(Number(n[1]) - 1);
    if (e.code === 'Enter' || e.code === 'NumpadEnter') shopClick('ready');
    return;
  }
  // One-use items: X freeze gun, T blind grenade, V cloak (radar is R)
  if (e.code === 'Digit6' && holding.id) { ripHeldHead(); return; } // carrying someone: rip their head off
  const k = { KeyX: 'freeze', KeyT: 'grenade', KeyV: 'cloak' }[e.code];
  if (k && !paint.active) useItem(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); mouseHeld = false; });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (touch.enabled) return;
  if (joined && !renderer.xr.isPresenting && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock();
    return;
  }
  mouseHeld = true;
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseHeld = false; });
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  rig.rotation.y -= e.movementX * 0.0025;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0025, -1.4, 1.4);
  camera.rotation.x = pitch;
});
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  $('crosshair').style.display = locked ? 'block' : 'none';
  $('paused').style.display = !locked && joined && !renderer.xr.isPresenting ? 'block' : 'none';
});

// ------------------------------------------------------------ joining
try { $('name').value = localStorage.getItem('hp.name') || ''; } catch { /* ignore */ }
// Installable app (Meta Horizon Store PWA / "install" in the Quest browser)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('room').value = urlRoom;

// Voice chat button on the start screen. The browser asks for the microphone once;
// after that it switches on by itself (unless you turned it off).
const micBtn = $('mic');
let voicePref = 'on';
try { voicePref = localStorage.getItem('hp.voice') || 'on'; } catch { /* ignore */ }
function updateMicButton() {
  if (!voice.supported) { micBtn.textContent = 'Voice chat not supported in this browser'; micBtn.disabled = true; return; }
  const on = !!voice.track && voicePref !== 'off';
  micBtn.classList.toggle('on', on && !voice.muted);
  micBtn.textContent = voice.state === 'asking' ? 'Allow the microphone in the browser prompt...'
    : voice.state === 'denied' ? 'Microphone blocked - you can still hear others'
    : !on ? 'Turn on voice chat (microphone)'
    : voice.muted ? 'Voice chat: muted (tap to unmute)' : 'Voice chat: ON (tap to mute)';
}
micBtn.addEventListener('click', async () => {
  sfx.init();
  if (voice.track && voicePref !== 'off') { voice.setMuted(!voice.muted); updateMicButton(); return; }
  voicePref = 'on';
  try { localStorage.setItem('hp.voice', 'on'); } catch { /* ignore */ }
  voice.state = 'asking'; updateMicButton();
  await voice.startMic();
  voice.setMuted(false);
  updateMicButton();
});
voice.alreadyAllowed().then((ok) => { if (ok && voicePref !== 'off') voice.startMic().then(updateMicButton); else updateMicButton(); });

// The admin's name: typing it shows the admin password box (the server checks the password).
const isAdminName = (n) => n.trim().toLowerCase() === 'leolove565';
// The owner password box is always shown (the server only accepts it with the owner's name).
try { $('adminKey').value = localStorage.getItem('hp.adminKey') || ''; } catch { /* ignore */ }

function join() {
  sfx.init();
  if (joined) return;
  joined = true;
  me.name = ($('name').value.trim() || 'Player').slice(0, 16);
  try { localStorage.setItem('hp.name', me.name); } catch { /* ignore */ }
  const room = $('room').value.trim() || 'public';
  const adminKey = $('adminKey').value || undefined;
  if (adminKey) { try { localStorage.setItem('hp.adminKey', adminKey); } catch { /* ignore */ } }
  net.connect(() => ({ t: 'hello', name: me.name, room, paint: myAvatar.getPaint(), token, look, adminKey }));
}

if (isTouchDevice()) $('play').textContent = 'Play on phone / tablet';
$('play').addEventListener('click', () => {
  join();
  $('overlay').classList.add('hidden');
  if (isTouchDevice()) {
    useTouch();
    // full screen + sideways where the browser allows it (not on iPhone; the game shows a "turn sideways" note)
    const el = document.documentElement;
    const fs = el.requestFullscreen || el.webkitRequestFullscreen;
    if (fs) Promise.resolve(fs.call(el)).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
    return;
  }
  renderer.domElement.requestPointerLock();
});
// a touchscreen laptop that started with the mouse: switch to touch controls on the first touch
function useTouch() {
  touch.setEnabled(true);
  menu.dist = 0.82; shop.dist = 0.8; // panels closer: bigger on a small screen, easier to tap
}
window.addEventListener('touchstart', () => { if (joined && !touch.enabled && !renderer.xr.isPresenting) { useTouch(); document.exitPointerLock && document.exitPointerLock(); } }, { passive: true });

const vrBtn = $('vr');
if (navigator.xr) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    vrBtn.disabled = !ok;
    vrBtn.textContent = ok ? 'Enter VR' : 'VR not available here';
  }).catch(() => { vrBtn.textContent = 'VR not available here'; });
} else {
  vrBtn.textContent = window.isSecureContext ? 'VR not available here' : 'VR needs HTTPS';
}
vrBtn.addEventListener('click', async () => {
  join();
  touch.setEnabled(false);
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    await renderer.xr.setSession(session);
    vrCal.eye = 0; // measure this player's height again
    setTimeout(() => flashMsg('Move with your arms: put your hands on the ground and push off', 6000), 1500);
    camera.rotation.set(0, 0, 0);
    pitch = 0;
    $('overlay').classList.add('hidden');
    session.addEventListener('end', () => {
      camera.position.set(0, 1.6, 0);
      camera.rotation.set(0, 0, 0);
      $('overlay').classList.remove('hidden');
    });
  } catch (err) {
    console.error(err);
    flashMsg('Could not start VR: ' + err.message);
  }
});

// ------------------------------------------------------------ input
const inp = { adminEdge: false, mx: 0, my: 0, turn: 0, snap: 0, trigger: false, triggerEdge: false, paintEdge: false, fillEdge: false, gripL: false, gripR: false, gripLHeld: false, gripRHeld: false, flashEdge: false, radarEdge: false, jump: false, jumpEdge: false, cycleEdge: false, muteEdge: false };
const stickHold = { down: false, at: 0, long: false };
const prev = {};
const edge = (name, val) => { const e = val && !prev[name]; prev[name] = val; return e; };
// VR admin: hold B to open the admin panel on the left hand; a quick tap of B is still paint.
const ADMIN_HOLD_MS = 600;
const bHold = { at: 0, fired: false };

function readInput() {
  let yBtn = false, bBtn = false;
  let mx = 0, my = 0, turn = 0, trig = false, paintBtn = false, fillBtn = false, gripL = false, gripR = false, flashBtn = false, radarBtn = false, jumpBtn = false, cycleBtn = false;
  const session = renderer.xr.getSession();
  if (session) {
    for (const src of session.inputSources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
      const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      if (src.handedness === 'left') {
        mx = ax[0]; my = ax[1];
        gripL = btn(1);
        flashBtn = btn(0);             // left trigger = flashlight
        paintBtn = paintBtn || btn(5); // Y
        yBtn = btn(5);
        fillBtn = fillBtn || btn(4);   // X
        radarBtn = btn(4);             // X = radar (monster)
        cycleBtn = btn(3);             // left stick click = pick which item the right trigger uses
      } else if (src.handedness === 'right') {
        turn = ax[0];
        trig = btn(0);
        gripR = btn(1);
        paintBtn = paintBtn || btn(5); // B
        bBtn = btn(5);
        fillBtn = fillBtn || btn(4);   // A
        jumpBtn = btn(4) || btn(3);    // A or right stick click = jump
      }
    }
  } else if (joined) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    turn = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
    trig = mouseHeld || touch.trigger;
    if (touch.enabled && (touch.mx || touch.my)) { mx = touch.mx; my = touch.my; }
    paintBtn = keys.has('KeyP');
    fillBtn = keys.has('KeyF');
    flashBtn = keys.has('KeyF'); // F = fill in the paint booth, flashlight otherwise
    radarBtn = keys.has('KeyR');
    gripR = keys.has('KeyG') || keys.has('KeyB');
    jumpBtn = keys.has('Space') || jumpTapped; // tap = jump, hold against a ladder/crate/tree = climb
    jumpTapped = false;
  }
  inp.adminEdge = false;
  if (session && me.admin) {
    const now = performance.now();
    let bTap = false;
    if (bBtn) {
      if (!bHold.at) { bHold.at = now; bHold.fired = false; }
      if (!bHold.fired && now - bHold.at >= ADMIN_HOLD_MS) { bHold.fired = true; inp.adminEdge = true; }
    } else if (bHold.at) {
      if (!bHold.fired) bTap = true; // let go quickly = a normal B press
      bHold.at = 0;
    }
    paintBtn = yBtn || bTap;
  } else bHold.at = 0;
  if (paint.active) jumpBtn = false; // A = fill in the paint booth
  if (Math.hypot(mx, my) < 0.15) { mx = 0; my = 0; }
  inp.mx = mx; inp.my = my; inp.turn = turn;
  inp.trigger = trig;
  inp.triggerEdge = edge('trig', trig);
  inp.paintEdge = edge('paint', paintBtn);
  inp.fillEdge = edge('fill', fillBtn);
  inp.flashEdge = edge('flash', flashBtn);
  inp.radarEdge = edge('radar', radarBtn);
  inp.gripL = edge('gripL', gripL);
  inp.gripR = edge('gripR', gripR);
  inp.gripLHeld = gripL;
  inp.gripRHeld = gripR;
  inp.jump = jumpBtn;
  inp.jumpEdge = edge('jump', jumpBtn);
  // left stick click: tap = pick which item the trigger uses, hold 0.8 s = mute/unmute your mic
  const tNow = performance.now();
  inp.cycleEdge = false; inp.muteEdge = false;
  if (cycleBtn && !stickHold.down) { stickHold.at = tNow; stickHold.long = false; }
  if (cycleBtn && !stickHold.long && tNow - stickHold.at > 800) { inp.muteEdge = true; stickHold.long = true; }
  if (!cycleBtn && stickHold.down && !stickHold.long) inp.cycleEdge = true;
  stickHold.down = cycleBtn;
  inp.snap = edge('snap', Math.abs(turn) > 0.7) ? Math.sign(turn) : 0;
}

// ------------------------------------------------------------ per-frame update
const moveFwd = new THREE.Vector3();
const moveRight = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
raycaster.far = 40;
const screenCentre = new THREE.Vector2(0, 0);

// Sprint: a short burst of speed. VR = swing your arms while moving with the stick,
// desktop = hold Shift. Lasts SPRINT.time seconds, then has to recharge.
const SPRINT = { time: 2.5, recharge: 6, minStart: 0.3, swing: 1.4 };
// Hiders walk faster than the monster; the monster's sprint is the only way to close the gap.
const SPEED = { hider: 3.5, monster: 3.0 };
const SPRINT_MULT = { hider: 1.3, monster: 1.8 }; // sprinting: hider 4.6 m/s, monster 5.4 m/s
const sprint = { stamina: 1, on: false, mult: 1, swing: 0, prev: { left: new THREE.Vector3(), right: new THREE.Vector3() }, seen: { left: false, right: false } };
const _rel = new THREE.Vector3();
function armSwingSpeed(dt) {
  // hand speed relative to the head, in the rig's frame (so stick movement and turning don't count)
  let sum = 0, n = 0;
  for (const k of ['left', 'right']) {
    const h = hands[k];
    if (!h) { sprint.seen[k] = false; continue; }
    _rel.copy(h.grip.position).sub(camera.position);
    if (sprint.seen[k] && dt > 0) { sum += _rel.distanceTo(sprint.prev[k]) / dt; n++; }
    sprint.prev[k].copy(_rel);
    sprint.seen[k] = true;
  }
  return n ? sum / n : 0;
}
function updateSprint(dt, presenting, moving) {
  if (presenting) sprint.swing += (armSwingSpeed(dt) - sprint.swing) * Math.min(1, dt * 8);
  else sprint.swing = 0;
  const want = moving && hasGear('speed') && (presenting ? sprint.swing > SPRINT.swing : keys.has('ShiftLeft') || keys.has('ShiftRight'));
  if (sprint.on) {
    if (!want || sprint.stamina <= 0) {
      if (sprint.stamina <= 0) haptic(0.3, 80);
      sprint.on = false;
    }
  } else if (want && sprint.stamina >= SPRINT.minStart) sprint.on = true;
  sprint.stamina = THREE.MathUtils.clamp(sprint.stamina + (sprint.on ? -dt / SPRINT.time : dt / SPRINT.recharge), 0, 1);
  const mult = me.role === 'monster' ? SPRINT_MULT.monster : SPRINT_MULT.hider;
  sprint.mult += ((sprint.on ? mult : 1) - sprint.mult) * Math.min(1, dt * 6);
  hud.setStamina(sprint.stamina, sprint.on, !sprint.on && sprint.stamina < SPRINT.minStart);
}

function updateLocal(dt) {
  const presenting = renderer.xr.isPresenting;
  vrBody.position.y = presenting ? -vrDrop(dt) : 0;
  rig.updateMatrixWorld(true);
  updateHead();

  if (inp.paintEdge && joined) {
    if (paint.active) paint.close();
    else if (shop.open) flashMsg('Finish shopping first - you can paint once the round starts');
    else if (menu.open) { menu.hide(); paint.open(head, headYaw); sfx.pick(); }
    else if (me.role === 'monster') flashMsg("Monsters can't paint - go find them!");
    else if (me.role === 'spectator') flashMsg('You can paint when the next round starts');
    else { paint.open(head, headYaw); sfx.pick(); }
  }
  if (paint.active && inp.fillEdge) paint.fill();
  // Flashlight (everyone). In the paint booth F is "fill" on desktop.
  if (inp.flashEdge && joined && !(paint.active && !presenting)) {
    if (!flashOn && !hasGear('flash')) { flashMsg('No flashlight - buy one in the shop before the round'); sfx.deny(); }
    else {
      flashOn = !flashOn;
      sfx.click();
      haptic(0.2, 30);
    }
  }
  // Radar (monster, once per round, during the hunt)
  if (inp.radarEdge && joined && !paint.active && !shop.open) {
    if (menu.open || (menuAllowed() && presenting)) toggleMenu(); // VR: X opens the lobby menu
    else if (isLeader()) toggleLeaderPanel();                     // teacher / Simon: X opens their panel
    else useRadar();
  }
  if (inp.adminEdge && joined) { toggleAdmin(); haptic(0.4, 40); }
  // VR: left stick click picks an item, right trigger uses it
  if (presenting && inp.cycleEdge && joined) cycleItem();
  if (inp.muteEdge && joined) toggleMute();
  if (presenting && inp.triggerEdge && joined && !paint.active && !shop.open && !menu.open && game.phase === 'hunt' && !(me.role === 'monster' && me.eq & 2)) { // chainsaw: the trigger runs it
    const it = selected || firstItem();
    if (it) useItem(it);
  }
  if (paint.active && (inp.gripR || inp.gripL)) paint.cycleBrush();
  else {
    if (inp.gripR) gripPress('r', presenting);
    if (inp.gripL) gripPress('l', presenting);
  }

  if (paint.active && Math.abs(inp.turn) > 0.2) paint.rotate(inp.turn * dt * 3);
  else if (inp.snap && presenting) snapTurn(-inp.snap * Math.PI / 6);

  // caged: the monster waits in its cage through the shop and the hiding time.
  // still: nobody walks while the shop is open; a freeze-gun hit stops you for a few seconds.
  const caged = me.role === 'monster' && (game.phase === 'hide' || game.phase === 'shop');
  const still = caged || game.phase === 'shop' || performance.now() < myFrozenUntil;
  const carried = carry.by && updateCarried(dt, presenting);
  if (flight && !carried) { // small steps so a fast throw can't skip through a thin wall
    const n = Math.min(12, Math.ceil(Math.hypot(flight.v.x, flight.v.z) * dt / 0.08) || 1);
    for (let i = 0; i < n && flight; i++) updateFlight(dt / n);
  }
  const moving = !carried && !flight && !still && !!(inp.mx || inp.my); // VR: left stick, or push with your arms (updateArms)
  if (!carried) updateSprint(dt, presenting, moving);
  if (moving) {
    const legPenalty = me.role === 'hider' ? [0.45, 0.72, 1][legsLeft()] : 1; // hopping on one leg / dragging yourself
    const speed = (me.admin ? adminSpeed : 1) * (me.role === 'monster' ? SPEED.monster : SPEED.hider) * sprint.mult * (body.climb ? 0.5 : 1) * legPenalty * escape.speedMult();
    moveFwd.set(fwd.x, 0, fwd.z).normalize();
    moveRight.set(-moveFwd.z, 0, moveFwd.x);
    rig.position.addScaledVector(moveFwd, -inp.my * speed * dt);
    rig.position.addScaledVector(moveRight, inp.mx * speed * dt);
  }
  if (!presenting) camera.position.y = keys.has('KeyC') || keys.has('ControlLeft') ? 0.95 : 1.6;
  if (!carried && !flight) updateBody(dt, presenting, caged, still);
  const drop = escape.fallDepth(performance.now()); // falling through a hole in the Backrooms
  if (drop > 0) { rig.position.y = -drop; rig.updateMatrixWorld(true); updateHead(); }

  // Hands
  let l = null, r = null;
  if (presenting) {
    if (hands.left) l = hands.left.grip.getWorldPosition(lPos);
    if (hands.right) r = hands.right.grip.getWorldPosition(rPos);
  } else {
    const up = keys.has('KeyH'); // H: hands up (Simon Says)
    l = camera.localToWorld(up ? lPos.set(-0.3, 0.45, -0.25) : lPos.set(-0.32, -0.4, -0.5));
    r = camera.localToWorld(up ? rPos.set(0.3, 0.45, -0.25) : holding.id ? rPos.set(0.55, -0.6, -0.95) : rPos.set(0.32, -0.4, -0.5)); // carrying: hold them off to the side
  }
  if (!l) lPos.copy(head).y -= 0.5;
  if (!r) rPos.copy(head).y -= 0.5;
  myAvatar.setPose(head, headYaw, l, r, rig.position.y);
  if (presenting) { // your hands turn with the controllers, palms facing in
    if (hands.left) hands.left.grip.getWorldQuaternion(myAvatar.hands[0].quaternion).multiply(PALM_IN[0]);
    if (hands.right) hands.right.grip.getWorldQuaternion(myAvatar.hands[1].quaternion).multiply(PALM_IN[1]);
  }
  updateWeapon(dt, presenting);
  updateBodies(presenting);
  updateSimonCheck(presenting);
  updateHolding(dt, presenting);
  myAvatar.setFade(performance.now() < myStealthUntil || performance.now() < myCloakUntil ? 0.35 : 1);

  // Flashlight: left hand in VR (points where the controller points), by your
  // right shoulder on desktop (points where you look).
  const torchHand = presenting ? (hands.left || hands.right) : null;
  if (torchHand) {
    torchHand.grip.getWorldPosition(flashPos);
    torchHand.ray.updateMatrixWorld(true);
    flashDir.set(0, 0, -1).transformDirection(torchHand.ray.matrixWorld);
  } else {
    camera.localToWorld(flashPos.set(0.2, -0.22, -0.3));
    flashDir.copy(fwd);
  }
  inventory.attach(presenting && hands.left ? hands.left.grip : null);
}

// ------------------------------------------------------------ body: jump, gravity, climbing
// The rig's y is your feet. Colliders with a "top" can be stood on; "climb" ones
// can be climbed: in VR grab them (grip) and pull yourself up; on desktop hold
// Space against them and you climb, then step off onto the top.
const JUMP_V = 5.8, JUMP_V_BOOTS = 7.9, GRAVITY = 14, // ~1.2 m jump, ~2.2 m with jump boots
 CLIMB_SPEED = 2.4, MANTLE_SPEED = 3.5;
const body = { vy: 0, grounded: true, climb: null, hand: null, anchor: new THREE.Vector3(), mantle: null, prevY: 0, velY: 0 };
const _hp = new THREE.Vector3();
const handGrip = (hand) => { const h = hand === 'l' ? hands.left : hands.right; return h ? h.grip : null; };

function gripPress(hand, presenting) {
  if (monsterGrip(hand, presenting)) return; // the monster grabs hiders (or throws / rips)
  if (!hasArm(hand) && !items.heldBy(me.id)) { flashMsg(`No ${hand === 'l' ? 'left' : 'right'} arm - it grows back next round`, 1500); return; }
  if (presenting && !items.heldBy(me.id) && !grabTarget()) {
    const g = handGrip(hand);
    if (g) {
      g.getWorldPosition(_hp);
      const c = climbAt(_hp.x, _hp.y, _hp.z, world.colliders);
      if (c) {
        body.climb = c; body.hand = hand; body.anchor.copy(_hp); body.vy = 0;
        haptic(0.35, 40);
        return;
      }
    }
  }
  grabOrDrop(hand);
}

// ------------------------------------------------------------ sandbox: the button stand
// VR: push a button with your hand. Desktop / phone: aim at it and click / tap.
function updateStand(now) {
  if (!stand.visible) return;
  stand.update(now);
  if (!joined || !me.id || !game.sandbox || game.phase !== 'hunt' || menu.open || paint.active) return;
  let id = null;
  if (renderer.xr.isPresenting) id = stand.touch(lPos) || stand.touch(rPos);
  else if (inp.triggerEdge && aimRay()) id = stand.pick(raycaster);
  if (!id || !stand.press(id, now)) return;
  sfx.click();
  haptic(0.6, 60);
  if (id === 'bot') net.send({ t: 'addbot' });
  else if (id === me.role) flashMsg(`You are already a ${id === 'monster' ? 'monster' : 'monkey'}`, 1500);
  else net.send({ t: 'sbrole', role: id });
}

// ------------------------------------------------------------ sandbox: NPC monkeys
// The server treats them like players; the browser that added one moves it (it knows
// the walls): wander, run from monsters, dangle when carried, fly when thrown.
const myBots = new Map(); // id -> state, for the bots this browser moves
let botsSentAt = 0;
const BOT_EYE = 1.45;
const _bh = new THREE.Vector3();
const r100 = (v) => Math.round(v * 100) / 100;
function newBot(x, z) {
  return { x, z, feet: groundHeight(x, z, 0.5, world.colliders), yaw: Math.random() * 7, dir: Math.random() * 7, speed: 0, turnAt: 0, idle: false, flight: null, dead: false, carried: false, phase: Math.random() * 7 };
}
function botSpawn(b) {
  const S = (MAPS[world.id] || MAPS[LOBBY]).spawns.hider, a = Math.random() * Math.PI * 2, r = S.r0 + Math.random() * (S.r1 - S.r0);
  Object.assign(b, newBot(S.x + Math.cos(a) * r, S.z + Math.sin(a) * r));
}
net.on('bot', (m) => {
  if (m.owner === me.id) { if (!myBots.has(m.id)) myBots.set(m.id, newBot(m.x, m.z)); }
  else myBots.delete(m.id);
});

function stepBotAI(b, r, dt, now) {
  let mx = 0, mz = 0, md = 14; // the nearest monster
  const near = (x, z) => { const d = Math.hypot(x - b.x, z - b.z); if (d < md) { md = d; mx = x; mz = z; } };
  if (me.role === 'monster') near(head.x, head.z);
  for (const o of remotes.values()) if (o.role === 'monster' && o.has) near(o.head.x, o.head.z);
  let speed;
  if (md < 14) { // run away (zig-zagging a bit)
    if (now > b.turnAt) { b.dir = Math.atan2(b.x - mx, b.z - mz) + (Math.random() - 0.5) * 0.9; b.turnAt = now + 350 + Math.random() * 450; b.idle = false; }
    speed = 3.3;
  } else { // wander about, stopping now and then
    if (now > b.turnAt) { b.dir = Math.random() * Math.PI * 2; b.turnAt = now + 1500 + Math.random() * 3000; b.idle = Math.random() < 0.3; }
    speed = b.idle ? 0 : 1.3;
  }
  const lim = r.avatar.limbs == null ? 15 : r.avatar.limbs;
  speed *= [0.45, 0.72, 1][((lim >> 2) & 1) + ((lim >> 3) & 1)]; // lost legs: slower
  const p = { x: b.x + Math.sin(b.dir) * speed * dt, z: b.z + Math.cos(b.dir) * speed * dt };
  resolveCollision(p, 0.3, world.colliders, b.feet, BOT_EYE);
  const moved = Math.hypot(p.x - b.x, p.z - b.z);
  if (speed > 0 && moved < speed * dt * 0.3) { b.dir += (Math.random() < 0.5 ? 1 : -1) * (1.2 + Math.random()); b.turnAt = now + 700; } // bumped into something
  if (moved > 1e-4) b.yaw = Math.atan2(-(p.x - b.x), -(p.z - b.z));
  b.x = p.x; b.z = p.z;
  b.feet = groundHeight(b.x, b.z, b.feet, world.colliders);
  b.speed = dt > 0 ? moved / dt : 0;
}

function stepBotFlight(id, b, dt, now) {
  const f = b.flight;
  const n = Math.min(12, Math.ceil(Math.hypot(f.v.x, f.v.z) * dt / 0.08) || 1);
  for (let i = 0; i < n && b.flight; i++) {
    const h = dt / n;
    const p = { x: b.x + f.v.x * h, z: b.z + f.v.z * h }, wx = p.x, wz = p.z;
    resolveCollision(p, 0.3, world.colliders, b.feet, BOT_EYE);
    const pushed = Math.hypot(p.x - wx, p.z - wz);
    b.x = p.x; b.z = p.z;
    f.v.y -= 14 * h;
    b.feet += f.v.y * h;
    if (pushed > 1e-3) {
      if (Math.hypot(f.v.x, f.v.z) > SPLAT_SPEED && now < f.until) { // into a wall, hard
        net.send({ t: 'botsplat', id, at: [b.x, b.feet + 1.1, b.z].map(r100), n: [(p.x - wx) / pushed, (p.z - wz) / pushed].map(r100) });
        b.flight = null;
        return;
      }
      f.v.x *= 0.2; f.v.z *= 0.2;
    }
    const g = groundHeight(b.x, b.z, b.feet + 0.3, world.colliders);
    if (b.feet <= g && f.v.y < 0) { b.feet = g; b.flight = null; }
  }
}

function updateBots(dt, now) {
  if (!myBots.size) return;
  if (!game.sandbox) { myBots.clear(); return; }
  const rows = [];
  for (const [id, b] of myBots) {
    const r = remotes.get(id);
    if (!r) continue;
    if (r.role === 'spectator') { b.dead = true; continue; } // dead: back up in a moment
    if (b.dead) botSpawn(b);
    if (r.heldBy) { // carried by a monster: dangle from its hand, flailing
      if (!holderHand(r.heldBy, r.holdHand || 'r', _bh)) continue;
      b.x = _bh.x; b.z = _bh.z; b.feet = Math.max(0, _bh.y + 0.15 - BOT_EYE);
      b.flight = null; b.carried = true; b.speed = 0;
      b.phase += dt * 14;
    } else if (b.flight) {
      b.carried = false;
      stepBotFlight(id, b, dt, now);
      b.phase += dt * 10;
    } else {
      b.carried = false;
      stepBotAI(b, r, dt, now);
      b.phase += dt * (2 + b.speed * 3);
    }
    // hands: swing when running, flail when carried / flying
    const s = Math.sin(b.phase), fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw);
    const wild = b.carried || b.flight, hy = b.feet + (wild ? 1.45 + s * 0.25 : 0.85);
    const sw = wild ? 0.1 : 0.18 * Math.min(1, b.speed / 3);
    rows.push([id, b.x, b.feet + BOT_EYE, b.z, b.yaw, b.feet,
      b.x - rx * 0.36 + fx * sw * s, hy, b.z - rz * 0.36 + fz * sw * s,
      b.x + rx * 0.36 - fx * sw * s, wild ? b.feet + 1.45 - s * 0.25 : hy, b.z + rz * 0.36 - fz * sw * s]);
  }
  if (rows.length && now - botsSentAt > 66) {
    botsSentAt = now;
    net.send({ t: 'bots', b: rows.map((row) => row.map(r100)) });
  }
}

// ------------------------------------------------------------ VR: move with your arms
// No stick walking in VR. A hand that touches the ground, a wall or the top of
// something sticks there; moving it moves your body the other way (push down to
// rise, sweep back to go forward). Let go with speed and you fling yourself.
const ARM = { R: 0.06, RELEASE: 0.035, MAX_STEP: 0.25, MAX_V: 6.5, MAX_UP: 6.5, BOOST: 1.25 };
const arms = { h: [0, 1].map(() => ({ on: false, anchor: new THREE.Vector3(), n: new THREE.Vector3() })), vel: new THREE.Vector3(), air: new THREE.Vector3(), touching: false, t: 0 };
const PALM_IN = [Math.PI / 2, -Math.PI / 2].map((a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a));
const _ap = new THREE.Vector3(), _push = new THREE.Vector3(), _shift = new THREE.Vector3(), _xz = { x: 0, z: 0 };

// How far to push a hand at hp out of the ground or anything solid (into out); false = not touching.
function handPush(hp, out) {
  let top = hp.y < ARM.R ? 0 : -Infinity; // the ground
  for (const c of world.colliders) {
    if (c.off || c.top == null || c.top <= top) continue;
    if (hp.y < c.top + ARM.R && hp.y > c.top - 0.15 && footDist(c, hp.x, hp.z) <= 0.02) top = c.top;
  }
  _xz.x = hp.x; _xz.z = hp.z;
  resolveCollision(_xz, ARM.R, world.colliders.filter((c) => c.top == null || hp.y < c.top - 0.15), -1e9, 99);
  const dx = _xz.x - hp.x, dz = _xz.z - hp.z, side = Math.hypot(dx, dz);
  const up = top > -Infinity ? top + ARM.R - hp.y : Infinity;
  if (side > 1e-5 && side < up) { out.set(dx, 0, dz); return true; }
  if (up < Infinity) { out.set(0, up, 0); return true; }
  return false;
}

// Returns true while a hand is holding you up (no gravity then).
function updateArms(dt, still) {
  const now = performance.now();
  if (still || now - arms.t > 250) { for (const s of arms.h) s.on = false; arms.air.set(0, 0, 0); arms.vel.set(0, 0, 0); arms.touching = false; }
  arms.t = now;
  if (still) return false;
  _shift.set(0, 0, 0);
  let n = 0;
  for (let i = 0; i < 2; i++) {
    const h = i ? hands.right : hands.left, st = arms.h[i];
    if (!h || !hasArm(i ? 'r' : 'l') || (holding.id && holding.hand === (i ? 'r' : 'l'))) { st.on = false; continue; } // that hand is carrying someone
    h.grip.getWorldPosition(_ap);
    if (st.on) {
      _push.subVectors(_ap, st.anchor);
      if (_push.dot(st.n) > ARM.RELEASE) st.on = false; // pulled away from the surface
      else { _shift.sub(_push); n++; continue; }
    }
    if (handPush(_ap, _push)) {
      st.on = true;
      st.anchor.copy(_ap).add(_push);
      st.n.copy(_push).normalize();
      _shift.add(_push);
      n++;
      if (!arms.touching) haptic(0.15, 15);
    }
  }
  if (n) {
    _shift.divideScalar(n);
    if (_shift.length() > ARM.MAX_STEP) _shift.setLength(ARM.MAX_STEP); // a tracking glitch, not a push
    rig.position.add(_shift);
    rig.updateMatrixWorld(true);
    arms.vel.lerp(_push.copy(_shift).divideScalar(Math.max(dt, 1 / 120)), 1 - Math.exp(-dt * 25));
    arms.air.set(0, 0, 0);
    body.vy = 0;
  } else {
    if (arms.touching) { // just let go: fling
      const mult = ARM.BOOST * (me.admin ? adminSpeed : 1) * (me.role === 'monster' ? 1.1 : 1) * (hasGear('speed') ? 1.2 : 1) * escape.speedMult();
      _push.copy(arms.vel).multiplyScalar(mult);
      const hs = Math.hypot(_push.x, _push.z), cap = ARM.MAX_V * mult;
      if (hs > cap) { _push.x *= cap / hs; _push.z *= cap / hs; }
      arms.air.set(_push.x, 0, _push.z);
      body.vy = THREE.MathUtils.clamp(_push.y, -2, ARM.MAX_UP * Math.sqrt(mult));
      if (body.vy > 0.5) body.grounded = false;
    }
    rig.position.x += arms.air.x * dt;
    rig.position.z += arms.air.z * dt;
    arms.air.multiplyScalar(Math.exp(-dt * (body.grounded ? 7 : 0.25))); // ground friction / a little air drag
    arms.vel.set(0, 0, 0);
  }
  arms.touching = n > 0;
  return arms.touching;
}

function updateBody(dt, presenting, caged, still) {
  let armHold = false;
  if (presenting && !body.hand) { armHold = updateArms(dt, still); if (armHold) body.climb = null; }
  let feet = rig.position.y;
  // --- VR: hanging on with one hand moves you so that hand stays put
  if (presenting && body.hand) {
    const held = (body.hand === 'l' ? inp.gripLHeld : inp.gripRHeld) && !still;
    const g = handGrip(body.hand);
    if (!held || !g) {
      body.hand = null; body.climb = null;
      body.vy = THREE.MathUtils.clamp(body.velY, 0, 4); // a little fling when you let go
    } else {
      g.getWorldPosition(_hp);
      rig.position.add(body.anchor.clone().sub(_hp));
      feet = rig.position.y = Math.max(0, rig.position.y);
    }
  } else if (!presenting && !body.mantle) {
    // --- desktop: hold Space against something climbable
    rig.updateMatrixWorld(true);
    camera.getWorldPosition(head);
    let touch = null;
    if (inp.jump && !still && (me.limbs & 3)) {
      for (const c of world.colliders) {
        if (c.climb && feet < c.top && footDist(c, head.x, head.z) < HEAD_RADIUS + 0.15) { touch = c; break; }
      }
    }
    if (touch) {
      body.climb = touch;
      body.vy = 0;
      feet += CLIMB_SPEED * dt;
      if (feet >= touch.top) { // over the top: step onto it
        feet = touch.top;
        body.mantle = { ...mantleTarget(touch, head.x, head.z), y: touch.top };
        body.climb = null;
      }
    } else body.climb = null;
  }
  // --- jump
  if (inp.jumpEdge && !still && body.grounded && !body.climb && !body.mantle && legsLeft() > 0) { body.vy = hasGear('jump') ? JUMP_V_BOOTS : JUMP_V; body.grounded = false; sfx.step(); }

  rig.position.y = feet;
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(head);
  const p = { x: head.x, z: head.z };
  if (body.mantle) {
    // walk forward onto the top, ignoring what we just climbed
    const m = body.mantle, dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz);
    const step = Math.min(d, MANTLE_SPEED * dt);
    if (d > 1e-4) { p.x += (dx / d) * step; p.z += (dz / d) * step; }
    feet = m.y;
    body.vy = 0;
    if (d - step < 0.02) body.mantle = null;
  } else {
    if (!body.climb && !armHold) { feet += body.vy * dt - 0.5 * GRAVITY * dt * dt; body.vy -= GRAVITY * dt; } // exact for any frame rate
    // collisions (applied to the head, so real-world walking is blocked too)
    resolveCollision(p, HEAD_RADIUS, world.colliders, feet, head.y - rig.position.y); // crouch to fit through crawl tunnels
    if (caged) resolveCollision(p, HEAD_RADIUS, world.cageColliders, feet);
  }
  const ground = groundHeight(p.x, p.z, feet, world.colliders);
  if (feet <= ground) {
    if (!body.grounded && body.vy < -7) { sfx.step(); haptic(0.4, 60); }
    feet = ground; body.vy = Math.max(0, body.vy); body.grounded = true;
    if (body.vy === 0 && !presenting) body.climb = null;
  } else body.grounded = !!body.climb;
  // bump your head on ceilings indoors
  const headH = head.y - rig.position.y;
  const ceil = ceilingAt(p.x, p.z, world.ceilings);
  if (feet + headH > ceil) { feet = Math.max(ground, ceil - headH); body.vy = Math.min(body.vy, 0); }

  body.velY = dt > 0 ? (feet - body.prevY) / dt : 0;
  body.prevY = feet;
  rig.position.x += p.x - head.x;
  rig.position.z += p.z - head.z;
  rig.position.y = feet;
  rig.updateMatrixWorld(true);
  updateHead();
}

function nearCrawl() {
  for (const c of world.colliders) if (c.crawl && footDist(c, head.x, head.z) < 0.6) return true;
  return false;
}

function useRadar() {
  if (me.role !== 'monster') return;
  if (!wallet.gear.has('radar')) { flashMsg('No radar - buy one in the shop before the round'); return; }
  if (game.phase !== 'hunt') { flashMsg('The radar works once the hunt starts'); return; }
  if (!wallet.uses.radar || radar.active) { flashMsg('Radar already used this round'); return; }
  if (performance.now() < game.radarAt) { flashMsg(`Radar is still charging (${secs(game.radarAt - performance.now())}s)`); return; }
  wallet.uses.radar = 0;
  net.send({ t: 'radar' });
}

// ------------------------------------------------------------ shop + one-use items
const roleItems = () => shopItems.filter((i) => i.roles.includes(me.role));
function shopClick(which) {
  if (!shop.open || !me.id) return;
  if (which === 'ready') { net.send({ t: 'ready', v: !wallet.ready }); sfx.click(); return; }
  const it = roleItems()[which];
  if (!it) return;
  net.send({ t: wallet.gear.has(it.id) ? 'sell' : 'buy', item: it.id });
}
const usable = () => ACTIVE.filter((id) => wallet.uses[id]);
const firstItem = () => usable()[0] || null;
function cycleItem() {
  const list = usable();
  if (!list.length) { flashMsg('No items to use - buy some in the shop'); return; }
  selected = list[(list.indexOf(selected) + 1) % list.length];
  sfx.pick(); haptic(0.2, 30);
  flashMsg(`Right trigger: ${SHORT[selected]}`, 1500);
}

// Freeze gun: whoever is closest to your aim line (VR: right controller, desktop: crosshair).
function freezeTarget() {
  aimRay();
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  let best = null, bestD = 0.75;
  const cands = [...remotes.values()];
  if (escape.active && me.role === 'hider') for (const t of escape.targets()) cands.push({ ...t, role: 'monster' });
  for (const r of cands) {
    if (!r.has || (r.id > 0 && hiddenFromMe(r))) continue;
    const opp = (me.role === 'monster' && r.role === 'hider') || (me.role === 'hider' && r.role === 'monster');
    if (!opp) continue;
    for (const y of [r.head.y - 0.1, (r.head.y + r.g) / 2, r.g + 0.3]) {
      _a.set(r.head.x - o.x, y - o.y, r.head.z - o.z);
      const along = _a.dot(d);
      if (along < 0.3 || along > 21) continue;
      const off = _a.addScaledVector(d, -along).length() - 0.12 * along / 10; // a little more forgiving far away
      if (off < bestD) { bestD = off; best = { r, y }; }
    }
  }
  return best;
}

function useItem(id) {
  if (!me.id) return;
  if (id === 'radar') { useRadar(); return; }
  if (!wallet.gear.has(id)) { flashMsg(`No ${SHORT[id].toLowerCase()} - buy one in the shop`); return; }
  if (!wallet.uses[id]) { flashMsg(`${SHORT[id]} already used this round`); return; }
  if (game.phase !== 'hunt') { flashMsg(`The ${SHORT[id].toLowerCase()} works once the hunt starts`); return; }
  if (performance.now() < myFrozenUntil) return;
  if (id === 'cloak') net.send({ t: 'use', item: 'cloak' });
  else if (id === 'freeze') {
    const t = freezeTarget();
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    const to = t ? [t.r.head.x, t.y, t.r.head.z] : [o.x + d.x * 20, o.y + d.y * 20, o.z + d.z * 20];
    net.send({ t: 'use', item: 'freeze', id: t ? t.r.id : 0, to: to.map((v) => Math.round(v * 100) / 100) });
  } else if (id === 'grenade') {
    aimRay();
    const d = raycaster.ray.direction;
    const h = Math.hypot(d.x, d.z) || 1;
    const dist = THREE.MathUtils.clamp(9 + d.y * 6, 4, 11); // aim higher to throw further
    net.send({ t: 'use', item: 'grenade', x: head.x + (d.x / h) * dist, z: head.z + (d.z / h) * dist });
  }
  wallet.uses[id] = 0; // the server confirms with a wallet update
  if (selected === id) selected = null;
}

function updateRemotes(dt) {
  const k = 1 - Math.exp(-dt * 12);
  const now = performance.now();
  for (const r of remotes.values()) {
    const st = isStealthed(r) || isCloaked(r);
    // the monster can't see stealthed/cloaked hiders at all; everyone else sees a shimmer
    r.avatar.root.visible = r.has && r.role !== 'spectator' && !hiddenFromMe(r);
    r.avatar.setFade(st ? 0.25 + 0.1 * Math.sin(now * 0.02) : 1);
    fx.setIce(r.id, r.has && now < r.frozenUntil && r.role !== 'spectator', r.head.x, r.g, r.head.z);
    if (!r.has) continue;
    r.g += (r.tG - r.g) * k;
    r.head.lerp(r.tHead, k);
    r.l.lerp(r.tL, k);
    r.r.lerp(r.tR, k);
    r.yaw = lerpAngle(r.yaw, r.tYaw, k);
    if (r.heldBy && holderHand(r.heldBy, r.holdHand, _hold2)) {
      // dangling from the monster's hand, facing it, arms and legs flailing
      r.head.set(_hold2.x, _hold2.y + CARRY_UP, _hold2.z);
      const hy = r.heldBy === me.id ? headYaw : (remotes.get(r.heldBy) || r).yaw;
      r.yaw = hy + Math.PI;
      r.g = r.head.y - 1.35;
      const cx = Math.cos(r.yaw), sz = -Math.sin(r.yaw), t = now * 0.016;
      r.l.set(r.head.x - cx * 0.38, r.head.y - 0.3 + Math.sin(t) * 0.18, r.head.z - sz * 0.38);
      r.r.set(r.head.x + cx * 0.38, r.head.y - 0.3 + Math.sin(t + 2) * 0.18, r.head.z + sz * 0.38);
    }
    r.avatar.setPose(r.head, r.yaw, r.l, r.r, r.g);
    // their weapon hand turns the way their real hand does (the hammer swings, the saw points)
    if (r.tRq && r.role === 'monster' && r.avatar.gear && now - r.rqAt < 1000) {
      if (!r.rq) r.rq = r.tRq.clone();
      r.rq.slerp(r.tRq, k);
      r.avatar.hands[1].quaternion.copy(r.rq);
    }
    r.avatar.sawOn = r.role === 'monster' && !!(r.avatar.gear & 2) && r.sawOn;
    sfx.sawLoop('r' + r.id, r.avatar.sawOn, r.r);
  }
}

function aimRay() {
  if (renderer.xr.isPresenting) {
    const h = hands.right || hands.left;
    if (!h) return null;
    h.ray.updateMatrixWorld(true);
    raycaster.ray.origin.setFromMatrixPosition(h.ray.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).transformDirection(h.ray.matrixWorld);
    return h.ray;
  }
  raycaster.setFromCamera(touch.aim || screenCentre, camera); // touch: aim where the finger is
  return camera;
}

// ------------------------------------------------------------ props: grab / drop
const canUseProps = () => (me.role === 'hider' || me.role === 'lobby') && !!(me.limbs & 3);
const snapYaw = (y) => Math.round(y / (Math.PI / 2)) * (Math.PI / 2);
function grabTarget() {
  if (!me.id || !canUseProps() || items.heldBy(me.id)) return null;
  if (renderer.xr.isPresenting) return items.findGrabbable([lPos, rPos, head], false);
  return items.findGrabbable([head], true);
}
function grabOrDrop(hand) {
  if (!joined || !me.id) return;
  const held = items.heldBy(me.id);
  if (held) {
    let x, z;
    if (held.info.wear) { x = head.x; z = head.z; }
    else if (renderer.xr.isPresenting) { const hp = held.hand === 'l' ? lPos : rPos; x = hp.x; z = hp.z; }
    else { x = head.x + fwd.x * 0.9; z = head.z + fwd.z * 0.9; }
    const yaw = held.info.snap ? snapYaw(headYaw) : headYaw;
    net.send({ t: 'drop', x, z, yaw });
    return;
  }
  if (!canUseProps()) { flashMsg(me.role === 'monster' ? 'Monsters cannot use props!' : 'Wait for the next round'); return; }
  const it = grabTarget();
  if (it) net.send({ t: 'grab', id: it.id, hand });
}

const lastTag = new Map();

// ------------------------------------------------------------ monster weapons (right hand)
// Hammer: swing it - whatever its head hits at speed is flattened (desktop: click swings it).
// Chainsaw: hold the trigger to run it; the running bar cuts up monkeys and bodies.
const HAMMER_SPEED = 2.2; // m/s the hammer head has to be moving to count as a swing
const weapon = { sawOn: false, speed: 0, prev: new THREE.Vector3(), ok: false, swingAt: -1e9 };
const _wt = new THREE.Vector3();
function weaponTips() {
  const h = myAvatar.hands[1];
  if (!h.visible) return [];
  h.updateWorldMatrix(true, false);
  return (me.eq & 1 ? HAMMER_TIP : SAW_TIPS).map((v) => h.localToWorld(v.clone()));
}
function updateWeapon(dt, presenting) {
  const monster = me.role === 'monster' && joined;
  const busy = menu.open || paint.active || shop.open || scoreboard.mesh.visible;
  weapon.sawOn = monster && !!(me.eq & 2) && inp.trigger && !busy && hasArm('r');
  myAvatar.sawOn = weapon.sawOn;
  sfx.sawLoop('me', weapon.sawOn);
  if (weapon.sawOn) haptic(0.12, 30, 'right');
  // desktop / phone: a click swings the hammer down; the saw points ahead
  if (!presenting && monster && me.eq & 3) {
    if (me.eq & 1 && inp.triggerEdge && !busy) weapon.swingAt = performance.now();
    const k = (performance.now() - weapon.swingAt) / 260;
    const ang = !(me.eq & 1) ? -0.15 : k >= 1 ? 0.35 : k < 0.6 ? 1.3 - 2.3 * (k / 0.6) : -1 + 1.35 * ((k - 0.6) / 0.4);
    myAvatar.hands[1].rotation.set(ang, headYaw, 0, 'YXZ');
  }
  // VR: how fast the hammer head is moving
  if (presenting && monster && me.eq & 1) {
    const tip = weaponTips()[0];
    if (tip && weapon.ok && dt > 0) weapon.speed += (tip.distanceTo(weapon.prev) / dt - weapon.speed) * Math.min(1, dt * 25);
    if (tip) { weapon.prev.copy(tip); weapon.ok = true; }
  } else { weapon.ok = false; weapon.speed = 0; }
}

// ------------------------------------------------------------ school + Simon Says
let quiz = null;        // { id, q, choices, until, my, result }
let quizProg = { n: 0, of: 0 };
const wrongUntil = new Map(); // school: students who got the quiz wrong -> until when the teacher can get them
let simonCmd = null;    // a command I'm playing: { id, cmd, says, until, did, sent, start, spun, lastYaw }
let simonActive = null; // Simon's view of the live command: { cmd, says, until }
const isLeader = () => !!game.mode && me.role === 'monster' && game.phase === 'hunt';
function toggleLeaderPanel() {
  if (leaderPanel.open) { leaderPanel.hide(); sfx.click(); return; }
  if (menu.open) menu.hide();
  updateHead();
  leaderPanel.show(head, fwd, touch.enabled ? 0.85 : 1.15);
  sfx.pick();
}
function answerQuiz(i) {
  if (!quiz || quiz.my != null || quiz.result || !(i >= 0 && i < quiz.choices.length)) return;
  quiz.my = i;
  net.send({ t: 'school', act: 'answer', id: quiz.id, choice: i });
  sfx.click();
}
function leaderAct(a) {
  sfx.click();
  if (a.school) net.send({ t: 'school', act: a.school, kind: a.kind, id: a.id });
  else if (a.simon) net.send({ t: 'simon', act: 'cmd', cmd: a.simon, says: a.says });
}
net.on('quiz', (m) => {
  quiz = { id: m.id, q: m.q, choices: m.choices, until: performance.now() + m.ms, my: null, result: null };
  quizProg = { n: 0, of: game.hiders };
  if (world.setBoard) world.setBoard([m.q, m.choices.map((c, i) => `${i + 1}) ${c}`).join('     ')]);
  sfx.bonus();
  if (me.role === 'hider') { updateHead(); quizPanel.show(head, fwd, touch.enabled ? 0.8 : 1.0); haptic(0.4, 80); }
  else flashMsg(`Quiz sent: ${m.q}`, 2500);
});
net.on('quizprog', (m) => { if (quiz && m.id === quiz.id) quizProg = { n: m.n, of: m.of }; });
net.on('quizres', (m) => {
  if (!quiz || quiz.id !== m.id) for (const id of m.wrong || []) wrongUntil.set(id, performance.now() + (m.ms || 20000));
  if (world.setBoard) world.setBoard(['Answer:', quiz ? quiz.choices[m.answer] : '', m.right.length ? `${m.right.length} got it right!` : 'Nobody got it right...']);
  if (!quiz || quiz.id !== m.id) return;
  const right = m.right.includes(me.id);
  for (const id of m.wrong || []) wrongUntil.set(id, performance.now() + (m.ms || 20000));
  if (!right && me.role === 'hider') flashMsg('WRONG! RUN - the teacher can get you!', 4000);
  quiz.result = { answer: m.answer, right };
  if (me.role === 'hider') { right ? sfx.bonus() : sfx.deny(); haptic(right ? 0.4 : 0.8, 120); }
  const id = m.id;
  setTimeout(() => { if (quiz && quiz.id === id) { quiz = null; quizPanel.hide(); } }, 3500);
});
net.on('simon', (m) => {
  const now = performance.now();
  if (m.act === 'cmd') {
    const label = SIMON_CMDS.find((c) => c[0] === m.cmd)[1];
    const text = `${m.says ? 'SIMON SAYS: ' : ''}${label}!`;
    if (world.setBoard) world.setBoard([text]);
    simonActive = { cmd: m.cmd, says: m.says, until: now + m.ms };
    flashMsg(text, m.ms);
    sfx.beep();
    if (me.role === 'hider') {
      simonCmd = { id: m.id, cmd: m.cmd, says: m.says, until: now + m.ms, did: false, sent: false, start: head.clone(), spun: 0, lastYaw: headYaw };
      haptic(0.5, 100);
    }
  } else if (m.act === 'res') {
    simonActive = null;
    if (m.out.includes(me.id)) { sfx.caught(); haptic(1, 400); flashMsg("You're OUT!", 4000); }
    else if (me.role === 'hider') { sfx.bonus(); flashMsg('Safe!', 1500); }
    if (world.setBoard) world.setBoard(['SIMON SAYS', m.out.length ? `${m.out.length} out!` : 'Nobody is out!']);
  }
});
// Did I do what Simon said? Checked every frame while the command is on; sent once at the end.
function updateSimonCheck(presenting) {
  const s = simonCmd;
  if (!s || s.sent) return;
  const now = performance.now();
  if (now < s.until) {
    let doing = false;
    if (s.cmd === 'jump') doing = !body.grounded;
    else if (s.cmd === 'crouch') doing = presenting ? camera.position.y < (vrCal.eye || 1.5) * 0.75 : camera.position.y < 1.2;
    else if (s.cmd === 'hands') doing = lPos.y > head.y + (presenting ? 0.05 : -0.1) && rPos.y > head.y + (presenting ? 0.05 : -0.1);
    else if (s.cmd === 'spin') {
      s.spun += Math.abs(Math.atan2(Math.sin(headYaw - s.lastYaw), Math.cos(headYaw - s.lastYaw)));
      s.lastYaw = headYaw;
      doing = s.spun > 4.4; // about three quarters of a turn
    } else if (s.cmd === 'freeze') { if (Math.hypot(head.x - s.start.x, head.z - s.start.z) > 0.3) s.moved = true; }
    if (doing && !s.did) { s.did = true; haptic(0.3, 40); sfx.pick(); }
    return;
  }
  if (s.cmd === 'freeze') s.did = !s.moved; // "doing" a freeze = not moving
  s.sent = true;
  net.send({ t: 'simon', act: 'did', id: s.id, did: s.did });
}
function updateModePanels(now) {
  const panel = quizPanel.open ? quizPanel : leaderPanel.open ? leaderPanel : null;
  if (!panel) return false;
  if (leaderPanel.open && !isLeader()) { leaderPanel.hide(); return false; }
  const src = aimRay();
  const presenting = renderer.xr.isPresenting;
  panel.hover = src ? panel.pick(raycaster) : null;
  if (presenting && src && src !== camera) {
    if (laser.parent !== src) src.add(laser);
    const hit = raycaster.intersectObject(panel.mesh, false)[0];
    laser.scale.z = hit ? hit.distance : 3;
    laser.material.color.set(0x40c4ff);
    laser.visible = true;
  } else laser.visible = false;
  if (inp.triggerEdge && panel.hover) {
    if (panel === quizPanel) answerQuiz(panel.hover.answer);
    else leaderAct(panel.hover);
  }
  if (quizPanel.open && quiz) quizPanel.draw(studentSpec({ q: quiz.q, choices: quiz.choices, my: quiz.my, result: quiz.result, left: Math.max(0, quiz.until - now) }));
  else if (quizPanel.open) quizPanel.hide();
  if (leaderPanel.open) {
    const students = [...remotes.values()].filter((r) => r.role === 'hider').map((r) => [r.id, r.name, r.score || 0, Math.max(0, (wrongUntil.get(r.id) || 0) - now)]);
    if (game.mode === 'school') leaderPanel.draw(teacherSpec({ quiz: quiz && !quiz.result ? { q: quiz.q, n: quizProg.n, of: quizProg.of || students.length, left: Math.max(0, quiz.until - now) } : null, students, vr: presenting }));
    else leaderPanel.draw(simonSpec({ active: simonActive && now < simonActive.until + 700 ? { cmd: simonActive.cmd, says: simonActive.says, left: Math.max(0, simonActive.until - now) } : null, left: game.hiders }));
  }
  return true;
}

// ------------------------------------------------------------ bodies: the monster picks them up and cuts them up
let bodyHold = null; // { b, hand }
const bodyCutAt = new Map();
const _bodyPt = new THREE.Vector3();
function bodyHoldPoint(hand, presenting, out) {
  if (presenting) return out.copy(hand === 'l' ? lPos : rPos);
  return camera.localToWorld(out.set(-0.45, -0.15, -1.1)); // desktop: held out in front, off to the left
}
function bodyTarget(hand, presenting) {
  let best = null, bd = Infinity;
  const hp = hand === 'l' ? lPos : rPos;
  for (const b of gore.bodies.values()) {
    if (b.heldBy) continue;
    for (const [, p] of gore.parts(b)) {
      let d;
      if (presenting) d = hp.distanceTo(p);
      else {
        const dx = p.x - head.x, dz = p.z - head.z, dist = Math.hypot(dx, dz), f = Math.hypot(fwd.x, fwd.z) || 1;
        d = dist < 2.2 && (dx * fwd.x + dz * fwd.z) / (dist * f || 1) > 0.5 ? dist / 4 : Infinity;
      }
      if (d < bd) { bd = d; best = b; }
    }
  }
  return bd < 0.55 ? best : null;
}
function grabBody(b, hand) {
  bodyHold = { b, hand };
  b.heldBy = me.id; b.hand = hand;
  net.send({ t: 'body', act: 'hold', id: b.id, hand });
  sfx.grab(); haptic(0.5, 60);
  flashMsg(renderer.xr.isPresenting ? 'Got a body - let go of grip to drop it' : 'Got a body - G drops it', 2000);
}
function dropBody() {
  if (!bodyHold) return;
  const b = bodyHold.b;
  bodyHold = null;
  b.heldBy = 0;
  if (!b.root.parent) return;
  const p = bodyHoldPoint(b.hand, renderer.xr.isPresenting, _bodyPt);
  const y = groundHeight(p.x, p.z, p.y, world.colliders);
  gore.lay(b, p.x, y, p.z, headYaw);
  net.send({ t: 'body', act: 'drop', id: b.id, at: [p.x, y, p.z].map((c) => Math.round(c * 100) / 100), yaw: Math.round(headYaw * 100) / 100 });
  sfx.drop();
}
function cutBody(b, part) {
  const at = gore.cut(b, part, (obj, dir) => fx.fling(obj, dir));
  sfx.rip(at.x, at.y, at.z);
  if (!b.heldBy) gore.pool(b.root.position.x, b.root.position.y, b.root.position.z, 0.8);
  if (bodyHold && !gore.bodies.has(b.id)) bodyHold = null; // cut to nothing
}
function updateBodies(presenting) {
  if (bodyHold) {
    const b = bodyHold.b;
    const gripHeld = bodyHold.hand === 'l' ? inp.gripLHeld : inp.gripRHeld;
    if (me.role !== 'monster' || !b.root.parent) { dropBody(); bodyHold = null; }
    else if (presenting && !gripHeld) dropBody();
    else gore.hang(b, bodyHoldPoint(bodyHold.hand, presenting, _bodyPt), headYaw + Math.PI);
  }
  for (const b of gore.bodies.values()) { // carried by someone else: it hangs from their hand
    if (!b.heldBy || b.heldBy === me.id) continue;
    const r = remotes.get(b.heldBy);
    if (!r || r.role !== 'monster') { b.heldBy = 0; gore.lay(b, b.root.position.x, groundHeight(b.root.position.x, b.root.position.z, b.root.position.y + 1, world.colliders), b.root.position.z, 0); continue; }
    gore.hang(b, b.hand === 'l' ? r.l : r.r, r.yaw + Math.PI);
  }
  // the running chainsaw cuts bodies (held or lying there)
  if (!weapon.sawOn) return;
  const now = performance.now();
  const tips = presenting ? weaponTips() : [_bodyPt.copy(head).addScaledVector(fwd, 1.1)];
  const reach = presenting ? 0.3 : 0.75;
  for (const b of [...gore.bodies.values()]) {
    if (now - (bodyCutAt.get(b.id) || 0) < 280) continue;
    let best = null, bd = reach;
    for (const [part, p] of gore.parts(b)) for (const t of tips) { const d = t.distanceTo(p); if (d < bd) { bd = d; best = part; } }
    if (!best) continue;
    bodyCutAt.set(b.id, now);
    cutBody(b, best);
    net.send({ t: 'body', act: 'cut', id: b.id, part: best });
    haptic(0.8, 80, 'right');
  }
}
net.on('body', (m) => {
  const b = gore.bodies.get(m.id);
  if (!b) return;
  if (m.act === 'hold') { if (bodyHold && bodyHold.b === b) bodyHold = null; b.heldBy = m.from; b.hand = m.hand === 'l' ? 'l' : 'r'; }
  else if (m.act === 'drop') { b.heldBy = 0; gore.lay(b, m.at[0], m.at[1], m.at[2], m.yaw || 0); }
  else if (m.act === 'cut') cutBody(b, m.part);
});
// Which part of a hider a grab at (x, y, z) lands on: head (top), arms (middle), legs (bottom); left/right from their facing.
function partAt(r, x, y, z) {
  const rel = (y - r.g) / Math.max(0.5, r.head.y + 0.15 - r.g);
  if (rel > 0.78) return 'head';
  const side = (x - r.head.x) * Math.cos(r.yaw) - (z - r.head.z) * Math.sin(r.yaw) < 0 ? 'L' : 'R';
  return (rel < 0.42 && !r.avatar.legless ? 'leg' : 'arm') + side; // VR players have no legs
}
// The admin menu is the ADMIN tab of the lobby menu (hold B in VR, O on desktop, ADMIN on phones).
function toggleAdmin() {
  if (!me.admin) {
    if (isAdminName($('name').value)) { flashMsg('Not logged in as admin - check the admin password on the start screen', 4000); sfx.deny(); }
    return;
  }
  if (menu.open && menu.tab === 'admin') { menu.hide(); sfx.click(); return; }
  if (paint.active) paint.close(); // Y or B on its own toggles the paint booth
  if (menu.open) menu.hide();
  toggleMenu('admin');
}
function adminAct(a) {
  sfx.click();
  if (a.act === 'speed') { adminSpeed = a.speed; flashMsg(`Speed ${a.speed}x`, 1500); return; }
  if (a.act === 'page') { menu.adminPage = a.page; return; }
  net.send({ t: 'admin', act: a.act, id: a.id, ban: a.ban });
  if (a.act === 'killall') flashMsg('Killed everyone else', 2000);
  if (a.act === 'pushall') flashMsg('Pushed everyone away', 2000);
}
function updateInteraction(now) {
  if (menu.open && menu.tab === 'admin' && !me.admin) menu.hide();
  if (!menu.open && updateModePanels(now)) return; // school / Simon Says panels
  if (autoMenu && menuAllowed() && world.id === LOBBY && !menu.open) { autoMenu = false; toggleMenu('map'); }
  if (menu.open) {
    const src = aimRay();
    const presenting = renderer.xr.isPresenting;
    menu.hover = src ? menu.pick(raycaster) : null;
    if (presenting && src && src !== camera) {
      if (laser.parent !== src) src.add(laser);
      const hit = raycaster.intersectObject(menu.mesh, false)[0];
      laser.scale.z = hit ? hit.distance : 3;
      laser.material.color.set(0xffe14d);
      laser.visible = true;
    } else laser.visible = false;
    if (inp.triggerEdge && menu.hover) menuClick(menu.hover);
    if (menu.open && menu.tab === 'admin' && now - adminListAt > 2000) { adminListAt = now; net.send({ t: 'admin', act: 'list' }); }
    if (menu.open) {
      menu.draw({
        maps: VOTABLE.map((id) => ({ id, ...MAPS[id] })), votes: game.votes, myVote, inHub: world.id === LOBBY, currentMap: world.id,
        left: game.endsAt - now, phase: game.phase, items: shopItems, coins: wallet.coins, gear: wallet.gear, look, fur,
        vr: presenting, note: now < flash.until ? flash.text : '', players: game.total, min: game.min,
        sandbox: game.sandbox && game.phase === 'hunt', solo: game.solo, role: me.role, monsterItems, owned: wallet.owned || [], equip: wallet.equip || [],
        admin: me.admin, adminData, adminSpeed, lockedTabs: !menuAllowed(),
      });
    }
    return;
  }
  if (shop.open) {
    const src = aimRay();
    const presenting = renderer.xr.isPresenting;
    shop.hover = src ? shop.pick(raycaster) : -1;
    if (presenting && src && src !== camera) {
      if (laser.parent !== src) src.add(laser);
      const hit = raycaster.intersectObject(shop.mesh, false)[0];
      laser.scale.z = hit ? hit.distance : 3;
      laser.material.color.set(0x9ff5a8);
      laser.visible = true;
    } else laser.visible = false;
    if (inp.triggerEdge && shop.hover !== -1) shopClick(shop.hover);
    shop.draw({
      items: roleItems(), coins: wallet.coins, gear: wallet.gear, ready: wallet.ready, left: game.endsAt - now,
      role: me.role, vr: presenting, readyCount: game.ready, total: game.hiders + 1,
      note: now < flash.until ? flash.text : '',
    });
    return;
  }
  if (paint.active) {
    const src = aimRay();
    if (src) {
      const dist = paint.interact(raycaster, inp.trigger, inp.triggerEdge, world.sampleables);
      if (renderer.xr.isPresenting && src !== camera) {
        if (laser.parent !== src) src.add(laser);
        laser.scale.z = dist;
        laser.material.color.set(paint.color);
        laser.visible = paint.active;
      }
    }
    return;
  }
  laser.visible = false;

  if (me.role !== 'monster' || game.phase !== 'hunt' || now < myFrozenUntil) return;
  const presenting = renderer.xr.isPresenting;
  if (!presenting && inp.triggerEdge) sfx.swipe();

  // Targets: hiders (bigger reach if they're inside a disguise) and placed decoys.
  const targets = [];
  for (const r of remotes.values()) {
    if (r.role !== 'hider' || !r.has || isStealthed(r) || r.heldBy) continue;
    if (game.mode === 'simon' || (game.mode === 'school' && !(now < (wrongUntil.get(r.id) || 0)))) continue; // school: only the ones who got it wrong
    const worn = items.heldBy(r.id);
    targets.push({ key: 'p' + r.id, x: r.head.x, z: r.head.z, y: r.head.y, bottom: r.g, top: Math.max(r.head.y, worn && worn.info.wear ? r.g + 1.8 : 0),
      reach: worn && worn.info.wear ? worn.info.radius + 0.3 : 0.5, msg: { t: 'tag', id: r.id }, r });
  }
  for (const it of items.map.values()) {
    if (it.type === 'decoy' && it.placedBy && !it.holder) {
      targets.push({ key: 'd' + it.id, x: it.x, z: it.z, y: 1.3, bottom: 0, top: 1.6, reach: 0.5, msg: { t: 'decoy', id: it.id } });
    }
  }
  // monster shop gear in the right hand: 1 = hammer (swing it into them), 2 = chainsaw (running: the bar cuts them up)
  const hammer = !!(me.eq & 1), saw = !!(me.eq & 2) && weapon.sawOn;
  const tips = presenting && me.eq & 3 ? weaponTips() : [];
  const swinging = hammer && weapon.speed > HAMMER_SPEED;
  for (const t of targets) {
    if (now - (lastTag.get(t.key) || 0) < 500) continue;
    let hit = null, how = null;
    if (t.r && (saw || swinging)) {
      for (const tp of tips) {
        const cy = THREE.MathUtils.clamp(tp.y, t.bottom + 0.1, t.top);
        if (Math.hypot(tp.x - t.x, tp.y - cy, tp.z - t.z) < t.reach) { hit = tp; how = saw ? 'saw' : 'smash'; break; }
      }
    }
    if (hit) { /* hammered / sawn */ } else if (presenting) {
      for (const hp of me.eq & 3 ? [lPos] : [lPos, rPos]) { // the weapon hand doesn't grab
        const cy = THREE.MathUtils.clamp(hp.y, t.bottom + 0.1, t.top);
        if (Math.hypot(hp.x - t.x, hp.y - cy, hp.z - t.z) < t.reach) hit = hp;
      }
    } else if (inp.triggerEdge || (saw && inp.trigger && t.r)) {
      if (hammer && t.r) how = 'smash'; // desktop: a click swings the hammer
      if (saw && t.r) how = 'saw';      // desktop: hold the button, the running saw cuts
      const dx = t.x - head.x, dz = t.z - head.z;
      const d = Math.hypot(dx, dz);
      const f = Math.hypot(fwd.x, fwd.z) || 1;
      // desktop: the grab lands where the crosshair points at that distance (look down = legs, level = head)
      if (d < 1.5 + t.reach && Math.abs(t.y - head.y) < 1.9 && (dx * fwd.x + dz * fwd.z) / (d * f || 1) > 0.6) hit = _a.set(head.x + fwd.x / f * d, head.y + fwd.y / f * d, head.z + fwd.z / f * d);
    }
    if (hit) {
      lastTag.set(t.key, now);
      if (t.r) t.msg.part = how || partAt(t.r, hit.x, hit.y, hit.z);
      net.send(t.msg);
      if (presenting) { sfx.swipe(); haptic(0.8, 120); }
    }
  }
}

function updateItems(now) {
  const held = items.heldBy(me.id);
  const hover = grabTarget();
  items.update({
    myId: me.id, now, canGrab: !!me.id && canUseProps() && !held, head, hover,
    myPose: { head, yaw: headYaw, l: lPos, r: rPos, feet: rig.position.y },
    hidden: (id) => { const r = remotes.get(id); return !!r && hiddenFromMe(r); },
    myGrip: (hand) => {
      if (!renderer.xr.isPresenting) return null;
      const h = hand === 'l' ? hands.left : hands.right;
      return h ? h.grip : null;
    },
    cameraQuat: renderer.xr.isPresenting ? null : camera.getWorldQuaternion(camQuat),
    getPose: (id) => {
      const r = remotes.get(id);
      return r && r.has ? { head: r.head, yaw: r.yaw, l: r.l, r: r.r, feet: r.g } : null;
    },
    getMaterial: (id) => (id === me.id ? myAvatar.material : remotes.get(id) ? remotes.get(id).avatar.material : null),
    getLook: (id) => (id === me.id ? look : remotes.get(id) ? remotes.get(id).avatar.look : null),
  });
  const vr = renderer.xr.isPresenting;
  if (held) propHint = held.info.wear ? `In ${held.info.name.toLowerCase()} - ${vr ? 'grip' : 'G'} to step out` : `${vr ? 'Grip' : 'G'} to drop ${held.info.name.toLowerCase()}`;
  else if (hover) propHint = `${vr ? 'Grip' : 'Press G'}: pick up ${hover.info.name.toLowerCase()}`;
  else propHint = '';
}
const camQuat = new THREE.Quaternion();
let propHint = '';

const fmt = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));

function updateHud(now) {
  const left = game.endsAt - now;
  let title = 'LOBBY', color = '#ffe14d';
  if (me.role === 'monster') { title = 'YOU ARE THE MONSTER'; color = '#ff5a4a'; }
  else if (me.role === 'hider') { title = 'YOU ARE A HIDER'; color = '#7dff8a'; }
  else if (me.role === 'spectator') { title = 'SPECTATING'; color = '#9ad0ff'; }
  const lines = [];
  if (!joined) { title = 'HIDE & PAINT'; lines.push('Press Play or Enter VR'); }
  else if (!me.id) lines.push('Connecting...');
  else {
    switch (game.phase) {
      case 'lobby':
        lines.push(`${game.total} player${game.total === 1 ? '' : 's'} here · need ${game.min} to start · max ${game.max}`);
        if (game.total < game.min) lines.push("Playing alone? Vote SANDBOX or BACKROOMS");
        lines.push(`Vote: stand on a map pad · Menu (vote, shop, look): ${renderer.xr.isPresenting ? 'X' : 'Tab'}`);
        lines.push(renderer.xr.isPresenting ? 'Paint your camo: Y / B' : 'Paint your camo: P');
        lines.push(renderer.xr.isPresenting ? 'Jump: A. Climb: grip ladders, crates, trees + pull' : 'Jump: Space. Climb: hold Space at ladders, crates, trees');
        break;
      case 'countdown':
        if (world.id === LOBBY) {
          lines.push(`Voting ends in ${secs(left)}`);
          lines.push(myVote ? `Your vote: ${MAPS[myVote].name}` : 'Stand on a map pad to vote!');
          lines.push(`Menu (vote, shop, look): ${renderer.xr.isPresenting ? 'X' : 'Tab'}`);
        } else {
          lines.push(`Round starts in ${secs(left)}`);
          lines.push(`Paint up! (${renderer.xr.isPresenting ? 'Y or B' : 'P'})`);
          lines.push(`${wallet.coins} coins · shop now: ${renderer.xr.isPresenting ? 'X' : 'Tab'}`);
        }
        break;
      case 'shop':
        if (me.role === 'spectator') { lines.push('Players are shopping...'); break; }
        lines.push(`SHOP - ${wallet.coins} coins · closes in ${secs(left)}`);
        lines.push(renderer.xr.isPresenting ? 'Point + trigger to buy · Ready when done' : 'Click or press 1-7 to buy · Enter = Ready');
        lines.push(`${game.ready} ready`);
        break;
      case 'hide':
        if (isEscape()) {
          title = 'ESCAPE THE BACKROOMS'; color = '#f0d65a';
          lines.push(`It wakes up in ${secs(left)}...`);
          lines.push(escape.objective());
          lines.push(escape.keyLine());
          break;
        }
        if (me.role === 'monster') {
          lines.push(`Blindfolded... released in ${secs(left)}`);
          lines.push(wallet.gear.size ? `Your gear: ${[...wallet.gear].map((g) => SHORT[g]).join(', ')}` : 'No gear this round - save up those coins');
        } else {
          lines.push(`HIDE! Monster released in ${secs(left)}`);
          lines.push('Paint (Y / B), grab a disguise, or hide in the dark');
        }
        lines.push(`Score ${game.myScore} / ${game.target}`);
        break;
      case 'hunt': {
        const vr = renderer.xr.isPresenting;
        if (game.mode === 'school') {
          title = me.role === 'monster' ? 'SCHOOL - YOU ARE THE TEACHER' : 'SCHOOL - STUDENT';
          color = '#ff9f40';
          lines.push(`Class ends in ${fmt(left)}   ·   your score ${game.myScore}`);
          const myWrong = (wrongUntil.get(me.id) || 0) - now;
          const wrongKids = [...wrongUntil].filter(([id, t]) => t > now && remotes.get(id) && remotes.get(id).role === 'hider').length;
          lines.push(me.role === 'monster' ? (wrongKids ? `${wrongKids} got it WRONG - grab them or hit KILL!` : `Your teacher panel: ${vr ? 'X' : touch.enabled ? 'MENU' : 'Tab'} - give pop quizzes!`) : quiz ? 'POP QUIZ! Answer fast' : myWrong > 0 ? 'You got it wrong - RUN from the teacher!' : 'Wait for the teacher\'s pop quiz...');
          if (me.role === 'hider' && myWrong > 0) { title = `WRONG! RUN! ${Math.ceil(myWrong / 1000)}s`; color = '#ff5050'; }
          if (now < myFrozenUntil) { title = `DETENTION ${((myFrozenUntil - now) / 1000).toFixed(1)}s`; color = '#9fe6ff'; }
          break;
        }
        if (game.mode === 'simon') {
          title = me.role === 'monster' ? 'SIMON SAYS - YOU ARE SIMON' : me.role === 'hider' ? 'SIMON SAYS' : 'OUT - watching';
          color = '#40c4ff';
          if (simonCmd && now < simonCmd.until) {
            title = `${simonCmd.says ? 'SIMON SAYS: ' : ''}${SIMON_CMDS.find((c) => c[0] === simonCmd.cmd)[1]}!`;
            color = simonCmd.says ? '#7dff8a' : '#ffb04d';
          }
          lines.push(`${game.hiders} still in   ·   ${fmt(left)} left`);
          lines.push(me.role === 'monster' ? `Your commands: ${vr ? 'X' : touch.enabled ? 'MENU' : 'Tab'}` : vr ? 'Jump: A · crouch for real · hands up: raise them · spin: turn around' : touch.enabled ? 'JUMP · DUCK · HANDS · spin: drag to turn' : 'Jump: Space · crouch: C · hands up: H · spin: turn with the mouse');
          break;
        }
        if (isEscape()) {
          const st = escape.state || { out: [] };
          title = me.role === 'hider' ? 'ESCAPE THE BACKROOMS' : st.out.includes(me.id) ? 'YOU ESCAPED!' : 'CAUGHT';
          color = me.role === 'hider' ? '#f0d65a' : st.out.includes(me.id) ? '#7dff8a' : '#ff7a6a';
          lines.push(`Time ${fmt(left)}   ·   ${game.hiders} inside   ·   ${st.out.length} escaped`);
          if (me.role === 'hider') {
            lines.push(escape.objective());
            const lost = Object.keys(LIMB_BIT).filter((k) => !(me.limbs & LIMB_BIT[k]));
            lines.push(lost.length ? `Missing: ${lost.map((k) => LIMB_NAME[k]).join(', ')} - ${lost.length >= 2 ? 'one more grab and it takes your HEAD' : 'next grab takes a leg'}` : escape.keyLine());
          } else lines.push(st.out.includes(me.id) ? 'Watching the others - you can still talk to the ghosts' : 'You are a ghost - watching the others', escape.keyLine());
          if (now < myFrozenUntil) { title = `FROZEN ${((myFrozenUntil - now) / 1000).toFixed(1)}s`; color = '#9fe6ff'; }
          break;
        }
        if (game.sandbox) { // no scores: kill monkeys, or be one
          const menuKey = vr ? 'X' : touch.enabled ? 'MENU' : 'Tab';
          title = me.role === 'monster' ? 'SANDBOX - MONSTER' : me.role === 'hider' ? 'SANDBOX - MONKEY' : 'DEAD - back in a moment';
          color = me.role === 'monster' ? '#ff6a5a' : me.role === 'hider' ? '#7dff8a' : '#aab';
          lines.push(`Sandbox ${fmt(left)}   ·   ${game.hiders} monkey${game.hiders === 1 ? '' : 's'}`);
          if (me.role === 'monster') {
            lines.push(me.eq & 1 ? `Hammer: ${vr ? 'swing it into a monkey' : 'click to swing'}` : me.eq & 2 ? `Chainsaw: hold ${vr ? 'the trigger' : 'the mouse button'} to run it, cut monkeys + bodies`
              : vr ? 'Grip a monkey to pick it up - or grab its head!' : 'G = pick a monkey up - or click its head!');
            lines.push(vr ? 'Grip a body to pick it up' : 'G near a body picks it up');
          } else if (me.role === 'hider') lines.push('Monsters can kill you - you get back up after 3s');
          lines.push(`Be a monkey or a monster: ${menuKey}`);
          if (now < myFrozenUntil) { title = `FROZEN ${((myFrozenUntil - now) / 1000).toFixed(1)}s`; color = '#9fe6ff'; }
          break;
        }
        lines.push(`Time ${fmt(left)}    Hiders left: ${game.hiders}`);
        if (me.role === 'monster') {
          if (holding.id) lines.push(vr ? 'Let go of grip = THROW - grab their head with the other hand + PULL' : 'G = THROW (at a wall!)   6 = rip the head off');
          else if (!wallet.gear.has('radar')) lines.push(vr ? 'Grip a hider to pick them up - or grab their head!' : 'G = pick a hider up - or click their head!');
          else if (!wallet.uses.radar) lines.push('Radar used - catch them by hand!');
          else if (now < game.radarAt) lines.push(`Radar charging... ${secs(game.radarAt - now)}s`);
          else lines.push(`Radar ready (1 use): ${vr ? 'X' : 'R'}`);
        } else if (me.role === 'hider') {
          if (now < myStealthUntil) { title = `STEALTH ${((myStealthUntil - now) / 1000).toFixed(1)}s - MOVE!`; color = '#8fd8ff'; }
          else if (now < myCloakUntil) { title = `CLOAKED ${((myCloakUntil - now) / 1000).toFixed(1)}s`; color = '#c9a0ff'; }
          if (me.limbs !== 15) lines.push('Missing: ' + Object.keys(LIMB_BIT).filter((k) => !(me.limbs & LIMB_BIT[k])).map((k) => LIMB_NAME[k]).join(', ') + ' (back next round)');
          else lines.push(game.bonusAt ? `Stay hidden ${fmt(game.bonusAt - now)} more: +100` : 'Stay hidden!');
        } else lines.push('Caught - watching until the next round');
        if (now < myFrozenUntil) { title = `FROZEN ${((myFrozenUntil - now) / 1000).toFixed(1)}s`; color = '#9fe6ff'; }
        else if (now < myBlindUntil) { title = 'BLINDED!'; color = '#ffffff'; }
        lines.push(`Score ${game.myScore} / ${game.target}   ·   Coins ${wallet.coins}`);
        break;
      }
      case 'end':
        lines.push(game.winner === 'monster' ? 'The monster wins!' : 'The hiders win!');
        lines.push(`Next round in ${secs(left)}`);
        break;
    }
  }
  while (lines.length < 3) lines.push('');
  if (propHint) lines[3] = propHint;
  else if (escape.hint) lines[3] = escape.hint;
  else if (body.climb) lines[3] = renderer.xr.isPresenting ? 'Climbing - pull with your hand' : 'Climbing - keep holding Space';
  else if (nearCrawl()) lines[3] = renderer.xr.isPresenting ? 'Low tunnel - crouch down to crawl through' : 'Low tunnel - hold C to crawl through';
  else if (me.id && inDarkZone(head.x, head.z) && !flashOn) lines[3] = `It's dark here - flashlight: ${renderer.xr.isPresenting ? 'left trigger' : 'F'}`;
  hud.set(title, color, lines, now < flash.until ? flash.text : '');
  hud.mesh.visible = !scoreboard.mesh.visible && !shop.open && !menu.open && !leaderPanel.open && !quizPanel.open; // the panels show their own messages
  // Full-view tints: blindfold (monster while hiders hide), grenade flash, freeze-gun ice,
  // falling through the floor (black) / escaping (white) in the Backrooms
  const ev = escape.veil(now);
  if (me.role === 'monster' && game.phase === 'hide') hud.setVeil(0x000000, 1);
  else if (ev > 0.01) hud.setVeil(0x000000, ev);
  else if (ev < -0.01) hud.setVeil(0xffffff, -ev);
  else if (now < myBlindUntil) hud.setVeil(0xffffff, Math.min(1, ((myBlindUntil - now) / blindMs) * 1.6)); // fades in the last part
  else if (now < myFrozenUntil) hud.setVeil(0x6fc8ff, 0.3);
  else hud.setVeil(null, 0);
}

let nextBeat = 0;
let myStepDist = 0;
const lastHead = new THREE.Vector3().copy(rig.position);
// Who you can hear. Lobby, shop and scoreboard: everyone, at full volume.
// During a round: people near you (fading out from 15 m to 30 m), heard from where they are.
// Caught players (ghosts) can only be heard by other ghosts, so they can't give hiders away.
function voiceInfo(id) {
  const r = remotes.get(id);
  if (!r || !r.has) return null;
  const round = game.phase === 'hide' || game.phase === 'hunt';
  if (!round) return { x: head.x + fwd.x, y: head.y, z: head.z + fwd.z, vol: 1 };
  if (r.role === 'spectator' && me.role !== 'spectator') return { x: r.head.x, y: r.head.y, z: r.head.z, vol: 0 };
  const d = Math.hypot(r.head.x - head.x, r.head.z - head.z);
  const vol = me.role === 'spectator' ? 1 : THREE.MathUtils.clamp((30 - d) / 15, 0, 1);
  return { x: r.head.x, y: r.head.y, z: r.head.z, vol };
}
function updateTouch() {
  if (!touch.enabled) return;
  touch.update({
    paint: paint.active, shop: shop.open, menu: menu.open || leaderPanel.open || quizPanel.open, menuAllowed: menuAllowed() || isLeader(), simon: game.mode === 'simon' && me.role === 'hider', role: me.role, gear: inRound() ? wallet.gear : new Set(),
    speed: hasGear('speed') && me.role !== 'spectator', flash: hasGear('flash') && me.role !== 'spectator', flashOn,
    canGrab: !!me.id && (me.role === 'monster' ? !!holding.id || !!pickupTarget('r', false) : !!items.heldBy(me.id) || !!grabTarget()),
    holding: !!holding.id, admin: me.admin,
    voice: voice.supported, micOn: !!voice.track && !voice.muted,
  });
  $('crosshair').style.display = !touch.pointerMode && joined ? 'block' : 'none';
}

function toggleMute() {
  if (!voice.track) {
    if (renderer.xr.isPresenting) { flashMsg('Voice is off - turn it on from the start screen before entering VR', 4000); return; }
    voice.startMic().then((ok) => { flashMsg(ok ? 'Microphone ON (M to mute)' : 'Microphone blocked - allow it in the browser', 3500); updateMicButton(); });
    return;
  }
  voice.setMuted(!voice.muted);
  sfx.click();
  flashMsg(voice.muted ? 'Microphone muted' : 'Microphone on', 2000);
  updateMicButton();
}

function updateAudio(now, dt) {
  if (!sfx.ctx) return;
  sfx.setListener(head, fwd);
  voice.update(voiceInfo);
  for (const r of remotes.values()) r.bubble.visible = voice.speaking(r.id);
  sfx.hum(escape.active);
  if (!escape.active) sfx.ambient(now, dusk);

  // Footsteps you can hear from the direction they come from
  for (const r of remotes.values()) {
    if (!r.has || r.role === 'spectator' || isStealthed(r) || hiddenFromMe(r)) continue;
    if (r.prevX === undefined) { r.prevX = r.head.x; r.prevZ = r.head.z; r.stepDist = 0; }
    r.stepDist += Math.hypot(r.head.x - r.prevX, r.head.z - r.prevZ);
    r.prevX = r.head.x; r.prevZ = r.head.z;
    const monster = r.role === 'monster';
    if (r.stepDist > (monster ? 1.3 : 1.0)) {
      r.stepDist = 0;
      if (monster) sfx.thud(r.head.x, 0.2, r.head.z, { vol: 0.9, freq: 220, ref: 3 });
      else sfx.thud(r.head.x, 0.2, r.head.z, { vol: 0.35, freq: 500, ref: 0.8 });
    }
    if (monster && game.phase === 'hunt' && me.role === 'hider') {
      if (!r.nextGrowl) r.nextGrowl = now + 6000 + Math.random() * 8000;
      if (now > r.nextGrowl) { sfx.growl(r.head.x, r.head.y, r.head.z); r.nextGrowl = now + 9000 + Math.random() * 9000; }
    }
  }
  myStepDist += Math.hypot(head.x - lastHead.x, head.z - lastHead.z);
  lastHead.copy(head);
  if (myStepDist > 5) myStepDist = 0; // teleported
  if (myStepDist > 1.1) { myStepDist = 0; sfx.step(); }

  if (me.role !== 'hider' || game.phase !== 'hunt') return;
  let d = escape.active ? escape.nearest(head) : Infinity;
  for (const r of remotes.values()) {
    if (r.role === 'monster' && r.has) d = Math.min(d, Math.hypot(r.head.x - head.x, r.head.z - head.z));
  }
  if (d < 14 && now >= nextBeat) {
    sfx.heartbeat(1 - d / 14);
    nextBeat = now + 250 + (d / 14) * 1000;
  }
}

// Flashlights, radar and the inventory panel, every frame.
const othersLights = [];
function updateGear(now) {
  othersLights.length = 0;
  for (const r of remotes.values()) {
    if (!r.has || r.role === 'spectator' || hiddenFromMe(r)) continue;
    othersLights.push({ id: r.id, on: r.flash, pos: r.l, dir: r.fd });
  }
  torches.update({ on: flashOn, pos: flashPos, dir: flashDir }, othersLights, head, dusk);
  radar.update(now, head, fwd);

  const vr = renderer.xr.isPresenting;
  const rows = [];
  if (hasGear('flash')) rows.push({ icon: 'flash', name: 'Flashlight', state: flashOn ? 'ON' : 'off', stateColor: flashOn ? '#ffe9a0' : '#889', hint: vr ? 'L trigger' : 'F' });
  if (hasGear('speed')) rows.push({ icon: 'speed', name: 'Speed Boots', state: sprint.on ? 'RUN' : 'ready', stateColor: sprint.on ? '#9ad0ff' : '#9ff5a8', hint: vr ? 'swing arms' : 'Shift' });
  if (hasGear('jump')) rows.push({ icon: 'jump', name: 'Jump Boots', state: 'on', hint: vr ? 'A' : 'Space' });
  if (inRound()) {
    const keyOf = { freeze: 'X', grenade: 'T', cloak: 'V' };
    for (const id of ACTIVE) {
      if (!wallet.gear.has(id)) continue;
      const left = !!wallet.uses[id];
      let state = left ? '1 use' : 'used', color = left ? '#ff6a5a' : '#889';
      if (id === 'radar') {
        const charging = left && game.phase === 'hunt' && now < game.radarAt;
        if (radar.active) { state = 'SCANNING'; color = '#ff6a5a'; }
        else if (charging) { state = `in ${secs(game.radarAt - now)}s`; color = '#c9a24a'; }
      }
      if (id === 'cloak' && now < myCloakUntil) { state = `${secs(myCloakUntil - now)}s`; color = '#c9a0ff'; }
      const sel = vr && left && (selected || firstItem()) === id;
      rows.push({ icon: id, name: SHORT[id], state, stateColor: color, selected: sel,
        hint: vr ? (id === 'radar' ? 'X' : sel ? 'R trigger' : 'L stick') : id === 'radar' ? 'R' : keyOf[id] });
    }
  }
  const held = items.heldBy(me.id);
  if (held) rows.push({ icon: 'prop', name: held.type === 'decoy' ? 'Decoy' : held.type === 'branch' ? 'Branch' : 'Disguise', state: held.info.wear ? 'worn' : 'held', hint: vr ? 'grip' : 'G' });
  const mic = !voice.track ? 'off' : voice.muted ? 'muted' : 'on';
  inventory.set(rows, joined && !!me.id && !scoreboard.mesh.visible && !shop.open && !menu.open, wallet.coins, mic, vr ? '' : '(M)');
}
const escPrev = new THREE.Vector3();
function escMoved(h) { const d = Math.hypot(h.x - escPrev.x, h.z - escPrev.z); escPrev.copy(h); return d > 3 ? 0 : d; }
let lastSend = 0;
const r3 = (v) => [Math.round(v.x * 1000) / 1000, Math.round(v.y * 1000) / 1000, Math.round(v.z * 1000) / 1000];
function sendState(now) {
  if (!me.id || now - lastSend < 66) return;
  lastSend = now;
  net.send({ t: 's', p: r3(head), y: Math.round(headYaw * 1000) / 1000, l: r3(lPos), r: r3(rPos), f: flashOn ? 1 : 0, fd: r3(flashDir), g: Math.round(rig.position.y * 100) / 100, v: renderer.xr.isPresenting ? 1 : 0,
    w: weapon.sawOn ? 1 : 0, rq: me.role === 'monster' && me.eq & 3 ? myAvatar.hands[1].quaternion.toArray().map((c) => Math.round(c * 100) / 100) : undefined });
}

// Preview options for screenshots/testing: ?dusk=0.8  ?cam=x,z,yaw,pitch (before joining)
const qs = new URLSearchParams(location.search);
const preview = {
  dusk: qs.has('dusk') ? parseFloat(qs.get('dusk')) : null,
  cam: qs.has('cam') ? qs.get('cam').split(',').map(Number) : null,
};

if (qs.has('debug')) window.__hp = { leaderPanel, quizPanel, leaderAct, toggleLeaderPanel, wrongUntil, get quiz() { return quiz; }, get simonCmd() { return simonCmd; }, setPitch: (v) => { pitch = v; camera.rotation.x = v; }, net, stand, myBots, vrCal, arms, updateArms, handPush, hands, myAvatar, vrBody, touch, paint, gore, adminAct, get adminData() { return adminData; }, toggleAdmin, get adminSpeed() { return adminSpeed; }, get carry() { return carry; }, get holding() { return holding; }, get flight() { return flight; }, escape, partAt, tag: (id, part) => net.send({ t: 'tag', id, part }), fxCount: () => fx.live.length, get limbs() { return me.limbs; }, menu, menuClick, toggleMenu, vote, loadMap, get world() { return world; }, get look() { return look; }, get myVote() { return myVote; }, voice, roleItems, radar, st: () => ({ myFrozenUntil, myBlindUntil, myCloakUntil, flashOn, now: performance.now() }), shop, wallet, useItem, shopClick, fx, items, grabOrDrop, grabTarget, teleport, me, rig, camera, head, renderer, game, useRadar, scoreboard, body, keys, remotes, toggleFlash: (on) => { flashOn = on; } };

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const now = performance.now();
  readInput();
  updateTouch();
  updateLocal(dt);
  updateRemotes(dt);
  updateInteraction(now);
  updateStand(now);
  updateBots(dt, now);
  updatePads(now);
  menu.update(now);
  updateItems(now);
  // The sun sets as the hunt goes on
  let duskTarget = 0;
  if (game.phase === 'hunt') duskTarget = THREE.MathUtils.clamp(1 - (game.endsAt - now) / (cfg.HUNT * 1000), 0, 1) * 0.95;
  else if (game.phase === 'end') duskTarget = dusk;
  dusk += (duskTarget - dusk) * Math.min(1, dt * 0.8);
  if (preview.dusk != null) dusk = preview.dusk;
  if (preview.cam && !me.id) { rig.position.set(preview.cam[0], 0, preview.cam[1]); rig.rotation.y = preview.cam[2]; camera.rotation.x = preview.cam[3] || 0; }
  world.update(now / 1000, head, dusk);
  escape.update(dt, now, { head, feet: rig.position.y, phase: game.phase, role: me.role, myId: me.id, moved: escMoved(head) });
  updateGear(now);
  fx.update(now);
  gore.update(now);
  updateHud(now);
  updateAudio(now, dt);
  sendState(now);
  renderer.render(scene, camera);
});
