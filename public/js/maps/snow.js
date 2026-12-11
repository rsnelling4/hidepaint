// Frosty Village: a snowy square with market stalls, a big dark lodge, cabins,
// an igloo, a frozen pond with a fishing hut, a sledding hill, a lookout tower
// and dark pine woods. 60 x 60 m. White paint is your friend here.
import * as THREE from 'three';
import { COLORS, organic } from '../props.js';
import { makeKit, boxCol, circ } from './kit.js';
import { MAPS } from './meta.mjs';

const META = MAPS.snow;
const DAY = { top: 0x7fa8d8, horizon: 0xe6eef5, sun: 0xfff6e6, sunI: 1.5, hemi: 1.35, sunY: 0.45 };
const DUSK = { top: 0x1a2048, horizon: 0xb07a9a, sun: 0xff9a7a, sunI: 0.7, hemi: 0.65, sunY: 0.1 };

export function buildSnow(scene, holder) {
  const K = makeKit(scene, holder, { seed: 4242, half: META.half, day: DAY, dusk: DUSK, fog: [22, 120], groundSky: 0xdfeaff, groundColor: 0x9aa8b8 });
  const { part, block, flat, between, rand, colliders } = K;
  K.reserveItems(META.items);
  const S = COLORS.snow, SS = COLORS.snowShade;

  // ------------------------------------------------------------ ground: snow, trampled paths
  const cA = new THREE.Color(0xf4f8fb), cB = new THREE.Color(0xdde7f0), cPath = new THREE.Color(0xc9c4bc);
  K.ground((x, z, c) => {
    const n = 0.5 + 0.5 * Math.sin(x * 0.17 + Math.cos(z * 0.11) * 2) * Math.cos(z * 0.13 - x * 0.06);
    c.copy(cA).lerp(cB, n);
    const path = Math.min(Math.abs(x), Math.abs(z));
    if (path < 1.4 && Math.max(Math.abs(x), Math.abs(z)) < META.half) c.lerp(cPath, (1.4 - path) / 1.4 * 0.55);
    if (Math.hypot(x, z) < 5) c.lerp(cPath, 0.35);
  }, 'paint');

  // ------------------------------------------------------------ village square: frozen fountain
  {
    part(new THREE.CylinderGeometry(1.4, 1.5, 0.8, 24), COLORS.stone, 0, 0.4, 0);
    part(new THREE.CylinderGeometry(1.25, 1.25, 0.05, 24), COLORS.ice, 0, 0.75, 0);
    part(new THREE.CylinderGeometry(0.2, 0.25, 1.6, 10), COLORS.stone, 0, 1.4, 0);
    part(new THREE.SphereGeometry(0.45, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), COLORS.stone, 0, 2.1, 0, { rx: Math.PI });
    for (let i = 0; i < 10; i++) { const a = i * 0.63; part(new THREE.ConeGeometry(0.05, between(0.3, 0.6), 4).rotateX(Math.PI), COLORS.ice, Math.cos(a) * 0.42, 1.85, Math.sin(a) * 0.42); }
    colliders.push(circ(0, 0, 1.5, 0.8, true));
  }
  // lamp posts around the square
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 6.5, z = Math.sin(a) * 6.5;
    part(new THREE.CylinderGeometry(0.06, 0.09, 3, 6), COLORS.iron, x, 1.5, z);
    part(new THREE.BoxGeometry(0.35, 0.4, 0.35), COLORS.lamp, x, 3.1, z);
    part(new THREE.ConeGeometry(0.3, 0.25, 4), COLORS.iron, x, 3.4, z, { ry: Math.PI / 4 });
    colliders.push(circ(x, z, 0.12));
  }

  // ------------------------------------------------------------ market stalls (counters to climb, canopies to hide under)
  const STALLS = [[0, -9.5, 0, COLORS.red], [9.5, 0, Math.PI / 2, COLORS.blue], [-9.5, 0, -Math.PI / 2, COLORS.yellow], [-6.5, 7.5, Math.PI * 0.8, COLORS.purple]];
  for (const [x, z, ry, col] of STALLS) {
    const c = Math.cos(ry), sn = Math.sin(ry);
    const W = 3, D = 1.2;
    // counter
    K.unitAt([[new THREE.BoxGeometry(W, 1.0, 0.7), COLORS.cabin, 0, 0.5, 0]], x, 0, z, ry);
    const fw = Math.abs(c) * W + Math.abs(sn) * 0.7, fd = Math.abs(sn) * W + Math.abs(c) * 0.7;
    colliders.push(boxCol(x, z, fw, fd, 1.0, true));
    // posts + striped canopy
    for (const e of [-1, 1]) for (const b of [0, 1]) {
      const px = e * (W / 2 - 0.1), pz = b * D + 0.2;
      K.unitAt([[new THREE.CylinderGeometry(0.05, 0.05, 2.4, 5), COLORS.wood, px, 1.2, pz]], x, 0, z, ry);
    }
    for (let k = 0; k < 6; k++) {
      K.unitAt([[new THREE.BoxGeometry(W / 6 + 0.01, 0.06, D + 0.8), k % 2 ? col : COLORS.white, -W / 2 + W / 12 + k * W / 6, 2.45, D / 2 + 0.1, { rx: 0.18 }]], x, 0, z, ry);
    }
    K.unitAt([[new THREE.BoxGeometry(W + 0.05, 0.08, D + 0.85), S, 0, 2.53, D / 2 + 0.1, { rx: 0.18 }]], x, 0, z, ry);
    // goods
    for (let k = 0; k < 4; k++) K.unitAt([[new THREE.BoxGeometry(0.3, 0.25, 0.3), [COLORS.red, COLORS.leaf, COLORS.yellow, COLORS.blue][k], -1 + k * 0.65, 1.12, 0]], x, 0, z, ry);
    K.reserved.push({ x, z, r: 2.4 });
  }

  // ------------------------------------------------------------ the lodge (big, dark): tables, bunk beds, fireplace
  {
    const cx = -14, cz = -12, w = 11, d = 8, h = 3.4;
    K.house(cx, cz, w, d, h, { wall: COLORS.cabin, roof: COLORS.redRoof, floor: COLORS.cabinDark, door: 'n', doorW: 1.8, dark: 0.88, name: 'lodge', trim: COLORS.cabinDark, snow: S });
    block(3.2, 0.8, 1.1, COLORS.cabinDark, cx + 1, cz, { top: 0.8, climb: true });
    for (const s of [-1, 1]) block(3.2, 0.45, 0.35, COLORS.cabin, cx + 1, cz + s * 0.85, { top: 0.45 });
    for (const bx of [-4.2, -2.6]) { // bunk beds against the south wall
      block(1.0, 0.5, 2.0, COLORS.cabinDark, cx + bx, cz - 2.8, { top: 0.5, climb: true });
      block(1.0, 0.15, 2.0, COLORS.cabinDark, cx + bx, cz - 2.8, { y: 1.5, collide: false });
      part(new THREE.BoxGeometry(0.9, 0.12, 1.9), COLORS.red, cx + bx, 0.56, cz - 2.8);
      part(new THREE.BoxGeometry(0.9, 0.12, 1.9), COLORS.blue, cx + bx, 1.71, cz - 2.8);
      colliders.push(boxCol(cx + bx, cz - 2.8, 1.0, 2.0, 1.65, true));
    }
    block(1.8, 1.6, 0.7, COLORS.stone, cx + 4.6, cz - 1.5, { top: 1.6, climb: true }); // fireplace
    part(new THREE.BoxGeometry(0.9, 0.7, 0.1), COLORS.black, cx + 4.6, 0.55, cz - 1.14);
    for (const [x, z] of [[cx + 4.5, cz + 2.8], [cx - 4.7, cz + 2.9]]) block(0.9, 0.9, 0.9, COLORS.crate, x, z, { top: 0.9, climb: true, round: 0.03 });
    // chimney
    part(new THREE.BoxGeometry(0.8, 2.2, 0.8), COLORS.stone, cx + 4.6, h + 1.4, cz - 1.5);
    K.reserved.push({ x: cx, z: cz, r: 7.5 });
  }

  // ------------------------------------------------------------ cabins
  {
    // A: dark, with a stash of crates
    K.house(14, -14, 7, 6, 2.9, { wall: COLORS.cabinDark, roof: COLORS.redRoof, floor: COLORS.cabin, door: 'n', dark: 0.86, name: 'cabin', trim: COLORS.cabin, snow: S });
    block(1.0, 1.0, 1.0, COLORS.crate, 16.6, -16, { top: 1.0, climb: true, round: 0.03 });
    block(0.9, 0.9, 0.9, COLORS.crateDark, 16.6, -16, { y: 1.0, collide: false, round: 0.03 });
    colliders.push(boxCol(16.6, -16, 0.9, 0.9, 1.9, true));
    block(1.6, 0.7, 0.9, COLORS.cabin, 11.6, -15.8, { top: 0.7, climb: true });
    K.reserved.push({ x: 14, z: -14, r: 5 });
    // B and C: lit cabins with a window
    for (const [x, z, door] of [[16, 10, 'w'], [-16, 12, 'e']]) {
      K.house(x, z, 6.5, 6, 2.9, { wall: COLORS.cabin, roof: COLORS.cabinDark, floor: COLORS.cabinDark, door, snow: S, trim: COLORS.cabinDark });
      block(1.8, 0.75, 1.0, COLORS.cabinDark, x, z + 1.6, { top: 0.75, climb: true });
      block(1.0, 0.5, 1.9, COLORS.red, x + (door === 'w' ? 2.2 : -2.2), z - 1.5, { top: 0.5, climb: true });
      K.reserved.push({ x, z, r: 5 });
    }
  }

  // ------------------------------------------------------------ igloo (dark inside, crawl-sized door)
  {
    const cx = -8, cz = 21, R = 2.4;
    part(new THREE.SphereGeometry(R, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), S, cx, 0, cz);
    for (let i = 1; i < 5; i++) part(new THREE.TorusGeometry(R * Math.cos(i * 0.3), 0.03, 3, 30), SS, cx, R * Math.sin(i * 0.3), cz, { rx: Math.PI / 2 });
    // entrance tunnel facing south (towards the square)
    part(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 14, 1, false, Math.PI / 2, Math.PI), S, cx, 0, cz - R - 0.3, { rx: Math.PI / 2 });
    const N = 14;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) < 0.35) continue; // doorway (south)
      colliders.push(circ(cx + Math.cos(a) * R, cz + Math.sin(a) * R, 0.45));
    }
    K.darkZones.push({ name: 'igloo', minX: cx - R, minZ: cz - R - 1.2, maxX: cx + R, maxZ: cz + R, top: 1.7, dark: 0.9, building: true });
    K.ceilings.push({ minX: cx - 1.4, maxX: cx + 1.4, minZ: cz - 1.4, maxZ: cz + 1.4, y: R - 0.3 });
    part(new THREE.BoxGeometry(0.8, 0.4, 0.8), COLORS.ice, cx + 0.8, 0.2, cz + 0.8);
    colliders.push(boxCol(cx + 0.8, cz + 0.8, 0.8, 0.8, 0.4));
    K.reserved.push({ x: cx, z: cz, r: 4 });
  }

  // ------------------------------------------------------------ frozen pond + ice-fishing hut
  {
    const px = 18, pz = -1;
    const ice = new THREE.Mesh(new THREE.CircleGeometry(5, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: COLORS.ice, emissive: 0x16303a }));
    ice.position.set(px, 0.03, pz);
    K.solid(ice);
    for (let i = 0; i < 6; i++) part(new THREE.BoxGeometry(between(0.6, 1.6), 0.005, 0.02), 0xffffff, px + between(-3, 3), 0.045, pz + between(-3, 3), { ry: rand() * 3 });
    K.house(px + 2, pz + 1.5, 2.2, 2.2, 2.2, { wall: COLORS.blue, roof: COLORS.white, floor: COLORS.ice, door: 'w', doorW: 1.0, snow: S });
    for (let i = 0; i < 12; i++) { const a = i * 0.52; K.rock(px + Math.cos(a) * 5.4, pz + Math.sin(a) * 5.4, 0.35, SS, 50 + i); }
    K.reserved.push({ x: px, z: pz, r: 6 });
  }

  // ------------------------------------------------------------ sledding hill (walk up the gentle terraces)
  {
    const hx = 20, hz = -24;
    const rings = [5.2, 4.6, 4.0, 3.4, 2.8, 2.2, 1.6];
    part(organic(new THREE.SphereGeometry(5.4, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0.15, 0.5, 33), S, hx, 0, hz, { sy: 0.45 });
    rings.forEach((r, i) => colliders.push({ ...circ(hx, hz, r, 0.33 * (i + 1)), platform: false }));
    // a flag + sled on top
    part(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 5), COLORS.iron, hx, 2.3 + 0.9, hz);
    part(new THREE.BoxGeometry(0.6, 0.35, 0.02), COLORS.red, hx + 0.32, 2.3 + 1.6, hz);
    part(new THREE.BoxGeometry(0.5, 0.08, 1.2), COLORS.red, hx + 1.0, 2.3 + 0.05, hz + 0.3);
    K.reserved.push({ x: hx, z: hz, r: 6.5 });
  }

  // ------------------------------------------------------------ lookout tower (ladder up, hide behind the walls)
  {
    const tx = -23, tz = -24, H = 4.2;
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) part(new THREE.BoxGeometry(0.18, H, 0.18), COLORS.cabinDark, tx + x, H / 2, tz + z);
    part(new THREE.BoxGeometry(2.6, 0.2, 2.6), COLORS.cabin, tx, H - 0.1, tz);
    for (const [x, z, w, d] of [[0, 1.25, 2.6, 0.1], [0, -1.25, 2.6, 0.1], [1.25, 0, 0.1, 2.6], [-1.25, 0.5, 0.1, 1.6]]) part(new THREE.BoxGeometry(w, 0.9, d), COLORS.cabin, tx + x, H + 0.45, tz + z);
    part(new THREE.ConeGeometry(2.1, 1.2, 4), COLORS.redRoof, tx, H + 2.4, tz, { ry: Math.PI / 4 });
    part(new THREE.ConeGeometry(2.0, 0.6, 4), S, tx, H + 2.5, tz, { ry: Math.PI / 4 });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) part(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 4), COLORS.cabinDark, tx + x * 1.2, H + 0.9, tz + z * 1.2);
    K.ladder(tx - 1.35, tz - 0.4, Math.PI / 2, H);
    colliders.push(boxCol(tx, tz, 2.6, 2.6, H, true));
    K.reserved.push({ x: tx, z: tz, r: 3.5 });
  }

  // ------------------------------------------------------------ pine woods (NW, shadowy): dense snowy pines
  const WOOD = { minX: -29.5, maxX: -19, minZ: 17, maxZ: 29.5 };
  const pine = (x, z, H, R) => {
    part(new THREE.CylinderGeometry(0.12, 0.2, H * 0.4, 6), COLORS.bark, x, H * 0.2, z);
    for (let k = 0; k < 3; k++) {
      const r = R * (1 - k * 0.27), th = H * (0.5 - k * 0.08), y = H * 0.25 + k * H * 0.24 + th / 2;
      part(organic(new THREE.ConeGeometry(r, th, 10, 2), r * 0.1, 2.5, x * 3 + z + k), COLORS.snowPine, x, y, z, { ry: rand() * 6, sway: 0.01 });
      part(new THREE.ConeGeometry(r * 0.8, th * 0.35, 10), S, x, y + th * 0.18, z, { ry: rand() * 6 });
    }
    colliders.push(circ(x, z, 0.3));
    K.shadow(x, z, R);
  };
  for (let i = 0; i < 40; i++) {
    const x = between(WOOD.minX + 0.8, WOOD.maxX - 0.5), z = between(WOOD.minZ + 0.5, WOOD.maxZ - 0.8);
    if (Math.hypot(x - -24, z - 23) < 1.8) continue;
    pine(x, z, between(5, 8), between(1.4, 2.0));
  }
  K.darkZones.push({ name: 'woods', ...WOOD, top: 10, dark: 0.72, building: false });
  K.reserved.push({ x: (WOOD.minX + WOOD.maxX) / 2, z: (WOOD.minZ + WOOD.maxZ) / 2, r: 9 });

  // ------------------------------------------------------------ monster cage
  K.cage(META.spawns.monster);
  K.reserved.push({ x: META.spawns.monster.x, z: META.spawns.monster.z, r: 3.5 }, { x: 0, z: 0, r: 7.5 });

  // ------------------------------------------------------------ scattered: pines, snowmen, drifts, woodpiles, presents, sleds
  for (let i = 0; i < 26; i++) {
    const s = K.findSpot(2.4);
    if (!s) continue;
    K.placed.push({ ...s, r: 1.2 });
    pine(s.x, s.z, between(4, 6.5), between(1.2, 1.7));
  }
  for (let i = 0; i < 9; i++) { // snowmen
    const s = K.findSpot(1.5);
    if (!s) continue;
    K.placed.push({ ...s, r: 0.8 });
    const ry = rand() * 6;
    part(new THREE.SphereGeometry(0.6, 14, 10), S, s.x, 0.5, s.z);
    part(new THREE.SphereGeometry(0.42, 14, 10), S, s.x, 1.25, s.z);
    part(new THREE.SphereGeometry(0.3, 12, 8), S, s.x, 1.82, s.z);
    K.unitAt([
      [new THREE.ConeGeometry(0.05, 0.3, 6).rotateX(-Math.PI / 2), COLORS.carrot, 0, 1.82, -0.38],
      [new THREE.SphereGeometry(0.04, 6, 4), COLORS.black, -0.1, 1.9, -0.26], [new THREE.SphereGeometry(0.04, 6, 4), COLORS.black, 0.1, 1.9, -0.26],
      [new THREE.TorusGeometry(0.3, 0.06, 5, 14), [COLORS.red, COLORS.blue, COLORS.purple][i % 3], 0, 1.58, 0, { rx: Math.PI / 2 }],
      [new THREE.CylinderGeometry(0.22, 0.22, 0.3, 10), COLORS.black, 0, 2.18, 0],
      [new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12), COLORS.black, 0, 2.04, 0],
    ], s.x, 0, s.z, ry);
    colliders.push(circ(s.x, s.z, 0.55));
    K.shadow(s.x, s.z, 0.8);
  }
  for (let i = 0; i < 18; i++) { // snow drifts: step up onto the low ones, climb the big ones
    const s = K.findSpot(0.8);
    if (!s) continue;
    const r = between(0.8, 1.8), h = r * between(0.25, 0.45);
    K.placed.push({ ...s, r });
    part(organic(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), r * 0.12, 1.5 / r, 700 + i), S, s.x, 0, s.z, { sy: h / r, sx: between(1, 1.4) });
    colliders.push(circ(s.x, s.z, r * 0.75, h * 0.9, true));
  }
  for (let i = 0; i < 8; i++) { // firewood piles
    const s = K.findSpot(1.0);
    if (!s) continue;
    K.placed.push({ ...s, r: 1 });
    const ry = rand() * Math.PI;
    for (let row = 0; row < 3; row++) for (let k = 0; k < 4 - row; k++) {
      K.unitAt([[new THREE.CylinderGeometry(0.13, 0.13, 1.4, 7), COLORS.bark, -0.4 + row * 0.13 + k * 0.27, 0.13 + row * 0.23, 0, { rx: Math.PI / 2 }]], s.x, 0, s.z, ry);
    }
    part(new THREE.BoxGeometry(1.2, 0.06, 1.5), S, s.x, 0.8, s.z, { ry });
    colliders.push(circ(s.x, s.z, 0.6, 0.75, true));
  }
  for (let i = 0; i < 10; i++) { // presents + crates
    const s = K.findSpot(0.6);
    if (!s) continue;
    K.placed.push({ ...s, r: 0.6 });
    const sz = between(0.5, 0.9), col = K.pick([COLORS.red, COLORS.blue, COLORS.purple, COLORS.yellow, COLORS.crate]);
    block(sz, sz, sz, col, s.x, s.z, { top: sz, climb: true, round: 0.03 });
    if (col !== COLORS.crate) {
      part(new THREE.BoxGeometry(sz + 0.02, sz + 0.02, 0.08), COLORS.white, s.x, sz / 2, s.z);
      part(new THREE.BoxGeometry(0.08, sz + 0.02, sz + 0.02), COLORS.white, s.x, sz / 2, s.z);
    }
  }

  // ------------------------------------------------------------ perimeter
  K.fence(COLORS.cabinDark, S);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, r = META.half / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + between(3, 16);
    const H = between(6, 10), x = Math.cos(a) * r, z = Math.sin(a) * r;
    part(new THREE.ConeGeometry(H * 0.3, H, 8), COLORS.snowPine, x, H / 2 + 1, z);
    part(new THREE.ConeGeometry(H * 0.22, H * 0.3, 8), S, x, H * 0.85 + 1, z);
  }

  // ------------------------------------------------------------ falling snow (follows you)
  const FL = 500;
  const flPos = new Float32Array(FL * 3), base = [];
  for (let i = 0; i < FL; i++) base.push([between(-15, 15), between(0, 12), between(-15, 15), rand() * 10]);
  const flGeo = new THREE.BufferGeometry();
  flGeo.setAttribute('position', new THREE.BufferAttribute(flPos, 3));
  const flakes = new THREE.Points(flGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.06, transparent: true, opacity: 0.85, depthWrite: false }));
  flakes.frustumCulled = false;
  holder.add(flakes);
  K.updaters.push((t, dt, cam) => {
    for (let i = 0; i < FL; i++) {
      const [x, y, z, ph] = base[i];
      const yy = ((y - t * 0.7) % 12 + 12) % 12;
      flPos[i * 3] = cam.x + x + Math.sin(t * 0.5 + ph) * 0.6;
      flPos[i * 3 + 1] = yy;
      flPos[i * 3 + 2] = cam.z + z + Math.cos(t * 0.4 + ph) * 0.6;
    }
    flGeo.attributes.position.needsUpdate = true;
  });

  // lamp glow (unlit boxes) brighten at dusk
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x8a8270 });
  const lamps = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.3, 0.37), lampMat);
    m.position.set(Math.cos(a) * 6.5, 3.1, Math.sin(a) * 6.5);
    lamps.add(m);
  }
  holder.add(lamps);
  K.duskHooks.push((t) => lampMat.color.setHex(0x8a8270).lerp(new THREE.Color(0xffd27a), Math.min(1, t * 1.6)));

  return K.finish({ spawns: META.spawns });
}
