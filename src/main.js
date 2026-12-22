import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildWorld, HOUSE } from './world.js';
import { makeBen, animateWalk } from './models.js';
import * as UI from './ui.js';
import * as G from './game.js';

const { S } = G;

// ---------------- Renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const DAY_SKY = new THREE.Color(0xa8d0ef);
const DUSK_SKY = new THREE.Color(0xf0a070);
const NIGHT_SKY = new THREE.Color(0x0c1430);
scene.background = DAY_SKY.clone();
scene.fog = new THREE.Fog(scene.background, 90, 190);
// Soft image-based lighting so paint, glass and metal have something to reflect.
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);
const hemi = new THREE.HemisphereLight(0xdfefff, 0x4a6b3a, 0.9);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 });
sun.shadow.bias = -0.0005;
scene.add(hemi, sun, sun.target);

const world = buildWorld(scene);

// ---------------- Ben & his car ----------------
const ben = makeBen();
scene.add(ben.group);
const player = {
  pos: new THREE.Vector3(-6.5, 0, -15),
  heading: Math.PI,
  walkT: 0,
  inCar: false,
  carrying: null,
  panic: 0,
  panicDir: new THREE.Vector3(),
};
const car = { pos: new THREE.Vector3(15, 0, 0.5), heading: 0, speed: 0, bumpCd: 0 };

function carry(kind) {
  player.carrying = kind;
  if (kind === 'mower') {
    ben.group.add(world.mower);
    world.mower.position.set(0, 0, 1.25);
    world.mower.rotation.set(0, 0, 0);
    UI.toast('Ben: "Fine. FINE."');
  } else {
    world.trashBag.visible = true;
    ben.armR.add(world.trashBag);
    world.trashBag.position.set(0, -1.25, 0);
  }
}

function dropCarried(returnHome) {
  if (player.carrying === 'mower') {
    scene.add(world.mower);
    world.mower.position.copy(world.mowerHome);
    world.mower.rotation.set(0, Math.PI, 0);
    if (!returnHome) world.mower.position.copy(player.pos);
  } else if (player.carrying === 'trash') {
    scene.add(world.trashBag);
    world.trashBag.visible = false;
    world.trashBag.position.copy(world.spots.trashBag);
  }
  player.carrying = null;
}

function enterCar() {
  player.inCar = true;
  ben.group.visible = false;
  UI.toast('Ben gets into the blue sedan. W/S to drive, A/D to steer, Space to brake, E to get out.');
}

function exitCar() {
  player.inCar = false;
  car.speed = 0;
  const left = new THREE.Vector3(Math.cos(car.heading), 0, -Math.sin(car.heading));
  player.pos.copy(car.pos).addScaledVector(left, 1.9);
  resolve(player.pos, 0.4);
  ben.group.visible = true;
}

function panic() {
  UI.closeMenu();
  let nearest = null;
  let best = Infinity;
  for (const n of world.npcs) {
    const d = n.h.group.position.distanceTo(player.pos);
    if (d < best) { best = d; nearest = n; }
  }
  const away = nearest && best < 15
    ? player.pos.clone().sub(nearest.h.group.position)
    : new THREE.Vector3(0, 0, -1);
  away.y = 0;
  if (away.lengthSq() < 0.01) away.set(0, 0, -1);
  player.panicDir.copy(away.normalize());
  player.panic = 1.5;
  S.anxiety = 55;
  G.addStat('stress', 8);
  UI.toast('AAAH. Ben panics and power-walks away.', 'bad');
}

G.init({ world, player, car, carry, dropCarried, enterCar, panic });
const interactables = G.buildInteractables();
if (import.meta.env.DEV) window.__ben = { S, player, car, world, ben, enterCar, exitCar, dropCarried, setCam: (y, p, d) => { camYaw = y; camPitch = p; camDist = d; updateCamera.p = p; updateCamera.d = d; }, look: null };

