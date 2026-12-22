// Mailboxes and wheelie bins: knock them over with the car, a kick at a run, a bullet or a blast.
// They tumble, slide and come to rest on their side until the repair crew (services.js) comes
// round and stands them back up. If no crew ever does, they reappear once Ben is far away.
//
// Every prop of a kind is one instance of a shared mesh (see world.js for where they stand).
import * as THREE from 'three';
import { mat, box, cyl } from './models.js';
import { mergeMeshes } from './batch.js';

const REST = Math.PI / 2; // lying on its side
const UP = new THREE.Vector3(0, 1, 0);

const KINDS = {
  mailbox: {
    lift: 0.13, // half its thickness: how far its middle sits off the ground when lying down
    mass: 0.55,
    r: 0.22, // radius for hits
    mid: 1.0, // height of the bit you aim at
    tints: [0x232527, 0x23402c, 0x8b8f93, 0xe9e7e0, 0x22304f, 0x6b2a22],
    build(body) {
      const post = mat(0x5b4633, { roughness: 0.85 });
      const red = mat(0xc4291c, { roughness: 0.5 });
      const g = new THREE.Group();
      g.add(box(0.09, 1.08, 0.09, post, 0, 0.54, 0));
      g.add(box(0.26, 0.04, 0.36, post, 0, 1.06, 0)); // the little shelf it sits on
      g.add(box(0.26, 0.16, 0.5, body, 0, 1.16, 0.02));
      const top = cyl(0.13, 0.13, 0.5, body, 0, 1.24, 0.02, 18);
      top.rotation.x = Math.PI / 2;
      g.add(top);
      g.add(box(0.02, 0.22, 0.03, red, 0.14, 1.27, -0.12), box(0.02, 0.08, 0.13, red, 0.14, 1.36, -0.07)); // flag
      return g;
    },
  },
  bin: {
    lift: 0.32,
    mass: 1,
    r: 0.42,
    mid: 0.6,
    tints: [0x2d5e3a, 0x2d5e3a, 0x45494d, 0x2b4f7a, 0x1e1f21],
    build(body) {
      const rubber = mat(0x151515, { roughness: 0.9 });
      const g = new THREE.Group();
      const shell = cyl(0.29, 0.25, 0.96, body, 0, 0.55, 0, 4); // a square bin, a touch narrower at the foot
      shell.rotation.y = Math.PI / 4;
      shell.scale.set(1, 1, 1.16);
      g.add(shell);
      g.add(box(0.46, 0.06, 0.6, body, 0, 1.05, 0.02)); // lid
      g.add(box(0.44, 0.05, 0.05, body, 0, 1.0, 0.31)); // lip you lift it by
      const handle = cyl(0.025, 0.025, 0.46, rubber, 0, 0.98, -0.32, 8);
      handle.rotation.z = Math.PI / 2;
      g.add(handle);
      for (const x of [-0.21, 0.21]) {
        const w = cyl(0.1, 0.1, 0.06, rubber, x, 0.1, -0.26, 14);
        w.rotation.z = Math.PI / 2;
        g.add(w);
      }
      return g;
    },
  },
};

/**
 * world: the built world (props, groundAt, colliders). camera: for when nobody is looking.
 * hooks: hit(prop, byBen, power), land(prop, speed), spill(at, kind)
 */
