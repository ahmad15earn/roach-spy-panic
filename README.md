# 🪳 Roach Spy: PANIC!

**A chaotic 3D hide-and-seek party game for 2–6 friends.** You're a tiny roach sharing a giant house with nine NPC roaches, a suspiciously nervous Seeker, a falling slipper and a can of bug spray. Blend in, munch crumbs, unmask the spy — or catch every Hider before the 90-second clock runs out.

### ▶️ [Play now — ahmad15earn.github.io/roach-spy-panic](https://ahmad15earn.github.io/roach-spy-panic/)

No install, no account. Works on desktop and phones. Want to play with friends? Hit **CREATE ROOM**, share the 5-letter room code or the invite link (`?room=CODE`), and go.

![Roach Spy: PANIC! main menu](docs/screenshots/menu.jpg)

| Everyone's a suspect | Where was the Hider? |
| --- | --- |
| ![Solo match gameplay](docs/screenshots/solo-seeker.jpg) | ![Recap with animated replay](docs/screenshots/recap-replay.jpg) |
| **Private party nest (2–6 roaches)** | **Touch controls on phones** |
| ![Online lobby](docs/screenshots/online-lobby.jpg) | ![Mobile portrait HUD](docs/screenshots/mobile-portrait.jpg) |

---

## What's in the game

- **Roles that rotate every round** — Hiders blend in; Seekers sniff out the spy. After each round the roles flip, scores carry over, and the highest 3-round total wins.
- **Play solo, learn the ropes, or party up** — a solo match vs 3 cheeky CPU roaches, a 20-second interactive tutorial, or a private online room for 2–6 friends (mix humans and CPU roaches).
- **Living house full of NPC roaches** — nine background bugs wander, stop, turn, clean their antennae, chew crumbs and panic when danger hits. NPCs never fly, climb like maniacs or panic on cue — those are your tells.
- **Hider crumb mission** — gobble 3 glowing crumbs for a sneaky +1 point while trying not to look like the only roach eating with cutlery.
- **4 Hider power-ups** — Turbo Legs, Ghost Shell, Decoy Roach and Stink Cloud spawn around the arena. (Seekers get none — power-ups are for sneaky Hiders only.)
- **Two scheduled danger events** — a **Giant Slipper** drops at 0:27 and a drifting **Bug Spray** cloud rolls out at 0:59. A red warning ring appears first. Dodge it or get flattened / gassed.
- **Seekers get 3 guesses — and the failures are hilarious** — accuse an NPC or your own teammate and you lose 10 seconds, burn a guess, sit through a 5-second cooldown and get roasted by a comic quip. A right guess jails that Hider and starts the **CHASE**, where Seekers sprint to grab every remaining Hider.
- **Hiders can unmask the Seeker** — sniff out the real Seeker to start the chase on your terms. Sniff an NPC or a fellow Hider instead and you eat a 12-second cooldown.
- **Proper endings + secret replay** — win as Seekers and the Hider gets the rope-and-roach-prison treatment with a sad-face dance; win as Hiders and the whole team dances. Every round ends with an animated top-down **replay** showing where the Hider was hiding, plus a full scoreboard, round stats and a final standings recap with the champion.
- **Fully synthesized audio** — a sneaky heist-game-show soundtrack that escalates from search → hot → chase → end, and dozens of comic Web Audio sound effects. No audio files to download.
- **Built for phones** — touch joystick, drag-to-look, big FLY / TARGET / ACCUSE / VIEW buttons, safe-area insets, a portrait-mode rotate hint, and quality settings so lower-end phones can drop resolution and particles.
- **Quick tutorial, settings and byte-progress loading** — interactive 5-step tutorial with skip, nickname editing, volume / mute / music toggles, look sensitivity and graphics quality (auto–low–medium–high), all saved between visits, while the arenas load with a real byte-progress bar and tips.

---

## How to play

### The 30-second version

| Role | Goal | How |
| --- | --- | --- |
| **Hider** | Survive until the 90s clock hits zero. | Blend in with the 9 NPC roaches, eat 3 crumbs for +1, or unmask a real Seeker to start the chase. |
| **Seeker** | Catch every Hider before time runs out. | Watch for flying / wall-climbing / crunching roaches, spend 3 guesses to jail a Hider, then chase down the rest. |

