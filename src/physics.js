// ---------------------------------------------------------------------------
// Roach Spy: PANIC! — collision world + roach movement physics
// Roaches walk on the floor, auto-climb walls up to y≈2, and get a short
// 1.3s ×1.5 "fly" burst (4s cooldown). No free flight.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export const BODY_RADIUS = 0.26;
export const ROACH_MAX_Y = 2.0;
export const FLY_TIME = 1.3;
export const FLY_CD = 4.0;
export const FLY_Y = 1.0;
export const FLY_MULT = 1.5;

const _ray = new THREE.Ray();
const _raycaster = new THREE.Raycaster();
_raycaster.firstHitOnly = true;

/**
 * CollisionWorld: analytic bounds walls + box obstacles + optional geometry
 * gathered from the fitted map GLB. Ray queries are accelerated with MeshBVH.
 */
export class CollisionWorld {
  constructor({ halfW, halfD, boxes = [], triangles = null, height = 3.2 }) {
    this.halfW = halfW;
    this.halfD = halfD;
    this.height = height;
    this.radius = BODY_RADIUS;
    const pos = [];
    const pushQuad = (a, b, c, d) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
    // Boundary walls (inner faces). Inward-facing so normals point into arena.
    const W = halfW + 0.05;
    const D = halfD + 0.05;
    const H = height + 1.5;
    pushQuad([-W, -1, -D], [W, -1, -D], [W, H, -D], [-W, H, -D]); // north (-Z), normal +Z
    pushQuad([W, -1, D], [-W, -1, D], [-W, H, D], [W, H, D]); // south (+Z), normal -Z
    pushQuad([-W, -1, D], [-W, -1, -D], [-W, H, -D], [-W, H, D]); // west (-X), normal +X
    pushQuad([W, -1, -D], [W, -1, D], [W, H, D], [W, H, -D]); // east (+X), normal -X
    // Box obstacles: boxes [{x,z,hx,hz,h}] (axis aligned, centre x/z).
    for (const b of boxes) {
      const { x, z, hx, hz } = b;
      const h = b.h ?? H;
      const x0 = x - hx, x1 = x + hx, z0 = z - hz, z1 = z + hz;
      // west face (+X normal)
      pushQuad([x0, -1, z1], [x0, -1, z0], [x0, h, z0], [x0, h, z1]);
      // east face (-X normal)
      pushQuad([x1, -1, z0], [x1, -1, z1], [x1, h, z1], [x1, h, z0]);
      // north face (+Z normal)
      pushQuad([x0, -1, z0], [x1, -1, z0], [x1, h, z0], [x0, h, z0]);
      // south face (-Z normal)
      pushQuad([x1, -1, z1], [x0, -1, z1], [x0, h, z1], [x1, h, z1]);
    }
    if (triangles && triangles.length) {
      for (let i = 0; i < triangles.length; i++) pos.push(triangles[i]);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    let bvh = null;
    try {
      bvh = new MeshBVH(geom);
      geom.boundsTree = bvh;
      this.mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      this.mesh.matrixAutoUpdate = false;
      this.mesh.updateMatrixWorld(true);
      this.bvh = bvh;
    } catch (err) {
      console.warn('[physics] BVH failed, falling back to bounds only', err);
      this.mesh = null;
      this.bvh = null;
      this.fallback = true;
    }
  }

  /**
   * Cast a ray. Returns first hit whose normal is mostly horizontal
   * (walls / box sides), or null. Origin: {x,y,z}, dir unit vector.
   */
  raycast(ox, oy, oz, dx, dy, dz, far = 60) {
    if (!this.mesh) return null;
    _ray.origin.set(ox, oy, oz);
    _ray.direction.set(dx, dy, dz);
    _raycaster.ray.copy(_ray);
    _raycaster.near = 0;
    _raycaster.far = far;
    let hits;
    try {
      hits = _raycaster.intersectObject(this.mesh, false);
    } catch {
      return null;
    }
    for (const h of hits) {
      if (!h.face) continue;
      const n = h.face.normal;
      if (Math.abs(n.y) > 0.62) continue; // ignore floors / ramps
      return {
        dist: h.distance,
        nx: n.x, ny: 0, nz: n.z,
        x: h.point.x, y: h.point.y, z: h.point.z,
      };
    }
    return null;
  }

  /** True if a disc of radius r at (x,z) has no wall inside `look` units. */
  isFree(x, z, r = 0.45, look = 1.1) {
    if (Math.abs(x) > this.halfW - r || Math.abs(z) > this.halfD - r) return false;
    const y = 0.42;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a);
      const hit = this.raycast(x, y, z, dx, 0, dz, look);
      if (hit && hit.dist < look) return false;
    }
    return true;
  }

  /** Push a point out of walls (used for spawn rescue / camera). */
  pushOut(x, z, r = 0.3) {
    let px = Math.max(-this.halfW + r, Math.min(this.halfW - r, x));
    let pz = Math.max(-this.halfD + r, Math.min(this.halfD - r, z));
    for (let iter = 0; iter < 2; iter++) {
      const hit = this.raycast(px, 0.4, pz, 0, 0, 1, 0.001);
      if (hit && hit.dist < 0.001) break;
      // probe 4 directions: if wall within r, step away from hit normal
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + iter * 0.4;
        const dx = Math.sin(a), dz = Math.cos(a);
        const h = this.raycast(px, 0.4, pz, dx, 0, dz, r);
        if (h) {
          px -= dx * (r - h.dist + 0.02);
          pz -= dz * (r - h.dist + 0.02);
        }
      }
    }
    return { x: px, z: pz };
  }
}

