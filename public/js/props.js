// Shared colours, materials, surface textures and prop models. The world and
// the pick-up disguises both build from these, so a disguise looks EXACTLY like
// the real crates / hay / barrels / bushes on the map.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patchLighting } from './lighting.js';

export const COLORS = {
  grass: 0x4f8a3a, bushA: 0x2e6128, bushB: 0x3c7d32, bushC: 0x5a8a2e, leaf: 0x2f6b2a,
  bark: 0x6b4a2b, dirt: 0x9b7b52, crate: 0x8b5e34, crateDark: 0x6e4826, wood: 0x7a5a3a,
  barn: 0xa8322d, roof: 0x4a3f38, hay: 0xd9b84a, rock: 0x8a8a85, stone: 0x9a9a92,
  shed: 0x3f6fb5, water: 0x3d6fa8, white: 0xeeeeee, black: 0x222222, fence: 0x8a6f52,
  red: 0xd94a3a, blue: 0x3a6fd9, yellow: 0xf0c93a, purple: 0x8a4fc2, orange: 0xf08a3a, pink: 0xe86fa8,
  barrel: 0x8a5a2b, iron: 0x3a3a3a, corn: 0x9fb04a, pumpkin: 0xe07b26, lily: 0x4d8a3a,
  tractor: 0xc23b2b, burlap: 0xc8a86a, plaid: 0xa33b2b, lamp: 0x2f2f2f, mushroom: 0xc8302a,
  twine: 0x9a7a3a, glass: 0x2a3440, pine: 0x2c5a2a, hollow: 0x1f3d24, moss: 0x55663a,
  hedge: 0x2d5e27, tarp: 0x3f5f86, tarpGreen: 0x5a6a3a, sunPetal: 0xf2b51c, sunSeed: 0x4a2e14, rust: 0x8a4a2a,
  caveRock: 0x6a655c, pallet: 0xb08d5a, tallGrass: 0x6f8f3a,
  // jungle
  templeStone: 0x9a9172, templeDark: 0x6f6a55, jungleLeaf: 0x2c7a33, fern: 0x3f9a3c, palm: 0x4f9a35, vine: 0x356f2c,
  mud: 0x6e5638, bamboo: 0x9cae4a, gold: 0xd9a92a, flower: 0xe0457a, river: 0x2f8a8f, banana: 0xf2d33a,
  // snow
  snow: 0xf2f6fa, snowShade: 0xd2dde8, ice: 0xa8d8ee, cabin: 0x7a4a2e, cabinDark: 0x5a341f, redRoof: 0x8a2f2a,
  carrot: 0xf07a20, snowPine: 0x2a5a3a,
};

// ------------------------------------------------------------------ noise
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
export const fbm3 = (x, y, z) => noise3(x, y, z) * 0.6 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.1;

// Make a geometry "organic": push every vertex in/out along its direction from
// the centre with smooth noise, then recompute smooth normals.
export function organic(geo, amp, freq = 1.4, seed = 0, flattenBelow = null) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const len = v.length() || 1;
    const n = fbm3(v.x * freq + seed * 7.1, v.y * freq + seed * 3.3, v.z * freq - seed * 5.7) - 0.5;
    v.multiplyScalar(1 + (n * 2 * amp) / len);
    if (flattenBelow != null && v.y < flattenBelow) v.y = flattenBelow + (v.y - flattenBelow) * 0.15;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Non-indexed geometry with exactly position/normal/uv (so anything can be merged).
