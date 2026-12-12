// The paint booth: a life-size mannequin of your avatar appears in front of you
// with a palette panel. Point at the mannequin and hold trigger to paint; point
// at anything in the world and press trigger to pick up its exact colour.
import * as THREE from 'three';
import { makeFigure, PAINT_SIZE, PAINTABLE } from './avatar.js';
import { COLORS, sampleColor } from './world.js';

const PALETTE = ['grass', 'bushA', 'bushB', 'bark', 'dirt', 'crate', 'barn', 'hay',
  'rock', 'shed', 'water', 'white', 'black', 'purple', 'orange', 'pink'].map((k) => COLORS[k]);
const BRUSHES = [{ r: 3, name: 'S' }, { r: 7, name: 'M' }, { r: 14, name: 'L' }];
const S = PAINT_SIZE;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function jitter(hex, amount) {
  const [r, g, b] = hexToRgb(hex);
  const d = (Math.random() * 2 - 1) * amount;
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + d + (Math.random() * 2 - 1) * amount * 0.3)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

function makeLabel(w, h, pxW = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = Math.round((pxW * h) / w);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  mesh.userData.draw = (text, bg = '#2b302d', fg = '#ffffff') => {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = text.split('\n');
    const size = Math.min(canvas.height / (lines.length + 0.4), 56);
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    lines.forEach((ln, i) => ctx.fillText(ln, canvas.width / 2, canvas.height / 2 + (i - (lines.length - 1) / 2) * size * 1.1));
    tex.needsUpdate = true;
  };
  return mesh;
}

