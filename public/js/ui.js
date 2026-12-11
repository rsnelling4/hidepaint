// In-world UI: the monster's radar (sonar sweep with red blips), the inventory
// panel (on your left wrist in VR, bottom-left on desktop) and the scoreboard
// shown after every round.
import * as THREE from 'three';

function canvasPlane(w, h, pw, ph, order) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  mesh.renderOrder = order;
  return { canvas, ctx: canvas.getContext('2d'), tex, mesh };
}

// ------------------------------------------------------------------ radar
// One use per round. The sweep shows a red smear in the rough DIRECTION of each
// hider (and each decoy someone set down): fuzzed by the server, no distance.
export class Radar {
  constructor(camera, scene, sfx) {
    this.sfx = sfx;
    Object.assign(this, canvasPlane(320, 320, 0.2, 0.2, 1004));
    this.mesh.position.set(0.21, -0.02, -0.66);
    this.mesh.visible = false;
    camera.add(this.mesh);
    this.spots = [];
    this.until = 0;
    // expanding sonar ring on the ground (only you see it)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3a30, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.ring.visible = false;
    scene.add(this.ring);
  }

  get active() { return performance.now() < this.until; }

  start(spots, durS, origin) {
    this.spots = spots.map(([x, z]) => ({ x, z, prev: 10 }));
    this.t0 = performance.now();
    this.until = this.t0 + durS * 1000;
    this.ring.position.set(origin.x, 0.08, origin.z);
    this.mesh.visible = this.ring.visible = true;
    this.sfx.ping();
  }

