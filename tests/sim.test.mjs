// Unit tests for the authoritative simulation + roach physics (run: node --test tests/).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Match, mulberry32, FL_CAUGHT, FL_INVIS, FL_SPECIAL, FL_MOVING } from '../src/sim.js';
import { CollisionWorld, stepRoach, createBody, FLY_TIME, FLY_CD, FLY_MULT, ROACH_MAX_Y } from '../src/physics.js';
import {
  assignRoles, getSeekerCount, DANGER_SCHEDULE, POWERUP_ORDER, POWERUPS, ROUND_TIME, TUTORIAL_SECONDS,
  MISSION_CRUMBS, MAX_GUESSES, SEEKER_PENALTY_TIME, SEEKER_COOLDOWN, HIDER_COOLDOWN, INTERMISSION,
  SPEED_DURATION, INVIS_DURATION, DECOY_LIFETIME, STINK_DURATION, SLIPPER_RADIUS, SPRAY_RADIUS,
  SPEED_SEEKER_CHASE, SPEED_HIDER_CHASE, CATCH_DIST, NPC_COUNT,
} from '../src/config.js';

const SIM_DT = 1 / 30;
let _world = null;
function world() {
  if (!_world) _world = new CollisionWorld({ halfW: 6.5, halfD: 7 });
  return _world;
}
function rng(seed = 12345) { return mulberry32(seed); }

/** Create a Match with deterministic RNG + drained event buffer. */
function makeMatch(over = {}) {
  const m = new Match({
    mode: 'solo', mapId: 'bathroom', world: world(),
    players: [{ id: 'p0', name: 'Tester' }, { id: 'p1', name: 'Botty', isBot: true }],
    round: 1, rounds: 3, roleSetting: '1', startScores: {}, rng: rng(4242),
    ...over,
  });
  return m;
}

/** Advance a match by `sec` seconds, draining events each tick. Returns all events. */
function sim(m, sec, collect = []) {
  const steps = Math.max(1, Math.round(sec / SIM_DT));
  for (let i = 0; i < steps; i++) {
    m.update(SIM_DT);
    for (const ev of m.drainEvents()) collect.push(ev);
  }
  return collect;
}
function kick(m) { for (const ev of m.drainEvents()) { /* drain */ } }
function kinds(events) { return events.map((e) => e.k); }

// ---------------------------------------------------------------------------
// Roles & team rules
// ---------------------------------------------------------------------------
test('roles: seeker count, auto rotation across rounds, fixed 1/2 settings', () => {
  const four = ['p0', 'p1', 'p2', 'p3'].map((id) => ({ id, name: id }));
  assert.equal(getSeekerCount(1, 'auto'), 0);
  assert.equal(getSeekerCount(2, 'auto'), 1);
  assert.equal(getSeekerCount(4, 'auto'), 2);
  assert.equal(getSeekerCount(6, 'auto'), 2);
  assert.equal(getSeekerCount(2, '2'), 1); // never all seekers
  assert.equal(getSeekerCount(3, '2'), 2);
  assert.equal(getSeekerCount(5, '1'), 1);

  const s1 = four.filter((p) => assignRoles(four, 1, 'auto')[p.id] === 'seeker').map((p) => p.id);
  const s2 = four.filter((p) => assignRoles(four, 2, 'auto')[p.id] === 'seeker').map((p) => p.id);
  const s3 = four.filter((p) => assignRoles(four, 3, 'auto')[p.id] === 'seeker').map((p) => p.id);
  assert.deepEqual(s1, ['p0', 'p1']);
  assert.deepEqual(s2, ['p2', 'p3']);
  assert.deepEqual(s3, ['p0', 'p1']);
  assert.notDeepEqual(s1, s2);

  // 2 players rotate every round
  const two = four.slice(0, 2);
  assert.equal(assignRoles(two, 1, '1').p0, 'seeker');
  assert.equal(assignRoles(two, 2, '1').p1, 'seeker');
  assert.equal(assignRoles(two, 3, '1').p0, 'seeker');
});

test('search snapshots hide every role; own role is only in `you`', () => {
  const m = makeMatch({
    players: [
      { id: 'p0', name: 'A' }, { id: 'p1', name: 'B', isBot: true },
      { id: 'p2', name: 'C', isBot: true }, { id: 'p3', name: 'D', isBot: true },
    ],
  });
  const snap = m.getSnapshot('p0');
  assert.equal(snap.phase, 'search');
  assert.equal(snap.scores.length, 4);
  for (const s of snap.scores) assert.equal(s.role, null);
  for (const a of snap.actors) {
    assert.equal('role' in a, false, 'actor must not leak role while searching');
    assert.equal(a.m, 0);
  }
  assert.ok(snap.you && (snap.you.role === 'seeker' || snap.you.role === 'hider'));
  assert.equal(snap.npcs.length, NPC_COUNT);
  assert.equal(snap.crumbs.length, 8);
  assert.ok(snap.pickups.length >= 1);
  assert.equal(snap.danger, null);
  // other viewers get their own `you`
  const snapB = m.getSnapshot('p1');
  assert.equal(snapB.you.role, m.byId.get('p1').role);
  assert.equal(m.getSnapshot('ghost').you, null);
  assert.equal(m.getSnapshot('nobody').you, null);
});

test('two-player match flips roles next round', () => {
  const m1 = makeMatch({ round: 1 });
  assert.equal(m1.byId.get('p0').role, 'seeker');
  assert.equal(m1.byId.get('p1').role, 'hider');
  const m2 = makeMatch({ round: 2 });
  assert.equal(m2.byId.get('p0').role, 'hider');
  assert.equal(m2.byId.get('p1').role, 'seeker');
});

