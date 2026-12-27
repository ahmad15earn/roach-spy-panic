// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — top-down Canvas 2D round replay ("where was the Hider?")
// Pure browser Canvas; no imports. All visuals deterministic from `progress`.
// ---------------------------------------------------------------------------
export const REPLAY_COLORS = {
  hider: '#9dff5a', seeker: '#ff6b5e', wrong: '#ffb52e', danger: '#ff4b44',
  mission: '#ffe066', grid: 'rgba(255,244,220,.07)', text: '#fff4dc',
  muted: 'rgba(255,244,220,.55)', panel: '#0d1718',
};

function rr(ctx, x, y, w, h, r) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function dash(ctx, arr) { if (typeof ctx.setLineDash === 'function') ctx.setLineDash(arr); }

/** Interpolate a player's position at time t from samples [[t,x,z,flags],...]. */
export function sampleAt(samples, t) {
  if (!samples || !samples.length) return null;
  if (t <= samples[0][0]) return { x: samples[0][1], z: samples[0][2], flags: samples[0][3] || 0 };
  const last = samples[samples.length - 1];
  if (t >= last[0]) return { x: last[1], z: last[2], flags: last[3] || 0 };
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (t <= b[0]) {
      const span = b[0] - a[0] || 1;
      const f = clamp((t - a[0]) / span, 0, 1);
      return { x: a[1] + (b[1] - a[1]) * f, z: a[2] + (b[2] - a[2]) * f, flags: f < 0.5 ? (a[3] || 0) : (b[3] || 0) };
    }
  }
  return { x: last[1], z: last[2], flags: last[3] || 0 };
}

function drawStar(ctx, x, y, r, points = 5, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? r : r * inner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}
function drawX(ctx, x, y, r, color, lw = 2.4) {
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
  ctx.stroke();
}

/**
 * Render the round replay at normalised `progress` (0..1).
 * opts: { labels=true, showEvents=true, compact=false, accent='#ffb52e' }
 */
