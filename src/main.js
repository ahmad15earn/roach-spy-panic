// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — main orchestrator
// Wires the renderer, simulation, UI, audio and PeerJS transport together.
// Modes: local solo/tutorial sessions, host-authoritative online rooms, and
// the host/guest halves of the online protocol. All game rules live in sim.js.
// ---------------------------------------------------------------------------
import '@fontsource/luckiest-guy/400.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import './styles.css';

import { GameRenderer } from './render.js';
import { ui, esc } from './ui.js';
import { audio } from './audio.js';
import { Match } from './sim.js';
import { HostNet, GuestNet, describeNetError, isPeerSupported } from './net.js';
import {
  MAPS, DEFAULT_ROUNDS, DEFAULT_SETTINGS, SETTINGS_KEY, PROFILE_KEY,
  RANDOM_NAMES, MIN_PLAYERS, MAX_PLAYERS, SIM_DT, SNAPSHOT_HZ, INPUT_HZ,
  INTERMISSION, CINEMATIC_END, CINEMATIC_FINAL, POWERUPS, LOADING_TIPS,
  NPC_NAMES, sanitizeName, clamp, randomOf,
} from './config.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const MAP_KEY = 'roachspy-panic:map:v1';
const FL_CAUGHT = 16;
const FL_INVIS = 4;
const JOY_R = 42;
const INTRO_TIME = 1.6;
const BANNER_MS = 1800;
const MAX_STEPS = 5;
const SNAP_DT = 1 / SNAPSHOT_HZ;
const INP_DT = 1 / INPUT_HZ;
const SOLO_BOT_COUNT = 3;
const OWN_CLICK_SFX = new Set([
  'btn-replay-toggle', 'btn-replay-restart', 'btn-recap-again', 'btn-recap-continue', 'btn-recap-menu',
]);
const PRIVATE_EVENTS = new Set(['pickup', 'mission', 'power', 'ghostBlock', 'wrongHider', 'crumb']);

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------
const app = {
  mapId: 'bathroom',
  settings: { ...DEFAULT_SETTINGS },
  profile: { name: randomOf(RANDOM_NAMES) },
  session: null, // local session (solo / tutorial)
  online: null,  // host or guest room state
  ready: false,
  creditsLoaded: false,
  creditsLoading: false,
  _mapBusy: false,
};
let renderer = null;
let rafId = 0;
let lastFrame = 0;
let restorePromise = null;

const keys = new Set();
const joy = { active: false, id: -1, x: 0, y: 0 };
let drag = null;

// ---------------------------------------------------------------------------
// Tiny helpers
// ---------------------------------------------------------------------------
function readStore(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode / quota */ }
}
function toNum(v, fallback, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
}
function cssColor(hex, fallback = 0xffffff) {
  const n = parseInt(String(hex || '').replace('#', ''), 16);
  return Number.isFinite(n) ? n : fallback;
}

// ---------------------------------------------------------------------------
// Persistence: settings, profile, arena choice
// ---------------------------------------------------------------------------
function loadSettings() {
  const raw = readStore(SETTINGS_KEY) || {};
  app.settings = {
    mute: !!raw.mute,
    volume: toNum(raw.volume, DEFAULT_SETTINGS.volume, 0, 1),
    sensitivity: toNum(raw.sensitivity, DEFAULT_SETTINGS.sensitivity, 0.4, 2.2),
    quality: ['auto', 'high', 'medium', 'low'].includes(raw.quality) ? raw.quality : 'auto',
    music: raw.music == null ? true : !!raw.music,
  };
}
function saveSettings() { writeStore(SETTINGS_KEY, app.settings); }

function loadProfile() {
  const raw = readStore(PROFILE_KEY) || {};
  const stored = typeof raw.name === 'string' ? sanitizeName(raw.name, '') : '';
  app.profile.name = stored || randomOf(RANDOM_NAMES);
}
function saveProfile() { writeStore(PROFILE_KEY, { name: app.profile.name }); }

function loadMapChoice() {
  let id = null;
  try { id = localStorage.getItem(MAP_KEY); } catch { /* ignore */ }
  app.mapId = id && MAPS[id] ? id : 'bathroom';
}
function saveMapChoice(id) {
  try { localStorage.setItem(MAP_KEY, id); } catch { /* ignore */ }
}

function applyAudioSettings() {
  audio.setMuted(!!app.settings.mute);
  audio.setVolume(clamp(Number(app.settings.volume) || 0, 0, 1));
  audio.setMusicEnabled(!!app.settings.music);
  ui.setMutedIcons(!!app.settings.mute);
}

function toggleMute() {
  app.settings.mute = !app.settings.mute;
  saveSettings();
  audio.unlock();
  applyAudioSettings();
  ui.toast(
    app.settings.mute ? 'Sound muted — sneaky silence.' : 'Sound back on!',
    'info', app.settings.mute ? 'speakerOff' : 'speaker', 1600,
  );
}

// ---------------------------------------------------------------------------
// Renderer + arena loading
// ---------------------------------------------------------------------------
function createRenderer() {
  renderer = new GameRenderer($('stage'));
  renderer.setQuality(app.settings.quality);
  renderer.setLookSensitivity(app.settings.sensitivity);
  return renderer;
}

/** Load (or rebuild) a map in the renderer. Rejects with err.stale if superseded. */
async function loadArena(mapId, opts = {}) {
  if (!renderer) throw new Error('Renderer not ready');
  const world = await renderer.loadMap(mapId, (p, label) => {
    if (typeof opts.onProgress === 'function') opts.onProgress(p, label);
  });
  if (!world) {
    const err = new Error('stale');
    err.stale = true;
    throw err;
  }
  return world;
}

async function bootLoad(attempt = 0) {
  const cfg = MAPS[app.mapId] || MAPS.bathroom;
  const tip = randomOf(LOADING_TIPS);
  ui.setLoading(4, cfg.name.toUpperCase(), cfg.sub, tip);
  try {
    await loadArena(app.mapId, {
      onProgress: (p, label) => {
        const pct = clamp(Math.round(4 + clamp(p, 0, 1) * 95), 4, 99);
        ui.setLoading(pct, cfg.name.toUpperCase(), `Packing ${label || 'arena'} into the nest…`, tip);
      },
    });
    ui.setLoading(100, cfg.name.toUpperCase(), cfg.sub, tip);
    return true;
  } catch (err) {
    if (err && err.stale) return false;
    console.error('[boot] arena load failed', err);
    if (attempt < 1) {
      ui.setLoading(2, 'ONE MORE SHOVE…', 'The arena model hiccuped. Trying again!', tip);
      await new Promise((res) => setTimeout(res, 650));
      return bootLoad(attempt + 1);
    }
    return false;
  }
}

async function bootLoading() {
  const ok = await bootLoad();
  if (ok) { finishBoot(); return; }
  ui.setLoading(0, 'ARENA GOT STUCK', 'Tap anywhere to give the loading another shove.', 'If it keeps failing, check your connection and reload the page.');
  const retry = async () => {
    window.removeEventListener('pointerdown', retry);
    window.removeEventListener('keydown', retry);
    ui.setLoading(2, 'ONE MORE SHOVE…', 'Trying the arena load again…', randomOf(LOADING_TIPS));
    if (await bootLoad()) finishBoot();
    else {
      ui.setLoading(0, 'ARENA GOT STUCK', 'Tap anywhere to give the loading another shove.', 'If it keeps failing, check your connection and reload the page.');
      window.addEventListener('pointerdown', retry);
      window.addEventListener('keydown', retry);
    }
  };
  window.addEventListener('pointerdown', retry);
  window.addEventListener('keydown', retry);
}

let _booted = false;
function finishBoot() {
  if (_booted) return;
  _booted = true;
  ui.showNetLoading(null);
  renderer.enterPreview();
  ui.showScreen('menu');
  ui.buildMapPicker(app.mapId, onMapPick);
  ui.setMapActive(app.mapId);
  audio.setMusic('menu');
  app.ready = true;
  startLoop();
  handleRoomParam();
}

/** Show the menu again and make sure the preview arena matches app.mapId. */
function restoreMenuArena() {
  if (!renderer) return Promise.resolve();
  renderer.setResults(null);
  renderer.setTarget(null);
  renderer.stopMatch();
  ui.setMapActive(app.mapId);
  if (renderer.mapId === app.mapId) return Promise.resolve();
  if (restorePromise) return restorePromise;
  app._mapBusy = true;
  ui.showNetLoading(`Rebuilding ${(MAPS[app.mapId] || MAPS.bathroom).name} arena…`);
  restorePromise = Promise.resolve(renderer.loadMap(app.mapId))
    .catch((err) => { console.error('[arena] restore failed', err); })
    .finally(() => {
      app._mapBusy = false;
      restorePromise = null;
      ui.showNetLoading(null);
      ui.setMapActive(app.mapId);
    });
  return restorePromise;
}

async function onMapPick(id) {
  if (app.session || app.online || app._mapBusy) return;
  if (!MAPS[id] || id === app.mapId) return;
  app._mapBusy = true;
  ui.clearTransient();
  ui.showNetLoading(`Building the ${MAPS[id].name} arena…`);
  try {
    await loadArena(id, {});
    app.mapId = id;
    saveMapChoice(id);
    renderer.enterPreview();
    ui.buildMapPicker(app.mapId, onMapPick);
    ui.setMapActive(app.mapId);
    ui.showScreen('menu');
    audio.sfx('ready');
    ui.toast(`Arena switched to <b>${esc(MAPS[id].name)}</b> — ${esc(MAPS[id].sub)}`, 'info', 'map', 2200);
  } catch (err) {
    if (!err || !err.stale) {
      console.error('[arena] switch failed', err);
      audio.sfx('wrong');
      ui.toast('Couldn’t load that arena. Try another one!', 'bad', 'info', 2800);
    }
  } finally {
    app._mapBusy = false;
    ui.showNetLoading(null);
  }
}

