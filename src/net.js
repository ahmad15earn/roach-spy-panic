// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — PeerJS transport wrapper (host-authoritative rooms).
// No game rules live here; it only opens/closes data connections, sends JSON
// safely (with bufferedAmount guards) and normalizes errors for the UI.
// ---------------------------------------------------------------------------
import Peer from 'peerjs';
import { PROTOCOL_PREFIX } from './config.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HOST_BUFFER_LIMIT = 96 * 1024;
const GUEST_BUFFER_LIMIT = 64 * 1024;

export function roomPeerId(code) {
  return `${PROTOCOL_PREFIX}${String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim()}`;
}

export function isPeerSupported() {
  if (typeof window === 'undefined') return false;
  return !!(window.RTCPeerConnection || window.webkitRTCPeerConnection);
}

export function randomRoomCode(rng = Math.random) {
  let out = '';
  for (let i = 0; i < 5; i++) out += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length) % CODE_CHARS.length];
  return out;
}

const ERROR_TEXT = {
  NO_ROOM: { title: 'No roach nest found', message: 'No room with that code is open. Double-check the 5 letters and try again.', retryable: true },
  ROOM_FULL: { title: 'Nest is full', message: 'That room already has 6 roaches squeezed in. Ask them to free a spot!', retryable: true },
  ROOM_STARTED: { title: 'Round in progress', message: 'That room already started playing. Wait for the next match or start your own!', retryable: true },
  NETWORK: { title: 'Connection hiccup', message: 'We couldn’t reach the matchmaking server. Check your internet and try again.', retryable: true },
  SERVER: { title: 'Server is napping', message: 'The matchmaking service isn’t responding right now. Try again in a moment.', retryable: true },
  BROWSER: { title: 'Browser not supported', message: 'This browser can’t do WebRTC multiplayer. Try Chrome, Edge, Firefox or Safari.', retryable: false },
  TIMEOUT: { title: 'Taking too long', message: 'The connection timed out. A strict Wi‑Fi or firewall may be blocking peer-to-peer play — try another network.', retryable: true },
  ID_TAKEN: { title: 'Room code clash', message: 'That room code is already taken. We tried a fresh one — give it another go.', retryable: true },
  HOST_LEFT: { title: 'Host left the nest', message: 'The host closed the room, so this match has ended.', retryable: false },
  CONNECTION_LOST: { title: 'Dropped out', message: 'The connection to the host was lost. You can try rejoining with the same room code.', retryable: true },
  DISCONNECTED: { title: 'You went offline', message: 'Your connection dropped. Reconnect to Wi‑Fi and try again.', retryable: true },
  UNKNOWN: { title: 'Something went sideways', message: 'An unexpected network error happened. Give it another shot.', retryable: true },
};

/** Map PeerJS errors / our errors / strings to { code, title, message, retryable }. */
export function describeNetError(err) {
  let code = 'UNKNOWN';
  const type = err && (err.type || err.code);
  if (err && typeof err === 'object' && ERROR_TEXT[type]) code = type;
  else if (type === 'peer-unavailable') code = 'NO_ROOM';
  else if (type === 'network' || type === 'socket-error' || type === 'socket-closed' || type === 'disconnected') code = 'NETWORK';
  else if (type === 'server-error' || type === 'ssl-unavailable' || type === 'unavailable-id' || type === 'invalid-id' || type === 'invalid-key') code = type === 'unavailable-id' ? 'ID_TAKEN' : 'SERVER';
  else if (type === 'browser-incompatible') code = 'BROWSER';
  else if (type === 'webrtc') code = 'NETWORK';
  const base = ERROR_TEXT[code] || ERROR_TEXT.UNKNOWN;
  // Keep friendly copy for well-known codes; append raw detail only for UNKNOWN.
  const detail = code === 'UNKNOWN' && err && err.message ? ` (${String(err.message).slice(0, 90)})` : '';
  return { code, title: base.title, message: base.message + detail, retryable: base.retryable };
}

