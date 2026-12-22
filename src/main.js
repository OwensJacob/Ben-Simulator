import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { makeWeather } from './weather.js';
import { makeTraffic } from './traffic.js';
import { makeServices } from './services.js';
import { makeProps } from './props.js';
import { makeEggs } from './eggs.js';
import { makeFences } from './fences.js';
import { readSave, writeSave, clearSave, loadOnNextStart, takeLoadFlag } from './save.js';
import { makeTownLights } from './lights.js';
import { updateWind } from './wind.js';
import { buildWorld, HOUSE } from './world.js';
import { makeBen, animateWalk, animateRun, makeWeapon, makeRocket, makeBeerBottle, makeFood, carRoofAt } from './models.js';
import * as UI from './ui.js';
import * as G from './game.js';
import * as Audio from './audio.js';
import * as Pause from './pause.js';
import { line } from './lines.js';
import { renderHelp } from './keys.js';

// ---------------- Loading screen ----------------
// The bar lives in index.html (it is up before this code has even downloaded). Between the big
// steps here we report progress and let the page draw it. The fractions follow how long each
// step takes: building the town is most of it, then the traffic and the first two frames.
// Yield with a message rather than waiting for an animation frame: the page still gets to draw
// the bar in between, and loading keeps going if the tab is in the background (where frames stop).
const yieldChannel = new MessageChannel();
const yieldQueue = [];
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.();
const yieldToPage = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((r) => { yieldQueue.push(r); yieldChannel.port2.postMessage(0); }));
const loadStage = (p, text) => {
  window.BenLoading?.set(p, text);
  return yieldToPage();
};
await loadStage(0.07, 'Setting up the lights and the sky…');

const { sfx } = Audio;

const { S } = G;

// ---------------- Renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5;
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
// A last touch in display space: a gentle filmic curve, a little warmth, and a soft vignette.
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uWarm: { value: 0.03 }, uVig: { value: 0.32 }, uSat: { value: 1.06 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uWarm; uniform float uVig; uniform float uSat; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb += vec3(uWarm, uWarm * 0.4, -uWarm * 0.6) * (1.0 - l);
      c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.18); // a touch more contrast
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = c;
    }`,
});
composer.addPass(grade);
const { settings } = Pause; // the pause menu's settings; F toggles the effects for slower machines

// ---- Sky: physically based atmosphere with a visible sun disc ----
const sky = new Sky();
sky.scale.setScalar(2000);
sky.material.fog = false;
Object.assign(sky.material.uniforms.turbidity, { value: 3.2 });
Object.assign(sky.material.uniforms.rayleigh, { value: 1.4 });
Object.assign(sky.material.uniforms.mieCoefficient, { value: 0.003 });
Object.assign(sky.material.uniforms.mieDirectionalG, { value: 0.86 });
scene.add(sky);
// The raw atmosphere is very bright; tone it down so it reads blue rather than white, and let
// cloud cover grey it out.
const skyGain = { value: 0.62 };
// In fog (or under heavy cloud) the sky melts into the fog colour toward the horizon.
const skyFog = { value: 0 };
const skyFogColor = { value: new THREE.Color() };
sky.material.onBeforeCompile = (shader) => {
  shader.uniforms.uSkyGain = skyGain;
  shader.uniforms.uSkyFog = skyFog;
  shader.uniforms.uSkyFogColor = skyFogColor;
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', 'uniform float uSkyGain;\nuniform float uSkyFog;\nuniform vec3 uSkyFogColor;\nvoid main() {')
    .replace('gl_FragColor = vec4( retColor, 1.0 );', `
      vec3 skyC = retColor * uSkyGain;
      float toFog = uSkyFog * (1.0 - smoothstep(-0.05, 0.25 + 1.1 * uSkyFog, direction.y));
      gl_FragColor = vec4(mix(skyC, uSkyFogColor, clamp(toFog, 0.0, 1.0)), 1.0);`);
};

// The same sky, rendered into an environment map, lights and reflects off everything.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(2000);
envSky.material.uniforms = sky.material.uniforms; // share sun position and atmosphere
envSky.material.onBeforeCompile = sky.material.onBeforeCompile;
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

await loadStage(0.11, 'Building the town…');
const world = await buildWorld(scene, (k, text) => loadStage(0.11 + k * 0.56, text));
await loadStage(0.67, 'Starting up the traffic…');

// Lights that come on after dark: the lamps inside the house...
const nightLights = [];
for (const [x, z] of [[-6.5, -13], [3.5, -13]]) {
  const l = new THREE.PointLight(0xffe2b8, 0, 18, 1.4);
  l.position.set(x, 2.6, z);
  nightLights.push(l);
}
scene.add(...nightLights);
// ...and every street lamp, porch light and shop front in town, through a pool of real lights.
const townLights = makeTownLights(scene, world.lightSpots, 12);

// Weather: clouds, rain, fog, storms. The clouds are baked into the sky's environment map too.
const weather = makeWeather(scene, { onThunder: (far) => Audio.thunder(far) });
envScene.add(weather.envClouds);
world.lake.hideInMirror.push(...weather.rainParts);
if (import.meta.env.DEV) window.__weather = weather;

// The sedan's headlights and tail lights.
const headlights = [];
for (const sx of [-0.66, 0.66]) {
  const l = new THREE.SpotLight(0xfff1d8, 0, 48, 0.52, 0.55, 1.4);
  l.position.set(sx, 0.72, 2.25);
  l.target.position.set(sx * 1.6, -0.3, 14);
  world.car.group.add(l, l.target);
  headlights.push(l);
}
const tailGlow = new THREE.PointLight(0xff2010, 0, 7, 2);
tailGlow.position.set(0, 0.7, -2.6);
world.car.group.add(tailGlow);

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

// Traffic: other drivers going about their day, until Ben starts shooting.
const traffic = makeTraffic(scene, world, {
  explode: (at) => explode(at),
  honk: (at) => {
    const d = at.distanceTo(player.pos);
    if (d < 45) sfx.honk(1 - d / 50);
  },
  clank: (at) => { if (!at || at.distanceTo(player.pos) < 40) sfx.clank(); }, // shoving a wreck: only heard nearby
  destroyed: () => {
    scored(10);
    S.carsWrecked = (S.carsWrecked ?? 0) + 1;
    if (Math.random() < 0.4) UI.toast(`Ben: "${pick(['That one had it coming.', 'Insurance will cover it. Probably.', 'Car go boom.', 'Should have used their indicator.', 'That is what you get for tailgating.', 'Honk at me NOW.'])}"`);
  },
});
world.lake.hideInMirror.push(...traffic.mirrorHidden);
if (import.meta.env.DEV) window.__traffic = traffic;
let trafficDark = 0;

// Street lamps that can be flattened, the crew that puts them back up, and the tow truck.
const services = makeServices(scene, world, townLights, traffic, {
  spark: (at, count, color) => {
    for (let i = 0; i < count; i++) spawn(at, (Math.random() - 0.5) * 7, 1 + Math.random() * 5, (Math.random() - 0.5) * 7, color, 0.35 + Math.random() * 0.35, 0.035 + Math.random() * 0.04, 14);
  },
  clang: (at) => {
    if (at.distanceTo(player.pos) > 70) return;
    sfx.clank();
    sfx.bump();
  },
  knocked: (lamp, byBen) => {
    if (!byBen) return;
    scored(3);
    if (Math.random() < 0.3) UI.toast(`Ben: "${pick(['That lamp was in my way.', 'Who put that there?', 'The council will fix it. That is what taxes are for.', 'I meant to do that.', 'Lights out.'])}"`);
  },
  remark: (kind) => {
    if (Math.random() < 0.5) return;
    UI.toast(`Ben: "${pick(kind === 'tow'
      ? ['The tow truck. Nothing to see here.', 'That car was like that when I found it.', 'Take it away. Far away.']
      : kind === 'ambulance'
      ? ['Ambulance. Act natural.', 'He was like that when I got here.', 'I think he is just napping. A deep, permanent nap.', 'Nobody saw anything. I did not see anything.']
      : ['Look at that. Public services. My tax dollars. Well, Dad\'s tax dollars.', 'Union guys. Take your time, fellas.', 'Fix it good. I might need to hit it again.'])}"`);
  },
  explode: (at) => explode(at),
  hammer: (at) => { if (at.distanceTo(player.pos) < 35) sfx.clank(); },
  burn: (at, k) => {
    if (Math.random() < 0.6 * k + 0.2) spawn(at, (Math.random() - 0.5) * 0.8, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 0.8, Math.random() < 0.5 ? 0xff7a1a : 0xffc040, 0.5 + Math.random() * 0.4, 0.12 + Math.random() * 0.12, -1);
    if (Math.random() < 0.5) spawn(at.clone().setY(at.y + 0.8), (Math.random() - 0.5) * 0.6, 1.2 + Math.random(), (Math.random() - 0.5) * 0.6, 0x3a3836, 1.6 + Math.random(), 0.25 + Math.random() * 0.2, -0.5);
  },
  destroyed: (kind) => {
    scored(15);
    UI.toast(`Ben: "${pick(kind === 'tow'
      ? ['Who tows the tow truck?', 'Now THAT needs a tow.', 'The tow truck has been towed. By God.', 'I will not be taking questions.']
      : kind === 'ambulance'
      ? ['Who is going to call an ambulance for the ambulance?', 'That is going on my permanent record.', 'In my defence, it was very loud.']
      : ['The council is going to send a strongly worded letter.', 'Budget cuts.', 'Lamp: one. Council: zero.', 'He was on his break anyway.'])}"`);
  },
});
for (const v of Object.values(services.fleet)) world.lake.hideInMirror.push(v.root, v.worker.group);
world.lake.hideInMirror.push(services.stretcher);

// Mailboxes and wheelie bins that go flying.
const PROP_LINES = {
  mailbox: ['Mailbox down. That is a federal offence. Probably.', 'You have got mail. Everywhere.', 'Nobody sends letters anymore anyway.', 'Return to sender.', 'That is what you get for being so close to the road.'],
  bin: ['Bin day came early.', 'Somebody call the council.', 'I did the recycling. You are welcome.', 'Trash goes in the bin. Bin goes in the road.', 'Mom is going to make me pick that up.'],
};
await loadStage(0.75, 'Putting out the bins…');
const props = makeProps(scene, world, camera, {
  hit: (p, byBen, power, first) => {
    if (p.pos.distanceTo(player.pos) < 60) {
      if (p.kind === 'mailbox') sfx.clank();
      sfx.thud();
    }
    if (!first || !byBen) return;
    scored(1);
    if (Math.random() < 0.25) UI.toast(`Ben: "${pick(PROP_LINES[p.kind])}"`);
  },
  land: (p, speed) => {
    if (p.pos.distanceTo(player.pos) < 40 && speed > 3) (p.kind === 'mailbox' ? sfx.clank : sfx.thud)();
  },
  spill: (at, kind) => {
    // Letters out of a mailbox, rubbish out of a bin.
    const colors = kind === 'mailbox' ? [0xf4f1e8, 0xffffff, 0xe8dcc0] : [0x3b3b3b, 0x6b5a3e, 0xd8d0c0, 0x4f7a3a];
    for (let i = 0; i < (kind === 'mailbox' ? 7 : 10); i++) {
      spawn(at, (Math.random() - 0.5) * 4, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 4, colors[i % colors.length], 0.9 + Math.random() * 0.8, 0.05 + Math.random() * 0.05, kind === 'mailbox' ? 4 : 11);
    }
  },
});
if (import.meta.env.DEV) window.__props = props;
services.addFixSource(() => props.broken());

// Picket fences that smash apart, and are mended by the same crew.
const fences = makeFences(scene, world, camera, {
  smash: (at, power, byBen) => {
    const wood = [0xf4f2ea, 0xe8e4d8, 0xcfc9b8];
    for (let i = 0; i < 12; i++) spawn(at, (Math.random() - 0.5) * 5, 1 + Math.random() * 3, (Math.random() - 0.5) * 5, wood[i % 3], 0.6 + Math.random() * 0.5, 0.04 + Math.random() * 0.04, 12);
    if (at.distanceTo(player.pos) < 60) { sfx.thud(); sfx.clank(); }
    if (byBen) {
      scored(1);
      if (Math.random() < 0.2) UI.toast(`Ben: "${pick(['Good fences make good neighbors. Bad fences make good shortcuts.', 'That fence was mostly decorative.', 'Splinters. Everywhere.', 'I have always wanted to do that.', 'Home improvement.'])}"`);
    }
  },
});
services.addFixSource(() => fences.broken());
if (import.meta.env.DEV) window.__fences = fences;

