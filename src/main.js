import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildWorld, HOUSE } from './world.js';
import { makeBen, animateWalk, animateRun, makeBeerBottle, makeFood } from './models.js';
import * as UI from './ui.js';
import * as G from './game.js';
import * as Audio from './audio.js';
import * as Pause from './pause.js';

const { sfx } = Audio;

const { S } = G;

// ---------------- Renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.45;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const HAZE_DAY = new THREE.Color(0x9fc0de);
const HAZE_DUSK = new THREE.Color(0xe8a070);
const HAZE_NIGHT = new THREE.Color(0x070b18);
scene.fog = new THREE.Fog(HAZE_DAY.clone(), 110, 420);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 3000);

// ---- Post-processing: ambient occlusion (contact shadows in creases) and a soft glow on bright lights ----
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 12 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
composer.addPass(gtao);
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.22, 0.7, 3.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const { settings } = Pause; // the pause menu's settings; F toggles the effects for slower machines

// ---- Sky: physically based atmosphere with a visible sun disc ----
const sky = new Sky();
sky.scale.setScalar(2000);
sky.material.fog = false;
Object.assign(sky.material.uniforms.turbidity, { value: 2.5 });
Object.assign(sky.material.uniforms.rayleigh, { value: 2.2 });
Object.assign(sky.material.uniforms.mieCoefficient, { value: 0.004 });
Object.assign(sky.material.uniforms.mieDirectionalG, { value: 0.82 });
scene.add(sky);

// The same sky, rendered into an environment map, lights and reflects off everything.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(2000);
envSky.material.uniforms = sky.material.uniforms; // share sun position and atmosphere
envScene.add(envSky);
let envRT = null;
let envAt = -999;
function refreshEnvironment() {
  const next = pmrem.fromScene(envScene, 0, 1, 2500);
  scene.environment = next.texture;
  if (envRT) envRT.dispose();
  envRT = next;
}

// Stars and a moon for the night side.
const starGeo = new THREE.BufferGeometry();
{
  const pts = [];
  for (let i = 0; i < 900; i++) {
    const u = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    if (u < 0.03) continue; // above the horizon only
    pts.push(r * Math.cos(a) * 1800, u * 1800, r * Math.sin(a) * 1800);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
}
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
const moon = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf3f1e4, fog: false, transparent: true }));
scene.add(stars, moon);

const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x5a7048, 0.5);
const sun = new THREE.DirectionalLight(0xfff1d6, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 2.5;
Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 260 });
sun.shadow.bias = -0.0005;
scene.add(hemi, sun, sun.target);
const sunDir = new THREE.Vector3();
const SUN_WARM = new THREE.Color(0xff9a55);
const SUN_WHITE = new THREE.Color(0xfff4e2);
const MOON_BLUE = new THREE.Color(0x9db8ff);

const world = buildWorld(scene);

// Lights that come on after dark: street lamps and the lamps inside the house.
const nightLights = [];
for (let x = -90; x <= 90; x += 30) {
  const l = new THREE.PointLight(0xffd9a0, 0, 26, 1.6);
  l.position.set(x, 4, 5.2);
  nightLights.push(l);
}
for (const [x, z] of [[-6.5, -13], [3.5, -13]]) {
  const l = new THREE.PointLight(0xffe2b8, 0, 18, 1.4);
  l.position.set(x, 2.6, z);
  nightLights.push(l);
}
scene.add(...nightLights);

// ---------------- Ben & his car ----------------
const ben = makeBen();
ben.group.rotation.order = 'YXZ'; // heading first, then lean forward/back in Ben's own frame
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
    world.mower.rotation.set(0, 0, 0);
    player.lean = 0;
    player.anim = { t: 0, update: updatePullStart, pulls: 0 };
    placeMower(0, false);
    UI.toast('Ben: "Fine. FINE."');
  } else if (kind === 'laundry') {
    world.laundry.visible = false;
    world.carriedLaundry.visible = true;
    ben.group.add(world.carriedLaundry);
    world.carriedLaundry.position.set(0.1, 1.05, 0.3);
    UI.toast('Ben: "The floor IS a shelf. It\'s just a big one."');
  } else {
    world.trashBag.visible = true;
    ben.armR.add(world.trashBag);
    world.trashBag.position.set(0, -1.28, 0.05);
  }
}

function dropCarried(returnHome) {
  if (player.carrying === 'mower') {
    scene.add(world.mower);
    world.mower.position.copy(world.mowerHome);
    world.mower.rotation.set(0, Math.PI, 0);
    if (!returnHome) world.mower.position.copy(player.pos);
    ben.group.rotation.x = 0;
    ben.head.rotation.x = 0;
    player.lean = 0;
  } else if (player.carrying === 'laundry') {
    world.carriedLaundry.visible = false;
    world.shelfClothes.visible = true;
  } else if (player.carrying === 'trash') {
    scene.add(world.trashBag);
    world.trashBag.visible = false;
    world.trashBag.position.copy(world.spots.trashBag);
  }
  player.carrying = null;
}

