// Escape mode (The Backrooms), client side: draws the server-run Stalkers,
// notices when you set off a trap (damp carpet, tripwire, hole in the floor,
// fake exit), plays the key chimes, and supplies the HUD text.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { KEY_COLORS, KEY_NAME, ZONE_NAME } from './maps/backrooms-gen.mjs';

const NPC_HEAD = 2.3; // they're tall
const STATE = ['sleep', 'wander', 'listen', 'search', 'chase', 'stun', 'feed'];
const CHIME = { red: 660, blue: 880, green: 1100 };

export class EscapeClient {
  constructor(scene, sfx, fx, { send, flash, haptic }) {
    this.scene = scene; this.sfx = sfx; this.fx = fx;
    this.send = send; this.flash = flash; this.haptic = haptic;
    this.world = null;
    this.state = null;      // last esc state from the server
    this.npcs = [];
    this.fall = null;       // { t0, got } while dropping through a hole
    this.fade = 0;          // black veil after a fall
    this.pending = new Set(); // wires we've reported (waiting for the server)
    this.wetSent = 0; this.wetDist = 0; this.fakeAt = new Map();
    this.prev = new THREE.Vector3(); this.hasPrev = false;
    this.nextChime = 0;
    this.hint = '';
    this.flashWhite = 0;
  }

  get active() { return !!(this.world && this.world.layout); }

  setWorld(world) {
    this.world = world;
    this.pending.clear();
    this.hasPrev = false;
    this.fall = null;
    if (!this.active) this.snap(null);
    if (this.state && this.active) world.setState(this.state);
  }

  sync(esc) {
    this.state = esc || null;
    if (esc && this.active) {
      this.world.setState(esc);
      for (const i of [...this.pending]) if (esc.wires.includes(i)) this.pending.delete(i);
    }
  }

  // ------------------------------------------------------------ the Stalkers
  snap(list) {
    const n = list ? list.length : 0;
    while (this.npcs.length > n) {
      const o = this.npcs.pop();
      this.scene.remove(o.av.root);
      o.av.dispose();
      this.fx.setIce('npc' + this.npcs.length, false);
    }
    for (let i = 0; i < n; i++) {
      const [x, z, yaw, st, spd] = list[i];
      let o = this.npcs[i];
      if (!o) {
        const av = new Avatar(false);
        av.setRole('monster');
        this.scene.add(av.root);
        o = { av, x, z, yaw, tx: x, tz: z, tyaw: yaw, state: 'wander', spd: 0, steps: 0, px: x, pz: z, nextGrowl: 0, frozenUntil: 0, head: new THREE.Vector3(x, NPC_HEAD, z) };
        this.npcs.push(o);
      }
      o.tx = x; o.tz = z; o.tyaw = yaw; o.state = STATE[st] || 'wander'; o.spd = spd;
    }
  }

  freeze(i, ms) { const o = this.npcs[i]; if (o) o.frozenUntil = performance.now() + ms; }

  // Freeze-gun / heartbeat helpers
  targets() { return this.npcs.map((o, i) => ({ id: -(i + 1), head: o.head, g: 0, has: true })); }
  nearest(pos) {
    let d = Infinity;
    for (const o of this.npcs) d = Math.min(d, Math.hypot(o.x - pos.x, o.z - pos.z));
    return d;
  }

