// Panels for the School and Simon Says modes: a canvas floating in the world
// (point + trigger / click / tap), like the lobby menu.
//   teacher: start a quiz (math, true/false, spelling), see who answered, gold stars, detention
//   student: the quiz question and its answers
//   Simon:   the commands, each as "SIMON SAYS ..." or a trick without it
import * as THREE from 'three';
import { canvasPlane } from './ui.js';

const W = 1024, H = 900;
export const SIMON_CMDS = [['jump', 'JUMP'], ['crouch', 'CROUCH'], ['hands', 'HANDS UP'], ['spin', 'SPIN AROUND'], ['freeze', 'FREEZE']];
export const QUIZ_KINDS = [['math1', 'MATH  + -'], ['math2', 'MATH  x ÷'], ['tf', 'TRUE / FALSE'], ['spell', 'SPELLING']];

export class ModePanel {
  constructor(scene, order = 1008) {
    Object.assign(this, canvasPlane(W, H, 0.9, (0.9 * H) / W, order));
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.rects = [];
    this.hover = null;
    this.key = '';
  }
  get open() { return this.mesh.visible; }
  show(head, fwd, dist = 1.1) {
    const f = new THREE.Vector3(fwd.x, 0, fwd.z);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    this.mesh.position.set(head.x + f.x * dist, head.y - 0.12, head.z + f.z * dist);
    this.mesh.lookAt(head.x, head.y - 0.12, head.z);
    this.mesh.visible = true;
    this.key = '';
  }
  hide() { this.mesh.visible = false; this.hover = null; }
  pick(raycaster) {
    if (!this.mesh.visible) return null;
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return null;
    const x = hit.uv.x * W, y = (1 - hit.uv.y) * H;
    const r = this.rects.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    return r ? r.act : null;
  }

  // spec: { title, color, lines: [text], buttons: [{ x, y, w, h, label, act, color, size, off }], footer }
  draw(spec) {
    const hk = this.hover ? JSON.stringify(this.hover) : '';
    const key = JSON.stringify([spec, hk]);
    if (key === this.key) return;
    this.key = key;
    const { ctx } = this;
    const rects = [];
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(12, 16, 22, 0.93)';
    ctx.beginPath(); ctx.roundRect(6, 6, W - 12, H - 12, 34); ctx.fill();
    ctx.strokeStyle = spec.color || '#ffe14d'; ctx.lineWidth = 6; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = spec.color || '#ffe14d'; ctx.font = 'bold 60px system-ui, sans-serif';
    ctx.fillText(spec.title, W / 2, 86, W - 60);
    let y = 150;
    for (const l of spec.lines || []) {
      const big = typeof l === 'object' && l.big;
      const text = typeof l === 'object' ? l.text : l;
      ctx.fillStyle = (typeof l === 'object' && l.color) || '#e8ecf0';
      ctx.font = `${big ? 'bold 54' : '32'}px system-ui, sans-serif`;
      ctx.fillText(text, W / 2, y, W - 60);
      y += big ? 70 : 46;
    }
    for (const b of spec.buttons || []) {
      const hov = !b.off && hk && JSON.stringify(b.act) === hk;
      ctx.globalAlpha = b.off ? 0.35 : 1;
      ctx.fillStyle = hov ? '#ffe14d' : b.color || '#33475a';
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 18); ctx.fill();
      ctx.fillStyle = hov ? '#111' : '#fff';
      const size = b.size || 34;
      ctx.font = `bold ${size}px system-ui, sans-serif`;
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + size * 0.36, b.w - 16);
      ctx.globalAlpha = 1;
      if (!b.off && b.act) rects.push({ x: b.x, y: b.y, w: b.w, h: b.h, act: b.act });
    }
    if (spec.footer) { ctx.fillStyle = '#8a94a0'; ctx.font = '26px system-ui, sans-serif'; ctx.fillText(spec.footer, W / 2, H - 34, W - 60); }
    this.rects = rects;
    this.tex.needsUpdate = true;
  }
}

// ---- what each panel shows

