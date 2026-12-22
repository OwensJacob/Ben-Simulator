// Town services: street lamps that can be knocked flat, a repair crew that comes to stand them
// back up, and a tow truck that hauls burnt-out wrecks away.
//
// Both service vehicles work the same way: they appear some way down the street the job is on,
// drive in along the right-hand lane, pull in, a worker in a hard hat gets out and does the job,
// and they drive off and vanish further down the road.
import * as THREE from 'three';
import { mat, box, cyl, makeHumanoid, animateWalk } from './models.js';
import { mergeMeshes } from './batch.js';
import { ROADS } from './world.js';

const { GX, GZ } = ROADS;
const REPAIR_DELAY = 40; // seconds a lamp lies there before the crew is sent
const TOW_DELAY = 20; // seconds after a wreck stops burning
const FIX_DELAY = 45; // seconds a smashed fence or knocked-over bin waits for the crew
const AMBULANCE_DELAY = 12; // seconds after somebody is killed
const DRIVE = 9;
const smooth = THREE.MathUtils.smoothstep;
const UP = new THREE.Vector3(0, 1, 0);

// ---------------- Vehicles ----------------
function wheels(g, xs, zs, r, rubber, hub) {
  const list = [];
  for (const x of xs) for (const z of zs) {
    const w = new THREE.Group();
    w.position.set(x, r, z);
    const tyre = cyl(r, r, 0.32, rubber, 0, 0, 0, 20);
    tyre.rotation.z = Math.PI / 2;
    const cap = cyl(r * 0.55, r * 0.55, 0.34, hub, 0, 0, 0, 14);
    cap.rotation.z = Math.PI / 2;
    w.add(tyre, cap);
    g.add(w);
    list.push(w);
  }
  return list;
}

function lightsFor(g, z, y, xs, head, tail, back) {
  for (const x of xs) {
    g.add(box(0.28, 0.16, 0.05, head, x, y, z));
    g.add(box(0.2, 0.22, 0.05, tail, x, y, back));
  }
}

/** Mats shared by every service vehicle; head and tail glow are driven by night. */
function vehicleMats() {
  return {
    white: mat(0xeeeeea, { roughness: 0.45, metalness: 0.2 }),
    orange: mat(0xe8661a, { roughness: 0.5 }),
    red: mat(0xb3261e, { roughness: 0.35, metalness: 0.3 }),
    yellow: mat(0xe8b21a, { roughness: 0.5 }),
    dark: mat(0x26282b, { roughness: 0.7 }),
    steel: mat(0x8a8d90, { roughness: 0.35, metalness: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x1a2630, roughness: 0.05, metalness: 0.1, clearcoat: 1 }),
    rubber: mat(0x141414, { roughness: 0.9 }),
    hub: mat(0xb8b8b8, { roughness: 0.3, metalness: 0.9 }),
    head: mat(0xfffbe8, { emissive: 0xfff2b0, emissiveIntensity: 0.3 }),
    tail: mat(0xa00c0c, { emissive: 0xff1010, emissiveIntensity: 0.3 }),
  };
}

/** The council's white utility van, orange stripe and ladder on the roof. Front is +z. */
function makeVan(M) {
  const g = new THREE.Group();
  g.add(box(2.0, 1.75, 3.7, M.white, 0, 1.25, -0.75)); // box body
  g.add(box(2.0, 1.15, 1.5, M.white, 0, 0.95, 1.85)); // bonnet and cab front
  g.add(box(1.94, 0.75, 0.9, M.glass, 0, 1.7, 1.42)); // windscreen
  g.add(box(2.02, 0.2, 3.72, M.orange, 0, 1.15, -0.75)); // stripe
  g.add(box(2.02, 0.2, 1.52, M.orange, 0, 1.0, 1.85));
  g.add(box(2.04, 0.5, 1.0, M.glass, 0, 1.75, 0.6)); // side windows
  g.add(box(2.1, 0.22, 0.18, M.dark, 0, 0.5, 2.62), box(2.1, 0.22, 0.18, M.dark, 0, 0.5, -2.62)); // bumpers
  g.add(box(1.4, 0.3, 0.05, M.dark, 0, 0.9, 2.62)); // grille
  // Ladder on the roof rack
  for (const x of [-0.35, 0.35]) g.add(box(0.06, 0.06, 3.4, M.steel, x, 2.22, -0.8));
  for (let z = -2.3; z <= 0.8; z += 0.4) g.add(box(0.7, 0.04, 0.04, M.steel, 0, 2.22, z));
  lightsFor(g, 2.61, 0.95, [-0.75, 0.75], M.head, M.tail, -2.61);
  const w = wheels(g, [-0.92, 0.92], [1.7, -1.75], 0.4, M.rubber, M.hub);
  return { g, wheels: w, beaconY: 2.2, beaconZ: 1.0, halfL: 2.65, halfW: 1.05 };
}

