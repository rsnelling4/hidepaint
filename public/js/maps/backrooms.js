// The Backrooms: endless mono-yellow office rooms, humming fluorescent lights,
// damp carpet. Built from the seeded layout in backrooms-gen.mjs (the server has
// the same maze for its monster AI). Geometry is batched per 7x7-room chunk and
// material, and chunks out of sight in the haze are switched off.
import * as THREE from 'three';
import { withLighting } from '../lighting.js';
import { boxCol } from './kit.js';
import { genBackrooms, KEY_HEX, KEY_NAME } from './backrooms-gen.mjs';

const CH = 7;          // rooms per chunk side
const FOG = [1.5, 30]; // the yellow haze
const DOOR_W = 1.5, DOOR_H = 2.3;
const FOG_COLOR = 0xbfae5f;

// ------------------------------------------------------------ textures (drawn once)
function canvasTex(size, draw, { repeat = true, h = size } = {}) {
  const c = document.createElement('canvas');
  c.width = size; c.height = h;
  draw(c.getContext('2d'), size, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function speckle(g, s, n, colors, size = 2, alpha = 0.08) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[i % colors.length];
    g.globalAlpha = alpha * (0.4 + Math.random());
    g.fillRect(Math.random() * s, Math.random() * s, size, size);
  }
  g.globalAlpha = 1;
}
let TEX = null;
function textures() {
  if (TEX) return TEX;
  TEX = {
    // yellowed wallpaper: thin stripes with stacked chevrons
    wall: canvasTex(256, (g, s) => {
      g.fillStyle = '#d2bd5e'; g.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 64) {
        g.fillStyle = '#ddc96e'; g.fillRect(x, 0, 4, s);
        g.strokeStyle = '#bfa84c'; g.lineWidth = 3;
        for (let y = -16; y < s + 16; y += 30) {
          g.beginPath(); g.moveTo(x + 14, y + 14); g.lineTo(x + 32, y); g.lineTo(x + 50, y + 14); g.stroke();
          g.beginPath(); g.moveTo(x + 22, y + 20); g.lineTo(x + 32, y + 12); g.lineTo(x + 42, y + 20); g.stroke();
        }
      }
      speckle(g, s, 2500, ['#7a6a2a', '#f0e08a'], 2, 0.06);
      // faint soft water stains
      for (let i = 0; i < 3; i++) {
        const x = Math.random() * s, y = Math.random() * s, r = 30 + Math.random() * 40;
        g.save(); g.translate(x, y); g.scale(0.6, 1.6);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, 'rgba(130,108,40,0.12)'); gr.addColorStop(1, 'rgba(130,108,40,0)');
        g.fillStyle = gr; g.fillRect(-r, -r, r * 2, r * 2);
        g.restore();
      }
    }),
    // old mustard carpet
    floor: canvasTex(256, (g, s) => {
      g.fillStyle = '#ad9442'; g.fillRect(0, 0, s, s);
      speckle(g, s, 14000, ['#8a7432', '#c4ab54', '#9c8438'], 2, 0.35);
      for (let i = 0; i < 3; i++) {
        const x = 40 + Math.random() * (s - 80), y = 40 + Math.random() * (s - 80), r = 20 + Math.random() * 25;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(90,72,30,0.12)'); gr.addColorStop(1, 'rgba(90,72,30,0)');
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }),
    // drop-ceiling tiles (2 x 2 tiles per texture repeat)
    ceil: canvasTex(256, (g, s) => {
      g.fillStyle = '#ddd6ad'; g.fillRect(0, 0, s, s);
      speckle(g, s, 3000, ['#a9a07a', '#c2b98e'], 2, 0.4);
      g.fillStyle = '#9c9476';
      for (const p of [0, 128]) { g.fillRect(p, 0, 4, s); g.fillRect(0, p, s, 4); }
    }),
  };
  return TEX;
}
function signTex(text, color, sub = '') {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#101410'; g.fillRect(0, 0, s, s / 2);
    g.strokeStyle = '#2a3a2a'; g.lineWidth = 6; g.strokeRect(3, 3, s - 6, s / 2 - 6);
    g.fillStyle = color; g.textAlign = 'center';
    g.font = 'bold 72px system-ui, sans-serif';
    g.fillText(text, s / 2, sub ? 70 : 90);
    if (sub) { g.font = 'bold 26px system-ui, sans-serif'; g.fillText(sub, s / 2, 108); }
  }, { repeat: false, h: 128 });
}
function doorTex(color, name) {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#6f6a5c'; g.fillRect(0, 0, s, s);
    g.strokeStyle = '#4e4a40'; g.lineWidth = 6; g.strokeRect(18, 18, s - 36, s - 36);
    if (!color) return;
    // a big padlock in the key's colour
    g.fillStyle = color; g.strokeStyle = color; g.lineWidth = 14;
    g.beginPath(); g.arc(128, 104, 30, Math.PI, 0); g.stroke();
    g.fillRect(84, 104, 88, 70);
    g.fillStyle = '#222'; g.beginPath(); g.arc(128, 132, 10, 0, 7); g.fill(); g.fillRect(124, 134, 8, 22);
    g.fillStyle = color; g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(name + ' KEY', 128, 216);
  }, { repeat: false });
}
function glowTex() {
  return canvasTex(128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }, { repeat: false });
}