export function renderReplay(canvas, replay, progress = 1, opts = {}) {
  if (!canvas) return;
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  const o = { labels: opts.labels !== false, showEvents: opts.showEvents !== false, compact: !!opts.compact, accent: opts.accent || '#ffb52e' };
  let rect;
  try { rect = canvas.getBoundingClientRect(); } catch { rect = null; }
  let cw = rect && rect.width > 0 ? rect.width : 640;
  let ch = rect && rect.height > 0 ? rect.height : 320;
  if (!rect || rect.width === 0) { cw = 640; ch = 320; }
  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
  const bw = Math.min(1400, Math.max(1, Math.round(cw * dpr)));
  const bh = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  ctx.setTransform(bw / cw, 0, 0, bh / ch, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const C = REPLAY_COLORS;
  const p = clamp(Number(progress) || 0, 0, 1);
  const arena = { x: 4, y: 4, w: cw - 8, h: ch - 8, r: 15 };
  // backdrop
  try {
    const bg = ctx.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, '#142426'); bg.addColorStop(1, '#091112');
    ctx.fillStyle = bg;
  } catch { ctx.fillStyle = C.panel; }
  rr(ctx, arena.x, arena.y, arena.w, arena.h, arena.r); ctx.fill();
  ctx.save();
  rr(ctx, arena.x, arena.y, arena.w, arena.h, arena.r); ctx.clip();

  if (!replay || !replay.bounds) {
    ctx.fillStyle = C.muted; ctx.font = '800 14px Nunito, Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('No replay data for this round.', cw / 2, ch / 2);
    ctx.restore();
    return;
  }
  const bounds = replay.bounds;
  const halfW = Math.max(0.5, bounds.halfW || 6), halfD = Math.max(0.5, bounds.halfD || 4);
  const duration = Math.max(0.1, replay.duration || 90);
  const playhead = duration * p;
  const headerH = o.compact ? 0 : Math.min(34, ch * 0.12);
  const pad = o.compact ? 10 : 16;
  const scale = Math.max(0.001, Math.min((cw - pad * 2) / (halfW * 2), (ch - pad * 2 - headerH) / (halfD * 2)));
  const cx = cw / 2;
  const cy = arena.y + headerH + (ch - headerH) / 2 + 3;
  const w2s = (x, z) => [cx + x * scale, cy + z * scale];
  const mapW = halfW * 2 * scale, mapH = halfD * 2 * scale;

  // grid
  const step = (halfW * 2) > 18 ? 2 : 1;
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -Math.floor(halfW); x <= halfW; x += step) {
    if (x % step !== 0) continue;
    const [sx] = w2s(x, 0);
    ctx.moveTo(Math.round(sx) + 0.5, cy - mapH / 2); ctx.lineTo(Math.round(sx) + 0.5, cy + mapH / 2);
  }
  for (let z = -Math.floor(halfD); z <= halfD; z += step) {
    if (z % step !== 0) continue;
    const [, sy] = w2s(0, z);
    ctx.moveTo(cx - mapW / 2, Math.round(sy) + 0.5); ctx.lineTo(cx + mapW / 2, Math.round(sy) + 0.5);
  }
  ctx.stroke();
  // map boundary
  dash(ctx, [5, 5]);
  ctx.strokeStyle = 'rgba(255,244,220,.2)'; ctx.lineWidth = 1.5;
  rr(ctx, cx - mapW / 2, cy - mapH / 2, mapW, mapH, 9); ctx.stroke();
  dash(ctx, []);
  // corner ticks
  ctx.fillStyle = 'rgba(255,244,220,.16)';
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const [ax, ay] = w2s(dx * halfW, dz * halfD);
    ctx.fillRect(ax - 2, ay - 2, 4, 4);
  }

  const events = Array.isArray(replay.events) ? replay.events : [];
  const eventsOn = o.showEvents;
  const passed = eventsOn ? events.filter((e) => e && e.t <= playhead + 1e-4) : [];

  // 1) danger markers (fade over 2s of replay time)
  for (const e of passed) {
    if (e.k !== 'dangerSlipper' && e.k !== 'dangerSpray') continue;
    const age = playhead - e.t;
    const fade = clamp(1 - age / 2.0, 0, 1);
    if (fade <= 0.01) continue;
    const isSlip = e.k === 'dangerSlipper';
    const col = isSlip ? C.danger : '#8dff4f';
    const rad = (isSlip ? 1.38 : 1.42) * scale;
    const [ex, ey] = w2s(e.x, e.z);
    ctx.save();
    ctx.globalAlpha = 0.2 + 0.35 * fade;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(ex, ey, rad, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.45 + 0.5 * fade;
    dash(ctx, [6, 5]);
    ctx.strokeStyle = col; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ex, ey, rad, 0, Math.PI * 2); ctx.stroke();
    dash(ctx, []);
    if (!isSlip && Number.isFinite(e.x2) && Number.isFinite(e.z2)) {
      const [fx, fy] = w2s(e.x2, e.z2);
      ctx.globalAlpha = 0.35 * fade; ctx.lineWidth = 2; ctx.strokeStyle = col;
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(fx, fy); ctx.stroke();
    }
    ctx.restore();
  }

  // 2) event markers
  for (const e of passed) {
    if (!eventsOn || e.k === 'dangerSlipper' || e.k === 'dangerSpray') continue;
    const [ex, ey] = w2s(e.x || 0, e.z || 0);
    const age = playhead - e.t;
    const pop = clamp(age / 0.35, 0, 1);
    const s = 0.6 + 0.4 * (1 - Math.pow(1 - pop, 2));
    const fade = e.k === 'pickup' || e.k === 'power' || e.k === 'decoy' ? clamp(1 - age / 2.2, 0.15, 1) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(ex, ey); ctx.scale(s, s);
    if (e.k === 'wrongSeeker' || e.k === 'wrongHider' || e.k === 'unmaskMiss') {
      ctx.fillStyle = 'rgba(13,23,24,.9)'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = C.wrong; ctx.lineWidth = 1.5; ctx.stroke();
      drawX(ctx, 0, 0, 4, C.wrong, 2.4);
    } else if (e.k === 'chase') {
      ctx.fillStyle = C.danger; drawStar(ctx, 0, 0, 11, 7, 0.52); ctx.fill();
      ctx.fillStyle = C.mission; ctx.font = '800 12px "Luckiest Guy", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, 0.5);
    } else if (e.k === 'unmaskWin') {
      ctx.fillStyle = C.hider; drawStar(ctx, 0, 0, 11, 5, 0.46); ctx.fill();
      ctx.strokeStyle = '#0d1718'; ctx.lineWidth = 1.4; ctx.stroke();
    } else if (e.k === 'catch') {
      ctx.strokeStyle = C.danger; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
      drawX(ctx, 0, 0, 4, C.danger, 2.4);
    } else if (e.k === 'mission') {
      ctx.fillStyle = C.mission; drawStar(ctx, 0, 0, 10, 5, 0.46); ctx.fill();
      ctx.strokeStyle = '#0d1718'; ctx.lineWidth = 1.4; ctx.stroke();
    } else if (e.k === 'squish') {
      ctx.fillStyle = 'rgba(255,75,68,.55)';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath(); ctx.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 5, 3, a, 0, Math.PI * 2); ctx.fill();
      }
      drawX(ctx, 0, 0, 4, '#fff4dc', 2.2);
    } else if (e.k === 'pickup' || e.k === 'power' || e.k === 'decoy') {
      const col = e.k === 'decoy' ? '#38d6ff' : '#ffe066';
      ctx.fillStyle = col; ctx.strokeStyle = '#0d1718'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.lineTo(4.5, 0); ctx.lineTo(0, 4.5); ctx.lineTo(-4.5, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // 3) player paths + playhead dots
  const players = Array.isArray(replay.players) ? replay.players : [];
  const ordered = [...players].sort((a, b) => (a.role === 'seeker' ? 0 : 1) - (b.role === 'seeker' ? 0 : 1));
  const dots = [];
  const labels = [];
  for (const pl of ordered) {
    if (!pl) continue;
    const isHider = pl.role !== 'seeker';
    const col = isHider ? C.hider : C.seeker;
    const samples = Array.isArray(pl.samples) ? pl.samples : [];
    if (!samples.length) continue;
    const caughtAt = Number.isFinite(pl.caughtAt) ? pl.caughtAt : null;
    const stopT = caughtAt != null ? Math.min(playhead, caughtAt) : playhead;
    // build path points up to playhead
    const pts = [];
    for (const s of samples) {
      if (s[0] <= stopT) pts.push([s[1], s[2]]);
      else break;
    }
    const cur = sampleAt(samples, stopT);
    if (cur && (!pts.length || Math.hypot(pts[pts.length - 1][0] - cur.x, pts[pts.length - 1][1] - cur.z) > 0.001)) pts.push([cur.x, cur.z]);
    // stroke
    if (pts.length > 1) {
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = col;
      ctx.globalAlpha = isHider ? 0.95 : 0.8;
      ctx.lineWidth = isHider ? 3.2 : 2.3;
      if (caughtAt != null) dash(ctx, [6, 4]);
      ctx.beginPath();
      pts.forEach(([x, z], i) => { const [sx, sy] = w2s(x, z); if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy); });
      ctx.stroke();
      dash(ctx, []);
      ctx.restore();
    }
    // mission star along path
    if (isHider && Number.isFinite(pl.missionAt) && pl.missionAt <= playhead) {
      const ms = sampleAt(samples, pl.missionAt);
      if (ms) {
        const [mx, my] = w2s(ms.x, ms.z);
        ctx.save();
        ctx.fillStyle = C.mission; drawStar(ctx, mx, my, 6, 5, 0.45); ctx.fill();
        ctx.strokeStyle = '#0d1718'; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.restore();
      }
    }
    // dot
    if (cur) {
      const [dx, dy] = w2s(cur.x, cur.z);
      const onWall = (cur.flags & 64) || (cur.flags & 2);
      dots.push({ x: dx, y: dy, col, isHider, caught: caughtAt != null && playhead >= caughtAt - 1e-4, onWall, moving: !!(cur.flags & 1), idx: dots.length, pl });
      if (isHider && p >= 0.995 && o.labels && !o.compact) {
        labels.push({ x: dx, y: dy, name: String(pl.name || 'Hider'), caught: caughtAt != null, col });
      }
    }
  }
  for (const d of dots) {
    const baseR = d.isHider ? 5.5 : 4.4;
    if (d.isHider) {
      // soft deterministic halo
      const halo = baseR + 3.5 + 2.2 * Math.sin(playhead * 9 + d.idx * 1.7);
      ctx.save();
      ctx.globalAlpha = 0.18; ctx.fillStyle = d.col;
      ctx.beginPath(); ctx.arc(d.x, d.y, halo + 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = '#0d1718';
    ctx.beginPath(); ctx.arc(d.x, d.y, baseR + 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = d.caught ? 'rgba(157,255,90,.45)' : d.col;
    ctx.beginPath(); ctx.arc(d.x, d.y, baseR, 0, Math.PI * 2); ctx.fill();
    if (d.onWall) {
      ctx.strokeStyle = '#fff4dc'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(d.x, d.y, baseR + 2.2, 0, Math.PI * 2); ctx.stroke();
    }
    if (d.caught) drawX(ctx, d.x, d.y, 3.2, '#0d1718', 2);
    ctx.restore();
  }

  // 4) end labels for Hiders
  if (labels.length) {
    let lastY = [];
    ctx.save();
    ctx.font = '800 11px Nunito, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const lb of labels) {
      const name = lb.name.length > 14 ? lb.name.slice(0, 12) + '…' : lb.name;
      const tw = ctx.measureText(name).width;
      const w = tw + 16, h = 20;
      let x = clamp(lb.x, arena.x + w / 2 + 6, arena.x + arena.w - w / 2 - 6);
      let y = lb.y - 22;
      // stack to avoid overlaps with previous labels
      let guard = 0;
      while (guard++ < 8 && lastY.some((ly) => Math.abs(ly.y - y) < h + 3 && Math.abs(ly.x - x) < w)) y -= h + 4;
      y = Math.max(arena.y + headerH + 18, y);
      lastY.push({ x, y });
      ctx.fillStyle = 'rgba(13,23,24,.94)';
      rr(ctx, x - w / 2, y - h / 2, w, h, 8); ctx.fill();
      ctx.strokeStyle = lb.caught ? '#ff5a4f' : lb.col; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#fff4dc';
      ctx.fillText(name, x, y + 0.5);
    }
    ctx.restore();
  }

  // 5) header pill
  if (!o.compact) {
    const title = (String(bounds.name || 'ARENA').toUpperCase() + ' · REPLAY').slice(0, 28);
    ctx.save();
    ctx.font = '400 12px "Luckiest Guy", "Arial Black", Impact, sans-serif';
    const tw = ctx.measureText(title).width + 22;
    ctx.fillStyle = 'rgba(13,23,24,.9)';
    rr(ctx, arena.x + 12, arena.y + 10, tw, 24, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,244,220,.28)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = o.accent; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(title, arena.x + 23, arena.y + 22.5);
    ctx.restore();
  }
  ctx.restore();

  // 6) outer border + progress line
  dash(ctx, [7, 6]);
  ctx.strokeStyle = 'rgba(255,244,220,.26)'; ctx.lineWidth = 1.6;
  rr(ctx, arena.x + 1, arena.y + 1, arena.w - 2, arena.h - 2, arena.r); ctx.stroke();
  dash(ctx, []);
  if (p > 0) {
    ctx.save();
    ctx.strokeStyle = o.accent; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    const bx = arena.x + 12, by = arena.y + arena.h - 5.5, bwid = (arena.w - 24) * p;
    ctx.moveTo(bx, by); ctx.lineTo(bx + bwid, by); ctx.stroke();
    ctx.restore();
  }
}

/**
 * Animated replay controller.
 * opts: { duration=7000, loop=false, autoplay=true, labels=true, compact=false, onEnd, onUpdate, speed=1 }
 */
export function createReplayPlayer(canvas, replay, opts = {}) {
  const duration = Math.max(200, opts.duration ?? 7000);
  const loop = !!opts.loop;
  const ropts = {
    labels: opts.labels !== false, compact: !!opts.compact,
    showEvents: opts.showEvents !== false, accent: opts.accent,
  };
  let progress = 0, playing = false, raf = 0, lastTs = null, destroyed = false, speed = opts.speed ?? 1, ended = false;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const notify = () => {
    if (destroyed) return;
    renderReplay(canvas, replay, progress, ropts);
    if (typeof opts.onUpdate === 'function') opts.onUpdate(progress);
  };
  const frame = (ts) => {
    if (destroyed) return;
    raf = 0;
    if (!playing) { lastTs = null; return; }
    if (lastTs == null) lastTs = ts;
    const dt = Math.min(100, Math.max(0, ts - lastTs));
    lastTs = ts;
    progress += (dt / duration) * speed;
    if (progress >= 1) {
      progress = 1; notify();
      if (loop) { progress = 0; raf = requestAnimationFrame(frame); return; }
      playing = false; ended = true;
      if (typeof opts.onEnd === 'function') opts.onEnd();
      return;
    }
    notify();
    raf = requestAnimationFrame(frame);
  };
  const schedule = () => {
    if (destroyed || raf) return;
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame);
  };
  const ctrl = {
    play() {
      if (destroyed) return;
      if (progress >= 1 && !loop) { progress = 0; ended = false; }
      if (playing) return;
      playing = true; lastTs = null; schedule();
    },
    pause() { playing = false; lastTs = null; },
    toggle() { if (playing) ctrl.pause(); else ctrl.play(); },
    restart() { progress = 0; ended = false; lastTs = null; notify(); if (!playing) ctrl.play(); },
    seek(p) { progress = clamp(Number(p) || 0, 0, 1); notify(); },
    setSpeed(mult) { speed = Math.max(0.1, Math.min(8, Number(mult) || 1)); },
    destroy() {
      destroyed = true; playing = false;
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      raf = 0;
    },
    get playing() { return playing; },
    get progress() { return progress; },
    get ended() { return ended; },
  };
  notify();
  if (opts.autoplay !== false) ctrl.play();
  return ctrl;
}