// ---- Particles (grass clippings, exhaust, sweat) ----
const parts = [];
const partGeo = new THREE.BoxGeometry(1, 1, 1);
// A puffy heart, one unit tall, for when Ben is smitten.
const heartGeo = (() => {
  const h = new THREE.Shape();
  h.moveTo(0, -0.5);
  h.bezierCurveTo(-0.15, -0.3, -0.6, -0.05, -0.6, 0.22);
  h.bezierCurveTo(-0.6, 0.48, -0.36, 0.56, -0.24, 0.56);
  h.bezierCurveTo(-0.1, 0.56, 0, 0.46, 0, 0.36);
  h.bezierCurveTo(0, 0.46, 0.1, 0.56, 0.24, 0.56);
  h.bezierCurveTo(0.36, 0.56, 0.6, 0.48, 0.6, 0.22);
  h.bezierCurveTo(0.6, -0.05, 0.15, -0.3, 0, -0.5);
  const geo = new THREE.ExtrudeGeometry(h, { depth: 0.16, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 4, curveSegments: 16 });
  geo.translate(0, 0, -0.08);
  return geo;
})();
function spawn(pos, vx, vy, vz, color, life, size, grav = 9, heart = false) {
  let p = parts.find((q) => q.life <= 0);
  if (!p) {
    if (parts.length >= 160) return;
    p = { mesh: new THREE.Mesh(partGeo, new THREE.MeshLambertMaterial({ transparent: true })), vel: new THREE.Vector3(), life: 0 };
    scene.add(p.mesh);
    parts.push(p);
  }
  p.mesh.visible = true;
  p.mesh.position.copy(pos);
  p.mesh.scale.setScalar(size);
  p.heart = heart;
  p.size = size;
  p.mesh.geometry = heart ? heartGeo : partGeo;
  p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
  p.mesh.material.color.set(color);
  p.mesh.material.emissive.set(heart ? color : 0x000000).multiplyScalar(0.45);
  p.vel.set(vx, vy, vz);
  p.life = p.max = life;
  p.grav = grav;
}
function updateParticles(dt) {
  for (const p of parts) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vel.y -= p.grav * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.material.opacity = Math.min(1, (p.life / p.max) * 2);
    if (p.heart) {
      // Hearts face the camera, sway as they rise, and pop in with a little beat.
      const age = p.max - p.life;
      p.mesh.quaternion.copy(camera.quaternion);
      p.mesh.rotateZ(Math.sin(age * 4 + p.max * 20) * 0.25);
      p.mesh.scale.setScalar(p.size * Math.min(1, age * 6) * (1 + Math.sin(age * 11) * 0.12));
    }
    if (p.life <= 0 || p.mesh.position.y < 0) { p.life = 0; p.mesh.visible = false; }
  }
}

// ---- Lawn mowing ----
const MOWER_DIST = 1.8; // how far ahead of Ben the mower rolls
const GRIP = { y: 1.06, z: -1.14 }; // mower handle grip, in mower space
const SHOULDER_Y = 1.44;
const _mp = new THREE.Vector3();
const mowerAnchor = () => world.mower.getWorldPosition(_mp).setY(1.4);

/** Keeps the mower flat on the ground in front of Ben even while his body leans by `lean`. */
function placeMower(lean, running) {
  const m = world.mower;
  const shake = running ? 0.004 : 0;
  m.position.set(Math.sin(performance.now() * 0.09) * shake, MOWER_DIST * Math.sin(lean) + Math.sin(performance.now() * 0.13) * shake, MOWER_DIST * Math.cos(lean));
  m.rotation.set(-lean, 0, 0);
}

/** Two-bone reach: bends a shoulder and elbow so the hand lands on a point (relative to the shoulder). */
function reach(arm, elbow, ty, tz) {
  const a = 0.3;
  const b = 0.31;
  const d = Math.min(Math.hypot(ty, tz), a + b - 0.004);
  const flex = Math.PI - Math.acos((a * a + b * b - d * d) / (2 * a * b));
  const toward = Math.atan2(tz, -ty);
  const inner = Math.acos((a * a + d * d - b * b) / (2 * a * d));
  arm.rotation.x = -(toward - inner);
  elbow.rotation.x = -flex;
}

/** Where the mower grip sits relative to Ben's shoulders, given his lean. */
function gripTarget(lean) {
  const gz = MOWER_DIST + GRIP.z;
  return [
    GRIP.y * Math.cos(lean) + gz * Math.sin(lean) - SHOULDER_Y,
    -GRIP.y * Math.sin(lean) + gz * Math.cos(lean),
  ];
}

function mowerEffects(dt, moving, cut) {
  const m = world.mower.getWorldPosition(_mp);
  const side = _v.set(Math.cos(player.heading), 0, -Math.sin(player.heading)); // discharge side
  if (cut) {
    for (let i = 0; i < 16; i++) {
      spawn(m.clone().addScaledVector(side, 0.4).setY(0.2),
        side.x * (1.5 + Math.random() * 2) + (Math.random() - 0.5), 1.5 + Math.random() * 2.5, side.z * (1.5 + Math.random() * 2) + (Math.random() - 0.5),
        Math.random() < 0.5 ? 0x4f9a2f : 0x7fbf3f, 0.9, 0.035 + Math.random() * 0.03);
    }
  }
  player.fxT = (player.fxT ?? 0) + dt;
  if (player.fxT > 0.22) {
    player.fxT = 0;
    spawn(m.clone().setY(0.6), (Math.random() - 0.5) * 0.3, 0.7, (Math.random() - 0.5) * 0.3, 0x8a8a8a, 0.9, 0.07, -0.4); // exhaust
    if (moving) spawn(m.clone().addScaledVector(side, 0.4).setY(0.15), side.x * 1.2, 1 + Math.random(), side.z * 1.2, 0x5fa83a, 0.6, 0.03);
    if (moving && Math.random() < 0.3) { // sweat
      const head = ben.head.getWorldPosition(new THREE.Vector3());
      spawn(head, (Math.random() - 0.5) * 1.2, 1.2, (Math.random() - 0.5) * 1.2, 0x9fd8ff, 0.7, 0.025);
    }
  }
}

