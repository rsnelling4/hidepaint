// The admin panel (only shown to the admin, after the server checked the
// password). A panel in the world like the shop: point + trigger / click.
// Pick your own walking speed, kill a player (or everyone), ban a player, unban.
import * as THREE from 'three';
import { canvasPlane } from './ui.js';

const W = 1024, H = 1480, ROW = 76;
export const ADMIN_SPEEDS = [1, 1.5, 2, 3, 5];
const HAND_SCALE = 0.42; // on the hand: about 34 cm wide
const _p = new THREE.Vector3();

export class AdminPanel {
  constructor(scene) {
    Object.assign(this, canvasPlane(W, H, 0.8, (0.8 * H) / W, 1007));
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.rects = [];   // [{ x, y, w, h, act }]
    this.hover = null;
    this.data = { players: [], bans: [] };
    this.key = '';
    this.hand = null; // the controller it is pinned to (VR), or null
  }

  get open() { return this.mesh.visible; }

  show(head, fwd, dist = 0.95) {
    const f = new THREE.Vector3(fwd.x, 0, fwd.z);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    // the content is drawn from the top of a tall canvas: put the top just above eye level
    const y = head.y + 0.25 - (0.8 * H) / W / 2;
    this.mesh.position.set(head.x + f.x * dist, y, head.z + f.z * dist);
    this.mesh.lookAt(head.x, y, head.z);
    this.mesh.scale.setScalar(1);
    this.hand = null;
    this.mesh.visible = true;
    this.key = '';
  }

  // VR: a small panel floating just above the left controller, turned to face you.
  showOnHand(grip, head) {
    this.hand = grip;
    this.mesh.scale.setScalar(HAND_SCALE);
    this.follow(head);
    this.mesh.visible = true;
    this.key = '';
  }

  follow(head) {
    if (!this.hand) return;
    this.hand.updateMatrixWorld(true);
    _p.setFromMatrixPosition(this.hand.matrixWorld);
    // the panel's content starts at the top of the canvas: sit its bottom edge just above the hand
    const half = ((0.8 * H) / W / 2) * HAND_SCALE;
    this.mesh.position.set(_p.x, _p.y + 0.06 + half, _p.z);
    this.mesh.lookAt(head.x, this.mesh.position.y, head.z);
  }

  hide() { this.mesh.visible = false; this.hover = null; this.hand = null; }

  // What the ray points at: an action object ({ act, id, speed, ban }) or null.
  pick(raycaster) {
    if (!this.mesh.visible) return null;
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return null;
    const x = hit.uv.x * W, y = (1 - hit.uv.y) * H;
    const r = this.rects.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    return r ? r.act : null;
  }

  // st: { speed, note }
  draw(st) {
    const hk = this.hover ? JSON.stringify(this.hover) : '';
    const key = JSON.stringify([this.data, st.speed, st.note, hk]);
    if (key === this.key) return;
    this.key = key;
    const { ctx } = this;
    const rects = [];
    ctx.clearRect(0, 0, W, H);
    const btn = (x, y, w, h, label, act, color = '#3a4a42', on = false) => {
      const hov = hk && act && JSON.stringify(act) === hk;
      ctx.fillStyle = on ? '#7dff8a' : hov ? '#ffe14d' : color;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 16); ctx.fill();
      ctx.fillStyle = on || hov ? '#0b1a0e' : '#fff';
      ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, x + w / 2, y + h / 2 + 12);
      if (act) rects.push({ x, y, w, h, act });
    };
    const players = this.data.players || [], bans = (this.data.bans || []).slice(0, 5);
    const used = 360 + Math.max(1, players.length) * ROW + 90 + Math.max(1, bans.length) * ROW + 30;
    ctx.fillStyle = 'rgba(14, 10, 18, 0.94)';
    ctx.beginPath(); ctx.roundRect(6, 6, W - 12, Math.min(H, used) - 12, 32); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 200, 60, 0.8)'; ctx.lineWidth = 5; ctx.stroke();

    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 58px system-ui, sans-serif';
    ctx.fillText('ADMIN PANEL', 40, 80);
    btn(W - 230, 28, 190, 70, 'CLOSE', { act: 'close' }, '#5a2a2a');
    if (st.note) { ctx.fillStyle = '#ffe14d'; ctx.font = '28px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(st.note, 40, 124); }

    // speed
    ctx.textAlign = 'left'; ctx.fillStyle = '#ccd'; ctx.font = 'bold 36px system-ui, sans-serif';
    ctx.fillText('Your speed', 40, 196);
    ADMIN_SPEEDS.forEach((v, i) => btn(260 + i * 145, 150, 130, 70, `${v}x`, { act: 'speed', speed: v }, '#2e3a5a', st.speed === v));
    // kill everyone
    btn(40, 250, W - 80, 80, 'KILL EVERYONE ELSE', { act: 'killall' }, '#7a1a1a');

    // players
    let y = 360;
    ctx.textAlign = 'left'; ctx.fillStyle = '#ccd'; ctx.font = 'bold 32px system-ui, sans-serif';
    if (!players.length) { ctx.fillText('No other players in this room', 40, y + 48); y += ROW; }
    for (const [id, name, role] of players) {
      ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 36px system-ui, sans-serif';
      ctx.fillText(name, 40, y + 48);
      ctx.fillStyle = role === 'monster' ? '#ff6a5a' : role === 'spectator' ? '#889' : '#7dff8a'; ctx.font = '26px system-ui, sans-serif';
      ctx.fillText(role === 'spectator' ? 'ghost' : role, 380, y + 46);
      btn(W - 380, y + 8, 160, 60, 'KILL', { act: 'kill', id }, '#7a1a1a');
      btn(W - 200, y + 8, 160, 60, 'BAN', { act: 'ban', id }, '#4a1a5a');
      y += ROW;
    }
    // bans
    y += 20;
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('Banned', 40, y + 46); y += 70;
    if (!bans.length) { ctx.fillStyle = '#889'; ctx.font = '28px system-ui, sans-serif'; ctx.fillText('Nobody', 40, y + 40); }
    for (const [ban, name] of bans) {
      ctx.textAlign = 'left'; ctx.fillStyle = '#ccc'; ctx.font = '32px system-ui, sans-serif';
      ctx.fillText(name, 40, y + 44);
      btn(W - 220, y + 6, 180, 60, 'UNBAN', { act: 'unban', ban }, '#2a4a3a');
      y += ROW;
    }
    this.rects = rects;
    this.tex.needsUpdate = true;
  }
}
