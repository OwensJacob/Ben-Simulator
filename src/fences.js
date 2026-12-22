// Picket fences that smash apart: hit a section with a car (or blow it up) and its pickets and
// rails go flying, tumble, and come to rest flat on the lawn. A repair crew puts them back
// (services.js); if nobody ever does, the section quietly reappears once Ben is far away.
import * as THREE from 'three';

const RAIL_Y = [0.3, 0.75];
const FALLBACK = 420; // seconds before a section mends itself if no crew has come

/** world: fences, picketGeo, picketMat, groundAt. camera: for the fallback. hooks: smash(at, power, byBen) */
export function makeFences(scene, world, camera, hooks) {
  const sections = world.fences;
  const pieces = [];
  for (const s of sections) {
    s.pieces = [];
    s.state = 'up';
    s.center = new THREE.Vector3((s.x0 + s.x1) / 2, 0, s.z);
    for (const x of s.pickets) s.pieces.push({ kind: 'picket', home: new THREE.Vector3(x, 0.5, s.z), len: 1, half: 0.02 });
    for (const y of RAIL_Y) s.pieces.push({ kind: 'rail', home: new THREE.Vector3((s.x0 + s.x1) / 2, y, s.z - 0.04), len: s.x1 - s.x0, half: 0.025 });
    for (const p of s.pieces) {
      p.pos = p.home.clone();
      p.q = new THREE.Quaternion();
      p.vel = new THREE.Vector3();
      p.spin = new THREE.Vector3();
      p.rest = null;
      p.moving = false;
      p.i = pieces.filter((o) => o.kind === p.kind).length;
      pieces.push(p);
    }
  }
  const picketCount = pieces.filter((p) => p.kind === 'picket').length;
  const railCount = pieces.length - picketCount;
  const pickets = new THREE.InstancedMesh(world.picketGeo, world.picketMat, Math.max(1, picketCount));
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.07, 0.05), world.picketMat, Math.max(1, railCount));
  for (const im of [pickets, rails]) {
    im.castShadow = true;
    im.receiveShadow = true;
    im.frustumCulled = false;
    scene.add(im);
  }
  const m4 = new THREE.Matrix4();
  const sc = new THREE.Vector3();
  const pose = (p) => {
    sc.set(p.kind === 'rail' ? p.len : 1, 1, 1);
    m4.compose(p.pos, p.q, sc);
    const im = p.kind === 'rail' ? rails : pickets;
    im.setMatrixAt(p.i, m4);
    im.instanceMatrix.needsUpdate = true;
  };
  pieces.forEach(pose);

  let time = 0;
  const flying = new Set();
  const _v = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const X = new THREE.Vector3(1, 0, 0);

  const smash = (s, dir, power, byBen = false) => {
    if (s.state !== 'up') return false;
    s.state = 'down';
    s.brokenAt = time;
    s.collider.off = true;
    _v.set(dir.x, 0, dir.z);
    if (_v.lengthSq() < 1e-4) _v.set(0, 0, 1);
    _v.normalize();
    const p0 = Math.min(power, 24);
    for (const p of s.pieces) {
      const k = 0.35 + Math.random() * 0.65;
      p.vel.set(_v.x * p0 * 0.5 * k + (Math.random() - 0.5) * 2.5, 1.5 + Math.random() * p0 * 0.25, _v.z * p0 * 0.5 * k + (Math.random() - 0.5) * 2.5);
      p.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 14);
      if (p.kind === 'rail') p.spin.multiplyScalar(0.35);
      p.moving = true;
      p.rest = null;
      flying.add(p);
    }
    hooks.smash?.(s.center.clone().setY(0.6), power, byBen);
    return true;
  };

  const mend = (s) => {
    s.state = 'up';
    s.collider.off = false;
    s.claimed = false;
    s.job = null;
    for (const p of s.pieces) {
      p.pos.copy(p.home);
      p.q.identity();
      p.vel.set(0, 0, 0);
      p.moving = false;
      flying.delete(p);
      pose(p);
    }
  };

  const step = (p, dt) => {
    p.vel.y -= 9.8 * dt;
    p.pos.addScaledVector(p.vel, dt);
    const floor = world.groundAt(p.pos.x, p.pos.z) + p.half;
    if (p.pos.y <= floor) {
      p.pos.y = floor;
      if (p.vel.y < -2) p.vel.y *= -0.25; else p.vel.y = 0;
      const f = Math.exp(-7 * dt);
      p.vel.x *= f;
      p.vel.z *= f;
      // Lie flat: keep the way it is pointing across the ground, laid on its face.
      if (!p.rest) {
        _e.setFromQuaternion(p.q, 'YXZ');
        p.rest = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, _e.y);
        if (p.kind === 'picket') p.rest.multiply(_q.setFromAxisAngle(X, Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2));
        else p.rest.multiply(_q.setFromAxisAngle(X, Math.PI / 2));
      }
      p.q.slerp(p.rest, Math.min(1, dt * 9));
      p.spin.multiplyScalar(Math.exp(-10 * dt));
      if (Math.hypot(p.vel.x, p.vel.z) < 0.05 && p.q.angleTo(p.rest) < 0.02) {
        p.q.copy(p.rest);
        p.moving = false;
        flying.delete(p);
      }
    } else {
      _q.setFromEuler(_e.set(p.spin.x * dt, p.spin.y * dt, p.spin.z * dt));
      p.q.multiply(_q);
    }
    pose(p);
  };

  /** Distance from a point to a section's line, across the ground. */
  const dist = (s, x, z) => {
    const cx = Math.max(s.x0, Math.min(s.x1, x));
    return Math.hypot(x - cx, z - s.z);
  };

  const F = {
    sections,
    smash,
    mend,
    /** A body of radius r at `at`, moving with velocity vel. Fast enough and it goes straight through. */
    hit(at, r, vel, byBen = false, minSpeed = 3) {
      const speed = Math.hypot(vel.x, vel.z);
      if (speed < minSpeed) return 0;
      let n = 0;
      for (const s of sections) {
        if (s.state !== 'up' || Math.abs(at.z - s.z) > r + 0.2 || at.x < s.x0 - r || at.x > s.x1 + r) continue;
        if (dist(s, at.x, at.z) > r + 0.15) continue;
        if (smash(s, vel, speed, byBen)) n++;
      }
      return n;
    },
    blast(at, R = 9, byBen = true) {
      for (const s of sections) {
        const d = dist(s, at.x, at.z);
        if (d < R) smash(s, _v.set(s.center.x - at.x, 0, s.center.z - at.z), 22 * (1 - d / R) + 6, byBen);
      }
    },
    /** Broken sections waiting for the crew: { pos, brokenFor, fix() }. */
    broken() {
      return sections.filter((s) => s.state === 'down' && !s.claimed).map((s) => ({
        pos: s.center, brokenFor: time - s.brokenAt, ref: s, fix: () => mend(s),
        claim: () => { s.claimed = true; }, unclaim: () => { s.claimed = false; },
      }));
    },
    update(dt, cars) {
      time += dt;
      for (const p of [...flying]) step(p, dt);
      // Traffic that leaves the road, and wrecks flying through, take fences out too.
      for (const c of cars) {
        if (c.state !== 'air' && !((c.state === 'drive' || c.state === 'stall') && c.speed > 3)) continue;
        if (c.state === 'air' && c.pos.y > 2) continue;
        const fx = Math.sin(c.heading);
        const fz = Math.cos(c.heading);
        const vel = c.state === 'air' ? c.vel : _v.set(fx * c.speed, 0, fz * c.speed);
        for (const off of [1.5, -1.5]) F.hit({ x: c.pos.x + fx * off, z: c.pos.z + fz * off }, 1.05, vel, c.state === 'air', 2);
      }
      // If no crew ever comes, it mends itself once nobody is around to see.
      for (const s of sections) {
        if (s.state === 'down' && !s.claimed && time - s.brokenAt > FALLBACK && s.center.distanceTo(camera.position) > 60) mend(s);
      }
    },
  };
  return F;
}
