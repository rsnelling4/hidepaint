// The map: a farm at golden hour that slowly turns to dusk during the hunt.
// Static scenery is merged into one mesh per colour (few draw calls = smooth on
// Quest). Surfaces get world-space detail textures + contact shading from
// props.js. Every surface can be colour-sampled by the paint booth.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  COLORS, UNITS, PROP_GEO, mat, blobMaterial, organic, clean, mergeClean, applyDetail, swayTime, fbm3,
} from './props.js';
import { patchLighting, withLighting, registerZones } from './lighting.js';
import { MAPS } from './maps/meta.mjs';
import { buildHub } from './maps/hub.js';
import { buildJungle } from './maps/jungle.js';
import { buildSnow } from './maps/snow.js';
import { buildBackrooms } from './maps/backrooms.js';
import { buildSchool } from './maps/school.js';

export { COLORS };
const FARM_HALF = 46;
// Size of the current map (the fence keeps you inside -MAP_HALF..MAP_HALF).
export let MAP_HALF = FARM_HALF;
const SPAWNS = MAPS.farm.spawns;

// Build a map by id ('hub', 'farm', 'jungle', 'snow'). Everything it adds lives
// in one group so the map can be swapped without reloading the page.
const BUILDERS = { hub: buildHub, farm: buildFarm, jungle: buildJungle, snow: buildSnow, backrooms: buildBackrooms,
  school: buildSchool, simon: (scene, holder, opts) => buildSchool(scene, holder, { ...opts, simon: true }) };
// opts.seed: the Backrooms maze is generated from a seed the server picks each round
export function buildWorld(scene, id = 'hub', opts = {}) {
  if (!BUILDERS[id] && !(MAPS[id] && BUILDERS[MAPS[id].world])) id = 'hub';
  const holder = new THREE.Group();
  holder.name = 'map:' + id;
  scene.add(holder);
  const w = (BUILDERS[id] || BUILDERS[MAPS[id].world])(scene, holder, opts); // world: reuse another map's buildings (the sandbox)
  w.id = id;
  w.half = w.half || FARM_HALF;
  MAP_HALF = w.half;
  registerZones(w.darkZones);
  w.dispose = () => {
    if (w.onDispose) w.onDispose();
    scene.remove(holder);
    holder.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  };
  return w;
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Colliders are 2D footprints. Optional: top (height you can stand on; no top =
// a full-height wall), climb (can be climbed: hands in VR, hold Space on desktop),
// stand (extra radius you can stand on, e.g. tree branches), climbTo (where a
// desktop climber ends up), platform (only something to stand on, never blocks).
const boxCol = (x, z, w, d, top = null, climb = false) => ({ type: 'box', minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top, climb });
const circ = (x, z, r, top = null, climb = false, stand = 0) => ({ type: 'circle', x, z, r, top, climb, stand });

// Rolling terrain OUTSIDE the play area (inside the fence stays flat).
export function terrainHeight(x, z) {
  const m = Math.max(Math.abs(x), Math.abs(z));
  const k = Math.min(1, Math.max(0, (m - (FARM_HALF + 5)) / 24));
  if (k <= 0) return 0;
  const s = k * k * (3 - 2 * k);
  return s * (1.5 + fbm3(x * 0.035, 0.5, z * 0.035) * 9);
}

// Wind sway for instanced plants (corn, grass, reeds).
function addSway(material, amp) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = swayTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float swayH = max(position.y, 0.0);
        vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float gust = 0.7 + 0.3 * sin(uTime * 0.4 + ip.x * 0.05);
        transformed.x += sin(uTime * 1.6 + ip.x * 0.35 + ip.y * 0.25) * ${amp.toFixed(4)} * swayH * swayH * gust;
        transformed.z += cos(uTime * 1.3 + ip.x * 0.2 - ip.y * 0.3) * ${(amp * 0.6).toFixed(4)} * swayH * swayH * gust;
      #endif`);
    patchLighting(shader);
  };
  material.customProgramCacheKey = () => 'sway' + amp + '|hpL';
}

