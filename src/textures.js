// Procedural PBR surface textures (colour + normal + roughness), generated once on a canvas.
// No image files: every surface is built from tileable noise and simple patterns.
import * as THREE from 'three';

// ---- Tileable value noise ----
const P = new Uint8Array(512);
{
  let s = 1337;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
}
const hash = (ix, iy) => P[P[ix & 255] + (iy & 255)] / 255;
const fade = (t) => t * t * (3 - 2 * t);
const fract = (x) => x - Math.floor(x);
const mix = (a, b, t) => a + (b - a) * t;

/** Value noise at (x, y) that repeats every px in x and py in y. */
function noise(x, y, px, py = px) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const xa = ((x0 % px) + px) % px;
  const xb = (xa + 1) % px;
  const ya = ((y0 % py) + py) % py;
  const yb = (ya + 1) % py;
  return mix(mix(hash(xa, ya), hash(xb, ya), fx), mix(hash(xa, yb), hash(xb, yb), fx), fy);
}

/** Fractal noise over the unit square; `base` cells across at the coarsest octave. */
function fbm(u, v, base, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = base;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u * f, v * f, f);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---- Surface definitions ----
// Each returns [r, g, b, height, roughness] for a point in the unit square; colours are 0..255 sRGB.
// `tile` is how many metres one repeat of the texture covers.
const grey = (g, h, rough) => [g, g, g, h, rough];

const SURFACES = {
  grass: {
    tile: 5, bump: 3,
    fn(u, v) {
      const patch = fbm(u, v, 4, 5);
      const fine = fbm(u + 0.31, v + 0.67, 64, 2);
      const dry = Math.max(0, fbm(u + 0.5, v + 0.2, 8, 3) - 0.56) * 2.2;
      const blade = noise(u * 256, v * 64, 256, 64); // thin streaks, like blades lying one way
      const k = 0.55 + 0.5 * fine + 0.4 * blade;
      return [
        mix(mix(40, 92, patch), 120, dry) * k,
        mix(mix(70, 122, patch), 118, dry) * k,
        mix(mix(26, 48, patch), 54, dry) * k,
        fine * 0.7 + patch * 0.3, 0.92,
      ];
    },
  },
  asphalt: {
    tile: 3, bump: 1.1,
    fn(u, v) {
      const stain = fbm(u, v, 4, 4);
      const grit = noise(u * 256, v * 256, 256) * 0.6 + Math.random() * 0.4;
      const stone = Math.random() > 0.94 ? 38 : 0;
      const g = 50 + 22 * stain + 12 * grit + stone;
      return [g, g, g + 3, grit * 0.8 + (stone ? 0.2 : 0), 0.82 + 0.14 * grit];
    },
  },
  concrete: {
    tile: 1.6, bump: 1.6,
    fn(u, v) {
      const joint = u < 0.012 || v < 0.012;
      const stain = fbm(u, v, 4, 5);
      const grit = noise(u * 128, v * 128, 128);
      const g = joint ? 118 : 168 + 34 * (stain - 0.5) + 10 * grit;
      return [g + 2, g, g - 6, joint ? 0 : 0.75 + 0.25 * grit, 0.88];
    },
  },
  woodfloor: {
    tile: 2.4, bump: 1.4,
    fn(u, v) {
      const rows = 12;
      const row = Math.floor(v * rows);
      const along = u * 2 + hash(row, 7) * 2; // two planks per repeat, staggered by row
      const tone = hash(Math.floor(along) % 2, row + 31);
      const grain = noise(u * 8 + row * 3.7, v * 128, 8, 128) * 0.6 + noise(u * 16, v * 256, 16, 256) * 0.4;
      const gap = fract(v * rows) < 0.035 || fract(along) < 0.008;
      const k = gap ? 0.35 : 0.82 + 0.32 * grain;
      return [mix(150, 172, tone) * k, mix(104, 122, tone) * k, mix(62, 76, tone) * k, gap ? 0 : 0.85 + 0.15 * grain, gap ? 0.9 : 0.42 + 0.2 * grain];
    },
  },
  // Horizontal lap siding: each board leans out toward its bottom edge.
  siding: {
    tile: 1.2, bump: 3,
    fn(u, v) {
      const f = fract(v * 6);
      const grain = noise(u * 4, v * 192, 4, 192);
      const shade = f < 0.07 ? 0.72 : 1;
      return grey((226 + 22 * grain) * shade, f * 0.9 + grain * 0.1, 0.72);
    },
  },
  plaster: {
    tile: 1.2, bump: 0.8,
    fn(u, v) {
      return grey(236 + 14 * fbm(u, v, 8, 4), fbm(u, v, 32, 3), 0.92);
    },
  },
  stucco: {
    tile: 1.5, bump: 2.2,
    fn(u, v) {
      const n = fbm(u, v, 64, 2);
      return grey(222 + 20 * fbm(u, v, 8, 4) + 10 * n, n, 0.95);
    },
  },
  // Painted concrete block, running bond.
  block: {
    tile: 1.6, bump: 2,
    fn(u, v) {
      const row = Math.floor(v * 4);
      const along = u * 2 + (row % 2) * 0.5;
      const mortar = fract(v * 4) < 0.05 || fract(along) < 0.025;
      const n = fbm(u, v, 64, 2);
      const tone = hash(Math.floor(along) % 2, row + 11);
      return grey(mortar ? 176 : 222 + 14 * tone + 12 * n, mortar ? 0 : 0.8 + 0.2 * n, 0.9);
    },
  },
  shingles: {
    tile: 1.6, bump: 3,
    fn(u, v) {
      const row = Math.floor(v * 8);
      const f = fract(v * 8);
      const along = u * 8 + (row % 2) * 0.5;
      const tone = hash(Math.floor(along) % 8, row + 53);
      const grit = noise(u * 128, v * 128, 128);
      const gap = fract(along) < 0.05;
      const shade = f < 0.1 ? 0.6 : 1;
      return grey((gap ? 110 : 178 + 50 * tone + 22 * grit) * shade, gap ? 0.2 : f * 0.8 + grit * 0.2, 0.9);
    },
  },
  fabric: {
    tile: 0.4, bump: 1.6,
    fn(u, v) {
      const a = Math.sin(u * Math.PI * 128);
      const b = Math.sin(v * Math.PI * 128);
      const weave = 0.5 + 0.5 * a * b;
      return grey(214 + 30 * weave + 10 * fbm(u, v, 8, 3), weave, 1);
    },
  },
  wood: {
    tile: 1, bump: 1,
    fn(u, v) {
      const grain = noise(u * 4, v * 64, 4, 64) * 0.6 + noise(u * 8, v * 128, 8, 128) * 0.4;
      return grey(196 + 56 * grain, grain, 0.5 + 0.2 * grain);
    },
  },
  tile: {
    tile: 1.6, bump: 2,
    fn(u, v) {
      const cu = fract(u * 4);
      const cv = fract(v * 4);
      const grout = cu < 0.03 || cv < 0.03;
      if (grout) return [150, 152, 150, 0, 0.9];
      const light = (Math.floor(u * 4) + Math.floor(v * 4)) % 2;
      const n = 6 * fbm(u, v, 16, 3);
      return light ? [223 + n, 233 + n, 238 + n, 1, 0.12] : [159 + n, 195 + n, 212 + n, 1, 0.12];
    },
  },
  bark: {
    tile: 1, bump: 4,
    fn(u, v) {
      const ridge = noise(u * 24, v * 4, 24, 4) * 0.7 + noise(u * 48, v * 16, 48, 16) * 0.3;
      return grey(150 + 105 * ridge, ridge, 1);
    },
  },
  leaves: {
    tile: 1, bump: 3,
    fn(u, v) {
      const n = fbm(u, v, 16, 4);
      const fine = noise(u * 96, v * 96, 96);
      return grey(150 + 70 * n + 35 * fine, fine * 0.7 + n * 0.3, 0.85);
    },
  },
};

