// A player avatar: a paintable monkey. Round body with a belly patch, a head
// with a face mask, muzzle and big ears, stretchy arms that reach to where your
// hands really are, short legs that step as you move, and a curly tail. The
// monster is a filthy grey plush horror with a huge jagged grin (see below).
//
// Paint: every furry part maps into its own corner of one small canvas (an
// "atlas"), so painting the head doesn't also paint the belly. The face colour
// ("skin", picked in the lobby) lives in a corner that the brush can't reach,
// so it travels to other players inside the same paint image.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { blobMaterial } from './props.js';
import { withLighting } from './lighting.js';

export const PAINT_SIZE = 128;
// Canvas pixel rectangles [x, y, w, h]
export const PAINT_RECTS = {
  body: [0, 0, 64, 64], head: [64, 0, 64, 48], ears: [64, 48, 64, 16],
  arms: [0, 64, 64, 32], legs: [0, 96, 64, 32], tail: [64, 64, 64, 48],
};
const SKIN_RECT = [64, 112, 32, 16], DARK_RECT = [96, 112, 32, 16];
export const PAINTABLE = Object.values(PAINT_RECTS);
export const DEFAULT_FUR = '#7a5230';
export const SKINS = ['#d9b48a', '#f0c8a0', '#e8a8a0', '#8a5a3a', '#4a3428', '#9a9a9a', '#8a9a5a', '#eeeeee'];
export const HATS = ['None', 'Cap', 'Party hat', 'Crown', 'Flower', 'Top hat', 'Propeller', 'Cowboy hat'];
export const EXTRAS = ['None', 'Sunglasses', 'Bow tie', 'Scarf', 'Headphones'];
export const DEFAULT_LOOK = { skin: 0, hat: 0, extra: 0 };
export function cleanLook(l) {
  const n = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : 0);
  return { skin: n(l && l.skin, SKINS.length), hat: n(l && l.hat, HATS.length), extra: n(l && l.extra, EXTRAS.length) };
}

// ------------------------------------------------------------ geometry helpers
// Map a geometry's own 0..1 uvs into a canvas rectangle.
function atlas(geo, [x, y, w, h]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const uv = g.attributes.uv;
  const u0 = x / PAINT_SIZE, u1 = (x + w) / PAINT_SIZE, v1 = 1 - y / PAINT_SIZE, v0 = 1 - (y + h) / PAINT_SIZE;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  return g;
}
// Every vertex samples the middle of one rectangle (a solid colour).
function solid(geo, [x, y, w, h]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const uv = g.attributes.uv, u = (x + w / 2) / PAINT_SIZE, v = 1 - (y + h / 2) / PAINT_SIZE;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  return g;
}
function tint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// Torso: a pear shape 1 unit tall (scaled to the player's height), with a belly patch.
const torsoGeo = (() => {
  const prof = [[0, 0], [0.16, 0.02], [0.25, 0.12], [0.28, 0.32], [0.26, 0.55], [0.21, 0.78], [0.14, 0.94], [0.08, 1.0], [0, 1.0]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const body = atlas(new THREE.LatheGeometry(prof, 18), PAINT_RECTS.body);
  // belly: a slightly puffed-out slice of the same shape, on the front (-z)
  const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (y <= prof[i].y) { const a = prof[i - 1], b = prof[i]; return a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y); } return 0; };
  const bp = [0.14, 0.2, 0.26, 0.32, 0.4, 0.48, 0.55, 0.62, 0.68].map((y) => new THREE.Vector2(rAt(y) * 1.045, y));
  const belly = solid(new THREE.LatheGeometry(bp, 10, Math.PI - 0.8, 1.6), SKIN_RECT);
  return mergeGeometries([body, belly]);
})();

// Head with ears, face mask, muzzle, nostrils and a smile (all one mesh).
const headGeo = (() => {
  const parts = [atlas(new THREE.SphereGeometry(0.2, 20, 14).scale(1.05, 0.98, 1), PAINT_RECTS.head)];
  for (const s of [-1, 1]) {
    parts.push(atlas(new THREE.SphereGeometry(0.085, 12, 8).scale(0.42, 1, 1).translate(s * 0.215, 0.01, 0.01), PAINT_RECTS.ears));
    parts.push(solid(new THREE.SphereGeometry(0.06, 10, 6).scale(0.3, 1, 1).translate(s * 0.236, 0.01, 0.0), SKIN_RECT));
    parts.push(solid(new THREE.SphereGeometry(0.085, 14, 10).scale(1, 1.05, 0.5).translate(s * 0.066, 0.035, -0.16), SKIN_RECT));
    parts.push(solid(new THREE.SphereGeometry(0.012, 6, 4).translate(s * 0.024, -0.035, -0.258), DARK_RECT));
  }
  parts.push(solid(new THREE.SphereGeometry(0.11, 16, 10).scale(1.12, 0.78, 0.75).translate(0, -0.055, -0.175), SKIN_RECT));
  parts.push(solid(new THREE.TorusGeometry(0.045, 0.009, 4, 12, Math.PI).rotateZ(Math.PI).translate(0, -0.075, -0.255), DARK_RECT));
  parts.push(atlas(new THREE.SphereGeometry(0.16, 14, 6, 0, Math.PI * 2, 0, 0.9).scale(1.2, 0.5, 0.9).translate(0, 0.06, -0.035), PAINT_RECTS.head)); // brow
  return mergeGeometries(parts);
})();