  update(now, head, fwd) {
    if (now > this.until) { this.mesh.visible = this.ring.visible = false; return; }
    const t = (now - this.t0) / 1000;
    // sonar ring
    const rp = Math.min(1, t / 2.2);
    this.ring.scale.setScalar(1 + rp * 40);
    this.ring.material.opacity = 0.7 * (1 - rp);

    const { ctx, canvas } = this, S = canvas.width, c = S / 2, R = S / 2 - 14;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = 'rgba(4, 20, 10, 0.88)';
    ctx.beginPath(); ctx.arc(c, c, R + 10, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(90, 255, 140, 0.35)';
    ctx.lineWidth = 2;
    for (const k of [0.33, 0.66, 1]) { ctx.beginPath(); ctx.arc(c, c, R * k, 0, 7); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(c - R, c); ctx.lineTo(c + R, c); ctx.moveTo(c, c - R); ctx.lineTo(c, c + R); ctx.stroke();
    // you, facing up
    ctx.fillStyle = '#7dff8a';
    ctx.beginPath(); ctx.moveTo(c, c - 10); ctx.lineTo(c - 7, c + 7); ctx.lineTo(c + 7, c + 7); ctx.fill();
    // sweep (clockwise from "ahead")
    const sweep = (t * Math.PI * 2 * 0.75) % (Math.PI * 2);
    const sx = c + Math.sin(sweep) * R, sy = c - Math.cos(sweep) * R;
    const grd = ctx.createLinearGradient(c, c, sx, sy);
    grd.addColorStop(0, 'rgba(120,255,160,0.1)'); grd.addColorStop(1, 'rgba(120,255,160,0.9)');
    ctx.strokeStyle = grd; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.fillStyle = 'rgba(120,255,160,0.12)';
    ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, R, sweep - Math.PI / 2 - 0.6, sweep - Math.PI / 2); ctx.closePath(); ctx.fill();

    // blips: direction relative to where you're facing
    const fl = Math.hypot(fwd.x, fwd.z) || 1, fx = fwd.x / fl, fz = fwd.z / fl;
    for (const s of this.spots) {
      const dx = s.x - head.x, dz = s.z - head.z;
      const ahead = dx * fx + dz * fz, right = dx * -fz + dz * fx;
      const ang = Math.atan2(right, ahead); // 0 = straight ahead, clockwise
      const diff = (((sweep - ang) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (diff < s.prev - Math.PI) this.sfx.blip(); // the sweep just passed it
      s.prev = diff;
      const a = Math.max(0.5, Math.exp(-diff * 0.7)); // flare as the sweep passes, then stay visible
      // a smeared arc, not a pin-point: it's only a general direction
      const ca = ang - Math.PI / 2;
      ctx.strokeStyle = `rgba(255, 50, 40, ${a * 0.45})`;
      ctx.lineCap = 'round';
      ctx.lineWidth = 26;
      ctx.beginPath(); ctx.arc(c, c, R * 0.74, ca - 0.32, ca + 0.32); ctx.stroke();
      ctx.strokeStyle = `rgba(255, 70, 50, ${a})`;
      ctx.shadowColor = '#ff3020'; ctx.shadowBlur = 18 * a;
      ctx.lineWidth = 12 + 4 * a;
      ctx.beginPath(); ctx.arc(c, c, R * 0.74, ca - 0.12, ca + 0.12); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = '#9ff5a8';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RADAR', c, S - 6);
    this.tex.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ inventory
export class Inventory {
  constructor(camera) {
    this.camera = camera;
    Object.assign(this, canvasPlane(512, 220, 0.24, 0.103, 1003));
    this.key = '';
    this.attach(null);
  }

  // grip: the left controller grip in VR (wrist panel), or null on desktop
  attach(grip) {
    const parent = grip || this.camera;
    if (this.mesh.parent !== parent) {
      parent.add(this.mesh);
      if (grip) {
        this.mesh.scale.setScalar(0.55);
        this.mesh.position.set(0, 0.035, 0.11);
        this.mesh.rotation.set(-1.05, 0, 0);
      } else {
        this.mesh.scale.setScalar(1);
        this.mesh.position.set(-0.43, -0.37, -0.7);
        this.mesh.rotation.set(0, 0, 0);
      }
    }
  }

  // rows: [{icon, name, state, stateColor, hint}]
  set(rows, visible) {
    this.mesh.visible = visible;
    if (!visible) return;
    const key = JSON.stringify(rows);
    if (key === this.key) return;
    this.key = key;
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 12, 10, 0.7)';
    ctx.beginPath(); ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 26); ctx.fill();
    ctx.fillStyle = '#9ab09e';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('INVENTORY', 24, 38);
    rows.slice(0, 3).forEach((r, i) => {
      const y = 86 + i * 54;
      drawIcon(ctx, r.icon, 46, y - 8);
      ctx.fillStyle = '#fff';
      ctx.font = '600 30px system-ui, sans-serif';
      ctx.fillText(r.name, 84, y);
      ctx.fillStyle = r.stateColor || '#9ff5a8';
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillText(r.state, 270, y);
      ctx.fillStyle = '#9ab09e';
      ctx.font = '24px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(r.hint, canvas.width - 22, y);
      ctx.textAlign = 'left';
    });
    this.tex.needsUpdate = true;
  }
}

function drawIcon(ctx, icon, x, y) {
  ctx.save();
  ctx.translate(x, y);
  if (icon === 'flash') {
    ctx.fillStyle = '#ddd'; ctx.fillRect(-16, -6, 22, 12);
    ctx.fillStyle = '#ffe9a0'; ctx.beginPath(); ctx.moveTo(6, -10); ctx.lineTo(18, -14); ctx.lineTo(18, 14); ctx.lineTo(6, 10); ctx.fill();
  } else if (icon === 'radar') {
    ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(11, -11); ctx.stroke();
    ctx.fillStyle = '#ff4030'; ctx.beginPath(); ctx.arc(-6, 6, 3.5, 0, 7); ctx.fill();
  } else {
    ctx.fillStyle = '#b08a5a'; ctx.fillRect(-14, -14, 28, 28);
    ctx.strokeStyle = '#6e4826'; ctx.lineWidth = 3; ctx.strokeRect(-14, -14, 28, 28);
    ctx.beginPath(); ctx.moveTo(-14, -14); ctx.lineTo(14, 14); ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ scoreboard
export class Scoreboard {
  constructor(camera) {
    Object.assign(this, canvasPlane(1024, 768, 0.84, 0.63, 1005));
    this.mesh.position.set(0, 0.05, -1.0);
    this.mesh.visible = false;
    camera.add(this.mesh);
  }

  hide() { this.mesh.visible = false; }

  // m: {rows: [[id, name, score, roundPts, role]], winner, msg, target, match: [id, name] | null}
  show(m, myId) {
    const { ctx, canvas } = this, W = canvas.width;
    ctx.clearRect(0, 0, W, canvas.height);
    ctx.fillStyle = 'rgba(8, 12, 10, 0.86)';
    ctx.beginPath(); ctx.roundRect(6, 6, W - 12, canvas.height - 12, 40); ctx.fill();
    ctx.textAlign = 'center';
    if (m.match) {
      ctx.fillStyle = '#ffe14d';
      ctx.font = 'bold 62px system-ui, sans-serif';
      ctx.fillText(`${m.match[1]} WINS THE MATCH!`, W / 2, 84);
      ctx.fillStyle = '#ccd';
      ctx.font = '30px system-ui, sans-serif';
      ctx.fillText('Scores reset - a new match starts next round', W / 2, 128);
    } else {
      ctx.fillStyle = m.winner === 'monster' ? '#ff5a4a' : '#7dff8a';
      ctx.font = 'bold 58px system-ui, sans-serif';
      ctx.fillText(m.winner === 'monster' ? 'THE MONSTER WINS THE ROUND' : 'THE HIDERS WIN THE ROUND', W / 2, 80);
      ctx.fillStyle = '#ccd';
      ctx.font = '30px system-ui, sans-serif';
      ctx.fillText(`${m.msg}   ·   First to ${m.target} wins`, W / 2, 126);
    }
    const rows = m.rows.slice(0, 12);
    const top = 160, rowH = Math.min(48, (canvas.height - top - 24) / Math.max(1, rows.length));
    rows.forEach(([id, name, score, pts, role], i) => {
      const y = top + i * rowH + rowH * 0.7;
      if (id === myId) {
        ctx.fillStyle = 'rgba(125, 255, 138, 0.12)';
        ctx.fillRect(40, y - rowH * 0.72, W - 80, rowH - 4);
      }
      ctx.textAlign = 'left';
      ctx.font = `bold ${Math.round(rowH * 0.62)}px system-ui, sans-serif`;
      ctx.fillStyle = i === 0 ? '#ffe14d' : '#9ab09e';
      ctx.fillText(`${i + 1}.`, 60, y);
      ctx.fillStyle = role === 'monster' ? '#ff7a6a' : '#fff';
      ctx.fillText(name + (role === 'monster' ? '  (monster)' : ''), 120, y);
      // progress bar to the target
      const bx = 560, bw = 260, bh = rowH * 0.32;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(bx, y - bh, bw, bh);
      ctx.fillStyle = i === 0 ? '#ffe14d' : '#7dff8a';
      ctx.fillRect(bx, y - bh, bw * Math.min(1, score / m.target), bh);
      ctx.textAlign = 'right';
      ctx.fillStyle = pts > 0 ? '#7dff8a' : '#667';
      ctx.fillText(pts > 0 ? `+${pts}` : '+0', 920, y);
      ctx.fillStyle = '#fff';
      ctx.fillText(String(score), 1000, y);
    });
    this.tex.needsUpdate = true;
    this.mesh.visible = true;
  }
}