const cache = {};

function build(name) {
  const def = SURFACES[name];
  const size = 512;
  const n = size * size;
  const height = new Float32Array(n);
  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
  };
  const colorC = makeCanvas();
  const normalC = makeCanvas();
  const roughC = makeCanvas();
  const colorImg = colorC.getContext('2d').createImageData(size, size);
  const normalImg = normalC.getContext('2d').createImageData(size, size);
  const roughImg = roughC.getContext('2d').createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const [r, g, b, h, rough] = def.fn(x / size, y / size);
      colorImg.data.set([r, g, b, 255], i * 4);
      const rg = rough * 255;
      roughImg.data.set([rg, rg, rg, 255], i * 4);
      height[i] = h;
    }
  }
  // Normals from the height field (wrapping at the edges so the texture still tiles).
  const strength = def.bump;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x + size - 1) % size)];
      const r = height[y * size + ((x + 1) % size)];
      const up = height[((y + size - 1) % size) * size + x];
      const dn = height[((y + 1) % size) * size + x];
      const nx = (l - r) * strength;
      const ny = (dn - up) * strength; // canvas rows run downward; normal maps want green = up
      const inv = 1 / Math.hypot(nx, ny, 1);
      normalImg.data.set([(nx * inv * 0.5 + 0.5) * 255, (ny * inv * 0.5 + 0.5) * 255, (inv * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
    }
  }
  colorC.getContext('2d').putImageData(colorImg, 0, 0);
  normalC.getContext('2d').putImageData(normalImg, 0, 0);
  roughC.getContext('2d').putImageData(roughImg, 0, 0);
  const tex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  return { map: tex(colorC, true), normalMap: tex(normalC, false), roughnessMap: tex(roughC, false) };
}

/**
 * A textured PBR material. `color` tints the texture. Meshes made with box() pick up the
 * surface's real-world scale automatically; pass `repeat` for geometry with plain 0..1 UVs.
 */
export function pbr(name, { color = 0xffffff, repeat, bump = 1, ...opts } = {}) {
  const set = (cache[name] ??= build(name));
  const maps = {};
  for (const key of ['map', 'normalMap', 'roughnessMap']) {
    maps[key] = set[key];
    if (repeat) {
      maps[key] = set[key].clone();
      maps[key].repeat.set(...(Array.isArray(repeat) ? repeat : [repeat, repeat]));
    }
  }
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, ...maps, ...opts });
  m.normalScale.setScalar(bump);
  if (!repeat) m.userData.tile = SURFACES[name].tile;
  return m;
}

/**
 * Rewrite a geometry's UVs so textures are laid out in metres rather than stretched per face:
 * each vertex is projected along its dominant normal axis.
 */
export function worldUV(geo, tile) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u;
    let v;
    if (ay >= ax && ay >= az) { u = pos.getX(i); v = -pos.getZ(i); }
    else if (ax >= az) { u = pos.getZ(i); v = pos.getY(i); }
    else { u = pos.getX(i); v = pos.getY(i); }
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
  return geo;
}