// The ambulance comes for the dead (townsfolk only: the neighbors have their own story).
services.addPatientSource(() => world.npcs.filter((n) => !n.friendly && n.down && n.down.dead && !n.down.claimed && !n.down.collected && n.down.t > 3).map((n) => ({
  pos: n.down.com,
  brokenFor: n.down.age ?? 0,
  claim: () => { n.down.claimed = true; },
  unclaim: () => { if (n.down) n.down.claimed = false; },
  fix: () => { // lifted onto the stretcher
    if (!n.down) return;
    n.down.collected = true;
    n.h.group.visible = false;
    if (n.down.pool) { scene.remove(n.down.pool); n.down.pool = null; }
  },
  release: () => { // driven away: they turn up again later, walking their usual route
    n.h.group.visible = true;
    if (n.down) respawn(n);
  },
})));

// Easter eggs: hidden gnomes, the Konami code, typed words.
const eggs = makeEggs({
  scene, world, player, ben, S, UI, addStat: (k, v) => G.addStat(k, v), sfx,
  onFoot: () => !player.inCar && !drowning,
  spawn: (at, n) => { for (let i = 0; i < n; i++) spawn(at, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, [0xffe066, 0xff8fc0, 0x8fd8ff][i % 3], 1 + Math.random() * 0.5, 0.06, -0.3, true); },
});
if (import.meta.env.DEV) window.__eggs = eggs;
if (import.meta.env.DEV) window.__services = services;

// Jumping (Space, on foot). Ben is not built for it.
const JUMP_SPEED = 5.9; // about a metre: enough to get up on a car bonnet
const GRAVITY = 17;
let kneeGrumbleCd = 0;
function jump() {
  if (player.air > 0 || player.vy > 0 || player.carrying || player.anim || player.inCar) return;
  if (S.energy <= 3) { UI.toast('Ben: "Too tired to leave the ground."'); return; }
  player.vy = JUMP_SPEED;
  player.air = 0.001;
  G.addStat('energy', -1.2);
  sfx.jump();
}

function carry(kind) {
  player.carrying = kind;
  if (kind === 'mower') {
    ben.group.add(world.mower);
    world.mower.rotation.set(0, 0, 0);
    player.lean = 0;
    player.anim = { t: 0, update: updatePullStart, pulls: 0 };
    placeMower(0, false);
    UI.toast(`Ben: "${line('mowerStart')}"`);
  } else if (kind === 'shovel') {
    ben.group.add(world.shovel);
    sfx.holster();
    UI.toast(`Ben: "${G.shovelLine()}"`);
  } else if (kind === 'laundry') {
    world.laundry.visible = false;
    world.carriedLaundry.visible = true;
    ben.group.add(world.carriedLaundry);
    world.carriedLaundry.position.set(0.1, 1.05, 0.3);
    UI.toast(`Ben: "${line('laundry')}"`);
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
  } else if (player.carrying === 'shovel') {
    world.plantShovel(player.pos.x, world.groundAt(player.pos.x, player.pos.z), player.pos.z);
    ben.armL.rotation.y = ben.armR.rotation.y = 0;
    sfx.thud();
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
    if (parts.length >= 420) return;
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

// ---------------- Digging ----------------
/** The cell Ben would dig next: the one in front of him, unless it is already lower than where he stands. */
function digTarget() {
  const here = player.pos;
  const fx = here.x + Math.sin(player.heading) * 0.95;
  const fz = here.z + Math.cos(player.heading) * 0.95;
  const max = world.yard.max * world.yard.step;
  const own = world.holeDepthAt(here.x, here.z);
  if (world.inYard(fx, fz)) {
    const front = world.holeDepthAt(fx, fz);
    if (front <= own && front < max) return { x: fx, z: fz, front: true };
  }
  if (world.inYard(here.x, here.z) && own < max) return { x: here.x, z: here.z, front: false };
  return null;
}

function dig() {
  const target = digTarget();
  if (!target) { UI.toast('Ben: "That is as deep as it goes. I have hit something that is not dirt."'); return; }
  if (S.energy <= 2) { UI.toast('Ben: "Too tired. Even for digging. That is how you know it is serious."'); return; }
  player.anim = { t: 0, update: updateDig, target, time: S.buzz > 0 ? 1.15 : 1.6, struck: false, tossed: false, depth: null };
}

const DIRT = [0x6b4a2e, 0x7a5636, 0x54391f, 0x8a6a45];
function updateDig(dt) {
  const a = player.anim;
  a.t += dt;
  const u = Math.min(1, a.t / a.time);
  const sm = THREE.MathUtils.smoothstep;
  const raise = sm(u, 0, 0.2) * (1 - sm(u, 0.2, 0.34)); // shovel lifted
  const plunge = sm(u, 0.24, 0.36) * (1 - sm(u, 0.58, 0.72)); // blade driven in, back bent
  const toss = sm(u, 0.62, 0.8) * (1 - sm(u, 0.9, 1)); // heave it up and away
  const bend = 0.1 + 0.52 * plunge - 0.14 * toss;
  animateWalk(ben, 0, 0);
  ben.group.position.copy(player.pos);
  ben.group.rotation.set(bend, player.heading + 0.45 * toss, 0);
  // A wide stance, front foot forward; the legs stay planted while the back bends.
  ben.legL.rotation.x = -bend - 0.32;
  ben.legR.rotation.x = -bend + 0.3;
  ben.kneeL.rotation.x = 0.22 + 0.3 * plunge;
  ben.kneeR.rotation.x = 0.2 + 0.2 * plunge;
  ben.head.rotation.x = 0.28 * plunge - 0.22 * toss;
  // The shovel, in Ben's own frame: held ready, driven down, then swung up level.
  const sh = world.shovel;
  const y = 1.14 + 0.2 * raise - 0.06 * plunge + 0.1 * toss;
  const z = 0.36 + 0.04 * plunge - 0.06 * toss;
  const rx = -0.45 + 0.2 * plunge - 1.3 * toss;
  sh.position.set(0.12, y, z);
  sh.rotation.set(rx, 0, 0.5 * toss);
  // Right hand low on the shaft, left hand on the D-grip.
  reachTo(ben.armR, ben.elbowR, 0.14, y, z);
  reachTo(ben.armL, ben.elbowL, 0.1, y + 0.47 * Math.cos(rx), z + 0.47 * Math.sin(rx));

  if (!a.struck && u > 0.36) {
    a.struck = true;
    sfx.dig();
    a.depth = world.digAt(a.target.x, a.target.z);
    const floor = -world.holeDepthAt(a.target.x, a.target.z) + 0.1;
    for (let i = 0; i < 10; i++) {
      spawn(_v.set(a.target.x + (Math.random() - 0.5) * 0.6, floor, a.target.z + (Math.random() - 0.5) * 0.6), (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, DIRT[i % DIRT.length], 0.5 + Math.random() * 0.3, 0.06 + Math.random() * 0.07, 12);
    }
  }
  if (!a.tossed && u > 0.74) {
    a.tossed = true;
    sfx.toss();
    // The spadeful flies off to Ben's left.
    const side = player.heading + Math.PI / 2;
    for (let i = 0; i < 16; i++) {
      const out = 2.2 + Math.random() * 2.2;
      spawn(_v.set(player.pos.x + Math.sin(player.heading) * 0.5, player.pos.y + 1.2, player.pos.z + Math.cos(player.heading) * 0.5), Math.sin(side) * out + (Math.random() - 0.5), 3 + Math.random() * 2.5, Math.cos(side) * out + (Math.random() - 0.5), DIRT[i % DIRT.length], 0.9 + Math.random() * 0.5, 0.07 + Math.random() * 0.09, 12);
    }
  }
  if (u >= 1) {
    player.anim = null;
    ben.group.rotation.set(0, player.heading, 0);
    ben.head.rotation.x = 0;
    G.dug(a.depth);
    if (keys.KeyE && !UI.isBusy() && !S.over && digTarget() && S.energy > 2) dig(); // hold E to keep going
  }
}

function enterCar() {
  player.inCar = true;
  sfx.door();
  if (!enterCar.shown) { enterCar.shown = true; UI.toast('Ben gets into the blue sedan. W/S to drive, A/D to steer, Space is the handbrake (hold it in a turn to drift), E to get out.'); }
  else if (Math.random() < 0.5) UI.toast(`Ben: "${line('carIn')}"`);
}

function exitCar() {
  player.inCar = false;
  sfx.door();
  car.speed = 0;
  const left = new THREE.Vector3(Math.cos(car.heading), 0, -Math.sin(car.heading));
  player.pos.copy(car.pos).addScaledVector(left, 1.9);
  resolve(player.pos, 0.4);
  ben.group.visible = true;
  ben.armL.rotation.z = ben.armR.rotation.z = 0;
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
  UI.toast(line('panicToast'), 'bad');
  UI.toast(`Ben: "${line('panic')}"`);
  player.calmLine = true; // say something once he has got away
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

G.init({ dig, reviveNeighbors: () => { for (const n of world.npcs) if (n.friendly && n.down && n.down.dead) respawn(n); }, equip, swoon, world, player, car, carry, dropCarried, enterCar, panic, drinkBeer, watchTV, eat, shower, poop, playWoW });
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
if (import.meta.env.DEV) window.__ben = { loop: () => loop(), camera, renderer, scene, composer, PROPS, playWoW, S, player, car, world, ben, consume, enterCar, exitCar, dropCarried, launch, explode, updateOnFoot, setCam: (y, p, d) => { camYaw = y; camPitch = p; camDist = d; updateCamera.p = p; updateCamera.d = d; }, look: null };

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
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat && !UI.isBusy()) jump();
  }
  if (started && !e.repeat) eggs.key(e);
  if (e.code === 'KeyQ' && !e.repeat) cycleWeapon();
  if (e.code === 'KeyF') fire();
  if (e.code === 'KeyM') {
    Pause.set('muted', !settings.muted);
    UI.toast(settings.muted ? 'Sound off (M to turn back on)' : 'Sound on');
  }
  if (e.code === 'KeyE' && !UI.isBusy() && !player.anim && current) current.act();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let camYaw = 0;
let camPitch = 0.15;
let camDist = 6;
let dragging = false;
const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
let wasLocked = false;
let letGo = false; // true when the game itself released the mouse (for a menu), rather than the player pressing Esc
function grabMouse() {
  if (locked() || !started || S.over) return;
  try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* not allowed right now: the next click will do it */ }
}
function releaseMouse() {
  if (!locked()) return;
  letGo = true;
  document.exitPointerLock();
}
document.addEventListener('pointerlockchange', () => {
  // The browser takes Esc to free the mouse, so treat that as the pause key.
  // Only when the mouse really had been captured: a refused capture also fires this event.
  if (!locked() && wasLocked && !letGo && started && !S.over && !UI.isBusy() && !Pause.isPaused()) Pause.pause();
  wasLocked = locked();
  letGo = false;
});
canvas.addEventListener('pointerdown', (e) => {
  if (!started || Pause.isPaused()) return;
  if (!locked()) {
    grabMouse();
    dragging = true; // until the capture takes, a held drag still looks around
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  }
  if (e.button === 0) fire();
});
canvas.addEventListener('pointerup', () => { dragging = false; });
for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, () => { dragging = false; });
// No browser right-click menu: it steals the mouse and leaves keys stuck down.
window.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('mousemove', (e) => {
  if (!locked() && !dragging) return;
  if (UI.isBusy() || Pause.isPaused()) return;
  const k = (locked() ? 0.0026 : 0.006) * settings.sensitivity;
  camYaw -= e.movementX * k;
  camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * k * 0.85 * (settings.invertY ? -1 : 1), -0.45, 1.5);
});
renderer.domElement.addEventListener('wheel', (e) => {
  camDist = THREE.MathUtils.clamp(camDist + Math.sign(e.deltaY) * 0.9, 2.5, 24);
}, { passive: true });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------- Collision ----------------
// The town is ringed by mountains (north), woods (east and west) and a lake (south).
const EDGE = { minX: -188, maxX: 178, minZ: -94, maxZ: 132 };
const SHORE = 119.5; // the lake starts here; the south is not fenced off, it is just fatal
const EDGE_LINES = {
  north: ['Mountains. That is a hard no.', 'I am not climbing that. I get winded on stairs.', 'Too far from home. And uphill.'],
  woods: ['The woods? There is no Wi-Fi in the woods.', 'Too far from home. There could be bears. Or joggers.', 'Nope. Mom said not to go past the trees.'],
  south: ['I do not swim. I barely bathe.', 'I should not go in there. I never learned to swim.', 'The lake is nice. From here. On dry land.', 'Mom said the lake has a drop-off. I believe her.'],
};
let edgeCd = 0;
/** Ben reached the edge of town: he turns back with an excuse. */
function atEdge(p, dt) {
  edgeCd -= dt;
  const side = p.z <= EDGE.minZ + 0.05 ? 'north' : p.z >= 108 ? 'south' : (p.x <= EDGE.minX + 0.05 || p.x >= EDGE.maxX - 0.05) ? 'woods' : null;
  if (!side || edgeCd > 0) return;
  edgeCd = 7;
  UI.toast(`Ben: "${pick(EDGE_LINES[side])}"`);
}

