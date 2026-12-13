// The lobby menu: a panel in the world with three tabs.
//   MAP  - vote for the next map (in the lobby hub before a match)
//   SHOP - buy gear for your next round (any time before a round starts)
//   LOOK - dress up your monkey: fur colour, face colour, hat, accessory
// Point (VR laser / desktop crosshair) + trigger / click. A little copy of your
// monkey stands next to the panel on the LOOK tab so you can see yourself.
import * as THREE from 'three';
import { canvasPlane, drawCoin, drawIcon } from './ui.js';
import { makeFigure, SKINS, HATS, EXTRAS } from './avatar.js';

export const FURS = ['#7a5230', '#4a3020', '#c08a40', '#8a8a8a', '#2a2a2a', '#e8e8e0', '#c0602a', '#5a7a3a'];
const W = 1024, H = 900;
const TABS = [['map', 'MAP VOTE'], ['shop', 'SHOP'], ['monster', 'MONSTER'], ['look', 'LOOK']];
const ADMIN_TAB = ['admin', 'ADMIN']; // only the admin (owner) sees it
export const ADMIN_SPEEDS = [1, 1.5, 2, 3, 5];
const ADMIN_ROWS = 4; // players per page on the ADMIN tab

// Word-wrapped text (left aligned) for the shop cards.
function wrapText(ctx, text, x, y, maxW, lineH) {
  let line = '';
  for (const word of text.split(' ')) {
    const t = line ? line + ' ' + word : word;
    if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); y += lineH; line = word; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
}
// Pictures for the monster shop (drawn around 0, 0, about 180 px across).
function drawWeapon(ctx, id) {
  ctx.lineJoin = 'round';
  if (id === 'hammer') {
    ctx.rotate(-0.5);
    ctx.fillStyle = '#7a5230'; ctx.fillRect(-10, -20, 20, 105);                      // handle
    ctx.fillStyle = '#4a3020'; ctx.fillRect(-12, 55, 24, 30);                       // grip
    ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.roundRect(-62, -70, 124, 56, 10); ctx.fill(); // head
    ctx.fillStyle = '#c8d0d8'; ctx.fillRect(-62, -70, 124, 12);
    ctx.fillStyle = '#7a1010'; ctx.beginPath(); ctx.arc(40, -30, 9, 0, 7); ctx.arc(52, -48, 6, 0, 7); ctx.fill(); // blood
  } else {
    ctx.rotate(-0.35);
    ctx.fillStyle = '#e07b1a'; ctx.beginPath(); ctx.roundRect(-80, -30, 70, 60, 12); ctx.fill(); // engine
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-72, -38, 40, 10);                        // handle
    ctx.fillStyle = '#b8c0c8'; ctx.beginPath(); ctx.roundRect(-14, -16, 104, 32, 16); ctx.fill(); // bar
    ctx.fillStyle = '#3a3a3a';
    for (let i = 0; i < 9; i++) { const x = -8 + i * 11; ctx.beginPath(); ctx.moveTo(x, -16); ctx.lineTo(x + 6, -24); ctx.lineTo(x + 10, -16); ctx.fill(); ctx.beginPath(); ctx.moveTo(x, 16); ctx.lineTo(x + 6, 24); ctx.lineTo(x + 10, 16); ctx.fill(); }
    ctx.fillStyle = '#7a1010'; ctx.beginPath(); ctx.arc(60, 4, 8, 0, 7); ctx.arc(30, -6, 5, 0, 7); ctx.fill();
  }
}

export class LobbyMenu {
  constructor(scene, avatarMaterial) {
    Object.assign(this, canvasPlane(W, H, 0.9, 0.9 * H / W, 1006));
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.tab = 'map';
    this.hover = null;
    this.hits = [];
    this.key = '';
    this.adminPage = 0;
    // preview monkey
    this.preview = makeFigure(avatarMaterial);
    this.preview.visible = false;
    this.preview.scale.setScalar(0.6);
    scene.add(this.preview);
  }

  get open() { return this.mesh.visible; }