export function clean(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
export const mergeClean = (list) => mergeGeometries(list.map(clean));

// ------------------------------------------------------------------ surface detail textures
// Greyscale canvases multiplied over each colour, mapped in world space so a
// 12 m barn wall gets planks at the right size instead of one stretched texture.
const TEX = 256;
function makeCanvas(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d');
  let s = 1234567;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  draw(g, r);
  // normalise so the average brightness is 1 (colour sampling stays accurate)
  const d = g.getImageData(0, 0, TEX, TEX).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i];
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return { tex, gain: (255 * TEX * TEX) / sum };
}
const grey = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;
function speckle(g, r, n, size, lo, hi, alpha = 1) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    g.fillStyle = grey(lo + r() * (hi - lo));
    const w = size * (0.5 + r());
    g.fillRect(r() * TEX, r() * TEX, w, w);
  }
  g.globalAlpha = 1;
}
const DRAW = {
  plank(g, r) { // horizontal boards with grain + seams
    const rows = 8, h = TEX / rows;
    for (let i = 0; i < rows; i++) {
      g.fillStyle = grey(205 + r() * 40);
      g.fillRect(0, i * h, TEX, h);
      for (let k = 0; k < 14; k++) {
        g.fillStyle = grey(170 + r() * 50);
        g.fillRect(0, i * h + r() * h, TEX, 1 + r() * 1.5);
      }
      g.fillStyle = grey(120);
      g.fillRect(0, i * h, TEX, 2);
      const joint = r() * TEX;
      g.fillRect(joint, i * h, 2, h);
      g.fillStyle = grey(140);
      g.beginPath(); g.arc(r() * TEX, i * h + h / 2, 2 + r() * 2, 0, 7); g.fill();
    }
  },
  stave(g, r) { DRAW.plank(g, r); },          // drawn rotated below
  shingle(g, r) {
    const rows = 8, h = TEX / rows, w = TEX / 6;
    for (let i = 0; i < rows; i++) {
      for (let j = -1; j < 7; j++) {
        const x = j * w + (i % 2) * w / 2;
        g.fillStyle = grey(175 + r() * 60);
        g.fillRect(x, i * h, w, h);
        g.fillStyle = grey(110);
        g.fillRect(x, i * h, 2, h);
      }
      g.fillStyle = grey(95);
      g.fillRect(0, i * h + h - 3, TEX, 3);
    }
  },
  stone(g, r) { // cobbles
    g.fillStyle = grey(120);
    g.fillRect(0, 0, TEX, TEX);
    const n = 7, cs = TEX / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const cx = (i + 0.5 + (r() - 0.5) * 0.3) * cs, cy = (j + 0.5 + (r() - 0.5) * 0.3) * cs;
        const rad = cs * (0.38 + r() * 0.1);
        for (const [ox, oy] of [[0, 0], [TEX, 0], [-TEX, 0], [0, TEX], [0, -TEX]]) {
          g.fillStyle = grey(200 + r() * 45);
          g.beginPath();
          g.ellipse(cx + ox, cy + oy, rad, rad * (0.8 + r() * 0.3), r() * 3, 0, 7);
          g.fill();
        }
      }
    }
    speckle(g, r, 900, 2, 150, 255, 0.35);
  },
  hay(g, r) {
    g.fillStyle = grey(215);
    g.fillRect(0, 0, TEX, TEX);
    g.lineCap = 'round';
    for (let i = 0; i < 700; i++) {
      g.strokeStyle = grey(150 + r() * 105);
      g.lineWidth = 1 + r() * 1.5;
      const x = r() * TEX, y = r() * TEX, a = (r() - 0.5) * 0.9, l = 10 + r() * 30;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  },
  bark(g, r) {
    g.fillStyle = grey(200);
    g.fillRect(0, 0, TEX, TEX);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = grey(110 + r() * 70);
      const x = r() * TEX;
      g.fillRect(x, 0, 1.5 + r() * 3, TEX);
    }
    speckle(g, r, 400, 3, 140, 255, 0.4);
  },
  leaf(g, r) {
    g.fillStyle = grey(190);
    g.fillRect(0, 0, TEX, TEX);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = grey(120 + r() * 135);
      g.beginPath();
      g.ellipse(r() * TEX, r() * TEX, 3 + r() * 5, 2 + r() * 2, r() * 3, 0, 7);
      g.fill();
    }
  },
  grass(g, r) {
    g.fillStyle = grey(215);
    g.fillRect(0, 0, TEX, TEX);
    speckle(g, r, 2500, 2, 160, 255, 0.6);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = grey(185 + r() * 40);
      g.globalAlpha = 0.35;
      g.beginPath(); g.arc(r() * TEX, r() * TEX, 8 + r() * 22, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  },
  dirt(g, r) {
    g.fillStyle = grey(210);
    g.fillRect(0, 0, TEX, TEX);
    speckle(g, r, 2200, 2.5, 130, 255, 0.7);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = grey(160 + r() * 40);
      g.beginPath(); g.arc(r() * TEX, r() * TEX, 2 + r() * 4, 0, 7); g.fill();
    }
  },
  paint(g, r) { // painted / plastic surfaces: soft mottling only
    g.fillStyle = grey(225);
    g.fillRect(0, 0, TEX, TEX);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = grey(200 + r() * 55);
      g.globalAlpha = 0.3;
      g.beginPath(); g.arc(r() * TEX, r() * TEX, 6 + r() * 26, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    speckle(g, r, 500, 1.5, 190, 255, 0.3);
  },
};
// metres per texture repeat
const SCALE = { plank: 2, stave: 1.6, shingle: 2, stone: 2.2, hay: 1.2, bark: 1.2, leaf: 1.6, grass: 5, dirt: 3, paint: 3 };
const texCache = {};
function detailTex(kind) {
  if (!texCache[kind]) {
    if (kind === 'stave') {
      const p = makeCanvas(DRAW.plank);
      const c = document.createElement('canvas');
      c.width = c.height = TEX;
      const g = c.getContext('2d');
      g.translate(TEX / 2, TEX / 2); g.rotate(Math.PI / 2); g.drawImage(p.tex.image, -TEX / 2, -TEX / 2);
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      texCache[kind] = { tex, gain: p.gain };
    } else texCache[kind] = makeCanvas(DRAW[kind]);
  }
  return texCache[kind];
}

