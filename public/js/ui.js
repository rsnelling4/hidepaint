// In-world UI: the monster's radar (sonar sweep with red blips), the inventory
// panel (on your left wrist in VR, bottom-left on desktop) and the scoreboard
// shown after every round.
import * as THREE from 'three';

export function canvasPlane(w, h, pw, ph, order) {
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
    Object.assign(this, canvasPlane(512, 460, 0.24, 0.2156, 1003));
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
        this.mesh.position.set(-0.43, -0.33, -0.7);
        this.mesh.rotation.set(0, 0, 0);
      }
    }
  }

  // rows: [{icon, name, state, stateColor, hint, selected}]. The panel is drawn
  // from the top down, only as tall as it needs to be.
  set(rows, visible, coins = null, mic = null, micHint = '') {
    this.mesh.visible = visible;
    if (!visible) return;
    const key = JSON.stringify(rows) + coins + mic + micHint;
    if (key === this.key) return;
    this.key = key;
    const { ctx, canvas } = this;
    rows = rows.slice(0, 7);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 12, 10, 0.7)';
    ctx.beginPath(); ctx.roundRect(4, 4, canvas.width - 8, 64 + Math.max(1, rows.length) * 54, 26); ctx.fill();
    ctx.fillStyle = '#9ab09e';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('INVENTORY', 24, 38);
    if (mic) {
      const col = mic === 'on' ? '#7dff8a' : mic === 'muted' ? '#ff6a5a' : '#778';
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.roundRect(200, 16, 12, 20, 6); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(206, 28, 11, 0.1, Math.PI - 0.1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(206, 39); ctx.lineTo(206, 45); ctx.stroke();
      if (mic === 'muted') { ctx.beginPath(); ctx.moveTo(192, 14); ctx.lineTo(220, 46); ctx.stroke(); }
      ctx.font = '22px system-ui, sans-serif';
      ctx.fillText(mic === 'on' ? 'mic on' : mic === 'muted' ? 'muted' : 'mic off', 228, 36);
      ctx.fillStyle = '#778';
      ctx.fillText(micHint, 310, 36);
      ctx.font = 'bold 26px system-ui, sans-serif';
    }
    if (coins != null) {
      drawCoin(ctx, canvas.width - 40, 29, 13);
      ctx.fillStyle = '#ffd860'; ctx.textAlign = 'right';
      ctx.fillText(String(coins), canvas.width - 62, 38);
      ctx.textAlign = 'left';
    }
    if (!rows.length) {
      ctx.fillStyle = '#889'; ctx.font = '26px system-ui, sans-serif';
      ctx.fillText('Nothing - buy gear in the shop', 30, 92);
    }
    rows.forEach((r, i) => {
      const y = 86 + i * 54;
      if (r.selected) {
        ctx.fillStyle = 'rgba(125, 255, 138, 0.16)';
        ctx.beginPath(); ctx.roundRect(12, y - 38, canvas.width - 24, 50, 12); ctx.fill();
      }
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

export function drawCoin(ctx, x, y, r) {
  ctx.fillStyle = '#e8b020'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffd860'; ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0, 7); ctx.fill();
  ctx.fillStyle = '#c08a10'; ctx.fillRect(x - r * 0.12, y - r * 0.45, r * 0.24, r * 0.9);
}

const boot = (ctx, color) => {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(-10, -16); ctx.lineTo(2, -16); ctx.lineTo(2, 2); ctx.lineTo(16, 6); ctx.lineTo(16, 14); ctx.lineTo(-10, 14); ctx.closePath(); ctx.fill();
};

export function drawIcon(ctx, icon, x, y) {
  ctx.save();
  ctx.translate(x, y);
  if (icon === 'speed') {
    boot(ctx, '#e0603a');
    ctx.strokeStyle = '#ffd860'; ctx.lineWidth = 3;
    for (const yy of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(-22, yy); ctx.lineTo(-14, yy); ctx.stroke(); }
  } else if (icon === 'jump') {
    boot(ctx, '#4a90e0');
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-8, 14); for (let i = 0; i < 4; i++) ctx.lineTo(i % 2 ? -8 : 8, 17 + i * 2); ctx.stroke();
  } else if (icon === 'grenade') {
    ctx.fillStyle = '#4b5d3a'; ctx.beginPath(); ctx.arc(0, 3, 12, 0, 7); ctx.fill();
    ctx.fillStyle = '#999'; ctx.fillRect(-4, -14, 8, 7);
    ctx.strokeStyle = '#999'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(8, -12, 5, 0, 7); ctx.stroke();
    ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(0, 3, 4, 0, 7); ctx.fill();
  } else if (icon === 'freeze') {
    ctx.fillStyle = '#7a8a99'; ctx.fillRect(-16, -6, 24, 10); ctx.fillRect(-14, 2, 7, 12);
    ctx.strokeStyle = '#9fe6ff'; ctx.lineWidth = 2.5;
    for (let a = 0; a < 3; a++) { const r = a * Math.PI / 3; ctx.beginPath(); ctx.moveTo(14 - Math.cos(r) * 7, -1 - Math.sin(r) * 7); ctx.lineTo(14 + Math.cos(r) * 7, -1 + Math.sin(r) * 7); ctx.stroke(); }
  } else if (icon === 'cloak') {
    ctx.fillStyle = 'rgba(170, 120, 255, 0.85)';
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.quadraticCurveTo(14, -10, 14, 16); ctx.lineTo(-14, 16); ctx.quadraticCurveTo(-14, -10, 0, -16); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(0, -6, 5, 0, 7); ctx.fill();
  } else if (icon === 'flash') {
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

// ------------------------------------------------------------------ shop
// A panel that appears in the world in front of you before each round. Point
// at an item (VR laser / desktop crosshair) and pull the trigger / click to buy
// it; click something you own to get a refund. Desktop: number keys + Enter.
const SHOP_W = 1024, SHOP_HEAD = 150, SHOP_ROW = 112, SHOP_READY = 130;
export class Shop {
  constructor(scene) {
    Object.assign(this, canvasPlane(SHOP_W, SHOP_HEAD + 6 * SHOP_ROW + SHOP_READY + 20, 0.8, 0.8 * (SHOP_HEAD + 6 * SHOP_ROW + SHOP_READY + 20) / SHOP_W, 1006));
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.items = [];
    this.hover = -1;
    this.key = '';
  }

  get open() { return this.mesh.visible; }

  // Place the panel 1.1 m in front of the player, facing them.
  show(head, fwd) {
    const f = new THREE.Vector3(fwd.x, 0, fwd.z);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const d = this.dist || 1.1; // closer on phones
    this.mesh.position.set(head.x + f.x * d, head.y - 0.15, head.z + f.z * d);
    this.mesh.lookAt(head.x, head.y - 0.15, head.z);
    this.mesh.visible = true;
    this.key = '';
  }

  hide() { this.mesh.visible = false; this.hover = -1; }

  // Which row the ray points at: an index into items, 'ready', or -1.
  pick(raycaster) {
    if (!this.mesh.visible) return -1;
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return -1;
    const y = (1 - hit.uv.y) * this.canvas.height;
    if (y > SHOP_HEAD && y < SHOP_HEAD + this.items.length * SHOP_ROW) return Math.floor((y - SHOP_HEAD) / SHOP_ROW);
    const ry = SHOP_HEAD + this.items.length * SHOP_ROW + 14;
    if (y > ry && y < ry + SHOP_READY - 20) return 'ready';
    return -1;
  }

  // st: {items: [{id, name, desc, cost, use}], coins, gear: Set, ready, left (ms), role, vr, readyCount, total}
  draw(st) {
    this.items = st.items;
    const key = JSON.stringify([st.items.map((i) => i.id), st.coins, [...st.gear], st.ready, Math.ceil(st.left / 1000), this.hover, st.readyCount, st.vr, st.note]);
    if (key === this.key) return;
    this.key = key;
    const { ctx, canvas } = this, W = SHOP_W;
    const H = SHOP_HEAD + st.items.length * SHOP_ROW + SHOP_READY + 20;
    ctx.clearRect(0, 0, W, canvas.height);
    ctx.fillStyle = 'rgba(10, 14, 12, 0.92)';
    ctx.beginPath(); ctx.roundRect(6, 6, W - 12, H - 12, 36); ctx.fill();
    ctx.strokeStyle = st.role === 'monster' ? 'rgba(255, 90, 74, 0.7)' : 'rgba(125, 255, 138, 0.6)';
    ctx.lineWidth = 4; ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = st.role === 'monster' ? '#ff6a5a' : '#7dff8a';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillText(st.role === 'monster' ? 'MONSTER SHOP' : 'HIDER SHOP', 40, 72);
    ctx.fillStyle = st.note ? '#ffe14d' : '#ccd'; ctx.font = (st.note ? 'bold ' : '') + '28px system-ui, sans-serif';
    ctx.fillText(st.note || `Gear lasts this round · closes in ${Math.ceil(st.left / 1000)}s`, 40, 118);
    drawCoin(ctx, W - 60, 60, 26);
    ctx.fillStyle = '#ffd860'; ctx.font = 'bold 54px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(String(st.coins), W - 100, 80);

    st.items.forEach((it, i) => {
      const y0 = SHOP_HEAD + i * SHOP_ROW, owned = st.gear.has(it.id), afford = st.coins >= it.cost;
      if (this.hover === i || owned) {
        ctx.fillStyle = owned ? 'rgba(125, 255, 138, 0.16)' : 'rgba(255, 255, 255, 0.1)';
        ctx.beginPath(); ctx.roundRect(24, y0 + 6, W - 48, SHOP_ROW - 12, 18); ctx.fill();
      }
      ctx.save(); ctx.translate(86, y0 + SHOP_ROW / 2 + 4); ctx.scale(1.7, 1.7); drawIcon(ctx, it.id, 0, 0); ctx.restore();
      ctx.textAlign = 'left';
      ctx.fillStyle = owned || afford ? '#fff' : '#778';
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.fillText((st.vr ? '' : `${i + 1}  `) + it.name, 140, y0 + 50);
      ctx.fillStyle = owned || afford ? '#aab' : '#667';
      ctx.font = '28px system-ui, sans-serif';
      ctx.fillText(it.desc, 140, y0 + 88);
      ctx.textAlign = 'right';
      if (owned) {
        ctx.fillStyle = '#7dff8a'; ctx.font = 'bold 36px system-ui, sans-serif';
        ctx.fillText('OWNED', W - 50, y0 + 52);
        ctx.fillStyle = '#889'; ctx.font = '24px system-ui, sans-serif';
        ctx.fillText(this.hover === i ? 'click to refund' : '', W - 50, y0 + 88);
      } else {
        ctx.fillStyle = afford ? '#ffd860' : '#a05040';
        ctx.font = 'bold 42px system-ui, sans-serif';
        ctx.fillText(String(it.cost), W - 90, y0 + 70);
        drawCoin(ctx, W - 64, y0 + 56, 16);
      }
    });

    const ry = SHOP_HEAD + st.items.length * SHOP_ROW + 14;
    ctx.fillStyle = st.ready ? 'rgba(125, 255, 138, 0.85)' : this.hover === 'ready' ? 'rgba(125, 255, 138, 0.45)' : 'rgba(125, 255, 138, 0.25)';
    ctx.beginPath(); ctx.roundRect(W / 2 - 260, ry, 520, SHOP_READY - 20, 28); ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = st.ready ? '#0a1a0c' : '#fff';
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText(st.ready ? `READY  (${st.readyCount}/${st.total})` : (st.vr ? 'READY' : 'READY  (Enter)'), W / 2, ry + 70);
    this.tex.needsUpdate = true;
  }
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
  show(m, myId, coins = null) {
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
      ctx.fillText('Back to the lobby to vote for the next map', W / 2, 128);
    } else {
      ctx.fillStyle = m.winner === 'monster' ? '#ff5a4a' : '#7dff8a';
      ctx.font = 'bold 58px system-ui, sans-serif';
      ctx.fillText(m.title || (m.winner === 'monster' ? 'THE MONSTER WINS THE ROUND' : 'THE HIDERS WIN THE ROUND'), W / 2, 80);
      ctx.fillStyle = '#ccd';
      ctx.font = '30px system-ui, sans-serif';
      ctx.fillText(m.title ? `${m.msg}   ·   Back to the lobby next` : `${m.msg}   ·   First to ${m.target} wins`, W / 2, 126);
    }
    const rows = m.rows.slice(0, 12);
    const top = 160, rowH = Math.min(48, (canvas.height - top - 80) / Math.max(1, rows.length));
    const mine = rows.find((r) => r[0] === myId);
    if (mine && coins != null) {
      drawCoin(ctx, W / 2 - 300, canvas.height - 48, 18);
      ctx.textAlign = 'left'; ctx.fillStyle = '#ffd860'; ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(`+${mine[5] || 0} coins this round  ·  you have ${coins}`, W / 2 - 270, canvas.height - 36);
    }
    rows.forEach(([id, name, score, pts, role, , status], i) => {
      const y = top + i * rowH + rowH * 0.7;
      if (id === myId) {
        ctx.fillStyle = 'rgba(125, 255, 138, 0.12)';
        ctx.fillRect(40, y - rowH * 0.72, W - 80, rowH - 4);
      }
      ctx.textAlign = 'left';
      ctx.font = `bold ${Math.round(rowH * 0.62)}px system-ui, sans-serif`;
      ctx.fillStyle = i === 0 ? '#ffe14d' : '#9ab09e';
      ctx.fillText(`${i + 1}.`, 60, y);
      ctx.fillStyle = role === 'monster' || status === 'caught' ? '#ff7a6a' : status === 'escaped' ? '#7dff8a' : '#fff';
      ctx.fillText(name + (role === 'monster' ? '  (monster)' : status ? `  (${status})` : ''), 120, y);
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