// ---------------------------------------------------------------------------
// Input: keyboard, joystick, look-drag, arena tap
// ---------------------------------------------------------------------------
function isTypingTarget(t) {
  if (!(t instanceof Element)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function resetInputState() {
  keys.clear();
  joy.active = false; joy.id = -1; joy.x = 0; joy.y = 0;
  drag = null;
  const knob = $('joystick-knob');
  if (knob) knob.style.transform = 'translate(0px, 0px)';
  const base = $('joystick');
  if (base) base.classList.remove('is-active');
}

function readMoveInput() {
  let forward = 0, strafe = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
  if (joy.active) { forward += -joy.y / JOY_R; strafe += joy.x / JOY_R; }
  return { forward: clamp(forward, -1, 1), strafe: clamp(strafe, -1, 1) };
}

function canControlLook() {
  if (ui.topModal()) return false;
  const s = app.session;
  if (s) return s.phase === 'playing' && !s.paused;
  const o = app.online;
  return !!(o && o.phase === 'playing');
}

function bindJoystick() {
  const base = $('joystick'), knob = $('joystick-knob');
  if (!base || !knob) return;
  const track = (e) => {
    if (!joy.active || e.pointerId !== joy.id) return;
    const r = base.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > JOY_R) { dx *= JOY_R / d; dy *= JOY_R / d; }
    joy.x = dx; joy.y = dy;
    knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  };
  base.addEventListener('pointerdown', (e) => {
    if (!inActivePlay() || ui.topModal()) return;
    e.preventDefault();
    joy.active = true; joy.id = e.pointerId; joy.x = 0; joy.y = 0;
    base.classList.add('is-active');
    try { base.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    track(e);
  });
  base.addEventListener('pointermove', track);
  const end = (e) => {
    if (!joy.active || e.pointerId !== joy.id) return;
    joy.active = false; joy.id = -1; joy.x = 0; joy.y = 0;
    knob.style.transform = 'translate(0px, 0px)';
    base.classList.remove('is-active');
    try { base.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  base.addEventListener('lostpointercapture', end);
  base.addEventListener('contextmenu', (e) => e.preventDefault());
}

function bindCanvasLook() {
  const c = renderer.canvas;
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  c.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!inActivePlay()) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
    try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  c.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
    if (drag.moved && canControlLook()) renderer.addLook(dx, dy);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    try { c.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (e.type === 'pointerup' && !d.moved) {
      if (canControlLook()) pickTargetAt(e.clientX, e.clientY);
    }
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  c.addEventListener('lostpointercapture', () => { drag = null; });
}

function inActivePlay() {
  const s = app.session;
  if (s) return (s.phase === 'playing' || s.phase === 'ending') && !s.paused;
  const o = app.online;
  if (!o) return false;
  return o.phase === 'playing' || o.phase === 'ending';
}

function onKeyDown(e) {
  if (isTypingTarget(e.target)) return;
  if (e.code === 'Escape') { handleEscape(); return; }
  const modal = ui.topModal();
  const playing = inActivePlay();
  if (playing && !modal) {
    if (e.code === 'Tab') { e.preventDefault(); cycleTarget(); return; }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) requestFly(); return; }
    if (e.code === 'KeyQ') { if (!e.repeat) primaryPowerAction(); return; }
    if (e.code === 'KeyF') { if (!e.repeat) primaryAction(); return; }
    if (e.code === 'KeyV') { if (!e.repeat) cycleView(); return; }
  }
  if (playing && !modal) {
    if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD'
      || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      keys.add(e.code);
      e.preventDefault();
    }
  }
}
function onKeyUp(e) { keys.delete(e.code); }

function handleEscape() {
  const top = ui.topModal();
  if (top) {
    if (top === 'modal-pause') { resumeCurrent(); return; }
    if (top === 'modal-recap') return; // must choose an option
    if (top === 'modal-settings' || top === 'modal-howto' || top === 'modal-credits' || top === 'modal-rename') {
      ui.closeModal(top);
    }
    return;
  }
  if (inActivePlay()) openPauseCurrent();
}

// ---------------------------------------------------------------------------
// Targeting
// ---------------------------------------------------------------------------
function activeYouId() {
  if (app.session) return 'p0';
  const o = app.online;
  if (!o) return null;
  return o.role === 'host' ? 'p0' : o.id;
}

function activeSnap() {
  const s = app.session;
  if (s) return s.snap;
  const o = app.online;
  if (!o) return null;
  if (o.role === 'host') return o.snap;
  if (o.phase === 'ending' || o.phase === 'recap') return o.endSnap || o.snap;
  return o.snap;
}

function currentTargetId() {
  if (app.session) return app.session.targetId;
  return app.online ? app.online.targetId : null;
}

function npcName(id) {
  const s = String(id || '');
  if (s[0] === 'd') return 'Decoy Roach';
  const m = /^n(\d+)$/.exec(s);
  if (!m) return 'NPC Roach';
  return NPC_NAMES[Number(m[1]) % NPC_NAMES.length];
}

function resolveName(id, snap) {
  if (!id) return 'someone';
  const sc = (snap?.scores || []).find((s) => s.id === id);
  if (sc) return sc.name;
  const a = (snap?.actors || []).find((x) => x.id === id);
  if (a) return a.n || 'Roach';
  return npcName(id);
}

/** Look up a target in a snapshot. Returns null for self, caught, invisible or unknown. */
function targetInfo(id, snap) {
  if (!id || !snap) return null;
  if (id === activeYouId()) return null;
  const a = (snap.actors || []).find((x) => x.id === id);
  if (a) {
    if (a.f & (FL_CAUGHT | FL_INVIS)) return null;
    const sc = (snap.scores || []).find((s) => s.id === id);
    return { id, kind: 'player', name: sc?.name || a.n || 'Roach', x: a.x, z: a.z };
  }
  const n = (snap.npcs || []).find((x) => x.id === id);
  if (n) return { id, kind: 'npc', name: npcName(id), x: n.x, z: n.z };
  const d = (snap.decoys || []).find((x) => x.id === id);
  if (d) return { id, kind: 'decoy', name: 'Decoy Roach', x: d.x, z: d.z };
  return null;
}

function validateTarget(id, snap, youId) {
  if (!id || !snap || snap.phase === 'ended') return false;
  if (id === youId) return false;
  return !!targetInfo(id, snap);
}

function targetNameOf(id, snap) {
  const t = targetInfo(id, snap);
  if (t) return t.name;
  return resolveName(id, snap);
}

/** Ordered list of tap/tab-able targets: alive visible players (not self), NPCs, decoys. */
function targetCandidates(snap, youId) {
  if (!snap) return [];
  const out = [];
  for (const a of snap.actors || []) {
    if (a.id === youId) continue;
    if (a.f & (FL_CAUGHT | FL_INVIS)) continue;
    const sc = (snap.scores || []).find((s) => s.id === a.id);
    out.push({ id: a.id, kind: 'player', name: sc?.name || a.n || 'Roach', x: a.x, z: a.z });
  }
  for (const n of snap.npcs || []) out.push({ id: n.id, kind: 'npc', name: npcName(n.id), x: n.x, z: n.z });
  for (const d of snap.decoys || []) out.push({ id: d.id, kind: 'decoy', name: 'Decoy Roach', x: d.x, z: d.z });
  return out;
}

function assignTarget(id) {
  const s = app.session;
  const o = app.online;
  if (s) {
    s.targetId = id || null;
    renderer.setTarget(s.targetId);
  } else if (o) {
    o.targetId = id || null;
    if (o.role === 'host') renderer.setTarget(o.targetId);
  }
  refreshHud();
}

function refreshHud() {
  const snap = activeSnap();
  const opts = activeHudOpts();
  if (snap && opts) ui.updateHud(snap, opts);
}

function activeHudOpts() {
  const snap = activeSnap();
  const s = app.session;
  if (s) {
    return {
      youId: 'p0', view: renderer ? renderer.camView : 'floor',
      targetId: s.targetId, targetName: s.targetId ? targetNameOf(s.targetId, snap) : '',
      netLabel: s.kind === 'tutorial' ? 'TUTORIAL' : 'SOLO',
    };
  }
  const o = app.online;
  if (o) {
    const youId = o.role === 'host' ? 'p0' : o.id;
    return {
      youId, view: renderer ? renderer.camView : 'floor',
      targetId: o.targetId, targetName: o.targetId ? targetNameOf(o.targetId, snap) : '',
      netLabel: 'ROOM ' + (o.code || '-----'),
    };
  }
  return null;
}

function cycleTarget() {
  const snap = activeSnap();
  const youId = activeYouId();
  if (!snap) return;
  const list = targetCandidates(snap, youId);
  if (!list.length) {
    audio.sfx('back');
    ui.toast('No roaches to target right now.', 'warn', 'target', 1800);
    return;
  }
  const cur = currentTargetId();
  let idx = list.findIndex((c) => c.id === cur);
  idx = idx < 0 ? 0 : (idx + 1) % list.length;
  assignTarget(list[idx].id);
  audio.sfx('toggle');
}

function pickTargetAt(clientX, clientY) {
  const snap = activeSnap();
  const youId = activeYouId();
  if (!snap || !renderer || !youId) return false;
  const list = targetCandidates(snap, youId);
  const maxDist = renderer.coarse ? 72 : 48;
  let best = null, bestD = Infinity;
  for (const c of list) {
    const p = renderer.project(c.x, 0.28, c.z);
    if (!p.visible) continue;
    const d = Math.hypot(p.x - clientX, p.y - clientY);
    if (d <= maxDist && d < bestD) { bestD = d; best = c; }
  }
  if (!best) return false;
  assignTarget(best.id);
  audio.sfx('toggle');
  return true;
}

// ---------------------------------------------------------------------------
// Shared feedback helpers
// ---------------------------------------------------------------------------
const announceQueue = [];
let announceTimer = null;

function queueAnnounce(title, small, tone = 'amber', ms = 1700) {
  announceQueue.push({ title, small, tone, ms });
  if (!announceTimer && announceQueue.length === 1) drainAnnounceQueue();
}
function drainAnnounceQueue() {
  announceTimer = null;
  const next = announceQueue.shift();
  if (!next) return;
  ui.announce(next.title, next.small, next.tone, next.ms);
  if (announceQueue.length) {
    announceTimer = setTimeout(drainAnnounceQueue, Math.min(1300, next.ms));
  }
}
function clearAnnounceQueue() {
  announceQueue.length = 0;
  if (announceTimer) { clearTimeout(announceTimer); announceTimer = null; }
}

function burst(x, z, color, count = 12, speed = 2.0, up = 1.6, life = 0.6, y = 0.4) {
  if (!renderer) return;
  renderer.emitParticles(Number(x) || 0, y, Number(z) || 0, color, count, speed, up, 2.6, life);
}

function desiredMusic(snap) {
  if (!snap) return 'search';
  if (snap.phase === 'chase') return 'chase';
  if (snap.hot) return 'hot';
  return 'search';
}

function updateEndingSfx(tag, results, sfx) {
  if (!results || results.winner !== 'seekers' || results.tutorial) return;
  if (!sfx.rope && tag >= 0.35) { sfx.rope = true; audio.sfx('rope'); }
  if (!sfx.clang && tag >= 1.25) { sfx.clang = true; audio.sfx('clang'); }
}

function showRoleIntro(snap, { round, rounds, tutorial = false, guest = false } = {}) {
  const role = snap?.you?.role || 'hider';
  let small, text;
  if (tutorial) {
    small = 'TUTORIAL · PRACTICE ROUND';
    text = role === 'seeker' ? 'Sniff out the spy!' : 'Follow the 20s lesson card on screen.';
  } else {
    small = guest ? 'YOUR SECRET ROLE' : `ROUND ${round}/${rounds} · YOUR SECRET ROLE`;
    if (role === 'seeker') text = '3 guesses. Wrong accusation = −10s. Catch every Hider!';
    else if (role === 'hider') text = 'Blend in with the NPCs. Eat 3 crumbs. Unmask a Seeker!';
    else text = 'Get ready…';
  }
  ui.showTurnBanner({ role, small, text, ms: BANNER_MS });
}

function actionFail(res, snap) {
  const role = snap?.you?.role || 'hider';
  let msg;
  switch (res && res.reason) {
    case 'cooldown': {
      const left = Number(res.cd || 0).toFixed(1);
      msg = role === 'seeker' ? `Easy! Guess cooldown — ${left}s left.` : `Hold your whiskers — sniff cooldown ${left}s left.`;
      break;
    }
    case 'empty':
      msg = role === 'seeker' ? 'No guesses left! Hope your teammates finish the job.' : 'No power-up to use — grab a glowing capsule.';
      break;
    case 'stunned': msg = 'Too dizzy — wait for the stars to clear.'; break;
    case 'caught': msg = 'That Hider is already in roach jail.'; break;
    case 'role':
      msg = role === 'seeker' ? 'Only sneaky Hiders can use power-ups.' : 'Only Seekers can accuse — Hiders unmask spies.';
      break;
    case 'phase': msg = 'Not now — wait for the round to finish.'; break;
    case 'ghost': return; // the ghostBlock event already explained what happened
    case 'target':
    case 'self': msg = 'Pick a different roach to target.'; break;
    default: msg = 'That didn’t work. Try again!'; break;
  }
  audio.sfx('back');
  ui.toast(esc(msg), 'warn', 'info', 2400);
}

function promptPickTarget() {
  audio.sfx('back');
  ui.toast('Pick a roach first — tap one (or press <kbd>Tab</kbd>) to target it.', 'warn', 'target', 2400);
}

// ---------------------------------------------------------------------------
// Event → feedback (shared by local, host and guest)
// ---------------------------------------------------------------------------
function handleEvents(events, ctx = {}) {
  if (!Array.isArray(events) || !events.length) return;
  const snap = ctx.snap || activeSnap();
  const youId = ctx.youId;
  const youRole = ctx.youRole || snap?.you?.role || null;

  for (const ev of events) {
    if (!ev || !ev.k) continue;
    const mine = ev.id != null && ev.id === youId;
    const who = (id) => resolveName(id, snap);
    switch (ev.k) {
      case 'pickup': {
        if (!mine) break;
        const def = POWERUPS[ev.type];
        audio.sfx('pickup');
        burst(ev.x, ev.z, cssColor(def?.color, 0xffc42e), 16, 2.2, 1.6, 0.6, 0.6);
        ui.toast(`Picked up <b>${esc(def ? def.name : (ev.name || 'Power-up'))}</b>! Press <kbd>Q</kbd> to use.`, 'good', def ? def.icon : 'star', 2600);
        break;
      }
      case 'crumb': {
        if (!mine && !(ev.id == null)) break; // only the eater hears their own munch
        if (!mine) break;
        audio.sfx('crumb');
        burst(ev.x, ev.z, 0xffd066, 10, 1.5, 1.6, 0.55, 0.35);
        break;
      }
      case 'mission': {
        if (!mine) break;
        audio.sfx('mission');
        burst(ev.x, ev.z, 0x9dff5a, 22, 2.6, 1.8, 0.8, 0.45);
        queueAnnounce('CRUMB MISSION COMPLETE!', 'Three crumbs eaten · <b>+1 point</b> secured!', 'lime', 2200);
        break;
      }
      case 'wrongSeeker': {
        audio.sfx('wrong');
        queueAnnounce('WRONG ACCUSATION!', '−10 seconds · 5s cooldown', 'red', 1900);
        if (mine) {
          ui.pulseTimerShake();
          ui.toast(`You accused <b>${esc(ev.targetName || 'that roach')}</b>! ${esc(ev.quip || 'Not the spy!')}`, 'bad', 'x', 3600);
        }
        break;
      }
      case 'wrongHider': {
        if (!mine) break;
        audio.sfx('unmaskMiss');
        ui.toast(`You sniffed <b>${esc(ev.targetName || 'a roach')}</b> — not the spy! ${esc(ev.quip || '')}`, 'bad', 'eyeOff', 3800);
        break;
      }
      case 'ghostBlock': {
        if (!mine) break;
        audio.sfx('ghost');
        ui.toast(`<b>${esc(ev.targetName || 'That roach')}</b> is wearing a Ghost Shell! Your accusation slid right off.`, 'warn', 'ghost', 3200);
        break;
      }
      case 'sprayed': {
        if (!mine) break;
        audio.sfx('sprayed');
        burst(ev.x, ev.z, 0x8dff4f, 12, 1.8, 1.4, 0.55, 0.4);
        ui.toast('Bug spray got you! Slowed and stunned for a moment.', 'bad', 'spray', 3000);
        break;
      }
      case 'squish': {
        audio.sfx('squish');
        const nm = ev.name || who(ev.id);
        const hiding = snap?.phase === 'search';
        const small = hiding && !mine
          ? 'A sneaky roach got flattened by the giant slipper!'
          : `The giant slipper flattened <b>${esc(nm)}</b>!`;
        queueAnnounce('SPLAT!', small, 'red', 1900);
        if (mine) ui.toast('SQUISHED by the giant slipper! Stunned 2s.', 'bad', 'slipper', 3000);
        break;
      }
      case 'fly': {
        if (mine) audio.sfx('fly');
        break;
      }
      case 'unmaskWin': {
        audio.sfx('unmaskOk');
        const actor = who(ev.id);
        const tgt = ev.targetName || who(ev.targetId);
        burst(ev.x, ev.z, 0x9dff5a, 20, 2.6, 1.8, 0.75);
        queueAnnounce('SPY UNMASKED!', `${esc(actor)} sniffed out <b>${esc(tgt)}</b> — CHASE!`, 'lime', 2000);
        if (mine) ui.toast(`You unmasked <b>${esc(tgt)}</b>! +2 pts — chase starts now!`, 'good', 'eye', 3200);
        break;
      }
      case 'accuseOk': {
        audio.sfx('correct');
        const tgt = ev.targetName || who(ev.targetId);
        queueAnnounce('CAUGHT BY GUESS!', `<b>${esc(tgt)}</b> was a Hider!`, 'red', 2000);
        if (mine) ui.toast(`Correct! You nailed <b>${esc(tgt)}</b>. +1 pt — chase starts now!`, 'good', 'check', 3200);
        break;
      }
      case 'decoy': {
        if (mine) burst(ev.x, ev.z, 0x38d6ff, 16, 2.4, 1.6, 0.65, 0.5);
        break;
      }
      case 'power': {
        if (!mine) break;
        const def = POWERUPS[ev.type];
        audio.sfx('power', { type: ev.type });
        if (def) burst(ev.x, ev.z, cssColor(def.color), 18, 2.4, 1.6, 0.7, 0.5);
        ui.toast(`Used <b>${esc(def ? def.name : ev.type)}</b>!`, 'good', def ? def.icon : 'sparkle', 2400);
        break;
      }
      case 'chase': {
        audio.setMusic('chase');
        audio.sfx('chase');
        queueAnnounce('CHASE!!', 'Hiders scatter — Seekers sprint and grab!', 'red', 2000);
        if (youRole === 'seeker') ui.toast('Chase! Sprint into Hiders to jail them.', 'info', 'target', 3000);
        else if (youRole === 'hider') ui.toast('Run! Seekers catch on touch — keep away!', 'warn', 'bolt', 3000);
        break;
      }
      case 'catch': {
        audio.sfx('catch');
        burst(ev.x, ev.z, 0xff5a4f, 18, 2.8, 1.8, 0.7, 0.45);
        burst(ev.x, ev.z, 0xffb52e, 12, 2.0, 1.4, 0.7, 0.45);
        renderer.addShake(0.28, 0.3);
        queueAnnounce('SQUEAK! CAUGHT!', `${esc(ev.name || who(ev.id))} got nabbed by ${esc(who(ev.by))}!`, 'red', 1900);
        if (mine) ui.toast(esc(ev.quip || 'Caught! Off to roach jail!'), 'bad', 'sad', 3400);
        break;
      }
      case 'dangerWarn': {
        if (ev.type === 'slipper') {
          audio.sfx('slipperWarn');
          queueAnnounce('GIANT SLIPPER INCOMING!', 'Get out of the red ring!', 'red', 1700);
          renderer.addShake(0.08, 0.3);
        } else {
          audio.sfx('sprayWarn');
          queueAnnounce('BUG SPRAY INCOMING!', 'Green cloud slows and stuns Hiders!', 'amber', 1700);
        }
        break;
      }
      case 'slipperHit': {
        audio.sfx('slipperHit');
        renderer.addShake(0.42, 0.34);
        burst(ev.x, ev.z, 0xd9c7a8, 18, 3.2, 1.6, 0.75, 0.3);
        burst(ev.x, ev.z, 0xd9c7a8, 12, 2.2, 2.2, 0.9, 0.3);
        break;
      }
      case 'sprayStart': {
        audio.sfx('sprayStart');
        ui.toast('Bug spray loose! Avoid the <b>green cloud</b> — it slows Hiders.', 'warn', 'spray', 3200);
        break;
      }
      case 'last15': {
        audio.sfx('last15');
        ui.pulseTimerShake();
        queueAnnounce('LAST 15 SECONDS!', 'Double-time panic — music goes turbo.', 'amber', 1800);
        break;
      }
      case 'tick': {
        audio.sfx('tick', { sec: ev.sec });
        break;
      }
      case 'dangerEnd':
      case 'end':
      default:
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// Local sessions (solo + tutorial)
// ---------------------------------------------------------------------------
function soloPlayers() {
  const players = [{ id: 'p0', name: app.profile.name, isBot: false }];
  for (let i = 1; i <= SOLO_BOT_COUNT; i++) {
    players.push({ id: 'p' + i, name: uniqueCpuName(players.map((p) => p.name)), isBot: true });
  }
  return players;
}

function guardMenuAction() {
  if (app._mapBusy || app.session || app.online) return false;
  if (!renderer || renderer.mode !== 'preview' || !renderer.world || renderer.mapId !== app.mapId) return false;
  audio.unlock();
  return true;
}

function beginLocalSession(kind, { round, rounds, players, startScores = {}, roleSetting = 'auto' }) {
  if (!renderer || !renderer.world || renderer.mapId !== app.mapId) return false;
  if (app.online) return false;
  const r = renderer;
  clearAnnounceQueue();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.hideJoinError();
  ui.clearTransient();
  resetInputState();
  const cfg = MAPS[app.mapId] || MAPS.bathroom;
  r.beginMatch({ youId: 'p0', view: r.camView, yaw: cfg.cameraYaw, sens: app.settings.sensitivity });
  r.setResults(null);
  r.setTarget(null);
  ui.resetHud();
  ui.showScreen(null);
  ui.setHudVisible(true);

  let match;
  try {
    match = new Match({
      mode: kind === 'tutorial' ? 'tutorial' : 'solo',
      mapId: app.mapId, world: r.world, players,
      round, rounds, roleSetting, startScores,
    });
  } catch (err) {
    console.error('[local] failed to build match', err);
    r.stopMatch();
    ui.setHudVisible(false);
    ui.showScreen('menu');
    return false;
  }
  const snap = match.getSnapshot('p0');
  const session = {
    kind, match, players: players.map((p) => ({ ...p })), rounds, round, mapId: app.mapId,
    roleSetting, startScores: { ...startScores },
    input: { forward: 0, strafe: 0, fly: false },
    acc: 0, snap, results: null,
    phase: 'playing', endingT: 0, recapT: 0, paused: false, introT: INTRO_TIME,
    targetId: null, sfx: { rope: false, clang: false }, recapIsFinal: false,
  };
  app.session = session;
  audio.sfx('start');
  audio.setMusic('search');
  showRoleIntro(snap, { round, rounds, tutorial: kind === 'tutorial' });
  return true;
}

function startSolo() {
  if (!guardMenuAction()) return;
  beginLocalSession('solo', {
    round: 1, rounds: DEFAULT_ROUNDS, players: soloPlayers(), startScores: {}, roleSetting: 'auto',
  });
}

function startTutorial() {
  if (!guardMenuAction()) return;
  const players = [{ id: 'p0', name: app.profile.name, isBot: false }];
  beginLocalSession('tutorial', { round: 1, rounds: 1, players, startScores: {}, roleSetting: 'auto' });
}

function enterLocalEnding(s) {
  if (!s || s.phase !== 'playing') return;
  const results = s.match.results;
  if (!results) return;
  s.results = results;
  s.phase = 'ending';
  s.endingT = 0;
  s.targetId = null;
  s.input.fly = false;
  s.sfx = { rope: false, clang: false };
  s.snap = s.match.getSnapshot('p0');
  renderer.setTarget(null);
  renderer.setResults(results);
  renderer.startEnding(results, s.snap);
  audio.setMusic('end');
  audio.sfx(results.winner === 'seekers' ? 'winSeeker' : 'winHider');
}

function openLocalRecap(s) {
  if (!s || app.session !== s || s.phase !== 'ending') return;
  const results = s.results;
  if (!results) return;
  const isTutorial = s.kind === 'tutorial' || !!results.tutorial;
  const isFinal = isTutorial || s.round >= s.rounds;
  s.phase = 'recap';
  s.recapIsFinal = isFinal;
  s.recapT = isFinal ? 0 : INTERMISSION;
  clearAnnounceQueue();
  ui.setHudVisible(false);
  ui.openRecap(results, {
    mode: isTutorial ? 'tutorial' : 'solo',
    youId: 'p0',
    isFinal,
    countdown: isFinal ? null : INTERMISSION,
    handlers: {
      again: () => localAgain(s),
      next: () => localNextRound(s),
      menu: () => leaveLocalToMenu(),
    },
  });
}

function localNextRound(s) {
  if (!s || app.session !== s || s.phase !== 'recap' || s.recapIsFinal) return;
  if (s.kind === 'tutorial') return;
  const totals = { ...((s.results && s.results.totals) || {}) };
  const nextRound = s.round + 1;
  if (nextRound > s.rounds) return;
  s.phase = 'between';
  beginLocalSession(s.kind, {
    round: nextRound, rounds: s.rounds, players: s.players,
    startScores: totals, roleSetting: s.roleSetting,
  });
}

function localAgain(s) {
  if (!s || app.session !== s || s.phase !== 'recap') return;
  if (s.kind === 'tutorial') {
    beginLocalSession('tutorial', { round: 1, rounds: 1, players: s.players, startScores: {} });
    return;
  }
  beginLocalSession('solo', {
    round: 1, rounds: s.rounds, players: s.players, startScores: {}, roleSetting: s.roleSetting,
  });
}

function leaveLocalToMenu(opts = {}) {
  const s = app.session;
  if (s) s.phase = 'left';
  app.session = null;
  clearAnnounceQueue();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  if (renderer) {
    renderer.stopMatch();
    renderer.setResults(null);
    renderer.setTarget(null);
  }
  ui.setHudVisible(false);
  resetInputState();
  ui.showScreen('menu');
  ui.setMapActive(app.mapId);
  audio.setMusic('menu');
  if (opts.skippedTutorial) {
    ui.toast('Tutorial skipped — dive into a real match whenever you’re ready!', 'info', 'gamepad', 2800);
  }
}

function tickLocal(s, dt, time) {
  const r = renderer;
  const m = s.match;
  const mv = readMoveInput();
  m.setInput('p0', { forward: mv.forward, strafe: mv.strafe, yaw: r.getYaw(), fly: s.input.fly });

  if (s.phase === 'playing') {
    if (!s.paused) {
      if (s.introT > 0) {
        s.introT = Math.max(0, s.introT - dt);
        s.input.fly = false;
        s.acc = 0;
      } else {
        s.acc += dt;
        let steps = 0;
        while (s.acc >= SIM_DT && steps < MAX_STEPS) {
          m.update(SIM_DT);
          s.acc -= SIM_DT;
          steps++;
        }
        if (steps > 0) {
          s.input.fly = false;
          if (s.acc > SIM_DT * 5) s.acc = 0;
        }
      }
    } else {
      s.input.fly = false;
      s.acc = 0;
    }
    const evs = m.drainEvents();
    s.snap = m.getSnapshot('p0');
    if (evs.length) handleEvents(evs, { youId: 'p0', snap: s.snap });
    if (m.phase === 'ended' && m.results) enterLocalEnding(s);
  } else if (s.phase === 'ending') {
    s.endingT += dt;
    updateEndingSfx(s.endingT, s.results, s.sfx);
    s.snap = m.getSnapshot('p0');
    if (s.endingT >= CINEMATIC_END) openLocalRecap(s);
  }

  if (!validateTarget(s.targetId, s.snap, 'p0')) {
    if (s.targetId) { s.targetId = null; r.setTarget(null); }
  }

  if (s.phase === 'playing' || s.phase === 'ending') {
    audio.setMusic(s.phase === 'playing' ? desiredMusic(s.snap) : 'end');
    ui.updateHud(s.snap, {
      youId: 'p0', view: r.camView, targetId: s.targetId,
      targetName: s.targetId ? targetNameOf(s.targetId, s.snap) : '',
      netLabel: s.kind === 'tutorial' ? 'TUTORIAL' : 'SOLO',
    });
  }
  r.sync(s.snap, dt, time);

  if (s.phase === 'recap' && !s.recapIsFinal) {
    s.recapT = Math.max(0, s.recapT - dt);
    ui.setRecapCountdown(s.recapT);
    if (s.recapT <= 0) localNextRound(s);
  }
}

// ---------------------------------------------------------------------------
// Local actions
// ---------------------------------------------------------------------------
function localPrimaryAction() {
  const s = app.session;
  if (!s || s.phase !== 'playing' || s.paused || s.introT > 0) return;
  const snap = s.snap;
  if (!snap || snap.phase === 'ended') return;
  const role = snap.you?.role;
  if (!s.targetId || !validateTarget(s.targetId, snap, 'p0')) {
    promptPickTarget();
    return;
  }
  const res = role === 'seeker' ? s.match.accuse('p0', s.targetId) : s.match.unmask('p0', s.targetId);
  const evs = s.match.drainEvents();
  const after = s.match.getSnapshot('p0');
  s.snap = after;
  if (evs.length) handleEvents(evs, { youId: 'p0', snap: after });
  if (res && res.ok === false) actionFail(res, after);
  if (s.phase === 'playing' && s.match.phase === 'ended' && s.match.results) enterLocalEnding(s);
  refreshHud();
}

function localUsePower() {
  const s = app.session;
  if (!s || s.phase !== 'playing' || s.paused || s.introT > 0) return;
  const res = s.match.usePower('p0');
  if (!res || res.ok === false) { actionFail(res, s.snap); return; }
  const evs = s.match.drainEvents();
  const snap = s.match.getSnapshot('p0');
  s.snap = snap;
  if (evs.length) handleEvents(evs, { youId: 'p0', snap });
  refreshHud();
}

// ---------------------------------------------------------------------------
// Pause / view / fly / action dispatchers
// ---------------------------------------------------------------------------
function openPauseCurrent() {
  const s = app.session;
  const o = app.online;
  if (s) {
    if (s.phase !== 'playing' || s.paused) return;
    s.paused = true;
    s.input.fly = false;
    s.acc = 0;
    resetInputState();
    ui.openPause(false);
    return;
  }
  if (o && o.phase === 'playing') {
    if (ui.isModalOpen('modal-pause')) return;
    resetInputState();
    ui.openPause(true);
  }
}

function resumeCurrent() {
  ui.closeModal('modal-pause');
  const s = app.session;
  if (s) { s.paused = false; s.acc = 0; }
  resetInputState();
}

function closePauseStack() {
  if (!ui.isModalOpen('modal-pause')) return false;
  for (const id of ['modal-credits', 'modal-howto', 'modal-settings', 'modal-pause']) {
    if (ui.isModalOpen(id)) ui.closeModal(id);
  }
  return true;
}

function leaveCurrentMatch() {
  if (app.session) { leaveLocalToMenu(); return; }
  const o = app.online;
  if (!o) { ui.closeAllModals(); ui.showScreen('menu'); return; }
  if (o.role === 'host') hostCloseRoomToMenu();
  else leaveGuestToMenu();
}

function requestFly() {
  const s = app.session;
  if (s) {
    if (s.phase !== 'playing' || s.paused || s.introT > 0) return;
    const y = s.snap?.you;
    if (!y || y.caught) return;
    if ((y.flyCd || 0) > 0 || (y.flyT || 0) > 0) { audio.sfx('back'); return; }
    s.input.fly = true;
    return;
  }
  const o = app.online;
  if (!o) return;
  if (o.role === 'host') {
    if (o.phase !== 'playing' || o.introT > 0) return;
    const y = o.snap?.you;
    if (!y || y.caught) return;
    if ((y.flyCd || 0) > 0 || (y.flyT || 0) > 0) { audio.sfx('back'); return; }
    o.flyQueued = true;
    return;
  }
  if (o.phase !== 'playing') return;
  const y = o.snap?.you;
  if (!y || y.caught) return;
  if ((y.flyCd || 0) > 0 || (y.flyT || 0) > 0) { audio.sfx('back'); return; }
  o.input.fly = true;
}

function primaryAction() {
  if (app.session) { localPrimaryAction(); return; }
  const o = app.online;
  if (!o) return;
  if (o.role === 'host') hostPrimaryAction(o);
  else guestPrimaryAction(o);
}

function primaryPowerAction() {
  if (app.session) { localUsePower(); return; }
  const o = app.online;
  if (!o) return;
  if (o.role === 'host') hostUsePower(o);
  else guestSendUse(o, 'power');
}

function cycleView() {
  if (!renderer) return;
  if (!inActivePlay()) return;
  renderer.cycleCamera();
  audio.sfx('toggle');
  refreshHud();
}

// ---------------------------------------------------------------------------
// Shared room helpers
// ---------------------------------------------------------------------------
function uniqueCpuName(usedNames) {
  const taken = new Set(usedNames.map((n) => String(n || '').toLowerCase()));
  for (let i = 0; i < 40; i++) {
    const n = randomOf(RANDOM_NAMES);
    if (!taken.has(n.toLowerCase())) return n;
  }
  let k = 1;
  while (taken.has(`roach ${k}`)) k++;
  return `Roach ${k}`;
}

function serializeLobby(state) {
  return {
    code: state.code,
    hostId: state.hostId || 'p0',
    players: (state.players || []).map((p) => ({
      id: p.id, name: p.name, isBot: !!p.isBot, connected: p.connected !== false,
    })),
    mapId: state.mapId,
    rounds: state.rounds,
    roleSetting: state.roleSetting,
    round: state.round || 1,
    startScores: { ...(state.startScores || {}) },
  };
}

function sanitizeLobbyState(state, hostId = 'p0') {
  if (!state || typeof state !== 'object') return null;
  const players = Array.isArray(state.players)
    ? state.players.filter((p) => p && p.id).slice(0, MAX_PLAYERS).map((p) => ({
      id: String(p.id), name: sanitizeName(p.name, 'Roach'), isBot: !!p.isBot, connected: p.connected !== false,
    }))
    : [];
  const rounds = Number(state.rounds);
  const rs = String(state.roleSetting);
  return {
    code: String(state.code || '').toUpperCase().slice(0, 8),
    hostId: String(state.hostId || hostId),
    players,
    mapId: MAPS[state.mapId] ? state.mapId : 'bathroom',
    rounds: [1, 3, 5].includes(rounds) ? rounds : DEFAULT_ROUNDS,
    roleSetting: ['auto', '1', '2'].includes(rs) ? rs : 'auto',
    round: Math.max(1, Number(state.round) || 1),
    startScores: state.startScores && typeof state.startScores === 'object' ? { ...state.startScores } : {},
  };
}

function cleanupOnline() {
  const o = app.online;
  app.online = null;
  if (o) {
    if (o._welcomeTimer) { clearTimeout(o._welcomeTimer); o._welcomeTimer = null; }
    if (o.net) { try { o.net.destroy(); } catch { /* ignore */ } o.net = null; }
  }
  resetInputState();
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(String(text));
      return true;
    }
  } catch { /* fall through to legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = String(text);
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

async function copyRoomCode() {
  const o = app.online;
  if (!o || !o.code) return;
  const ok = await copyText(o.code);
  if (ok) ui.toast(`Room code <b>${esc(o.code)}</b> copied — share it with 1–5 friends!`, 'good', 'copy', 2600);
  else ui.toast(`Couldn’t copy automatically. Room code: <b>${esc(o.code)}</b>`, 'warn', 'info', 3200);
}

async function copyInviteLink() {
  const o = app.online;
  if (!o || !o.code) return;
  const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(o.code)}`;
  const ok = await copyText(url);
  if (ok) ui.toast(`Invite link copied! Friends land straight in room <b>${esc(o.code)}</b>.`, 'good', 'link', 2800);
  else ui.toast(`Couldn’t copy automatically. Room code: <b>${esc(o.code)}</b>`, 'warn', 'info', 3200);
}

// ---------------------------------------------------------------------------
// HOST
// ---------------------------------------------------------------------------
async function hostCreateRoom() {
  if (app.session || app.online || app._mapBusy) return;
  if (!isPeerSupported()) {
    audio.sfx('wrong');
    ui.toast(esc(describeNetError({ type: 'browser-incompatible' }).message), 'bad', 'wifi', 3800);
    return;
  }
  audio.unlock();
  ui.hideJoinError();
  ui.showJoinDrawer(false);
  ui.showNetLoading('Opening a private nest…');

  const o = {
    role: 'host', net: null, code: null,
    state: {
      code: null, hostId: 'p0',
      players: [{ id: 'p0', name: app.profile.name, isBot: false, connected: true }],
      mapId: app.mapId, rounds: DEFAULT_ROUNDS, roleSetting: 'auto', round: 1, startScores: {},
    },
    phase: 'opening',
    match: null, snap: null, endSnap: null, acc: 0, snapAcc: 0, results: null,
    inputs: new Map(), pendingFly: new Set(), flyQueued: false,
    peers: new Map(), playerByPeer: new Map(), lastUse: new Map(),
    nextGuestNum: 1, nextCpuNum: 1,
    recapT: 0, endingT: 0, targetId: null, introT: 0,
    sfx: { rope: false, clang: false }, recapIsFinal: false, lastErrAt: 0,
  };

  const handlers = {
    onConnection: () => { /* guests announce themselves with a join message */ },
    onData: (peerId, data) => hostOnData(o, peerId, data),
    onDisconnect: (peerId, reason) => hostOnDisconnect(o, peerId, reason),
    onError: (info) => {
      const now = performance.now();
      if (now - (o.lastErrAt || 0) < 4000) return;
      o.lastErrAt = now;
      const msg = info && info.message ? info.message : 'The connection hiccuped.';
      ui.toast(`<b>Network hiccup</b> — ${esc(msg)}`, 'warn', 'wifi', 3400);
    },
  };

  let net;
  try {
    net = new HostNet(handlers, {});
  } catch (err) {
    ui.showNetLoading(null);
    audio.sfx('wrong');
    ui.toast(esc(describeNetError(err).message), 'bad', 'wifi', 3800);
    return;
  }
  o.net = net;
  app.online = o;

  try {
    const code = await net.openRoom();
    if (app.online !== o) return;
    o.code = code;
    o.state.code = code;
    o.phase = 'lobby';
    ui.showNetLoading(null);
    clearAnnounceQueue();
    ui.closeRecap(true);
    ui.closeAllModals();
    ui.clearTransient();
    if (renderer) {
      renderer.setResults(null);
      renderer.setTarget(null);
      renderer.stopMatch();
    }
    ui.setHudVisible(false);
    ui.showScreen('lobby');
    ui.renderLobby(serializeLobby(o.state), 'p0');
    audio.setMusic('menu');
    audio.sfx('ready');
  } catch (err) {
    if (app.online === o) {
      cleanupOnline();
    } else if (net) {
      try { net.destroy(); } catch { /* ignore */ }
    }
    ui.showNetLoading(null);
    audio.sfx('wrong');
    const info = describeNetError(err);
    ui.toast(`<b>${esc(info.title)}</b> — ${esc(info.message)}`, 'bad', 'wifi', 4400);
  }
}

function hostSendAll(o, msg) {
  if (!o || !o.net) return;
  for (const peerId of o.peers.values()) {
    try { o.net.send(peerId, msg); } catch { /* ignore */ }
  }
}

function hostPushLobby(o) {
  if (!o || app.online !== o) return;
  const state = serializeLobby(o.state);
  hostSendAll(o, { t: 'lobby', state });
  if (o.phase === 'lobby') ui.renderLobby(state, 'p0');
}

function hostHandleJoin(o, peerId, data) {
  if (!o || !o.net) return;
  const rawName = sanitizeName(data && data.name, 'Mystery Roach');

  const existingPid = o.playerByPeer.get(peerId);
  if (existingPid) {
    // Duplicate join from a known peer: resend welcome + lobby only.
    const state = serializeLobby(o.state);
    o.net.send(peerId, { t: 'welcome', id: existingPid, state });
    o.net.send(peerId, { t: 'lobby', state });
    return;
  }
  if (o.phase !== 'lobby') {
    o.net.send(peerId, { t: 'reject', code: o.phase === 'opening' ? 'NO_ROOM' : 'ROOM_STARTED' });
    setTimeout(() => { try { if (o.net) o.net.closePeer(peerId, 'rejected'); } catch { /* ignore */ } }, 1500);
    return;
  }
  if (o.state.players.length >= MAX_PLAYERS) {
    o.net.send(peerId, { t: 'reject', code: 'ROOM_FULL' });
    setTimeout(() => { try { if (o.net) o.net.closePeer(peerId, 'rejected'); } catch { /* ignore */ } }, 1500);
    return;
  }
  const pid = 'g' + (o.nextGuestNum++);
  const player = { id: pid, name: rawName, isBot: false, connected: true };
  o.state.players.push(player);
  o.peers.set(pid, peerId);
  o.playerByPeer.set(peerId, pid);
  o.inputs.set(pid, { forward: 0, strafe: 0, yaw: (MAPS[o.state.mapId] || MAPS.bathroom).cameraYaw });
  const state = serializeLobby(o.state);
  o.net.send(peerId, { t: 'welcome', id: pid, state });
  audio.sfx('join');
  ui.toast(`<b>${esc(player.name)}</b> joined the nest!`, 'good', 'users', 2600);
  hostPushLobby(o);
}

function hostOnData(o, peerId, data) {
  if (!o || app.online !== o || !data || typeof data !== 'object') return;
  const t = data.t;
  if (t === 'join') { hostHandleJoin(o, peerId, data); return; }
  const pid = o.playerByPeer.get(peerId);
  if (!pid) return;
  const player = o.state.players.find((p) => p.id === pid);
  if (!player) return;

  if (t === 'input') {
    if (o.phase !== 'playing') return;
    let inp = o.inputs.get(pid);
    if (!inp) {
      inp = { forward: 0, strafe: 0, yaw: (MAPS[o.state.mapId] || MAPS.bathroom).cameraYaw };
      o.inputs.set(pid, inp);
    }
    inp.forward = clamp(Number(data.f) || 0, -1, 1);
    inp.strafe = clamp(Number(data.s) || 0, -1, 1);
    if (Number.isFinite(data.yaw)) inp.yaw = data.yaw;
    if (data.fly && o.introT <= 0) o.pendingFly.add(pid);
    return;
  }

  if (t === 'use') {
    if (o.phase !== 'playing' || !o.match) return;
    const now = performance.now();
    const last = o.lastUse.get(peerId) || 0;
    if (now - last < 100) return;
    o.lastUse.set(peerId, now);
    const a = data.a;
    let res;
    if (a === 'power') res = o.match.usePower(pid);
    else if (a === 'accuse') res = o.match.accuse(pid, String(data.target || ''));
    else if (a === 'unmask') res = o.match.unmask(pid, String(data.target || ''));
    else return;
    hostFlushEvents(o);
    if (o.phase === 'playing' && o.match.phase === 'ended' && o.match.results) {
      enterHostEnding(o);
      return;
    }
    if (res && res.ok === false && o.phase === 'playing') {
      const peer = o.peers.get(pid);
      if (peer && o.net) {
        o.net.send(peer, { t: 'fail', res: { reason: res.reason, cd: res.cd, role: o.match.byId.get(pid)?.role } });
      }
    }
    return;
  }

  if (t === 'leave') {
    hostRemovePlayer(o, pid, peerId, 'left');
  }
}

function hostOnDisconnect(o, peerId, reason) {
  if (!o || app.online !== o) return;
  const pid = o.playerByPeer.get(peerId);
  if (!pid) return;
  hostRemovePlayer(o, pid, peerId, reason === 'replaced' ? 'replaced' : 'dropped');
}

function hostRemovePlayer(o, pid, peerId, why = 'dropped') {
  if (!o) return;
  if (!peerId) peerId = o.peers.get(pid) || null;
  if (peerId) o.playerByPeer.delete(peerId);
  o.peers.delete(pid);
  o.inputs.delete(pid);
  o.pendingFly.delete(pid);
  if (peerId && o.net) {
    try { o.net.closePeer(peerId, why); } catch { /* ignore */ }
  }
  const player = o.state.players.find((p) => p.id === pid);
  const name = player ? player.name : 'A roach';

  if (why === 'left' || why === 'kicked') {
    o.state.players = o.state.players.filter((p) => p.id !== pid);
  } else if (player) {
    player.connected = false;
  }

  if (o.phase === 'lobby') {
    // In the lobby, dropped players are removed right away so spots reopen.
    o.state.players = o.state.players.filter((p) => p.id !== pid && (p.connected !== false || p.id === 'p0'));
    if (why !== 'replaced') {
      audio.sfx('back');
      ui.toast(`<b>${esc(name)}</b> left the nest.`, 'warn', 'logout', 2200);
    }
    hostPushLobby(o);
    return;
  }
  if (why === 'replaced') return;
  ui.toast(`<b>${esc(name)}</b> dropped out — their roach stays put for this round.`, 'warn', 'wifi', 3000);
}

function hostFlushEvents(o) {
  if (!o || !o.match) return [];
  const evs = o.match.drainEvents();
  if (!evs.length) return evs;
  hostBroadcastEvents(o, evs);
  const snap = o.match.getSnapshot('p0');
  o.snap = snap;
  handleEvents(evs, { youId: 'p0', snap, youRole: snap.you?.role || null });
  return evs;
}

function hostBroadcastEvents(o, events) {
  if (!o || !o.net || !o.peers.size) return;
  for (const [pid, peerId] of o.peers) {
    const mine = [];
    for (const ev of events) {
      if (!ev || !ev.k) continue;
      if (PRIVATE_EVENTS.has(ev.k)) {
        if (ev.k === 'crumb') { if (ev.id && ev.id !== pid) continue; }
        else if (ev.id !== pid) continue;
      }
      mine.push(ev);
    }
    if (mine.length) {
      try { o.net.send(peerId, { t: 'ev', e: mine }); } catch { /* ignore */ }
    }
  }
}

function hostAddCpu() {
  const o = app.online;
  if (!o || o.role !== 'host' || o.phase !== 'lobby') return;
  if (o.state.players.length >= MAX_PLAYERS) {
    ui.toast('The nest is full — 6 roaches max!', 'warn', 'users', 2200);
    return;
  }
  const id = 'c' + (o.nextCpuNum++);
  o.state.players.push({
    id, name: uniqueCpuName(o.state.players.map((p) => p.name)), isBot: true, connected: true,
  });
  hostPushLobby(o);
}

function hostDelCpu() {
  const o = app.online;
  if (!o || o.role !== 'host' || o.phase !== 'lobby') return;
  for (let i = o.state.players.length - 1; i >= 0; i--) {
    if (o.state.players[i].isBot) { o.state.players.splice(i, 1); break; }
  }
  hostPushLobby(o);
}

function hostSetLobbyOption(key, value) {
  const o = app.online;
  if (!o || o.role !== 'host' || o.phase !== 'lobby') return;
  if (key === 'rounds') {
    const r = Number(value);
    if (![1, 3, 5].includes(r)) return;
    o.state.rounds = r;
  } else if (key === 'roleSetting') {
    if (!['auto', '1', '2'].includes(String(value))) return;
    o.state.roleSetting = String(value);
  } else return;
  hostPushLobby(o);
}

function hostStartMatch(o) {
  if (!o || app.online !== o || o.role !== 'host') return;
  if (o.phase !== 'lobby' && o.phase !== 'between') return;
  if (app._mapBusy) return;
  const prevPhase = o.phase;
  const state = o.state;
  const active = state.players.filter((p) => p.isBot || p.connected !== false || p.id === 'p0');
  if (active.length < MIN_PLAYERS) {
    if (prevPhase === 'between') { o.phase = 'recap'; hostRematch(o); return; }
    ui.toast('You need at least <b>2 roaches</b> to start — add a CPU or invite a friend!', 'warn', 'users', 2600);
    return;
  }
  if (active.length !== state.players.length) {
    for (const p of state.players) {
      if (active.includes(p)) continue;
      const deadPeer = o.peers.get(p.id);
      if (deadPeer) { o.playerByPeer.delete(deadPeer); o.peers.delete(p.id); }
      o.inputs.delete(p.id);
      o.pendingFly.delete(p.id);
    }
    state.players = active;
  }
  if (!renderer || renderer.mapId !== state.mapId || !renderer.world) {
    o.phase = prevPhase;
    ui.toast('The arena is still getting ready — try again in a second.', 'warn', 'info', 2200);
    return;
  }

  const mapCfg = MAPS[state.mapId] || MAPS.bathroom;
  let match;
  try {
    match = new Match({
      mode: 'online', mapId: state.mapId, world: renderer.world,
      players: state.players.map((p) => ({ id: p.id, name: p.name, isBot: !!p.isBot, connected: p.connected })),
      round: state.round, rounds: state.rounds, roleSetting: state.roleSetting, startScores: state.startScores,
    });
  } catch (err) {
    console.error('[host] match build failed', err);
    o.phase = prevPhase === 'between' ? 'recap' : 'lobby';
    ui.toast('Couldn’t start the round — try again.', 'bad', 'info', 2600);
    return;
  }

  closePauseStack();
  clearAnnounceQueue();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  resetInputState();

  o.match = match;
  o.acc = 0; o.snapAcc = 0; o.introT = INTRO_TIME; o.targetId = null;
  o.results = null; o.endSnap = null; o.endingT = 0; o.recapT = 0; o.recapIsFinal = false;
  o.flyQueued = false; o.pendingFly.clear(); o.sfx = { rope: false, clang: false }; o.lastUse.clear();
  const mapYaw = mapCfg.cameraYaw;
  for (const p of state.players) {
    if (p.id === 'p0' || p.isBot) continue;
    if (!o.inputs.has(p.id)) o.inputs.set(p.id, { forward: 0, strafe: 0, yaw: mapYaw });
    const inp = o.inputs.get(p.id);
    inp.forward = 0; inp.strafe = 0; inp.yaw = mapYaw;
  }

  const snap0 = match.getSnapshot('p0');
  o.snap = snap0;
  o.phase = 'playing';

  renderer.beginMatch({ youId: 'p0', view: renderer.camView, yaw: mapYaw, sens: app.settings.sensitivity });
  renderer.setResults(null);
  renderer.setTarget(null);
  ui.resetHud();
  ui.showScreen(null);
  ui.setHudVisible(true);
  audio.sfx('start');
  audio.setMusic('search');
  showRoleIntro(snap0, { round: state.round, rounds: state.rounds });

  hostSendAll(o, {
    t: 'start', round: state.round, rounds: state.rounds, mapId: state.mapId,
    roleSetting: state.roleSetting,
    players: state.players.map((p) => ({ id: p.id, name: p.name, isBot: !!p.isBot })),
    startScores: { ...state.startScores },
  });
  for (const [pid, peerId] of o.peers) {
    if (!o.net) break;
    o.net.send(peerId, { t: 'snap', s: match.getSnapshot(pid) });
  }
}

function enterHostEnding(o) {
  if (!o || o.phase !== 'playing') return;
  const m = o.match;
  const results = m && m.results;
  if (!results) return;
  o.results = results;
  o.phase = 'ending';
  o.endingT = 0;
  o.recapIsFinal = o.state.round >= o.state.rounds;
  o.recapT = 0;
  o.targetId = null;
  o.flyQueued = false;
  o.pendingFly.clear();
  o.sfx = { rope: false, clang: false };
  o.snap = m.getSnapshot('p0');
  closePauseStack();
  clearAnnounceQueue();
  if (renderer) {
    renderer.setTarget(null);
    renderer.setResults(results);
    renderer.startEnding(results, o.snap);
  }
  audio.setMusic('end');
  audio.sfx(results.winner === 'seekers' ? 'winSeeker' : 'winHider');
  if (o.net) {
    for (const [pid, peerId] of o.peers) {
      const s = m.getSnapshot(pid);
      try {
        o.net.send(peerId, { t: 'snap', s: { ...s, phase: 'ended', danger: null, clouds: [], decoys: [] } });
        o.net.send(peerId, { t: 'end', results });
      } catch { /* ignore */ }
    }
  }
}

function hostOpenRecap(o) {
  if (!o || app.online !== o || o.phase !== 'ending') return;
  const isFinal = o.state.round >= o.state.rounds;
  o.phase = 'recap';
  o.recapIsFinal = isFinal;
  o.recapT = isFinal ? 0 : INTERMISSION;
  clearAnnounceQueue();
  ui.setHudVisible(false);
  if (o.net) {
    hostSendAll(o, {
      t: 'recap', final: isFinal, intermission: INTERMISSION,
      nextRound: isFinal ? null : o.state.round + 1,
    });
  }
  ui.openRecap(o.results, {
    mode: 'host', youId: 'p0', isFinal,
    countdown: isFinal ? null : INTERMISSION,
    handlers: {
      again: () => hostRematch(o),
      next: () => hostNextRound(o),
      menu: () => hostCloseRoomToMenu(),
    },
  });
}

function hostNextRound(o) {
  if (!o || app.online !== o || o.phase !== 'recap' || o.recapIsFinal) return;
  const results = o.results;
  const active = o.state.players.filter((p) => p.isBot || p.connected !== false || p.id === 'p0');
  if (active.length < MIN_PLAYERS) {
    // Not enough roaches left: fall back to the lobby with current totals reset.
    o.phase = 'between';
    hostRematch(o);
    return;
  }
  const nextRound = o.state.round + 1;
  if (nextRound > o.state.rounds) return;
  o.recapT = 0;
  o.phase = 'between';
  o.state.round = nextRound;
  o.state.startScores = { ...((results && results.totals) || {}) };
  hostStartMatch(o);
}

function hostRematch(o) {
  if (!o || app.online !== o || o.role !== 'host') return;
  if (o.phase !== 'recap' && o.phase !== 'between') return;
  o.phase = 'between';
  o.state.round = 1;
  o.state.startScores = {};
  // Drop disconnected guests; keep host, connected guests and CPUs.
  for (const p of [...o.state.players]) {
    if (p.id === 'p0' || p.isBot || p.connected !== false) continue;
    o.state.players = o.state.players.filter((x) => x.id !== p.id);
    const deadPeer = o.peers.get(p.id);
    if (deadPeer) { o.playerByPeer.delete(deadPeer); o.peers.delete(p.id); }
    o.inputs.delete(p.id);
    o.pendingFly.delete(p.id);
  }
  o.match = null; o.snap = null; o.endSnap = null; o.results = null; o.targetId = null;
  o.recapIsFinal = false; o.endingT = 0; o.recapT = 0; o.introT = 0; o.acc = 0; o.snapAcc = 0;
  o.flyQueued = false; o.sfx = { rope: false, clang: false };
  o.pendingFly.clear();
  closePauseStack();
  clearAnnounceQueue();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  if (renderer) {
    renderer.stopMatch();
    renderer.setResults(null);
    renderer.setTarget(null);
  }
  ui.setHudVisible(false);
  resetInputState();
  o.phase = 'lobby';
  const state = serializeLobby(o.state);
  hostSendAll(o, { t: 'lobby', state });
  ui.showScreen('lobby');
  ui.renderLobby(state, 'p0');
  audio.setMusic('menu');
  audio.sfx('ready');
}

function hostCloseRoomToMenu() {
  const o = app.online;
  if (o && o.role === 'host') {
    if (o.net) {
      try { hostSendAll(o, { t: 'reject', code: 'HOST_LEFT' }); } catch { /* ignore */ }
      try { o.net.destroy(); } catch { /* ignore */ }
    }
  }
  cleanupOnline();
  closePauseStack();
  clearAnnounceQueue();
  ui.showNetLoading(null);
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  ui.setHudVisible(false);
  ui.hideJoinError();
  ui.showJoinDrawer(false);
  resetInputState();
  ui.showScreen('menu');
  audio.setMusic('menu');
  void restoreMenuArena();
}

function hostPrimaryAction(o) {
  if (!o || app.online !== o || o.phase !== 'playing' || !o.match || o.introT > 0) return;
  const snap = o.snap;
  const role = snap?.you?.role;
  if (!o.targetId || !validateTarget(o.targetId, snap, 'p0')) { promptPickTarget(); return; }
  const res = role === 'seeker' ? o.match.accuse('p0', o.targetId) : o.match.unmask('p0', o.targetId);
  hostFlushEvents(o);
  if (res && res.ok === false) actionFail(res, o.snap);
  if (o.phase === 'playing' && o.match.phase === 'ended' && o.match.results) enterHostEnding(o);
  refreshHud();
}

function hostUsePower(o) {
  if (!o || app.online !== o || o.phase !== 'playing' || !o.match || o.introT > 0) return;
  const res = o.match.usePower('p0');
  if (!res || res.ok === false) { actionFail(res, o.snap); return; }
  hostFlushEvents(o);
  refreshHud();
}

function hostTick(o, dt, time) {
  if (!o || app.online !== o) return;
  if (o.phase === 'opening' || o.phase === 'lobby' || o.phase === 'between') return;
  const r = renderer;
  const m = o.match;

  if (o.phase === 'playing') {
    if (!m) return;
    const mv = readMoveInput();
    m.setInput('p0', { forward: mv.forward, strafe: mv.strafe, yaw: r.getYaw(), fly: !!o.flyQueued });
    for (const [pid, inp] of o.inputs) {
      if (pid === 'p0') continue;
      m.setInput(pid, { forward: inp.forward, strafe: inp.strafe, yaw: inp.yaw, fly: o.pendingFly.has(pid) });
    }
    if (o.introT > 0) {
      o.introT = Math.max(0, o.introT - dt);
      o.flyQueued = false;
      o.pendingFly.clear();
      o.acc = 0;
    } else {
      o.acc += dt;
      let steps = 0;
      while (o.acc >= SIM_DT && steps < MAX_STEPS) {
        m.update(SIM_DT);
        o.acc -= SIM_DT;
        steps++;
      }
      if (steps > 0) {
        o.flyQueued = false;
        o.pendingFly.clear();
        if (o.acc > SIM_DT * 5) o.acc = 0;
      }
    }
    hostFlushEvents(o);
    if (m.phase === 'ended' && m.results) enterHostEnding(o);
  } else if (o.phase === 'ending') {
    o.endingT += dt;
    updateEndingSfx(o.endingT, o.results, o.sfx);
  }

  if (o.phase === 'playing' || o.phase === 'ending') {
    if (!m) return;
    o.snap = m.getSnapshot('p0');
    if (o.targetId && !validateTarget(o.targetId, o.snap, 'p0')) {
      o.targetId = null;
      r.setTarget(null);
    }
    audio.setMusic(o.phase === 'playing' ? desiredMusic(o.snap) : 'end');
    ui.updateHud(o.snap, {
      youId: 'p0', view: r.camView, targetId: o.targetId,
      targetName: o.targetId ? targetNameOf(o.targetId, o.snap) : '',
      netLabel: 'ROOM ' + (o.code || '-----'),
    });
    r.sync(o.snap, dt, time);

    // Broadcast snapshots at SNAPSHOT_HZ
    o.snapAcc += dt;
    if (o.snapAcc >= SNAP_DT) {
      o.snapAcc = Math.min(o.snapAcc - SNAP_DT, SNAP_DT);
      if (o.net && o.peers.size) {
        for (const [pid, peerId] of o.peers) {
          if (!o.net) break;
          try { o.net.send(peerId, { t: 'snap', s: m.getSnapshot(pid) }); } catch { /* ignore */ }
        }
      }
    }
    if (o.phase === 'ending' && o.endingT >= CINEMATIC_FINAL) hostOpenRecap(o);
  } else if (o.phase === 'recap') {
    const view = o.endSnap || o.snap;
    if (view) r.sync(view, dt, time);
    if (!o.recapIsFinal) {
      o.recapT = Math.max(0, o.recapT - dt);
      ui.setRecapCountdown(o.recapT);
      if (o.recapT <= 0) hostNextRound(o);
    }
  }
}

// ---------------------------------------------------------------------------
// GUEST
// ---------------------------------------------------------------------------
function clearWelcomeTimer(o) {
  if (o && o._welcomeTimer) { clearTimeout(o._welcomeTimer); o._welcomeTimer = null; }
}

async function joinRoom(codeRaw) {
  if (app.session || app.online || app._mapBusy) return;
  const code = String(codeRaw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (code.length !== 5) {
    ui.setJoinError('Room codes are exactly 5 letters.');
    audio.sfx('wrong');
    return;
  }
  if (!isPeerSupported()) {
    ui.setJoinError(describeNetError({ type: 'browser-incompatible' }).message);
    audio.sfx('wrong');
    return;
  }
  audio.unlock();
  ui.hideJoinError();
  ui.showNetLoading('Knocking on the nest…');

  const o = {
    role: 'guest', net: null, code, id: null, state: null,
    phase: 'connecting', snap: null, endSnap: null, results: null,
    targetId: null, input: { forward: 0, strafe: 0, fly: false }, inputAcc: 0,
    endingT: 0, recapT: 0, recapIsFinal: false, recapWaiting: false, bannerShown: false,
    meta: null, sfx: { rope: false, clang: false },
    pendingEvents: [], pendingEnd: null, lastErrAt: 0, _welcomeTimer: null,
  };

  const handlers = {
    onOpen: () => {
      if (app.online !== o) return;
      try { o.net && o.net.send({ t: 'join', name: app.profile.name }); } catch { /* ignore */ }
      clearWelcomeTimer(o);
      o._welcomeTimer = setTimeout(() => {
        if (app.online === o && o.phase === 'connecting') {
          failJoin(o, 'The host didn’t answer. Check the 5-letter code and try again.');
        }
      }, 9000);
    },
    onData: (data) => guestOnData(o, data),
    onClose: (reason) => guestOnClose(o, reason),
    onError: (info) => {
      const now = performance.now();
      if (now - (o.lastErrAt || 0) < 3000) return;
      o.lastErrAt = now;
      const msg = info && info.message ? info.message : 'The connection wobbled.';
      ui.toast(`<b>Network hiccup</b> — ${esc(msg)}`, 'warn', 'wifi', 3000);
    },
  };

  let net;
  try {
    net = new GuestNet(handlers, {});
  } catch (err) {
    ui.showNetLoading(null);
    ui.setJoinError(describeNetError(err).message);
    audio.sfx('wrong');
    return;
  }
  o.net = net;
  app.online = o;

  try {
    await net.connect(code);
  } catch (err) {
    if (app.online !== o) return;
    clearWelcomeTimer(o);
    cleanupOnline();
    ui.showNetLoading(null);
    ui.setJoinError(describeNetError(err).message);
    audio.sfx('wrong');
    ui.showScreen('menu');
  }
}

function failJoin(o, msg) {
  if (app.online !== o) return;
  clearWelcomeTimer(o);
  cleanupOnline();
  ui.showNetLoading(null);
  ui.setJoinError(msg || 'Could not join that room.');
  audio.sfx('wrong');
  ui.showScreen('menu');
}

function guestOnData(o, msg) {
  if (!o || app.online !== o || !msg || typeof msg !== 'object') return;
  switch (msg.t) {
    case 'welcome': guestHandleWelcome(o, msg); break;
    case 'reject': {
      const code = msg.code || 'UNKNOWN';
      if (o.phase === 'connecting') failJoin(o, describeNetError({ code }).message);
      else guestKickToMenu(o, code);
      break;
    }
    case 'lobby': guestHandleLobby(o, msg); break;
    case 'start': guestHandleStart(o, msg); break;
    case 'snap': guestHandleSnap(o, msg); break;
    case 'ev': if (Array.isArray(msg.e)) guestHandleEvents(o, msg.e); break;
    case 'end': guestHandleEnd(o, msg); break;
    case 'recap': guestHandleRecap(o, msg); break;
    case 'fail': if (msg.res) actionFail(msg.res, o.snap); break;
    default: break;
  }
}

function guestHandleWelcome(o, msg) {
  if (o.phase !== 'connecting') return;
  clearWelcomeTimer(o);
  const state = sanitizeLobbyState(msg.state, 'p0');
  if (!state) { failJoin(o, 'The room sent a bad lobby. Try joining again.'); return; }
  o.id = String(msg.id || 'g1');
  o.state = state;
  o.phase = 'lobby';
  ui.showNetLoading(null);
  ui.hideJoinError();
  ui.showJoinDrawer(false);
  ui.clearTransient();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.setHudVisible(false);
  ui.showScreen('lobby');
  ui.renderLobby(serializeLobby(state), o.id);
  audio.setMusic('menu');
  audio.sfx('join');
  ui.toast('You slipped into the nest! Wait for the host to start.', 'good', 'check', 2400);
}

function guestHandleLobby(o, msg) {
  if (o.phase === 'connecting' || o.phase === 'starting') return;
  const state = sanitizeLobbyState(msg.state, o.state?.hostId || 'p0');
  if (!state) return;
  if (o.phase === 'lobby') {
    o.state = state;
    ui.renderLobby(serializeLobby(state), o.id);
    return;
  }
  // Host sent everyone back to the lobby (rematch).
  o.state = state;
  o.phase = 'lobby';
  o.snap = null; o.endSnap = null; o.results = null; o.targetId = null;
  o.pendingEvents = []; o.pendingEnd = null; o.endingT = 0; o.recapT = 0; o.recapIsFinal = false;
  o.recapWaiting = false; o.bannerShown = false; o.inputAcc = 0;
  o.input = { forward: 0, strafe: 0, fly: false };
  clearAnnounceQueue();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  ui.setHudVisible(false);
  resetInputState();
  if (renderer) {
    renderer.stopMatch();
    renderer.setResults(null);
    renderer.setTarget(null);
  }
  ui.showScreen('lobby');
  ui.renderLobby(serializeLobby(state), o.id);
  audio.setMusic('menu');
  audio.sfx('ready');
}

async function guestHandleStart(o, msg) {
  if (!o || app.online !== o) return;
  if (o.phase === 'starting' || o.phase === 'playing') return;
  if (!msg || !Array.isArray(msg.players)) return;
  const mapId = MAPS[msg.mapId] ? msg.mapId : 'bathroom';
  const round = Math.max(1, Number(msg.round) || 1);
  const rounds = Math.max(1, Number(msg.rounds) || DEFAULT_ROUNDS);
  const roleSetting = ['auto', '1', '2'].includes(String(msg.roleSetting)) ? String(msg.roleSetting) : 'auto';
  o.meta = {
    mapId, round, rounds, roleSetting,
    players: msg.players.filter((p) => p && p.id).map((p) => ({ id: String(p.id), name: sanitizeName(p.name, 'Roach'), isBot: !!p.isBot })),
    startScores: msg.startScores && typeof msg.startScores === 'object' ? { ...msg.startScores } : {},
  };
  o.phase = 'starting';
  closePauseStack();
  clearAnnounceQueue();
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  ui.setRecapNextText('');
  ui.setHudVisible(false);
  resetInputState();
  ui.showScreen(null);
  ui.showNetLoading('Preparing arena…');
  try {
    if (!renderer) throw new Error('Renderer not ready');
    if (renderer.mapId !== mapId || !renderer.world) {
      await loadArena(mapId, {
        onProgress: (p) => ui.showNetLoading(`Preparing ${(MAPS[mapId] || MAPS.bathroom).name}… ${Math.round(clamp(p, 0, 1) * 100)}%`),
      });
    }
  } catch (err) {
    if (app.online === o) {
      console.error('[guest] arena load failed', err);
      try { o.net && o.net.send({ t: 'leave' }); } catch { /* ignore */ }
      failJoin(o, 'Couldn’t load that arena. Check your connection and try again.');
    }
    return;
  }
  if (app.online !== o) return;
  ui.showNetLoading(null);

  o.snap = null; o.endSnap = null; o.results = null; o.targetId = null;
  o.input = { forward: 0, strafe: 0, fly: false }; o.inputAcc = 0;
  o.endingT = 0; o.recapT = 0; o.recapIsFinal = false; o.recapWaiting = false; o.bannerShown = false;
  o.sfx = { rope: false, clang: false }; o.pendingEvents = []; o.pendingEnd = null;
  renderer.beginMatch({
    youId: o.id, view: renderer.camView, yaw: (MAPS[mapId] || MAPS.bathroom).cameraYaw,
    sens: app.settings.sensitivity,
  });
  renderer.setResults(null);
  renderer.setTarget(null);
  ui.resetHud();
  ui.showScreen(null);
  ui.setHudVisible(true);
  o.phase = 'playing';
  audio.sfx('start');
  audio.setMusic('search');

  if (o.pendingEvents.length) {
    const evs = o.pendingEvents;
    o.pendingEvents = [];
    handleEvents(evs, guestCtx(o));
  }
  if (o.pendingEnd) {
    const pe = o.pendingEnd;
    o.pendingEnd = null;
    guestApplyEnd(o, pe.results);
    return;
  }
  if (o.snap) guestAfterSnap(o, true);
}

function guestCtx(o) {
  const snap = o.snap || o.endSnap || null;
  return { youId: o.id, snap, youRole: snap?.you?.role || null };
}

function guestAfterSnap(o, force = false) {
  const snap = o.snap;
  if (!snap || o.phase !== 'playing') return;
  if (!o.bannerShown || force) {
    if (snap.you && snap.you.role) {
      o.bannerShown = true;
      showRoleIntro(snap, {
        round: o.meta?.round || snap.round || 1,
        rounds: o.meta?.rounds || snap.rounds || 1,
        guest: true,
      });
    }
  }
  refreshHud();
}

function guestHandleSnap(o, msg) {
  if (!msg || !msg.s) return;
  const s = msg.s;
  if (s.phase === 'ended') return; // the 'end' message carries authoritative results
  if (o.phase === 'playing') {
    o.snap = s;
    guestAfterSnap(o);
  } else if (o.phase === 'starting') {
    o.snap = s;
  }
}

function guestHandleEvents(o, events) {
  if (o.phase === 'playing' || o.phase === 'ending' || o.phase === 'recap') {
    handleEvents(events, guestCtx(o));
  } else if (o.phase === 'starting') {
    for (const ev of events) o.pendingEvents.push(ev);
  }
}

function guestHandleEnd(o, msg) {
  if (!msg || !msg.results) return;
  if (o.phase === 'starting') { o.pendingEnd = { results: msg.results }; return; }
  if (o.phase !== 'playing') return;
  guestApplyEnd(o, msg.results);
}

function guestApplyEnd(o, results) {
  if (!results) return;
  o.results = results;
  o.phase = 'ending';
  o.endingT = 0;
  o.targetId = null;
  o.input.fly = false;
  o.sfx = { rope: false, clang: false };
  closePauseStack();
  clearAnnounceQueue();
  o.endSnap = o.snap ? { ...o.snap, phase: 'ended', danger: null, clouds: [], decoys: [] } : null;
  if (renderer) {
    renderer.setTarget(null);
    renderer.setResults(results);
    renderer.startEnding(results, o.endSnap);
  }
  audio.setMusic('end');
  audio.sfx(results.winner === 'seekers' ? 'winSeeker' : 'winHider');
}

function guestHandleRecap(o, msg = {}) {
  if (o.phase !== 'ending' || !o.results) return;
  const final = !!msg.final;
  o.phase = 'recap';
  o.recapIsFinal = final;
  o.recapWaiting = false;
  o.recapT = final ? 0 : (toNum(msg.intermission, INTERMISSION, 1, 120));
  closePauseStack();
  clearAnnounceQueue();
  ui.setHudVisible(false);
  ui.openRecap(o.results, {
    mode: 'guest', youId: o.id, isFinal: final,
    countdown: final ? null : o.recapT,
    handlers: { menu: () => leaveGuestToMenu() },
  });
  if (!final) ui.setRecapCountdown(o.recapT);
}

function guestKickToMenu(o, code) {
  if (app.online !== o) return;
  const info = describeNetError({ code: code || 'HOST_LEFT' });
  clearWelcomeTimer(o);
  cleanupOnline();
  closePauseStack();
  clearAnnounceQueue();
  ui.showNetLoading(null);
  ui.setHudVisible(false);
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  ui.setRecapNextText('');
  if (renderer) { renderer.setResults(null); renderer.setTarget(null); }
  resetInputState();
  void restoreMenuArena();
  ui.showScreen('menu');
  audio.setMusic('menu');
  audio.sfx('wrong');
  ui.toast(`<b>${esc(info.title)}</b> — ${esc(info.message)}`, 'bad', 'wifi', 4400);
}

function guestOnClose(o, reason) {
  if (app.online !== o) return;
  if (o.phase === 'connecting') {
    const code = reason === 'host-left' ? 'HOST_LEFT' : reason === 'left' ? 'CONNECTION_LOST' : 'NO_ROOM';
    clearWelcomeTimer(o);
    cleanupOnline();
    ui.showNetLoading(null);
    ui.setJoinError(describeNetError({ code }).message);
    audio.sfx('wrong');
    ui.showScreen('menu');
    return;
  }
  guestKickToMenu(o, reason === 'host-left' || reason === 'left' ? 'HOST_LEFT' : 'CONNECTION_LOST');
}

function leaveGuestToMenu(opts = {}) {
  const o = app.online;
  if (o && o.role === 'guest' && !opts.skipLeave) {
    try { o.net && o.net.send({ t: 'leave' }); } catch { /* ignore */ }
    try { o.net && o.net.close('left'); } catch { /* ignore */ }
  }
  clearWelcomeTimer(o);
  cleanupOnline();
  closePauseStack();
  clearAnnounceQueue();
  ui.showNetLoading(null);
  ui.setHudVisible(false);
  ui.closeRecap(true);
  ui.closeAllModals();
  ui.clearTransient();
  ui.setRecapNextText('');
  if (renderer) { renderer.setResults(null); renderer.setTarget(null); }
  resetInputState();
  void restoreMenuArena();
  ui.showScreen('menu');
  audio.setMusic('menu');
  if (!opts.silent) audio.sfx('back');
}

function guestPrimaryAction(o) {
  if (!o || app.online !== o || o.phase !== 'playing') return;
  const snap = o.snap;
  const y = snap?.you;
  if (!y) return;
  if (!o.targetId || !validateTarget(o.targetId, snap, o.id)) { promptPickTarget(); return; }
  if (y.role === 'seeker') guestSendUse(o, 'accuse');
  else if (y.role === 'hider') guestSendUse(o, 'unmask');
  else actionFail({ reason: 'phase' }, snap);
}

function guestSendUse(o, a) {
  if (!o || app.online !== o || o.role !== 'guest' || o.phase !== 'playing' || !o.net) return;
  const snap = o.snap;
  const y = snap?.you;
  if (!y) return;
  if (a === 'power') {
    if (y.role !== 'hider' || y.caught) { actionFail({ reason: 'role' }, snap); return; }
    if (!y.powerup) { actionFail({ reason: 'empty' }, snap); return; }
  } else if (a === 'accuse' || a === 'unmask') {
    if (!o.targetId || !validateTarget(o.targetId, snap, o.id)) { promptPickTarget(); return; }
    if (a === 'accuse') {
      if (y.role !== 'seeker' || y.caught || (y.guessesLeft || 0) <= 0 || (y.guessCd || 0) > 0 || (y.stun || 0) > 0) {
        actionFail({
          reason: (y.guessCd || 0) > 0 ? 'cooldown' : (y.guessesLeft || 0) <= 0 ? 'empty' : (y.stun || 0) > 0 ? 'stunned' : 'role',
          cd: y.guessCd,
        }, snap);
        return;
      }
    } else if (y.role !== 'hider' || y.caught || (y.unmaskCd || 0) > 0 || (y.stun || 0) > 0) {
      actionFail({
        reason: (y.unmaskCd || 0) > 0 ? 'cooldown' : (y.stun || 0) > 0 ? 'stunned' : 'role',
        cd: y.unmaskCd,
      }, snap);
      return;
    }
  } else return;
  try { o.net.send({ t: 'use', a, target: o.targetId || '' }); } catch { /* ignore */ }
}

function guestTick(o, dt, time) {
  if (!o || app.online !== o) return;
  if (o.phase === 'connecting' || o.phase === 'lobby' || o.phase === 'starting') return;
  const r = renderer;
  if (o.phase === 'playing' && o.snap) {
    const mv = readMoveInput();
    o.input.forward = mv.forward;
    o.input.strafe = mv.strafe;
    o.inputAcc += dt;
    if (o.net) {
      if (o.input.fly) {
        try { o.net.send({ t: 'input', f: mv.forward, s: mv.strafe, yaw: r.getYaw(), fly: true }); } catch { /* ignore */ }
        o.input.fly = false;
        o.inputAcc = 0;
      } else if (o.inputAcc >= INP_DT) {
        try { o.net.send({ t: 'input', f: mv.forward, s: mv.strafe, yaw: r.getYaw(), fly: false }); } catch { /* ignore */ }
        o.inputAcc = 0;
      }
    }
    if (o.targetId && !validateTarget(o.targetId, o.snap, o.id)) o.targetId = null;
    audio.setMusic(desiredMusic(o.snap));
    ui.updateHud(o.snap, {
      youId: o.id, view: r.camView, targetId: o.targetId,
      targetName: o.targetId ? targetNameOf(o.targetId, o.snap) : '',
      netLabel: 'ROOM ' + (o.code || '-----'),
    });
    r.sync(o.snap, dt, time);
  } else if (o.phase === 'ending') {
    o.endingT += dt;
    updateEndingSfx(o.endingT, o.results, o.sfx);
    audio.setMusic('end');
    if (o.endSnap) r.sync(o.endSnap, dt, time);
  } else if (o.phase === 'recap') {
    audio.setMusic('end');
    if (o.endSnap) r.sync(o.endSnap, dt, time);
    if (!o.recapIsFinal) {
      o.recapT = Math.max(0, o.recapT - dt);
      ui.setRecapCountdown(o.recapT);
      if (o.recapT <= 0 && !o.recapWaiting) {
        o.recapWaiting = true;
        ui.setRecapCountdown(null);
        ui.setRecapNextText('Waiting for the host to start the next round…');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Modals & menu bindings
// ---------------------------------------------------------------------------
async function openCredits() {
  ui.openModal('modal-credits');
  if (app.creditsLoaded || app.creditsLoading) return;
  app.creditsLoading = true;
  try {
    const res = await fetch(new URL('credits.txt', document.baseURI).href, { cache: 'force-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    ui.setCredits(text.trim());
    app.creditsLoaded = true;
  } catch (err) {
    console.warn('[credits] load failed', err);
    ui.setCredits('Model credits couldn’t be loaded right now.\nThey live in public/credits.txt inside the project folder.');
  } finally {
    app.creditsLoading = false;
  }
}

function saveRename() {
  const input = $('rename-input');
  const nm = sanitizeName(input ? input.value : app.profile.name, randomOf(RANDOM_NAMES));
  app.profile.name = nm;
  saveProfile();
  ui.setProfileName(nm);
  if (input) input.value = nm;
  ui.closeModal('modal-rename');
  const o = app.online;
  if (o && o.role === 'host' && o.phase === 'lobby') {
    const me = o.state.players.find((p) => p.id === 'p0');
    if (me) me.name = nm;
    hostPushLobby(o);
    ui.toast('Nickname updated for the lobby!', 'good', 'check', 1800);
  }
}

function handleRoomParam() {
  let code = null;
  try {
    const params = new URLSearchParams(location.search);
    const raw = params.get('room');
    if (raw) code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  } catch { /* ignore */ }
  if (!code) return;
  try {
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch { /* ignore */ }
  if (code.length === 5) {
    ui.showJoinDrawer(true, code);
    setTimeout(() => { if (app.ready) joinRoom(code); }, 280);
  } else {
    ui.showJoinDrawer(true, '');
    ui.setJoinError('That invite link had a broken room code.');
  }
}

function bindUI() {
  // ---- settings controls
  const vol = $('set-volume');
  if (vol) vol.addEventListener('input', () => {
    app.settings.volume = clamp((Number(vol.value) || 0) / 100, 0, 1);
    const lbl = $('set-volume-val');
    if (lbl) lbl.textContent = `${Math.round(app.settings.volume * 100)}%`;
    saveSettings();
    applyAudioSettings();
  });
  const sens = $('set-sens');
  if (sens) sens.addEventListener('input', () => {
    app.settings.sensitivity = clamp(Number(sens.value) || 1, 0.4, 2.2);
    const lbl = $('set-sens-val');
    if (lbl) lbl.textContent = `${app.settings.sensitivity.toFixed(1)}×`;
    if (renderer) renderer.setLookSensitivity(app.settings.sensitivity);
    saveSettings();
  });
  const setMusic = $('set-music');
  if (setMusic) setMusic.addEventListener('change', () => {
    app.settings.music = !!setMusic.checked;
    saveSettings();
    applyAudioSettings();
  });
  const setMute = $('set-mute');
  if (setMute) setMute.addEventListener('change', () => {
    app.settings.mute = !!setMute.checked;
    saveSettings();
    audio.unlock();
    applyAudioSettings();
  });
  for (const b of document.querySelectorAll('#set-quality button')) {
    b.addEventListener('click', () => {
      const q = b.dataset.v;
      if (!['auto', 'high', 'medium', 'low'].includes(q)) return;
      app.settings.quality = q;
      saveSettings();
      if (renderer) renderer.setQuality(q);
      ui.syncSettings(app.settings);
    });
  }
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };

  // ---- sound + modals
  on('btn-mute-menu', () => toggleMute());
  on('btn-mute-hud', () => toggleMute());
  on('btn-settings', () => { ui.syncSettings(app.settings); ui.openModal('modal-settings'); });
  on('btn-howto', () => ui.openModal('modal-howto'));
  on('btn-credits', () => { void openCredits(); });
  on('btn-credits-from-settings', () => { void openCredits(); });

  // ---- rename
  on('btn-rename', () => ui.showRename(app.profile.name));
  on('btn-rename-dice', () => {
    const input = $('rename-input');
    if (input) { input.value = randomOf(RANDOM_NAMES); input.focus(); }
  });
  on('btn-rename-save', () => saveRename());
  const renameInput = $('rename-input');
  if (renameInput) renameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveRename(); }
    else if (e.key === 'Escape') { e.preventDefault(); ui.closeModal('modal-rename'); }
  });

  // ---- menu
  on('btn-solo', () => startSolo());
  on('btn-tutorial', () => startTutorial());
  on('btn-create', () => { void hostCreateRoom(); });
  on('btn-join', () => {
    const d = $('join-drawer');
    const willOpen = !d || d.hidden;
    ui.hideJoinError();
    ui.showJoinDrawer(willOpen, '');
  });
  on('btn-join-go', () => { const inp = $('join-code'); void joinRoom(inp ? inp.value : ''); });
  const joinInput = $('join-code');
  if (joinInput) {
    joinInput.addEventListener('input', () => {
      const clean = joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (joinInput.value !== clean) joinInput.value = clean;
      ui.hideJoinError();
    });
    joinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); void joinRoom(joinInput.value); }
      else if (e.key === 'Escape') { e.preventDefault(); ui.showJoinDrawer(false); }
    });
  }

  // ---- lobby
  on('btn-add-cpu', () => hostAddCpu());
  on('btn-del-cpu', () => hostDelCpu());
  on('btn-start', () => { const o = app.online; if (o && o.role === 'host') hostStartMatch(o); });
  on('btn-copy-code', () => { void copyRoomCode(); });
  on('btn-share', () => { void copyInviteLink(); });
  on('btn-lobby-back', () => {
    const o = app.online;
    if (!o) { ui.showScreen('menu'); return; }
    if (o.role === 'host') hostCloseRoomToMenu();
    else leaveGuestToMenu();
  });
  for (const b of document.querySelectorAll('#lobby-rounds button')) {
    b.addEventListener('click', () => hostSetLobbyOption('rounds', b.dataset.v));
  }
  for (const b of document.querySelectorAll('#lobby-seekers button')) {
    b.addEventListener('click', () => hostSetLobbyOption('roleSetting', b.dataset.v));
  }

  // ---- HUD controls
  on('btn-power', () => primaryPowerAction());
  on('btn-fly', () => requestFly());
  on('btn-target', () => cycleTarget());
  on('btn-accuse', () => primaryAction());
  on('btn-view', () => cycleView());
  on('btn-pause', () => { if (!ui.topModal()) openPauseCurrent(); });
  on('btn-tut-skip', () => { if (app.session && app.session.kind === 'tutorial') leaveLocalToMenu({ skippedTutorial: true }); });

  // ---- pause modal
  on('btn-resume', () => resumeCurrent());
  on('btn-pause-settings', () => { ui.syncSettings(app.settings); ui.openModal('modal-settings'); });
  on('btn-pause-howto', () => ui.openModal('modal-howto'));
  on('btn-leave-game', () => leaveCurrentMatch());
}

function bindGlobalEvents() {
  // First gesture unlocks WebAudio and resumes it if suspended.
  const unlock = () => { audio.unlock(); };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchstart', unlock, { passive: true });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => resetInputState());

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    resetInputState();
    const s = app.session;
    if (s && s.phase === 'playing' && !s.paused && s.introT <= 0) openPauseCurrent();
  });

  // Delegated click feedback for all enabled buttons (except self-sounding ones).
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest('button') : null;
    if (!t || t.disabled) return;
    if (t.closest('[data-close]')) return;
    if (t.id && OWN_CLICK_SFX.has(t.id)) return;
    audio.sfx('click');
  });

  bindJoystick();
  bindCanvasLook();
}

