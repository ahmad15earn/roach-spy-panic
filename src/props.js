// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — procedural CanvasTextures + low-poly Three.js props
// No external assets besides the glTF models. Cheap enough for low-end phones.
// ---------------------------------------------------------------------------
import * as THREE from 'three';

export const POWERUP_COLORS = {
  speed: 0xffc42e, invis: 0xb28bff, decoy: 0x38d6ff, stink: 0x8dff4f,
};

const DISPLAY = '"Luckiest Guy", "Arial Black", Impact, sans-serif';
const UI = '"Nunito", "Segoe UI", Arial, sans-serif';

function canvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c) {
  if (!c) return null;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}
function rrect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
const cache = new Map();
function cached(key, fn) {
  if (cache.has(key)) return cache.get(key);
  const t = fn();
  cache.set(key, t);
  return t;
}

// ----------------------------- Textures ------------------------------------
export function powerupIconTexture(type) {
  return cached('pup:' + type, () => {
    const c = canvas(128, 128); if (!c) return null;
    const x = c.getContext('2d');
    const col = '#' + new THREE.Color(POWERUP_COLORS[type] || 0xffffff).getHexString();
    x.clearRect(0, 0, 128, 128);
    x.fillStyle = '#160f0d';
    x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.fill();
    x.lineWidth = 8; x.strokeStyle = col; x.stroke();
    x.fillStyle = col; x.strokeStyle = col; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = 9;
    if (type === 'speed') {
      x.beginPath(); x.moveTo(74, 24); x.lineTo(42, 68); x.lineTo(62, 68); x.lineTo(52, 104); x.lineTo(90, 56); x.lineTo(68, 56); x.closePath(); x.fill();
    } else if (type === 'invis') {
      x.beginPath(); x.moveTo(64, 26); x.bezierCurveTo(88, 44, 94, 76, 80, 98); x.lineTo(70, 88); x.lineTo(64, 100); x.lineTo(56, 88); x.lineTo(46, 98); x.bezierCurveTo(34, 76, 40, 44, 64, 26); x.closePath(); x.globalAlpha = .85; x.fill(); x.globalAlpha = 1;
      x.fillStyle = '#160f0d'; x.beginPath(); x.arc(55, 60, 5, 0, 7); x.arc(73, 60, 5, 0, 7); x.fill();
    } else if (type === 'decoy') {
      x.beginPath(); x.ellipse(64, 70, 17, 24, 0, 0, 7); x.fill();
      x.beginPath(); x.moveTo(56, 48); x.lineTo(44, 30); x.moveTo(72, 48); x.lineTo(84, 30); x.stroke();
      x.lineWidth = 6; x.beginPath(); x.moveTo(47, 64); x.lineTo(30, 56); x.moveTo(47, 76); x.lineTo(30, 84); x.moveTo(81, 64); x.lineTo(98, 56); x.moveTo(81, 76); x.lineTo(98, 84); x.stroke();
    } else {
      x.lineWidth = 9;
      for (const dx of [-16, 0, 16]) { x.beginPath(); x.moveTo(64 + dx, 96); x.bezierCurveTo(54 + dx, 82, 74 + dx, 72, 64 + dx, 56); x.bezierCurveTo(58 + dx, 46, 66 + dx, 40, 64 + dx, 32); x.stroke(); }
    }
    return tex(c);
  });
}