function makeError(code, msg) {
  const e = new Error(msg || ERROR_TEXT[code]?.title || code);
  e.code = code;
  return e;
}
function buffered(conn) {
  const dc = conn && conn.dataChannel;
  return dc && typeof dc.bufferedAmount === 'number' ? dc.bufferedAmount : 0;
}
function safeSend(conn, obj, limit) {
  if (!conn || !conn.open) return false;
  try {
    if (buffered(conn) > limit) return false;
    conn.send(obj);
    return true;
  } catch {
    return false;
  }
}
function safeClose(conn) { try { conn && conn.close && conn.close(); } catch { /* ignore */ } }

// ===========================================================================
// HOST
// ===========================================================================
export class HostNet {
  /**
   * handlers: { onConnection(peerId), onData(peerId, data), onDisconnect(peerId, reason), onError(info), onOpen(code) }
   * opts: { PeerImpl, debug, peerOptions, timeoutMs, preferredCode, rng }
   */
  constructor(handlers = {}, opts = {}) {
    this.handlers = handlers;
    this.opts = opts;
    this.PeerImpl = opts.PeerImpl || Peer;
    this.conns = new Map();   // peerId -> { conn, open }
    this.pending = new Map(); // peerId -> { conn, buffer, finalized, closed }
    this.peer = null;
    this._code = null;
    this._open = false;
    this._destroyed = false;
    this._openPromise = null;
    this._usedCodes = new Set();
    this._clock = null;
    this._disconnectRetried = false;
  }

  get code() { return this._code; }
  get peerId() { return this._code ? roomPeerId(this._code) : null; }
  get open() { return this._open && !this._destroyed; }
  get debugState() {
    return { code: this._code, open: this.open, peers: [...this.conns.keys()], pending: [...this.pending.keys()], destroyed: this._destroyed };
  }

  _peerOptions() {
    const o = { debug: this.opts.debug ?? 2, ...(this.opts.peerOptions || {}) };
    return o;
  }

  /** Open a room; resolves with the 5-char room code once listening. */
  openRoom(preferredCode = null) {
    if (this._openPromise) return this._openPromise;
    this._openPromise = this._openWithRetry(preferredCode).catch((err) => {
      this._openPromise = null;
      throw err;
    });
    return this._openPromise;
  }

