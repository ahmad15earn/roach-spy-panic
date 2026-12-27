// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — shared game configuration
// ---------------------------------------------------------------------------

export const GAME_TITLE = 'Roach Spy: PANIC!';
export const PROTOCOL_PREFIX = 'roachspypanic-v1-';
export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;
export const NPC_COUNT = 9;
export const ROUND_TIME = 90;
export const DEFAULT_ROUNDS = 3;
export const INTERMISSION = 14; // seconds of cinematic + recap before auto next round
export const CINEMATIC_END = 6.0; // local seconds until recap appears automatically
export const CINEMATIC_FINAL = 6.5; // host switches to phase 'final' after this

export const SIM_DT = 1 / 30; // host simulation step
export const SNAPSHOT_HZ = 15; // host -> guests state rate
export const INPUT_HZ = 20; // guests -> host input rate

export const SPEED_SEARCH = 2.0;
export const SPEED_HIDER_CHASE = 2.8;
export const SPEED_SEEKER_CHASE = 3.3;
export const CATCH_DIST = 0.8;

export const MAX_GUESSES = 3;
export const SEEKER_PENALTY_TIME = 10;
export const SEEKER_COOLDOWN = 5;
export const HIDER_COOLDOWN = 12;

export const MISSION_CRUMBS = 3;
export const CRUMB_COUNT = 8;
export const CRUMB_RESPAWN = 2.4;
export const PICKUP_MAX = 4;
export const PICKUP_SPAWN_EVERY = 9;

export const DANGER_SCHEDULE = [
  { at: 27, type: 'slipper', warn: 1.85, active: 0.65 },
  { at: 59, type: 'spray', warn: 1.7, active: 4.6 },
];
export const SLIPPER_RADIUS = 1.38;
export const SPRAY_RADIUS = 1.42;
export const SPRAY_SPEED = 0.62;
export const SPRAY_TRAVEL = 2.7;
export const STINK_RADIUS = 2.35;
export const STINK_DURATION = 4.6;
export const INVIS_DURATION = 4.0;
export const SPEED_DURATION = 5.0;
export const SPEED_MULT = 1.45;
export const DECOY_LIFETIME = 6.0;
export const LAST15 = 15;

export const POWERUP_ORDER = ['speed', 'invis', 'decoy', 'stink'];
export const POWERUPS = {
  speed: {
    id: 'speed', name: 'Turbo Legs', short: 'TURBO', icon: 'bolt', color: '#ffc42e',
    desc: 'Zoom at 1.45× speed for 5 seconds.',
  },
  invis: {
    id: 'invis', name: 'Ghost Shell', short: 'GHOST', icon: 'ghost', color: '#b28bff',
    desc: 'Turn see-through for 4 seconds. Can’t be accused while ghostly.',
  },
  decoy: {
    id: 'decoy', name: 'Decoy Roach', short: 'DECOY', icon: 'decoy', color: '#38d6ff',
    desc: 'Pop out a fake roach to confuse seekers and bots.',
  },
  stink: {
    id: 'stink', name: 'Stink Cloud', short: 'STINK', icon: 'stink', color: '#8dff4f',
    desc: 'A foul green cloud slows pursuers and blocks grabs.',
  },
};

export const MODEL_BYTES = {
  cockroach: 105840,
  rope: 116264,
  bookshelf: 444108,
  dusty_bookshelfs: 333016,
  Ceiling_tunnel_: 139248,
  the_bathroom_free: 4546568,
  the_upper_vestibule: 2491456,
  tunnel: 6638288,
};

export const MAP_ORDER = ['bathroom', 'hall', 'tunnel', 'library'];
export const MAPS = {
  bathroom: {
    id: 'bathroom',
    name: 'Bathroom',
    glyph: '🛁',
    sub: 'Soapy tiles. Slippery secrets.',
    model: 'the_bathroom_free',
    scale: 2.4,
    halfW: 6.5,
    halfD: 7,
    center: [4.7, 3.2],
    bg: 0x102a2c,
    accent: '#37d6c0',
    cameraYaw: Math.PI,
    tags: ['Medium', '2 dangers'],
  },
  hall: {
    id: 'hall',
    name: 'Old Hall',
    glyph: '🕰️',
    sub: 'Fancy rugs. Creaky floorboards.',
    model: 'the_upper_vestibule',
    scale: 1.3,
    halfW: 5,
    halfD: 3.8,
    centerOffset: [-0.4, -1.15],
    bg: 0x2b1710,
    accent: '#ffb52e',
    cameraYaw: Math.PI,
    tags: ['Compact', 'Pure chaos'],
  },
  tunnel: {
    id: 'tunnel',
    name: 'Tunnel',
    glyph: '🚇',
    sub: 'Long, dark and zero privacy.',
    model: 'tunnel',
    scale: 1.7,
    halfW: 11,
    halfD: 1.3,
    bg: 0x0d1518,
    accent: '#7fe3ff',
    cameraYaw: Math.PI / 2,
    tags: ['Long', 'No hiding spots'],
  },
  library: {
    id: 'library',
    name: 'Old Library',
    glyph: '📚',
    sub: 'Dusty shelves and crunchy crumbs.',
    model: null,
    scale: 1,
    halfW: 8,
    halfD: 6,
    bg: 0x1a1320,
    accent: '#d59cff',
    cameraYaw: Math.PI,
    tags: ['Big', 'Bookshelf mazes'],
  },
};

/** Models needed to enter a given map. */
export function modelsForMap(mapId) {
  const core = ['cockroach', 'rope'];
  if (mapId === 'library') return [...core, 'bookshelf', 'dusty_bookshelfs'];
  const m = MAPS[mapId]?.model;
  return m ? [...core, m] : core;
}