// ---------------- Input ----------------
const keys = {};
let started = false;
let current = null; // interactable under the prompt

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (!started || S.over) return;
  if (e.code === 'Escape' && UI.isMenuOpen()) UI.closeMenu();
  if (e.code === 'KeyE' && !UI.isBusy() && current) current.act();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let camYaw = 0;
let camPitch = 0.55;
let camDist = 10;
let dragging = false;
renderer.domElement.addEventListener('pointerdown', (e) => { dragging = true; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointerup', () => { dragging = false; });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camYaw -= e.movementX * 0.006;
  camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.004, 0.15, 1.3);
});
renderer.domElement.addEventListener('wheel', (e) => {
  camDist = THREE.MathUtils.clamp(camDist + Math.sign(e.deltaY) * 1.2, 5, 24);
}, { passive: true });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------- Collision ----------------
function resolve(p, r) {
  let hit = false;
  for (const c of world.colliders) {
    const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      p.x += (dx / d) * (r - d);
      p.z += (dz / d) * (r - d);
    } else {
      // Center is inside the box: push out along the shallowest axis.
      const pen = [p.x - c.minX, c.maxX - p.x, p.z - c.minZ, c.maxZ - p.z];
      const i = pen.indexOf(Math.min(...pen));
      if (i === 0) p.x = c.minX - r; else if (i === 1) p.x = c.maxX + r;
      else if (i === 2) p.z = c.minZ - r; else p.z = c.maxZ + r;
    }
  }
  p.x = THREE.MathUtils.clamp(p.x, -98, 98);
  p.z = THREE.MathUtils.clamp(p.z, -60, 60);
  return hit;
}

const angleLerp = (a, b, t) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
};

// ---------------- Updates ----------------
let jogGrumbleCd = 0;
function updateOnFoot(dt) {
  const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
  const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
  const dir = new THREE.Vector3();
  if (keys.KeyW || keys.ArrowUp) dir.add(fwd);
  if (keys.KeyS || keys.ArrowDown) dir.sub(fwd);
  if (keys.KeyD || keys.ArrowRight) dir.add(right);
  if (keys.KeyA || keys.ArrowLeft) dir.sub(right);

  let speed = 3.8;
  const jogging = (keys.ShiftLeft || keys.ShiftRight) && !player.carrying && S.energy > 5 && dir.lengthSq() > 0;
  if (jogging) {
    speed = 6.5;
    G.addStat('energy', -0.8 * dt);
    jogGrumbleCd -= dt;
    if (jogGrumbleCd <= 0) { jogGrumbleCd = 8; UI.toast('Ben: "Running. Gross."'); }
  }
  if (player.carrying === 'mower') speed = S.upgrades.mower ? 4 : 2.6;
  if (player.carrying === 'trash') speed = 3;

  if (player.panic > 0) {
    player.panic -= dt;
    dir.copy(player.panicDir);
    speed = 7.5;
  }

  const moving = dir.lengthSq() > 0;
  if (moving) {
    dir.normalize();
    player.pos.addScaledVector(dir, speed * dt);
    player.heading = angleLerp(player.heading, Math.atan2(dir.x, dir.z), Math.min(1, dt * 12));
    player.walkT += dt * speed * 2.3;
  }
  resolve(player.pos, 0.4);
  animateWalk(ben, player.walkT, moving ? 1 : 0);
  if (player.carrying === 'mower') {
    ben.armL.rotation.x = ben.armR.rotation.x = -1.1;
    const f = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    const mp = player.pos.clone().addScaledVector(f, 1.25);
    if (moving && world.cutGrassAt(mp.x, mp.z, 1.3) > 0) G.grassCut();
  } else if (player.carrying === 'trash') {
    ben.armR.rotation.x = 0;
  }
  if (player.carrying) G.labor(dt, player.carrying);

  ben.group.position.copy(player.pos);
  ben.group.rotation.y = player.heading;
  if (!moving) ben.group.position.y = Math.sin(performance.now() * 0.002) * 0.01; // breathing
}