// Geometry with a solid vertex colour (for single-mesh multi-colour models).
function tint(geo, hex) {
  const g = clean(geo);
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// Day (t=0) -> dusk (t=1) palette
const DAY = { top: 0x4d8fdb, horizon: 0xf3dcb4, sun: 0xfff0d6, sunI: 1.9, hemi: 1.45, hills: 0x7f9a86, lamp: 0x8a8270, sunY: 0.62 };
const DUSK = { top: 0x232a5c, horizon: 0xe9825a, sun: 0xff8c50, sunI: 0.85, hemi: 0.75, hills: 0x4a4462, lamp: 0xffd27a, sunY: 0.12 };

function buildFarm(scene, holder) {
  const MAP_HALF = FARM_HALF;
  const rand = mulberry32(20261210); // same seed => same map for every player
  const between = (a, b) => a + rand() * (b - a);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const colliders = [];
  const cageColliders = [];
  const sampleables = [];
  const root = new THREE.Group();
  root.name = 'world';
  holder.add(root);

  // ------------------------------------------------------------ static geometry batching
  const buckets = new Map();
  const shadows = [];
  const tmp = new THREE.Object3D();
  function part(geo, color, x, y, z, o = {}) {
    tmp.position.set(x, y, z);
    tmp.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    tmp.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
    tmp.updateMatrix();
    const g = clean(geo);
    g.applyMatrix4(tmp.matrix);
    const key = color + '|' + (o.sway || '');
    if (!buckets.has(key)) buckets.set(key, { color, sway: o.sway || 0, list: [] });
    buckets.get(key).list.push(g);
  }
  // place a unit (list of parts around its own origin) with rotation ry
  const unitAt = (list, x, y, z, ry = 0) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const [geo, color, px, py, pz, o = {}] of list) {
      part(geo, color, x + px * c + pz * s, y + py, z - px * s + pz * c, { ...o, ry: (o.ry || 0) + ry });
    }
  };
  const block = (w, h, d, color, x, z, { y = 0, collide = true, round = 0, top = null, climb = false } = {}) => {
    part(round ? new RoundedBoxGeometry(w, h, d, 1, round) : new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
    if (collide) colliders.push(boxCol(x, z, w, d, top, climb));
  };
  const flat = (geo, color, x, z, y) => part(geo, color, x, y, z, { rx: -Math.PI / 2 });
  // axis-aligned footprint that covers a w x d box turned by ry
  const rotBox = (x, z, w, d, ry) => {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    return boxCol(x, z, w * c + d * s, w * s + d * c);
  };
  const ladder = (x, z, ry, h) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const k of [-0.32, 0.32]) part(new THREE.BoxGeometry(0.07, h, 0.07), COLORS.wood, x + k * c, h / 2, z - k * s, { ry });
    for (let y = 0.3; y < h - 0.1; y += 0.34) part(new THREE.CylinderGeometry(0.025, 0.025, 0.64, 5), COLORS.wood, x, y, z, { rz: Math.PI / 2, ry });
  };
  const shadow = (x, z, r) => shadows.push([x, z, r]);

  // ------------------------------------------------------------ sky, light, fog
  const skyU = {
    top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(250, 32, 16), new THREE.ShaderMaterial({
    uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(h, 0.5)) : horizon * 0.92;
        float s = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.35);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  holder.add(sky);

  scene.fog = new THREE.Fog(DAY.horizon, 35, 170);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a6b48, DAY.hemi);
  holder.add(hemi);
  const sun = new THREE.DirectionalLight(DAY.sun, DAY.sunI);
  holder.add(sun);

  // ------------------------------------------------------------ ground (varied colour, hills beyond the fence)
  const groundGeo = new THREE.PlaneGeometry(400, 400, 80, 80);
  groundGeo.rotateX(-Math.PI / 2);
  {
    const pos = groundGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cA = new THREE.Color(0x467f33), cB = new THREE.Color(0x5e9a43), cDry = new THREE.Color(0x8a9a45);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, terrainHeight(x, z));
      const n = 0.5 + 0.5 * Math.sin(x * 0.13 + Math.sin(z * 0.07) * 2) * Math.cos(z * 0.11 - x * 0.05);
      const dry = Math.max(0, Math.sin(x * 0.05 + 1.3) * Math.sin(z * 0.06 - 0.4) - 0.55) * 1.8;
      c.copy(cA).lerp(cB, n).lerp(cDry, Math.min(dry, 0.7));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    groundGeo.computeVertexNormals();
  }
  const groundMat = applyDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), { kind: 'grass', ao: 1 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  root.add(ground);
  sampleables.push(ground);

  // paths + plaza
  flat(new THREE.PlaneGeometry(3, MAP_HALF * 2), COLORS.dirt, 0, 0, 0.01);
  flat(new THREE.PlaneGeometry(MAP_HALF * 2, 3), COLORS.dirt, 0, 0, 0.015);
  flat(new THREE.CircleGeometry(4.5, 40), COLORS.stone, 0, 0, 0.02);
  part(new THREE.TorusGeometry(4.5, 0.09, 4, 48), COLORS.rock, 0, 0.02, 0, { rx: Math.PI / 2 });

  // ------------------------------------------------------------ perimeter rail fence (you can see out)
  const F = MAP_HALF + 0.2;
  const postGeo = mergeClean([new THREE.BoxGeometry(0.18, 1.3, 0.18).translate(0, -0.05, 0), new THREE.ConeGeometry(0.13, 0.18, 4).rotateY(Math.PI / 4).translate(0, 0.69, 0)]);
  for (let i = -F; i <= F + 0.01; i += 2) {
    for (const [x, z] of [[i, -F], [i, F], [-F, i], [F, i]]) part(postGeo, COLORS.fence, x, 0.7, z, { ry: rand() * 0.2 - 0.1 });
  }
  for (const y of [0.55, 1.15]) {
    part(new THREE.BoxGeometry(F * 2, 0.12, 0.06), COLORS.fence, 0, y, -F + 0.12);
    part(new THREE.BoxGeometry(F * 2, 0.12, 0.06), COLORS.fence, 0, y, F - 0.12);
    part(new THREE.BoxGeometry(0.06, 0.12, F * 2), COLORS.fence, -F + 0.12, y, 0);
    part(new THREE.BoxGeometry(0.06, 0.12, F * 2), COLORS.fence, F - 0.12, y, 0);
  }

  // ------------------------------------------------------------ buildings
  // Pitched roof along x: two sloped slabs, optional closed gable ends, ridge cap.
  function roof(cx, cz, w, d, h, rise, gableColor) {
    const run = d / 2 + 0.5;
    const a = Math.atan2(rise, d / 2);
    const L = run / Math.cos(a);
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(w + 0.6, 0.14, L);
      const midZ = (s * run) / 2;
      const midY = h + rise - (rise * run) / (d / 2) / 2 + 0.07;
      part(g, COLORS.roof, cx, midY, cz + midZ, { rx: s * a });
    }
    part(new THREE.BoxGeometry(w + 0.7, 0.14, 0.3), COLORS.wood, cx, h + rise + 0.12, cz);
    if (gableColor != null) {
      const sh = new THREE.Shape();
      sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, rise); sh.closePath();
      const tri = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.15, 0, 0);
      for (const s of [-1, 1]) {
        part(tri, gableColor, cx + (s * w) / 2, h, cz);
        // little attic window on each gable
        part(new THREE.BoxGeometry(0.34, 0.6, 0.6), COLORS.white, cx + s * (w / 2 + 0.02), h + rise * 0.38, cz);
        part(new THREE.BoxGeometry(0.36, 0.45, 0.45), COLORS.glass, cx + s * (w / 2 + 0.03), h + rise * 0.38, cz);
      }
    }
  }
  // A framed window set into a wall that runs along z (visible from both sides).
  function windowOn(x, y, z) {
    const W = 1.0, H = 0.85;
    const B = (sx, sy, sz) => new THREE.BoxGeometry(sx, sy, sz);
    part(B(0.36, H, W), COLORS.glass, x, y, z);
    for (const s of [-1, 1]) {
      part(B(0.4, 0.09, W + 0.14), COLORS.white, x, y + (s * H) / 2, z);
      part(B(0.4, H, 0.09), COLORS.white, x, y, z + (s * W) / 2);
    }
    part(B(0.38, H, 0.06), COLORS.white, x, y, z);
    part(B(0.38, 0.06, W), COLORS.white, x, y, z);
    part(B(0.5, 0.08, W + 0.2), COLORS.white, x, y - H / 2 - 0.08, z); // sill
  }
  function building(cx, cz, w, d, h, wall, floor, doorDir, gap, rise, windowsZ) {
    const t = 0.3;
    block(t, h, d, wall, cx - w / 2, cz);
    block(t, h, d, wall, cx + w / 2, cz);
    const doorZ = cz + (doorDir * d) / 2;
    const backZ = cz - (doorDir * d) / 2;
    block(w, h, t, wall, cx, backZ);
    const seg = (w - gap) / 2;
    block(seg, h, t, wall, cx - w / 2 + seg / 2, doorZ);
    block(seg, h, t, wall, cx + w / 2 - seg / 2, doorZ);
    block(gap, 1, t, wall, cx, doorZ, { y: h - 1, collide: false });
    // white trim: door frame, corners, base board
    const trimZ = doorZ + doorDir * 0.17;
    block(0.16, h - 1, 0.08, COLORS.white, cx - gap / 2, trimZ, { collide: false });
    block(0.16, h - 1, 0.08, COLORS.white, cx + gap / 2, trimZ, { collide: false });
    block(gap + 0.16, 0.16, 0.08, COLORS.white, cx, trimZ, { y: h - 1.08, collide: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(0.4, h, 0.4, COLORS.white, cx + (sx * w) / 2, cz + (sz * d) / 2, { collide: false });
    // doors swung open flat against the front wall, with a white X brace
    const dh = h - 1.1, dw = gap / 2;
    for (const s of [-1, 1]) {
      const x = cx + s * (gap / 2 + dw / 2 + 0.12), z = doorZ + doorDir * 0.2;
      part(new THREE.BoxGeometry(dw, dh, 0.08), wall, x, dh / 2 + 0.05, z);
      const diag = Math.hypot(dw, dh), ang = Math.atan2(dh, dw);
      for (const k of [-1, 1]) part(new THREE.BoxGeometry(diag - 0.1, 0.1, 0.04), COLORS.white, x, dh / 2 + 0.05, z + doorDir * 0.05, { rz: k * ang });
      for (const yy of [0.1, dh]) part(new THREE.BoxGeometry(dw, 0.1, 0.04), COLORS.white, x, yy, z + doorDir * 0.05);
      for (const xx of [-dw / 2 + 0.05, dw / 2 - 0.05]) part(new THREE.BoxGeometry(0.1, dh, 0.04), COLORS.white, x + xx, dh / 2 + 0.05, z + doorDir * 0.05);
    }
    for (const wz of windowsZ) for (const s of [-1, 1]) windowOn(cx + s * (w / 2), h * 0.58, wz);
    // ceiling, roof, floor
    part(new THREE.BoxGeometry(w + 0.1, 0.12, d + 0.1), COLORS.wood, cx, h + 0.06, cz);
    roof(cx, cz, w, d, h + 0.12, rise, wall);
    flat(new THREE.PlaneGeometry(w - 0.3, d - 0.3), floor, cx, cz, 0.025);
    shadow(cx, cz, Math.max(w, d) * 0.8);
  }

  // Red barn full of hay
  building(-17, -15, 12, 9, 4.5, COLORS.barn, COLORS.wood, 1, 3.5, 3, [-17.5, -12.5]);
  for (const [x, z, stack] of [[-21.5, -18, 2], [-19.8, -18, 1], [-13, -18, 2], [-21.5, -14, 1], [-12.5, -13, 1], [-16, -16.5, 0]]) {
    for (let k = 0; k <= stack; k++) unitAt(UNITS.hay, x, 0.45 + k * 0.9, z, k % 2 ? 0.06 : -0.03);
    colliders.push(boxCol(x, z, 1.4, 0.9, 0.9 * (stack + 1), true));
  }
  // loose straw on the barn floor
  for (let i = 0; i < 26; i++) {
    flat(new THREE.CircleGeometry(between(0.2, 0.5), 7), COLORS.hay, -17 + between(-5, 5), -15 + between(-3.8, 3.8), 0.03 + i * 0.0004);
  }

  // Blue shed with crates and barrels
  building(17, 15, 6, 6, 3.2, COLORS.shed, COLORS.wood, -1, 2.2, 1.8, [15.4]);
  unitAt(UNITS.crate(COLORS.crate), 15.3, 0.55, 17, 0.1);
  unitAt(UNITS.crate(COLORS.crateDark), 15.3, 1.65, 17, -0.15);
  colliders.push(boxCol(15.3, 17, 1.1, 1.1, 2.2));
  unitAt(UNITS.crate(COLORS.crate), 18.7, 0.55, 17.2, 0.3);
  colliders.push(boxCol(18.7, 17.2, 1.1, 1.1, 1.1, true));
  // workbench with tools
  block(2.2, 0.08, 0.7, COLORS.wood, 18.9, 14.5, { y: 0.8, collide: false });
  for (const [dx, dz] of [[-1, -0.3], [1, -0.3], [-1, 0.3], [1, 0.3]]) part(new THREE.BoxGeometry(0.08, 0.8, 0.08), COLORS.wood, 18.9 + dx, 0.4, 14.5 + dz);
  colliders.push(boxCol(18.9, 14.5, 2.2, 0.7, 0.84));
  part(new THREE.CylinderGeometry(0.12, 0.1, 0.25, 10), COLORS.iron, 18.3, 1.0, 14.5);
  part(new THREE.BoxGeometry(0.5, 0.06, 0.12), COLORS.red, 19.4, 0.87, 14.4, { ry: 0.4 });
  for (const [x, z] of [[12.8, 11.4], [12.8, 12.8], [21.2, 13.0], [21.2, 14.4]]) {
    unitAt(UNITS.barrel, x, 0.65, z, rand() * 6);
    colliders.push(circ(x, z, 0.42, 1.3));
    shadow(x, z, 0.7);
  }

  // ------------------------------------------------------------ pond (wavy shader water, lilies, ripples)
  const waterU = { uTime: swayTime };
  const waterMat = new THREE.MeshPhongMaterial({ color: COLORS.water, shininess: 120, specular: 0x8899aa });
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterU.uTime;
    shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform float uTime; varying vec3 vWPos;\n' + shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 wp = vWPos.xz;
        float c1 = cos(wp.x * 1.7 + uTime * 1.3), c2 = cos((wp.x + wp.y) * 2.3 - uTime * 1.7), c3 = cos(wp.y * 1.9 - uTime * 1.1);
        vec2 grd = vec2(c1 * 0.6 + c2 * 0.4, c3 * 0.6 + c2 * 0.4) * 0.16;
        normal = normalize((viewMatrix * vec4(normalize(vec3(-grd.x, 1.0, -grd.y)), 0.0)).xyz);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float edge = smoothstep(3.2, 5.0, length(vWPos.xz - vec2(15.0, -15.0)));
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.75, diffuseColor.rgb * 1.25 + vec3(0.05, 0.08, 0.04), edge);`);
  };
  waterMat.customProgramCacheKey = () => 'water';
  withLighting(waterMat);
  const water = new THREE.Mesh(new THREE.CircleGeometry(5, 48), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(15, 0.03, -15);
  root.add(water);
  sampleables.push(water);
  colliders.push({ type: 'circle', x: 15, z: -15, r: 4.7 });
  flat(new THREE.RingGeometry(4.95, 5.4, 48), COLORS.dirt, 15, -15, 0.028);
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2, r = between(1, 4);
    const x = 15 + Math.cos(a) * r, z = -15 + Math.sin(a) * r;
    flat(new THREE.CircleGeometry(between(0.25, 0.4), 12, 0.4, Math.PI * 2 - 0.4), COLORS.lily, x, z, 0.045);
    if (rand() < 0.5) part(new THREE.SphereGeometry(0.07, 6, 4), COLORS.pink, x + 0.05, 0.08, z);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rand() * 0.3;
    const s = between(0.5, 1.1);
    const x = 15 + Math.cos(a) * 5.6, z = -15 + Math.sin(a) * 5.6;
    part(organic(new THREE.IcosahedronGeometry(s, 2), s * 0.28, 1.6 / s, i, -s * 0.35), COLORS.rock, x, s * 0.3, z, { ry: rand() * 6 });
    colliders.push(circ(x, z, s * 0.85, s * 0.9, true));
  }
  const ripples = [];
  const rippleGeo = new THREE.RingGeometry(0.9, 1, 32);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    m.position.y = 0.05;
    root.add(m);
    ripples.push({ m, start: i * 1.3 });
  }

  // ------------------------------------------------------------ colourful block playground
  const blockColors = [COLORS.red, COLORS.blue, COLORS.yellow, COLORS.purple, COLORS.orange, COLORS.white, COLORS.pink];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const x = -15 + i * 3.6 + between(-0.4, 0.4), z = 15 + j * 3.6 + between(-0.4, 0.4);
      const w = between(1.2, 2.3), d = between(1.2, 2.3), h = i === 0 && j === 0 ? 4 : between(1.0, 3.0);
      block(w, h, d, pick(blockColors), x, z, { round: 0.12, top: h, climb: true });
      shadow(x, z, Math.max(w, d) * 0.9);
    }
  }

  // ------------------------------------------------------------ crate yard
  const cells = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) cells.push([i, j]);
  cells.sort(() => rand() - 0.5);
  for (const [i, j] of cells.slice(0, 11)) {
    const x = -2.6 + i * 1.3, z = -23 + j * 1.3;
    const n = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) unitAt(UNITS.crate((i + j + k) % 2 ? COLORS.crate : COLORS.crateDark), x, 0.55 + k * 1.1, z, (rand() - 0.5) * 0.25);
    colliders.push(boxCol(x, z, 1.1, 1.1, n * 1.1, true));
    shadow(x, z, 0.95);
  }

  // ------------------------------------------------------------ hay rolls
  const rollGeo = new THREE.CylinderGeometry(0.8, 0.8, 1.4, 24, 1);
  const rollFace = new THREE.CircleGeometry(0.78, 24);
  for (let i = 0; i < 7; i++) {
    const x = between(20, 28), z = between(2.5, 9), ry = between(-0.3, 0.3);
    part(rollGeo, COLORS.hay, x, 0.8, z, { rz: Math.PI / 2, ry });
    for (const s of [-1, 1]) {
      part(new THREE.TorusGeometry(0.45, 0.05, 4, 20), COLORS.twine, x + Math.cos(ry) * s * 0.71, 0.8, z - Math.sin(ry) * s * 0.71, { ry: ry + Math.PI / 2 });
      part(rollFace, COLORS.burlap, x + Math.cos(ry) * s * 0.705, 0.8, z - Math.sin(ry) * s * 0.705, { ry: ry + (s * Math.PI) / 2 });
    }
    colliders.push(boxCol(x, z, 1.4, 1.6, 1.6, true));
    shadow(x, z, 1.1);
  }

  // ------------------------------------------------------------ well (centre of the plaza)
  part(new THREE.CylinderGeometry(0.95, 1.0, 0.8, 24), COLORS.stone, 0, 0.4, 0);
  part(new THREE.TorusGeometry(0.97, 0.08, 6, 28), COLORS.rock, 0, 0.82, 0, { rx: Math.PI / 2 });
  flat(new THREE.CircleGeometry(0.85, 24), 0x0d141d, 0, 0, 0.6);
  part(new THREE.BoxGeometry(0.12, 1.6, 0.12), COLORS.wood, -0.85, 1.4, 0);
  part(new THREE.BoxGeometry(0.12, 1.6, 0.12), COLORS.wood, 0.85, 1.4, 0);
  part(new THREE.CylinderGeometry(0.07, 0.07, 1.8, 8), COLORS.wood, 0, 1.75, 0, { rz: Math.PI / 2 });
  part(new THREE.BoxGeometry(0.05, 0.3, 0.05), COLORS.iron, 1.0, 1.62, 0);
  part(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 3), COLORS.twine, 0, 1.45, 0);
  part(new THREE.CylinderGeometry(0.15, 0.12, 0.22, 10), COLORS.barrel, 0, 1.06, 0);
  roof(0, 0, 1.8, 1.4, 2.2, 0.6, null);
  colliders.push(circ(0, 0, 1.0, 0.86));
  shadow(0, 0, 1.6);

  // Lamp posts around the plaza (they glow at dusk)
  const lampPos = [[3.4, 3.4], [-3.4, 3.4], [-3.4, -3.4], [3.4, -3.4]];
  const bulbGeos = [];
  for (const [x, z] of lampPos) {
    part(new THREE.CylinderGeometry(0.06, 0.1, 2.7, 10), COLORS.lamp, x, 1.35, z);
    part(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 10), COLORS.lamp, x, 0.06, z);
    part(new THREE.ConeGeometry(0.28, 0.2, 4), COLORS.lamp, x, 3.15, z, { ry: Math.PI / 4 });
    part(new THREE.BoxGeometry(0.3, 0.05, 0.3), COLORS.lamp, x, 2.62, z);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) part(new THREE.BoxGeometry(0.03, 0.42, 0.03), COLORS.lamp, x + dx * 0.13, 2.84, z + dz * 0.13);
    const b = new THREE.BoxGeometry(0.22, 0.36, 0.22);
    b.translate(x, 2.84, z);
    bulbGeos.push(b);
    colliders.push({ type: 'circle', x, z, r: 0.12 });
  }
  const bulbs = new THREE.Mesh(mergeGeometries(bulbGeos), new THREE.MeshBasicMaterial({ color: DAY.lamp }));
  root.add(bulbs);

  // ------------------------------------------------------------ windmill (landmark, spinning)
  const WM = { x: 25, z: -25 };
  part(new THREE.CylinderGeometry(1.0, 1.7, 9, 16), COLORS.white, WM.x, 4.5, WM.z);
  part(new THREE.CylinderGeometry(1.75, 1.8, 0.5, 16), COLORS.stone, WM.x, 0.25, WM.z);
  part(new THREE.CylinderGeometry(1.45, 1.45, 0.12, 16), COLORS.wood, WM.x, 6.0, WM.z);
  part(new THREE.TorusGeometry(1.45, 0.04, 4, 24), COLORS.wood, WM.x, 6.5, WM.z, { rx: Math.PI / 2 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    part(new THREE.BoxGeometry(0.05, 0.5, 0.05), COLORS.wood, WM.x + Math.cos(a) * 1.45, 6.25, WM.z + Math.sin(a) * 1.45);
  }
  part(new THREE.ConeGeometry(1.4, 2.2, 16), COLORS.barn, WM.x, 10.1, WM.z);
  part(new THREE.SphereGeometry(0.18, 8, 6), COLORS.yellow, WM.x, 11.25, WM.z);
  const toC = Math.atan2(-WM.x, -WM.z);
  part(new THREE.BoxGeometry(0.9, 1.6, 0.12), COLORS.wood, WM.x + Math.sin(toC) * 1.62, 0.8, WM.z + Math.cos(toC) * 1.62, { ry: toC });
  part(new THREE.BoxGeometry(0.5, 0.6, 0.12), COLORS.glass, WM.x + Math.sin(toC) * 1.3, 4.2, WM.z + Math.cos(toC) * 1.3, { ry: toC, rx: -0.07 });
  colliders.push({ type: 'circle', x: WM.x, z: WM.z, r: 1.7 });
  shadow(WM.x, WM.z, 2.6);
  const blades = new THREE.Group();
  blades.position.set(WM.x, 8.2, WM.z);
  blades.lookAt(0, 8.2, 0);
  blades.translateZ(1.3);
  const rotor = new THREE.Group();
  blades.add(rotor);
  rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.5, 12).rotateX(Math.PI / 2), mat(COLORS.wood)));
  {
    const sail = [new THREE.BoxGeometry(0.12, 4.4, 0.1).translate(0, 2.4, 0)];
    for (let k = 0; k < 9; k++) sail.push(new THREE.BoxGeometry(0.8, 0.05, 0.05).translate(0.45, 0.6 + k * 0.48, 0.03));
    sail.push(new THREE.BoxGeometry(0.05, 4.0, 0.05).translate(0.83, 2.6, 0.03));
    const frame = mergeClean(sail);
    const cloth = new THREE.PlaneGeometry(0.72, 3.9).translate(0.47, 2.6, 0.06);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      arm.add(new THREE.Mesh(frame, mat(COLORS.wood)));
      const c = new THREE.Mesh(cloth, new THREE.MeshLambertMaterial({ color: 0xf2ead8, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
      arm.add(c);
      rotor.add(arm);
      sampleables.push(c);
    }
  }
  root.add(blades);

  // ------------------------------------------------------------ tractor
  const TR = { x: 9, z: 21 };
  part(new RoundedBoxGeometry(2.2, 0.9, 1.0, 2, 0.15), COLORS.tractor, TR.x + 0.3, 1.05, TR.z);
  part(new THREE.BoxGeometry(0.06, 0.6, 0.8), COLORS.black, TR.x + 1.41, 1.05, TR.z);
  for (let k = 0; k < 4; k++) part(new THREE.BoxGeometry(0.07, 0.05, 0.85), COLORS.iron, TR.x + 1.43, 0.85 + k * 0.13, TR.z);
  // cab
  for (const [dx, dz] of [[-0.25, -0.55], [-1.15, -0.55], [-0.25, 0.55], [-1.15, 0.55]]) part(new THREE.BoxGeometry(0.08, 1.4, 0.08), COLORS.black, TR.x + dx, 2.05, TR.z + dz);
  part(new RoundedBoxGeometry(1.3, 0.12, 1.4, 1, 0.05), COLORS.tractor, TR.x - 0.7, 2.78, TR.z);
  part(new THREE.BoxGeometry(0.5, 0.12, 0.5), COLORS.black, TR.x - 0.85, 1.55, TR.z);
  part(new THREE.BoxGeometry(0.1, 0.5, 0.5), COLORS.black, TR.x - 1.08, 1.8, TR.z);
  part(new THREE.TorusGeometry(0.18, 0.025, 4, 16), COLORS.black, TR.x - 0.35, 1.85, TR.z, { ry: Math.PI / 2, rz: 0.5 });
  part(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 8), COLORS.iron, TR.x + 0.9, 1.9, TR.z + 0.3);
  part(new THREE.CylinderGeometry(0.08, 0.06, 0.1, 8), COLORS.black, TR.x + 0.9, 2.42, TR.z + 0.3);
  const bigWheel = new THREE.CylinderGeometry(0.75, 0.75, 0.42, 22);
  const smallWheel = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 18);
  const lug = new THREE.BoxGeometry(0.1, 0.12, 0.44);
  for (const s of [-1, 1]) {
    part(bigWheel, COLORS.black, TR.x - 0.7, 0.75, TR.z + s * 0.78, { rx: Math.PI / 2 });
    part(new THREE.CylinderGeometry(0.35, 0.35, 0.44, 14), COLORS.yellow, TR.x - 0.7, 0.75, TR.z + s * 0.79, { rx: Math.PI / 2 });
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      part(lug, COLORS.black, TR.x - 0.7 + Math.cos(a) * 0.76, 0.75 + Math.sin(a) * 0.76, TR.z + s * 0.78, { rz: a });
    }
    part(smallWheel, COLORS.black, TR.x + 1.1, 0.42, TR.z + s * 0.68, { rx: Math.PI / 2 });
    part(new THREE.CylinderGeometry(0.2, 0.2, 0.32, 12), COLORS.yellow, TR.x + 1.1, 0.42, TR.z + s * 0.69, { rx: Math.PI / 2 });
  }
  colliders.push(boxCol(TR.x, TR.z, 3.0, 2.0, 1.5, true));
  shadow(TR.x, TR.z, 2.2);

  // ------------------------------------------------------------ log pile
  const logGeo = new THREE.CylinderGeometry(0.25, 0.25, 2.4, 12);
  const logEnd = new THREE.CircleGeometry(0.23, 12);
  [[-0.5, 0.25], [0, 0.25], [0.5, 0.25], [-0.25, 0.68], [0.25, 0.68], [0, 1.11]].forEach(([dz, y]) => {
    const dx = between(-0.1, 0.1);
    part(logGeo, COLORS.bark, -9 + dx, y, -26 + dz, { rz: Math.PI / 2 });
    part(logEnd, 0xc49a62, -9 + dx + 1.205, y, -26 + dz, { ry: Math.PI / 2 });
    part(logEnd, 0xc49a62, -9 + dx - 1.205, y, -26 + dz, { ry: -Math.PI / 2 });
  });
  part(new THREE.CylinderGeometry(0.35, 0.42, 0.5, 12), COLORS.bark, -7.2, 0.25, -24.8);
  part(new THREE.BoxGeometry(0.06, 0.5, 0.04), COLORS.wood, -7.2, 0.7, -24.8, { rz: 0.3 });
  part(new THREE.BoxGeometry(0.22, 0.12, 0.04), COLORS.iron, -7.12, 0.5, -24.8, { rz: 0.3 });
  colliders.push(boxCol(-9, -26, 2.4, 1.6, 1.36, true));
  shadow(-9, -26, 1.6);

  // ------------------------------------------------------------ pumpkin patch (ribbed pumpkins + vines)
  const pumpkinGeo = (() => {
    const g = new THREE.SphereGeometry(0.35, 20, 12);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const a = Math.atan2(v.z, v.x);
      const rib = 1 - 0.09 * Math.pow(Math.abs(Math.cos(a * 4)), 0.5);
      v.x *= rib; v.z *= rib;
      v.y *= 0.72;
      if (Math.abs(v.y) > 0.22) { v.x *= 0.96; v.z *= 0.96; }
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  })();
  const stemGeo = new THREE.CylinderGeometry(0.025, 0.045, 0.16, 6).rotateZ(0.2);
  for (let i = 0; i < 10; i++) {
    const x = 10 + between(-2, 2), z = 8 + between(-2, 2), s = between(0.7, 1.3);
    part(pumpkinGeo, COLORS.pumpkin, x, 0.24 * s, z, { sx: s, sy: s, sz: s, ry: rand() * 6 });
    part(stemGeo, COLORS.lily, x, 0.5 * s, z);
    flat(new THREE.CircleGeometry(0.22, 6), COLORS.lily, x + between(-0.5, 0.5), z + between(-0.5, 0.5), 0.03);
  }

  // ------------------------------------------------------------ cornfield (walk-in, sways)
  const CORN = { minX: -29, maxX: -18.5, minZ: -8.5, maxZ: 9.5 };
  const SCARE = { x: -23.5, z: 5.5 };
  {
    const leaf = (len, ang, ry, y) => {
      const g = new THREE.PlaneGeometry(len, 0.09, 2, 1).translate(len / 2, 0, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = p.getX(i) / len;
        p.setY(i, p.getY(i) * (1 - t * 0.8));
        p.setZ(i, t * t * 0.25); // droops down after the rotation below
      }
      return g.rotateX(Math.PI / 2).rotateZ(ang).rotateY(ry).translate(0, y, 0);
    };
    const stalk = new THREE.CylinderGeometry(0.03, 0.045, 2.3, 5).translate(0, 1.15, 0);
    const tassel = new THREE.ConeGeometry(0.06, 0.35, 4).translate(0, 2.45, 0);
    const cob = new THREE.CylinderGeometry(0.05, 0.04, 0.25, 6).rotateZ(0.4).translate(0.07, 1.3, 0);
    const cornGeo = mergeClean([stalk, leaf(0.55, 0.5, 0, 0.9), leaf(0.55, 0.45, Math.PI, 1.3), leaf(0.5, 0.55, 1.6, 1.65), leaf(0.45, 0.5, -1.4, 1.95), tassel, cob]);
    const spots = [];
    for (let x = CORN.minX; x <= CORN.maxX; x += 0.75) {
      for (let z = CORN.minZ; z <= CORN.maxZ; z += 0.6) {
        if (Math.abs(z) < 1.8) continue; // path through the field
        if (Math.hypot(x - SCARE.x, z - SCARE.z) < 0.9) continue;
        spots.push([x + between(-0.12, 0.12), z + between(-0.12, 0.12)]);
      }
    }
    const cornMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    addSway(cornMat, 0.018);
    const corn = new THREE.InstancedMesh(cornGeo, cornMat, spots.length);
    const c = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const s = between(0.85, 1.15);
      tmp.position.set(x, 0, z);
      tmp.rotation.set(0, rand() * Math.PI * 2, 0);
      tmp.scale.set(1, s, 1);
      tmp.updateMatrix();
      corn.setMatrixAt(i, tmp.matrix);
      corn.setColorAt(i, c.setHex(COLORS.corn).offsetHSL(between(-0.02, 0.02), 0, between(-0.06, 0.05)));
    });
    corn.computeBoundingSphere();
    root.add(corn);
    sampleables.push(corn);
    flat(new THREE.PlaneGeometry(CORN.maxX - CORN.minX + 1, CORN.maxZ - CORN.minZ + 1), 0x7a6a40, (CORN.minX + CORN.maxX) / 2, (CORN.minZ + CORN.maxZ) / 2, 0.008);
  }
  // Scarecrow
  part(new THREE.CylinderGeometry(0.05, 0.06, 2.3, 6), COLORS.bark, SCARE.x, 1.15, SCARE.z);
  part(new THREE.BoxGeometry(1.6, 0.09, 0.09), COLORS.bark, SCARE.x, 1.65, SCARE.z);
  part(new RoundedBoxGeometry(0.62, 0.7, 0.3, 1, 0.08), COLORS.plaid, SCARE.x, 1.45, SCARE.z);
  for (const s of [-1, 1]) {
    part(new THREE.CylinderGeometry(0.1, 0.12, 0.55, 8), COLORS.plaid, SCARE.x + s * 0.5, 1.65, SCARE.z, { rz: Math.PI / 2 });
    part(new THREE.ConeGeometry(0.1, 0.2, 6), COLORS.hay, SCARE.x + s * 0.85, 1.65, SCARE.z, { rz: -s * Math.PI / 2 });
  }
  part(new THREE.SphereGeometry(0.25, 12, 10), COLORS.burlap, SCARE.x, 2.05, SCARE.z);
  for (const s of [-1, 1]) part(new THREE.BoxGeometry(0.07, 0.07, 0.02), COLORS.black, SCARE.x + s * 0.09, 2.1, SCARE.z - 0.245, { rz: 0.785 });
  part(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 16), COLORS.hay, SCARE.x, 2.24, SCARE.z);
  part(new THREE.CylinderGeometry(0.17, 0.22, 0.3, 14), COLORS.hay, SCARE.x, 2.4, SCARE.z);
  part(new THREE.CylinderGeometry(0.225, 0.225, 0.06, 14), COLORS.red, SCARE.x, 2.29, SCARE.z);
  colliders.push({ type: 'circle', x: SCARE.x, z: SCARE.z, r: 0.2 });

  // ------------------------------------------------------------ monster cage (blocks the monster during hiding)
  const C = SPAWNS.monster;
  flat(new THREE.PlaneGeometry(3.4, 3.4), COLORS.black, C.x, C.z, 0.03);
  const barGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6);
  for (let i = 0; i <= 6; i++) {
    const o = -1.6 + (i * 3.2) / 6;
    for (const [x, z] of [[C.x + o, C.z - 1.6], [C.x + o, C.z + 1.6], [C.x - 1.6, C.z + o], [C.x + 1.6, C.z + o]]) part(barGeo, COLORS.iron, x, 1.3, z);
  }
  block(3.4, 0.15, 3.4, COLORS.iron, C.x, C.z, { y: 2.6, collide: false });
  for (const s of [-1, 1]) block(3.4, 0.1, 0.1, COLORS.iron, C.x, C.z + s * 1.6, { y: 0.9, collide: false });
  cageColliders.push(boxCol(C.x, C.z - 1.6, 3.4, 0.1), boxCol(C.x, C.z + 1.6, 3.4, 0.1),
    boxCol(C.x - 1.6, C.z, 0.1, 3.4), boxCol(C.x + 1.6, C.z, 0.1, 3.4));

  // ------------------------------------------------------------ the Dark Hollow (NW corner): a dense, shadowy grove
  const HOLLOW = { minX: -31.6, minZ: 19.5, maxX: -19.5, maxZ: 31.6 };
  {
    const glowCaps = [];
    for (let i = 0; i < 26; i++) {
      const x = between(HOLLOW.minX + 1, HOLLOW.maxX - 0.5), z = between(HOLLOW.minZ + 0.5, HOLLOW.maxZ - 1);
      if (i > 3 && Math.hypot(x - -25.5, z - 25.5) < 2.2) continue; // small clearing in the middle
      const H = between(6, 9), R = between(1.3, 2.0), base = between(0.8, 1.4);
      part(new THREE.CylinderGeometry(0.16, 0.3, base + 0.6, 7), COLORS.bark, x, (base + 0.6) / 2, z);
      for (let k = 0; k < 4; k++) {
        const r = R * (1 - k * 0.2), th = H * (0.34 - k * 0.04);
        part(organic(new THREE.ConeGeometry(r, th, 10, 2), r * 0.14, 2.4, 300 + i * 4 + k), COLORS.hollow, x, base + k * H * 0.2 + th / 2, z, { sway: 0.012, ry: rand() * 6 });
      }
      colliders.push(circ(x, z, 0.32, base + 0.7, true, 0.8)); // climb up into the dark branches
      shadow(x, z, 2);
      if (rand() < 0.5) { // hanging moss
        for (let k = 0; k < 3; k++) part(new THREE.ConeGeometry(0.06, between(0.5, 1.1), 4).rotateX(Math.PI), COLORS.moss, x + between(-0.9, 0.9), base + between(0.4, 1.6), z + between(-0.9, 0.9));
      }
      // faintly glowing mushrooms at the roots (they don't light anything up)
      for (let k = 0; k < 2; k++) {
        const a = rand() * 6, d = between(0.4, 0.8);
        glowCaps.push(new THREE.SphereGeometry(0.07, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(x + Math.cos(a) * d, 0.08, z + Math.sin(a) * d));
      }
    }
    // a canopy roof of dark leaves
    for (let i = 0; i < 14; i++) {
      const s = between(2.5, 3.5);
      part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.2, 1.2 / s, 400 + i), COLORS.hollow, between(HOLLOW.minX + 1, HOLLOW.maxX - 1), between(7.5, 9.5), between(HOLLOW.minZ + 1, HOLLOW.maxZ - 1), { sy: 0.45, sway: 0.004 });
    }
    // fallen log + stones in the clearing
    part(new THREE.CylinderGeometry(0.32, 0.36, 3.4, 10), COLORS.bark, -25.5, 0.32, 24.6, { rz: Math.PI / 2, ry: 0.6 });
    colliders.push(circ(-25.5, 24.6, 0.6, 0.68));
    for (let i = 0; i < 4; i++) part(organic(new THREE.IcosahedronGeometry(0.5, 1), 0.15, 2, 500 + i, -0.15), COLORS.rock, -24 + between(-1.5, 1.5), 0.15, 26.8 + between(-1, 1));
    flat(new THREE.CircleGeometry(6.5, 24), 0x3c4a2c, -25.5, 25.5, 0.006);
    const glow = new THREE.Mesh(mergeGeometries(glowCaps.map((g) => g.toNonIndexed())), new THREE.MeshBasicMaterial({ color: 0x6fffd2 }));
    root.add(glow);
  }

  // ------------------------------------------------------------ hedge maze (north, next to the monster's cage)
  const MAZE = { x0: -12, z0: 21.2, cols: 4, rows: 4, cell: 2.2 };
  {
    const { x0, z0, cols, rows, cell } = MAZE;
    // H[r][c]: hedge along x at line r under cell column c. V[r][c]: hedge along z at line c beside row r.
    const H = [...Array(rows + 1)].map(() => Array(cols).fill(true));
    const V = [...Array(rows)].map(() => Array(cols + 1).fill(true));
    const seen = new Set(['0,0']), stack = [[0, 0]];
    while (stack.length) { // random depth-first maze (same for everyone: seeded)
      const [r, c] = stack[stack.length - 1];
      const nb = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < rows && b < cols && !seen.has(a + ',' + b));
      if (!nb.length) { stack.pop(); continue; }
      const [a, b] = nb[Math.floor(rand() * nb.length)];
      if (a !== r) H[Math.max(a, r)][c] = false; else V[r][Math.max(b, c)] = false;
      seen.add(a + ',' + b);
      stack.push([a, b]);
    }
    H[0][0] = false; H[0][2] = false; V[1][cols] = false; V[3][0] = false; // ways in and out
    for (let i = 0; i < 2; i++) H[1 + Math.floor(rand() * (rows - 1))][Math.floor(rand() * cols)] = false; // a couple of loops
    const hedge = (x, z, len, alongX) => {
      const w = alongX ? len + 0.55 : 0.6, d = alongX ? 0.6 : len + 0.55;
      part(new RoundedBoxGeometry(w, 2.15, d, 2, 0.24), COLORS.hedge, x, 1.075, z);
      part(organic(new THREE.IcosahedronGeometry(0.55, 1), 0.12, 2.2, Math.floor(x * 7 + z * 13)), COLORS.hedge, x + between(-0.4, 0.4) * (alongX ? 1 : 0), 2.05, z + between(-0.4, 0.4) * (alongX ? 0 : 1), { sy: 0.55 });
      colliders.push(boxCol(x, z, w, d));
    };
    for (let r = 0; r <= rows; r++) for (let c = 0; c < cols; c++) if (H[r][c]) hedge(x0 + (c + 0.5) * cell, z0 + r * cell, cell, true);
    for (let r = 0; r < rows; r++) for (let c = 0; c <= cols; c++) if (V[r][c]) hedge(x0 + c * cell, z0 + (r + 0.5) * cell, cell, false);
    flat(new THREE.PlaneGeometry(cols * cell + 0.6, rows * cell + 0.6), 0x8a7a5a, x0 + (cols * cell) / 2, z0 + (rows * cell) / 2, 0.007);
    // a stone bench + bird bath to hide behind in the middle
    part(new THREE.CylinderGeometry(0.35, 0.25, 0.8, 10), COLORS.stone, x0 + cell * 1.5, 0.4, z0 + cell * 2.5);
    part(new THREE.CylinderGeometry(0.5, 0.42, 0.14, 14), COLORS.stone, x0 + cell * 1.5, 0.86, z0 + cell * 2.5);
    colliders.push(circ(x0 + cell * 1.5, z0 + cell * 2.5, 0.45, 0.93));
  }

  // ------------------------------------------------------------ watchtower (climb the ladder, crouch behind the walls)
  const TW = { x: 7, z: -12, h: 3.2 };
  {
    const { x, z, h } = TW;
    const B = (a, b, c) => new THREE.BoxGeometry(a, b, c);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) part(B(0.24, h + 2.3, 0.24), COLORS.wood, x + sx * 1.15, (h + 2.3) / 2, z + sz * 1.15);
    for (const s of [-1, 1]) { // plank-clad storage room underneath
      part(B(2.2, h - 0.1, 0.08), COLORS.crateDark, x, (h - 0.1) / 2, z + s * 1.1);
      part(B(0.08, h - 0.1, 2.2), COLORS.crateDark, x + s * 1.1, (h - 0.1) / 2, z);
      for (const y of [0.9, 2.1]) part(B(2.3, 0.12, 0.1), COLORS.wood, x, y, z + s * 1.16, { rz: s * 0.5 });
    }
    part(B(2.8, 0.16, 2.8), COLORS.wood, x, h - 0.08, z); // deck
    part(B(2.5, 1.0, 0.08), COLORS.crate, x, h + 0.5, z - 1.25);
    part(B(0.08, 1.0, 2.5), COLORS.crate, x - 1.25, h + 0.5, z);
    part(B(0.08, 1.0, 2.5), COLORS.crate, x + 1.25, h + 0.5, z);
    for (const s of [-1, 1]) part(B(0.75, 1.0, 0.08), COLORS.crate, x + s * 0.875, h + 0.5, z + 1.25);
    part(B(3.1, 0.12, 3.1), COLORS.roof, x, h + 2.36, z);
    part(new THREE.ConeGeometry(2.3, 0.9, 4), COLORS.roof, x, h + 2.85, z, { ry: Math.PI / 4 });
    ladder(x, z + 1.3, 0, h + 0.9);
    colliders.push(boxCol(x, z, 2.4, 2.4, h));
    colliders.push({ ...boxCol(x, z + 1.32, 0.8, 0.22, h, true), climbTo: { x, z: z + 0.4 } });
    for (const c of [boxCol(x, z - 1.25, 2.5, 0.1), boxCol(x - 1.25, z, 0.1, 2.5), boxCol(x + 1.25, z, 0.1, 2.5),
      boxCol(x - 0.875, z + 1.25, 0.75, 0.1), boxCol(x + 0.875, z + 1.25, 0.75, 0.1)]) colliders.push({ ...c, top: h + 1.0 });
    shadow(x, z, 2.2);
  }

  // ------------------------------------------------------------ Echo Cave (far south): tunnels, a crystal grotto and secret spots
  // Grid, 1 char per cell, row 0 = the entrance side (north). # rock, . floor, c crawl tunnel
  // (crouch to get through), F fake wall (looks solid, walk straight through it), L raised
  // ledge (climb up), W underground pool.
  //   north-west: a secret den, only reachable through the crawl tunnel from the grotto
  //   east:       a hidden stash room behind the fake wall
  //   back wall:  a raised ledge alcove up in the dark
  const CAVE = {
    x0: 6, z0: -34, cell: 1.4, H: 3.2,
    map: [
      '#########..#########',
      '#...#####..#########',
      '##c##..........#...#',
      '#...#..........F...#',
      '#..............#...#',
      '#...#.......WWW#####',
      '#...####LL##########',
      '####################',
    ],
  };
  CAVE.cols = CAVE.map[0].length; CAVE.rows = CAVE.map.length;
  CAVE.minX = CAVE.x0; CAVE.maxX = CAVE.x0 + CAVE.cols * CAVE.cell;
  CAVE.maxZ = CAVE.z0; CAVE.minZ = CAVE.z0 - CAVE.rows * CAVE.cell;
  const caveCeilings = [];
  {
    const { x0, z0, cell, H, map, rows, cols } = CAVE;
    const at = (r, c) => (r < 0 || c < 0 || r >= rows || c >= cols ? '#' : map[r][c]);
    const solid = (r, c) => at(r, c) === '#' || at(r, c) === 'F';
    const cx = (c) => x0 + (c + 0.5) * cell, cz = (r) => z0 - (r + 0.5) * cell;
    const den = (r, c) => r === 1 && c >= 1 && c <= 3;
    const ceilH = (r, c) => (at(r, c) === 'c' ? 1.3 : den(r, c) ? 2.1 : H);
    const WALL_H = H + 0.35;
    const wallGeo = new RoundedBoxGeometry(cell + 0.1, WALL_H, cell + 0.1, 1, 0.12);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ch = map[r][c];
        if (ch === '#' || ch === 'F') {
          const border = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
          let near = false;
          for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!solid(r + dr, c + dc)) near = true;
          if (!border && !near) continue; // buried inside the hill
          part(wallGeo, COLORS.caveRock, cx(c), WALL_H / 2, cz(r), { ry: ((r * 7 + c * 3) % 4) * (Math.PI / 2) });
          continue;
        }
        // open cell: ceiling above, floor below
        const h = ceilH(r, c);
        if (h < H) part(new THREE.BoxGeometry(cell + 0.04, WALL_H - h, cell + 0.04), COLORS.caveRock, cx(c), h + (WALL_H - h) / 2, cz(r));
        else part(new THREE.BoxGeometry(cell + 0.04, 0.3, cell + 0.04), COLORS.caveRock, cx(c), H + 0.15, cz(r));
        caveCeilings.push({ minX: cx(c) - cell / 2, maxX: cx(c) + cell / 2, minZ: cz(r) - cell / 2, maxZ: cz(r) + cell / 2, y: h - 0.05 });
        if (ch === 'c') colliders.push({ ...boxCol(cx(c), cz(r), cell, cell), crawl: 1.25 }); // only if you crouch
        if (ch === 'L') {
          part(new RoundedBoxGeometry(cell + 0.05, 1.5, cell + 0.05, 1, 0.1), COLORS.caveRock, cx(c), 0.75, cz(r));
          colliders.push(boxCol(cx(c), cz(r), cell, cell, 1.5, true));
        }
        if (ch === 'W') {
          flat(new THREE.PlaneGeometry(cell, cell), 0x1b3a52, cx(c), cz(r), 0.06);
          colliders.push(boxCol(cx(c), cz(r), cell, cell));
        }
      }
    }
    // wall colliders: one box per horizontal run of real rock (the fake wall F has none!)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (map[r][c] !== '#') continue;
        let e = c;
        while (e + 1 < cols && map[r][e + 1] === '#') e++;
        colliders.push(boxCol((cx(c) + cx(e)) / 2, cz(r), (e - c + 1) * cell, cell));
        c = e;
      }
    }
    flat(new THREE.PlaneGeometry(cols * cell, rows * cell), 0x2a2622, (CAVE.minX + CAVE.maxX) / 2, (CAVE.minZ + CAVE.maxZ) / 2, 0.018);
    // the hill on top (bottoms sit on the roof so nothing pokes into the tunnels)
    for (let i = 0; i < 9; i++) {
      const s = between(3.2, 4.6);
      const hx = between(CAVE.minX + s * 0.5, CAVE.maxX - s * 0.5), hz = between(CAVE.minZ + s * 0.45, CAVE.maxZ - s * 0.45);
      part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.18, 1.3 / s, 700 + i), i % 3 ? COLORS.grass : COLORS.caveRock, hx, WALL_H + s * 0.42, hz, { sy: 0.38, ry: rand() * 6 });
    }
    // boulders round the outside + timber frame at the mouth
    for (let i = 0; i < 22; i++) {
      const side = i % 3, s = between(0.6, 1.1);
      const bx = side === 0 ? CAVE.minX - 0.4 : side === 1 ? CAVE.maxX + 0.4 : between(CAVE.minX, CAVE.maxX);
      const bz = side === 2 ? CAVE.maxZ + 0.5 : between(CAVE.minZ + 1, CAVE.maxZ - 0.5);
      if (side === 2 && Math.abs(bx - cx(9.5)) < 2 + s) continue; // keep the mouth clear
      part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.25, 1.6 / s, 720 + i, -s * 0.3), COLORS.caveRock, bx, s * 0.4, bz, { ry: rand() * 6 });
      colliders.push(circ(bx, bz, s * 0.75, s * 0.95, true));
    }
    const mx = cx(9.5);
    for (const s of [-1, 1]) part(new THREE.BoxGeometry(0.25, 2.7, 0.25), COLORS.wood, mx + s * 1.25, 1.35, z0 - 0.3);
    part(new THREE.BoxGeometry(2.9, 0.28, 0.3), COLORS.wood, mx, 2.75, z0 - 0.3);
    for (const zz of [z0 - 1.6, z0 - 2.6]) { // supports down the entrance tunnel
      for (const s of [-1, 1]) part(new THREE.BoxGeometry(0.2, H, 0.2), COLORS.wood, mx + s * 1.25, H / 2, zz);
      part(new THREE.BoxGeometry(2.7, 0.22, 0.24), COLORS.wood, mx, H - 0.12, zz);
    }
    // the hall: stalagmites to hide behind, stalactites overhead, a mine cart
    for (const [c, r, h, rad] of [[6, 2.3, 1.9, 0.5], [7.4, 4.2, 1.4, 0.4], [10.6, 2.6, 2.3, 0.55], [12.6, 3.6, 1.6, 0.45], [8.6, 3.2, 1.0, 0.35], [13.8, 2.2, 2.0, 0.5], [5.4, 4.6, 1.2, 0.4]]) {
      const x = x0 + c * cell, z = z0 - r * cell;
      part(organic(new THREE.ConeGeometry(rad, h, 8, 3), rad * 0.15, 3, Math.floor(c * 10 + r)), COLORS.caveRock, x, h / 2, z);
      part(organic(new THREE.ConeGeometry(rad * 0.6, h * 0.55, 7, 2), rad * 0.1, 3, Math.floor(c * 11)), COLORS.caveRock, x + rad * 0.9, h * 0.27, z + rad * 0.4);
      colliders.push(circ(x, z, rad * 0.85, h * 0.9));
    }
    for (let i = 0; i < 16; i++) {
      const x = between(cx(5), cx(14)), z = between(cz(5), cz(2)), L = between(0.4, 1.0);
      part(new THREE.ConeGeometry(between(0.08, 0.2), L, 6).rotateX(Math.PI), COLORS.caveRock, x, H - L / 2, z);
    }
    part(new THREE.BoxGeometry(1.0, 0.6, 0.7), COLORS.rust, cx(10) + 0.2, 0.55, cz(1));
    for (const [dx, dz] of [[-0.35, -0.38], [0.35, -0.38], [-0.35, 0.38], [0.35, 0.38]]) part(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 10), COLORS.black, cx(10) + 0.2 + dx, 0.16, cz(1) + dz, { rx: Math.PI / 2 });
    colliders.push(boxCol(cx(10) + 0.2, cz(1), 1.0, 0.8, 0.85));
    for (let k = 0; k < 6; k++) part(new THREE.BoxGeometry(0.1, 0.05, 1.2), COLORS.wood, cx(9.5), 0.03, z0 - 0.4 - k * 0.7); // rail sleepers
    // pool rim
    for (let i = 0; i < 7; i++) part(organic(new THREE.IcosahedronGeometry(0.3, 1), 0.08, 3, 760 + i, -0.1), COLORS.caveRock, between(cx(12) - 0.7, cx(14) + 0.7), 0.08, cz(5) + 0.75);
    // secret stash room (behind the fake wall): crates, barrels, a bedroll
    unitAt(UNITS.crate(COLORS.crateDark), cx(18), 0.55, cz(2), 0.1);
    colliders.push(boxCol(cx(18), cz(2), 1.1, 1.1, 1.1, true));
    unitAt(UNITS.barrel, cx(16), 0.65, cz(4), 0.5);
    colliders.push(circ(cx(16), cz(4), 0.42, 1.3));
    part(new RoundedBoxGeometry(0.8, 0.12, 1.8, 1, 0.05), COLORS.plaid, cx(17.6), 0.06, cz(3.7));
    // the secret den (through the crawl tunnel): a hay bed + glowing mushrooms
    unitAt(UNITS.hay, cx(3), 0.45, cz(1), 0);
    colliders.push(boxCol(cx(3), cz(1), 1.4, 0.9));
    // glowing crystals in the grotto and a few mushrooms in the den (they glow, they don't light)
    const crystalGeos = [], shroomGeos = [];
    for (let i = 0; i < 26; i++) {
      const wallSide = i % 3; // floor / west wall / east wall of the grotto
      const z = between(cz(6) - 0.5, cz(3) + 0.5);
      const x = wallSide === 0 ? between(cx(1) - 0.5, cx(3) + 0.5) : wallSide === 1 ? cx(1) - 0.62 : cx(3) + 0.62;
      const y = wallSide === 0 ? 0 : between(0.3, 2.4);
      const h = between(0.25, 0.7);
      const g = new THREE.ConeGeometry(between(0.05, 0.11), h, 5).translate(0, h / 2, 0)
        .rotateZ(wallSide === 1 ? -1.1 : wallSide === 2 ? 1.1 : between(-0.4, 0.4)).rotateX(between(-0.3, 0.3)).translate(x, y, z);
      crystalGeos.push(g.toNonIndexed());
    }
    for (let i = 0; i < 9; i++) shroomGeos.push(new THREE.SphereGeometry(0.07, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(between(cx(1) - 0.5, cx(3) + 0.5), 0.07, between(cz(1) - 0.5, cz(1) + 0.5)).toNonIndexed());
    root.add(new THREE.Mesh(mergeGeometries(crystalGeos), new THREE.MeshBasicMaterial({ color: 0x9a7dff })));
    root.add(new THREE.Mesh(mergeGeometries(shroomGeos), new THREE.MeshBasicMaterial({ color: 0x6fffd2 })));
    shadow((CAVE.minX + CAVE.maxX) / 2, CAVE.maxZ + 0.5, 3);
  }
  const inCaveArea = (x, z, pad = 0) => x > CAVE.minX - pad && x < CAVE.maxX + pad && z > CAVE.minZ - pad && z < CAVE.maxZ + pad + 2;

  // ------------------------------------------------------------ apple orchard (north-east): rows of climbable trees
  const ORCH = { minX: 29.5, maxX: 43, minZ: 28.5, maxZ: 42 };
  {
    const appleGeo = new THREE.SphereGeometry(0.08, 6, 4);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        const x = 31 + i * 3.6 + between(-0.3, 0.3), z = 30 + j * 3.6 + between(-0.3, 0.3);
        const h = between(1.6, 2.0), R = between(1.3, 1.6);
        part(new THREE.CylinderGeometry(0.13, 0.2, h + 0.4, 8), COLORS.bark, x, (h + 0.4) / 2, z, { rz: between(-0.08, 0.08) });
        part(organic(new THREE.IcosahedronGeometry(R, 2), R * 0.17, 1.6 / R, 800 + i * 4 + j), COLORS.leaf, x, h + R * 0.65, z, { sway: 0.02, sy: 0.85 });
        for (let k = 0; k < 7; k++) {
          const a = rand() * 6, el = between(-0.3, 0.7);
          part(appleGeo, COLORS.red, x + Math.cos(a) * R * 0.92 * Math.cos(el), h + R * 0.65 + Math.sin(el) * R * 0.75, z + Math.sin(a) * R * 0.92 * Math.cos(el));
        }
        colliders.push(circ(x, z, 0.24, h + 0.15, true, 0.9));
        shadow(x, z, 1.8);
      }
    }
    for (let i = 0; i < 8; i++) unitAt(UNITS.crate(COLORS.crate), between(ORCH.minX + 1, ORCH.maxX - 1), 0.55, ORCH.minZ + 0.2 + (i % 2) * 12.9, rand());
    flat(new THREE.PlaneGeometry(ORCH.maxX - ORCH.minX, ORCH.maxZ - ORCH.minZ), 0x5a8a3a, (ORCH.minX + ORCH.maxX) / 2, (ORCH.minZ + ORCH.maxZ) / 2, 0.005);
  }

  // ------------------------------------------------------------ junk yard by the barn: hay wagon, pallets, tyres, tarps
  {
    const W = { x: -5, z: -12.6, ry: 0.35 };
    const B = (a, b, c) => new THREE.BoxGeometry(a, b, c);
    unitAt([
      [B(1.6, 0.14, 3.0), COLORS.wood, 0, 0.95, 0],
      [B(0.08, 0.45, 3.0), COLORS.wood, -0.78, 1.2, 0], [B(0.08, 0.45, 3.0), COLORS.wood, 0.78, 1.2, 0],
      [B(1.6, 0.45, 0.08), COLORS.wood, 0, 1.2, -1.48],
      [new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14), COLORS.black, -0.86, 0.42, -0.95, { rz: Math.PI / 2 }],
      [new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14), COLORS.black, 0.86, 0.42, -0.95, { rz: Math.PI / 2 }],
      [new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14), COLORS.black, -0.86, 0.42, 0.95, { rz: Math.PI / 2 }],
      [new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14), COLORS.black, 0.86, 0.42, 0.95, { rz: Math.PI / 2 }],
      [B(0.08, 0.08, 1.6), COLORS.iron, 0, 0.55, 2.2],
    ], W.x, 0, W.z, W.ry);
    unitAt(UNITS.hay, W.x - Math.sin(W.ry) * 0.6, 1.47, W.z - Math.cos(W.ry) * 0.6, W.ry + Math.PI / 2);
    colliders.push({ ...rotBox(W.x, W.z, 1.7, 3.1, W.ry), top: 1.02, climb: true });
    colliders.push({ ...rotBox(W.x - Math.sin(W.ry) * 0.6, W.z - Math.cos(W.ry) * 0.6, 0.9, 1.4, W.ry), top: 1.92, climb: true });
    shadow(W.x, W.z, 2);
    for (const [px, pz, n, ry] of [[-2.6, -16.2, 5, 0.2], [-7.4, -16.4, 8, -0.3], [-3.4, -10, 3, 0.9]]) { // pallet stacks
      for (let k = 0; k < n; k++) {
        const y = 0.07 + k * 0.15;
        for (const o of [-0.45, 0, 0.45]) part(B(0.14, 0.12, 1.0), COLORS.pallet, px + o * Math.cos(ry), y, pz - o * Math.sin(ry), { ry: ry + between(-0.04, 0.04) });
        for (const o of [-0.4, -0.13, 0.13, 0.4]) part(B(1.2, 0.03, 0.18), COLORS.pallet, px - o * Math.sin(ry), y + 0.07, pz - o * Math.cos(ry), { ry });
      }
      colliders.push({ ...rotBox(px, pz, 1.2, 1.0, ry), top: n * 0.15, climb: true });
      shadow(px, pz, 1);
    }
    for (const [tx, tz, n] of [[-8, -11.4, 3], [-8.2, -13.0, 2]]) { // tyre stacks
      for (let k = 0; k < n; k++) part(new THREE.TorusGeometry(0.38, 0.15, 8, 18), COLORS.black, tx, 0.15 + k * 0.29, tz, { rx: Math.PI / 2 });
      colliders.push(circ(tx, tz, 0.52, n * 0.29 + 0.02, true));
    }
    for (const [tx, tz, s, col] of [[-5.6, -17.6, 1.3, COLORS.tarp], [-1.8, -13.3, 1.0, COLORS.tarpGreen]]) { // tarp-covered piles
      part(organic(new THREE.IcosahedronGeometry(s, 2), s * 0.22, 1.4 / s, Math.floor(tx * 10)), col, tx, s * 0.35, tz, { sy: 0.7, ry: rand() * 6 });
      colliders.push(circ(tx, tz, s * 0.9, s * 1.0, true));
      shadow(tx, tz, s * 1.3);
    }
    for (const [dx, dz] of [[-6.6, -9.6], [-6.0, -9.9]]) { unitAt(UNITS.barrel, dx, 0.65, dz, rand() * 6); colliders.push(circ(dx, dz, 0.42, 1.3)); }
  }

  // ------------------------------------------------------------ sunflower field (east): taller than you, walk in
  const SUN = { minX: 24, maxX: 30.8, minZ: 12, maxZ: 23.5 };
  {
    const sg = [];
    sg.push(tint(new THREE.CylinderGeometry(0.03, 0.05, 2.4, 5).translate(0, 1.2, 0), 0x5f8a2e));
    for (const [y, ry] of [[0.8, 0], [1.3, 2.2], [1.8, 4.1]]) sg.push(tint(new THREE.PlaneGeometry(0.45, 0.24).translate(0.24, 0, 0).rotateX(-0.5).rotateY(ry).translate(0, y, 0), 0x4d7f2a));
    const head = new THREE.CylinderGeometry(0.26, 0.24, 0.08, 14).rotateX(Math.PI / 2 - 0.3);
    sg.push(tint(head.clone().translate(0, 2.45, -0.08), COLORS.sunSeed));
    sg.push(tint(new THREE.ConeGeometry(0.45, 0.06, 14, 1, true).rotateX(Math.PI / 2 - 0.3).translate(0, 2.45, -0.04), COLORS.sunPetal));
    const sunGeo = mergeGeometries(sg);
    const spots = [];
    for (let x = SUN.minX; x <= SUN.maxX; x += 0.8) for (let z = SUN.minZ; z <= SUN.maxZ; z += 0.7) {
      if (rand() < 0.12) continue; // little gaps to crouch in
      spots.push([x + between(-0.15, 0.15), z + between(-0.15, 0.15)]);
    }
    const sMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    addSway(sMat, 0.012);
    const field = new THREE.InstancedMesh(sunGeo, sMat, spots.length);
    const c = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const s = between(0.85, 1.12);
      tmp.position.set(x, 0, z);
      tmp.rotation.set(0, Math.PI / 2 + between(-0.5, 0.5), 0); // faces turned west, toward the farm
      tmp.scale.set(1, s, 1);
      tmp.updateMatrix();
      field.setMatrixAt(i, tmp.matrix);
      field.setColorAt(i, c.setRGB(1, 1, 1).offsetHSL(0, 0, between(-0.08, 0.04)));
    });
    field.computeBoundingSphere();
    root.add(field);
    sampleables.push(field);
    flat(new THREE.PlaneGeometry(SUN.maxX - SUN.minX + 1, SUN.maxZ - SUN.minZ + 1), 0x6f6438, (SUN.minX + SUN.maxX) / 2, (SUN.minZ + SUN.maxZ) / 2, 0.009);
  }

  // Dark zones: barn + shed interiors, the Dark Hollow and the cave. Take a flashlight.
  const darkZones = [
    { name: 'barn', minX: -23.15, minZ: -19.65, maxX: -10.85, maxZ: -10.35, top: 4.63, dark: 0.86, building: true },
    { name: 'shed', minX: 13.85, minZ: 11.85, maxX: 20.15, maxZ: 18.15, top: 3.33, dark: 0.86, building: true },
    { name: 'hollow', ...HOLLOW, top: 14, dark: 0.82, building: false },
    { name: 'cave', minX: CAVE.minX, minZ: CAVE.minZ, maxX: CAVE.maxX, maxZ: CAVE.maxZ, top: CAVE.H + 0.45, dark: 0.92, building: true },
  ];
  // Ceilings you bump your head on when jumping indoors
  const ceilings = caveCeilings.concat(darkZones.filter((z) => z.building && z.name !== 'cave').map((z) => ({ minX: z.minX, maxX: z.maxX, minZ: z.minZ, maxZ: z.maxZ, y: z.top - 0.15 })));
  registerZones(darkZones);

  // ------------------------------------------------------------ scattered nature
  const CHICKENS = { minX: -16, maxX: -8, minZ: -9.5, maxZ: -4.5 };
  const reserved = [
    { x: -17, z: -15, r: 9 }, { x: 17, z: 15, r: 5.5 }, { x: 15, z: -15, r: 7.5 }, { x: -15, z: 15, r: 7 },
    { x: 0, z: -21.5, r: 5 }, { x: 24, z: 5.5, r: 5 }, { x: 0, z: 0, r: 6.5 }, { x: 0, z: 27, r: 4 },
    { x: 25, z: -25, r: 3.5 }, { x: 9, z: 21, r: 3 }, { x: -9, z: -26, r: 2.5 }, { x: 10, z: 8, r: 3 },
    { x: -12, z: -7, r: 3.5 }, { x: -25.5, z: 25.5, r: 8 },
    // pick-up prop spawns (keep in sync with ITEM_SPAWNS in server.js) stay clear of random clutter
    ...[[4.2, -20], [-4.3, -22.5], [4.0, -24.2], [6, 6.5], [-6.5, -6.5], [7.5, -8], [-7.4, 19.6], [-4.0, -15.4], [17.4, -32.4], [26, 11], [32.8, 35.4], [-36, -4]].map(([x, z]) => ({ x, z, r: 2.2 })),
    { x: -7.6, z: 25.6, r: 6.8 }, { x: 7, z: -12, r: 2.8 }, { x: -5, z: -14.5, r: 4.2 },
  ];
  const inCorn = (x, z, pad = 0) => (x > CORN.minX - pad && x < CORN.maxX + pad && z > CORN.minZ - pad && z < CORN.maxZ + pad)
    || (x > SUN.minX - pad && x < SUN.maxX + pad && z > SUN.minZ - pad && z < SUN.maxZ + pad)
    || inCaveArea(x, z, pad + 2) || (x > ORCH.minX - pad && x < ORCH.maxX + pad && z > ORCH.minZ - pad && z < ORCH.maxZ + pad);
  const placed = [];
  function findSpot(minGap) {
    for (let tries = 0; tries < 80; tries++) {
      const x = between(-MAP_HALF + 2, MAP_HALF - 2), z = between(-MAP_HALF + 2, MAP_HALF - 2);
      if (Math.abs(x) < 2.2 || Math.abs(z) < 2.2) continue;
      if (inCorn(x, z, 1.5)) continue;
      if (reserved.some((r) => Math.hypot(x - r.x, z - r.z) < r.r)) continue;
      if (placed.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + minGap)) continue;
      return { x, z };
    }
    return null;
  }

  const trunkGeo = (h) => new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0.36, 0.1), new THREE.Vector2(0.27, 0.4),
    new THREE.Vector2(0.22, h * 0.75), new THREE.Vector2(0.16, h + 0.5), new THREE.Vector2(0, h + 0.5),
  ], 9);
  const trees = [];
  for (let i = 0; i < 44; i++) {
    const s = findSpot(2.5);
    if (!s) continue;
    placed.push({ ...s, r: 1 });
    trees.push(s);
    const h = between(2.0, 3.0), ry = rand() * 6;
    part(trunkGeo(h), COLORS.bark, s.x, 0, s.z, { ry });
    const broad = rand() < 0.55;
    if (broad) {
      // broadleaf (climbable: stand on the branches, hidden in the leaves): two branches + a cluster of lumpy leaf blobs
      const R = between(1.3, 1.8);
      const col = pick([COLORS.leaf, COLORS.bushB, COLORS.bushA]);
      for (const k of [-1, 1]) {
        const a = ry + k * 1.2;
        part(new THREE.CylinderGeometry(0.05, 0.11, 1.3, 6), COLORS.bark, s.x + Math.cos(a) * 0.4, h * 0.85 + 0.4, s.z + Math.sin(a) * 0.4, { rz: -0.8, ry: -a });
      }
      part(organic(new THREE.IcosahedronGeometry(R, 2), R * 0.17, 1.6 / R, i), col, s.x, h + R * 0.75, s.z, { sway: 0.025 });
      const n = 3 + Math.floor(rand() * 2);
      for (let k = 0; k < n; k++) {
        const a = ry + (k / n) * Math.PI * 2, r2 = R * between(0.5, 0.7);
        part(organic(new THREE.IcosahedronGeometry(r2, 2), r2 * 0.18, 1.8 / r2, i * 10 + k), col,
          s.x + Math.cos(a) * R * 0.75, h + R * between(0.25, 0.75), s.z + Math.sin(a) * R * 0.75, { sway: 0.025 });
      }
    } else {
      // pine: three jagged tiers
      const R = between(1.3, 1.7), H = between(3.2, 4.4);
      for (let k = 0; k < 3; k++) {
        const r = R * (1 - k * 0.27), th = H * (0.55 - k * 0.08);
        part(organic(new THREE.ConeGeometry(r, th, 12, 3), r * 0.12, 2.5, i * 3 + k), COLORS.pine, s.x, h * 0.6 + k * H * 0.28 + th / 2, s.z, { sway: 0.02, ry: rand() * 6 });
      }
    }
    colliders.push(broad ? circ(s.x, s.z, 0.38, h + 0.2, true, 1.0) : circ(s.x, s.z, 0.38));
    shadow(s.x, s.z, 2.2);
  }

  // Bushes have NO collision: walk inside and crouch to hide.
  for (let i = 0; i < 100; i++) {
    const s = findSpot(1.2);
    if (!s) continue;
    const sx = between(1.15, 1.6), sy = between(1.0, 1.35), sz = between(1.15, 1.6);
    placed.push({ ...s, r: Math.max(sx, sz) });
    part(PROP_GEO.bush, pick([COLORS.bushA, COLORS.bushB, COLORS.bushC]), s.x, sy * 0.75, s.z, { sx, sy, sz, ry: rand() * Math.PI });
    shadow(s.x, s.z, Math.max(sx, sz) * 1.3);
  }

  for (let i = 0; i < 28; i++) {
    const s = findSpot(1);
    if (!s) continue;
    const r = i < 11 ? between(0.9, 1.25) : between(0.35, 0.8);
    placed.push({ ...s, r });
    part(organic(new THREE.IcosahedronGeometry(r, 2), r * 0.3, 1.5 / r, 50 + i, -r * 0.3), COLORS.rock, s.x, r * 0.3, s.z, { sy: 0.8, ry: rand() * 3 });
    colliders.push(circ(s.x, s.z, r * 0.9, r * 1.05, r > 0.55));
    shadow(s.x, s.z, r * 1.5);
  }
  for (let i = 0; i < 6; i++) {
    const s = findSpot(1);
    if (!s) continue;
    placed.push({ ...s, r: 0.4 });
    part(new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0.42, 0.12), new THREE.Vector2(0.37, 0.45), new THREE.Vector2(0, 0.45)], 11), COLORS.bark, s.x, 0, s.z);
    flat(new THREE.CircleGeometry(0.36, 11), 0xc49a62, s.x, s.z, 0.452);
    flat(new THREE.RingGeometry(0.15, 0.17, 11), 0x9a7448, s.x, s.z, 0.454);
    colliders.push(circ(s.x, s.z, 0.4, 0.45));
  }
  // ------------------------------------------------------------ clutter: lots of small things to hide behind / climb
  for (let i = 0; i < 12; i++) { // crate stacks
    const s = findSpot(1.2);
    if (!s) continue;
    placed.push({ ...s, r: 0.9 });
    const n = 1 + Math.floor(rand() * 2), ry = between(-0.4, 0.4);
    for (let k = 0; k < n; k++) unitAt(UNITS.crate(k % 2 ? COLORS.crateDark : COLORS.crate), s.x, 0.55 + k * 1.1, s.z, ry + between(-0.12, 0.12));
    colliders.push(boxCol(s.x, s.z, 1.2, 1.2, n * 1.1, true));
    if (rand() < 0.6) { // one beside it: a step up
      unitAt(UNITS.crate(COLORS.crateDark), s.x + Math.cos(ry) * 1.15, 0.55, s.z - Math.sin(ry) * 1.15, ry);
      colliders.push(boxCol(s.x + Math.cos(ry) * 1.15, s.z - Math.sin(ry) * 1.15, 1.1, 1.1, 1.1, true));
    }
    shadow(s.x, s.z, 1.3);
  }
  for (let i = 0; i < 9; i++) { // hay bales: a row of two, sometimes a third on top
    const s = findSpot(1.2);
    if (!s) continue;
    placed.push({ ...s, r: 1.2 });
    const ry = rand() * Math.PI, c = Math.cos(ry), sn = Math.sin(ry);
    for (const k of [-0.72, 0.72]) unitAt(UNITS.hay, s.x + k * c, 0.45, s.z - k * sn, ry + between(-0.08, 0.08));
    const top = rand() < 0.5;
    if (top) unitAt(UNITS.hay, s.x, 1.35, s.z, ry + 0.05);
    colliders.push({ ...rotBox(s.x, s.z, 2.9, 0.9, ry), top: 0.9, climb: true });
    if (top) colliders.push({ ...rotBox(s.x, s.z, 1.4, 0.9, ry), top: 1.8, climb: true });
    shadow(s.x, s.z, 1.5);
  }
  for (let i = 0; i < 7; i++) { // barrel clusters
    const s = findSpot(1);
    if (!s) continue;
    placed.push({ ...s, r: 1 });
    const n = 2 + Math.floor(rand() * 2);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand(), x = s.x + Math.cos(a) * 0.48, z = s.z + Math.sin(a) * 0.48;
      unitAt(UNITS.barrel, x, 0.65, z, rand() * 6);
      colliders.push(circ(x, z, 0.42, 1.3));
    }
    shadow(s.x, s.z, 1.2);
  }
  for (let i = 0; i < 11; i++) { // broken fence sections (jump over them)
    const s = findSpot(1);
    if (!s) continue;
    placed.push({ ...s, r: 1.4 });
    const ry = rand() * Math.PI, len = 2.6;
    for (const k of [-1.25, 0, 1.25]) part(new THREE.BoxGeometry(0.14, 1.15, 0.14), COLORS.fence, s.x + k * Math.cos(ry), 0.57, s.z - k * Math.sin(ry), { ry, rz: between(-0.08, 0.08) });
    for (const y of [0.45, 0.95]) part(new THREE.BoxGeometry(len, 0.13, 0.05), COLORS.fence, s.x, y, s.z, { ry, rz: between(-0.05, 0.05) });
    colliders.push({ ...rotBox(s.x, s.z, len, 0.2, ry), top: 1.1 });
  }
  for (let i = 0; i < 8; i++) { // wheelbarrows
    const s = findSpot(0.8);
    if (!s) continue;
    placed.push({ ...s, r: 0.7 });
    unitAt([
      [new THREE.BoxGeometry(0.75, 0.32, 1.0), COLORS.rust, 0, 0.55, 0.05, { rx: 0.12 }],
      [new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12), COLORS.black, 0, 0.2, -0.6, { rz: Math.PI / 2 }],
      [new THREE.BoxGeometry(0.05, 0.05, 1.3), COLORS.wood, -0.28, 0.42, 0.2],
      [new THREE.BoxGeometry(0.05, 0.05, 1.3), COLORS.wood, 0.28, 0.42, 0.2],
      [new THREE.BoxGeometry(0.05, 0.4, 0.05), COLORS.wood, -0.25, 0.2, 0.4],
      [new THREE.BoxGeometry(0.05, 0.4, 0.05), COLORS.wood, 0.25, 0.2, 0.4],
    ], s.x, 0, s.z, rand() * 6);
    colliders.push(circ(s.x, s.z, 0.5, 0.72));
  }
  for (let i = 0; i < 26; i++) { // tall grass clumps: no collision, crouch inside
    const s = findSpot(0.6);
    if (!s) continue;
    placed.push({ ...s, r: 0.8 });
    for (let k = 0; k < 9; k++) {
      const a = rand() * 6, d = between(0, 0.55), h = between(1.1, 1.7);
      part(new THREE.ConeGeometry(0.07, h, 4), pick([COLORS.tallGrass, COLORS.bushC, COLORS.corn]), s.x + Math.cos(a) * d, h / 2, s.z + Math.sin(a) * d,
        { rx: between(-0.25, 0.25), rz: between(-0.25, 0.25), sway: 0.03 });
    }
  }

  const capGeo = new THREE.SphereGeometry(0.12, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  const mStemGeo = new THREE.CylinderGeometry(0.03, 0.04, 0.14, 6);
  const dotGeo = new THREE.SphereGeometry(0.02, 4, 3);
  for (const t of trees.slice(0, 10)) {
    for (let k = 0; k < 3; k++) {
      const a = rand() * Math.PI * 2, r = between(0.6, 1.2);
      const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      part(mStemGeo, COLORS.white, x, 0.07, z);
      part(capGeo, COLORS.mushroom, x, 0.13, z, { sy: 0.8 });
      for (let q = 0; q < 3; q++) part(dotGeo, COLORS.white, x + between(-0.06, 0.06), 0.21, z + between(-0.06, 0.06));
    }
  }
  // flower patches (also where butterflies hang out)
  const flowerSpots = [];
  const petalGeo = new THREE.CircleGeometry(0.075, 5);
  const centreGeo = new THREE.SphereGeometry(0.03, 5, 4);
  const fStemGeo = new THREE.CylinderGeometry(0.01, 0.012, 0.3, 3);
  for (let i = 0; i < 9; i++) {
    const s = findSpot(0.5);
    if (!s) continue;
    flowerSpots.push(s);
    const col = pick([COLORS.pink, COLORS.purple, COLORS.white, COLORS.yellow, COLORS.red]);
    for (let k = 0; k < 11; k++) {
      const x = s.x + between(-1, 1), z = s.z + between(-1, 1), h = between(0.22, 0.36);
      part(fStemGeo, COLORS.lily, x, h / 2, z, { sy: h / 0.3 });
      part(petalGeo, col, x, h, z, { rx: -Math.PI / 2 + between(-0.3, 0.3), rz: rand() * 6 });
      part(centreGeo, col === COLORS.yellow ? COLORS.orange : COLORS.yellow, x, h + 0.01, z);
    }
  }

  // ------------------------------------------------------------ grass tufts + reeds (instanced, sway)
  {
    const blade = (h, w, bend, ry) => {
      const g = new THREE.PlaneGeometry(w, h, 1, 2).translate(0, h / 2, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) / h;
        p.setX(i, p.getX(i) * (1 - t * 0.9));
        p.setZ(i, bend * t * t);
      }
      g.computeVertexNormals();
      return g.rotateY(ry);
    };
    const tuftGeo = mergeClean([0, 1, 2, 3, 4].map((k) => blade(between(0.3, 0.5), 0.08, between(0.05, 0.16), k * 1.26 + between(-0.3, 0.3))));
    const spots = [];
    for (let i = 0; i < 4000 && spots.length < 1800; i++) {
      const x = between(-MAP_HALF + 0.5, MAP_HALF - 0.5), z = between(-MAP_HALF + 0.5, MAP_HALF - 0.5);
      if (Math.abs(x) < 1.8 || Math.abs(z) < 1.8 || Math.hypot(x, z) < 5 || inCorn(x, z)) continue;
      if (Math.hypot(x - 15, z + 15) < 5.5) continue;
      if (Math.abs(x + 17) < 6.3 && Math.abs(z + 15) < 4.8) continue;
      if (Math.abs(x - 17) < 3.3 && Math.abs(z - 15) < 3.3) continue;
      if (inCaveArea(x, z, 0.3)) continue;
      spots.push([x, z, between(0.7, 1.4)]);
    }
    for (let i = 0; i < 80; i++) { // tall reeds around the pond
      const a = rand() * Math.PI * 2, r = between(5.0, 6.2);
      spots.push([15 + Math.cos(a) * r, -15 + Math.sin(a) * r, between(2.5, 3.8)]);
    }
    const gMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    addSway(gMat, 0.35);
    const grass = new THREE.InstancedMesh(tuftGeo, gMat, spots.length);
    const c = new THREE.Color();
    spots.forEach(([x, z, s], i) => {
      tmp.position.set(x, 0, z);
      tmp.rotation.set(0, rand() * Math.PI * 2, 0);
      tmp.scale.set(s > 2 ? 1.6 : s, s, s > 2 ? 1.6 : s);
      tmp.updateMatrix();
      grass.setMatrixAt(i, tmp.matrix);
      grass.setColorAt(i, c.setHex(s > 2 ? 0x5f7d3a : pick([0x4a8a35, 0x5a9a40, 0x6a9a3f, 0x3f7a30])));
    });
    grass.computeBoundingSphere();
    root.add(grass);
  }

  // ------------------------------------------------------------ distant scenery: forest ring on rolling hills
  {
    const pineGeo = mergeGeometries([
      tint(new THREE.CylinderGeometry(0.08, 0.12, 0.3, 6).translate(0, 0.15, 0), 0x6b4a2b),
      tint(organic(new THREE.ConeGeometry(0.42, 0.5, 8, 1), 0.04, 3, 1).translate(0, 0.45, 0), 0xffffff),
      tint(organic(new THREE.ConeGeometry(0.32, 0.42, 8, 1), 0.035, 3, 2).translate(0, 0.68, 0), 0xffffff),
      tint(organic(new THREE.ConeGeometry(0.2, 0.32, 8, 1), 0.03, 3, 3).translate(0, 0.88, 0), 0xffffff),
    ]);
    const roundGeo = mergeGeometries([
      tint(new THREE.CylinderGeometry(0.05, 0.08, 0.45, 6).translate(0, 0.22, 0), 0x6b4a2b),
      tint(organic(new THREE.IcosahedronGeometry(0.38, 1), 0.06, 3, 4).translate(0, 0.68, 0), 0xffffff),
    ]);
    const tMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const n = 170;
    const pines = new THREE.InstancedMesh(pineGeo, tMat, n);
    const rounds = new THREE.InstancedMesh(roundGeo, tMat, n);
    const c = new THREE.Color();
    let np = 0, nr = 0;
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2 + between(-0.02, 0.02);
      const r = MAP_HALF / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + between(4, 26);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = between(7, 14);
      tmp.position.set(x, terrainHeight(x, z) - 0.2, z);
      tmp.rotation.set(0, rand() * 6, 0);
      const isPine = rand() < 0.6;
      if (isPine && np < n) {
        tmp.scale.set(h * 0.9, h, h * 0.9);
        tmp.updateMatrix();
        pines.setMatrixAt(np, tmp.matrix);
        pines.setColorAt(np++, c.setHex(0x2c5a2a).offsetHSL(between(-0.03, 0.03), 0, between(-0.05, 0.05)));
      } else if (nr < n) {
        tmp.scale.set(h * 0.8, h * 0.8, h * 0.8);
        tmp.updateMatrix();
        rounds.setMatrixAt(nr, tmp.matrix);
        rounds.setColorAt(nr++, c.setHex(pick([0x3c6e2c, 0x4f7a30, 0x2f5f2a, 0x6a7a2e])).offsetHSL(0, 0, between(-0.04, 0.04)));
      }
    }
    pines.count = np;
    rounds.count = nr;
    for (const m of [pines, rounds]) { m.computeBoundingSphere(); root.add(m); }

    const hillGeos = [];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + between(-0.1, 0.1), r = between(150, 185);
      const g = organic(new THREE.IcosahedronGeometry(1, 2), 0.12, 2.5, i);
      g.scale(between(35, 55), between(18, 40), between(30, 45));
      g.rotateY(-a);
      g.translate(Math.cos(a) * r, -2, Math.sin(a) * r);
      hillGeos.push(clean(g));
    }
    var hills = new THREE.Mesh(mergeGeometries(hillGeos), new THREE.MeshLambertMaterial({ color: DAY.hills, emissive: DAY.hills, emissiveIntensity: 0.45, fog: false }));
    root.add(hills);
  }

  // ------------------------------------------------------------ clouds (puffy)
  const cloudGeos = [];
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2, r = between(50, 140), y = between(45, 70);
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    for (let k = 0; k < 5; k++) {
      const s = between(4, 8);
      const g = organic(new THREE.IcosahedronGeometry(s, 1), s * 0.15, 0.4, i * 5 + k, -s * 0.25);
      g.scale(1.4, 0.65, 1);
      g.translate(cx + between(-9, 9), y + between(-1.5, 1.5), cz + between(-5, 5));
      cloudGeos.push(clean(g));
    }
  }
  const clouds = new THREE.Mesh(mergeGeometries(cloudGeos), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x777777, fog: false }));
  holder.add(clouds);

  // ------------------------------------------------------------ birds
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.3, -1, 0, 0.2, 0, 0, 0.1, 0, 0, -0.3, 0, 0, 0.1, 1, 0, 0.2], 3));
  birdGeo.computeVertexNormals();
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x1d1d22, side: THREE.DoubleSide });
  const birds = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(birdGeo, birdMat);
    m.scale.setScalar(0.7);
    root.add(m);
    birds.push({ m, r: between(18, 40), h: between(18, 30), speed: between(0.08, 0.16) * (rand() < 0.5 ? -1 : 1), phase: rand() * 10 });
  }

  // ------------------------------------------------------------ waving flag on the shed
  const flagMat = new THREE.MeshLambertMaterial({ color: COLORS.yellow, side: THREE.DoubleSide });
  flagMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = swayTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float fx = position.x;
      transformed.z += sin(fx * 5.0 - uTime * 6.0) * 0.09 * fx + sin(fx * 3.0 - uTime * 3.7) * 0.05 * fx;
      transformed.y -= 0.06 * fx * fx;`);
  };
  flagMat.customProgramCacheKey = () => 'flag';
  {
    const fx = 17 + 2.6, fy = 3.2 + 0.12 + 1.8, fz = 15; // on the shed's ridge
    part(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), COLORS.white, fx, fy + 0.8, fz);
    part(new THREE.SphereGeometry(0.05, 6, 4), COLORS.yellow, fx, fy + 1.62, fz);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.6, 16, 2).translate(0.5, 0, 0), flagMat);
    flag.position.set(fx, fy + 1.27, fz);
    flag.rotation.y = 0.6;
    root.add(flag);
  }

  // ------------------------------------------------------------ chickens wandering by the barn
  const chickenGeo = mergeGeometries([
    tint(new THREE.SphereGeometry(0.16, 12, 9).scale(0.85, 0.85, 1.2).translate(0, 0.3, 0), 0xf4efe6),
    tint(new THREE.ConeGeometry(0.1, 0.22, 7).rotateX(-0.9).translate(0, 0.42, -0.2), 0xf4efe6),
    tint(new THREE.SphereGeometry(0.085, 10, 8).translate(0, 0.49, 0.16), 0xf4efe6),
    tint(new THREE.BoxGeometry(0.025, 0.07, 0.1).translate(0, 0.58, 0.16), 0xd8282a),
    tint(new THREE.SphereGeometry(0.025, 5, 4).scale(1, 1.5, 1).translate(0, 0.42, 0.22), 0xd8282a),
    tint(new THREE.ConeGeometry(0.03, 0.08, 5).rotateX(Math.PI / 2).translate(0, 0.48, 0.26), 0xf0a020),
    tint(new THREE.SphereGeometry(0.016, 5, 4).translate(0.06, 0.51, 0.2), 0x111111),
    tint(new THREE.SphereGeometry(0.016, 5, 4).translate(-0.06, 0.51, 0.2), 0x111111),
    tint(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 4).translate(0.05, 0.09, 0), 0xf0a020),
    tint(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 4).translate(-0.05, 0.09, 0), 0xf0a020),
    tint(new THREE.SphereGeometry(0.1, 8, 6).scale(0.35, 0.8, 1.2).translate(0.13, 0.31, -0.02), 0xe6dccd),
    tint(new THREE.SphereGeometry(0.1, 8, 6).scale(0.35, 0.8, 1.2).translate(-0.13, 0.31, -0.02), 0xe6dccd),
  ]);
  const chickenMat = withLighting(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const chickens = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(chickenGeo, chickenMat);
    const x = between(CHICKENS.minX, CHICKENS.maxX), z = between(CHICKENS.minZ, CHICKENS.maxZ);
    m.position.set(x, 0, z);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45).rotateX(-Math.PI / 2), blobMaterial());
    sh.position.y = 0.03;
    const g = new THREE.Group();
    g.add(m, sh);
    root.add(g);
    sampleables.push(m);
    chickens.push({ g, m, x, z, tx: x, tz: z, heading: rand() * 6, mode: 'idle', until: 0, phase: rand() * 10 });
  }

  // ------------------------------------------------------------ butterflies over the flowers (daytime)
  const BF = 12;
  const wingGeo = new THREE.CircleGeometry(0.06, 6).scale(1, 0.8, 1).translate(0.055, 0, 0).rotateX(-Math.PI / 2);
  const bfMesh = new THREE.InstancedMesh(wingGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), BF * 2);
  bfMesh.frustumCulled = false;
  const butterflies = [];
  {
    const c = new THREE.Color();
    for (let i = 0; i < BF; i++) {
      const home = flowerSpots.length ? flowerSpots[i % flowerSpots.length] : { x: 5, z: 5 };
      butterflies.push({ home, phase: rand() * 20, r: between(0.6, 1.8), speed: between(0.4, 0.9) * (rand() < 0.5 ? -1 : 1) });
      c.setHex(pick([0xffd23f, 0xff7f50, 0xffffff, 0x8ecbff, 0xe39bff]));
      bfMesh.setColorAt(i * 2, c);
      bfMesh.setColorAt(i * 2 + 1, c);
    }
  }
  root.add(bfMesh);

  // ------------------------------------------------------------ fireflies (appear at dusk)
  const FF = 160;
  const ffPos = new Float32Array(FF * 3);
  const ffBase = [];
  for (let i = 0; i < FF; i++) {
    ffBase.push([between(-MAP_HALF, MAP_HALF), between(0.4, 2.6), between(-MAP_HALF, MAP_HALF), rand() * 10]);
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const glow = document.createElement('canvas');
  glow.width = glow.height = 32;
  {
    const g = glow.getContext('2d');
    const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 32, 32);
  }
  const ffMat = new THREE.PointsMaterial({ color: 0xfff3a0, size: 0.14, map: new THREE.CanvasTexture(glow), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  root.add(fireflies);

  // ------------------------------------------------------------ build the merged meshes
  for (const { color, sway, list } of buckets.values()) {
    const g = mergeGeometries(list);
    const m = new THREE.Mesh(g, mat(color, { sway }));
    m.matrixAutoUpdate = false;
    root.add(m);
    sampleables.push(m);
  }
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.InstancedMesh(shadowGeo, blobMaterial(), shadows.length);
  shadows.forEach(([x, z, r], i) => {
    tmp.position.set(x, 0.035, z);
    tmp.rotation.set(0, 0, 0);
    tmp.scale.set(r * 2, 1, r * 2);
    tmp.updateMatrix();
    shadowMesh.setMatrixAt(i, tmp.matrix);
  });
  shadowMesh.computeBoundingSphere();
  root.add(shadowMesh);

  // ------------------------------------------------------------ per-frame animation + time of day
  const cTmp2 = new THREE.Color();
  const sunDir = new THREE.Vector3();
  const lerpHex = (out, a, b, t) => out.setHex(a).lerp(cTmp2.setHex(b), t);
  let lastDusk = -1;
  function setDusk(t) {
    if (Math.abs(t - lastDusk) < 0.002) return;
    lastDusk = t;
    lerpHex(skyU.top.value, DAY.top, DUSK.top, t);
    lerpHex(skyU.horizon.value, DAY.horizon, DUSK.horizon, t);
    lerpHex(skyU.sunColor.value, DAY.sun, DUSK.sun, t);
    scene.fog.color.copy(skyU.horizon.value);
    lerpHex(sun.color, DAY.sun, DUSK.sun, t);
    sun.intensity = DAY.sunI + (DUSK.sunI - DAY.sunI) * t;
    hemi.intensity = DAY.hemi + (DUSK.hemi - DAY.hemi) * t;
    lerpHex(hills.material.color, DAY.hills, DUSK.hills, t);
    hills.material.emissive.copy(hills.material.color);
    lerpHex(bulbs.material.color, DAY.lamp, DUSK.lamp, Math.min(1, t * 1.6));
    sunDir.set(0.55, DAY.sunY + (DUSK.sunY - DAY.sunY) * t, 0.35 - 0.3 * t).normalize();
    skyU.sunDir.value.copy(sunDir);
    sun.position.copy(sunDir).multiplyScalar(50);
    ffMat.opacity = Math.max(0, (t - 0.45) / 0.55) * 0.95;
    bfMesh.visible = t < 0.55;
  }
  setDusk(0);

  let lastTime = 0;
  const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), mtx = new THREE.Matrix4();
  function updateChickens(time, dt) {
    for (const c of chickens) {
      if (time > c.until) {
        const r = Math.random();
        if (r < 0.45) {
          c.mode = 'walk';
          c.tx = Math.min(CHICKENS.maxX, Math.max(CHICKENS.minX, c.x + (Math.random() - 0.5) * 5));
          c.tz = Math.min(CHICKENS.maxZ, Math.max(CHICKENS.minZ, c.z + (Math.random() - 0.5) * 4));
          c.until = time + 4;
        } else if (r < 0.8) { c.mode = 'peck'; c.until = time + 1.5 + Math.random() * 2; }
        else { c.mode = 'idle'; c.until = time + 1 + Math.random() * 2; }
      }
      let pitch = 0, hop = 0;
      if (c.mode === 'walk') {
        const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz);
        if (d < 0.1) c.until = 0;
        else {
          const want = Math.atan2(dx, dz);
          let da = want - c.heading;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          c.heading += da * Math.min(1, dt * 6);
          const sp = 0.8 * dt;
          c.x += Math.sin(c.heading) * sp;
          c.z += Math.cos(c.heading) * sp;
          hop = Math.abs(Math.sin(time * 14 + c.phase)) * 0.04;
          pitch = Math.sin(time * 14 + c.phase) * 0.08;
        }
      } else if (c.mode === 'peck') {
        pitch = Math.max(0, Math.sin(time * 9 + c.phase)) * 0.7;
      } else {
        c.heading += Math.sin(time * 0.7 + c.phase) * dt * 0.6;
      }
      c.g.position.set(c.x, 0, c.z);
      c.m.position.y = hop;
      c.m.rotation.set(pitch, c.heading, 0, 'YXZ');
    }
  }
  function updateButterflies(time) {
    if (!bfMesh.visible) return;
    for (let i = 0; i < BF; i++) {
      const b = butterflies[i];
      const a = time * b.speed + b.phase;
      ps.set(b.home.x + Math.cos(a) * b.r + Math.sin(a * 2.3) * 0.3, 0.6 + Math.sin(a * 1.7) * 0.35 + Math.sin(time * 7 + i) * 0.05, b.home.z + Math.sin(a) * b.r);
      const heading = -a + (b.speed > 0 ? 0 : Math.PI);
      const flap = Math.sin(time * 22 + i * 3) * 1.0;
      for (const s of [1, -1]) {
        e.set(0, heading, s * flap, 'YXZ');
        q.setFromEuler(e);
        sc.set(s, 1, 1);
        mtx.compose(ps, q, sc);
        bfMesh.setMatrixAt(i * 2 + (s > 0 ? 0 : 1), mtx);
      }
    }
    bfMesh.instanceMatrix.needsUpdate = true;
  }

  function update(time, camPos, dusk) {
    const dt = Math.min(0.1, Math.max(0, time - lastTime));
    lastTime = time;
    swayTime.value = time;
    setDusk(dusk);
    sky.position.copy(camPos);
    rotor.rotation.z = -time * 0.6;
    clouds.rotation.y = time * 0.004;
    for (const r of ripples) {
      const p = ((time + r.start) % 3.9) / 3.9;
      if (p < 0.03) {
        const a = Math.random() * Math.PI * 2, d = Math.random() * 3.5;
        r.m.position.x = 15 + Math.cos(a) * d;
        r.m.position.z = -15 + Math.sin(a) * d;
      }
      r.m.scale.setScalar(0.15 + p * 1.2);
      r.m.material.opacity = 0.35 * (1 - p);
    }
    for (const b of birds) {
      const a = time * b.speed + b.phase;
      b.m.position.set(Math.cos(a) * b.r, b.h + Math.sin(time * 0.5 + b.phase) * 1.5, Math.sin(a) * b.r);
      b.m.rotation.y = -a - (b.speed > 0 ? 0 : Math.PI);
      b.m.scale.y = 0.7;
      b.m.scale.x = 0.7 * (0.75 + 0.25 * Math.sin(time * 9 + b.phase));
    }
    updateChickens(time, dt);
    updateButterflies(time);
    if (ffMat.opacity > 0) {
      for (let i = 0; i < FF; i++) {
        const [x, y, z, ph] = ffBase[i];
        ffPos[i * 3] = x + Math.sin(time * 0.3 + ph) * 1.5;
        ffPos[i * 3 + 1] = y + Math.sin(time * 0.7 + ph * 2) * 0.4;
        ffPos[i * 3 + 2] = z + Math.cos(time * 0.25 + ph) * 1.5;
      }
      ffGeo.attributes.position.needsUpdate = true;
    }
  }

  return { half: FARM_HALF, colliders, cageColliders, ceilings, sampleables, spawns: SPAWNS, darkZones, update };
}

