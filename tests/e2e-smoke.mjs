// End-to-end browser smoke test for Roach Spy: PANIC! (Playwright + Chromium).
// Usage: node tests/e2e-smoke.mjs        (expects a server at BASE_URL, default http://localhost:4173/)
// Screenshots are written to tests/screenshots/.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.BASE_URL || 'http://localhost:4173/';
const exe = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe');
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function near(a, b, eps, msg) { if (!(Math.abs(a - b) <= eps)) throw new Error(`${msg || 'near'}: ${a} vs ${b} (eps ${eps})`); }

let passed = 0; const failures = []; const bags = [];
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); passed++; console.log(`PASS  ${name}  (${Date.now() - t0}ms)`); }
  catch (err) {
    const msg = err && err.message ? err.message : String(err);
    failures.push({ name, msg, stack: err && err.stack });
    console.log(`FAIL  ${name} :: ${msg}`);
  }
}
function track(page, label) {
  const bag = { label, consoleErrors: [], pageErrors: [], failedRequests: [] };
  page.on('pageerror', (err) => bag.pageErrors.push(String((err && err.stack) || err)));
  page.on('console', (msg) => { if (msg.type() === 'error') bag.consoleErrors.push(msg.text()); });
  page.on('requestfailed', (req) => {
    const u = req.url();
    if (u.startsWith('data:') || u.startsWith('blob:')) return;
    bag.failedRequests.push(`${req.method()} ${u} :: ${(req.failure() && req.failure().errorText) || ''}`);
  });
  bags.push(bag);
  return bag;
}
async function waitFn(page, fn, arg, timeout = 15000, label = 'condition') {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); }
  catch (e) { throw new Error(`waitFn timeout (${label}): ${String(e.message || e).split('\n')[0]}`); }
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitReady = (page) => waitFn(page, () => {
  const r = window.__roach;
  return !!(r && r.app && r.app.ready === true && document.getElementById('screen-menu').classList.contains('is-active'));
}, null, 60000, 'boot→menu');

const readLocal = (page) => page.evaluate(() => {
  const r = window.__roach; const s = r.app.session; if (!s) return null;
  const m = s.match; const p = m.byId.get('p0');
  return {
    kind: s.kind, phase: s.phase, round: s.round, rounds: s.rounds, paused: s.paused, introT: s.introT,
    targetId: s.targetId, snapPhase: s.snap.phase, snapT: s.snap.t, matchPhase: m.phase, matchT: m.timeLeft,
    x: p.x, z: p.z, y: p.y, role: p.role, guessesLeft: p.guessesLeft, guessCd: p.guessCd, unmaskCd: p.unmaskCd,
    flyT: p.flyT, flyCd: p.flyCd, scoreRound: p.scoreRound, caught: p.caught,
    camView: r.renderer.camView, yaw: r.renderer.getYaw(), renderEnding: !!r.renderer.ending,
    you: s.snap.you, actors: s.snap.actors.length, npcs: s.snap.npcs.length, crumbs: s.snap.crumbs.length,
    scores: s.snap.scores.map((sc) => ({ id: sc.id, role: sc.role, total: sc.total, roundScore: sc.roundScore })),
    results: s.results ? { winner: s.results.winner, reason: s.results.reason, players: s.results.players.length, replayDur: s.results.replay.duration, replayPlayers: s.results.replay.players.length } : null,
  };
});
const waitLocalPlaying = (page, label = 'local playing') => waitFn(page, () => {
  const s = window.__roach.app.session; return !!(s && s.phase === 'playing' && s.introT <= 0.001);
}, null, 30000, label);
// The end cinematic is 6–6.5s of game-time (dt is capped at 0.1s/frame). On a normal GPU that is
// ~7s, but headless software-GL with two browsers can drop to ~1.5fps, so allow 90s here.
const waitRecap = (page, timeout = 90000) => page.waitForSelector('#modal-recap', { state: 'visible', timeout });
const text = (page, sel) => page.locator(sel).innerText();
const forceEnd = (page) => page.evaluate(() => { window.__roach.app.session.match.timeLeft = 0.04; });
const countFilledLobbySlots = (pg) => pg.locator('#lobby-players li:not(.is-empty)').count();

const browser = await chromium.launch({ headless: true, ...(fs.existsSync(exe) ? { executablePath: exe } : {}), args: ARGS });
console.log('Playwright Chromium launched. BASE =', BASE);

// ===========================================================================
// DESKTOP — boot, menu, persistence, modals, solo match, endings, tutorial
// ===========================================================================
const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await dctx.newPage();
const dbag = track(page, 'desktop');

await step('desktop: boot → loading 100% → menu with 3D preview', async () => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const st = await page.evaluate(() => ({
    ready: window.__roach.app.ready, fill: document.getElementById('load-fill').style.width,
    pct: document.getElementById('load-pct').textContent,
    mode: window.__roach.renderer.mode, mapId: window.__roach.renderer.mapId,
    cw: window.__roach.renderer.canvas.width, ch: window.__roach.renderer.canvas.height,
    hasWorld: !!window.__roach.renderer.world, maps: document.querySelectorAll('#map-picker .map-btn').length,
    title: document.title,
  }));
  assert(st.ready === true, 'app.ready');
  assert(st.fill === '100%' && st.pct === '100%', `loading reached 100% (fill=${st.fill}, pct=${st.pct})`);
  assert(st.mode === 'preview' && st.hasWorld, 'renderer in preview with arena world');
  assert(st.cw > 100 && st.ch > 100, 'canvas has size');
  assert(st.maps === 4, 'map picker lists 4 arenas');
  assert(/Roach Spy/i.test(st.title), 'document title');
  await shot(page, '01-menu.png');
});

await step('rename: saves nickname + persists across reload', async () => {
  await page.click('#btn-rename');
  await page.waitForSelector('#modal-rename', { state: 'visible' });
  await page.fill('#rename-input', 'Tester Ji');
  await page.click('#btn-rename-save');
  await waitFn(page, () => document.getElementById('profile-name').textContent === 'Tester Ji', null, 3000, 'name in menu');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('roachspy-panic:profile:v1') || '{}'));
  assert(saved.name === 'Tester Ji', 'localStorage profile saved');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const after = await page.evaluate(() => ({ txt: document.getElementById('profile-name').textContent, name: window.__roach.app.profile.name }));
  assert(after.txt === 'Tester Ji' && after.name === 'Tester Ji', `name persisted after reload (${after.txt})`);
});

