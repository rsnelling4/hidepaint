// The Backrooms layout: a seeded maze that the server (AI, keys, traps, exit)
// and every client (geometry) generate identically from the same seed.
//
// The map is an N x N grid of CELL-metre rooms split into four sealed zones.
// Each zone has its own key, and each key unlocks the door into the next zone:
//
//      D (exit)  |  C (green key)
//     -----------+---------------      A: start zone, red key  -> red door A|B
//      A (start) |  B (blue key)       B: blue key -> blue door B|C, C: green key -> green door C|D
//
// Walls: h[z*N + x] is the wall on grid line z (between rows z-1 and z) at column x,
// v[z*(N+1) + x] is the wall on grid line x (between columns x-1 and x) at row z.
// 0 = open, 1 = wall, 2 = locked door (the monster walks through; it blocks sight).

export const BR = { N: 28, CELL: 4, H: 3.0, T: 0.2 };
export const KEY_COLORS = ['red', 'blue', 'green'];
export const KEY_HEX = { red: '#ff3b30', blue: '#2f86ff', green: '#2fe05a' };
export const KEY_NAME = { red: 'RED', blue: 'BLUE', green: 'GREEN' };
export const ZONE_NAME = ['the first zone', 'the second zone', 'the third zone', 'the exit zone'];

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function genBackrooms(seed) {
  const { N, CELL: C, H, T } = BR;
  const half = (N * C) / 2, M = N / 2;
  const rand = mulberry32(seed >>> 0 || 1);
  const ri = (a, b) => a + Math.floor(rand() * (b - a + 1)); // inclusive
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

  // zone of a cell: 0 A (SW), 1 B (SE), 2 C (NE), 3 D (NW)
  const zoneOf = (x, z) => (z < M ? (x < M ? 0 : 1) : (x < M ? 3 : 2));
  const h = new Uint8Array((N + 1) * N).fill(1);
  const v = new Uint8Array(N * (N + 1)).fill(1);
  const hi = (x, z) => z * N + x;          // wall south of cell (x, z)  [line z]
  const vi = (x, z) => z * (N + 1) + x;    // wall west of cell (x, z)   [line x]
  // edge between cell (x, z) and its neighbour in direction d: 0 +x, 1 -x, 2 +z, 3 -z
  const DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1];
  const edge = (x, z, d) => (d === 0 ? [v, vi(x + 1, z)] : d === 1 ? [v, vi(x, z)] : d === 2 ? [h, hi(x, z + 1)] : [h, hi(x, z)]);
  const getE = (x, z, d) => { const [a, i] = edge(x, z, d); return a[i]; };
  const setE = (x, z, d, val) => { const [a, i] = edge(x, z, d); a[i] = val; };
  const inside = (x, z) => x >= 0 && z >= 0 && x < N && z < N;
  const cx = (x) => -half + (x + 0.5) * C; // cell centre (world)
  const cellIdx = (x, z) => z * N + x;

  // ---- 1. a perfect maze inside each zone (depth-first carve)
  const seen = new Uint8Array(N * N);
  for (let zone = 0; zone < 4; zone++) {
    const x0 = zone === 0 || zone === 3 ? 0 : M, z0 = zone < 2 ? 0 : M;
    const stack = [[x0 + ri(0, M - 1), z0 + ri(0, M - 1)]];
    seen[cellIdx(...stack[0])] = 1;
    while (stack.length) {
      const [x, z] = stack[stack.length - 1];
      const dirs = shuffle([0, 1, 2, 3]).filter((d) => {
        const nx = x + DX[d], nz = z + DZ[d];
        return inside(nx, nz) && zoneOf(nx, nz) === zone && !seen[cellIdx(nx, nz)];
      });
      if (!dirs.length) { stack.pop(); continue; }
      const d = dirs[0], nx = x + DX[d], nz = z + DZ[d];
      setE(x, z, d, 0);
      seen[cellIdx(nx, nz)] = 1;
      stack.push([nx, nz]);
    }
  }
  // ---- 2. knock out extra walls: loops make it confusing (there's never just one way)
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    for (const d of [0, 2]) {
      const nx = x + DX[d], nz = z + DZ[d];
      if (!inside(nx, nz) || zoneOf(nx, nz) !== zoneOf(x, z)) continue;
      if (getE(x, z, d) === 1 && rand() < 0.27) setE(x, z, d, 0);
    }
  }
  // ---- 3. open halls full of pillars (the classic endless yellow rooms)
  const halls = [];
  for (let zone = 0; zone < 4; zone++) {
    const x0 = zone === 0 || zone === 3 ? 0 : M, z0 = zone < 2 ? 0 : M;
    const n = ri(2, 3);
    for (let k = 0; k < n; k++) {
      const w = ri(3, 5), d = ri(3, 4);
      const ax = x0 + ri(0, M - w), az = z0 + ri(0, M - d);
      halls.push({ x: ax, z: az, w, d });
      for (let z = az; z < az + d; z++) for (let x = ax; x < ax + w; x++) {
        if (x + 1 < ax + w) setE(x, z, 0, 0);
        if (z + 1 < az + d) setE(x, z, 2, 0);
      }
    }
  }

  // ---- 4. the locked doors between zones (on the zone borders)
  const doors = [];
  const addDoor = (color, x, z, d) => { // door on the edge of cell (x, z) in direction d
    setE(x, z, d, 2);
    const alongX = d >= 2; // a wall on a z line runs along x
    const wx = d === 0 ? -half + (x + 1) * C : d === 1 ? -half + x * C : cx(x);
    const wz = d === 2 ? -half + (z + 1) * C : d === 3 ? -half + z * C : cx(z);
    const to = [x + DX[d], z + DZ[d]];
    doors.push({ color, x: wx, z: wz, alongX, from: [x, z], to });
  };
  addDoor('red', M - 1, ri(2, M - 3), 0);       // A -> B (line x = M)
  addDoor('blue', ri(M + 2, N - 3), M - 1, 2);  // B -> C (line z = M)
  addDoor('green', M, ri(M + 2, N - 3), 1);     // C -> D (line x = M)

  // ---- BFS distances inside one zone (doors closed)
  const bfs = (sx, sz, sameZone = true) => {
    const dist = new Int16Array(N * N).fill(-1);
    const q = [cellIdx(sx, sz)];
    dist[q[0]] = 0;
    const zone = zoneOf(sx, sz);
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi], x = i % N, z = (i / N) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], nz = z + DZ[d];
        if (!inside(nx, nz) || getE(x, z, d) === 1) continue;
        if (sameZone && (getE(x, z, d) === 2 || zoneOf(nx, nz) !== zone)) continue;
        const j = cellIdx(nx, nz);
        if (dist[j] >= 0) continue;
        dist[j] = dist[i] + 1;
        q.push(j);
      }
    }
    return dist;
  };
  // a random cell among the far ones (top `frac` of distances) that passes ok()
  const farCell = (dist, frac, ok = () => true) => {
    let max = 0, best = -1;
    for (let i = 0; i < N * N; i++) if (dist[i] >= 0 && ok(i % N, (i / N) | 0) && dist[i] >= max) { max = dist[i]; best = i; }
    const cut = max * (1 - frac);
    const list = [];
    for (let i = 0; i < N * N; i++) if (dist[i] >= cut && dist[i] >= 0 && ok(i % N, (i / N) | 0)) list.push(i);
    const i = list.length ? pick(list) : best;
    return [i % N, (i / N) | 0];
  };

  // ---- 5. start, keys, exit
  const start = [ri(0, 2), ri(0, 2)];
  const used = new Set([cellIdx(...start)]);
  const free = (x, z) => !used.has(cellIdx(x, z));
  const keys = [];
  const keyCells = [];
  {
    const dA = bfs(...start);
    const k1 = farCell(dA, 0.3, free); used.add(cellIdx(...k1));
    keys.push({ color: 'red', x: cx(k1[0]), z: cx(k1[1]), cell: k1, zone: 0 });
    const dB = bfs(...doors[0].to);
    const k2 = farCell(dB, 0.3, free); used.add(cellIdx(...k2));
    keys.push({ color: 'blue', x: cx(k2[0]), z: cx(k2[1]), cell: k2, zone: 1 });
    const dC = bfs(...doors[1].to);
    const k3 = farCell(dC, 0.3, free); used.add(cellIdx(...k3));
    keys.push({ color: 'green', x: cx(k3[0]), z: cx(k3[1]), cell: k3, zone: 2 });
    keyCells.push(k1, k2, k3);
  }
  for (const d of doors) { used.add(cellIdx(...d.from)); used.add(cellIdx(...d.to)); }
  let exit;
  {
    const dD = bfs(...doors[2].to);
    const e = farCell(dD, 0.35, (x, z) => (x === 0 || z === N - 1) && free(x, z));
    used.add(cellIdx(...e));
    // the exit door is in the outer wall: west side if we're on the west edge, else north
    const west = e[0] === 0 && !(e[1] === N - 1 && rand() < 0.5);
    exit = west
      ? { x: -half, z: cx(e[1]), nx: 1, nz: 0, cell: e, alongX: false }
      : { x: cx(e[0]), z: half, nx: 0, nz: -1, cell: e, alongX: true };
  }

  // ---- 6. traps
  const cellsOfZone = (zone) => {
    const list = [];
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (zoneOf(x, z) === zone) list.push([x, z]);
    return shuffle(list);
  };
  const nearStart = (x, z) => Math.abs(x - start[0]) <= 2 && Math.abs(z - start[1]) <= 2;
  const holes = [], wet = [], wires = [], fakes = [];
  const holeSet = new Set();
  for (let zone = 0; zone < 4; zone++) {
    const cells = cellsOfZone(zone).filter(([x, z]) => free(x, z) && !nearStart(x, z));
    let nh = zone === 0 ? 2 : 3, nw = 3;
    for (const [x, z] of cells) {
      if (nh > 0) { nh--; used.add(cellIdx(x, z)); holeSet.add(cellIdx(x, z)); holes.push({ x: cx(x), z: cx(z), cell: [x, z], zone, s: 1.9 }); continue; }
      if (nw > 0) { nw--; used.add(cellIdx(x, z)); wet.push({ x: cx(x), z: cx(z), cell: [x, z], zone }); continue; }
      break;
    }
    // tripwires across open doorways between two rooms (jump over them!)
    let nt = 4;
    for (const [x, z] of cellsOfZone(zone)) {
      if (nt <= 0) break;
      if (nearStart(x, z)) continue;
      const d = rand() < 0.5 ? 0 : 2;
      const nx = x + DX[d], nz = z + DZ[d];
      if (!inside(nx, nz) || zoneOf(nx, nz) !== zone || getE(x, z, d) !== 0) continue;
      if (holeSet.has(cellIdx(x, z)) || holeSet.has(cellIdx(nx, nz))) continue;
      nt--;
      // the wire lies on the grid line between the two cells, running across the doorway
      wires.push(d === 0
        ? { x: -half + (x + 1) * C, z: cx(z), alongX: false, len: C - T, zone }
        : { x: cx(x), z: -half + (z + 1) * C, alongX: true, len: C - T, zone });
    }
    // fake exits: an EXIT door painted on the end wall of a dead end (zones A-C)
    if (zone < 3) {
      let nf = zone === 0 ? 1 : 1;
      for (const [x, z] of cellsOfZone(zone)) {
        if (nf <= 0) break;
        if (!free(x, z) || nearStart(x, z)) continue;
        const open = [0, 1, 2, 3].filter((d) => getE(x, z, d) === 0);
        if (open.length !== 1) continue;
        const d = open[0] ^ 1; // the wall opposite the way in
        if (!inside(x + DX[d], z + DZ[d])) continue;
        used.add(cellIdx(x, z));
        nf--;
        const wx = d === 0 ? -half + (x + 1) * C : d === 1 ? -half + x * C : cx(x);
        const wz = d === 2 ? -half + (z + 1) * C : d === 3 ? -half + z * C : cx(z);
        fakes.push({ x: wx, z: wz, nx: -DX[d], nz: -DZ[d], alongX: d >= 2, cell: [x, z] });
      }
    }
  }

  // ---- 7. dark areas (lights out): one per zone, never on the start
  const dark = [];
  for (let zone = 0; zone < 4; zone++) {
    const x0 = zone === 0 || zone === 3 ? 0 : M, z0 = zone < 2 ? 0 : M;
    for (let tries = 0; tries < 30; tries++) {
      const w = ri(4, 6), d = ri(4, 6);
      const ax = x0 + ri(0, M - w), az = z0 + ri(0, M - d);
      if (zone === 0 && start[0] >= ax - 1 && start[0] < ax + w + 1 && start[1] >= az - 1 && start[1] < az + d + 1) continue;
      dark.push({ minX: -half + ax * C, maxX: -half + (ax + w) * C, minZ: -half + az * C, maxZ: -half + (az + d) * C, top: H + 0.2, dark: 0.93, cells: [ax, az, w, d], name: 'lights out' });
      break;
    }
  }

  // ---- 8. pillars on grid corners where no wall meets (open rooms)
  const pillars = [];
  for (let z = 1; z < N; z++) for (let x = 1; x < N; x++) {
    // the 4 wall pieces that meet at corner (x, z)
    if (h[hi(x - 1, z)] || h[hi(x, z)] || v[vi(x, z - 1)] || v[vi(x, z)]) continue;
    if ([[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]].some(([a, b]) => holeSet.has(cellIdx(a, b)))) continue;
    if (rand() < 0.5) pillars.push([-half + x * C, -half + z * C]);
  }

  const L = {
    seed, N, C, H, T, half, M, h, v, hi, vi, DX, DZ, zoneOf, getE, inside, cellIdx,
    start: { x: cx(start[0]), z: cx(start[1]), cell: start },
    doors, keys, exit, holes, wet, wires, fakes, dark, pillars, halls,
    cellCentre: cx,
    cellOf: (x) => Math.max(0, Math.min(N - 1, Math.floor((x + half) / C))),
  };
  return L;
}

