// The sandbox button stand: three big buttons in the world.
//   red    BE A MONSTER
//   green  BE A MONKEY
//   yellow + NPC MONKEY (a bot monkey that runs away from monsters)
// VR: push a button with your hand. Desktop / phone: aim at it and click / tap.
import * as THREE from 'three';
import { withLighting } from './lighting.js';

const BUTTONS = [
  { id: 'monster', label: 'BE A\nMONSTER', color: 0xd8302a, css: '#ff6a5a' },
  { id: 'hider', label: 'BE A\nMONKEY', color: 0x3cbf4a, css: '#7dff8a' },
  { id: 'bot', label: '+ NPC\nMONKEY', color: 0xe8b81a, css: '#ffd34d' },
];
const SPACING = 0.55, R = 0.17;
const _p = new THREE.Vector3();

export class SandboxStand {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    const stone = withLighting(new THREE.MeshLambertMaterial({ color: 0x6d6a60 }));
    const dark = withLighting(new THREE.MeshLambertMaterial({ color: 0x3a3832 }));
    // a waist-high desk with a sloped top
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.9, 0.6), stone);
    base.position.y = 0.45;
    this.root.add(base);
    this.top = new THREE.Group();
    this.top.position.set(0, 0.92, 0);
    this.top.rotation.x = 0.45; // tipped towards you (you stand on its +z side)
    this.root.add(this.top);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.06, 0.66), dark);
    this.top.add(slab);
    this.buttons = BUTTONS.map((b, i) => {
      const x = (i - 1) * SPACING;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.03, 0.05, 24), dark);
      ring.position.set(x, 0.04, 0);
      this.top.add(ring);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.04, 0.09, 24),
        withLighting(new THREE.MeshLambertMaterial({ color: b.color, emissive: b.color, emissiveIntensity: 0.25 })));
      cap.position.set(x, 0.09, 0);
      cap.userData.id = b.id;
      this.top.add(cap);
      return { ...b, cap, upY: 0.09, pressedAt: -1e9 };
    });
    // the sign above
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 400;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1c1a16'; ctx.beginPath(); ctx.roundRect(0, 0, 1024, 400, 40); ctx.fill();
    ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 10; ctx.stroke();
    ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 74px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SANDBOX', 512, 92);
    BUTTONS.forEach((b, i) => {
      ctx.fillStyle = b.css; ctx.font = 'bold 56px system-ui, sans-serif';
      b.label.split('\n').forEach((line, k) => ctx.fillText(line, 512 + (i - 1) * 300, 205 + k * 70));
    });
    ctx.fillStyle = '#aab'; ctx.font = '34px system-ui, sans-serif';
    ctx.fillText('push a button  (VR: hand, PC: click, phone: tap)', 512, 375);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.74), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    sign.position.set(0, 1.75, -0.12);
    this.root.add(sign);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.12), dark);
    post.position.set(0, 1.2, -0.2);
    this.root.add(post);
  }

  // Put it at (x, z). yaw 0: you stand on its +z side to use it.
  place(x, z, yaw, y = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.root.updateMatrixWorld(true);
  }

  set visible(v) { this.root.visible = v; }
  get visible() { return this.root.visible; }

  // A hand at world position p pushing a button: its id (or null).
  touch(p) {
    if (!this.root.visible) return null;
    for (const b of this.buttons) {
      b.cap.getWorldPosition(_p);
      if (p.distanceTo(_p) < R + 0.05) return b.id;
    }
    return null;
  }

  // A ray (desktop crosshair / phone tap) pointing at a button within reach: its id.
  pick(raycaster, reach = 4) {
    if (!this.root.visible) return null;
    const hit = raycaster.intersectObjects(this.buttons.map((b) => b.cap), false)[0];
    return hit && hit.distance < reach ? hit.object.userData.id : null;
  }

  // Press animation (returns false if it was pressed a moment ago).
  press(id, now) {
    const b = this.buttons.find((x) => x.id === id);
    if (!b || now - b.pressedAt < 700) return false;
    b.pressedAt = now;
    return true;
  }

  update(now) {
    if (!this.root.visible) return;
    for (const b of this.buttons) {
      const k = Math.max(0, 1 - (now - b.pressedAt) / 250);
      b.cap.position.y = b.upY - 0.05 * k;
    }
  }
}