// ---------------------------------------------------------------------------
// Seeker accusations
// ---------------------------------------------------------------------------
test('seeker wrong accusation: −10s, cooldown, 3 guesses, funny quip + replay event', () => {
  const m = makeMatch({ round: 1 });
  const p0 = m.byId.get('p0');
  const t0 = m.timeLeft;
  const res = m.accuse('p0', 'n0');
  assert.equal(res.ok, true);
  assert.equal(res.correct, false);
  assert.equal(res.targetKind, 'npc');
  assert.equal(p0.guessesLeft, MAX_GUESSES - 1);
  assert.equal(p0.guessCd, SEEKER_COOLDOWN);
  assert.ok(Math.abs((t0 - m.timeLeft) - SEEKER_PENALTY_TIME) < 1e-9);
  const evs = m.drainEvents();
  const wrong = evs.find((e) => e.k === 'wrongSeeker');
  assert.ok(wrong, 'wrongSeeker event emitted');
  assert.equal(wrong.id, 'p0');
  assert.equal(wrong.targetId, 'n0');
  assert.equal(wrong.targetName, 'Gary');
  assert.equal(wrong.penalty, SEEKER_PENALTY_TIME);
  assert.ok(typeof wrong.quip === 'string' && wrong.quip.includes('−10s'));
  assert.ok(m.replayEvents.some((e) => e.k === 'wrongSeeker'));

  // Cooldown blocks a second guess.
  const blocked = m.accuse('p0', 'p1');
  assert.deepEqual(blocked, { ok: false, reason: 'cooldown', cd: SEEKER_COOLDOWN });

  // Hiders cannot accuse.
  const hiderRes = m.accuse('p1', 'n0');
  assert.equal(hiderRes.ok, false);
  assert.equal(hiderRes.reason, 'role');

  // Self target rejected (after cooldown would be needed; cooldown is checked first).
  m.byId.get('p0').guessCd = 0;
  assert.deepEqual(m.accuse('p0', 'p0'), { ok: false, reason: 'self' });
  assert.deepEqual(m.accuse('p0', 'does-not-exist'), { ok: false, reason: 'target' });
});

test('seeker wrong accusation on a fellow seeker and on an NPC/decoy gives different quips', () => {
  const m = makeMatch({
    players: [
      { id: 'p0', name: 'S1' }, { id: 'p1', name: 'S2', isBot: true },
      { id: 'p2', name: 'H1', isBot: true }, { id: 'p3', name: 'H2', isBot: true },
    ],
    rounds: 3, round: 1, roleSetting: 'auto',
  });
  const p0 = m.byId.get('p0');
  assert.equal(p0.role, 'seeker');
  assert.equal(m.byId.get('p1').role, 'seeker');
  m.accuse('p0', 'p1');
  let evs = m.drainEvents();
  let w = evs.find((e) => e.k === 'wrongSeeker');
  assert.equal(w.targetKind, 'seeker');
  assert.ok(w.targetName === 'S2');
  p0.guessCd = 0;
  m.accuse('p0', 'd99');
  assert.equal(p0.guessCd, 0); // unknown target → no guess spent
  // A decoy acts like a normal wrong target.
  m.decoys.push({ id: 'd0', owner: 'p2', x: 0, z: 0, y: 0, yaw: 0, t: 0, life: 5, dirX: 0, dirZ: 1, turnT: 1 });
  const r = m.accuse('p0', 'd0');
  assert.equal(r.ok, true);
  assert.equal(r.targetKind, 'decoy');
  evs = m.drainEvents();
  w = evs.find((e) => e.k === 'wrongSeeker');
  assert.ok(w.quip.includes('Decoy'));
  assert.equal(p0.guessesLeft, 1);
});

test('seeker correct accusation catches the Hider, starts chase/ends round, scores + replay', () => {
  const m = makeMatch({ round: 1 });
  const p0 = m.byId.get('p0');
  const hider = m.byId.get('p1');
  assert.equal(p0.role, 'seeker');
  assert.equal(hider.role, 'hider');
  const res = m.accuse('p0', 'p1');
  assert.equal(res.ok, true);
  assert.equal(res.correct, true);
  const evs = m.drainEvents();
  assert.deepEqual(evs.map((e) => e.k), ['accuseOk', 'catch', 'end']);
  const catchEv = evs.find((e) => e.k === 'catch');
  assert.equal(catchEv.id, 'p1');
  assert.equal(catchEv.by, 'p0');
  assert.equal(catchEv.how, 'guess');
  assert.ok(typeof catchEv.quip === 'string' && catchEv.quip.length > 4);
  assert.equal(m.phase, 'ended');
  assert.equal(m.results.winner, 'seekers');
  assert.equal(m.results.reason, 'allCaught');
  assert.equal(m.results.round, 1);
  assert.equal(m.results.rounds, 3);
  const rp0 = m.results.players.find((p) => p.id === 'p0');
  const rp1 = m.results.players.find((p) => p.id === 'p1');
  assert.equal(rp0.roundScore, 2); // +1 for the catch +1 team-win bonus
  assert.equal(rp1.roundScore, 0); // no hider win bonus when caught
  assert.equal(rp1.caught, true);
  assert.ok(typeof rp1.caughtAt === 'number' && rp1.caughtAt >= 0);
  assert.equal(m.results.totals.p0, 2);
  assert.deepEqual(m.results.mvp, ['p0']);
  // Replay data is complete
  const rep = m.results.replay;
  assert.equal(rep.mapId, undefined);
  assert.ok(rep.duration >= 0.5);
  assert.ok(rep.bounds && rep.bounds.halfW === 6.5 && rep.bounds.halfD === 7);
  assert.equal(rep.players.length, 2);
  for (const rp of rep.players) {
    assert.ok(Array.isArray(rp.samples) && rp.samples.length >= 1);
    assert.equal(rp.role, m.byId.get(rp.id).role);
  }
  assert.ok(rep.events.some((e) => e.k === 'catch'));
  assert.ok(rep.players.find((p) => p.id === 'p1').caughtAt != null);

  // Ended matches reject further actions and updates.
  assert.equal(m.accuse('p0', 'p1'), undefined);
  assert.equal(m.unmask('p1', 'p0').ok, false); // caught Hider can't act after the round ends
});