  _poseNpcs(dt, now, head) {
    const k = 1 - Math.exp(-dt * 10);
    const _l = new THREE.Vector3(), _r = new THREE.Vector3();
    for (let i = 0; i < this.npcs.length; i++) {
      const o = this.npcs[i];
      if (Math.hypot(o.tx - o.x, o.tz - o.z) > 4) { o.x = o.tx; o.z = o.tz; }
      o.x += (o.tx - o.x) * k; o.z += (o.tz - o.z) * k;
      o.yaw += Math.atan2(Math.sin(o.tyaw - o.yaw), Math.cos(o.tyaw - o.yaw)) * k;
      const t = now / 1000, sin = Math.sin(o.yaw), cos = Math.cos(o.yaw);
      const fx = -sin, fz = -cos, rx = cos, rz = -sin; // forward, right
      const twitch = o.state === 'stun' ? 0 : Math.sin(t * 13 + i) * 0.02; // it never stands quite still
      o.head.set(o.x + rx * twitch, NPC_HEAD + Math.sin(t * 1.7 + i) * 0.03, o.z + rz * twitch);
      const hand = (out, side, f, y) => out.set(o.x + rx * side + fx * f, y, o.z + rz * side + fz * f);
      const ph = t * (2 + o.spd * 1.8);
      if (o.state === 'chase' || o.state === 'listen') { // arms out, reaching for you
        hand(_l, -0.3, 0.6 + Math.sin(ph) * 0.08, 1.75 + Math.sin(ph * 2) * 0.05);
        hand(_r, 0.3, 0.6 - Math.sin(ph) * 0.08, 1.75 + Math.cos(ph * 2) * 0.05);
      } else if (o.state === 'stun') { // hands over its eyes
        hand(_l, -0.12, 0.3, 2.15); hand(_r, 0.12, 0.3, 2.15);
      } else if (o.state === 'feed') {
        hand(_l, -0.1, 0.4, 1.95); hand(_r, 0.1, 0.4, 1.9);
      } else { // arms dangling, swinging
        hand(_l, -0.48, Math.sin(ph) * 0.25, 1.05); hand(_r, 0.48, -Math.sin(ph) * 0.25, 1.05);
      }
      o.av.root.visible = true;
      o.av.setPose(o.head, o.yaw, _l, _r, 0);
      this.fx.setIce('npc' + i, now < o.frozenUntil, o.x, 0, o.z);
      // heavy footsteps + growls (3D sound)
      o.steps += Math.hypot(o.x - o.px, o.z - o.pz);
      o.px = o.x; o.pz = o.z;
      if (o.steps > 1.5) { o.steps = 0; this.sfx.thud(o.x, 0.2, o.z, { vol: 1, freq: 170, ref: 3.5 }); }
      if (head && Math.hypot(o.x - head.x, o.z - head.z) < 30 && now > o.nextGrowl) {
        if (o.nextGrowl) this.sfx.growl(o.x, 2, o.z);
        o.nextGrowl = now + 7000 + Math.random() * 9000;
      }
    }
  }

  onFx(m) {
    if (m.kind === 'screech') { this.sfx.screech(m.x, 2, m.z); this.haptic(0.5, 200); }
    else if (m.kind === 'growl') this.sfx.growl(m.x, 2, m.z);
    else if (m.kind === 'alarm') {
      this.sfx.alarm(m.x, 0.3, m.z);
      if (this.world && this.world.wires && this.world.wires[m.i]) this.world.wires[m.i].group.visible = false;
    } else if (m.kind === 'fall' && m.id !== this.myId) this.sfx.fall(m.x, 0, m.z);
  }

  onSpawn(m) {
    if (this.fall) { this.fall = null; this.fade = 1; this.flash('You fell through the floor... Where are you now?', 4000); }
    this.hasPrev = false;
  }

  // Movement multiplier: damp carpet slows you, falling stops you.
  speedMult() {
    if (this.fall) return 0;
    return this.onWet ? 0.55 : 1;
  }
  // How far below the floor you are while falling (the rig is lowered by this).
  fallDepth(now) {
    if (!this.fall) return 0;
    const t = (now - this.fall.t0) / 1000;
    return Math.min(9, 0.5 * 14 * t * t);
  }
  veil(now) {
    if (this.fall) return Math.min(1, (now - this.fall.t0) / 700);
    if (this.flashWhite > 0) return -this.flashWhite; // negative = white
    return this.fade;
  }

