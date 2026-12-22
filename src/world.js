// Builds the town: Ben's parents' house, the street, Taco Bell, Mega Mart, the office, NPCs.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mat, box, cyl, makeGamingPC, makeHumanoid, makeCar, makeMower, makeShovel, makeTrashBag, makeTree,
} from './models.js';
import { pbr, worldUV } from './textures.js';
import { bakeStatic, mergeMeshes } from './batch.js';
import { makeLake } from './water.js';
import { addSway } from './wind.js';

// Shared GLSL: smooth value noise over world position, for breaking up large tiled surfaces.
const NOISE_GLSL = /* glsl */ `
  float wn_hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float wn_noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wn_hash(i), wn_hash(i + vec2(1, 0)), u.x), mix(wn_hash(i + vec2(0, 1)), wn_hash(i + vec2(1, 1)), u.x), u.y);
  }
`;

/** Hand a world-space position to the fragment shader of a built-in material. */
function withWorldPos(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${NOISE_GLSL}`);
}

/**
 * Lawns: large, soft patches of lusher and drier grass across the whole map, so the repeating
 * texture does not show from a distance.
 */
function patchyGrass(m) {
  m.onBeforeCompile = (shader) => {
    withWorldPos(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        float big = wn_noise(vWPos.xz * 0.018) * 0.65 + wn_noise(vWPos.xz * 0.07) * 0.35;
        float tiny = wn_noise(vWPos.xz * 0.9);
        vec3 lush = vec3(0.78, 1.02, 0.7);
        vec3 dry = vec3(1.16, 1.05, 0.72);
        diffuseColor.rgb *= mix(lush, dry, smoothstep(0.35, 0.8, big)) * (0.9 + 0.2 * tiny);
      }`);
  };
  m.customProgramCacheKey = () => 'patchyGrass';
  return m;
}

/**
 * Pavement that darkens and turns glossy in the rain, with puddles collecting in the low spots.
 * `wet` is shared by every such material and driven by the weather.
 */