/** Ben yanks the starter cord twice before the engine catches. */
function updatePullStart(dt) {
  const a = player.anim;
  a.t += dt;
  const u = Math.min(1, a.t / 2.6);
  const pulse = (c) => Math.max(0, 1 - Math.abs(u - c) / 0.11);
  const pull = Math.max(pulse(0.3), pulse(0.66));
  const bend = THREE.MathUtils.smoothstep(u, 0, 0.15) * (1 - THREE.MathUtils.smoothstep(u, 0.85, 1)) * 0.32;
  animateWalk(ben, 0, 0);
  const [ty, tz] = gripTarget(bend);
  reach(ben.armL, ben.elbowL, ty, tz); // one hand steadies the handle
  ben.armR.rotation.x = -1.05 + pull * 1.5; // the other rips the cord back
  ben.elbowR.rotation.x = -0.35 - pull * 1.3;
  ben.head.rotation.x = 0.25;
  ben.group.position.copy(player.pos);
  ben.group.rotation.set(bend, player.heading, 0);
  placeMower(bend, a.pulls >= 2 || pull > 0.5);
  if (a.pulls === 0 && u > 0.3) { a.pulls = 1; sfx.sputter(); UI.say(mowerAnchor, '*sputter... cough*'); }
  if (a.pulls === 1 && u > 0.66) { a.pulls = 2; sfx.sputter(); sfx.rev(); UI.say(mowerAnchor, 'VRRRRRMMMM'); }
  if (u >= 1) { player.anim = null; player.lean = bend; }
}

function enterCar() {
  player.inCar = true;
  sfx.door();
  ben.group.visible = false;
  UI.toast('Ben gets into the blue sedan. W/S to drive, A/D to steer, Space to brake, E to get out.');
}

function exitCar() {
  player.inCar = false;
  sfx.door();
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
  sfx.panic();
  UI.toast('AAAH. Ben panics and power-walks away.', 'bad');
}

// ---- Eating and drinking animation (beer, Taco Bell) ----
// Props ride in Ben's hand; `tip` is how far the prop tips toward his mouth,
// `head` how far his head tilts (negative = back), `bites` adds crunch bubbles.
const HAND = [0, -0.31, 0.03];
const mkProp = (obj, opts) => {
  obj.visible = false;
  obj.position.set(...HAND);
  ben.elbowR.add(obj);
  return { obj, ...opts };
};
const PROPS = {
  beer: mkProp(makeBeerBottle(), { tip: 1, head: -0.3 }),
  cup: mkProp(makeFood('cup'), { tip: 0.45, head: 0.05 }),
  taco: mkProp(makeFood('taco'), { size: 1.35, tip: 0.5, head: 0.14, bites: true }),
  wrap: mkProp(makeFood('wrap'), { size: 1.25, tip: 0.5, head: 0.14, bites: true }),
  nachos: mkProp(makeFood('nachos'), { size: 1.3, tip: 0.3, head: 0.16, bites: true }),
};
const CONSUME_TIME = 5;
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

function consume(kind, onDone) {
  const prop = PROPS[kind] ?? PROPS.taco;
  player.anim = { t: 0, onDone, update: updateConsume, prop, bite: 0 };
  player.heading = camYaw; // turn to face the camera
  prop.obj.scale.setScalar(prop.size ?? 1);
  prop.obj.visible = true;
}
const drinkBeer = (onDone) => consume('beer', onDone);

function updateConsume(dt) {
  const a = player.anim;
  const { prop } = a;
  a.t += dt;
  const u = Math.min(1, a.t / CONSUME_TIME);
  // Bring it up, take three swigs or bites, lower it again.
  const ready = THREE.MathUtils.smoothstep(u, 0, 0.1) * (1 - THREE.MathUtils.smoothstep(u, 0.92, 1));
  const sipPhase = THREE.MathUtils.clamp((u - 0.1) / 0.8, 0, 1) * 3;
  const sip = u > 0.1 && u < 0.9 ? Math.pow(Math.sin(Math.PI * (sipPhase % 1)), 0.7) : 0;
  animateWalk(ben, 0, 0);
  ben.armR.rotation.x = -0.3 * ready - 1.4 * sip;
  ben.armR.rotation.y = -0.75 * sip; // twist so the forearm folds in toward the mouth
  ben.elbowR.rotation.x = -0.18 - 1.22 * ready - 0.6 * sip;
  ben.head.rotation.x = prop.head * sip;
  ben.group.position.copy(player.pos);
  ben.group.rotation.y = player.heading;
  // Aim the prop: upright while held, tipped toward the mouth during a swig or bite.
  ben.group.updateMatrixWorld(true);
  const k = sip * prop.tip;
  const aim = _v.set(-0.75 * k, 1 - 0.45 * k, -0.35 * k).normalize().applyQuaternion(ben.group.quaternion);
  ben.elbowR.getWorldQuaternion(_q).invert();
  prop.obj.quaternion.setFromUnitVectors(_up, aim).premultiply(_q);
  // Each bite lands at the top of a lift: crunch, and the food gets smaller.
  if (prop.bites && a.bite < 3 && sipPhase > a.bite + 0.5) {
    a.bite++;
    sfx.crunch();
    prop.obj.scale.setScalar((prop.size ?? 1) * (1 - a.bite * 0.2));
    UI.toast(`Ben: "${['*CRUNCH*', '*crunch crunch*', 'Mmmf. So good.'][a.bite - 1]}"`);
  }
  // Drinks: a gulp at the top of each lift.
  if (!prop.bites && a.bite < 3 && sipPhase > a.bite + 0.5) { a.bite++; sfx.gulp(); }
  if (u >= 1) {
    if (prop === PROPS.beer) sfx.ahh();
    player.anim = null;
    prop.obj.visible = false;
    ben.armR.rotation.y = 0;
    ben.head.rotation.x = 0;
    a.onDone();
  }
}