  show(head, fwd, tab, feet = 0) {
    const f = new THREE.Vector3(fwd.x, 0, fwd.z);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const d = this.dist || 1.15; // closer on phones so it fills more of the small screen
    this.mesh.position.set(head.x + f.x * d, head.y - 0.15, head.z + f.z * d);
    this.mesh.lookAt(head.x, head.y - 0.15, head.z);
    // preview stands to the right of the panel
    const right = new THREE.Vector3(-f.z, 0, f.x);
    this.preview.position.set(head.x + f.x * 1.3 + right.x * 0.78, feet, head.z + f.z * 1.3 + right.z * 0.78);
    this.previewYaw = Math.atan2(f.x, f.z);
    if (tab) this.tab = tab;
    this.mesh.visible = true;
    this.key = '';
  }

  hide() { this.mesh.visible = false; this.preview.visible = false; this.hover = null; }

  setLook(look) { this.preview.userData.setLook(look); }

  // What the ray points at: an action object, or null.
  pick(raycaster) {
    if (!this.mesh.visible) return null;
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return null;
    const x = hit.uv.x * W, y = (1 - hit.uv.y) * H;
    const h = this.hits.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    return h ? h.action : null;
  }

  update(now) {
    this.preview.visible = this.mesh.visible && this.tab === 'look';
    if (this.preview.visible) this.preview.rotation.y = this.previewYaw + Math.sin(now * 0.0008) * 0.6;
  }

