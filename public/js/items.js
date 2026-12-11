// Pick-up props. Wearable disguises (crate stack, hay bales, barrel, bush) are
// exact copies of real props on the map. Hand items: a leafy branch to hold in
// front of your face, and a decoy dummy that wears your paint when you set it down.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PROP_PARTS, COLORS, buildGroup, mat, blobMaterial, organic } from './props.js';
import { makeFigure, DEFAULT_LOOK } from './avatar.js';
import { withLighting } from './lighting.js';

export const ITEM_INFO = {
  crate: { name: 'Crate disguise', wear: true, radius: 0.6, snap: true },
  hay: { name: 'Hay bale disguise', wear: true, radius: 0.75, snap: true },
  barrel: { name: 'Barrel disguise', wear: true, radius: 0.45 },
  bush: { name: 'Bush disguise', wear: true, radius: 1.1 },
  branch: { name: 'Leafy branch', wear: false, radius: 0.35 },
  decoy: { name: 'Decoy dummy', wear: false, radius: 0.35 },
};

const ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const dollMat = withLighting(new THREE.MeshLambertMaterial({ color: 0xa07a52 }));
const snapYaw = (y) => Math.round(y / (Math.PI / 2)) * (Math.PI / 2);

// all four leaf clumps in one geometry (one draw call)
const leavesGeo = mergeGeometries([[0, 0.95, 0, 0.32], [0.18, 0.75, 0.05, 0.25], [-0.17, 0.8, -0.04, 0.26], [0.02, 0.6, 0.12, 0.2]]
  .map(([x, y, z, r], k) => organic(new THREE.IcosahedronGeometry(1, 2), 0.2, 1.8, 30 + k).scale(r, r, r).translate(x, y, z)));
const stickGeo = new THREE.CylinderGeometry(0.025, 0.035, 1.0, 6).translate(0, 0.4, 0);
function makeBranch() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(stickGeo, mat(COLORS.bark, { local: true })));
  g.add(new THREE.Mesh(leavesGeo, mat(COLORS.leaf, { local: true })));
  return g;
}

function makeDecoy() {
  return makeFigure(dollMat);
}

export class Items {
  constructor(scene) {
    this.scene = scene;
    this.map = new Map();
  }

  create(id, type) {
    const info = ITEM_INFO[type];
    let model;
    if (info.wear) model = buildGroup(PROP_PARTS[type]);
    else if (type === 'branch') model = makeBranch();
    else model = makeDecoy();
    const group = new THREE.Group();
    group.add(model);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x7dff8a, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.scale.setScalar(info.radius + 0.25);
    ring.position.y = 0.05;
    ring.visible = false;
    group.add(ring);
    const shadow = new THREE.Mesh(shadowGeo, blobMaterial());
    shadow.scale.setScalar((info.radius + 0.2) * 2);
    shadow.position.y = 0.036;
    group.add(shadow);
    this.scene.add(group);
    return { id, type, info, group, model, ring, shadow, x: 0, z: 0, yaw: 0, holder: 0, hand: 'r', placedBy: 0 };
  }

  // tuples from the server: [id, type, x, z, yaw, holder, hand, placedBy]
  sync(list) {
    const seen = new Set();
    for (const [id, type, x, z, yaw, holder, hand, placedBy] of list) {
      let it = this.map.get(id);
      if (!it) { it = this.create(id, type); this.map.set(id, it); }
      Object.assign(it, { x, z, yaw, holder, hand, placedBy });
      seen.add(id);
    }
    for (const [id, it] of this.map) {
      if (!seen.has(id)) { this.scene.remove(it.group); this.map.delete(id); }
    }
  }

  heldBy(playerId) {
    if (!playerId) return null;
    for (const it of this.map.values()) if (it.holder === playerId) return it;
    return null;
  }

