// A PeerJS játék által használt részét valósítja meg a saját szerveren át (WebSocket).
// Mivel window.Peer már létezik, a játék nem tölti be a PeerJS-t.
(() => {
  class Emitter {
    constructor() { this.handlers = {}; }
    on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
    emit(ev, arg) { for (const fn of this.handlers[ev] || []) fn(arg); }
  }

  class Conn extends Emitter {
    constructor(owner, id) { super(); this.owner = owner; this.peer = id; this.open = false; }
    send(data) { if (this.open) this.owner._tx({ t: 'data', to: this.peer, data }); }
    close() { this.owner._tx({ t: 'close', to: this.peer }); this._closed(); }
    _closed() {
      if (this.owner.conns.get(this.peer) !== this) return;
      this.owner.conns.delete(this.peer);
      this.open = false;
      this.emit('close');
    }
  }

  window.Peer = class Peer extends Emitter {
    constructor(id) {
      super();
      this.id = id;
      this.conns = new Map();
      this.destroyed = false;
      this.disconnected = false;
      this._start();
    }
    _start() {
      const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
      const ws = this.ws = new WebSocket(url);
      let opened = false;
      ws.onopen = () => this._tx({ t: 'register', id: this.id });
      ws.onmessage = e => {
        if (this.ws !== ws || this.destroyed) return;
        const m = JSON.parse(e.data);
        const c = this.conns.get(m.from);
        if (m.t === 'open') { opened = true; this.id = m.id; this.emit('open', m.id); }
        else if (m.t === 'error') { this.emit('error', { type: m.type }); if (m.type === 'unavailable-id') ws.close(); }
        else if (m.t === 'connection') {
          const n = new Conn(this, m.from);
          this.conns.set(m.from, n);
          this.emit('connection', n);
          n.open = true;
          n.emit('open');
        }
        else if (m.t === 'connected' && c) { c.open = true; c.emit('open'); }
        else if (m.t === 'data' && c) c.emit('data', m.data);
        else if (m.t === 'close' && c) c._closed();
      };
      ws.onclose = () => {
        if (this.ws !== ws || this.destroyed) return;
        this.disconnected = true;
        for (const c of [...this.conns.values()]) c._closed();
        if (!opened) this.emit('error', { type: 'network' });
        this.emit('disconnected');
      };
    }
    _tx(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
    connect(id) {
      const c = new Conn(this, id);
      this.conns.set(id, c);
      this._tx({ t: 'connect', to: id });
      return c;
    }
    reconnect() { if (!this.destroyed && this.disconnected) { this.disconnected = false; this._start(); } }
    destroy() { this.destroyed = true; this.ws.close(); }
  };
})();
