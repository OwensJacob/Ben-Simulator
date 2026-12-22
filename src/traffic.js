// Traffic: cars that drive the street grid on the right-hand side, turn at the intersections,
// brake for Ben and each other, steer round wrecks, and can be shot, set on fire and blown up.
import * as THREE from 'three';
import { makeCar, mat } from './models.js';
import { mergeMeshes } from './batch.js';
import { ROADS } from './world.js';

const LANE = 2; // metres right of the centre line
const CORNER = 6.5; // where a turn starts, before the intersection's centre
const CRUISE = [9.5, 12.5];
const TURN_SPEED = 5.5;
const COLORS = [0xb8b8bc, 0x1d1d20, 0xf0f0ee, 0x7a1414, 0x2a4a7a, 0x3d5a3a, 0x8a6a3a, 0x5a5f66, 0xc9a227, 0x6b2a5a, 0x2f6f8a, 0xd06a20];
const SKINS = [0xf1c9a5, 0xe0ac83, 0xc68a62, 0x8d5a3b, 0x6b4428];
const SHIRTS = [0x3b4045, 0x7a2f2f, 0x2f4f7a, 0xd8d8d8, 0x2f6f4a, 0xc9a227];

// ---------------- Road graph ----------------
const { GX, GZ } = ROADS;
const nodes = [];
for (let i = 0; i < GX.length; i++) for (let j = 0; j < GZ.length; j++) nodes.push({ i, j, p: new THREE.Vector3(GX[i], 0, GZ[j]), next: [] });
const nodeAt = (i, j) => nodes[i * GZ.length + j];
for (const n of nodes) {
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const m = (n.i + di >= 0 && n.i + di < GX.length && n.j + dj >= 0 && n.j + dj < GZ.length) ? nodeAt(n.i + di, n.j + dj) : null;
    if (m) n.next.push(m);
  }
}
const dirOf = (a, b) => b.p.clone().sub(a.p).normalize();
const rightOf = (d) => new THREE.Vector3(-d.z, 0, d.x); // forward (sin h, cos h) -> right (-cos h, sin h)

// ---------------- Fire and smoke ----------------
// Soft round sprites in two point clouds (one additive for flame, one blended for smoke).
function makeFX(scene, max, additive) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const size = new Float32Array(max);
  const alpha = new Float32Array(max);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 600 } }]),
    vertexShader: /* glsl */ `
      attribute float size; attribute float alpha; attribute vec3 color;
      uniform float uScale;
      varying vec3 vColor; varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        vColor = color; vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uScale / max(0.5, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor; varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        if (vAlpha < 0.004) discard;
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.2, r) * vAlpha;
        gl_FragColor = vec4(vColor, a);
        #include <fog_fragment>
      }`,
  });
  const pts = new THREE.Points(geo, m);
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  scene.add(pts);
  const P = Array.from({ length: max }, () => ({ life: 0, max: 1, vel: new THREE.Vector3(), p: new THREE.Vector3(), size: 1, grow: 1, c: new THREE.Color(), lift: 0, a: 1 }));
  let cursor = 0;
  return {
    pts,
    emit(at, vel, life, sz, color, { grow = 1, lift = 0, a = 1 } = {}) {
      const q = P[cursor];
      cursor = (cursor + 1) % max;
      q.p.copy(at);
      q.vel.copy(vel);
      q.life = q.max = life;
      q.size = sz;
      q.grow = grow;
      q.lift = lift;
      q.a = a;
      q.c.set(color);
    },
    update(dt) {
      for (let i = 0; i < max; i++) {
        const q = P[i];
        if (q.life <= 0) { alpha[i] = 0; continue; }
        q.life -= dt;
        q.vel.y += q.lift * dt;
        q.vel.multiplyScalar(1 - Math.min(1, dt * 1.2));
        q.p.addScaledVector(q.vel, dt);
        const k = 1 - q.life / q.max; // 0 -> 1 over its life
        pos[i * 3] = q.p.x; pos[i * 3 + 1] = q.p.y; pos[i * 3 + 2] = q.p.z;
        size[i] = q.size * (1 + k * q.grow);
        alpha[i] = q.a * Math.min(1, (1 - k) * 2.2) * Math.min(1, k * 12 + 0.2);
        // Flames cool from yellow to deep red as they rise.
        col[i * 3] = q.c.r * (additive ? 1 - k * 0.2 : 1);
        col[i * 3 + 1] = q.c.g * (additive ? 1 - k * 0.75 : 1);
        col[i * 3 + 2] = q.c.b * (additive ? 1 - k * 0.9 : 1);
      }
      for (const a of ['position', 'color', 'size', 'alpha']) geo.attributes[a].needsUpdate = true;
    },
  };
}

function headlightPoolTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 112, 4, 32, 70, 70);
  g.addColorStop(0, 'rgba(255,240,210,0.9)');
  g.addColorStop(0.5, 'rgba(255,240,210,0.3)');
  g.addColorStop(1, 'rgba(255,240,210,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * hooks: explode(at) (the game's own blast: sound, shake, people thrown, and blast() back here),
 *        honk(volume), clank(), destroyed(car), scored(fun)
 */
export function makeTraffic(scene, world, hooks, count = 14) {
  const fire = makeFX(scene, 900, true);
  const smoke = makeFX(scene, 1100, false);
  const charred = mat(0x1b1a19, { roughness: 0.95 });
  const charredRim = mat(0x2a2522, { roughness: 0.8, metalness: 0.4 });
  const poolMat = new THREE.MeshBasicMaterial({ map: headlightPoolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4 });
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const driverMats = {};
  const headMat = mat(0xfffbe8, { emissive: 0xfff2b0, emissiveIntensity: 0.3, roughness: 0.1, metalness: 0.3 });
  // One flickering light that sits on whichever burning car is nearest the camera.
  const fireLight = new THREE.PointLight(0xff7a2a, 0, 22, 1.6);
  scene.add(fireLight);
  const cars = [];
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  let nightK = 0;

  /** Lay the next stretch of road onto the car's path: the turn at `to`, then the lane to the node after. */
  const extend = (c) => {
    const options = c.to.next.filter((n) => n !== c.from);
    const next = options[Math.floor(Math.random() * options.length)] ?? c.from;
    const d1 = dirOf(c.from, c.to);
    const d2 = dirOf(c.to, next);
    const r1 = rightOf(d1);
    const r2 = rightOf(d2);
    const B = c.to.p;
    const entry = B.clone().addScaledVector(d1, -CORNER).addScaledVector(r1, LANE);
    const exit = B.clone().addScaledVector(d2, CORNER).addScaledVector(r2, LANE);
    const straight = d1.dot(d2) > 0.9;
    const ctrl = straight ? entry.clone().lerp(exit, 0.5) : B.clone().addScaledVector(r1, LANE).addScaledVector(r2, LANE);
    for (let k = 1; k <= 6; k++) {
      const t = k / 6;
      const p = entry.clone().multiplyScalar((1 - t) ** 2).addScaledVector(ctrl, 2 * (1 - t) * t).addScaledVector(exit, t * t);
      c.path.push({ p, turn: !straight });
    }
    c.path.push({ p: next.p.clone().addScaledVector(d2, -CORNER).addScaledVector(r2, LANE), turn: false });
    c.from = c.to;
    c.to = next;
  };

  /** Put a car somewhere on the grid, as far from `avoid` as asked. */
  const place = (c, avoid, minDist = 0) => {
    for (let tries = 0; tries < 40; tries++) {
      const a = nodes[Math.floor(Math.random() * nodes.length)];
      const b = a.next[Math.floor(Math.random() * a.next.length)];
      const d = dirOf(a, b);
      const len = a.p.distanceTo(b.p);
      const along = CORNER + 4 + Math.random() * (len - 2 * CORNER - 8);
      const p = a.p.clone().addScaledVector(d, along).addScaledVector(rightOf(d), LANE);
      if (avoid && p.distanceTo(avoid) < minDist) continue;
      if (cars.some((o) => o !== c && o.pos.distanceTo(p) < 12)) continue;
      c.from = a;
      c.to = b;
      c.pos.copy(p);
      c.prevP = p.clone();
      c.heading = Math.atan2(d.x, d.z);
      c.path = [{ p: b.p.clone().addScaledVector(d, -CORNER).addScaledVector(rightOf(d), LANE), turn: false }];
      extend(c);
      return true;
    }
    return false;
  };

  /** A fresh car: paint, a driver, lights. Its body is merged into a few meshes; wheels spin on their own. */
  const build = (c) => {
    // Each car keeps one root group for good; a rebuild swaps what is inside it.
    if (!c.group) {
      c.group = new THREE.Group();
      c.group.rotation.order = 'YXZ'; // heading about the world's up, then tumbles in the car's own frame
      scene.add(c.group);
    } else {
      const old = c.group.children[0];
      c.group.remove(old);
      old.traverse((o) => { if (o.isMesh && o.geometry !== poolGeo) o.geometry.dispose(); });
    }
    c.group.rotation.set(0, 0, 0);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const src = makeCar(color, { parked: true });
    // A driver behind the wheel.
    const skin = SKINS[Math.floor(Math.random() * SKINS.length)];
    const shirt = SHIRTS[Math.floor(Math.random() * SHIRTS.length)];
    const dm = (k, col) => (driverMats[k + col] ??= mat(col, { roughness: 0.8 }));
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), dm('s', skin));
    head.position.set(-0.4, 1.2, -0.08);
    head.scale.set(1, 1.15, 1.05);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.24), dm('t', shirt));
    torso.position.set(-0.4, 0.9, -0.1);
    src.group.add(head, torso);
    // Its own tail-light material so it can show its brake lights.
    const tail = src.tailMat.clone();
    src.group.traverse((o) => {
      if (!o.isMesh) return;
      if (o.material === src.tailMat) o.material = tail;
      else if (o.material === src.headMat) o.material = headMat;
    });
    const isWheel = (o) => src.wheels.includes(o);
    const body = mergeMeshes(src.group, isWheel);
    const g = new THREE.Group();
    g.add(body);
    const wheels = src.wheels.map((w) => {
      const wg = mergeMeshes(w);
      wg.position.copy(w.position);
      g.add(wg);
      return wg;
    });
    src.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); // merged copies are all we keep
    const beam = new THREE.Mesh(poolGeo, poolMat);
    beam.position.set(0, 0.07, 8);
    beam.scale.set(6, 1, 12);
    g.add(beam);
    c.group.add(g);
    Object.assign(c, {
      body, wheels, tail, beam, color,
      health: 100, state: 'drive', speed: 0, cruise: CRUISE[0] + Math.random() * (CRUISE[1] - CRUISE[0]),
      shift: 0, shiftGoal: 0, stuckT: 0, ignoreT: 0, honkCd: 0, panic: 0, braking: false,
      vel: new THREE.Vector3(), spin: new THREE.Vector3(), burnT: 0, wreckT: 0, fuse: 0, emitT: 0,
    });
  };

  for (let i = 0; i < count; i++) {
    const c = { pos: new THREE.Vector3(), heading: 0, path: [] };
    build(c);
    cars.push(c);
    place(c, new THREE.Vector3(0, 0, 10), 25);
    c.speed = c.cruise;
  }

  const forward = (c) => _a.set(Math.sin(c.heading), 0, Math.cos(c.heading));

  /** Point `p` in a car's own frame: x across (right +), z along (front +). */
  const local = (c, p, out) => {
    const s = Math.sin(c.heading);
    const k = Math.cos(c.heading);
    const dx = p.x - c.pos.x;
    const dz = p.z - c.pos.z;
    return out.set(-(dx * k - dz * s), p.y - c.pos.y, dx * s + dz * k);
  };

  /** Turn a car into a fireball: it leaps, tumbles, and comes down a burnt-out shell. */
  const blowUp = (c) => {
    c.state = 'air';
    c.health = 0;
    const at = c.pos.clone().setY(c.pos.y + 0.8);
    c.vel.set((Math.random() - 0.5) * 4 + Math.sin(c.heading) * c.speed * 0.4, 8 + Math.random() * 4, (Math.random() - 0.5) * 4 + Math.cos(c.heading) * c.speed * 0.4);
    c.spin.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6);
    c.speed = 0;
    c.burnT = 26;
    c.wreckT = 0;
    // Charred: paint and glass burn off, lights die.
    c.body.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (m.transparent) o.visible = false;
      else if (m.metalness > 0.9) o.material = charredRim;
      else o.material = charred;
    });
    c.wheels.forEach((w) => w.traverse((o) => { if (o.isMesh) o.material = charredRim; }));
    c.beam.visible = false;
    for (let i = 0; i < 70; i++) {
      const v = _b.set(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 9);
      fire.emit(at, v, 0.5 + Math.random() * 0.7, 0.9 + Math.random() * 1.2, 0xffd27a, { grow: 1.4, lift: 2 });
    }
    for (let i = 0; i < 40; i++) {
      const v = _b.set(Math.random() - 0.5, Math.random() * 0.7 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 5);
      smoke.emit(at, v, 2.5 + Math.random() * 2, 1.2 + Math.random(), 0x2a2826, { grow: 2.5, lift: 1.2, a: 0.8 });
    }
    hooks.explode(at);
    hooks.destroyed?.(c);
  };

  const damage = (c, amount, { panic = true } = {}) => {
    if (c.state === 'air' || c.state === 'wreck' || c.state === 'towed' || c.fuse > 0) return;
    c.health -= amount;
    if (panic) c.panic = 6;
    if (c.health <= 0) c.fuse = 0.12 + Math.random() * 0.3; // a beat before it goes up (and chains)
  };

  /** Obstacles traffic must not drive into: other cars, Ben's sedan, Ben on foot. */
  const obstaclesFor = (c, ben) => {
    const list = [];
    for (const o of cars) if (o !== c && o.state !== 'air' && o.state !== 'towed') list.push({ p: o.pos, parked: o.state !== 'drive', car: o });
    for (const o of T.extra) list.push(o); // service vans and tow trucks
    if (ben.sedan) list.push({ p: ben.sedan.pos, parked: !ben.car || Math.abs(ben.sedan.speed) < 0.3, ben: !!ben.car });
    if (ben.foot) list.push({ p: ben.foot, parked: false, ben: true, person: true });
    return list;
  };

  const T = {
    cars,
    extra: [], // other obstacles on the road: { p, parked }
    /** A fresh car in place of this one, somewhere out of sight. */
    respawn(c, camPos) {
      c.claimed = false;
      build(c);
      place(c, camPos, 90);
      c.speed = c.cruise;
    },
    /**
     * ben: { car: {pos, heading, speed} | null, foot: Vector3 | null, sedan: {pos, heading, speed} }
     * Returns { push, impact } if Ben's sedan ran into traffic this frame, else null.
     */
    update(dt, ben, camPos, dark) {
      nightK = dark;
      poolMat.opacity = dark * 0.5;
      headMat.emissiveIntensity = 0.3 + dark * 3;
      let fireAt = null;
      let fireD = Infinity;
      let sedanHit = null;
      for (const c of cars) {
        c.honkCd -= dt;
        c.panic = Math.max(0, c.panic - dt);
        if (c.fuse > 0) {
          c.fuse -= dt;
          if (c.fuse <= 0) blowUp(c);
        }
        if (c.state === 'drive' || c.state === 'stall') this.drive(c, dt, ben);
        // Last resort for a jam nothing else untangles: once nobody is watching, the stuck car is gone.
        c.jamT = c.state === 'drive' && c.speed < 0.3 ? (c.jamT ?? 0) + dt : 0;
        if (c.jamT > 30 && c.pos.distanceTo(camPos) > 70) { c.jamT = 0; this.respawn(c, camPos); }
        else if (c.state === 'air') {
          c.vel.y -= 22 * dt;
          c.pos.addScaledVector(c.vel, dt);
          c.group.rotation.x += c.spin.x * dt;
          c.group.rotation.z += c.spin.z * dt;
          c.heading += c.spin.y * dt;
          const gy = world.groundAt(c.pos.x, c.pos.z);
          if (c.pos.y <= gy && c.vel.y < 0) {
            c.pos.y = gy;
            if (c.vel.y < -6) { c.vel.y *= -0.3; c.vel.x *= 0.5; c.vel.z *= 0.5; c.spin.multiplyScalar(0.4); }
            else {
              c.state = 'wreck';
              // Settle on its wheels or its roof, whichever it was closer to.
              const r = c.group.rotation;
              r.x = Math.atan2(Math.sin(r.x), Math.cos(r.x));
              r.z = Math.atan2(Math.sin(r.z), Math.cos(r.z));
              const flip = Math.cos(r.x) * Math.cos(r.z) < 0;
              const byX = Math.abs(r.x) > Math.abs(r.z);
              c.restX = flip && byX ? Math.sign(r.x) * Math.PI : 0;
              c.restZ = flip && !byX ? Math.sign(r.z) * Math.PI : 0;
              c.flipped = flip;
            }
          }
        } else if (c.state === 'wreck') {
          c.wreckT += dt;
          c.group.rotation.x += (c.restX - c.group.rotation.x) * Math.min(1, dt * 6);
          c.group.rotation.z += (c.restZ - c.group.rotation.z) * Math.min(1, dt * 6);
          c.pos.y = world.groundAt(c.pos.x, c.pos.z) + (c.flipped ? 1.5 : 0);
          // A tow truck normally comes for it (services.js); if none ever does, it quietly goes.
          if (c.wreckT > 300 && !c.claimed && c.pos.distanceTo(camPos) > 70) this.respawn(c, camPos);
        }
        // Smoke when damaged; flames when badly hurt, and while the wreck burns.
        c.emitT -= dt;
        const hurt = c.state === 'drive' || c.state === 'stall' ? c.health : -1;
        const burning = c.burnT > 0 || (hurt >= 0 && hurt < 30);
        if (burning) {
          const d = c.pos.distanceToSquared(camPos);
          if (d < fireD) { fireD = d; fireAt = c; }
        }
        if (c.state === 'wreck' || c.state === 'air') c.burnT = Math.max(0, c.burnT - dt);
        if (c.emitT <= 0 && (burning || (hurt >= 0 && hurt < 60))) {
          c.emitT = 0.05;
          const f = forward(c);
          const at = _b.copy(c.pos).addScaledVector(f, c.state === 'wreck' ? 0 : 1.5).setY(c.pos.y + (c.flipped ? -1.1 : 1.0));
          const k = c.state === 'wreck' ? Math.min(1, c.burnT / 12) : 1;
          if (burning && k > 0.05) {
            for (let i = 0; i < 2; i++) {
              fire.emit(at.clone().add(_a.set((Math.random() - 0.5) * 1.4, 0, (Math.random() - 0.5) * (c.state === 'wreck' ? 3 : 1))),
                _a.set((Math.random() - 0.5) * 0.6, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 0.6), 0.5 + Math.random() * 0.4, (0.5 + Math.random() * 0.5) * (0.5 + k), 0xffc060, { grow: -0.3, lift: 2.5 });
            }
          }
          const dark = burning ? 0x222120 : 0x8a8884;
          if (Math.random() < (c.state === 'wreck' ? 0.5 + k * 0.5 : 0.7)) {
            smoke.emit(at.clone().setY(at.y + 0.4), _a.set((Math.random() - 0.5) * 0.5 + 0.4, 1.2 + Math.random(), (Math.random() - 0.5) * 0.5), 3 + Math.random() * 2, 0.6 + Math.random() * 0.4, dark, { grow: 3, lift: 0.4, a: burning ? 0.75 : 0.45 });
          }
        }
        // A badly burning car eats itself up.
        if ((c.state === 'drive' || c.state === 'stall') && c.health < 30 && c.fuse <= 0) {
          c.health -= dt * 6;
          if (c.health <= 0) c.fuse = 0.01;
        }

        // Ben's sedan shoves traffic about, and hurts it if he hits hard.
        if (ben.sedan && c.state !== 'air' && c.state !== 'towed') {
          const hit = this.carVsCar(c, ben.sedan);
          if (hit) {
            sedanHit = sedanHit ?? { push: new THREE.Vector3(), impact: 0 };
            sedanHit.push.add(hit.push);
            sedanHit.impact = Math.max(sedanHit.impact, hit.impact);
            if (hit.impact > 4) damage(c, hit.impact * 3.2);
          }
        }

        c.group.position.copy(c.pos);
        c.group.rotation.y = c.heading;
        c.group.visible = c.pos.distanceToSquared(camPos) < 170 * 170;
        for (const w of c.wheels) w.rotation.x += (c.speed * dt) / 0.36;
        const lit = c.state === 'drive' || c.state === 'stall';
        c.tail.emissiveIntensity = lit ? 0.2 + dark * 1.6 + (c.braking ? 4 : 0) : 0;
        c.beam.visible = lit && dark > 0.05;
      }
      // Cars keep clear of each other (and of wrecks) even when they misjudge a junction.
      for (let i = 0; i < cars.length; i++) {
        const a = cars[i];
        if (a.state === 'air' || a.state === 'towed') continue;
        for (let j = i + 1; j < cars.length; j++) {
          const b = cars[j];
          if (b.state === 'air' || b.state === 'towed') continue;
          const dx = b.pos.x - a.pos.x;
          const dz = b.pos.z - a.pos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > 3.2 * 3.2 || d2 < 1e-6) continue;
          const d = Math.sqrt(d2);
          const over = (3.2 - d) / d;
          const am = a.state === 'wreck' ? 0 : b.state === 'wreck' ? 1 : 0.5;
          a.pos.x -= dx * over * am; a.pos.z -= dz * over * am;
          b.pos.x += dx * over * (1 - am); b.pos.z += dz * over * (1 - am);
        }
      }
      if (fireAt) {
        const k = fireAt.state === 'wreck' ? Math.min(1, fireAt.burnT / 10) : 0.7;
        fireLight.position.copy(fireAt.pos).setY(fireAt.pos.y + 1.6);
        fireLight.intensity = (40 + 35 * Math.sin(performance.now() * 0.023) * Math.sin(performance.now() * 0.0071)) * k;
      } else fireLight.intensity = 0;
      fire.update(dt);
      smoke.update(dt);
      return sedanHit;
    },

    drive(c, dt, ben) {
      if (c.state === 'stall' || c.health < 30) {
        // Too damaged to drive: coast to a stop.
        c.state = 'stall';
        c.speed = Math.max(0, c.speed - 9 * dt);
        c.braking = c.speed > 0;
        c.pos.addScaledVector(forward(c), c.speed * dt);
        c.pos.y = world.groundAt(c.pos.x, c.pos.z);
        return;
      }
      // Follow the path, steering for a point a few metres ahead.
      // A waypoint is done when it is close, or already beside or behind (as when passing in the other lane).
      const _l = new THREE.Vector3();
      let target = c.path[0];
      let guard = 0;
      while (target && guard++ < 12 && (c.pos.distanceTo(target.p) < 3.2 || local(c, target.p, _l).z < 1.5)) {
        c.prevP = c.path.shift().p;
        if (c.path.length < 4) extend(c);
        target = c.path[0];
      }
      if (c.path.length < 4) extend(c);
      const f = forward(c).clone();
      // Follow the lane line from the last waypoint to the next, aiming a few metres down it,
      // and offset to the left when pulling out to pass.
      const prev = c.prevP ?? c.pos;
      const seg = _l.copy(target.p).sub(prev);
      const len = seg.length() || 1;
      seg.divideScalar(len);
      const along = THREE.MathUtils.clamp(_a.copy(c.pos).sub(prev).dot(seg) + 7, 0, len);
      const aimAt = _b.copy(prev).addScaledVector(seg, along).addScaledVector(rightOf(seg), -c.shift);
      const want = Math.atan2(aimAt.x - c.pos.x, aimAt.z - c.pos.z);
      const d = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
      c.heading += THREE.MathUtils.clamp(d, -1, 1) * Math.min(1, dt * 4);

      // Speed: cruise, slow for corners, stop for whatever is ahead.
      let goal = c.panic > 0 ? 16 : c.cruise;
      const turnAhead = c.path.slice(0, 3).some((q) => q.turn && q.p.distanceTo(c.pos) < 16);
      if (turnAhead) goal = Math.min(goal, c.panic > 0 ? 8 : TURN_SPEED);
      const look = 7 + c.speed * 1.3;
      let blocker = null;
      let parkedAhead = false; // a wreck, a stalled car or Ben's parked sedan in our lane
      let besideParked = false;
      let oncoming = false; // anything in the other lane ahead, so it is not safe to pull out
      const tmp = new THREE.Vector3();
      for (const o of obstaclesFor(c, ben)) {
        local(c, o.p, tmp);
        // While out in the other lane, the thing we are passing is on our right.
        if (o.parked && tmp.z > -6 && tmp.z < 9 && tmp.x > 0.6 && tmp.x < 6.5) besideParked = true;
        // (A car sat still a way off, queueing on the far side of the same wreck, is not coming.)
        const still = o.car && Math.abs(o.car.speed) < 0.8 && tmp.z > 11;
        if (tmp.z > 0 && tmp.z < 38 && tmp.x < -0.5 - c.shift * 0.5 && tmp.x > -2 * LANE - 2.4 + c.shift && !o.parked && !still) oncoming = true;
        if (tmp.z < 0.5 || tmp.z > look) continue;
        if (Math.abs(tmp.x) > (o.person ? 1.6 : 2.3)) continue;
        // Pulling out round it: creep past instead of stopping dead.
        if (o.parked && c.shiftGoal > 0 && tmp.x > 0.2) { goal = Math.min(goal, 4); if (o.parked) parkedAhead = true; continue; }
        // Ignoring a crossing or head-on car for a moment, to break a stand-off (never one we are queueing behind).
        if (c.ignoreT > 0 && o.car && Math.cos(o.car.heading - c.heading) < 0.8) continue;
        const stopAt = Math.max(0, (tmp.z - (o.person ? 4 : 6)) * 1.1);
        if (stopAt < goal) { goal = stopAt; blocker = o; }
        if (o.parked) parkedAhead = true;
      }
      // Something parked or wrecked in the lane: when the other lane is clear, pull out and pass it.
      const atCorner = c.path.slice(0, 4).some((q) => q.turn && q.p.distanceTo(c.pos) < 15);
      c.passCd = Math.max(0, (c.passCd ?? 0) - dt);
      if (parkedAhead && !atCorner && c.speed < 3) c.stuckT += dt;
      else if (!parkedAhead && !besideParked) c.stuckT = 0;
      const passing = c.shiftGoal > 0;
      if (!passing && c.stuckT > 1.2 && !oncoming && c.passCd <= 0) c.shiftGoal = 2 * LANE;
      else if (passing && !parkedAhead && !besideParked) c.shiftGoal = 0; // past it: back into lane
      else if (passing && blocker?.parked && c.speed < 0.5) {
        // Something stuck in the other lane as well: no way round. Tuck back in and shove instead.
        c.shiftGoal = 0;
        c.passCd = 10;
        c.stuckT = 0;
      } else if (passing && blocker && !blocker.parked && c.speed < 0.5) {
        // Someone is coming the other way: give up and tuck back in for a bit.
        c.shiftGoal = 0;
        c.passCd = 4;
        c.stuckT = 0;
      }
      c.shift += (c.shiftGoal - c.shift) * Math.min(1, dt * 1.5);
      // Stuck behind a wreck or a dead car that nobody has come for and that can't be passed:
      // nose up to it and shove it out of the lane, toward the kerb.
      const w = blocker?.car;
      const shovable = w && blocker.parked && (w.state === 'wreck' || w.state === 'stall') && !w.claimed && c.shiftGoal === 0;
      if (shovable && c.speed < 1.5) c.shoveT = (c.shoveT ?? 0) + dt;
      else if (!shovable) c.shoveT = 0;
      if (shovable && c.shoveT > 3.5) {
        local(c, w.pos, tmp);
        goal = tmp.z > 5 ? 2.2 : 1.4;
        if (tmp.z < 5.2) {
          const r = rightOf(f);
          w.pos.addScaledVector(f, Math.max(c.speed, 0.6) * dt).addScaledVector(r, 1.5 * dt);
          w.heading += (tmp.x >= 0 ? 1 : -1) * 0.25 * dt; // it slews round as it goes
          if (w.state === 'stall') w.speed = 0;
          w.pos.y = world.groundAt(w.pos.x, w.pos.z) + (w.flipped ? 1.5 : 0);
          if ((c.scrapeCd = (c.scrapeCd ?? 0) - dt) <= 0) { c.scrapeCd = 0.6 + Math.random() * 0.6; hooks.clank?.(w.pos); }
          if (c.honkCd <= 0 && Math.random() < dt * 0.3) { c.honkCd = 4; hooks.honk?.(c.pos, 0.6); }
        }
      }
      // Two cars nose to nose (at a junction, or head-on): after a while one of them just goes.
      if (blocker?.car && c.speed < 0.3 && !blocker.parked && Math.cos(blocker.car.heading - c.heading) < 0.8) {
        c.waitT = (c.waitT ?? 0) + dt;
        if (c.waitT > (c.patience ??= 2 + Math.random() * 2.5)) { c.ignoreT = 2.5; c.waitT = 0; c.patience = null; }
      } else c.waitT = 0;
      c.ignoreT = Math.max(0, c.ignoreT - dt);
      if (blocker?.ben && c.honkCd <= 0 && c.speed < 2) {
        c.honkCd = 2.5 + Math.random() * 3;
        hooks.honk?.(c.pos);
      }
      const accel = goal > c.speed ? 4.5 : 14;
      c.braking = goal < c.speed - 0.5;
      c.speed += THREE.MathUtils.clamp(goal - c.speed, -accel * dt, accel * dt);
      c.pos.addScaledVector(f, c.speed * dt);
      c.pos.y = world.groundAt(c.pos.x, c.pos.z);
    },

    /** Two cars as pairs of circles. Pushes the traffic car and returns how far to push the other. */
    carVsCar(c, o) {
      const fc = _a.set(Math.sin(c.heading), 0, Math.cos(c.heading)).clone();
      const fo = new THREE.Vector3(Math.sin(o.heading), 0, Math.cos(o.heading));
      let push = null;
      let impact = 0;
      for (const a of [1.3, -1.3]) {
        for (const b of [1.3, -1.3]) {
          const pa = c.pos.clone().addScaledVector(fc, a);
          const pb = o.pos.clone().addScaledVector(fo, b);
          const dx = pb.x - pa.x;
          const dz = pb.z - pa.z;
          const dist = Math.hypot(dx, dz);
          if (dist >= 2.1 || dist < 1e-4) continue;
          const over = 2.1 - dist;
          const n = new THREE.Vector3(dx / dist, 0, dz / dist);
          push = push ?? new THREE.Vector3();
          push.addScaledVector(n, over * 0.5);
          c.pos.addScaledVector(n, -over * 0.5);
          const rel = fo.clone().multiplyScalar(o.speed).sub(fc.clone().multiplyScalar(c.speed)).dot(n);
          impact = Math.max(impact, -rel);
        }
      }
      if (!push) return null;
      if (impact > 2) { c.speed *= 0.4; c.panic = 6; }
      return { push, impact };
    },

    /** Keep a person (radius r) out of every car. */
    pushOut(p, r, skip = null) {
      const q = new THREE.Vector3();
      for (const c of cars) {
        if (c.state === 'air' || Math.abs(p.y - c.pos.y) > 1.6 || skip?.(c)) continue;
        local(c, p, q);
        const ox = 0.95 + r - Math.abs(q.x);
        const oz = 2.3 + r - Math.abs(q.z);
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) q.x += Math.sign(q.x || 1) * ox; else q.z += Math.sign(q.z || 1) * oz;
        const s = Math.sin(c.heading);
        const k = Math.cos(c.heading);
        p.x = c.pos.x - q.x * k + q.z * s;
        p.z = c.pos.z + q.x * s + q.z * k;
      }
    },

    /** The first car a ray hits within `max` metres: { car, t, point } or null. */
    raycast(origin, dir, max = 120) {
      let best = null;
      const o = new THREE.Vector3();
      const d = new THREE.Vector3();
      for (const c of cars) {
        if (c.pos.distanceTo(origin) > max + 4) continue;
        local(c, origin, o).y -= 0.8;
        const s = Math.sin(c.heading);
        const k = Math.cos(c.heading);
        d.set(-(dir.x * k - dir.z * s), dir.y, dir.x * s + dir.z * k);
        const half = c.state === 'wreck' ? [1, 0.75, 2.3] : [0.95, 0.75, 2.3];
        let t0 = 0;
        let t1 = max;
        for (let ax = 0; ax < 3; ax++) {
          const oa = o.getComponent(ax);
          const da = d.getComponent(ax);
          if (Math.abs(da) < 1e-6) { if (Math.abs(oa) > half[ax]) { t0 = Infinity; break; } continue; }
          let ta = (-half[ax] - oa) / da;
          let tb = (half[ax] - oa) / da;
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta);
          t1 = Math.min(t1, tb);
          if (t0 > t1) break;
        }
        if (t0 <= t1 && t0 < (best?.t ?? Infinity)) best = { car: c, t: t0, point: origin.clone().addScaledVector(dir, t0) };
      }
      return best;
    },

    /** Is a point inside (or within `pad` of) any car? */
    hitTest(p, pad = 0) {
      const q = new THREE.Vector3();
      return cars.find((c) => {
        local(c, p, q);
        return Math.abs(q.x) < 0.95 + pad && Math.abs(q.z) < 2.3 + pad && q.y > -0.3 && q.y < 1.6 + pad;
      }) ?? null;
    },

    /** A bullet or pellet strikes a car. */
    shoot(c, point, amount) {
      damage(c, amount);
      for (let i = 0; i < 6; i++) fire.emit(point, _a.set((Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6), 0.15, 0.12, 0xfff0b0, { grow: -0.5 });
      smoke.emit(point, _a.set(0, 0.6, 0), 0.8, 0.25, 0x9a9894, { grow: 2, a: 0.5 });
      hooks.clank?.();
    },

    /** An explosion at `at`: cars nearby take damage, the closest ones go up too. */
    blast(at, R = 11) {
      for (const c of cars) {
        const dist = c.pos.distanceTo(at);
        if (dist > R) continue;
        damage(c, 170 * (1 - dist / R) + 10);
        if (c.state === 'wreck') {
          // Wrecks get shoved and spun by the blast.
          c.state = 'air';
          const away = c.pos.clone().sub(at).setY(0).normalize();
          c.vel.set(away.x * 4, 5 * (1 - dist / R) + 2, away.z * 4);
          c.spin.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3);
          c.burnT = Math.max(c.burnT, 8);
        }
      }
    },

    /** Everything that should stay out of the lake's reflection. */
    get mirrorHidden() { return [...cars.map((c) => c.group), fire.pts, smoke.pts]; },
    get night() { return nightK; },
  };
  return T;
}