  // ------------------------------------------------------------ every frame
  update(dt, now, { head, feet, phase, role, myId, moved }) {
    this.myId = myId;
    this.fade = Math.max(0, this.fade - dt * 0.8);
    this.flashWhite = Math.max(0, this.flashWhite - dt * 0.6);
    this.hint = '';
    if (!this.active) { this.onWet = false; return; }
    const w = this.world, L = w.layout;
    this._poseNpcs(dt, now, head);
    const d = this.nearest(head);
    w.setDread(Math.max(0, Math.min(1, 1 - d / 14)));
    // still falling? ask again (the server may not have had your position yet); give up after 5 s
    if (this.fall && !this.fall.resent && now - this.fall.t0 > 1500) { this.fall.resent = true; this.send({ t: 'trap', kind: 'hole', i: this.fall.i, at: [head.x, head.z] }); }
    if (this.fall && now - this.fall.t0 > 5000) this.fall = null;

    // the keys chime so you can find them by ear
    if (now > this.nextChime && this.state) {
      this.nextChime = now + 2400;
      for (const k of w.keys) {
        if (k.found || Math.hypot(k.x - head.x, k.z - head.z) > 34) continue;
        this.sfx.chime(k.x, 1.1, k.z, CHIME[k.color]);
      }
    }

    const playing = role === 'hider' && (phase === 'hunt' || phase === 'hide');
    this.onWet = false;
    if (playing && !this.fall) {
      // holes: step onto one and you drop through the floor
      for (let i = 0; i < L.holes.length; i++) {
        const hl = L.holes[i], r = hl.s / 2 - 0.18;
        if (Math.abs(head.x - hl.x) < r && Math.abs(head.z - hl.z) < r && feet < 0.25) {
          this.fall = { t0: now, i };
          this.send({ t: 'trap', kind: 'hole', i, at: [head.x, head.z] });
          this.sfx.fall(head.x, 0, head.z);
          this.haptic(1, 400);
          break;
        }
      }
      // damp carpet: slow and squelchy (and it can hear that)
      const cx = L.cellOf(head.x), cz = L.cellOf(head.z);
      const wi = L.wet.findIndex((q) => q.cell[0] === cx && q.cell[1] === cz);
      if (wi >= 0) {
        this.onWet = true;
        this.wetDist += moved;
        if (this.wetDist > 0.7) { this.wetDist = 0; this.sfx.squelch(); }
        if (moved > 0.001 && now - this.wetSent > 1200) { this.wetSent = now; this.send({ t: 'trap', kind: 'wet', i: wi, at: [head.x, head.z] }); }
      }
      // tripwires: cross one with your feet on the floor and the bell rings (jump over them!)
      if (this.hasPrev && Math.hypot(head.x - this.prev.x, head.z - this.prev.z) < 2) { // (a jump of more than 2 m is a teleport, not a step)
        for (let i = 0; i < w.wires.length; i++) {
          const wr = w.wires[i];
          if (wr.tripped || this.pending.has(i) || Math.abs(head.x - wr.x) > 3 || Math.abs(head.z - wr.z) > 3) continue;
          const s0 = wr.alongX ? this.prev.z - wr.z : this.prev.x - wr.x;
          const s1 = wr.alongX ? head.z - wr.z : head.x - wr.x;
          const a = wr.alongX ? head.x - wr.x : head.z - wr.z;
          if (Math.sign(s0) !== Math.sign(s1) && Math.abs(a) < wr.len / 2 && feet < 0.3) {
            this.pending.add(i);
            this.send({ t: 'trap', kind: 'wire', i, at: [head.x, head.z] });
            this.flash('You tripped a wire! The bell is ringing - get away from here!', 3500);
            this.haptic(0.8, 150);
          }
        }
      }
      // fake exits
      for (let i = 0; i < w.fakes.length; i++) {
        const f = w.fakes[i];
        if (Math.hypot(head.x - f.x, head.z - f.z) > 1.4 || now - (this.fakeAt.get(i) || -1e9) < 8000) continue;
        this.fakeAt.set(i, now);
        this.sfx.deny();
        this.flash("It's not a real door... just a picture of one. Something heard you.", 3500);
        this.send({ t: 'trap', kind: 'fake', i, at: [head.x, head.z] });
      }
    }
    this.prev.copy(head);
    this.hasPrev = true;

    // hints: locked doors, the exit
    if (!this.state) return;
    for (const door of w.doors) {
      if (!door.open && Math.hypot(head.x - door.x, head.z - door.z) < 2.4) this.hint = `Locked - it needs the ${KEY_NAME[door.color]} key`;
    }
    if (this.state.keys.length >= 3 && Math.hypot(head.x - w.exit.x, head.z - w.exit.z) < 8) this.hint = 'The EXIT is open - go into the light!';
  }

  onEscaped() { this.flashWhite = 1; }

  // ------------------------------------------------------------ HUD text
  keyLine() {
    const got = this.state ? this.state.keys : [];
    return 'Keys: ' + KEY_COLORS.map((c) => `${got.includes(c) ? '[x]' : '[ ]'} ${c}`).join('   ');
  }
  objective() {
    const got = this.state ? this.state.keys.length : 0;
    if (got >= 3) return 'All keys! Find the EXIT in the last zone';
    return `Find the ${KEY_NAME[KEY_COLORS[got]]} key (in ${ZONE_NAME[got]})`;
  }
}
