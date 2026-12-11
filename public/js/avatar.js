// A player avatar: a paintable "bean" body with a face, little feet and two
// floating hands. It animates itself from how the player moves: feet step,
// the body bobs, squashes, leans into turns, breathes and blinks. The monster
// gets curved horns, back spikes and a snapping jaw full of teeth.
// The body texture is a small canvas that the paint booth draws on and that is
// sent to other players as a JPEG.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { blobMaterial } from './props.js';
import { withLighting } from './lighting.js';

export const PAINT_SIZE = 128;
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const BODY_R = 0.28, BODY_LEN = 1.0;
const BODY_H = BODY_LEN + BODY_R * 2;

export const bodyGeo = new THREE.CapsuleGeometry(BODY_R, BODY_LEN, 8, 20);

function tint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// Both eyes in one mesh (white + pupil + highlight) so blinking is one scale.
export const eyesGeo = mergeGeometries([-1, 1].flatMap((s) => [
  tint(new THREE.SphereGeometry(0.055, 14, 10).scale(1, 1.15, 0.6).translate(s * 0.095, 0, 0), 0xffffff),
  tint(new THREE.SphereGeometry(0.03, 10, 8).scale(1, 1.15, 0.6).translate(s * 0.095, -0.004, -0.03), 0x111111),
  tint(new THREE.SphereGeometry(0.01, 6, 4).translate(s * 0.095 + 0.012, 0.018, -0.05), 0xffffff),
]));
export const eyeMat = withLighting(new THREE.MeshBasicMaterial({ vertexColors: true }), false); // hider eyes go dark in the dark

const monsterEyeMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xff3a22 });

export const smileGeo = new THREE.TorusGeometry(0.045, 0.011, 5, 12, Math.PI).rotateZ(Math.PI).translate(0, -0.07, 0);
export const smileMat = withLighting(new THREE.MeshBasicMaterial({ color: 0x2a1a1a }), false);

// Feet: flattened ovals that step when you move.
export const footGeo = new THREE.SphereGeometry(0.085, 14, 9).scale(1, 0.55, 1.45).translate(0, 0.045, -0.02);
const handGeo = new THREE.SphereGeometry(0.07, 14, 10).scale(1, 0.85, 1.15);

// Monster parts
function hornGeo(s) {
  const g = new THREE.ConeGeometry(0.075, 0.38, 10, 8).translate(0, 0.19, 0).toNonIndexed();
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const base = new THREE.Color(0xe8dcc0), tip = new THREE.Color(0x3a2a22), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = y / 0.38;
    p.setX(i, p.getX(i) + s * t * t * 0.16); // curve outwards
    p.setZ(i, p.getZ(i) + t * t * 0.06);
    c.copy(base).lerp(tip, Math.pow(t, 2.5));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g.rotateZ(-s * 0.35).translate(s * 0.15, 0.17, -0.02);
}
const hornsGeo = mergeGeometries([hornGeo(-1), hornGeo(1)]);
const hornMat = withLighting(new THREE.MeshLambertMaterial({ vertexColors: true }));

const mouthGeo = (() => {
  const parts = [tint(new THREE.SphereGeometry(0.13, 16, 10).scale(1, 0.42, 0.35), 0x2a0507)];
  for (let i = 0; i < 6; i++) {
    const x = -0.09 + (i * 0.18) / 5;
    parts.push(tint(new THREE.ConeGeometry(0.016, 0.05, 5).rotateX(Math.PI).translate(x, 0.03, -0.035), 0xf4efe2));
  }
  for (let i = 0; i < 5; i++) {
    const x = -0.075 + (i * 0.15) / 4;
    parts.push(tint(new THREE.ConeGeometry(0.014, 0.04, 5).translate(x, -0.03, -0.035), 0xf4efe2));
  }
  return mergeGeometries(parts);
})();
const mouthMat = withLighting(new THREE.MeshBasicMaterial({ vertexColors: true }), false);

const spikesGeo = (() => {
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const y = 0.55 - i * 0.2, size = 0.9 - i * 0.08;
    const r = y > 0.5 ? Math.sqrt(Math.max(0, BODY_R * BODY_R - (y - 0.5) ** 2)) : BODY_R;
    parts.push(tint(new THREE.ConeGeometry(0.05 * size, 0.16 * size, 6).rotateX(Math.PI / 2 - 0.5).translate(0, y, r - 0.01), 0xffffff));
  }
  return mergeGeometries(parts);
})();
const spikeMat = withLighting(new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x2a0508 }));
const monsterMat = withLighting(new THREE.MeshLambertMaterial({ color: 0x4a0d14, emissive: 0x1a0000 }));