// ------------------------------------------------------------ geometry batches
class Batch {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  // 4 corners counter-clockwise seen from the front; per-corner uv [u, v] + shade (grey or [r, g, b])
  quad(a, b, c, d, n, uvs, shades) {
    const base = this.p.length / 3;
    [a, b, c, d].forEach((v, k) => {
      this.p.push(v[0], v[1], v[2]);
      this.n.push(n[0], n[1], n[2]);
      this.uv.push(uvs[k][0], uvs[k][1]);
      const s = shades[k];
      if (Array.isArray(s)) this.c.push(s[0], s[1], s[2]); else this.c.push(s, s, s);
    });
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

export function buildBackrooms(scene, holder, opts = {}) {
  const seed = opts.seed || 1;
  const L = genBackrooms(seed);
  const { N, C, H, T, half } = L;
  const tex = textures();
  const WALL_U = 1.3, FLOOR_U = 3.2, CEIL_U = 1.2;

  const mats = {
    wall: withLighting(new THREE.MeshLambertMaterial({ map: tex.wall, vertexColors: true })),
    floor: withLighting(new THREE.MeshLambertMaterial({ map: tex.floor, vertexColors: true })),
    ceil: withLighting(new THREE.MeshLambertMaterial({ map: tex.ceil, vertexColors: true })),
    trim: withLighting(new THREE.MeshLambertMaterial({ vertexColors: true })),
    panel: withLighting(new THREE.MeshBasicMaterial({ color: 0xfff6d8 }), false),
    flick: withLighting(new THREE.MeshBasicMaterial({ color: 0xfff6d8 }), false),
    pit: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
  };
  mats.wall.color.set(0xffffff);
  const chunks = new Map(); // "cx,cz" -> { batches: {mat: Batch}, x, z }
  const chunkOf = (x, z) => {
    const cx = Math.max(0, Math.min(Math.ceil(N / CH) - 1, Math.floor((x + half) / (C * CH))));
    const cz = Math.max(0, Math.min(Math.ceil(N / CH) - 1, Math.floor((z + half) / (C * CH))));
    const k = cx + ',' + cz;
    if (!chunks.has(k)) chunks.set(k, { batches: {}, x: -half + (cx + 0.5) * C * CH, z: -half + (cz + 0.5) * C * CH });
    return chunks.get(k);
  };
  const batch = (x, z, mat) => { const ch = chunkOf(x, z); return ch.batches[mat] || (ch.batches[mat] = new Batch()); };

  // A vertical rectangle on the plane through centre (x, z) with normal (nx, nz),
  // halfLen to each side, from y0 to y1. Wallpaper shading bands give fake ambient occlusion.
  const SH = [[0, 0.74], [0.5, 0.93], [2.3, 1], [H, 0.8]];
  const shadeAt = (y) => {
    for (let k = 0; k + 1 < SH.length; k++) {
      const [ya, sa] = SH[k], [yb, sb] = SH[k + 1];
      if (y <= yb) return sa + (sb - sa) * Math.max(0, (y - ya) / (yb - ya));
    }
    return SH[SH.length - 1][1];
  };
  function vrect(mat, x, z, nx, nz, halfLen, y0, y1, { bands = true, tint = null } = {}) {
    const dx = nz, dz = -nx; // along the face
    const ax = x - dx * halfLen, az = z - dz * halfLen, bx = x + dx * halfLen, bz = z + dz * halfLen;
    const ua = (Math.abs(dx) > 0.5 ? ax * dx : az * dz) / WALL_U, ub = (Math.abs(dx) > 0.5 ? bx * dx : bz * dz) / WALL_U;
    const b = batch(x, z, mat);
    const cuts = bands ? [y0, ...SH.map((s) => s[0]).filter((y) => y > y0 && y < y1), y1] : [y0, y1];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const ya = cuts[k], yb = cuts[k + 1];
      const sa = tint || shadeAt(ya), sb = tint || shadeAt(yb);
      b.quad([ax, ya, az], [bx, ya, bz], [bx, yb, bz], [ax, yb, az], [nx, 0, nz],
        [[ua, ya / WALL_U], [ub, ya / WALL_U], [ub, yb / WALL_U], [ua, yb / WALL_U]], [sa, sa, sb, sb]);
    }
  }
  const BASE = [0.36, 0.3, 0.17]; // baseboard colour
  // A wall slab centred on (x, z), running along x (alongX) or z, length len, from y0 to y1.
  function slab(x, z, alongX, len, y0 = 0, y1 = H, { caps = true, base = true } = {}) {
    const hl = len / 2, t = T / 2;
    for (const s of [-1, 1]) {
      const nx = alongX ? 0 : s, nz = alongX ? s : 0;
      vrect('wall', x + nx * t, z + nz * t, nx, nz, hl, y0, y1);
      if (base && y0 === 0) vrect('trim', x + nx * (t + 0.012), z + nz * (t + 0.012), nx, nz, hl + 0.012, 0, 0.11, { bands: false, tint: BASE });
      if (caps) {
        const ex = alongX ? s : 0, ez = alongX ? 0 : s;
        vrect('wall', x + ex * hl, z + ez * hl, ex, ez, t, y0, y1);
      }
    }
  }

  const colliders = [];
  // ------------------------------------------------------------ walls: merge runs along each grid line (split at chunk edges)
  for (let z = 0; z <= N; z++) { // lines along x
    let run = -1;
    for (let x = 0; x <= N; x++) {
      const wall = x < N && L.h[L.hi(x, z)] === 1 && !(run >= 0 && x % CH === 0);
      if (wall && run < 0) run = x;
      if (!wall && run >= 0) {
        const x0 = -half + run * C, x1 = -half + x * C, wz = -half + z * C;
        slab((x0 + x1) / 2, wz, true, x1 - x0 + T);
        colliders.push(boxCol((x0 + x1) / 2, wz, x1 - x0 + T, T));
        run = -1;
        if (x < N && L.h[L.hi(x, z)] === 1) run = x; // a chunk edge split: carry on
      }
    }
  }
  for (let x = 0; x <= N; x++) { // lines along z
    let run = -1;
    for (let z = 0; z <= N; z++) {
      const wall = z < N && L.v[L.vi(x, z)] === 1 && !(run >= 0 && z % CH === 0);
      if (wall && run < 0) run = z;
      if (!wall && run >= 0) {
        const z0 = -half + run * C, z1 = -half + z * C, wx = -half + x * C;
        slab(wx, (z0 + z1) / 2, false, z1 - z0 + T);
        colliders.push(boxCol(wx, (z0 + z1) / 2, T, z1 - z0 + T));
        run = -1;
        if (z < N && L.v[L.vi(x, z)] === 1) run = z;
      }
    }
  }
  // pillars
  const PIL = 0.7;
  for (const [x, z] of L.pillars) {
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      vrect('wall', x + nx * PIL / 2, z + nz * PIL / 2, nx, nz, PIL / 2, 0, H);
      vrect('trim', x + nx * (PIL / 2 + 0.012), z + nz * (PIL / 2 + 0.012), nx, nz, PIL / 2 + 0.012, 0, 0.11, { bands: false, tint: BASE });
    }
    colliders.push(boxCol(x, z, PIL, PIL));
  }

