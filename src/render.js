// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — Three.js stage: maps, roaches, props, cameras, cinematics
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { assets, fitModel } from './assets.js';
import { CollisionWorld, extractCollisionTriangles } from './physics.js';
import { MAPS, CAMERA_VIEWS, MAX_PLAYERS, NPC_COUNT, POWERUP_ORDER, DANGER_SCHEDULE, SPRAY_RADIUS, STINK_RADIUS } from './config.js';
import {
  POWERUP_COLORS, createRingMesh, createBlobShadow, createSadFaceSprite,
  createSlipper, createSprayCan, createPrison, createFloorMarker,
  createPickupMesh, createCrumbMesh, RopeRig,
} from './props.js';

// Actor flag bits (mirrors sim.js snapshot flags)
const FL_MOVING = 1, FL_FLYING = 2, FL_INVIS = 4, FL_SPECIAL = 8,
  FL_CAUGHT = 16, FL_STUNNED = 32, FL_CLIMB = 64, FL_POWER = 128;

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const lerpAngle = (a, b, t) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
};

const GHOST_TINT = new THREE.Color(0xb28bff);
const GHOST_EMISSIVE = new THREE.Color(0x6a3cff);
const CONFETTI = [0xffb52e, 0xff5a4f, 0x9dff5a, 0x38d6ff, 0xb28bff, 0xffe066];

// Preview camera framing per arena: yaw offset/fixed yaw, distance, height, look target
const PREVIEW_CAMS = {
  bathroom: { yaw: 2.72, dist: 10.6, height: 4.0, tx: 0, ty: 0.35, tz: 0, sway: 0.22, drift: 0.018 },
  hall: { yaw: 2.3, dist: 8.6, height: 3.6, tx: 0, ty: 0.3, tz: 0, sway: 0.2, drift: 0.02 },
  tunnel: { yaw: 1.2, dist: 9.4, height: 2.6, tx: 0, ty: 0.25, tz: 0, sway: 0.1, drift: 0.008 },
  library: { yaw: 2.52, dist: 11.4, height: 4.7, tx: 0, ty: 0.2, tz: 0, sway: 0.24, drift: 0.016 },
};

// ---------------------------------------------------------------------------
// Tiny procedural canvas textures for the library arena
// ---------------------------------------------------------------------------
function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  draw(x, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

function makeWoodTexture() {
  return canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#3a2218'; x.fillRect(0, 0, w, h);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * h, bh = h / rows;
      const shift = (r % 2) * 130;
      for (let c = -1; c < 3; c++) {
        const bx = shift + c * 260;
        x.fillStyle = ['#46291c', '#3f2419', '#4d2e20', '#372018'][(r + c + 8) % 4];
        x.fillRect(bx + 2, y + 2, 256, bh - 4);
        x.strokeStyle = 'rgba(12,6,4,.8)'; x.lineWidth = 3;
        x.strokeRect(bx + 2, y + 2, 256, bh - 4);
        for (let g = 0; g < 4; g++) {
          x.strokeStyle = 'rgba(20,10,6,.28)'; x.lineWidth = 1.4;
          const gy = y + 8 + g * (bh / 5) + ((r * 7 + c * 3 + g) % 5);
          x.beginPath(); x.moveTo(bx + 14, gy); x.bezierCurveTo(bx + 80, gy - 3, bx + 170, gy + 3, bx + 244, gy); x.stroke();
        }
      }
    }
    const v = x.createRadialGradient(w / 2, h / 2, 80, w / 2, h / 2, 360);
    v.addColorStop(0, 'rgba(255,190,110,.14)'); v.addColorStop(1, 'rgba(0,0,0,.34)');
    x.fillStyle = v; x.fillRect(0, 0, w, h);
  }, 3, 2.4);
}

function makeWallpaperTexture() {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#2c1d2e'; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,210,140,.07)';
    for (let i = 0; i < 8; i++) x.fillRect(i * 32, 0, 12, h);
    x.strokeStyle = 'rgba(230,170,90,.3)'; x.lineWidth = 2.5;
    for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
      const cx = gx * 64 + 32 + (gy % 2) * 0, cy = gy * 64 + 32;
      x.beginPath(); x.moveTo(cx, cy - 15); x.lineTo(cx + 11, cy); x.lineTo(cx, cy + 15); x.lineTo(cx - 11, cy); x.closePath(); x.stroke();
    }
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, w, 20);
  }, 4, 1);
}

function makeRugTexture() {
  return canvasTex(512, 320, (x, w, h) => {
    x.fillStyle = '#4a2b3f'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#e0a038'; x.lineWidth = 16; x.strokeRect(16, 16, w - 32, h - 32);
    x.strokeStyle = '#8f1d2e'; x.lineWidth = 8; x.strokeRect(38, 38, w - 76, h - 76);
    x.strokeStyle = 'rgba(255,214,130,.45)'; x.lineWidth = 3; x.strokeRect(52, 52, w - 104, h - 104);
    x.fillStyle = 'rgba(255,196,99,.22)';
    for (let i = 0; i < 6; i++) {
      const cx = 110 + i * 58, cy = h / 2 + (i % 2 ? 28 : -28);
      x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4); x.fillRect(-14, -14, 28, 28); x.restore();
    }
    x.fillStyle = '#e0a038';
    x.beginPath(); x.arc(w / 2, h / 2, 30, 0, TAU); x.fill();
    x.fillStyle = '#4a2b3f'; x.beginPath(); x.arc(w / 2, h / 2, 17, 0, TAU); x.fill();
    x.fillStyle = '#e0a038'; x.beginPath(); x.arc(w / 2, h / 2, 7, 0, TAU); x.fill();
  }, 1, 1);
}

let _cloudTex = null;
function cloudBlobTexture() {
  if (_cloudTex) return _cloudTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU, rr = i === 0 ? 0 : 22 + (i % 3) * 6;
    const cx = 64 + Math.cos(a) * rr, cy = 64 + Math.sin(a) * rr;
    const r = 24 + (i % 2) * 9;
    const g = x.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,.55)');
    g.addColorStop(0.55, 'rgba(255,255,255,.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill();
  }
  _cloudTex = new THREE.CanvasTexture(c);
  _cloudTex.colorSpace = THREE.SRGBColorSpace;
  return _cloudTex;
}