let drowning = null;
/** Ben (or the sedan with Ben in it) went into the lake. He cannot swim. */
function drownCheck(p, inCar) {
  if (p.z < SHORE || S.over || drowning) return;
  if (Math.abs(p.x - 6) < 1.3 && p.z < 128.2) return; // standing on the dock
  drowning = { t: 0, inCar, bubbleCd: 0 };
  UI.closeMenu();
  sfx.splash();
  splashAt(p, inCar ? 60 : 30, inCar ? 1.6 : 1);
  if (inCar) {
    world.car.group.rotation.order = 'YXZ'; // so the nose can dip whichever way it is facing
    sfx.sputter();
    UI.toast(`Ben: "${pick(['NO NO NO NO NO.', 'THIS IS NOT A ROAD.', 'IT IS PAID OFF. IT IS PAID OFF!', 'Dad is going to kill me. If the lake does not.'])}"`);
  } else {
    UI.toast(`Ben: "${pick(['I cannot swim! I CANNOT SWIM!', 'Cold. COLD. Regret.', 'Mom was right about the drop-off!', 'This is why I stay inside!'])}"`);
  }
}

function splashAt(p, count, power) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const out = (1 + Math.random() * 3) * power;
    spawn(_v.set(p.x + Math.cos(a) * power, 0.2, p.z + Math.sin(a) * power), Math.cos(a) * out, (3 + Math.random() * 5) * power, Math.sin(a) * out, i % 3 ? 0x9fd0ee : 0xffffff, 0.9 + Math.random() * 0.5, 0.08 + Math.random() * 0.1, 12);
  }
}

/** The long, undignified trip to the bottom of the lake. */
function updateDrown(dt) {
  const d = drowning;
  d.t += dt;
  d.bubbleCd -= dt;
  if (d.inCar) {
    // The sedan ploughs on, slows, tips nose-down and goes under.
    car.speed *= Math.exp(-2.2 * dt);
    const drift = Math.max(Math.abs(car.speed), 1.2) * Math.sign(car.speed || 1);
    car.pos.x += Math.sin(car.heading) * drift * dt;
    car.pos.z += Math.cos(car.heading) * drift * dt;
    car.pos.z = Math.max(car.pos.z, SHORE + 2.5); // it is not coming back out
    const g = world.car.group;
    const nose = Math.sign(car.speed || 1);
    g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, nose * Math.min(0.5, Math.max(0, d.t - 0.6) * 0.14), Math.min(1, dt * 3));
    g.rotation.z = Math.sin(d.t * 2.3) * 0.05 * Math.min(1, d.t);
    // Floats for a moment, then goes down slowly enough to watch.
    car.pos.y = -0.3 - Math.max(0, d.t - 1.2) ** 1.5 * 0.2 + Math.sin(d.t * 3) * 0.05 * Math.max(0, 1 - d.t / 3);
    if (d.bubbleCd <= 0 && d.t < 7.6) {
      d.bubbleCd = 0.07;
      const sunk = car.pos.y < -1.7;
      for (let i = 0; i < (sunk ? 2 : 4); i++) {
        spawn(_v.set(car.pos.x + (Math.random() - 0.5) * 2.2, 0.12, car.pos.z + (Math.random() - 0.5) * 3.6), (Math.random() - 0.5) * 0.8, 0.8 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8, i % 2 ? 0xffffff : 0xbfe2f5, 0.5 + Math.random() * 0.4, 0.07 + Math.random() * 0.09, 5);
      }
    }
    if (d.t > 1.2 && !d.gulp) { d.gulp = true; sfx.splash(); splashAt(car.pos, 26, 1.1); }
    if (d.t > 8) finishDrown(true);
  } else {
    // Ben thrashes, and then he does not.
    const sink = Math.min(1, d.t / 2.6);
    ben.group.position.set(player.pos.x, -sink * 1.95 + Math.sin(d.t * 9) * 0.05 * (1 - sink), player.pos.z);
    ben.group.rotation.set(0, player.heading + Math.sin(d.t * 5) * 0.5, 0);
    animateWalk(ben, d.t * 9, 1);
    ben.armL.rotation.x = -2.7 + Math.sin(d.t * 14) * 0.5;
    ben.armR.rotation.x = -2.7 + Math.cos(d.t * 14) * 0.5;
    ben.elbowL.rotation.x = ben.elbowR.rotation.x = -0.4;
    if (d.bubbleCd <= 0) {
      d.bubbleCd = 0.08;
      spawn(_v.set(player.pos.x + (Math.random() - 0.5) * 0.9, 0.12, player.pos.z + (Math.random() - 0.5) * 0.9), (Math.random() - 0.5) * 1.5, 1 + Math.random() * 2, (Math.random() - 0.5) * 1.5, 0xffffff, 0.5, 0.06 + Math.random() * 0.06, 6);
    }
    if (d.t > 3.4) finishDrown(false);
  }
}

function finishDrown(inCar) {
  G.gameOver('Drowned.', inCar
    ? 'Ben drove the blue sedan into the lake. The sedan was paid off. Ben could not swim. Mom is keeping his room exactly as it was.'
    : 'Ben walked into the lake. He never learned to swim; the pool had girls at it. Mom is keeping his room exactly as it was.', 'drowned');
}

/** The parked sedan is solid: push a walker of radius `r` out of its body, whichever way it is facing. */
function aroundCar(p, r, skip = null) {
  if (Math.abs(p.y - car.pos.y) > 1.2 || skip?.(car)) return; // one of them is down the hole, or he is on it
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const dx = p.x - car.pos.x;
  const dz = p.z - car.pos.z;
  const side = dx * cos - dz * sin; // across the car
  const along = dx * sin + dz * cos; // nose to tail
  const overSide = 0.95 + r - Math.abs(side);
  const overAlong = 2.3 + r - Math.abs(along);
  if (overSide <= 0 || overAlong <= 0) return;
  // Leave by the nearest face.
  let s = side;
  let a = along;
  if (overSide < overAlong) s += Math.sign(side || 1) * overSide;
  else a += Math.sign(along || 1) * overAlong;
  p.x = car.pos.x + s * cos + a * sin;
  p.z = car.pos.z - s * sin + a * cos;
}

function resolve(p, r, skip = null) {
  let hit = false;
  for (const c of world.colliders) {
    if (c.off || (c.car && skip?.(c.car))) continue;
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
  p.x = THREE.MathUtils.clamp(p.x, EDGE.minX, EDGE.maxX);
  p.z = THREE.MathUtils.clamp(p.z, EDGE.minZ, EDGE.maxZ);
  return hit;
}

const angleLerp = (a, b, t) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
};

// ---------------- Updates ----------------
let jogGrumbleCd = 0;
/** A weapon is out and usable: Ben squares up to the crosshair. */
const armed = () => !!player.weapon && !player.carrying && !player.anim && !(player.panic > 0);

// ---------------- Standing on cars ----------------
// Any car's bonnet, roof or boot is something to stand on. Ben rides along on moving ones.
const STEP_UP = 0.3; // a car top this far above his feet still counts as underfoot
function standable() {
  const list = world.parkedCars.slice();
  if (!player.inCar) list.push(car);
  for (const c of traffic.cars) if (c.state !== 'air' && !c.flipped) list.push(c);
  return list;
}
/** Height of a car's top under (x, z), or -Infinity off it. `edge` clamps the point onto the car. */
function carTopAt(c, x, z, edge = false) {
  const s = Math.sin(c.heading);
  const k = Math.cos(c.heading);
  const dx = x - c.pos.x;
  const dz = z - c.pos.z;
  let side = dx * k - dz * s;
  let along = dx * s + dz * k;
  if (edge) {
    side = THREE.MathUtils.clamp(side, -0.82, 0.82);
    along = THREE.MathUtils.clamp(along, -2.0, 2.0);
  }
  const h = carRoofAt(side, along);
  return h > 0 ? c.pos.y + h : -Infinity;
}
function floorUnder(x, z, feet) {
  let floor = world.groundAt(x, z);
  let on = null;
  for (const c of standable()) {
    const t = carTopAt(c, x, z);
    if (t > floor && feet >= t - STEP_UP) { floor = t; on = c; }
  }
  return { floor, on };
}
/** Where Ben stands on the car he is riding, in its own frame, so he moves with it. */
function rideLocal(c) {
  const s = Math.sin(c.heading);
  const k = Math.cos(c.heading);
  const dx = player.pos.x - c.pos.x;
  const dz = player.pos.z - c.pos.z;
  return { c, side: dx * k - dz * s, along: dx * s + dz * k, heading: c.heading, x: player.pos.x, z: player.pos.z };
}