  async _openWithRetry(preferredCode) {
    let preferred = preferredCode ? String(preferredCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) : null;
    let lastErr = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (this._destroyed) throw makeError('UNKNOWN', 'destroyed');
      let code;
      if (preferred) { code = preferred; preferred = null; }
      else {
        code = randomRoomCode(this.opts.rng || Math.random);
        let guard = 0;
        while (this._usedCodes.has(code) && guard++ < 20) code = randomRoomCode(this.opts.rng || Math.random);
      }
      this._usedCodes.add(code);
      try {
        const peer = await this._createPeer(code);
        if (this._destroyed) { try { peer.destroy(); } catch { /* ignore */ } throw makeError('UNKNOWN', 'destroyed'); }
        this.peer = peer;
        this._code = code;
        this._open = true;
        this._disconnectRetried = false;
        if (typeof this.handlers.onOpen === 'function') this.handlers.onOpen(code);
        return code;
      } catch (err) {
        lastErr = err;
        const c = err && err.code;
        if (c === 'ID_TAKEN') continue; // retry with a fresh code
        if (c === 'TIMEOUT' && attempt < 1) continue; // one retry on flaky socket
        throw err;
      }
    }
    throw lastErr || makeError('ID_TAKEN');
  }

  _createPeer(code) {
    return new Promise((resolve, reject) => {
      const peerId = roomPeerId(code);
      let peer;
      try {
        peer = new this.PeerImpl(peerId, this._peerOptions());
      } catch (err) {
        reject(makeError('BROWSER', String(err?.message || err)));
        return;
      }
      let settled = false;
      const timeoutMs = this.opts.timeoutMs ?? 15000;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        try { peer.destroy && peer.destroy(); } catch { /* ignore */ }
        reject(makeError('TIMEOUT'));
      }, timeoutMs);
      const onOpen = () => {
        if (settled) return;
        settled = true; clearTimeout(timer); cleanup();
        resolve(peer);
      };
      const onError = (err) => {
        if (settled) return;
        settled = true; clearTimeout(timer); cleanup();
        try { peer.destroy && peer.destroy(); } catch { /* ignore */ }
        const d = describeNetError(err);
        reject(makeError(d.code === 'NO_ROOM' ? 'UNKNOWN' : d.code, d.message));
      };
      const onConn = (conn) => this._attach(conn);
      // Keep a permanent connection handler so guests arriving later are accepted.
      const cleanup = () => {
        if (peer.off) { peer.off('open', onOpen); peer.off('error', onError); }
      };
      peer.on('open', onOpen);
      peer.on('error', onError);
      peer.on('connection', onConn);
      peer.on('disconnected', () => {
        if (this._destroyed || !this._open) return;
        if (!this._disconnectRetried) {
          this._disconnectRetried = true;
          try { peer.reconnect && peer.reconnect(); } catch { /* ignore */ }
          setTimeout(() => this._handleDisconnect(peer), 2500);
        }
      });
      peer.on('close', () => {
        if (!this._destroyed && this._open) {
          this._open = false;
          this._emitError(makeError('DISCONNECTED'));
        }
      });
    });
  }

  _handleDisconnect(peer) {
    if (this._destroyed || !peer || peer !== this.peer) return;
    if (peer.disconnected && !peer.destroyed) {
      this._open = false;
      this._emitError(makeError('NETWORK'));
    }
  }

  _emitError(err) {
    if (this._destroyed) return;
    const info = err && err.code && ERROR_TEXT[err.code] ? { code: err.code, ...ERROR_TEXT[err.code] } : describeNetError(err);
    if (typeof this.handlers.onError === 'function') this.handlers.onError(info);
  }

  _attach(conn) {
    if (this._destroyed || !conn) { safeClose(conn); return; }
    const peerId = conn.peer;
    // Replace any existing connection from the same peer id.
    const existing = this.conns.get(peerId);
    if (existing) {
      this.conns.delete(peerId);
      safeClose(existing.conn);
      this._emitDisconnect(peerId, 'replaced');
    }
    const pend = this.pending.get(peerId);
    if (pend) { safeClose(pend.conn); this.pending.delete(peerId); }
    const entry = { conn, open: false, buffer: [], closed: false };
    this.pending.set(peerId, entry);
    const finalize = () => {
      if (entry.open || entry.closed || this._destroyed) return;
      if (this.pending.get(peerId) !== entry) return;
      this.pending.delete(peerId);
      entry.open = true;
      this.conns.set(peerId, entry);
      if (typeof this.handlers.onConnection === 'function') this.handlers.onConnection(peerId);
      const buf = entry.buffer.splice(0);
      for (const data of buf) {
        if (!this.conns.has(peerId) || this._destroyed) break;
        if (typeof this.handlers.onData === 'function') this.handlers.onData(peerId, data);
      }
    };
    conn.on('open', finalize);
    conn.on('data', (data) => {
      const live = this.conns.get(peerId);
      if (entry.open) {
        if (live !== entry) return; // stale replaced connection
        if (data && typeof data === 'object') {
          if (typeof this.handlers.onData === 'function') this.handlers.onData(peerId, data);
        }
      } else if (!entry.closed && this.pending.get(peerId) === entry) {
        if (data && typeof data === 'object') entry.buffer.push(data);
      }
    });
    conn.on('close', () => this._connClosed(peerId, entry, 'closed'));
    conn.on('error', () => this._connClosed(peerId, entry, 'connection-lost'));
    if (conn.open) setTimeout(finalize, 0);
  }

  _connClosed(peerId, entry, reason) {
    if (entry.closed) return;
    entry.closed = true;
    if (this.pending.get(peerId) === entry) this.pending.delete(peerId);
    const live = this.conns.get(peerId);
    if (live === entry) {
      this.conns.delete(peerId);
      this._emitDisconnect(peerId, reason);
    }
  }

  _emitDisconnect(peerId, reason) {
    if (this._destroyed) return;
    if (typeof this.handlers.onDisconnect === 'function') this.handlers.onDisconnect(peerId, reason);
  }

  _find(peerId) { return this.conns.get(peerId) || null; }

  send(peerId, obj) {
    const entry = this._find(peerId);
    if (!entry) return false;
    return safeSend(entry.conn, obj, this.opts.bufferLimit ?? HOST_BUFFER_LIMIT);
  }

  broadcast(obj) {
    let n = 0;
    for (const entry of this.conns.values()) {
      if (safeSend(entry.conn, obj, this.opts.bufferLimit ?? HOST_BUFFER_LIMIT)) n++;
    }
    return n;
  }

  has(peerId) { return this.conns.has(peerId); }
  peerIds() { return [...this.conns.keys()]; }

  closePeer(peerId, reason = 'kicked') {
    const entry = this.conns.get(peerId);
    if (!entry) return false;
    this.conns.delete(peerId);
    safeClose(entry.conn);
    this._emitDisconnect(peerId, reason);
    return true;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._open = false;
    this.conns.clear();
    this.pending.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
    }
    this.peer = null;
  }
}