// In the car Ben can't be seen, so eating is just happy noises from the sedan.
function eatInCar(onDone) {
  const lines = ['*bag rustling*', '*CRUNCH*', '*crunch crunch*', 'Mmmf. So good.'];
  lines.forEach((l, i) => setTimeout(() => UI.toast(`Ben: "${l}"`), i * 900));
  setTimeout(onDone, lines.length * 900 + 500);
}
const eat = (kind, onDone) => (player.inCar ? eatInCar(onDone) : consume(kind, onDone));

// ---- Watching TV on the couch ----
const WATCH_TIME = 8;
const COUCH_SEAT = new THREE.Vector3(1, -0.29, -12.64); // hips on the cushion, facing the TV

function watchTV(bigGame, onDone) {
  player.anim = {
    t: 0, onDone, update: updateWatch, bigGame, cheered: false,
    from: player.pos.clone(), cam: [camYaw, camPitch, camDist],
  };
  player.pos.set(COUCH_SEAT.x, 0, COUCH_SEAT.z);
  player.heading = Math.PI;
  camYaw = Math.PI + 0.3; // look back at the couch (and Dad) from beside the TV
  camPitch = 0.32;
  camDist = 7.5;
}

function updateWatch(dt) {
  const a = player.anim;
  if (a.finished) return;
  a.t += dt;
  const u = Math.min(1, a.t / WATCH_TIME);
  const sm = THREE.MathUtils.smoothstep;
  const tense = sm(u, 0.22, 0.4) * (1 - sm(u, 0.44, 0.5)); // leaning in before the big play
  const cheer = sm(u, 0.46, 0.52) * (1 - sm(u, 0.82, 0.92));
  const pump = Math.sin(a.t * 10);

  // Seated: thighs forward, shins down, hands on knees.
  ben.legL.rotation.x = ben.legR.rotation.x = -Math.PI / 2 + 0.05;
  ben.kneeL.rotation.x = ben.kneeR.rotation.x = 1.5;
  const armsUp = a.bigGame ? cheer : 0;
  ben.armL.rotation.x = -0.45 - 2.45 * armsUp - 0.12 * pump * armsUp;
  ben.elbowL.rotation.x = -0.9 + 0.65 * armsUp;
  // Right arm: both arms for a touchdown, a single fist pump for highlights.
  const fist = a.bigGame ? cheer : cheer * 0.75;
  ben.armR.rotation.x = -0.45 - 2.45 * fist - 0.12 * pump * fist;
  ben.elbowR.rotation.x = -0.9 + (a.bigGame ? 0.65 : -0.6) * fist;
  ben.head.rotation.x = 0.12 * tense - 0.2 * cheer;

  ben.group.position.set(COUCH_SEAT.x, COUCH_SEAT.y + Math.abs(pump) * 0.07 * armsUp, COUCH_SEAT.z);
  ben.group.rotation.set(0.16 * tense, Math.PI, 0);

  // Dad gets into it too.
  const dad = world.dad;
  dad.armL.rotation.x = dad.armR.rotation.x = -0.35 - 2.3 * armsUp - 0.1 * pump * armsUp;
  dad.elbowL.rotation.x = dad.elbowR.rotation.x = -1.0 + 0.7 * armsUp;

  if (!a.cheered && u > 0.5) {
    a.cheered = true;
    if (a.bigGame) sfx.cheer(); else sfx.pop();
    if (a.bigGame) {
      UI.toast('Ben: "TOUCHDOWN!!"');
      UI.toast('Dad: "THAT\'S WHAT I\'M TALKING ABOUT!"');
    } else {
      UI.toast('Ben: "Ooh. Nice catch."');
    }
  }
  if (u >= 1) {
    a.finished = true;
    a.onDone(); // fades out; stand Ben back up while the screen is black
    setTimeout(() => {
      player.pos.copy(a.from);
      [camYaw, camPitch, camDist] = a.cam;
      ben.group.rotation.set(0, player.heading, 0);
      ben.group.position.copy(player.pos);
      ben.head.rotation.x = 0;
      animateWalk(ben, 0, 0);
      player.anim = null;
    }, 470);
  }
}

// ---------------- Bathroom scenes ----------------
// A short staged scene: Ben is moved to a spot, posed each frame, then put back during the fade.
function stage({ pos, y = 0, heading, cam, time, pose, onDone }) {
  player.anim = {
    t: 0, update: updateStage, pos, y, heading, time, pose, onDone, fired: 0,
    from: player.pos.clone(), cam: [camYaw, camPitch, camDist],
  };
  player.pos.set(pos.x, 0, pos.z);
  player.heading = heading;
  [camYaw, camPitch, camDist] = cam;
}

function updateStage(dt) {
  const a = player.anim;
  if (a.finished) return;
  a.t += dt;
  const u = Math.min(1, a.t / a.time);
  animateWalk(ben, 0, 0);
  ben.group.position.set(a.pos.x, a.y, a.pos.z);
  ben.group.rotation.set(0, a.heading, 0);
  a.pose(a, u, dt);
  if (u >= 1) {
    a.finished = true;
    a.onDone();
    setTimeout(() => {
      player.pos.copy(a.from);
      [camYaw, camPitch, camDist] = a.cam;
      ben.group.rotation.set(0, player.heading, 0);
      ben.group.position.copy(player.pos);
      ben.head.rotation.set(0, 0, 0);
      animateWalk(ben, 0, 0);
      player.anim = null;
    }, 470);
  }
}