export class PaintMode {
  constructor(scene, avatar, sfx, onChange) {
    this.avatar = avatar;
    this.sfx = sfx;
    this.onChange = onChange;
    this.active = false;
    this.color = '#4f8a3a';
    this.brushIdx = 1;
    this.speckle = false;
    this.last = null;
    this.hovered = null;

    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.06, 24), new THREE.MeshLambertMaterial({ color: 0x333333 }));
    ped.position.y = 0.03;
    this.group.add(ped);

    // The mannequin (a monkey like you) shares the avatar's material, so painting it paints you.
    this.doll = new THREE.Group();
    this.group.add(this.doll);
    this.figure = makeFigure(avatar.material);
    this.figure.position.y = 0.06;
    this.doll.add(this.figure);
    this.targets = this.figure.userData.paintMeshes;

    // Palette panel, to the player's left of the mannequin, facing the player.
    this.panel = new THREE.Group();
    this.panel.position.set(0.8, 0, 0);
    this.panel.rotation.y = Math.PI;
    this.group.add(this.panel);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 1.5), new THREE.MeshBasicMaterial({ color: 0x151816 }));
    back.position.set(0, 1.27, -0.01);
    this.panel.add(back);

    this.buttons = [];
    const addButton = (meshObj, x, y, action) => {
      meshObj.position.set(x, y, 0);
      meshObj.userData.action = action;
      this.panel.add(meshObj);
      this.buttons.push(meshObj);
      return meshObj;
    };

    const title = makeLabel(0.6, 0.09);
    title.position.set(0, 1.95, 0);
    title.userData.draw('PAINT YOUR CAMO', '#151816', '#7dff8a');
    this.panel.add(title);

    this.current = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.09), new THREE.MeshBasicMaterial({ color: this.color }));
    this.current.position.set(0, 1.84, 0);
    this.panel.add(this.current);

    PALETTE.forEach((c, i) => {
      const col = i % 4, row = Math.floor(i / 4);
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12), new THREE.MeshBasicMaterial({ color: c }));
      addButton(sw, -0.2025 + col * 0.135, 1.68 - row * 0.135, { color: '#' + new THREE.Color(c).getHexString() });
    });

    this.btnFill = addButton(makeLabel(0.6, 0.09), 0, 1.08, { fill: true });
    this.btnBrush = addButton(makeLabel(0.6, 0.09), 0, 0.97, { brush: true });
    this.btnSpeckle = addButton(makeLabel(0.6, 0.09), 0, 0.86, { speckle: true });
    this.btnDone = addButton(makeLabel(0.6, 0.09), 0, 0.75, { done: true });
    const hint = makeLabel(0.6, 0.16);
    hint.position.set(0, 0.6, 0);
    hint.userData.draw('Point at ANYTHING in the world\n+ trigger = copy its colour', '#151816', '#cfd8d2');
    this.panel.add(hint);
    this.refreshLabels();

    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), new THREE.MeshBasicMaterial({ color: this.color }));
    this.dot.visible = false;
    scene.add(this.dot);
  }

  refreshLabels() {
    this.btnFill.userData.draw('FILL ALL  (A / X)');
    this.btnBrush.userData.draw(`BRUSH: ${BRUSHES[this.brushIdx].name}  (grip)`);
    this.btnSpeckle.userData.draw(`SPECKLE: ${this.speckle ? 'ON' : 'OFF'}`, this.speckle ? '#2f5a35' : '#2b302d');
    this.btnDone.userData.draw('DONE  (Y / B)', '#5a2b2b');
  }

  setLook(look) { this.figure.userData.setLook(look); }

  open(head, yaw) {
    this.openedAt = performance.now();
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    this.group.position.set(head.x + fx * 1.3, 0, head.z + fz * 1.3);
    this.group.rotation.y = yaw + Math.PI;
    this.doll.rotation.y = 0;
    this.group.visible = true;
    this.active = true;
    this.last = null;
  }

  close() {
    this.active = false;
    this.group.visible = false;
    this.dot.visible = false;
    this.last = null;
  }

  rotate(amount) {
    this.doll.rotation.y += amount;
  }

  setColor(hex) {
    this.color = hex;
    this.current.material.color.set(hex);
    this.dot.material.color.set(hex);
    this.sfx.pick();
  }

  cycleBrush() {
    this.brushIdx = (this.brushIdx + 1) % BRUSHES.length;
    this.refreshLabels();
    this.sfx.pick();
  }

  fill() {
    const ctx = this.avatar.ctx;
    for (const [rx, ry, rw, rh] of PAINTABLE) {
      ctx.fillStyle = this.color;
      ctx.fillRect(rx, ry, rw, rh);
      if (this.speckle) {
        for (let i = 0; i < (rw * rh) / 18; i++) {
          ctx.fillStyle = jitter(this.color, 26);
          ctx.fillRect(rx + Math.random() * (rw - 2), ry + Math.random() * (rh - 2), 2, 2);
        }
      }
    }
    this.changed();
  }

  // Fill every furry part with one colour (the lobby's fur colour buttons).
  fillColor(hex) {
    const sp = this.speckle, c = this.color;
    this.speckle = false; this.color = hex;
    this.fill();
    this.speckle = sp; this.color = c;
  }

  changed() {
    this.avatar.texture.needsUpdate = true;
    this.onChange();
  }

  dab(uv) {
    const ctx = this.avatar.ctx;
    const r = BRUSHES[this.brushIdx].r;
    const x = uv.x * S, y = (1 - uv.y) * S;
    // Each body part has its own corner of the texture: paint only inside it,
    // and wrap around its left/right edges (the seam at the back).
    const rect = PAINTABLE.find(([rx, ry, rw, rh]) => x >= rx && x < rx + rw && y >= ry && y < ry + rh);
    if (!rect) { this.last = null; return; } // the face colour is set in the lobby
    const [rx, ry, rw, rh] = rect;
    ctx.save();
    ctx.beginPath(); ctx.rect(rx, ry, rw, rh); ctx.clip();
    const xs = [x];
    if (x - rx < r) xs.push(x + rw);
    if (rx + rw - x < r) xs.push(x - rw);
    const sameRect = this.last && this.last.rect === rect && Math.abs(this.last.x - x) < rw / 2;
    for (const px of xs) {
      if (this.speckle) {
        for (let i = 0; i < r * 2; i++) {
          const a = Math.random() * Math.PI * 2, d = Math.random() * r;
          ctx.fillStyle = jitter(this.color, 26);
          ctx.fillRect(px + Math.cos(a) * d - 1, y + Math.sin(a) * d - 1, 2, 2);
        }
      } else if (sameRect) {
        ctx.strokeStyle = this.color;
        ctx.lineWidth = r * 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.last.x + (px - x), this.last.y);
        ctx.lineTo(px, y);
        ctx.stroke();
      } else {
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(px, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    this.last = { x, y, rect };
    this.changed();
  }

  press(action) {
    if (action.color) this.setColor(action.color);
    else if (action.fill) this.fill();
    else if (action.brush) this.cycleBrush();
    else if (action.speckle) { this.speckle = !this.speckle; this.refreshLabels(); this.sfx.pick(); }
    else if (action.done) { this.close(); this.sfx.pick(); }
  }

  // Called each frame while active. Returns the laser length.
  interact(raycaster, held, pressed, sampleables) {
    if (this.hovered) { this.hovered.scale.setScalar(1); this.hovered = null; }
    const hits = raycaster.intersectObjects([...this.targets, ...this.buttons], false);
    let dist = 4;
    let point = null;
    if (hits.length) {
      const h = hits[0];
      dist = h.distance;
      point = h.point;
      if (this.targets.includes(h.object)) {
        if (held && h.uv) this.dab(h.uv);
        else this.last = null;
      } else {
        this.last = null;
        this.hovered = h.object;
        h.object.scale.setScalar(1.08);
        if (pressed) this.press(h.object.userData.action);
      }
    } else {
      this.last = null;
      const wh = raycaster.intersectObjects(sampleables, false);
      if (wh.length) {
        dist = wh[0].distance;
        point = wh[0].point;
        if (pressed) this.setColor(sampleColor(wh[0]));
      }
    }
    if (!this.active) { this.dot.visible = false; return dist; } // closed via DONE
    this.dot.visible = !!point;
    if (point) this.dot.position.copy(point);
    return dist;
  }
}
