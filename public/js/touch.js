// Phone / tablet controls. A transparent layer over the game:
//  - left half: a floating joystick (put your thumb down anywhere and drag) = move
//  - right half: drag = look around
//  - tap on a menu, the shop or the paint mannequin = click right where you tapped
//  - buttons: jump, catch/use, sprint, crouch, grab, plus small ones along the top
// Buttons press the same keys the desktop controls use (synthetic key events),
// so every game rule stays in one place in main.js.

const LOOK_SPEED = 0.0055; // radians per CSS pixel dragged
const TAP_MS = 260, TAP_PX = 14;

export const isTouchDevice = () =>
  matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !matchMedia('(hover: hover)').matches);

const CSS = `
#touch { position: fixed; inset: 0; z-index: 5; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; display: none; }
#touch.on { display: block; }
#touch .stick { position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%;
  border: 2px solid rgba(255,255,255,.45); background: rgba(0,0,0,.18); display: none; pointer-events: none; }
#touch .stick i { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%; background: rgba(255,255,255,.55); }
#touch .hint { position: absolute; left: 22px; bottom: 22px; width: 96px; height: 96px; border-radius: 50%; border: 2px dashed rgba(255,255,255,.3);
  display: flex; align-items: center; justify-content: center; font: 600 12px system-ui, sans-serif; color: rgba(255,255,255,.55); pointer-events: none; text-align: center; }
#touch .btn { position: absolute; display: flex; align-items: center; justify-content: center; border-radius: 50%;
  background: rgba(0,0,0,.38); border: 2px solid rgba(255,255,255,.5); color: #fff; font: 700 13px system-ui, sans-serif; text-shadow: 0 1px 2px #000; }
#touch .btn.down, #touch .btn.lit { background: rgba(125,255,138,.45); border-color: #7dff8a; }
#touch .btn.hide { display: none; }
#touch .big { width: 78px; height: 78px; font-size: 15px; }
#touch .mid { width: 62px; height: 62px; }
#touch .bar { position: absolute; top: 10px; right: 10px; display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; max-width: 75vw; }
#touch .bar .btn { position: static; width: auto; height: 38px; padding: 0 12px; border-radius: 19px; font-size: 13px; }
#rotate { position: fixed; inset: 0; z-index: 20; display: none; align-items: center; justify-content: center; text-align: center; padding: 30px;
  background: rgba(0,0,0,.88); color: #fff; font: 600 20px system-ui, sans-serif; }
#rotate.on { display: flex; }
`;

// [id, label, key code, style class, position (css), kind] - kind: hold (default), tap, toggle
const MAIN_BTNS = [
  ['jump', 'JUMP', 'Space', 'big', 'right:20px;bottom:24px'],
  ['act', 'CATCH', null, 'big', 'right:112px;bottom:56px'],
  ['sprint', 'RUN', 'ShiftLeft', 'mid', 'right:24px;bottom:118px'],
  ['crouch', 'DUCK', 'KeyC', 'mid', 'right:196px;bottom:22px', 'toggle'],
  ['grab', 'GRAB', 'KeyG', 'mid', 'right:104px;bottom:150px', 'tap'],
  ['head', 'HEAD', 'Digit6', 'mid', 'right:196px;bottom:110px', 'tap'],
  ['hands', 'HANDS', 'KeyH', 'mid', 'right:196px;bottom:198px'], // Simon Says: hands up (hold)
  // paint booth
  ['fill', 'FILL', 'KeyF', 'mid', 'right:24px;bottom:118px', 'tap'],
  ['brush', 'BRUSH', 'KeyB', 'mid', 'right:104px;bottom:150px', 'tap'],
  ['spinL', '⟲', 'KeyQ', 'mid', 'right:196px;bottom:22px'],
  ['spinR', '⟳', 'KeyE', 'mid', 'right:112px;bottom:56px'],
];
const BAR_BTNS = [
  ['menu', 'MENU', 'Tab', 'tap'],
  ['ready', 'READY', 'Enter', 'tap'],
  ['paint', 'PAINT', 'KeyP', 'tap'],
  ['light', 'LIGHT', 'KeyF', 'tap'],
  ['radar', 'RADAR', 'KeyR', 'tap'],
  ['freeze', 'FREEZE', 'KeyX', 'tap'],
  ['grenade', 'GRENADE', 'KeyT', 'tap'],
  ['cloak', 'CLOAK', 'KeyV', 'tap'],
  ['mic', 'MIC', 'KeyM', 'tap'],
  ['admin', 'ADMIN', 'KeyO', 'tap'],
];

