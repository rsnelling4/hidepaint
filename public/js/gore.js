// What a caught hider leaves behind, until the round ends: their body lying on
// the ground (headless if the monster pulled the head off), and when they were
// thrown into a wall a smashed body with bones sticking out, a blood splatter
// on the wall and a pool of blood on the floor.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { withLighting } from './lighting.js';

// Splatter textures, drawn once: a round splash (floor pool) and a wall splat with drips.
function splatTexture(drips) {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let seed = drips ? 5 : 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blob = (x, y, r, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.75, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  };
  const cx = S / 2, cy = drips ? S * 0.4 : S / 2;
  blob(cx, cy, S * 0.22, 1);
  for (let i = 0; i < 14; i++) { const a = rnd() * 7, d = S * (0.08 + rnd() * 0.14); blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * (0.05 + rnd() * 0.08), 1); }
  for (let i = 0; i < 40; i++) { const a = rnd() * 7, d = S * (0.2 + rnd() * 0.26); blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d * (drips ? 0.8 : 1), 2 + rnd() * 6, 0.9); }
  if (drips) {
    g.fillStyle = '#fff';
    for (let i = 0; i < 9; i++) {
      const x = cx + (rnd() - 0.5) * S * 0.4, w = 3 + rnd() * 5, l = S * (0.15 + rnd() * 0.4);
      g.fillRect(x - w / 2, cy, w, l);
      g.beginPath(); g.arc(x, cy + l, w * 0.8, 0, 7); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}
const bloodMat = (tex) => withLighting(new THREE.MeshLambertMaterial({
  color: 0x6a0606, alphaMap: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
}));
const POOL_MAT = bloodMat(splatTexture(false));
const WALL_MAT = bloodMat(splatTexture(true));
const PLANE = new THREE.PlaneGeometry(1, 1);

const BONE_MAT = withLighting(new THREE.MeshLambertMaterial({ color: 0xeee3cc }));
const GASH_MAT = withLighting(new THREE.MeshLambertMaterial({ color: 0x4a0406, emissive: 0x120000 }));
const STUMP_MAT = withLighting(new THREE.MeshLambertMaterial({ color: 0x6e0a0c }));
// A bone sticking out: a shaft with a knobbly end, pointing along +y from the origin.
const BONE_GEO = (() => {
  const shaft = new THREE.CylinderGeometry(0.017, 0.021, 0.17, 7).translate(0, 0.085, 0);
  const k1 = new THREE.SphereGeometry(0.03, 8, 6).translate(0.015, 0.175, 0);
  const k2 = new THREE.SphereGeometry(0.027, 8, 6).translate(-0.016, 0.17, 0);
  const parts = [shaft, k1, k2].map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; });
  const out = new THREE.BufferGeometry();
  const pos = [], nor = [];
  for (const p of parts) { pos.push(...p.attributes.position.array); nor.push(...p.attributes.normal.array); }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
})();
const STUMP_GEO = new THREE.SphereGeometry(0.06, 10, 6).scale(1, 0.35, 1);
const RIB_GEO = new THREE.TorusGeometry(0.17, 0.014, 5, 12, Math.PI * 0.9).rotateZ(Math.PI * 0.05).rotateX(-Math.PI / 2);
const GASH_GEO = new THREE.SphereGeometry(1, 12, 8).scale(0.14, 0.17, 0.05);
const DROP_GEO = new THREE.IcosahedronGeometry(0.035, 0);

// A bloody stump with a bone poking out of it, pointing along dir (in the parent's space).
function stump(parent, at, dir) {
  const g = new THREE.Group();
  g.position.copy(at);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.add(new THREE.Mesh(STUMP_GEO, STUMP_MAT));
  const b = new THREE.Mesh(BONE_GEO, BONE_MAT);
  b.rotation.z = (Math.random() - 0.5) * 0.5;
  g.add(b);
  parent.add(g);
}