// Both eyes in one mesh (white + pupil + highlight) so blinking is one scale.
export const eyesGeo = mergeGeometries([-1, 1].flatMap((s) => [
  tint(new THREE.SphereGeometry(0.04, 12, 8).scale(1, 1.15, 0.6).translate(s * 0.066, 0, 0), 0xffffff),
  tint(new THREE.SphereGeometry(0.022, 10, 6).scale(1, 1.15, 0.6).translate(s * 0.066, -0.003, -0.02), 0x111111),
  tint(new THREE.SphereGeometry(0.008, 6, 4).translate(s * 0.066 + 0.009, 0.013, -0.035), 0xffffff),
]));
export const eyeMat = withLighting(new THREE.MeshBasicMaterial({ vertexColors: true }), false); // hider eyes go dark in the dark

// Limbs: unit-length (y 0..1) tubes, stretched between joints each frame.
const armGeo = atlas(new THREE.CylinderGeometry(0.045, 0.055, 1, 8, 1, true).translate(0, 0.5, 0), PAINT_RECTS.arms);
const legGeo = atlas(new THREE.CylinderGeometry(0.06, 0.07, 1, 8, 1, true).translate(0, 0.5, 0), PAINT_RECTS.legs);
// Monkey hands: a palm, four curled fingers and a thumb on the inside (side -1 = left hand).
// Fingers point forward (-z) so a hand turned to your facing reaches ahead.
const makeHand = (side) => {
  const parts = [new THREE.SphereGeometry(0.05, 10, 8).scale(1, 0.55, 1.05)];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.023, len = i === 0 || i === 3 ? 0.045 : 0.055;
    parts.push(new THREE.CapsuleGeometry(0.0125, len, 3, 6).rotateX(Math.PI / 2 - 0.35)
      .translate(x, -0.012, -0.05 - len / 2));
  }
  parts.push(new THREE.CapsuleGeometry(0.014, 0.04, 3, 6).rotateX(Math.PI / 2).rotateY(side * 0.9)
    .translate(-side * 0.045, -0.008, -0.02));
  return atlas(mergeGeometries(parts.map((g) => g.toNonIndexed())), PAINT_RECTS.arms);
};
const handGeos = [makeHand(-1), makeHand(1)];
export const footGeo = atlas(new THREE.SphereGeometry(0.08, 12, 8).scale(1, 0.55, 1.5).translate(0, 0.045, -0.03), PAINT_RECTS.legs);
const tailGeo = (() => {
  const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0, 0.02, 0.18], [0, 0.18, 0.36], [0, 0.42, 0.42], [0, 0.6, 0.32], [0, 0.6, 0.18], [0, 0.5, 0.15], [0, 0.45, 0.22]]
    .map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const g = new THREE.TubeGeometry(curve, 28, 0.032, 7, false);
  const r = g.attributes.position; // taper to the tip
  const n = 29, ring = 8;
  for (let i = 0; i < r.count; i++) {
    const t = Math.floor(i / ring) / (n - 1), k = 1 - t * 0.55, c = curve.getPointAt(Math.min(1, t));
    r.setXYZ(i, c.x + (r.getX(i) - c.x) * k, c.y + (r.getY(i) - c.y) * k, c.z + (r.getZ(i) - c.z) * k);
  }
  g.computeVertexNormals();
  return atlas(g, PAINT_RECTS.tail);
})();
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