await step('settings: mute toggle, quality seg, sensitivity slider, persistence after reload', async () => {
  await page.click('#btn-settings');
  await page.waitForSelector('#modal-settings', { state: 'visible' });
  // mute toggle on, then off (the real checkbox is visually hidden inside the switch label, so click like a user)
  const muteLabel = page.locator('label.switch-line', { has: page.locator('#set-mute') });
  await muteLabel.click();
  let s = await page.evaluate(() => ({ mute: window.__roach.app.settings.mute, label: document.getElementById('btn-mute-menu').getAttribute('aria-label') }));
  assert(s.mute === true, 'mute on');
  assert(/unmute/i.test(s.label), 'mute button label flips to Unmute');
  await muteLabel.click();
  s = await page.evaluate(() => ({ mute: window.__roach.app.settings.mute }));
  assert(s.mute === false, 'mute off');
  // quality
  await page.click('#set-quality button[data-v="low"]');
  await page.click('#set-sens');
  await page.locator('#set-sens').fill('1.5');
  const st = await page.evaluate(() => ({
    q: window.__roach.app.settings.quality, sens: window.__roach.app.settings.sensitivity,
    look: window.__roach.renderer.lookSens, stored: JSON.parse(localStorage.getItem('roachspy-panic:settings:v1') || '{}'),
    onLow: document.querySelector('#set-quality button[data-v="low"]').classList.contains('is-on'),
  }));
  assert(st.q === 'low' && st.onLow, 'quality low selected');
  near(st.sens, 1.5, 1e-6, 'sensitivity setting');
  near(st.look, 1.5, 1e-6, 'renderer look sensitivity applied');
  assert(st.stored.quality === 'low' && Math.abs(st.stored.sensitivity - 1.5) < 1e-6, 'settings persisted in localStorage');
  await page.click('#set-quality button[data-v="auto"]');
  await page.click('#modal-settings .modal-close');
  await waitFn(page, () => document.getElementById('modal-settings').hidden, null, 2000, 'settings closed');
  assert(await page.evaluate(() => window.__roach.app.settings.quality === 'auto'), 'quality restored to auto');
  // reload to prove settings reload from storage
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const again = await page.evaluate(() => ({ sens: window.__roach.app.settings.sensitivity, look: window.__roach.renderer.lookSens }));
  near(again.sens, 1.5, 1e-6, 'sensitivity persisted');
  near(again.look, 1.5, 1e-6, 'renderer sensitivity restored');
});

await step('how-to-play modal lists 4 power-ups + danger/controls info', async () => {
  await page.click('#btn-howto');
  await page.waitForSelector('#modal-howto', { state: 'visible' });
  const info = await page.evaluate(() => ({
    powers: document.querySelectorAll('#howto-powers > *').length,
    txt: document.getElementById('modal-howto').innerText,
  }));
  assert(info.powers >= 4, `howto lists power-ups (${info.powers})`);
  assert(/slipper/i.test(info.txt) && /spray/i.test(info.txt) && /WASD/i.test(info.txt), 'howto mentions slipper, spray, controls');
  await page.click('#modal-howto .modal-close');
});

await step('credits modal loads credits text', async () => {
  await page.click('#btn-credits');
  await page.waitForSelector('#modal-credits', { state: 'visible' });
  await waitFn(page, () => (document.getElementById('credits-body')?.textContent || '').trim().length > 20, null, 5000, 'credits text');
  await page.click('#modal-credits .modal-close');
});

let d = null;
await step('solo: starts 4-roach match as Seeker with 9 NPCs, 8 crumbs, pickups, HUD + intro', async () => {
  await page.click('#btn-solo');
  await waitFn(page, () => !!window.__roach.app.session, null, 5000, 'session created');
  await waitLocalPlaying(page, 'solo playing after intro');
  d = await readLocal(page);
  assert(d.kind === 'solo' && d.round === 1 && d.rounds === 3, 'solo round 1/3');
  assert(d.actors === 4, `4 roaches in solo (${d.actors})`);
  assert(d.npcs === 9, `9 NPCs (${d.npcs})`);
  assert(d.crumbs === 8, `8 crumbs (${d.crumbs})`);
  assert(d.role === 'seeker' && d.you.role === 'seeker', 'p0 is Seeker in round 1 auto (4 players)');
  assert(d.guessesLeft === 3, 'seeker starts with 3 guesses');
  assert(d.snapT <= 90 && d.snapT > 80, `timer near 90s (${d.snapT})`);
  const hud = await page.evaluate(() => ({ hidden: document.getElementById('hud').hidden, mode: document.getElementById('hud-mode').textContent, role: document.getElementById('role-chip').textContent }));
  assert(hud.hidden === false, 'HUD visible');
  assert(/ROUND 1\/3/i.test(hud.mode), `hud mode (${hud.mode})`);
  assert(/SEEKER/i.test(hud.role), `role chip (${hud.role})`);
  await sleep(700);
  await shot(page, '02-solo-seeker.png');
});

await step('solo: WASD moves the roach', async () => {
  const a = await readLocal(page);
  // Hold the key and poll until the roach has actually moved: under software GL the page can drop to
  // a few fps, and the sim advances at most 0.1s per frame, so a fixed 450ms tap can be borderline.
  const holdUntil = async (key, from, minDist, label) => {
    await page.keyboard.down(key);
    let cur = from, dist = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 5000) {
      await sleep(150);
      cur = await readLocal(page);
      dist = Math.hypot(cur.x - from.x, cur.z - from.z);
      if (dist >= minDist) break;
    }
    await page.keyboard.up(key);
    assert(dist >= minDist, `${label} (${dist.toFixed(2)})`);
    return cur;
  };
  const b = await holdUntil('KeyW', a, 0.36, 'W moved roach');
  await sleep(180);
  await holdUntil('KeyA', b, 0.21, 'A strafed roach');
  await sleep(180);
});

await step('solo: Space triggers the 1.3s fly burst (cooldown starts)', async () => {
  await page.keyboard.press('Space');
  await sleep(320);
  const a = await readLocal(page);
  assert(a.flyCd > 2.5, `fly cooldown ticking (${a.flyCd})`);
  assert(a.flyT > 0.3 || a.y > 0.15, `fly burst active or lifted off (flyT=${a.flyT}, y=${a.y})`);
  // Pressing again immediately is blocked (still on cooldown).
  await page.keyboard.press('Space');
  await sleep(150);
  const b = await readLocal(page);
  assert(b.flyCd <= a.flyCd + 1e-6 && b.flyCd > 1.5, 'second Space during cooldown does not restart fly');
});