function updateOnFoot(dt) {
  if (player.anim) return player.anim.update(dt);
  // Riding on a car: it carries him (and turns him) as it moves.
  const ride = player.ride;
  // (Only if he is still where the ride left him: getting out of the sedan or loading moves him.)
  const stillThere = ride && Math.hypot(player.pos.x - ride.x, player.pos.z - ride.z) < 0.05;
  if (stillThere && (ride.c === car ? !player.inCar : ride.c.state !== 'air') && player.air <= 0) {
    const c = ride.c;
    const s = Math.sin(c.heading);
    const k = Math.cos(c.heading);
    player.pos.x = c.pos.x + ride.side * k + ride.along * s;
    player.pos.z = c.pos.z - ride.side * s + ride.along * k;
    player.heading += c.heading - ride.heading;
  }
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
    G.addStat('energy', -0.5 * dt);
    jogGrumbleCd -= dt;
    if (jogGrumbleCd <= 0) { jogGrumbleCd = 9; UI.toast(`Ben: "${line('jog')}"`); }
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
    if (!armed()) player.heading = angleLerp(player.heading, Math.atan2(dir.x, dir.z), Math.min(1, dt * 12));
    const before = Math.floor(player.walkT / Math.PI);
    player.walkT += dt * speed * (running ? 1.75 : 2.3); // longer strides at a run
    if (Math.floor(player.walkT / Math.PI) !== before) sfx.step();
  }
  if (armed()) player.heading = angleLerp(player.heading, camYaw + Math.PI, Math.min(1, dt * 18));
  player.moving = moving;
  if (moving) props.hit(player.pos, 0.4, _v.copy(dir).multiplyScalar(speed), true, 5);
  // Cars stop pushing him away once his feet are up level with their tops.
  const feet = player.pos.y + player.air;
  const onTop = (c) => feet >= carTopAt(c, player.pos.x, player.pos.z, true) - STEP_UP;
  resolve(player.pos, 0.4, onTop);
  aroundCar(player.pos, 0.4, onTop);
  traffic.pushOut(player.pos, 0.4, onTop);
  services.pushOut(player.pos, 0.4);
  atEdge(player.pos, dt);
  drownCheck(player.pos, false);
  const under = floorUnder(player.pos.x, player.pos.z, feet);
  if (player.air > 0) {
    // In the air: keep his height, measured from whatever is under him now.
    player.air = feet - under.floor;
    player.pos.y = under.floor;
    if (player.air <= 0) player.air = 0.0001; // lands below
  } else if (under.floor < player.pos.y - 0.35) {
    // Walked off the edge of a car: fall.
    player.air = player.pos.y - under.floor;
    player.vy = 0;
    player.pos.y = under.floor;
  } else player.pos.y = THREE.MathUtils.lerp(player.pos.y, under.floor, Math.min(1, dt * 18)); // step up onto curbs
  player.ride = under.on && player.air <= 0 ? rideLocal(under.on) : null;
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
  } else if (player.carrying === 'shovel') {
    // Carried upright in the right hand, like a staff.
    const sh = world.shovel;
    sh.position.set(0.31, 1.02 + Math.abs(Math.sin(player.walkT)) * 0.02 * (moving ? 1 : 0), 0.14);
    sh.rotation.set(0.1, 0, 0);
    reachTo(ben.armR, ben.elbowR, 0.33, 1.0, 0.14);
  }
  if (player.carrying && player.carrying !== 'shovel') G.labor(dt, player.carrying); // digging is not labor. Digging is joy.

  ben.group.position.copy(player.pos);
  // Jumping: rise and fall under gravity, arms thrown up and knees tucked while airborne.
  if (player.air > 0) {
    player.vy -= GRAVITY * dt;
    player.air += player.vy * dt;
    if (player.air <= 0) {
      player.air = 0;
      player.vy = 0;
      sfx.step();
      sfx.thud();
      kneeGrumbleCd -= 1;
      if (kneeGrumbleCd <= 0) { kneeGrumbleCd = 4; UI.toast(`Ben: "${line('land')}"`); }
    }
    const k = Math.min(1, player.air / 0.25);
    const rising = player.vy > 0 ? 1 : 0.5;
    ben.legL.rotation.x += (-0.75 - ben.legL.rotation.x) * k * 0.8;
    ben.legR.rotation.x += (-0.45 - ben.legR.rotation.x) * k * 0.8;
    ben.kneeL.rotation.x += (1.3 - ben.kneeL.rotation.x) * k * 0.8;
    ben.kneeR.rotation.x += (1.0 - ben.kneeR.rotation.x) * k * 0.8;
    ben.armL.rotation.x += (-2.5 * rising - ben.armL.rotation.x) * k;
    ben.armR.rotation.x += (-2.5 * rising - ben.armR.rotation.x) * k;
    ben.elbowL.rotation.x += (-0.5 - ben.elbowL.rotation.x) * k;
    ben.elbowR.rotation.x += (-0.5 - ben.elbowR.rotation.x) * k;
    ben.group.position.y += player.air;
  }
  poseWeapon();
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
  // Space is the handbrake. At speed it breaks the back end loose: the car keeps sliding the
  // way it was going while the nose swings round, so it can be thrown through a corner.
  const handbrake = !!keys.Space;
  const drifting = handbrake && Math.abs(car.speed) > 4;
  if (handbrake) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), (drifting ? 4.5 : 30) * dt);
  car.braking = handbrake || (throttle < 0 && car.speed > 0.5) || (throttle > 0 && car.speed < -0.5);
  car.speed = THREE.MathUtils.clamp(car.speed, -7, 24);
  car.heading += steer * (drifting ? 2.5 : 1.9) * dt * THREE.MathUtils.clamp(car.speed / 7, -1, 1);
  // `dir` is the way the car is actually travelling; grip pulls it round to where the nose points.
  let slip = car.heading - (car.dir ?? car.heading);
  slip = Math.atan2(Math.sin(slip), Math.cos(slip));
  // Grip is low on the handbrake, but bites harder the further sideways the car gets, so it
  // holds a slide instead of spinning right round.
  car.dir = angleLerp(car.dir ?? car.heading, car.heading, Math.min(1, (drifting ? 1.1 + Math.abs(slip) * 2.6 : 6) * dt));
  slip = car.heading - car.dir;
  slip = Math.atan2(Math.sin(slip), Math.cos(slip));
  const sliding = Math.abs(slip) > 0.14 && Math.abs(car.speed) > 4;
  if (sliding) {
    car.speed -= Math.sign(car.speed) * Math.abs(slip) * 2.2 * dt; // scrubbing speed off sideways
    car.skidCd = (car.skidCd ?? 0) - dt;
    if (car.skidCd <= 0) { car.skidCd = 0.16; sfx.skid(Math.min(1, Math.abs(slip))); }
    // Tyre smoke from the rear wheels
    for (const sideOff of [-0.8, 0.8]) {
      if (Math.random() > 0.7) continue;
      const wx = car.pos.x - Math.sin(car.heading) * 1.3 + Math.cos(car.heading) * sideOff;
      const wz = car.pos.z - Math.cos(car.heading) * 1.3 - Math.sin(car.heading) * sideOff;
      spawn(_v.set(wx, car.pos.y + 0.15, wz), (Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2, 0xd9d9d9, 0.7 + Math.random() * 0.5, 0.16 + Math.random() * 0.14, -0.6);
    }
  }
  world.car.group.rotation.z = THREE.MathUtils.lerp(world.car.group.rotation.z, sliding ? -slip * 0.12 : 0, Math.min(1, dt * 6)); // body roll

  const fwd = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
  car.pos.x += Math.sin(car.dir) * car.speed * dt;
  car.pos.z += Math.cos(car.dir) * car.speed * dt;
  // Two circles approximate the car body.
  let hit = false;
  // Fast enough and a street lamp just folds over the bonnet.
  const vel = _v.set(Math.sin(car.dir) * car.speed, 0, Math.cos(car.dir) * car.speed);
  for (const off of [1.6, -1.6]) {
    if (services.hitLamps(car.pos.clone().addScaledVector(fwd, off), 1.1, vel, true)) {
      car.speed *= 0.8;
      sfx.bump();
      shake = Math.max(shake, 0.25);
    }
  }
  for (const off of [1.6, -1.6]) {
    if (props.hit(car.pos.clone().addScaledVector(fwd, off), 1.1, vel, true, 1.5)) car.speed *= 0.96;
    if (fences.hit(car.pos.clone().addScaledVector(fwd, off), 1.1, vel, true, 3)) { car.speed *= 0.85; shake = Math.max(shake, 0.2); }
  }
  for (const off of [1.3, -1.3]) {
    const c = car.pos.clone().addScaledVector(fwd, off);
    const before = c.clone();
    if (resolve(c, 1.05) | services.pushOut(c, 1.05)) {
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
      UI.toast(`Ben: "${line('crash')}"`, 'bad');
    }
    car.speed *= 0.3;
    car.dir = car.heading;
  }
  for (const w of world.car.wheels) w.rotation.x += (car.speed * dt) / 0.38;
  world.car.wheels[0].rotation.y = world.car.wheels[1].rotation.y = steer * 0.4;
  atEdge(car.pos, dt);
  drownCheck(car.pos, true);
  car.pos.y = THREE.MathUtils.lerp(car.pos.y, world.groundAt(car.pos.x, car.pos.z), Math.min(1, dt * 12));
  player.pos.copy(car.pos);
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const BLOOD = [0x9a0808, 0x7a0505, 0xb01010];
const poolGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
const poolMat = new THREE.MeshStandardMaterial({ color: 0x6e0505, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

/** A spray of blood from a point, thrown roughly along `dir`. */
function bleed(at, dir, count) {
  for (let i = 0; i < count; i++) {
    spawn(at, dir.x * 0.25 + (Math.random() - 0.5) * 5, 1.5 + Math.random() * 4.5, dir.z * 0.25 + (Math.random() - 0.5) * 5,
      BLOOD[i % 3], 0.6 + Math.random() * 0.5, 0.05 + Math.random() * 0.07, 14);
  }
}

/** Put a pedestrian back on their feet at home, good as new. */
function respawn(n) {
  const d = n.down;
  if (d.pool) { scene.remove(d.pool); }
  for (const j of d.joints) j.obj.rotation[j.axis] = j.home;
  const g = n.h.group;
  const x = n.speed === 0 ? n.ax : n.ax + (n.bx - n.ax) * Math.random();
  g.position.set(x, world.groundAt(x, n.z), n.z);
  g.rotation.set(0, 0, 0);
  n.down = null;
  n.waveCd = 6;
}

/** Throw a pedestrian into ragdoll flight with the given velocity and tumble. Works on one already down. */
function launch(n, vel, spin = new THREE.Vector3(), lethal = false) {
  const g = n.h.group;
  const d = n.down;
  if (!d) animateWalk(n.h, 0, 0);
  n.down = {
    phase: 'air', t: 0, bounces: 0,
    com: d ? d.com : g.position.clone().setY(g.position.y + COM_H), // the body tumbles about its middle, not its feet
    vel,
    spin: spin.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6)),
    joints: d ? d.joints : ragdollJoints(n.h),
    dead: lethal || !!(d && d.dead),
    age: d ? d.age : 0,
    pool: d ? d.pool : null,
  };
  if (lethal) bleed(n.down.com, vel, 16);
  if (n.down.com.y < world.groundAt(n.down.com.x, n.down.com.z) + 0.3) n.down.com.y += 0.15; // lift clear of the ground
  kickJoints(n.down.joints, 9);
}

/** Ben hit someone: it costs nothing and he enjoys it. */
function scored(fun) {
  S.hits = (S.hits ?? 0) + 1;
  S.fun = Math.min(100, S.fun + fun);
  S.stress = Math.max(0, S.stress - fun * 0.4);
}

/** The sedan meets a pedestrian. Slapstick, not tragedy: they fly, land, lie there, and get back up. */
function runOver(n) {
  const fwd = _v.set(Math.sin(car.heading), 0, Math.cos(car.heading)).multiplyScalar(Math.sign(car.speed) || 1);
  const g = n.h.group;
  const v = Math.abs(car.speed);
  const side = (Math.random() - 0.5) * 4;
  launch(n,
    new THREE.Vector3(fwd.x * v * 0.9 + fwd.z * side, 4 + v * 0.4, fwd.z * v * 0.9 - fwd.x * side),
    // Tumble forward over the bonnet, plus some random twist.
    new THREE.Vector3(fwd.z, 0, -fwd.x).multiplyScalar(4 + v * 0.5));
  sfx.bump();
  sfx.yelp();
  scored(6); // no ticket, no stress: it costs Ben nothing
  if (n.friendly) UI.toast(`Ben: "NO. NOT ${n.name.toUpperCase()}. ANYONE BUT ${n.name.toUpperCase()}."`);
  else if (Math.random() < 0.35) UI.toast(`Ben: "${line('hit')}"`);
}

// ---- Ragdoll ----
const COM_H = 0.95; // height of a standing body's centre of mass
const _rq = new THREE.Quaternion();
const _rup = new THREE.Vector3();
const _off = new THREE.Vector3();
const _m4 = new THREE.Matrix4();

/** Loose joints: each swings freely on a weak spring, within its limits. */
function ragdollJoints(h) {
  const j = (obj, axis, min, max, rest = 0) => ({ obj, axis, min, max, rest, a: obj.rotation[axis], v: 0, home: obj.rotation[axis] });
  return [
    j(h.legL, 'x', -1.7, 1.0), j(h.legR, 'x', -1.7, 1.0),
    j(h.legL, 'z', -0.2, 0.9, 0.15), j(h.legR, 'z', -0.9, 0.2, -0.15),
    j(h.kneeL, 'x', 0, 2.3, 0.4), j(h.kneeR, 'x', 0, 2.3, 0.4),
    j(h.armL, 'x', -3.0, 1.2), j(h.armR, 'x', -3.0, 1.2),
    j(h.armL, 'z', -0.2, 2.6, 0.7), j(h.armR, 'z', -2.6, 0.2, -0.7),
    j(h.elbowL, 'x', -2.3, 0, -0.5), j(h.elbowR, 'x', -2.3, 0, -0.5),
    j(h.head, 'x', -0.7, 0.7), j(h.head, 'z', -0.6, 0.6),
  ];
}

function kickJoints(joints, power) {
  for (const j of joints) j.v += (Math.random() - 0.5) * 2 * power;
}

function stepJoints(joints, dt, shake) {
  for (const j of joints) {
    j.v += (-14 * (j.a - j.rest) - 3.2 * j.v) * dt + (Math.random() - 0.5) * shake * dt;
    j.a += j.v * dt;
    if (j.a < j.min) { j.a = j.min; j.v *= -0.35; }
    if (j.a > j.max) { j.a = j.max; j.v *= -0.35; }
    j.obj.rotation[j.axis] = j.a;
  }
}

/** How high the body's middle rides above the ground for its current orientation (lying low, upright high). */
function restHeight(g) {
  _rup.set(0, 1, 0).applyQuaternion(g.quaternion);
  return 0.24 + (COM_H - 0.24) * Math.abs(_rup.y);
}

/** Place the group so its centre of mass is at d.com. */
function placeBody(g, com) {
  g.position.copy(com).sub(_off.set(0, COM_H, 0).applyQuaternion(g.quaternion));
}

function updateDowned(n, dt) {
  const d = n.down;
  if (d.collected) return; // in the back of the ambulance
  const g = n.h.group;
  d.t += dt;
  if (d.dead) {
    // The dead are replaced after a while, wherever the body ended up.
    d.age = (d.age ?? 0) + dt;
    if (d.age > 240 && !n.friendly && !d.claimed) { respawn(n); return; } // if no ambulance ever comes
  }
  if (d.phase === 'air') {
    // Free flight with gravity and tumbling.
    d.vel.y -= 22 * dt;
    d.com.addScaledVector(d.vel, dt);
    const w = d.spin.length();
    if (w > 0.001) g.quaternion.premultiply(_rq.setFromAxisAngle(_v.copy(d.spin).divideScalar(w), w * dt));
    stepJoints(d.joints, dt, 40 + w * 25);
    if (d.dead && Math.random() < dt * 30) spawn(d.com, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, BLOOD[0], 0.5, 0.06, 14);

    // Bounce off walls, trees and bins.
    const before = _v.copy(d.com);
    const y = d.com.y;
    if (resolve(d.com, 0.35)) {
      d.com.y = y;
      const nrm = _off.copy(d.com).sub(before).setY(0);
      if (nrm.lengthSq() > 1e-8) {
        nrm.normalize();
        const into = d.vel.dot(nrm);
        if (into < 0) {
          d.vel.addScaledVector(nrm, -1.45 * into);
          d.spin.multiplyScalar(-0.5);
          kickJoints(d.joints, 6);
          sfx.thud();
        }
      }
    }

    // Bounce off the ground, losing energy and picking up roll each time.
    const floor = world.groundAt(d.com.x, d.com.z) + restHeight(g);
    if (d.com.y < floor && d.vel.y < 0) {
      d.com.y = floor;
      const impact = -d.vel.y;
      d.bounces++;
      if (impact > 2.2) {
        sfx.thud();
        if (d.dead) bleed(_off.copy(d.com).setY(floor - 0.1), d.vel, 7);
        for (let i = 0; i < 6; i++) spawn(_off.copy(d.com).setY(floor - 0.2), (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3, 0xc8c0b0, 0.5, 0.06);
      }
      d.vel.y = impact * 0.48;
      d.vel.x *= 0.72;
      d.vel.z *= 0.72;
      // Friction turns sliding into rolling, with a random wobble.
      d.spin.multiplyScalar(0.55).add(_off.set(d.vel.z, 0, -d.vel.x).multiplyScalar(1.3)).add(_off.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(impact * 0.6));
      kickJoints(d.joints, Math.min(10, impact * 1.4));
      if (impact < 2.2 && Math.hypot(d.vel.x, d.vel.z) < 1.4) {
        // Out of energy: settle flat, face up or face down, whichever is nearer.
        d.phase = 'ground';
        d.t = 0;
        _rup.set(0, 1, 0).applyQuaternion(g.quaternion).setY(0);
        if (_rup.lengthSq() < 0.01) _rup.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y));
        _rup.normalize();
        const faceUp = _off.set(0, 0, 1).applyQuaternion(g.quaternion).y >= 0 ? 1 : -1;
        const front = new THREE.Vector3(0, faceUp, 0);
        const sideAxis = new THREE.Vector3().crossVectors(_rup, front);
        d.flat = new THREE.Quaternion().setFromRotationMatrix(_m4.makeBasis(sideAxis, _rup, front));
        for (const j of d.joints) j.v *= 0.3;
      }
    }
    placeBody(g, d.com);
  } else if (d.phase === 'ground') {
    // Lying there, limbs flopping to rest.
    g.quaternion.slerp(d.flat, Math.min(1, dt * 7));
    d.com.y = THREE.MathUtils.lerp(d.com.y, world.groundAt(d.com.x, d.com.z) + 0.24, Math.min(1, dt * 8));
    stepJoints(d.joints, dt, 0);
    placeBody(g, d.com);
    if (d.dead) {
      if (!d.pool) {
        d.pool = new THREE.Mesh(poolGeo, poolMat);
        d.pool.receiveShadow = true;
        d.pool.scale.setScalar(0.05);
        scene.add(d.pool);
      }
      d.pool.position.set(d.com.x, world.groundAt(d.com.x, d.com.z) + 0.012, d.com.z);
      const size = 0.25 + 0.75 * (1 - Math.exp(-d.t * 0.5));
      d.pool.scale.set(size, 1, size * 0.85);

    } else if (d.t > 4) {
      d.phase = 'up';
      d.t = 0;
      d.from = g.quaternion.clone();
      d.yaw = Math.random() * Math.PI * 2;
      d.to = new THREE.Quaternion().setFromAxisAngle(_v.set(0, 1, 0), d.yaw);
      d.fromY = d.com.y;
    }
  } else {
    // Getting back up, and having words about it.
    const u = THREE.MathUtils.smoothstep(Math.min(1, d.t / 1.1), 0, 1);
    g.quaternion.slerpQuaternions(d.from, d.to, u);
    d.com.y = THREE.MathUtils.lerp(d.fromY, world.groundAt(d.com.x, d.com.z) + COM_H, u);
    for (const j of d.joints) j.obj.rotation[j.axis] = THREE.MathUtils.lerp(j.a, j.home, u);
    placeBody(g, d.com);
    if (d.t >= 1.1) {
      g.position.set(d.com.x, world.groundAt(d.com.x, d.com.z), d.com.z);
      g.rotation.set(0, d.yaw, 0);
      n.down = null;
      n.waveCd = 12;
      const line = n.friendly
        ? pick(["Ben?! ...I'm okay! I think!", 'Ow... Ben, you really need to slow down~'])
        : pick(["HEY! Watch where you're going!", 'I am calling your MOTHER!', 'Nice driving, genius!', 'That is a BLUE SEDAN. I will remember it.']);
      if (n.friendly) UI.toast(`${n.name}: "${line}"`);
      else if (!UI.say(n.anchor, line)) UI.toast(`${n.male ? 'Guy' : 'Woman'}: "${n.male ? pick(['Dude! What the heck!', 'You hit me with your CAR, man!', 'I got your plate, buddy!', 'Not cool, bro. Not cool.']) : line}"`, 'bad');
    }
  }
}

