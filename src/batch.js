// Static batching: many small meshes that never move are merged into one mesh per material,
// so the town's details (window frames, shrubs, fences, parked cars...) cost a handful of draw
// calls instead of thousands.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A key that is equal for materials that would draw identically. */
function signature(m) {
  if (m.userData.unique) return m.uuid;
  const t = (x) => (x ? `${x.uuid}:${x.repeat.x},${x.repeat.y}:${x.offset.x},${x.offset.y}` : '-');
  return [
    m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness,
    t(m.map), t(m.normalMap), t(m.roughnessMap), t(m.emissiveMap), m.normalScale?.x,
    m.transparent, m.opacity, m.side, m.vertexColors, m.flatShading, m.clearcoat, m.envMapIntensity,
  ].join('|');
}

/** Same attribute layout for every piece: non-indexed position, normal, uv (and colour if asked). */
function normalise(geo, matrix, withColor) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (withColor && !g.attributes.color) {
    const c = new Float32Array(g.attributes.position.count * 3).fill(1);
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  }
  if (!withColor && g.attributes.color) g.deleteAttribute('color');
  g.applyMatrix4(matrix);
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

/**
 * Merge every mesh under `root` (single-material, non-instanced) into one mesh per material
 * and add the results to `scene`. Anything that cannot be merged is moved over as it is.
 */
export async function bakeStatic(root, scene, progress = async () => {}) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const leftovers = [];
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  // Two passes over the meshes (gather, then merge): progress runs 0..0.6 for the first, on to 1 for the second.
  for (let i = 0; i < meshes.length; i++) {
    const o = meshes[i];
    if (i % 50 === 0) await progress((0.6 * i) / meshes.length);
    if (o.isInstancedMesh || Array.isArray(o.material) || o.material.userData.noBatch) { leftovers.push(o); continue; }
    // Bucketed by 160 m cells as well, so whole streets still drop out when they are off screen.
    const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    const key = `${signature(o.material)}#${Math.floor(p.x / 160)},${Math.floor(p.z / 160)}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { material: o.material, geos: [], cast: false, receive: false }));
    b.geos.push(normalise(o.geometry, o.matrixWorld, !!o.material.vertexColors));
    b.cast ||= o.castShadow;
    b.receive ||= o.receiveShadow;
  }
  const out = [];
  const all = [...buckets.values()];
  for (let i = 0; i < all.length; i++) {
    const b = all[i];
    if (i % 4 === 0) await progress(0.6 + (0.4 * i) / all.length);
    const geo = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, b.material);
    m.castShadow = b.cast;
    m.receiveShadow = b.receive;
    m.matrixAutoUpdate = false;
    scene.add(m);
    out.push(m);
  }
  for (const o of leftovers) {
    o.matrix.copy(o.matrixWorld);
    o.matrix.decompose(o.position, o.quaternion, o.scale);
    scene.add(o);
  }
  return out;
}

/**
 * Merge the meshes under `root` into one mesh per material, in root's own space (root's
 * transform is ignored). `skip(obj)` leaves an object and everything under it out.
 */
export function mergeMeshes(root, skip = () => false) {
  const saved = root.matrix.clone();
  const savedAuto = root.matrixAutoUpdate;
  root.matrix.identity();
  root.matrixAutoUpdate = false;
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const walk = (o) => {
    if (o !== root && skip(o)) return;
    if (o.isMesh && !Array.isArray(o.material)) {
      let b = buckets.get(o.material);
      if (!b) buckets.set(o.material, (b = { geos: [], cast: false }));
      b.geos.push(normalise(o.geometry, o.matrixWorld, !!o.material.vertexColors));
      b.cast ||= o.castShadow;
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  root.matrix.copy(saved);
  root.matrixAutoUpdate = savedAuto;
  const g = new THREE.Group();
  for (const [material, b] of buckets) {
    const geo = mergeGeometries(b.geos, false);
    for (const x of b.geos) x.dispose();
    const m = new THREE.Mesh(geo, material);
    m.castShadow = b.cast;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
