// Head-locked HUD panel (works in VR and on desktop) and the monster's blindfold.
import * as THREE from 'three';

export class Hud {
  constructor(camera) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 400;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.172), mat);
    this.mesh.position.set(0, -0.16, -0.7);
    this.mesh.renderOrder = 1001;
    camera.add(this.mesh);

    // Blindfold: a black sphere around the head, drawn over everything except the HUD.
    this.blind = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 1, depthTest: false, depthWrite: false, fog: false }),
    );
    this.blind.renderOrder = 1000;
    this.blind.visible = false;
    camera.add(this.blind);
    this.key = '';

    // Sprint stamina bar, just under the panel (only shown while not full)
    const barMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false });
    this.barBg = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.014), barMat(0x000000, 0.55));
    this.barBg.position.set(0, -0.262, -0.7);
    this.barBg.renderOrder = 1001;
    this.barFill = new THREE.Mesh(new THREE.PlaneGeometry(0.152, 0.008).translate(0.076, 0, 0), barMat(0x7dff8a, 0.95));
    this.barFill.position.set(-0.076, -0.262, -0.699);
    this.barFill.renderOrder = 1002;
    camera.add(this.barBg, this.barFill);
    this.setStamina(1, false, false);
  }

  // v: 0..1. tired: below the amount needed to start a sprint.
  setStamina(v, sprinting, tired) {
    const show = v < 0.999;
    this.barBg.visible = this.barFill.visible = show;
    if (!show) return;
    this.barFill.scale.x = Math.max(0.001, v);
    this.barFill.material.color.setHex(sprinting ? 0x9ad0ff : tired ? 0xff6a4a : 0x7dff8a);
  }

  setBlind(on) {
    this.setVeil(on ? 0x000000 : null, 1);
  }

  // Tint over the whole view: black blindfold, white flash-blind, icy blue when frozen. color null = off.
  setVeil(color, opacity) {
    this.blind.visible = color != null && opacity > 0.01;
    if (!this.blind.visible) return;
    this.blind.material.color.setHex(color);
    this.blind.material.opacity = opacity;
  }

  set(title, color, lines, flash) {
    const key = [title, color, ...lines, flash].join('|');
    if (key === this.key) return;
    this.key = key;
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 12, 10, 0.62)';
    ctx.beginPath();
    ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 36);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fit = (text, size, weight, y, fill) => {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      while (size > 20 && ctx.measureText(text).width > canvas.width - 60) {
        size -= 2;
        ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      }
      ctx.fillStyle = fill;
      ctx.fillText(text, canvas.width / 2, y);
    };
    fit(title, 58, 'bold', 52, color);
    lines.slice(0, 4).forEach((ln, i) => fit(ln, 42, '600', 116 + i * 52, i === 3 ? '#9ff5a8' : '#ffffff'));
    if (flash) fit(flash, 46, 'bold', 352, '#ffe14d');
    this.texture.needsUpdate = true;
  }
}
