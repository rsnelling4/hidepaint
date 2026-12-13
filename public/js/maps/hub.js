// The Monkey Lobby: a small jungle clearing where players gather between
// matches. Three glowing pads (one per map) sit under arches with live vote
// signs: stand on a pad to vote for that map (or use the lobby menu).
import * as THREE from 'three';
import { COLORS, organic } from '../props.js';
import { makeKit, circ } from './kit.js';
import { MAPS, VOTABLE } from './meta.mjs';

const META = MAPS.hub;
const DAY = { top: 0x5aa2e0, horizon: 0xf0e2c0, sun: 0xfff0d6, sunI: 1.8, hemi: 1.5, sunY: 0.6 };
// pads in a gentle arc along the north side, one per votable map
const MID = (VOTABLE.length - 1) / 2, GAP = VOTABLE.length > 5 ? 4.1 : VOTABLE.length > 3 ? 5.4 : 6.5;
export const PADS = VOTABLE.map((id, i) => ({ id, x: (i - MID) * GAP, z: 11 - Math.abs(i - MID) * 1.2, r: 1.3 }));

export function buildHub(scene, holder) {
  const K = makeKit(scene, holder, { seed: 99, half: META.half, day: DAY, fog: [30, 140] });
  const { part, block, flat, between, rand, colliders } = K;
  K.reserveItems(META.items);

  const cA = new THREE.Color(0x4f8f38), cB = new THREE.Color(0x67a347);
  K.ground((x, z, c) => c.copy(cA).lerp(cB, 0.5 + 0.5 * Math.sin(x * 0.3) * Math.cos(z * 0.27)));
  flat(new THREE.CircleGeometry(6, 40), COLORS.templeStone, 0, 2, 0.02);
  flat(new THREE.RingGeometry(1.0, 1.3, 32), COLORS.gold, 0, 2, 0.03);
  K.reserved.push({ x: 0, z: 2, r: 6.5 });

  // ------------------------------------------------------------ vote pads + arches + signs
  const signs = [];
  for (const p of PADS) {
    const m = MAPS[p.id], col = new THREE.Color(m.color).getHex();
    flat(new THREE.CircleGeometry(p.r, 32), col, p.x, p.z, 0.03);
    part(new THREE.TorusGeometry(p.r, 0.06, 4, 32), COLORS.white, p.x, 0.04, p.z, { rx: Math.PI / 2 });
    for (const s of [-1, 1]) {
      part(new THREE.CylinderGeometry(0.12, 0.14, 3.2, 8), COLORS.templeStone, p.x + s * 1.7, 1.6, p.z + 0.6);
      colliders.push(circ(p.x + s * 1.7, p.z + 0.6, 0.15));
    }
    part(new THREE.BoxGeometry(3.8, 0.25, 0.3), COLORS.templeDark, p.x, 3.25, p.z + 0.6);
    // sign (canvas, redrawn when votes change)
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 288;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.46), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(p.x, 2.35, p.z + 0.62);
    sign.rotation.y = Math.PI;
    holder.add(sign);
    // a glowing column of light over the pad when you've voted for it
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 3, 24, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(p.x, 1.5, p.z);
    beam.visible = false;
    holder.add(beam);
    signs.push({ p, m, canvas, tex, beam, key: '' });
  }
  function drawSign(s, votes, mine, total) {
    const key = votes + '|' + mine + '|' + total;
    if (key === s.key) return;
    s.key = key;
    const g = s.canvas.getContext('2d'), W = 512, H = 288;
    g.fillStyle = '#14181a'; g.fillRect(0, 0, W, H);
    g.fillStyle = s.m.color; g.fillRect(0, 0, W, 14);
    g.textAlign = 'center';
    g.fillStyle = '#fff'; g.font = 'bold 50px system-ui, sans-serif';
    g.fillText(s.m.name, W / 2, 70);
    g.fillStyle = '#aab'; g.font = '24px system-ui, sans-serif';
    g.fillText(`${s.m.size} map`, W / 2, 106);
    g.fillStyle = mine ? '#7dff8a' : '#ffe14d'; g.font = 'bold 88px system-ui, sans-serif';
    g.fillText(String(votes), W / 2, 200);
    g.fillStyle = mine ? '#7dff8a' : '#ccd'; g.font = (mine ? 'bold ' : '') + '28px system-ui, sans-serif';
    g.fillText(mine ? 'YOUR VOTE' : `vote${votes === 1 ? '' : 's'} · stand here to vote`, W / 2, 252);
    s.tex.needsUpdate = true;
  }
  const setVotes = (counts = {}, mine = null) => {
    let total = 0;
    for (const s of signs) total += counts[s.p.id] || 0;
    for (const s of signs) { drawSign(s, counts[s.p.id] || 0, mine === s.p.id, total); s.beam.visible = mine === s.p.id; }
  };
  setVotes();
  K.updaters.push((t) => { for (const s of signs) if (s.beam.visible) s.beam.material.opacity = 0.14 + 0.06 * Math.sin(t * 3); });
  for (const p of PADS) K.reserved.push({ x: p.x, z: p.z, r: 2.6 });

  // ------------------------------------------------------------ welcome sign (south)
  {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 384;
    const g = canvas.getContext('2d');
    g.fillStyle = '#5a3a22'; g.fillRect(0, 0, 1024, 384);
    g.fillStyle = '#f2d33a'; g.textAlign = 'center'; g.font = 'bold 120px system-ui, sans-serif';
    g.fillText('HIDE & PAINT', 512, 150);
    g.fillStyle = '#fff'; g.font = '44px system-ui, sans-serif';
    g.fillText('Vote for a map · shop · dress up your monkey', 512, 245);
    g.fillText('Menu: Tab (desktop) / X button (VR)', 512, 315);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.65), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(0, 2.4, -7.2);
    holder.add(sign);
    for (const s of [-1, 1]) { part(new THREE.CylinderGeometry(0.1, 0.12, 3.4, 7), COLORS.bark, s * 2.3, 1.7, -7.25); colliders.push(circ(s * 2.3, -7.25, 0.13)); }
    part(new THREE.BoxGeometry(4.6, 1.8, 0.08), COLORS.bark, 0, 2.4, -7.3);
    K.reserved.push({ x: 0, z: -7.2, r: 3 });
  }

  // ------------------------------------------------------------ a play tree (climb it) + crates
  {
    const x = -9, z = 5;
    part(organic(new THREE.CylinderGeometry(0.45, 0.7, 6, 10, 4), 0.1, 1, 5), COLORS.bark, x, 3, z);
    flat(new THREE.CircleGeometry(1.9, 16), COLORS.wood, x, z, 3.01);
    part(new THREE.CylinderGeometry(1.9, 1.9, 0.15, 16), COLORS.wood, x, 2.93, z);
    for (let k = 0; k < 5; k++) { const a = k * 1.3, s = between(1.6, 2.2); part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.2, 1.3 / s, 10 + k), COLORS.jungleLeaf, x + Math.cos(a) * 1.4, between(5.5, 6.5), z + Math.sin(a) * 1.4, { sy: 0.6, sway: 0.008 }); }
    colliders.push(circ(x, z, 0.6, 3, true, 1.3));
    K.ladder(x + 0.62, z, Math.PI / 2, 3);
    K.reserved.push({ x, z, r: 3 });
    for (const [cx, cz, h] of [[9, 5, 1], [9.6, 6.1, 0.8]]) block(h, h, h, COLORS.crate, cx, cz, { top: h, climb: true, round: 0.03 });
    K.reserved.push({ x: 9.3, z: 5.5, r: 2 });
  }

  // ------------------------------------------------------------ palms, ferns, rocks around the edge
  for (let i = 0; i < 16; i++) {
    const s = K.findSpot(2, null, (x, z) => Math.hypot(x, z - 2) < 8);
    if (!s) continue;
    K.placed.push({ ...s, r: 0.8 });
    const h = between(3.5, 5.5), lean = between(-0.2, 0.2), ry = rand() * 6;
    for (let k = 0; k < 5; k++) {
      const y = (k + 0.5) * h / 5, off = Math.pow(y / h, 2) * lean * h;
      part(new THREE.CylinderGeometry(0.15 - k * 0.012, 0.18 - k * 0.012, h / 5 + 0.02, 7), COLORS.bark, s.x + Math.cos(ry) * off, y, s.z + Math.sin(ry) * off);
    }
    const tx = s.x + Math.cos(ry) * lean * h, tz = s.z + Math.sin(ry) * lean * h;
    for (let k = 0; k < 7; k++) part(new THREE.ConeGeometry(0.35, 2.2, 3).rotateX(Math.PI / 2).translate(0, 0, 1.1), COLORS.palm, tx, h, tz, { ry: (k / 7) * Math.PI * 2, rx: 0.45, order: 'YXZ', sway: 0.03, sy: 0.25 });
    for (let k = 0; k < 3; k++) part(new THREE.SphereGeometry(0.11, 6, 4).scale(0.7, 1.6, 0.7), COLORS.banana, tx + between(-0.2, 0.2), h - 0.3, tz + between(-0.2, 0.2), { rz: between(-0.5, 0.5) });
    colliders.push(circ(s.x, s.z, 0.22, h - 0.3, true, 0.5));
    K.shadow(s.x, s.z, 1.4);
  }
  for (let i = 0; i < 30; i++) {
    const s = K.findSpot(0.3, null, (x, z) => Math.hypot(x, z - 2) < 7);
    if (!s) continue;
    K.placed.push({ ...s, r: 0.5 });
    const n = 7;
    for (let k = 0; k < n; k++) part(new THREE.ConeGeometry(0.28, 1.2, 3).rotateX(Math.PI / 2).translate(0, 0, 0.55), K.pick([COLORS.fern, COLORS.palm]), s.x, 0.1, s.z, { ry: (k / n) * Math.PI * 2 + rand(), rx: -0.7, order: 'YXZ', sway: 0.02, sy: 0.3 });
  }
  K.fence(COLORS.bamboo);
  for (let i = 0; i < 50; i++) {
    const a = (i / 50) * Math.PI * 2, r = META.half / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + between(3, 12);
    const s = between(3, 5);
    part(organic(new THREE.IcosahedronGeometry(s, 1), s * 0.25, 1 / s, 600 + i), COLORS.jungleLeaf, Math.cos(a) * r, s + between(0, 3), Math.sin(a) * r, { sy: 1.2 });
  }

  return K.finish({ spawns: META.spawns, pads: PADS, setVotes });
}