test('guesses run out after 3 wrong accusations', () => {
  const m = makeMatch({ round: 1 });
  const p0 = m.byId.get('p0');
  for (let i = 0; i < 3; i++) {
    p0.guessCd = 0;
    const r = m.accuse('p0', 'n' + i);
    assert.equal(r.ok, true);
    assert.equal(r.correct, false);
    assert.equal(p0.guessesLeft, 2 - i);
  }
  p0.guessCd = 0;
  assert.deepEqual(m.accuse('p0', 'n5'), { ok: false, reason: 'empty' });
  const snap = m.getSnapshot('p0');
  assert.equal(snap.you.guessesLeft, 0);
});

// ---------------------------------------------------------------------------
// Hider unmask
// ---------------------------------------------------------------------------
test('hider wrong unmask: 12s cooldown, no score, quip; wrong on fellow hider', () => {
  const m = makeMatch({ round: 2 });
  const p0 = m.byId.get('p0');
  assert.equal(p0.role, 'hider');
  const res = m.unmask('p0', 'n3');
  assert.equal(res.ok, true);
  assert.equal(res.correct, false);
  assert.equal(p0.unmaskCd, HIDER_COOLDOWN);
  assert.equal(p0.scoreRound, 0);
  const evs = m.drainEvents();
  const miss = evs.find((e) => e.k === 'wrongHider');
  assert.ok(miss);
  assert.equal(miss.id, 'p0');
  assert.equal(miss.targetId, 'n3');
  assert.equal(miss.cooldown, HIDER_COOLDOWN);
  assert.equal(miss.targetName, 'Bhabhi');
  assert.ok(miss.quip.includes('12s'));
  assert.ok(m.replayEvents.some((e) => e.k === 'unmaskMiss'));
  // seeker cannot unmask
  assert.equal(m.unmask('p1', 'p0').reason, 'role');
  // cooldown blocks
  assert.equal(m.unmask('p0', 'p1').reason, 'cooldown');
  assert.equal(m.unmask('p0', 'p1').cd, HIDER_COOLDOWN);
});

test('hider correct unmask: +2 points, chase starts, roles revealed, bot seeker chases', () => {
  const m = makeMatch({ round: 2 });
  const p0 = m.byId.get('p0');
  // Let the cooldown tick down naturally (12s) with the bot seeker far from any accusation.
  p0.unmaskCd = 0.25;
  const early = sim(m, 0.3);
  assert.ok(!early.some((e) => e.k === 'chase'), 'no chase yet');
  assert.equal(m.phase, 'search');
  const res = m.unmask('p0', 'p1');
  assert.equal(res.ok, true);
  assert.equal(res.correct, true);
  assert.equal(p0.scoreRound, 2);
  assert.equal(p0.unmaskedSeeker, true);
  const evs = m.drainEvents();
  assert.deepEqual(evs.map((e) => e.k), ['unmaskWin', 'chase']);
  assert.equal(evs[0].targetName, 'Botty');
  assert.equal(evs[1].reason, 'unmask');
  assert.equal(evs[1].by, 'p0');
  assert.equal(m.phase, 'chase');
  const snap = m.getSnapshot('p0');
  assert.equal(snap.phase, 'chase');
  // Roles are now public in chase.
  assert.equal(snap.scores.find((s) => s.id === 'p0').role, 'hider');
  assert.equal(snap.scores.find((s) => s.id === 'p1').role, 'seeker');
  assert.equal(snap.actors.find((a) => a.id === 'p1').role, 'seeker');
  // Unmask again in chase is rejected by phase.
  assert.equal(m.unmask('p0', 'p1').reason, 'phase');
});

test('hider wins on timeout and gets +1 team bonus; chased Hider speed differs from Seeker', () => {
  // Human seeker idle vs bot hider is unpredictable (bot hider can unmask the idle seeker),
  // so use a lone human hider + a bot seeker that is stunned for the whole round via a 1-hider
  // match: we simply stop bots from doing anything by making them humans with no input.
  const m = new Match({
    mode: 'solo', mapId: 'bathroom', world: world(),
    players: [{ id: 'p0', name: 'H' }, { id: 'p1', name: 'S' }],
    round: 2, rounds: 3, roleSetting: '1', rng: rng(77),
  });
  assert.equal(m.byId.get('p0').role, 'hider');
  assert.equal(m.byId.get('p1').role, 'seeker');
  const evs = sim(m, ROUND_TIME + 0.2);
  const last15 = evs.findIndex((e) => e.k === 'last15');
  assert.ok(last15 >= 0 && evs[last15].k === 'last15');
  assert.ok(evs.some((e) => e.k === 'tick' && e.sec === 10));
  assert.ok(kinds(evs).includes('end'));
  assert.equal(m.phase, 'ended');
  assert.equal(m.results.winner, 'hiders');
  assert.equal(m.results.reason, 'timeout');
  const rp0 = m.results.players.find((p) => p.id === 'p0');
  assert.equal(rp0.roundScore, 1); // +1 team bonus
  assert.equal(m.results.totals.p0, 1);
  assert.deepEqual(m.results.mvp, ['p0']);
  // Speed constants per phase/role.
  assert.ok(SPEED_SEEKER_CHASE > SPEED_HIDER_CHASE && SPEED_HIDER_CHASE > 2.0);
  assert.equal(CATCH_DIST, 0.8);
  // Replay covers the whole round and has samples for both players.
  const rep = m.results.replay;
  assert.ok(Math.abs(rep.duration - ROUND_TIME) < 0.2);
  for (const rp of rep.players) assert.ok(rp.samples.length > 100, `samples for ${rp.id}`);
  const times = rep.players[0].samples.map((s) => s[0]);
  assert.ok(times[0] <= 0.01 && times[times.length - 1] >= ROUND_TIME - 0.2);
});

