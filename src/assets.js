// Asset loading with accurate byte-level progress, caching and skeleton-safe cloning.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_BYTES, MAPS, modelsForMap } from './config.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

/** Resolve a public model URL relative to the deployed page (works on Pages subpaths). */
export function modelUrl(name) {
  return new URL(`models/${name}.glb`, document.baseURI).href;
}

/** Fetch a GLB with streaming byte progress (falls back to content-length/declared size). */
async function fetchGLB(name, onBytes) {
  const expected = MODEL_BYTES[name] || 0;
  const res = await fetch(modelUrl(name), { cache: 'force-cache' });
  if (!res.ok) throw new Error(`Could not load model “${name}” (${res.status})`);
  let buffer;
  const total = Number(res.headers.get('content-length')) || expected;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    let lastReported = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      // Report using declared byte weights so the bar never runs backwards.
      const units = total > 0 ? (received / total) * expected : value.byteLength;
      const delta = Math.max(0, units - lastReported);
      lastReported += delta;
      if (delta > 0) onBytes(delta, received, total);
    }
    if (lastReported < expected) onBytes(expected - lastReported, received, total || received);
    buffer = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      buffer.set(c, offset);
      offset += c.byteLength;
    }
    buffer = buffer.buffer;
  } else {
    buffer = await res.arrayBuffer();
    onBytes(expected || buffer.byteLength, buffer.byteLength, expected || buffer.byteLength);
  }
  const gltf = await loader.parseAsync(buffer, new URL('models/', document.baseURI).href);
  return gltf;
}

export class GameAssets {
  constructor() {
    /** @type {Map<string, any>} */
    this.raw = new Map();
    /** @type {Map<string, Promise<any>>} */
    this.inflight = new Map();
    this.failed = new Map();
  }

  has(name) {
    return this.raw.has(name);
  }

  hasModels(names) {
    return names.every((n) => this.raw.has(n));
  }

  get(name) {
    return this.raw.get(name);
  }

  cloneScene(name) {
    const gltf = this.raw.get(name);
    if (!gltf) throw new Error(`Model “${name}” is not loaded`);
    return cloneSkeleton(gltf.scene);
  }

  /** Load one GLB, deduplicating concurrent requests. Returns the gltf. */
  loadOne(name, onBytes = () => {}) {
    if (this.raw.has(name)) return Promise.resolve(this.raw.get(name));
    if (this.inflight.has(name)) {
      return this.inflight.get(name).then((gltf) => {
        // For late subscribers, just report the full weight once.
        onBytes(MODEL_BYTES[name] || 0);
        return gltf;
      });
    }
    const p = fetchGLB(name, onBytes)
      .then((gltf) => {
        this.raw.set(name, gltf);
        this.inflight.delete(name);
        return gltf;
      })
      .catch((err) => {
        this.inflight.delete(name);
        this.failed.set(name, err);
        throw err;
      });
    this.inflight.set(name, p);
    return p;
  }

  /** Ensure a set of models is loaded, reporting combined 0..1 progress. */
  async ensureModels(names, onProgress = () => {}, label = '') {
    const missing = names.filter((n) => !this.raw.has(n));
    if (!missing.length) {
      onProgress(1, label);
      return;
    }
    const weights = {};
    for (const n of missing) weights[n] = MODEL_BYTES[n] || 1;
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    const bytes = {};
    let loaded = 0;
    const report = () => {
      const p = Math.max(0, Math.min(1, loaded / total));
      onProgress(p, label);
    };
    report();
    await Promise.all(
      missing.map((name) =>
        this.loadOne(name, (delta) => {
          bytes[name] = (bytes[name] || 0) + delta;
          loaded = Object.values(bytes).reduce((a, b) => a + b, 0);
          report();
        }),
      ),
    );
    loaded = total;
    report();
  }

  /** Load everything needed for a specific map (core roach/rope + map models). */
  ensureMap(mapId, onProgress = () => {}) {
    const cfg = MAPS[mapId];
    const keys = modelsForMap(mapId);
    if (!cfg) return Promise.reject(new Error(`Unknown map ${mapId}`));
    return this.ensureModels(keys, onProgress, cfg.name);
  }

  /** Rope texture comes embedded in rope.glb. */
  getRopeTexture() {
    const gltf = this.raw.get('rope');
    if (!gltf) return null;
    let tex = null;
    gltf.scene.traverse((o) => {
      if (o.isMesh && o.material && o.material.map) tex = o.material.map;
    });
    return tex;
  }
}

/**
 * Normalize a GLTF scene into a wrapper whose footprint is `targetSize` on X/Z,
 * centered on X/Z with its feet at y=0. Mirrors the original game's fit helper.
 */
export function fitModel(object, targetSize) {
  const wrap = new THREE.Group();
  wrap.add(object);
  let box = new THREE.Box3().setFromObject(object, true);
  const size = box.getSize(new THREE.Vector3());
  const maxXZ = Math.max(size.x, size.z, 0.0001);
  object.scale.multiplyScalar(targetSize / maxXZ);
  box = new THREE.Box3().setFromObject(object, true);
  const center = box.getCenter(new THREE.Vector3());
  object.position.x -= center.x;
  object.position.z -= center.z;
  object.position.y -= box.min.y;
  wrap.updateMatrixWorld(true);
  return wrap;
}

/** Make a cloned GLTF scene safe & cheap for rendering (no frustum culling, material side). */
export function prepareModelVisuals(root, opts = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = opts.frustumCulled ?? false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      if (opts.doubleSide) m.side = THREE.DoubleSide;
      m.shadowSide = THREE.FrontSide;
    }
  });
}

export const assets = new GameAssets();