// Exact colour of whatever a ray hit (handles vertex colours and instanced colours).
const _c = new THREE.Color(), _c2 = new THREE.Color();
export function sampleColor(hit) {
  const o = hit.object;
  _c.set(0xffffff);
  if (o.material && o.material.color) _c.copy(o.material.color);
  if (o.isInstancedMesh && o.instanceColor && hit.instanceId != null) {
    o.getColorAt(hit.instanceId, _c2);
    _c.multiply(_c2);
  }
  const ca = o.geometry.attributes.color;
  if (ca && hit.face) _c.multiply(_c2.fromBufferAttribute(ca, hit.face.a));
  return '#' + _c.getHexString();
}

export const STEP = 0.35; // you walk straight up onto anything this low

// Horizontal distance from (x, z) to a collider's footprint (0 = inside).
export function footDist(c, x, z) {
  if (c.type === 'circle') return Math.max(0, Math.hypot(x - c.x, z - c.z) - c.r);
  const dx = Math.max(c.minX - x, 0, x - c.maxX), dz = Math.max(c.minZ - z, 0, z - c.maxZ);
  return Math.hypot(dx, dz);
}

// Height of the highest thing you're standing on at (x, z), from feet height feetY.
export function groundHeight(x, z, feetY, colliders) {
  let g = 0;
  for (const c of colliders) {
    if (c.top == null || c.top > feetY + STEP || c.top <= g) continue;
    if (footDist(c, x, z) <= (c.stand || 0.12)) g = c.top;
  }
  return g;
}