// ------------------------------------------------------------ monster parts
// The monster: a filthy grey plush thing with a round head, little round ears, a
// dark sunken band where its eyes should be (two pinprick lights deep inside) and
// a huge gaping grin packed with jagged teeth. Its jaw drops open when it lunges.
const monsterTex = (() => {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#76716c';
  g.fillRect(0, 0, S, S);
  // matted fur: lots of short strokes, lighter and darker
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI, l = 3 + rnd() * 7, v = 80 + rnd() * 65 | 0;
    g.strokeStyle = `rgba(${v},${v - 3},${v - 6},${0.35 + rnd() * 0.4})`;
    g.lineWidth = 1 + rnd() * 1.5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  // grime
  for (let i = 0; i < 40; i++) {
    const x = rnd() * S, y = rnd() * S, r = 6 + rnd() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(40,34,30,0.35)'); gr.addColorStop(1, 'rgba(40,34,30,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // dark red stains with a few drips
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, r = 4 + rnd() * 14;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(92,8,10,0.85)'); gr.addColorStop(0.6, 'rgba(70,6,8,0.5)'); gr.addColorStop(1, 'rgba(60,5,6,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    if (rnd() < 0.4) { g.fillStyle = 'rgba(80,6,8,0.6)'; g.fillRect(x - 1, y, 2 + rnd() * 2, r * (1 + rnd() * 1.5)); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const monsterMat = withLighting(new THREE.MeshLambertMaterial({ map: monsterTex, emissive: 0x0c0707 }));

// Round head with small round ears up top (no monkey muzzle).
const monsterHeadGeo = (() => {
  const parts = [atlas(new THREE.SphereGeometry(0.205, 22, 16).scale(1.02, 1.0, 1), PAINT_RECTS.head)];
  for (const s of [-1, 1]) {
    parts.push(atlas(new THREE.SphereGeometry(0.075, 12, 8).scale(1, 1, 0.5).rotateZ(-s * 0.5).translate(s * 0.16, 0.13, 0.03), PAINT_RECTS.ears));
    parts.push(tint(new THREE.SphereGeometry(0.045, 10, 6).scale(1, 1, 0.3).rotateZ(-s * 0.5).translate(s * 0.163, 0.132, -0.003), 0x1c1414));
  }
  return mergeGeometries(parts.map((g) => { // vertex colours on everything (the fur parts get white = untinted)
    if (!g.attributes.color) { const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  }));
})();
const monsterHeadMat = withLighting(new THREE.MeshLambertMaterial({ map: monsterTex, vertexColors: true, emissive: 0x0c0707 }));

// Face parts are drawn flat (x, y = across / up the face, z = height above the
// skin) and then wrapped onto the front of the head sphere.
const FACE_R = 0.207;
function wrap(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = -p.getX(i), y = p.getY(i), h = p.getZ(i); // mirror x so faces keep their winding
    const bz = -Math.sqrt(Math.max(0.0004, FACE_R * FACE_R - x * x - y * y));
    const k = (FACE_R + h) / FACE_R;
    p.setXYZ(i, x * k, y * k, bz * k);
  }
  g.computeVertexNormals();
  return g;
}
function shade(geo, fn) { // vertex colours from position: fn(x, y) -> THREE.Color
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i)); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
// The grin: corners curl up toward the cheeks, the bottom hangs low.
const GRIN_W = 0.17;
const grinTop = (x) => -0.025 + 0.07 * (x / GRIN_W) ** 2;
const grinBot = (x) => -0.185 + 0.23 * (x / GRIN_W) ** 2;
function grinSheet(v0, v1, h, edge, deep) { // a patch of mouth from fraction v0 to v1 (top -> bottom)
  const N = 24, M = 8, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const x = -GRIN_W + (2 * GRIN_W * i) / N;
    for (let j = 0; j <= M; j++) {
      const v = v0 + ((v1 - v0) * j) / M, y = grinTop(x) + (grinBot(x) - grinTop(x)) * v;
      pos.push(x * 0.995, y, h);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * (M + 1) + j, b = a + M + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const cE = new THREE.Color(edge), cD = new THREE.Color(deep), c = new THREE.Color();
  return shade(g, (x, y) => { // darker toward the middle of the mouth = depth
    const t = (y - grinTop(x)) / Math.max(0.001, grinBot(x) - grinTop(x));
    return c.copy(cE).lerp(cD, Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * (1 - (x / GRIN_W) ** 4));
  });
}
function teethRow(top, rnd) {
  const parts = [], n = top ? 21 : 18;
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n, x = -GRIN_W * 0.9 + f * GRIN_W * 1.8;
    const mid = 1 - Math.abs(x / GRIN_W);
    const len = (0.022 + rnd() * 0.024) * (0.35 + mid * 0.8), r = 0.0075 + rnd() * 0.004;
    const y = (top ? grinTop(x) : grinBot(x)) + (top ? -0.004 : 0.004);
    const shadeT = 0.75 + rnd() * 0.25;
    const col = new THREE.Color(0xeae0c6).multiplyScalar(shadeT).lerp(new THREE.Color(0x8a6a3a), rnd() * 0.3);
    const tooth = tint(new THREE.ConeGeometry(r, len, 4).rotateY(rnd()).rotateX(top ? Math.PI : 0)
      .rotateZ((rnd() - 0.5) * 0.45 + (top ? 1 : -1) * x * 0.7) // jagged, and fanning with the curve
      .translate(x, y + (top ? -len / 2 : len / 2), 0.012), col.getHex());
    parts.push(tooth);
  }
  return parts;
}
const monsterFaceGeo = (() => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const parts = [];
  // the sunken eye band: a rough, smudged dark patch across the upper face with
  // two deeper hollows in it (no cartoon eyes: just shadow)
  const band = [[0, 0.06, 0.125, 0.042, 0x2a2220], [0.045, 0.082, 0.07, 0.03, 0x231c1a], [-0.055, 0.08, 0.065, 0.028, 0x2a2220],
    [0.1, 0.052, 0.04, 0.035, 0x2e2522], [-0.1, 0.05, 0.04, 0.036, 0x261e1c], [0, 0.04, 0.07, 0.025, 0x1e1716]];
  band.forEach(([x, y, w, h, c], i) => parts.push(tint(new THREE.CircleGeometry(1, 22).scale(w, h, 1).rotateZ((rnd() - 0.5) * 0.3).translate(x, y, 0.003 + i * 0.0004), c)));
  for (const s of [-1, 1]) {
    parts.push(tint(new THREE.CircleGeometry(0.032, 18).scale(1.15, 0.75, 1).rotateZ(s * 0.25).translate(s * 0.066, 0.06, 0.0062), 0x120c0b));
    parts.push(tint(new THREE.CircleGeometry(0.018, 14).scale(1.1, 0.7, 1).translate(s * 0.066, 0.058, 0.0066), 0x040202));
  }
  // mouth: lips, the inside, the tongue and two rows of teeth
  parts.push(grinSheet(-0.08, 1.08, 0.002, 0x3a1214, 0x3a1214));
  parts.push(grinSheet(0, 0.62, 0.004, 0x6a0c0e, 0x0a0102));
  parts.push(...teethRow(true, rnd));
  return mergeGeometries(parts.map(wrap));
})();
// the lower jaw (drops open): lower inside, tongue, bottom teeth
const monsterJawGeo = (() => {
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const parts = [grinSheet(0.45, 1.0, 0.005, 0x6a0c0e, 0x0a0102)];
  parts.push(tint(new THREE.SphereGeometry(0.06, 12, 8).scale(1.1, 0.45, 0.3).translate(0, -0.115, 0.008), 0x7a2226));
  parts.push(...teethRow(false, rnd));
  return mergeGeometries(parts.map(wrap));
})();
const monsterFaceMat = withLighting(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x080404 }));
// two pinprick lights deep in the sockets
const monsterEyesGeo = wrap(mergeGeometries([-1, 1].map((s) => tint(new THREE.SphereGeometry(0.0045, 6, 4).translate(s * 0.066, 0.058, 0.006), 0xffffff))));
const monsterEyeMat = new THREE.MeshBasicMaterial({ color: 0xd8200e });

// ------------------------------------------------------------ hats + extras (vertex-coloured)
const accMat = withLighting(new THREE.MeshLambertMaterial({ vertexColors: true }));

// ---- monster shop gear
// Hammer hand: held in the right hand, pointing where the fingers point (-z). Sizes are
// before the monster's 1.6x hand scale.
const hammerGeo = mergeGeometries([
  tint(new THREE.CylinderGeometry(0.018, 0.022, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, -0.14), 0x7a5230),  // handle
  tint(new THREE.CylinderGeometry(0.026, 0.026, 0.07, 8).rotateX(Math.PI / 2).translate(0, 0, 0.0), 0x3a2414),    // grip
  tint(new THREE.BoxGeometry(0.17, 0.09, 0.09).translate(0, 0, -0.3), 0x8e98a2),                            // head
  tint(new THREE.CylinderGeometry(0.047, 0.047, 0.03, 12).rotateZ(Math.PI / 2).translate(0.1, 0, -0.3), 0xb8c2cc), // striking face
  tint(new THREE.SphereGeometry(0.02, 6, 4).translate(0.105, 0.025, -0.28), 0x7a1010),                         // blood
]);
// Chainsaw hand: held in the right hand like the hammer, the engine in your fist and the bar
// pointing where the fingers point (-z). Sizes are before the monster's 1.6x hand scale.
const sawBarGeo = mergeGeometries([
  tint(new THREE.BoxGeometry(0.02, 0.055, 0.3).translate(0, 0, -0.22), 0xb8c0c8),                                // bar
  tint(new THREE.CylinderGeometry(0.0275, 0.0275, 0.02, 14).rotateZ(Math.PI / 2).translate(0, 0, -0.37), 0xb8c0c8), // rounded tip
  tint(new THREE.BoxGeometry(0.09, 0.09, 0.13).translate(0, 0.01, 0.0), 0xe07b1a),                                // engine
  tint(new THREE.BoxGeometry(0.03, 0.03, 0.09).translate(0, 0.07, 0.0), 0x2a2a2a),                                // top handle
  tint(new THREE.CylinderGeometry(0.028, 0.028, 0.1, 10).rotateZ(Math.PI / 2).translate(0, 0, 0.06), 0x2a2a2a),  // pull cord housing
]);
// Points along the weapon (hand space) that hit things: the hammer's head, the saw's bar.
export const HAMMER_TIP = [new THREE.Vector3(0, 0, -0.3)];
export const SAW_TIPS = [new THREE.Vector3(0, 0, -0.13), new THREE.Vector3(0, 0, -0.25), new THREE.Vector3(0, 0, -0.37)];
// The chain: teeth along the top and bottom edges (slides along to look like it's running)
const SAW_PITCH = 0.025;
const sawChainGeo = (() => {
  const parts = [];
  for (let i = 0; i < 12; i++) {
    const z = -0.08 - i * SAW_PITCH;
    for (const s of [1, -1]) parts.push(tint(new THREE.ConeGeometry(0.008, 0.02, 4).rotateX(s > 0 ? 0 : Math.PI).translate(0, s * 0.032, z), 0x3a3a3a));
  }
  return mergeGeometries(parts);
})();
const HAT_GEO = [
  null,
  () => mergeGeometries([ // cap
    tint(new THREE.SphereGeometry(0.205, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 0.75, 1), 0xd9302a),
    tint(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 16, 1, false, Math.PI / 2, Math.PI).scale(1, 1, 1.1).translate(0, 0.005, -0.16), 0xd9302a),
    tint(new THREE.SphereGeometry(0.02, 6, 4).translate(0, 0.155, 0), 0xffffff),
  ]).translate(0, 0.06, 0),
  () => { // party hat
    const g = tint(new THREE.ConeGeometry(0.11, 0.3, 16, 6, true).translate(0, 0.15, 0), 0x3a8ad9);
    const p = g.attributes.position, col = g.attributes.color, a = new THREE.Color(0xf2c23a);
    for (let i = 0; i < p.count; i++) if (Math.floor((p.getY(i) + 0.02) / 0.06) % 2) col.setXYZ(i, a.r, a.g, a.b);
    return mergeGeometries([g, tint(new THREE.SphereGeometry(0.035, 8, 6).translate(0, 0.31, 0), 0xe0457a)]).rotateZ(0.15).translate(0.02, 0.16, 0);
  },
  () => { // crown
    const parts = [tint(new THREE.CylinderGeometry(0.15, 0.14, 0.08, 18, 1, true), 0xe0b030)];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; parts.push(tint(new THREE.ConeGeometry(0.03, 0.08, 4).translate(Math.cos(a) * 0.145, 0.07, Math.sin(a) * 0.145), 0xe0b030)); }
    parts.push(tint(new THREE.SphereGeometry(0.02, 6, 4).translate(0, 0.01, -0.15), 0xd02a4a));
    return mergeGeometries(parts).translate(0, 0.2, 0);
  },
  () => { // flower
    const parts = [tint(new THREE.SphereGeometry(0.03, 8, 6), 0xf2d33a)];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; parts.push(tint(new THREE.SphereGeometry(0.035, 8, 6).scale(1, 0.4, 1).translate(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), 0xe86fa8)); }
    return mergeGeometries(parts).rotateZ(0.7).translate(0.15, 0.15, -0.05);
  },
  () => mergeGeometries([ // top hat
    tint(new THREE.CylinderGeometry(0.12, 0.12, 0.24, 18).translate(0, 0.12, 0), 0x1a1a1e),
    tint(new THREE.CylinderGeometry(0.2, 0.2, 0.015, 20), 0x1a1a1e),
    tint(new THREE.CylinderGeometry(0.123, 0.123, 0.04, 18).translate(0, 0.03, 0), 0xa0202a),
  ]).translate(0, 0.17, 0),
  () => { // propeller beanie
    const parts = [
      tint(new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.04, 0.7, 1.02), 0x3a6fd9),
      tint(new THREE.CylinderGeometry(0.01, 0.01, 0.06, 5).translate(0, 0.16, 0), 0x333333),
    ];
    for (const s of [-1, 1]) parts.push(tint(new THREE.BoxGeometry(0.16, 0.008, 0.035).translate(s * 0.08, 0.19, 0), s > 0 ? 0xd9302a : 0xf2c23a));
    return mergeGeometries(parts).translate(0, 0.06, 0);
  },
  () => mergeGeometries([ // cowboy hat
    tint(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 16).translate(0, 0.07, 0), 0x8a5a2a),
    tint(new THREE.TorusGeometry(0.2, 0.04, 5, 20).rotateX(Math.PI / 2).scale(1, 0.4, 1.1), 0x8a5a2a),
    tint(new THREE.CylinderGeometry(0.2, 0.2, 0.012, 20).scale(1, 1, 1.1), 0x8a5a2a),
    tint(new THREE.CylinderGeometry(0.142, 0.142, 0.03, 16).translate(0, 0.02, 0), 0x3a2410),
  ]).translate(0, 0.17, 0),
];
const EXTRA_GEO = [
  null,
  () => mergeGeometries([ // sunglasses (on the face)
    ...[-1, 1].map((s) => tint(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 14).rotateX(Math.PI / 2).translate(s * 0.066, 0.035, -0.215), 0x111111)),
    tint(new THREE.BoxGeometry(0.05, 0.012, 0.012).translate(0, 0.045, -0.218), 0x111111),
    ...[-1, 1].map((s) => tint(new THREE.BoxGeometry(0.012, 0.012, 0.2).translate(s * 0.2, 0.04, -0.11), 0x111111)),
  ]),
  () => mergeGeometries([ // bow tie (under the chin)
    ...[-1, 1].map((s) => tint(new THREE.ConeGeometry(0.045, 0.08, 4).rotateZ(s * Math.PI / 2).translate(s * 0.04, 0, 0), 0xd9302a)),
    tint(new THREE.SphereGeometry(0.02, 6, 4), 0xa0202a),
  ]).translate(0, -0.2, -0.16),
  () => mergeGeometries([ // scarf
    tint(new THREE.TorusGeometry(0.15, 0.045, 6, 18).rotateX(Math.PI / 2), 0xd9302a),
    tint(new THREE.BoxGeometry(0.08, 0.22, 0.03).translate(0.06, -0.12, -0.16), 0xd9302a),
  ]).translate(0, -0.2, 0),
  () => mergeGeometries([ // headphones
    tint(new THREE.TorusGeometry(0.215, 0.018, 5, 20, Math.PI), 0x222222),
    ...[-1, 1].map((s) => tint(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 14).rotateZ(Math.PI / 2).translate(s * 0.225, 0, 0), 0x3a6fd9)),
  ]).translate(0, 0.02, 0.01),
];
const accCache = new Map();
function accGeo(list, i) {
  if (!list[i]) return null;
  const key = (list === HAT_GEO ? 'h' : 'e') + i;
  if (!accCache.has(key)) accCache.set(key, list[i]());
  return accCache.get(key);
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
// Point a unit-length limb from a to b (both in the limb's parent space).
function stretch(mesh, a, b) {
  _w.subVectors(b, a);
  const len = Math.max(0.01, _w.length());
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(_up, _w.divideScalar(len));
  mesh.scale.set(1, len, 1);
}

export class Avatar {
  // opts.material: share another avatar's paint (decoys + the paint booth mannequin)
  constructor(isLocal = false, opts = {}) {
    this.isLocal = isLocal;
    this.role = 'lobby';
    this.width = 1;
    this.look = { ...DEFAULT_LOOK };

    if (opts.material) {
      this.material = opts.material;
      this.shared = true;
    } else {
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.canvas.height = PAINT_SIZE;
      this.ctx = this.canvas.getContext('2d');
      this.ctx.fillStyle = DEFAULT_FUR;
      this.ctx.fillRect(0, 0, PAINT_SIZE, PAINT_SIZE);
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.material = withLighting(new THREE.MeshLambertMaterial({ map: this.texture }));
      this.applySkin();
    }

    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);
    const shadow = new THREE.Mesh(shadowGeo, blobMaterial());
    shadow.scale.setScalar(0.9);
    shadow.position.y = 0.04;
    this.bodyGroup.add(shadow);

    const m = this.material;
    this.paintMeshes = [];
    const pm = (geo, parent) => { const x = new THREE.Mesh(geo, m); parent.add(x); this.paintMeshes.push(x); return x; };
    this.feet = [-1, 1].map((s) => { const f = pm(footGeo, this.bodyGroup); f.userData.side = s; return f; });
    // everything above the feet leans as one, pivoting at the ground
    this.lean = new THREE.Group();
    this.bodyGroup.add(this.lean);
    this.body = pm(torsoGeo, this.lean);
    this.legs = [-1, 1].map(() => pm(legGeo, this.bodyGroup));
    this.tail = pm(tailGeo, this.lean);

    this.headGroup = new THREE.Group();
    this.lean.add(this.headGroup);
    this.head = pm(headGeo, this.headGroup);
    this.eyes = new THREE.Mesh(eyesGeo, eyeMat);
    this.eyes.position.set(0, 0.035, -0.2);
    this.headGroup.add(this.eyes);
    // monster face (hidden unless this avatar is the monster)
    this.monsterFace = new THREE.Mesh(monsterFaceGeo, monsterFaceMat);
    this.jaw = new THREE.Mesh(monsterJawGeo, monsterFaceMat);
    this.monsterEyes = new THREE.Mesh(monsterEyesGeo, monsterEyeMat);
    for (const x of [this.monsterFace, this.jaw, this.monsterEyes]) { x.visible = false; this.headGroup.add(x); }
    this.hat = new THREE.Mesh(new THREE.BufferGeometry(), accMat);
    this.hat.visible = false;
    this.headGroup.add(this.hat);
    this.extra = new THREE.Mesh(new THREE.BufferGeometry(), accMat);
    this.extra.visible = false;
    this.headGroup.add(this.extra);

    // arms + hands live in root space (hands go where the real hands are)
    this.arms = [0, 1].map(() => pm(armGeo, this.root));
    this.hands = [0, 1].map((i) => pm(handGeos[i], this.root));
    // monster shop gear (shown only while this player is the monster)
    this.gear = 0;
    this.hammer = new THREE.Mesh(hammerGeo, accMat);
    this.hammer.visible = false;
    this.hands[1].add(this.hammer);
    this.saw = new THREE.Group();
    this.saw.add(new THREE.Mesh(sawBarGeo, accMat));
    this.sawChain = new THREE.Mesh(sawChainGeo, accMat);
    this.saw.add(this.sawChain);
    this.saw.visible = false;
    this.sawOn = false; // running (the trigger is held)
    this.hands[1].add(this.saw);

    this.anim = { t: -1, px: 0, pz: 0, vx: 0, vz: 0, move: 0, phase: 0, blinkAt: 2 + Math.random() * 3, seed: Math.random() * 10 };
    // You never see your own body in first person - only your hands.
    if (isLocal) { this.bodyGroup.visible = false; for (const a of this.arms) a.visible = false; this.armsHidden = true; }
  }

  // Face colour lives in the paint canvas (in a corner the brush can't reach).
  applySkin() {
    if (!this.ctx) return;
    this.ctx.fillStyle = SKINS[this.look.skin] || SKINS[0];
    this.ctx.fillRect(...SKIN_RECT);
    this.ctx.fillStyle = '#2a1a1a';
    this.ctx.fillRect(...DARK_RECT);
    this.texture.needsUpdate = true;
  }

  setLook(look) {
    const l = cleanLook(look);
    const skinChanged = l.skin !== this.look.skin;
    this.look = l;
    if (skinChanged) this.applySkin();
    this.updateAccessories();
  }

  updateAccessories() {
    const mon = this.role === 'monster';
    const h = accGeo(HAT_GEO, this.look.hat), e = accGeo(EXTRA_GEO, this.look.extra);
    if (h) this.hat.geometry = h;
    if (e) this.extra.geometry = e;
    this.hat.visible = !!h && !mon;
    this.extra.visible = !!e && !mon;
  }

  setRole(role) {
    this.role = role;
    const m = role === 'monster';
    const skin = m ? monsterMat : this.material;
    for (const x of this.paintMeshes) x.material = skin;
    this.head.geometry = m ? monsterHeadGeo : headGeo;
    this.head.material = m ? monsterHeadMat : this.material;
    this.tail.visible = !m;
    for (const f of this.feet) f.scale.setScalar(m ? 1.4 : 1);
    for (const h of this.hands) h.scale.setScalar(m ? 1.6 : 1);
    this.eyes.visible = !m;
    this.headGroup.scale.setScalar(m ? 1.3 : 1);
    this.monsterFace.visible = this.jaw.visible = this.monsterEyes.visible = m;
    this.width = m ? 1.35 : 1;
    this.updateAccessories();
    this.setGear(this.gear);
  }

  // Monster shop gear that is turned on (bits: 1 hammer hand, 2 chainsaw hand). Only the monster shows it.
  setGear(mask) {
    this.gear = mask | 0;
    const m = this.role === 'monster';
    this.hammer.visible = m && !!(this.gear & 1);
    this.saw.visible = m && !!(this.gear & 2);
  }

  // Which limbs are still on (bits: 1 left arm, 2 right arm, 4 left leg, 8 right leg).
  setLimbs(mask = 15) {
    this.limbs = mask;
    for (let i = 0; i < 2; i++) {
      const leg = !!(mask & (4 << i)) && !this.legless;
      this.legs[i].visible = leg;
      this.feet[i].visible = leg;
    }
  }
  // VR players have no legs (they move with their arms); desktop / phone players do.
  setLegless(on) {
    on = !!on;
    if (this.legless === on) return;
    this.legless = on;
    this.setLimbs(this.limbs == null ? 15 : this.limbs);
  }
  hasArm(i) { return this.limbs == null || !!(this.limbs & (1 << i)); }

  // A copy of one body part ('armL', 'armR', 'legL', 'legR' or 'head') where it is
  // right now, in world space, ready to fly off. Shares geometry + paint.
  detach(part) {
    this.root.updateMatrixWorld(true);
    const src = part === 'head' ? [this.headGroup]
      : part === 'armL' ? [this.arms[0], this.hands[0]] : part === 'armR' ? [this.arms[1], this.hands[1]]
      : part === 'legL' ? [this.legs[0], this.feet[0]] : [this.legs[1], this.feet[1]];
    const g = new THREE.Group();
    const centre = new THREE.Vector3();
    src[src.length - 1].getWorldPosition(centre);
    if (part !== 'head') centre.lerp(src[0].getWorldPosition(new THREE.Vector3()), 0.5);
    g.position.copy(centre);
    for (const m of src) {
      const c = part === 'head' ? m.clone(true) : new THREE.Mesh(m.geometry, m.material);
      m.matrixWorld.decompose(c.position, c.quaternion, c.scale);
      c.position.sub(centre);
      c.visible = true;
      c.traverse((o) => { o.visible = o.visible || o === c; });
      g.add(c);
    }
    if (part === 'head') { // the hat + accessory fly with it (only if they were on)
      const h = g.children[0];
      h.traverse((o) => { if (o.userData.bubble) o.visible = false; });
    }
    g.userData.keep = true; // shares the avatar's geometry + material: don't dispose
    return g;
  }

  // Fade the player's skin (stealth / cloak). 1 = solid.
  setFade(a) {
    if (this.fade === a) return;
    this.fade = a;
    this.material.transparent = a < 1;
    this.material.opacity = a;
    this.material.depthWrite = a >= 1;
  }

  // head: world position of the player's head (eyes); yaw: facing; l/r: hand
  // positions (or null); feet: height of what they're standing on
  setPose(head, yaw, l, r, feet = 0) {
    const a = this.anim;
    const now = performance.now() / 1000;
    const dt = a.t < 0 ? 0 : Math.min(0.1, now - a.t);
    if (a.t < 0 || Math.hypot(head.x - a.px, head.z - a.pz) > 3) { a.px = head.x; a.pz = head.z; } // first frame / teleport
    a.t = now;
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10);
      a.vx += ((head.x - a.px) / dt - a.vx) * k;
      a.vz += ((head.z - a.pz) / dt - a.vz) * k;
    }
    a.px = head.x; a.pz = head.z;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const vf = -a.vx * sin - a.vz * cos; // forward (avatar faces -z)
    const vs = a.vx * cos - a.vz * sin;  // right
    const speed = Math.hypot(a.vx, a.vz);
    a.move += (Math.min(1, speed / 1.8) - a.move) * Math.min(1, dt * 8);
    a.phase += dt * (3 + speed * 3.2) * (a.move > 0.04 ? 1 : 0);

    const m = this.role === 'monster', W = this.width;
    const h = Math.max(0.6, head.y - feet);           // eye height above the feet
    // no legs: the body hangs just under the head, like a big furry bell
    const hip = this.legless ? Math.max(0.05, h - (m ? 0.75 : 0.62)) : Math.min(0.42, h * 0.28) * (m ? 1.1 : 1);
    const shoulder = h - 0.26 * (m ? 1.15 : 1);
    this.bodyGroup.position.set(head.x, feet, head.z);
    this.bodyGroup.rotation.y = yaw;

    // breathing + walking bob / squash
    const breathe = Math.sin(now * (m ? 3.2 : 2.1) + a.seed) * (m ? 0.025 : 0.014);
    const step = Math.abs(Math.sin(a.phase));
    const bob = step * 0.04 * a.move;
    const tH = shoulder + 0.1 - (hip - 0.05);
    this.body.position.y = hip - 0.05;
    this.body.scale.set(W * (1 + a.move * 0.03 * (1 - step) - breathe * 0.5), tH * (1 + breathe), W * (1.05 - breathe * 0.5));
    this.lean.position.y = bob;
    const clamp = (v) => Math.max(-0.13, Math.min(0.13, v));
    this.lean.rotation.x += (clamp(-vf * 0.06) - this.lean.rotation.x) * Math.min(1, dt * 8);
    this.lean.rotation.z += (clamp(-vs * 0.06) - this.lean.rotation.z) * Math.min(1, dt * 8);
    this.headGroup.position.set(0, h - 0.035 - bob, 0);
    this.headGroup.rotation.z = Math.sin(now * 1.3 + a.seed) * 0.03;
    // tail: swishes, more when running
    this.tail.position.set(0, hip + 0.05, 0.2 * W);
    this.tail.rotation.set(-0.1 - a.move * 0.4, Math.sin(now * 1.7 + a.seed) * (0.25 + a.move * 0.3), Math.sin(now * 2.3 + a.seed) * 0.12);
    this.tail.scale.setScalar(m ? 1.25 : 1);

    // feet step in the direction you're moving; legs reach from the hips to the feet
    const len = Math.hypot(vf, vs) || 1;
    const dz = -vf / len, dx = vs / len;
    const stride = 0.17 * a.move * (m ? 1.3 : 1);
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], s = f.userData.side;
      const ph = s < 0 ? a.phase : a.phase + Math.PI;
      const sw = Math.sin(ph) * stride;
      f.position.set(s * 0.12 * W + dx * sw, Math.max(0, Math.cos(ph)) * 0.09 * a.move, 0.02 + dz * sw);
      f.rotation.x = -Math.max(0, Math.cos(ph)) * 0.4 * a.move;
      _v.set(s * 0.11 * W, hip + bob, 0.0);
      _f.set(f.position.x, f.position.y + 0.05, f.position.z);
      stretch(this.legs[i], _f, _v);
      this.legs[i].scale.x = this.legs[i].scale.z = m ? 1.5 : 1;
    }

    // blink
    if (now > a.blinkAt + 0.13) a.blinkAt = now + 2 + Math.random() * 4;
    this.eyes.scale.y = now > a.blinkAt ? 0.12 : 1;
    // monster: the jaw hangs open, gapes wider now and then and when it charges;
    // the pinprick eyes flicker
    if (m) {
      const snap = Math.pow(Math.max(0, Math.sin(now * 1.4 + a.seed)), 6);
      this.jaw.rotation.x = -(0.04 + snap * 0.12 + a.move * 0.1);
      this.monsterEyes.visible = Math.sin(now * 23 + a.seed * 5) > -0.92;
    }
    if (this.saw.visible) { // running: the chain runs and the whole saw buzzes
      const on = this.sawOn;
      this.sawChain.position.z = on ? -((now * 1.6) % SAW_PITCH) : 0;
      this.saw.position.x = on ? Math.sin(now * 90) * 0.003 : 0;
      this.saw.position.y = on ? Math.sin(now * 77) * 0.003 : 0;
    }

    // hands + arms (shoulder -> hand, in root space)
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const p = i === 0 ? l : r, hand = this.hands[i], arm = this.arms[i];
      hand.visible = !!p && this.hasArm(i);
      arm.visible = hand.visible && !this.armsHidden;
      if (!p) continue;
      this.root.worldToLocal(hand.position.copy(p));
      hand.rotation.y = yaw;
      if (arm.visible) {
        _v.set((i === 0 ? -0.22 : 0.22) * W, shoulder, 0);
        this.lean.localToWorld(_v);
        this.root.worldToLocal(_v);
        stretch(arm, _v, hand.position);
        arm.scale.x = arm.scale.z = m ? 1.6 : 1;
      }
    }
  }

  loadPaint(dataURL) {
    if (!this.ctx) return;
    const img = new Image();
    img.onload = () => {
      this.ctx.drawImage(img, 0, 0, PAINT_SIZE, PAINT_SIZE);
      if (this.isLocal) this.applySkin(); // older saved paint had no face corner
      this.texture.needsUpdate = true;
    };
    img.src = dataURL;
  }

  getPaint() {
    return this.canvas.toDataURL('image/jpeg', 0.85);
  }

  dispose() {
    if (this.shared) return;
    this.texture.dispose();
    this.material.dispose();
  }
}

// A standing, still monkey (the decoy dummy and the paint booth mannequin).
// Its paint-wearing meshes are listed in userData.paintMeshes; userData.setLook
// puts on someone's hat and accessory.
const _head = new THREE.Vector3(), _l = new THREE.Vector3(), _r = new THREE.Vector3();
export function makeFigure(material) {
  const av = new Avatar(false, { material });
  _head.set(0, 1.5, 0);
  _l.set(-0.34, 0.75, -0.05);
  _r.set(0.34, 0.75, -0.05);
  av.anim.blinkAt = 1e9;
  av.setPose(_head, 0, _l, _r, 0);
  const g = av.root;
  g.userData.paintMeshes = av.paintMeshes;
  g.userData.setLook = (look) => av.setLook(look);
  g.userData.avatar = av;
  return g;
}