await step('solo: Tab targets a roach; F makes a wrong accusation (−10s, guess spent, 5s cooldown)', async () => {
  await page.keyboard.press('Tab');
  await sleep(150);
  const t = await readLocal(page);
  assert(t.targetId, 'Tab assigned a target');
  const before = await readLocal(page);
  await page.keyboard.press('KeyF');
  await sleep(320);
  const after = await readLocal(page);
  const toasts = await text(page, '#toast-zone');
  if (after.matchPhase === 'search') {
    assert(after.guessesLeft === before.guessesLeft - 1, `guess spent (${before.guessesLeft}→${after.guessesLeft})`);
    assert(after.guessCd > 3.5, `guess cooldown ~5s (${after.guessCd})`);
    assert(after.matchT <= before.matchT - 9.5, `−10s penalty (${before.matchT.toFixed(2)}→${after.matchT.toFixed(2)})`);
    assert(toasts.trim().length > 0, 'a funny feedback toast appears');
  } else {
    // If the target happened to be a real Hider the accusation ended the round; still valid.
    assert(after.matchPhase === 'ended' || after.snapPhase === 'ended', 'accusation resolved');
  }
});

await step('solo: V cycles camera views (floor → pov → top → floor)', async () => {
  const views = [];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('KeyV');
    await sleep(160);
    views.push((await readLocal(page)).camView);
  }
  assert(views[0] === 'pov' && views[1] === 'top' && views[2] === 'floor', `camera cycle ${views.join(' → ')}`);
  const hint = await text(page, '#view-hint');
  assert(/FLOOR/i.test(hint), `view hint reflects camera (${hint})`);
});

await step('solo: Escape opens pause, Resume continues the game', async () => {
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal-pause', { state: 'visible', timeout: 3000 });
  assert((await readLocal(page)).paused === true, 'session paused');
  await shot(page, '06-pause.png');
  await page.click('#btn-resume');
  await page.waitForSelector('#modal-pause', { state: 'hidden', timeout: 3000 });
  assert((await readLocal(page)).paused === false, 'session resumed');
});

await step('solo: forced timeout → Hiders-win 3D ending → recap with scoreboard + replay', async () => {
  if ((await readLocal(page)).matchPhase === 'search') await forceEnd(page);
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.phase === 'ending'); }, null, 15000, 'entering ending');
  await sleep(2300);
  const mid = await readLocal(page);
  assert(mid.renderEnding === true, 'renderer playing end cinematic');
  await shot(page, '03-ending-hiders.png');
  await waitRecap(page);
  const st = await page.evaluate(() => ({
    title: document.getElementById('recap-title').textContent,
    kicker: document.getElementById('recap-kicker').textContent,
    rows: document.querySelectorAll('#recap-board li').length,
    stats: document.querySelectorAll('#recap-stats .rs-chip').length,
    nextHidden: document.getElementById('btn-recap-continue').hidden,
    nextTxt: document.getElementById('btn-recap-continue').innerText,
    againHidden: document.getElementById('btn-recap-again').hidden,
    menuTxt: document.getElementById('btn-recap-menu').innerText,
    canvasW: document.getElementById('replay-canvas').width, canvasH: document.getElementById('replay-canvas').height,
    r: window.__roach.app.session.results,
  }));
  assert(/HIDERS WIN!/.test(st.title), `recap title (${st.title})`);
  assert(st.rows === 4, `scoreboard rows = 4 (${st.rows})`);
  assert(st.stats >= 4, 'stat chips present');
  assert(st.nextHidden === false && /NEXT ROUND/i.test(st.nextTxt), `NEXT ROUND button (${st.nextTxt})`);
  assert(st.againHidden === true, 'PLAY AGAIN hidden on non-final recap');
  assert(/MAIN MENU/i.test(st.menuTxt), 'MAIN MENU label');
  assert(st.canvasW > 100 && st.canvasH > 60, 'replay canvas sized');
  assert(st.r && st.r.winner === 'hiders' && st.r.players.length === 4 && st.r.replay && Array.isArray(st.r.replay.players) && st.r.replay.players.length === 4, 'results data complete');
  await sleep(700); // let the software-GL page repaint the recap modal before the screenshot
  await shot(page, '04-recap-round1.png');
});

await step('solo recap: replay animates; pause/play/restart controls work', async () => {
  const lbl0 = (await text(page, '#btn-replay-toggle')).trim();
  assert(lbl0 === 'PAUSE', `replay autoplays (button shows PAUSE, got ${lbl0})`);
  // Software-GL only paints ~3fps and the replay advances <=100ms per frame, so poll instead of
  // assuming wall-clock speed. (On a normal GPU this finishes in well under a second.)
  await page.waitForFunction(() => parseFloat(document.getElementById('replay-time').textContent) >= 0.2, null, { timeout: 25000 });
  const t1 = await text(page, '#replay-time');
  await page.click('#btn-replay-toggle');
  await sleep(200);
  const lbl1 = (await text(page, '#btn-replay-toggle')).trim();
  assert(lbl1 === 'PLAY', `pause flips label to PLAY (${lbl1})`);
  const p1 = await text(page, '#replay-time');
  await sleep(1300);
  const p2 = await text(page, '#replay-time');
  assert(p1 === p2, `paused replay time holds still (${p1} → ${p2})`);
  await page.click('#btn-replay-toggle');
  await sleep(200);
  const lbl2 = (await text(page, '#btn-replay-toggle')).trim();
  assert(lbl2 === 'PAUSE', `resume flips label back to PAUSE (${lbl2})`);
  await page.click('#btn-replay-restart');
  await page.waitForFunction(() => parseFloat(document.getElementById('replay-time').textContent) <= 0.25, null, { timeout: 5000 });
  const t3 = await text(page, '#replay-time');
  const secs = parseFloat(t3.split('s')[0]);
  assert(secs <= 0.25 && secs < parseFloat(t1), `replay restart resets time (${t1} → ${t3})`);
});

await step('solo: NEXT ROUND starts round 2 as Hider (roles flipped) with carried scores', async () => {
  await page.click('#btn-recap-continue');
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.phase === 'playing' && s.round === 2 && s.introT <= 0.001); }, null, 20000, 'round 2 playing');
  d = await readLocal(page);
  assert(d.role === 'hider' && d.you.role === 'hider', 'p0 is Hider in round 2');
  const totals = Object.fromEntries(d.scores.map((s) => [s.id, s.total]));
  assert(totals.p2 === 1 && totals.p3 === 1, `hider bots carried +1 from round 1 (${JSON.stringify(totals)})`);
  assert(totals.p0 === 0 && totals.p1 === 0, 'seekers carried 0');
  const ui2 = await page.evaluate(() => ({
    missHidden: document.getElementById('mission-card').hidden,
    label: document.getElementById('accuse-label').textContent,
    net: document.getElementById('hud-net').textContent,
  }));
  assert(ui2.missHidden === false, 'mission card visible for Hider');
  assert(/UNMASK/i.test(ui2.label), `accuse button becomes UNMASK (${ui2.label})`);
  assert(/SOLO/i.test(ui2.net), 'SOLO net label');
});