// Something climbable a hand at (x, y, z) is touching (VR), or null.
export function climbAt(x, y, z, colliders, reach = 0.14) {
  let best = null, bd = reach;
  for (const c of colliders) {
    if (!c.climb || y > c.top + 0.2 || y < 0.05) continue;
    const d = footDist(c, x, z);
    if (d <= bd) { best = c; bd = d; }
  }
  return best;
}

// Where a desktop climber steps off at the top of c, coming from (x, z).
export function mantleTarget(c, x, z) {
  if (c.climbTo) return c.climbTo;
  if (c.type === 'circle') {
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz) || 1;
    const r = Math.min(c.r * 0.6 + (c.stand || 0) * 0.5, c.r + (c.stand || 0) - 0.1);
    return { x: c.x + (dx / d) * r, z: c.z + (dz / d) * r };
  }
  const m = 0.3;
  const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
  return {
    x: c.maxX - c.minX > 2 * m ? Math.min(Math.max(x, c.minX + m), c.maxX - m) : cx,
    z: c.maxZ - c.minZ > 2 * m ? Math.min(Math.max(z, c.minZ + m), c.maxZ - m) : cz,
  };
}

// Ceiling height above (x, z), or Infinity.
export function ceilingAt(x, z, ceilings) {
  for (const c of ceilings) if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) return c.y;
  return Infinity;
}