export class TouchControls {
  // onLook(dx, dy) turns the view by that many radians
  constructor(onLook) {
    this.onLook = onLook;
    this.enabled = false;
    this.mx = 0; this.my = 0;   // joystick, -1..1 (my < 0 = forward)
    this.trigger = false;       // "mouse button" held
    this.aim = null;            // { x, y } in normalized device coords while tapping a menu / painting
    this.pointerMode = false;   // menu / shop / paint open: touches on the right side click where they land
    this.crouch = false;
    this.stick = null;          // { id, x, y }
    this.looks = new Map();     // pointerId -> { x, y, t, sx, sy, aimed }
    this.btns = {};

    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    const el = this.el = document.createElement('div');
    el.id = 'touch';
    el.innerHTML = '<div class="stick"><i></i></div><div class="hint">drag to<br>move</div><div class="bar"></div>';
    document.body.appendChild(el);
    this.stickEl = el.querySelector('.stick');
    this.knob = this.stickEl.firstChild;
    this.hint = el.querySelector('.hint');

    for (const [id, label, code, cls, pos, kind] of MAIN_BTNS) {
      const b = document.createElement('div');
      b.className = 'btn ' + cls;
      b.style.cssText = pos;
      b.textContent = label;
      el.appendChild(b);
      this.bindButton(b, id, code, kind || 'hold');
    }
    const bar = el.querySelector('.bar');
    for (const [id, label, code, kind] of BAR_BTNS) {
      const b = document.createElement('div');
      b.className = 'btn';
      b.textContent = label;
      bar.appendChild(b);
      this.bindButton(b, id, code, kind);
    }

    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', (e) => this.up(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    this.rotate = document.createElement('div');
    this.rotate.id = 'rotate';
    this.rotate.textContent = 'Turn your device sideways to play';
    document.body.appendChild(this.rotate);
    const checkRotate = () => this.rotate.classList.toggle('on', this.enabled && innerHeight > innerWidth * 1.1);
    addEventListener('resize', checkRotate);
    this.checkRotate = checkRotate;
  }

  key(type, code) {
    window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  }