// ---------------------------------------------------------------------------
// Frame loop & boot
// ---------------------------------------------------------------------------
function tick(dt, time) {
  const s = app.session;
  if (s) { tickLocal(s, dt, time); return; }
  const o = app.online;
  if (o) {
    if (o.role === 'host') hostTick(o, dt, time);
    else guestTick(o, dt, time);
  }
}

function frame(now) {
  rafId = requestAnimationFrame(frame);
  const t = now / 1000;
  let dt = lastFrame ? t - lastFrame : 1 / 60;
  lastFrame = t;
  if (!(dt > 0)) dt = 1 / 60;
  if (dt > 0.1) dt = 0.1;
  if (!renderer) return;
  tick(dt, t);
  renderer.frame(dt, t);
}
function startLoop() {
  if (rafId) return;
  lastFrame = 0;
  rafId = requestAnimationFrame(frame);
}

async function boot() {
  ui.init();
  loadSettings();
  loadProfile();
  loadMapChoice();
  try {
    createRenderer();
  } catch (err) {
    console.error('[boot] WebGL init failed', err);
    ui.setLoading(0, 'WEBGL NEEDED', 'This browser can’t start the 3D arena. Enable WebGL or try Chrome, Edge, Firefox or Safari.', 'Your roach needs 3D graphics to scuttle.');
    return;
  }
  applyAudioSettings();
  ui.setProfileName(app.profile.name);
  bindUI();
  bindGlobalEvents();
  await bootLoading();
}

// Small debug/automation surface (harmless in production, handy for tests).
window.__roach = {
  get app() { return app; },
  get renderer() { return renderer; },
  startSolo, startTutorial, joinRoom, hostCreateRoom,
  primaryAction, primaryPowerAction, requestFly, cycleTarget, cycleView, assignTarget,
  leaveLocalToMenu, hostCloseRoomToMenu, leaveGuestToMenu,
};

boot().catch((err) => {
  console.error('[boot] fatal', err);
  try {
    ui.setLoading(0, 'BOOT FAILED', 'Something went sideways while booting. Reload the page to try again.', String(err && err.message ? err.message : err));
  } catch { /* ignore */ }
});