function shower(onDone) {
  const TIME = 6;
  sfx.shower(TIME);
  const head = world.showerHead;
  stage({
    pos: world.showerStand, y: world.showerStand.y, heading: Math.PI / 2 + 0.5, time: TIME, onDone,
    cam: [Math.PI - 0.95, 0.55, 5],
    pose(a, u) {
      // Scrubbing his hair with both hands
      const scrub = Math.sin(a.t * 9);
      ben.armL.rotation.x = -2.5 + 0.12 * scrub;
      ben.armR.rotation.x = -2.5 - 0.12 * scrub;
      ben.elbowL.rotation.x = ben.elbowR.rotation.x = -1.7;
      ben.head.rotation.x = 0.25;
      ben.group.rotation.y = a.heading + Math.sin(a.t * 1.4) * 0.5;
      for (let i = 0; i < 3; i++) {
        spawn(head, 0.9 + Math.random() * 0.9, -1 - Math.random(), -0.7 - Math.random() * 0.7, 0xbfe6ff, 0.5, 0.03);
      }
      if (Math.random() < 0.35) {
        spawn(new THREE.Vector3(a.pos.x + (Math.random() - 0.5) * 0.9, 1.2, a.pos.z + (Math.random() - 0.5) * 0.9),
          (Math.random() - 0.5) * 0.2, 0.6, (Math.random() - 0.5) * 0.2, 0xf2f6f8, 1.3, 0.11, -0.3); // steam
      }
      if (a.fired === 0 && u > 0.3) { a.fired = 1; UI.toast('Ben: "🎵 Dun dun dun DUN... are you ready for some FOOTBALL 🎵"'); }
    },
  });
}

function poop(onDone) {
  const seat = world.toiletSeat;
  stage({
    pos: seat, y: -0.22, heading: Math.PI / 2, time: 6.5, onDone,
    cam: [Math.PI / 2 - 0.55, 0.5, 4.2],
    pose(a, u) {
      const sm = THREE.MathUtils.smoothstep;
      const strain = sm(u, 0.3, 0.42) * (1 - sm(u, 0.55, 0.62));
      const shake = Math.sin(a.t * 38) * 0.012 * strain;
      // Seated, elbows on knees, hunched over his phone
      const lean = 0.32 + 0.1 * strain + shake;
      ben.legL.rotation.x = ben.legR.rotation.x = -Math.PI / 2 + 0.05 - lean; // thighs stay level as he leans
      ben.kneeL.rotation.x = ben.kneeR.rotation.x = 1.5;
      ben.armL.rotation.x = ben.armR.rotation.x = -0.75;
      ben.elbowL.rotation.x = ben.elbowR.rotation.x = -1.2 - 0.3 * strain;
      ben.head.rotation.x = 0.35 - 0.55 * strain;
      ben.group.rotation.x = lean; // YXZ order: a forward lean in his own frame
      ben.group.position.x = a.pos.x - 0.92 * Math.sin(lean); // keep his hips over the seat
      const say = (n, at, text, sound) => {
        if (a.fired === n && u > at) { a.fired++; if (text) UI.toast(text); if (sound) sound(); }
      };
      say(0, 0.12, 'Ben: "Alright. Let\'s see what the forums are saying."');
      say(1, 0.36, 'Ben: "Hnnngh."');
      say(2, 0.56, null, sfx.plop);
      say(3, 0.64, 'Ben: "Worth it. Thanks, Taco Bell."', sfx.plop);
      say(4, 0.86, null, sfx.flush);
    },
  });
}

// Ben at his battlestation: chair pulled in, hammering the keyboard, then a win.
function playWoW(onDone) {
  const chair = world.pcChair;
  const homeZ = chair.position.z;
  const seatZ = -18.55;
  const screen = world.pcScreen;
  const glow = screen.emissive.clone();
  const hue = new THREE.Color();
  chair.position.z = seatZ;
  stage({
    pos: new THREE.Vector3(chair.position.x, 0, seatZ), y: -0.27, heading: Math.PI, time: 8,
    cam: [0.75, 0.5, 3.3],
    onDone() {
      onDone();
      setTimeout(() => { chair.position.z = homeZ; screen.emissive.copy(glow); screen.emissiveIntensity = 1.2; }, 470);
    },
    pose(a, u, dt) {
      const sm = THREE.MathUtils.smoothstep;
      const win = sm(u, 0.8, 0.85) * (1 - sm(u, 0.95, 1));
      const tense = sm(u, 0.45, 0.55) * (1 - sm(u, 0.74, 0.8)); // the boss fight
      const lean = 0.12 + 0.14 * tense - 0.2 * win;
      ben.group.rotation.x = lean;
      ben.legL.rotation.x = ben.legR.rotation.x = -Math.PI / 2 + 0.05 - lean;
      ben.kneeL.rotation.x = ben.kneeR.rotation.x = 1.45;
      // Left hand taps the keys; right hand slides the mouse about.
      const rate = 16 + 12 * tense;
      const tap = Math.max(0, Math.sin(a.t * rate)) * 0.035;
      reach(ben.armL, ben.elbowL, -0.31 + tap, 0.4 + Math.sin(a.t * 3.1) * 0.03);
      reach(ben.armR, ben.elbowR, -0.31, 0.42 + Math.sin(a.t * (5 + 6 * tense)) * 0.05);
      // The win: both fists in the air.
      const pump = Math.sin(a.t * 12) * 0.1 * win;
      ben.armL.rotation.x += (-2.8 + pump - ben.armL.rotation.x) * win;
      ben.armR.rotation.x += (-2.8 - pump - ben.armR.rotation.x) * win;
      ben.elbowL.rotation.x += (-0.5 - ben.elbowL.rotation.x) * win;
      ben.elbowR.rotation.x += (-0.5 - ben.elbowR.rotation.x) * win;
      ben.head.rotation.x = 0.1 + 0.1 * tense - 0.35 * win;
      ben.head.rotation.y = Math.sin(a.t * 0.9) * 0.12 * (1 - win); // eyes flicking between the two monitors
      // The monitors flash with spell effects.
      screen.emissive.copy(hue.setHSL((a.t * (0.25 + 0.6 * tense)) % 1, 0.7, 0.5)).lerp(glow, 0.45);
      screen.emissiveIntensity = 1.2 + Math.sin(a.t * 23) * 0.35 * (0.4 + tense) + win;
      a.keyCd = (a.keyCd ?? 0) - dt;
      if (a.keyCd <= 0 && win < 0.5) { a.keyCd = 0.07 + Math.random() * (0.16 - 0.1 * tense); sfx.key(); }
      const say = (n, at, text, sound) => {
        if (a.fired === n && u > at) { a.fired++; UI.toast(text); if (sound) sound(); }
      };
      say(0, 0.1, 'Ben: "Okay. Buffs up. Everybody stack on me."');
      say(1, 0.5, 'Ben: "Heals. HEALS. Who is healing?!"');
      say(2, 0.82, 'Ben: "LOOT! FINALLY!"', sfx.loot);
    },
  });
}

