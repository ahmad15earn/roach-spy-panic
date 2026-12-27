// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — authoritative match simulation (host / offline only).
// Pure logic, no DOM or Three.js. Guests receive sanitized snapshots.
// ---------------------------------------------------------------------------
import {
  MAPS, NPC_COUNT, ROUND_TIME, DEFAULT_ROUNDS, SPEED_SEARCH, SPEED_HIDER_CHASE,
  SPEED_SEEKER_CHASE, CATCH_DIST, MAX_GUESSES, SEEKER_PENALTY_TIME,
  SEEKER_COOLDOWN, HIDER_COOLDOWN, MISSION_CRUMBS, CRUMB_COUNT, CRUMB_RESPAWN,
  PICKUP_MAX, PICKUP_SPAWN_EVERY, DANGER_SCHEDULE, SLIPPER_RADIUS, SPRAY_RADIUS,
  SPRAY_SPEED, SPRAY_TRAVEL, STINK_RADIUS, STINK_DURATION, INVIS_DURATION,
  SPEED_DURATION, SPEED_MULT, DECOY_LIFETIME, POWERUP_ORDER, QUIPS_WRONG_NPC,
  QUIPS_WRONG_SEEKER, QUIPS_WRONG_HIDER, QUIPS_WRONG_HIDER_SELF, QUIPS_CATCH,
  QUIPS_MISSION, TUTORIAL_SECONDS, assignRoles, clamp, randomOf, NPC_NAMES,
} from './config.js';
import { stepRoach, dist2 } from './physics.js';

const R2 = (v) => Math.round(v * 100) / 100;
const TAU = Math.PI * 2;