export class Gore {
  constructor(scene) {
    this.scene = scene;
    this.items = []; // everything left lying around this round
    this.anims = []; // { t0, dur, fn(k) }
    this.bodies = new Map(); // player id -> their latest body (the monster can pick it up and cut it up)
  }

  _keep(obj) {
    this.scene.add(obj);
    this.items.push(obj);
    // the sandbox goes on for 10 minutes: keep the oldest bits from piling up forever
    while (this.items.length > 160) {
      const o = this.items.shift();
      this.scene.remove(o);
      if (o.userData.avatar) o.userData.avatar.dispose();
    }
  }

  // A body lying on its back at (x, feet y, z), head pointing along yaw.
  // opts: { headless, broken (thrown into a wall), limbs (bits still on) }
  corpse(src, x, y, z, yaw, opts = {}) {
    const av = new Avatar(false, { material: src.material });
    av.setRole('hider');
    av.setLook(src.look || {});
    let limbs = opts.limbs == null ? 15 : opts.limbs;
    const loose = [];
    if (opts.broken) { // smashed: an arm and a leg come off and land beside it
      const arm = Math.random() < 0.5 ? 1 : 2, leg = Math.random() < 0.5 ? 4 : 8;
      for (const bit of [arm, leg]) if (limbs & bit) loose.push(bit);
    }
    av.anim.blinkAt = 1e9;
    const H = new THREE.Vector3(0, 1.5, 0), L = new THREE.Vector3(-0.42, 1.0, 0.05), R = new THREE.Vector3(0.42, 1.0, 0.05);
    av.setLimbs(limbs);
    av.setPose(H, 0, L, R, 0);
    av.setPose(H, 0, L, R, 0);
    av.root.updateMatrixWorld(true);
    // pieces that come off, copied before they are hidden on the body
    const partOf = { 1: 'armL', 2: 'armR', 4: 'legL', 8: 'legR' };
    const pieces = loose.map((bit) => ({ bit, obj: av.detach(partOf[bit]) }));
    for (const { bit } of pieces) limbs &= ~bit;
    av.setLimbs(limbs);
    for (let i = 0; i < 2; i++) { av.hands[i].visible = av.arms[i].visible = !!(limbs & (1 << i)); }
    av.bodyGroup.children[0].visible = false; // its round shadow would stand upright
    av.armsHidden = false;

    // bones + blood where things came off (in the standing pose's space)
    const body = av.root;
    const missing = (bit) => !(limbs & bit);
    if (missing(1)) stump(body, new THREE.Vector3(-0.23, 1.22, 0), new THREE.Vector3(-1, -0.3, 0));
    if (missing(2)) stump(body, new THREE.Vector3(0.23, 1.22, 0), new THREE.Vector3(1, -0.3, 0));
    if (missing(4)) stump(body, new THREE.Vector3(-0.11, 0.38, 0), new THREE.Vector3(-0.2, -1, 0));
    if (missing(8)) stump(body, new THREE.Vector3(0.11, 0.38, 0), new THREE.Vector3(0.2, -1, 0));
    if (opts.headless) {
      av.headGroup.visible = false;
      stump(body, new THREE.Vector3(0, 1.33, 0), new THREE.Vector3(0, 1, 0.1));
    }
    if (opts.broken) { // burst open: a bloody gash with ribs showing
      const gash = new THREE.Mesh(GASH_GEO, GASH_MAT);
      gash.position.set(0, 0.78, -0.29);
      body.add(gash);
      for (let i = 0; i < 4; i++) {
        const rib = new THREE.Mesh(RIB_GEO, BONE_MAT);
        rib.position.set(0, 0.88 - i * 0.06, -0.135);
        rib.scale.setScalar(0.95 - i * 0.07);
        body.add(rib);
      }
    }

    // lie it down: on its back, head along yaw
    const lie = new THREE.Group();
    lie.add(body);
    body.rotation.x = Math.PI / 2;       // face up
    body.position.set(0, 0.25, -0.75);   // centred, resting on the floor
    const root = new THREE.Group();
    root.add(lie);
    root.position.set(x, y, z);
    root.rotation.y = yaw + Math.PI;
    root.userData.avatar = av;
    this._keep(root);
    if (opts.id != null) {
      const old = this.bodies.get(opts.id);
      if (old) old.root.userData.body = null;
      const b = { id: opts.id, root, av, limbs, headless: !!opts.headless, torso: 0, heldBy: 0, hand: 'r' };
      root.userData.body = b;
      this.bodies.set(opts.id, b);
    }

    // the loose arm / leg lands nearby, bone out
    for (const { bit, obj } of pieces) {
      obj.position.set(x + (Math.random() - 0.5) * 1.6, y + 0.08, z + (Math.random() - 0.5) * 1.6);
      // the torn end: whichever end of the limb tube is farther from the hand / foot
      const tube = obj.children[0], tip = obj.children[obj.children.length - 1].position;
      const a = tube.position.clone(), b = new THREE.Vector3(0, tube.scale.y, 0).applyQuaternion(tube.quaternion).add(a);
      const end = a.distanceTo(tip) > b.distanceTo(tip) ? a : b;
      stump(obj, end, end.clone().sub(tip));
      obj.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.4, 0, Math.random() * 7);
      this._keep(obj);
    }
    // a pool of blood spreads under it
    this.pool(x, y, z, opts.broken ? 2.2 : 1.4);
    return root;
  }

  // ---- bodies: picked up, carried, cut into pieces

  // Pick up by the head: it hangs from the hand (pos = the hand, yaw = facing).
  hang(b, pos, yaw) {
    b.root.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ'); // head up, feet down
    b.root.position.set(pos.x, pos.y - 0.85, pos.z);
  }
  // Put down: lying on its back again at (x, y, z).
  lay(b, x, y, z, yaw) {
    b.root.rotation.set(0, yaw + Math.PI, 0, 'YXZ');
    b.root.position.set(x, y, z);
    this.pool(x, y, z, 1);
  }

  // World positions of the parts still on the body: [[part, Vector3], ...]
  parts(b) {
    const out = [], av = b.av;
    if (!b.root.parent) return out;
    b.root.updateMatrixWorld(true);
    const at = (o) => o.getWorldPosition(new THREE.Vector3());
    if (!b.headless) out.push(['head', at(av.headGroup)]);
    if (b.limbs & 1) out.push(['armL', at(av.hands[0])]);
    if (b.limbs & 2) out.push(['armR', at(av.hands[1])]);
    if (b.limbs & 4) out.push(['legL', at(av.feet[0])]);
    if (b.limbs & 8) out.push(['legR', at(av.feet[1])]);
    out.push(['torso', at(av.body)]);
    return out;
  }

  // Cut a part off (chainsaw). fling(obj, dir) throws a loose piece. Returns where the cut was.
  cut(b, part, fling) {
    const av = b.av, bits = { armL: 1, armR: 2, legL: 4, legR: 8 };
    b.root.updateMatrixWorld(true);
    const where = av.body.getWorldPosition(new THREE.Vector3());
    if (part === 'head' && !b.headless) {
      const head = av.detach('head');
      where.copy(head.position);
      av.headGroup.visible = false;
      b.headless = true;
      stump(av.root, new THREE.Vector3(0, 1.33, 0), new THREE.Vector3(0, 1, 0.1));
      fling(head, new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5));
    } else if (bits[part] && (b.limbs & bits[part])) {
      const piece = av.detach(part);
      where.copy(piece.position);
      b.limbs &= ~bits[part];
      av.setLimbs(b.limbs);
      for (let i = 0; i < 2; i++) av.hands[i].visible = av.arms[i].visible = !!(b.limbs & (1 << i));
      const at = { armL: [-0.23, 1.22, 0, -1, -0.3], armR: [0.23, 1.22, 0, 1, -0.3], legL: [-0.11, 0.38, 0, -0.2, -1], legR: [0.11, 0.38, 0, 0.2, -1] }[part];
      stump(av.root, new THREE.Vector3(at[0], at[1], at[2]), new THREE.Vector3(at[3], at[4], 0));
      const bone = new THREE.Mesh(BONE_GEO, BONE_MAT); // the torn end of the piece, bone out
      bone.rotation.set(Math.random() * 3, 0, Math.random() * 3);
      piece.add(bone);
      fling(piece, new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5));
    } else { // the body itself: chunks fly off, it gets smaller, then it's gone
      b.torso++;
      for (let i = 0; i < 3; i++) {
        const chunk = new THREE.Group();
        chunk.add(new THREE.Mesh(STUMP_GEO, STUMP_MAT));
        if (i === 0) chunk.add(new THREE.Mesh(BONE_GEO, BONE_MAT));
        chunk.position.copy(where);
        chunk.scale.setScalar(1.2 + Math.random());
        fling(chunk, new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5));
      }
      if (b.torso === 1) { // split open: ribs out
        const gash = new THREE.Mesh(GASH_GEO, GASH_MAT);
        gash.position.set(0, 0.78, -0.29);
        av.root.add(gash);
      }
      av.root.scale.set(1, 1 - b.torso * 0.22, 1);
      if (b.torso >= 4) { // nothing left but the mess
        b.root.parent && b.root.parent.remove(b.root);
        this.bodies.delete(b.id);
      }
    }
    this.burst(where, null, 30);
    return where;
  }

  pool(x, y, z, size) {
    const m = new THREE.Mesh(PLANE, POOL_MAT);
    m.rotation.set(-Math.PI / 2, 0, Math.random() * 7);
    m.position.set(x, y + 0.015, z);
    m.scale.setScalar(0.01);
    m.renderOrder = 1;
    this._keep(m);
    this.anim(2500, (k) => m.scale.setScalar(0.3 * size + 0.7 * size * Math.sqrt(k)));
  }

  // A splat on a wall: at = impact point, n = the wall's outward normal (x, z).
  wall(at, n) {
    const m = new THREE.Mesh(PLANE, WALL_MAT);
    const nx = n ? n[0] : 0, nz = n ? n[1] : 1;
    m.position.set(at.x + nx * 0.03, at.y, at.z + nz * 0.03);
    m.rotation.y = Math.atan2(nx, nz);
    m.scale.set(1.5, 1.5, 1);
    m.renderOrder = 1;
    this._keep(m);
  }

  // Drops of blood spraying out from a point.
  burst(at, n, count = 26) {
    const g = new THREE.Group();
    const mat = withLighting(new THREE.MeshLambertMaterial({ color: 0x7a0808 }));
    const drops = [];
    for (let i = 0; i < count; i++) {
      const d = new THREE.Mesh(DROP_GEO, mat);
      g.add(d);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5);
      if (n) { v.x += n[0] * 1.2; v.z += n[1] * 1.2; }
      drops.push([d, v.normalize().multiplyScalar(2 + Math.random() * 3)]);
    }
    g.position.copy(at);
    const ay = at.y;
    this.scene.add(g);
    this.anim(900, (k) => {
      const t = k * 0.9;
      for (const [d, v] of drops) { d.position.set(v.x * t, Math.max(-ay + 0.02, v.y * t - 6 * t * t), v.z * t); d.scale.setScalar(1 - k * 0.5); }
    }, () => { this.scene.remove(g); mat.dispose(); });
  }

  anim(dur, fn, done) { this.anims.push({ t0: performance.now(), dur, fn, done }); }

  update(now) {
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i], k = Math.min(1, (now - a.t0) / a.dur);
      a.fn(k);
      if (k >= 1) { if (a.done) a.done(); this.anims.splice(i, 1); }
    }
  }

  // New round / new map: clean everything up.
  clear() {
    for (const o of this.items) {
      this.scene.remove(o);
      if (o.userData.avatar) o.userData.avatar.dispose(); // shares the player's paint: nothing to free
    }
    this.items = [];
    this.bodies.clear();
    for (const a of this.anims) if (a.done) a.done();
    this.anims = [];
  }
}