G.init({ swoon, world, player, car, carry, dropCarried, enterCar, panic, drinkBeer, watchTV, eat, shower, poop, playWoW });
const interactables = G.buildInteractables();

// Speech-bubble anchors: a point just above each character's head.
const above = (getPos, h) => { const v = new THREE.Vector3(); return () => v.copy(getPos()).setY(h); };
UI.setSpeakers({
  Ben: above(() => (player.inCar ? car.pos : player.pos), 2.0),
  Mom: above(() => world.mom.group.position, 1.95),
  Dad: above(() => world.dad.group.position, 1.65),
  ...Object.fromEntries(world.npcs.filter((n) => n.friendly).map((n) => [n.name, above(() => n.h.group.position, 1.95)])),
});
for (const n of world.npcs) n.anchor = above(() => n.h.group.position, 1.95);

/** Pink sparkles drifting up from Ben: he is smitten. */
function swoon() {
  sfx.heart();
  for (let i = 0; i < 9; i++) {
    spawn(player.pos.clone().add(_v.set((Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8)),
      (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4,
      [0xff3d7f, 0xff6fa5, 0xffa0c4][i % 3], 1.4 + Math.random() * 0.8, 0.09 + Math.random() * 0.06, -0.25, true);
  }
}
if (import.meta.env.DEV) window.__ben = { S, player, car, world, ben, consume, enterCar, exitCar, dropCarried, setCam: (y, p, d) => { camYaw = y; camPitch = p; camDist = d; updateCamera.p = p; updateCamera.d = d; }, look: null };

// ---------------- Input ----------------
const keys = {};
let started = false;
let current = null; // interactable under the prompt

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (!started || S.over) return;
  if (e.code === 'Escape' && !e.repeat) {
    if (Pause.isPaused()) Pause.resume();
    else if (UI.isMenuOpen()) UI.closeMenu();
    else Pause.pause();
    return;
  }
  if (Pause.isPaused()) return;
  if (e.code === 'KeyF') {
    Pause.set('effects', !settings.effects);
    UI.toast(settings.effects ? 'Graphics effects on' : 'Graphics effects off (F to turn back on)');
  }
  if (e.code === 'KeyM') {
    Pause.set('muted', !settings.muted);
    UI.toast(settings.muted ? 'Sound off (M to turn back on)' : 'Sound on');
  }
  if (e.code === 'KeyE' && !UI.isBusy() && !player.anim && current) current.act();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let camYaw = 0;
let camPitch = 0.55;
let camDist = 10;
let dragging = false;
renderer.domElement.addEventListener('pointerdown', (e) => { dragging = true; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointerup', () => { dragging = false; });
for (const type of ['pointercancel', 'lostpointercapture']) renderer.domElement.addEventListener(type, () => { dragging = false; });
// No browser right-click menu: it steals the mouse mid-drag and leaves keys stuck down.
window.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camYaw -= e.movementX * 0.006 * settings.sensitivity;
  camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.005 * settings.sensitivity * (settings.invertY ? -1 : 1), 0.04, 1.5);
});
renderer.domElement.addEventListener('wheel', (e) => {
  camDist = THREE.MathUtils.clamp(camDist + Math.sign(e.deltaY) * 1.2, 5, 24);
}, { passive: true });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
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
  if (player.anim) return player.anim.update(dt);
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
  if (player.carrying === 'laundry') speed = 3.2;

  if (player.panic > 0) {
    player.panic -= dt;
    dir.copy(player.panicDir);
    speed = 7.5;
  }

  const moving = dir.lengthSq() > 0;
  const running = moving && (jogging || player.panic > 0);
  player.run = THREE.MathUtils.lerp(player.run ?? 0, running ? 1 : 0, Math.min(1, dt * 8));
  player.flail = THREE.MathUtils.lerp(player.flail ?? 0, player.panic > 0 ? 1 : 0, Math.min(1, dt * 8));
  if (moving) {
    dir.normalize();
    player.pos.addScaledVector(dir, speed * dt);
    player.heading = angleLerp(player.heading, Math.atan2(dir.x, dir.z), Math.min(1, dt * 12));
    const before = Math.floor(player.walkT / Math.PI);
    player.walkT += dt * speed * (running ? 1.75 : 2.3); // longer strides at a run
    if (Math.floor(player.walkT / Math.PI) !== before) sfx.step();
  }
  player.moving = moving;
  resolve(player.pos, 0.4);
  player.pos.y = THREE.MathUtils.lerp(player.pos.y, world.groundAt(player.pos.x, player.pos.z), Math.min(1, dt * 18)); // step up onto curbs
  animateWalk(ben, player.walkT, moving ? 1 : 0);
  if (player.run > 0.01) animateRun(ben, player.walkT, player.run, player.flail);
  else ben.head.rotation.x = 0;
  if (player.carrying === 'mower') {
    // Lean into it while pushing, both hands on the grip, head down.
    player.lean = THREE.MathUtils.lerp(player.lean ?? 0, moving ? 0.17 : 0.05, Math.min(1, dt * 6));
    const [ty, tz] = gripTarget(player.lean);
    reach(ben.armL, ben.elbowL, ty, tz);
    reach(ben.armR, ben.elbowR, ty, tz);
    ben.head.rotation.x = 0.22 + Math.sin(player.walkT) * 0.04;
    placeMower(player.lean, true);
    const f = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    const mp = player.pos.clone().addScaledVector(f, MOWER_DIST);
    const cut = moving && world.cutGrassAt(mp.x, mp.z, 0.8) > 0;
    ben.group.position.copy(player.pos);
    ben.group.rotation.set(player.lean, player.heading, 0);
    mowerEffects(dt, moving, cut);
    if (cut) { sfx.cut(); G.grassCut(); }
  } else if (player.carrying === 'laundry') {
    // Arms wrapped around the armful
    ben.armL.rotation.x = ben.armR.rotation.x = -0.35;
    ben.elbowL.rotation.x = ben.elbowR.rotation.x = -1.45;
  } else if (player.carrying === 'trash') {
    ben.armR.rotation.x = 0;
  }
  if (player.carrying) G.labor(dt, player.carrying);

  ben.group.position.copy(player.pos);
  // Running: lean forward, bounce on each footfall and roll the shoulders a little.
  const stride = Math.sin(player.walkT);
  ben.group.rotation.set(player.carrying === 'mower' ? player.lean : 0.2 * player.run, player.heading, stride * 0.05 * player.run);
  ben.group.position.y += Math.abs(stride) * 0.09 * player.run;
  if (!moving) ben.group.position.y += Math.sin(performance.now() * 0.002) * 0.01; // breathing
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
      sfx.bump();
      G.addStat('stress', 6);
      UI.toast(pick(['Ben: "Who put that there?!"', "Ben's insurance premium just went up.", 'Ben: "Dad is going to notice that dent."']), 'bad');
    }
    car.speed *= 0.3;
  }
  for (const w of world.car.wheels) w.rotation.x += (car.speed * dt) / 0.38;
  world.car.wheels[0].rotation.y = world.car.wheels[1].rotation.y = steer * 0.4;
  car.pos.y = THREE.MathUtils.lerp(car.pos.y, world.groundAt(car.pos.x, car.pos.z), Math.min(1, dt * 12));
  player.pos.copy(car.pos);
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function updateNPCs(dt) {
  const me = player.inCar ? car.pos : player.pos;
  let nearest = Infinity;
  for (const n of world.npcs) {
    const g = n.h.group;
    g.position.y = world.groundAt(g.position.x, g.position.z);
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
    n.waveCd -= dt;
    if (n.friendly) {
      // The neighbors never make Ben anxious. They make him feel other things.
      if (!player.inCar && d < 5 && n.waveCd <= 0) {
        n.waveCd = 25;
        n.h.armR.rotation.x = -2.6;
        setTimeout(() => { n.h.armR.rotation.x = 0; }, 1200);
        G.addStat('fun', 4);
        G.addStat('stress', -4);
        swoon();
        UI.toast(`${n.name}: "${pick(['Ben! Good morning~!', 'Oh, hi Ben! Nice weather, huh?', 'Hey neighbor! How\'s the computer stuff going?', 'Ben! I was hoping I\'d see you today!'])}"`);
        UI.toast(`Ben: "${pick(['(She knows my name. She KNOWS my NAME.)', '(Be cool. You are a cool, normal neighbor.)', `(One day I will tell ${n.name}. Not today. But one day.)`, '(I would mow a thousand lawns for her.)'])}"`);
      }
      continue;
    }
    nearest = Math.min(nearest, d);
    if (!player.inCar && d < 4 && n.waveCd <= 0) {
      n.waveCd = 15;
      n.h.armR.rotation.x = -2.6;
      setTimeout(() => { n.h.armR.rotation.x = 0; }, 900);
      G.addStat('anxiety', 25);
      sfx.gasp();
      const line = pick(['Hi there!', 'Nice day, huh?', 'Oh, excuse me!', 'Hey!', 'Love your car!']);
      if (!UI.say(n.anchor, line)) UI.toast(`Woman: "${line}"`, 'bad');
      UI.toast(`Ben: "${pick(["(Don't make eye contact. Don't make eye contact.)", '(Act natural. What do natural people do with their arms?)', '(Abort. ABORT.)'])}"`);
    }
  }
  const range = player.inCar ? 4 : 8;
  if (nearest < range) G.addStat('anxiety', (1 - nearest / range) * 40 * dt);
  else G.addStat('anxiety', -18 * dt);
  if (S.anxiety >= 100 && !player.inCar && player.panic <= 0) panic();
}