// Actor flag bits used in snapshots
export const FL_MOVING = 1;
export const FL_FLYING = 2;
export const FL_INVIS = 4;
export const FL_SPECIAL = 8; // munching
export const FL_CAUGHT = 16;
export const FL_STUNNED = 32;
export const FL_CLIMB = 64;
export const FL_POWER = 128;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _arena = new WeakMap();
function angDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export class Match {
  /**
   * @param {object} opts
   * @param {'solo'|'online'|'tutorial'} opts.mode
   * @param {string} opts.mapId
   * @param {{raycast:Function, radius:number, halfW:number, halfD:number, isFree?:Function, pushOut?:Function}} opts.world
   * @param {Array<{id:string,name:string,isBot?:boolean}>} opts.players
   * @param {number} [opts.round]
   * @param {number} [opts.rounds]
   * @param {'auto'|'1'|'2'} [opts.roleSetting]
   * @param {Record<string, number>} [opts.startScores]
   * @param {Function} [opts.rng]
   */
  constructor(opts) {
    this.mode = opts.mode || 'solo';
    this.mapId = opts.mapId || 'bathroom';
    this.map = MAPS[this.mapId] || MAPS.bathroom;
    this.world = opts.world;
    this.round = opts.round || 1;
    this.rounds = opts.rounds || DEFAULT_ROUNDS;
    this.roleSetting = opts.roleSetting || 'auto';
    this.rng = opts.rng || Math.random;
    this.startScores = { ...(opts.startScores || {}) };
    this.tutorial = this.mode === 'tutorial';

    this.phase = this.tutorial ? 'tutorial' : 'search';
    this.winner = null;
    this.endReason = null;
    this.results = null;
    this.events = [];
    this.elapsed = 0;
    this.timeLeft = this.tutorial ? TUTORIAL_SECONDS : ROUND_TIME;
    this.roundDuration = this.tutorial ? TUTORIAL_SECONDS : ROUND_TIME;
    this.danger = null;
    this.dangerIndex = 0;
    this.decoys = [];
    this.clouds = [];
    this.crumbs = [];
    this.pickups = [];
    this.lastTickSecond = -1;
    this.last15Fired = false;
    this.nextDecoyId = 0;
    this.nextPickupId = 0;
    this.replaySamples = new Map();
    this.replayEvents = [];
    this.replayClock = -1;
    this.squished = new Set();
    this.sprayHit = new Set();
    this._ended = false;

    // ------------------------------------------------------------------ players
    const rawPlayers = (opts.players || []).map((p, i) => ({
      id: p.id || `p${i}`, name: p.name || `Roach ${i + 1}`, isBot: !!p.isBot,
    }));
    let roles = {};
    if (this.tutorial) {
      for (const p of rawPlayers) roles[p.id] = 'hider';
    } else {
      roles = assignRoles(rawPlayers, this.round, this.roleSetting);
    }
    const camYaw = this.map.cameraYaw ?? Math.PI;
    const placed = [];
    this.players = rawPlayers.map((raw, i) => {
      const role = roles[raw.id] || 'hider';
      const pos = this._randomSpot(placed, 1.7);
      placed.push(pos);
      const p = {
        ...raw, index: i, role, connected: p_connected(opts.players?.[i]),
        x: pos.x, z: pos.z, y: 0, yaw: camYaw,
        flyT: 0, flyCd: 0, stun: 0, climb: false, flyUsed: false,
        lastInput: { forward: 0, strafe: 0, yaw: camYaw, fly: false },
        lastSpeed: 0, lastHitWall: false, moving: false, state: 0,
        caught: false, caughtAt: null, missionAt: null,
        guessesLeft: role === 'seeker' ? MAX_GUESSES : 0,
        unmaskLeft: role === 'hider' ? 99 : 0,
        guessCd: 0, unmaskCd: 0,
        mission: 0, missionDone: false, munchT: 0,
        powerup: null, speedT: 0, invisT: 0, spraySlow: 0,
        scoreRound: 0, unmaskedSeeker: false, powCd: 0,
        ai: null,
      };
      if (p.isBot) p.ai = this._initBotAi(p);
      return p;
    });
    this.byId = new Map(this.players.map((p) => [p.id, p]));
    this.hostId = this.players[0]?.id;

    // ------------------------------------------------------------------ npcs
    const npcs = [];
    let nid = 0;
    const count = this.tutorial ? 5 : NPC_COUNT;
    for (let i = 0; i < count; i++) {
      const id = `n${nid++}`;
      const pos = this._randomSpot(placed, 0.9);
      placed.push(pos);
      npcs.push({
        id, name: NPC_NAMES[i % NPC_NAMES.length], x: pos.x, z: pos.z, y: 0, yaw: this.rng() * TAU,
        dirX: 0, dirZ: 1, mode: 'wander', timer: 0.5 + this.rng() * 1.5, speed: 0.8,
        state: 0, eatId: null, consume: false, eaten: false, munchT: 0, panicLinger: 0,
        turnT: 0, lastX: pos.x, lastZ: pos.z,
        stun: 0, flyT: 0, flyCd: 0, climb: false,
      });
    }
    this.npcs = npcs;
    this.npcById = new Map(npcs.map((n) => [n.id, n]));

    // ------------------------------------------------------------------ crumbs
    for (let i = 0; i < CRUMB_COUNT; i++) {
      const pos = this._randomSpot(placed, 0.8);
      placed.push(pos);
      this.crumbs.push({ id: `c${i}`, x: pos.x, z: pos.z, active: true, respawnAt: 0 });
    }
    // ------------------------------------------------------------------ pickups
    this.pickupTimer = 3;
    this._spawnPickup();
    this._spawnPickup();
    // initial replay sample
    this._sampleReplay(true);
  }

  // ============================================================ small helpers
  _emit(ev) { this.events.push(ev); }
  drainEvents() { const e = this.events; this.events = []; return e; }
  _rEv(k, x, z, extra) {
    const e = { t: R2(this.elapsed), k, x: R2(x ?? 0), z: R2(z ?? 0) };
    if (extra) Object.assign(e, extra);
    this.replayEvents.push(e);
  }
  _randomSpot(avoid = [], minDist = 1.0) {
    const w = this.world, hw = w.halfW, hd = w.halfD;
    let fallback = null;
    for (let i = 0; i < 70; i++) {
      const x = (this.rng() * 2 - 1) * Math.max(0.2, hw - 0.65);
      const z = (this.rng() * 2 - 1) * Math.max(0.2, hd - 0.65);
      if (w.isFree && !w.isFree(x, z, 0.38, 0.62)) continue;
      let ok = true;
      for (const a of avoid) { if (dist2(x, z, a.x, a.z) < minDist) { ok = false; break; } }
      if (ok) return { x, z };
      if (!fallback) fallback = { x, z };
    }
    if (fallback) return fallback;
    // deterministic grid fallback
    for (let gz = -2; gz <= 2; gz++) for (let gx = -2; gx <= 2; gx++) {
      const x = (gx / 2.5) * (hw - 0.9), z = (gz / 2.5) * (hd - 0.9);
      let ok = true;
      for (const a of avoid) if (dist2(x, z, a.x, a.z) < Math.min(minDist, 0.8)) { ok = false; break; }
      if (ok) return { x, z };
    }
    return { x: 0, z: 0 };
  }
  _target(id) {
    const p = this.byId.get(id);
    if (p) return { kind: 'player', id, name: p.name, x: p.x, z: p.z, p };
    const n = this.npcById.get(id);
    if (n) return { kind: 'npc', id, name: n.name, x: n.x, z: n.z, n };
    const d = this.decoys.find((x) => x.id === id);
    if (d) return { kind: 'decoy', id, name: 'Decoy Roach', x: d.x, z: d.z, d };
    return null;
  }
  _aliveHiders() { return this.players.filter((p) => p.role === 'hider' && !p.caught); }
  _activeSeekers() { return this.players.filter((p) => p.role === 'seeker' && !p.caught); }

  inCloud(x, z) {
    for (const c of this.clouds) {
      if (c.t < c.life && dist2(x, z, c.x, c.z) < STINK_RADIUS - 0.12) return true;
    }
    return false;
  }
  _dangerSource() {
    const d = this.danger;
    if (!d) return null;
    return { x: d.x, z: d.z, type: d.type, phase: d.phase, radius: d.radius };
  }
  _baseSpeed(p) {
    let s;
    if (p.role === 'seeker') s = this.phase === 'chase' ? SPEED_SEEKER_CHASE : SPEED_SEARCH;
    else s = this.phase === 'chase' ? SPEED_HIDER_CHASE : SPEED_SEARCH;
    if (p.speedT > 0) s *= SPEED_MULT;
    if (p.spraySlow > 0) s *= 0.55;
    if (p.role === 'seeker' && this.inCloud(p.x, p.z)) s *= 0.6;
    return s;
  }

  // ============================================================ public inputs
  setInput(actorId, input) {
    const p = this.byId.get(actorId);
    if (!p || p.isBot || p.caught) return;
    const li = p.lastInput;
    li.forward = clamp(Number(input?.forward) || 0, -1, 1);
    li.strafe = clamp(Number(input?.strafe) || 0, -1, 1);
    if (Number.isFinite(input?.yaw)) li.yaw = input.yaw;
    li.fly = !!input?.fly;
    if (p.yaw == null) p.yaw = li.yaw;
    p.yaw = li.yaw;
  }

  _usePowerNow(p) {
    const type = p.powerup;
    if (!type || p.caught) return false;
    p.powerup = null;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    if (type === 'speed') p.speedT = SPEED_DURATION;
    else if (type === 'invis') p.invisT = INVIS_DURATION;
    else if (type === 'decoy') {
      const dx = clamp(p.x + fx * 0.7, -this.world.halfW + 0.4, this.world.halfW - 0.4);
      const dz = clamp(p.z + fz * 0.7, -this.world.halfD + 0.4, this.world.halfD - 0.4);
      const id = `d${this.nextDecoyId++}`;
      const ang = Math.atan2(dx - p.x, dz - p.z) + (this.rng() - 0.5) * 1.3;
      this.decoys.push({ id, owner: p.id, x: dx, z: dz, y: 0, yaw: ang, t: 0, life: DECOY_LIFETIME, dirX: Math.sin(ang), dirZ: Math.cos(ang), turnT: 0.4, stun: 0, flyT: 0, flyCd: 0, climb: false });
      this._emit({ k: 'decoy', id: p.id, decoyId: id, x: dx, z: dz });
      this._rEv('decoy', dx, dz);
    } else if (type === 'stink') {
      const cid = 'k' + (this.clouds.length + 1) + '_' + Math.round(this.elapsed * 10);
      this.clouds.push({ id: cid, owner: p.id, x: p.x, z: p.z, t: 0, life: STINK_DURATION });
    }
    this._emit({ k: 'power', id: p.id, type, x: p.x, z: p.z });
    this._rEv('power', p.x, p.z);
    return true;
  }

  usePower(actorId) {
    const p = this.byId.get(actorId);
    if (!p || p.role !== 'hider' || p.caught) return { ok: false, reason: 'role' };
    if (this.phase === 'ended') return { ok: false, reason: 'phase' };
    if (!p.powerup) return { ok: false, reason: 'empty' };
    return { ok: true, type: p.powerup, used: this._usePowerNow(p) };
  }

  // ============================================================ accusions
  accuse(actorId, targetId) {
    if (this.phase !== 'search') return;
    const a = this.byId.get(actorId);
    if (!a || a.role !== 'seeker' || a.caught) return { ok: false, reason: 'role' };
    if (this.phase === 'ended' || this.tutorial) return { ok: false, reason: 'phase' };
    if (a.stun > 0) return { ok: false, reason: 'stunned' };
    if (a.guessCd > 0) return { ok: false, reason: 'cooldown', cd: a.guessCd };
    if (a.guessesLeft <= 0) return { ok: false, reason: 'empty' };
    if (targetId === actorId) return { ok: false, reason: 'self' };
    const t = this._target(targetId);
    if (!t) return { ok: false, reason: 'target' };
    if (t.kind === 'player' && t.p.role === 'hider' && t.p.caught) return { ok: false, reason: 'caught' };
    if (t.kind === 'player' && t.p.role === 'hider' && t.p.invisT > 0) {
      this._emit({ k: 'ghostBlock', id: a.id, targetId, targetName: t.name });
      return { ok: false, reason: 'ghost' };
    }
    a.guessesLeft--;
    if (t.kind === 'player' && t.p.role === 'hider') {
      a.guessCd = 0.8;
      this._emit({ k: 'accuseOk', id: a.id, targetId, targetName: t.name });
      this._catchHider(t.p, a, 'guess');
      return { ok: true, correct: true, targetId };
    }
    // wrong accusation
    a.guessCd = SEEKER_COOLDOWN;
    this.timeLeft = Math.max(0, this.timeLeft - SEEKER_PENALTY_TIME);
    let quip, kind;
    if (t.kind === 'player') { quip = randomOf(QUIPS_WRONG_SEEKER, this.rng); kind = 'seeker'; }
    else if (t.kind === 'npc') { quip = randomOf(QUIPS_WRONG_NPC, this.rng); kind = 'npc'; }
    else { quip = 'That was a Decoy Roach! It doesn’t even have a pulse. −10s!'; kind = 'decoy'; }
    this._emit({
      k: 'wrongSeeker', id: a.id, targetId, targetName: t.name, targetKind: kind, quip,
      penalty: SEEKER_PENALTY_TIME, timeLeft: this.timeLeft,
    });
    this._rEv('wrongSeeker', t.x, t.z);
    this._checkTimeout();
    return { ok: true, correct: false, targetKind: kind, timeLeft: this.timeLeft };
  }

  unmask(actorId, targetId) {
    const a = this.byId.get(actorId);
    if (!a || a.role !== 'hider' || a.caught) return { ok: false, reason: 'role' };
    if (this.phase !== 'search') return { ok: false, reason: 'phase' };
    if (a.stun > 0) return { ok: false, reason: 'stunned' };
    if (a.unmaskCd > 0) return { ok: false, reason: 'cooldown', cd: a.unmaskCd };
    if (targetId === actorId) return { ok: false, reason: 'self' };
    const t = this._target(targetId);
    if (!t) return { ok: false, reason: 'target' };
    if (t.kind === 'player' && t.p.role === 'seeker') {
      a.unmaskCd = 2.0;
      a.unmaskedSeeker = true;
      a.scoreRound += 2;
      this._emit({ k: 'unmaskWin', id: a.id, targetId, targetName: t.name, x: t.x, z: t.z });
      this._rEv('unmaskWin', t.x, t.z);
      this._startChase('unmask', a);
      return { ok: true, correct: true, targetId };
    }
    a.unmaskCd = HIDER_COOLDOWN;
    let quip;
    if (t.kind === 'player') quip = randomOf(QUIPS_WRONG_HIDER_SELF, this.rng);
    else if (t.kind === 'npc') quip = randomOf(QUIPS_WRONG_HIDER, this.rng);
    else quip = 'You just sniffed a Decoy Roach. It feels nothing. 12s cooldown!';
    this._emit({
      k: 'wrongHider', id: a.id, targetId, targetName: t.name, cooldown: HIDER_COOLDOWN, quip,
    });
    this._rEv('unmaskMiss', t.x, t.z);
    return { ok: true, correct: false };
  }

  _startChase(reason, by) {
    if (this.phase !== 'search') return;
    this.phase = 'chase';
    this.chaseStartedAt = this.elapsed;
    this.dangerIndexBeforeChase = this.dangerIndex;
    this._emit({ k: 'chase', reason, by: by?.id, x: by?.x, z: by?.z });
    this._rEv('chase', by?.x ?? 0, by?.z ?? 0);
  }

  _catchHider(h, seeker, how) {
    if (h.caught) return;
    h.caught = true; h.caughtAt = this.elapsed; h.flyT = 0; h.climb = false; h.y = 0;
    h.powerup = null; h.stun = 0; h.spraySlow = 0; h.moving = false; h.lastSpeed = 0;
    if (seeker && seeker.role === 'seeker' && seeker.id !== h.id) seeker.scoreRound += 1;
    const quip = randomOf(QUIPS_CATCH, this.rng);
    this._emit({ k: 'catch', id: h.id, by: seeker?.id, name: h.name, x: h.x, z: h.z, how, quip });
    this._rEv('catch', h.x, h.z);
    if (this.phase === 'search') {
      const alive = this._aliveHiders();
      if (alive.length > 0) this._startChase('accuse', seeker);
    }
    this._checkAllCaught();
  }

  _checkAllCaught() {
    const hiders = this.players.filter((p) => p.role === 'hider');
    if (hiders.length && hiders.every((p) => p.caught)) this._endRound('seekers', 'allCaught');
  }

  _checkTimeout() {
    if (this.phase === 'ended') return;
    if (this.timeLeft > 0) return;
    if (this.tutorial) { this._endRound('hiders', 'tutorial'); return; }
    this._endRound('hiders', 'timeout');
  }

  _endRound(winner, reason) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.winner = winner;
    this.endReason = reason;
    this.endedAt = this.elapsed;
    this.danger = null;
    if (!this.tutorial) {
      for (const p of this.players) {
        if ((winner === 'seekers' && p.role === 'seeker') || (winner === 'hiders' && p.role === 'hider')) {
          p.scoreRound += 1;
        }
      }
    }
    this._sampleReplay(true, true);
    const duration = Math.max(0.5, this.elapsed);
    let top = this.players[0];
    const totals = {};
    for (const p of this.players) {
      totals[p.id] = (this.startScores[p.id] || 0) + p.scoreRound;
      if (totals[p.id] > (totals[top.id] ?? -1)) top = p;
    }
    this.results = {
      tutorial: this.tutorial,
      mode: this.mode,
      mapId: this.mapId,
      round: this.round,
      rounds: this.rounds,
      winner,
      reason,
      elapsed: R2(this.elapsed),
      duration: R2(duration),
      players: this.players.map((p) => ({
        id: p.id, name: p.name, role: p.role, isBot: p.isBot, connected: !!p.connected,
        roundScore: p.scoreRound, total: totals[p.id],
        mission: p.mission, missionDone: p.missionDone, caught: p.caught,
        caughtAt: p.caughtAt == null ? null : R2(p.caughtAt),
        missionAt: p.missionAt == null ? null : R2(p.missionAt),
        unmaskedSeeker: p.unmaskedSeeker,
      })),
      totals,
      mvp: this.players.filter((p) => totals[p.id] === totals[top.id] && totals[top.id] > 0).map((p) => p.id),
      replay: this.buildReplay(duration),
    };
    this._emit({ k: 'end', winner, reason, tutorial: this.tutorial });
  }

  // ============================================================ replay
  _sampleReplay(force = false, final = false) {
    // Sample every 0.5s (or force). `final` stamps the last sample at elapsed.
    const t = R2(this.elapsed);
    if (!force) {
      if (this.replayClock >= 0 && t - this.replayClock < 0.5) return;
    } else if (!final) {
      for (const p of this.players) {
        if (!this.replaySamples.has(p.id)) this.replaySamples.set(p.id, []);
        this.replaySamples.get(p.id).push([t, R2(p.x), R2(p.z), this._flagsOf(p)]);
      }
      this.replayClock = t;
      return;
    }
    const flag = (final ? 16 : 0);
    for (const p of this.players) {
      if (!this.replaySamples.has(p.id)) this.replaySamples.set(p.id, []);
      const s = this.replaySamples.get(p.id);
      const fl = this._flagsOf(p) | flag;
      if (s.length && Math.abs(s[s.length - 1][0] - t) < 0.02) s[s.length - 1] = [t, R2(p.x), R2(p.z), fl];
      else s.push([t, R2(p.x), R2(p.z), fl]);
    }
    this.replayClock = t;
  }

  buildReplay(duration) {
    return {
      duration: R2(Math.max(0.5, duration || this.elapsed)),
      bounds: { halfW: this.world.halfW, halfD: this.world.halfD, name: this.map.name },
      players: this.players.map((p) => ({
        id: p.id, name: p.name, role: p.role,
        samples: (this.replaySamples.get(p.id) || [[0, p.x, p.z, 0]]).slice(),
        caughtAt: p.caughtAt == null ? null : R2(p.caughtAt),
        missionAt: p.missionAt == null ? null : R2(p.missionAt),
      })),
      events: this.replayEvents.slice(),
    };
  }

  _flagsOf(p) {
    let f = 0;
    if (p.moving) f |= FL_MOVING;
    if (p.flyT > 0) f |= FL_FLYING;
    if (p.flyT > 0) f |= FL_FLYING;
    if (p.invisT > 0) f |= FL_INVIS;
    if (p.munchT > 0) f |= FL_SPECIAL;
    if (p.caught) f |= FL_CAUGHT;
    if (p.stun > 0) f |= FL_STUNNED;
    if (p.climb) f |= FL_CLIMB;
    if (p.powerup || p.speedT > 0 || p.invisT > 0) f |= FL_POWER;
    return f;
  }

  // ============================================================ snapshot
  getSnapshot(viewerId) {
    const viewer = this.byId.get(viewerId);
    const reveal = this.phase !== 'search' && this.phase !== 'tutorial';
    const actors = this.players.map((p) => {
      const actor = {
        id: p.id, n: p.name, x: R2(p.x), z: R2(p.z), y: R2(p.y), yaw: R2(p.yaw),
        f: this._flagsOf(p),
        m: p.missionDone ? 1 : 0,
      };
      if (reveal) actor.role = p.role; // never serialize role during search/tutorial
      return actor;
    });
    const scores = this.players.map((p) => ({
      id: p.id, name: p.name, isBot: p.isBot, connected: !!p.connected, roundScore: p.scoreRound,
      total: (this.startScores[p.id] || 0) + p.scoreRound,
      role: reveal ? p.role : null, caught: p.caught,
    }));
    const snap = {
      phase: this.phase, mode: this.mode, round: this.round, rounds: this.rounds,
      mapId: this.mapId, t: R2(this.timeLeft), elapsed: R2(this.elapsed),
      hot: !this.tutorial && this.timeLeft <= 15,
      actors, scores,
      npcs: this.npcs.map((n) => ({ id: n.id, x: R2(n.x), z: R2(n.z), yaw: R2(n.yaw), st: n.state })),
      crumbs: this.crumbs.map((c) => ({ id: c.id, x: R2(c.x), z: R2(c.z), a: c.active ? 1 : 0 })),
      pickups: this.pickups.map((u) => ({ id: u.id, type: u.type, x: R2(u.x), z: R2(u.z) })),
      clouds: this.clouds.map((c) => ({ id: c.id, x: R2(c.x), z: R2(c.z), t: R2(c.t), life: c.life })),
      decoys: this.decoys.map((d) => ({ id: d.id, x: R2(d.x), z: R2(d.z), yaw: R2(d.yaw), y: R2(d.y) })),
      danger: this.danger ? {
        type: this.danger.type, phase: this.danger.phase, t: R2(this.danger.t),
        x: R2(this.danger.x), z: R2(this.danger.z),
        radius: this.danger.radius,
        warn: this.danger.warn, dur: this.danger.dur ?? this.danger.hit ?? 0,
        dx: this.danger.dx ?? 0, dz: this.danger.dz ?? 0,
      } : null,
      you: viewer ? {
        role: viewer.role, caught: viewer.caught,
        guessesLeft: viewer.guessesLeft, unmaskCd: R2(viewer.unmaskCd),
        guessCd: R2(viewer.guessCd), mission: viewer.mission, missionDone: viewer.missionDone,
        powerup: viewer.powerup, speedT: R2(viewer.speedT), invisT: R2(viewer.invisT),
        stun: R2(viewer.stun), spraySlow: R2(viewer.spraySlow), flyCd: R2(viewer.flyCd), flyT: R2(viewer.flyT),
        scoreRound: viewer.scoreRound, isBot: viewer.isBot,
      } : null,
    };
    if (this.catchup) snap.catchup = this.catchup;
    return snap;
  }

  // ============================================================ main tick
  update(dt) {
    if (this.phase === 'ended') return;
    dt = Math.min(Math.max(dt, 0.0001), 0.05);
    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    if (!this.tutorial && !this.last15Fired && this.timeLeft <= 15) {
      this.last15Fired = true;
      this._emit({ k: 'last15' });
    }
    if (!this.tutorial) {
      const sec = Math.ceil(this.timeLeft);
      if (sec !== this.lastTickSecond && sec > 0 && sec <= 10) {
        this.lastTickSecond = sec;
        this._emit({ k: 'tick', sec });
      }
    }

    // timers
    for (const p of this.players) {
      p.guessCd = Math.max(0, p.guessCd - dt);
      p.unmaskCd = Math.max(0, p.unmaskCd - dt);
      p.speedT = Math.max(0, p.speedT - dt);
      p.invisT = Math.max(0, p.invisT - dt);
      p.spraySlow = Math.max(0, p.spraySlow - dt);
      p.munchT = Math.max(0, p.munchT - dt);
      p.powCd = Math.max(0, p.powCd - dt);
    }

    this._updateDanger(dt);
    this._updatePickupTimer(dt);

    // humans move
    for (const p of this.players) {
      if (p.isBot) continue;
      if (p.caught) { p.moving = false; p.lastSpeed = 0; p.y = 0; p.climb = false; p.state = 4; continue; }
      this._moveHuman(p, dt);
    }
    // bots
    for (const p of this.players) {
      if (!p.isBot) continue;
      if (p.caught) { p.moving = false; p.lastSpeed = 0; p.y = 0; p.climb = false; continue; }
      this._stepBot(p, dt);
    }
    this._updateNpcs(dt);
    this._updateDecoys(dt);
    for (const c of this.clouds) c.t += dt;
    if (this.clouds.length) this.clouds = this.clouds.filter((c) => c.t < c.life);

    this._eatCrumbs();
    this._collectPickups();
    this._catches();

    this._sampleReplay(false);
    if (this.phase !== 'ended') {
      this._checkAllCaught();
      this._checkTimeout();
    }
  }

  _moveHuman(p, dt) {
    const li = p.lastInput;
    p.yaw = li.yaw;
    const fly = li.fly;
    li.fly = false; // edge: consume once
    const res = stepRoach(p, { forward: li.forward, strafe: li.strafe, fly }, dt, this.world, {
      speed: this._baseSpeed(p), canClimb: true, canFly: true,
    });
    this._afterPlayerStep(p, res);
    p.state = p.stun > 0 ? 4 : (p.munchT > 0 ? 1 : 0);
  }

  _afterPlayerStep(p, res) {
    p.lastHitWall = res.hitWall;
    p.lastSpeed = res.moved;
    p.moving = res.moved > 0.25;
    if (res.triedFly) {
      p.flyUsed = true;
      this._emit({ k: 'fly', id: p.id, x: p.x, z: p.z });
    }
  }

  _applyBotMove(p, dt, mx, mz, fly) {
    const len = Math.hypot(mx, mz);
    let forward = 0;
    if (len > 0.02) {
      forward = Math.min(1, len);
      p.yaw = Math.atan2(mx, mz);
    }
    const res = stepRoach(p, { forward, strafe: 0, fly: !!fly && p.flyCd <= 0 }, dt, this.world, {
      speed: this._baseSpeed(p), canClimb: true, canFly: true,
    });
    this._afterPlayerStep(p, res);
    return res;
  }

  // ============================================================ pickups
  _updatePickupTimer(dt) {
    if (this.phase === 'ended') return;
    this.pickupTimer -= dt;
    if (this.pickupTimer <= 0) {
      this.pickupTimer = PICKUP_SPAWN_EVERY;
      this._spawnPickup();
    }
  }
  _spawnPickup() {
    if (this.pickups.length >= PICKUP_MAX) return;
    const avoid = [
      ...this.players.filter((p) => !p.caught).map((p) => ({ x: p.x, z: p.z })),
      ...this.pickups.map((u) => ({ x: u.x, z: u.z })),
      ...this.crumbs.filter((c) => c.active).map((c) => ({ x: c.x, z: c.z })),
    ];
    const pos = this._randomSpot(avoid, 1.15);
    const type = POWERUP_ORDER[Math.floor(this.rng() * POWERUP_ORDER.length) % POWERUP_ORDER.length];
    this.pickups.push({ id: 'u' + this.nextPickupId++, type, x: pos.x, z: pos.z });
  }
  _collectPickups() {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const u = this.pickups[i];
      for (const p of this.players) {
        if (p.role !== 'hider' || p.caught || p.powerup) continue;
        if (dist2(p.x, p.z, u.x, u.z) < 0.7) {
          p.powerup = u.type;
          const picked = this.pickups.splice(i, 1)[0];
          this._emit({ k: 'pickup', id: p.id, type: picked.type, x: picked.x, z: picked.z, name: p.name });
          this._rEv('pickup', picked.x, picked.z);
          break;
        }
      }
    }
  }

  // ============================================================ crumbs
  _eatCrumbs() {
    for (const c of this.crumbs) {
      if (!c.active) {
        if (this.elapsed >= c.respawnAt) {
          const avoid = this.players.filter((p) => !p.caught).map((p) => ({ x: p.x, z: p.z }));
          const pos = this._randomSpot(avoid, 0.95);
          c.x = pos.x; c.z = pos.z; c.active = true;
        }
        continue;
      }
      for (const p of this.players) {
        if (p.role !== 'hider' || p.caught) continue;
        if (dist2(p.x, p.z, c.x, c.z) > 0.58) continue;
        c.active = false;
        c.respawnAt = this.elapsed + CRUMB_RESPAWN;
        this._emit({ k: 'crumb', id: p.id, x: c.x, z: c.z });
        p.munchT = Math.max(p.munchT, 0.65);
        if (!p.missionDone) {
          p.mission = Math.min(MISSION_CRUMBS, p.mission + 1);
          if (p.mission >= MISSION_CRUMBS) {
            p.missionDone = true;
            p.missionAt = this.elapsed;
            p.scoreRound += 1;
            this._emit({
              k: 'mission', id: p.id, name: p.name, x: p.x, z: p.z,
              quip: randomOf(QUIPS_MISSION, this.rng),
            });
            this._rEv('mission', p.x, p.z);
          }
        }
        break;
      }
    }
  }

  // ============================================================ catches
  _catches() {
    if (this.phase !== 'chase') return;
    for (const s of this.players) {
      if (s.role !== 'seeker' || s.caught || s.stun > 0) continue;
      if (this.inCloud(s.x, s.z)) continue;
      for (const h of this._aliveHiders()) {
        if (dist2(s.x, s.z, h.x, h.z) < CATCH_DIST) {
          this._catchHider(h, s, 'catch');
          if (this.phase === 'ended') return;
        }
      }
    }
  }

  // ============================================================ danger events
  _updateDanger(dt) {
    if (this.tutorial) return;
    if (this.phase === 'ended') return;
    if (this.dangerIndex < DANGER_SCHEDULE.length) {
      const sched = DANGER_SCHEDULE[this.dangerIndex];
      if (!this.danger && this.elapsed >= sched.at && this.timeLeft > 1.4) {
        this.dangerIndex++;
        this._startDanger(sched);
      }
    }
    const d = this.danger;
    if (!d) return;
    d.t += dt;
    if (d.type === 'slipper') {
      if (d.phase === 'warn') {
        if (d.t >= d.warn) {
          d.phase = 'hit'; d.t = 0;
          this._emit({ k: 'slipperHit', x: d.x, z: d.z, radius: d.radius });
          this._rEv('dangerSlipper', d.x, d.z);
        }
      } else {
        this._applySlipper(d);
        if (d.t >= d.hit) {
          this._emit({ k: 'dangerEnd', type: 'slipper' });
          this.danger = null;
        }
      }
    } else {
      if (d.phase === 'warn') {
        if (d.t >= d.warn) {
          d.phase = 'spray'; d.t = 0;
          this.sprayHit = new Set();
          this._emit({
            k: 'sprayStart', x: d.x, z: d.z, dx: d.dx, dz: d.dz,
            radius: SPRAY_RADIUS, duration: d.dur,
          });
          this._rEv('dangerSpray', d.x, d.z, { x2: R2(d.x + d.dx * SPRAY_TRAVEL), z2: R2(d.z + d.dz * SPRAY_TRAVEL) });
        }
      } else {
        d.x = clamp(d.x + d.dx * SPRAY_SPEED * dt, -this.world.halfW + 0.45, this.world.halfW - 0.45);
        d.z = clamp(d.z + d.dz * SPRAY_SPEED * dt, -this.world.halfD + 0.45, this.world.halfD - 0.45);
        for (const h of this._aliveHiders()) {
          if (dist2(h.x, h.z, d.x, d.z) < SPRAY_RADIUS) {
            h.spraySlow = 0.35;
            if (!this.sprayHit.has(h.id)) {
              this.sprayHit.add(h.id);
              h.stun = Math.max(h.stun, 0.35);
              this._emit({ k: 'sprayed', id: h.id, name: h.name, x: h.x, z: h.z });
            }
          }
        }
        if (d.t >= d.dur) {
          this._emit({ k: 'dangerEnd', type: 'spray' });
          this.danger = null;
        }
      }
    }
  }

  _startDanger(sched) {
    const hiders = this._aliveHiders();
    const W = this.world.halfW, D = this.world.halfD;
    if (sched.type === 'slipper') {
      let x, z, targetId = null;
      if (hiders.length && this.rng() < 0.74) {
        const h = hiders[Math.floor(this.rng() * hiders.length) % hiders.length];
        x = h.x; z = h.z; targetId = h.id;
      } else {
        const pos = this._randomSpot(hiders.map((p) => ({ x: p.x, z: p.z })), 1.2);
        x = pos.x; z = pos.z;
      }
      this.danger = {
        type: 'slipper', phase: 'warn', t: 0, warn: sched.warn, hit: sched.active,
        x: clamp(x, -W + 1.2, W - 1.2), z: clamp(z, -D + 1.2, D - 1.2),
        radius: SLIPPER_RADIUS, targetId,
      };
      this._emit({
        k: 'dangerWarn', type: 'slipper', x: this.danger.x, z: this.danger.z,
        radius: SLIPPER_RADIUS, warn: sched.warn, targetId,
      });
    } else {
      let x = 0, z = 0, dx = 0, dz = 1;
      if (hiders.length) {
        const h = hiders[Math.floor(this.rng() * hiders.length) % hiders.length];
        x = h.x; z = h.z;
        let ax = -x + (this.rng() - 0.5) * 3.5, az = -z + (this.rng() - 0.5) * 3.5;
        const l = Math.hypot(ax, az) || 1; dx = ax / l; dz = az / l;
      } else {
        const a = this.rng() * TAU; dx = Math.sin(a); dz = Math.cos(a);
      }
      this.danger = {
        type: 'spray', phase: 'warn', t: 0, warn: sched.warn, dur: sched.active,
        x: clamp(x, -W + 0.6, W - 0.6), z: clamp(z, -D + 0.6, D - 0.6),
        dx, dz, radius: SPRAY_RADIUS,
      };
      this._emit({
        k: 'dangerWarn', type: 'spray', x: this.danger.x, z: this.danger.z,
        radius: SPRAY_RADIUS, warn: sched.warn, dx, dz,
      });
    }
  }

  _applySlipper(d) {
    for (const h of this._aliveHiders()) {
      if (this.squished.has(h.id)) continue;
      if (dist2(h.x, h.z, d.x, d.z) < d.radius + 0.12) {
        this.squished.add(h.id);
        h.stun = Math.max(h.stun, 2.0);
        h.flyT = 0;
        h.speedT = 0;
        this._emit({ k: 'squish', id: h.id, name: h.name, x: h.x, z: h.z });
        this._rEv('squish', h.x, h.z);
      }
    }
  }

  // ============================================================ NPC ambience
  _npcPickBehavior(n) {
    const r = this.rng();
    n.ate = false; n.consumed = false; n.eatId = null; n.dirX = 0; n.dirZ = 0;
    if (r < 0.42) {
      n.mode = 'wander'; n.timer = 0.5 + this.rng() * 1.7; n.speed = 0.55 + this.rng() * 0.45;
      const a = this.rng() * TAU; n.dirX = Math.sin(a); n.dirZ = Math.cos(a); n.state = 0;
    } else if (r < 0.62) {
      n.mode = 'stop'; n.timer = 0.3 + this.rng() * 1.5; n.state = 0;
    } else if (r < 0.77) {
      n.mode = 'clean'; n.timer = 1.0 + this.rng() * 1.2; n.state = 2;
    } else if (r < 0.82) {
      n.mode = 'turn'; n.timer = 0.25 + this.rng() * 0.35; n.turnDur = n.timer;
      n.turnDir = this.rng() < 0.5 ? -1 : 1; n.state = 0;
    } else {
      let best = null, bd = 5.2;
      for (const c of this.crumbs) {
        if (!c.active) continue;
        const dd = dist2(n.x, n.z, c.x, c.z);
        if (dd < bd) { bd = dd; best = c; }
      }
      if (best) {
        n.mode = 'eat'; n.eatId = best.id; n.ate = false; n.eatTimeout = 5.0; n.timer = 0; n.state = 0;
      } else {
        n.mode = 'wander'; n.timer = 0.7 + this.rng() * 1.3; n.speed = 0.6 + this.rng() * 0.3;
        const a = this.rng() * TAU; n.dirX = Math.sin(a); n.dirZ = Math.cos(a); n.state = 0;
      }
    }
  }

  _updateNpcs(dt) {
    const d = this._dangerSource();
    for (const n of this.npcs) {
      n.panicLinger = Math.max(0, n.panicLinger - dt);
      let inDanger = false;
      if (d) {
        const dd = dist2(n.x, n.z, d.x, d.z);
        if (dd < 10.5) {
          inDanger = true;
          n.panicLinger = 0.6;
          if (n.mode !== 'panic' || !n.panicDir) {
            let ax = n.x - d.x, az = n.z - d.z;
            if (dd < 0.08) { const a = this.rng() * TAU; ax = Math.sin(a); az = Math.cos(a); }
            const l = Math.hypot(ax, az) || 1;
            const j = (this.rng() - 0.5) * 0.95;
            n.panicDir = {
              x: (ax / l) * Math.cos(j) - (az / l) * Math.sin(j),
              z: (ax / l) * Math.sin(j) + (az / l) * Math.cos(j),
            };
            n.panicSpeed = 2.25 + this.rng() * 0.35;
          }
          n.mode = 'panic'; n.state = 3; n.eatId = null; n.ate = false; n.dirX = 0; n.dirZ = 0;
        }
      }
      if (!inDanger) {
        if (n.mode === 'panic') {
          n.panicLinger = Math.max(n.panicLinger, 0.42 + this.rng() * 0.28);
          n.mode = 'linger'; n.state = 0; n.dirX = 0; n.dirZ = 0; n.panicDir = null;
        }
        if (n.mode === 'linger') {
          n.state = 0;
          if (n.panicLinger <= 0) { n.mode = 'wander'; n.timer = 0.3 + this.rng() * 0.6; const a = this.rng() * TAU; n.dirX = Math.sin(a); n.dirZ = Math.cos(a); n.speed = 0.7; }
        }
      }

      let mx = 0, mz = 0, spd = 0;
      if (n.mode === 'panic') {
        mx = n.panicDir.x; mz = n.panicDir.z; spd = n.panicSpeed; n.state = 3;
      } else if (n.mode === 'linger') {
        // standing frozen in fear for a beat
      } else if (n.mode === 'eat') {
        const c = this.crumbs.find((x) => x.id === n.eatId);
        if (n.ate) {
          n.munchT -= dt; n.state = 1;
          if (!n.consumed && n.munchT <= n.consumeAt) {
            n.consumed = true;
            if (n.consume && c && c.active) {
              c.active = false; c.respawnAt = this.elapsed + CRUMB_RESPAWN;
              this._emit({ k: 'crumb', npc: true, x: c.x, z: c.z });
            }
          }
          if (n.munchT <= 0) {
            n.mode = 'wander'; n.timer = 0.5 + this.rng() * 1.2; n.speed = 0.6 + this.rng() * 0.3; n.state = 0;
            const a = this.rng() * TAU; n.dirX = Math.sin(a); n.dirZ = Math.cos(a); n.eatId = null; n.ate = false;
          }
        } else if (!c || !c.active || (n.eatTimeout -= dt) <= 0) {
          n.mode = 'wander'; n.timer = 0.4 + this.rng() * 0.9; n.speed = 0.6 + this.rng() * 0.3; n.state = 0;
          const a = this.rng() * TAU; n.dirX = Math.sin(a); n.dirZ = Math.cos(a); n.eatId = null;
        } else {
          const dx = c.x - n.x, dz = c.z - n.z, dd = Math.hypot(dx, dz);
          if (dd < 0.5) {
            n.ate = true; n.munchT = 0.9 + this.rng() * 0.9;
            n.consumeAt = Math.max(0.18, n.munchT - 0.45 - this.rng() * 0.25);
            n.consumed = false; n.consume = this.rng() < 0.4;
          } else { mx = dx / dd; mz = dz / dd; spd = 0.86; }
        }
      } else {
        n.timer -= dt;
        if (n.mode === 'turn') {
          const turnDur = Math.max(0.05, n.turnDur || 0.4);
          n.yaw += (n.turnDir || 1) * dt * (Math.PI * 2.2 / turnDur);
        }
        if (n.timer <= 0) this._npcPickBehavior(n);
        if (n.mode === 'wander') { mx = n.dirX; mz = n.dirZ; spd = n.speed; n.state = 0; }
        else if (n.mode === 'clean') n.state = 2;
        else n.state = 0;
      }

      // bounds-aware steering for wandering NPCs
      if (n.mode === 'wander') {
        const hw = this.world.halfW - 0.55, hd = this.world.halfD - 0.55;
        if ((n.x > hw && mx > 0) || (n.x < -hw && mx < 0) || (n.z > hd && mz > 0) || (n.z < -hd && mz < 0)) {
          const cx = -n.x + (this.rng() - 0.5) * 2, cz = -n.z + (this.rng() - 0.5) * 2;
          const l = Math.hypot(cx, cz) || 1;
          n.dirX = cx / l; n.dirZ = cz / l;
        }
      }

      const moving = spd > 0.01 && Math.hypot(mx, mz) > 0.01 && n.mode !== 'turn';
      if (moving) {
        const l = Math.hypot(mx, mz) || 1;
        mx /= l; mz /= l;
        n.yaw = Math.atan2(mx, mz);
        if (n.mode !== 'panic') { n.dirX = mx; n.dirZ = mz; }
        const res = stepRoach(n, { forward: 1, strafe: 0, fly: false }, dt, this.world, {
          speed: spd, canClimb: false, canFly: false, fixedY: 0,
        });
        if (res.hitWall) {
          if (n.mode === 'panic') {
            const base = Math.atan2(n.panicDir.x, n.panicDir.z) + (this.rng() < 0.5 ? -1 : 1) * (1.4 + this.rng() * 0.8);
            n.panicDir.x = Math.sin(base); n.panicDir.z = Math.cos(base);
          } else if (n.mode === 'wander') {
            const a = n.yaw + Math.PI * (0.55 + this.rng() * 0.5) * (this.rng() < 0.5 ? -1 : 1);
            n.dirX = Math.sin(a); n.dirZ = Math.cos(a);
          }
        }
      } else {
        n.x = clamp(n.x, -this.world.halfW + 0.3, this.world.halfW - 0.3);
        n.z = clamp(n.z, -this.world.halfD + 0.3, this.world.halfD - 0.3);
        n.y = 0;
      }
      n.y = 0;
    }
  }

  // ============================================================ decoys
  _updateDecoys(dt) {
    if (!this.decoys.length) return;
    const hw = this.world.halfW - 0.5, hd = this.world.halfD - 0.5;
    for (const d of this.decoys) {
      d.t += dt;
      d.turnT -= dt;
      if (d.turnT <= 0) {
        d.turnT = 0.35 + this.rng() * 0.8;
        const a = Math.atan2(d.dirX, d.dirZ) + (this.rng() - 0.5) * 2.4;
        d.dirX = Math.sin(a); d.dirZ = Math.cos(a);
      }
      if ((d.x > hw && d.dirX > 0) || (d.x < -hw && d.dirX < 0)) d.dirX *= -1;
      if ((d.z > hd && d.dirZ > 0) || (d.z < -hd && d.dirZ < 0)) d.dirZ *= -1;
      d.yaw = Math.atan2(d.dirX, d.dirZ);
      const a2 = d.yaw;
      const res = stepRoach(d, { forward: 1, strafe: 0, fly: false }, dt, this.world, {
        speed: 1.7, canClimb: false, canFly: false, fixedY: 0,
      });
      if (res.hitWall) {
        const b = a2 + (this.rng() < 0.5 ? -1 : 1) * (1.5 + this.rng() * 1.1);
        d.dirX = Math.sin(b); d.dirZ = Math.cos(b);
      }
      d.y = 0;
    }
    this.decoys = this.decoys.filter((d) => d.t < d.life);
  }

  // ============================================================ bot players
  _initBotAi(p) {
    const a = this.rng() * TAU;
    return {
      dirX: Math.sin(a), dirZ: Math.cos(a), mode: 'wander',
      timer: 0.4 + this.rng() * 1.4, susp: {},
      strafeT: 0, strafeSign: 1, jukeT: 0, jukeSign: 1,
      attempts: 0, t1: 22 + this.rng() * 11, t2: 52 + this.rng() * 15,
      lastKnown: null,
    };
  }

  _stepBot(p, dt) {
    if (this.phase === 'ended') return;
    if (p.role === 'seeker') this._botSeeker(p, dt);
    else this._botHider(p, dt);
  }

  _botSeeker(p, dt) {
    const ai = p.ai;
    const ds = this._dangerSource();
    if (ds) {
      const dd = dist2(p.x, p.z, ds.x, ds.z);
      if (dd < ds.radius + 2.3) {
        let mx = p.x - ds.x, mz = p.z - ds.z;
        const l = Math.hypot(mx, mz);
        if (l < 0.08) { mx = -ai.dirX; mz = -ai.dirZ; } else { mx /= l; mz /= l; }
        this._applyBotMove(p, dt, mx, mz, false);
        p.state = 3;
        return;
      }
    }

    if (this.phase === 'search') {
      let best = null, bestV = 0, topSusp = null, topV = 12;
      const cands = this.players.filter((c) => c.role === 'hider' && !c.caught);
      for (const c of cands) {
        const d = dist2(p.x, p.z, c.x, c.z);
        const vis = d < 5.5 && c.invisT <= 0;
        let v = ai.susp[c.id] || 0;
        if (vis) {
          let add = d < 3 ? 2.0 : 0;
          if (c.flyT > 0) add += 17;
          if (c.climb && c.y > 0.25) add += 10;
          if (c.munchT > 0) add += 7;
          if (c.stun > 0) add += 32;
          if (c.lastSpeed > 1.22) add += 6.5;
          if (c.y > 0.25 && !c.climb) add += 4;
          v = Math.min(135, v + add * dt);
        } else {
          v = Math.max(0, v - (c.invisT > 0 ? 9 : 4) * dt);
          if (d > 6 && c.invisT <= 0) v = Math.max(0, v - 4 * dt);
        }
        ai.susp[c.id] = v;
        if (v > topV) { topV = v; topSusp = c; }
        if (vis && v > bestV) { bestV = v; best = c; }
      }
      for (const id of Object.keys(ai.susp)) {
        const c = this.byId.get(id);
        if (c && (c.role !== 'hider' || c.caught)) ai.susp[id] = 0;
      }
      const threshold = this.timeLeft <= 12 ? 55 : this.timeLeft <= 30 ? 78 : 95;
      if (best && bestV >= threshold && p.guessesLeft > 0 && p.guessCd <= 0) {
        const targetId = best.id;
        ai.susp[targetId] = 0;
        this.accuse(p.id, targetId);
        if (this.phase === 'ended') return;
      } else if (p.guessesLeft > 0 && p.guessCd <= 0) {
        for (const d of this.decoys) {
          if (dist2(p.x, p.z, d.x, d.z) < 3.3) {
            const rate = topV > 35 ? 0.34 : 0.11;
            if (this.rng() < rate * dt) { this.accuse(p.id, d.id); break; }
          }
        }
      }
      if (this.phase === 'search') {
        if (topSusp && topV > 14) {
          const dx = topSusp.x - p.x, dz = topSusp.z - p.z, dd = Math.hypot(dx, dz);
          if (dd > 1.7) {
            this._applyBotMove(p, dt, (dx / dd) * 0.82, (dz / dd) * 0.82, false);
            p.state = 0;
            return;
          }
        }
        ai.timer -= dt;
        if (ai.timer <= 0) {
          if (this.rng() < 0.22) { ai.mode = 'pause'; ai.timer = 0.35 + this.rng() * 0.55; }
          else {
            ai.mode = 'wander'; ai.timer = 1.5 + this.rng() * 1.7;
            const a = this.rng() * TAU; ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a);
          }
        }
        const hw = this.world.halfW - 0.7, hd = this.world.halfD - 0.7;
        if (Math.abs(p.x) > hw || Math.abs(p.z) > hd) {
          const cx = -p.x + (this.rng() - 0.5) * 2, cz = -p.z + (this.rng() - 0.5) * 2;
          const l = Math.hypot(cx, cz) || 1;
          ai.dirX = cx / l; ai.dirZ = cz / l; ai.mode = 'wander'; ai.timer = 1.4;
        }
        if (ai.mode === 'pause') {
          this._applyBotMove(p, dt, 0, 0, false);
          p.state = 0;
          return;
        }
        if (p.lastHitWall) { const a = this.rng() * TAU; ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a); }
        this._applyBotMove(p, dt, ai.dirX * 0.76, ai.dirZ * 0.76, false);
        p.state = 0;
        return;
      }
      if (this.phase === 'ended') return;
    }

    // chase phase
    let tgt = null, bd = Infinity;
    for (const h of this.players) {
      if (h.role !== 'hider' || h.caught || h.invisT > 0) continue;
      const d = dist2(p.x, p.z, h.x, h.z);
      if (d < bd) { bd = d; tgt = h; }
    }
    let tx, tz, hasTarget = false;
    if (tgt) { tx = tgt.x; tz = tgt.z; ai.lastKnown = { x: tx, z: tz }; hasTarget = true; }
    else if (ai.lastKnown) {
      tx = ai.lastKnown.x; tz = ai.lastKnown.z; hasTarget = true;
      if (dist2(p.x, p.z, tx, tz) < 0.85) { ai.lastKnown = null; hasTarget = false; }
    }
    if (!hasTarget) {
      ai.timer -= dt;
      if (ai.timer <= 0 || p.lastHitWall) {
        ai.timer = 1 + this.rng() * 1.2;
        const a = this.rng() * TAU; ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a);
      }
      this._applyBotMove(p, dt, ai.dirX * 0.85, ai.dirZ * 0.85, false);
      p.state = 0;
      return;
    }
    let dx = tx - p.x, dz = tz - p.z;
    const dd = Math.hypot(dx, dz) || 1;
    let mx = dx / dd, mz = dz / dd;
    if (p.lastHitWall) { ai.strafeT = 0.45; ai.strafeSign = -(ai.strafeSign || 1); }
    if (ai.strafeT > 0) {
      ai.strafeT -= dt;
      mx += (-dz / dd) * ai.strafeSign * 0.95;
      mz += (dx / dd) * ai.strafeSign * 0.95;
      const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
    }
    const fly = p.flyCd <= 0 && !!tgt && dd > 1.6 && dd < 6.5;
    this._applyBotMove(p, dt, mx, mz, fly);
    p.state = 0;
  }

  _botHider(p, dt) {
    const ai = p.ai;
    if (this.phase === 'chase') { this._botHiderChase(p, dt); return; }
    if (this.phase !== 'search') return;
    const ds = this._dangerSource();
    if (ds) {
      const dd = dist2(p.x, p.z, ds.x, ds.z);
      if (dd < ds.radius + 2.7) {
        let mx = p.x - ds.x, mz = p.z - ds.z;
        const l = Math.hypot(mx, mz);
        if (l < 0.08) { const a = this.rng() * TAU; mx = Math.sin(a); mz = Math.cos(a); } else { mx /= l; mz /= l; }
        const j = (this.rng() - 0.5) * 0.55;
        const nx = mx * Math.cos(j) - mz * Math.sin(j), nz = mx * Math.sin(j) + mz * Math.cos(j);
        this._applyBotMove(p, dt, nx, nz, false);
        p.state = 3;
        return;
      }
    }
    // scheduled unmask attempts (roughly 25s & 58s)
    if (ai.attempts < 2) {
      const due = ai.attempts === 0 ? ai.t1 : ai.t2;
      if (this.elapsed >= due) {
        ai.attempts++;
        const seekers = this.players.filter((o) => o.role === 'seeker' && !o.caught);
        let targetId;
        if (seekers.length && this.rng() < 0.42) targetId = seekers[Math.floor(this.rng() * seekers.length) % seekers.length].id;
        else targetId = this.npcs[Math.floor(this.rng() * this.npcs.length) % this.npcs.length].id;
        this.unmask(p.id, targetId);
        if (this.phase === 'chase') { this._botHiderChase(p, dt); return; }
      }
    }
    // crumb mission (search phase)
    if (p.mission < MISSION_CRUMBS) {
      if (ai.mode !== 'crumb' && this.rng() < dt * 0.75) {
        let best = null, bd = 8.0;
        for (const c of this.crumbs) {
          if (!c.active) continue;
          const d = dist2(p.x, p.z, c.x, c.z);
          if (d < bd) { bd = d; best = c; }
        }
        if (best) { ai.mode = 'crumb'; ai.crumbId = best.id; ai.timer = 4.6; }
      }
      if (ai.mode === 'crumb') {
        ai.timer -= dt;
        const c = this.crumbs.find((x) => x.id === ai.crumbId);
        if (!c || !c.active || ai.timer <= 0) {
          ai.mode = 'wander'; ai.timer = 0.3 + this.rng() * 0.8;
          const a = this.rng() * TAU; ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a);
        } else {
          const dx = c.x - p.x, dz = c.z - p.z, dd = Math.hypot(dx, dz);
          if (dd > 0.1) {
            this._applyBotMove(p, dt, (dx / dd) * 0.9, (dz / dd) * 0.9, false);
            p.state = 0;
            return;
          }
        }
      }
    }
    // blend in with normal roach pacing
    ai.timer -= dt;
    if (ai.timer <= 0) {
      const r = this.rng();
      if (r < 0.5) {
        ai.mode = 'wander'; ai.timer = 0.9 + this.rng() * 1.5;
        let a = this.rng() * TAU;
        if (Math.abs(p.x) > this.world.halfW - 1.2 || Math.abs(p.z) > this.world.halfD - 1.2) {
          a = Math.atan2(-p.x + (this.rng() - 0.5) * 2, -p.z + (this.rng() - 0.5) * 2);
        }
        ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a);
      } else if (r < 0.78) {
        ai.mode = 'stop'; ai.timer = 0.4 + this.rng() * 1.1; ai.dirX = 0; ai.dirZ = 0;
      } else {
        ai.mode = 'clean'; ai.timer = 0.6 + this.rng() * 0.8; ai.dirX = 0; ai.dirZ = 0;
      }
    }
    if (ai.mode === 'wander') {
      let mx = ai.dirX, mz = ai.dirZ;
      const hw = this.world.halfW - 0.6, hd = this.world.halfD - 0.6;
      if ((p.x > hw && mx > 0) || (p.x < -hw && mx < 0)) mx = -Math.sign(p.x) * 0.9;
      if ((p.z > hd && mz > 0) || (p.z < -hd && mz < 0)) mz = -Math.sign(p.z) * 0.9;
      if (p.lastHitWall) { const a = this.rng() * TAU; ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a); mx = ai.dirX; mz = ai.dirZ; }
      this._applyBotMove(p, dt, mx * 0.8, mz * 0.8, false);
      p.state = 0;
    } else {
      this._applyBotMove(p, dt, 0, 0, false);
      p.state = ai.mode === 'clean' ? 2 : 0;
    }
  }

  _botHiderChase(p, dt) {
    const ai = p.ai;
    let sk = null, bd = Infinity;
    for (const o of this.players) {
      if (o.role !== 'seeker' || o.caught) continue;
      const d = dist2(p.x, p.z, o.x, o.z);
      if (d < bd) { bd = d; sk = o; }
    }
    const ds = this._dangerSource();
    let mx = 0, mz = 0;
    if (sk) {
      let ax = p.x - sk.x, az = p.z - sk.z;
      const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
      ai.jukeT -= dt;
      if (ai.jukeT <= 0) { ai.jukeT = 0.7 + this.rng() * 0.6; ai.jukeSign = this.rng() < 0.5 ? -1 : 1; }
      mx = ax - az * 0.45 * ai.jukeSign;
      mz = az + ax * 0.45 * ai.jukeSign;
    } else {
      ai.timer -= dt;
      if (ai.timer <= 0 || p.lastHitWall) {
        ai.timer = 0.8 + this.rng();
        const a = this.rng() * TAU; ai.dirX = Math.sin(a); ai.dirZ = Math.cos(a);
      }
      mx = ai.dirX; mz = ai.dirZ;
    }
    if (ds) {
      const dd = dist2(p.x, p.z, ds.x, ds.z);
      if (dd < ds.radius + 2.4) {
        let ax = p.x - ds.x, az = p.z - ds.z;
        const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
        mx += ax * 1.35; mz += az * 1.35;
      }
    }
    const hw = this.world.halfW - 0.55, hd = this.world.halfD - 0.55;
    if ((p.x > hw && mx > 0) || (p.x < -hw && mx < 0)) mx = -Math.sign(p.x) * Math.abs(mx) - Math.sign(p.x) * 0.3;
    if ((p.z > hd && mz > 0) || (p.z < -hd && mz < 0)) mz = -Math.sign(p.z) * Math.abs(mz) - Math.sign(p.z) * 0.3;
    const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
    if (p.powerup && sk && bd < 2.9 && p.powCd <= 0) { this._usePowerNow(p); p.powCd = 0.9; }
    const fly = p.flyCd <= 0 && !!sk && bd < 4.4;
    this._applyBotMove(p, dt, mx, mz, fly);
    p.state = 3;
  }
}

function p_connected(p) { return p ? p.connected !== false : true; }