await step('solo: Hider Tab + F sniffs a fellow roach → wrong unmask (12s cooldown, no points)', async () => {
  await page.keyboard.press('Tab');
  await sleep(160);
  const t = await readLocal(page);
  assert(t.targetId === 'p1' || !!t.targetId, `target assigned (${t.targetId})`);
  if (t.targetId === 'p1') {
    await page.keyboard.press('KeyF');
    await sleep(320);
    const a = await readLocal(page);
    assert(a.matchPhase === 'search', 'still searching after wrong sniff');
    assert(a.unmaskCd > 11 && a.unmaskCd <= 12.01, `12s unmask cooldown (${a.unmaskCd})`);
    assert(a.scoreRound === 0, 'no points for wrong unmask');
  }
  await page.keyboard.press('KeyQ'); // no power-up carried → friendly feedback, no crash
  await sleep(200);
  await shot(page, '05-round2-hider.png');
});

await step('solo: round 2 ends → non-final recap → NEXT ROUND → round 3 Seeker again', async () => {
  await forceEnd(page);
  await waitRecap(page);
  const ti = await text(page, '#recap-title');
  assert(/HIDERS WIN!/.test(ti), `round 2 recap title (${ti})`);
  assert(await page.locator('#btn-recap-continue').isVisible(), 'NEXT ROUND visible');
  await page.click('#btn-recap-continue');
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.phase === 'playing' && s.round === 3 && s.introT <= 0.001); }, null, 20000, 'round 3 playing');
  const r3 = await readLocal(page);
  assert(r3.role === 'seeker', 'p0 is Seeker in round 3');
  const totals = Object.fromEntries(r3.scores.map((s) => [s.id, s.total]));
  // R1 hider bots (p2,p3) banked +1 on timeout; R2 hiders were p0,p1 and banked +1 each.
  assert(totals.p0 === 1 && totals.p1 === 1 && totals.p2 === 1 && totals.p3 === 1, `everyone on 1 pt after hider wins split across rounds 1–2 (${JSON.stringify(totals)})`);
});

await step('solo: final round ends → FINAL STANDINGS recap with champion, PLAY AGAIN + secret replay', async () => {
  await forceEnd(page);
  await waitRecap(page);
  const st = await page.evaluate(() => ({
    title: document.getElementById('recap-title').textContent,
    kicker: document.getElementById('recap-kicker').textContent,
    quip: document.getElementById('recap-quip').textContent,
    cls: document.getElementById('recap-card').className,
    againHidden: document.getElementById('btn-recap-again').hidden,
    againTxt: document.getElementById('btn-recap-again').innerText,
    nextHidden: document.getElementById('btn-recap-continue').hidden,
    rows: document.querySelectorAll('#recap-board li').length,
    mvp: window.__roach.app.session.results.mvp,
    r: window.__roach.app.session.results,
  }));
  assert(/FINAL STANDINGS/i.test(st.kicker), `final kicker (${st.kicker})`);
  assert(st.cls.includes('is-final'), 'final card style');
  assert(st.againHidden === false && /PLAY AGAIN/i.test(st.againTxt), `PLAY AGAIN shown (${st.againTxt})`);
  assert(st.nextHidden === true, 'NEXT ROUND hidden on final');
  assert(/Champion:/i.test(st.quip), `champion named in quip (${st.quip})`);
  assert(st.rows === 4, 'scoreboard rows');
  assert(st.mvp.length === 2 && st.mvp.includes('p2') && st.mvp.includes('p3'), `co-MVPs are the 2 hiders (${st.mvp})`);
  // R3 hiders were p2,p3 again → +1 each for surviving the timeout → p2,p3=2; p0,p1=1.
  assert(st.r.totals.p2 === 2 && st.r.totals.p3 === 2 && st.r.totals.p0 === 1 && st.r.totals.p1 === 1, 'final totals (hider bots 2, human+bot 1)');
  await sleep(600);
  await shot(page, '07-final-recap.png');
});

await step('solo: PLAY AGAIN resets to round 1 with a clean scoreboard; pause → leave → menu', async () => {
  await page.click('#btn-recap-again');
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.phase === 'playing' && s.round === 1 && s.introT <= 0.001); }, null, 20000, 'fresh match');
  const f = await readLocal(page);
  assert(f.role === 'seeker', 'back to round 1 seeker');
  assert(f.scores.every((s) => s.total === 0), 'all totals reset to 0');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal-pause', { state: 'visible', timeout: 3000 });
  await page.click('#btn-leave-game');
  await waitFn(page, () => window.__roach.app.session === null && document.getElementById('screen-menu').classList.contains('is-active'), null, 4000, 'back to menu');
});

await step('tutorial: starts 20s Hider lesson with 5 NPCs + tutorial card; skipping returns to menu toast', async () => {
  await page.click('#btn-tutorial');
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.kind === 'tutorial'); }, null, 5000, 'tutorial session');
  await waitLocalPlaying(page, 'tutorial playing');
  const t = await readLocal(page);
  assert(t.snapPhase === 'tutorial', 'snapshot phase tutorial');
  assert(t.npcs === 5, `5 tutorial NPCs (${t.npcs})`);
  assert(t.snapT <= 20 && t.snapT > 15, `20s lesson clock (${t.snapT})`);
  assert(t.role === 'hider', 'tutorial role is Hider');
  const card = await page.evaluate(() => ({ hidden: document.getElementById('tutorial-card').hidden, step: document.getElementById('tut-step').textContent, timer: document.getElementById('tut-timer').textContent }));
  assert(card.hidden === false, 'tutorial card visible');
  assert(/STEP 1\//.test(card.step), `tutorial step label (${card.step})`);
  await sleep(400);
  await shot(page, '08-tutorial.png');
  await page.click('#btn-tut-skip');
  await waitFn(page, () => window.__roach.app.session === null && document.getElementById('screen-menu').classList.contains('is-active'), null, 4000, 'tutorial skipped → menu');
  const toast = await text(page, '#toast-zone');
  assert(/Tutorial skipped/i.test(toast), 'skip toast shown');
});