export class Avatar {
  constructor(isLocal = false) {
    this.isLocal = isLocal;
    this.role = 'lobby';
    this.width = 1;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = PAINT_SIZE;
    this.ctx = this.canvas.getContext('2d');
    this.ctx.fillStyle = '#e9e1cf';
    this.ctx.fillRect(0, 0, PAINT_SIZE, PAINT_SIZE);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = withLighting(new THREE.MeshLambertMaterial({ map: this.texture }));

    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const shadow = new THREE.Mesh(shadowGeo, blobMaterial());
    shadow.scale.setScalar(0.9);
    shadow.position.y = 0.04;
    this.bodyGroup.add(shadow);

    this.feet = [-1, 1].map((s) => {
      const f = new THREE.Mesh(footGeo, this.material);
      f.userData.side = s;
      this.bodyGroup.add(f);
      return f;
    });

    // everything above the feet leans as one, pivoting at the ground
    this.lean = new THREE.Group();
    this.bodyGroup.add(this.lean);
    this.body = new THREE.Mesh(bodyGeo, this.material);
    this.lean.add(this.body);
    this.spikes = new THREE.Mesh(spikesGeo, spikeMat);
    this.spikes.visible = false;
    this.body.add(this.spikes);

    this.headGroup = new THREE.Group();
    this.lean.add(this.headGroup);
    this.eyes = new THREE.Mesh(eyesGeo, eyeMat);
    this.headGroup.add(this.eyes);
    this.smile = new THREE.Mesh(smileGeo, smileMat);
    this.headGroup.add(this.smile);
    this.horns = new THREE.Mesh(hornsGeo, hornMat);
    this.horns.visible = false;
    this.headGroup.add(this.horns);
    this.mouth = new THREE.Mesh(mouthGeo, mouthMat);
    this.mouth.visible = false;
    this.headGroup.add(this.mouth);

    this.hands = [0, 1].map(() => {
      const h = new THREE.Mesh(handGeo, this.material);
      this.root.add(h);
      return h;
    });

    // animation state
    this.anim = { t: -1, px: 0, pz: 0, vx: 0, vz: 0, move: 0, phase: 0, blinkAt: 2 + Math.random() * 3, seed: Math.random() * 10 };

    // You never see your own body in first person - only your hands.
    if (isLocal) this.bodyGroup.visible = false;
  }

  setRole(role) {
    this.role = role;
    const m = role === 'monster';
    const skin = m ? monsterMat : this.material;
    this.body.material = skin;
    for (const f of this.feet) { f.material = skin; f.scale.setScalar(m ? 1.4 : 1); }
    for (const h of this.hands) {
      h.material = skin;
      h.scale.setScalar(m ? 1.45 : 1);
    }
    this.eyes.material = m ? monsterEyeMat : eyeMat;
    this.eyes.scale.set(m ? 1.4 : 1, m ? 0.8 : 1, 1);
    this.horns.visible = m;
    this.spikes.visible = m;
    this.mouth.visible = m;
    this.smile.visible = !m;
    this.width = m ? 1.25 : 1;
  }

  // Fade the player's skin (stealth after a radar ping). 1 = solid.
  setFade(a) {
    if (this.fade === a) return;
    this.fade = a;
    this.material.transparent = a < 1;
    this.material.opacity = a;
    this.material.depthWrite = a >= 1;
  }