// ---------------- Weapons ----------------
const WEAPONS = {
  pistol: { obj: makeWeapon('pistol'), cooldown: 0.35 },
  shotgun: { obj: makeWeapon('shotgun'), cooldown: 0.95 },
  rpg: { obj: makeWeapon('rpg'), cooldown: 1.7 },
};
for (const w of Object.values(WEAPONS)) {
  w.obj.visible = false;
}
// The pistol rides in his right hand. Long guns are shouldered: they hang off his torso
// and both hands reach for their grips.
WEAPONS.pistol.obj.position.set(0, -0.33, 0.02);
ben.elbowR.add(WEAPONS.pistol.obj);
for (const kind of ['shotgun', 'rpg']) {
  WEAPONS[kind].obj.rotation.x = -Math.PI / 2; // barrel forward
  ben.armR.parent.add(WEAPONS[kind].obj);
}
ben.armL.rotation.order = 'YXZ';
ben.armR.rotation.order = 'YXZ';

/** Bend an arm so its hand lands on a point given in the torso's frame. */
function reachTo(arm, elbow, x, y, z) {
  const lx = x - arm.position.x;
  const lz = z - arm.position.z;
  arm.rotation.y = Math.atan2(lx, lz);
  arm.rotation.z = 0;
  reach(arm, elbow, y - arm.position.y, Math.hypot(lx, lz));
}
const rockets = [];
const blast = new THREE.PointLight(0xffa040, 0, 40, 1.5);
scene.add(blast);
let fireCd = 0;
let shake = 0;
let recoil = 0;

function equip(kind) {
  player.weapon = kind;
  sfx.holster();
}

function cycleWeapon() {
  if (player.carrying === 'shovel' && !player.anim && !player.inCar) { dropCarried(false); return; }
  if (player.inCar || player.anim || player.carrying) return;
  const owned = Object.keys(WEAPONS).filter((k) => S.weapons[k]);
  if (!owned.length) { UI.toast('Ben: "I have nothing to draw. Big Al\'s is across the street."'); return; }
  const order = [null, ...owned];
  equip(order[(order.indexOf(player.weapon ?? null) + 1) % order.length]);
}

const aimDir = new THREE.Vector3();
/** Where Ben is pointing, nudged onto the nearest pedestrian inside a forgiving cone. Returns that pedestrian, if any. */
const aimPoint = new THREE.Vector3();
let aimCar = null; // { car, point, t } when the crosshair is on a car
let aimProp = null; // { prop, point, t } when it is on a mailbox or bin
let aimSvc = null; // { v, point, t } when it is on the tow truck or the council van
/**
 * Aim along the crosshair. Sets `aimDir` (flat) and `aimPoint` (what the crosshair is on),
 * and returns the pedestrian nearest the line of sight within a forgiving cone, if any.
 */
function aim(range, cone) {
  const look = camera.getWorldDirection(new THREE.Vector3());
  // Where the line of sight meets the ground, or a point far along it.
  const groundT = look.y < -0.01 ? (camera.position.y - player.pos.y) / -look.y : Infinity;
  aimPoint.copy(camera.position).addScaledVector(look, Math.min(groundT, 120));
  const eye = camera.position;
  // A car in the line of sight (and in range) stops the crosshair.
  const carHit = traffic.raycast(camera.position, look, Math.min(groundT, 120));
  aimCar = carHit && carHit.point.distanceTo(player.pos) < range ? carHit : null;
  if (aimCar) aimPoint.copy(aimCar.point);
  const propHit = props.raycast(camera.position, look, Math.min(groundT, 120));
  aimProp = propHit && propHit.point.distanceTo(player.pos) < range && (!aimCar || propHit.t < aimCar.t) ? propHit : null;
  if (aimProp) { aimCar = null; aimPoint.copy(aimProp.point); }
  const svcHit = services.raycast(camera.position, look, Math.min(groundT, 120));
  aimSvc = svcHit && svcHit.point.distanceTo(player.pos) < range && !((aimCar || aimProp) && (aimCar || aimProp).t < svcHit.t) ? svcHit : null;
  if (aimSvc) { aimCar = null; aimProp = null; aimPoint.copy(aimSvc.point); }
  let best = null;
  let bestAngle = cone;
  for (const n of world.npcs) {
    if (n.down && n.down.dead) continue;
    const at = n.down ? n.down.com : _v.copy(n.h.group.position).setY(n.h.group.position.y + 1);
    if (at.distanceTo(player.pos) > range) continue;
    const to = _off.copy(at).sub(eye);
    const along = to.dot(look);
    if (along < 1) continue; // behind the camera or between it and Ben
    const angle = Math.acos(Math.min(1, along / to.length()));
    if (angle < bestAngle) { best = n; bestAngle = angle; }
  }
  const blocker = aimCar || aimProp || aimSvc;
  if (best && blocker && blocker.t < _off.copy(best.down ? best.down.com : best.h.group.position).sub(eye).length() - 1) best = null; // the car is in the way
  if (best) { aimCar = null; aimProp = null; aimSvc = null; }
  if (best) aimPoint.copy(best.down ? best.down.com : best.h.group.position).setY((best.down ? best.down.com.y : best.h.group.position.y + 1));
  aimDir.copy(aimPoint).sub(player.pos).setY(0);
  if (aimDir.lengthSq() < 0.25) aimDir.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
  aimDir.normalize();
  player.heading = Math.atan2(aimDir.x, aimDir.z);
  return best;
}

