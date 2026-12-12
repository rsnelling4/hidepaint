// Short-lived visual effects for the shop items: freeze-gun beams, ice blocks
// around frozen players, the blind grenade's flight and its flash.
import * as THREE from 'three';

const add = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });

export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.live = []; // {obj, t0, dur, update(k)}
    this.ice = new Map(); // player id -> mesh
    this.iceGeo = new THREE.CylinderGeometry(0.48, 0.42, 1.95, 7, 1);
    this.iceMat = new THREE.MeshBasicMaterial({ color: 0x9fe6ff, transparent: true, opacity: 0.38, depthWrite: false, fog: false });
  }

  _add(obj, dur, update) {
    this.scene.add(obj);
    this.live.push({ obj, t0: performance.now(), dur, update });
  }

  // Freeze-gun beam: a bright line from a to b that fades out.
  beam(a, b) {
    const geo = new THREE.BufferGeometry().setFromPoints([a.clone(), b.clone()]);
    const mat = new THREE.LineBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 1, fog: false });
    const line = new THREE.Line(geo, mat);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), add(0x9fe6ff, 0.8));
    spark.position.copy(b);
    const g = new THREE.Group();
    g.add(line, spark);
    this._add(g, 450, (k) => { mat.opacity = 1 - k; spark.material.opacity = 0.8 * (1 - k); spark.scale.setScalar(1 + k * 2); });
  }

  // Grenade: a small dark ball arcing from a to b over ms milliseconds.
  lob(a, b, ms) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0x2c3a2a, roughness: 0.5, emissive: 0x331100 }));
    const pa = a.clone(), pb = b.clone();
    this._add(ball, ms, (k) => {
      ball.position.lerpVectors(pa, pb, k);
      ball.position.y += Math.sin(k * Math.PI) * 2.2;
    });
  }

  // The grenade going off: a white flash sphere that blooms and fades.
  bang(pos) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), add(0xffffff, 1));
    s.position.copy(pos);
    const light = new THREE.Mesh(new THREE.RingGeometry(0.2, 6, 40).rotateX(-Math.PI / 2), add(0xfff4c0, 0.6));
    light.position.set(pos.x, 0.06, pos.z);
    const g = new THREE.Group();
    g.add(s, light);
    this._add(g, 700, (k) => {
      s.scale.setScalar(0.5 + k * 6);
      s.material.opacity = 1 - k;
      light.material.opacity = 0.6 * (1 - k);
    });
  }

  // A ripped-off body part: flies away from the monster, tumbling, bounces once,
  // lies on the ground for a few seconds and shrinks away. Puff of white stuffing.
  fling(obj, dir) {
    const p0 = obj.position.clone();
    const v = new THREE.Vector3(dir.x, 0, dir.z);
    if (v.lengthSq() < 1e-6) v.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    v.normalize().multiplyScalar(2.2 + Math.random()).setY(3.2 + Math.random());
    const w = new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6);
    const q0 = new THREE.Euler().copy(obj.rotation);
    const dur = 5000, floor = 0.08;
    let landT = null;
    const pLand = new THREE.Vector3();
    this._add(obj, dur, (k) => {
      const t = (k * dur) / 1000;
      if (landT == null) {
        obj.position.set(p0.x + v.x * t, p0.y + v.y * t - 7 * t * t, p0.z + v.z * t);
        obj.rotation.set(q0.x + w.x * t, q0.y + w.y * t, q0.z + w.z * t);
        if (t > 0.1 && obj.position.y <= floor) { landT = t; obj.position.y = floor; pLand.copy(obj.position); }
      } else {
        const tb = t - landT, hop = Math.max(0, 1.2 * tb - 7 * tb * tb); // one little bounce
        obj.position.set(pLand.x + v.x * 0.15 * Math.min(tb, 0.35), floor + hop, pLand.z + v.z * 0.15 * Math.min(tb, 0.35));
      }
    });
    this.live[this.live.length - 1].kept = true; // stays lying there until the round ends (see onKeep)
    // stuffing puff
    const puff = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff8ee, transparent: true, opacity: 0.95, depthWrite: false });
    const geo = new THREE.IcosahedronGeometry(0.05, 0);
    const bits = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(geo, mat);
      puff.add(m);
      bits.push([m, new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(1 + Math.random() * 1.5)]);
    }
    puff.position.copy(p0);
    this._add(puff, 900, (k) => {
      const t = k * 0.9;
      for (const [m, d] of bits) { m.position.set(d.x * t, d.y * t - 2 * t * t, d.z * t); m.scale.setScalar(1 + k * 1.5); }
      mat.opacity = 0.95 * (1 - k);
    });
  }

  // Ice block around a frozen player (feet at y, centre x/z). Call every frame; frozen=false removes it.
  setIce(id, frozen, x, y, z) {
    let m = this.ice.get(id);
    if (!frozen) {
      if (m) { this.scene.remove(m); this.ice.delete(id); }
      return;
    }
    if (!m) {
      m = new THREE.Mesh(this.iceGeo, this.iceMat);
      this.scene.add(m);
      this.ice.set(id, m);
    }
    m.position.set(x, y + 0.97, z);
  }

  update(now) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i];
      const k = (now - e.t0) / e.dur;
      if (k >= 1 && e.kept && this.onKeep) { e.update(1); this.onKeep(e.obj); this.live.splice(i, 1); } // handed over, still in the scene
      else if (k >= 1) {
        this.scene.remove(e.obj);
        if (!e.obj.userData.keep) e.obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        this.live.splice(i, 1);
      } else e.update(Math.max(0, k));
    }
  }
}
