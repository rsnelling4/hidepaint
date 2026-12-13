// Synthesized sound: effects, 3D positional footsteps/growls, and ambience
// (wind, birdsong by day, crickets at dusk). No audio files needed.
export class Sfx {
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.ctx.destination);
    this.startWind();
    this.nextAmbient = 0;
  }

  tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, delay = 0, out = null } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out || this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noiseBuffer() {
    if (this._noise) return this._noise;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noise = buf;
    return buf;
  }

  startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.035;
    lfo.connect(lfoGain).connect(g.gain);
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    lfo.start();
  }

  // A short noise burst (footstep) placed in 3D space.
  thud(x, y, z, { vol = 0.4, freq = 300, ref = 1.5 } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const bp = ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(bp).connect(g).connect(this.panner(x, y, z, ref));
    src.start(t, Math.random() * 1.5, 0.2);
  }

  panner(x, y, z, ref = 1.5) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = 1.3;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    p.connect(this.master);
    return p;
  }

  growl(x, y, z) {
    if (!this.ctx) return;
    const out = this.panner(x, y, z, 4);
    this.tone(95, 1.1, { type: 'sawtooth', vol: 0.4, slide: -40, out });
    this.tone(70, 1.1, { type: 'square', vol: 0.15, slide: -25, out });
  }

  // Keep the listener in sync with the player's head.
  setListener(pos, fwd) {
    const l = this.ctx && this.ctx.listener;
    if (!l) return;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
  }

  // Birds by day, crickets at dusk. Call every frame.
  ambient(nowMs, dusk) {
    if (!this.ctx || nowMs < this.nextAmbient) return;
    if (Math.random() > dusk) {
      const f = 2200 + Math.random() * 1800;
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) this.tone(f + Math.random() * 300, 0.09, { vol: 0.035, slide: (Math.random() - 0.3) * 900, delay: i * 0.13 });
      this.nextAmbient = nowMs + 2500 + Math.random() * 5000;
    } else {
      for (let i = 0; i < 6; i++) this.tone(4300, 0.03, { type: 'triangle', vol: 0.02, delay: i * 0.055 });
      this.nextAmbient = nowMs + 700 + Math.random() * 1400;
    }
  }

  ping() { // sonar: a ping and two fading echoes
    this.tone(1250, 0.9, { vol: 0.3, slide: -150 });
    this.tone(1250, 0.7, { vol: 0.1, slide: -150, delay: 0.45 });
    this.tone(1250, 0.6, { vol: 0.04, slide: -150, delay: 0.9 });
  }
  blip() { this.tone(1800, 0.08, { type: 'square', vol: 0.06 }); }
  click() { this.tone(2400, 0.025, { type: 'square', vol: 0.08 }); this.tone(900, 0.03, { type: 'square', vol: 0.05, delay: 0.03 }); }
  distantPing() { this.tone(1250, 0.6, { vol: 0.08, slide: -150 }); }
  bonus() { [784, 1047, 1319].forEach((f, i) => this.tone(f, 0.18, { vol: 0.16, delay: i * 0.08 })); }
  roar() { this.tone(110, 1.3, { type: 'sawtooth', vol: 0.35, slide: -60 }); this.tone(82, 1.3, { type: 'square', vol: 0.12, slide: -40 }); }
  heartbeat(v) { this.tone(60, 0.15, { vol: 0.6 * v }); this.tone(52, 0.15, { vol: 0.45 * v, delay: 0.18 }); }
  beep() { this.tone(660, 0.12, { type: 'square', vol: 0.12 }); }
  caught() { this.tone(320, 0.6, { type: 'sawtooth', vol: 0.3, slide: -220 }); }
  // a body part pops off: cartoon "pop" + a fabric rip
  rip(x, y, z) {
    this.thud(x, y, z, { vol: 0.7, freq: 160, ref: 2.5 });
    this.tone(900, 0.09, { type: 'square', vol: 0.12, slide: -650 });
    this.tone(1400, 0.22, { type: 'sawtooth', vol: 0.07, slide: -1100, delay: 0.04 });
  }
  swipe() { this.tone(500, 0.12, { type: 'triangle', vol: 0.15, slide: -300 }); }
  pick() { this.tone(1200, 0.07, { vol: 0.12 }); }
  grab() { this.tone(300, 0.1, { type: 'triangle', vol: 0.2, slide: 250 }); }
  drop() { this.tone(420, 0.12, { type: 'triangle', vol: 0.18, slide: -250 }); }
  step() { this.tone(110, 0.06, { type: 'triangle', vol: 0.05 }); }
  coin() { this.tone(1568, 0.07, { type: 'square', vol: 0.06 }); this.tone(2093, 0.12, { type: 'square', vol: 0.06, delay: 0.07 }); }
  buy() { [880, 1320].forEach((f, i) => this.tone(f, 0.1, { type: 'triangle', vol: 0.18, delay: i * 0.07 })); }
  deny() { this.tone(180, 0.18, { type: 'square', vol: 0.1 }); }
  zap() { this.tone(2400, 0.35, { type: 'sawtooth', vol: 0.12, slide: -1900 }); }
  freeze() { this.tone(1900, 0.5, { vol: 0.15, slide: 900 }); this.tone(2600, 0.4, { type: 'triangle', vol: 0.08, delay: 0.1 }); }
  cloak() { this.tone(600, 0.6, { vol: 0.12, slide: -450 }); }
  bang(x, y, z) { this.thud(x, y, z, { vol: 1, freq: 90, ref: 6 }); this.tone(3000, 0.6, { type: 'sawtooth', vol: 0.05, slide: -2600 }); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, { vol: 0.2, delay: i * 0.12 })); }

  // ---- the Backrooms
  // The fluorescent hum: mains drone + an electric buzz, on while you're down there.
  hum(on) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && !this._hum) {
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      g.connect(this.master);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 60;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 360;
      const g1 = ctx.createGain(); g1.gain.value = 0.3;
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 120;
      const g2 = ctx.createGain(); g2.gain.value = 0.3;
      const n = ctx.createBufferSource(); n.buffer = this.noiseBuffer(); n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 5;
      const g3 = ctx.createGain(); g3.gain.value = 0.12;
      o1.connect(lp).connect(g1).connect(g);
      o2.connect(g2).connect(g);
      n.connect(bp).connect(g3).connect(g);
      o1.start(); o2.start(); n.start();
      g.gain.setTargetAtTime(0.1, ctx.currentTime, 0.6);
      this._hum = { g, nodes: [o1, o2, n] };
    } else if (!on && this._hum) {
      const h = this._hum;
      this._hum = null;
      h.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
      setTimeout(() => h.nodes.forEach((x) => { try { x.stop(); } catch { /* ignore */ } }), 1500);
    }
  }
  // A running chainsaw. key: whose; pos: where (none = your own, not placed in 3D).
  sawLoop(key, on, pos) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this._saws) this._saws = new Map();
    let s = this._saws.get(key);
    if (on && !s) {
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      const pan = pos ? this.panner(pos.x, pos.y, pos.z, 2) : null;
      g.connect(pan || this.master);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 118;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 23;
      const lg = ctx.createGain(); lg.gain.value = 16;
      lfo.connect(lg).connect(o.frequency);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
      const n = ctx.createBufferSource(); n.buffer = this.noiseBuffer(); n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 2;
      const gn = ctx.createGain(); gn.gain.value = 0.3;
      o.connect(lp).connect(g);
      n.connect(bp).connect(gn).connect(g);
      o.start(); lfo.start(); n.start();
      g.gain.setTargetAtTime(pos ? 0.3 : 0.1, ctx.currentTime, 0.05);
      s = { g, pan, nodes: [o, lfo, n] };
      this._saws.set(key, s);
    } else if (!on && s) {
      this._saws.delete(key);
      s.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      setTimeout(() => s.nodes.forEach((x) => { try { x.stop(); } catch { /* ignore */ } }), 400);
      return;
    }
    if (s && s.pan && pos) {
      if (s.pan.positionX) { s.pan.positionX.value = pos.x; s.pan.positionY.value = pos.y; s.pan.positionZ.value = pos.z; }
      else s.pan.setPosition(pos.x, pos.y, pos.z);
    }
  }
  humLevel(v) { if (this._hum) this._hum.g.gain.setTargetAtTime(0.1 * v, this.ctx.currentTime, 0.03); }
  chime(x, y, z, f) { // a key, calling out
    if (!this.ctx) return;
    const out = this.panner(x, y, z, 2.5);
    this.tone(f, 0.6, { vol: 0.22, out });
    this.tone(f * 1.5, 0.7, { vol: 0.1, delay: 0.14, out });
  }
  alarm(x, y, z) { // tripwire bell
    if (!this.ctx) return;
    const out = this.panner(x, y, z, 6);
    for (let i = 0; i < 16; i++) this.tone(i % 2 ? 1180 : 1520, 0.13, { type: 'square', vol: 0.2, delay: i * 0.15, out });
  }
  screech(x, y, z) { // it has seen you
    if (!this.ctx) return;
    const out = this.panner(x, y, z, 6);
    this.tone(980, 0.9, { type: 'sawtooth', vol: 0.32, slide: -560, out });
    this.tone(1420, 0.8, { type: 'square', vol: 0.1, slide: -800, delay: 0.05, out });
    this.tone(72, 1.1, { type: 'sawtooth', vol: 0.4, slide: -30, out });
  }
  squelch() { this.tone(170, 0.12, { type: 'triangle', vol: 0.12, slide: -80 }); this.tone(640, 0.07, { vol: 0.05, slide: -320, delay: 0.03 }); }
  fall(x, y, z) {
    if (!this.ctx) return;
    const out = this.panner(x, y, z, 3);
    this.tone(520, 1.1, { type: 'sawtooth', vol: 0.16, slide: -480, out });
    this.tone(90, 1.2, { vol: 0.3, slide: -50, delay: 0.4, out });
  }
  unlock(x, y, z) { // a heavy door grinding open somewhere
    if (!this.ctx) return;
    this.thud(x, y, z, { vol: 1, freq: 240, ref: 6 });
    this.tone(160, 1.2, { type: 'sawtooth', vol: 0.12, slide: -60, delay: 0.1, out: this.panner(x, y, z, 6) });
  }
}