function updateCar(dt) {
  const throttle = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
  if (throttle > 0) car.speed += (car.speed < 0 ? 22 : 11) * dt;
  else if (throttle < 0) car.speed -= (car.speed > 0 ? 22 : 8) * dt;
  else car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 5 * dt);
  if (keys.Space) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 30 * dt);
  car.speed = THREE.MathUtils.clamp(car.speed, -7, 24);
  car.heading += steer * 1.9 * dt * THREE.MathUtils.clamp(car.speed / 7, -1, 1);

  const fwd = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
  car.pos.addScaledVector(fwd, car.speed * dt);
  // Two circles approximate the car body.
  let hit = false;
  for (const off of [1.3, -1.3]) {
    const c = car.pos.clone().addScaledVector(fwd, off);
    const before = c.clone();
    if (resolve(c, 1.05)) {
      hit = true;
      car.pos.add(c.sub(before));
    }
  }
  car.bumpCd -= dt;
  if (hit) {
    if (Math.abs(car.speed) > 8 && car.bumpCd <= 0) {
      car.bumpCd = 4;
      G.addStat('stress', 6);
      UI.toast(pick(['Ben: "Who put that there?!"', "Ben's insurance premium just went up.", 'Ben: "Dad is going to notice that dent."']), 'bad');
    }
    car.speed *= 0.3;
  }
  for (const w of world.car.wheels) w.rotation.x += (car.speed * dt) / 0.38;
  world.car.wheels[0].rotation.y = world.car.wheels[1].rotation.y = steer * 0.4;
  player.pos.copy(car.pos);
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function updateNPCs(dt) {
  const me = player.inCar ? car.pos : player.pos;
  let nearest = Infinity;
  for (const n of world.npcs) {
    const g = n.h.group;
    if (n.speed > 0) {
      g.position.x += n.dir * n.speed * dt;
      if (g.position.x > n.bx) n.dir = -1;
      if (g.position.x < n.ax) n.dir = 1;
      g.rotation.y = n.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      n.walkT += dt * n.speed * 2.6;
      animateWalk(n.h, n.walkT, 1);
    } else {
      g.rotation.y = Math.atan2(me.x - g.position.x, me.z - g.position.z) * (g.position.distanceTo(me) < 10 ? 1 : 0);
    }
    const d = g.position.distanceTo(me);
    nearest = Math.min(nearest, d);
    n.waveCd -= dt;
    if (!player.inCar && d < 4 && n.waveCd <= 0) {
      n.waveCd = 15;
      n.h.armR.rotation.x = -2.6;
      setTimeout(() => { n.h.armR.rotation.x = 0; }, 900);
      G.addStat('anxiety', 25);
      UI.toast(`Woman: "${pick(['Hi there!', 'Nice day, huh?', 'Oh, excuse me!', 'Hey!', 'Love your car!'])}"`, 'bad');
      UI.toast(`Ben: "${pick(["(Don't make eye contact. Don't make eye contact.)", '(Act natural. What do natural people do with their arms?)', '(Abort. ABORT.)'])}"`);
    }
  }
  const range = player.inCar ? 4 : 8;
  if (nearest < range) G.addStat('anxiety', (1 - nearest / range) * 40 * dt);
  else G.addStat('anxiety', -18 * dt);
  if (S.anxiety >= 100 && !player.inCar && player.panic <= 0) panic();
}

function updateLighting() {
  const h = S.minutes / 60;
  const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  const day = sm(5.5, 8, h) * (1 - sm(18, 20.5, h));
  const dusk = Math.max(0, 1 - Math.abs(h - 19) / 1.3) + Math.max(0, 1 - Math.abs(h - 6.6) / 1.0) * 0.6;
  sun.intensity = 0.15 + 2.1 * day;
  hemi.intensity = 0.4 + 0.55 * day;
  scene.background.copy(NIGHT_SKY).lerp(DAY_SKY, day).lerp(DUSK_SKY, Math.min(0.6, dusk * 0.6));
  scene.fog.color.copy(scene.background);
  const ang = ((h - 6) / 12) * Math.PI;
  const t = player.pos;
  sun.position.set(t.x + Math.cos(ang) * 40, 15 + Math.max(0, Math.sin(ang)) * 45, t.z + 25);
  sun.target.position.copy(t);
  const night = 1 - day;
  for (const m of world.lampMats) m.emissiveIntensity = night * 1.5;
  world.windowMat.emissiveIntensity = night * 1.2;
  scene.environmentIntensity = 0.12 + 0.33 * day;
}