let nightAmt = 0;
let isInside = true;
function updateLighting() {
  const h = S.minutes / 60;
  const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  // The sun rises in the east at 6, peaks at noon (leaning south), and sets in the west at 18:30.
  const ang = ((h - 6) / 12.5) * Math.PI;
  sunDir.set(Math.cos(ang), Math.sin(ang) * 0.92, 0.4).normalize();
  const elev = sunDir.y; // -1..1
  const day = sm(-0.08, 0.22, elev);
  const dusk = Math.max(0, 1 - Math.abs(elev - 0.04) / 0.22);
  const night = 1 - sm(-0.25, 0.02, elev);

  sky.material.uniforms.sunPosition.value.copy(sunDir);
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  stars.material.opacity = night * 0.9;
  moon.position.copy(camera.position).addScaledVector(sunDir, -1500);
  moon.material.opacity = night;
  moon.visible = night > 0.01;

  // One directional light: the sun by day, a dim blue moon at night.
  const t = player.inCar ? car.pos : player.pos;
  const useMoon = elev < -0.06;
  const dir = useMoon ? sunDir.clone().negate() : sunDir.clone();
  dir.y = Math.max(dir.y, 0.12); // keep shadows from stretching to infinity at the horizon
  sun.position.copy(t).addScaledVector(dir.normalize(), 120);
  sun.target.position.copy(t);
  if (useMoon) {
    sun.color.copy(MOON_BLUE);
    sun.intensity = 1.6 * night;
  } else {
    sun.color.copy(SUN_WARM).lerp(SUN_WHITE, sm(0.05, 0.4, elev));
    sun.intensity = 6.5 * sm(-0.1, 0.2, elev);
  }
  hemi.intensity = 0.7 + 0.1 * day;
  scene.environmentIntensity = 0.3 + 0.35 * day;
  scene.fog.color.copy(HAZE_NIGHT).lerp(HAZE_DAY, day).lerp(HAZE_DUSK, dusk * 0.55 * (1 - night));

  // Re-bake the sky into the environment map when the sun has moved noticeably.
  if (Math.abs(S.minutes - envAt) > 12) {
    envAt = S.minutes;
    refreshEnvironment();
  }

  const dark = 1 - day;
  nightAmt = night;
  for (const l of nightLights) l.intensity = dark * 60;
  for (const m of world.lampMats) m.emissiveIntensity = dark * 2.5;
  world.windowMat.emissiveIntensity = dark * 2;
}