/**
 * Extract obstacle triangles from a fitted map scene (array of meshes) in world
 * space, capped for performance. Also returns box layout fallback for library.
 */
export function extractCollisionTriangles(root, budget = 160000) {
  root.updateMatrixWorld(true);
  const out = [];
  const v = new THREE.Vector3();
  let count = 0;
  const addTri = (a, b, c) => {
    if (count >= budget) return;
    out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    count++;
  };
  root.traverse((o) => {
    if (!o.isMesh || count >= budget) return;
    const g = o.geometry;
    if (!g || !g.attributes || !g.attributes.position) return;
    const p = g.attributes.position;
    const idx = g.index;
    const m = o.matrixWorld;
    const step = 1; // keep detail; budget guards cost
    const triCount = idx ? idx.count / 3 : p.count / 3;
    if (triCount > 90000) return; // skip absurdly dense meshes (e.g. dust) to stay fast
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const a = new THREE.Vector3().fromBufferAttribute(p, i0).applyMatrix4(m);
      const b = new THREE.Vector3().fromBufferAttribute(p, i1).applyMatrix4(m);
      const c = new THREE.Vector3().fromBufferAttribute(p, i2).applyMatrix4(m);
      // Skip geometry far below floor or absurdly high (ceilings).
      const maxY = Math.max(a.y, b.y, c.y);
      const minY = Math.min(a.y, b.y, c.y);
      if (maxY < -0.4 || minY > 2.6) continue;
      // Skip tiny triangles (dust / decals)
      const area = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).length() * 0.5;
      if (area < 0.0025) continue;
      addTri(a, b, c);
      if (count >= budget) return;
    }
    void v; void step;
  });
  return out;
}

// ---------------------------------------------------------------------------
// Roach body stepping
// ---------------------------------------------------------------------------
export function createBody(x = 0, z = 0, yaw = Math.PI) {
  return {
    x, z, y: 0, yaw,
    flyT: 0, flyCd: 0,
    stun: 0,
    climb: false,
    flyUsed: false,
  };
}

/**
 * Advance one roach body.
 * body: {x,z,y,yaw,flyT,flyCd,stun,climb,flyUsed}
 * input: {forward, strafe, fly} — forward/strafe in [-1,1] camera-relative.
 * opts: { speed, canClimb=true, canFly=true, fixedY=null, frozen=false, climbRate=1.7, fallRate=4.2 }
 * Returns { moved, hitWall, climbed, flying, triedFly, nx, nz } (nx,nz = wish dir).
 */