  // ------------------------------------------------------------ floor (holes cut out), ceiling, lights
  const holeAt = new Map(L.holes.map((h, i) => [h.cell[1] * N + h.cell[0], i]));
  const wetAt = new Set(L.wet.map((w) => w.cell[1] * N + w.cell[0]));
  const darkCell = (x, z) => L.dark.some((d) => x >= d.cells[0] && x < d.cells[0] + d.cells[2] && z >= d.cells[1] && z < d.cells[1] + d.cells[3]);
  const floorQuad = (b, x0, z0, x1, z1, shade) => b.quad([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [0, 1, 0],
    [[x0 / FLOOR_U, z0 / FLOOR_U], [x0 / FLOOR_U, z1 / FLOOR_U], [x1 / FLOOR_U, z1 / FLOOR_U], [x1 / FLOOR_U, z0 / FLOOR_U]], [shade, shade, shade, shade]);
  const WET = [0.6, 0.55, 0.42];
  // lights: rand() from the seed so everyone sees the same flickering ones
  let s0 = seed ^ 0x5bd1e995;
  const rnd = () => { s0 = (s0 * 1664525 + 1013904223) >>> 0; return s0 / 4294967296; };
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const cx = L.cellCentre(x), cz = L.cellCentre(z), x0 = cx - C / 2, x1 = cx + C / 2, z0 = cz - C / 2, z1 = cz + C / 2;
    const fb = batch(cx, cz, 'floor');
    const shade = wetAt.has(z * N + x) ? WET : 1;
    const hole = holeAt.get(z * N + x);
    if (hole == null) floorQuad(fb, x0, z0, x1, z1, shade);
    else {
      const s = L.holes[hole].s / 2, hx0 = cx - s, hx1 = cx + s, hz0 = cz - s, hz1 = cz + s;
      floorQuad(fb, x0, z0, x1, hz0, 1); floorQuad(fb, x0, hz1, x1, z1, 1);
      floorQuad(fb, x0, hz0, hx0, hz1, 1); floorQuad(fb, hx1, hz0, x1, hz1, 1);
      // the pit: dark shaft going down forever
      const pb = batch(cx, cz, 'pit'), D = -2.6; // shallow enough that the walls fade to black fast
      const sides = [[[hx0, hz0], [hx1, hz0], [0, 0, 1]], [[hx1, hz1], [hx0, hz1], [0, 0, -1]], [[hx0, hz1], [hx0, hz0], [1, 0, 0]], [[hx1, hz0], [hx1, hz1], [-1, 0, 0]]];
      for (const [[ax, az], [bx, bz], n] of sides) {
        pb.quad([ax, D, az], [bx, D, bz], [bx, 0, bz], [ax, 0, az], n, [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, [0.035, 0.03, 0.012], [0.035, 0.03, 0.012]]);
      }
      pb.quad([hx0, D, hz0], [hx0, D, hz1], [hx1, D, hz1], [hx1, D, hz0], [0, 1, 0], [[0, 0], [0, 1], [1, 1], [1, 0]], [0, 0, 0, 0]);
    }
    // a light panel in the middle of every room (off in the dark areas, some flicker)
    const pw = 0.65, pl = 1.25, y = H - 0.012;
    const kind = darkCell(x, z) ? 'off' : rnd() < 0.1 ? 'flick' : 'panel';
    const pb = batch(cx, cz, kind === 'off' ? 'trim' : kind);
    const lit = kind === 'off' ? [0.3, 0.29, 0.24] : 1;
    pb.quad([cx - pl / 2, y, cz - pw / 2], [cx + pl / 2, y, cz - pw / 2], [cx + pl / 2, y, cz + pw / 2], [cx - pl / 2, y, cz + pw / 2], [0, -1, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], [lit, lit, lit, lit]);
  }
  // ceilings: one quad per chunk
  const span = C * CH;
  for (let cz = 0; cz < Math.ceil(N / CH); cz++) for (let cx = 0; cx < Math.ceil(N / CH); cx++) {
    const x0 = -half + cx * span, z0 = -half + cz * span, x1 = Math.min(half, x0 + span), z1 = Math.min(half, z0 + span);
    batch((x0 + x1) / 2, (z0 + z1) / 2, 'ceil').quad([x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1], [0, -1, 0],
      [[x0 / CEIL_U, z0 / CEIL_U], [x1 / CEIL_U, z0 / CEIL_U], [x1 / CEIL_U, z1 / CEIL_U], [x0 / CEIL_U, z1 / CEIL_U]], [0.86, 0.86, 0.86, 0.86]);
  }