function updateCamera(dt) {
  const target = player.inCar ? car.pos : player.pos;
  const inside = !player.inCar && target.x > HOUSE.minX && target.x < HOUSE.maxX && target.z > HOUSE.minZ && target.z < HOUSE.maxZ;
  world.setCutaway(inside);
  let pitch = camPitch;
  let dist = camDist;
  if (player.inCar) {
    if (Math.abs(car.speed) > 1) camYaw = angleLerp(camYaw, car.heading + Math.PI, Math.min(1, dt * 2.5));
    pitch = Math.min(camPitch, 0.45);
    dist = Math.max(camDist, 11);
  } else if (inside) {
    pitch = Math.max(camPitch, 0.95);
    dist = Math.min(camDist, 11);
  }
  updateCamera.p = THREE.MathUtils.lerp(updateCamera.p ?? pitch, pitch, Math.min(1, dt * 4));
  updateCamera.d = THREE.MathUtils.lerp(updateCamera.d ?? dist, dist, Math.min(1, dt * 4));
  const p = updateCamera.p;
  const d = updateCamera.d;
  camera.position.set(
    target.x + Math.sin(camYaw) * Math.cos(p) * d,
    target.y + 1.2 + Math.sin(p) * d,
    target.z + Math.cos(camYaw) * Math.cos(p) * d,
  );
  camera.lookAt(target.x, target.y + 1.2, target.z);
  const dbg = import.meta.env.DEV && window.__ben?.look; // debug close-ups: { pos: [x,y,z], at: [x,y,z] }
  if (dbg) { camera.position.set(...dbg.pos); camera.lookAt(...dbg.at); }
}

function updatePrompt() {
  current = null;
  if (UI.isBusy()) return;
  const mode = player.inCar ? 'car' : 'foot';
  const p = player.inCar ? car.pos : player.pos;
  let bestD = Infinity;
  let label = '';
  for (const it of interactables) {
    if (it.when !== mode) continue;
    const d = Math.hypot(it.pos.x - p.x, it.pos.z - p.z);
    if (d > it.r || d >= bestD) continue;
    const l = it.label();
    if (!l) continue;
    bestD = d;
    current = it;
    label = l;
  }
  if (player.inCar && !current && Math.abs(car.speed) < 2) {
    current = { act: exitCar };
    label = 'Get out of the car';
  }
  UI.setPrompt(current ? `[E] ${label}` : '');
}

// ---------------- Loop ----------------
const clock = new THREE.Clock();
let hudT = 0;
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (started && !S.over && !UI.isBusy()) {
    G.tick(dt);
    if (player.inCar) updateCar(dt);
    else updateOnFoot(dt);
    updateNPCs(dt);
  }
  world.car.group.position.copy(car.pos);
  world.car.group.rotation.y = car.heading;
  world.setTV(G.footballOn());
  updateLighting();
  updateCamera(dt);
  updatePrompt();
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.15;
    UI.updateHUD(S, G.hudInfo(player));
  }
  renderer.render(scene, camera);
}

UI.initHUD();
document.getElementById('startBtn').onclick = () => {
  document.getElementById('title').classList.add('hidden');
  started = true;
  clock.getDelta();
  G.assignChore();
  UI.toast('Sunday, 9 AM. Ben wakes up in his childhood bedroom. Football starts at 1.');
};
document.getElementById('restartBtn').onclick = () => location.reload();
loop();
