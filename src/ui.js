// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — DOM UI layer: screens, lobby, HUD, toasts, modals, recap.
// Pure DOM; owns no game rules and never touches the renderer.
// Callers must escape dynamic player text via esc() before passing HTML strings.
// ---------------------------------------------------------------------------
import { icon } from './icons.js';
import { audio } from './audio.js';
import {
  MAPS, MAP_ORDER, MAX_PLAYERS, MIN_PLAYERS, POWERUPS, POWERUP_ORDER, MAX_GUESSES,
  MISSION_CRUMBS, TUTORIAL_STEPS, TUTORIAL_SECONDS, VIEW_LABELS, getSeekerCount,
  assignRoles, formatTime, clamp,
} from './config.js';
import { createReplayPlayer, renderReplay } from './replay.js';

const $ = (id) => document.getElementById(id);
const MODALS = ['modal-settings', 'modal-howto', 'modal-credits', 'modal-rename', 'modal-pause', 'modal-recap'];
const AVATAR_COLORS = ['#ffb52e', '#9dff5a', '#38d6ff', '#ff8a7e', '#b28bff', '#ffe066'];
const SCREENS = { loading: 'screen-loading', menu: 'screen-menu', lobby: 'screen-lobby' };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape untrusted text (nicknames, codes) before inserting via innerHTML. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}
/** Trim long labels for tight HUD buttons. */
export function short(v, n = 14) {
  const s = String(v ?? '');
  return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s;
}
function setText(el, text) {
  if (!el) return;
  if (el.__uiTxt === text) return;
  el.__uiTxt = text;
  el.textContent = text;
}
function setHtml(el, html, key) {
  if (!el) return;
  if (el.__uiHtml === key) return;
  el.__uiHtml = key;
  el.innerHTML = html;
}
function btnLabel(btn, text) {
  const b = btn && btn.querySelector('b');
  if (b) setText(b, text);
}
function fmtCd(sec) {
  const s = Math.max(0, Number(sec) || 0);
  return s >= 10 ? `${Math.ceil(s)}s` : `${s.toFixed(1)}s`;
}

export class UI {
  constructor() {
    this.modalStack = [];
    this.replay = null;
    this.replayDur = 7;
    this._recapOpts = null;
    this._turnT = 0;
    this._turnOutT = 0;
    this._announceEl = null;
    this._announceT = 0;
    this._shakeT = 0;
    this._hud = {};
    this._pipsKey = '';
    this._dotsKey = '';
    this._powerKey = '';
    this._accuseKey = '';
    this._alertKey = '';
    this._sbKey = '';
    this._tutKey = '';
    this._lobbyKey = '';
    this.hudVisible = false;
    this.screen = 'loading';
    this._initialized = false;
  }

