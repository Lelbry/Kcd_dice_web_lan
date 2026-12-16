export class Net {
  constructor(url, handlers = {}) {
    this.url = url;
    this.handlers = handlers;
    this.ws = null;
    this.backoff = 500;
    this.alive = true;
    this.opened = false;
  }

  connect() {
    if (!this.alive) return;
    let ws;
    try {
      ws = new WebSocket(this.url);
      this.ws = ws;
    } catch {
      this._retry();
      return;
    }

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.backoff = 500;
      this.opened = true;
      this._call('onOpen');
    });

    ws.addEventListener('message', (e) => {
      if (this.ws !== ws) return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (!msg || typeof msg.type !== 'string') return;
      switch (msg.type) {
        case 'state':
          this._call('onState', msg.payload);
          break;
        case 'event':
          this._call('onEvent', msg.payload);
          break;
        case 'error':
          this._call('onError', msg.payload);
          break;
        case 'ping':
          this.send({ type: 'pong' });
          break;
        case 'lobby_info':
          this._call('onLobbyInfo', msg.payload);
          break;
      }
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      const wasOpen = this.opened;
      this.opened = false;
      this._call('onClose', wasOpen);
      this._retry();
    });

    ws.addEventListener('error', () => {
      try { ws.close(); } catch {}
    });
  }

  _call(name, arg) {
    const fn = this.handlers[name];
    if (fn) fn(arg);
  }

  _retry() {
    if (!this.alive) return;
    setTimeout(() => this.connect(), this.backoff);
    this.backoff = Math.min(this.backoff * 2, 5000);
  }

  send(msg) {
    if (!!this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  close() {
    this.alive = false;
    try { if (this.ws) this.ws.close(); } catch {}
  }

  reconnect() {
    const old = this.ws;
    this.ws = null;
    this.opened = false;
    try { if (old) old.close(); } catch {}
    this.backoff = 500;
    this.connect();
  }

  isOpen() {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }
}