  // ------------------------------------------------------------ locked doors (between zones)
  const dyn = []; // things that move (door slabs, the exit)
  const doors = L.doors.map((d) => {
    const side = (C - DOOR_W) / 2;
    const along = (o) => (d.alongX ? [d.x + o, d.z] : [d.x, d.z + o]);
    for (const s of [-1, 1]) {
      const [x, z] = along(s * (DOOR_W / 2 + side / 2));
      slab(x, z, d.alongX, side + T * 0.5);
      colliders.push(d.alongX ? boxCol(x, z, side, T) : boxCol(x, z, T, side));
    }
    slab(d.x, d.z, d.alongX, DOOR_W, DOOR_H, H, { caps: false, base: false }); // above the door
    // coloured frame
    const col = new THREE.Color(KEY_HEX[d.color]);
    const frameMat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.25 });
    withLighting(frameMat);
    const frame = new THREE.Group();
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, DOOR_H, T + 0.08), frameMat);
      post.position.set(s * (DOOR_W / 2 + 0.05), DOOR_H / 2, 0);
      frame.add(post);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W + 0.2, 0.1, T + 0.08), frameMat);
    top.position.y = DOOR_H + 0.05;
    frame.add(top);
    frame.position.set(d.x, 0, d.z);
    frame.rotation.y = d.alongX ? 0 : Math.PI / 2;
    holder.add(frame);
    const slabMesh = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.08),
      withLighting(new THREE.MeshLambertMaterial({ map: doorTex(KEY_HEX[d.color], KEY_NAME[d.color]) })));
    slabMesh.position.set(d.x, DOOR_H / 2, d.z);
    slabMesh.rotation.y = d.alongX ? 0 : Math.PI / 2;
    holder.add(slabMesh);
    const col2 = d.alongX ? boxCol(d.x, d.z, DOOR_W, 0.3) : boxCol(d.x, d.z, 0.3, DOOR_W);
    colliders.push(col2);
    const door = { ...d, mesh: slabMesh, col: col2, open: false, lift: 0 };
    dyn.push(door);
    return door;
  });

  // ------------------------------------------------------------ the exit (and the fake ones)
  function exitDoor(e, real) {
    const fx = e.x + e.nx * (T / 2), fz = e.z + e.nz * (T / 2); // on the wall's face
    const yaw = Math.atan2(e.nx, e.nz);
    const g = new THREE.Group();
    g.position.set(fx, 0, fz);
    g.rotation.y = yaw;
    holder.add(g);
    const frameMat = withLighting(new THREE.MeshLambertMaterial({ color: 0x5a564a }));
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, DOOR_H, 0.1), frameMat); p.position.set(s * (DOOR_W / 2 + 0.05), DOOR_H / 2, 0.05); g.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W + 0.2, 0.1, 0.1), frameMat); top.position.set(0, DOOR_H + 0.05, 0.05); g.add(top);
    const slabM = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, DOOR_H), withLighting(new THREE.MeshLambertMaterial({ map: doorTex(null) })));
    slabM.position.set(0, DOOR_H / 2, 0.04);
    g.add(slabM);
    // the green EXIT sign glows (fakes too - that's the trap)
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), new THREE.MeshBasicMaterial({ map: signTex('EXIT', '#3dff6a'), fog: false }));
    sign.position.set(0, DOOR_H + 0.4, 0.06);
    g.add(sign);
    let light = null;
    if (real) {
      light = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, DOOR_H), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
      light.position.set(0, DOOR_H / 2, 0.015);
      g.add(light);
      // light spilling onto the floor once it's open
      const spill = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W * 1.6, 3).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      spill.position.set(0, 0.02, 1.2);
      g.add(spill);
      light.userData.spill = spill;
    }
    return { ...e, x: fx, z: fz, group: g, slab: slabM, light, open: 0 };
  }
  const exit = exitDoor(L.exit, true);
  const fakes = L.fakes.map((f) => exitDoor(f, false));

  // ------------------------------------------------------------ keys (spinning, glowing)
  const glow = glowTex();
  const keys = L.keys.map((k) => {
    const col = new THREE.Color(KEY_HEX[k.color]);
    const m = new THREE.MeshBasicMaterial({ color: col });
    const g = new THREE.Group();
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.028, 8, 20), m);
    bow.position.x = -0.18;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 8).rotateZ(Math.PI / 2), m);
    shaft.position.x = 0.06;
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.03), m); t1.position.set(0.18, -0.05, 0);
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.03), m); t2.position.set(0.1, -0.04, 0);
    g.add(bow, shaft, t1, t2);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: col, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(0.8);
    g.add(halo);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glow, color: col, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.position.set(k.x, 0.02, k.z);
    holder.add(ring);
    g.scale.setScalar(1.7);
    g.position.set(k.x, 1.15, k.z);
    holder.add(g);
    return { ...k, group: g, ring, found: false };
  });

  // ------------------------------------------------------------ tripwires
  const wireMat = new THREE.MeshBasicMaterial({ color: 0xc81e1e });
  const wires = L.wires.map((w) => {
    const g = new THREE.Group();
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, w.len, 4).rotateZ(Math.PI / 2), wireMat);
    line.position.y = 0.16;
    g.add(line);
    for (const s of [-1, 1]) {
      const peg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.04), wireMat);
      peg.position.set(s * w.len / 2, 0.16, 0);
      g.add(peg);
    }
    // a little bell at one end
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), new THREE.MeshLambertMaterial({ color: 0xc9a227 }));
    bell.position.set(w.len / 2 - 0.08, 0.28, 0);
    g.add(bell);
    g.position.set(w.x, 0, w.z);
    g.rotation.y = w.alongX ? 0 : Math.PI / 2;
    holder.add(g);
    return { ...w, group: g, tripped: false };
  });

  // ------------------------------------------------------------ build the chunk meshes
  const chunkMeshes = [];
  const sampleables = [];
  for (const ch of chunks.values()) {
    const g = new THREE.Group();
    for (const [mat, b] of Object.entries(ch.batches)) {
      const mesh = new THREE.Mesh(b.geometry(), mats[mat]);
      mesh.matrixAutoUpdate = false;
      g.add(mesh);
      if (mat === 'wall' || mat === 'floor') sampleables.push(mesh);
    }
    holder.add(g);
    chunkMeshes.push({ g, x: ch.x, z: ch.z });
  }

  // ------------------------------------------------------------ light + haze
  const prevFog = scene.fog, prevBg = scene.background;
  scene.fog = new THREE.Fog(FOG_COLOR, FOG[0], FOG[1]);
  scene.background = new THREE.Color(FOG_COLOR);
  const hemi = new THREE.HemisphereLight(0xfff4c8, 0xa08c48, 2.3);
  holder.add(hemi);
  const amb = new THREE.AmbientLight(0xfff0c0, 0.35);
  holder.add(amb);

  // ------------------------------------------------------------ colliders near you only (there are hundreds)
  const grid = Array.from({ length: N * N }, () => []);
  for (const c of colliders) {
    const minX = c.type === 'circle' ? c.x - c.r : c.minX, maxX = c.type === 'circle' ? c.x + c.r : c.maxX;
    const minZ = c.type === 'circle' ? c.z - c.r : c.minZ, maxZ = c.type === 'circle' ? c.z + c.r : c.maxZ;
    for (let z = L.cellOf(minZ - 0.5); z <= L.cellOf(maxZ + 0.5); z++) for (let x = L.cellOf(minX - 0.5); x <= L.cellOf(maxX + 0.5); x++) grid[z * N + x].push(c);
  }
  const near = [];
  let stamp = 0, lastCell = -1;
  function gather(x, z) {
    const cx = L.cellOf(x), cz = L.cellOf(z), key = cz * N + cx;
    if (key === lastCell) return;
    lastCell = key;
    stamp++;
    near.length = 0;
    for (let j = Math.max(0, cz - 1); j <= Math.min(N - 1, cz + 1); j++) for (let i = Math.max(0, cx - 1); i <= Math.min(N - 1, cx + 1); i++) {
      for (const c of grid[j * N + i]) if (c._s !== stamp) { c._s = stamp; near.push(c); }
    }
  }
  gather(L.start.x, L.start.z);

  // ------------------------------------------------------------ live state + animation
  let dread = 0, flickT = 0, flickOn = true, allKeys = false;
  const hemiBase = hemi.intensity;
  function setState(esc) {
    if (!esc) return;
    for (const k of keys) {
      const found = esc.keys.includes(k.color);
      if (found !== k.found) { k.found = found; k.group.visible = !found; k.ring.visible = !found; }
    }
    for (const d of doors) {
      const open = esc.keys.includes(d.color);
      if (open !== d.open) { d.open = open; d.col.off = open; }
    }
    for (let i = 0; i < wires.length; i++) {
      const t = esc.wires.includes(i);
      if (t !== wires[i].tripped) { wires[i].tripped = t; wires[i].group.visible = !t; }
    }
    allKeys = esc.keys.length >= 3;
  }

  function update(time, camPos) {
    const dt = Math.min(0.1, Math.max(0, time - (update.last || time)));
    update.last = time;
    gather(camPos.x, camPos.z);
    // chunks in the haze are skipped
    const lim = FOG[1] + C * CH * 0.75;
    for (const c of chunkMeshes) c.g.visible = Math.hypot(c.x - camPos.x, c.z - camPos.z) < lim;
    // the flickering tubes: mostly on, sometimes stuttering
    flickT -= dt;
    if (flickT <= 0) { flickOn = !flickOn; flickT = flickOn ? 0.2 + Math.random() * 2.5 : 0.03 + Math.random() * 0.12; }
    mats.flick.color.setHex(flickOn ? 0xfff6d8 : 0x6a6650);
    // something is near: all the lights stutter
    const stutter = dread > 0.05 && Math.random() < dread * 0.35;
    hemi.intensity = hemiBase * (stutter ? 0.35 + Math.random() * 0.3 : 1);
    mats.panel.color.setHex(stutter ? 0x8a8670 : 0xfff6d8);
    // keys spin + bob
    for (const k of keys) if (!k.found) { k.group.rotation.y = time * 1.6; k.group.position.y = 1.15 + Math.sin(time * 2 + k.x) * 0.08; }
    // unlocked doors slide up into the ceiling
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.lift !== target) {
        d.lift = target > d.lift ? Math.min(1, d.lift + dt / 1.2) : Math.max(0, d.lift - dt / 1.2);
        d.mesh.position.y = DOOR_H / 2 + d.lift * (DOOR_H - 0.1);
      }
    }
    // the real exit opens once all three keys are found: a blinding white doorway
    const ex = allKeys ? 1 : 0;
    if (exit.open !== ex) {
      exit.open = ex > exit.open ? Math.min(1, exit.open + dt / 1.5) : 0;
      exit.slab.position.x = exit.open * DOOR_W;
      exit.light.userData.spill.material.opacity = exit.open * 0.9;
    }
  }

  return {
    half, seed, layout: L,
    colliders: near, cageColliders: [], sampleables,
    ceilings: [{ minX: -half - 5, maxX: half + 5, minZ: -half - 5, maxZ: half + 5, y: H - 0.05 }],
    darkZones: L.dark,
    keys, doors, wires, exit, fakes,
    setState,
    setDread(v) { dread = v; },
    update,
    onDispose() {
      scene.fog = prevFog; scene.background = prevBg;
      for (const m of Object.values(mats)) m.dispose();
    },
  };
}
