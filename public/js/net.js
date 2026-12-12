// WebSocket connection to the game server (same host that served the page).
export class Net {
  constructor() {
    this.handlers = {};
    this.ws = null;
  }

  connect(makeHello) {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => this.send(makeHello());
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      const fn = this.handlers[m.t];
      if (fn) fn(m);
    };
    ws.onclose = () => {
      if (this.stopped) return; // banned: don't come back
      if (this.handlers.close) this.handlers.close();
      setTimeout(() => this.connect(makeHello), 2000);
    };
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  on(type, fn) {
    this.handlers[type] = fn;
  }
}