// ===========================================================================
export class GameRenderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.coarse = coarse;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: !coarse && (window.devicePixelRatio || 1) < 2.5,
      powerPreference: 'high-performance', alpha: false, stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = false;
    this.renderer.info.autoReset = true;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1718);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 220);
    this.camera.position.set(0, 4, 9);

    this.hemi = new THREE.HemisphereLight(0xfff4e6, 0x556655, 2.2);
    this.scene.add(this.hemi);
    this.dirLight = new THREE.DirectionalLight(0xfff1dd, 1.65);
    this.dirLight.position.set(3, 10, 5);
    this.scene.add(this.dirLight);
    this.stageLight = new THREE.PointLight(0xffc26b, 0, 18, 2);
    this.stageLight.position.set(0, 3, 0);
    this.scene.add(this.stageLight);

    this.mapGroup = new THREE.Group(); this.mapGroup.name = 'map';
    this.worldGroup = new THREE.Group(); this.worldGroup.name = 'world';
    this.previewGroup = new THREE.Group(); this.previewGroup.name = 'preview';
    this.scene.add(this.mapGroup, this.worldGroup, this.previewGroup);
    this.worldGroup.visible = false;

    // camera state
    this.mode = 'none'; // 'preview' | 'match'
    this.mapId = null;
    this.world = null;
    this.camView = 'floor';
    this.camYaw = Math.PI;
    this.camPitch = 0.32;
    this.camDist = 2.6;
    this.fov = 55;
    this.lookSens = 1.0;
    this.shakeT = 0; this.shakeDur = 0; this.shakeAmp = 0;
    this.topPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 2.45);
    this._ray = new THREE.Raycaster();
    this._v1 = new THREE.Vector3(); this._v2 = new THREE.Vector3(); this._v3 = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._rect = { left: 0, top: 0, width: 1, height: 1 };
    this._camTarget = new THREE.Vector3(0, 0.35, 0);

    // match state containers
    this.players = new Map(); this.npcs = new Map(); this.decoys = new Map();
    this.crumbs = new Map(); this.pickups = new Map(); this.clouds = new Map();
    this._prevPickupIds = new Set(); this._prevCrumbActive = new Map();
    this.youId = null; this.targetId = null; this.view = null;
    this.ending = null;
    this._prevDanger = null;
    this._preview = null;
    this._mapToken = 0;
    this._pmax = 240;
    this.particles = [];
    this._initParticles();
    this._initWorldProps();
    this.setQuality('auto');
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
    this.resize();
  }

  // ------------------------------------------------------------- quality/resize
  setQuality(q) {
    this.quality = q || 'auto';
    const dpr = window.devicePixelRatio || 1;
    let pr;
    if (this.quality === 'low') pr = Math.min(dpr, 0.9);
    else if (this.quality === 'medium') pr = Math.min(dpr, 1.25);
    else if (this.quality === 'high') pr = Math.min(dpr, 2);
    else pr = Math.min(dpr, this.coarse ? 1.25 : 1.75);
    this.pixelRatio = pr;
    this.particleBudget = this.quality === 'low' ? 0.45 : this.quality === 'auto' && this.coarse ? 0.7 : 1;
    this.renderer.setPixelRatio(pr);
    this.resize();
  }
  resize() {
    const w = window.innerWidth || 1280, h = window.innerHeight || 720;
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  setLookSensitivity(v) { this.lookSens = clamp(Number(v) || 1, 0.2, 3); }

  // ------------------------------------------------------------- particles
  _initParticles() {
    const geo = new THREE.BufferGeometry();
    this.pPos = new Float32Array(this._pmax * 3);
    this.pCol = new Float32Array(this._pmax * 3);
    for (let i = 0; i < this._pmax; i++) this.pPos[i * 3 + 1] = -999;
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    geo.setDrawRange(0, this._pmax);
    this.pGeo = geo;
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.085, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.worldGroup.add(this.points);
    this._tmpColor = new THREE.Color();
  }
  emitParticles(x, y, z, color, count, speed = 1.6, up = 1.2, gravity = 3, life = 0.8) {
    const n = Math.max(1, Math.round(count * (this.particleBudget ?? 1)));
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= this._pmax) this.particles.shift();
      const a = Math.random() * TAU, sp = speed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.25, y: y + Math.random() * 0.15, z: z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(a) * sp, vy: up * (0.3 + Math.random() * 0.8), vz: Math.sin(a) * sp,
        g: gravity, life: life * (0.6 + Math.random() * 0.6), t: 0, color,
      });
    }
  }
  emitConfetti() {
    const pal = CONFETTI;
    for (let i = 0; i < 22; i++) {
      if (this.particles.length >= this._pmax) this.particles.shift();
      const a = Math.random() * TAU, sp = 1.2 + Math.random() * 2.6;
      this.particles.push({
        x: (Math.random() - 0.5) * 8, y: 3.2 + Math.random() * 1.2, z: (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * sp * 0.4, vy: 0.2 + Math.random() * 1.0, vz: Math.sin(a) * sp * 0.4,
        g: 2.1, life: 2.2 + Math.random() * 1.2, t: 0, color: pal[i % pal.length],
      });
    }
  }
  _updateParticles(dt) {
    const pos = this.pPos, col = this.pCol, c = this._tmpColor;
    let n = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      if (p.t >= p.life) { this.particles.splice(i, 1); continue; }
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
    }
    for (let i = 0; i < this._pmax; i++) {
      const o = i * 3;
      if (i < this.particles.length) {
        const p = this.particles[i];
        pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z;
        c.set(p.color);
        const fade = Math.min(1, (p.life - p.t) / 0.35);
        col[o] = c.r * fade; col[o + 1] = c.g * fade; col[o + 2] = c.b * fade;
        n++;
      } else {
        pos[o + 1] = -999; col[o] = col[o + 1] = col[o + 2] = 0;
      }
    }
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.color.needsUpdate = true;
    void n;
  }

  // ------------------------------------------------------------- match visuals
  _initWorldProps() {
    const wg = this.worldGroup;
    this.ownRing = createRingMesh(0x9dff5a, 0.34, 0.47, 0.85);
    this.ownRing.visible = false;
    wg.add(this.ownRing);
    this.targetRing = createRingMesh(0xffb52e, 0.5, 0.6, 0.95);
    this.targetRing.visible = false;
    wg.add(this.targetRing);

    this.sadFace = createSadFaceSprite();
    wg.add(this.sadFace);
    this.slipper = createSlipper();
    this.slipper.visible = false;
    wg.add(this.slipper);
    this.sprayCan = createSprayCan();
    this.sprayCan.visible = false;
    wg.add(this.sprayCan);
    this.markers = { slipper: createFloorMarker('slipper'), spray: createFloorMarker('spray') };
    wg.add(this.markers.slipper, this.markers.spray);

    this.prison = createPrison();
    this.prison.visible = false;
    wg.add(this.prison);
    this.rope = null;
    this._ropeAnchor = new THREE.Object3D();
    wg.add(this._ropeAnchor);

    const mistTex = cloudBlobTexture();
    this._sprayPuffMat = new THREE.SpriteMaterial({
      map: mistTex, color: 0x9dff5a, transparent: true, opacity: 0.42, depthWrite: false,
    });
    this.sprayPuffs = [];
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(this._sprayPuffMat);
      s.visible = false; s.renderOrder = 6;
      wg.add(s);
      this.sprayPuffs.push(s);
    }
    this._mistTex = mistTex;
    this._dangerPhase = null;
    this._slipperY = 6.5;
  }

  _ensureRope() {
    if (this.rope) return this.rope;
    const tex = assets.getRopeTexture ? assets.getRopeTexture() : null;
    const mat = new THREE.MeshStandardMaterial({
      map: tex || null, color: tex ? 0xffffff : 0xb58a5a, roughness: 0.9,
    });
    this.rope = new RopeRig(mat, { segments: 36, wrapCount: 24, radius: 0.03 });
    this.worldGroup.add(this.rope.group);
    this.rope.setVisible(false);
    return this.rope;
  }

  /** Clone the roach GLB, give it private materials, animation mixer and shadow. */
  _makeRoach(parent) {
    const root = new THREE.Group();
    const src = assets.cloneScene('cockroach');
    const body = fitModel(src, 0.82);
    const mats = [];
    body.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const isArr = Array.isArray(o.material);
      const cloned = (isArr ? o.material : [o.material]).map((m) => {
        if (!m) return m;
        const c = m.clone();
        mats.push({
          mat: c,
          color: c.color ? c.color.clone() : null,
          emissive: c.emissive ? c.emissive.clone() : null,
          emissiveIntensity: c.emissiveIntensity ?? 1,
          transparent: !!c.transparent, opacity: c.opacity ?? 1,
          depthWrite: c.depthWrite !== false,
        });
        return c;
      });
      o.material = isArr ? cloned : cloned[0];
    });
    root.add(body);
    parent.add(root);

    const gltf = assets.get('cockroach');
    const mixer = new THREE.AnimationMixer(src);
    let action = null;
    if (gltf && gltf.animations && gltf.animations[0]) {
      action = mixer.clipAction(gltf.animations[0]);
      action.play();
      action.time = Math.random() * 2;
    }
    const shadow = createBlobShadow();
    parent.add(shadow);
    return {
      root, body, mats, mixer, action, shadow,
      ghostMode: -1, init: false, x: 0, y: 0, z: 0, yaw: 0, tilt: 0,
      tx: 0, ty: 0, tz: 0, tyaw: 0, flags: 0,
      phase: Math.random() * TAU,
    };
  }

  _disposeRoach(e) {
    e.root.removeFromParent();
    e.shadow.removeFromParent();
    for (const r of e.mats) {
      try { r.mat.dispose(); } catch { /* ignore */ }
    }
    if (e.mixer) {
      try { e.mixer.stopAllAction(); e.mixer.uncacheRoot(e.mixer.getRoot()); } catch { /* ignore */ }
    }
  }

  /** mode: 0 solid, 1 own ghost (translucent violet), 2 hidden (invisible / caught). */
  _setGhost(e, mode) {
    if (e.ghostMode === mode) return;
    e.ghostMode = mode;
    e.root.visible = mode !== 2;
    e.shadow.visible = mode !== 2;
    const ghost = mode === 1;
    for (const r of e.mats) {
      const m = r.mat;
      if (ghost) {
        if (m.color && r.color) m.color.copy(r.color).lerp(GHOST_TINT, 0.7);
        if (m.emissive) { m.emissive.copy(GHOST_EMISSIVE); m.emissiveIntensity = 0.9; }
        m.transparent = true; m.opacity = 0.45; m.depthWrite = false;
      } else {
        if (m.color && r.color) m.color.copy(r.color);
        if (m.emissive && r.emissive) { m.emissive.copy(r.emissive); m.emissiveIntensity = r.emissiveIntensity; }
        m.transparent = r.transparent; m.opacity = r.opacity; m.depthWrite = r.depthWrite;
      }
      m.needsUpdate = true;
    }
  }

  _updateRoach(e, dt, time) {
    const k = e.init ? damp(16, dt) : 1;
    const ky = e.init ? damp(12, dt) : 1;
    e.x += (e.tx - e.x) * k;
    e.z += (e.tz - e.z) * k;
    e.y += (e.ty - e.y) * ky;
    e.yaw = e.init ? lerpAngle(e.yaw, e.tyaw, damp(15, dt)) : e.tyaw;
    e.init = true;
    if (e.ghostMode === 2) return;

    const flags = e.flags;
    const moving = !!(flags & FL_MOVING);
    const climb = !!(flags & FL_CLIMB);
    const stunned = !!(flags & FL_STUNNED);
    const munch = !!(flags & FL_SPECIAL);
    const flying = !!(flags & FL_FLYING) || (e.y > 0.5 && !climb && !stunned);
    const wob = stunned ? Math.sin(time * 28 + e.phase) : 0;
    const bob = flying ? Math.sin(time * 16 + e.phase) * 0.05 : 0;
    const lift = e.root.userData.lift || 0;
    e.root.position.set(
      e.x + wob * 0.05,
      e.y + bob + lift + (stunned ? Math.abs(Math.sin(time * 14 + e.phase)) * 0.03 : 0),
      e.z + (stunned ? Math.cos(time * 26 + e.phase) * 0.05 : 0),
    );
    e.root.rotation.y = e.yaw;

    const tiltTarget = climb ? -1.08 : flying ? 0.15 : 0;
    const step = dt > 0 ? damp(12, dt) : 1;
    e.tilt += (tiltTarget - e.tilt) * step;
    e.body.rotation.set(
      e.tilt + (stunned ? Math.sin(time * 24 + e.phase) * 0.16 : 0),
      0,
      stunned ? wob * 0.38 : 0,
    );
    const sy = stunned ? 0.78 : munch ? 1 + Math.sin(time * 26 + e.phase) * 0.06 : 1;
    e.body.scale.set(1, sy, 1);

    if (e.action) {
      let ts = 0.35;
      if (stunned) ts = 0.06;
      else if (flying) ts = 6.5;
      else if (munch) ts = 3.1;
      else if (moving || climb) ts = 2.4;
      e.action.timeScale = ts;
      e.mixer.update(dt);
    }

    const sc = clamp(1 - e.y * 0.34, 0.3, 1) * (stunned ? 1.12 : 1);
    e.shadow.visible = true;
    e.shadow.position.set(e.x, 0.028, e.z);
    e.shadow.scale.set(sc, sc, 1);
    e.shadow.material.opacity = 0.3 * (climb || flying ? 0.55 : 1);
  }

  _disposeOwnedTree(root) {
    root.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
  }
  _clearMapGroup() {
    for (const child of [...this.mapGroup.children]) {
      if (child.userData && child.userData.owned) this._disposeOwnedTree(child);
      this.mapGroup.remove(child);
    }
    this.world = null;
  }

  // ------------------------------------------------------------- library arena
  _buildLibrary() {
    const cfg = MAPS.library, W = cfg.halfW, D = cfg.halfD, H = 3.4;
    const g = new THREE.Group();
    g.name = 'library';
    g.userData.owned = true;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 2, D * 2),
      new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.82, metalness: 0.02 }),
    );
    floor.rotation.x = -Math.PI / 2;
    g.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ map: makeWallpaperTexture(), side: THREE.DoubleSide, roughness: 0.92 });
    const mkWall = (w, h, x, y, z, ry) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
      m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m;
    };
    mkWall(W * 2, H, 0, H / 2, -D - 0.06, 0);
    mkWall(W * 2, H, 0, H / 2, D + 0.06, Math.PI);
    mkWall(D * 2, H, -W - 0.06, H / 2, 0, Math.PI / 2);
    mkWall(D * 2, H, W + 0.06, H / 2, 0, -Math.PI / 2);
    // ceiling + baseboards
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, D * 2), new THREE.MeshStandardMaterial({ color: 0x1d131c, roughness: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = H; g.add(ceil);
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x2b1811, roughness: 0.85 });
    for (const sz of [-1, 1]) {
      const tb = new THREE.Mesh(new THREE.BoxGeometry(W * 2, 0.24, 0.1), trimMat);
      tb.position.set(0, 0.12, sz * (D + 0.01)); g.add(tb);
    }
    for (const sx of [-1, 1]) {
      const tb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, D * 2), trimMat);
      tb.position.set(sx * (W + 0.01), 0.12, 0); g.add(tb);
    }

    // rug
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 4.8),
      new THREE.MeshStandardMaterial({ map: makeRugTexture(), roughness: 0.96 }),
    );
    rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.015, 0.15); g.add(rug);

    // bookshelves
    const spots = [
      [-4, -2.5], [4, 2], [-3, 3], [3, -3], [0, 0],
      [-6, -5.38], [-2, -5.38], [2, -5.38], [6, -5.38],
    ];
    const boxes = [];
    for (const [px, pz] of spots) {
      const name = px > 0 ? 'dusty_bookshelfs' : 'bookshelf';
      const raw = assets.cloneScene(name);
      const tile = fitModel(raw, 2.0);
      let bb = new THREE.Box3().setFromObject(tile);
      let sz = bb.getSize(new THREE.Vector3());
      if (sz.z > sz.x) tile.rotation.y = Math.PI / 2; // keep the wide side along X
      tile.position.set(px, 0, pz);
      g.add(tile);
      tile.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(tile);
      sz = bb.getSize(new THREE.Vector3());
      const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
      boxes.push({ x: cx, z: cz, hx: Math.max(0.3, sz.x / 2 - 0.06), hz: Math.max(0.3, sz.z / 2 - 0.06), h: Math.min(2.4, sz.y) });
    }

    // hanging lamps + warm point lights
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x15100e, roughness: 0.8 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe3a6 });
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0x8f1d19, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x5a2208, emissiveIntensity: 0.35 });
    const lampSpots = [[-3.7, 2.3], [3.7, -1.4], [0, 0.2]];
    for (const [lx, lz] of lampSpots) {
      const ly = 2.62;
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, H - ly, 5), cordMat);
      cord.position.set(lx, ly + (H - ly) / 2, lz); g.add(cord);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 14, 1, true), shadeMat);
      shade.position.set(lx, ly, lz); g.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), bulbMat);
      bulb.position.set(lx, ly - 0.08, lz); g.add(bulb);
      const pl = new THREE.PointLight(0xffc26b, 9, 10, 1.6);
      pl.position.set(lx, ly - 0.2, lz); g.add(pl);
    }

    this.mapGroup.add(g);
    this.mapGroup.updateMatrixWorld(true);
    this.mapCenter = { x: 0, z: 0 };
    return new CollisionWorld({ halfW: W, halfD: D, boxes, height: 3.2 });
  }

  // ------------------------------------------------------------- map loading
  async loadMap(mapId, onProgress) {
    const cfg = MAPS[mapId];
    if (!cfg) throw new Error('Unknown map ' + mapId);
    const token = ++this._mapToken;
    await assets.ensureMap(mapId, (p, label) => onProgress && onProgress(p, label), cfg.name);
    if (token !== this._mapToken) return null;
    this._clearMapGroup();
    this.mapId = mapId;
    this.scene.background = new THREE.Color(cfg.bg);
    this.scene.fog = new THREE.Fog(cfg.bg, 26, 64);

    let world;
    if (mapId === 'library') {
      world = this._buildLibrary();
    } else {
      const root = assets.cloneScene(cfg.model);
      const box = new THREE.Box3().setFromObject(root);
      const c = box.getCenter(new THREE.Vector3());
      if (cfg.center) { c.x = box.min.x + cfg.center[0]; c.z = box.min.z + cfg.center[1]; }
      if (cfg.centerOffset) { c.x += cfg.centerOffset[0]; c.z += cfg.centerOffset[1]; }
      const s = cfg.scale;
      root.scale.setScalar(s);
      root.position.set(-c.x * s, 0, -c.z * s);
      root.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) { if (m && mapId === 'hall') m.side = THREE.DoubleSide; }
      });
      this.mapGroup.add(root);
      this.mapGroup.updateMatrixWorld(true);

      const wbox = new THREE.Box3().setFromObject(root);
      const hgt = wbox.max.y - wbox.min.y;
      const probeY = wbox.min.y + hgt * 0.4;
      const ys = [];
      for (const gx of [-0.5, 0, 0.5]) for (const gz of [-0.5, 0, 0.5]) {
        this._ray.set(this._v1.set(gx * cfg.halfW, probeY, gz * cfg.halfD), this._v2.set(0, -1, 0));
        this._ray.far = 80;
        try {
          const hits = this._ray.intersectObject(root, true);
          if (hits.length) ys.push(hits[0].point.y);
        } catch { /* ignore probe errors */ }
      }
      ys.sort((a, b) => a - b);
      const median = ys.length ? ys[ys.length >> 1] : wbox.min.y;
      root.position.y -= median;
      this.mapGroup.updateMatrixWorld(true);
      const triangles = extractCollisionTriangles(root, 150000);
      world = new CollisionWorld({ halfW: cfg.halfW, halfD: cfg.halfD, triangles, height: 3.2 });
      this.mapCenter = { x: 0, z: 0 };
    }
    this._ensureRope();
    this.world = world;
    if (this.mode === 'none' || this.mode === 'preview') {
      this.mode = 'preview';
      this.worldGroup.visible = false;
      this.previewGroup.visible = true;
      this._resetPreview();
    }
    return world;
  }

  // ------------------------------------------------------------- preview diorama
  _resetPreview() {
    if (!this._previewPool) {
      this._previewPool = [];
      for (let i = 0; i < 8; i++) this._previewPool.push(this._makeRoach(this.previewGroup));
      this._previewCrumbs = [];
      for (let i = 0; i < 6; i++) {
        const c = createCrumbMesh(i + 1);
        this.previewGroup.add(c);
        this._previewCrumbs.push(c);
      }
      this._previewPickups = [];
      for (const t of Object.keys(POWERUP_COLORS)) {
        const m = createPickupMesh(t);
        this.previewGroup.add(m);
        this._previewPickups.push(m);
      }
      this._previewAgents = this._previewPool.map((e) => ({ e, dir: 0, spd: 0.7, turnT: Math.random() * 2 }));
    }
    const cfg = MAPS[this.mapId] || MAPS.bathroom;
    const W = Math.max(1, cfg.halfW - 0.7), D = Math.max(1, cfg.halfD - 0.7);
    this._previewBounds = { W, D };
    const n = this._previewAgents.length;
    this._previewAgents.forEach((ag, i) => {
      const e = ag.e;
      const a = (i / n) * TAU + Math.random() * 0.6;
      const r = 0.2 + Math.random() * 0.65;
      e.x = e.tx = Math.cos(a) * W * r;
      e.z = e.tz = Math.sin(a) * D * r;
      e.y = e.ty = 0; e.yaw = e.tyaw = Math.random() * TAU;
      e.tilt = 0; e.init = false; e.flags = FL_MOVING;
      this._setGhost(e, 0);
      ag.dir = e.yaw; ag.spd = 0.55 + Math.random() * 0.7; ag.turnT = Math.random() * 2;
      this._updateRoach(e, 0, 0);
    });
    this._previewCrumbs.forEach((c) => {
      c.position.set((Math.random() - 0.5) * 1.8 * W, 0.02, (Math.random() - 0.5) * 1.8 * D);
    });
    const fx = [-0.6, -0.2, 0.2, 0.6];
    this._previewPickups.forEach((m, i) => {
      m.position.set(fx[i] * W, 0.02, ((i % 2 ? -1 : 1) * 0.32) * D);
    });
  }

  enterPreview() {
    this.mode = 'preview';
    this.ending = null;
    this.worldGroup.visible = false;
    this.previewGroup.visible = true;
    this.stageLight.intensity = 0;
    if (this.mapId) this._resetPreview();
  }

  _previewFrame(dt, time) {
    if (!this.mapId) return;
    const { W, D } = this._previewBounds || { W: 5, D: 4 };
    const agents = this._previewAgents || [];
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i], e = ag.e;
      ag.turnT -= dt;
      if (ag.turnT <= 0) {
        ag.turnT = 0.8 + Math.random() * 2.4;
        ag.dir += (Math.random() - 0.5) * 2.0;
        ag.spd = 0.5 + Math.random() * 0.8;
      }
      let dx = Math.sin(ag.dir), dz = Math.cos(ag.dir);
      if (Math.abs(e.x + dx) > W || Math.abs(e.z + dz) > D) {
        ag.dir += Math.PI * (0.55 + Math.random() * 0.35);
        dx = Math.sin(ag.dir); dz = Math.cos(ag.dir);
      }
      const moving = Math.sin(time * 0.9 + i * 2.1) > -0.5;
      if (moving) {
        e.tx = clamp(e.x + dx * ag.spd * dt, -W, W);
        e.tz = clamp(e.z + dz * ag.spd * dt, -D, D);
      } else { e.tx = e.x; e.tz = e.z; }
      e.ty = 0; e.tyaw = ag.dir; e.flags = moving ? FL_MOVING : 0;
      this._updateRoach(e, dt, time);
    }
    for (const c of this._previewCrumbs || []) c.userData.update(time, true);
    for (const m of this._previewPickups || []) m.userData.update(time);

    const cam = PREVIEW_CAMS[this.mapId] || PREVIEW_CAMS.bathroom;
    const yaw = cam.yaw + Math.sin(time * cam.drift * 6) * cam.sway;
    const dist = cam.dist + Math.sin(time * 0.13) * 0.45;
    this.camera.fov = 55;
    this.camera.near = 0.05; this.camera.far = 220;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      cam.tx + Math.sin(yaw) * dist,
      cam.height + Math.sin(time * 0.27) * 0.16,
      cam.tz + Math.cos(yaw) * dist,
    );
    this.camera.lookAt(cam.tx, cam.ty, cam.tz);
  }

  // ------------------------------------------------------------- match lifecycle
  beginMatch(opts = {}) {
    this.mode = 'match';
    this.youId = opts.youId ?? null;
    this.targetId = opts.targetId ?? null;
    this.previewGroup.visible = false;
    this.worldGroup.visible = true;
    this._clearMatch();
    const cfg = MAPS[this.mapId] || MAPS.bathroom;
    this.camView = opts.view || 'floor';
    this.camYaw = opts.yaw ?? cfg.cameraYaw ?? Math.PI;
    this.camPitch = 0.32; this.camDist = 2.6;
    if (opts.sens != null) this.lookSens = clamp(Number(opts.sens) || 1, 0.2, 3);
    this.stageLight.intensity = 0;
    this.shakeT = 0; this.shakeDur = 0; this.shakeAmp = 0;
    this.ending = null; this.endT = 0;
    this._dangerPhase = null;
    this.particles.length = 0;
  }

  stopMatch() {
    this.ending = null;
    this.enterPreview();
  }

  _clearMatch() {
    for (const e of this.players.values()) this._disposeRoach(e);
    this.players.clear();
    for (const e of this.npcs.values()) this._disposeRoach(e);
    this.npcs.clear();
    for (const e of this.decoys.values()) this._disposeRoach(e);
    this.decoys.clear();
    for (const c of this.crumbs.values()) c.obj.removeFromParent();
    this.crumbs.clear();
    for (const u of this.pickups.values()) u.obj.removeFromParent();
    this.pickups.clear();
    for (const c of this.clouds.values()) {
      c.group.removeFromParent();
      if (c.mat) c.mat.dispose();
    }
    this.clouds.clear();
    this.ownRing.visible = false;
    this.targetRing.visible = false;
    this.sadFace.visible = false;
    this.slipper.visible = false;
    this.sprayCan.visible = false;
    for (const m of Object.values(this.markers)) m.visible = false;
    for (const s of this.sprayPuffs) s.visible = false;
    this.prison.visible = false;
    if (this.rope) this.rope.setVisible(false);
    this._prevDanger = null;
    this._dangerPhase = null;
    this._autoEnded = false;
    this._lastResults = null;
  }

  // ------------------------------------------------------------- per-frame sync
  setResults(results) { this._lastResults = results || null; }
  setTarget(id) { this.targetId = id || null; }
  addShake(amp, dur) {
    if (amp >= this.shakeAmp * (this.shakeT / Math.max(0.001, this.shakeDur) || 0)) {
      this.shakeAmp = amp; this.shakeDur = dur; this.shakeT = dur;
    }
  }
  addLook(dx, dy) {
    const s = this.lookSens;
    this.camYaw -= dx * 0.0046 * s;
    this.camPitch = clamp(this.camPitch + dy * 0.0032 * s, 0.08, 0.95);
  }
  setCameraView(v) { if (CAMERA_VIEWS.includes(v)) this.camView = v; }
  cycleCamera() {
    const i = CAMERA_VIEWS.indexOf(this.camView);
    this.camView = CAMERA_VIEWS[(i + 1) % CAMERA_VIEWS.length];
    return this.camView;
  }
  getYaw() { return this.camYaw; }
  getForward() { return { x: Math.sin(this.camYaw), z: Math.cos(this.camYaw) }; }

  sync(view, dt, time) {
    if (!view || this.mode !== 'match') return;
    this._lastView = view;
    if (view.mapId && view.mapId !== this.mapId) return;
    dt = clamp(dt || 0, 0, 0.1);
    this._syncActors(view, dt, time);
    this._syncNpcs(view, dt, time);
    this._syncDecoys(view, dt, time);
    this._syncCrumbs(view, dt, time);
    this._syncPickups(view, dt, time);
    this._syncClouds(view, dt, time);
    this._syncDanger(view, dt, time);
    this._syncRings(view, time);

    if (view.phase === 'ended' && !this.ending && !this._autoEnded) {
      const syn = this._synthResults(view);
      if (syn) { this._autoEnded = true; this.startEnding(this._lastResults || syn, view); }
    }
    if (this.ending) this._endingUpdate(dt, time);

    const you = this.players.get(this.youId);
    if (you && !this.ending) {
      this.stageLight.position.set(you.x, 2.1, you.z);
      this.stageLight.intensity = 0.9;
    } else if (this.ending) {
      this.stageLight.intensity = 0;
    }
    this._updateParticles(dt);
  }

  _synthResults(view) {
    if (!view || !Array.isArray(view.scores) || !view.scores.length) return null;
    return {
      winner: this._lastWinner || 'hiders', reason: 'timeout', tutorial: false,
      players: view.scores.map((s) => ({
        id: s.id, name: s.name, role: s.role || 'hider', isBot: s.isBot, caught: s.caught,
        roundScore: s.roundScore, total: s.total, caughtAt: null, missionAt: null,
      })),
      replay: null,
    };
  }

  _syncActors(view, dt, time) {
    const seen = new Set();
    for (const a of view.actors || []) {
      seen.add(a.id);
      let e = this.players.get(a.id);
      if (!e) { e = this._makeRoach(this.worldGroup); this.players.set(a.id, e); }
      e.tx = a.x; e.tz = a.z; e.ty = a.y || 0; e.tyaw = a.yaw || 0; e.flags = a.f || 0;
      if (!e.init) { e.x = e.tx; e.z = e.tz; e.y = e.ty; e.yaw = e.tyaw; }
      const isOwn = a.id === this.youId;
      let gm = 0;
      if (e.flags & FL_CAUGHT) gm = 2;
      else if (e.flags & FL_INVIS) gm = isOwn ? 1 : 2;
      this._setGhost(e, gm);
      this._updateRoach(e, dt, time);
    }
    for (const [id, e] of this.players) {
      if (!seen.has(id)) { this._disposeRoach(e); this.players.delete(id); }
    }
  }

  _syncNpcs(view, dt, time) {
    const seen = new Set();
    for (const n of view.npcs || []) {
      seen.add(n.id);
      let e = this.npcs.get(n.id);
      if (!e) {
        e = this._makeRoach(this.worldGroup);
        this._setGhost(e, 0);
        e.lastNpc = null;
        this.npcs.set(n.id, e);
      }
      const st = n.st | 0;
      const moved = e.lastNpc ? Math.hypot(n.x - e.lastNpc.x, n.z - e.lastNpc.z) > 0.003 : true;
      e.lastNpc = { x: n.x, z: n.z };
      let f = 0;
      if (st === 1 || st === 2) f |= FL_SPECIAL;
      else if (st === 3) f |= FL_MOVING;
      else if (moved && e.init) f |= FL_MOVING;
      else if (!e.init && st === 0) f |= FL_MOVING;
      e.tx = n.x; e.tz = n.z; e.ty = 0; e.tyaw = n.yaw || 0; e.flags = f;
      if (!e.init) { e.x = e.tx; e.z = e.tz; e.y = 0; e.yaw = e.tyaw; }
      this._updateRoach(e, dt, time);
      // cleaning antennae: cheeky side sway
      if (st === 2 && e.ghostMode !== 2) {
        e.body.rotation.z = Math.sin(time * 9 + e.phase) * 0.22;
        e.root.position.y += Math.abs(Math.sin(time * 5 + e.phase)) * 0.025;
      }
    }
    for (const [id, e] of this.npcs) {
      if (!seen.has(id)) { this._disposeRoach(e); this.npcs.delete(id); }
    }
  }

  _syncDecoys(view, dt, time) {
    const seen = new Set();
    for (const d of view.decoys || []) {
      seen.add(d.id);
      let e = this.decoys.get(d.id);
      if (!e) {
        e = this._makeRoach(this.worldGroup);
        this._setGhost(e, 0);
        this.decoys.set(d.id, e);
        this.emitParticles(d.x, 0.4, d.z, 0xb28bff, 12, 1.8, 1.2, 2.2, 0.55);
      }
      e.tx = d.x; e.tz = d.z; e.ty = d.y || 0; e.tyaw = d.yaw || 0; e.flags = FL_MOVING;
      if (!e.init) { e.x = e.tx; e.z = e.tz; e.y = e.ty; e.yaw = e.tyaw; }
      this._updateRoach(e, dt, time);
    }
    for (const [id, e] of this.decoys) {
      if (!seen.has(id)) {
        this.emitParticles(e.tx, 0.4, e.tz, 0xb28bff, 10, 1.6, 1.1, 2.2, 0.5);
        this._disposeRoach(e); this.decoys.delete(id);
      }
    }
  }

  _syncCrumbs(view, dt, time) {
    const seen = new Set();
    for (const c of view.crumbs || []) {
      seen.add(c.id);
      let entry = this.crumbs.get(c.id);
      if (!entry) {
        const obj = createCrumbMesh(seen.size + 1);
        this.worldGroup.add(obj);
        entry = { obj, x: c.x, z: c.z, wasActive: !!c.a, scale: 0.4 };
        this.crumbs.set(c.id, entry);
      }
      const active = !!c.a;
      const moved = Math.hypot(c.x - entry.x, c.z - entry.z) > 0.001;
      if (entry.wasActive && !active) {
        this.emitParticles(entry.x, 0.35, entry.z, 0xffd066, 10, 1.5, 1.5, 2.6, 0.55);
        entry.scale = 0.4;
      } else if (!entry.wasActive && active) {
        entry.scale = 0.2;
      } else if (active && moved && entry.scale < 1) {
        entry.scale = 1;
      }
      entry.x = c.x; entry.z = c.z; entry.wasActive = active;
      entry.scale = Math.min(1, entry.scale + dt * 5.5);
      const s = entry.scale < 1 ? 0.55 + 0.45 * (1 - (1 - entry.scale) * (1 - entry.scale)) : 1;
      entry.obj.position.set(c.x, 0.02, c.z);
      entry.obj.scale.setScalar(s);
      entry.obj.userData.update(time, active);
    }
    for (const [id, entry] of this.crumbs) {
      if (!seen.has(id)) { entry.obj.removeFromParent(); this.crumbs.delete(id); }
    }
  }

  _syncPickups(view, dt, time) {
    const seen = new Set();
    for (const u of view.pickups || []) {
      seen.add(u.id);
      let entry = this.pickups.get(u.id);
      if (!entry) {
        const obj = createPickupMesh(u.type);
        this.worldGroup.add(obj);
        entry = { obj, type: u.type, x: u.x, z: u.z, age: 0 };
        this.pickups.set(u.id, entry);
        this.emitParticles(u.x, 0.5, u.z, POWERUP_COLORS[u.type] || 0xffffff, 6, 1.2, 1.0, 2.2, 0.5);
      }
      entry.x = u.x; entry.z = u.z;
      entry.age = Math.min(1, entry.age + dt * 4.2);
      const a = entry.age;
      const easeBack = a >= 1 ? 1 : 1 + 1.7 * Math.pow(a - 1, 3) + 0.7 * Math.pow(a - 1, 2);
      entry.obj.position.set(u.x, 0.02, u.z);
      entry.obj.scale.setScalar(Math.max(0.05, easeBack));
      entry.obj.userData.update(time);
    }
    for (const [id, entry] of this.pickups) {
      if (!seen.has(id)) {
        this.emitParticles(entry.x, 0.6, entry.z, POWERUP_COLORS[entry.type] || 0xffffff, 14, 2.2, 1.6, 2, 0.65);
        entry.obj.removeFromParent(); this.pickups.delete(id);
      }
    }
  }

  _syncClouds(view, dt, time) {
    const seen = new Set();
    for (const c of view.clouds || []) {
      seen.add(c.id);
      let entry = this.clouds.get(c.id);
      if (!entry) {
        const mat = new THREE.SpriteMaterial({
          map: this._mistTex, color: 0x8dff4f, transparent: true, opacity: 0.5, depthWrite: false,
        });
        const group = new THREE.Group();
        const puffs = [];
        for (let i = 0; i < 8; i++) {
          const s = new THREE.Sprite(mat);
          s.renderOrder = 6;
          group.add(s);
          puffs.push({ s, ph: i * 1.37, r: 0.35 + (i % 3) * 0.32, sp: 0.5 + (i % 4) * 0.18 });
        }
        this.worldGroup.add(group);
        entry = { group, puffs, mat };
        this.clouds.set(c.id, entry);
        this.emitParticles(c.x, 0.45, c.z, 0x8dff4f, 16, 2.2, 1.4, 2.2, 0.75);
      }
      const life = c.life || 4.6, t = c.t || 0;
      const p = clamp(t / life, 0, 1);
      const grow = smooth(Math.min(1, p * 4));
      const fade = Math.min(1, p * 6) * Math.min(1, (1 - p) * 3.2);
      entry.mat.opacity = 0.5 * fade;
      entry.group.position.set(c.x, 0, c.z);
      for (const pf of entry.puffs) {
        const a = time * pf.sp + pf.ph;
        const rad = (pf.r + 0.35) * STINK_RADIUS * 0.62 * grow * (0.78 + 0.22 * Math.sin(time * 1.3 + pf.ph));
        pf.s.position.set(
          Math.cos(a) * rad,
          0.34 + 0.2 * Math.sin(a * 1.7) + 0.1 * grow,
          Math.sin(a) * rad,
        );
        const size = (1.15 + 0.85 * Math.abs(Math.sin(pf.ph * 2.3))) * (0.6 + 0.5 * grow);
        pf.s.scale.set(size, size, 1);
      }
    }
    for (const [id, entry] of this.clouds) {
      if (!seen.has(id)) { entry.group.removeFromParent(); entry.mat.dispose(); this.clouds.delete(id); }
    }
  }

  _syncDanger(view, dt, time) {
    const d = view.danger;
    if (!d) {
      if (this._prevDanger) {
        this._hideDanger();
        this._prevDanger = null;
        this._dangerPhase = null;
      }
      return;
    }
    const isSlip = d.type === 'slipper';
    const firstOfKind = !this._prevDanger || this._prevDanger.type !== d.type;
    if (isSlip) {
      this.markers.spray.visible = false;
      this.sprayCan.visible = false;
      for (const s of this.sprayPuffs) s.visible = false;
      this._syncSlipper(d, dt, time, firstOfKind);
    } else {
      this.markers.slipper.visible = false;
      this.slipper.visible = false;
      this._syncSpray(d, dt, time, firstOfKind);
    }
    this._prevDanger = { type: d.type, phase: d.phase, t: d.t };
  }

  _hideDanger() {
    this.slipper.visible = false;
    this.sprayCan.visible = false;
    this.markers.slipper.visible = false;
    this.markers.spray.visible = false;
    for (const s of this.sprayPuffs) s.visible = false;
  }

  _syncSlipper(d, dt, time, first) {
    const mk = this.markers.slipper;
    if (first) {
      this._slipAng = Math.sin(d.x * 12.9898 + d.z * 78.233) * 3.0;
      this._slipperY = 8.4;
      this._dangerPhase = null;
    }
    mk.position.set(d.x, 0.035, d.z);
    if (d.phase === 'warn') {
      this._dangerPhase = 'warn';
      const p = clamp((d.t || 0) / Math.max(0.2, d.warn || 1.8), 0, 1);
      mk.visible = true;
      mk.scale.setScalar(1 + Math.sin(time * (8 + p * 22)) * (0.06 + p * 0.09));
      mk.material.opacity = 0.55 + 0.45 * Math.abs(Math.sin(time * (6 + p * 18)));
      mk.rotation.z = time * 0.7;
      const sy = lerp(8.4, 4.7, smooth(p)) + Math.sin(time * 9) * 0.08;
      this.slipper.visible = true;
      this.slipper.position.set(d.x, sy, d.z);
      this.slipper.rotation.set(
        Math.sin(time * 7) * 0.09,
        this._slipAng + (1 - p) * (1.2 + p * 2.0),
        Math.cos(time * 6) * 0.09,
      );
      this._slipperY = sy;
      if ((d.t || 0) < dt * 1.6) {
        this.emitParticles(d.x, 2.8, d.z, 0xffb52e, 8, 1.6, 0.5, 2.4, 0.7);
        this.addShake(0.08, 0.25);
      }
    } else {
      if (this._dangerPhase !== 'hit') {
        this._dangerPhase = 'hit';
        this._dangerHitT = 0;
        this._slipFromY = this._slipperY;
        this._slipDur = d.dur || 0.65;
        this.addShake(0.42, 0.34);
        this.emitParticles(d.x, 0.28, d.z, 0xe8dcc8, 26, 3.4, 1.5, 4.5, 0.7);
        this.emitParticles(d.x, 0.3, d.z, 0xff5a4f, 12, 2.6, 1.6, 4.2, 0.55);
      }
      mk.visible = false;
      this._dangerHitT += dt;
      const k = clamp(this._dangerHitT / 0.11, 0, 1);
      const y = lerp(this._slipFromY, 0.02, k * k);
      const liftOut = clamp((d.t - (this._slipDur - 0.22)) / 0.22, 0, 1);
      this.slipper.visible = true;
      this.slipper.position.set(d.x, Math.max(0.02, y) + liftOut * liftOut * 5.8, d.z);
      this.slipper.rotation.set(
        k < 1 ? Math.sin(this._dangerHitT * 42) * 0.05 : 0,
        this._slipAng,
        k < 1 ? Math.cos(this._dangerHitT * 38) * 0.05 : 0,
      );
    }
  }

  _syncSpray(d, dt, time, first) {
    const mk = this.markers.spray;
    const dx = d.dx || 0, dz = d.dz || 1;
    const ang = Math.atan2(dx, dz);
    mk.position.set(d.x, 0.035, d.z);
    this.sprayCan.visible = true;
    if (first) { this._sprayEmit = 0; this._sprayWasSpraying = false; }
    if (d.phase === 'warn') {
      this._dangerPhase = 'warn';
      this._sprayWasSpraying = false;
      mk.visible = true;
      const p = clamp((d.t || 0) / Math.max(0.2, d.warn || 1.7), 0, 1);
      mk.scale.setScalar(1 + Math.sin(time * (8 + p * 20)) * (0.05 + p * 0.08));
      mk.material.opacity = 0.5 + 0.45 * Math.abs(Math.sin(time * (6 + p * 18)));
      mk.rotation.z = -time * 0.6;
      this.sprayCan.position.set(d.x, lerp(6.6, 0.55, smooth(clamp(p * 1.2, 0, 1))) + Math.sin(time * 5) * 0.05, d.z);
      this.sprayCan.rotation.set(Math.sin(time * 5) * 0.12, ang, Math.cos(time * 4.6) * 0.1);
      for (const s of this.sprayPuffs) s.visible = false;
      if ((d.t || 0) < dt * 1.6) this.addShake(0.06, 0.25);
    } else {
      this._dangerPhase = 'spray';
      mk.visible = false;
      if (!this._sprayWasSpraying) {
        this._sprayWasSpraying = true;
        this.addShake(0.15, 0.3);
        this.emitParticles(d.x, 1.0, d.z, 0x9dff5a, 16, 2.2, 1.3, 2.4, 0.7);
      }
      this.sprayCan.position.set(d.x, 0.02 + Math.sin(time * 13) * 0.015, d.z);
      this.sprayCan.rotation.set(0, ang, Math.sin(time * 42) * 0.035);
      const R = d.radius || SPRAY_RADIUS;
      for (let i = 0; i < this.sprayPuffs.length; i++) {
        const s = this.sprayPuffs[i];
        s.visible = true;
        const ph = i * 1.31;
        const a = time * (0.5 + (i % 3) * 0.2) + ph;
        const rr = R * (0.28 + 0.52 * (((i * 37) % 10) / 10)) * (0.85 + 0.15 * Math.sin(time * 2 + ph));
        s.position.set(
          d.x + Math.cos(a) * rr,
          0.38 + 0.2 * Math.sin(a * 1.6 + ph),
          d.z + Math.sin(a) * rr,
        );
        const sz = 1.05 + 0.5 * Math.sin(time * 1.7 + ph);
        s.scale.set(sz, sz, 1);
      }
      this._sprayPuffMat.opacity = 0.36 + 0.1 * Math.sin(time * 9);
      this._sprayEmit += dt;
      if (this._sprayEmit > 0.06) {
        this._sprayEmit = 0;
        const cols = [0x9dff5a, 0x38d6ff, 0x8dff4f];
        this.emitParticles(
          d.x + Math.sin(ang) * 0.35, 0.85, d.z + Math.cos(ang) * 0.35,
          cols[Math.floor(time * 17) % cols.length], 3, 1.2, 0.5, 1.5, 0.5,
        );
      }
    }
  }

  _syncRings(view, time) {
    const you = this.youId ? this.players.get(this.youId) : null;
    let showOwn = false;
    if (you && view.phase !== 'ended' && !this.ending) {
      const yf = you.flags || 0;
      showOwn = !(yf & FL_CAUGHT);
      if (showOwn) {
        this.ownRing.position.set(you.x, 0.045, you.z);
        this.ownRing.scale.setScalar(1 + Math.sin(time * 5) * 0.06);
        this.ownRing.material.opacity = 0.72 + Math.sin(time * 5) * 0.14;
      }
    }
    this.ownRing.visible = showOwn;

    let tgt = null;
    if (this.targetId && this.targetId !== this.youId) {
      tgt = this.players.get(this.targetId) || this.npcs.get(this.targetId) || this.decoys.get(this.targetId) || null;
    }
    if (tgt && (tgt.ghostMode === 2 || (tgt.flags & FL_CAUGHT))) tgt = null;
    const showT = !!tgt && view.phase !== 'ended' && !this.ending;
    this.targetRing.visible = showT;
    if (showT) {
      this.targetRing.position.set(tgt.x, 0.05, tgt.z);
      this.targetRing.scale.setScalar(1 + Math.sin(time * 7) * 0.07);
      this.targetRing.material.opacity = 0.8 + Math.sin(time * 7) * 0.15;
    }
  }

  // ------------------------------------------------------------- endings
  _lastSamplePos(pid, upto = null) {
    const rep = this._lastResults && this._lastResults.replay;
    const rp = rep && Array.isArray(rep.players) ? rep.players.find((p) => p.id === pid) : null;
    if (rp && Array.isArray(rp.samples) && rp.samples.length) {
      let best = rp.samples[rp.samples.length - 1];
      if (upto != null) {
        for (const s of rp.samples) { if (s[0] <= upto + 0.01) best = s; else break; }
      }
      return { x: best[1], z: best[2] };
    }
    const e = this.players.get(pid);
    return e ? { x: e.tx, z: e.tz } : { x: 0, z: 0 };
  }

  stopEnding() {
    this.ending = null;
    this.prison.visible = false;
    this.sadFace.visible = false;
    if (this.rope) this.rope.setVisible(false);
    this._autoEnded = false;
  }

  /**
   * Kick off the 3D end-of-round cinematic.
   * results = sim.results (needs players[{id,role,caught,caughtAt}] + replay), view optional snapshot.
   */
  startEnding(results, view) {
    if (!results || !Array.isArray(results.players)) return;
    if (this.ending) return;
    this._lastResults = results;
    this._lastWinner = results.winner;
    this._autoEnded = true;
    const cfg = MAPS[this.mapId] || MAPS.bathroom;
    const W = cfg.halfW, D = cfg.halfD;
    // hide transient arena pickups/dangers/clouds for a clean stage
    this._hideDanger();
    for (const u of this.pickups.values()) u.obj.visible = false;
    for (const c of this.crumbs.values()) c.obj.visible = false;
    for (const c of this.clouds.values()) c.group.visible = false;
    this.markers.slipper.visible = false; this.markers.spray.visible = false;
    this.slipper.visible = false; this.sprayCan.visible = false;
    this.sprayPuffs.forEach((s) => { s.visible = false; });
    this.ownRing.visible = false; this.targetRing.visible = false;

    const marginX = Math.max(0, W - 1.45), marginZ = Math.max(0, D - 0.98);
    if (results.winner === 'seekers') {
      const hiders = results.players.filter((p) => p.role === 'hider');
      const caught = hiders.filter((p) => p.caught && p.caughtAt != null).sort((a, b) => b.caughtAt - a.caughtAt);
      const hero = caught[0] || hiders[0] || results.players[0];
      const loc = hero ? this._lastSamplePos(hero.id, hero.caughtAt) : { x: 0, z: 0 };
      const jx = clamp(loc.x, -marginX, marginX), jz = clamp(loc.z, -marginZ, marginZ);
      const seekers = results.players.filter((p) => p.role === 'seeker' && p.id !== (hero && hero.id));
      const seeker = seekers.find((p) => p.id === this.youId) || seekers[0] || null;
      const sLoc = seeker ? this._lastSamplePos(seeker.id) : { x: 0, z: 0 };
      const side = jx > 0.3 ? -1 : 1;
      const sx = clamp(jx + side * 1.6, -W + 0.55, W - 0.55);
      const sz = clamp(jz + (jz > 0 ? 0.35 : 0.8), -D + 0.45, D - 0.45);
      this.ending = {
        winner: 'seekers', t: 0, heroId: hero ? hero.id : null, seekerId: seeker ? seeker.id : null,
        heroStart: { x: loc.x, z: loc.z }, seekerStart: { x: sLoc.x, z: sLoc.z },
        jail: { x: jx, z: jz }, seekerSpot: { x: sx, z: sz },
        camAngle: 0.38, arrived: false,
      };
      this.prison.position.set(jx, 0, jz);
      this.prison.rotation.set(0, 0, 0);
      this.prison.visible = true;
      this.prison.updateMatrixWorld(true);
      this._ropeAnchor.position.set(jx + 1.1, 1.62, jz + 0.75);
      this._ropeAnchor.updateMatrixWorld(true);
      const rope = this._ensureRope();
      rope.reset();
      rope.setVisible(true);
      this.sadFace.visible = false;
    } else {
      const hid = results.players.filter((p) => p.role === 'hider');
      const seek = results.players.filter((p) => p.role === 'seeker');
      let ax = 0, az = 0;
      for (const h of hid.length ? hid : results.players) {
        const p = this._lastSamplePos(h.id);
        ax += p.x; az += p.z;
      }
      const n = Math.max(1, hid.length ? hid.length : results.players.length);
      const sad = seek.find((p) => p.id === this.youId) || seek[0] || null;
      this.ending = {
        winner: 'hiders', t: 0,
        hiderIds: new Set(hid.map((p) => p.id)),
        sadId: sad ? sad.id : null,
        focus: { x: clamp(ax / n, -W + 1.5, W - 1.5), z: clamp(az / n, -D + 1.0, D - 1.0) },
        camAngle: 0.55, confettiT: 0,
      };
      this.prison.visible = false;
      if (this.rope) this.rope.setVisible(false);
      this.sadFace.visible = !!sad;
      this.emitConfetti();
      this.emitConfetti();
    }
  }

  _endingUpdate(dt, time) {
    const E = this.ending;
    if (!E) return;
    E.t += dt;
    const cfg = MAPS[this.mapId] || MAPS.bathroom;
    const W = cfg.halfW, D = cfg.halfD;
    if (E.winner === 'seekers') {
      const hero = this.players.get(E.heroId);
      const seeker = this.players.get(E.seekerId);
      for (const [id, e] of this.players) {
        if (id !== E.heroId && id !== E.seekerId) { e.root.visible = false; e.shadow.visible = false; }
      }
      const travel = 1.45;
      const k = smooth(clamp(E.t / travel, 0, 1));
      const inside = { x: E.jail.x, z: E.jail.z + 0.05 };
      if (hero) {
        hero.root.visible = true; hero.shadow.visible = true;
        const hx = lerp(E.heroStart.x, inside.x, k), hz = lerp(E.heroStart.z, inside.z, k);
        const hop = k < 1 ? Math.abs(Math.sin(k * Math.PI * 5)) * 0.4 : 0;
        const landed = E.t >= travel;
        const tremble = landed ? Math.sin(time * 24) * 0.012 : 0;
        hero.root.position.set(hx + tremble, hop, hz);
        hero.root.rotation.set(0, (landed ? Math.sin(time * 3) * 0.3 : k * Math.PI * 4), 0);
        hero.body.rotation.set(landed ? 0.07 : Math.sin(time * 16) * 0.12, 0, landed ? Math.sin(time * 17) * 0.11 : 0);
        hero.body.scale.set(1, 1, 1);
        if (hero.action) {
          hero.action.timeScale = landed ? 0.4 : 6;
          hero.mixer.update(dt * 0.65);
        }
        const hs = clamp(1 - hop * 0.85, 0.35, 1);
        hero.shadow.position.set(hx, 0.028, hz);
        hero.shadow.scale.set(hs, hs, 1);
        hero.shadow.material.opacity = 0.3;
      }
      if (seeker) {
        seeker.root.visible = true; seeker.shadow.visible = true;
        const sk = smooth(clamp(E.t / travel, 0, 1));
        const sx = lerp(E.seekerStart.x, E.seekerSpot.x, sk), sz = lerp(E.seekerStart.z, E.seekerSpot.z, sk);
        const dance = Math.max(0, E.t - travel);
        const hop = sk < 1 ? Math.abs(Math.sin(sk * Math.PI * 4)) * 0.28 : Math.abs(Math.sin(dance * 9.5)) * 0.24;
        seeker.root.position.set(sx, hop, sz);
        seeker.root.rotation.set(0, sk < 1 ? 0 : dance * 3.0, 0);
        seeker.body.rotation.set(sk < 1 ? 0 : Math.sin(dance * 9.5 + 0.6) * 0.15, 0, sk < 1 ? 0 : Math.sin(dance * 9.5) * 0.24);
        seeker.body.scale.set(1, 1, 1);
        if (seeker.action) {
          seeker.action.timeScale = sk < 1 ? 6 : 3.4;
          seeker.mixer.update(dt * 0.65);
        }
        const ss = clamp(1 - hop * 0.9, 0.4, 1);
        seeker.shadow.position.set(sx, 0.028, sz);
        seeker.shadow.scale.set(ss, ss, 1);
        seeker.shadow.material.opacity = 0.3;
      }
      const arriveT = travel * 0.86;
      if (E.t >= arriveT && !E.arrived) {
        E.arrived = true;
        this.addShake(0.16, 0.25);
        this.emitParticles(inside.x, 1.5, inside.z, 0xff5a4f, 20, 2.6, 1.6, 3.6, 0.7);
        this.emitParticles(inside.x, 1.5, inside.z, 0xffc42e, 16, 2.4, 1.8, 3.6, 0.7);
      }
      if (E.t >= arriveT) {
        const pop = clamp((E.t - arriveT) / 0.35, 0, 1);
        const sc = (0.6 + 0.22 * (1 - Math.pow(1 - pop, 3))) * (1 + Math.sin(time * 3.2) * 0.04);
        this.sadFace.visible = true;
        this.sadFace.position.set(E.jail.x, 2.78 + Math.sin(time * 2.8) * 0.05, E.jail.z + 0.2);
        this.sadFace.scale.set(sc, sc, 1);
      }
      if (hero && E.t > 0.05) {
        const rope = this.rope || this._ensureRope();
        rope.update(dt, time, hero.root, this._ropeAnchor, 1.25);
      }
      if (E.t > travel + 0.4) {
        E.confettiT = (E.confettiT || 0) - dt;
        if (E.confettiT <= 0) { E.confettiT = 0.9; this.emitConfetti(); }
      }
    } else {
      const anchor = this._v1;
      anchor.set(E.focus.x, 0.05, E.focus.z);
      void W; void D;
      for (const [id, e] of this.players) {
        const isHider = E.hiderIds.has(id);
        if (isHider) {
          e.root.visible = true; e.shadow.visible = true;
          const hop = Math.abs(Math.sin(time * 7 + e.phase)) * 0.5;
          e.root.position.set(e.x, hop, e.z);
          e.root.rotation.set(0, e.yaw + time * 4 + e.phase, 0);
          e.body.rotation.set(0, 0, Math.sin(time * 9 + e.phase) * 0.18);
          e.body.scale.set(1, 1, 1);
          if (e.action) { e.action.timeScale = 4.2; e.mixer.update(dt * 0.65); }
          const sc = clamp(1 - hop * 0.85, 0.35, 1);
          e.shadow.position.set(e.x, 0.028, e.z);
          e.shadow.scale.set(sc, sc, 1);
          e.shadow.material.opacity = 0.3;
        } else {
          if (e.flags & FL_CAUGHT) { e.root.visible = false; e.shadow.visible = false; continue; }
          e.root.visible = true; e.shadow.visible = true;
          e.root.position.set(e.x, 0, e.z);
          e.root.rotation.set(0, e.yaw, 0);
          e.body.rotation.set(0.24 + Math.sin(time * 2 + e.phase) * 0.04, 0, 0);
          e.body.scale.set(1, 0.9, 1);
          if (e.action) { e.action.timeScale = 0.25; e.mixer.update(dt * 0.65); }
          e.shadow.position.set(e.x, 0.028, e.z);
          e.shadow.scale.set(1, 1, 1);
          e.shadow.material.opacity = 0.3;
        }
      }
      const sd = E.sadId ? this.players.get(E.sadId) : null;
      if (sd) {
        this.sadFace.visible = true;
        this.sadFace.position.set(sd.x, 1.12 + Math.sin(time * 2.6) * 0.06, sd.z);
        this.sadFace.scale.set(0.62, 0.62, 1);
      } else this.sadFace.visible = false;
      E.confettiT -= dt;
      if (E.confettiT <= 0 && E.t < 6) {
        E.confettiT = 0.55;
        this.emitConfetti();
      }
    }
  }

  // ------------------------------------------------------------- camera
  _updateCamera(dt, time) {
    const cam = this.camera;
    let fov = 55;
    if (this.ending) {
      const E = this.ending;
      const cfg = MAPS[this.mapId] || MAPS.bathroom;
      const W = cfg.halfW, D = cfg.halfD;
      let fx, fy, fz, angle, dist, height;
      if (E.winner === 'seekers') {
        fx = E.jail.x; fy = 0.95; fz = E.jail.z;
        const k = smooth(clamp(E.t / 6, 0, 1));
        angle = E.camAngle + Math.sin(E.t * 0.32) * 0.42 + E.t * 0.08;
        dist = lerp(6.0, 4.4, k);
        height = lerp(2.8, 2.05, k);
      } else {
        fx = E.focus.x; fy = 0.55; fz = E.focus.z;
        angle = E.camAngle + E.t * 0.24;
        dist = 6.6 + Math.sin(E.t * 0.3) * 0.5;
        height = 4.3;
      }
      const cx = clamp(fx + Math.sin(angle) * dist, -W + 0.35, W - 0.35);
      const cz = clamp(fz + Math.cos(angle) * dist, -D + 0.35, D - 0.35);
      cam.position.set(cx, Math.min(height, 4.6), cz);
      cam.lookAt(fx, fy, fz);
    } else {
      const you = this.youId ? this.players.get(this.youId) : null;
      const yaw = this.camYaw, pitch = this.camPitch;
      const sn = Math.sin(yaw), cs = Math.cos(yaw);
      const px = you ? you.x : 0, pz = you ? you.z : 0, py = you ? you.y : 0;
      if (this.camView === 'top') {
        fov = 55;
        const c = Math.max(1, 1.3 / Math.max(0.2, cam.aspect));
        cam.position.set(px * 0.6, 9 * c, pz * 0.6 + 5 * c);
        cam.lookAt(px * 0.6, 0, pz * 0.6);
      } else if (this.camView === 'pov' && you) {
        fov = 75;
        cam.position.set(px + sn * 0.3, py + 0.3, pz + cs * 0.3);
        cam.lookAt(cam.position.x + sn, py + 0.3 - (pitch - 0.32) * 2.0, cam.position.z + cs);
      } else {
        fov = 55;
        const tx = px, ty = 0.35 + Math.min(py, 2) * 0.4, tz = pz;
        const dx = -sn * Math.cos(pitch), dy = Math.sin(pitch), dz = -cs * Math.cos(pitch);
        const maxDist = 2.6;
        let raw = maxDist;
        if (this.world) {
          const hit = this.world.raycast(tx, ty, tz, dx, dy, dz, maxDist + 0.3);
          if (hit) raw = clamp(hit.dist - 0.15, 0.5, maxDist);
        }
        const rate = raw < this.camDist ? 20 : 6;
        this.camDist += (raw - this.camDist) * (dt > 0 ? damp(rate, dt) : 1);
        cam.position.set(tx + dx * this.camDist, ty + dy * this.camDist, tz + dz * this.camDist);
        cam.lookAt(tx, ty, tz);
      }
      if (this.shakeT > 0) {
        const k = this.shakeT / Math.max(0.001, this.shakeDur);
        const amp = this.shakeAmp * k;
        cam.position.x += Math.sin(time * 73) * amp;
        cam.position.y += Math.cos(time * 67) * amp * 0.7;
        cam.position.z += Math.sin(time * 59 + 1.3) * amp;
        this.shakeT = Math.max(0, this.shakeT - dt);
        if (this.shakeT === 0) this.shakeAmp = 0;
      }
    }
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  frame(dt, time) {
    this.renderer.clippingPlanes = [];
    if (this.mode === 'preview') {
      this._previewFrame(dt, time);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (this.mode === 'match') {
      this._updateCamera(dt, time);
      if (this.camView === 'top' && !this.ending) this.renderer.clippingPlanes = [this.topPlane];
      let hide = null;
      if (this.camView === 'pov' && !this.ending && this.youId) {
        const e = this.players.get(this.youId);
        if (e && e.root.visible) { hide = e; e.root.visible = false; e.shadow.visible = false; }
      }
      this.renderer.render(this.scene, this.camera);
      if (hide) {
        hide.root.visible = hide.ghostMode !== 2;
        hide.shadow.visible = hide.ghostMode !== 2;
      }
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** World → client (viewport) coordinates for DOM tapping / labels. */
  project(x, y, z) {
    this._v3.set(x, y, z).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    const sx = r.left + (this._v3.x * 0.5 + 0.5) * r.width;
    const sy = r.top + (-this._v3.y * 0.5 + 0.5) * r.height;
    return {
      x: sx, y: sy,
      visible: this._v3.z > -1 && this._v3.z < 1 && Math.abs(this._v3.x) <= 1.02 && Math.abs(this._v3.y) <= 1.02,
    };
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}


