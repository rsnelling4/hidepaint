// The School: one big classroom. Rows of desks and chairs, the teacher's desk and
// a chalkboard at the front (it shows the teacher's quiz questions), windows onto a
// snowy night, a bulletin board, bookshelves and strings of Christmas lights.
// Simon Says uses the same room with the desks cleared away and a stage for Simon.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeKit, boxCol } from './kit.js';
import { MAPS } from './meta.mjs';

const DAY = { top: 0x0d1a3a, horizon: 0x2a3a66, sun: 0xfff2dc, sunI: 1.1, hemi: 1.9, sunY: 0.8 };
export const ROOM = { minX: -9, maxX: 9, minZ: -8, maxZ: 8, h: 3.4 };
const C = {
  wall: 0xd8cbb0, wainscot: 0x5d8a5e, floor: 0xc9b089, ceiling: 0xebe6dc, panel: 0xfffdf2,
  board: 0x2c4a39, boardFrame: 0x8a6a42, deskTop: 0x9a9a96, metal: 0x4a4d52, chair: 0x2d4170,
  teacherDesk: 0x6b4a2c, window: 0x1a2c66, frame: 0x30323a, cork: 0xb48a52, snow: 0xf4f6fa,
  shelf: 0x6e4f33, wire: 0x1e2a1e, door: 0x7a4f2a,
};
const BULBS = [0xff3b3b, 0x3bff6a, 0xffd23b, 0x3b8bff, 0xff7a1e];

