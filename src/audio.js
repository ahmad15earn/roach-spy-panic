// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — fully synthesized WebAudio (no audio files at all).
// Sneaky heist-game-show music with dynamic intensity + dozens of comic SFX.
// ---------------------------------------------------------------------------
const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
function hz(name) {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  if (!m) return 440;
  return 440 * Math.pow(2, (NOTE[m[1]] + (Number(m[2]) - 4) * 12 - 9) / 12);
}

const MUSIC = {
  menu: { bpm: 92, bass: ['A2', null, 'A2', null, 'C3', null, 'B2', null, 'A2', null, 'E2', null, 'G2', null, 'E2', null], arp: 'A3 C4 E4 D4 A3 C4 E4 G4 A3 C4 E4 D4 F4 E4 C4 B3', drums: 0, pluck: 0.75 },
  search: { bpm: 106, bass: ['A2', null, 'A2', 'E3', null, 'A2', 'C3', null, 'A2', null, 'A2', 'G2', null, 'E2', 'G2', null], arp: 'A3 C4 E4 D4 A3 C4 E4 G4 A3 C4 E4 D4 F4 E4 C4 B3', drums: 1, pluck: 0.55 },
  hot: { bpm: 124, bass: ['A2', 'A2', 'A2', 'E3', 'A2', 'A2', 'C3', 'D3', 'A2', 'A2', 'A2', 'G2', 'E2', 'E2', 'G2', 'B2'], arp: 'A4 C5 E5 D5 A4 C5 E5 G5 A4 C5 E5 D5 F5 E5 C5 B4', drums: 1, pluck: 0.8 },
  chase: { bpm: 138, bass: ['D2', 'D2', 'F2', 'D2', 'G2', 'D2', 'A2', 'C3', 'D2', 'D2', 'F2', 'D2', 'Bb2', 'A2', 'G2', 'E2'], arp: 'D4 F4 A4 C5 D4 F4 A4 G4 D4 F4 A4 C5 E5 D5 C5 A4', drums: 2, pluck: 0.85 },
  end: { bpm: 96, bass: ['C2', null, null, null, 'G2', null, null, null, 'A2', null, null, null, 'F2', null, 'G2', null], arp: 'C4 E4 G4 C5 A3 C4 E4 A4 F3 A3 C4 F4 G3 B3 D4 G4', drums: 0, pluck: 1.0 },
};

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.volume = 0.8;
    this.musicOn = true;
    this.intensity = null;
    this._schedTimer = null;
    this._nextNote = 0;
    this._step = 0;
    this._musicWanted = null; // null | intensity
    this._hiss = null;
    this._unlocked = false;
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** Must be called from a user gesture at least once. Safe to call repeatedly. */
  unlock() {
    if (this._unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
    } catch { try { this.ctx = new AC(); } catch { return false; } }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    // gentle master compressor keeps loud SFX from clipping
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.18;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? this.volume * 0.5 : 0;
    this.musicBus.connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.volume * 0.75;
    this.sfxBus.connect(this.master);
    // shared white-noise buffer
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this._unlocked = true;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (this._musicWanted) this._beginMusic(this._musicWanted);
    return true;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 1, this.ctx.currentTime + 0.04);
    }
  }
  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(this.musicOn ? this.volume * 0.5 : 0, this.ctx.currentTime, 0.03);
    if (this.sfxBus && this.ctx) this.sfxBus.gain.setTargetAtTime(this.volume * 0.75, this.ctx.currentTime, 0.03);
  }
  setMusicEnabled(on) {
    this.musicOn = !!on;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(this.musicOn ? this.volume * 0.5 : 0, this.ctx.currentTime, 0.05);
  }

  // ------------------------------------------------------------- primitives
  _tone({ freq = 440, freq2 = null, type = 'sine', t = 0, dur = 0.15, vol = 0.3, attack = 0.005, dest = null, curve = 'exp', detune = 0, filter = null }) {
    const ctx = this.ctx; if (!ctx) return;
    const now = ctx.currentTime + t;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, freq), now);
    if (detune) o.detune.setValueAtTime(detune, now);
    if (freq2 != null) {
      if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), now + dur);
      else o.frequency.linearRampToValueAtTime(Math.max(20, freq2), now + dur);
    }
    const g = ctx.createGain();
    const v = Math.max(0.0002, vol);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(v, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(attack + 0.02, dur));
    let node = o;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.setValueAtTime(filter.freq || 1200, now);
      if (filter.freq2) f.frequency.exponentialRampToValueAtTime(Math.max(30, filter.freq2), now + dur);
      f.Q.value = filter.q ?? 1;
      node.connect(f); node = f;
    }
    node.connect(g); g.connect(dest || this.sfxBus);
    o.start(now); o.stop(now + dur + 0.05);
  }
  _noise({ t = 0, dur = 0.15, vol = 0.3, type = 'lowpass', freq = 1200, freq2 = null, q = 1, attack = 0.004, dest = null }) {
    const ctx = this.ctx; if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime + t;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(30, freq), now);
    if (freq2) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq2), now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(attack + 0.02, dur));
    s.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
    s.start(now, Math.random() * 1.2); s.stop(now + dur + 0.05);
  }

  // ------------------------------------------------------------- sound effects
  sfx(name, opts = {}) {
    if (!this.ctx || this.muted) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const T = (o) => this._tone(o);
    const N = (o) => this._noise(o);
    switch (name) {
      case 'click':
        T({ freq: 660, freq2: 880, dur: 0.06, type: 'square', vol: 0.12 });
        break;
      case 'back':
        T({ freq: 520, freq2: 330, dur: 0.09, type: 'triangle', vol: 0.16 });
        break;
      case 'join':
        T({ freq: 523, dur: 0.08, type: 'triangle', vol: 0.2 }); T({ freq: 784, dur: 0.1, t: 0.07, type: 'triangle', vol: 0.2 });
        break;
      case 'ready':
        [523, 659, 784, 1046].forEach((f, i) => T({ freq: f, t: i * 0.055, dur: 0.12, type: 'triangle', vol: 0.18 }));
        break;
      case 'start':
        [392, 523, 659, 784].forEach((f, i) => T({ freq: f, t: i * 0.08, dur: 0.2, type: 'sawtooth', vol: 0.12, filter: { type: 'lowpass', freq: 2400 } }));
        N({ dur: 0.35, vol: 0.1, type: 'highpass', freq: 3000, t: 0.1 });
        break;
      case 'guess':
        T({ freq: 300, freq2: 150, dur: 0.12, type: 'sawtooth', vol: 0.22, filter: { type: 'lowpass', freq: 1400 } });
        N({ dur: 0.12, vol: 0.12, type: 'bandpass', freq: 1800, freq2: 600, q: 1.4 });
        break;
      case 'wrong':
        T({ freq: 233, freq2: 196, dur: 0.22, type: 'sawtooth', vol: 0.22, filter: { type: 'lowpass', freq: 1100 } });
        T({ freq: 196, freq2: 123, dur: 0.38, t: 0.2, type: 'sawtooth', vol: 0.24, filter: { type: 'lowpass', freq: 900 } });
        T({ freq: 150, freq2: 70, dur: 0.42, t: 0.22, type: 'square', vol: 0.16 });
        N({ dur: 0.1, vol: 0.18, type: 'lowpass', freq: 500, t: 0.2 });
        break;
      case 'correct':
        [523, 659, 784, 1046].forEach((f, i) => T({ freq: f, t: i * 0.06, dur: 0.18, type: 'triangle', vol: 0.22 }));
        T({ freq: 1568, t: 0.24, dur: 0.3, type: 'sine', vol: 0.16 });
        break;
      case 'unmaskOk':
        T({ freq: 700, freq2: 1500, dur: 0.2, type: 'triangle', vol: 0.24 });
        [784, 988, 1175, 1568].forEach((f, i) => T({ freq: f, t: 0.18 + i * 0.07, dur: 0.2, type: 'square', vol: 0.12, filter: { type: 'lowpass', freq: 2600 } }));
        break;
      case 'unmaskMiss':
        T({ freq: 260, freq2: 130, dur: 0.3, type: 'triangle', vol: 0.25 });
        T({ freq: 240, freq2: 110, dur: 0.22, t: 0.14, type: 'sine', vol: 0.2 });
        break;
      case 'crumb':
        N({ dur: 0.05, vol: 0.22, type: 'bandpass', freq: 2600 + Math.random() * 900, q: 2.4 });
        N({ dur: 0.06, vol: 0.16, type: 'bandpass', freq: 1500, q: 2, t: 0.06 });
        T({ freq: 880 + Math.random() * 180, freq2: 1250, dur: 0.07, t: 0.05, type: 'triangle', vol: 0.12 });
        break;
      case 'mission':
        [659, 784, 988, 1319, 1568].forEach((f, i) => T({ freq: f, t: i * 0.07, dur: 0.22, type: 'triangle', vol: 0.24 }));
        T({ freq: 2637, t: 0.35, dur: 0.35, type: 'sine', vol: 0.12 });
        break;
      case 'pickup':
        T({ freq: 740, freq2: 1480, dur: 0.11, type: 'sine', vol: 0.24 });
        T({ freq: 1110, freq2: 2220, dur: 0.12, t: 0.07, type: 'sine', vol: 0.16 });
        break;
      case 'power': {
        const type = opts.type || 'speed';
        if (type === 'speed') {
          T({ freq: 320, freq2: 1400, dur: 0.28, type: 'sawtooth', vol: 0.18, filter: { type: 'lowpass', freq: 600, freq2: 4000 } });
          N({ dur: 0.3, vol: 0.14, type: 'bandpass', freq: 500, freq2: 3200, q: 1.2 });
        } else if (type === 'invis') {
          [1318, 1046, 880, 659, 523].forEach((f, i) => T({ freq: f, t: i * 0.055, dur: 0.2, type: 'sine', vol: 0.16 }));
          N({ dur: 0.35, vol: 0.08, type: 'highpass', freq: 4000, freq2: 1500 });
        } else if (type === 'decoy') {
          T({ freq: 480, freq2: 920, dur: 0.08, type: 'square', vol: 0.16 });
          T({ freq: 900, freq2: 700, dur: 0.08, t: 0.09, type: 'triangle', vol: 0.2 });
          T({ freq: 1100, freq2: 1500, dur: 0.07, t: 0.16, type: 'triangle', vol: 0.18 });
        } else {
          // stink cloud: cheeky raspberry
          N({ dur: 0.36, vol: 0.3, type: 'lowpass', freq: 380, freq2: 160, q: 4 });
          T({ freq: 120, freq2: 62, dur: 0.34, type: 'sawtooth', vol: 0.24, filter: { type: 'lowpass', freq: 420, freq2: 180 } });
          N({ dur: 0.22, vol: 0.14, type: 'bandpass', freq: 2400, q: 0.8, t: 0.1 });
        }
        break;
      }
      case 'fly':
        N({ dur: 0.24, vol: 0.24, type: 'bandpass', freq: 600, freq2: 2400, q: 1.1 });
        T({ freq: 220, freq2: 520, dur: 0.2, type: 'triangle', vol: 0.1 });
        break;
      case 'chase':
        [0, 0.16, 0.32].forEach((t, i) => {
          T({ freq: i === 2 ? 587 : 440, dur: 0.14, t, type: 'square', vol: 0.2, filter: { type: 'lowpass', freq: 2000 } });
          T({ freq: i === 2 ? 880 : 660, dur: 0.14, t, type: 'sawtooth', vol: 0.12, filter: { type: 'lowpass', freq: 2400 } });
        });
        N({ dur: 0.5, vol: 0.09, type: 'highpass', freq: 2600, t: 0.3 });
        break;
      case 'slipperWarn':
        for (let i = 0; i < 4; i++) {
          T({ freq: 880, dur: 0.11, t: i * 0.42, type: 'square', vol: 0.13, filter: { type: 'lowpass', freq: 2200 } });
          T({ freq: 660, dur: 0.11, t: i * 0.42 + 0.14, type: 'square', vol: 0.11, filter: { type: 'lowpass', freq: 2000 } });
          T({ freq: 68, freq2: 44, dur: 0.16, t: i * 0.42, type: 'sine', vol: 0.35 });
        }
        break;
      case 'slipperHit':
        T({ freq: 130, freq2: 34, dur: 0.42, type: 'sine', vol: 0.8 });
        N({ dur: 0.3, vol: 0.5, type: 'lowpass', freq: 700, freq2: 180, q: 1.2 });
        N({ dur: 0.12, vol: 0.3, type: 'bandpass', freq: 2200, q: 1.5, t: 0.02 });
        T({ freq: 420, freq2: 210, dur: 0.18, t: 0.03, type: 'square', vol: 0.18 });
        break;
      case 'squish':
        N({ dur: 0.22, vol: 0.32, type: 'lowpass', freq: 900, freq2: 220, q: 3 });
        T({ freq: 160, freq2: 55, dur: 0.18, type: 'sawtooth', vol: 0.2, filter: { type: 'lowpass', freq: 700 } });
        T({ freq: 620, freq2: 880, dur: 0.12, t: 0.12, type: 'triangle', vol: 0.16 });
        break;
      case 'sprayWarn':
        for (let i = 0; i < 4; i++) N({ dur: 0.16, vol: 0.12, type: 'highpass', freq: 3600, t: i * 0.4, attack: 0.03 });
        break;
      case 'sprayStart':
        N({ dur: 0.9, vol: 0.3, type: 'highpass', freq: 4200, attack: 0.02 });
        N({ dur: 0.7, vol: 0.16, type: 'bandpass', freq: 7000, q: 0.7, t: 0.1 });
        T({ freq: 1900, freq2: 2600, dur: 0.5, type: 'sawtooth', vol: 0.05 });
        break;
      case 'sprayLoop':
        N({ dur: 0.5, vol: 0.09, type: 'highpass', freq: 4600, attack: 0.05 });
        break;
      case 'sprayed':
        T({ freq: 320, freq2: 180, dur: 0.22, type: 'sawtooth', vol: 0.16, filter: { type: 'lowpass', freq: 900 } });
        N({ dur: 0.2, vol: 0.2, type: 'bandpass', freq: 1800, q: 0.8, t: 0.02 });
        break;
      case 'catch':
        N({ dur: 0.2, vol: 0.24, type: 'bandpass', freq: 500, freq2: 2000, q: 1.2 });
        T({ freq: 900, freq2: 500, dur: 0.28, t: 0.08, type: 'triangle', vol: 0.26 });
        T({ freq: 1200, freq2: 700, dur: 0.2, t: 0.2, type: 'triangle', vol: 0.16 });
        break;
      case 'ghost':
        T({ freq: 700, freq2: 220, dur: 0.3, type: 'sine', vol: 0.2 });
        break;
      case 'last15':
        [880, 880, 1175].forEach((f, i) => T({ freq: f, t: i * 0.13, dur: 0.11, type: 'square', vol: 0.12, filter: { type: 'lowpass', freq: 2400 } }));
        break;
      case 'tick':
        T({ freq: opts.sec <= 5 ? 1000 : 800, dur: 0.055, type: 'square', vol: 0.1 });
        break;
      case 'timeUp':
        T({ freq: 440, dur: 0.5, type: 'sawtooth', vol: 0.24, filter: { type: 'lowpass', freq: 1600 } });
        T({ freq: 466, dur: 0.5, type: 'sawtooth', vol: 0.2, filter: { type: 'lowpass', freq: 1600 } });
        T({ freq: 220, dur: 0.7, t: 0.5, type: 'square', vol: 0.2 });
        break;
      case 'winHider':
        [[523, 0], [659, 0.11], [784, 0.22], [1046, 0.33], [988, 0.48], [1046, 0.59], [1319, 0.7], [1568, 0.86]].forEach(([f, t]) => {
          T({ freq: f, t, dur: 0.3, type: 'triangle', vol: 0.28 });
          T({ freq: f / 2, t, dur: 0.26, type: 'square', vol: 0.09, filter: { type: 'lowpass', freq: 1800 } });
        });
        N({ dur: 0.8, vol: 0.1, type: 'highpass', freq: 5000, t: 0.8 });
        break;
      case 'winSeeker':
        [[392, 0], [523, 0.12], [659, 0.24], [784, 0.36], [659, 0.54], [784, 0.66], [880, 0.78], [1046, 0.92]].forEach(([f, t]) => {
          T({ freq: f, t, dur: 0.34, type: 'sawtooth', vol: 0.16, filter: { type: 'lowpass', freq: 1900 } });
          T({ freq: f * 1.5, t, dur: 0.28, type: 'triangle', vol: 0.14 });
        });
        T({ freq: 300, freq2: 160, dur: 0.35, t: 1.1, type: 'sawtooth', vol: 0.14, filter: { type: 'lowpass', freq: 900 } });
        break;
      case 'rope':
        N({ dur: 0.32, vol: 0.18, type: 'bandpass', freq: 900, freq2: 2400, q: 3 });
        T({ freq: 180, freq2: 260, dur: 0.28, type: 'sawtooth', vol: 0.05 });
        break;
      case 'clang':
        T({ freq: 520, freq2: 180, dur: 0.35, type: 'square', vol: 0.2, filter: { type: 'bandpass', freq: 900, q: 2 } });
        N({ dur: 0.22, vol: 0.22, type: 'bandpass', freq: 1600, q: 2.5 });
        break;
      case 'whoosh':
        N({ dur: 0.3, vol: 0.2, type: 'bandpass', freq: 300, freq2: 1600, q: 1 });
        break;
      case 'pop':
        T({ freq: 620, freq2: 1240, dur: 0.06, type: 'sine', vol: 0.2 });
        break;
      case 'toggle':
        T({ freq: 520, freq2: 760, dur: 0.07, type: 'triangle', vol: 0.14 });
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------- music engine
  /** Set desired intensity: 'menu' | 'search' | 'hot' | 'chase' | 'end' | 'gameover' | null (off) */
  setMusic(intensity) {
    this._musicWanted = intensity;
    if (!intensity) { this._stopMusic(); return; }
    if (!MUSIC[intensity]) return;
    if (!this.ctx) return; // starts upon unlock
    if (this._schedTimer && this.intensity === intensity) return;
    this._stopMusic();
    this._beginMusic(intensity);
  }
  _stopMusic() {
    if (this._schedTimer) { clearInterval(this._schedTimer); this._schedTimer = null; }
    this.intensity = null;
  }
  _beginMusic(intensity) {
    if (!this.ctx || !this._musicWanted) return;
    this.intensity = intensity;
    this._nextNote = this.ctx.currentTime + 0.08;
    this._step = 0;
    this._schedTimer = setInterval(() => this._scheduler(), 28);
  }
  _scheduler() {
    const ctx = this.ctx;
    if (!ctx || !this.intensity || ctx.state !== 'running') return;
    const cfg = MUSIC[this.intensity];
    const stepDur = 60 / cfg.bpm / 4; // 16th note
    // look ahead ~0.12s
    let guard = 0;
    while (this._nextNote < ctx.currentTime + 0.14 && guard++ < 8) {
      this._playStep(cfg, this._step % 16, this._nextNote, stepDur);
      this._step++;
      this._nextNote += stepDur;
    }
  }
  _playStep(cfg, s, when, stepDur) {
    const ctx = this.ctx;
    // helper for music voices scheduled at absolute `when`
    const tone = (freq, dur, type, vol, f2 = null, filt = null) => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(freq, when);
      if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), when + dur);
      const g = ctx.createGain();
      const v = vol;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(v, when + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      let n = o;
      if (filt) { const f = ctx.createBiquadFilter(); f.type = filt[0]; f.frequency.setValueAtTime(filt[1], when); if (filt[2]) f.frequency.exponentialRampToValueAtTime(filt[2], when + dur); f.Q.value = filt[3] ?? 1; n.connect(f); n = f; }
      n.connect(g); g.connect(this.musicBus);
      o.start(when); o.stop(when + dur + 0.04);
    };
    const noise = (dur, vol, type, f0, f1, q = 1) => {
      if (!this.noiseBuf) return;
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f0, when); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, when + dur); fl.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when); g.gain.linearRampToValueAtTime(vol, when + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      src.connect(fl); fl.connect(g); g.connect(this.musicBus);
      src.start(when, Math.random()); src.stop(when + dur + 0.03);
    };
    const bnote = cfg.bass[s];
    if (bnote) {
      const f = hz(bnote);
      tone(f, stepDur * 1.75, 'sawtooth', 0.22, null, ['lowpass', 340, 150, 3]);
      tone(f / 2, stepDur * 1.5, 'triangle', 0.2);
    }
    // drum layer
    if (cfg.drums >= 1) {
      if (s % 4 === 0) tone(120, 0.13, 'sine', 0.55, 42); // kick
      if (s % 8 === 4) { noise(0.11, 0.2, 'bandpass', 1800, 900, 1.2); tone(190, 0.07, 'triangle', 0.16, 120); } // snare-ish
      if (s % 2 === 1) noise(0.035, 0.07, 'highpass', 7000, 0); // hat
      if (cfg.drums >= 2) {
        if (s % 4 === 2) tone(120, 0.1, 'sine', 0.4, 45);
        noise(0.03, 0.1, 'highpass', 8000, 0);
        if (s === 15) noise(0.09, 0.16, 'bandpass', 2400, 1400, 1.4);
      }
    } else if (s % 4 === 2) {
      noise(0.03, 0.035, 'highpass', 6500, 0);
    }
    // arpeggio pluck (sparse for sneaky feel)
    const pluckPattern = cfg.drums >= 2
      ? [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1]
      : [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1];
    if (pluckPattern[s] && cfg.arp) {
      const notes = cfg.arp.split(' ');
      const n = notes[(s + Math.floor(this._step / 16) * 3) % notes.length];
      const f = hz(n);
      tone(f, 0.22, 'triangle', 0.14 * cfg.pluck);
      tone(f * 2, 0.12, 'sine', 0.06 * cfg.pluck);
    }
    // little bass octave fill on bar start
    if (s === 0 && cfg.drums >= 1) tone(hz('E5'), 0.16, 'square', 0.05, null, ['lowpass', 1500]);
  }
}

export const audio = new GameAudio();
export default audio;