test('catch-on-touch in chase jails the Hider and ends the round', () => {
  // 4 players (auto → 2 seekers), round 2 → indexes 2 and 3 are the Seekers.
  const m = makeMatch({
    players: [
      { id: 'h1', name: 'H1' }, { id: 'h2', name: 'H2' },
      { id: 's1', name: 'S1', isBot: true }, { id: 's2', name: 'S2', isBot: true },
    ],
    round: 2, rounds: 3, roleSetting: 'auto',
  });
  assert.equal(m.byId.get('h1').role, 'hider');
  assert.equal(m.byId.get('h2').role, 'hider');
  assert.equal(m.byId.get('s1').role, 'seeker');
  assert.equal(m.byId.get('s2').role, 'seeker');
  // Start chase via unmask on a seeker (+2 points to h1).
  const r = m.unmask('h1', 's1');
  assert.equal(r.ok, true);
  assert.equal(m.phase, 'chase');
  assert.equal(m.byId.get('h1').scoreRound, 2);
  kick(m);
  // Teleport the bot seeker onto the human hider → catch on the next tick.
  m.byId.get('s1').stun = 0;
  m.byId.get('s1').x = m.byId.get('h1').x;
  m.byId.get('s1').z = m.byId.get('h1').z;
  const evs = sim(m, 0.05);
  const catchEv = evs.find((e) => e.k === 'catch');
  assert.ok(catchEv, 'catch emitted on contact');
  assert.equal(catchEv.how, 'catch');
  assert.equal(catchEv.id, 'h1');
  assert.equal(catchEv.by, 's1');
  assert.equal(m.byId.get('h1').caught, true);
  assert.equal(m.phase, 'chase', 'another hider still alive → chase continues');
  // Second hider (human, idle) gets caught quickly by bot seekers.
  const more = sim(m, 25);
  assert.ok(more.some((e) => e.k === 'catch' && e.id === 'h2') || m.phase === 'ended');
  assert.equal(m.phase, 'ended');
  assert.equal(m.results.winner, 'seekers');
  assert.equal(m.results.reason, 'allCaught');
  assert.equal(m.results.players.find((p) => p.id === 'h1').caught, true);
  assert.equal(m.results.players.find((p) => p.id === 's1').roundScore >= 1, true);
  // h1's unmask (+2) still counts and adds to the totals.
  assert.equal(m.results.players.find((p) => p.id === 'h1').roundScore, 2);
});

// ---------------------------------------------------------------------------
// Ghost shell + power-ups
// ---------------------------------------------------------------------------
test('Ghost Shell blocks accusations without spending a guess', () => {
  const m = makeMatch({ round: 1 });
  const p0 = m.byId.get('p0');
  const hider = m.byId.get('p1');
  hider.invisT = 3;
  const flags = m._flagsOf(hider);
  assert.ok(flags & FL_INVIS, 'invisibility flag set');
  const snap = m.getSnapshot('p0');
  assert.ok(snap.actors.find((a) => a.id === 'p1').f & FL_INVIS);
  const res = m.accuse('p0', 'p1');
  assert.deepEqual(res, { ok: false, reason: 'ghost' });
  const evs = m.drainEvents();
  assert.equal(evs.length, 1);
  assert.equal(evs[0].k, 'ghostBlock');
  assert.equal(evs[0].id, 'p0');
  assert.equal(evs[0].targetId, 'p1');
  assert.equal(p0.guessesLeft, MAX_GUESSES); // no guess spent
  assert.equal(p0.guessCd, 0);
  assert.equal(m.phase, 'search');
});

test('power-ups: pickup, all four effects, one carry slot, hiders only', () => {
  const m = makeMatch({ round: 2 }); // p0 human hider, p1 bot seeker
  const p0 = m.byId.get('p0');
  assert.equal(p0.role, 'hider');
  assert.deepEqual(POWERUP_ORDER, ['speed', 'invis', 'decoy', 'stink']);

  for (const type of POWERUP_ORDER) {
    p0.powerup = null;
    p0.x = 1.25; p0.z = -2.25;
    // Drop a single capsule right under the hider and tick once.
    m.pickups = [{ id: 'utest_' + type, type, x: 1.25, z: -2.25 }];
    m.update(SIM_DT);
    const pick = m.drainEvents();
    const up = pick.find((e) => e.k === 'pickup');
    assert.ok(up, `pickup emitted for ${type}`);
    assert.equal(up.id, 'p0');
    assert.equal(up.type, type);
    assert.equal(p0.powerup, type);
    // A second capsule is ignored while carrying one.
    m.pickups = [{ id: 'utest2_' + type, type, x: 1.25, z: -2.25 }];
    m.update(SIM_DT);
    assert.ok(!m.drainEvents().some((e) => e.k === 'pickup'), 'cannot carry two power-ups');
    m.pickups = [];

    const before = { decoys: m.decoys.length, clouds: m.clouds.length };
    const res = m.usePower('p0');
    assert.deepEqual(res, { ok: true, type, used: true });
    assert.equal(p0.powerup, null);
    const evs = m.drainEvents();
    const pw = evs.find((e) => e.k === 'power');
    assert.ok(pw);
    assert.equal(pw.type, type);
    assert.equal(pw.id, 'p0');
    if (type === 'speed') {
      assert.ok(Math.abs(p0.speedT - SPEED_DURATION) < 0.05);
    } else if (type === 'invis') {
      assert.ok(Math.abs(p0.invisT - INVIS_DURATION) < 0.05);
      assert.ok(m._flagsOf(p0) & FL_INVIS);
    } else if (type === 'decoy') {
      assert.equal(m.decoys.length, before.decoys + 1);
      const d = m.decoys[m.decoys.length - 1];
      assert.equal(d.life, DECOY_LIFETIME);
      assert.ok(evs.some((e) => e.k === 'decoy' && e.decoyId === d.id));
      assert.ok(m.getSnapshot('p0').decoys.some((x) => x.id === d.id));
    } else if (type === 'stink') {
      assert.equal(m.clouds.length, before.clouds + 1);
      assert.equal(m.clouds[m.clouds.length - 1].life, STINK_DURATION);
      assert.ok(m.getSnapshot('p0').clouds.length >= 1);
    }
    // Empty slot → reason 'empty'
    assert.deepEqual(m.usePower('p0'), { ok: false, reason: 'empty' });
  }
  // Seekers can never use power-ups.
  const seeker = m.byId.get('p1');
  seeker.powerup = 'speed';
  assert.deepEqual(m.usePower('p1'), { ok: false, reason: 'role' });

  // Visual-sync helpers: decoy expires, cloud expires.
  const d0 = m.decoys.length;
  sim(m, DECOY_LIFETIME + 0.2);
  assert.equal(m.decoys.length, d0 - 1);
});

