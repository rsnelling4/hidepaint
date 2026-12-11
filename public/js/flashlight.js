// Flashlights for everyone. Your own torch lights the world through the
// lighting shader (slot 0); the nearest other player's lit torch uses slot 1.
// Other players' torches also show a soft visible beam, so switching yours on
// in the dark helps you see but gives you away.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { setFlash } from './lighting.js';

const FWD = new THREE.Vector3(0, 0, -1);

function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// torch model, pointing along -z
const torchGeo = mergeGeometries([
  colored(new THREE.CylinderGeometry(0.022, 0.022, 0.15, 10).rotateX(Math.PI / 2).translate(0, 0, 0.02), 0x2b2b2e),
  colored(new THREE.CylinderGeometry(0.036, 0.026, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0, -0.075), 0x3a3a3e),
  colored(new THREE.CircleGeometry(0.031, 12).translate(0, 0, -0.101), 0xfff2c0),
  colored(new THREE.BoxGeometry(0.012, 0.01, 0.03).translate(0, 0.024, 0.01), 0xd94a3a),
]);
const torchMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 });

// visible beam: an open cone, bright at the lens and fading out
const BEAM_LEN = 7;
const beamGeo = (() => {
  const g = new THREE.ConeGeometry(1.9, BEAM_LEN, 20, 1, true).translate(0, -BEAM_LEN / 2, 0).rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, -p.getZ(i) / BEAM_LEN); // 0 at lens, 1 at the far end
    const v = Math.pow(1 - t, 2.2) * 0.16;
    col[i * 3] = v; col[i * 3 + 1] = v * 0.94; col[i * 3 + 2] = v * 0.8;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
})();
const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });

function makeTorch(scene) {
  const torch = new THREE.Mesh(torchGeo, torchMat);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.renderOrder = 5;
  torch.visible = beam.visible = false;
  scene.add(torch, beam);
  return { torch, beam };
}

export class Flashlights {
  constructor(scene) {
    this.scene = scene;
    this.own = makeTorch(scene);
    this.remote = new Map();
    this.q = new THREE.Quaternion();
    this.lensPos = new THREE.Vector3();
  }

  forget(id) {
    const r = this.remote.get(id);
    if (!r) return;
    this.scene.remove(r.torch, r.beam);
    this.remote.delete(id);
  }

  place(t, on, pos, dir, showBeam) {
    t.torch.visible = on;
    t.beam.visible = on && showBeam;
    if (!on) return;
    this.q.setFromUnitVectors(FWD, dir);
    t.torch.position.copy(pos);
    t.torch.quaternion.copy(this.q);
    t.beam.position.copy(pos).addScaledVector(dir, 0.1);
    t.beam.quaternion.copy(this.q);
  }

  /*
   own: {on, pos, dir} - your torch (pos = hand, dir = where it points)
   others: [{id, on, pos, dir}] - other visible players
   head: your head (to pick the nearest other light)
  */
  // dusk 0..1: beams are faint in daylight, obvious at dusk
  update(own, others, head, dusk = 0) {
    beamMat.opacity = 0.35 + 0.65 * dusk;
    this.place(this.own, own.on, own.pos, own.dir, false);
    if (own.on) setFlash(0, true, this.lensPos.copy(own.pos).addScaledVector(own.dir, 0.1), own.dir);
    else setFlash(0, false);

    const seen = new Set();
    let nearest = null, nd = 30;
    for (const o of others) {
      seen.add(o.id);
      let t = this.remote.get(o.id);
      if (!t) { t = makeTorch(this.scene); this.remote.set(o.id, t); }
      this.place(t, o.on, o.pos, o.dir, true);
      if (o.on) {
        const d = o.pos.distanceTo(head);
        if (d < nd) { nd = d; nearest = o; }
      }
    }
    for (const id of [...this.remote.keys()]) if (!seen.has(id)) this.forget(id);
    if (nearest) setFlash(1, true, nearest.pos, nearest.dir);
    else setFlash(1, false);
  }
}
