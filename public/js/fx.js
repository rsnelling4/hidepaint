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
      if (k >= 1) {
        this.scene.remove(e.obj);
        e.obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        this.live.splice(i, 1);
      } else e.update(Math.max(0, k));
    }
  }
}