  /*
   st: { maps: [{id, name, desc, size, color}], votes: {id: n}, myVote, inHub, currentMap, left (ms), phase,
         items, coins, gear: Set, look: {skin, hat, extra}, fur, vr, note, players, min }
  */
  draw(st) {
    const hov = this.hover ? JSON.stringify(this.hover) : '';
    const key = JSON.stringify([this.tab, st.owned, st.equip, st.role, st.sandbox, st.votes, st.myVote, st.inHub, st.currentMap, Math.ceil(st.left / 1000), st.phase, st.coins, [...st.gear], st.look, st.fur, st.vr, st.note, hov, st.players, st.admin, st.adminData, st.adminSpeed, st.lockedTabs, this.adminPage]);
    if (key === this.key) return;
    this.key = key;
    const { ctx } = this;
    const hits = this.hits = [];
    const isHover = (a) => hov && JSON.stringify(a) === hov;
    const button = (x, y, w, h, action, draw) => { hits.push({ x, y, w, h, action }); draw(isHover(action)); };
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10, 14, 12, 0.92)';
    ctx.beginPath(); ctx.roundRect(6, 6, W - 12, H - 12, 36); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 225, 77, 0.6)'; ctx.lineWidth = 4; ctx.stroke();

    // tabs
    const tabs = st.admin ? [...TABS, ADMIN_TAB] : TABS;
    const step = st.admin ? 160 : 196, tw = step - 10;
    tabs.forEach(([id, label], i) => {
      const x = 24 + i * step, isAdmin = id === 'admin', locked = st.lockedTabs && !isAdmin; // mid-round only ADMIN works
      button(x, 24, tw, 74, { tab: id }, (hv) => {
        ctx.fillStyle = this.tab === id ? (isAdmin ? '#ffb020' : '#ffe14d') : hv && !locked ? 'rgba(255,255,255,0.18)' : isAdmin ? 'rgba(255,176,32,0.25)' : 'rgba(255,255,255,0.08)';
        ctx.beginPath(); ctx.roundRect(x, 24, tw, 74, 20); ctx.fill();
        ctx.fillStyle = this.tab === id ? '#14181a' : locked ? '#667' : '#fff';
        ctx.font = `bold ${st.admin ? 24 : 28}px system-ui, sans-serif`; ctx.textAlign = 'center';
        ctx.fillText(id === 'map' && st.sandbox ? 'SANDBOX' : label, x + tw / 2, 71);
      });
    });
    drawCoin(ctx, W - 60, 60, 24);
    ctx.fillStyle = '#ffd860'; ctx.font = 'bold 48px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(String(st.coins), W - 96, 77);

    // status line
    ctx.textAlign = 'left';
    ctx.fillStyle = st.note ? '#ffe14d' : '#ccd'; ctx.font = (st.note ? 'bold ' : '') + '28px system-ui, sans-serif';
    let status;
    if (st.inHub) status = st.phase === 'countdown' ? `Voting ends in ${Math.ceil(st.left / 1000)}s` : `Need ${st.min} players (${st.players}/${st.min}) - or vote SANDBOX / BACKROOMS to play alone`;
    else status = st.phase === 'countdown' ? `Next round in ${Math.ceil(st.left / 1000)}s` : 'Between rounds';
    if (this.tab === 'admin') status = 'ADMIN - only you can see this tab';
    ctx.fillText(st.note || status, 40, 140);

    const top = 170;
    if (this.tab === 'map') this.drawMaps(ctx, st, top, button);
    else if (this.tab === 'shop') this.drawShop(ctx, st, top, button);
    else if (this.tab === 'monster') this.drawMonster(ctx, st, top, button);
    else if (this.tab === 'admin') this.drawAdmin(ctx, st, top, button);
    else this.drawLook(ctx, st, top, button);

    // close
    button(W / 2 - 170, H - 96, 340, 70, { close: true }, (hv) => {
      ctx.fillStyle = hv ? 'rgba(255, 120, 100, 0.5)' : 'rgba(255, 120, 100, 0.25)';
      ctx.beginPath(); ctx.roundRect(W / 2 - 170, H - 96, 340, 70, 22); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(st.vr ? 'CLOSE  (X)' : 'CLOSE  (Tab)', W / 2, H - 50);
    });
    this.tex.needsUpdate = true;
  }

  drawMaps(ctx, st, top, button) {
    if (st.sandbox) { // pick your side
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif';
      ctx.fillText('SANDBOX', W / 2, top + 60);
      ctx.fillStyle = '#aab'; ctx.font = '28px system-ui, sans-serif';
      ctx.fillText('Monsters can only kill monkeys. Dead monkeys get back up.', W / 2, top + 105);
      const sides = [['hider', 'BE A MONKEY', '#7dff8a'], ['monster', 'BE A MONSTER', '#ff6a5a']];
      sides.forEach(([role, label, col], i) => {
        const x = 60 + i * 470, y = top + 150, w = 430, h = 200, mine = st.role === role;
        button(x, y, w, h, { side: role }, (hv) => {
          ctx.fillStyle = mine ? col : hv ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
          ctx.beginPath(); ctx.roundRect(x, y, w, h, 26); ctx.fill();
          ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.stroke();
          ctx.fillStyle = mine ? '#14181a' : '#fff'; ctx.font = 'bold 46px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(label, x + w / 2, y + 95);
          ctx.font = '26px system-ui, sans-serif';
          ctx.fillText(mine ? 'YOU ARE THIS' : role === 'hider' ? 'run, hide, survive' : 'hunt the monkeys', x + w / 2, y + 145);
        });
      });
      const bx = W / 2 - 260, by = top + 385;
      button(bx, by, 520, 80, { addbot: true }, (hv) => {
        ctx.fillStyle = hv ? '#ffd34d' : 'rgba(255, 211, 77, 0.22)';
        ctx.beginPath(); ctx.roundRect(bx, by, 520, 80, 22); ctx.fill();
        ctx.fillStyle = hv ? '#14181a' : '#fff'; ctx.font = 'bold 38px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('+ NPC MONKEY', W / 2, by + 53);
      });
      ctx.fillStyle = '#aab'; ctx.font = '26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('NPC monkeys run from monsters. Or use the button stand in the middle.', W / 2, top + 505);
      ctx.fillText(`Back to the lobby in ${Math.max(0, Math.ceil(st.left / 60000))} min`, W / 2, top + 550);
      return;
    }
    if (!st.inHub) {
      const m = st.maps.find((x) => x.id === st.currentMap);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif';
      ctx.fillText(`Now playing: ${m ? m.name : '?'}`, W / 2, top + 120);
      ctx.fillStyle = '#aab'; ctx.font = '30px system-ui, sans-serif';
      ctx.fillText('When someone wins the match, everyone goes', W / 2, top + 190);
      ctx.fillText('back to the lobby to vote for the next map.', W / 2, top + 232);
      return;
    }
    const total = Object.values(st.votes || {}).reduce((a, b) => a + b, 0);
    if (st.maps.length > 5) { this.drawMapGrid(ctx, st, top, button, total); return; }
    const rowH = st.maps.length > 4 ? 106 : st.maps.length > 3 ? 128 : 170, f = rowH / 170; // more maps: shorter cards
    st.maps.forEach((m, i) => {
      const y = top + 10 + i * (rowH + 12), mine = st.myVote === m.id, n = (st.votes && st.votes[m.id]) || 0;
      button(30, y, W - 60, rowH, { vote: m.id }, (hv) => {
        ctx.fillStyle = mine ? 'rgba(125, 255, 138, 0.18)' : hv ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
        ctx.beginPath(); ctx.roundRect(30, y, W - 60, rowH, 22); ctx.fill();
        if (mine) { ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 4; ctx.stroke(); }
        ctx.fillStyle = m.color; ctx.beginPath(); ctx.roundRect(48, y + 18, 22, rowH - 36, 11); ctx.fill();
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(46 * f)}px system-ui, sans-serif`; ctx.fillText(m.name, 96, y + 62 * f);
        ctx.fillStyle = '#aab'; ctx.font = `${Math.round(28 * Math.max(0.9, f))}px system-ui, sans-serif`;
        ctx.fillText(m.desc, 96, y + 104 * f);
        ctx.fillText(`${m.size} map`, 96, y + 142 * f);
        ctx.textAlign = 'right';
        ctx.fillStyle = mine ? '#7dff8a' : '#ffe14d'; ctx.font = `bold ${Math.round(64 * f)}px system-ui, sans-serif`;
        ctx.fillText(String(n), W - 60, y + 80 * f);
        ctx.font = (mine ? 'bold ' : '') + '26px system-ui, sans-serif';
        ctx.fillText(mine ? 'YOUR VOTE' : total ? `vote${n === 1 ? '' : 's'}` : 'tap to vote', W - 60, y + 124 * f);
        // vote bar
        ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(660, y + rowH - 24, 240, 8);
        ctx.fillStyle = m.color; ctx.fillRect(660, y + rowH - 24, total ? 240 * n / total : 0, 8);
      });
    });
    ctx.textAlign = 'center'; ctx.fillStyle = '#889'; ctx.font = '24px system-ui, sans-serif';
    ctx.fillText('You can also stand on a glowing map pad in the lobby to vote', W / 2, H - 118);
  }

  // Lots of maps: two columns of smaller cards.
  drawMapGrid(ctx, st, top, button, total) {
    const cw = (W - 80) / 2, ch = 128;
    st.maps.forEach((m, i) => {
      const x = 30 + (i % 2) * (cw + 20), y = top + 6 + Math.floor(i / 2) * (ch + 10);
      const mine = st.myVote === m.id, n = (st.votes && st.votes[m.id]) || 0;
      button(x, y, cw, ch, { vote: m.id }, (hv) => {
        ctx.fillStyle = mine ? 'rgba(125, 255, 138, 0.18)' : hv ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
        ctx.beginPath(); ctx.roundRect(x, y, cw, ch, 20); ctx.fill();
        if (mine) { ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 4; ctx.stroke(); }
        ctx.fillStyle = m.color; ctx.beginPath(); ctx.roundRect(x + 14, y + 16, 14, ch - 32, 7); ctx.fill();
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.fillText(m.name, x + 42, y + 46, cw - 120);
        ctx.fillStyle = '#aab'; ctx.font = '20px system-ui, sans-serif';
        ctx.fillText(m.desc, x + 42, y + 80, cw - 60);
        ctx.fillText(`${m.size} map${st.solo && st.solo.includes(m.id) ? ' · can play alone' : ''}`, x + 42, y + 108, cw - 60);
        ctx.textAlign = 'right';
        ctx.fillStyle = mine ? '#7dff8a' : '#ffe14d'; ctx.font = 'bold 44px system-ui, sans-serif';
        ctx.fillText(String(n), x + cw - 18, y + 50);
        if (mine) { ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillText('YOUR VOTE', x + cw - 18, y + 108); }
      });
    });
  }

  drawShop(ctx, st, top, button) {
    const rowH = 86;
    st.items.forEach((it, i) => {
      const y = top + i * rowH, owned = st.gear.has(it.id), afford = st.coins >= it.cost;
      button(24, y + 3, W - 48, rowH - 6, { item: it.id }, (hv) => {
        if (hv || owned) {
          ctx.fillStyle = owned ? 'rgba(125, 255, 138, 0.16)' : 'rgba(255, 255, 255, 0.1)';
          ctx.beginPath(); ctx.roundRect(24, y + 3, W - 48, rowH - 6, 16); ctx.fill();
        }
        ctx.save(); ctx.translate(74, y + rowH / 2 + 2); ctx.scale(1.35, 1.35); drawIcon(ctx, it.id, 0, 0); ctx.restore();
        ctx.textAlign = 'left';
        ctx.fillStyle = owned || afford ? '#fff' : '#778';
        ctx.font = 'bold 34px system-ui, sans-serif';
        ctx.fillText((st.vr ? '' : `${i + 1}  `) + it.name, 122, y + 40);
        const roleTag = it.roles.length > 1 ? 'everyone' : it.roles[0] === 'monster' ? 'monster only' : 'hiders only';
        ctx.fillStyle = it.roles.length > 1 ? '#9ab' : it.roles[0] === 'monster' ? '#ff8a7a' : '#8aff9a';
        ctx.font = '22px system-ui, sans-serif';
        ctx.fillText(`${it.desc}  ·  ${roleTag}`, 122, y + 72);
        ctx.textAlign = 'right';
        if (owned) {
          ctx.fillStyle = '#7dff8a'; ctx.font = 'bold 32px system-ui, sans-serif';
          ctx.fillText(hv ? 'REFUND' : 'OWNED', W - 46, y + 54);
        } else {
          ctx.fillStyle = afford ? '#ffd860' : '#a05040'; ctx.font = 'bold 38px system-ui, sans-serif';
          ctx.fillText(String(it.cost), W - 80, y + 58);
          drawCoin(ctx, W - 56, y + 46, 14);
        }
      });
    });
    ctx.textAlign = 'center'; ctx.fillStyle = '#889'; ctx.font = '23px system-ui, sans-serif';
    ctx.fillText("Gear is for your next round. Items your role can't use get refunded.", W / 2, H - 118);
  }

  // The monster shop: bought once and kept for good; each one can be turned on / off.
  drawMonster(ctx, st, top, button) {
    const list = st.monsterItems || [];
    ctx.textAlign = 'left'; ctx.fillStyle = '#ff8a7a'; ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('MONSTER SHOP', 40, top + 30);
    ctx.fillStyle = '#aab'; ctx.font = '24px system-ui, sans-serif';
    ctx.fillText('Yours for good. They work whenever you are the monster.', 40, top + 66);
    list.forEach((it, i) => {
      const y = top + 95 + i * 230, h = 210, owned = st.owned.includes(it.id), on = st.equip.includes(it.id), afford = st.coins >= it.cost;
      button(30, y, W - 60, h, owned ? { equip: it.id, on: !on } : { mbuy: it.id }, (hv) => {
        ctx.fillStyle = on ? 'rgba(255, 106, 90, 0.2)' : hv ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
        ctx.beginPath(); ctx.roundRect(30, y, W - 60, h, 24); ctx.fill();
        if (on) { ctx.strokeStyle = '#ff6a5a'; ctx.lineWidth = 4; ctx.stroke(); }
        ctx.save(); ctx.translate(140, y + h / 2); drawWeapon(ctx, it.id); ctx.restore();
        ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif';
        ctx.fillText(it.name, 260, y + 70);
        ctx.fillStyle = '#ccd'; ctx.font = '24px system-ui, sans-serif';
        wrapText(ctx, it.desc, 260, y + 112, 460, 30);
        ctx.textAlign = 'right';
        if (owned) {
          ctx.fillStyle = on ? '#7dff8a' : '#aab'; ctx.font = 'bold 40px system-ui, sans-serif';
          ctx.fillText(on ? 'ON' : 'OFF', W - 60, y + 80);
          ctx.font = '22px system-ui, sans-serif'; ctx.fillStyle = '#aab';
          ctx.fillText(hv ? (on ? 'turn off' : 'turn on') : 'owned', W - 60, y + 118);
        } else {
          ctx.fillStyle = afford ? '#ffd860' : '#a05040'; ctx.font = 'bold 52px system-ui, sans-serif';
          ctx.fillText(String(it.cost), W - 100, y + 92);
          drawCoin(ctx, W - 72, y + 74, 20);
          ctx.font = 'bold 26px system-ui, sans-serif'; ctx.fillStyle = afford ? '#fff' : '#a05040';
          ctx.fillText(afford ? (hv ? 'BUY IT' : 'buy') : `need ${it.cost - st.coins} more`, W - 60, y + 140);
        }
      });
    });
  }

  // The admin's tools: your speed, push / kill players, ban and unban.
  drawAdmin(ctx, st, top, button) {
    const data = st.adminData || {}, players = data.players || [], bans = data.bans || [];
    const btn = (x, y, w, h, label, action, color, on = false, size = 30) => button(x, y, w, h, action, (hv) => {
      ctx.fillStyle = on ? '#7dff8a' : hv ? '#ffe14d' : color;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill();
      ctx.fillStyle = on || hv ? '#0b1a0e' : '#fff';
      ctx.font = `bold ${size}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(label, x + w / 2, y + h / 2 + size * 0.36);
    });
    const fit = (text, maxW) => { let t = text; while (t.length > 1 && ctx.measureText(t).width > maxW) t = t.slice(0, -1); return t === text ? t : t + '…'; };
    // your speed
    ctx.textAlign = 'left'; ctx.fillStyle = '#ccd'; ctx.font = 'bold 32px system-ui, sans-serif';
    ctx.fillText('Your speed', 40, top + 42);
    ADMIN_SPEEDS.forEach((v, i) => btn(250 + i * 148, top, 134, 62, `${v}x`, { admin: { act: 'speed', speed: v } }, '#2e3a5a', st.adminSpeed === v));
    // everyone
    const third = (W - 120) / 3;
    btn(40, top + 80, third, 62, 'PUSH EVERYONE', { admin: { act: 'pushall' } }, '#2a4a7a', false, 28);
    btn(60 + third, top + 80, third, 62, 'KILL EVERYONE', { admin: { act: 'killall' } }, '#7a1a1a', false, 28);
    btn(80 + third * 2, top + 80, third, 62, '+100 COINS (ME)', { admin: { act: 'coinsme' } }, '#7a5a10', false, 28);
    // players, a page at a time
    const pages = Math.max(1, Math.ceil(players.length / ADMIN_ROWS));
    if (this.adminPage >= pages) this.adminPage = pages - 1;
    let y = top + 168;
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`Players (${players.length})`, 40, y + 30);
    if (pages > 1) {
      ctx.textAlign = 'center'; ctx.fillStyle = '#ccd'; ctx.font = '26px system-ui, sans-serif';
      ctx.fillText(`${this.adminPage + 1}/${pages}`, W - 160, y + 30);
      btn(W - 280, y - 4, 70, 48, '<', { admin: { act: 'page', page: (this.adminPage + pages - 1) % pages } }, '#3a4a42');
      btn(W - 110, y - 4, 70, 48, '>', { admin: { act: 'page', page: (this.adminPage + 1) % pages } }, '#3a4a42');
    }
    y += 52;
    if (!players.length) { ctx.textAlign = 'left'; ctx.fillStyle = '#889'; ctx.font = '28px system-ui, sans-serif'; ctx.fillText('No other players in this room', 40, y + 38); }
    for (const [id, name, role, bot] of players.slice(this.adminPage * ADMIN_ROWS, (this.adminPage + 1) * ADMIN_ROWS)) {
      ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(fit(name, 225), 40, y + 38);
      ctx.fillStyle = role === 'monster' ? '#ff6a5a' : role === 'spectator' ? '#889' : '#7dff8a'; ctx.font = '24px system-ui, sans-serif';
      ctx.fillText(role === 'spectator' ? 'ghost' : role, 310, y + 37);
      if (!bot) btn(W - 556, y, 120, 54, '+100', { admin: { act: 'coins', id } }, '#7a5a10', false, 28); // NPC monkeys have no coins
      btn(W - 424, y, 120, 54, 'PUSH', { admin: { act: 'push', id } }, '#2a4a7a', false, 28);
      btn(W - 292, y, 120, 54, 'KILL', { admin: { act: 'kill', id } }, '#7a1a1a', false, 28);
      btn(W - 160, y, 120, 54, 'BAN', { admin: { act: 'ban', id } }, '#4a1a5a', false, 28);
      y += 62;
    }
    // banned (the newest two; unban them to see more)
    y = top + 220 + ADMIN_ROWS * 62 + 14;
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`Banned (${bans.length})`, 40, y + 30);
    y += 44;
    if (!bans.length) { ctx.fillStyle = '#889'; ctx.font = '26px system-ui, sans-serif'; ctx.fillText('Nobody', 40, y + 34); }
    for (const [ban, name] of bans.slice(-2).reverse()) {
      ctx.textAlign = 'left'; ctx.fillStyle = '#ccc'; ctx.font = '30px system-ui, sans-serif';
      ctx.fillText(fit(name, 500), 40, y + 36);
      btn(W - 230, y, 170, 50, 'UNBAN', { admin: { act: 'unban', ban } }, '#2a4a3a', false, 26);
      y += 56;
    }
  }

  drawLook(ctx, st, top, button) {
    const swatches = (label, y, list, field, current) => {
      ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(label, 50, y + 30);
      list.forEach((c, i) => {
        const x = 50 + i * 116, yy = y + 48;
        button(x, yy, 100, 84, { [field]: field === 'fur' ? c : i }, (hv) => {
          ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(x, yy, 100, 84, 16); ctx.fill();
          if (current === (field === 'fur' ? c : i) || hv) { ctx.strokeStyle = current === (field === 'fur' ? c : i) ? '#ffe14d' : '#fff'; ctx.lineWidth = 6; ctx.stroke(); }
        });
      });
    };
    swatches('Fur colour (repaints your whole monkey)', top, FURS, 'fur', st.fur);
    swatches('Face colour', top + 150, SKINS, 'skin', st.look.skin);
    const chooser = (label, y, list, field, current) => {
      ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.fillText(label, 50, y + 52);
      for (const [dx, d, sym] of [[300, -1, '<'], [W - 150, 1, '>']]) {
        button(dx, y, 100, 76, { [field]: (current + d + list.length) % list.length }, (hv) => {
          ctx.fillStyle = hv ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.12)';
          ctx.beginPath(); ctx.roundRect(dx, y, 100, 76, 18); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(sym, dx + 50, y + 54);
        });
      }
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffe14d'; ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.fillText(list[current], (400 + W - 150) / 2, y + 52);
    };
    chooser('Hat', top + 310, HATS, 'hat', st.look.hat);
    chooser('Extra', top + 410, EXTRAS, 'extra', st.look.extra);
    if (st.vr) { // VR: measure your height again (where the ground is for your hands)
      const bx = W / 2 - 260, by = top + 495;
      button(bx, by, 520, 70, { resetSize: true }, (hv) => {
        ctx.fillStyle = hv ? '#ffe14d' : 'rgba(255, 225, 77, 0.25)';
        ctx.beginPath(); ctx.roundRect(bx, by, 520, 70, 20); ctx.fill();
        ctx.fillStyle = hv ? '#14181a' : '#fff'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('RESET SIZE', W / 2, by + 47);
      });
      ctx.textAlign = 'center'; ctx.fillStyle = '#aab'; ctx.font = '24px system-ui, sans-serif';
      ctx.fillText('Stand up straight, then press it. Paint camo: Y or B', W / 2, top + 600);
      return;
    }
    ctx.textAlign = 'center'; ctx.fillStyle = '#aab'; ctx.font = '26px system-ui, sans-serif';
    ctx.fillText('Paint camo patterns any time: P', W / 2, top + 545);
    ctx.fillStyle = '#889'; ctx.font = '23px system-ui, sans-serif';
    ctx.fillText('The monster can see your hat - camo works best without one!', W / 2, top + 585);
  }
}