export const CAMERA_VIEWS = ['floor', 'pov', 'top'];
export const VIEW_LABELS = { floor: 'FLOOR', pov: 'POV', top: 'TOP' };
export const DEFAULT_SETTINGS = {
  mute: false,
  volume: 0.8,
  sensitivity: 1.0,
  quality: 'auto',
  music: true,
};
export const SETTINGS_KEY = 'roachspy-panic:settings:v1';
export const PROFILE_KEY = 'roachspy-panic:profile:v1';

export const RANDOM_NAMES = [
  'Sneaky Rani', 'Chotu Don', 'Lakhan Bug', 'Mama Roach', 'Agent Antenna',
  'Biryani Boss', 'Dadu Ninja', 'Khufia Kaku', 'Rani Ribbon', 'Tiny Terror',
  'Golmaal Gul', 'Slipper Dodger', 'Crumbs Roy', 'Misti Mandi', 'Bhoot Poka',
];

export const NPC_NAMES = [
  'Gary', 'Sheila', 'Moti', 'Bhabhi', 'Chintu', 'Dadu', 'Lallu', 'Pinky', 'Bunty',
];

export const QUIPS_WRONG_NPC = [
  'He literally pays rent here. −10s!',
  'That’s a professional NPC. Embarrassing. −10s!',
  'My grandma walks more suspiciously than that. −10s!',
  'Certified 100% organic, free-range nobody. −10s!',
  'You just accused a background character. −10s!',
  'That roach has an alibi and a loyalty card. −10s!',
];

export const QUIPS_WRONG_SEEKER = [
  'That’s your fellow Seeker, you absolute walnut! −10s!',
  'You just accused your own teammate. Team meeting at 5. −10s!',
  'Friendly fire! The Hiders are laughing so hard right now. −10s!',
  'Bold strategy: accuse the person on YOUR team. −10s!',
];

export const QUIPS_WRONG_HIDER = [
  'That was just a humble NPC. 12s sniff cooldown!',
  'Wrong bug, detective. Your whiskers need glasses. 12s cooldown!',
  'You sniffed a regular roach. It wants an apology. 12s cooldown!',
  'Not the spy! Now sit in the corner for 12 seconds.',
];

export const QUIPS_WRONG_HIDER_SELF = [
  'That was your fellow Hider! Awkward. 12s cooldown!',
  'You just unmasked your own teammate. Smooth. 12s cooldown!',
];

export const QUIPS_CATCH = [
  'SQUEAK! Off to roach jail!',
  'Gotcha! That’ll leave a mark on the floor.',
  'Nabbed! The slipper sends its regards.',
  'Pinched! Somebody call a tiny ambulance.',
];

export const QUIPS_MISSION = [
  'Crumb mission complete! +1 point.',
  'Three crumbs, zero manners. +1 point!',
  'Snack secured! +1 point for the snack goblin.',
];

export const LOADING_TIPS = [
  'NPC roaches eat crumbs too. Watch who chews like a human.',
  'A wrong accusation costs 10 seconds and a bit of dignity.',
  'Seekers get 3 guesses. Hiders can unmask a spy — but a miss costs 12s.',
  'When the slipper drops, everybody runs. Blend in or get flattened.',
  'Ghost Shell makes you un-accusable, but not un-catchable.',
  'Stink clouds block grabs and slow down chasers. Use them to escape.',
  'The last 15 seconds go double-time. So does the music.',
  'Eat 3 crumbs as a Hider for a sneaky bonus point.',
];

export const TUTORIAL_STEPS = [
  {
    n: 1, icon: 'gamepad', title: 'Move like a roach',
    text: 'Use WASD / arrows or the left joystick to scuttle. Push against walls to climb them.',
  },
  {
    n: 2, icon: 'camera', title: 'Look around',
    text: 'Drag anywhere to look. Press V or tap VIEW to switch FLOOR, POV and TOP camera.',
  },
  {
    n: 3, icon: 'bolt', title: 'Fly & blend in',
    text: 'Tap FLY (Space) for a burst of speed. NPCs never fly — use it only when it’s worth the attention.',
  },
  {
    n: 4, icon: 'crumb', title: 'Munch 3 crumbs',
    text: 'Hiders: roll over glowing crumbs to eat them. Three crumbs = +1 point. Don’t get caught snacking.',
  },
  {
    n: 5, icon: 'eye', title: 'Accuse carefully',
    text: 'Tap a roach, then hit ACCUSE (F). Seekers get 3 guesses. A wrong guess costs 10 seconds!',
  },
];

export const TUTORIAL_SECONDS = 20;

export function getSeekerCount(n, setting) {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  if (setting === '1' || setting === 1) return 1;
  if (setting === '2' || setting === 2) return Math.min(2, n - 1);
  // auto
  return n >= 4 ? 2 : 1;
}

/** Deterministic rotating role assignment so roles swap every round. */
export function assignRoles(players, round, setting, startShift = 0) {
  const n = players.length;
  const s = getSeekerCount(n, setting);
  const offset = ((round - 1) * s + startShift) % Math.max(1, n);
  const seekers = new Set();
  for (let i = 0; i < s; i++) {
    seekers.add(players[(offset + i) % n].id);
  }
  const roles = {};
  for (const p of players) roles[p.id] = seekers.has(p.id) ? 'seeker' : 'hider';
  return roles;
}

export function teamOf(role) {
  return role === 'seeker' ? 'Seekers' : 'Hiders';
}

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function randomOf(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function generateRoomCode(rng = Math.random) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) out += chars[Math.floor(rng() * chars.length)];
  return out;
}

export function sanitizeName(raw, fallback = 'Mystery Roach') {
  let s = String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().replace(/\s+/g, ' ');
  if (!s) s = fallback;
  return s.slice(0, 14);
}

export function formatTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