await step('tutorial: full run ends with TRAINING DONE recap (REPLAY TUTORIAL + MAIN MENU)', async () => {
  await page.click('#btn-tutorial');
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.kind === 'tutorial' && s.phase === 'playing' && s.introT <= 0.001); }, null, 30000, 'tutorial playing');
  await forceEnd(page);
  await waitRecap(page);
  const st = await page.evaluate(() => ({
    title: document.getElementById('recap-title').textContent,
    kicker: document.getElementById('recap-kicker').textContent,
    rows: document.querySelectorAll('#recap-board li').length,
    againTxt: document.getElementById('btn-recap-again').innerText, againHidden: document.getElementById('btn-recap-again').hidden,
    menuTxt: document.getElementById('btn-recap-menu').innerText,
    nextHidden: document.getElementById('btn-recap-continue').hidden,
    tut: window.__roach.app.session.results.tutorial,
  }));
  assert(/TRAINING DONE!/.test(st.title), `tutorial recap title (${st.title})`);
  assert(/TUTORIAL COMPLETE/i.test(st.kicker), 'tutorial kicker');
  assert(st.tut === true, 'results flagged tutorial');
  assert(st.rows === 1, 'tutorial scoreboard has 1 row');
  assert(st.againHidden === false && /REPLAY TUTORIAL/i.test(st.againTxt), `REPLAY TUTORIAL button (${st.againTxt})`);
  assert(/MAIN MENU/i.test(st.menuTxt), `MAIN MENU label (${st.menuTxt})`);
  assert(st.nextHidden === true, 'NEXT ROUND hidden for tutorial');
  await sleep(700); // let the software-GL page repaint the recap modal over the ending canvas
  await shot(page, '09-tutorial-recap.png');
  await page.click('#btn-recap-again');
  await waitFn(page, () => { const s = window.__roach.app.session; return !!(s && s.kind === 'tutorial' && s.phase === 'playing'); }, null, 5000, 'replay tutorial');
  await page.click('#btn-tut-skip');
  await waitFn(page, () => window.__roach.app.session === null && document.getElementById('screen-menu').classList.contains('is-active'), null, 4000, 'menu after skip');
});

await step('desktop page produced no page errors (console errors reviewed separately)', async () => {
  assert(dbag.pageErrors.length === 0, `pageErrors:\n${dbag.pageErrors.join('\n')}`);
});

await dctx.close();

// ===========================================================================
// MOBILE — touch emulation: responsive menu, joystick, look drag, HUD fit
// ===========================================================================
const mctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
});
const mp = await mctx.newPage();
const mbag = track(mp, 'mobile');

await step('mobile: boots in 390×844 touch viewport; menu has no horizontal overflow', async () => {
  await mp.goto(BASE, { waitUntil: 'domcontentloaded' });
  await waitReady(mp);
  const st = await mp.evaluate(() => ({
    coarse: window.matchMedia('(pointer: coarse)').matches,
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    ih: window.innerHeight, soloBox: (() => { const r = document.getElementById('btn-solo').getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x, y: r.y }; })(),
  }));
  assert(st.coarse === true, 'coarse pointer detected');
  assert(st.sw <= st.iw + 1, `no horizontal overflow (${st.sw} vs ${st.iw})`);
  assert(st.soloBox.w > 200 && st.soloBox.h >= 44, 'big touch-friendly PLAY SOLO button');
  await shot(mp, '10-mobile-menu.png');
});

await step('mobile: solo match shows touch controls inside viewport; rotate note in portrait', async () => {
  await mp.tap('#btn-solo');
  await waitFn(mp, () => { const s = window.__roach.app.session; return !!(s && s.phase === 'playing' && s.introT <= 0.001); }, null, 30000, 'mobile solo playing');
  const st = await mp.evaluate(() => {
    const ids = ['joystick', 'btn-fly', 'btn-target', 'btn-accuse', 'btn-view', 'btn-power', 'btn-pause'];
    const out = {};
    for (const id of ids) {
      const el = document.getElementById(id); const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      out[id] = { x: r.x, y: r.y, w: r.width, h: r.height, visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && !el.hidden };
    }
    return { out, vw: window.innerWidth, vh: window.innerHeight, rotateHidden: document.getElementById('rotate-note').hidden, hudHidden: document.getElementById('hud').hidden };
  });
  assert(st.hudHidden === false, 'HUD visible on mobile');
  for (const [id, b] of Object.entries(st.out)) {
    assert(b.visible, `${id} visible`);
    assert(b.x >= -1 && b.y >= -1 && b.x + b.w <= st.vw + 1 && b.y + b.h <= st.vh + 1, `${id} inside viewport (${JSON.stringify(b)} vs ${st.vw}x${st.vh})`);
  }
  assert(st.rotateHidden === false, 'portrait rotate hint shown');
  await mp.tap('#btn-target');
  await sleep(180);
  const tgt = await mp.evaluate(() => window.__roach.app.session.targetId);
  assert(!!tgt, 'TARGET button assigns a target');
  await shot(mp, '11-mobile-portrait.png');
});

await step('mobile: joystick drag moves the roach; canvas drag rotates camera; FLY button flies', async () => {
  const a = await mp.evaluate(() => { const p = window.__roach.app.session.match.byId.get('p0'); return { x: p.x, z: p.z, yaw: window.__roach.renderer.getYaw() }; });
  const center = await mp.evaluate(() => { const r = document.getElementById('joystick').getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
  await mp.evaluate(({ cx, cy }) => {
    const base = document.getElementById('joystick');
    const mk = (type, x, y) => base.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: 1 }));
    mk('pointerdown', cx, cy); mk('pointermove', cx, cy - 38);
  }, center);
  await sleep(250);
  const knob = await mp.evaluate(() => document.getElementById('joystick-knob').style.transform);
  assert(knob && knob !== 'translate(0px, 0px)', `joystick knob follows finger (${knob})`);
  await sleep(550);
  await mp.evaluate(({ cx, cy }) => {
    const base = document.getElementById('joystick');
    base.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: cx, clientY: cy - 38, buttons: 0 }));
  }, center);
  await sleep(200);
  const b = await mp.evaluate(() => { const p = window.__roach.app.session.match.byId.get('p0'); return { x: p.x, z: p.z, yaw: window.__roach.renderer.getYaw(), knob: document.getElementById('joystick-knob').style.transform }; });
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  assert(dist > 0.12, `joystick moved the roach (${dist.toFixed(2)})`);
  assert(b.knob === 'translate(0px, 0px)', 'knob recenters on release');
  // look drag on canvas
  await mp.evaluate(() => {
    const c = document.getElementById('stage'); const r = c.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const send = (type, cx, cy, buttons) => c.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons }));
    send('pointerdown', x, y, 1); send('pointermove', x + 46, y + 5, 1); send('pointerup', x + 46, y + 5, 0);
  });
  await sleep(150);
  const c = await mp.evaluate(() => ({ yaw: window.__roach.renderer.getYaw(), target: window.__roach.app.session.targetId }));
  assert(Math.abs(c.yaw - b.yaw) > 0.02, `drag rotated camera (${b.yaw.toFixed(3)} → ${c.yaw.toFixed(3)})`);
  await mp.tap('#btn-fly');
  await sleep(350);
  const f = await mp.evaluate(() => { const p = window.__roach.app.session.match.byId.get('p0'); return { flyCd: p.flyCd, flyT: p.flyT, y: p.y }; });
  assert(f.flyCd > 2.4, `FLY button started cooldown (${f.flyCd})`);
  assert(f.flyT > 0.3 || f.y > 0.12, 'fly burst active');
});