/** A red wrecker: cab up front, a deck behind with a boom, winch and a hook. Front is +z. */
function makeTowTruck(M) {
  const g = new THREE.Group();
  g.add(box(2.1, 1.25, 2.2, M.red, 0, 1.15, 1.6)); // cab lower
  g.add(box(2.1, 0.9, 1.5, M.red, 0, 2.2, 1.25)); // cab upper
  g.add(box(2.02, 0.7, 0.06, M.glass, 0, 2.25, 2.01)); // windscreen
  g.add(box(2.12, 0.55, 1.1, M.glass, 0, 2.25, 1.2)); // side windows
  g.add(box(2.15, 0.3, 4.0, M.dark, 0, 0.75, -1.4)); // chassis deck
  g.add(box(2.15, 0.6, 0.2, M.red, 0, 1.2, -0.3)); // headboard
  g.add(box(0.5, 0.5, 0.5, M.yellow, 0, 1.2, -1.6)); // winch drum
  const boom = box(0.3, 0.3, 2.6, M.yellow, 0, 1.75, -2.4);
  boom.rotation.x = -0.35;
  g.add(boom);
  g.add(box(1.6, 0.18, 0.4, M.dark, 0, 0.6, -3.5)); // wheel lift
  g.add(cyl(0.03, 0.03, 1.2, M.steel, 0, 1.75, -3.65, 6)); // cable
  g.add(box(0.12, 0.2, 0.12, M.steel, 0, 1.12, -3.65)); // hook
  g.add(box(2.2, 0.22, 0.2, M.dark, 0, 0.55, 2.72)); // bumper
  lightsFor(g, 2.71, 1.0, [-0.75, 0.75], M.head, M.tail, -3.42);
  const w = wheels(g, [-0.95, 0.95], [1.8, -1.9], 0.46, M.rubber, M.hub);
  return { g, wheels: w, beaconY: 2.7, beaconZ: 1.2, halfL: 3.4, halfW: 1.1, hitch: 3.75 };
}

/** A white box ambulance with a red stripe and a light bar. Front is +z. */
function makeAmbulance(M) {
  const g = new THREE.Group();
  g.add(box(2.1, 2.0, 3.6, M.white, 0, 1.4, -0.9)); // patient box
  g.add(box(2.0, 1.2, 1.6, M.white, 0, 1.0, 1.75)); // cab
  g.add(box(1.94, 0.7, 0.9, M.glass, 0, 1.72, 1.35)); // windscreen
  g.add(box(2.04, 0.5, 1.0, M.glass, 0, 1.75, 1.6)); // side windows
  g.add(box(2.12, 0.3, 3.62, M.red, 0, 1.1, -0.9), box(2.02, 0.3, 1.62, M.red, 0, 0.95, 1.75)); // stripe
  for (const sx of [-1, 1]) {
    // A red cross on each side of the box
    g.add(box(0.02, 0.7, 0.22, M.red, sx * 1.06, 1.75, -0.9), box(0.02, 0.22, 0.7, M.red, sx * 1.06, 1.75, -0.9));
  }
  g.add(box(0.7, 0.22, 0.02, M.red, 0, 1.75, -2.71), box(0.22, 0.7, 0.02, M.red, 0, 1.75, -2.71)); // and on the back doors
  g.add(box(2.1, 0.22, 0.18, M.dark, 0, 0.5, 2.6), box(2.1, 0.22, 0.18, M.dark, 0, 0.5, -2.72));
  lightsFor(g, 2.56, 0.95, [-0.75, 0.75], M.head, M.tail, -2.71);
  const w = wheels(g, [-0.92, 0.92], [1.7, -1.85], 0.42, M.rubber, M.hub);
  return { g, wheels: w, beaconY: 2.4, beaconZ: 0.6, halfL: 2.75, halfW: 1.08 };
}

/** The stretcher the paramedic wheels back, with a sheet over whoever is on it. */
function makeStretcher(M) {
  const g = new THREE.Group();
  g.add(box(0.6, 0.08, 1.9, M.white, 0, 0.75, 0.3)); // mattress
  for (const x of [-0.28, 0.28]) for (const z of [-0.55, 1.15]) g.add(box(0.04, 0.72, 0.04, M.steel, x, 0.36, z));
  const sheet = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.3, 6, 16), M.white);
  sheet.rotation.x = Math.PI / 2;
  sheet.scale.set(1.1, 1, 0.55);
  sheet.position.set(0, 0.88, 0.3);
  g.add(sheet);
  g.userData.sheet = sheet;
  return g;
}

function makeCone(M) {
  const g = new THREE.Group();
  g.add(box(0.42, 0.04, 0.42, M.dark, 0, 0.02, 0));
  g.add(cyl(0.03, 0.17, 0.62, M.orange, 0, 0.35, 0, 12));
  g.add(cyl(0.085, 0.115, 0.12, M.white, 0, 0.38, 0, 12));
  return mergeMeshes(g);
}

function makeWorker(medic = false) {
  const skins = [0xf1c9a5, 0xe0ac83, 0xc68a62, 0x8d5a3b, 0x6b4428];
  const h = makeHumanoid({ skin: skins[Math.floor(Math.random() * skins.length)], shirt: medic ? 0x2f7d5a : 0xff7b1c, pants: medic ? 0x23403a : 0x2b3a52, hair: 0x3a2a1a, hairStyle: 'short' });
  if (medic) {
    h.group.visible = false;
    return h;
  }
  h.group.updateMatrixWorld(true);
  const top = new THREE.Box3().setFromObject(h.head).max.y;
  const hatMat = mat(0xf2c21a, { roughness: 0.35 });
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hatMat);
  hat.scale.set(1.05, 0.8, 1.15);
  hat.position.y = top - 0.11;
  const brim = cyl(0.19, 0.19, 0.02, hatMat, 0, top - 0.11, 0.02, 16);
  h.group.add(hat, brim);
  // Reflective stripes across the vest
  const stripe = mat(0xdadada, { roughness: 0.3, metalness: 0.5, emissive: 0x777777, emissiveIntensity: 0.15 });
  h.group.add(box(0.44, 0.04, 0.3, stripe, 0, 1.22, 0), box(0.44, 0.04, 0.3, stripe, 0, 1.4, 0));
  h.group.visible = false;
  return h;
}