  bindButton(b, id, code, kind) {
    this.btns[id] = b;
    let pid = null;
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      pid = e.pointerId;
      try { b.setPointerCapture(pid); } catch { /* ignore */ }
      b.classList.add('down');
      if (navigator.vibrate) navigator.vibrate(8);
      if (id === 'act') { this.trigger = true; return; }
      if (kind === 'toggle') {
        this.crouch = !this.crouch;
        b.classList.toggle('lit', this.crouch);
        this.key(this.crouch ? 'keydown' : 'keyup', code);
        return;
      }
      this.key('keydown', code);
      if (kind === 'tap') setTimeout(() => this.key('keyup', code), 150);
    });
    const release = (e) => {
      if (e.pointerId !== pid) return;
      e.stopPropagation();
      pid = null;
      b.classList.remove('down');
      if (id === 'act') { this.trigger = false; return; }
      if (kind === 'hold') this.key('keyup', code);
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
  }

  setEnabled(on) {
    this.enabled = on;
    this.el.classList.toggle('on', on);
    if (!on) this.reset();
    this.checkRotate();
  }

  reset() {
    this.stick = null; this.mx = 0; this.my = 0;
    this.stickEl.style.display = 'none';
    this.looks.clear();
    this.trigger = false; this.aim = null;
    for (const code of ['Space', 'ShiftLeft', 'KeyQ', 'KeyE']) this.key('keyup', code);
    for (const b of Object.values(this.btns)) b.classList.remove('down');
  }

  toNdc(x, y) { return { x: (x / innerWidth) * 2 - 1, y: -(y / innerHeight) * 2 + 1 }; }

  down(e) {
    e.preventDefault();
    try { this.el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const left = e.clientX < innerWidth * 0.4;
    if (left && !this.stick && !this.pointerMode) {
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.stickEl.style.display = 'block';
      this.stickEl.style.left = e.clientX + 'px';
      this.stickEl.style.top = e.clientY + 'px';
      this.knob.style.transform = '';
      this.hint.style.display = 'none';
      return;
    }
    const l = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), aimed: false };
    this.looks.set(e.pointerId, l);
    // menus and the paint booth: the finger is the mouse pointer
    if (this.pointerMode) { l.aimed = true; this.aim = this.toNdc(e.clientX, e.clientY); this.trigger = true; }
  }

  move(e) {
    if (this.stick && e.pointerId === this.stick.id) {
      let dx = e.clientX - this.stick.x, dy = e.clientY - this.stick.y;
      const d = Math.hypot(dx, dy), R = 50;
      if (d > R) { dx *= R / d; dy *= R / d; }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.mx = dx / R; this.my = dy / R;
      return;
    }
    const l = this.looks.get(e.pointerId);
    if (!l) return;
    if (l.aimed) { this.aim = this.toNdc(e.clientX, e.clientY); return; }
    this.onLook((e.clientX - l.x) * LOOK_SPEED, (e.clientY - l.y) * LOOK_SPEED);
    l.x = e.clientX; l.y = e.clientY;
  }

  up(e) {
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = null; this.mx = 0; this.my = 0;
      this.stickEl.style.display = 'none';
      return;
    }
    const l = this.looks.get(e.pointerId);
    if (!l) return;
    this.looks.delete(e.pointerId);
    if (l.aimed) {
      // let the game see the press for at least one frame, then let go
      setTimeout(() => { if (![...this.looks.values()].some((o) => o.aimed)) { this.trigger = false; this.aim = null; } }, 50);
      return;
    }
    // a quick tap while playing = a click (catch / use) straight ahead
    if (performance.now() - l.t < TAP_MS && Math.hypot(e.clientX - l.sx, e.clientY - l.sy) < TAP_PX) {
      this.trigger = true;
      setTimeout(() => { this.trigger = false; }, 60);
    }
  }

  // Called every frame: which buttons make sense right now.
  // s = { paint, shop, menu, menuAllowed, role, gear: Set, escape, flashOn, hunt }
  update(s) {
    if (!this.enabled) return;
    this.pointerMode = s.paint || s.shop || s.menu;
    const show = (id, on) => this.btns[id].classList.toggle('hide', !on);
    const playing = !this.pointerMode;
    show('jump', playing);
    show('act', playing && s.role === 'monster');
    show('sprint', playing && s.speed);
    show('crouch', playing);
    show('grab', playing && s.canGrab);
    this.btns.grab.textContent = s.holding ? 'THROW' : 'GRAB';
    show('head', playing && s.holding);
    show('hands', playing && s.simon);
    show('fill', s.paint); show('brush', s.paint); show('spinL', s.paint); show('spinR', s.paint);
    show('menu', s.menu || s.menuAllowed);
    show('ready', s.shop);
    show('paint', s.paint || (playing && (s.role === 'hider' || s.role === 'lobby')));
    this.btns.paint.textContent = s.paint ? 'DONE' : 'PAINT';
    show('light', playing && s.flash);
    this.btns.light.classList.toggle('lit', !!s.flashOn);
    show('radar', playing && s.gear.has('radar'));
    show('freeze', playing && s.gear.has('freeze'));
    show('grenade', playing && s.gear.has('grenade'));
    show('cloak', playing && s.gear.has('cloak'));
    show('mic', s.voice);
    show('admin', !!s.admin);
    this.btns.mic.classList.toggle('lit', !!s.micOn);
    if (this.pointerMode && this.crouch) { this.crouch = false; this.btns.crouch.classList.remove('lit'); this.key('keyup', 'KeyC'); }
  }
}