await step('mobile: landscape HUD fits; rotate note hides; pause + leave works', async () => {
  await mp.setViewportSize({ width: 844, height: 390 });
  await sleep(450);
  const st = await mp.evaluate(() => {
    const ids = ['joystick', 'btn-fly', 'btn-target', 'btn-accuse', 'btn-view', 'btn-power', 'btn-pause'];
    const out = {};
    for (const id of ids) { const r = document.getElementById(id).getBoundingClientRect(); out[id] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }
    return { out, vw: window.innerWidth, vh: window.innerHeight, rotateHidden: document.getElementById('rotate-note').hidden };
  });
  assert(st.rotateHidden === true, 'rotate note hidden in landscape');
  for (const [id, b] of Object.entries(st.out)) {
    assert(b.w > 0 && b.h > 0, `${id} has size in landscape`);
    assert(b.x >= -1 && b.y >= -1 && b.x + b.w <= st.vw + 1 && b.y + b.h <= st.vh + 1, `${id} inside landscape viewport (${JSON.stringify(b)} vs ${st.vw}x${st.vh})`);
  }
  await shot(mp, '12-mobile-landscape.png');
  await mp.tap('#btn-pause');
  await mp.waitForSelector('#modal-pause', { state: 'visible', timeout: 3000 });
  await mp.tap('#btn-leave-game');
  await waitFn(mp, () => window.__roach.app.session === null && document.getElementById('screen-menu').classList.contains('is-active'), null, 4000, 'mobile back to menu');
});

await step('mobile page produced no page errors', async () => {
  assert(mbag.pageErrors.length === 0, `pageErrors:\n${mbag.pageErrors.join('\n')}`);
});

await mctx.close();

// ===========================================================================
// ONLINE — two separate browser instances (like two real devices, and each
// gets its own software-GL process): host creates room, guest joins by code
// deep link, both play a round, host advances to round 2, host closes → guest kicked.
// ===========================================================================
const lowQualityInit = () => {
  try {
    const k = 'roachspy-panic:settings:v1';
    if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ quality: 'low' }));
  } catch { /* ignore */ }
};
const hb = await chromium.launch({ headless: true, ...(fs.existsSync(exe) ? { executablePath: exe } : {}), args: ARGS });
const gb = await chromium.launch({ headless: true, ...(fs.existsSync(exe) ? { executablePath: exe } : {}), args: ARGS });
const hctx = await hb.newContext({ viewport: { width: 1120, height: 700 }, deviceScaleFactor: 1 });
const gctx = await gb.newContext({ viewport: { width: 1024, height: 640 }, deviceScaleFactor: 1 });
await hctx.addInitScript(lowQualityInit);
await gctx.addInitScript(lowQualityInit);
const host = await hctx.newPage();
const guest = await gctx.newPage();
const hbag = track(host, 'host');
const gbag = track(guest, 'guest');

let roomCode = null;
await step('online: host opens a room and lands in the lobby with a 5-letter code', async () => {
  await host.goto(BASE, { waitUntil: 'domcontentloaded' });
  await waitReady(host);
  await host.evaluate(() => { window.__roach.app.profile.name = 'HostJi'; const el = document.getElementById('profile-name'); if (el) el.textContent = 'HostJi'; });
  await host.click('#btn-create');
  await waitFn(host, () => { const o = window.__roach.app.online; return !!(o && o.role === 'host' && o.phase === 'lobby' && o.code); }, null, 40000, 'host lobby');
  const st = await host.evaluate(() => ({
    code: window.__roach.app.online.code, lobby: document.getElementById('screen-lobby').classList.contains('is-active'),
    codeTxt: document.getElementById('lobby-code').textContent, rows: document.querySelectorAll('#lobby-players li:not(.is-empty)').length,
    emptyRows: document.querySelectorAll('#lobby-players li.is-empty').length,
    players: window.__roach.app.online.state.players.map((p) => p.name),
  }));
  roomCode = st.code;
  assert(/^[A-Z0-9]{5}$/.test(roomCode), `5-char room code (${roomCode})`);
  assert(st.lobby && st.codeTxt === roomCode, 'lobby screen with code shown');
  assert(st.rows === 1 && st.emptyRows === 5 && st.players[0] === 'HostJi', `lobby lists host + 5 open slots (${JSON.stringify(st.players)}, filled=${st.rows}, empty=${st.emptyRows})`);
});

await step('online: host adds 2 CPU roaches (lobby live-updates)', async () => {
  await host.click('#btn-add-cpu');
  await sleep(200);
  await host.click('#btn-add-cpu');
  await waitFn(host, () => window.__roach.app.online.state.players.length === 3, null, 3000, '3 players');
  const rows = await countFilledLobbySlots(host);
  assert(rows === 3, `lobby shows 3 filled roach slots (${rows})`);
});

await step('online: guest joins via ?room=CODE deep link → lobby shows 4 roaches (2 humans + 2 CPUs)', async () => {
  await guest.goto(`${BASE}?room=${roomCode}`, { waitUntil: 'domcontentloaded' });
  await waitFn(guest, () => { const o = window.__roach.app.online; return !!(o && o.role === 'guest' && o.phase === 'lobby' && o.id); }, null, 60000, 'guest lobby');
  const g = await guest.evaluate(() => ({
    id: window.__roach.app.online.id, code: window.__roach.app.online.code,
    players: window.__roach.app.online.state.players.map((p) => `${p.id}:${p.name}`),
    lobby: document.getElementById('screen-lobby').classList.contains('is-active'),
    codeTxt: document.getElementById('lobby-code').textContent,
  }));
  assert(g.id === 'g1', `guest id g1 (${g.id})`);
  assert(g.lobby && g.codeTxt === roomCode, 'guest sees lobby with same code');
  await waitFn(host, () => { const o = window.__roach.app.online; return o.state.players.length === 4 && o.state.players.some((p) => p.id === 'g1'); }, null, 15000, 'host sees guest');
  await waitFn(guest, () => window.__roach.app.online.state.players.length === 4, null, 15000, 'guest sees 4 players');
  await waitFn(guest, () => document.querySelectorAll('#lobby-players li:not(.is-empty)').length === 4, null, 10000, 'guest lobby rows');
  assert((await countFilledLobbySlots(guest)) === 4, '4 filled roach slots in guest lobby');
  await sleep(300);
  await shot(host, '13-online-host-lobby.png');
});

