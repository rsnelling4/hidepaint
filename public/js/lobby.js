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
const TABS = [['map', 'MAP VOTE'], ['shop', 'SHOP'], ['look', 'LOOK']];

export class LobbyMenu {
  constructor(scene, avatarMaterial) {
    Object.assign(this, canvasPlane(W, H, 0.9, 0.9 * H / W, 1006));
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.tab = 'map';
    this.hover = null;
    this.hits = [];
    this.key = '';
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
    const key = JSON.stringify([this.tab, st.votes, st.myVote, st.inHub, st.currentMap, Math.ceil(st.left / 1000), st.phase, st.coins, [...st.gear], st.look, st.fur, st.vr, st.note, hov, st.players]);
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
    TABS.forEach(([id, label], i) => {
      const x = 30 + i * 250;
      button(x, 24, 236, 74, { tab: id }, (hv) => {
        ctx.fillStyle = this.tab === id ? '#ffe14d' : hv ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.08)';
        ctx.beginPath(); ctx.roundRect(x, 24, 236, 74, 20); ctx.fill();
        ctx.fillStyle = this.tab === id ? '#14181a' : '#fff';
        ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(label, x + 118, 73);
      });
    });
    drawCoin(ctx, W - 60, 60, 24);
    ctx.fillStyle = '#ffd860'; ctx.font = 'bold 48px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(String(st.coins), W - 96, 77);

    // status line
    ctx.textAlign = 'left';
    ctx.fillStyle = st.note ? '#ffe14d' : '#ccd'; ctx.font = (st.note ? 'bold ' : '') + '28px system-ui, sans-serif';
    let status;
    if (st.inHub) status = st.phase === 'countdown' ? `Voting ends in ${Math.ceil(st.left / 1000)}s` : `Waiting for players (${st.players}/${st.min}) - vote now!`;
    else status = st.phase === 'countdown' ? `Next round in ${Math.ceil(st.left / 1000)}s` : 'Between rounds';
    ctx.fillText(st.note || status, 40, 140);

    const top = 170;
    if (this.tab === 'map') this.drawMaps(ctx, st, top, button);
    else if (this.tab === 'shop') this.drawShop(ctx, st, top, button);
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
    if (!st.inHub) {
      const m = st.maps.find((x) => x.id === st.currentMap);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif';
      ctx.fillText(`Now playing: ${m ? m.name : '?'}`, W / 2, top + 120);
      ctx.fillStyle = '#aab'; ctx.font = '30px system-ui, sans-serif';
      ctx.fillText('When someone wins the match, everyone goes', W / 2, top + 190);
      ctx.fillText('back to the lobby to vote for the next map.', W / 2, top + 232);
      return;
    }
    const rowH = st.maps.length > 3 ? 128 : 170, f = rowH / 170; // 4 maps: shorter cards
    const total = Object.values(st.votes || {}).reduce((a, b) => a + b, 0);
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