export function sadFaceTexture() {
  return cached('sad', () => {
    const c = canvas(128, 128); if (!c) return null;
    const x = c.getContext('2d');
    x.fillStyle = '#ffd45c'; x.strokeStyle = '#1b1210'; x.lineWidth = 8;
    x.beginPath(); x.arc(64, 64, 52, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillStyle = '#1b1210';
    x.beginPath(); x.ellipse(45, 56, 7, 10, 0, 0, 7); x.ellipse(83, 56, 7, 10, 0, 0, 7); x.fill();
    x.strokeStyle = '#1b1210'; x.lineWidth = 7; x.lineCap = 'round';
    x.beginPath(); x.moveTo(38, 42); x.lineTo(52, 47); x.moveTo(90, 42); x.lineTo(76, 47); x.stroke();
    x.beginPath(); x.arc(64, 108, 26, Math.PI * 1.18, Math.PI * 1.82); x.stroke();
    x.fillStyle = '#6fd6ff';
    x.beginPath(); x.moveTo(97, 68); x.quadraticCurveTo(108, 86, 97, 92); x.quadraticCurveTo(86, 86, 97, 68); x.fill();
    return tex(c);
  });
}

export function slipperSoleTexture() {
  return cached('sole', () => {
    const c = canvas(512, 512); if (!c) return null;
    const x = c.getContext('2d');
    x.fillStyle = '#1c7f8b'; x.fillRect(0, 0, 512, 512);
    // foot-bed pattern: diagonal cushion wave + dots
    x.strokeStyle = 'rgba(255,255,255,.2)'; x.lineWidth = 10;
    for (let i = -512; i < 512; i += 52) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 512, 512); x.stroke(); }
    x.fillStyle = '#ffb52e'; x.strokeStyle = '#1b1210'; x.lineWidth = 12;
    x.beginPath(); x.ellipse(256, 266, 160, 202, 0, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#1b1210'; x.lineWidth = 12;
    x.setLineDash([26, 20]);
    x.beginPath(); x.ellipse(256, 266, 136, 176, 0, 0, Math.PI * 2); x.stroke();
    x.setLineDash([]);
    // cartoon "SMACK!" burst at heel
    x.save(); x.translate(256, 360); x.rotate(-.13);
    x.font = `800 62px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 18; x.strokeStyle = '#1b1210'; x.strokeText('SMACK!', 0, 0);
    x.fillStyle = '#fff4dc'; x.fillText('SMACK!', 0, 0);
    x.restore();
    x.fillStyle = '#1b1210'; x.font = `700 30px ${UI}`; x.textAlign = 'center';
    x.fillText('SIZE 9,000', 256, 226);
    return tex(c);
  });
}

export function slipperStrapTexture() {
  return cached('strap', () => {
    const c = canvas(256, 64); if (!c) return null;
    const x = c.getContext('2d');
    x.fillStyle = '#ff9f1c'; x.fillRect(0, 0, 256, 64);
    x.fillStyle = '#ffd45c';
    for (let i = -64; i < 300; i += 36) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 18, 0); x.lineTo(i + 48, 64); x.lineTo(i + 30, 64); x.fill(); }
    return tex(c);
  });
}

export function sprayLabelTexture() {
  return cached('spray', () => {
    const c = canvas(512, 256); if (!c) return null;
    const x = c.getContext('2d');
    x.fillStyle = '#ffcf3f'; x.fillRect(0, 0, 512, 256);
    x.fillStyle = '#1b1210'; x.fillRect(0, 0, 512, 26); x.fillRect(0, 230, 512, 26);
    // hazard stripes
    for (const ox of [0, 402]) {
      x.save(); x.beginPath(); x.rect(ox, 26, 110, 204); x.clip();
      x.fillStyle = '#1b1210';
      for (let i = -256; i < 512; i += 46) { x.beginPath(); x.moveTo(ox + i, 256); x.lineTo(ox + i + 22, 256); x.lineTo(ox + i + 250, 0); x.lineTo(ox + i + 228, 0); x.fill(); }
      x.fillStyle = '#ffcf3f';
      for (let i = -256; i < 512; i += 46) { x.beginPath(); x.moveTo(ox + i + 22, 256); x.lineTo(ox + i + 44, 256); x.lineTo(ox + i + 272, 0); x.lineTo(ox + i + 250, 0); x.fill(); }
      x.restore();
    }
    x.fillStyle = '#1b1210'; x.textAlign = 'center';
    x.font = `800 74px ${DISPLAY}`; x.fillText('BUG-B-GONE', 256, 116);
    x.fillStyle = '#d9342b'; x.font = `900 34px ${UI}`; x.fillText('EXTRA STRENGTH · 9999 SPRAY', 256, 168);
    x.fillStyle = '#1b1210'; x.font = `800 26px ${UI}`; x.fillText('☠  KEEPS ROACHES AWAY (ALLEGEDLY)', 256, 208);
    return tex(c);
  });
}

export function floorMarkerTexture(kind) {
  return cached('marker:' + kind, () => {
    const c = canvas(512, 512); if (!c) return null;
    const x = c.getContext('2d');
    const col = kind === 'slipper' ? '#ff4b44' : '#8dff4f';
    const col2 = kind === 'slipper' ? '#ffb52e' : '#38d6ff';
    const g = x.createRadialGradient(256, 256, 40, 256, 256, 250);
    g.addColorStop(0, col + '55'); g.addColorStop(.72, col + '2e'); g.addColorStop(1, col + '00');
    x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    x.strokeStyle = col; x.lineWidth = 14; x.setLineDash([36, 22]);
    x.beginPath(); x.arc(256, 256, 214, 0, Math.PI * 2); x.stroke();
    x.setLineDash([]);
    x.strokeStyle = col2; x.lineWidth = 8;
    x.beginPath(); x.arc(256, 256, 176, 0, Math.PI * 2); x.stroke();
    // corner wedges
    x.fillStyle = col;
    for (let i = 0; i < 4; i++) {
      x.save(); x.translate(256, 256); x.rotate(i * Math.PI / 2 + Math.PI / 4);
      x.beginPath(); x.moveTo(196, -22); x.lineTo(236, 0); x.lineTo(196, 22); x.closePath(); x.fill();
      x.restore();
    }
    x.font = `800 54px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 10; x.strokeStyle = '#1b1210';
    const msg = kind === 'slipper' ? 'DANGER!' : 'TOXIC!';
    x.strokeText(msg, 256, 256); x.fillStyle = col2; x.fillText(msg, 256, 256);
    return tex(c);
  });
}