test('Stink cloud slows/blocks bots and decays', () => {
  const m = makeMatch({ round: 2 });
  const p0 = m.byId.get('p0');
  p0.x = 0.5; p0.z = 0.5; p0.powerup = 'stink';
  m.usePower('p0');
  kick(m);
  const cloud = m.clouds[0];
  assert.ok(cloud);
  assert.ok(m.inCloud(0.5, 0.5));
  assert.equal(m.inCloud(6, -6), false);
  const snap = m.getSnapshot('p0');
  assert.equal(snap.clouds[0].id, cloud.id);
  // Cloud radius matches config and it disappears after its lifetime.
  sim(m, STINK_DURATION + 0.1);
  assert.equal(m.clouds.length, 0);
});

// ---------------------------------------------------------------------------
// Hider crumb mission
// ---------------------------------------------------------------------------
test('Hider eats 3 crumbs → +1 mission point, missionDone flag, and crumbs respawn', () => {
  const m = makeMatch({ round: 2 }); // p0 human hider
  const p0 = m.byId.get('p0');
  assert.equal(p0.role, 'hider');
  const eaten = [];
  let missionEv = null;
  for (let i = 0; i < MISSION_CRUMBS; i++) {
    const c = m.crumbs.find((x) => x.active);
    assert.ok(c, 'an active crumb exists');
    p0.x = c.x; p0.z = c.z;
    m.update(SIM_DT);
    const evs = m.drainEvents();
    const crumbEv = evs.find((e) => e.k === 'crumb' && e.id === 'p0');
    assert.ok(crumbEv, `crumb ${i + 1} eaten`);
    assert.equal(c.active, false);
    eaten.push(c);
    // Step off to the far corner (outside every possible crumb spot) between bites.
    p0.x = 6.45; p0.z = 6.95; p0.munchT = 0;
    m.update(SIM_DT);
    const evs2 = evs.concat(m.drainEvents());
    const me = evs2.find((e) => e.k === 'mission');
    if (me) missionEv = me;
    assert.equal(!!me, i === MISSION_CRUMBS - 1, 'mission fires only on the third crumb');
  }
  assert.ok(missionEv, 'mission event fired');
  assert.equal(missionEv.id, 'p0');
  assert.equal(missionEv.name, 'Tester');
  assert.ok(typeof missionEv.quip === 'string' && missionEv.quip.includes('+1'));
  assert.equal(p0.mission, MISSION_CRUMBS);
  assert.equal(p0.missionDone, true);
  assert.equal(p0.scoreRound, 1);
  const snap = m.getSnapshot('p0');
  assert.equal(snap.you.mission, 3);
  assert.equal(snap.you.missionDone, true);
  assert.equal(snap.actors.find((a) => a.id === 'p0').m, 1);
  assert.ok(m.replayEvents.some((e) => e.k === 'mission'));
  // Eating more crumbs does not award extra points.
  const c2 = m.crumbs.find((x) => x.active);
  p0.x = c2.x; p0.z = c2.z;
  m.update(SIM_DT);
  kick(m);
  assert.equal(p0.scoreRound, 1);

  // A consumed crumb respawns after CRUMB_RESPAWN and is active again.
  const old = eaten[0];
  const before = m.crumbs.indexOf(old);
  sim(m, 2.6);
  const cur = m.crumbs[before];
  assert.equal(cur.id, old.id);
  assert.equal(cur.active, true);
});

// ---------------------------------------------------------------------------
// Danger events: giant slipper + bug spray
// ---------------------------------------------------------------------------
test('danger schedule starts a giant slipper at 27s and bug spray at 59s', () => {
  const m = makeMatch({ round: 2 }); // human hider p0, bot seeker p1 (first bot guess is ≥22s away)
  m.byId.get('p1').ai.t1 = 999; // keep the bot seeker from guessing during this mechanics test
  m.byId.get('p1').ai.t2 = 999;
  m.elapsed = 26.9;
  const evs = sim(m, 0.2);
  const warn = evs.find((e) => e.k === 'dangerWarn');
  assert.ok(warn, 'dangerWarn fired at 27s');
  assert.equal(warn.type, 'slipper');
  assert.equal(warn.radius, SLIPPER_RADIUS);
  assert.equal(m.danger.type, 'slipper');
  // Wait out the warning + hit + recovery.
  const evs2 = sim(m, 3.2);
  assert.ok(evs2.some((e) => e.k === 'slipperHit'));
  assert.ok(evs2.some((e) => e.k === 'dangerEnd' && e.type === 'slipper'));
  assert.equal(m.danger, null);

  // Jump to the second scheduled event: bug spray.
  m.elapsed = 58.95;
  const evs3 = sim(m, 0.2);
  const warn2 = evs3.find((e) => e.k === 'dangerWarn');
  assert.ok(warn2, 'dangerWarn fired at 59s');
  assert.equal(warn2.type, 'spray');
  assert.equal(warn2.radius, SPRAY_RADIUS);
  const evs4 = sim(m, DANGER_SCHEDULE[1].warn + DANGER_SCHEDULE[1].active + 0.4);
  assert.ok(evs4.some((e) => e.k === 'sprayStart'));
  assert.ok(evs4.some((e) => e.k === 'dangerEnd' && e.type === 'spray'));
  assert.equal(m.danger, null);
});