- **Wrong accusation (Seeker):** −10 seconds, 1 of 3 guesses spent, 5s cooldown.
- **Wrong unmask (Hider):** 12s cooldown, no points lost.
- **Crumb mission (Hider):** 3 crumbs eaten = +1 point (8 crumbs keep respawning around the arena).
- **Catch:** a Seeker who jails a Hider scores +1 for the catch, and every roach on the winning team banks +1 for the round. (A match-winning final catch is worth +2 to that Seeker.)
- **The chase:** once a Seeker is unmasked or a Hider is caught, the phase switches to chase. Seekers move fastest, Hiders sprint for their lives, and a grab lands inside 0.8 m.

### Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Scuttle | `W A S D` / arrow keys | left joystick |
| Look | drag on the arena | drag anywhere on the arena |
| Fly burst (1.3s sprint, 4s cooldown) | `Space` | **FLY** |
| Pick / cycle target | click a roach / `Tab` | **TARGET** or tap a roach |
| Accuse / Unmask | `F` | **ACCUSE / UNMASK** |
| Use power-up (Hiders) | `Q` | power slot |
| Camera: Floor → POV → Top | `V` | **VIEW** |
| Pause / menu | `Esc` | pause button |

### Power-ups (Hiders only)

| Power-up | What it does |
| --- | --- |
| **Turbo Legs** | 1.45× movement speed for 5 seconds. |
| **Ghost Shell** | See-through for 4 seconds — you can't be accused while ghostly (but you can still be grabbed in a chase). |
| **Decoy Roach** | Pops out a fake roach that scurries around confusing Seekers and bots. |
| **Stink Cloud** | Leaves a foul green cloud for ~4.6 seconds that slows chasers and blocks grabs. |

Up to 4 pickups sit on the floor at once and a fresh one appears roughly every 9 seconds.

### Danger events

| Clock | Event | What happens |
| --- | --- | --- |
| **0:27** | 🩴 Giant Slipper | A red warning ring appears for ~1.9 seconds, then SMACK. Anyone under it is squished and stunned for 2 seconds. |
| **0:59** | 🧴 Bug Spray | A toxic cloud drifts across the arena for ~4.6 seconds, slowing and briefly stunning Hiders caught inside. |

### Arenas

| Arena | Feel |
| --- | --- |
| 🛁 **Bathroom** | Soapy tiles, medium size, slippery secrets. |
| 🕰️ **Old Hall** | Fancy rugs, creaky floorboards, compact and pure chaos. |
| 🚇 **Tunnel** | Long, dark and zero privacy — nowhere to hide. |
| 📚 **Old Library** | Big bookshelf mazes built from stacked shelf models. |