export function makeProps(scene, world, camera, hooks) {
  const props = world.props;
  const _v = new THREE.Vector3();
  const _w = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const m4 = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  let time = 0;

  // One instanced mesh per material per kind. The body takes each prop's own paint.
  const meshes = {};
  for (const [name, kind] of Object.entries(KINDS)) {
    const list = props.filter((p) => p.kind === name);
    if (!list.length) continue;
    const body = mat(0xffffff, { roughness: 0.5, metalness: name === 'mailbox' ? 0.35 : 0 });
    const merged = mergeMeshes(kind.build(body));
    meshes[name] = merged.children.map((m) => {
      const im = new THREE.InstancedMesh(m.geometry, m.material, list.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      if (m.material === body) {
        list.forEach((p, i) => im.setColorAt(i, color.setHex(kind.tints[(p.seed ?? i) % kind.tints.length])));
      }
      scene.add(im);
      return im;
    });
    list.forEach((p, i) => (p.i = i));
  }

  for (const p of props) {
    p.k = KINDS[p.kind];
    p.home.y = world.groundAt(p.home.x, p.home.z);
    p.homeYaw = p.yaw;
    p.pos = p.home.clone();
    p.vel = new THREE.Vector3();
    p.axis = new THREE.Vector3(1, 0, 0);
    p.tilt = 0;
    p.w = 0;
    p.spin = 0;
    p.state = 'up';
  }

  const pose = (p) => {
    qy.setFromAxisAngle(UP, p.yaw);
    if (p.tilt) q.setFromAxisAngle(p.axis, p.tilt).multiply(qy); else q.copy(qy);
    _v.copy(p.pos);
    _v.y += p.k.lift * Math.sin(p.tilt);
    m4.compose(_v, q, one);
    for (const im of meshes[p.kind]) {
      im.setMatrixAt(p.i, m4);
      im.instanceMatrix.needsUpdate = true;
    }
  };
  props.forEach(pose);

  /** Where the middle of a prop is right now (upright or lying down). */
  const middle = (p, out) => {
    if (p.state === 'up') return out.copy(p.pos).setY(p.pos.y + p.k.mid);
    _f.set(-p.axis.z, 0, p.axis.x); // the way its top fell
    return out.copy(p.pos).addScaledVector(_f, Math.sin(p.tilt) * p.k.mid).setY(p.pos.y + Math.cos(p.tilt) * p.k.mid + p.k.lift * Math.sin(p.tilt));
  };

  const _k = new THREE.Vector3();
  const _h = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _cv = new THREE.Vector3();
  const knock = (p, dir, power, byBen = false) => {
    const first = p.state === 'up';
    if (!first && power < 5) return false;
    _k.set(dir.x, 0, dir.z);
    if (_k.lengthSq() < 1e-4) _k.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    _k.normalize();
    const pw = Math.min(power, 22) / p.k.mass;
    p.vel.x += _k.x * pw * 0.32;
    p.vel.z += _k.z * pw * 0.32;
    p.vel.y = Math.max(p.vel.y, 0.8 + pw * 0.16);
    if (first) {
      p.axis.set(_k.z, 0, -_k.x); // tips its top the way it was hit
      p.w = 1.5 + pw * 0.35;
      p.collider.off = true;
      hooks.spill?.(middle(p, _v), p.kind);
    }
    p.spin += (Math.random() - 0.5) * pw * 0.35;
    p.state = 'air';
    p.ground = false;
    hooks.hit?.(p, byBen, power, first);
    return true;
  };

  // Keep a sliding prop out of walls; it bounces off them.
  const pushOut = (p, r) => {
    const pos = p.pos;
    for (const c of world.colliders) {
      if (c.off || pos.x < c.minX - r || pos.x > c.maxX + r || pos.z < c.minZ - r || pos.z > c.maxZ + r) continue;
      const left = pos.x - (c.minX - r);
      const right = c.maxX + r - pos.x;
      const back = pos.z - (c.minZ - r);
      const front = c.maxZ + r - pos.z;
      const m = Math.min(left, right, back, front);
      if (m === left) pos.x = c.minX - r;
      else if (m === right) pos.x = c.maxX + r;
      else if (m === back) pos.z = c.minZ - r;
      else pos.z = c.maxZ + r;
      if (m === left || m === right) p.vel.x *= -0.3; else p.vel.z *= -0.3;
    }
  };

  const step = (p, dt) => {
    p.vel.y -= 9.8 * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.yaw += p.spin * dt;
    pushOut(p, 0.2);
    const floor = world.groundAt(p.pos.x, p.pos.z);
    p.ground = p.pos.y <= floor + 0.001;
    if (p.ground) {
      p.pos.y = floor;
      if (p.vel.y < -2.5) {
        hooks.land?.(p, -p.vel.y);
        p.vel.y *= -0.22;
      } else p.vel.y = 0;
      const f = Math.exp(-(p.tilt > 1.2 ? 6 : 2.5) * dt); // scrapes along once it's lying down
      p.vel.x *= f;
      p.vel.z *= f;
      p.spin *= Math.exp(-5 * dt);
    }
    p.w += 8 * Math.sin(p.tilt + 0.06) * dt; // it keeps tipping the rest of the way
    p.tilt += p.w * dt;
    if (p.tilt >= REST) {
      p.tilt = REST;
      if (p.w > 2.5) {
        hooks.land?.(p, p.w);
        p.w *= -0.15;
      } else p.w = 0;
    }
    if (p.tilt < 0) { p.tilt = 0; p.w = 0; }
    if (p.ground && p.tilt === REST && p.w === 0 && Math.hypot(p.vel.x, p.vel.z) < 0.12 && Math.abs(p.vel.y) < 0.1) {
      p.state = 'down';
      p.vel.set(0, 0, 0);
      p.spin = 0;
      p.downAt = time;
      p.standAfter = 420; // only if the crew never makes it
    }
    pose(p);
  };

  // Stand it back up once nobody can see: far away, or behind the camera.
  const unseen = (p) => p.pos.distanceTo(camera.position) > 60 && p.home.distanceTo(camera.position) > 60;
  const standUp = (p, ben) => {
    if (ben && Math.hypot(ben.x - p.home.x, ben.z - p.home.z) < 1.5) return;
    p.pos.copy(p.home);
    p.yaw = p.homeYaw;
    p.tilt = 0;
    p.w = 0;
    p.state = 'up';
    p.collider.off = false;
    p.claimed = false;
    p.job = null;
    pose(p);
  };

  const P = {
    props,
    knock,
    middle,
    /**
     * A body of radius r at p, moving with velocity vel, runs into props.
     * Below minSpeed it just bumps them (the collider stops it). Returns how many it sent flying.
     */
    hit(at, r, vel, byBen = false, minSpeed = 2) {
      const speed = Math.hypot(vel.x, vel.z);
      if (speed < minSpeed) return 0;
      let n = 0;
      for (const p of props) {
        if (p.state === 'air') continue;
        const dx = p.pos.x - at.x;
        const dz = p.pos.z - at.z;
        const reach = r + p.k.r;
        if (dx * dx + dz * dz > reach * reach) continue;
        if (p.state === 'down' && speed < 4) continue; // lying in the way: drive over it
        const d = Math.hypot(dx, dz) || 1;
        _h.set(vel.x / speed * 2 + dx / d, 0, vel.z / speed * 2 + dz / d); // mostly the way it was going, a little away from the middle
        if (knock(p, _h, speed * (p.state === 'down' ? 0.5 : 1), byBen)) n++;
      }
      return n;
    },
    /** An explosion sends everything nearby flying. */
    blast(at, R = 9, byBen = true) {
      for (const p of props) {
        const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
        if (d > R) continue;
        knock(p, _v.set(p.pos.x - at.x, 0, p.pos.z - at.z), 22 * (1 - d / R) + 6, byBen);
        p.vel.y += 4 * (1 - d / R);
      }
    },
    /** Props lying knocked over, waiting for the crew: { pos, brokenFor, fix() }. */
    broken() {
      return props.filter((p) => p.state === 'down' && !p.claimed).map((p) => ({
        pos: p.pos, brokenFor: time - p.downAt, ref: p, fix: () => standUp(p, null),
        claim: () => { p.claimed = true; }, unclaim: () => { p.claimed = false; },
      }));
    },
    /** The nearest prop along a ray, as { prop, t, point }. */
    raycast(origin, dir, max = 120) {
      let best = null;
      for (const p of props) {
        const c = middle(p, _v);
        const rad = p.k.r + 0.12;
        _w.copy(c).sub(origin);
        const t = _w.dot(dir);
        if (t < 0.5 || t > max) continue;
        const d2 = _w.lengthSq() - t * t;
        if (d2 > rad * rad) continue;
        const tt = t - Math.sqrt(rad * rad - d2);
        if (!best || tt < best.t) best = { prop: p, t: tt, point: origin.clone().addScaledVector(dir, tt) };
      }
      return best;
    },
    /** A prop within r of point p (rockets). */
    hitTest(at, r) {
      for (const p of props) {
        if (middle(p, _v).distanceTo(at) < r + p.k.r) return p;
      }
      return null;
    },
    update(dt, ben, cars) {
      time += dt;
      for (const p of props) {
        if (p.state === 'air') step(p, dt);
        else if (p.state === 'down' && !p.claimed && time - p.downAt > p.standAfter && unseen(p)) standUp(p, ben);
      }
      // Traffic ploughs through anything in the road, and wrecks flying past take things out too.
      for (const c of cars) {
        if (c.state !== 'air' && !((c.state === 'drive' || c.state === 'stall') && c.speed > 2)) continue;
        if (c.state === 'air' && c.pos.y > 2.5) continue;
        const fx = Math.sin(c.heading);
        const fz = Math.cos(c.heading);
        const vel = c.state === 'air' ? c.vel : _cv.set(fx * c.speed, 0, fz * c.speed);
        for (const off of [1.5, -1.5]) P.hit(_c.set(c.pos.x + fx * off, c.pos.y, c.pos.z + fz * off), 1.05, vel, c.state === 'air', 2);
      }
    },
  };
  return P;
}