export function badgeTexture(text, bg = '#ffb52e', fg = '#1b1210') {
  return cached('badge:' + text + bg, () => {
    const c = canvas(256, 96); if (!c) return null;
    const x = c.getContext('2d');
    x.clearRect(0, 0, 256, 96);
    x.fillStyle = '#1b1210'; rrect(x, 8, 12, 240, 72, 24); x.fill();
    x.fillStyle = bg; rrect(x, 8, 6, 240, 72, 24); x.fill();
    x.lineWidth = 6; x.strokeStyle = '#1b1210'; x.stroke();
    x.fillStyle = fg; x.font = `800 44px ${DISPLAY}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, 128, 44);
    return tex(c);
  });
}

// ----------------------------- Meshes --------------------------------------
export function createRingMesh(color = 0x9dff5a, inner = 0.36, outer = 0.47, opacity = 0.9) {
  const geo = new THREE.RingGeometry(inner, outer, 36);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 4;
  return m;
}

export function createBlobShadow() {
  const geo = new THREE.CircleGeometry(0.36, 18);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 1;
  return m;
}

export function createSadFaceSprite() {
  const mat = new THREE.SpriteMaterial({ map: sadFaceTexture(), transparent: true, depthWrite: false, depthTest: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(0.8, 0.8, 1);
  s.center.set(0.5, 0.5);
  s.renderOrder = 12;
  s.visible = false;
  s.userData.baseScale = 0.8;
  return s;
}

export function createSlipper() {
  const g = new THREE.Group();
  g.name = 'giantSlipper';
  // Rounded flip-flop sole silhouette
  const w = 1.12, l = 1.68;
  const s = new THREE.Shape();
  s.moveTo(0, -l);
  s.bezierCurveTo(w * 0.72, -l, w * 0.9, -l * 0.55, w * 0.82, -l * 0.1);
  s.bezierCurveTo(w * 0.78, l * 0.25, w * 0.98, l * 0.62, w * 0.78, l * 0.86);
  s.bezierCurveTo(w * 0.5, l * 1.1, -w * 0.5, l * 1.1, -w * 0.78, l * 0.86);
  s.bezierCurveTo(-w * 0.98, l * 0.62, -w * 0.78, l * 0.25, -w * 0.82, -l * 0.1);
  s.bezierCurveTo(-w * 0.9, -l * 0.55, -w * 0.72, -l, 0, -l);
  const depth = 0.24;
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.045, bevelSegments: 2, curveSegments: 14 });
  geo.rotateX(Math.PI / 2); // shape Y (toe) -> +Z, extrusion thickness -> -Y
  geo.translate(0, depth + 0.035, 0); // lift so the sole's bottom rests on y=0
  geo.computeVertexNormals();
  const soleTex = slipperSoleTexture();
  const side = new THREE.MeshStandardMaterial({ color: 0x143740, roughness: 0.85, metalness: 0.02 });
  const top = new THREE.MeshStandardMaterial({ map: soleTex, color: 0xffffff, roughness: 0.72, metalness: 0.02 });
  if (soleTex) { soleTex.wrapS = soleTex.wrapT = THREE.ClampToEdgeWrapping; soleTex.repeat.set(0.42, 0.42); soleTex.offset.set(0.5, 0.5); }
  const sole = new THREE.Mesh(geo, [top, side]);
  sole.name = 'sole';
  g.add(sole);

  // Strap arch
  const pts = [
    new THREE.Vector3(-1.02, 0.3, 0.34), new THREE.Vector3(-0.94, 0.56, 0.28), new THREE.Vector3(-0.54, 0.76, 0.2),
    new THREE.Vector3(0, 0.83, 0.18), new THREE.Vector3(0.54, 0.76, 0.2), new THREE.Vector3(0.94, 0.56, 0.28), new THREE.Vector3(1.02, 0.3, 0.34),
  ];
  const strapGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.125, 8, false);
  const strapMat = new THREE.MeshStandardMaterial({ map: slipperStrapTexture(), color: 0xffffff, roughness: 0.6 });
  const strap = new THREE.Mesh(strapGeo, strapMat);
  strap.name = 'strap';
  g.add(strap);
  const anchorMat = new THREE.MeshStandardMaterial({ color: 0x1c7f8b, roughness: 0.7 });
  for (const sx of [-1.04, 1.04]) {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.18, 10), anchorMat);
    a.position.set(sx, 0.3, 0.35);
    g.add(a);
  }
  // Toe grip ridges
  const gripMat = new THREE.MeshStandardMaterial({ color: 0xffb52e, roughness: 0.8 });
  for (let i = 0; i < 3; i++) {
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.52 - i * 0.08, 0.045, 0.11), gripMat);
    ridge.position.set(0, 0.325, -1.08 + i * 0.21);
    ridge.rotation.y = (i - 1) * 0.12;
    g.add(ridge);
  }
  g.userData = { radius: 1.38, soleHeight: 0.24 };
  return g;
}

export function createSprayCan() {
  const g = new THREE.Group();
  g.name = 'sprayCan';
  const label = sprayLabelTexture();
  const bodyMat = new THREE.MeshStandardMaterial({ map: label, color: 0xffffff, roughness: 0.42, metalness: 0.25 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.86, 18, 1, false), bodyMat);
  body.position.y = 0.55;
  g.add(body);
  const metal = new THREE.MeshStandardMaterial({ color: 0xc7ccd2, roughness: 0.32, metalness: 0.8 });
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.375, 0.07, 18), metal);
  rim.position.y = 0.11; g.add(rim);
  const rim2 = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.365, 0.05, 18), metal);
  rim2.position.y = 0.98; g.add(rim2);
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0xffcf3f, roughness: 0.45, metalness: 0.15 });
  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.36, 0.18, 18), shoulderMat);
  shoulder.position.y = 1.09; g.add(shoulder);
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd9342b, roughness: 0.45, metalness: 0.15 });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.15, 16), capMat);
  cap.position.y = 1.22; g.add(cap);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.140, 10), new THREE.MeshStandardMaterial({ color: 0xfff4dc, roughness: 0.5 }));
  nozzle.rotation.x = Math.PI / 2; nozzle.position.set(0, 1.24, 0.27); g.add(nozzle);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.08, 8), new THREE.MeshStandardMaterial({ color: 0x1b1210 }));
  tip.rotation.x = Math.PI / 2; tip.position.set(0, 1.24, 0.36); g.add(tip);
  // Little danger ring at base
  const ring = createRingMesh(0xffcf3f, 0.4, 0.47, 0.55);
  ring.position.y = 0.03; g.add(ring);
  g.userData = { height: 1.36, nozzleLocal: new THREE.Vector3(0, 1.24, 0.42) };
  return g;
}

export function createPrison() {
  const g = new THREE.Group();
  g.name = 'roachPrison';
  const wood = new THREE.MeshStandardMaterial({ color: 0x6d4527, roughness: 0.85 });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x432916, roughness: 0.9 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.36, metalness: 0.75 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc42e, roughness: 0.3, metalness: 0.7 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.14, 1.65), wood);
  base.position.y = 0.13; g.add(base);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.06, 1.75), woodDark);
  trim.position.y = 0.04; g.add(trim);
  const H = 1.6, y0 = 0.2, rad = 0.036;
  const barGeo = new THREE.CylinderGeometry(rad, rad, H, 6);
  const addBar = (x, z, h = H, y = y0 + H / 2) => {
    const m = new THREE.Mesh(barGeo, iron); m.scale.y = h / H; m.position.set(x, y, z); g.add(m); return m;
  };
  // Corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBar(sx * 1.1, sz * 0.75, H + 0.25, y0 + H / 2 + 0.1);
  // Front gate bars (spacing ~0.27), leave center gate slightly denser with frame
  for (let i = -3.5; i <= 3.5; i++) addBar(i * 0.275, 0.75);
  // Back bars
  for (let i = -4; i <= 4; i++) addBar(i * 0.262, -0.75);
  // Side bars
  for (const sx of [-1.1, 1.1]) for (let i = -2; i <= 2; i++) addBar(sx, i * 0.27);
  // Top + mid rails
  const railGeo = new THREE.BoxGeometry(2.3, 0.07, 0.07);
  for (const z of [0.75, -0.75]) for (const y of [y0 + H, y0 + 0.72]) {
    const r = new THREE.Mesh(railGeo, iron); r.position.set(0, y, z); g.add(r);
  }
  const sideRailGeo = new THREE.BoxGeometry(0.07, 0.07, 1.56);
  for (const sx of [-1.1, 1.1]) for (const y of [y0 + H, y0 + 0.72]) {
    const r = new THREE.Mesh(sideRailGeo, iron); r.position.set(sx, y, 0); g.add(r);
  }
  // Little ball feet
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), gold);
    f.position.set(sx * 1.05, 0.02, sz * 0.7); g.add(f);
  }
  // Lock plate
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.08), gold);
  lock.position.set(0, y0 + 0.72, 0.8); g.add(lock);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.025, 6, 12, Math.PI), gold);
  shackle.position.set(0, y0 + 0.85, 0.8); g.add(shackle);
  // Sign
  const sc = canvas(512, 192);
  if (sc) {
    const x = sc.getContext('2d');
    x.fillStyle = '#8f1d19'; rrect(x, 6, 6, 500, 180, 26); x.fill();
    x.lineWidth = 14; x.strokeStyle = '#ffc42e'; x.stroke();
    x.fillStyle = '#fff4dc'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `800 88px ${DISPLAY}`;
    x.fillText('ROACH JAIL', 256, 82);
    x.font = `800 30px ${UI}`; x.fillStyle = '#ffc42e';
    x.fillText('★ NO SNACKS · NO ESCAPE ★', 256, 148);
  }
  const signTex = tex(sc);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6, metalness: 0.1 });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.72, 0.07), [woodDark, woodDark, woodDark, woodDark, signMat, woodDark]);
  sign.position.set(0, 2.15, 0.84); sign.rotation.x = 0.09; g.add(sign);
  // Chains/rods holding sign
  for (const sx of [-0.72, 0.72]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 5), iron);
    rod.position.set(sx, 1.96, 0.76); g.add(rod);
  }
  g.userData = { width: 2.35, depth: 1.65, height: 2.45, interior: { x: 0, z: 0.05, r: 0.72 } };
  return g;
}

export function createFloorMarker(kind) {
  const geo = new THREE.PlaneGeometry(3.4, 3.4);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: floorMarkerTexture(kind), transparent: true, opacity: 0.95, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 3;
  m.visible = false;
  return m;
}

const _pickupGeos = {};
const _pickupMats = {};
function pickupGeo(key, make) { return _pickupGeos[key] || (_pickupGeos[key] = make()); }
function glowMat(color, add = true) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.9, depthWrite: false,
    blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** Floating power-up pickup. Origin at ground y=0. */
export function createPickupMesh(type) {
  const color = POWERUP_COLORS[type] || 0xffffff;
  const g = new THREE.Group();
  g.name = 'pickup:' + type;
  const glow = new THREE.Mesh(
    pickupGeo('ico', () => new THREE.IcosahedronGeometry(0.26, 1)),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, depthWrite: false }),
  );
  glow.position.y = 0.55; g.add(glow);
  const ringMat = glowMat(color);
  const ring = new THREE.Mesh(pickupGeo('ring', () => new THREE.TorusGeometry(0.38, 0.028, 6, 26)), ringMat);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.55; ring.renderOrder = 5; g.add(ring);
  const ring2 = new THREE.Mesh(pickupGeo('ring', () => new THREE.TorusGeometry(0.38, 0.028, 6, 26)), glowMat(color));
  ring2.position.y = 0.55; ring2.renderOrder = 5; g.add(ring2);
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: powerupIconTexture(type), transparent: true, depthWrite: false, depthTest: false }));
  icon.scale.set(0.56, 0.56, 1); icon.position.y = 1.16; icon.renderOrder = 11; g.add(icon);
  const ringBase = createRingMesh(color, 0.16, 0.3, 0.42);
  ringBase.position.y = 0.035; g.add(ringBase);
  const phase = Math.random() * 6.28;
  g.userData = {
    type, color, phase,
    update(time) {
      glow.position.y = 0.55 + Math.sin(time * 2.2 + phase) * 0.08;
      icon.position.y = 1.16 + Math.sin(time * 2.2 + phase + 0.5) * 0.07;
      ring.position.y = 0.55 + Math.sin(time * 2.2 + phase) * 0.08;
      ring.rotation.z = time * 1.6 + phase;
      ring2.position.y = ring.position.y;
      ring2.rotation.y = time * 1.1 + phase; ring2.rotation.x = 0.7;
      ringMat.opacity = 0.65 + Math.sin(time * 3 + phase) * 0.25;
      ringBase.scale.setScalar(1 + Math.sin(time * 3 + phase) * 0.12);
      g.rotation.y = Math.sin(time * 1.3 + phase) * 0.2;
    },
  };
  return g;
}

const CRUMB_MATS = [];
function crumbMat(color) {
  let m = CRUMB_MATS.find((x) => x.color.getHex() === color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.9 }); CRUMB_MATS.push(m); }
  return m;
}
const CRUMB_GEO = () => pickupGeo('crumbLump', () => new THREE.DodecahedronGeometry(0.1, 0));
const SPARK_MAT = () => glowMat(0xffd066, true);

/** Glowing crumb cluster at ground origin. */
export function createCrumbMesh(seed = 0) {
  const g = new THREE.Group();
  g.name = 'crumb';
  const cols = [0xe6a94e, 0xc98835, 0xffd27a, 0xe6a94e];
  const lumps = [];
  const layout = [[0, 0.1, 0, 1.15], [0.13, 0.085, 0.07, 0.85], [-0.11, 0.08, 0.09, 0.8], [0.02, 0.075, -0.13, 0.9]];
  for (let i = 0; i < layout.length; i++) {
    const [lx, ly, lz, s] = layout[i];
    const m = new THREE.Mesh(CRUMB_GEO(), crumbMat(cols[(i + seed) % cols.length]));
    m.position.set(lx, ly, lz); m.scale.setScalar(s);
    m.rotation.set(seed + i, seed * 2 + i, i);
    g.add(m); lumps.push(m);
  }
  const halo = createRingMesh(0xffd066, 0.2, 0.34, 0.34);
  halo.position.y = 0.03; g.add(halo);
  // tiny twinkle star
  const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: powerupIconTexture('speed'), transparent: true, opacity: 0.9, depthWrite: false, color: 0xffe38a }));
  // use a simple additive diamond instead of bolt icon
  const spark = new THREE.Mesh(pickupGeo('spark', () => new THREE.OctahedronGeometry(0.055, 0)), SPARK_MAT());
  spark.position.set(0.09, 0.3, -0.05); g.add(spark);
  g.remove(star);
  star.material.dispose();
  const phase = seed * 1.7;
  g.userData = {
    phase,
    update(time, active = true) {
      g.visible = active;
      if (!active) return;
      const pul = 0.86 + Math.sin(time * 3 + phase) * 0.14;
      halo.scale.setScalar(pul * 1.1);
      halo.material.opacity = 0.25 + Math.sin(time * 3 + phase) * 0.12;
      spark.position.y = 0.3 + Math.sin(time * 2.6 + phase) * 0.05;
      spark.rotation.y = time * 2 + phase;
      lumps[0].position.y = 0.1 + Math.sin(time * 2 + phase) * 0.018;
      g.rotation.y = Math.sin(time * 0.8 + phase) * 0.25;
    },
  };
  return g;
}

// ----------------------------- Rope rig ------------------------------------
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Verlet rope rendered with an InstancedMesh. The first `wrapCount` points
 * spiral around `target` (a roach), the remaining points flow as a chain to
 * an anchor (jail / post). All points are in world space.
 */
export class RopeRig {
  constructor(material, opts = {}) {
    this.segments = opts.segments ?? 34;
    this.wrapCount = opts.wrapCount ?? 22;
    this.radius = opts.radius ?? 0.024;
    this.group = new THREE.Group();
    this.group.name = 'ropeRig';
    const geo = new THREE.CylinderGeometry(this.radius, this.radius, 1, 6, 1, true);
    const mat = material || new THREE.MeshStandardMaterial({ color: 0xb58a5a, roughness: 0.9 });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.segments - 1);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'rope';
    this.group.add(this.mesh);
    this.points = [];
    this.prev = [];
    this.wrapped = [];
    for (let i = 0; i < this.segments; i++) {
      this.points.push(new THREE.Vector3());
      this.prev.push(new THREE.Vector3());
      this.wrapped.push(new THREE.Vector3());
    }
    this.initialized = false;
    this.anchor = new THREE.Vector3();
    this.lastAnchor = new THREE.Vector3(999, 999, 999);
    this.wrapProgress = 0;
    this.group.visible = false;
  }

  reset() { this.initialized = false; this.wrapProgress = 0; }

  setVisible(v) { this.group.visible = v; }

  _computeWrapped(targetObj) {
    const n = this.wrapCount;
    const q = targetObj.quaternion;
    const p = targetObj.position;
    for (let i = 0; i < n; i++) {
      const o = i / Math.max(1, n - 1);
      const lx = Math.cos(o * Math.PI * 8) * 0.17;
      const ly = Math.sin(o * Math.PI * 8) * 0.13 + 0.16;
      const lz = (o - 0.5) * 0.46;
      _v1.set(lx, ly, lz).applyQuaternion(q).add(p);
      this.wrapped[i].copy(_v1);
    }
  }

  _computeAnchor(anchorObj) {
    anchorObj.updateMatrixWorld();
    anchorObj.getWorldPosition(this.anchor);
    this.anchor.y += 0.18;
  }

  update(dt, time, targetObj, anchorObj, wrapSpeed = 1) {
    if (!targetObj || !anchorObj || !this.group.visible) return;
    targetObj.updateMatrixWorld();
    dt = Math.min(Math.max(dt, 0.001), 0.05);
    const n = this.wrapCount, S = this.segments;
    this._computeWrapped(targetObj);
    this._computeAnchor(anchorObj);
    const freeCount = S - n;
    if (!this.initialized || this.lastAnchor.distanceToSquared(this.anchor) > 6.25) {
      for (let i = 0; i < S; i++) {
        const t = i < n ? 0 : (i - n) / Math.max(1, freeCount - 1);
        const a = i < n ? this.wrapped[i] : this.wrapped[n - 1];
        _v2.copy(a).lerp(this.anchor, t);
        this.points[i].copy(_v2);
        this.prev[i].copy(_v2);
      }
      this.lastAnchor.copy(this.anchor);
      this.initialized = true;
      this.wrapProgress = 0;
    } else {
      this.lastAnchor.copy(this.anchor);
    }
    // Progressive spiral wrap: points converge to the wrapped spiral
    const targetProg = Math.min(1, this.wrapProgress + dt * wrapSpeed * 2.4);
    this.wrapProgress = targetProg;
    for (let i = 0; i < n; i++) {
      const start = (i / n) * 0.55;
      const f = Math.max(0, Math.min(1, (targetProg - start) / 0.45));
      this.points[i].lerp(this.wrapped[i], f);
      this.prev[i].lerp(this.points[i], f);
    }
    // Verlet on free points
    const damp = 0.94;
    const g = 0.008 * (dt * 60);
    for (let i = n; i < S; i++) {
      const p = this.points[i], pr = this.prev[i];
      _v1.subVectors(p, pr).multiplyScalar(damp);
      pr.copy(p);
      p.add(_v1);
      const skipGrav = i === S - 1 ? 0.35 : 1;
      p.y -= g * skipGrav;
    }
    // Distance constraints
    const anchorPos = this.anchor;
    const restLen = Math.max(0.05, this.points[n - 1].distanceTo(anchorPos) / Math.max(1, S - n)) * 1.08;
    for (let it = 0; it < 6; it++) {
      this.points[S - 1].copy(anchorPos);
      for (let i = n; i < S; i++) {
        const c = this.points[i - 1], l = this.points[i];
        _v2.subVectors(l, c);
        const len = _v2.length() || 0.0001;
        _v2.multiplyScalar((len - restLen) / len);
        if (i === n) {
          l.sub(_v2); // first free point: full correction
        } else {
          _v2.multiplyScalar(0.5);
          c.add(_v2); l.sub(_v2);
        }
        if (l.y < 0.03) l.y = 0.03;
      }
    }
    this.points[S - 1].copy(anchorPos);
    // Write instance transforms
    for (let i = 0; i < S - 1; i++) {
      const a = this.points[i], b = this.points[i + 1];
      _v3.subVectors(b, a);
      const len = _v3.length() || 0.0001;
      _v3.multiplyScalar(1 / len);
      _v2.addVectors(a, b).multiplyScalar(0.5);
      _q.setFromUnitVectors(_up, _v3);
      _s.set(1, len, 1);
      _m4.compose(_v2, _q, _s);
      this.mesh.setMatrixAt(i, _m4);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    if (this.mesh.material?.dispose) this.mesh.material.dispose();
  }
}