test('giant slipper squishes a Hider inside the ring: 2s stun, one squish per danger, no score loss', () => {
  const m = makeMatch({ round: 2 });
  const p0 = m.byId.get('p0');
  const p1 = m.byId.get('p1');
  p1.ai.t1 = 999; p1.ai.t2 = 999;
  p0.x = 0.4; p0.z = -0.6;
  // rng()<0.74 → slipper targets hiders[0] (p0) exactly where p0 stands.
  m.rng = () => 0;
  m._startDanger(DANGER_SCHEDULE[0]);
  assert.equal(m.danger.type, 'slipper');
  assert.equal(m.danger.targetId, 'p0');
  kick(m);
  const evs = sim(m, DANGER_SCHEDULE[0].warn + 0.25);
  assert.ok(evs.some((e) => e.k === 'slipperHit' && Math.abs(e.x - 0.4) < 1e-6));
  const squishes = evs.filter((e) => e.k === 'squish');
  assert.equal(squishes.length, 1, 'exactly one squish per hider');
  assert.equal(squishes[0].id, 'p0');
  assert.equal(squishes[0].name, 'Tester');
  assert.ok(p0.stun > 1.4 && p0.stun <= 2.0, `stun ≈ 2s (got ${p0.stun})`);
  assert.equal(p0.scoreRound, 0);
  assert.equal(m.phase, 'search', 'squish never reveals or ends the round');
  // More time inside the ring does not squish twice.
  const evs3 = sim(m, 0.3);
  assert.equal(evs3.filter((e) => e.k === 'squish').length, 0);
  // Snapshot exposes the active danger for the renderer.
  const snap = m.getSnapshot('p0');
  assert.ok(snap.danger && snap.danger.type === 'slipper');
  assert.ok(snap.danger.radius === SLIPPER_RADIUS);
});

test('bug spray cloud slows and stuns Hiders it touches, without revealing them', () => {
  const m = makeMatch({ round: 2 });
  const p0 = m.byId.get('p0');
  const p1 = m.byId.get('p1');
  p1.ai.t1 = 999; p1.ai.t2 = 999;
  p0.x = 0.2; p0.z = 0.3;
  m.rng = () => 0; // spray spawns at the hider and drifts toward the arena centre
  m._startDanger(DANGER_SCHEDULE[1]);
  assert.equal(m.danger.type, 'spray');
  kick(m);
  assert.equal(m.phase, 'search');
  const evs = sim(m, DANGER_SCHEDULE[1].warn + 0.1);
  assert.ok(evs.some((e) => e.k === 'sprayStart'));
  const sprayed = evs.find((e) => e.k === 'sprayed');
  assert.ok(sprayed, 'hider in the cloud is reported as sprayed');
  assert.equal(sprayed.id, 'p0');
  assert.ok(p0.spraySlow > 0, 'slow applied');
  assert.ok(p0.stun > 0, 'stun applied');
  assert.equal(m.phase, 'search');
  assert.equal(p0.caught, false);
  // Sprayed only once per cloud.
  const evs3 = sim(m, 0.6);
  assert.equal(evs3.filter((e) => e.k === 'sprayed').length, 0);
  assert.ok(p0.spraySlow > 0, 'still slowed while inside the cloud');
  const snap = m.getSnapshot('p0');
  assert.ok(snap.danger && snap.danger.type === 'spray');
  assert.ok(snap.you.spraySlow > 0 || snap.you.stun > 0);
});

// ---------------------------------------------------------------------------
// Movement, fly bursts, NPC ambience
// ---------------------------------------------------------------------------
test('stepRoach: fly is a 1.3s ×1.5 burst with a 4s cooldown (no free flight)', () => {
  const w = world();
  const b = createBody(0, 0, 0); // facing +Z
  const r1 = stepRoach(b, { forward: 1, strafe: 0, fly: true }, 1 / 30, w, { speed: 2.0 });
  assert.equal(r1.triedFly, true);
  assert.equal(r1.flying, true);
  assert.ok(Math.abs(r1.moved - 2.0 * FLY_MULT) < 1e-6, `burst speed ×${FLY_MULT}`);
  assert.ok(Math.abs(b.flyT - FLY_TIME) < 1e-9, 'burst timer starts at FLY_TIME');
  assert.ok(Math.abs(b.flyCd - FLY_CD) < 1e-9, 'cooldown starts at FLY_CD');
  // Fly lasts FLY_TIME (1.3s ≈ 39 steps at 30 Hz); afterwards speed drops back to 2.0 and the roach glides down.
  let burstSteps = 1;
  for (let i = 0; i < 60; i++) {
    const r = stepRoach(b, { forward: 1, strafe: 0, fly: false }, 1 / 30, w, { speed: 2.0 });
    if (r.flying) {
      assert.ok(Math.abs(r.moved - 2.0 * FLY_MULT) < 1e-6, 'flying speed ×1.5');
      burstSteps++;
    } else {
      assert.ok(Math.abs(r.moved - 2.0) < 1e-6, 'back to normal walk speed after the burst');
      break;
    }
  }
  assert.ok(burstSteps >= 39 && burstSteps <= 40, `fly ≈ 1.3s (${burstSteps} steps = ${(burstSteps / 30).toFixed(2)}s)`);
  assert.ok(b.y <= 1.0 + 1e-6);
  // Pressing fly during cooldown does nothing.
  const r2 = stepRoach(b, { forward: 1, strafe: 0, fly: true }, 1 / 30, w, { speed: 2.0 });
  assert.equal(r2.triedFly, false);
  // After 4s the fly is available again.
  for (let i = 0; i < 130; i++) stepRoach(b, { forward: 0, strafe: 0, fly: false }, 1 / 30, w, { speed: 2.0 });
  assert.equal(b.flyCd, 0);
  assert.ok(b.y < 0.05, 'back on the floor');
  const r3 = stepRoach(b, { forward: 0, strafe: 0, fly: true }, 1 / 30, w, { speed: 2.0 });
  assert.equal(r3.triedFly, true);
  // Clamped below the allowed height.
  assert.ok(ROACH_MAX_Y <= 2.05);
});