// opts.simon: no student desks; a stage at the front for Simon instead.
export function buildSchool(scene, holder, opts = {}) {
  const META = opts.simon ? MAPS.simon : MAPS.school;
  const K = makeKit(scene, holder, { seed: 77, half: META.half, day: DAY, fog: [40, 160], groundSky: 0xfff6e8, groundColor: 0x8a7a64 });
  const { part, block, flat, colliders, rand } = K;
  const R = ROOM, W = R.maxX - R.minX, D = R.maxZ - R.minZ, H = R.h, T = 0.2;

  K.ground((x, z, c) => c.setHex(0x3a3f4a));
  // ------------------------------------------------------------ the room
  flat(new THREE.PlaneGeometry(W, D), C.floor, 0, 0, 0.02);
  for (let i = 0; i < 9; i++) { // snow tracked in from outside
    const s = 0.6 + rand() * 1.4;
    flat(new THREE.CircleGeometry(s, 9).scale(1.6, 0.7, 1), C.snow, K.between(-7.5, 7.5), K.between(-5, 7), 0.025);
  }
  const wall = (x, z, w, d) => { part(new THREE.BoxGeometry(w, H, d), C.wall, x, H / 2, z); colliders.push(boxCol(x, z, w, d)); };
  wall(0, R.minZ - T / 2, W + 2 * T, T);
  wall(0, R.maxZ + T / 2, W + 2 * T, T);
  wall(R.minX - T / 2, 0, T, D);
  wall(R.maxX + T / 2, 0, T, D);
  // green lower wall + trim
  for (const [x, z, w, d] of [[0, R.minZ + 0.02, W, 0.04], [0, R.maxZ - 0.02, W, 0.04], [R.minX + 0.02, 0, 0.04, D], [R.maxX - 0.02, 0, 0.04, D]]) {
    part(new THREE.BoxGeometry(w, 1.05, d), C.wainscot, x, 0.525, z);
    part(new THREE.BoxGeometry(w + 0.01, 0.06, d + 0.03), C.frame, x, 1.08, z);
  }
  // ceiling + light panels
  part(new THREE.BoxGeometry(W + 0.4, 0.12, D + 0.4), C.ceiling, 0, H + 0.06, 0);
  K.ceilings.push({ minX: R.minX, maxX: R.maxX, minZ: R.minZ, maxZ: R.maxZ, y: H - 0.05 });
  const glow = [];
  for (const x of [-5, 0, 5]) for (const z of [-4.5, 0, 4.5]) glow.push(new THREE.BoxGeometry(1.4, 0.03, 0.7).translate(x, H - 0.01, z));
  const panels = new THREE.Mesh(mergeGeometries(glow), new THREE.MeshBasicMaterial({ color: C.panel }));
  holder.add(panels);

  // ------------------------------------------------------------ front: chalkboard + teacher's desk
  const bz = R.minZ + 0.06;
  part(new THREE.BoxGeometry(8.4, 1.75, 0.08), C.boardFrame, 0, 1.85, bz);
  part(new THREE.BoxGeometry(8.1, 1.5, 0.06), C.board, 0, 1.85, bz + 0.03);
  part(new THREE.BoxGeometry(8.2, 0.05, 0.14), C.boardFrame, 0, 1.02, bz + 0.08); // chalk tray
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 1536; boardCanvas.height = 280;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 1.46), new THREE.MeshBasicMaterial({ map: boardTex, transparent: true }));
  boardMesh.position.set(0, 1.85, bz + 0.07);
  holder.add(boardMesh);
  let boardKey = '';
  function setBoard(lines = []) {
    const key = lines.join('|');
    if (key === boardKey) return;
    boardKey = key;
    const g = boardCanvas.getContext('2d'), w = boardCanvas.width, h = boardCanvas.height;
    g.clearRect(0, 0, w, h);
    g.textAlign = 'center';
    g.fillStyle = 'rgba(245, 245, 235, 0.92)';
    lines.slice(0, 3).forEach((t, i) => {
      g.font = `${i === 0 ? 'bold 96' : '64'}px "Comic Sans MS", "Chalkboard SE", system-ui, sans-serif`;
      g.fillText(t, w / 2, i === 0 ? 110 : 110 + i * 78, w - 40);
    });
    boardTex.needsUpdate = true;
  }
  setBoard(opts.simon ? ['SIMON SAYS', 'Do what Simon says...', '...but only if Simon says it!'] : ['WELCOME TO CLASS!', 'Pop quizzes today - answer fast!']);
  // a clock over the board
  part(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 20).rotateX(Math.PI / 2), 0xf4f4f0, 5.2, 2.75, bz + 0.03);
  part(new THREE.BoxGeometry(0.03, 0.2, 0.02), 0x111111, 5.2, 2.8, bz + 0.07);
  part(new THREE.BoxGeometry(0.14, 0.03, 0.02), 0x111111, 5.26, 2.75, bz + 0.07);

  if (opts.simon) { // Simon's stage
    block(7, 0.35, 2.6, C.teacherDesk, 0, R.minZ + 1.9, { top: 0.35, climb: true });
    part(new THREE.BoxGeometry(7.04, 0.05, 2.64), 0xc0392b, 0, 0.36, R.minZ + 1.9);
    for (const [x, col] of [[-2.4, 0x3bff6a], [0, 0xffd23b], [2.4, 0xff3b3b]]) flat(new THREE.CircleGeometry(0.9, 24), col, x, 2.5, 0.03); // floor spots
  } else {
    // teacher's desk
    block(1.8, 0.78, 0.85, C.teacherDesk, 0, R.minZ + 2.4, { top: 0.78, climb: true });
    part(new THREE.BoxGeometry(0.28, 0.22, 0.2), 0xc0392b, 0.55, 0.89, R.minZ + 2.35); // an apple-red book stack
    part(new THREE.SphereGeometry(0.07, 10, 8), 0xd62020, -0.5, 0.85, R.minZ + 2.4);   // the apple
    // student desks + chairs: 3 rows of 4
    for (const z of [-2.6, 0, 2.6]) for (const x of [-6, -2, 2, 6]) desk(x, z);
  }
  function desk(x, z) {
    part(new THREE.BoxGeometry(1.0, 0.05, 0.62), C.deskTop, x, 0.74, z);
    part(new THREE.BoxGeometry(0.96, 0.14, 0.5), C.metal, x, 0.64, z - 0.02); // book box
    for (const sx of [-0.45, 0.45]) for (const sz of [-0.26, 0.26]) part(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 6), C.metal, x + sx, 0.36, z + sz);
    colliders.push(boxCol(x, z, 1.0, 0.62, 0.77, true));
    const cz = z + 0.62;
    part(new THREE.BoxGeometry(0.46, 0.05, 0.44), C.chair, x, 0.45, cz);
    part(new THREE.BoxGeometry(0.46, 0.38, 0.05), C.chair, x, 0.78, cz + 0.22);
    for (const sx of [-0.2, 0.2]) for (const sz of [-0.19, 0.19]) part(new THREE.CylinderGeometry(0.015, 0.015, 0.45, 5), C.metal, x + sx, 0.22, cz + sz);
    for (const sx of [-0.2, 0.2]) part(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 5), C.metal, x + sx, 0.65, cz + 0.22);
    colliders.push(boxCol(x, cz, 0.46, 0.44, 0.47, true));
  }

  // ------------------------------------------------------------ right wall: big dark windows onto the snow
  const wx = R.maxX - 0.05;
  for (const z of [-4.2, 0.4, 5]) {
    part(new THREE.BoxGeometry(0.08, 1.8, 3.2), C.frame, wx, 2.0, z);
    part(new THREE.BoxGeometry(0.06, 1.62, 3.02), C.window, wx - 0.02, 2.0, z);
    part(new THREE.BoxGeometry(0.1, 1.7, 0.06), C.frame, wx - 0.03, 2.0, z);
    part(new THREE.BoxGeometry(0.1, 0.06, 3.1), C.frame, wx - 0.03, 2.0, z);
    for (let i = 0; i < 6; i++) part(new THREE.SphereGeometry(0.025, 5, 4), C.snow, wx - 0.06, K.between(1.3, 2.7), z + K.between(-1.4, 1.4)); // snowflakes on the glass
  }
  // ------------------------------------------------------------ left wall: bulletin board with sticky notes
  const lx = R.minX + 0.05;
  part(new THREE.BoxGeometry(0.06, 1.3, 2.4), C.boardFrame, lx, 1.95, -3);
  part(new THREE.BoxGeometry(0.06, 1.18, 2.28), C.cork, lx + 0.02, 1.95, -3);
  for (let i = 0; i < 11; i++) {
    part(new THREE.BoxGeometry(0.02, 0.2, 0.2), K.pick([0xf5e66a, 0x9fd8ff, 0xffb0c8, 0xb6f08a, 0xffffff]), lx + 0.06, K.between(1.5, 2.4), -3 + K.between(-0.95, 0.95), { rx: K.between(-0.2, 0.2) });
  }
  part(new THREE.BoxGeometry(0.06, 1.0, 1.6), C.boardFrame, lx, 1.9, 2.5); // a poster
  part(new THREE.BoxGeometry(0.06, 0.9, 1.5), 0x3b8bff, lx + 0.02, 1.9, 2.5);
  part(new THREE.BoxGeometry(0.06, 0.25, 1.0), 0xffd23b, lx + 0.04, 2.1, 2.5);
  // ------------------------------------------------------------ back wall: bookshelves + the door
  for (const x of [-7.4, -5.6]) {
    block(1.6, 2.0, 0.45, C.shelf, x, R.maxZ - 0.3, { collide: true });
    for (let s = 0; s < 4; s++) {
      let bx = x - 0.72;
      while (bx < x + 0.68) {
        const w = 0.05 + rand() * 0.07, h = 0.28 + rand() * 0.14;
        part(new THREE.BoxGeometry(w, h, 0.3), K.pick([0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1]), bx + w / 2, 0.15 + s * 0.48 + h / 2, R.maxZ - 0.5);
        bx += w + 0.01;
      }
    }
  }
  part(new THREE.BoxGeometry(1.1, 2.2, 0.08), C.door, 6, 1.1, R.maxZ - 0.03);
  part(new THREE.SphereGeometry(0.05, 8, 6), 0xd4af37, 5.6, 1.05, R.maxZ - 0.09);

  // ------------------------------------------------------------ Christmas lights: strings sagging across the ceiling and along the board
  const strings = [];
  for (const z of [-5.5, -2, 1.5, 5]) strings.push([new THREE.Vector3(R.minX + 0.2, H - 0.1, z), new THREE.Vector3(R.maxX - 0.2, H - 0.1, z + 0.6), 0.45]);
  strings.push([new THREE.Vector3(-4.3, 2.75, bz + 0.1), new THREE.Vector3(4.3, 2.75, bz + 0.1), 0.2]);
  const wire = [], bulbs = BULBS.map(() => []);
  let n = 0;
  for (const [a, b, sag] of strings) {
    const len = a.distanceTo(b), steps = Math.round(len / 0.45);
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, p = a.clone().lerp(b, t);
      p.y -= sag * Math.sin(Math.PI * t);
      if (prev) {
        const mid = prev.clone().add(p).multiplyScalar(0.5), d = p.clone().sub(prev);
        const g = new THREE.CylinderGeometry(0.008, 0.008, d.length(), 4);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
        wire.push(g.translate(mid.x, mid.y, mid.z));
      }
      if (i > 0 && i < steps) bulbs[n++ % BULBS.length].push(new THREE.SphereGeometry(0.045, 8, 6).scale(0.8, 1.2, 0.8).translate(p.x, p.y - 0.05, p.z));
      prev = p;
    }
  }
  holder.add(new THREE.Mesh(mergeGeometries(wire), new THREE.MeshBasicMaterial({ color: C.wire })));
  const bulbMats = BULBS.map((c) => new THREE.MeshBasicMaterial({ color: c }));
  bulbs.forEach((list, i) => { if (list.length) holder.add(new THREE.Mesh(mergeGeometries(list), bulbMats[i])); });
  const base = BULBS.map((c) => new THREE.Color(c));
  K.updaters.push((t) => { // a slow twinkle
    bulbMats.forEach((m, i) => m.color.copy(base[i]).multiplyScalar(0.65 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.7))));
  });

  return K.finish({ spawns: META.spawns, setBoard });
}