// Push a point (player head, xz only) out of colliders and keep it inside the fence.
// Things you're above (feetY near or over their top) don't block you.
export function resolveCollision(p, radius, colliders, feetY = 0, headH = 1.6) {
  for (const c of colliders) {
    if (c.off || c.platform || (c.top != null && feetY >= c.top - STEP)) continue; // off: an open door
    if (c.crawl && headH <= c.crawl) continue; // crouched: you fit through
    if (c.type === 'circle') {
      const dx = p.x - c.x, dz = p.z - c.z;
      const d = Math.hypot(dx, dz), min = c.r + radius;
      if (d < min && d > 1e-6) {
        p.x = c.x + (dx / d) * min;
        p.z = c.z + (dz / d) * min;
      }
    } else {
      const cx = Math.min(Math.max(p.x, c.minX), c.maxX);
      const cz = Math.min(Math.max(p.z, c.minZ), c.maxZ);
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1e-10) {
        if (d2 < radius * radius) {
          const d = Math.sqrt(d2);
          p.x = cx + (dx / d) * radius;
          p.z = cz + (dz / d) * radius;
        }
      } else {
        const pen = [
          [p.x - c.minX + radius, -1, 0], [c.maxX - p.x + radius, 1, 0],
          [p.z - c.minZ + radius, 0, -1], [c.maxZ - p.z + radius, 0, 1],
        ].sort((a, b) => a[0] - b[0])[0];
        p.x += pen[1] * pen[0];
        p.z += pen[2] * pen[0];
      }
    }
  }
  const lim = MAP_HALF - 0.4;
  p.x = Math.min(Math.max(p.x, -lim), lim);
  p.z = Math.min(Math.max(p.z, -lim), lim);
  return p;
}