  // Closest free item within reach. points: positions to measure from (hands / head).
  findGrabbable(points, desktop) {
    let best = null, bestD = Infinity;
    for (const it of this.map.values()) {
      if (it.holder) continue;
      for (const p of points) {
        const d = Math.hypot(p.x - it.x, p.z - it.z);
        let reach;
        if (desktop) reach = it.info.radius + 1.4;
        else if (it.info.wear) reach = it.info.radius + 0.45;
        else reach = p.y < 1.4 ? 0.7 : 0.45;
        if (d < reach && d < bestD) { best = it; bestD = d; }
      }
    }
    return best;
  }

  /*
   ctx: {
     myId, now, canGrab, head, lPos, rPos, myGrip(hand) -> Object3D|null, cameraQuat,
     getPose(id) -> {head, yaw, l, r, feet} | null, hidden(id) -> bool, getMaterial(id) -> Material|null, hover (item|null)
   }
  */
  update(ctx) {
    const pulse = 0.35 + 0.25 * Math.sin(ctx.now * 0.006);
    for (const it of this.map.values()) {
      const g = it.group;
      const model = it.model;
      g.visible = true;
      // your own worn disguise is hidden from you (its frame/braces would block your view)
      model.visible = !(it.info.wear && it.holder && it.holder === ctx.myId);
      it.shadow.visible = !it.holder;
      model.rotation.set(0, 0, 0);
      model.position.set(0, 0, 0);
      model.scale.setScalar(1);

      if (it.holder) {
        const pose = it.holder === ctx.myId ? ctx.myPose : ctx.getPose(it.holder);
        if (!pose || (ctx.hidden && ctx.hidden(it.holder))) { g.visible = false; continue; } // stealthed holders hide their props too
        if (it.info.wear) {
          g.position.set(pose.head.x, pose.feet || 0, pose.head.z);
          g.rotation.set(0, it.info.snap ? snapYaw(pose.yaw) : pose.yaw, 0);
        } else {
          const hp = it.hand === 'l' ? pose.l : pose.r;
          g.position.copy(hp);
          g.rotation.set(0, pose.yaw, 0);
          if (it.type === 'decoy') model.scale.setScalar(0.3);
          // your own held item follows your real controller orientation
          if (it.holder === ctx.myId) {
            const grip = ctx.myGrip(it.hand);
            if (grip) {
              grip.getWorldQuaternion(g.quaternion);
              if (it.type === 'branch') model.rotation.x = -0.6;
            } else if (ctx.cameraQuat) {
              // desktop: keep the held item small and low so it doesn't block the view
              g.quaternion.copy(ctx.cameraQuat);
              if (it.type === 'branch') model.position.set(0, -0.35, 0);
              if (it.type === 'decoy') { model.scale.setScalar(0.15); model.position.set(0, -0.1, 0); }
            }
          }
        }
      } else {
        g.position.set(it.x, 0, it.z);
        g.rotation.set(0, it.yaw, 0);
        if (it.type === 'branch') { model.rotation.x = -Math.PI / 2; model.position.y = 0.12; }
        if (it.type === 'decoy' && !it.placedBy) { model.rotation.x = Math.PI / 2; model.position.y = 0.14; model.scale.setScalar(0.45); }
      }

      if (it.type === 'decoy') {
        const m = it.placedBy ? ctx.getMaterial(it.placedBy) : null;
        for (const pm of model.userData.paintMeshes) pm.material = m || dollMat;
        // a placed decoy also wears its owner's hat + accessory
        const look = (it.placedBy && ctx.getLook && ctx.getLook(it.placedBy)) || DEFAULT_LOOK;
        const key = look.hat + ',' + look.extra;
        if (it.lookKey !== key) { it.lookKey = key; model.userData.setLook({ ...look, skin: 0 }); }
      }

      it.ring.visible = ctx.canGrab && !it.holder && Math.hypot(ctx.head.x - it.x, ctx.head.z - it.z) < 5;
      if (it.ring.visible) it.ring.material.opacity = it === ctx.hover ? 0.9 : pulse;
    }
  }
}