function muzzle() {
  return player.pos.clone().add(_v.set(0, 1.38, 0)).addScaledVector(aimDir, 0.9);
}

function fire() {
  const kind = player.weapon;
  if (!kind || fireCd > 0 || player.inCar || player.anim || player.carrying || UI.isBusy()) return;
  fireCd = WEAPONS[kind].cooldown;
  recoil = 1;
  if (kind === 'pistol') {
    const target = aim(60, 0.07);
    const from = muzzle();
    sfx.shot();
    for (let i = 0; i < 5; i++) spawn(from, aimDir.x * 4 + (Math.random() - 0.5) * 2, Math.random() * 2, aimDir.z * 4 + (Math.random() - 0.5) * 2, 0xffd060, 0.12, 0.05, 0);
    const reach = target ? target.h.group.position.distanceTo(player.pos) : aimCar ? aimCar.point.distanceTo(from) : aimProp ? aimProp.point.distanceTo(from) : aimSvc ? aimSvc.point.distanceTo(from) : 30;
    for (let dd = 1.5; dd < reach; dd += 2.2) spawn(from.clone().addScaledVector(aimDir, dd), 0, 0, 0, 0xfff0b0, 0.1, 0.035, 0); // tracer
    if (target) {
      launch(target, new THREE.Vector3(aimDir.x * 6, 4.2, aimDir.z * 6), new THREE.Vector3(aimDir.z, 0, -aimDir.x).multiplyScalar(5), true);
      sfx.yelp();
      scored(8);
    } else if (aimCar) {
      traffic.shoot(aimCar.car, aimCar.point, 14);
    } else if (aimProp) {
      props.knock(aimProp.prop, aimDir, 6, true);
    } else if (aimSvc) {
      services.shoot(aimSvc.v, 12);
      for (let i = 0; i < 4; i++) spawn(aimSvc.point, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, 0xffe9a0, 0.2, 0.03, 9);
      sfx.clank();
    }
  } else if (kind === 'shotgun') {
    aim(16, 0.2);
    const from = muzzle();
    sfx.shotgun();
    shake = 0.25;
    for (let i = 0; i < 14; i++) {
      const spread = (Math.random() - 0.5) * 0.7;
      const dx = aimDir.x * Math.cos(spread) - aimDir.z * Math.sin(spread);
      const dz = aimDir.z * Math.cos(spread) + aimDir.x * Math.sin(spread);
      spawn(from, dx * (18 + Math.random() * 10), 0.5 + Math.random() * 2, dz * (18 + Math.random() * 10), i % 2 ? 0xffd060 : 0xfff3c0, 0.25, 0.05, 2);
    }
    for (const n of world.npcs) {
      const to = _v.copy(n.down ? n.down.com : n.h.group.position).sub(player.pos).setY(0);
      const d = to.length();
      if (d > 16 || d < 0.3 || to.divideScalar(d).dot(aimDir) < Math.cos(0.42)) continue;
      const power = 13 * (1 - d / 22);
      launch(n, new THREE.Vector3(to.x * power, 5 + power * 0.25, to.z * power), new THREE.Vector3(to.z, 0, -to.x).multiplyScalar(7), true);
      scored(8);
    }
    for (const p of props.props) {
      const to = _v.copy(p.pos).sub(player.pos).setY(0);
      const d = to.length();
      if (d > 14 || d < 0.3 || to.divideScalar(d).dot(aimDir) < Math.cos(0.4)) continue;
      props.knock(p, to, 18 * (1 - d / 18) + 4, true);
    }
    for (const v of Object.values(services.fleet)) {
      if (!v.job || !v.root.visible) continue;
      const to = _v.copy(v.job.pos).sub(player.pos).setY(0);
      const d = to.length();
      if (d > 18 || d < 0.3 || to.divideScalar(d).dot(aimDir) < Math.cos(0.38)) continue;
      services.shoot(v, 36 * (1 - d / 22));
    }
    // Buckshot into cars: a big dent up close, a scratch at range.
    for (const c of traffic.cars) {
      const to = _v.copy(c.pos).sub(player.pos).setY(0);
      const d = to.length();
      if (d > 18 || d < 0.3 || to.divideScalar(d).dot(aimDir) < Math.cos(0.38)) continue;
      traffic.shoot(c, c.pos.clone().addScaledVector(to, -1.6).setY(c.pos.y + 0.8), 40 * (1 - d / 22));
    }
  } else {
    aim(110, 0.06);
    const from = muzzle().setY(player.pos.y + 1.55);
    const dir = aimPoint.clone().sub(from);
    if (dir.length() < 3) dir.copy(aimDir); // crosshair on the ground at his feet: fire level instead
    dir.normalize();
    const mesh = makeRocket();
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(dir));
    scene.add(mesh);
    rockets.push({ mesh, dir, travelled: 0 });
    sfx.whoosh();
    shake = 0.2;
    // Backblast
    for (let i = 0; i < 10; i++) spawn(from.clone().addScaledVector(dir, -1.6), -dir.x * 6 + (Math.random() - 0.5) * 3, Math.random() * 2, -dir.z * 6 + (Math.random() - 0.5) * 3, 0xd8d8d8, 0.6, 0.12, -0.5);
  }
}

function explode(at) {
  sfx.boom();
  shake = 1;
  blast.position.copy(at).setY(at.y + 1.5);
  blast.intensity = 900;
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2;
    const up = Math.random();
    const sp = 4 + Math.random() * 11;
    const fire = i < 28;
    spawn(at, Math.cos(a) * sp * (1 - up * 0.6), 3 + up * 11, Math.sin(a) * sp * (1 - up * 0.6),
      fire ? [0xffe070, 0xff9a30, 0xff5a20][i % 3] : 0x4a4640, fire ? 0.5 + Math.random() * 0.4 : 1.2 + Math.random() * 0.8,
      fire ? 0.28 + Math.random() * 0.25 : 0.35 + Math.random() * 0.3, fire ? 9 : 1.5);
  }
  const R = 11;
  traffic.blast(at, R);
  services.blast(at, 8);
  props.blast(at, 9);
  fences.blast(at, 9);
  for (const n of world.npcs) {
    const from = n.down ? n.down.com : n.h.group.position;
    const to = _v.copy(from).sub(at).setY(0);
    const d = to.length();
    if (d > R) continue;
    if (d > 0.01) to.divideScalar(d); else to.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    const power = 1 - d / R;
    launch(n, new THREE.Vector3(to.x * (5 + 17 * power), 7 + 11 * power, to.z * (5 + 17 * power)), new THREE.Vector3(to.z, 0, -to.x).multiplyScalar(6 + 10 * power), true);
    scored(8);
  }
  // Too close and Ben gets tossed too.
  const me = player.pos.distanceTo(at);
  if (!player.inCar && me < 6 && !(player.air > 0)) {
    player.vy = 9 * (1 - me / 8);
    player.air = 0.001;
    UI.toast(`Ben: "${pick(['TOO CLOSE. TOO CLOSE.', 'I read the manual. Sort of.', 'My eyebrows!', 'Worth it.'])}"`);
  }
}

function updateWeapons(dt) {
  fireCd -= dt;
  recoil = Math.max(0, recoil - dt * 5);
  const show = !player.inCar && !player.anim && !player.carrying;
  if (!show) { ben.armL.rotation.y = 0; ben.armR.rotation.y = 0; }
  for (const [kind, w] of Object.entries(WEAPONS)) w.obj.visible = show && player.weapon === kind;
  blast.intensity *= Math.max(0, 1 - dt * 7);
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    const step = 42 * dt;
    r.mesh.position.addScaledVector(r.dir, step);
    r.travelled += step;
    const p = r.mesh.position;
    spawn(p.clone().addScaledVector(r.dir, -0.5), (Math.random() - 0.5) * 0.6, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.6, 0xcfcfcf, 0.7, 0.1, -0.4);
    const test = _v.copy(p);
    const hitWall = r.travelled > 1.5 && resolve(test, 0.25);
    const hitGround = p.y < world.groundAt(p.x, p.z) + 0.1;
    const hitCar = r.travelled > 1.5 && (traffic.hitTest(p, 0.2) || props.hitTest(p, 0.15) || services.hitTest(p, 0.2));
    const hitPerson = world.npcs.some((n) => (n.down ? n.down.com : _mp.copy(n.h.group.position).setY(n.h.group.position.y + 1)).distanceTo(p) < 1.3);
    if (hitWall || hitGround || hitPerson || hitCar || r.travelled > 110) {
      scene.remove(r.mesh);
      rockets.splice(i, 1);
      explode(p.clone().setY(Math.max(p.y, world.groundAt(p.x, p.z) + 0.3)));
    }
  }
}

/** Arm pose while a weapon is out. Called after the walk, run and jump poses. */
function poseWeapon() {
  if (player.carrying === 'shovel') return; // the shovel has its own grip
  ben.armL.rotation.y = 0;
  ben.armR.rotation.y = 0;
  const kind = player.weapon;
  if (!kind || player.carrying) return;
  const sx = ben.armR.position.x;
  const sy = ben.armR.position.y;
  if (kind === 'pistol') {
    ben.armR.rotation.x = -Math.PI / 2 - recoil * 0.35;
    ben.elbowR.rotation.x = -0.05;
  } else if (kind === 'shotgun') {
    // Butt in the right shoulder pocket, right hand on the grip, left hand on the pump.
    const gun = WEAPONS.shotgun.obj;
    const gx = sx * 0.4;
    const gy = sy - 0.05;
    const gz = 0.38 - recoil * 0.06;
    gun.position.set(gx, gy, gz);
    gun.rotation.x = -Math.PI / 2 - recoil * 0.12;
    reachTo(ben.armR, ben.elbowR, gx, gy - 0.03, gz);
    reachTo(ben.armL, ben.elbowL, gx, gy - 0.02, gz + 0.2);
  } else {
    // RPG: tube resting on the right shoulder, right hand on the trigger grip, left on the rear grip.
    const gun = WEAPONS.rpg.obj;
    const gx = sx * 0.92;
    const gy = sy + 0.03;
    const gz = 0.3 - recoil * 0.04;
    gun.position.set(gx, gy, gz);
    gun.rotation.x = -Math.PI / 2 - recoil * 0.06;
    reachTo(ben.armR, ben.elbowR, gx, gy - 0.05, gz);
    reachTo(ben.armL, ben.elbowL, gx, gy - 0.06, gz - 0.17);
  }
}

let chatterCd = 20;
function chatter(dt) {
  chatterCd -= dt;
  if (chatterCd > 0 || player.anim || player.carrying || player.panic > 0 || S.anxiety > 30) return;
  chatterCd = 22 + Math.random() * 22;
  // Pressing needs come first; otherwise it depends on where he is.
  const pools = [];
  if (S.bladder < 25) pools.push('bladder');
  if (S.fullness < 25) pools.push('hungry');
  if (S.energy < 20) pools.push('tired');
  if (S.stress > 70) pools.push('stressed');
  if (S.hygiene < 25) pools.push('smelly');
  if (!pools.length || Math.random() < 0.4) {
    if (player.inCar) pools.push('driving');
    else if (isInside) pools.push(G.footballOn() ? 'football' : 'home');
    else pools.push(nightAmt > 0.6 ? 'night' : 'outside');
    if (S.money < 30 && Math.random() < 0.3) pools.push('broke');
  }
  UI.toast(`Ben: "${line(pick(pools))}"`);
}