// ---------------- Routing ----------------
/** The street a point is beside, and which way to drive it so the point is on our right. */
function routeTo(p) {
  let best = null;
  if (p.x > GX[0] - 8 && p.x < GX[3] + 8) {
    for (const z of GZ) if (!best || Math.abs(p.z - z) < best.off) best = { axis: 'x', line: z, off: Math.abs(p.z - z) };
  }
  if (p.z > GZ[0] - 8 && p.z < GZ[2] + 8) {
    for (const x of GX) if (!best || Math.abs(p.x - x) < best.off) best = { axis: 'z', line: x, off: Math.abs(p.x - x) };
  }
  const side = best.axis === 'x' ? Math.sign(p.z - best.line) || 1 : Math.sign(p.x - best.line) || 1;
  best.dir = best.axis === 'x' ? side : -side;
  best.lo = best.axis === 'x' ? GX[0] : GZ[0];
  best.hi = best.axis === 'x' ? GX[3] : GZ[2];
  best.s = (q) => (best.axis === 'x' ? q.x : q.z); // distance along the street
  best.lat = (q) => (best.axis === 'x' ? (q.z - best.line) * best.dir : -(q.x - best.line) * best.dir); // right of the line
  best.at = (s, lat, out) => (best.axis === 'x' ? out.set(s, 0, best.line + best.dir * lat) : out.set(best.line - best.dir * lat, 0, s));
  return best;
}

/**
 * world: the built world (lamps, poseLamp, groundAt). lights: the town light pool.
 * hooks: spark(at, count, color), clang(at), knocked(lamp, byBen), remark(kind),
 *        explode(at), burn(at, k), destroyed(kind)
 */