Every arena is rendered from real GLB scenes (see [Credits](#credits)), with procedural textures, dynamic lighting and a top-down / POV / floor camera.

---

## Playing with friends

1. One player clicks **CREATE ROOM** → gets a 5-letter room code and an invite link.
2. Friends click **JOIN ROOM**, type the code, or just open the invite link (`…/roach-spy-panic/?room=CODE`).
3. Up to 6 roaches fit in a room; the host can add or remove CPU roaches to fill empty spots.
4. The host picks rounds (1 / 3 / 5) and Seekers per round (Auto / 1 / 2), then hits **START GAME**.
5. Each round the roles rotate, scores carry over, and recaps sync for everyone. Between rounds the next one starts automatically — and when the match ends, the host can **PLAY AGAIN** to return everyone to the lobby.

**Under the hood:** the host browser runs the authoritative 30 Hz simulation, guests send inputs at 20 Hz, and snapshots stream back at 15 Hz with client-side interpolation. Role information for other players is never sent during the search phase, so nobody can peek at who's who. Connections are peer-to-peer WebRTC (via PeerJS) with a simple WebSocket broker for signalling — no game server or database.

> Note: online play uses the free public PeerJS signalling cloud. A strict corporate firewall that blocks WebRTC may prevent joining rooms; solo, tutorial and local play always work.

---

## Tech stack

- **[Three.js](https://threejs.org/)** for WebGL rendering, with **three-mesh-bvh** for fast floor/wall collision on the GLB arenas
- **Vanilla ES modules + [Vite](https://vite.dev/)** — no framework
- **[PeerJS](https://peerjs.com/)** for the peer-to-peer rooms
- **Web Audio API** for all music and sound effects, synthesized in code ([`src/audio.js`](src/audio.js))
- **Canvas 2D** for the recap replay ([`src/replay.js`](src/replay.js))
- **@fontsource** fonts (Luckiest Guy + Nunito), self-hosted
- **Playwright** for the end-to-end smoke suite, **node:test** for the simulation unit tests

### Project layout

```
index.html              markup for all screens, HUD and modals
src/
  main.js               orchestrator: local sessions, host/guest networking, input, endings
  sim.js                deterministic game rules (Game/Match): roles, crumbs, power-ups, dangers, replay
  physics.js            roach movement, wall climbing, fly burst, collision helpers
  config.js             tunables, arenas, power-ups, quips, tutorial text
  render.js             Three.js scene, GLB arenas, characters, cameras, endings
  props.js              procedural props: slipper, spray can, prison, rope, crumbs, pickups
  assets.js             GLB loader with byte-progress reporting
  audio.js              synthesized music + SFX engine
  net.js                PeerJS host/guest transport with reconnect handling
  replay.js             top-down canvas replay renderer + player
  ui.js                 HUD, menus, lobby, recap, toasts, modals
  icons.js / styles.css styling and hand-drawn SVG icons
public/
  models/               GLB arena, roach and prop models
  credits.txt           model attributions (CC BY 4.0)
tests/
  sim.test.mjs          26 rule/scoring/networking-independent unit tests
  e2e-smoke.mjs         36-step Playwright smoke suite (desktop, mobile, online)
```

---

## Run it locally

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # production build → dist/
npm run preview   # serve the production build → http://localhost:4173
```

### Tests

```bash
# 26 unit tests for the simulation (roles, scoring, crumbs, power-ups, dangers, replay data)
node --test tests/sim.test.mjs

# 36-step browser smoke suite — needs the preview server running on :4173
npm run preview
node tests/e2e-smoke.mjs
```

The smoke suite drives real Chromium pages through desktop, touch-mobile and two-browser online sessions:

- boot / byte-progress loading / 3D menu preview, nickname persistence, settings persistence (mute, music, quality, sensitivity)
- how-to-play and credits modals
- solo match: movement, fly burst + cooldown, wrong accusation (−10s, guess spent, cooldown), camera cycling, pause/resume, forced timeout → 3D ending → recap, animated replay (pause/play/restart), role rotation across 3 rounds with carried scores, hider wrong-unmask cooldown, final standings + champion, PLAY AGAIN reset
- 20s tutorial: 5 NPCs, tutorial card, skip, full run → TRAINING DONE recap → replay
- mobile (390×844 touch): no horizontal overflow, controls in viewport, joystick/canvas-drag/FLY, landscape HUD, pause/leave
- online (two separate Chromium instances): room create, CPU add/remove, deep-link join `?room=CODE`, guest input + fly sync, wrong accusation penalty synced to the guest, synced endings + recaps, NEXT ROUND with flipped roles, host closing the room kicks the guest with a toast

Latest local run: **26/26 unit tests**, **36/36 e2e steps**, **0 page errors, 0 console errors, 0 failed requests**.

> For the e2e suite, if Playwright's bundled Chromium isn't installed yet run `npx playwright install chromium`. The suite uses software WebGL in headless mode, so cinematic-heavy steps run much slower than real time — timeouts are generous on purpose.

---

## Deployment

The site is a static build hosted on **GitHub Pages**:

- `main` holds the source.
- `gh-pages` holds the production build (`dist/`), served at **https://ahmad15earn.github.io/roach-spy-panic/**.
- Vite's `base: './'` keeps assets relative, so the same build works from any sub-path or host.

---

## Credits

3D models are CC BY 4.0 — see [`public/credits.txt`](public/credits.txt) for the full list (Cockroach by CK, Bookshelf by Idmenthal, Dusty Bookshelfs by Meanphrog, Rope by xenosmashgames, The Bathroom (Free) by Evan, The Upper Vestibule by The Hallwyl Museum, Tunnel by samixalam, Render Scene for Blender by Najeeb Baloch). Everything else — code, procedural textures, UI, music and sound effects — is original to this project.