let womanCarCd = 0;
function updateNPCs(dt) {
  const me = player.inCar ? car.pos : player.pos;
  let nearest = Infinity;
  for (const n of world.npcs) {
    const g = n.h.group;
    if (n.down) { updateDowned(n, dt); continue; }
    if (player.inCar && Math.abs(car.speed) > 3.5) {
      // Same two circles as the car's own collision.
      const fx = Math.sin(car.heading);
      const fz = Math.cos(car.heading);
      const hitCar = [1.3, -1.3].some((off) => Math.hypot(g.position.x - (car.pos.x + fx * off), g.position.z - (car.pos.z + fz * off)) < 1.35);
      if (hitCar) { runOver(n); continue; }
    }
    g.position.y = world.groundAt(g.position.x, g.position.z);
    const homeDist = Math.hypot(n.ax - g.position.x, n.z - g.position.z);
    if (n.speed === 0 && homeDist > 0.3) {
      // Knocked away from their spot: walk back to it.
      const step = Math.min(homeDist, 1.4 * dt);
      g.rotation.y = Math.atan2(n.ax - g.position.x, n.z - g.position.z);
      g.position.x += ((n.ax - g.position.x) / homeDist) * step;
      g.position.z += ((n.z - g.position.z) / homeDist) * step;
      n.walkT += dt * 3.6;
      animateWalk(n.h, n.walkT, 1);
      if (homeDist - step <= 0.3) animateWalk(n.h, 0, 0);
    } else if (n.speed > 0) {
      g.position.z += (n.z - g.position.z) * Math.min(1, dt * 1.2); // drift back onto their route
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
        UI.toast(`Ben: "${Math.random() < 0.2 ? `(One day I will tell ${n.name}. Not today. But one day.)` : line('smitten')}"`);
      }
      continue;
    }
    if (n.male) {
      if (!player.inCar && d < 3.5 && n.waveCd <= 0) {
        n.waveCd = 30;
        if (Math.random() < 0.5) UI.toast(`Guy: "${pick(['Hey man.', "'Sup.", 'Morning.', 'How about that game?', 'Nice sedan, bro.', 'Go team.'])}"`);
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
      const hello = line('womanHello');
      if (!UI.say(n.anchor, hello)) UI.toast(`Woman: "${hello}"`, 'bad');
      UI.toast(`Ben: "${line('womanNear')}"`);
    }
  }
  // Driving past a woman is safer, but not safe.
  if (player.inCar && nearest < 9 && Math.abs(car.speed) < 12 && womanCarCd <= 0) {
    womanCarCd = 40;
    UI.toast(`Ben: "${line('womanCar')}"`);
  }
  womanCarCd -= dt;
  if (player.calmLine && player.panic <= 0 && S.anxiety < 40) {
    player.calmLine = false;
    UI.toast(`Ben: "${line('panicOver')}"`);
  }
  const range = player.inCar ? 4 : 8;
  if (nearest < range) G.addStat('anxiety', (1 - nearest / range) * 40 * dt);
  else G.addStat('anxiety', -18 * dt);
  if (S.anxiety >= 100 && !player.inCar && player.panic <= 0) panic();
}

let nightAmt = 0;
let isInside = true;
const HEMI_SKY_DAY = new THREE.Color(0xcfe4ff);
const HEMI_SKY_DUSK = new THREE.Color(0xffc49a);
const HEMI_SKY_NIGHT = new THREE.Color(0x26324f);
const HEMI_SKY_GREY = new THREE.Color(0xb4bcc6);
const HAZE_GREY = new THREE.Color(0x8e98a2);
const HAZE_NIGHT_GREY = new THREE.Color(0x0c0f16);
const tmpC = new THREE.Color();
const ambientC = new THREE.Color();
const sunC = new THREE.Color();
function updateLighting(dt) {
  const h = S.minutes / 60;
  const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  // The sun rises in the east at 6, peaks at noon (leaning south), and sets in the west at 18:30.
  const ang = ((h - 6) / 12.5) * Math.PI;
  sunDir.set(Math.cos(ang), Math.sin(ang) * 0.92, 0.4).normalize();
  const elev = sunDir.y; // -1..1
  const day = sm(-0.08, 0.22, elev);
  const dusk = Math.max(0, 1 - Math.abs(elev - 0.04) / 0.22);
  const night = 1 - sm(-0.25, 0.02, elev);
  const wx = weather.now;
  const grey = wx.dark; // how much cloud stands between the town and the sun
  const flash = wx.flash;

  sky.material.uniforms.sunPosition.value.copy(sunDir);
  // Under cloud the sky is milkier.
  sky.material.uniforms.turbidity.value = 3.2 + grey * 9;
  sky.material.uniforms.rayleigh.value = 1.4 + grey * 1.5 + dusk * 0.8;
  skyGain.value = 0.62 * (1 - grey * 0.45);
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  stars.material.opacity = night * 0.9 * (1 - wx.cover * 0.95);
  moon.position.copy(camera.position).addScaledVector(sunDir, -1500);
  moon.material.opacity = night * (1 - wx.cover * 0.85);
  moon.visible = night > 0.01;

  // One directional light: the sun by day, a dim blue moon at night. Cloud cover dims it.
  const t = player.inCar ? car.pos : player.pos;
  const useMoon = elev < -0.06;
  const dir = useMoon ? sunDir.clone().negate() : sunDir.clone();
  dir.y = Math.max(dir.y, 0.12); // keep shadows from stretching to infinity at the horizon
  sun.position.copy(t).addScaledVector(dir.normalize(), 120);
  sun.target.position.copy(t);
  if (useMoon) {
    sun.color.copy(MOON_BLUE);
    sun.intensity = 1.6 * night * (1 - grey * 0.8);
  } else {
    sun.color.copy(SUN_WARM).lerp(SUN_WHITE, sm(0.05, 0.4, elev));
    sun.intensity = 6.5 * sm(-0.1, 0.2, elev) * (1 - grey * 0.82);
  }
  // Soft shadows under cloud, crisp in sunshine.
  sun.shadow.radius = 2.5 + grey * 6;

  // Sky light: blue by day, peach at dusk, deep blue at night, grey under cloud.
  hemi.color.copy(HEMI_SKY_NIGHT).lerp(HEMI_SKY_DAY, day).lerp(HEMI_SKY_DUSK, dusk * 0.5 * (1 - night)).lerp(HEMI_SKY_GREY, grey * day * 0.7);
  hemi.intensity = (0.62 + 0.23 * day) * (1 + grey * 0.35 * day) + flash * 2.5;
  scene.environmentIntensity = (0.4 + 0.55 * day) * (1 - grey * 0.2) + flash * 0.8;

  // Fog: the usual haze, thicker and greyer in bad weather.
  tmpC.copy(HAZE_NIGHT).lerp(HAZE_DAY, day).lerp(HAZE_DUSK, dusk * 0.55 * (1 - night) * (1 - grey));
  tmpC.lerp(day > 0.5 ? HAZE_GREY : HAZE_NIGHT_GREY.clone().lerp(HAZE_GREY, day * 2), Math.max(grey, wx.fog) * 0.85);
  scene.fog.color.copy(tmpC);
  skyFog.value = Math.max(wx.fog, grey * 0.6);
  skyFogColor.value.copy(tmpC);
  gtao.blendIntensity = 1 - wx.fog * 0.75;
  scene.fog.near = THREE.MathUtils.lerp(110, 12, wx.fog);
  scene.fog.far = THREE.MathUtils.lerp(420, 115, wx.fog);
  renderer.toneMappingExposure = 0.5 * (1 + grey * 0.25 * day);

  // Clouds, rain and the lake take their light from the same sky.
  ambientC.copy(hemi.color).multiplyScalar(0.25 + 0.75 * day).multiplyScalar(0.55 + 0.45 * (1 - night));
  ambientC.lerp(tmpC, 0.35);
  sunC.copy(sun.color).multiplyScalar(useMoon ? 0.15 * night : sun.intensity / 6.5);
  weather.light(useMoon ? sunDir.clone().negate() : sunDir, sunC, ambientC);
  const L = world.lake.uniforms;
  L.uSunDir.value.copy(useMoon ? sunDir.clone().negate() : sunDir);
  L.uSunColor.value.copy(sunC).multiplyScalar(useMoon ? 0.6 : 1);
  L.uAmbient.value.copy(ambientC).multiplyScalar(1.1);
  L.uSkyHorizon.value.copy(tmpC);
  L.uSkyZenith.value.copy(hemi.color).multiplyScalar(0.3 + 0.5 * day);
  L.uChop.value = 0.6 + wx.wind * 0.45;
  L.uRain.value = wx.rain;
  world.wetness.value = wx.wet;
  updateWind(dt, wx.wind);

  // Re-bake the sky into the environment map when the sun or the clouds have moved noticeably.
  if (Math.abs(S.minutes - envAt) > 12 || Math.abs(wx.cover - (updateLighting.envCover ?? -1)) > 0.08) {
    envAt = S.minutes;
    updateLighting.envCover = wx.cover;
    refreshEnvironment();
  }

  // Lamps come on at dusk, and early on a dark, stormy day.
  const dark = Math.max(1 - day, sm(0.5, 0.85, grey) * 0.75);
  nightAmt = night;
  for (const l of nightLights) l.intensity = dark * 60;
  world.updateNight(dark, h);
  townLights.update(dt, camera.position, dark, h);
  trafficDark = dark;
  // Ben's headlights: on after dark, in the rain and in fog.
  const lightsOn = player.inCar || drowning ? Math.max(dark, wx.rain > 0.2 ? 0.8 : 0, wx.fog > 0.5 ? 0.8 : 0) : 0;
  for (const l of headlights) l.intensity = lightsOn * 70;
  world.car.headMat.emissiveIntensity = 0.3 + lightsOn * 4;
  const brake = player.inCar && car.braking ? 1 : 0;
  world.car.tailMat.emissiveIntensity = 0.3 + lightsOn * 1.5 + brake * 4;
  tailGlow.intensity = lightsOn * 2 + brake * 5;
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
    if (mode === 'inside') camPitch = Math.max(camPitch, 0.3);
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
  // On foot the camera sits to Ben's left: over his shoulder up close, easing back toward
  // his centre as it pulls away, but never all the way, so he stays right of centre.
  const side = player.inCar ? 0 : 0.65 - THREE.MathUtils.clamp((d - 4) / 20, 0, 1) * 0.3;
  const tx = target.x - Math.cos(camYaw) * side;
  const tz = target.z + Math.sin(camYaw) * side;
  const ty = (drowning ? Math.max(target.y, 0) : target.y) + (player.inCar ? 1.2 : 1.55); // stays at the surface while something sinks
  const lift = player.inCar ? 0 : Math.max(0, d - 4) * 0.2; // the camera rises as it pulls back
  camera.position.set(
    tx + Math.sin(camYaw) * Math.cos(p) * d,
    ty + Math.sin(p) * d + lift,
    tz + Math.cos(camYaw) * Math.cos(p) * d,
  );
  // The camera always looks at the spot Ben is aiming at: where his line of sight (from the
  // shoulder, the same at every zoom) meets the ground, or a point far along it. Zooming moves
  // the camera back, up and sideways, but that spot stays under the crosshair.
  if (player.inCar) {
    camera.lookAt(tx, ty, tz);
  } else {
    const fx = -Math.sin(camYaw) * Math.cos(p);
    const fy = -Math.sin(p);
    const fz = -Math.cos(camYaw) * Math.cos(p);
    const sx = target.x - Math.cos(camYaw) * 0.65;
    const sz = target.z + Math.sin(camYaw) * 0.65;
    // How far along that line the thing he is aiming at is: the ground, a wall or a person,
    // whichever comes first; 40 m when it is open air.
    let reach = fy < -0.001 ? Math.min(40, (ty - target.y) / -fy) : 40;
    for (const c of world.colliders) {
      // Ray against the box's footprint (slab test), ignoring hits the line passes well above.
      const t1x = (c.minX - sx) / fx, t2x = (c.maxX - sx) / fx;
      const t1z = (c.minZ - sz) / fz, t2z = (c.maxZ - sz) / fz;
      const near = Math.max(Math.min(t1x, t2x), Math.min(t1z, t2z));
      const far = Math.min(Math.max(t1x, t2x), Math.max(t1z, t2z));
      if (near > 1 && near < far && near < reach && ty + fy * near < 5) reach = near;
    }
    for (const n of world.npcs) {
      const q = n.down ? n.down.com : n.h.group.position;
      const ox = q.x - sx, oy = (n.down ? q.y : q.y + 1) - ty, oz = q.z - sz;
      const along = ox * fx + oy * fy + oz * fz;
      if (along < 1 || along > reach) continue;
      if (Math.hypot(ox - fx * along, oy - fy * along, oz - fz * along) < 0.9) reach = along;
    }
    reach = Math.max(4, reach);
    updateCamera.reach = THREE.MathUtils.lerp(updateCamera.reach ?? reach, reach, Math.min(1, dt * 8));
    const r = updateCamera.reach;
    camera.lookAt(sx + fx * r, ty + fy * r, sz + fz * r);
  }
  // Looking up swings the camera low: keep it out of the ground by sliding it in toward Ben.
  const floorY = world.groundAt(camera.position.x, camera.position.z) + 0.25;
  if (camera.position.y < floorY) {
    const top = ty + lift;
    const k = (top - floorY) / Math.max(0.001, top - camera.position.y);
    camera.position.set(tx + (camera.position.x - tx) * k, floorY, tz + (camera.position.z - tz) * k);
  }
  const dbg = import.meta.env.DEV && window.__ben?.look; // debug close-ups: { pos: [x,y,z], at: [x,y,z] }
  if (dbg) { camera.position.set(...dbg.pos); camera.lookAt(...dbg.at); }
}