export function stepRoach(body, input, dt, world, opts = {}) {
  const speedBase = opts.speed ?? 2.0;
  const canClimb = opts.canClimb !== false;
  const canFly = opts.canFly !== false;
  const result = { moved: 0, hitWall: false, climbed: false, flying: false, triedFly: false, nx: 0, nz: 0 };
  dt = Math.min(dt, 0.05);
  body.stun = Math.max(0, (Number(body.stun) || 0) - dt);
  body.flyCd = Math.max(0, (Number(body.flyCd) || 0) - dt);
  body.flyT = Math.max(0, (Number(body.flyT) || 0) - dt);

  const forward = opts.frozen ? 0 : Number(input?.forward) || 0;
  const strafe = opts.frozen ? 0 : Number(input?.strafe) || 0;
  if (input?.fly && body.flyCd <= 0 && body.stun <= 0 && canFly && !opts.frozen) {
    body.flyT = FLY_TIME;
    body.flyCd = FLY_CD;
    result.triedFly = true;
  }
  const flying = body.flyT > 0;
  result.flying = flying;

  const yaw = body.yaw;
  let wx = forward * Math.sin(yaw) - strafe * Math.cos(yaw);
  let wz = forward * Math.cos(yaw) + strafe * Math.sin(yaw);
  let mag = Math.hypot(wx, wz);
  if (mag > 1) { wx /= mag; wz /= mag; mag = 1; }
  let moved = 0;
  let hitWall = false;

  if (mag > 0.01 && body.stun <= 0) {
    const speed = speedBase * mag * (flying ? FLY_MULT : 1);
    let dx = (wx / mag) * speed * dt;
    let dz = (wz / mag) * speed * dt;
    const len = Math.hypot(dx, dz);
    const ox = body.x, oz = body.z, oy = body.y + 0.38;
    const nxDir = dx / (len || 1), nzDir = dz / (len || 1);
    result.nx = wx; result.nz = wz;
    const hit = world.raycast(ox, oy, oz, nxDir, 0, nzDir, len + world.radius + 0.06);
    if (hit && hit.dist <= len + world.radius + 0.06) {
      hitWall = true;
      result.hitWall = true;
      // Slide along wall tangent
      const n = { x: hit.nx, z: hit.nz };
      const into = dx * n.x + dz * n.z;
      // Move up to contact minus radius along normal
      const room = Math.max(0, hit.dist - world.radius);
      dx = nxDir * Math.min(len, room) + (dx - into * n.x) * 1.0;
      dz = nzDir * Math.min(len, room) + (dz - into * n.z) * 1.0;
      // remove remaining into-wall velocity
      const into2 = dx * n.x + dz * n.z;
      if (into2 < 0) { dx -= into2 * n.x; dz -= into2 * n.z; }
      // Second probe along slide direction to avoid corner tunneling
      const sl = Math.hypot(dx, dz);
      if (sl > 1e-5) {
        const sx = dx / sl, sz = dz / sl;
        const hit2 = world.raycast(ox, oy, oz, sx, 0, sz, sl + world.radius + 0.04);
        if (hit2 && hit2.dist <= sl + world.radius + 0.04) {
          const room2 = Math.max(0, hit2.dist - world.radius);
          const overshoot = Math.max(0, sl - room2);
          dx -= sx * overshoot * 0.96;
          dz -= sz * overshoot * 0.96;
        }
      }
      if (canClimb && !flying && body.y < ROACH_MAX_Y - 0.001) {
        body.y = Math.min(ROACH_MAX_Y, body.y + (opts.climbRate ?? 1.7) * dt * Math.min(1, mag + 0.35));
        result.climbed = true;
      }
    }
    body.x += dx;
    body.z += dz;
    moved = Math.hypot(dx, dz) / Math.max(dt, 1e-4);
  }

  // Vertical behaviour
  if (opts.fixedY != null) {
    body.y = opts.fixedY;
  } else if (flying) {
    body.y += (FLY_Y - body.y) * Math.min(1, dt * 9);
    if (body.y > FLY_Y) body.y = FLY_Y;
  } else {
    const onWallPush = result.climbed || (hitWall && canClimb && body.y > 0.02);
    if (!onWallPush) {
      // fell off wall / never climbed: glide down to the floor
      body.y = Math.max(0, body.y - (opts.fallRate ?? 4.2) * dt);
    }
  }
  // Hard clamp inside arena bounds (safety net against tunneling)
  const bR = world.radius;
  body.x = Math.max(-world.halfW + bR, Math.min(world.halfW - bR, body.x));
  body.z = Math.max(-world.halfD + bR, Math.min(world.halfD - bR, body.z));
  body.y = Math.max(0, Math.min(ROACH_MAX_Y + 0.1, body.y));
  body.climb = body.y > 0.06 && !flying;

  result.moved = moved;
  return result;
}

/** Distance helper (2D, XZ). */
export function dist2(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}