await step('online: host starts → both enter 3D match (round 1 auto: Seekers p0 + c1, Hiders c2 + g1)', async () => {
  await host.click('#btn-start');
  await waitFn(host, () => { const o = window.__roach.app.online; return !!(o && o.phase === 'playing' && o.match); }, null, 10000, 'host playing');
  await waitFn(guest, () => { const o = window.__roach.app.online; return !!(o && o.phase === 'playing' && o.snap && o.snap.actors && o.snap.actors.length === 4); }, null, 30000, 'guest playing');
  await waitFn(host, () => window.__roach.app.online.introT <= 0.001, null, 15000, 'host intro done');
  await sleep(300);
  const hs = await host.evaluate(() => ({
    hud: !document.getElementById('hud').hidden,
    roles: Object.fromEntries(window.__roach.app.online.match.players.map((p) => [p.id, p.role])),
    actors: window.__roach.app.online.match.players.length,
  }));
  assert(hs.hud, 'host HUD visible');
  assert(hs.actors === 4, `4 roach actors in online match (${hs.actors})`);
  // Roster order is [p0 (host), c1, c2, g1 (guest)] — CPUs were added before the guest joined.
  assert(hs.roles.p0 === 'seeker' && hs.roles.c1 === 'seeker' && hs.roles.c2 === 'hider' && hs.roles.g1 === 'hider', `round-1 roles: p0+c1 Seekers, c2+g1 Hiders (${JSON.stringify(hs.roles)})`);
  const gs = await guest.evaluate(() => ({
    hud: !document.getElementById('hud').hidden, youRole: window.__roach.app.online.snap.you?.role, id: window.__roach.app.online.id,
    net: document.getElementById('hud-net').textContent, npcs: window.__roach.app.online.snap.npcs.length,
    mission: !document.getElementById('mission-card').hidden, missionLabel: document.getElementById('mission-label').textContent,
    accuse: document.getElementById('accuse-label').textContent,
  }));
  assert(gs.hud, 'guest HUD visible');
  assert(gs.youRole === 'hider', `guest is Hider round 1 (${gs.youRole})`);
  assert(new RegExp(roomCode).test(gs.net), `guest HUD shows room code (${gs.net})`);
  assert(gs.npcs === 9, 'guest snapshot has 9 NPCs');
  assert(gs.mission && /CRUMB MISSION/i.test(gs.missionLabel), `guest HUD shows crumb mission (${gs.missionLabel})`);
  assert(/UNMASK/i.test(gs.accuse), `guest action button reads UNMASK (${gs.accuse})`);
});

await step('online: guest WASD input moves guest roach on host + guest; guest Space fly syncs', async () => {
  const before = await host.evaluate(() => { const p = window.__roach.app.online.match.byId.get('g1'); return { x: p.x, z: p.z }; });
  await guest.keyboard.down('KeyW');
  await sleep(750);
  await guest.keyboard.up('KeyW');
  await sleep(350);
  const after = await host.evaluate(() => { const p = window.__roach.app.online.match.byId.get('g1'); return { x: p.x, z: p.z, flyCd: p.flyCd }; });
  const dist = Math.hypot(after.x - before.x, after.z - before.z);
  assert(dist > 0.25, `host simulated guest movement (${dist.toFixed(2)})`);
  const gview = await guest.evaluate(() => { const a = window.__roach.app.online.snap.actors.find((x) => x.id === 'g1'); return { x: a.x, z: a.z }; });
  const gdist = Math.hypot(gview.x - before.x, gview.z - before.z);
  assert(gdist > 0.15, `guest snapshot reflects movement (${gdist.toFixed(2)})`);
  await guest.keyboard.press('Space');
  await sleep(450);
  const fly = await host.evaluate(() => { const p = window.__roach.app.online.match.byId.get('g1'); return { flyCd: p.flyCd, flyT: p.flyT, y: p.y }; });
  assert(fly.flyCd > 2.0, `guest fly processed by host (flyCd=${fly.flyCd.toFixed(2)}, flyT=${fly.flyT.toFixed(2)})`);
});

await step('online: host wrong accusation (Tab + F on fellow Seeker c1) → penalised −10s and guest sees feedback', async () => {
  const beforeT = await guest.evaluate(() => window.__roach.app.online.snap.t);
  await host.keyboard.press('Tab');
  await sleep(180);
  const tgt = await host.evaluate(() => window.__roach.app.online.targetId);
  assert(tgt === 'c1', `host Tab targets first candidate c1, a fellow Seeker (${tgt})`);
  await host.keyboard.press('KeyF');
  await sleep(600);
  const h = await host.evaluate(() => { const o = window.__roach.app.online; const p = o.match.byId.get('p0'); return { guesses: p.guessesLeft, cd: p.guessCd, phase: o.match.phase, t: o.match.timeLeft }; });
  assert(h.guesses === 2, `host guess spent (${h.guesses})`);
  assert(h.cd > 3.0, `host guess cooldown (${h.cd})`);
  assert(h.phase === 'search', `still in search phase after wrong accusation (${h.phase})`);
  const gt = await guest.evaluate(() => ({ t: window.__roach.app.online.snap.t, toast: document.getElementById('toast-zone').innerText }));
  assert(gt.t <= beforeT - 8.5, `guest snapshot received −10s penalty (${beforeT.toFixed(2)} → ${gt.t.toFixed(2)})`);
  assert(gt.toast.trim().length > 0, 'guest got feedback toast');
});