const wetness = { value: 0 };
function wettable(m, puddles = 1) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = wetness;
    withWorldPos(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet;\nfloat wetPuddle;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        wetPuddle = smoothstep(0.62, 0.72, wn_noise(vWPos.xz * 0.21) * 0.7 + wn_noise(vWPos.xz * 0.9) * 0.3) * ${puddles.toFixed(2)} * smoothstep(0.3, 1.0, uWet);
        diffuseColor.rgb *= 1.0 - uWet * 0.45 - wetPuddle * 0.25;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, uWet);
        roughnessFactor = mix(roughnessFactor, 0.04, wetPuddle);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), wetPuddle));`);
  };
  m.customProgramCacheKey = () => `wet${puddles}`;
  return m;
}

export const HOUSE = { minX: -10, maxX: 10, minZ: -20, maxZ: -6 };
// The town is a grid: three east-west streets (z = GZ) crossed by four north-south avenues
// (x = GX). Ben's street is the middle one (z = 10).
export const ROADS = { GX: [-170, -78, 68, 160], GZ: [-70, 10, 90], WIDTH: 8 };

function canvasTexture(draw, w = 1024, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function sign(text, bg, fg, w, h, icon) {
  const tex = canvasTexture((x, cw, ch) => {
    x.fillStyle = bg;
    x.fillRect(0, 0, cw, ch);
    let size = Math.floor(ch * 0.55);
    x.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    const maxW = cw * (icon ? 0.72 : 0.9);
    while (x.measureText(text).width > maxW && size > 10) {
      size -= 4;
      x.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    }
    x.fillStyle = fg;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, icon ? cw * 0.58 : cw / 2, ch / 2 + 4);
    if (icon) icon(x, cw, ch);
  }, 1024, Math.round((1024 * h) / w));
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}

function bellIcon(x, cw, ch) {
  const cx = ch * 0.62;
  const cy = ch * 0.5;
  const r = ch * 0.32;
  x.fillStyle = '#ffffff';
  x.beginPath();
  x.moveTo(cx - r, cy + r * 0.8);
  x.quadraticCurveTo(cx - r * 0.85, cy - r * 1.1, cx, cy - r * 1.1);
  x.quadraticCurveTo(cx + r * 0.85, cy - r * 1.1, cx + r, cy + r * 0.8);
  x.closePath();
  x.fill();
  x.beginPath();
  x.arc(cx, cy + r * 0.95, r * 0.18, 0, Math.PI * 2);
  x.fill();
}

const FIELD_TEX = canvasTexture((x, w, h) => {
  x.fillStyle = '#2e8b3a';
  x.fillRect(0, 0, w, h);
  x.strokeStyle = '#ffffff';
  x.lineWidth = 4;
  for (let i = 1; i < 10; i++) {
    x.beginPath();
    x.moveTo((w * i) / 10, 0);
    x.lineTo((w * i) / 10, h);
    x.stroke();
  }
  x.fillStyle = '#1d3d8f';
  x.fillRect(0, 0, w * 0.08, h);
  x.fillStyle = '#a8231e';
  x.fillRect(w * 0.92, 0, w * 0.08, h);
  x.fillStyle = 'rgba(0,0,0,0.6)';
  x.fillRect(w * 0.3, h * 0.78, w * 0.4, h * 0.2);
  x.fillStyle = '#fff';
  x.font = 'bold 40px Arial';
  x.textAlign = 'center';
  x.fillText('HOME 21 - 17 AWAY  Q4', w / 2, h * 0.93);
  for (let i = 0; i < 14; i++) {
    x.fillStyle = i < 7 ? '#1d3d8f' : '#ffffff';
    x.beginPath();
    x.arc(w * (0.3 + Math.random() * 0.4), h * (0.15 + Math.random() * 0.55), 9, 0, Math.PI * 2);
    x.fill();
  }
}, 1024, 576);

const OFF_TEX = canvasTexture((x, w, h) => {
  x.fillStyle = '#0d1520';
  x.fillRect(0, 0, w, h);
  x.fillStyle = '#4a6a8a';
  x.font = 'bold 48px Arial';
  x.textAlign = 'center';
  x.fillText('SPORTS HIGHLIGHTS 24/7', w / 2, h / 2);
}, 1024, 576);

/**
 * A four-sided roof whose eaves form an axis-aligned rectangle (halfW x halfD) at wallTop.
 * The 45-degree turn is baked into the geometry first; scaling a rotated mesh would
 * skew the base into a diamond that doesn't line up with the walls.
 */
function pyramidRoof(halfW, height, halfD, color, wallTop) {
  let geo = new THREE.ConeGeometry(Math.SQRT2, 1, 4, 1);
  geo.rotateY(Math.PI / 4);
  geo.translate(0, 0.5, 0);
  geo.scale(halfW, height, halfD);
  // Shingle UVs: per roof face, u runs along the eave and v up the slope, in metres.
  geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const a = new THREE.Vector3();
  const n = new THREE.Vector3();
  const along = new THREE.Vector3();
  const up = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(geo.attributes.normal, i);
    if (Math.abs(n.y) > 0.99) continue; // the flat underside
    along.set(n.z, 0, -n.x).normalize();
    up.crossVectors(n, along);
    a.fromBufferAttribute(pos, i);
    geo.attributes.uv.setXY(i, a.dot(along) / 1.6, a.dot(up) / 1.6);
  }
  const m = new THREE.Mesh(geo, pbr('shingles', { color, repeat: 1 }));
  m.position.y = wallTop;
  m.castShadow = true;
  return m;
}

// ---- Windows: glass with curtains by day, a warm room behind them at night ----
function windowTextures(curtain, light, { blinds = false, tv = false } = {}) {
  const S = 128;
  const draw = (night) => canvasTexture((x, w, h) => {
    // The room: dim glass by day; at night a lamp-lit wall, brightest near the top middle.
    if (night) {
      const g = x.createRadialGradient(w * 0.5, h * 0.25, 4, w * 0.5, h * 0.45, w * 0.8);
      g.addColorStop(0, light);
      g.addColorStop(1, '#3a2410');
      x.fillStyle = g;
    } else {
      const g = x.createLinearGradient(0, 0, w * 0.4, h);
      g.addColorStop(0, '#5d7183');
      g.addColorStop(0.55, '#26313b');
      g.addColorStop(1, '#1b2229');
      x.fillStyle = g;
    }
    x.fillRect(0, 0, w, h);
    if (tv && night) {
      x.fillStyle = 'rgba(120,170,255,0.55)';
      x.fillRect(w * 0.38, h * 0.5, w * 0.24, h * 0.2);
    }
    if (blinds) {
      for (let y = 0; y < h * 0.45; y += 6) {
        x.fillStyle = night ? 'rgba(255,215,160,0.55)' : 'rgba(230,226,214,0.85)';
        x.fillRect(0, y, w, 4);
      }
    }
    // Curtains drawn back to either side, with soft folds.
    for (const side of [0, 1]) {
      const cw = w * 0.24;
      const x0 = side ? w - cw : 0;
      for (let i = 0; i < cw; i++) {
        const fold = 0.75 + 0.25 * Math.sin((i / cw) * Math.PI * 5);
        x.fillStyle = curtain;
        x.globalAlpha = night ? 0.75 * fold : fold;
        x.fillRect(x0 + i, 0, 1, h);
      }
      x.globalAlpha = 1;
    }
    if (!night) {
      // A sky reflection streak across the glass.
      const g = x.createLinearGradient(0, 0, w, h);
      g.addColorStop(0.2, 'rgba(255,255,255,0)');
      g.addColorStop(0.32, 'rgba(255,255,255,0.18)');
      g.addColorStop(0.42, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
    }
  }, S, S);
  return { day: draw(false), night: draw(true) };
}

const WINDOW_STYLES = [
  ['#e9dfc6', '#ffc477'], ['#8fa58a', '#ffbe6e'], ['#c99a9a', '#ffd08a'], ['#44506e', '#ffb35c'],
  ['#d8d0bf', '#ffe0a8', { blinds: true }], ['#b7a07e', '#ffc477', { tv: true }], ['#6e8fa6', '#ffcf94'],
];
let windowMatList = null;
/** Window materials, each with its own bedtime (hour the lights go off, past midnight as 24+). */
function windowMats() {
  if (windowMatList) return windowMatList;
  windowMatList = WINDOW_STYLES.map(([curtain, light, opts], i) => {
    const t = windowTextures(curtain, light, opts);
    const m = new THREE.MeshStandardMaterial({
      map: t.day, emissiveMap: t.night, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.06, metalness: 0.15,
    });
    m.userData.unique = true; // keep each style its own draw so its lights can go out on their own
    m.userData.off = [22.5, 23.5, 24.5, 25.5, 23, 26, 21.5][i];
    return m;
  });
  return windowMatList;
}

function shopWindowMat() {
  const t = canvasTexture((x, w, h) => {
    x.fillStyle = '#fff6e6';
    x.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) {
      x.fillStyle = '#c9b89a';
      x.fillRect(0, h * (0.28 + r * 0.2), w, 5);
      for (let i = 0; i < 30; i++) {
        x.fillStyle = ['#d65050', '#4f7fd6', '#e8c040', '#56a85a', '#e07a30'][(i + r) % 5];
        x.fillRect(i * (w / 30) + 2, h * (0.28 + r * 0.2) - 14, w / 30 - 4, 14);
      }
    }
  }, 256, 128);
  const day = canvasTexture((x, w, h) => {
    const g = x.createLinearGradient(0, 0, w * 0.3, h);
    g.addColorStop(0, '#7f97a8');
    g.addColorStop(1, '#2b3640');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }, 256, 128);
  const m = new THREE.MeshStandardMaterial({ map: day, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.05, metalness: 0.2 });
  m.userData.unique = true;
  m.userData.off = 30; // shops leave their lights on
  return m;
}

/**
 * Build the whole town. `progress(done, text)` is awaited between the big pieces (done runs 0..1)
 * so the loading screen can redraw its bar.
 */
export async function buildWorld(scene, progress = async () => {}) {
  // Long loops report in too, but only every tenth of a second or so: redrawing costs time.
  let lastBreath = performance.now();
  const breathe = async (k, text) => {
    if (performance.now() - lastBreath < 100) return;
    await progress(k, text);
    lastBreath = performance.now();
  };
  const W = {
    colliders: [],
    slabs: [],
    walls: [],
    wallDecor: [],
    roof: null,
    grass: [],
    npcs: [],
    spots: {},
  };
  const add = (...objs) => { for (const o of objs) scene.add(o); return objs[0]; };
  // Things that never move go here; at the end they are merged into a few big meshes.
  const statics = new THREE.Group();
  const addS = (...objs) => { for (const o of objs) statics.add(o); return objs[0]; };
  // Every light in town after dark (see lights.js), and the windows that glow.
  W.lightSpots = [];
  const lightSpot = (x, y, z, o = {}) => W.lightSpots.push({ pos: new THREE.Vector3(x, y, z), color: 0xffd6a0, intensity: 30, range: 18, pool: 4, ...o });
  W.windowMats = windowMats();
  W.wetness = wetness;
  // Spots kept clear of trees (driveways, parked cars).
  const reserved = [];
  const isReserved = (x, z, pad = 0) => reserved.some((r) => x > r[0] - pad && x < r[1] + pad && z > r[2] - pad && z < r[3] + pad);
  // Flat walkable slabs (road, sidewalks, floors). Characters stand on top of them.
  const slab = (mesh) => {
    const [width, height, depth] = mesh.userData.size;
    const p = mesh.position;
    W.slabs.push({ minX: p.x - width / 2, maxX: p.x + width / 2, minZ: p.z - depth / 2, maxZ: p.z + depth / 2, top: p.y + height / 2 });
    return add(mesh);
  };
  W.groundAt = (x, z) => {
    let y = W.holeDepthAt ? -W.holeDepthAt(x, z) : 0;
    for (const s of W.slabs) if (s.top > y && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) y = s.top;
    return y;
  };
  const collide = (minX, maxX, minZ, maxZ) => W.colliders.push({ minX, maxX, minZ, maxZ });
  // Mailboxes and bins that can be knocked over (see props.js). `yaw` 0 faces +Z.
  W.props = [];
  const prop = (kind, x, z, yaw = 0, seed = Math.abs(Math.round(x * 13 + z * 7))) => {
    const h = kind === 'bin' ? 0.32 : 0.1;
    collide(x - h, x + h, z - h, z + h);
    W.props.push({ kind, home: new THREE.Vector3(x, 0, z), yaw, seed, collider: W.colliders[W.colliders.length - 1] });
  };
  const solid = (mesh, w, d) => {
    collide(mesh.position.x - w / 2, mesh.position.x + w / 2, mesh.position.z - d / 2, mesh.position.z + d / 2);
    return add(mesh);
  };

  await progress(0.0, 'Laying the roads…');
  // ---- Ground, road, sidewalks ----
  // The back yard is cut out of the ground and built from 1 m cells instead, because Ben digs
  // there. Each cell can go down in half-metre steps to 8 m.
  const YARD = { x0: -9, x1: 9, z0: -41, z1: -23, step: 0.5, max: 16 };
  W.yard = YARD;
  const grassMat = patchyGrass(pbr('grass', { repeat: 600 }));
  const grassUV = (x, z) => [(x + 1500) / 3000, (1500 - z) / 3000];
  const groundPiece = (x0, x1, z0, z1) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, z1, x1, 0, z1, x1, 0, z0, x0, 0, z0], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([...grassUV(x0, z1), ...grassUV(x1, z1), ...grassUV(x1, z0), ...grassUV(x0, z0)], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const m = new THREE.Mesh(geo, grassMat);
    m.receiveShadow = true;
    return add(m);
  };
  // The land stops under the beach; past that is the lake bed, well below the waves.
  const LAKE_BED = 140;
  groundPiece(-1500, YARD.x0, -1500, LAKE_BED);
  groundPiece(YARD.x1, 1500, -1500, LAKE_BED);
  groundPiece(YARD.x0, YARD.x1, -1500, YARD.z0);
  groundPiece(YARD.x0, YARD.x1, YARD.z1, LAKE_BED);
  {
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(3000, 1400), new THREE.MeshStandardMaterial({ color: 0x3a3a2c, roughness: 1 }));
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(0, -3, LAKE_BED + 700);
    add(bed);
  }

  const NX = YARD.x1 - YARD.x0;
  const NZ = YARD.z1 - YARD.z0;
  const holeDepth = new Uint8Array(NX * NZ);
  const levelAt = (i, j) => (i < 0 || j < 0 || i >= NX || j >= NZ ? 0 : holeDepth[j * NX + i]);
  const yardGrass = new THREE.Mesh(new THREE.BufferGeometry(), grassMat);
  const yardDirt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true }));
  yardGrass.receiveShadow = yardDirt.receiveShadow = true;
  yardDirt.castShadow = true;
  add(yardGrass, yardDirt);
  const rebuildYard = () => {
    const gp = [];
    const gu = [];
    const dp = [];
    const dc = [];
    // Topsoil is dark, then clay, then it gets darker the deeper it goes.
    const soil = (y, vary) => {
      const k = Math.min(1, -y / 7);
      const top = y > -0.3 ? 0.8 : 1;
      return [(0.2 - 0.11 * k) * top * vary, (0.115 - 0.065 * k) * top * vary, (0.055 - 0.032 * k) * top * vary]; // linear colour
    };
    const dirtQuad = (a, b, c, d, vary) => {
      for (const v of [a, b, c, a, c, d]) { dp.push(...v); dc.push(...soil(v[1], vary)); }
    };
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const x = YARD.x0 + i;
        const z = YARD.z0 + j;
        const lv = levelAt(i, j);
        const y = -lv * YARD.step;
        const vary = 0.88 + (((i * 7 + j * 13 + lv * 5) % 9) / 9) * 0.24;
        const A = [x, y, z + 1];
        const B = [x + 1, y, z + 1];
        const C = [x + 1, y, z];
        const D = [x, y, z];
        if (lv === 0) {
          for (const v of [A, B, C, A, C, D]) { gp.push(...v); gu.push(...grassUV(v[0], v[2])); }
          continue;
        }
        dirtQuad(A, B, C, D, vary);
        // A wall wherever the neighbouring cell is shallower, facing into this one.
        const wall = (ni, nj, a, b) => {
          const ny = -levelAt(ni, nj) * YARD.step;
          if (ny <= y) return;
          dirtQuad(a, b, [b[0], ny, b[2]], [a[0], ny, a[2]], vary * 0.92);
        };
        wall(i - 1, j, A, D);
        wall(i + 1, j, C, B);
        wall(i, j - 1, D, C);
        wall(i, j + 1, B, A);
      }
    }
    yardGrass.geometry.dispose();
    yardDirt.geometry.dispose();
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    gg.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2));
    gg.computeVertexNormals();
    yardGrass.geometry = gg;
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
    dg.setAttribute('color', new THREE.Float32BufferAttribute(dc, 3));
    dg.computeVertexNormals();
    yardDirt.geometry = dg;
  };
  rebuildYard();
  const cellOf = (x, z) => {
    const i = Math.floor(x - YARD.x0);
    const j = Math.floor(z - YARD.z0);
    return i < 0 || j < 0 || i >= NX || j >= NZ ? null : [i, j];
  };
  W.inYard = (x, z) => !!cellOf(x, z);
  /** How far below the lawn the ground is here, in metres (0 outside the yard). */
  W.holeDepthAt = (x, z) => {
    const c = cellOf(x, z);
    return c ? holeDepth[c[1] * NX + c[0]] * YARD.step : 0;
  };
  /** Take one spadeful out of the cell at x, z. Returns its new depth in metres, or null if it can't go deeper. */
  W.digAt = (x, z) => {
    const c = cellOf(x, z);
    if (!c) return null;
    const k = c[1] * NX + c[0];
    if (holeDepth[k] >= YARD.max) return null;
    holeDepth[k]++;
    rebuildYard();
    return holeDepth[k] * YARD.step;
  };
  W.saveHole = () => Array.from(holeDepth);
  W.loadHole = (cells) => {
    holeDepth.set(cells.slice(0, holeDepth.length).map((v) => Math.min(YARD.max, v | 0)));
    rebuildYard();
  };
  /** Share of the whole yard's dirt that has been dug out, 0..1. */
  W.holeProgress = () => holeDepth.reduce((a, b) => a + b, 0) / (NX * NZ * YARD.max);

  const asphalt = wettable(pbr('asphalt'));
  const concrete = wettable(pbr('concrete'), 0.35);
  const { GX, GZ, WIDTH: ROAD } = ROADS;
  const dashes = [];
  for (const z of GZ) {
    slab(box(GX[3] - GX[0] + ROAD, 0.04, ROAD, asphalt, (GX[0] + GX[3]) / 2, 0.02, z));
    for (let x = GX[0] + 7; x < GX[3] - 5; x += 6) {
      if (GX.some((ax) => Math.abs(x - ax) < 6)) continue; // no lane markings through the intersections
      dashes.push([x, z, 0]);
    }
  }
  for (const x of GX) {
    for (let j = 0; j < GZ.length - 1; j++) {
      const len = GZ[j + 1] - GZ[j] - ROAD;
      slab(box(ROAD, 0.04, len, asphalt, x, 0.02, (GZ[j] + GZ[j + 1]) / 2));
      for (let z = GZ[j] + 8; z < GZ[j + 1] - 6; z += 6) dashes.push([x, z, Math.PI / 2]);
    }
  }
  const dashMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.05, 0.18), mat(0xf2c94c), dashes.length);
  const dashAt = new THREE.Object3D();
  dashes.forEach(([x, z, turn], i) => {
    dashAt.position.set(x, 0.03, z);
    dashAt.rotation.y = turn;
    dashAt.updateMatrix();
    dashMesh.setMatrixAt(i, dashAt.matrix);
  });
  dashMesh.receiveShadow = true;
  add(dashMesh);
  // Each block gets a sidewalk around its edge.
  W.blocks = [];
  for (let i = 0; i < GX.length - 1; i++) {
    for (let j = 0; j < GZ.length - 1; j++) {
      const x0 = GX[i] + ROAD / 2;
      const x1 = GX[i + 1] - ROAD / 2;
      const z0 = GZ[j] + ROAD / 2;
      const z1 = GZ[j + 1] - ROAD / 2;
      const sw = 1.8;
      slab(box(x1 - x0, 0.1, sw, concrete, (x0 + x1) / 2, 0.05, z0 + sw / 2));
      slab(box(x1 - x0, 0.1, sw, concrete, (x0 + x1) / 2, 0.05, z1 - sw / 2));
      slab(box(sw, 0.1, z1 - z0 - sw * 2, concrete, x0 + sw / 2, 0.05, (z0 + z1) / 2));
      slab(box(sw, 0.1, z1 - z0 - sw * 2, concrete, x1 - sw / 2, 0.05, (z0 + z1) / 2));
      W.blocks.push({ x0, x1, z0, z1 });
    }
  }
  slab(box(6, 0.05, 10.4, concrete, 15, 0.025, -0.8)); // driveway
  slab(box(2, 0.05, 10.4, concrete, 0, 0.025, -0.8)); // front walk

  await progress(0.055, "Building Mom and Dad's house…");
  // ---- Parents' house ----
  const woodDark = pbr('wood', { color: 0x5c4630 });
  slab(box(20, 0.1, 14, pbr('woodfloor'), 0, 0.05, -13));
  const siding = pbr('siding', { color: 0xf0e4c0 });
  const plaster = pbr('plaster', { color: 0xefe6d2 });
  // `outside` is the box face (0 +X, 1 -X, 4 +Z, 5 -Z) that is the house exterior, if any.
  const wall = (x1, z1, x2, z2, outside) => {
    const t = 0.3;
    const horiz = z1 === z2;
    const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const geo = new THREE.BoxGeometry(horiz ? len + t : t, 3, horiz ? t : len + t);
    geo.translate(0, 1.5, 0);
    worldUV(geo, 1.2);
    const mats = Array(6).fill(plaster);
    if (outside !== undefined) mats[outside] = siding;
    const m = new THREE.Mesh(geo, mats);
    m.castShadow = m.receiveShadow = true;
    m.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
    add(m);
    W.walls.push(m);
    const hw = (horiz ? len + t : t) / 2;
    const hd = (horiz ? t : len + t) / 2;
    collide(m.position.x - hw, m.position.x + hw, m.position.z - hd, m.position.z + hd);
  };
  wall(-10, -20, 10, -20, 5);
  wall(-10, -20, -10, -6, 1);
  wall(10, -20, 10, -6, 0);
  wall(-10, -6, -1.2, -6, 4);
  wall(1.2, -6, 10, -6, 4);
  // Ben's bedroom (back-left), bathroom (front-left) and a small hallway between them and the living room.
  wall(-3, -20, -3, -12); // bedroom / living room
  wall(-10, -12, -5.5, -12); // bedroom / bathroom, with the bedroom door at x -5.5..-4
  wall(-4, -12, -3, -12);
  wall(-6, -12, -6, -10.2); // bathroom / hallway, with the bathroom door at z -10.2..-8.6
  wall(-6, -8.6, -6, -6);

  const glass = mat(0x9cc6e0, { roughness: 0.1, metalness: 0.3 });
  const benWin = [W.windowMats[0], W.windowMats[5]];
  for (const x of [-6.5, 5.5]) {
    W.wallDecor.push(add(box(2.2, 1.3, 0.1, benWin[x < 0 ? 0 : 1], x, 1.6, -5.82)));
    W.wallDecor.push(add(box(2.5, 0.12, 0.2, mat(0xffffff), x, 0.92, -5.78)));
  }
  W.wallDecor.push(add(box(2.4, 0.15, 0.4, mat(0xffffff), 0, 2.95, -5.8)));

  const roof = new THREE.Group();
  roof.add(pyramidRoof(11, 3.2, 8, 0x7a3b2e, 3), box(1, 2, 1, pbr('block', { color: 0x9a5646 }), 6, 4.6, -2));
  roof.position.z = -13;
  add(roof);
  W.roof = roof;
  add(box(1.6, 0.03, 1, pbr('fabric', { color: 0x8a6a44 }), 0, 0.11, -5.2)); // doormat
  // Ben's porch light, and a foundation and eave trim like the rest of the street.
  const porchLamp = mat(0xfff3c4, { emissive: 0xffc870, emissiveIntensity: 0 });
  W.wallDecor.push(add(box(0.22, 0.3, 0.18, porchLamp, -1.7, 2.3, -5.72)));
  W.glowMats = [porchLamp];
  lightSpot(-1.7, 2.2, -5.2, { intensity: 14, range: 9, pool: 2.6 });
  const footing = pbr('block', { color: 0x9a9690 });
  addS(box(20.6, 0.32, 0.16, footing, 0, 0.16, -20.23), box(0.16, 0.32, 14.6, footing, -10.23, 0.16, -13), box(0.16, 0.32, 14.6, footing, 10.23, 0.16, -13));
  addS(box(8.95, 0.32, 0.16, footing, -5.68, 0.16, -5.77), box(8.95, 0.32, 0.16, footing, 5.68, 0.16, -5.77));

  // Ben's room
  const bed = box(1.8, 0.45, 2.4, pbr('wood', { color: 0x6e563e }), -8.6, 0.25, -18.6);
  solid(bed, 1.8, 2.4);
  add(box(1.75, 0.16, 1.8, pbr('fabric', { color: 0x30529a }), -8.6, 0.55, -18.3));
  add(box(1.2, 0.16, 0.5, pbr('fabric', { color: 0xf6f6f6 }), -8.6, 0.58, -19.5));
  W.spots.bed = new THREE.Vector3(-8.6, 0, -17);

  const desk = box(2.4, 0.08, 0.9, mat(0x222222), -5.3, 0.78, -19.3);
  solid(desk, 2.4, 0.9);
  for (const [x, z] of [[-6.4, -19.65], [-4.2, -19.65], [-6.4, -18.95], [-4.2, -18.95]]) add(box(0.06, 0.78, 0.06, mat(0x111111), x, 0.39, z));
  const screen = mat(0x6fd3ff, { emissive: 0x3aa8e0, emissiveIntensity: 1.2 });
  add(box(1.0, 0.58, 0.05, screen, -5.5, 1.2, -19.55));
  const m2 = add(box(0.8, 0.5, 0.05, screen, -4.5, 1.17, -19.45));
  m2.rotation.y = -0.35;
  add(box(0.08, 0.3, 0.08, mat(0x111111), -5.5, 0.95, -19.6));
  // The gaming PC sits on the left end of the desk, glass side toward the monitors.
  const pc = makeGamingPC();
  pc.group.position.set(-6.22, 0.82, -19.32);
  add(pc.group);
  const pcHue = new THREE.Color();
  W.tickPC = (t) => pc.rgb.forEach((m, i) => m.emissive.copy(pcHue.setHSL((t * 0.08 + i * 0.07) % 1, 1, 0.5)));
  add(box(0.7, 0.03, 0.22, mat(0x333333, { emissive: 0x00ffaa, emissiveIntensity: 0.4 }), -5.4, 0.835, -19.0));
  const chairMat = pbr('fabric', { color: 0xc42a33 });
  const chair = new THREE.Group();
  chair.add(box(0.6, 0.12, 0.6, chairMat, 0, 0.5, 0), box(0.6, 0.9, 0.12, chairMat, 0, 1.0, 0.28), cyl(0.05, 0.05, 0.45, mat(0x111111), 0, 0.22, 0));
  chair.position.set(-5.4, 0, -18.2);
  add(chair);
  W.pcChair = chair;
  W.pcScreen = screen;
  W.spots.pc = new THREE.Vector3(-5.4, 0, -18);
  add(box(3, 0.02, 2.2, pbr('fabric', { color: 0x67489e, bump: 2 }), -6.3, 0.11, -15.2)); // rug
  // Laundry: a heap on the floor that Ben can carry to the shelf.
  const clothColors = [0x3d5a80, 0x8b2e2e, 0x34393d, 0xdedede, 0x2e6b3a];
  const clothes = (neat) => {
    const g = new THREE.Group();
    clothColors.forEach((c, i) => {
      const item = neat
        ? box(0.42, 0.07, 0.24, mat(c), 0, 0.035 + i * 0.075, 0)
        : box(0.5, 0.12, 0.4, mat(c), -0.5 + i * 0.25, 0.06 + i * 0.07, (i % 2) * -0.3);
      if (!neat) item.rotation.set((i % 3) * 0.15, i * 0.9, (i % 2) * 0.2);
      g.add(item);
    });
    return g;
  };
  W.laundry = clothes(false);
  W.laundry.position.set(-8.3, 0.1, -13.1);
  add(W.laundry);
  W.spots.laundry = new THREE.Vector3(-8.3, 0, -13.5);
  W.carriedLaundry = clothes(false); // the armful Ben carries
  W.carriedLaundry.scale.setScalar(0.6);
  W.carriedLaundry.visible = false;
  W.shelfClothes = clothes(true); // folded on the shelf afterwards
  W.shelfClothes.position.set(-9.54, 0.97, -15.2);
  W.shelfClothes.rotation.y = Math.PI / 2;
  W.shelfClothes.visible = false;
  add(W.shelfClothes);
  W.spots.shelf = new THREE.Vector3(-9, 0, -15.2);
  add(box(0.3, 1.8, 0.6, woodDark, -9.7, 0.9, -15.2)); // shelf, back flat against the wall and facing into the room
  for (let i = 0; i < 3; i++) add(box(0.28, 0.03, 0.5, woodDark, -9.54, 0.4 + i * 0.55, -15.2));

  await progress(0.13, 'Plumbing the bathroom…');
  // ---- Bathroom (x -10..-6, z -12..-6) ----
  slab(box(3.7, 0.02, 5.7, pbr('tile'), -8, 0.11, -9));
  const porcelain = new THREE.MeshPhysicalMaterial({ color: 0xf7f7f4, roughness: 0.15, clearcoat: 1 });
  const chromeB = mat(0xd8d8d8, { metalness: 1, roughness: 0.2 });

  // Toilet against the west wall, facing into the room (+X)
  const toilet = new THREE.Group();
  toilet.add(box(0.24, 0.42, 0.5, porcelain, -0.28, 0.72, 0)); // tank
  toilet.add(box(0.26, 0.04, 0.54, porcelain, -0.28, 0.95, 0)); // tank lid
  toilet.add(box(0.05, 0.03, 0.08, chromeB, -0.14, 0.86, 0.17)); // flush handle
  const bowl = cyl(0.21, 0.13, 0.42, porcelain, 0.06, 0.21, 0, 36);
  bowl.scale.set(1.3, 1, 1);
  toilet.add(bowl);
  const seat = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 14, 36), porcelain);
  seat.rotation.x = Math.PI / 2;
  seat.scale.set(1.3, 1, 0.5);
  seat.position.set(0.06, 0.44, 0);
  toilet.add(seat);
  const lid = cyl(0.21, 0.21, 0.03, porcelain, -0.17, 0.66, 0, 36); // lid flipped up against the tank
  lid.rotation.z = Math.PI / 2 - 0.12;
  lid.scale.set(1.2, 1, 1);
  toilet.add(lid);
  toilet.position.set(-9.45, 0.12, -10.9);
  add(toilet);
  collide(-9.85, -9.0, -11.2, -10.6);
  add(cyl(0.06, 0.06, 0.13, mat(0xffffff), -9.78, 0.85, -10.15, 20).rotateX(Math.PI / 2)); // toilet paper
  W.spots.toilet = new THREE.Vector3(-8.7, 0, -10.9);
  W.toiletSeat = new THREE.Vector3(-9.36, 0, -10.9);

  // Sink and mirror on the bedroom-side wall
  solid(box(1.0, 0.82, 0.5, mat(0xe9e4d8), -7.4, 0.53, -11.55), 1.0, 0.5);
  add(box(1.04, 0.05, 0.54, porcelain, -7.4, 0.96, -11.55));
  const basin = cyl(0.2, 0.14, 0.06, mat(0xcfd8dc, { roughness: 0.1 }), -7.4, 0.975, -11.52, 32);
  basin.scale.set(1.3, 1, 0.8);
  add(basin);
  add(cyl(0.018, 0.018, 0.16, chromeB, -7.4, 1.06, -11.74, 12), box(0.03, 0.03, 0.14, chromeB, -7.4, 1.13, -11.68));
  W.wallDecor.push(add(box(0.9, 0.8, 0.04, mat(0xcfe3ec, { metalness: 1, roughness: 0.05 }), -7.4, 1.75, -11.82)));
  add(box(0.7, 0.02, 0.45, pbr('fabric', { color: 0x4690bd, bump: 2 }), -7.4, 0.135, -10.9)); // bath mat

  // Shower stall in the front-left corner, with frosted glass
  add(box(1.5, 0.08, 1.5, porcelain, -9.1, 0.16, -6.9));
  const frosted = new THREE.MeshPhysicalMaterial({ color: 0xd4ecf2, roughness: 0.55, transparent: true, opacity: 0.6, side: THREE.DoubleSide });
  for (const panel of [box(0.04, 1.6, 1.5, frosted, -8.35, 1.0, -6.9), box(1.5, 1.6, 0.04, frosted, -9.1, 1.0, -7.65)]) {
    panel.castShadow = false;
    add(panel);
  }
  add(cyl(0.02, 0.02, 2.05, chromeB, -9.74, 1.12, -6.4, 12));
  const showerHead = cyl(0.09, 0.03, 0.06, chromeB, -9.6, 2.1, -6.5, 20);
  showerHead.rotation.set(0.5, 0, -0.6);
  add(showerHead);
  collide(-9.85, -8.33, -7.67, -6.15);
  W.spots.shower = new THREE.Vector3(-7.9, 0, -7.9);
  W.showerStand = new THREE.Vector3(-9.1, 0.2, -6.9);
  W.showerHead = new THREE.Vector3(-9.6, 2.05, -6.5);
  add(box(0.04, 0.5, 0.6, pbr('fabric', { color: 0x52a0ca, bump: 2 }), -6.2, 1.3, -7.3)); // towel on the wall by the door

  // Living room
  const stand = box(2.6, 0.5, 0.5, pbr('wood', { color: 0x4a3724 }), 1, 0.25, -19.55);
  solid(stand, 2.6, 0.5);
  W.tvMat = new THREE.MeshBasicMaterial({ map: OFF_TEX });
  add(box(2.4, 1.38, 0.08, mat(0x111111), 1, 1.25, -19.6));
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 1.26), W.tvMat);
  tvScreen.position.set(1, 1.25, -19.55);
  add(tvScreen);
  W.setTV = (on) => {
    const want = on ? FIELD_TEX : OFF_TEX;
    if (W.tvMat.map !== want) { W.tvMat.map = want; W.tvMat.needsUpdate = true; }
  };
  const couchMat = pbr('fabric', { color: 0x7d6a50, bump: 1.6 });
  const couch = box(3.2, 0.45, 1, couchMat, 1, 0.3, -12.5);
  solid(couch, 3.2, 1);
  add(box(3.2, 0.7, 0.3, couchMat, 1, 0.75, -12.1), box(0.3, 0.6, 1, couchMat, -0.6, 0.55, -12.5), box(0.3, 0.6, 1, couchMat, 2.6, 0.55, -12.5));
  const table = box(1.6, 0.4, 0.8, woodDark, 1, 0.2, -15);
  solid(table, 1.6, 0.8);
  add(cyl(0.05, 0.05, 0.22, mat(0x5a3d1e), 0.6, 0.5, -15)); // empty beer bottle
  W.spots.couch = new THREE.Vector3(1, 0, -13.6);

  const reclinerMat = pbr('fabric', { color: 0x5c4431 });
  const recliner = box(1.1, 0.5, 1.1, reclinerMat, -1.6, 0.3, -15.5);
  solid(recliner, 1.1, 1.1);
  add(box(1.1, 1.0, 0.3, reclinerMat, -1.6, 0.8, -15.05));
  const dad = makeHumanoid({ skin: 0xe9bf9d, hair: 0xb5b5b5, shirt: 0x7a2f2f, pants: 0x6b6b5a, hairStyle: 'receding', mustache: true, belly: true, glasses: true, width: 1.1 });
  dad.legL.rotation.x = dad.legR.rotation.x = -Math.PI / 2;
  dad.kneeL.rotation.x = dad.kneeR.rotation.x = 1.45;
  dad.armL.rotation.x = dad.armR.rotation.x = -0.35;
  dad.elbowL.rotation.x = dad.elbowR.rotation.x = -1.0;
  dad.group.position.set(-1.6, -0.35, -15.4);
  dad.group.rotation.y = Math.PI;
  add(dad.group);
  W.dad = dad;
  W.spots.dad = new THREE.Vector3(-1.6, 0, -14.3);

  // Kitchen
  solid(box(4, 0.95, 0.7, mat(0xdddddd), 6.3, 0.475, -19.6), 4, 0.7);
  add(box(4.05, 0.06, 0.75, mat(0x5e5e5e), 6.3, 0.97, -19.6));
  solid(box(1.1, 2.1, 0.9, mat(0xf4f4f4, { roughness: 0.4 }), 9.3, 1.05, -19.4), 1.1, 0.9);
  add(box(0.05, 0.6, 0.05, mat(0x999999), 8.85, 1.3, -18.93));
  W.spots.fridge = new THREE.Vector3(9.2, 0, -18.2);
  solid(box(1.6, 0.08, 1.2, pbr('wood', { color: 0x9c7850 }), 6.3, 0.75, -16), 1.6, 1.2);
  for (const [x, z] of [[5.6, -16.5], [7, -16.5], [5.6, -15.5], [7, -15.5]]) add(box(0.06, 0.75, 0.06, mat(0x6a4a2b), x, 0.37, z));

  const mom = makeHumanoid({ skin: 0xefc7a8, hair: 0xa9a9a9, shirt: 0x8a5aa8, pants: 0x4a4a5a, hairStyle: 'bun', dress: 0x6c4a86, eyes: 0x5a6e4a });
  mom.group.position.set(7.8, 0.1, -14.2);
  mom.group.rotation.y = -Math.PI / 2;
  add(mom.group);
  W.mom = mom;
  W.spots.mom = mom.group.position;

  W.trashBag = makeTrashBag();
  W.trashBag.position.set(9.3, 0.05, -15.2);
  W.trashBag.visible = false;
  add(W.trashBag);
  W.spots.trashBag = W.trashBag.position.clone();

  // Yard
  prop('bin', 10.8, 3.4, 0, 0);
  W.spots.bin = new THREE.Vector3(10.8, 0, 3.4);

  // The shovel waits stuck in the lawn behind the house. `shovelSpot` moves to wherever Ben leaves it.
  W.shovel = makeShovel();
  W.shovelSpot = new THREE.Vector3(3, 0, -21.8);
  W.plantShovel = (x, y, z) => {
    W.shovelSpot.set(x, y, z);
    W.shovel.position.set(x, y + 0.62, z);
    W.shovel.rotation.set(0.14, 0.6, 0.07);
    scene.add(W.shovel);
  };
  W.plantShovel(3, 0, -21.8);
  W.mowerHome = new THREE.Vector3(11, 0, -5);
  W.mower = makeMower();
  W.mower.position.copy(W.mowerHome);
  W.mower.rotation.y = Math.PI;
  add(W.mower);

  prop('mailbox', 12.4, 3.8, 0, 0);
  W.spots.mailbox = new THREE.Vector3(12.4, 0, 4.4);

  const tallGrass = pbr('grass', { color: 0xb0c890 });
  const bladeMats = [mat(0x2f5a22), mat(0x44702a), mat(0x587a2c)];
  const bladeGeo = new THREE.ConeGeometry(0.045, 1, 6);
  bladeGeo.translate(0, 0.5, 0);
  const tileGeo = new THREE.BoxGeometry(0.99, 0.22, 0.99);
  tileGeo.translate(0, 0.11, 0);
  worldUV(tileGeo, 5);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // 1 m tiles: two 8 x 8 lawns either side of the front walk (128 tiles).
  const lawnX = [];
  for (let i = 0; i < 8; i++) lawnX.push(-9.5 + i, 2.5 + i);
  for (const x of lawnX) {
    for (let z = -4.5; z <= 2.5; z += 1) {
      const tile = new THREE.Group();
      const base = new THREE.Mesh(tileGeo, tallGrass);
      base.receiveShadow = true;
      tile.add(base);
      // All blades of a tile are merged into one mesh to keep draw calls low.
      const blades = [];
      const o = new THREE.Object3D();
      for (let i = 0; i < 10; i++) {
        o.position.set((rnd() - 0.5) * 0.9, 0.15, (rnd() - 0.5) * 0.9);
        o.scale.set(1, 0.22 + rnd() * 0.25, 1);
        o.rotation.set((rnd() - 0.5) * 0.4, rnd() * 3, (rnd() - 0.5) * 0.4);
        o.updateMatrix();
        blades.push(bladeGeo.clone().applyMatrix4(o.matrix));
      }
      tile.add(new THREE.Mesh(mergeGeometries(blades), bladeMats[Math.floor(rnd() * 3)]));
      tile.position.set(x, 0, z);
      add(tile);
      W.grass.push({ mesh: tile, cut: false });
    }
  }
  W.cutGrassAt = (x, z, r) => {
    let n = 0;
    for (const g of W.grass) {
      if (g.cut) continue;
      if (Math.abs(g.mesh.position.x - x) < r && Math.abs(g.mesh.position.z - z) < r) {
        g.cut = true;
        g.mesh.scale.y = 0.12;
        n++;
      }
    }
    return n;
  };
  W.grassLeft = () => W.grass.filter((g) => !g.cut).length / W.grass.length;
  W.regrowGrass = () => { for (const g of W.grass) { g.cut = false; g.mesh.scale.y = 1; } };

  W.car = makeCar(0x1f55b8);
  add(W.car.group);

  W.setCutaway = (inside) => {
    for (const w of W.walls) w.scale.y = inside ? 0.33 : 1;
    for (const d of W.wallDecor) d.visible = !inside;
    W.roof.visible = !inside;
  };

  await progress(0.165, "Building the neighbours' houses…");
  // ---- Shared house parts ----
  const trim = mat(0xf6f4ee, { roughness: 0.55 });
  const footingMat = pbr('block', { color: 0x8f8b84 });
  const mulch = pbr('bark', { color: 0x4a3222, repeat: [4, 1] });
  const shrubMats = [0x2f5a2a, 0x3b6b30, 0x27502c].map((c) => addSway(mat(c, { roughness: 0.9 }), { amp: 0.01, base: 0.2, flutter: 1 }));
  const petals = [0xff6f91, 0xffd166, 0xffffff, 0xc77dff, 0xff9770, 0xe84a5f].map((c) => mat(c, { roughness: 0.9 }));
  const leafMat = mat(0x4f9a4a, { roughness: 1 });
  const porchLampMat = mat(0xfff3c4, { emissive: 0xffc870, emissiveIntensity: 0 });
  W.glowMats.push(porchLampMat);
  const shutterMats = [0x2f4a3a, 0x3a3f5a, 0x6a2e2e, 0x2a2a2a, 0x4a6a8a].map((c) => pbr('wood', { color: c }));
  let winN = 0;
  /**
   * A framed window on a wall. `facing`: 'z+' / 'z-' for front and back walls, 'x+' / 'x-' for
   * the sides; (wx, wz) is the wall's outer face.
   */
  const windowUnit = (wx, wz, facing, { w = 1.9, h = 1.3, y = 1.9, flowers = false, shutters = null, glassMat = null } = {}) => {
    const alongX = facing[0] === 'z';
    const out = facing[1] === '+' ? 1 : -1;
    const place = (bw, bh, depth, material, py, off, slide = 0) => {
      const m = alongX ? box(bw, bh, depth, material, wx + slide, py, wz + out * off) : box(depth, bh, bw, material, wx + out * off, py, wz + slide);
      return addS(m);
    };
    const nW = W.windowMats.length;
    const pane = glassMat ?? W.windowMats[(((winN++ * 5 + Math.floor(wx * 0.37)) % nW) + nW) % nW];
    place(w + 0.24, h + 0.24, 0.08, trim, y, 0.02);
    place(w, h, 0.08, pane, y, 0.05);
    place(0.06, h, 0.08, trim, y, 0.08);
    place(w, 0.06, 0.08, trim, y, 0.08);
    place(w + 0.4, 0.08, 0.22, trim, y - h / 2 - 0.15, 0.1); // sill
    if (shutters) for (const sd of [-1, 1]) place(0.5, h + 0.2, 0.06, shutters, y, 0.06, sd * (w / 2 + 0.38));
    if (flowers) {
      place(w + 0.1, 0.22, 0.3, pbr('wood', { color: 0x7a5a3c }), y - h / 2 - 0.3, 0.2);
      for (let i = 0; i < 7; i++) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), petals[(i + winN) % petals.length]);
        const a = -w / 2 + 0.15 + (i * (w - 0.3)) / 6;
        const fy = y - h / 2 - 0.13 + (i % 2) * 0.04;
        f.position.set(alongX ? wx + a : wx + out * 0.22, fy, alongX ? wz + out * 0.22 : wz + a);
        addS(f);
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), leafMat);
        leaf.position.set(f.position.x + (alongX ? 0.08 : 0), fy - 0.06, f.position.z + (alongX ? 0 : 0.08));
        addS(leaf);
      }
    }
  };
  /** A bed of shrubs along a front wall, from x0 to x1 at depth z (facing ±1). */
  const shrubBed = (x0, x1, z, face, seed) => {
    const len = x1 - x0;
    addS(box(len, 0.06, 1.1, mulch, (x0 + x1) / 2, 0.04, z + face * 0.6));
    for (let sx = x0 + 0.55; sx < x1 - 0.3; sx += 1.0 + ((seed * 7 + sx * 3) % 3) * 0.15) {
      const r = 0.42 + (((sx * 13 + seed) % 5) / 5) * 0.2;
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), shrubMats[Math.floor(Math.abs(sx * 7 + seed)) % 3]);
      b.position.set(sx, r * 0.75, z + face * 0.6);
      b.scale.set(1, 0.8, 0.9);
      b.castShadow = true;
      addS(b);
      if (((sx * 5 + seed) % 4) < 1.2) {
        for (let k = 0; k < 5; k++) {
          const f = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), petals[(k + seed) % petals.length]);
          f.position.set(sx + Math.cos(k * 1.3) * r * 0.7, r * 0.75 + Math.sin(k * 2.1) * r * 0.4 + 0.1, z + face * (0.6 + Math.sin(k * 1.3) * r * 0.6));
          addS(f);
        }
      }
    }
  };
  /** A white picket fence from x0 to x1 at depth z, with gaps (ranges) left open. */
  const picketMat = mat(0xf4f2ea, { roughness: 0.6 });
  const picketGeo = new THREE.BoxGeometry(0.08, 0.95, 0.04);
  { // pointed tops
    const pp = picketGeo.attributes.position;
    for (let i = 0; i < pp.count; i++) if (pp.getY(i) > 0.4 && Math.abs(pp.getX(i)) > 0.03) pp.setY(i, 0.41);
    picketGeo.computeVertexNormals();
  }
  // Fences are built as sections a couple of metres long that can be smashed apart (see fences.js).
  W.picketGeo = picketGeo;
  W.picketMat = picketMat;
  W.fences = [];
  const picketFence = (x0, x1, z, gaps = []) => {
    const open = (x) => gaps.some(([a, b]) => x > a && x < b);
    let runStart = null;
    const all = [];
    for (let x = x0; x <= x1; x += 0.16) if (!open(x)) all.push(x);
    const taken = new Set();
    const section = (a, b) => {
      const pickets = all.filter((x) => !taken.has(x) && x >= a - 0.1 && x < b + 0.1);
      pickets.forEach((x) => taken.add(x));
      collide(a, b, z - 0.08, z + 0.08);
      W.fences.push({ x0: a, x1: b, z, pickets, collider: W.colliders[W.colliders.length - 1] });
    };
    for (let x = x0; x <= x1 + 0.2; x += 0.2) {
      const isOpen = open(x) || x > x1;
      if (!isOpen && runStart === null) runStart = x;
      if (isOpen && runStart !== null) {
        const a = runStart;
        const b = Math.min(x - 0.2, x1);
        if (b - a > 0.2) {
          const n = Math.max(1, Math.round((b - a) / 2.2));
          for (let k = 0; k < n; k++) section(a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n);
        }
        runStart = null;
      }
    }
  };
  const mailbox = (x, z, yaw = 0) => prop('mailbox', x, z, yaw);
  const PARK_COLORS = [0x8a1c1c, 0xd8d8d4, 0x2b2d31, 0x4b5f3a, 0x9aa3ab, 0x6e4a2a, 0x1f3f6e, 0xc9b98f];
  let parkedN = 0;
  W.parkedCars = [];
  /** A parked car (static, lights off). `heading` 0 faces +Z. */
  const parkCar = (x, z, heading) => {
    const c = makeCar(PARK_COLORS[parkedN++ % PARK_COLORS.length], { parked: true });
    c.group.position.set(x, 0, z);
    c.group.rotation.y = heading;
    addS(c.group);
    const along = Math.abs(Math.sin(heading)) > 0.5;
    if (along) collide(x - 2.3, x + 2.3, z - 1, z + 1);
    else collide(x - 1, x + 1, z - 2.3, z + 2.3);
    // Ben can climb on it: the collider stops pushing him once he is up there.
    const parked = { pos: new THREE.Vector3(x, 0, z), heading };
    W.colliders[W.colliders.length - 1].car = parked;
    W.parkedCars.push(parked);
    reserved.push([x - 2.5, x + 2.5, z - 2.5, z + 2.5]);
  };

  await progress(0.185, "Building the neighbours' houses…");
  // ---- Neighbors ----
  for (const [x, color] of [[-34, 0xc9d6df], [34, 0xe3c9a8]]) {
    solid(box(14, 3.4, 11, pbr('siding', { color }), x, 1.7, -12), 14, 11);
    const r = pyramidRoof(7.6, 3, 6.2, 0x4d4d4d, 3.4);
    r.position.x = x;
    r.position.z = -12;
    add(r);
    slab(box(2, 0.05, 10, concrete, x, 0.025, 0));
    addS(box(14.3, 0.34, 11.3, footingMat, x, 0.17, -12)); // foundation
    addS(box(14.5, 0.24, 11.5, trim, x, 3.38, -12)); // eave trim

    // Front door with a frame, step and knob, in each neighbor's own colour.
    const front = -6.5;
    const doorMat = mat(x < 0 ? 0xf08fb8 : 0x8f7fd6, { roughness: 0.5 });
    addS(box(1.5, 2.4, 0.1, trim, x, 1.2, front + 0.03));
    addS(box(1.2, 2.2, 0.1, doorMat, x, 1.1, front + 0.07));
    addS(box(0.5, 0.5, 0.04, W.windowMats[2], x, 1.75, front + 0.11)); // little window in the door
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), mat(0xd9b24c, { roughness: 0.3, metalness: 0.8 }));
    knob.position.set(x + 0.45, 1.05, front + 0.16);
    addS(knob);
    addS(box(2.2, 0.16, 1, concrete, x, 0.08, front + 0.5)); // doorstep
    addS(box(0.9, 0.03, 0.6, mat(x < 0 ? 0xd9567f : 0x5b4aa8, { roughness: 1 }), x, 0.175, front + 0.55)); // doormat

    windowUnit(x - 4.2, front, 'z+', { w: 2.2, flowers: true, shutters: shutterMats[x < 0 ? 4 : 1] });
    windowUnit(x + 4.2, front, 'z+', { w: 2.2, flowers: true, shutters: shutterMats[x < 0 ? 4 : 1] });
    windowUnit(x - 3.5, -17.5, 'z-');
    windowUnit(x + 3.5, -17.5, 'z-');
    for (const wz of [-9.5, -14.5]) {
      windowUnit(x - 7, wz, 'x-', { w: 1.7 });
      windowUnit(x + 7, wz, 'x+', { w: 1.7 });
    }
    shrubBed(x - 6.6, x - 1.4, front, 1, x < 0 ? 3 : 8);
    shrubBed(x + 1.4, x + 6.6, front, 1, x < 0 ? 5 : 2);
    // A porch light over the door
    addS(box(0.22, 0.26, 0.18, porchLampMat, x + 1.05, 2.25, front + 0.1));
    lightSpot(x + 1.05, 2.15, front + 0.6, { intensity: 14, range: 9, pool: 2.6 });
    mailbox(x + 1.4, 4.4);
    prop('bin', x - 1.7, 4.1);
  }

  await progress(0.195, 'Opening the shops…');
  // ---- Businesses across the street ----
  const shopGlass = shopWindowMat();
  W.windowMats.push(shopGlass);
  const awnings = {};
  const awningMat = (accent) => (awnings[accent] ??= (() => {
    const hex = `#${accent.toString(16).padStart(6, '0')}`;
    const t = canvasTexture((x, cw, ch) => {
      for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#f4f0e6' : hex; x.fillRect((i * cw) / 8, 0, cw / 8, ch); }
    }, 256, 64);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
  })());
  const shop = ({ cx, cz, w, d, h, wallColor, accent, text, fg, icon, surface = 'block' }) => {
    solid(box(w, h, d, pbr(surface, { color: wallColor }), cx, h / 2, cz), w, d);
    add(box(w + 0.4, 0.8, d + 0.4, mat(accent), cx, h + 0.4, cz));
    const s = sign(text, `#${accent.toString(16).padStart(6, '0')}`, fg, Math.min(w * 0.8, 12), 1.6, icon);
    s.position.set(cx, h - 0.9, cz - d / 2 - 0.06);
    s.rotation.y = Math.PI;
    add(s);
    const fz = cz - d / 2;
    addS(box(2.2, 2.4, 0.1, shopGlass, cx, 1.2, fz - 0.05)); // glass doors
    addS(box(0.05, 2.4, 0.12, mat(0x2b2b2b, { metalness: 0.6, roughness: 0.4 }), cx, 1.2, fz - 0.08));
    for (const off of [-w * 0.3, w * 0.3]) {
      addS(box(w * 0.22 + 0.2, 1.8, 0.06, mat(0x2b2b2b, { metalness: 0.6, roughness: 0.4 }), cx + off, 1.6, fz - 0.03));
      addS(box(w * 0.22, 1.6, 0.08, shopGlass, cx + off, 1.6, fz - 0.06));
      // A striped awning over each window
      const aw = box(w * 0.22 + 0.5, 0.06, 1.1, awningMat(accent), cx + off, 2.75, fz - 0.55);
      aw.rotation.x = -0.32;
      addS(aw);
    }
    addS(box(w + 0.2, 0.3, 0.3, footingMat, cx, 0.15, fz - 0.05)); // kerb along the front
    slab(box(w + 6, 0.04, 3, asphalt, cx, 0.02, fz - 1.5));
    // Light spilling out of the shop onto the lot after dark
    lightSpot(cx, 2.4, fz - 1.6, { color: 0xfff1dc, intensity: 22, range: 12, pool: 3.4 });
  };
  shop({ cx: -50, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xf2e4c9, accent: 0x702cb0, text: 'TACO BELL', fg: '#ffffff', icon: bellIcon, surface: 'stucco' });
  add(box(0.1, 1.2, 1.6, shopGlass, -43.95, 1.6, 25)); // drive-thru window
  lightSpot(-42.5, 2.4, 25, { color: 0xe0c0ff, intensity: 16, range: 9, pool: 2.6 });
  slab(box(5, 0.04, 16, asphalt, -40.5, 0.02, 25)); // drive-thru lane
  const dtSign = sign('DRIVE THRU →', '#702cb0', '#ffffff', 3, 0.7);
  dtSign.position.set(-40.5, 2.2, 16.6);
  dtSign.rotation.y = Math.PI;
  add(dtSign, cyl(0.06, 0.06, 1.9, mat(0x444444), -40.5, 0.95, 16.65));
  W.spots.tacoCounter = new THREE.Vector3(-50, 0, 18.6);
  W.spots.driveThru = new THREE.Vector3(-41.6, 0, 25);

  shop({ cx: -12, cz: 26, w: 20, d: 14, h: 6, wallColor: 0xdfe6ee, accent: 0x1d4f91, text: 'MEGA MART', fg: '#ffd400' });
  W.spots.mart = new THREE.Vector3(-12, 0, 18.4);

  shop({ cx: 45, cz: 27, w: 14, d: 16, h: 14, wallColor: 0x8fa6b8, accent: 0x2d3e50, text: 'TECHCORP IT', fg: '#7fe0ff' });
  const officeGlass = W.windowMats[6];
  for (let y = 4; y < 13; y += 2.6) addS(box(13, 1.1, 0.08, officeGlass, 45, y, 18.95));
  W.spots.office = new THREE.Vector3(45, 0, 18.4);

  shop({ cx: 20, cz: 26, w: 12, d: 10, h: 5, wallColor: 0x8a8d78, accent: 0x7a1f1f, text: "BIG AL'S GUNS", fg: '#ffe9a8' });
  W.spots.guns = new THREE.Vector3(20, 0, 19.6);

  // Generic houses for the other lots. `face` is +1 if the front door looks toward +Z, -1 toward -Z.
  const sidingMats = {};
  const houseColors = [0xd9c9a8, 0xbcc9d4, 0xc9b8b0, 0xb9c7a8, 0xd8d2c4, 0xa9b4c4, 0xe6d8b8, 0x9fb0a0];
  const roofColors = [0x4d4d4d, 0x5a4034, 0x3f4a55, 0x6b3a30];
  const doorColors = [0x7a2a2a, 0x2a4a6a, 0x2f5a3a, 0x3a3a3a, 0xd9c27a, 0x5c4630];
  const brick = pbr('block', { color: 0x9a5646 });
  let houseN = 0;
  const house = (x, z, face) => {
    const n = houseN++;
    const color = houseColors[n % houseColors.length];
    const sm = (sidingMats[color] ??= pbr('siding', { color }));
    addS(box(12, 3.2, 9, sm, x, 1.6, z));
    collide(x - 6, x + 6, z - 4.5, z + 4.5);
    const r = pyramidRoof(6.7, 2.6, 5.2, roofColors[n % roofColors.length], 3.2);
    r.position.set(x, 3.2, z);
    add(r);
    addS(box(12.3, 0.34, 9.3, footingMat, x, 0.17, z));
    addS(box(12.5, 0.24, 9.5, trim, x, 3.18, z)); // eave trim
    if (n % 2 === 0) addS(box(0.9, 2.4, 0.9, brick, x - 3.2, 4.6, z - face * 1.2)); // chimney
    const fz = z + face * 4.5; // the front wall
    // Front door: frame, door, knob, step, porch light, and on some houses a little porch roof.
    const dx = x + 1.5;
    addS(box(1.35, 2.35, 0.1, trim, dx, 1.18, fz + face * 0.02));
    addS(box(1.05, 2.1, 0.1, mat(doorColors[n % doorColors.length], { roughness: 0.45 }), dx, 1.05, fz + face * 0.06));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0xd9b24c, { roughness: 0.3, metalness: 0.8 }));
    knob.position.set(dx + 0.38, 1.0, fz + face * 0.14);
    addS(knob);
    addS(box(1.9, 0.16, 0.9, concrete, dx, 0.08, fz + face * 0.45));
    if (n % 3 === 0) {
      const porch = box(2.4, 0.12, 1.4, trim, dx, 2.65, fz + face * 0.7);
      porch.rotation.x = face * 0.12;
      addS(porch);
      for (const px of [-1, 1]) addS(box(0.1, 2.6, 0.1, trim, dx + px * 1.05, 1.3, fz + face * 1.3));
    }
    addS(box(0.18, 0.24, 0.16, porchLampMat, dx - 0.95, 2.2, fz + face * 0.1));
    lightSpot(dx - 0.95, 2.1, fz + face * 0.6, { intensity: 12, range: 8, pool: 2.4, lit: (h) => h > 17 || h < 6.5 - (n % 3) });
    // Windows: two on the front with shutters, two on the back, one on each side.
    const sh = n % 4 === 3 ? null : shutterMats[n % shutterMats.length];
    windowUnit(x - 3, fz, face > 0 ? 'z+' : 'z-', { w: 1.8, h: 1.25, shutters: sh, flowers: n % 4 === 1 });
    windowUnit(x + 4.3, fz, face > 0 ? 'z+' : 'z-', { w: 1.5, h: 1.25, shutters: sh });
    windowUnit(x - 3, z - face * 4.5, face > 0 ? 'z-' : 'z+', { w: 1.6 });
    windowUnit(x + 3, z - face * 4.5, face > 0 ? 'z-' : 'z+', { w: 1.6 });
    windowUnit(x - 6, z, 'x-', { w: 1.5 });
    windowUnit(x + 6, z, 'x+', { w: 1.5 });
    shrubBed(x - 5.6, x + 0.4, fz, face, n);
    slab(box(1.6, 0.05, 8.7, concrete, dx, 0.025, z + face * 8.85)); // path to the sidewalk
    // Where the sidewalk is: the street this house faces.
    const street = face > 0 ? GZ.find((g) => g > z) : [...GZ].reverse().find((g) => g < z);
    const walkEdge = street - face * (ROAD / 2 + 1.8);
    // A driveway down the side of the lot, mostly with a car in it.
    const side = n % 2 ? 1 : -1;
    const drX = x + side * 8.3;
    const drLen = Math.abs(walkEdge - z);
    slab(box(3.2, 0.05, drLen, concrete, drX, 0.024, (walkEdge + z) / 2));
    if (n % 5 !== 2) parkCar(drX, z + face * 3.2, face > 0 ? 0 : Math.PI);
    else reserved.push([drX - 2, drX + 2, Math.min(z, walkEdge), Math.max(z, walkEdge)]);
    reserved.push([drX - 1.8, drX + 1.8, Math.min(z, walkEdge), Math.max(z, walkEdge)]);
    // Some front yards are fenced, with gaps for the path and the driveway.
    if (n % 3 !== 1) picketFence(x - 7, x + 7, walkEdge - face * 0.35, [[dx - 0.9, dx + 0.9], [drX - 1.8, drX + 1.8]]);
    mailbox(dx + 1.1, walkEdge - face * 0.6, face > 0 ? 0 : Math.PI);
    if (n % 4 !== 3) {
      const bx = drX + side * 2.2;
      const bz = walkEdge - face * 0.8;
      prop('bin', bx, bz, face > 0 ? 0 : Math.PI);
      reserved.push([bx - 0.8, bx + 0.8, bz - 0.8, bz + 0.8]);
    }
  };
  const rowsX = { a: [-152, -130, -108], b: [-60, -38, -16, 6, 28, 50], c: [88, 110, 132] };
  const lots = [
    ...[...rowsX.a, ...rowsX.c, -60, 56].map((x) => [x, -8, 1]), // facing Ben's street
    ...[...rowsX.a, ...rowsX.b, ...rowsX.c].map((x) => [x, -52, -1]), // facing the north street
    ...[...rowsX.a, ...rowsX.b, ...rowsX.c].map((x) => [x, 72, 1]), // facing the south street
  ];
  for (let i = 0; i < lots.length; i++) {
    house(...lots[i]);
    await breathe(0.2 + (0.22 * (i + 1)) / lots.length, 'Building the rest of the street…');
  }
  shop({ cx: -150, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xe8d0b0, accent: 0xb5332a, text: 'PIZZA', fg: '#ffffff', surface: 'stucco' });
  shop({ cx: -126, cz: 25, w: 14, d: 10, h: 5, wallColor: 0xd5e2ea, accent: 0x2a7f9e, text: 'LAUNDROMAT', fg: '#ffffff' });
  shop({ cx: -100, cz: 26, w: 14, d: 12, h: 6, wallColor: 0x9a9a9a, accent: 0x1f1f1f, text: 'IRON GYM', fg: '#ff5a36' });
  shop({ cx: 90, cz: 26, w: 14, d: 12, h: 7, wallColor: 0xd8d4c8, accent: 0x1e4d2b, text: 'FIRST BANK', fg: '#e8d48a', surface: 'stucco' });
  shop({ cx: 114, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xcbb294, accent: 0x5a3a22, text: 'COFFEE', fg: '#ffffff' });
  shop({ cx: 138, cz: 25, w: 14, d: 10, h: 5, wallColor: 0x4a4a68, accent: 0xb02c8f, text: 'ARCADE', fg: '#7ff0ff' });

  await progress(0.43, 'Raising the mountains and filling the lake…');
  // ---- The edge of town: mountains to the north, woods east and west, a lake to the south ----
  // Ben never gets past them (see EDGE in main.js); that would be too far from home.
  {

  // Mountains: cones carved by noise into ridges and gullies, coloured by height and slope:
  // forest at the foot, bare rock above, snow on the high peaks where it is not too steep.
  const rock = pbr('stucco', { color: 0x8a847a, repeat: [2, 2], bump: 2.5 });
  const rockDark = pbr('stucco', { color: 0x67625a, repeat: [2, 2], bump: 2.5 });
  // Weathered boulders: a sphere squashed and dented by noise, with a flat-ish base and a few
  // sharp planes knocked off it.
  const boulderGeo = (r) => {
    let g = new THREE.IcosahedronGeometry(r, 3);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g);
    const p = g.attributes.position;
    const sd = rnd() * 50;
    const cuts = [0, 1, 2].map(() => new THREE.Vector3(rnd() - 0.5, rnd() * 0.6, rnd() - 0.5).normalize());
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = Math.sin(v.x * 1.9 / r + sd) * Math.sin(v.y * 2.3 / r + sd * 0.7) * Math.sin(v.z * 2.1 / r - sd);
      v.multiplyScalar(1 + n * 0.22 + Math.sin(v.x * 6 / r + v.z * 5 / r + sd) * 0.04);
      for (const c of cuts) { const d = v.dot(c) - r * 0.62; if (d > 0) v.addScaledVector(c, -d); }
      if (v.y < -r * 0.35) v.y = -r * 0.35 - (v.y + r * 0.35) * 0.15;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    // Planar UVs so the rock texture has something to sit on.
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i)) / 3; uv[i * 2 + 1] = p.getY(i) / 3; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  };
  const mountainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const vn3 = (x, y, z) => {
    const h = (i, j, k) => { const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return n - Math.floor(n); };
    const ix = Math.floor(x); const iy = Math.floor(y); const iz = Math.floor(z);
    const fx = x - ix; const fy = y - iy; const fz = z - iz;
    const u = fx * fx * (3 - 2 * fx); const v = fy * fy * (3 - 2 * fy); const w = fz * fz * (3 - 2 * fz);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(h(ix, iy, iz), h(ix + 1, iy, iz), u), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), u), v),
      l(l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), u), l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), u), v), w);
  };
  const ridged = (x, y, z) => {
    let sum = 0; let amp = 0.5; let f = 1;
    for (let o = 0; o < 5; o++) { sum += amp * (1 - Math.abs(vn3(x * f, y * f, z * f) * 2 - 1)); amp *= 0.5; f *= 2.1; }
    return sum;
  };
  const cForest = new THREE.Color(0x2a3d24);
  const cGrass = new THREE.Color(0x4f6234);
  const cRock = new THREE.Color(0x6d665c);
  const cRockDark = new THREE.Color(0x4a4640);
  const cSnow = new THREE.Color(0xeef1f5);
  // The box mountains must stay out of: the street grid, the town's walkable edge and a margin.
  const TOWN_CLEAR = { minX: -194, maxX: 184, minZ: -100, maxZ: 128 };
  const mountain = (x, z, r, h) => {
    const geo = new THREE.ConeGeometry(r, h, 72, 30, true);
    const pos = geo.attributes.position;
    const seed = rnd() * 100;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i); const py = pos.getY(i); const pz = pos.getZ(i);
      const t = (py + h / 2) / h; // 0 at the foot, 1 at the summit
      const a = Math.atan2(pz, px);
      const ca = Math.cos(a); const sa = Math.sin(a);
      const n = ridged(ca * 1.6 + seed, sa * 1.6, t * 2.2);
      // Ridges push out, gullies cut in; the foot spreads into gentle slopes.
      const spread = 1 + (1 - t) ** 3 * 0.45;
      const k = (0.72 + n * 0.55) * spread;
      const lift = (n - 0.5) * h * 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.2));
      pos.setXYZ(i, px * k, py + lift, pz * k);
    }
    // Keep the town clear: within reach of the streets the slopes are cut down below the
    // ground, rising again only beyond the town's edge.
    const rotY = rnd() * Math.PI;
    const cr = Math.cos(rotY);
    const sr = Math.sin(rotY);
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = x + lx * cr + lz * sr;
      const wz = z - lx * sr + lz * cr;
      const out = Math.max(TOWN_CLEAR.minX - wx, wx - TOWN_CLEAR.maxX, TOWN_CLEAR.minZ - wz, wz - TOWN_CLEAR.maxZ);
      const limit = -2.5 + Math.max(0, out) * 0.85; // world height allowed here
      const wy = pos.getY(i) + h / 2 - 2;
      if (wy > limit) pos.setY(i, limit - (h / 2 - 2));
    }
    geo.computeVertexNormals();
    const nor = geo.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const snowLine = h > 55 ? 0.62 : 1.2;
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) + h / 2) / h;
      const flat = nor.getY(i); // 1 on flat ground, 0 on a cliff
      const grain = vn3(pos.getX(i) * 0.15, pos.getY(i) * 0.15, pos.getZ(i) * 0.15);
      c.copy(cForest).lerp(cGrass, grain * 0.5);
      c.lerp(grain > 0.5 ? cRock : cRockDark, THREE.MathUtils.smoothstep(t + (0.5 - flat) * 0.3 + grain * 0.15, 0.22, 0.42));
      c.lerp(cSnow, THREE.MathUtils.smoothstep(t + flat * 0.25 + grain * 0.12, snowLine, snowLine + 0.12));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(geo, mountainMat);
    m.position.set(x, h / 2 - 2, z);
    m.rotation.y = rotY;
    m.receiveShadow = true;
    addS(m);
  };
  for (let x = -330; x <= 320; x += 46) {
    mountain(x + (rnd() - 0.5) * 20, -168 - rnd() * 24, 46 + rnd() * 22, 46 + rnd() * 34); // front range
    mountain(x + 20 + (rnd() - 0.5) * 20, -250 - rnd() * 40, 64 + rnd() * 30, 78 + rnd() * 50); // high peaks behind
  }
  for (const x of [-300, -180, -40, 110, 260]) mountain(x, 420 + rnd() * 50, 80 + rnd() * 30, 60 + rnd() * 40); // far shore of the lake
  // East and west: a rock ridge rising straight out of the woods, with higher peaks behind it.
  for (const side of [1, -1]) {
    const edge = side > 0 ? 240 : -250;
    for (let z = -150; z <= 210; z += 40) {
      mountain(edge + side * (20 + rnd() * 20), z + (rnd() - 0.5) * 18, 42 + rnd() * 18, 44 + rnd() * 30);
      mountain(edge + side * (95 + rnd() * 40), z + 18 + (rnd() - 0.5) * 18, 62 + rnd() * 28, 80 + rnd() * 50);
    }
    // Crags and boulders in among the trees, close enough to see from the road
    for (let z = -98; z <= 104; z += 7 + rnd() * 7) {
      const r = 3 + rnd() * 5;
      const b = new THREE.Mesh(boulderGeo(r), rnd() < 0.5 ? rock : rockDark);
      b.position.set((side > 0 ? 196 : -206) + side * rnd() * 16, r * 0.45, z);
      b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      b.scale.y = 0.8 + rnd() * 0.9;
      b.castShadow = true;
      add(b);
    }
  }
  // Foothill boulders right at the north edge
  for (let x = -200; x <= 190; x += 9 + rnd() * 6) {
    const r = 2.5 + rnd() * 4;
    const b = new THREE.Mesh(boulderGeo(r), rnd() < 0.5 ? rock : rockDark);
    b.position.set(x, r * 0.35, -100 - rnd() * 12);
    b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    b.scale.y = 0.6 + rnd() * 0.5;
    b.castShadow = true;
    addS(b);
  }

  // Woods: thick stands of pines, drawn as two instanced meshes.
  const pines = [];
  const stand = (x0, x1, z0, z1, n) => {
    for (let i = 0; i < n; i++) pines.push([x0 + rnd() * (x1 - x0), z0 + rnd() * (z1 - z0), 0.8 + rnd() * 0.9]);
  };
  stand(184, 300, -150, 104, 520); // east woods, stopping at the shore
  stand(-310, -194, -150, 104, 520); // west woods
  stand(-196, 186, -150, -112, 260); // pines climbing the foothills
  // A dense front row so the tree line reads as a wall
  for (let z = -100; z <= 104; z += 3.2) { pines.push([183 + rnd() * 4, z + rnd() * 2, 1 + rnd() * 0.6]); pines.push([-193 - rnd() * 4, z + rnd() * 2, 1 + rnd() * 0.6]); }
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 3, 7).translate(0, 1.5, 0);
  // Pines are built from drooping tiers of boughs rather than one cone.
  const needleGeo = (() => {
    const tiers = [[2.5, 3.6, 3.4], [2.05, 3.2, 5.2], [1.6, 2.9, 6.9], [1.1, 2.6, 8.4], [0.6, 2.0, 9.7]];
    const parts = tiers.map(([r, hgt, y], i) => {
      const g = new THREE.ConeGeometry(r, hgt, 9, 2, true);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const a = Math.atan2(p.getZ(k), p.getX(k));
        const rr = 1 + 0.12 * Math.sin(a * 5 + i * 2.1); // ragged bough tips
        p.setX(k, p.getX(k) * rr);
        p.setZ(k, p.getZ(k) * rr);
        if (p.getY(k) < -hgt / 2 + 0.01) p.setY(k, p.getY(k) - 0.25 * (0.5 + 0.5 * Math.sin(a * 9 + i))); // drooping hem
      }
      g.rotateY(i * 0.7);
      g.translate(0, y, 0);
      return g.toNonIndexed();
    });
    const g = mergeGeometries(parts);
    g.computeVertexNormals();
    return g;
  })();
  const trunks = new THREE.InstancedMesh(trunkGeo, pbr('bark', { color: 0x5c432c, repeat: [2, 2] }), pines.length);
  const needles = new THREE.InstancedMesh(needleGeo, addSway(new THREE.MeshStandardMaterial({ color: 0x24492c, roughness: 0.92, side: THREE.DoubleSide }), { amp: 0.008, base: 3, flutter: 0.15 }), pines.length);
  const at = new THREE.Object3D();
  const green = new THREE.Color();
  pines.forEach(([x, z, sc], i) => {
    at.position.set(x, 0, z);
    at.rotation.y = rnd() * Math.PI;
    at.scale.set(sc, sc * (0.9 + rnd() * 0.35), sc);
    at.updateMatrix();
    trunks.setMatrixAt(i, at.matrix);
    needles.setMatrixAt(i, at.matrix);
    needles.setColorAt(i, green.setScalar(0.65 + rnd() * 0.6)); // lighter and darker trees
  });
  needles.castShadow = true;
  add(trunks, needles);

  // The lake, with a sandy shore that runs on under the shallows.
  const sandMat = pbr('stucco', { color: 0xd9c693, repeat: [140, 5], bump: 1.4 });
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(700, 34), sandMat);
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(-5, 0.03, 123);
  sand.receiveShadow = true;
  add(sand);
  // Darker, damp sand where the waves reach.
  const damp = new THREE.Mesh(new THREE.PlaneGeometry(700, 3.2), new THREE.MeshStandardMaterial({ color: 0x9c8a62, roughness: 0.45, transparent: true, opacity: 0.7, depthWrite: false }));
  damp.rotation.x = -Math.PI / 2;
  damp.position.set(-5, 0.035, 117.2);
  damp.receiveShadow = true;
  add(damp);
  const lake = makeLake({ w: 900, d: 420, cx: -5, shore: 118, y: 0.07 });
  add(lake.mesh);
  W.lake = lake;
  W.water = lake.mesh;
  /** Advance the lake. `t` is seconds. */
  W.updateWater = (t) => lake.update(t);
  // A little dock and some shore rocks
  slab(box(2.4, 0.2, 12, pbr('wood', { color: 0x8a6a45 }), 6, 0.5, 122)); // safe to stand on
  for (const [dx, dz] of [[-1, -5], [1, -5], [-1, 0], [1, 0], [-1, 5], [1, 5]]) addS(cyl(0.14, 0.14, 1.6, pbr('wood', { color: 0x5c4630 }), 6 + dx, 0, 122 + dz, 8));
  for (let x = -180; x <= 170; x += 14 + rnd() * 16) {
    const r = 0.6 + rnd() * 1.3;
    if (Math.abs(x - 6) < 5) continue; // keep the dock clear
    const b = new THREE.Mesh(boulderGeo(r), rock);
    b.position.set(x, r * 0.3, 116 + rnd() * 4);
    b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    b.castShadow = b.receiveShadow = true;
    addS(b);
  }
  }

  // Front doors of the other shops; Ben can walk up or pull the sedan into the lot.
  W.spots.pizza = new THREE.Vector3(-150, 0, 18.6);
  W.spots.laundromat = new THREE.Vector3(-126, 0, 18.6);
  W.spots.gym = new THREE.Vector3(-100, 0, 18.6);
  W.spots.bank = new THREE.Vector3(90, 0, 18.6);
  W.spots.coffee = new THREE.Vector3(114, 0, 18.6);
  W.spots.arcade = new THREE.Vector3(138, 0, 18.6);

  await progress(0.5, 'Planting trees and putting up lamps…');
  // ---- Trees & street lamps ----
  const trees = [[-16, -6], [-20, 2], [-24, -18], [20, -18], [24, 1], [-46, -2], [-70, -24], [46, -2], [60, -24], [-30, 36], [4, 40], [30, 40], [-68, 34], [60, 40], [-5, -26], [12, -28]];
  for (const zz of [-30, 46]) {
    for (const xx of [-160, -141, -119, -96, 78, 99, 121, 143]) trees.push([xx, zz + ((xx * 13) % 7) - 3]);
  }
  for (const xx of [-66, -44, -22, 0, 22, 44]) trees.push([xx, -34 - ((xx * 7) % 5)], [xx + 9, 54 + ((xx * 5) % 6)]);
  for (const [tx, z] of trees) {
    // Nothing grows in the back yard itself; those trees stand just outside it.
    const x = W.inYard(tx, z) ? (tx < 0 ? YARD.x0 - 3 : YARD.x1 + 3) : tx;
    if (isReserved(x, z, 1)) continue; // a driveway or a parked car is there
    const t = makeTree(0.9 + ((x * 7 + z * 3) % 5) * 0.08);
    t.position.set(x, 0, z);
    t.rotation.y = x * 1.7 + z;
    addS(t);
    collide(x - 0.35, x + 0.35, z - 0.35, z + 0.35);
  }
  // Street lamps: a tapered pole, an arm out over the road and a lamp head with a glowing lens.
  // Ben's street has them every 30 m on the house side; the other streets alternate sides.
  const poleMat = mat(0x2e3236, { roughness: 0.5, metalness: 0.6 });
  const lensMat = mat(0xfff3c4, { emissive: 0xffd08a, emissiveIntensity: 0 });
  W.glowMats.push(lensMat);
  W.lampMats = [];
  // Each lamp is one instance of a shared mesh so it can be knocked over on its own (see lamps.js).
  W.lamps = [];
  const streetLamp = (x, z, dir) => {
    collide(x - 0.15, x + 0.15, z - 0.15, z + 0.15);
    const collider = W.colliders[W.colliders.length - 1];
    lightSpot(x, 4.2, z + dir * 1.25, { intensity: 150, range: 30, pool: 7, glow: 1.0 });
    const spot = W.lightSpots[W.lightSpots.length - 1];
    W.lamps.push({ pos: new THREE.Vector3(x, 0, z), yaw: dir > 0 ? 0 : Math.PI, collider, spot });
  };
  for (let x = -90; x <= 90; x += 30) streetLamp(x, 4.5, 1);
  for (const x of [-165, -135, -112, 112, 135, 150]) streetLamp(x, 4.5, 1);
  for (const z of GZ) {
    for (let x = GX[0] + 14, k = 0; x < GX[3] - 6; x += 32, k++) {
      if (GX.some((ax) => Math.abs(x - ax) < 9)) continue;
      if (z === 10) { if (k % 2) streetLamp(x, 16.4, -1); continue; } // the shop side of Ben's street
      const north = k % 2 === 0;
      const lz = north ? z - 5.5 : z + 5.5;
      if (isReserved(x, lz, 1.5)) continue;
      streetLamp(x, lz, north ? 1 : -1);
    }
  }
  // The avenues get a lamp at every corner.
  for (const x of GX) for (const z of GZ) streetLamp(x + 6.4, z + 6.4, -1);
  {
    // One lamp, built standing at the origin with its arm out along +z.
    const proto = new THREE.Group();
    proto.add(cyl(0.07, 0.11, 4.6, poleMat, 0, 2.3, 0, 10));
    proto.add(cyl(0.16, 0.2, 0.35, poleMat, 0, 0.17, 0, 10)); // base
    const arm = cyl(0.04, 0.04, 1.3, poleMat, 0, 4.55, 0.6, 8);
    arm.rotation.x = Math.PI / 2;
    proto.add(arm, box(0.5, 0.16, 0.7, poleMat, 0, 4.55, 1.25), box(0.36, 0.05, 0.5, lensMat, 0, 4.46, 1.25));
    const merged = mergeMeshes(proto);
    W.lampMeshes = merged.children.map((m) => {
      const im = new THREE.InstancedMesh(m.geometry, m.material, W.lamps.length);
      im.castShadow = m.material === poleMat;
      im.receiveShadow = true;
      im.userData.lens = m.material === lensMat;
      im.frustumCulled = false; // lamps line every street, so some are always on screen anyway
      scene.add(im);
      return im;
    });
    const q = new THREE.Quaternion();
    const qy = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const none = new THREE.Vector3(0, 0, 0);
    const m4 = new THREE.Matrix4();
    /** Pose a lamp: `tilt` (radians) about the horizontal `axis` through its base; `lens` false hides the glass. */
    W.poseLamp = (lamp, tilt = 0, axis = null, lens = true) => {
      qy.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, lamp.yaw);
      if (axis && tilt) q.setFromAxisAngle(axis, tilt).multiply(qy); else q.copy(qy);
      for (const im of W.lampMeshes) {
        m4.compose(lamp.pos, q, im.userData.lens && !lens ? none : one);
        im.setMatrixAt(lamp.i, m4);
        im.instanceMatrix.needsUpdate = true;
      }
    };
    W.lamps.forEach((l, i) => {
      l.i = i;
      W.poseLamp(l);
    });
  }

  await progress(0.55, 'Sending the townsfolk out for a walk…');
  // ---- Women walking around (Ben's natural predators) ----
  const outfits = [
    { dress: 0xd94f70, shirt: 0xf2f2f2, hair: 0x2a1a10, skin: 0xe8b894 },
    { dress: 0x3d8fd9, shirt: 0x223355, hair: 0xd9b36b, skin: 0xf3d0b5 },
    { dress: 0x2fa37a, shirt: 0xfafafa, hair: 0x7a3a1a, skin: 0xc68a62 },
    { dress: 0xe0a020, shirt: 0x553322, hair: 0x111111, skin: 0x8d5a3b },
    { dress: 0x9b59b6, shirt: 0xeeeeee, hair: 0xb06a2a, skin: 0xf0c8a8 },
  ];
  const routes = [
    { ax: -75, bx: -20, z: 15.3, speed: 1.6 },
    { ax: -8, bx: 38, z: 14.8, speed: 1.4 },
    { ax: 20, bx: 75, z: 15.5, speed: 1.7 },
    { ax: -30, bx: 30, z: 5.2, speed: 1.3 }, // the neighbor, strolling right past Ben's lawn
    { ax: -19.5, bx: -19.5, z: 17.4, speed: 0 }, // loitering outside Mega Mart
  ];
  routes.forEach((r, i) => {
    const h = makeHumanoid({ ...outfits[i], pants: outfits[i].skin, hairStyle: 'long', eyes: 0x4a3020, width: 0.88 });
    const x = r.ax + (r.bx - r.ax) * ((i * 0.37) % 1);
    h.group.position.set(x, 0, r.z);
    add(h.group);
    W.npcs.push({ h, ...r, dir: i % 2 ? 1 : -1, walkT: i, waveCd: 0 });
  });

  const extraRoutes = [
    { ax: -160, bx: -86, z: 5.1, speed: 1.5 },
    { ax: 76, bx: 150, z: 5.1, speed: 1.3 },
    { ax: -160, bx: -86, z: 14.9, speed: 1.6, male: true },
    { ax: 76, bx: 150, z: 14.9, speed: 1.4 },
    { ax: -70, bx: 60, z: -65.1, speed: 1.5, male: true },
    { ax: -160, bx: 150, z: 85.1, speed: 1.7 },
    { ax: -70, bx: 60, z: 94.9, speed: 1.3, male: true },
    { ax: 76, bx: 150, z: -65.1, speed: 1.6 },
    { ax: -70, bx: 60, z: 5.1, speed: 1.4, male: true },
    { ax: -60, bx: 50, z: 14.9, speed: 1.7, male: true },
    { ax: 76, bx: 150, z: 5.1, speed: 1.5, male: true },
    { ax: -160, bx: -86, z: 5.1, speed: 1.2, male: true },
    { ax: 76, bx: 150, z: 14.9, speed: 1.8, male: true },
    { ax: -160, bx: -86, z: -65.1, speed: 1.4 },
    { ax: -160, bx: -86, z: -74.9, speed: 1.6, male: true },
    { ax: -70, bx: 60, z: -74.9, speed: 1.3 },
    { ax: -70, bx: 60, z: -65.1, speed: 1.8 },
    { ax: 76, bx: 150, z: -74.9, speed: 1.5, male: true },
    { ax: -160, bx: -86, z: 85.1, speed: 1.3, male: true },
    { ax: -160, bx: -86, z: 94.9, speed: 1.5 },
    { ax: -70, bx: 60, z: 85.1, speed: 1.6, male: true },
    { ax: -70, bx: 60, z: 94.9, speed: 1.4 },
    { ax: 76, bx: 150, z: 85.1, speed: 1.7, male: true },
    { ax: 76, bx: 150, z: 94.9, speed: 1.2 },
    { ax: -160, bx: 150, z: 14.9, speed: 2.0, male: true },
    { ax: -160, bx: 150, z: -74.9, speed: 1.9 },
  ];
  const menLooks = [
    { shirt: 0x2f6f4a, pants: 0x30343c, hair: 0x2a2018, skin: 0xd9a47c, hairStyle: 'short', shortSleeves: true },
    { shirt: 0xa8452c, pants: 0x4a5a78, hair: 0x8a6a40, skin: 0xf0c8a8, hairStyle: 'receding', belly: true },
    { shirt: 0x3a4a8a, pants: 0x5a5046, hair: 0x111111, skin: 0x8d5a3b, hairStyle: 'short', glasses: true },
    { shirt: 0xd8d8d8, pants: 0x2a2a30, hair: 0x9a9a9a, skin: 0xe8b894, hairStyle: 'receding', glasses: true },
    { shirt: 0xc9a227, pants: 0x3a3f52, hair: 0x5a3a1a, skin: 0xc68a62, hairStyle: 'short', shortSleeves: true, belly: true },
    { shirt: 0x202020, pants: 0x6b6f7a, hair: 0xd9b36b, skin: 0xf3d0b5, hairStyle: 'short' },
    { shirt: 0x7a2f8a, pants: 0x2f3a2a, hair: 0x111111, skin: 0x6b4428, hairStyle: 'short', shortSleeves: true },
  ];
  extraRoutes.forEach((r, i) => {
    const look = r.male
      ? menLooks[(i * 3) % menLooks.length]
      : { ...outfits[(i * 2 + 1) % outfits.length], pants: outfits[(i * 2 + 1) % outfits.length].skin, hairStyle: 'long', eyes: 0x4a3020, width: 0.88 };
    const h = makeHumanoid(look);
    h.group.position.set(r.ax + (r.bx - r.ax) * ((i * 0.29 + 0.1) % 1), 0, r.z);
    add(h.group);
    W.npcs.push({ h, ...r, dir: i % 2 ? 1 : -1, walkT: i * 1.3, waveCd: 0 });
  });

  await progress(0.67, 'Sending the townsfolk out for a walk…');
  // ---- The neighbors: Hana and Yuki, who Ben is hopelessly (and silently) in love with ----
  const neighbors = [
    { name: 'Hana', x: -31.6, look: { hair: 0xff8fc4, eyes: 0x3fb7c9, dress: 0x7fd8c0, shirt: 0xffffff, skin: 0xfbe0cf, hairStyle: 'twintails', ribbon: 0xffe066 } },
    { name: 'Yuki', x: 36.4, look: { hair: 0x6fa8ff, eyes: 0x8a5ad8, dress: 0x6a4fb5, shirt: 0xf4ecff, skin: 0xf8dccb, hairStyle: 'long' } },
  ];
  for (const nb of neighbors) {
    const h = makeHumanoid({ ...nb.look, pants: nb.look.skin, anime: true, width: 0.86 });
    h.group.position.set(nb.x, 0, -2.5);
    add(h.group);
    W.npcs.push({ h, ax: nb.x, bx: nb.x, z: -2.5, speed: 0, dir: 1, walkT: 0, waveCd: 0, friendly: true, name: nb.name, chatAt: -999 });
  }

  await progress(0.68, 'Growing the grass…');
  // ---- Grass tufts scattered over every lawn and verge, swaying in the wind ----
  {
    const blade = (a, lean, hgt) => {
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const w = 0.035;
      // A tapered blade bending away from the centre: base pair, middle pair, tip.
      return [
        -c * w, 0, -sn * w, c * w, 0, sn * w, c * w * 0.6 + sn * lean * 0.4, hgt * 0.55, sn * w * 0.6 - c * lean * 0.4,
        -c * w, 0, -sn * w, c * w * 0.6 + sn * lean * 0.4, hgt * 0.55, sn * w * 0.6 - c * lean * 0.4, -c * w * 0.6 + sn * lean * 0.4, hgt * 0.55, -sn * w * 0.6 - c * lean * 0.4,
        -c * w * 0.6 + sn * lean * 0.4, hgt * 0.55, -sn * w * 0.6 - c * lean * 0.4, c * w * 0.6 + sn * lean * 0.4, hgt * 0.55, sn * w * 0.6 - c * lean * 0.4, sn * lean, hgt, -c * lean,
      ];
    };
    const verts = [];
    const cols = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + i * 0.4;
      const hgt = 0.6 + (i % 3) * 0.2;
      const b = blade(a, 0.12 + (i % 2) * 0.1, hgt);
      for (let k = 0; k < b.length; k += 3) {
        verts.push(b[k] + Math.cos(a) * 0.04, b[k + 1], b[k + 2] + Math.sin(a) * 0.04);
        const t = b[k + 1] / hgt; // dark at the root, sunlit at the tip
        cols.push(0.3 + 0.5 * t, 0.36 + 0.48 * t, 0.24 + 0.36 * t);
      }
    }
    const tuftGeo = new THREE.BufferGeometry();
    tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    tuftGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    tuftGeo.computeVertexNormals();
    // Normals straight up, so tufts take the light like the lawn they grow from.
    const nrm = tuftGeo.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    const tuftMat = addSway(new THREE.MeshStandardMaterial({ color: 0x4f7a30, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), { amp: 0.25, base: 0.0, flutter: 1.5 });
    const inLawnTiles = (x, z) => z > -5 && z < 3 && ((x > -10 && x < -1.5) || (x > 2 && x < 10.5));
    const blocked = (x, z) => W.groundAt(x, z) > 0.001 || W.inYard(x, z) || inLawnTiles(x, z)
      || W.colliders.some((c) => x > c.minX - 0.3 && x < c.maxX + 0.3 && z > c.minZ - 0.3 && z < c.maxZ + 0.3);
    const spotsT = [];
    let tries = 0;
    while (spotsT.length < 38000 && tries++ < 130000) {
      const x = -186 + rnd() * 370;
      const z = -98 + rnd() * 212;
      if (z > 104) continue; // the beach
      if (!blocked(x, z)) spotsT.push([x, z]);
    }
    // In 40 m chunks, so off-screen and distant patches are skipped (they are tiny from afar).
    const chunks = new Map();
    for (const sp of spotsT) {
      const key = `${Math.floor(sp[0] / 40)},${Math.floor(sp[1] / 40)}`;
      if (!chunks.has(key)) chunks.set(key, []);
      chunks.get(key).push(sp);
    }
    const tufts = new THREE.Group();
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    for (const list of chunks.values()) {
      const im = new THREE.InstancedMesh(tuftGeo, tuftMat, list.length);
      list.forEach(([x, z], i) => {
        o.position.set(x, 0, z);
        o.rotation.y = rnd() * 6.28;
        const sc = 0.16 + rnd() * 0.18;
        o.scale.set(sc * (1.5 + rnd() * 0.8), sc, sc * (1.5 + rnd() * 0.8));
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
        im.setColorAt(i, c.setRGB(0.85 + rnd() * 0.3, 0.9 + rnd() * 0.2, 0.7 + rnd() * 0.3));
      });
      im.computeBoundingSphere();
      im.receiveShadow = true;
      im.userData.centre = im.boundingSphere.center.clone();
      tufts.add(im);
    }
    add(tufts);
    W.tufts = tufts;
    /** Hide grass chunks far from the camera. */
    W.cullTufts = (cam) => {
      for (const im of tufts.children) im.visible = im.userData.centre.distanceToSquared(cam) < 95 * 95;
    };
    W.lake.hideInMirror.push(tufts);
  }

  for (const n of W.npcs) W.lake.hideInMirror.push(n.h.group);
  await progress(0.71, 'Tidying up the town…');
  await bakeStatic(statics, scene, (f) => breathe(0.71 + 0.29 * f, 'Tidying up the town…'));

  /** Night lighting: porch lights, street lamps and windows, which go dark at their own bedtimes. */
  W.updateNight = (dark, hour) => {
    for (const m of W.glowMats) m.emissiveIntensity = dark * 3;
    W.lampMats = W.glowMats;
    const late = hour < 12 ? hour + 24 : hour; // hours past midnight count on from 24
    for (const m of W.windowMats) {
      const on = late < m.userData.off && (hour > 16 || hour < 12) ? 1 : 0;
      m.userData.lit = (m.userData.lit ?? 0) + (on - (m.userData.lit ?? 0)) * 0.05;
      m.emissiveIntensity = dark * 1.6 * m.userData.lit;
    }
  };

  return W;
}