  // ------------------------------------------------------------------ init
  init() {
    if (this._initialized) return;
    this._initialized = true;
    for (const host of document.querySelectorAll('[data-icon]')) {
      host.innerHTML = icon(host.dataset.icon);
    }
    const logo = $('logo-roach');
    if (logo) logo.innerHTML = icon('roach');
    // power-up legend in the how-to-play modal
    const list = $('howto-powers');
    if (list) {
      list.innerHTML = POWERUP_ORDER.map((id) => {
        const p = POWERUPS[id];
        return `<div class="pl-item"><span class="pl-ico" style="color:${p.color}">${icon(p.icon)}</span><span><b>${esc(p.name)}</b> — ${esc(p.desc)}</span></div>`;
      }).join('');
    }
    // modal close buttons
    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.addEventListener('click', () => {
        audio.sfx('back');
        this.closeModal(btn.dataset.close);
      });
    }
    // replay controls
    const rToggle = $('btn-replay-toggle');
    if (rToggle) rToggle.addEventListener('click', () => {
      if (!this.replay) return;
      audio.sfx('click');
      if (this.replay.ended) this.replay.play();
      else this.replay.toggle();
      this._syncReplayUi(this.replay.progress, this.replay.ended);
    });
    const rRestart = $('btn-replay-restart');
    if (rRestart) rRestart.addEventListener('click', () => {
      if (!this.replay) return;
      audio.sfx('click');
      this.replay.restart();
      this._syncReplayUi(0, false);
    });
    // recap action buttons delegate to the callbacks from the last openRecap()
    const bindRecap = (id, key) => {
      const btn = $(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        audio.sfx('click');
        const fn = this._recapOpts && this._recapOpts.handlers && this._recapOpts.handlers[key];
        if (typeof fn === 'function') fn();
      });
    };
    bindRecap('btn-recap-again', 'again');
    bindRecap('btn-recap-continue', 'next');
    bindRecap('btn-recap-menu', 'menu');
    window.addEventListener('resize', () => {
      if (this.replay && this.topModal() === 'modal-recap') {
        this.replay.seek(this.replay.progress);
      }
      this.updateRotateNote();
    });
    this.updateRotateNote();
  }

  // ------------------------------------------------------------------ loading
  setLoading(pct, title, sub, tip) {
    const p = clamp(Number(pct) || 0, 0, 100);
    const fill = $('load-fill'); if (fill) fill.style.width = `${p}%`;
    setText($('load-pct'), `${Math.round(p)}%`);
    if (title != null) setText($('load-map'), title);
    if (sub != null) setText($('load-sub'), sub);
    if (tip != null) { const t = $('load-tip'); if (t) t.innerHTML = `<b>Tip:</b> ${esc(tip)}`; }
  }

  showNetLoading(text) {
    const el = $('net-loading');
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    el.hidden = false;
    setText($('net-loading-text'), text);
  }

  // ------------------------------------------------------------------ screens
  showScreen(name) {
    this.screen = name || null;
    for (const [key, id] of Object.entries(SCREENS)) {
      const el = $(id);
      if (el) el.classList.toggle('is-active', key === name);
    }
    if (name !== 'menu') this.hideJoinError();
    this.updateRotateNote();
  }

  setHudVisible(v) {
    this.hudVisible = !!v;
    const hud = $('hud');
    if (hud) hud.hidden = !this.hudVisible;
    if (!this.hudVisible) this.hideTurnBanner();
    this.updateRotateNote();
  }

  updateRotateNote() {
    const el = $('rotate-note');
    if (!el) return;
    let coarse = false;
    try { coarse = window.matchMedia('(pointer: coarse)').matches; } catch { /* ignore */ }
    const portrait = window.innerHeight > window.innerWidth;
    el.hidden = !(this.hudVisible && coarse && portrait && window.innerWidth < 900);
  }

  // ------------------------------------------------------------------ menu
  buildMapPicker(currentId, onPick) {
    const wrap = $('map-picker');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const id of MAP_ORDER) {
      const m = MAPS[id];
      if (!m) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-btn';
      b.dataset.map = id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `${m.name} arena: ${m.sub}`);
      b.innerHTML = `<span class="map-glyph" aria-hidden="true">${esc(m.glyph)}</span><span class="map-name">${esc(m.name)}</span><span class="map-sub">${esc(m.sub)}</span>`;
      b.addEventListener('click', () => onPick(id));
      wrap.appendChild(b);
    }
    this.setMapActive(currentId);
  }

  setMapActive(id) {
    const m = MAPS[id] || MAPS.bathroom;
    for (const b of document.querySelectorAll('#map-picker .map-btn')) {
      const on = b.dataset.map === id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    setText($('arena-tags'), (m.tags || []).join(' · ').toUpperCase());
  }

  setProfileName(name) {
    setText($('profile-name'), name);
  }

  setMutedIcons(muted) {
    for (const id of ['btn-mute-menu', 'btn-mute-hud']) {
      const btn = $(id);
      if (!btn) continue;
      const host = btn.querySelector('[data-icon]') || btn;
      host.innerHTML = icon(muted ? 'speakerOff' : 'speaker');
      const label = muted ? 'Unmute sound' : 'Mute sound';
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
  }

  syncSettings(s) {
    const vol = $('set-volume'), volVal = $('set-volume-val');
    if (vol) vol.value = String(Math.round((s.volume ?? 0.8) * 100));
    if (volVal) volVal.textContent = `${Math.round((s.volume ?? 0.8) * 100)}%`;
    const sens = $('set-sens'), sensVal = $('set-sens-val');
    if (sens) sens.value = String(s.sensitivity ?? 1);
    if (sensVal) sensVal.textContent = `${(s.sensitivity ?? 1).toFixed(1)}×`;
    const music = $('set-music'); if (music) music.checked = !!s.music;
    const mute = $('set-mute'); if (mute) mute.checked = !!s.mute;
    for (const b of document.querySelectorAll('#set-quality button')) {
      b.classList.toggle('is-on', b.dataset.v === (s.quality || 'auto'));
    }
    this.setMutedIcons(!!s.mute);
  }

  showRename(name) {
    const input = $('rename-input');
    if (input) { input.value = name; input.__uiTxt = null; }
    this.openModal('modal-rename');
    setTimeout(() => { try { input.focus(); input.select(); } catch { /* ignore */ } }, 60);
  }

  setCredits(text) {
    const el = $('credits-body');
    if (el) el.textContent = text;
  }

  // ------------------------------------------------------------------ join drawer
  showJoinDrawer(show, code = '') {
    const d = $('join-drawer');
    if (!d) return;
    d.hidden = !show;
    const input = $('join-code');
    if (show && input) {
      if (code) { input.value = code.toUpperCase(); input.__uiTxt = null; }
      setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 50);
    }
  }

  setJoinError(message) {
    const el = $('join-error');
    if (!el) return;
    if (!message) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = message;
  }

  hideJoinError() { this.setJoinError(''); }

  // ------------------------------------------------------------------ lobby
  renderLobby(state, youId, opts = {}) {
    const card = $('lobby-card');
    const players = Array.isArray(state.players) ? state.players : [];
    const hostId = state.hostId || 'p0';
    const isHost = youId === hostId;
    if (card) card.classList.toggle('is-guest', !isHost);
    setText($('lobby-code'), state.code || '-----');
    setText($('lobby-count'), `${players.length}/${MAX_PLAYERS}`);

    // player list (always 6 slots)
    const ul = $('lobby-players');
    if (ul) {
      const key = `${youId}|${hostId}|${players.map((p) => `${p.id}:${p.name}:${p.isBot ? 1 : 0}:${p.connected === false ? 0 : 1}`).join(',')}`;
      if (this._lobbyKey !== key) {
        this._lobbyKey = key;
        ul.innerHTML = '';
        for (let i = 0; i < MAX_PLAYERS; i++) {
          const p = players[i];
          const li = document.createElement('li');
          if (!p) {
            li.className = 'lobby-players-empty';
            li.classList.add('is-empty');
            li.innerHTML = `<span class="lobby-avatar" style="background:transparent;border-style:dashed;box-shadow:none;color:rgba(255,244,220,.5)">+</span><span class="lobby-pname">Open nest spot</span>`;
            ul.appendChild(li);
            continue;
          }
          if (p.id === youId) li.classList.add('is-you');
          const letter = (String(p.name || '?').trim()[0] || '?').toUpperCase();
          const bg = p.isBot ? '#b9c4d0' : AVATAR_COLORS[i % AVATAR_COLORS.length];
          const badges = [];
          if (p.id === hostId) badges.push('<span class="lb host">HOST</span>');
          if (p.id === youId) badges.push('<span class="lb you">YOU</span>');
          if (p.isBot) badges.push('<span class="lb cpu">CPU</span>');
          if (p.connected === false) badges.push('<span class="lb off">OFF</span>');
          const av = document.createElement('span');
          av.className = 'lobby-avatar';
          av.style.background = bg;
          av.textContent = letter;
          const nm = document.createElement('span');
          nm.className = 'lobby-pname';
          nm.textContent = p.name;
          const bd = document.createElement('span');
          bd.className = 'lobby-badges';
          bd.innerHTML = badges.join('');
          li.append(av, nm, bd);
          ul.appendChild(li);
        }
      }
    }

    // CPU buttons
    const addCpu = $('btn-add-cpu'), delCpu = $('btn-del-cpu');
    const bots = players.filter((p) => p.isBot).length;
    if (addCpu) addCpu.disabled = !isHost || players.length >= MAX_PLAYERS;
    if (delCpu) delCpu.disabled = !isHost || bots === 0;

    // segmented settings
    for (const b of document.querySelectorAll('#lobby-rounds button')) {
      b.classList.toggle('is-on', String(state.rounds) === b.dataset.v);
    }
    for (const b of document.querySelectorAll('#lobby-seekers button')) {
      b.classList.toggle('is-on', String(state.roleSetting) === b.dataset.v);
    }

    const n = players.length;
    const round = state.round || 1;
    const rounds = state.rounds || 3;
    const seekers = getSeekerCount(n, state.roleSetting);
    const mapName = (MAPS[state.mapId] || MAPS.bathroom).name;

    // role preview line
    const prev = $('lobby-role-preview');
    if (prev) {
      if (n < 2) {
        prev.textContent = 'Waiting for at least 2 roaches — add a CPU roach or share the room code!';
      } else {
        const roles = assignRoles(players, round, state.roleSetting);
        const seekerNames = players.filter((p) => roles[p.id] === 'seeker').map((p) => p.name);
        const hiders = n - seekers;
        prev.innerHTML = `Round ${round} cast: <b>${seekers} Seeker${seekers === 1 ? '' : 's'}</b>${seekerNames.length ? ` (${esc(seekerNames.join(', '))})` : ''} vs <b>${hiders} Hider${hiders === 1 ? '' : 's'}</b>. Roles rotate every round!`;
      }
    }

    const hint = $('lobby-hint');
    if (hint) {
      if (n < MIN_PLAYERS) {
        hint.innerHTML = isHost
          ? 'You need at least <b>2 roaches</b> to start. Add a CPU roach or share the room code!'
          : 'Waiting for more roaches to join the nest… Share the room code!';
      } else {
        hint.innerHTML = `Arena: <b>${esc(mapName)}</b> · <b>${rounds} round${rounds > 1 ? 's' : ''}</b> · giant slipper at 0:27, bug spray at 0:59 · <b>highest total wins</b>!`;
      }
    }

    const start = $('btn-start');
    if (start) start.disabled = !isHost || n < MIN_PLAYERS;
    const wait = $('lobby-wait');
    if (wait) wait.hidden = isHost || n < 0;

    // cumulative scoreboard from previous rounds (if host is resuming a series)
    const score = $('lobby-score');
    const ss = state.startScores || {};
    const ids = Object.keys(ss);
    if (score) {
      if (ids.length && round > 1) {
        score.hidden = false;
        const rows = players
          .filter((p) => Object.prototype.hasOwnProperty.call(ss, p.id))
          .sort((a, b) => (ss[b.id] || 0) - (ss[a.id] || 0));
        score.innerHTML = rows.map((p) => `<div class="ls-row"><span>${esc(p.name)}</span><b>${ss[p.id] || 0} pts</b></div>`).join('');
      } else {
        score.hidden = true;
      }
    }
    void opts;
  }

  // ------------------------------------------------------------------ HUD helpers
  resetHud() {
    this._hud = {};
    this._pipsKey = ''; this._dotsKey = ''; this._powerKey = ''; this._accuseKey = '';
    this._alertKey = ''; this._sbKey = ''; this._tutKey = '';
    this.clearTransient();
    for (const el of document.querySelectorAll('#hud [id]')) el.__uiTxt = null;
    const dots = $('mission-dots'); if (dots) dots.__uiHtml = null;
    const pips = $('role-pips'); if (pips) pips.__uiHtml = null;
    const sb = $('scoreboard-mini'); if (sb) sb.__uiHtml = null;
    const ico = $('power-ico'); if (ico) ico.__uiHtml = null;
    const accIco = document.querySelector('#btn-accuse .btn-ico'); if (accIco) accIco.__uiHtml = null;
    const alertIco = document.querySelector('#hud-alert .alert-ico'); if (alertIco) alertIco.__uiHtml = null;
    const tutIco = $('tut-ico'); if (tutIco) tutIco.__uiHtml = null;
    const alert = $('hud-alert'); if (alert) alert.hidden = true;
  }

  clearTransient() {
    clearTimeout(this._announceT);
    this._announceEl = null;
    const zone = $('toast-zone');
    if (zone) zone.innerHTML = '';
    const alert = $('hud-alert'); if (alert) alert.hidden = true;
    this._alertKey = '';
    const tut = $('tutorial-card'); if (tut) tut.hidden = true;
    this._tutKey = '';
    this.hideTurnBanner();
  }

  toast(html, kind = 'info', ico = 'info', ms = 3400) {
    const zone = $('toast-zone');
    if (!zone) return;
    const div = document.createElement('div');
    div.className = `toast ${kind}`;
    div.innerHTML = `<span class="t-ico">${icon(ico)}</span><span>${html}</span>`;
    zone.appendChild(div);
    const live = [...zone.querySelectorAll('.toast')];
    while (live.length > 3) live.shift().remove();
    setTimeout(() => {
      div.classList.add('is-out');
      setTimeout(() => div.remove(), 320);
    }, ms);
  }

  announce(title, small = '', tone = 'amber', ms = 1700) {
    const zone = $('toast-zone');
    if (!zone) return;
    if (this._announceEl) { clearTimeout(this._announceT); this._announceEl.remove(); this._announceEl = null; }
    const div = document.createElement('div');
    div.className = `announce is-${tone}`;
    div.innerHTML = `${esc(title)}${small ? `<small>${small}</small>` : ''}`;
    zone.appendChild(div);
    this._announceEl = div;
    this._announceT = setTimeout(() => {
      div.classList.add('is-out');
      setTimeout(() => {
        div.remove();
        if (this._announceEl === div) this._announceEl = null;
      }, 320);
    }, ms);
  }

  showTurnBanner({ role = 'hider', small = 'YOUR SECRET ROLE', text = '', ms = 2000, onDone = null } = {}) {
    const el = $('turn-banner');
    if (!el) return;
    clearTimeout(this._turnT); clearTimeout(this._turnOutT);
    el.hidden = false;
    el.classList.remove('is-out');
    const inner = el.querySelector('.turn-inner');
    if (inner) {
      inner.classList.toggle('is-seeker', role === 'seeker');
      inner.classList.toggle('is-hider', role !== 'seeker');
    }
    setText($('turn-small'), small);
    const rl = $('turn-role');
    if (rl) { rl.__uiTxt = null; rl.textContent = role === 'seeker' ? 'SEEKER' : role === 'hider' ? 'HIDER' : 'READY'; }
    setText($('turn-text'), text);
    audio.sfx('pop');
    if (ms > 0) {
      this._turnT = setTimeout(() => {
        el.classList.add('is-out');
        this._turnOutT = setTimeout(() => {
          el.hidden = true;
          el.classList.remove('is-out');
          if (typeof onDone === 'function') { try { onDone(); } catch { /* ignore */ } }
        }, 320);
      }, ms);
    }
  }

  hideTurnBanner() {
    clearTimeout(this._turnT); clearTimeout(this._turnOutT);
    const el = $('turn-banner');
    if (el) { el.hidden = true; el.classList.remove('is-out'); }
  }

  pulseTimerShake() {
    const el = $('timer-wrap');
    if (!el) return;
    el.classList.remove('is-shake');
    void el.offsetWidth;
    el.classList.add('is-shake');
    clearTimeout(this._shakeT);
    this._shakeT = setTimeout(() => el.classList.remove('is-shake'), 380);
  }

  /**
   * Update every HUD element from a snapshot (local or network).
   * o = { youId, view, targetId, targetName, netLabel }
   */
  updateHud(snap, o = {}) {
    if (!snap) return;
    const H = this._hud;
    const youId = o.youId ?? 'p0';
    const you = snap.you || {};
    const role = you.role || null;
    const tutorial = snap.mode === 'tutorial';
    const ended = snap.phase === 'ended';
    const search = snap.phase === 'search';
    const chase = snap.phase === 'chase';
    const caught = !!you.caught;
    const alive = !ended && !caught;
    const animTime = snap.phase === 'tutorial' ? 0 : 0; // reserved
    void animTime;

    // left pills
    setText(($('hud-map')) || (H.map = $('hud-map')), ((MAPS[snap.mapId] || MAPS.bathroom).name || 'ARENA').toUpperCase());
    setText($('hud-mode'), tutorial ? 'PRACTICE' : `ROUND ${snap.round}/${snap.rounds}`);
    setText($('hud-net'), o.netLabel || 'SOLO');

    // timer
    setText($('hud-timer'), formatTime(snap.t));
    const tw = $('timer-wrap');
    if (tw) {
      tw.classList.toggle('is-hot', !!snap.hot && !ended);
      tw.classList.toggle('is-chase', chase);
    }
    let ribbon = 'SNEAK PHASE';
    if (ended) ribbon = 'ROUND OVER';
    else if (tutorial) ribbon = 'TUTORIAL';
    else if (chase) ribbon = 'CHASE PHASE!';
    else if (snap.hot) ribbon = 'FINAL 15 SECONDS';
    setText($('phase-ribbon'), ribbon);
    let sub;
    if (tutorial) sub = 'LEARN THE ROACH WAYS';
    else if (ended) sub = 'ROUND OVER';
    else if (role === 'seeker') sub = '3 GUESSES · WRONG ACCUSATION −10s';
    else if (role === 'hider') sub = 'EAT 3 CRUMBS · UNMASK THE SPY';
    else sub = 'WRONG ACCUSATION −10s';
    setText($('hud-timer-sub'), sub);

    // role card
    const rc = $('role-card');
    if (rc) {
      rc.classList.toggle('is-seeker', role === 'seeker');
      rc.classList.toggle('is-hider', role === 'hider');
    }
    const chip = $('role-chip');
    if (chip) {
      const cls = `role-chip${role ? ' ' + role : ''}`;
      if (chip.className !== cls) chip.className = cls;
      setText(chip, role === 'seeker' ? 'SEEKER' : role === 'hider' ? 'HIDER' : 'ROACH');
    }
    let rTitle;
    if (role === 'seeker') rTitle = ended ? 'Round over!' : chase ? 'Chase them down!' : 'Hunt the spy!';
    else if (role === 'hider') rTitle = caught ? 'Jailed!' : ended ? 'Round over!' : chase ? 'RUN, ROACH, RUN!' : 'Blend in!';
    else rTitle = 'Get ready…';
    setText($('role-title'), rTitle);
    const left = Math.max(0, MISSION_CRUMBS - (you.mission || 0));
    let rGoal;
    if (role === 'seeker') {
      if (ended) rGoal = 'Roles rotate next round';
      else if (you.guessCd > 0) rGoal = `${you.guessesLeft} guess${you.guessesLeft === 1 ? '' : 'es'} · cooldown ${fmtCd(you.guessCd)}`;
      else rGoal = `${you.guessesLeft} guess${you.guessesLeft === 1 ? '' : 'es'} left · wrong = −10s`;
    } else if (role === 'hider') {
      if (caught && !ended) rGoal = 'Caught! Cheer from roach jail';
      else if (you.missionDone) rGoal = 'Mission done! +1 point secured';
      else rGoal = `Eat ${left} more crumb${left === 1 ? '' : 's'}${you.unmaskCd > 0 ? ` · sniff cd ${fmtCd(you.unmaskCd)}` : ' · unmask the spy'}`;
    } else rGoal = 'Waiting for the round…';
    setText($('role-goal'), rGoal);

    // pips
    const pips = $('role-pips');
    if (pips) {
      let key, html = '';
      if (role === 'seeker') {
        const leftG = Math.max(0, you.guessesLeft ?? 0);
        const cd = you.guessCd > 0;
        key = `s:${leftG}:${cd ? 1 : 0}:${you.stun > 0 ? 1 : 0}`;
        for (let i = 0; i < MAX_GUESSES; i++) {
          const on = i < leftG && !(cd && i === leftG - 1);
          const cdPip = cd && i === leftG - 1;
          const cls = `pip${on ? ' is-on' : cdPip ? ' is-cd' : ' is-used'}`;
          html += `<span class="${cls}">${icon(cdPip ? 'clock' : 'eye')}</span>`;
        }
      } else if (role === 'hider') {
        key = `h:${you.mission || 0}:${you.missionDone ? 2 : 0}:${you.unmaskCd > 0 ? 1 : 0}`;
        for (let i = 0; i < MISSION_CRUMBS; i++) {
          html += `<span class="pip${i < (you.mission || 0) ? ' is-on' : ''}">${icon('crumb')}</span>`;
        }
      } else {
        key = 'none'; html = '';
      }
      if (this._pipsKey !== key) { this._pipsKey = key; pips.innerHTML = html; }
    }

    // mission card
    if (role === 'seeker') {
      setText($('mission-label'), 'SEEKER GUESSES');
      setText($('mission-count'), `${Math.max(0, you.guessesLeft ?? 0)}/${MAX_GUESSES}`);
      if (this._dotsKey !== `s${you.guessesLeft}`) {
        this._dotsKey = `s${you.guessesLeft}`;
        const dots = $('mission-dots');
        if (dots) {
          let h = '';
          for (let i = 0; i < MAX_GUESSES; i++) h += `<span class="md${i < (you.guessesLeft ?? 0) ? ' is-on' : ''}"></span>`;
          dots.innerHTML = h;
        }
      }
    } else {
      setText($('mission-label'), tutorial ? 'CRUMB PRACTICE' : caught ? 'JAILED — SPECTATING' : 'CRUMB MISSION');
      setText($('mission-count'), `${you.mission || 0}/${MISSION_CRUMBS}`);
      if (this._dotsKey !== `h${you.mission || 0}`) {
        this._dotsKey = `h${you.mission || 0}`;
        const dots = $('mission-dots');
        if (dots) {
          let h = '';
          for (let i = 0; i < MISSION_CRUMBS; i++) h += `<span class="md${i < (you.mission || 0) ? ' is-on' : ''}"></span>`;
          dots.innerHTML = h;
        }
      }
    }

    // power slot
    const powerBtn = $('btn-power');
    const pu = role === 'hider' && !caught && !ended ? you.powerup : null;
    const pKey = `${role}|${pu || ''}|${caught ? 1 : 0}|${ended ? 1 : 0}`;
    if (this._powerKey !== pKey && powerBtn) {
      this._powerKey = pKey;
      powerBtn.disabled = !pu;
      const ico = $('power-ico');
      const def = pu ? POWERUPS[pu] : null;
      if (ico) ico.innerHTML = icon(def ? def.icon : 'plus');
      setText($('power-name'), def ? def.name.toUpperCase() : role === 'seeker' ? 'HIDERS ONLY' : 'NO POWER-UP');
      setText($('power-desc'), def ? def.desc : role === 'seeker' ? 'Power-ups are for sneaky Hiders' : 'Grab one off the floor');
    }

    // fly button
    const flyBtn = $('btn-fly');
    if (flyBtn) {
      flyBtn.disabled = !alive;
      const flying = (you.flyT || 0) > 0;
      const cooling = (you.flyCd || 0) > 0 && !flying;
      flyBtn.classList.toggle('is-active', flying && alive);
      flyBtn.classList.toggle('is-cooling', cooling);
      flyBtn.classList.toggle('is-ready', alive && !flying && !cooling);
      setText($('fly-hint'), flying ? 'FLYING!' : cooling ? `${(you.flyCd || 0).toFixed(1)}s` : 'READY');
    }

    // target button
    const tgtBtn = $('btn-target');
    if (tgtBtn) {
      tgtBtn.disabled = ended;
      tgtBtn.classList.toggle('is-ready', !!o.targetId && !ended);
      setText($('target-name'), o.targetId ? short(o.targetName || '???', 12) : 'tap a roach');
    }

    // accuse / unmask button
    const accBtn = $('btn-accuse');
    if (accBtn) {
      let label, hint, enabled;
      if (role === 'hider') {
        label = 'UNMASK';
        const cd = you.unmaskCd || 0;
        enabled = search && alive && cd <= 0 && !(you.stun > 0) && !!o.targetId && !tutorial;
        hint = !alive ? (caught ? 'you’re caught' : 'round over')
          : cd > 0 ? `cooldown ${fmtCd(cd)}`
          : !o.targetId ? 'pick a roach'
          : `sniff ${short(o.targetName || '???', 10)}`;
      } else if (role === 'seeker') {
        label = 'ACCUSE';
        const cd = you.guessCd || 0;
        const leftG = you.guessesLeft ?? 0;
        enabled = search && alive && cd <= 0 && leftG > 0 && !(you.stun > 0) && !!o.targetId && !tutorial;
        hint = !alive ? (caught ? 'you’re caught' : 'round over')
          : leftG <= 0 ? 'no guesses left'
          : cd > 0 ? `cooldown ${fmtCd(cd)}`
          : !o.targetId ? 'pick a roach'
          : `guess ${short(o.targetName || '???', 10)}`;
      } else {
        label = 'ACCUSE'; hint = 'wait…'; enabled = false;
      }
      const key = `${label}|${hint}|${enabled ? 1 : 0}|${role || ''}`;
      if (this._accuseKey !== key) {
        this._accuseKey = key;
        accBtn.disabled = !enabled;
        accBtn.classList.toggle('is-danger', enabled);
        accBtn.classList.toggle('is-cooling', !enabled && (you.unmaskCd > 0 || you.guessCd > 0) && alive && search);
        btnLabel(accBtn, label);
        setText($('accuse-hint'), hint);
        const ico = accBtn.querySelector('.btn-ico');
        if (ico) ico.innerHTML = icon(role === 'hider' ? 'eyeOff' : 'eye');
      }
    }

    // view hint
    setText($('view-hint'), VIEW_LABELS[o.view || 'floor'] || 'FLOOR');

    // mini scoreboard
    const sb = $('scoreboard-mini');
    if (sb) {
      const scores = Array.isArray(snap.scores) ? snap.scores : [];
      const rows = scores.slice().sort((a, b) => (b.total - a.total) || (b.roundScore - a.roundScore) || String(a.name).localeCompare(String(b.name)));
      const key = `${youId}|` + rows.map((r) => `${r.id}:${r.name}:${r.total}:${r.roundScore}:${r.role || ''}:${r.caught ? 1 : 0}`).join('|');
      if (this._sbKey !== key) {
        this._sbKey = key;
        sb.innerHTML = rows.map((r) => {
          const dotCol = r.role === 'seeker' ? 'var(--red)' : r.role === 'hider' ? 'var(--lime)' : 'var(--amber)';
          const roleHtml = r.role
            ? `<span class="sb-role ${r.role}">${r.role === 'seeker' ? 'SEEKER' : 'HIDER'}</span>`
            : `<span class="sb-role hidden">?</span>`;
          return `<div class="sb-row${r.id === youId ? ' is-you' : ''}"><span class="sb-dot" style="background:${dotCol}"></span><span class="sb-name${r.caught ? ' sb-caught' : ''}">${esc(r.name)}${r.isBot ? ' <small style="opacity:.55">CPU</small>' : ''}</span>${roleHtml}<span class="sb-pts">${r.total}</span></div>`;
        }).join('');
      }
    }

    // centre alert bar
    const alertEl = $('hud-alert');
    if (alertEl) {
      let al = null;
      const d = snap.danger;
      if (d && d.phase === 'warn') {
        al = d.type === 'slipper'
          ? { text: 'GIANT SLIPPER INCOMING — MOVE IT!', cls: '', ico: 'slipper' }
          : { text: 'BUG SPRAY INCOMING — HOLD YOUR BREATH!', cls: 'is-spray', ico: 'spray' };
      } else if (d && d.phase === 'spray') {
        al = { text: 'TOXIC SPRAY LOOSE — AVOID THE GREEN CLOUD!', cls: 'is-spray', ico: 'spray' };
      } else if (caught) {
        al = { text: ended ? 'ROUND OVER' : 'CAUGHT! Sit tight in roach jail.', cls: 'is-info', ico: 'sad' };
      } else if ((you.stun || 0) > 0.05) {
        al = { text: `STUNNED! Shake it off… ${(you.stun || 0).toFixed(1)}s`, cls: 'is-info', ico: 'star' };
      } else if ((you.invisT || 0) > 0) {
        al = { text: `GHOST SHELL — un-accusable for ${(you.invisT || 0).toFixed(1)}s`, cls: 'is-info', ico: 'ghost' };
      } else if ((you.speedT || 0) > 0) {
        al = { text: `TURBO LEGS — 1.45× speed for ${(you.speedT || 0).toFixed(1)}s`, cls: 'is-info', ico: 'bolt' };
      } else if (chase) {
        al = { text: 'CHASE! Hiders run — Seekers grab them!', cls: 'is-info', ico: 'target' };
      }
      const aKey = al ? `${al.cls}|${al.ico}|${al.text}` : '';
      if (this._alertKey !== aKey) {
        this._alertKey = aKey;
        alertEl.hidden = !al;
        alertEl.className = `hud-alert${al && al.cls ? ' ' + al.cls : ''}`;
        if (al) {
          const ai = alertEl.querySelector('.alert-ico');
          if (ai) ai.innerHTML = icon(al.ico);
          setText($('hud-alert-text'), al.text);
        }
      }
    }

    // tutorial card
    this._updateTutorial(snap, tutorial);
  }

  _updateTutorial(snap, tutorial) {
    const card = $('tutorial-card');
    if (!card) return;
    const active = tutorial && snap.phase === 'tutorial';
    if (!active) {
      if (!card.hidden) card.hidden = true;
      this._tutKey = '';
      return;
    }
    if (card.hidden) card.hidden = false;
    const total = TUTORIAL_SECONDS;
    const elapsed = clamp(total - (snap.t || 0), 0, total);
    const steps = TUTORIAL_STEPS;
    const per = total / steps.length;
    const idx = clamp(Math.floor(elapsed / per), 0, steps.length - 1);
    const st = steps[idx];
    const key = String(idx);
    if (this._tutKey !== key) {
      this._tutKey = key;
      setText($('tut-step'), `STEP ${idx + 1}/${steps.length}`);
      const ico = $('tut-ico'); if (ico) ico.innerHTML = icon(st.icon);
      setText($('tut-title'), st.title);
      setText($('tut-text'), st.text);
    }
    const fill = $('tut-fill');
    if (fill) fill.style.width = `${Math.round((elapsed / total) * 100)}%`;
    setText($('tut-timer'), `${Math.ceil(snap.t || 0)}s left`);
  }

  // ------------------------------------------------------------------ modals
  openModal(id) {
    if (!MODALS.includes(id)) return;
    const top = this.modalStack[this.modalStack.length - 1];
    if (top !== id) {
      this.modalStack = this.modalStack.filter((m) => m !== id);
      this.modalStack.push(id);
    }
    const ov = $('overlay');
    if (ov) ov.hidden = false;
    for (const m of MODALS) { const el = $(m); if (el) el.hidden = m !== id; }
  }

  closeModal(id) {
    const before = this.modalStack[this.modalStack.length - 1];
    this.modalStack = this.modalStack.filter((m) => m !== id);
    if (before === 'modal-recap' && id === 'modal-recap') this.destroyReplay();
    if (id === 'modal-recap') { this._recapOpts = null; }
    const top = this.modalStack[this.modalStack.length - 1] || null;
    const ov = $('overlay');
    for (const m of MODALS) { const el = $(m); if (el) el.hidden = m !== top; }
    if (!top && ov) ov.hidden = true;
  }

  closeAllModals() {
    if (this.modalStack.includes('modal-recap')) this._recapOpts = null;
    this.modalStack = [];
    for (const m of MODALS) { const el = $(m); if (el) el.hidden = true; }
    const ov = $('overlay');
    if (ov) ov.hidden = true;
    this.destroyReplay();
  }

  topModal() { return this.modalStack[this.modalStack.length - 1] || null; }
  isModalOpen(id) { return this.modalStack.includes(id); }

  // ------------------------------------------------------------------ recap
  openRecap(results, opts = {}) {
    if (!results) return;
    this.closeRecap(true);
    const mode = opts.mode || 'solo';
    const isFinal = !!opts.isFinal;
    const isTutorial = !!results.tutorial || mode === 'tutorial';
    const winner = results.winner === 'seekers' ? 'seekers' : 'hiders';
    this._recapOpts = opts;

    const card = $('recap-card');
    if (card) {
      card.className = `modal-card card-recap ${winner === 'seekers' ? 'win-seekers' : 'win-hiders'}${isFinal && !isTutorial ? ' is-final' : ''}${isTutorial ? ' is-tutorial' : ''}`;
    }
    const mapName = (MAPS[results.mapId] || MAPS.bathroom).name;
    const rounds = results.rounds || 1;
    const round = results.round || 1;
    let kicker, title, quip, mascotIco;
    if (isTutorial) {
      kicker = 'TUTORIAL COMPLETE';
      title = 'TRAINING DONE!';
      quip = 'You’ve got the moves. Now go blend in with the real roaches — and blame an NPC!';
      mascotIco = 'gamepad';
    } else {
      title = winner === 'seekers' ? 'SEEKERS WIN!' : 'HIDERS WIN!';
      mascotIco = winner === 'seekers' ? 'trophy' : 'roach';
      const baseQuip = winner === 'seekers'
        ? 'Every sneaky Hider got dragged off to tiny jail. Squeak!'
        : results.reason === 'timeout'
          ? 'Time ran out! The Hiders moonwalked to freedom while the Seekers sulked.'
          : 'The Hiders survived and are doing a victory jig.';
      if (isFinal) {
        kicker = `FINAL STANDINGS · ${rounds} ROUND${rounds > 1 ? 'S' : ''} · ${mapName.toUpperCase()}`;
        const champs = results.players.filter((p) => Array.isArray(results.mvp) && results.mvp.includes(p.id));
        const topPts = Math.max(0, ...results.players.map((p) => p.total || 0));
        const names = champs.map((p) => p.name).join(' & ') || results.players.slice().sort((a, b) => b.total - a.total)[0]?.name || 'Nobody';
        quip = `${baseQuip} Champion: ${names} with ${topPts} pts!`;
      } else {
        kicker = `ROUND ${round} OF ${rounds} · ${mapName.toUpperCase()}`;
        quip = baseQuip;
      }
    }
    setText($('recap-kicker'), kicker);
    setText($('recap-title'), title);
    setText($('recap-quip'), quip);
    const mascot = $('recap-mascot');
    if (mascot) {
      const sp = mascot.querySelector('span') || mascot;
      sp.innerHTML = icon(mascotIco);
    }

    // scoreboard
    const board = $('recap-board');
    if (board) {
      board.innerHTML = '';
      const sorted = results.players.slice().sort((a, b) => (b.total - a.total) || (b.roundScore - a.roundScore) || String(a.name).localeCompare(String(b.name)));
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        const isMvp = !isTutorial && Array.isArray(results.mvp) && results.mvp.includes(p.id) && (p.total || 0) > 0;
        const li = document.createElement('li');
        li.className = `rb-row${isMvp ? ' is-mvp' : ''}${p.id === opts.youId ? ' is-you' : ''}`;
        const rank = document.createElement('span');
        rank.className = 'rb-rank';
        if (isMvp) { rank.innerHTML = icon('crown'); } else { rank.textContent = `#${i + 1}`; }
        const nm = document.createElement('span');
        nm.className = 'rb-name';
        nm.textContent = `${p.name}${p.id === opts.youId ? ' (you)' : ''}${p.isBot ? ' · CPU' : ''}${p.connected === false ? ' · left' : ''}`;
        const role = document.createElement('span');
        role.className = `role-chip ${p.role} rb-role`;
        role.textContent = p.role === 'seeker' ? 'SEEKER' : 'HIDER';
        const rpts = document.createElement('span');
        rpts.className = 'rb-round';
        rpts.textContent = `+${p.roundScore || 0}`;
        const tot = document.createElement('span');
        tot.className = 'rb-total';
        tot.textContent = String(p.total || 0);
        li.append(rank, nm, role, rpts, tot);
        board.appendChild(li);
      }
    }
    setText($('recap-board-title'), isTutorial ? 'TUTORIAL CAST' : (isFinal || rounds <= 1 ? 'FINAL STANDINGS' : 'ROUND SCOREBOARD'));
    setText($('recap-round-chip'), isTutorial ? 'PRACTICE' : (isFinal ? 'FINAL' : `ROUND ${round}`));

    // stats chips
    const stats = $('recap-stats');
    if (stats) {
      const hiders = results.players.filter((p) => p.role === 'hider');
      const caughtN = hiders.filter((p) => p.caught).length;
      const crumbs = results.players.reduce((a, p) => a + (p.mission || 0), 0);
      const evs = (results.replay && Array.isArray(results.replay.events)) ? results.replay.events : [];
      const mistakes = evs.filter((e) => e && (e.k === 'wrongSeeker' || e.k === 'unmaskMiss')).length;
      const unmasked = evs.filter((e) => e && e.k === 'unmaskWin').length;
      const chips = [
        ['Round time', formatTime(results.elapsed || results.duration || 0)],
        ['Crumbs eaten', `${crumbs}`],
        ['Hiders caught', `${caughtN}/${hiders.length}`],
        ['Spies unmasked', `${unmasked}`],
        ['Mistakes', `${mistakes}`],
      ];
      if (isTutorial) chips.push(['Lesson', 'Move · Look · Fly · Munch · Accuse']);
      stats.innerHTML = chips.map(([k, v]) => `<span class="rs-chip">${esc(k)}: <b>${esc(v)}</b></span>`).join('');
    }

    // footer actions
    const again = $('btn-recap-again'), next = $('btn-recap-continue'), menu = $('btn-recap-menu');
    const nextText = $('recap-next-text');
    const showNextText = (t) => {
      const wrap = nextText && nextText.parentElement;
      if (wrap) wrap.hidden = !t;
      if (nextText) nextText.textContent = t || '';
    };
    if (again) again.hidden = true;
    if (next) next.hidden = true;
    if (menu) menu.hidden = false;
    if (isTutorial) {
      if (again) { again.hidden = false; btnLabel(again, 'REPLAY TUTORIAL'); }
      if (menu) btnLabel(menu, 'MAIN MENU');
      showNextText('Tutorial complete — ready for a real match?');
    } else if (mode === 'solo') {
      if (isFinal) {
        if (again) { again.hidden = false; btnLabel(again, 'PLAY AGAIN'); }
        showNextText('That’s the match! Rematch for a fresh scoreboard.');
      } else {
        if (next) { next.hidden = false; btnLabel(next, 'NEXT ROUND'); }
        showNextText('Next round starts in…');
      }
      if (menu) btnLabel(menu, 'MAIN MENU');
    } else if (mode === 'host') {
      if (isFinal) {
        if (again) { again.hidden = false; btnLabel(again, 'PLAY AGAIN'); }
        showNextText('Rematch returns everyone to the lobby with a clean scoreboard.');
      } else {
        if (next) { next.hidden = false; btnLabel(next, 'NEXT ROUND'); }
        showNextText('Next round starts in…');
      }
      if (menu) btnLabel(menu, 'END PARTY');
    } else {
      // guest
      showNextText(isFinal ? 'Waiting for the host to rematch…' : 'Next round starts automatically…');
      if (menu) btnLabel(menu, 'LEAVE PARTY');
    }
    this.setRecapCountdown(opts.countdown ?? null);

    this.openModal('modal-recap');
    this.destroyReplay();
    const canvas = $('replay-canvas');
    const accent = (MAPS[results.mapId] || MAPS.bathroom).accent;
    this.replayDur = 7;
    try {
      this.replay = createReplayPlayer(canvas, results.replay, {
        duration: this.replayDur * 1000,
        loop: false,
        autoplay: true,
        accent,
        onUpdate: (p) => this._syncReplayUi(p, false),
        onEnd: () => this._syncReplayUi(1, true),
      });
    } catch {
      this.replay = null;
      try { renderReplay(canvas, results.replay, 1, { accent }); } catch { /* ignore */ }
    }
    this._syncReplayUi(0, false);
  }

  _syncReplayUi(p, ended) {
    const dur = this.replayDur || 7;
    setText($('replay-time'), `${(clamp(p, 0, 1) * dur).toFixed(1)}s / ${dur.toFixed(1)}s`);
    const btn = $('btn-replay-toggle');
    if (!btn) return;
    const playing = !!(this.replay && this.replay.playing);
    const label = ended ? 'REPLAY' : playing ? 'PAUSE' : 'PLAY';
    btnLabel(btn, label);
    const ico = btn.querySelector('[data-icon]');
    const icoName = ended || !playing ? 'play' : 'pause';
    if (ico && ico.dataset.icoName !== icoName) { ico.dataset.icoName = icoName; ico.innerHTML = icon(icoName); }
  }

  setRecapCountdown(sec) {
    const t = $('recap-timer');
    if (!t) return;
    if (sec == null || !Number.isFinite(Number(sec))) { t.hidden = true; t.textContent = ''; return; }
    t.hidden = false;
    t.textContent = Number(sec) > 0.05 ? `${Math.max(1, Math.ceil(Number(sec)))}s` : 'GO!';
  }

  setRecapNextText(text) {
    const el = $('recap-next-text');
    const wrap = el && el.parentElement;
    if (wrap) wrap.hidden = !text;
    if (el) el.textContent = text || '';
  }

  isRecapOpen() { return this.isModalOpen('modal-recap'); }

  destroyReplay() {
    if (this.replay) {
      try { this.replay.destroy(); } catch { /* ignore */ }
      this.replay = null;
    }
  }

  closeRecap(silent = false) {
    const wasRecap = this.isModalOpen('modal-recap');
    this._recapOpts = null;
    this.destroyReplay();
    if (wasRecap) {
      if (silent) {
        this.modalStack = this.modalStack.filter((m) => m !== 'modal-recap');
        const el = $('modal-recap'); if (el) el.hidden = true;
        const top = this.modalStack[this.modalStack.length - 1] || null;
        if (!top) { const ov = $('overlay'); if (ov) ov.hidden = true; }
      } else {
        this.closeModal('modal-recap');
      }
    }
  }

  openPause(isOnline) {
    const note = $('pause-note');
    if (note) note.textContent = isOnline
      ? 'Take a breather — settings, controls and how-to-play are right here.'
      : 'Solo game paused. Take a breath — the slipper will wait.';
    const net = $('pause-net-note');
    if (net) net.hidden = !isOnline;
    this.openModal('modal-pause');
  }
}

export const ui = new UI();
export default ui;