await step('online: host forces timeout → both go through ending → host + guest recaps sync', async () => {
  await host.evaluate(() => { window.__roach.app.online.match.timeLeft = 0.04; });
  await waitFn(host, () => window.__roach.app.online.phase === 'ending', null, 15000, 'host ending');
  await waitFn(guest, () => window.__roach.app.online.phase === 'ending', null, 15000, 'guest ending');
  await waitRecap(host);
  await waitRecap(guest);
  const hr = await host.evaluate(() => ({
    title: document.getElementById('recap-title').textContent,
    rows: document.querySelectorAll('#recap-board li').length,
    nextTxt: document.getElementById('btn-recap-continue').innerText, nextHidden: document.getElementById('btn-recap-continue').hidden,
    menuTxt: document.getElementById('btn-recap-menu').innerText,
  }));
  const gr = await guest.evaluate(() => ({
    title: document.getElementById('recap-title').textContent,
    rows: document.querySelectorAll('#recap-board li').length,
    menuTxt: document.getElementById('btn-recap-menu').innerText,
    nextHidden: document.getElementById('btn-recap-continue').hidden,
    you: window.__roach.app.online.results?.players.find((p) => p.id === 'g1')?.role,
  }));
  assert(/HIDERS WIN!/.test(hr.title), `host recap HIDERS WIN (${hr.title})`);
  assert(hr.rows === 4 && hr.nextHidden === false && /NEXT ROUND/i.test(hr.nextTxt), 'host non-final recap');
  assert(/END PARTY/i.test(hr.menuTxt), `host END PARTY label (${hr.menuTxt})`);
  assert(/HIDERS WIN!/.test(gr.title), `guest recap HIDERS WIN (${gr.title})`);
  assert(gr.rows === 4 && gr.nextHidden === true, 'guest recap has 4 rows, no NEXT button');
  assert(/LEAVE PARTY/i.test(gr.menuTxt), `guest LEAVE PARTY label (${gr.menuTxt})`);
  assert(gr.you === 'hider', `guest result row shows round-1 role hider (${gr.you})`);
  await sleep(400);
  await shot(guest, '15-online-recap-guest.png');
});

await step('online: host NEXT ROUND → both start round 2 with flipped roles (p0,c1 Hiders; c2,g1 Seekers) + carried scores', async () => {
  await host.click('#btn-recap-continue');
  await waitFn(host, () => { const o = window.__roach.app.online; return !!(o && o.phase === 'playing' && o.match && o.state.round === 2); }, null, 10000, 'host round 2');
  await waitFn(guest, () => { const o = window.__roach.app.online; return !!(o && o.phase === 'playing' && o.snap && o.snap.actors && o.snap.actors.length === 4 && o.snap.round === 2); }, null, 30000, 'guest round 2');
  await waitFn(host, () => window.__roach.app.online.introT <= 0.001, null, 15000, 'host intro round2');
  await sleep(700);
  const h = await host.evaluate(() => {
    const o = window.__roach.app.online; const m = o.match;
    return { roles: Object.fromEntries(m.players.map((p) => [p.id, p.role])), totals: Object.fromEntries(m.getSnapshot('p0').scores.map((s) => [s.id, s.total])), round: o.state.round };
  });
  const g = await guest.evaluate(() => ({
    role: window.__roach.app.online.snap.you?.role, round: window.__roach.app.online.snap.round,
    totals: Object.fromEntries(window.__roach.app.online.snap.scores.map((s) => [s.id, s.total])),
    mission: !document.getElementById('mission-card').hidden,
    missionLabel: document.getElementById('mission-label').textContent,
    accuse: document.getElementById('accuse-label').textContent,
    power: document.getElementById('power-name').textContent,
  }));
  assert(h.round === 2, 'host round 2');
  assert(h.roles.p0 === 'hider' && h.roles.c1 === 'hider' && h.roles.c2 === 'seeker' && h.roles.g1 === 'seeker', `roles flipped for round 2 (${JSON.stringify(h.roles)})`);
  assert(g.round === 2 && g.role === 'seeker', `guest is Seeker round 2 (${g.role})`);
  // Round 1 timed out with no catch → its hiders (c2, g1) banked +1 each; p0 + c1 stay on 0.
  assert(h.totals.c2 === 1 && h.totals.g1 === 1 && h.totals.p0 === 0 && h.totals.c1 === 0, `host carried totals after round 1 (${JSON.stringify(h.totals)})`);
  assert(g.totals.c2 === 1 && g.totals.g1 === 1 && g.totals.p0 === 0 && g.totals.c1 === 0, `guest sees same carried totals (${JSON.stringify(g.totals)})`);
  assert(g.mission && /SEEKER GUESSES/i.test(g.missionLabel), `guest mission strip switches to SEEKER GUESSES (${g.missionLabel})`);
  assert(/ACCUSE/i.test(g.accuse), `guest action button switches to ACCUSE (${g.accuse})`);
  assert(/HIDERS ONLY/i.test(g.power), `guest power slot locked for Seeker (${g.power})`);
  await shot(guest, '14-online-guest-hud.png');
});

await step('online: host closes room → guest kicked back to menu with "Host left" toast', async () => {
  await host.evaluate(() => { window.__roach.hostCloseRoomToMenu(); });
  await waitFn(host, () => window.__roach.app.online === null && document.getElementById('screen-menu').classList.contains('is-active'), null, 8000, 'host menu');
  await waitFn(guest, () => window.__roach.app.online === null && document.getElementById('screen-menu').classList.contains('is-active'), null, 15000, 'guest kicked to menu');
  const toast = await text(guest, '#toast-zone');
  assert(/host/i.test(toast), `guest sees host-left toast (${toast.replace(/\s+/g, ' ').slice(0, 80)})`);
  await sleep(250);
  await shot(guest, '16-online-kicked.png');
});

await step('online pages produced no page errors', async () => {
  assert(hbag.pageErrors.length === 0, `host pageErrors:\n${hbag.pageErrors.join('\n')}`);
  assert(gbag.pageErrors.length === 0, `guest pageErrors:\n${gbag.pageErrors.join('\n')}`);
});

await hctx.close();
await gctx.close();
await hb.close();
await gb.close();
await browser.close();

// ===========================================================================
// Report
// ===========================================================================
console.log('\n================ CONSOLE / PAGE ERROR REPORT ================');
for (const b of bags) {
  console.log(`[${b.label}] pageErrors=${b.pageErrors.length} consoleErrors=${b.consoleErrors.length} failedRequests=${b.failedRequests.length}`);
  for (const e of b.pageErrors) console.log(`  PAGEERROR: ${e.split('\n').slice(0, 3).join(' | ')}`);
  for (const e of b.consoleErrors) console.log(`  CONSOLE: ${e.slice(0, 300)}`);
  for (const e of b.failedRequests) console.log(`  REQFAIL: ${e.slice(0, 240)}`);
}
console.log('\n================ SUMMARY ================');
console.log(`passed=${passed} failed=${failures.length}`);
for (const f of failures) console.log(`  FAILED: ${f.name}\n    ${f.msg.split('\n').join('\n    ')}`);
const totalPageErrors = bags.reduce((a, b) => a + b.pageErrors.length, 0);
const totalConsoleErrors = bags.reduce((a, b) => a + b.consoleErrors.length, 0);
console.log(`pageErrors=${totalPageErrors} consoleErrors=${totalConsoleErrors}`);
process.exit(failures.length || totalPageErrors ? 1 : 0);