function updatePrompt() {
  current = null;
  if (UI.isBusy() || player.anim || drowning) { UI.setPrompt(''); return; }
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

// People far from the camera are not drawn (each one is dozens of meshes); the fog hides the cut.
function updateTraffic(dt) {
  const hit = traffic.update(dt, {
    car: player.inCar ? car : null,
    foot: player.inCar || drowning ? null : player.pos,
    sedan: car,
  }, camera.position, trafficDark);
  // Ben's sedan ran into someone.
  if (hit) {
    if (player.inCar) {
      car.pos.add(hit.push);
      if (hit.impact > 3) {
        car.speed *= 0.45;
        car.dir = car.heading;
      }
    }
    if (hit.impact > 4 && car.bumpCd <= 0) {
      car.bumpCd = 1.2;
      sfx.bump();
      shake = Math.min(1, hit.impact * 0.05);
    }
  }
  // Traffic that runs into a pedestrian knocks them flying.
  for (const n of world.npcs) {
    if (n.down) continue;
    const p = n.h.group.position;
    const c = traffic.hitTest(_v.copy(p).setY(p.y + 0.5), 0.25);
    if (!c || c.speed < 3) continue;
    const f = new THREE.Vector3(Math.sin(c.heading), 0, Math.cos(c.heading));
    launch(n, new THREE.Vector3(f.x * c.speed * 0.9, 4 + c.speed * 0.4, f.z * c.speed * 0.9), new THREE.Vector3(f.z, 0, -f.x).multiplyScalar(4 + c.speed * 0.5));
    sfx.bump();
    sfx.yelp();
  }
}

function cullCrowd() {
  const c = camera.position;
  const far = 90 * 90;
  for (const n of world.npcs) {
    const p = n.down ? n.down.com : n.h.group.position;
    const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
    n.h.group.visible = d < far && !n.down?.collected; // collected: on the stretcher, under a sheet
    // Shadows only from people close enough for them to show.
    const castNear = d < 32 * 32;
    if (n.castNear !== castNear) {
      n.castNear = castNear;
      n.h.group.traverse((o) => { if (o.isMesh) o.castShadow = castNear; });
    }
  }
}

// Ben stays at the wheel while he drives: the glass is see-through now.
const seatAt = new THREE.Vector3();
function seatDriver() {
  if (!player.inCar) return;
  const g = world.car.group;
  g.updateMatrixWorld();
  // He reclines a little, as drivers do: it keeps his head under the roof and lifts his
  // outstretched feet clear of the floor. The lean pivots at his hips, which stay on the seat.
  const RECLINE = 0.23;
  const HIP = 0.92;
  seatAt.set(-0.4, -0.44 + HIP * (1 - Math.cos(RECLINE)), HIP * Math.sin(RECLINE)).applyMatrix4(g.matrixWorld);
  ben.group.visible = true;
  ben.group.position.copy(seatAt);
  ben.group.rotation.set(g.rotation.x - RECLINE, car.heading, g.rotation.z);
  // Legs stretched forward under the dashboard: the seat is low, and a bent knee would put
  // his shoes through the floor.
  ben.legL.rotation.x = ben.legR.rotation.x = -1.52;
  ben.kneeL.rotation.x = ben.kneeR.rotation.x = 0.22;
  ben.armL.rotation.x = ben.armR.rotation.x = -1.0;
  ben.elbowL.rotation.x = ben.elbowR.rotation.x = -0.7;
  ben.armL.rotation.z = -0.15;
  ben.armR.rotation.z = 0.15;
}

// ---------------- Loop ----------------
const clock = new THREE.Clock();
let hudT = 0;
const crosshair = document.getElementById('crosshair');
let bootFrames = 0;
function loop() {
  requestAnimationFrame(loop);
  // The first two frames are slow (shadow maps, reflections, the sky's lighting): the loading
  // screen stays up for them and goes once the third begins.
  if (bootFrames < 3) {
    bootFrames++;
    if (bootFrames === 3) window.BenLoading?.done();
    else window.BenLoading?.set(bootFrames === 1 ? 0.88 : 0.95, 'Drawing the first frame…');
  }
  const dt = Math.min(clock.getDelta(), 0.05);
  if (started && !S.over && !UI.isBusy() && !Pause.isPaused()) {
    G.tick(dt);
    if (drowning) updateDrown(dt);
    else if (player.inCar) updateCar(dt);
    else updateOnFoot(dt);
    updateNPCs(dt);
    updateTraffic(dt);
    services.update(dt, { foot: player.inCar || drowning ? null : player.pos, sedan: car }, camera.position, trafficDark);
    props.update(dt, player.inCar ? car.pos : player.pos, traffic.cars);
    eggs.update(dt);
    fences.update(dt, traffic.cars);
    updateWeapons(dt);
    chatter(dt);
  }
  world.car.group.position.copy(car.pos);
  world.car.group.rotation.y = car.heading;
  world.setTV(G.footballOn());
  world.updateWater(performance.now() / 1000);
  weather.update(dt, S.dayCount * 1440 + S.minutes, camera.position, { inside: isInside });
  updateLighting(dt);
  cullCrowd();
  world.cullTufts(camera.position);
  seatDriver();
  // Menus and the pause screen need the cursor back; afterwards it is captured again.
  const needCursor = !started || S.over || UI.isBusy() || Pause.isPaused();
  if (needCursor) releaseMouse();
  else if (loop.hadCursor) grabMouse();
  loop.hadCursor = needCursor;
  crosshair.style.display = !needCursor && !player.inCar && armed() ? 'block' : 'none';
  updateCamera(dt);
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.6;
    camera.position.y += (Math.random() - 0.5) * shake * 0.6;
    shake = Math.max(0, shake - dt * 2.2);
  }
  updateParticles(dt);
  updatePrompt();
  UI.updateBubbles(camera);
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.15;
    // Engines cut out when the game ends (the sedan does not idle at the bottom of the lake).
    Audio.setMower(player.carrying === 'mower' && !player.anim && !S.over, !!player.moving);
    Audio.setCar(player.inCar && !S.over && !drowning, car.speed);
    Audio.setAmbient({ night: nightAmt, inside: isInside, tv: G.footballOn() });
    Audio.setRain(weather.now.rain, isInside);
    UI.setWeather(weather.info);
    UI.updateHUD(S, G.hudInfo(player));
  }
  world.tickPC(clock.elapsedTime);
  if (settings.effects) composer.render();
  else renderer.render(scene, camera);
}

UI.initHUD();
renderHelp(document.getElementById('help'));
Pause.initPause({
  save: () => saveGame(true),
  saveInfo: () => { const d = readSave(); return d ? `Saved ${saveLabel(d)}` : null; },
  load: () => reloadToSave(),
  clearSave: () => { leaving = true; clearSave(); },
  apply(st) {
    Audio.setVolumes({ master: st.master, music: st.music, sfx: st.effectsVolume, muted: st.muted });
    sun.castShadow = st.shadows;
    world.lake.setReflections(st.effects);
    world.tufts.visible = st.effects;
    document.getElementById('help').classList.toggle('hidden', !st.showHelp);
  },
  onPause() {
    for (const k in keys) keys[k] = false;
    dragging = false;
    Audio.setPaused(true);
  },
  onResume() {
    grabMouse();
    clock.getDelta();
    Audio.setPaused(false);
  },
});
// ---------------- Saving and loading ----------------
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const saveLabel = (d) => `Day ${d.S.dayCount} · ${DAY_NAMES[d.S.day % 7]} ${G.fmtTime(d.S.minutes)} · $${d.S.money.toFixed(2)}`;

function snapshot() {
  // In the car he is saved standing beside it; carried things go back where they came from.
  const side = new THREE.Vector3(-Math.cos(car.heading), 0, Math.sin(car.heading)).multiplyScalar(2.2);
  const at = player.inCar ? car.pos.clone().add(side) : player.pos;
  return {
    ...G.saveState(),
    player: { x: at.x, z: at.z, heading: player.heading },
    car: { x: car.pos.x, z: car.pos.z, heading: car.heading },
    hole: world.saveHole(),
    grass: world.grass.map((g) => (g.cut ? 1 : 0)).join(''),
    laundry: world.laundry.visible,
    trashBag: world.trashBag.visible || player.carrying === 'trash',
    shovel: world.shovelSpot.toArray(),
  };
}

let leaving = false; // reloading to load or start over: don't autosave on the way out
function canSave() {
  return started && !leaving && !S.over && !drowning && !player.anim;
}

function saveGame(quiet = false) {
  if (!canSave()) return false;
  const ok = writeSave(snapshot());
  if (!quiet) UI.toast(ok ? 'Game saved.' : 'Could not save: this browser is not letting the game store anything.', ok ? '' : 'bad');
  return ok;
}

function applySave(d) {
  G.loadState(d);
  player.pos.set(d.player.x, world.groundAt(d.player.x, d.player.z), d.player.z);
  player.heading = d.player.heading;
  car.pos.set(d.car.x, 0, d.car.z);
  car.heading = car.dir = d.car.heading;
  car.speed = 0;
  world.loadHole(d.hole);
  [...d.grass].forEach((c, i) => {
    const g = world.grass[i];
    if (!g) return;
    g.cut = c === '1';
    g.mesh.scale.y = g.cut ? 0.12 : 1;
  });
  world.laundry.visible = d.laundry;
  world.trashBag.visible = d.trashBag;
  world.plantShovel(...d.shovel);
}

function beginPlay() {
  document.getElementById('title').classList.add('hidden');
  Audio.init();
  started = true;
  grabMouse();
  clock.getDelta();
}

const titleSave = readSave();
const continueBtn = document.getElementById('continueBtn');
if (titleSave) {
  continueBtn.classList.remove('hidden');
  continueBtn.textContent = 'Continue';
  const info = document.getElementById('continueInfo');
  info.textContent = saveLabel(titleSave);
  info.classList.remove('hidden');
  const start = document.getElementById('startBtn');
  start.textContent = 'Start a New Life';
  start.classList.add('secondary');
}
const continueGame = () => {
  const d = readSave();
  if (!d) return;
  applySave(d);
  beginPlay();
  UI.toast(`Welcome back. ${DAY_NAMES[S.day % 7]}, ${G.fmtTime(S.minutes)}. Ben is exactly where you left him. He did not move. He never moves.`);
};
continueBtn.onclick = continueGame;
document.getElementById('startBtn').onclick = () => {
  beginPlay();
  G.assignChore();
  UI.toast('Sunday, 9 AM. Ben wakes up in his childhood bedroom. Football starts at 1.');
};
document.getElementById('restartBtn').onclick = () => location.reload();
const reloadToSave = () => { leaving = true; loadOnNextStart(); location.reload(); };
document.getElementById('loadSaveBtn').onclick = reloadToSave;
// The end screen offers to go back to the last save.
new MutationObserver(() => {
  if (S.over) document.getElementById('loadSaveBtn').classList.toggle('hidden', !readSave());
}).observe(document.getElementById('end'), { attributes: true, attributeFilter: ['class'] });
if (takeLoadFlag() && titleSave) continueGame();

// Autosave every minute of play, and whenever the tab is hidden or closed.
setInterval(() => { if (!UI.isBusy() && !Pause.isPaused()) saveGame(true); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(true); });
window.addEventListener('pagehide', () => saveGame(true));
// Compile every shader now, behind the loading screen, rather than in a stutter on the first frames.
await loadStage(0.77, 'Warming up the graphics…');
try {
  await renderer.compileAsync(scene, camera);
} catch {
  // Older browsers: the shaders just compile on the first frame instead.
}
await loadStage(0.82, 'Waking Ben up…');
loop();