  // head: world position of the player's head; yaw: facing; l/r: hand positions (or null);
  // feet: height of what they're standing on (crate, tree, tower...)
  setPose(head, yaw, l, r, feet = 0) {
    const a = this.anim;
    const now = performance.now() / 1000;
    const dt = a.t < 0 ? 0 : Math.min(0.1, now - a.t);
    if (a.t < 0 || Math.hypot(head.x - a.px, head.z - a.pz) > 3) { a.px = head.x; a.pz = head.z; } // first frame / teleport
    a.t = now;

    // velocity (smoothed) -> local forward / sideways speed
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10);
      a.vx += ((head.x - a.px) / dt - a.vx) * k;
      a.vz += ((head.z - a.pz) / dt - a.vz) * k;
    }
    a.px = head.x; a.pz = head.z;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const vf = -a.vx * sin - a.vz * cos;   // forward (avatar faces -z)
    const vs = a.vx * cos - a.vz * sin;    // right
    const speed = Math.hypot(a.vx, a.vz);
    a.move += (Math.min(1, speed / 1.8) - a.move) * Math.min(1, dt * 8);
    a.phase += dt * (3 + speed * 3.2) * (a.move > 0.04 ? 1 : 0);

    const h = Math.max(0.6, head.y - feet);
    const total = h + 0.14;
    const m = this.role === 'monster';
    this.bodyGroup.position.set(head.x, feet, head.z);
    this.bodyGroup.rotation.y = yaw;

    // breathing + walking bob / squash
    const breathe = Math.sin(now * (m ? 3.2 : 2.1) + a.seed) * (m ? 0.025 : 0.014);
    const step = Math.abs(Math.sin(a.phase));
    const squash = 1 - a.move * 0.05 * (1 - step) + breathe;
    this.body.scale.set(this.width * (1 + a.move * 0.03 * (1 - step) - breathe * 0.5), (total / BODY_H) * squash, this.width * (1 - breathe * 0.5));
    this.body.position.y = (total / 2) * squash;
    this.lean.position.y = step * 0.05 * a.move;
    const clamp = (v) => Math.max(-0.13, Math.min(0.13, v));
    this.lean.rotation.x += (clamp(-vf * 0.06) - this.lean.rotation.x) * Math.min(1, dt * 8);
    this.lean.rotation.z += (clamp(-vs * 0.06) - this.lean.rotation.z) * Math.min(1, dt * 8);
    this.headGroup.position.set(0, h - 0.1, 0);
    const surf = 0.278 * this.width; // body surface radius at face height
    this.eyes.position.set(0, m ? 0.02 : 0, -(surf - 0.014));
    this.smile.position.z = -(surf - 0.004);
    this.mouth.position.set(0, -0.12, -(surf - 0.012));

    // feet step in the direction you're moving
    const len = Math.hypot(vf, vs) || 1;
    const dz = -vf / len, dx = vs / len;
    const stride = 0.17 * a.move * (m ? 1.3 : 1);
    for (const f of this.feet) {
      const s = f.userData.side;
      const ph = s < 0 ? a.phase : a.phase + Math.PI;
      const sw = Math.sin(ph) * stride;
      f.position.set(s * 0.13 * this.width + dx * sw, Math.max(0, Math.cos(ph)) * 0.09 * a.move, 0.02 + dz * sw);
      f.rotation.x = -Math.max(0, Math.cos(ph)) * 0.4 * a.move;
    }

    // blink
    if (now > a.blinkAt + 0.13) a.blinkAt = now + 2 + Math.random() * 4;
    const blinking = now > a.blinkAt;
    this.eyes.scale.y = (m ? 0.8 : 1) * (blinking ? 0.12 : 1);

    // monster jaw snaps open now and then, wider when charging
    if (m) {
      const snap = Math.pow(Math.max(0, Math.sin(now * 1.4 + a.seed)), 6);
      this.mouth.scale.set(1.35, 0.7 + snap * 1.1 + a.move * 0.4, 1.2);
    }

    this.hands[0].visible = !!l;
    this.hands[1].visible = !!r;
    if (l) this.hands[0].position.copy(l);
    if (r) this.hands[1].position.copy(r);
    if (l || r) {
      for (const hd of this.hands) hd.rotation.y = yaw;
    }
  }

  loadPaint(dataURL) {
    const img = new Image();
    img.onload = () => {
      this.ctx.drawImage(img, 0, 0, PAINT_SIZE, PAINT_SIZE);
      this.texture.needsUpdate = true;
    };
    img.src = dataURL;
  }

  getPaint() {
    return this.canvas.toDataURL('image/jpeg', 0.85);
  }

  dispose() {
    this.texture.dispose();
    this.material.dispose();
  }
}

// A standing, still hider figure (used for the decoy dummy). The meshes that
// wear the player's paint are listed in userData.paintMeshes.
export function makeFigure(material) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, material);
  body.position.y = 0.87;
  body.scale.set(1, 1.12, 1);
  g.add(body);
  const eyes = new THREE.Mesh(eyesGeo, eyeMat);
  eyes.position.set(0, 1.5, -0.264);
  g.add(eyes);
  const smile = new THREE.Mesh(smileGeo, smileMat);
  smile.position.set(0, 1.5, -0.274);
  g.add(smile);
  const feet = [-1, 1].map((s) => {
    const f = new THREE.Mesh(footGeo, material);
    f.position.set(s * 0.13, 0, 0.02);
    g.add(f);
    return f;
  });
  g.userData.paintMeshes = [body, ...feet];
  return g;
}
