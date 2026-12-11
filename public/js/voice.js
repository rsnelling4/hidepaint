// Voice chat: every player in the room is connected to every other player with
// a WebRTC audio link (peer to peer; the game server only passes the connection
// setup messages along). Each voice is played through a 3D panner placed at that
// player's head, so you hear people from where they are. main.js decides how
// loud each voice is (proximity during the hunt, everyone in the lobby).
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const MIC = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export class Voice {
  constructor(net, sfx) {
    this.net = net;
    this.sfx = sfx;
    this.peers = new Map(); // id -> peer
    this.track = null;      // my microphone track (null = listen only)
    this.muted = false;
    this.myId = null;
    this.state = 'off';     // off | asking | on | denied | unsupported
    this.buf = new Uint8Array(256);
  }

  get supported() { return !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }

  // Has the user already allowed the microphone (so asking won't show a prompt)?
  async alreadyAllowed() {
    try { return (await navigator.permissions.query({ name: 'microphone' })).state === 'granted'; } catch { return false; }
  }

  async startMic() {
    if (!this.supported) { this.state = 'unsupported'; return false; }
    if (this.track && this.track.readyState === 'live') return true;
    this.state = 'asking';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: MIC, video: false });
      this.track = stream.getAudioTracks()[0];
      this.track.enabled = !this.muted;
      for (const p of this.peers.values()) if (p.sender) p.sender.replaceTrack(this.track).catch(() => {});
      this.state = 'on';
      return true;
    } catch {
      this.state = 'denied';
      return false;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.track) this.track.enabled = !m;
  }

  // Keep one connection per other player. The lower id makes the offer.
  sync(myId, ids) {
    if (!this.supported) return;
    if (myId !== this.myId) { this.closeAll(); this.myId = myId; }
    if (!myId) return;
    const want = new Set(ids.filter((id) => id !== myId));
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.close(id);
    for (const id of want) if (!this.peers.has(id) && myId < id) this._offer(id);
  }

  closeAll() { for (const id of [...this.peers.keys()]) this.close(id); }

  close(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    try { p.pc.close(); } catch { /* ignore */ }
    if (p.el) { p.el.srcObject = null; }
    for (const n of [p.src, p.gain, p.pan, p.an]) if (n) try { n.disconnect(); } catch { /* ignore */ }
  }

  _new(id) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const p = { id, pc, sender: null, pending: [], level: 0 };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => { if (e.candidate) this.net.send({ t: 'rtc', to: id, data: { c: e.candidate.toJSON() } }); };
    pc.ontrack = (e) => this._play(p, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      // dropped: forget it; the next sync() reconnects (the lower id re-offers)
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (this.peers.get(id) === p) this.close(id);
      }
    };
    return p;
  }

  async _offer(id) {
    const p = this._new(id);
    const tr = p.pc.addTransceiver('audio', { direction: 'sendrecv' });
    p.sender = tr.sender;
    if (this.track) await p.sender.replaceTrack(this.track).catch(() => {});
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer());
      this.net.send({ t: 'rtc', to: id, data: { sdp: p.pc.localDescription.toJSON() } });
    } catch { this.close(id); }
  }

  async signal(from, data) {
    if (!this.supported || !this.myId || !data) return;
    try {
      if (data.sdp && data.sdp.type === 'offer') {
        this.close(from); // a fresh offer replaces any old link
        const p = this._new(from);
        await p.pc.setRemoteDescription(data.sdp);
        const tr = p.pc.getTransceivers()[0];
        if (tr) {
          tr.direction = 'sendrecv';
          p.sender = tr.sender;
          if (this.track) await p.sender.replaceTrack(this.track).catch(() => {});
        }
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        this.net.send({ t: 'rtc', to: from, data: { sdp: p.pc.localDescription.toJSON() } });
        this._flush(p);
      } else if (data.sdp && data.sdp.type === 'answer') {
        const p = this.peers.get(from);
        if (!p || p.pc.signalingState !== 'have-local-offer') return;
        await p.pc.setRemoteDescription(data.sdp);
        this._flush(p);
      } else if (data.c) {
        const p = this.peers.get(from);
        if (!p) return;
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.c).catch(() => {});
        else p.pending.push(data.c);
      }
    } catch { /* a bad message just means no voice from that player until the next reconnect */ }
  }

  _flush(p) {
    for (const c of p.pending) p.pc.addIceCandidate(c).catch(() => {});
    p.pending = [];
  }

  _play(p, stream) {
    const ctx = this.sfx.ctx;
    if (!ctx || p.src) return;
    // Chromium only feeds a remote stream into Web Audio if it is also attached to a media element.
    p.el = new Audio();
    p.el.muted = true;
    p.el.srcObject = stream;
    p.el.play().catch(() => {});
    p.src = ctx.createMediaStreamSource(stream);
    p.an = ctx.createAnalyser();
    p.an.fftSize = 256;
    p.gain = ctx.createGain();
    p.gain.gain.value = 0;
    p.pan = ctx.createPanner();
    p.pan.panningModel = 'HRTF';
    p.pan.distanceModel = 'inverse';
    p.pan.refDistance = 2.5;
    p.pan.rolloffFactor = 1;
    p.src.connect(p.an);
    p.src.connect(p.gain).connect(p.pan).connect(ctx.destination);
  }

  // info(id) -> {x, y, z, vol} or null. Call every frame.
  update(info) {
    const ctx = this.sfx.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const p of this.peers.values()) {
      if (!p.gain) continue;
      const i = info(p.id);
      const vol = i ? i.vol : 0;
      p.gain.gain.setTargetAtTime(vol, t, 0.08);
      if (i) {
        if (p.pan.positionX) { p.pan.positionX.setTargetAtTime(i.x, t, 0.05); p.pan.positionY.setTargetAtTime(i.y, t, 0.05); p.pan.positionZ.setTargetAtTime(i.z, t, 0.05); }
        else p.pan.setPosition(i.x, i.y, i.z);
      }
      // speaking level, for the speech bubble over their head
      p.an.getByteTimeDomainData(this.buf);
      let sum = 0;
      for (let k = 0; k < this.buf.length; k++) { const v = (this.buf[k] - 128) / 128; sum += v * v; }
      const rms = Math.sqrt(sum / this.buf.length);
      p.level += ((rms > 0.02 && vol > 0.05 ? 1 : 0) - p.level) * 0.2;
    }
  }

  speaking(id) { const p = this.peers.get(id); return !!p && p.level > 0.3; }
  connectedCount() { let n = 0; for (const p of this.peers.values()) if (p.pc.connectionState === 'connected') n++; return n; }
}