// The teacher. st: { quiz: { q, n, of, left } | null, students: [[id, name, score, ms left they can be killed]], vr }
export function teacherSpec(st) {
  const buttons = [];
  const lines = [];
  if (st.quiz) {
    lines.push({ text: st.quiz.q, big: true, color: '#fff' });
    lines.push(`Answered: ${st.quiz.n} / ${st.quiz.of}   ·   ${Math.ceil(st.quiz.left / 1000)} s left`);
    buttons.push({ x: 262, y: 290, w: 500, h: 80, label: 'END QUIZ NOW', act: { school: 'end' }, color: '#7a3a1a' });
  } else {
    lines.push('Give the class a pop quiz:');
    QUIZ_KINDS.forEach(([kind, label], i) => buttons.push({ x: 60 + (i % 2) * 462, y: 190 + Math.floor(i / 2) * 100, w: 442, h: 84, label, act: { school: 'quiz', kind }, color: '#2a5a3a' }));
  }
  let y = 410;
  const list = st.students.slice(0, 6);
  for (const [id, name, score, wrong] of list) {
    buttons.push({ x: 40, y, w: 470, h: 62, label: wrong > 0 ? `${name}  ·  WRONG ${Math.ceil(wrong / 1000)}s` : `${name}  ·  ${score}`, color: wrong > 0 ? '#5a1a1a' : '#22303c', size: 30 });
    buttons.push({ x: 524, y, w: 220, h: 62, label: 'GOLD STAR', act: { school: 'star', id }, color: '#8a6a10', size: 28 });
    if (wrong > 0) buttons.push({ x: 758, y, w: 226, h: 62, label: 'KILL', act: { school: 'kill', id }, color: '#b01818', size: 32 });
    else buttons.push({ x: 758, y, w: 226, h: 62, label: 'DETENTION', act: { school: 'detention', id }, color: '#5a1a3a', size: 28 });
    y += 72;
  }
  if (!list.length) buttons.push({ x: 40, y, w: 944, h: 62, label: 'No students yet', color: '#22303c', size: 30 });
  return { title: 'YOU ARE THE TEACHER', color: '#ff9f40', lines, buttons, footer: `Wrong answer: you can KILL them for 20 s  ·  close / open: ${st.vr ? 'X' : 'Tab'}` };
}

// A student's quiz. st: { q, choices, my (index or null), result: { answer, right } | null, left }
export function studentSpec(st) {
  const lines = [{ text: st.q, big: true, color: '#fff' }];
  const buttons = [];
  const n = st.choices.length, two = n === 2;
  st.choices.forEach((c, i) => {
    const x = two ? 60 + i * 462 : 60 + (i % 2) * 462, y = two ? 300 : 260 + Math.floor(i / 2) * 150;
    let color = '#2a4a6a';
    if (st.result) color = i === st.result.answer ? '#2a8a3a' : i === st.my ? '#8a2a2a' : '#2a3440';
    else if (st.my === i) color = '#6a5a1a';
    buttons.push({ x, y, w: 442, h: two ? 220 : 130, label: c, act: st.my == null && !st.result ? { answer: i } : null, color, size: two ? 64 : 46, off: st.my != null && st.my !== i && !st.result });
  });
  let footer;
  if (st.result) footer = st.result.right ? 'RIGHT! +100' : st.my == null ? 'Too slow! RUN - the teacher can get you!' : 'Wrong! RUN - the teacher can get you!';
  else footer = st.my != null ? 'Answer locked in - wait for the others' : `${Math.ceil(st.left / 1000)} s left  ·  point + trigger / click (or keys 1-${n})`;
  return { title: 'POP QUIZ!', color: '#40c4ff', lines, buttons, footer };
}

// Simon. st: { active: { cmd, says, left } | null, left: players still in }
export function simonSpec(st) {
  const buttons = [];
  const lines = [st.active ? { text: `${st.active.says ? 'SIMON SAYS: ' : ''}${SIMON_CMDS.find((c) => c[0] === st.active.cmd)[1]}!  (${Math.ceil(st.active.left / 1000)})`, big: true, color: '#fff' }
    : `Players still in: ${st.left}  ·  pick a command:`];
  SIMON_CMDS.forEach(([cmd, label], i) => {
    const y = 230 + i * 112;
    buttons.push({ x: 40, y, w: 560, h: 96, label: `SIMON SAYS ${label}`, act: { simon: cmd, says: true }, color: '#1f6a3a', size: 34, off: !!st.active });
    buttons.push({ x: 620, y, w: 364, h: 96, label: `${label}! (trick)`, act: { simon: cmd, says: false }, color: '#7a2a2a', size: 30, off: !!st.active });
  });
  return { title: 'YOU ARE SIMON', color: '#40c4ff', lines, buttons, footer: 'Players who get it wrong are out. Last one in wins!' };
}