const KIND = {
  [COLORS.crate]: 'plank', [COLORS.crateDark]: 'plank', [COLORS.wood]: 'plank', [COLORS.barn]: 'plank',
  [COLORS.fence]: 'plank', [COLORS.shed]: 'stave', [COLORS.barrel]: 'stave',
  [COLORS.roof]: 'shingle', [COLORS.stone]: 'stone', [COLORS.rock]: 'stone',
  [COLORS.hay]: 'hay', [COLORS.burlap]: 'hay', [COLORS.twine]: 'hay',
  [COLORS.bushA]: 'leaf', [COLORS.bushB]: 'leaf', [COLORS.bushC]: 'leaf', [COLORS.leaf]: 'leaf',
  [COLORS.lily]: 'leaf', [COLORS.pine]: 'leaf', [COLORS.hollow]: 'leaf', [COLORS.moss]: 'leaf', [COLORS.hedge]: 'leaf', [COLORS.tallGrass]: 'leaf', [COLORS.tarpGreen]: 'leaf', [COLORS.bark]: 'bark',
  [COLORS.templeStone]: 'stone', [COLORS.templeDark]: 'stone', [COLORS.jungleLeaf]: 'leaf', [COLORS.fern]: 'leaf',
  [COLORS.palm]: 'leaf', [COLORS.vine]: 'leaf', [COLORS.bamboo]: 'stave', [COLORS.mud]: 'dirt', [COLORS.snowPine]: 'leaf',
  [COLORS.cabin]: 'plank', [COLORS.cabinDark]: 'plank', [COLORS.redRoof]: 'shingle',
  [COLORS.caveRock]: 'stone', [COLORS.pallet]: 'plank', [COLORS.rust]: 'stave', [COLORS.dirt]: 'dirt',
};

// Shared animation clock for every swaying / waving shader.
export const swayTime = { value: 0 };