function updateCamera(dt) {
  const target = player.inCar ? car.pos : player.pos;
  const inside = !player.inCar && target.x > HOUSE.minX && target.x < HOUSE.maxX && target.z > HOUSE.minZ && target.z < HOUSE.maxZ;
  world.setCutaway(inside);
  isInside = inside;
  // Entering the house or the car nudges the camera to a sensible angle once;
  // after that the player is free to drag it anywhere.
  const mode = player.inCar ? 'car' : inside ? 'inside' : 'foot';
  if (mode !== updateCamera.mode) {
    if (mode === 'inside') camPitch = Math.max(camPitch, 0.95);
    if (mode === 'car') camPitch = Math.min(camPitch, 0.45);
    updateCamera.mode = mode;
  }
  const pitch = camPitch;
  let dist = camDist;
  if (player.inCar) {
    if (Math.abs(car.speed) > 1) camYaw = angleLerp(camYaw, car.heading + Math.PI, Math.min(1, dt * 2.5));
    dist = Math.max(camDist, 11);
  } else if (inside) {
    dist = Math.min(camDist, 11);
  }
  updateCamera.p = THREE.MathUtils.lerp(updateCamera.p ?? pitch, pitch, Math.min(1, dt * 14));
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
  if (UI.isBusy() || player.anim) { UI.setPrompt(''); return; }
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
  if (started && !S.over && !UI.isBusy() && !Pause.isPaused()) {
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
  updateParticles(dt);
  updatePrompt();
  UI.updateBubbles(camera);
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.15;
    Audio.setMower(player.carrying === 'mower' && !player.anim, !!player.moving);
    Audio.setCar(player.inCar, car.speed);
    Audio.setAmbient({ night: nightAmt, inside: isInside, tv: G.footballOn() });
    UI.updateHUD(S, G.hudInfo(player));
  }
  world.tickPC(clock.elapsedTime);
  if (settings.effects) composer.render();
  else renderer.render(scene, camera);
}

UI.initHUD();
Pause.initPause({
  apply(st) {
    Audio.setVolumes({ master: st.master, music: st.music, sfx: st.effectsVolume, muted: st.muted });
    sun.castShadow = st.shadows;
    document.getElementById('help').classList.toggle('hidden', !st.showHelp);
  },
  onPause() {
    for (const k in keys) keys[k] = false;
    dragging = false;
    Audio.setPaused(true);
  },
  onResume() {
    clock.getDelta();
    Audio.setPaused(false);
  },
});
document.getElementById('startBtn').onclick = () => {
  document.getElementById('title').classList.add('hidden');
  Audio.init();
  started = true;
  clock.getDelta();
  G.assignChore();
  UI.toast('Sunday, 9 AM. Ben wakes up in his childhood bedroom. Football starts at 1.');
};
document.getElementById('restartBtn').onclick = () => location.reload();
loop();