// ===========================================================================
// GUEST
// ===========================================================================
export class GuestNet {
  /**
   * handlers: { onOpen(), onData(data), onClose(reason), onError(info), onReconnecting() }
   * opts: { PeerImpl, debug, peerOptions, timeoutMs }
   */
  constructor(handlers = {}, opts = {}) {
    this.handlers = handlers;
    this.opts = opts;
    this.PeerImpl = opts.PeerImpl || Peer;
    this.peer = null;
    this.conn = null;
    this._connected = false;
    this._destroyed = false;
    this._intentional = false;
    this._closeFired = false;
    this._reconnectTried = false;
    this._code = null;
    this._connectPromise = null;
  }

  get connected() { return this._connected && !this._destroyed; }
  get debugState() { return { connected: this.connected, code: this._code, destroyed: this._destroyed, peerOpen: !!(this.peer && this.peer.open) }; }

  connect(code) {
    if (this._connectPromise) return this._connectPromise;
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (clean.length !== 5) return Promise.reject(makeError('NO_ROOM', 'Room codes are exactly 5 characters.'));
    this._code = clean;
    this._connectPromise = this._doConnect(clean).catch((err) => {
      this._connectPromise = null;
      this._teardown();
      throw err;
    });
    return this._connectPromise;
  }

  _doConnect(code) {
    return new Promise((resolve, reject) => {
      if (!this.opts.PeerImpl && !isPeerSupported()) { reject(makeError('BROWSER')); return; }
      let peer;
      try {
        const id = this.opts.guestId; // optional for tests
        const o = { debug: this.opts.debug ?? 1, ...(this.opts.peerOptions || {}) };
        peer = id !== undefined ? new this.PeerImpl(id, o) : new this.PeerImpl(undefined, o);
      } catch (err) { reject(makeError('BROWSER', String(err?.message || err))); return; }
      this.peer = peer;
      let settled = false;
      const hostId = roomPeerId(code);
      const finish = (err) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (err) {
          try { peer.destroy && peer.destroy(); } catch { /* ignore */ }
          if (this.peer === peer) this.peer = null;
          reject(err);
        } else {
          this._connected = true;
          if (typeof this.handlers.onOpen === 'function') this.handlers.onOpen();
          resolve(true);
        }
      };
      const timer = setTimeout(() => finish(makeError('TIMEOUT')), this.opts.timeoutMs ?? 12000);

      const openConnection = () => {
        if (settled || this._destroyed) return;
        let conn;
        try {
          conn = peer.connect(hostId, { reliable: true, serialization: 'json', metadata: { v: 1 } });
        } catch (err) { finish(describeToError(err)); return; }
        this.conn = conn;
        const early = [];
        let opened = false;
        const onConnOpen = () => {
          if (settled || this._destroyed) return;
          opened = true;
          finish(null);
          // deliver any buffered data that raced ahead of open
          for (const d of early.splice(0)) this._deliver(d);
        };
        conn.on('open', onConnOpen);
        conn.on('data', (data) => {
          if (!opened) { if (data && typeof data === 'object') early.push(data); return; }
          this._deliver(data);
        });
        conn.on('close', () => {
          if (!opened) { if (!settled) finish(makeError('NO_ROOM')); return; }
          this._handleClose(this._intentional ? 'left' : 'host-left');
        });
        conn.on('error', () => {
          if (!opened) { if (!settled) finish(makeError('CONNECTION_LOST')); return; }
          this._handleClose(this._intentional ? 'left' : 'connection-lost');
        });
        if (conn.open) setTimeout(onConnOpen, 0);
      };

      peer.on('open', openConnection);
      peer.on('error', (err) => {
        if (this._destroyed) return;
        const info = describeNetError(err);
        if (!settled) {
          finish(makeError(info.code === 'ID_TAKEN' ? 'UNKNOWN' : info.code, info.message));
          return;
        }
        if (info.code === 'NO_ROOM' || info.code === 'HOST_LEFT') {
          // Host peer vanished after we connected
          this._handleClose('host-left');
        } else if (typeof this.handlers.onError === 'function') {
          this.handlers.onError(info);
        }
      });
      peer.on('disconnected', () => {
        if (this._destroyed || this._intentional) return;
        if (!this._reconnectTried) {
          this._reconnectTried = true;
          try { peer.reconnect && peer.reconnect(); } catch { /* ignore */ }
          setTimeout(() => {
            if (this._destroyed || this._intentional) return;
            if (peer.disconnected && !peer.destroyed) {
              if (typeof this.handlers.onError === 'function') this.handlers.onError(describeNetError({ type: 'disconnected' }));
              if (this._connected) this._handleClose('connection-lost');
            }
          }, 2500);
        }
      });
      peer.on('close', () => {
        if (this._destroyed || this._intentional) return;
        if (settled) this._handleClose('host-left');
        else if (!this._destroyed) finish(makeError('NETWORK'));
      });
    });
  }

  _deliver(data) {
    if (this._destroyed || !data || typeof data !== 'object') return;
    if (typeof this.handlers.onData === 'function') this.handlers.onData(data);
  }

  _handleClose(reason) {
    if (this._closeFired || this._intentional || this._destroyed) return;
    this._closeFired = true;
    const wasConnected = this._connected;
    this._connected = false;
    this._teardown();
    if (wasConnected && typeof this.handlers.onClose === 'function') this.handlers.onClose(reason);
  }

  _teardown() {
    const c = this.conn; this.conn = null;
    safeClose(c);
    const p = this.peer; this.peer = null;
    if (p) { try { p.destroy && p.destroy(); } catch { /* ignore */ } }
  }

  send(obj) {
    if (!this.conn || !this._connected) return false;
    return safeSend(this.conn, obj, this.opts.bufferLimit ?? GUEST_BUFFER_LIMIT);
  }

  /** Intentional close: no onData / onClose callbacks after this. */
  close(reason = 'left') {
    this._intentional = true;
    this._connected = false;
    this._closeFired = true;
    this._teardown();
    void reason;
  }

  destroy() {
    this._intentional = true;
    this._destroyed = true;
    this._connected = false;
    this._closeFired = true;
    this._teardown();
  }
}

function describeToError(err) {
  const d = describeNetError(err);
  return makeError(d.code === 'NO_ROOM' ? 'UNKNOWN' : d.code, d.message);
}
