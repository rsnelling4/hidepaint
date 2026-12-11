// Building blocks shared by the newer maps (hub, jungle, snow): seeded random,
// batched static geometry (one merged mesh per colour), colliders, a sky with a
// day -> dusk palette, simple buildings with dark interiors, the monster cage,
// and scatter helpers. The farm (world.js) predates this and has its own copy.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLORS, mat, blobMaterial, organic, clean, applyDetail, swayTime } from '../props.js';

export function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Colliders: 2D footprints (see world.js for what top/climb/stand/platform/crawl mean).
export const boxCol = (x, z, w, d, top = null, climb = false) => ({ type: 'box', minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top, climb });
export const circ = (x, z, r, top = null, climb = false, stand = 0) => ({ type: 'circle', x, z, r, top, climb, stand });

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const SKY_FRAG = `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; varying vec3 vDir;
  void main(){
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = h > 0.0 ? mix(horizon, top, pow(h, 0.5)) : horizon * 0.92;
    float s = max(dot(d, sunDir), 0.0);
    col += sunColor * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.35);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

/*
  opts: { seed, half, day: palette, dusk: palette, fog: [near, far], groundSky, groundColor }
  palette: { top, horizon, sun, sunI, hemi, sunY }
*/
export function makeKit(scene, holder, opts) {
  const rand = mulberry32(opts.seed);
  const between = (a, b) => a + rand() * (b - a);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const half = opts.half;
  const K = {
    rand, between, pick, half, holder,
    colliders: [], cageColliders: [], ceilings: [], sampleables: [], darkZones: [], updaters: [],
  };

  // ------------------------------------------------------------ batching
  const buckets = new Map();
  const shadows = [];
  const tmp = new THREE.Object3D();
  K.part = (geo, color, x, y, z, o = {}) => {
    tmp.position.set(x, y, z);
    tmp.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0, o.order || 'XYZ');
    tmp.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
    tmp.updateMatrix();
    const g = clean(geo);
    g.applyMatrix4(tmp.matrix);
    const key = color + '|' + (o.sway || '');
    if (!buckets.has(key)) buckets.set(key, { color, sway: o.sway || 0, list: [] });
    buckets.get(key).list.push(g);
  };
  // a list of [geo, color, x, y, z, opts] placed around (x, y, z), turned by ry
  K.unitAt = (list, x, y, z, ry = 0) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const [geo, color, px, py, pz, o = {}] of list) {
      K.part(geo, color, x + px * c + pz * s, y + py, z - px * s + pz * c, { ...o, ry: (o.ry || 0) + ry });
    }
  };
  K.block = (w, h, d, color, x, z, { y = 0, collide = true, round = 0, top = null, climb = false } = {}) => {
    K.part(round ? new RoundedBoxGeometry(w, h, d, 1, round) : new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
    if (collide) K.colliders.push(boxCol(x, z, w, d, top, climb));
  };
  K.flat = (geo, color, x, z, y) => K.part(geo, color, x, y, z, { rx: -Math.PI / 2 });
  K.shadow = (x, z, r) => shadows.push([x, z, r]);
  K.ladder = (x, z, ry, h, color = COLORS.wood) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const k of [-0.32, 0.32]) K.part(new THREE.BoxGeometry(0.07, h, 0.07), color, x + k * c, h / 2, z - k * s, { ry });
    for (let y = 0.3; y < h - 0.1; y += 0.34) K.part(new THREE.CylinderGeometry(0.025, 0.025, 0.64, 5), color, x, y, z, { rz: Math.PI / 2, ry });
  };
  K.rock = (x, z, r, color = COLORS.rock, seed = 0, y = 0) => {
    K.part(organic(new THREE.IcosahedronGeometry(r, 1), r * 0.3, 1.4 / r, seed, -r * 0.3), color, x, y + r * 0.25, z, { ry: rand() * 6, sy: 0.75 });
  };
  K.solid = (mesh, sample = true) => { mesh.matrixAutoUpdate = false; mesh.updateMatrix(); holder.add(mesh); if (sample) K.sampleables.push(mesh); return mesh; };

  // ------------------------------------------------------------ sky, light, fog
  const skyU = {
    top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(250, 32, 16), new THREE.ShaderMaterial({
    uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
  }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  holder.add(sky);
  const D = opts.day, N = opts.dusk || opts.day;
  scene.fog = new THREE.Fog(D.horizon, opts.fog ? opts.fog[0] : 30, opts.fog ? opts.fog[1] : 150);
  const hemi = new THREE.HemisphereLight(opts.groundSky || 0xcfe3ff, opts.groundColor || 0x5a6b48, D.hemi);
  holder.add(hemi);
  const sun = new THREE.DirectionalLight(D.sun, D.sunI);
  holder.add(sun);
  const c2 = new THREE.Color(), sunDir = new THREE.Vector3();
  const lerpHex = (out, a, b, t) => out.setHex(a).lerp(c2.setHex(b), t);
  let lastDusk = -1;
  K.duskHooks = [];
  function setDusk(t) {
    if (Math.abs(t - lastDusk) < 0.002) return;
    lastDusk = t;
    lerpHex(skyU.top.value, D.top, N.top, t);
    lerpHex(skyU.horizon.value, D.horizon, N.horizon, t);
    lerpHex(skyU.sunColor.value, D.sun, N.sun, t);
    scene.fog.color.copy(skyU.horizon.value);
    lerpHex(sun.color, D.sun, N.sun, t);
    sun.intensity = D.sunI + (N.sunI - D.sunI) * t;
    hemi.intensity = D.hemi + (N.hemi - D.hemi) * t;
    sunDir.set(0.55, D.sunY + (N.sunY - D.sunY) * t, 0.35 - 0.3 * t).normalize();
    skyU.sunDir.value.copy(sunDir);
    sun.position.copy(sunDir).multiplyScalar(50);
    for (const f of K.duskHooks) f(t);
  }
  K.sky = sky;

  // ------------------------------------------------------------ ground: big plane, colour per vertex
  K.ground = (colorAt, kind = 'grass', size = 300, segs = 90) => {
    const geo = new THREE.PlaneGeometry(size, size, segs, segs).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const m = Math.max(Math.abs(x), Math.abs(z));
      const k = Math.min(1, Math.max(0, (m - (half + 4)) / 22));
      if (k > 0) pos.setY(i, k * k * (3 - 2 * k) * (2 + 7 * (0.5 + 0.5 * Math.sin(x * 0.07) * Math.cos(z * 0.06))));
      colorAt(x, z, c);
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, applyDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), { kind, ao: 1 }));
    holder.add(m);
    K.sampleables.push(m);
    return m;
  };

  // ------------------------------------------------------------ a building: 4 walls (door gap), floor, roof, dark inside
  // door: 'n' | 's' | 'e' | 'w' (n = +z side). roof: 'pitch' | 'flat'. Windows only if not dark.
  K.house = (cx, cz, w, d, h, { wall = COLORS.wood, roof = COLORS.roof, floor = COLORS.wood, door = 's', doorW = 1.5, roofStyle = 'pitch', dark = 0, name = 'house', trim = null, snow = null } = {}) => {
    const t = 0.22, doorH = 2.25;
    const sides = {
      s: { x: cx, z: cz - d / 2, len: w, alongX: true }, n: { x: cx, z: cz + d / 2, len: w, alongX: true },
      w: { x: cx - w / 2, z: cz, len: d, alongX: false }, e: { x: cx + w / 2, z: cz, len: d, alongX: false },
    };
    for (const [k, s] of Object.entries(sides)) {
      const seg = (off, len, y0 = 0, hh = h, collide = true) => {
        if (len <= 0.01) return;
        const x = s.alongX ? s.x + off : s.x, z = s.alongX ? s.z : s.z + off;
        K.part(new THREE.BoxGeometry(s.alongX ? len : t, hh, s.alongX ? t : len), wall, x, y0 + hh / 2, z);
        if (collide) K.colliders.push(boxCol(x, z, s.alongX ? len : t, s.alongX ? t : len, y0 > 0 ? null : null));
      };
      if (k === door) {
        const side = (s.len - doorW) / 2;
        seg(-(doorW / 2 + side / 2), side);
        seg(doorW / 2 + side / 2, side);
        seg(0, doorW, doorH, h - doorH, false); // lintel
      } else seg(0, s.len + (s.alongX ? t : 0));
      if (trim) { // corner posts
        for (const e of [-1, 1]) {
          const x = s.alongX ? s.x + e * s.len / 2 : s.x, z = s.alongX ? s.z : s.z + e * s.len / 2;
          K.part(new THREE.BoxGeometry(0.3, h, 0.3), trim, x, h / 2, z);
        }
      }
    }
    K.flat(new THREE.PlaneGeometry(w - t, d - t), floor, cx, cz, 0.02);
    if (roofStyle === 'flat') {
      K.part(new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5), roof, cx, h + 0.17, cz);
      if (snow) K.part(new THREE.BoxGeometry(w + 0.45, 0.12, d + 0.45), snow, cx, h + 0.4, cz);
    } else {
      const rise = Math.min(w, d) * 0.32, run = d / 2 + 0.45, slope = Math.atan2(rise, run), len = Math.hypot(rise, run);
      for (const s of [-1, 1]) {
        K.part(new THREE.BoxGeometry(w + 0.6, 0.14, len), roof, cx, h + rise / 2, cz + s * run / 2, { rx: s * slope });
        if (snow) K.part(new THREE.BoxGeometry(w + 0.55, 0.1, len - 0.1), snow, cx, h + rise / 2 + 0.1, cz + s * run / 2, { rx: s * slope });
      }
      const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]);
      for (const e of [-1, 1]) K.part(new THREE.ShapeGeometry(tri), wall, cx + e * (w / 2), h, cz, { ry: e * Math.PI / 2 });
    }
    if (dark) {
      const z = { name, minX: cx - w / 2 - 0.15, minZ: cz - d / 2 - 0.15, maxX: cx + w / 2 + 0.15, maxZ: cz + d / 2 + 0.15, top: h + 0.05, dark, building: true };
      K.darkZones.push(z);
    }
    K.ceilings.push({ minX: cx - w / 2 + 0.1, maxX: cx + w / 2 - 0.1, minZ: cz - d / 2 + 0.1, maxZ: cz + d / 2 - 0.1, y: h - 0.1 });
    K.shadow(cx, cz, Math.max(w, d) * 0.6);
  };

  // ------------------------------------------------------------ monster cage
  K.cage = (C) => {
    K.flat(new THREE.PlaneGeometry(3.4, 3.4), COLORS.black, C.x, C.z, 0.03);
    const barGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6);
    for (let i = 0; i <= 6; i++) {
      const o = -1.6 + (i * 3.2) / 6;
      for (const [x, z] of [[C.x + o, C.z - 1.6], [C.x + o, C.z + 1.6], [C.x - 1.6, C.z + o], [C.x + 1.6, C.z + o]]) K.part(barGeo, COLORS.iron, x, 1.3, z);
    }
    K.block(3.4, 0.15, 3.4, COLORS.iron, C.x, C.z, { y: 2.6, collide: false });
    K.cageColliders.push(boxCol(C.x, C.z - 1.6, 3.4, 0.1), boxCol(C.x, C.z + 1.6, 3.4, 0.1), boxCol(C.x - 1.6, C.z, 0.1, 3.4), boxCol(C.x + 1.6, C.z, 0.1, 3.4));
  };

  // ------------------------------------------------------------ scatter: free spots away from reserved areas
  K.reserved = [];
  K.placed = [];
  K.findSpot = (minGap, area = null, avoid = null) => {
    const a = area || { minX: -half + 1.5, maxX: half - 1.5, minZ: -half + 1.5, maxZ: half - 1.5 };
    for (let tries = 0; tries < 80; tries++) {
      const x = between(a.minX, a.maxX), z = between(a.minZ, a.maxZ);
      if (avoid && avoid(x, z)) continue;
      if (K.reserved.some((r) => Math.hypot(x - r.x, z - r.z) < r.r)) continue;
      if (K.placed.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + minGap)) continue;
      return { x, z };
    }
    return null;
  };
  // pick-up props sit on these spots: keep random clutter away
  K.reserveItems = (items) => { for (const [, x, z] of items) K.reserved.push({ x, z, r: 2 }); };

  // ------------------------------------------------------------ perimeter
  K.fence = (color = COLORS.fence, capColor = null) => {
    const F = half + 0.2;
    const postGeo = new THREE.BoxGeometry(0.18, 1.3, 0.18);
    for (let i = -F; i <= F + 0.01; i += 2) {
      for (const [x, z] of [[i, -F], [i, F], [-F, i], [F, i]]) {
        K.part(postGeo, color, x, 0.65, z, { ry: rand() * 0.2 - 0.1 });
        if (capColor) K.part(new THREE.SphereGeometry(0.16, 6, 4).scale(1, 0.5, 1), capColor, x, 1.32, z);
      }
    }
    for (const y of [0.5, 1.1]) {
      K.part(new THREE.BoxGeometry(F * 2, 0.12, 0.06), color, 0, y, -F + 0.12);
      K.part(new THREE.BoxGeometry(F * 2, 0.12, 0.06), color, 0, y, F - 0.12);
      K.part(new THREE.BoxGeometry(0.06, 0.12, F * 2), color, -F + 0.12, y, 0);
      K.part(new THREE.BoxGeometry(0.06, 0.12, F * 2), color, F - 0.12, y, 0);
    }
  };

  // ------------------------------------------------------------ finish: build merged meshes, return the world
  K.finish = (extra = {}) => {
    for (const { color, sway, list } of buckets.values()) {
      const g = mergeGeometries(list);
      const m = new THREE.Mesh(g, mat(color, { sway }));
      K.solid(m);
    }
    if (shadows.length) {
      const sg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const sm = new THREE.InstancedMesh(sg, blobMaterial(), shadows.length);
      shadows.forEach(([x, z, r], i) => {
        tmp.position.set(x, 0.035, z); tmp.rotation.set(0, 0, 0); tmp.scale.set(r * 2, 1, r * 2); tmp.updateMatrix();
        sm.setMatrixAt(i, tmp.matrix);
      });
      sm.computeBoundingSphere();
      holder.add(sm);
    }
    setDusk(0);
    let last = 0;
    return {
      half,
      colliders: K.colliders, cageColliders: K.cageColliders, ceilings: K.ceilings, sampleables: K.sampleables, darkZones: K.darkZones,
      update(time, camPos, dusk) {
        const dt = Math.min(0.1, Math.max(0, time - last));
        last = time;
        swayTime.value = time;
        setDusk(dusk);
        sky.position.copy(camPos);
        for (const f of K.updaters) f(time, dt, camPos);
      },
      ...extra,
    };
  };
  return K;
}

// Geometry with one solid vertex colour (for small multi-colour meshes).
export function tint(geo, hex) {
  const g = clean(geo);
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
