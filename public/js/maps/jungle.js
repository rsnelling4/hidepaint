// Jungle Ruins: a stepped temple pyramid with a golden monkey idol on top, a dark
// temple hall, treehouses joined by a rope bridge, a river, a bamboo thicket and
// a cave hidden behind a waterfall. 64 x 64 m.
import * as THREE from 'three';
import { COLORS, organic } from '../props.js';
import { makeKit, boxCol, circ } from './kit.js';
import { MAPS } from './meta.mjs';

const META = MAPS.jungle;
const DAY = { top: 0x5aa2d8, horizon: 0xd8ecc8, sun: 0xfff2d0, sunI: 1.8, hemi: 1.5, sunY: 0.7 };
const DUSK = { top: 0x1e2a55, horizon: 0xd8805a, sun: 0xff9a5a, sunI: 0.8, hemi: 0.7, sunY: 0.14 };

// river centre line (it's shallow: you can wade across)
const RIVER = [[23.5, 7], [17, 4], [11, -1], [7, -7], [0, -10.5], [-10, -11.5], [-20, -13], [-33, -15]];
function riverDist(x, z) {
  let best = Infinity;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1];
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export function buildJungle(scene, holder) {
  const K = makeKit(scene, holder, { seed: 777, half: META.half, day: DAY, dusk: DUSK, fog: [26, 140], groundColor: 0x3a5a2a });
  const { part, block, flat, between, rand, colliders } = K;
  K.reserveItems(META.items);

  // ------------------------------------------------------------ ground: mossy jungle floor, mud by the river
  const cA = new THREE.Color(0x3f7a2c), cB = new THREE.Color(0x58913a), cMud = new THREE.Color(COLORS.mud);
  K.ground((x, z, c) => {
    const n = 0.5 + 0.5 * Math.sin(x * 0.21 + Math.cos(z * 0.13) * 2) * Math.cos(z * 0.17 - x * 0.07);
    c.copy(cA).lerp(cB, n);
    const r = riverDist(x, z);
    if (r < 3.4) c.lerp(cMud, Math.min(1, (3.4 - r) / 1.4) * 0.8);
  });

  // ------------------------------------------------------------ river (shallow water ribbon) + stepping stones + bridge
  {
    const pts = RIVER.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const N = 90, W = 1.6, pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const p = curve.getPointAt(i / N), t = curve.getTangentAt(i / N);
      const nx = -t.z, nz = t.x;
      const w = W * (i === 0 ? 0.8 : 1);
      pos.push(p.x + nx * w, 0.06, p.z + nz * w, p.x - nx * w, 0.06, p.z - nz * w);
      if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const water = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: COLORS.river, emissive: 0x0a2a2a, transparent: true, opacity: 0.85 }));
    K.solid(water);
    // shimmer
    K.updaters.push((t) => { water.material.emissive.setRGB(0.04, 0.16 + 0.04 * Math.sin(t * 1.7), 0.17 + 0.04 * Math.sin(t * 1.3 + 1)); });
    for (let i = 0; i < 6; i++) {
      const p = curve.getPointAt(0.2 + i * 0.012);
      K.rock(p.x + between(-0.6, 0.6), p.z + between(-0.6, 0.6), 0.35, COLORS.stone, 40 + i);
    }
    // wooden footbridge (low, walk over it)
    const bx = 3.5, bz = -8.9;
    for (let k = -4; k <= 4; k++) {
      const y = 0.32 - (k * k) * 0.012;
      part(new THREE.BoxGeometry(0.38, 0.08, 2.2), COLORS.wood, bx + k * 0.42, y, bz, { ry: 0.25 });
    }
    for (const s of [-1, 1]) for (const k of [-4, 0, 4]) part(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 5), COLORS.wood, bx + k * 0.42 + s * 0.27, 0.7, bz + s * 1.05, { });
  }

  // ------------------------------------------------------------ central plaza: mosaic + ring of broken pillars
  flat(new THREE.CircleGeometry(4.6, 40), COLORS.templeStone, 0, 0, 0.02);
  flat(new THREE.RingGeometry(1.4, 1.8, 32), COLORS.gold, 0, 0, 0.03);
  flat(new THREE.RingGeometry(3.0, 3.25, 40), COLORS.templeDark, 0, 0, 0.03);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2, x = Math.cos(a) * 6.3, z = Math.sin(a) * 6.3;
    if (i === 6) { // fallen pillar lying on the ground
      part(new THREE.CylinderGeometry(0.4, 0.42, 3.2, 10), COLORS.templeStone, x, 0.4, z, { rz: Math.PI / 2, ry: a });
      colliders.push(circ(x, z, 0.9, 0.8, true));
      continue;
    }
    const h = [2.6, 1.2, 3.2, 0.8, 2.0, 1.6, 0, 2.8][i];
    part(organic(new THREE.CylinderGeometry(0.4, 0.45, h, 10, 3), 0.05, 3, i), COLORS.templeStone, x, h / 2, z);
    part(new THREE.BoxGeometry(1.0, 0.25, 1.0), COLORS.templeDark, x, 0.12, z);
    colliders.push(circ(x, z, 0.45, h, true, 0.15));
    if (rand() < 0.6) part(new THREE.ConeGeometry(0.05, 0.9, 4).rotateX(Math.PI), COLORS.vine, x + 0.35, h - 0.4, z);
  }

  // ------------------------------------------------------------ temple pyramid (climb the tiers or take the stairs)
  const PY = { x: 0, z: 19 };
  const TIERS = [[14, 1.3], [10, 2.6], [6, 3.9]];
  TIERS.forEach(([s, top], k) => {
    const h = 1.3;
    part(organic(new THREE.BoxGeometry(s, h, s, 6, 2, 6), 0.06, 1.2, 60 + k), k % 2 ? COLORS.templeDark : COLORS.templeStone, PY.x, top - h / 2, PY.z);
    part(new THREE.BoxGeometry(s + 0.1, 0.08, s + 0.1), COLORS.moss, PY.x, top + 0.02, PY.z); // mossy rim
    colliders.push(boxCol(PY.x, PY.z, s, s, top, true));
  });
  // stairs up the south face: 5 steps per tier
  for (let k = 0; k < 3; k++) {
    const front = PY.z - TIERS[k][0] / 2, base = k * 1.3;
    for (let i = 0; i < 5; i++) {
      const top = base + (i + 1) * 0.26, z0 = front - 2 + i * 0.4;
      const zc = k === 0 ? z0 - 0.2 : front - 2 + i * 0.4 + 0.2;
      part(new THREE.BoxGeometry(2.4, top - base, 0.42), COLORS.templeStone, PY.x, (top + base) / 2, zc);
      colliders.push(boxCol(PY.x, zc, 2.4, 0.42, top));
    }
  }
  // stair-side snake heads
  for (const s of [-1, 1]) part(new THREE.SphereGeometry(0.35, 10, 8).scale(1, 0.8, 1.4), COLORS.templeDark, PY.x + s * 1.45, 0.4, PY.z - 7 - 1.7);
  // golden monkey idol on top
  {
    const x = PY.x, z = PY.z + 1, y = 3.9;
    part(new THREE.BoxGeometry(1.4, 0.5, 1.4), COLORS.templeDark, x, y + 0.25, z);
    part(new THREE.SphereGeometry(0.5, 14, 10).scale(1, 1.1, 0.9), COLORS.gold, x, y + 1.0, z);
    part(new THREE.SphereGeometry(0.36, 14, 10), COLORS.gold, x, y + 1.75, z);
    for (const s of [-1, 1]) part(new THREE.SphereGeometry(0.13, 10, 8), COLORS.gold, x + s * 0.38, y + 1.8, z);
    part(new THREE.SphereGeometry(0.2, 10, 8).scale(1.2, 0.8, 0.8), 0xc89a26, x, y + 1.66, z - 0.28);
    colliders.push(circ(x, z, 0.75, y + 0.5, true));
    K.shadow(x, z, 9);
  }

  // ------------------------------------------------------------ temple hall (dark inside): columns, sarcophagus, rubble
  {
    const cx = -19, cz = 4, w = 9, d = 7, h = 3.3;
    K.house(cx, cz, w, d, h, { wall: COLORS.templeStone, roof: COLORS.templeDark, floor: COLORS.templeDark, door: 'e', doorW: 1.8, roofStyle: 'flat', dark: 0.9, name: 'hall', trim: COLORS.templeDark });
    for (const [x, z] of [[-2.5, -1.8], [-2.5, 1.8], [1, -1.8], [1, 1.8]]) {
      part(new THREE.CylinderGeometry(0.3, 0.34, h, 10), COLORS.templeStone, cx + x, h / 2, cz + z);
      colliders.push(circ(cx + x, cz + z, 0.34));
    }
    block(1.0, 0.9, 2.2, COLORS.templeDark, cx - 3.2, cz, { top: 0.9, climb: true, round: 0.05 }); // sarcophagus
    part(new THREE.BoxGeometry(1.1, 0.12, 2.3), COLORS.gold, cx - 3.2, 0.95, cz);
    block(1.2, 0.6, 1.0, COLORS.templeStone, cx + 2.8, cz - 2.6, { top: 0.6, climb: true });
    block(0.8, 0.4, 0.8, COLORS.templeStone, cx + 3.2, cz + 2.4, { top: 0.4, climb: true });
    // torches on the outside (unlit decoration)
    for (const s of [-1, 1]) { part(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 5), COLORS.wood, cx + w / 2 + 0.3, 1.4, cz + s * 1.4); part(new THREE.ConeGeometry(0.12, 0.3, 6), COLORS.orange, cx + w / 2 + 0.3, 2.2, cz + s * 1.4); }
  }

  // ------------------------------------------------------------ waterfall + hidden cave (east)
  {
    const X0 = 26, CZ0 = 4.5, CZ1 = 10.5;
    // cliff: big rocks along the east edge, solid
    for (let z = -8; z <= 24; z += 2.2) {
      if (z > CZ0 - 1.5 && z < CZ1 + 1.5) continue;
      K.rock(X0 + 3.6 + between(-0.3, 0.3), z, between(2.5, 2.9), COLORS.caveRock, 80 + z);
      part(organic(new THREE.IcosahedronGeometry(2.4, 1), 0.6, 0.6, 90 + z), COLORS.caveRock, X0 + 3.4, 4.2, z, { sy: 0.9 });
    }
    colliders.push(boxCol(X0 + 3, (-9 + CZ0) / 2, 6, CZ0 + 9), boxCol(X0 + 3, (CZ1 + 25) / 2, 6, 25 - CZ1));
    // the cave: walls, roof, dark inside; the doorway faces west behind the falling water
    const cx = X0 + 3, cz = (CZ0 + CZ1) / 2, w = 5.2, d = CZ1 - CZ0, h = 2.7;
    for (const s of [-1, 1]) block(w, h, 0.5, COLORS.caveRock, cx, cz + s * (d / 2 - 0.25), {});
    block(0.5, h, d, COLORS.caveRock, cx + w / 2 - 0.25, cz, {});
    for (const s of [-1, 1]) block(0.5, h, 1.4, COLORS.caveRock, cx - w / 2 + 0.25, cz + s * (d / 2 - 0.7), {});
    part(organic(new THREE.BoxGeometry(w + 1.5, 1.6, d + 1.4, 4, 2, 4), 0.4, 0.8, 99), COLORS.caveRock, cx, h + 0.8, cz);
    flat(new THREE.PlaneGeometry(w, d), COLORS.caveRock, cx, cz, 0.02);
    K.darkZones.push({ name: 'cave', minX: cx - w / 2, minZ: cz - d / 2, maxX: cx + w / 2 + 1, maxZ: cz + d / 2, top: h + 0.3, dark: 0.93, building: true });
    K.ceilings.push({ minX: cx - w / 2 + 0.3, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, y: h - 0.1 });
    // crystals + a crate stash
    for (let i = 0; i < 5; i++) part(new THREE.ConeGeometry(0.12, between(0.4, 0.8), 5), COLORS.purple, cx + between(-1.5, 2), 0.25, cz + between(-2.3, 2.3), { rz: between(-0.4, 0.4) });
    block(1.0, 1.0, 1.0, COLORS.crate, cx + 1.6, cz - 1.8, { top: 1.0, climb: true });
    // waterfall sheet in front of the door + pool
    const fallGeo = new THREE.PlaneGeometry(3.4, 7.5, 1, 12).rotateY(Math.PI / 2);
    const fall = new THREE.Mesh(fallGeo, new THREE.MeshBasicMaterial({ color: 0xbfe9f0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
    fall.position.set(X0 - 0.4, 3.75, cz);
    holder.add(fall);
    K.updaters.push((t) => { fall.material.opacity = 0.5 + 0.08 * Math.sin(t * 9) + 0.04 * Math.sin(t * 23); });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3, 32).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: COLORS.river, emissive: 0x0a3030 }));
    pool.position.set(X0 - 2.8, 0.05, cz - 0.5);
    K.solid(pool);
    for (let i = 0; i < 7; i++) { const a = i * 0.9; K.rock(X0 - 2.8 + Math.cos(a) * 3.2, cz - 0.5 + Math.sin(a) * 3.2, 0.45, COLORS.stone, 120 + i); }
  }

  // ------------------------------------------------------------ giant trees: climb the trunk to the platforms, rope bridge between two
  const TREES = [
    { x: -15, z: -23, hut: false }, { x: -6, z: -23, hut: true }, { x: 18, z: -22, hut: true }, { x: -25, z: 20, hut: false }, { x: 17, z: 24, hut: false },
  ];
  const PLAT = 4.5;
  for (const [i, t] of TREES.entries()) {
    part(organic(new THREE.CylinderGeometry(0.75, 1.15, 10, 12, 6), 0.15, 0.9, 200 + i), COLORS.bark, t.x, 5, t.z);
    for (let k = 0; k < 5; k++) { // buttress roots
      const a = k * 1.25 + i;
      part(new THREE.BoxGeometry(0.25, 1.4, 1.5), COLORS.bark, t.x + Math.cos(a) * 1.1, 0.6, t.z + Math.sin(a) * 1.1, { ry: -a + Math.PI / 2, rz: 0 });
    }
    flat(new THREE.CircleGeometry(2.9, 20), COLORS.wood, t.x, t.z, PLAT + 0.01);
    part(new THREE.CylinderGeometry(2.9, 2.9, 0.18, 20), COLORS.wood, t.x, PLAT - 0.09, t.z);
    for (let k = 0; k < 12; k++) { // railing posts
      const a = (k / 12) * Math.PI * 2;
      if (t.x === -15 && Math.abs(Math.cos(a) - 1) < 0.2) continue; // bridge gaps
      if (t.x === -6 && Math.abs(Math.cos(a) + 1) < 0.2) continue;
      part(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 4), COLORS.wood, t.x + Math.cos(a) * 2.75, PLAT + 0.45, t.z + Math.sin(a) * 2.75);
    }
    part(new THREE.TorusGeometry(2.75, 0.04, 4, 24), COLORS.twine, t.x, PLAT + 0.9, t.z, { rx: Math.PI / 2 });
    colliders.push(circ(t.x, t.z, 1.0, PLAT, true, 1.9));
    K.ladder(t.x, t.z - 1.1, 0, PLAT);
    if (t.hut) { // a little hut on the platform: walls you can hide behind
      for (const [ox, oz, w, d] of [[0, 1.6, 2.8, 0.15], [-1.4, 0.8, 0.15, 1.6], [1.4, 0.8, 0.15, 1.6]]) part(new THREE.BoxGeometry(w, 1.4, d), COLORS.bamboo, t.x + ox, PLAT + 0.7, t.z + oz);
      part(new THREE.ConeGeometry(2.3, 1.4, 4), COLORS.hay, t.x, PLAT + 2.2, t.z + 0.8, { ry: Math.PI / 4 });
    }
    // canopy
    for (let k = 0; k < 6; k++) {
      const a = k * 1.05 + i, r = between(1.5, 3), s = between(2.2, 3.2);
      part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.2, 1.3 / s, 220 + i * 10 + k), COLORS.jungleLeaf, t.x + Math.cos(a) * r, between(8.5, 10.5), t.z + Math.sin(a) * r, { sy: 0.55, sway: 0.006 });
    }
    for (let k = 0; k < 6; k++) part(new THREE.CylinderGeometry(0.03, 0.03, between(2, 4.5), 4), COLORS.vine, t.x + between(-3, 3), between(5.5, 7.5), t.z + between(-3, 3));
    K.shadow(t.x, t.z, 4);
    K.reserved.push({ x: t.x, z: t.z, r: 3.5 });
  }
  // rope bridge between the first two trees (only something to stand on)
  {
    const x0 = TREES[0].x + 2.7, x1 = TREES[1].x - 2.7, z = TREES[0].z;
    for (let x = x0; x <= x1 + 0.01; x += 0.45) {
      const k = (x - x0) / (x1 - x0), sag = Math.sin(k * Math.PI) * 0.18;
      part(new THREE.BoxGeometry(0.3, 0.06, 1.1), COLORS.wood, x, PLAT - sag, z);
    }
    for (const s of [-1, 1]) part(new THREE.CylinderGeometry(0.03, 0.03, x1 - x0, 4), COLORS.twine, (x0 + x1) / 2, PLAT + 0.8, z + s * 0.55, { rz: Math.PI / 2 });
    colliders.push({ ...boxCol((x0 + x1) / 2, z, x1 - x0 + 0.6, 1.1, PLAT), platform: true });
  }

  // ------------------------------------------------------------ bamboo thicket (SW, shadowy)
  const BAM = { minX: -31, maxX: -20, minZ: -31, maxZ: -17 };
  for (let i = 0; i < 70; i++) {
    const x = between(BAM.minX + 0.5, BAM.maxX - 0.5), z = between(BAM.minZ + 0.5, BAM.maxZ - 0.5);
    if (Math.hypot(x - -25.5, z - -24) < 1.8) continue; // a little clearing
    const h = between(5, 8);
    part(new THREE.CylinderGeometry(0.07, 0.09, h, 6), COLORS.bamboo, x, h / 2, z, { sway: 0.01, rz: between(-0.06, 0.06) });
    for (let y = 1; y < h; y += 1.1) part(new THREE.TorusGeometry(0.085, 0.018, 3, 8), 0x7a8a38, x, y, z, { rx: Math.PI / 2 });
    part(new THREE.ConeGeometry(0.6, 1.2, 5), COLORS.palm, x, h, z, { sway: 0.03, sy: 0.4 });
    colliders.push(circ(x, z, 0.12));
  }
  K.darkZones.push({ name: 'bamboo', ...BAM, top: 9, dark: 0.7, building: false });
  K.reserved.push({ x: (BAM.minX + BAM.maxX) / 2, z: (BAM.minZ + BAM.maxZ) / 2, r: 9 });

  // ------------------------------------------------------------ explorer camp (SE): tents, crates, campfire
  {
    const cx = 20, cz = -14;
    for (const [tx, tz, ry] of [[cx - 2.5, cz + 1.5, 0.3], [cx + 2.8, cz - 2.2, -0.5]]) { // A-frame tents: no walls, crawl in and hide
      const c = Math.cos(ry), sn = Math.sin(ry);
      for (const s of [-1, 1]) part(new THREE.BoxGeometry(2.6, 0.05, 1.7), COLORS.tarpGreen, tx + sn * s * 0.42, 0.7, tz + c * s * 0.42, { ry, rx: s * 1.0, order: 'YXZ' });
      part(new THREE.CylinderGeometry(0.04, 0.04, 2.8, 5), COLORS.wood, tx, 1.38, tz, { ry, rz: Math.PI / 2, order: 'YXZ' });
    }
    for (const [x, z, s] of [[cx + 1, cz + 3.5, 1], [cx + 2.1, cz + 3.5, 1], [cx + 1.5, cz + 3.5, 0]]) {
      if (s) block(1.0, 1.0, 1.0, COLORS.crate, x, z, { top: 1.0, climb: true, round: 0.03 });
      else block(0.9, 0.9, 0.9, COLORS.crateDark, x, z, { y: 1.0, collide: false, round: 0.03 });
    }
    colliders.push(boxCol(cx + 1.5, cz + 3.5, 0.9, 0.9, 1.9, true));
    // campfire
    for (let i = 0; i < 7; i++) { const a = i * 0.9; K.rock(cx + Math.cos(a) * 0.7, cz + Math.sin(a) * 0.7, 0.18, COLORS.stone, 300 + i); }
    for (let i = 0; i < 3; i++) part(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 5), COLORS.bark, cx, 0.15, cz, { rz: Math.PI / 2, ry: i * 1.05 });
    part(new THREE.ConeGeometry(0.25, 0.6, 6), COLORS.orange, cx, 0.4, cz);
    K.reserved.push({ x: cx, z: cz, r: 5 });
  }

  // ------------------------------------------------------------ monster cage
  K.cage(META.spawns.monster);
  K.reserved.push({ x: META.spawns.monster.x, z: META.spawns.monster.z, r: 3.5 });

  // reserved areas for the scatter
  K.reserved.push({ x: 0, z: 0, r: 7.5 }, { x: PY.x, z: PY.z - 2, r: 11 }, { x: -19, z: 4, r: 6.5 }, { x: 29, z: 7.5, r: 7 }, { x: 23, z: 7, r: 4 });
  const wet = (x, z) => riverDist(x, z) < 2.6 || x > 24.5;

  // ------------------------------------------------------------ palms + broadleaf jungle trees (scattered)
  for (let i = 0; i < 38; i++) {
    const s = K.findSpot(2.2, null, wet);
    if (!s) continue;
    K.placed.push({ ...s, r: 0.8 });
    if (rand() < 0.55) { // palm: curved trunk + fronds (climbable)
      const h = between(4, 6), lean = between(-0.25, 0.25), ry = rand() * 6;
      const segs = 6;
      for (let k = 0; k < segs; k++) {
        const y = (k + 0.5) * h / segs, off = Math.pow(y / h, 2) * lean * h;
        part(new THREE.CylinderGeometry(0.16 - k * 0.012, 0.19 - k * 0.012, h / segs + 0.02, 7), COLORS.bark, s.x + Math.cos(ry) * off, y, s.z + Math.sin(ry) * off);
      }
      const tx = s.x + Math.cos(ry) * lean * h, tz = s.z + Math.sin(ry) * lean * h;
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        part(new THREE.ConeGeometry(0.35, 2.4, 3).rotateX(Math.PI / 2).translate(0, 0, 1.2), COLORS.palm, tx, h, tz, { ry: a, rx: 0.45, order: 'YXZ', sway: 0.03, sy: 0.25 });
      }
      for (let k = 0; k < 3; k++) part(new THREE.SphereGeometry(0.12, 6, 4), COLORS.banana, tx + between(-0.2, 0.2), h - 0.25, tz + between(-0.2, 0.2));
      colliders.push(circ(s.x, s.z, 0.22, h - 0.3, true, 0.5));
    } else { // broadleaf
      const h = between(2.4, 3.4);
      part(new THREE.CylinderGeometry(0.18, 0.3, h, 7), COLORS.bark, s.x, h / 2, s.z);
      const R = between(1.4, 2.0);
      part(organic(new THREE.IcosahedronGeometry(R, 2), R * 0.2, 1.6 / R, 400 + i), COLORS.jungleLeaf, s.x, h + R * 0.6, s.z, { sway: 0.02 });
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + i, r2 = R * 0.6;
        part(organic(new THREE.IcosahedronGeometry(r2, 1), r2 * 0.2, 1.8 / r2, 410 + i * 4 + k), COLORS.leaf, s.x + Math.cos(a) * R * 0.7, h + R * 0.3, s.z + Math.sin(a) * R * 0.7, { sway: 0.02 });
      }
      colliders.push(circ(s.x, s.z, 0.3, h, true, 0.9));
    }
    K.shadow(s.x, s.z, 1.6);
  }

  // ------------------------------------------------------------ ferns + big-leaf plants (walk into them: no collision)
  for (let i = 0; i < 80; i++) {
    const s = K.findSpot(0.3, null, (x, z) => riverDist(x, z) < 1.8 || x > 25);
    if (!s) continue;
    K.placed.push({ ...s, r: 0.5 });
    const n = 6 + Math.floor(rand() * 4), big = rand() < 0.35, col = big ? COLORS.fern : rand() < 0.5 ? COLORS.palm : COLORS.leaf;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand();
      part(new THREE.ConeGeometry(big ? 0.4 : 0.25, big ? 1.8 : 1.1, 3).rotateX(Math.PI / 2).translate(0, 0, big ? 0.85 : 0.5), col, s.x, 0.1, s.z, { ry: a, rx: -between(0.5, 0.9), order: 'YXZ', sway: 0.02, sy: 0.3 });
    }
    if (rand() < 0.25) part(new THREE.SphereGeometry(0.09, 6, 4), COLORS.flower, s.x + between(-0.3, 0.3), 0.5, s.z + between(-0.3, 0.3));
  }

  // ------------------------------------------------------------ ruins: broken walls, statue heads, stone blocks to climb
  for (let i = 0; i < 16; i++) {
    const s = K.findSpot(1.5, null, wet);
    if (!s) continue;
    K.placed.push({ ...s, r: 1.4 });
    const kind = i % 4;
    if (kind === 0) { // broken wall chunk
      const w = between(2, 3.5), h = between(1.2, 2.2), ry = rand() < 0.5 ? 0 : Math.PI / 2;
      part(organic(new THREE.BoxGeometry(w, h, 0.6, 4, 2, 1), 0.08, 1.5, 500 + i), COLORS.templeStone, s.x, h / 2, s.z, { ry });
      colliders.push(ry ? boxCol(s.x, s.z, 0.6, w, h, true) : boxCol(s.x, s.z, w, 0.6, h, true));
    } else if (kind === 1) { // giant stone monkey head, half sunk
      part(organic(new THREE.SphereGeometry(1.0, 14, 10), 0.08, 1.2, 520 + i), COLORS.templeDark, s.x, 0.6, s.z);
      for (const e of [-1, 1]) part(new THREE.SphereGeometry(0.3, 8, 6), COLORS.templeDark, s.x + e * 0.95, 1.0, s.z);
      part(new THREE.SphereGeometry(0.5, 10, 8).scale(1, 0.7, 0.6), COLORS.templeStone, s.x, 0.5, s.z - 0.75);
      colliders.push(circ(s.x, s.z, 1.0, 1.5, true));
    } else if (kind === 2) { // stack of blocks
      block(1.2, 0.7, 1.2, COLORS.templeStone, s.x, s.z, { top: 0.7, climb: true, round: 0.06 });
      block(0.9, 0.6, 0.9, COLORS.templeDark, s.x + 0.15, s.z - 0.1, { y: 0.7, collide: false, round: 0.06 });
      colliders.push(boxCol(s.x + 0.15, s.z - 0.1, 0.9, 0.9, 1.3, true));
    } else { // mossy boulder
      K.rock(s.x, s.z, between(0.7, 1.1), COLORS.caveRock, 540 + i);
      colliders.push(circ(s.x, s.z, 0.8, 1.0, true));
    }
    K.shadow(s.x, s.z, 1.3);
  }

  // ------------------------------------------------------------ perimeter: bamboo fence + a wall of jungle beyond
  K.fence(COLORS.bamboo);
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2, r = META.half / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + between(3, 14);
    const x = Math.cos(a) * r, z = Math.sin(a) * r, s = between(3, 5);
    part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.25, 1 / s, 600 + i), COLORS.jungleLeaf, x, s * 0.9 + between(1, 4), z, { sy: 1.2 });
  }

  // ------------------------------------------------------------ birds (parrots) circling
  const birds = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.7, 4).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: [0xe23a2a, 0x2a8ae2, 0xf2c23a][i % 3] }));
    holder.add(g);
    birds.push({ m: g, r: between(10, 25), h: between(11, 16), speed: between(0.1, 0.2) * (rand() < 0.5 ? 1 : -1), phase: rand() * 6 });
  }
  K.updaters.push((t) => {
    for (const b of birds) {
      const a = t * b.speed + b.phase;
      b.m.position.set(Math.cos(a) * b.r, b.h + Math.sin(t + b.phase), Math.sin(a) * b.r);
      b.m.rotation.y = -a - (b.speed > 0 ? 0 : Math.PI);
    }
  });

  return K.finish({ spawns: META.spawns });
}