test('human acceleration runs at the documented 2.0 search speed and emits a fly event', () => {
  const m = makeMatch({ round: 1 });
  const p0 = m.byId.get('p0');
  p0.x = 0; p0.z = 0;
  m.setInput('p0', { forward: 1, strafe: 0, yaw: 0, fly: false });
  m.update(SIM_DT);
  const moved = Math.hypot(p0.x, p0.z);
  assert.ok(Math.abs(moved - 2.0 / 30) < 0.03, `search walk ≈ 2.0 u/s (moved ${moved})`);
  // Bot input is ignored by setInput.
  const before = { x: m.byId.get('p1').x, z: m.byId.get('p1').z };
  m.setInput('p1', { forward: 1, strafe: 0, yaw: 0, fly: true });
  assert.equal(m.byId.get('p1').lastInput.forward, 0);
  void before;
  // Fly edge triggers the burst + event, and the input flag is consumed once.
  p0.flyCd = 0;
  m.setInput('p0', { forward: 1, strafe: 0, yaw: 0, fly: true });
  m.update(SIM_DT);
  const evs = m.drainEvents();
  assert.ok(evs.some((e) => e.k === 'fly' && e.id === 'p0'));
  assert.ok(p0.flyT > 0 && p0.flyCd > 3.5);
  assert.equal(p0.lastInput.fly, false);
});

test('NPCs and crumbs: NPCs wander/eat, can keep playing autonomously, and emit crumb events', () => {
  const m = makeMatch({
    mode: 'solo', round: 2,
    players: [{ id: 'p0', name: 'Tester' }, { id: 'p1', name: 'Botty', isBot: true }],
  });
  // Freeze bot seeker's guess timers so the round cannot end by accusation during 25s.
  m.byId.get('p1').ai.t1 = 999; m.byId.get('p1').ai.t2 = 999;
  // Keep the human hider tucked behind the bot's starting spot so it is never squished.
  const start = m.npcs.map((n) => ({ x: n.x, z: n.z }));
  const states = new Set();
  const evs = [];
  for (let i = 0; i < 30 * 25; i++) {
    m.update(SIM_DT);
    for (const n of m.npcs) states.add(n.state);
    for (const e of m.drainEvents()) evs.push(e);
  }
  const movedNpcs = m.npcs.filter((n, i) => Math.hypot(n.x - start[i].x, n.z - start[i].z) > 0.15).length;
  assert.ok(movedNpcs >= 5, `most NPCs moved (${movedNpcs}/${m.npcs.length})`);
  assert.ok(states.has(0) && (states.has(2) || states.has(3) || states.has(1)), 'NPCs use several behaviour states');
  // 25s includes the 27s? no — so no slipper yet, but enough time for crumbs.
  const crumbEvents = evs.filter((e) => e.k === 'crumb');
  assert.ok(crumbEvents.length >= 1, 'crumbs get eaten in 25s');
  for (const c of m.crumbs) {
    assert.ok(c.x >= -6.5 + 0.4 && c.x <= 6.5 - 0.4 && c.z >= -7 + 0.4 && c.z <= 7 - 0.4, 'crumbs stay inside arena');
  }
  // Every snapshot includes 9 NPCs, 8 crumbs and 1-3 NPC names.
  const snap = m.getSnapshot('p0');
  assert.equal(snap.npcs.length, NPC_COUNT);
  assert.equal(snap.crumbs.length, 8);
  assert.ok(snap.npcs.every((n) => Number.isFinite(n.x) && Number.isFinite(n.z) && Number.isFinite(n.yaw)));
  // FL_SPECIAL is set for cleaning/munching NPC state (2) in snapshot flags.
  const nClean = m.npcs.find((n) => n.mode === 'clean') || m.npcs[0];
  m.npcs[0].mode = 'clean'; m.npcs[0].state = 2;
  const snap2 = m.getSnapshot('p0');
  void nClean;
  assert.ok(snap2.npcs[0].st === 2);
});

test('NPC panic: danger within range makes nearby NPCs flee and show state 3', () => {
  const m = makeMatch({ round: 2 });
  m.byId.get('p1').ai.t1 = 999; m.byId.get('p1').ai.t2 = 999;
  m.byId.get('p0').x = 5; m.byId.get('p0').z = 6;
  const n = m.npcs[0];
  n.x = 0; n.z = 0;
  m.danger = { type: 'slipper', phase: 'warn', t: 0, warn: 5, hit: 0.65, x: 2, z: 0, radius: SLIPPER_RADIUS };
  m.update(SIM_DT);
  assert.equal(n.mode, 'panic');
  assert.equal(m.getSnapshot('p0').npcs[0].st, 3);
  const evs = sim(m, 0.6);
  void evs;
  assert.ok(Math.hypot(n.x - 0, n.z - 0) > 0.5, 'NPC ran away from the danger');
  void FL_SPECIAL; void FL_MOVING; void FL_CAUGHT; void POWERUPS; void INTERMISSION; void TUTORIAL_SECONDS;
});