// Can you step from cell (x, z) in direction d? (walls block; locked doors block
// players but not the monster: pass doorsOpen = true for it)
export function passable(L, x, z, d, doorsOpen = true) {
  const nx = x + L.DX[d], nz = z + L.DZ[d];
  if (!L.inside(nx, nz)) return false;
  const e = L.getE(x, z, d);
  return e === 0 || (e === 2 && doorsOpen);
}

// Line of sight between two points (walls + locked doors block it; pillars don't).
export function losClear(L, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1, d = Math.hypot(dx, dz);
  const n = Math.max(1, Math.ceil(d / 0.5));
  let px = L.cellOf(x1), pz = L.cellOf(z1);
  const open = (ax, az, bx, bz) => {
    const d = bx > ax ? 0 : bx < ax ? 1 : bz > az ? 2 : 3;
    return L.getE(ax, az, d) === 0;
  };
  for (let i = 1; i <= n; i++) {
    const x = L.cellOf(x1 + (dx * i) / n), z = L.cellOf(z1 + (dz * i) / n);
    if (x === px && z === pz) continue;
    if (x !== px && z !== pz) {
      if (!((open(px, pz, x, pz) && open(x, pz, x, z)) || (open(px, pz, px, z) && open(px, z, x, z)))) return false;
    } else if (!open(px, pz, x, z)) return false;
    px = x; pz = z;
  }
  return true;
}

// Shortest path of cells from (sx, sz) to (tx, tz) for the monster (doors are no
// obstacle to it). Returns [[x, z], ...] excluding the start, or null.
export function findPath(L, sx, sz, tx, tz) {
  const { N } = L;
  const prev = new Int16Array(N * N).fill(-1);
  const s = sz * N + sx, t = tz * N + tx;
  if (s === t) return [];
  prev[s] = s;
  const q = [s];
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi];
    if (i === t) break;
    const x = i % N, z = (i / N) | 0;
    for (let d = 0; d < 4; d++) {
      if (!passable(L, x, z, d)) continue;
      const j = (z + L.DZ[d]) * N + x + L.DX[d];
      if (prev[j] >= 0) continue;
      prev[j] = i;
      q.push(j);
    }
  }
  if (prev[t] < 0) return null;
  const path = [];
  for (let i = t; i !== s; i = prev[i]) path.push([i % N, (i / N) | 0]);
  return path.reverse();
}