export function makeServices(scene, world, lights, traffic, hooks) {
  const M = vehicleMats();
  const lamps = world.lamps;
  for (const l of lamps) l.state = 'up';
  let time = 0;
  const _v = new THREE.Vector3();
  const _w = new THREE.Vector3();

  // ---------------- Lamps ----------------
  const knock = (lamp, dir, power, byBen = false) => {
    if (lamp.state !== 'up' && lamp.state !== 'raising') return false;
    if (lamp.job) lamp.job.abort = true; // knocked over again mid-repair
    lamp.state = 'falling';
    lamp.dir = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    if (lamp.dir.lengthSq() < 0.5) lamp.dir.set(1, 0, 0);
    lamp.axis = new THREE.Vector3(lamp.dir.z, 0, -lamp.dir.x); // tips the top toward `dir`
    lamp.tilt = Math.max(lamp.tilt ?? 0, 0.03);
    lamp.w = 0.5 + Math.min(power, 20) * 0.09;
    lamp.lens = true;
    lamp.bounces = 0;
    lamp.brokenAt = time;
    lamp.collider.off = true;
    lamp.spot.off = true;
    lights.refresh(lamp.spot);
    hooks.spark(_v.copy(lamp.pos).setY(4.4), 14, 0xffe9a0);
    hooks.knocked?.(lamp, byBen);
    return true;
  };

  const headAt = (lamp, out) => out.copy(lamp.pos).addScaledVector(lamp.dir, Math.sin(lamp.tilt) * 4.5).setY(Math.cos(lamp.tilt) * 4.5 + 0.1);

  const updateLamps = (dt) => {
    for (const l of lamps) {
      if (l.state !== 'falling') continue;
      // A rod pivoting at its foot: falls slowly at first, then all at once.
      l.w += 3.2 * Math.sin(l.tilt) * dt;
      l.tilt += l.w * dt;
      const rest = 1.5;
      if (l.tilt >= rest) {
        l.tilt = rest;
        const at = headAt(l, _v);
        if (l.bounces === 0) {
          hooks.clang(at);
          hooks.spark(at, 22, 0xfff0b0);
          hooks.spark(at, 10, 0xd8f0ff); // glass
          l.lens = false;
        }
        if (l.w > 1.4 && l.bounces < 2) { l.w *= -0.22; l.bounces++; } else { l.state = 'down'; l.w = 0; }
      }
      world.poseLamp(l, l.tilt, l.axis, l.lens);
    }
  };

  // ---------------- Service vehicles ----------------
  const fleet = {
    repair: makeVan(M),
    tow: makeTowTruck(M),
    ambulance: makeAmbulance(M),
  };
  const stretcher = makeStretcher(M);
  stretcher.visible = false;
  scene.add(stretcher);
  const fixSources = []; // functions returning broken things the crew can mend
  const patientSources = []; // functions returning bodies the ambulance can collect
  const cones = [makeCone(M), makeCone(M), makeCone(M)];
  for (const c of cones) { c.visible = false; scene.add(c); }
  const beaconMat = (color) => mat(color, { emissive: color, emissiveIntensity: 0 });
  for (const [kind, v] of Object.entries(fleet)) {
    // Body merged into a few meshes; wheels and the beacon stay separate.
    const body = mergeMeshes(v.g, (o) => v.wheels.includes(o));
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    root.add(body);
    for (const w of v.wheels) root.add(w);
    v.beacons = kind === 'ambulance' ? [beaconMat(0xff2020), beaconMat(0x2050ff)] : [beaconMat(0xffa21a), beaconMat(0xffa21a)];
    v.beacons.forEach((m, i) => {
      const b = box(0.32, 0.16, 0.24, m, (i ? 1 : -1) * 0.45, v.beaconY + 0.08, v.beaconZ);
      root.add(b);
    });
    root.add(box(1.3, 0.06, 0.26, M.dark, 0, v.beaconY, v.beaconZ));
    root.visible = false;
    scene.add(root);
    v.root = root;
    v.worker = makeWorker(kind === 'ambulance');
    scene.add(v.worker.group);
    v.light = new THREE.PointLight(0xffa21a, 0, 16, 1.6);
    scene.add(v.light);
    v.obstacle = { p: new THREE.Vector3(1e6, 0, 1e6), parked: false };
    v.tail = { p: new THREE.Vector3(1e6, 0, 1e6), parked: false }; // the car on the tow
    v.job = null;
    v.cooldown = 0;
  }
  const charred = mat(0x1d1b1a, { roughness: 0.95 });
  const RESEND = 35; // seconds before a new crew is sent after one is blown up

  const startJob = (kind, target) => {
    const v = fleet[kind];
    const goal = kind === 'repair' ? target.pos : target.pos;
    const r = routeTo(goal);
    const tS = r.s(goal);
    let parkS;
    let parkLat;
    if (kind === 'repair' || kind === 'ambulance') {
      parkS = tS - r.dir * 3.2; // pull up just short of it
      parkLat = 2.85;
    } else {
      parkS = tS + r.dir * (v.halfL + 2.3 + 1.4); // in front of the wreck, hitch at its nose
      parkLat = THREE.MathUtils.clamp(r.lat(target.pos), 0.6, 2.9);
    }
    const back = r.dir > 0 ? parkS - r.lo : r.hi - parkS; // road behind us, to the end of the street
    const ahead = r.dir > 0 ? r.hi - parkS : parkS - r.lo;
    const job = {
      kind, v, target, r, parkS, parkLat, tS,
      s: parkS - r.dir * THREE.MathUtils.clamp(back, 0, 120),
      endS: parkS + r.dir * Math.max(30, Math.min(ahead + 20, 140)),
      speed: DRIVE, state: 'drive', t: 0, walkT: 0, remarked: false,
      pos: new THREE.Vector3(), heading: 0,
    };
    target.job = job;
    target.claimed = true;
    v.job = job;
    v.health = 100;
    v.root.visible = true;
    placeVehicle(job, 0);
    return job;
  };

  /** Lateral position (right of the street's centre line) at distance s along it. */
  const latAt = (job, s) => {
    const u = (s - job.parkS) * job.r.dir; // < 0 before the stop, > 0 after it
    if (job.kind !== 'tow') {
      return 2 + (job.parkLat - 2) * (smooth(u, -16, -3) - smooth(u, 3, 16));
    }
    // Tow truck: swing out round the wreck into the other lane, then tuck in ahead of it.
    const w = (s - job.tS) * job.r.dir;
    const out = smooth(w, -20, -8) * (1 - smooth(w, 1, 6.5));
    const tuck = smooth(w, 1, 6.5);
    const lane = job.state === 'leave' ? job.parkLat : 2;
    return job.state === 'leave' ? lane : 2 * (1 - out - tuck) + (job.parkLat - 4.4) * out + job.parkLat * tuck;
  };

  const placeVehicle = (job, dt) => {
    const { r, v } = job;
    r.at(job.s, latAt(job, job.s), job.pos);
    r.at(job.s + r.dir * 1.2, latAt(job, job.s + r.dir * 1.2), _w);
    job.heading = Math.atan2(_w.x - job.pos.x, _w.z - job.pos.z);
    job.pos.y = world.groundAt(job.pos.x, job.pos.z);
    v.root.position.copy(job.pos);
    v.root.rotation.y = job.heading;
    for (const w of v.wheels) w.rotation.x += (job.speed * dt) / 0.42;
    v.obstacle.p.copy(job.pos);
    v.obstacle.parked = job.state !== 'drive' && job.state !== 'leave';
    if (job.hooked) { v.tail.p.copy(job.target.pos); v.tail.parked = v.obstacle.parked; }
  };

  /** Anything in the vehicle's way: traffic, Ben, his sedan. */
  const blockedAhead = (job, ben) => {
    const f = _w.set(Math.sin(job.heading), 0, Math.cos(job.heading));
    const check = (p, half) => {
      const dx = p.x - job.pos.x;
      const dz = p.z - job.pos.z;
      const along = dx * f.x + dz * f.z;
      const side = Math.abs(dx * f.z - dz * f.x);
      return along > job.v.halfL && along < job.v.halfL + 7 && side < half;
    };
    for (const c of traffic.cars) {
      if (c === job.target || c.state === 'towed' || c.state === 'air') continue;
      // Out in the other lane going round a wreck, oncoming cars wait for us, not the other way round.
      if (job.swerving && Math.cos(c.heading - job.heading) < -0.3) continue;
      if (check(c.pos, 1.9)) return true;
    }
    if (ben.foot && check(ben.foot, 1.4)) return true;
    if (ben.sedan && check(ben.sedan.pos, 1.9)) return true;
    return false;
  };

  /** Traffic in the other lane, coming toward us, within reach. */
  const oncoming = (job) => {
    const f = _w.set(Math.sin(job.heading), 0, Math.cos(job.heading));
    for (const c of traffic.cars) {
      if (c.state !== 'drive' || Math.cos(c.heading - job.heading) > -0.3) continue;
      const dx = c.pos.x - job.pos.x;
      const dz = c.pos.z - job.pos.z;
      const along = dx * f.x + dz * f.z;
      if (along > -3 && along < 75 && Math.abs(dx * f.z - dz * f.x) < 7) return true;
    }
    return false;
  };

  const updateJob = (job, dt, ben, camPos, dark) => {
    const { v, r } = job;
    job.t += dt;
    const h = v.worker;
    // Beacons flash while on the job; at night they light the street orange.
    const flash = Math.sin(time * 9) > 0 ? 1 : 0;
    v.beacons[0].emissiveIntensity = flash * 2.5;
    v.beacons[1].emissiveIntensity = (1 - flash) * 2.5;
    v.light.position.copy(job.pos).setY(job.pos.y + v.beaconY + 0.6);
    v.light.intensity = (job.state === 'drive' || job.state === 'leave' ? 6 : 14) * (0.35 + dark) * (0.4 + flash * 0.6);
    v.light.color.set(job.kind === 'ambulance' ? (flash ? 0xff2020 : 0x2050ff) : 0xffa21a);

    if (job.state === 'drive' || job.state === 'leave') {
      const goalS = job.state === 'drive' ? job.parkS : job.endS;
      const left = (goalS - job.s) * r.dir;
      let goal = Math.min(DRIVE, Math.sqrt(Math.max(0, left) * 5) + 0.4);
      if (blockedAhead(job, ben)) goal = 0;
      // The tow truck pulls out round the wreck only when nothing is coming the other way.
      if (job.kind === 'tow' && job.state === 'drive') {
        const w = (job.s - job.tS) * r.dir;
        if (w > -21 && !job.swerving) {
          if (oncoming(job)) goal = 0; else job.swerving = true;
        }
        if (w > 7) job.swerving = false;
      }
      job.speed += THREE.MathUtils.clamp(goal - job.speed, -12 * dt, 4 * dt);
      job.s += r.dir * Math.min(job.speed * dt, Math.max(0, left));
      placeVehicle(job, dt);
      if (job.state === 'drive' && left < 0.05) {
        job.state = 'park';
        job.t = 0;
        job.speed = 0;
        if (!job.remarked && camPos.distanceTo(job.pos) < 40) { job.remarked = true; hooks.remark?.(job.kind); }
      }
      if (job.state === 'leave' && left < 0.05) {
        // Gone round the corner, as far as anyone can tell. Wait until nobody is watching.
        if (camPos.distanceTo(job.pos) > 45 || job.t > 25) finish(job, camPos);
      }
      // The wreck rides behind on the wheel lift.
      if (job.state === 'leave' && job.hooked) towPose(job);
      return;
    }

    // Parked: the worker gets out, walks over, works, walks back.
    const f = _v.set(Math.sin(job.heading), 0, Math.cos(job.heading));
    const right = new THREE.Vector3(f.z, 0, -f.x).multiplyScalar(-1); // (-cos h, 0, sin h)
    const door = job.pos.clone().addScaledVector(right, v.halfW + 0.5).addScaledVector(f, v.halfL * 0.45);
    const isLamp = job.kind === 'repair' && job.target.type !== 'fix';
    const list = job.target.list; // fix and ambulance jobs: the things to visit, in order
    const item = list ? list[job.at ?? 0] : null;
    let spot;
    if (isLamp) spot = job.target.pos.clone().addScaledVector(right, -0.9).addScaledVector(f, -0.6);
    else if (item) spot = item.pos.clone().setY(0).add(_w.copy(job.pos).sub(item.pos).setY(0).normalize().multiplyScalar(job.kind === 'ambulance' ? 1.1 : 0.7));
    else spot = job.pos.clone().addScaledVector(f, -(v.halfL + 0.9)).addScaledVector(right, v.halfW + 0.4);

    const walkTo = (to, speed = 1.5) => {
      const d = _w.copy(to).sub(h.group.position).setY(0);
      const len = d.length();
      if (len < 0.08) { animateWalk(h, 0, 0); return true; }
      h.group.position.addScaledVector(d.divideScalar(len), Math.min(len, speed * dt));
      h.group.position.y = world.groundAt(h.group.position.x, h.group.position.z);
      h.group.rotation.y = Math.atan2(d.x, d.z);
      job.walkT += dt * 6;
      animateWalk(h, job.walkT, 1);
      return false;
    };
    const face = (p) => { h.group.rotation.y = Math.atan2(p.x - h.group.position.x, p.z - h.group.position.z); };

    if (job.abort && job.state !== 'back' && job.state !== 'park') { job.state = 'back'; }
    switch (job.state) {
      case 'park':
        if (job.t > 0.8) {
          h.group.position.copy(door);
          h.group.visible = true;
          job.state = 'walk';
          if (job.kind === 'ambulance') { stretcher.visible = true; stretcher.userData.sheet.visible = false; }
          if (isLamp) {
            cones.forEach((c, i) => {
              const a = (i - 1) * 1.1;
              c.position.copy(job.target.pos).addScaledVector(right, -Math.cos(a) * 2.2).addScaledVector(f, Math.sin(a) * 2.2);
              c.position.y = world.groundAt(c.position.x, c.position.z);
              c.visible = true;
            });
          }
        }
        break;
      case 'walk':
        if (job.abort) { job.state = 'back'; break; }
        if (walkTo(spot)) { job.state = 'work'; job.t = 0; }
        break;
      case 'work': {
        if (item) {
          // Mend a fence or stand a bin back up; or, for the ambulance, lift someone onto the stretcher.
          face(item.pos);
          if (job.kind === 'ambulance') {
            h.armR.rotation.x = h.armL.rotation.x = -1.2 + Math.sin(job.t * 3) * 0.1;
            h.legL.rotation.x = h.legR.rotation.x = -0.5 * smooth(job.t, 0, 0.6);
            h.kneeL.rotation.x = h.kneeR.rotation.x = 0.9 * smooth(job.t, 0, 0.6);
          } else {
            h.armR.rotation.x = -1.7 + Math.abs(Math.sin(job.t * 8)) * 0.9;
            h.armL.rotation.x = -0.7;
            if (Math.random() < dt * 5) { hooks.spark(_w.copy(item.pos).setY(0.4), 3, 0xd8c8a0); hooks.hammer?.(item.pos); }
          }
          if (job.t > (job.kind === 'ambulance' ? 3 : 2.8)) {
            item.fix();
            if (job.kind === 'ambulance') { stretcher.userData.sheet.visible = true; (job.loaded ??= []).push(item); }
            else item.done = true;
            h.legL.rotation.x = h.legR.rotation.x = 0;
            h.kneeL.rotation.x = h.kneeR.rotation.x = 0;
            job.at = (job.at ?? 0) + 1;
            job.t = 0;
            job.state = job.at < list.length && job.kind !== 'ambulance' ? 'walk' : 'back';
          }
        } else if (isLamp) {
          const lamp = job.target;
          face(lamp.pos);
          // Weld the base, then the pole swings back upright and the light flickers on.
          h.armR.rotation.x = -1.1 + Math.sin(job.t * 9) * 0.12;
          h.armL.rotation.x = -0.8;
          h.elbowR.rotation.x = -0.5;
          if (job.t < 3.5) {
            if (Math.random() < dt * 14) hooks.spark(_w.copy(lamp.pos).setY(0.25), 3, 0xfff0d0);
            v.light.position.copy(lamp.pos).setY(0.6);
            v.light.color.set(0xbfd8ff);
            v.light.intensity = Math.random() < 0.6 ? 18 : 4;
          } else if (job.t < 8) {
            lamp.state = 'raising';
            const k = smooth(job.t, 3.5, 8);
            lamp.tilt = 1.5 * (1 - k);
            world.poseLamp(lamp, lamp.tilt, lamp.axis, true);
          } else if (job.t < 9.4) {
            const on = Math.sin(job.t * 40) > 0.2 || job.t > 9.1;
            if (on !== !lamp.spot.off) { lamp.spot.off = !on; lights.refresh(lamp.spot); }
          } else {
            lamp.state = 'up';
            lamp.tilt = 0;
            lamp.collider.off = false;
            lamp.spot.off = false;
            lights.refresh(lamp.spot);
            world.poseLamp(lamp);
            job.state = 'back';
          }
        } else {
          const car = job.target;
          face(car.pos);
          h.armR.rotation.x = -0.9 + Math.sin(job.t * 5) * 0.4;
          h.armL.rotation.x = -0.6;
          if (job.t > 1.2 && !job.hooked) {
            // Winch it up onto the wheel lift: flipped wrecks get pulled back onto their wheels.
            car.state = 'towed';
            job.hooked = true;
            job.hookT = 0;
            job.from = { pos: car.pos.clone(), rx: car.group.rotation.x, rz: car.group.rotation.z, h: car.heading };
            hooks.clang(car.pos);
          }
          if (job.hooked) {
            job.hookT = Math.min(1, job.hookT + dt / 2.5);
            towPose(job, smooth(job.hookT, 0, 1));
            if (job.hookT >= 1 && job.t > 4.5) job.state = 'back';
          }
        }
        break;
      }
      case 'back':
        if (walkTo(door)) {
          h.group.visible = false;
          stretcher.visible = false;
          for (const c of cones) c.visible = false;
          job.state = 'leave';
          job.t = 0;
          job.speed = 0;
        }
        break;
    }
    // The stretcher rolls along in front of the paramedic.
    if (job.kind === 'ambulance' && stretcher.visible) {
      const hr = h.group.rotation.y;
      stretcher.position.set(h.group.position.x + Math.sin(hr) * 0.75, h.group.position.y, h.group.position.z + Math.cos(hr) * 0.75);
      stretcher.rotation.y = hr;
    }
    placeVehicle(job, 0);
  };

  /** Where the towed car sits: nose up on the wheel lift, behind the truck. k blends in from where it lay. */
  const towPose = (job, k = 1) => {
    const car = job.target;
    const f = _w.set(Math.sin(job.heading), 0, Math.cos(job.heading));
    const goal = job.pos.clone().addScaledVector(f, -(job.v.hitch + 2.1)).setY(job.pos.y + 0.3);
    const from = job.from;
    car.pos.copy(from.pos).lerp(goal, k);
    const dh = Math.atan2(Math.sin(job.heading - from.h), Math.cos(job.heading - from.h));
    car.heading = from.h + dh * k;
    car.group.rotation.x = THREE.MathUtils.lerp(from.rx, -0.13, k);
    car.group.rotation.z = THREE.MathUtils.lerp(from.rz, 0, k);
    car.flipped = false;
    car.burnT = 0;
  };

  const finish = (job, camPos) => {
    const v = job.v;
    v.root.visible = false;
    v.light.intensity = 0;
    v.obstacle.p.set(1e6, 0, 1e6);
    v.tail.p.set(1e6, 0, 1e6);
    v.job = null;
    if (job.target) job.target.job = null;
    if (job.kind === 'tow') {
      if (job.hooked) traffic.respawn(job.target, camPos);
      else job.target.claimed = false;
    } else if (job.target.list) letGo(job);
    else if (job.target.state !== 'up') job.target.claimed = false;
  };
  /** A fix or ambulance job is over: whatever it didn't get to waits for the next one. */
  const letGo = (job) => {
    for (const it of job.target.list) {
      if (it.done) continue;
      if (job.loaded?.includes(it)) it.release?.();
      else it.unclaim();
    }
    job.loaded = [];
    stretcher.visible = false;
  };

  for (const v of Object.values(fleet)) traffic.extra.push(v.obstacle, v.tail);

  /** Send a crew to the oldest waiting item, picking up others within `near` metres on the way. */
  const dispatchList = (kind, sources, delay, near, max) => {
    const all = sources.flatMap((fn) => fn());
    const ready = all.filter((i) => i.brokenFor > delay).sort((a, b) => b.brokenFor - a.brokenFor);
    if (!ready.length) return;
    const first = ready[0];
    const list = [first, ...all.filter((i) => i !== first && near && i.pos.distanceTo(first.pos) < near)
      .sort((a, b) => a.pos.distanceTo(first.pos) - b.pos.distanceTo(first.pos))].slice(0, max);
    for (const it of list) it.claim();
    startJob(kind, { type: 'fix', pos: first.pos.clone(), list });
  };

  // ---------------- Blowing them up ----------------
  /** Let go of whatever the job was for: the lamp waits for the next crew, a towed wreck drops. */
  const release = (job) => {
    const t = job.target;
    t.job = null;
    t.claimed = false;
    for (const c of cones) c.visible = false;
    if (t.list) letGo(job);
    else if (job.kind === 'repair') {
      if (t.state === 'raising') {
        t.state = 'down';
        t.tilt = 1.5;
        t.spot.off = true;
        lights.refresh(t.spot);
        world.poseLamp(t, t.tilt, t.axis, false);
      }
    } else if (job.hooked) {
      t.state = 'wreck';
      t.pos.y = world.groundAt(t.pos.x, t.pos.z);
      t.restX = 0;
      t.restZ = 0;
      t.flipped = false;
      t.wreckT = 0;
      t.burnT = 8;
      job.hooked = false;
    }
    v_tailOff(job.v);
  };
  const v_tailOff = (v) => v.tail.p.set(1e6, 0, 1e6);

  const damage = (v, amount) => {
    const job = v.job;
    if (!job || job.state === 'dead' || !(amount > 0)) return;
    v.health -= amount;
    if (v.health <= 0 && !(v.fuse > 0)) v.fuse = 0.12; // a beat later, so blasts can chain
  };

  const destroy = (v) => {
    const job = v.job;
    release(job);
    job.state = 'dead';
    job.t = 0;
    job.speed = 0;
    v.worker.group.visible = false; // he legged it
    v.root.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.mat ??= o.material;
      o.material = charred;
    });
    v.obstacle.parked = true;
    v.jump = { vy: 5.5, y: 0, rx: (Math.random() - 0.5) * 0.25, rz: (Math.random() - 0.5) * 0.35 };
    hooks.explode?.(v.root.position.clone().setY(job.pos.y + 1.2));
    hooks.destroyed?.(job.kind);
  };

  const updateDead = (v, dt, camPos) => {
    const job = v.job;
    job.t += dt;
    const j = v.jump;
    // Hops off the ground with the blast and lands a little skewed.
    if (j.vy || j.y > 0) {
      j.vy -= 20 * dt;
      j.y += j.vy * dt;
      if (j.y <= 0) { j.y = 0; j.vy = j.vy < -4 ? -j.vy * 0.25 : 0; }
    }
    v.root.position.set(job.pos.x, job.pos.y + j.y, job.pos.z);
    v.root.rotation.x += (j.rx - v.root.rotation.x) * Math.min(1, dt * 5);
    v.root.rotation.z += (j.rz - v.root.rotation.z) * Math.min(1, dt * 5);
    for (const m of v.beacons) m.emissiveIntensity = 0;
    // Burns for a while, the fire dying down.
    const k = Math.max(0, 1 - job.t / 30);
    if (k > 0) {
      hooks.burn?.(_w.set(job.pos.x + (Math.random() - 0.5) * 1.6, job.pos.y + 1.6 + j.y, job.pos.z + (Math.random() - 0.5) * v.halfL * 1.4), k);
      v.light.position.set(job.pos.x, job.pos.y + 2.5, job.pos.z);
      v.light.color.set(0xff7a2a);
      v.light.intensity = (8 + Math.random() * 10) * k;
    } else v.light.intensity = 0;
    // Hauled off once nobody is looking.
    if (job.t > 40 && camPos.distanceTo(job.pos) > 50) {
      v.root.traverse((o) => { if (o.isMesh && o.userData.mat) o.material = o.userData.mat; });
      v.root.rotation.x = 0;
      v.root.rotation.z = 0;
      v.root.visible = false;
      v.light.intensity = 0;
      v.obstacle.p.set(1e6, 0, 1e6);
      v.obstacle.parked = false;
      v.job = null;
      v.cooldown = RESEND;
    }
  };

  /** The vehicle's box test: is the point inside it (grown by r)? */
  const inside = (v, p, r = 0) => {
    const job = v.job;
    if (!job || !v.root.visible) return false;
    const s = Math.sin(job.heading);
    const c = Math.cos(job.heading);
    const dx = p.x - job.pos.x;
    const dz = p.z - job.pos.z;
    const side = dx * c - dz * s;
    const along = dx * s + dz * c;
    const y = p.y - job.pos.y;
    return Math.abs(side) < v.halfW + r && Math.abs(along) < v.halfL + r && y > -r && y < 2.6 + r;
  };

  const S = {
    lamps,
    fleet,
    /** A body of radius r at p, moving with velocity vel, runs into lamps. Returns true if it flattened one. */
    hitLamps(p, r, vel, byBen = false) {
      const speed = Math.hypot(vel.x, vel.z);
      if (speed < 4.5) return false;
      let hit = false;
      for (const l of lamps) {
        if (l.state !== 'up') continue;
        const dx = l.pos.x - p.x;
        const dz = l.pos.z - p.z;
        if (dx * dx + dz * dz > (r + 0.25) ** 2) continue;
        if (knock(l, _v.set(vel.x, 0, vel.z).normalize().multiplyScalar(2).add(_w.set(dx, 0, dz).normalize()), speed, byBen)) hit = true;
      }
      return hit;
    },
    /** Things the repair crew should mend: fn() -> [{ pos, brokenFor, claim(), unclaim(), fix() }]. */
    addFixSource(fn) { fixSources.push(fn); },
    /** Bodies for the ambulance: fn() -> [{ pos, brokenFor, claim(), unclaim(), fix() (load), release() }]. */
    addPatientSource(fn) { patientSources.push(fn); },
    stretcher,
    /** The service vehicle a point is inside (rockets), if any. */
    hitTest(p, r = 0.2) {
      for (const v of Object.values(fleet)) if (inside(v, p, r) && v.job.state !== 'dead') return v;
      return null;
    },
    /** The nearest service vehicle along a ray, as { v, t, point }. */
    raycast(origin, dir, max = 120) {
      let best = null;
      for (const v of Object.values(fleet)) {
        if (!v.job || v.job.state === 'dead' || !v.root.visible) continue;
        for (let t = 0.5; t < max; t += 0.35) {
          if (best && t > best.t) break;
          _w.copy(origin).addScaledVector(dir, t);
          if (inside(v, _w)) { best = { v, t, point: _w.clone() }; break; }
        }
      }
      return best;
    },
    /** Bullets and buckshot. */
    shoot(v, amount) { damage(v, amount); },
    /** An explosion flattens lamps nearby and wrecks service vehicles. */
    blast(at, R = 8, byBen = true) {
      for (const v of Object.values(fleet)) {
        if (!v.job || v.job.state === 'dead') continue;
        const d = Math.max(0, Math.hypot(v.job.pos.x - at.x, v.job.pos.z - at.z) - v.halfW);
        if (d < R) damage(v, 140 * (1 - d / R));
      }
      for (const l of lamps) {
        const d = Math.hypot(l.pos.x - at.x, l.pos.z - at.z);
        if (d > R) continue;
        knock(l, _v.set(l.pos.x - at.x, 0, l.pos.z - at.z), 16 * (1 - d / R) + 4, byBen);
      }
    },
    /** Keep a body (radius r) out of the service vehicles. Returns true if it was pushed. */
    pushOut(p, r) {
      let pushed = false;
      for (const v of Object.values(fleet)) {
        const job = v.job;
        if (!job) continue;
        const s = Math.sin(job.heading);
        const c = Math.cos(job.heading);
        const dx = p.x - job.pos.x;
        const dz = p.z - job.pos.z;
        let side = dx * c - dz * s;
        let along = dx * s + dz * c;
        const ox = v.halfW + r - Math.abs(side);
        const oz = v.halfL + r - Math.abs(along);
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) side += Math.sign(side || 1) * ox; else along += Math.sign(along || 1) * oz;
        p.x = job.pos.x + side * c + along * s;
        p.z = job.pos.z - side * s + along * c;
        pushed = true;
      }
      return pushed;
    },
    update(dt, ben, camPos, dark) {
      time += dt;
      updateLamps(dt);
      // Flying wrecks take out lamps too.
      for (const c of traffic.cars) {
        if (c.state === 'air' && c.pos.y < 4) S.hitLamps(c.pos, 1.4, c.vel.lengthSq() > 25 ? c.vel : _v.set(c.vel.x * 3 + 3, 0, c.vel.z * 3), true);
      }
      M.head.emissiveIntensity = 0.3 + dark * 3;
      M.tail.emissiveIntensity = 0.2 + dark * 1.6;
      for (const v of Object.values(fleet)) {
        v.cooldown = Math.max(0, v.cooldown - dt);
        if (v.fuse > 0) {
          v.fuse -= dt;
          if (v.fuse <= 0 && v.job && v.job.state !== 'dead') destroy(v);
        }
      }
      // Send the crews out.
      if (!fleet.repair.job && !fleet.repair.cooldown) {
        const lamp = lamps.filter((l) => l.state === 'down' && !l.claimed && time - l.brokenAt > REPAIR_DELAY).sort((a, b) => a.brokenAt - b.brokenAt)[0];
        if (lamp) startJob('repair', lamp);
        else dispatchList('repair', fixSources, FIX_DELAY, 14, 6);
      }
      if (!fleet.ambulance.job && !fleet.ambulance.cooldown) dispatchList('ambulance', patientSources, AMBULANCE_DELAY, 0, 1);
      if (!fleet.tow.job && !fleet.tow.cooldown) {
        const wreck = traffic.cars.find((c) => c.state === 'wreck' && !c.claimed && c.wreckT > TOW_DELAY && c.burnT <= 0.5);
        if (wreck) startJob('tow', wreck);
      }
      for (const v of Object.values(fleet)) {
        const job = v.job;
        if (!job) continue;
        if (job.state === 'dead') { updateDead(v, dt, camPos); continue; }
        // The wreck it came for got blown somewhere else before it was hooked: give up.
        if (job.kind === 'tow' && !job.hooked && job.target.state !== 'wreck') job.abort = true;
        if (job.abort && (job.state === 'drive' || job.state === 'park')) {
          job.target.claimed = false;
          job.target.job = null;
          job.state = 'leave';
          job.t = 0;
          job.dropped = true;
        }
        if (job.dropped && job.kind === 'tow') job.hooked = false;
        updateJob(job, dt, ben, camPos, dark);
      }
    },
  };
  return S;
}