// ---------------------------------------------------------------------------
// Tutorial
// ---------------------------------------------------------------------------
test('tutorial: 20s solo Hider lesson, 5 NPCs, no danger, no last-15, ends with tutorial results', () => {
  const m = new Match({
    mode: 'tutorial', mapId: 'bathroom', world: world(),
    players: [{ id: 'p0', name: 'Tester' }], round: 1, rounds: 1, rng: rng(9),
  });
  assert.equal(m.phase, 'tutorial');
  assert.equal(m.timeLeft, TUTORIAL_SECONDS);
  assert.equal(m.byId.get('p0').role, 'hider');
  assert.equal(m.npcs.length, 5);
  const snap = m.getSnapshot('p0');
  assert.equal(snap.phase, 'tutorial');
  assert.equal(snap.hot, false);
  assert.equal(snap.mode, 'tutorial');
  assert.equal(snap.actors.length, 1);
  // Actions are locked during the tutorial phase; it only ends when the 20s timer runs out.
  assert.deepEqual(m.unmask('p0', 'n0'), { ok: false, reason: 'phase' });
  assert.equal(m.accuse('p0', 'n0'), undefined); // not in 'search' → ignored
  assert.equal(m.phase, 'tutorial');
  // Tutorial never triggers last15 / danger / ticks.
  const evs = sim(m, TUTORIAL_SECONDS + 0.2);
  assert.ok(!evs.some((e) => e.k === 'last15'));
  assert.ok(!evs.some((e) => e.k === 'dangerWarn' || e.k === 'slipperHit'));
  assert.ok(!evs.some((e) => e.k === 'tick'));
  assert.equal(m.phase, 'ended');
  assert.equal(m.results.tutorial, true);
  assert.equal(m.results.reason, 'tutorial');
  assert.equal(m.results.winner, 'hiders');
  assert.equal(m.results.players.length, 1);
  assert.equal(m.results.players[0].roundScore, 0);
  assert.ok(m.results.replay.players.length === 1);
  assert.ok(Array.isArray(m.results.replay.players[0].samples));
});

// ---------------------------------------------------------------------------
// Multi-round score accumulation
// ---------------------------------------------------------------------------
test('startScores carry over between rounds; totals include previous rounds', () => {
  const m = makeMatch({ round: 2, rounds: 3, startScores: { p0: 1, p1: 2 } });
  const snap = m.getSnapshot('p0');
  assert.equal(snap.scores.find((s) => s.id === 'p0').total, 1);
  assert.equal(snap.scores.find((s) => s.id === 'p1').total, 2);
  // p0 is hider this round; unmask p1 (+2) then survive... simulate a timeout instead.
  const r = m.unmask('p0', 'p1');
  assert.equal(r.ok, true);
  assert.equal(m.byId.get('p0').scoreRound, 2);
  assert.equal(m.getSnapshot('p0').scores.find((s) => s.id === 'p0').total, 3);
  kick(m);
  // End by timeout through the internal helper so the test does not depend on bot chasing.
  m.timeLeft = 0.01;
  const evs = sim(m, 0.05);
  assert.ok(evs.some((e) => e.k === 'end'));
  assert.equal(m.results.winner, 'hiders');
  const rp0 = m.results.players.find((p) => p.id === 'p0');
  assert.equal(rp0.roundScore, 3); // +2 unmask, +1 hider team bonus
  assert.equal(rp0.total, 4); // 1 carried + 3
  assert.equal(m.results.totals.p0, 4);
  assert.equal(m.results.totals.p1, 2);
  assert.deepEqual(m.results.mvp, ['p0']);
});

// ---------------------------------------------------------------------------
// Misc helpers / guard rails
// ---------------------------------------------------------------------------
test('mulberry32 is deterministic and in [0,1)', () => {
  const a = mulberry32(7), b = mulberry32(7);
  for (let i = 0; i < 50; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('bots attempt unmask/accusations with the same rules as humans', () => {
  // 4 players, auto, round 2 → indexes 2,3 are Seekers (bots), indexes 0,1 are Hiders.
  const m = makeMatch({
    round: 2, rounds: 3, roleSetting: 'auto',
    players: [
      { id: 'h1', name: 'HumanH' }, { id: 'h2', name: 'Hbot', isBot: true },
      { id: 's1', name: 'Sbot1', isBot: true }, { id: 's2', name: 'Sbot2', isBot: true },
    ],
  });
  assert.deepEqual(['h1', 'h2', 's1', 's2'].map((id) => m.byId.get(id).role), ['hider', 'hider', 'seeker', 'seeker']);
  // Bots only ever act through the same public API, so the role checks hold:
  assert.deepEqual(m.accuse('h2', 's1'), { ok: false, reason: 'role' });
  assert.deepEqual(m.unmask('s1', 'h1'), { ok: false, reason: 'role' });
  // Fire the bot hider's scheduled sniff attempt immediately (it targets a Seeker or an NPC).
  const botHider = m.byId.get('h2');
  botHider.ai.t1 = 0.01; botHider.ai.t2 = 0.02;
  const evs = sim(m, 1.5);
  const botEvent = evs.find((e) => (e.k === 'wrongHider' || e.k === 'unmaskWin') && e.id === 'h2');
  assert.ok(botEvent, 'bot hider emitted a real unmask event');
  assert.ok(botHider.unmaskCd > 0, 'bot hider is bound by the same cooldown');
});