// Patch a Lambert/Phong material with: world-space detail texture, soft contact
// darkening near the ground (fake ambient occlusion) and optional wind sway.
export function applyDetail(material, { kind = 'paint', local = false, sway = 0, ao = 0.6 } = {}) {
  const d = detailTex(kind);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: d.tex };
    shader.uniforms.uDetScale = { value: SCALE[kind] };
    shader.uniforms.uDetGain = { value: d.gain };
    shader.uniforms.uAO = { value: ao };
    shader.uniforms.uTime = swayTime;
    const defs = (local ? '#define DETAIL_LOCAL\n' : '') + (sway ? `#define SWAY_AMP ${sway.toFixed(4)}\n` : '');
    shader.vertexShader = defs + 'uniform float uTime;\nvarying vec3 vDetPos; varying vec3 vDetNrm; varying float vWY; varying float vUp;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef SWAY_AMP
          vec4 swW = modelMatrix * vec4(transformed, 1.0);
          float swH = max(swW.y - 1.2, 0.0);
          transformed.x += sin(uTime * 1.3 + swW.x * 0.4 + swW.z * 0.3) * SWAY_AMP * swH;
          transformed.z += cos(uTime * 1.1 + swW.x * 0.3 - swW.z * 0.4) * SWAY_AMP * 0.7 * swH;
        #endif`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 dW = vec4(transformed, 1.0);
        vec3 dN = objectNormal;
        #ifdef USE_INSTANCING
          dW = instanceMatrix * dW;
          dN = mat3(instanceMatrix) * dN;
        #endif
        dW = modelMatrix * dW;
        vec3 wN = normalize(mat3(modelMatrix) * dN);
        vWY = dW.y;
        vUp = wN.y;
        #ifdef DETAIL_LOCAL
          vDetPos = position; vDetNrm = objectNormal;
        #else
          vDetPos = dW.xyz; vDetNrm = wN;
        #endif`);
    shader.fragmentShader = 'uniform sampler2D uDetail; uniform float uDetScale; uniform float uDetGain; uniform float uAO;\nvarying vec3 vDetPos; varying vec3 vDetNrm; varying float vWY; varying float vUp;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 an = abs(vDetNrm);
        vec2 duv = (an.x > an.y && an.x > an.z) ? vDetPos.zy : ((an.z > an.y) ? vDetPos.xy : vDetPos.xz);
        diffuseColor.rgb *= min(texture2D(uDetail, duv / uDetScale).rgb * uDetGain, vec3(1.6));
        diffuseColor.rgb *= mix(uAO, 1.0, max(smoothstep(0.0, 0.9, vWY), smoothstep(0.55, 0.95, vUp)));`);
    patchLighting(shader); // flashlights + dark areas
  };
  material.customProgramCacheKey = () => 'detail' + (local ? 'L' : '') + (sway ? 'S' + sway : '') + '|hpL';
  return material;
}

const matCache = new Map();
// mat(color) - static world surfaces; mat(color, {local:true}) - things that move
// (disguises), so their texture moves with them.
export function mat(color, opts = {}) {
  const key = color + '|' + (opts.local ? 'L' : '') + (opts.sway || '');
  if (!matCache.has(key)) {
    const m = new THREE.MeshLambertMaterial({ color });
    applyDetail(m, { kind: KIND[color] || 'paint', local: !!opts.local, sway: opts.sway || 0 });
    matCache.set(key, m);
  }
  return matCache.get(key);
}

// ------------------------------------------------------------------ prop models
function crateGeo() {
  const S = 1.1, h = S / 2, t = 0.1, o = h + 0.012;
  const list = [new RoundedBoxGeometry(S, S, S, 2, 0.04)];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    list.push(new THREE.BoxGeometry(S + 0.02, t, t).translate(0, a * (h - t / 2 + 0.01), b * (h - t / 2 + 0.01)));
    list.push(new THREE.BoxGeometry(t, S + 0.02, t).translate(a * (h - t / 2 + 0.01), 0, b * (h - t / 2 + 0.01)));
    list.push(new THREE.BoxGeometry(t, t, S + 0.02).translate(a * (h - t / 2 + 0.01), b * (h - t / 2 + 0.01), 0));
  }
  // diagonal brace on each side
  for (let i = 0; i < 4; i++) {
    const g = new THREE.BoxGeometry(S * 1.25, 0.1, 0.04).rotateZ(Math.PI / 4).translate(0, 0, o);
    g.rotateY((i * Math.PI) / 2);
    list.push(g);
  }
  return mergeClean(list);
}

function barrelGeo() {
  const pts = [];
  pts.push(new THREE.Vector2(0, -0.65));
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push(new THREE.Vector2(0.37 + 0.06 * Math.sin(Math.PI * t), -0.65 + 1.3 * t));
  }
  pts.push(new THREE.Vector2(0.33, 0.62), new THREE.Vector2(0, 0.62));
  return clean(new THREE.LatheGeometry(pts, 18));
}
const barrelR = (y) => 0.37 + 0.06 * Math.sin(Math.PI * ((y + 0.65) / 1.3));
function bandGeo(y) {
  const r = barrelR(y) + 0.012;
  return clean(new THREE.CylinderGeometry(r, r, 0.07, 18, 1, true).translate(0, y, 0));
}

function hayGeo() {
  return clean(new RoundedBoxGeometry(1.4, 0.9, 0.9, 2, 0.12));
}
function twineGeo() {
  const g = [];
  for (const x of [-0.38, 0.38]) g.push(new RoundedBoxGeometry(0.06, 0.92, 0.92, 1, 0.1).translate(x, 0, 0));
  return mergeClean(g);
}

function bushGeo() {
  // a cluster of lumpy blobs reads as foliage, not as a geometric solid
  const parts = [
    organic(new THREE.IcosahedronGeometry(0.85, 2), 0.16, 2.2, 1),
    organic(new THREE.IcosahedronGeometry(0.6, 1), 0.1, 2.6, 2).translate(0.45, -0.1, 0.25),
    organic(new THREE.IcosahedronGeometry(0.55, 1), 0.1, 2.6, 3).translate(-0.4, -0.15, -0.3),
  ];
  return mergeClean(parts);
}

const G = {
  crate: crateGeo(),
  hay: hayGeo(),
  twine: twineGeo(),
  barrel: barrelGeo(),
  bandLow: bandGeo(-0.38),
  bandHigh: bandGeo(0.38),
  bandRimLow: bandGeo(-0.58),
  bandRimHigh: bandGeo(0.58),
  bush: bushGeo(),
};
export const PROP_GEO = G;

// A single object, centred at its own origin: [geometry, colour, x, y, z, opts]
export const UNITS = {
  crate: (color = COLORS.crate) => [[G.crate, color, 0, 0, 0]],
  hay: [[G.hay, COLORS.hay, 0, 0, 0], [G.twine, COLORS.twine, 0, 0, 0]],
  barrel: [[G.barrel, COLORS.barrel, 0, 0, 0], [G.bandLow, COLORS.iron, 0, 0, 0], [G.bandHigh, COLORS.iron, 0, 0, 0],
    [G.bandRimLow, COLORS.iron, 0, 0, 0], [G.bandRimHigh, COLORS.iron, 0, 0, 0]],
};
const lift = (list, dy) => list.map(([g, c, x, y, z, o]) => [g, c, x, y + dy, z, o]);

// Wearable disguises: [geometry, colour, x, y, z, {rx, ry, rz, sx, sy, sz}]
export const PROP_PARTS = {
  crate: [...lift(UNITS.crate(COLORS.crate), 0.55), ...lift(UNITS.crate(COLORS.crateDark), 1.65)],
  hay: [...lift(UNITS.hay, 0.45), ...lift(UNITS.hay, 1.35)],
  barrel: lift(UNITS.barrel, 0.65),
  bush: [[G.bush, COLORS.bushB, 0, 1.0, 0, { sx: 1.3, sy: 1.35, sz: 1.3 }]],
};

export function buildGroup(parts) {
  const g = new THREE.Group();
  for (const [geo, color, x, y, z, o = {}] of parts) {
    const m = new THREE.Mesh(geo, mat(color, { local: true }));
    m.position.set(x, y, z);
    m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    m.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
    g.add(m);
  }
  return g;
}

let blobTex = null;
export function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.3)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

let blobMat = null;
export function blobMaterial() {
  if (!blobMat) blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return blobMat;
}
