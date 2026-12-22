// Character, car and prop builders (smooth, high-segment geometry).
import * as THREE from 'three';
import { pbr, worldUV } from './textures.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import benFaceUrl from './assets/ben-face.jpg';
import { addSway } from './wind.js';
import { mergeMeshes } from './batch.js';

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
}

function shadowed(m) {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A box with softly rounded edges. */
export function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const r = Math.min(0.05, Math.min(w, h, d) * 0.3);
  const geo = r > 0.004 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d);
  if (material.userData?.tile) worldUV(geo, material.userData.tile); // lay textures out in metres
  const m = shadowed(new THREE.Mesh(geo, material));
  m.position.set(x, y, z);
  m.userData.size = [w, h, d];
  return m;
}

export function cyl(rt, rb, h, material, x = 0, y = 0, z = 0, seg = 32) {
  const m = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, Math.max(seg, 24)), material));
  m.position.set(x, y, z);
  return m;
}

function ball(r, material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 36, 28), material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  return m;
}

function capsule(r, len, material, x = 0, y = 0, z = 0) {
  const m = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 10, 24), material));
  m.position.set(x, y, z);
  return m;
}

/** An organic lumpy sphere (foliage, bags). */
function blob(r, material, lump = 0.12, seed = 1) {
  let geo = new THREE.IcosahedronGeometry(r, 4);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n = Math.sin((x * 3.1) / r + seed) * Math.cos((y * 2.7) / r + seed * 1.7) * Math.sin((z * 3.4) / r + seed * 0.6)
      + 0.5 * Math.sin((x * 6.3) / r + seed * 2.1) * Math.sin((z * 5.9) / r - seed);
    const k = 1 + n * lump;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return shadowed(new THREE.Mesh(geo, material));
}

// A limb hangs from a pivot at its joint so it can swing.
function limbPivot(x, y) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  return pivot;
}

// ---------------- Photo-mapped head (Ben) ----------------
const HEAD_R = 0.185; // half-width of the head
const HEAD_SY = 1.36; // height stretch
const HEAD_SZ = 1.1;
const HEAD_NARROW = 0.88;

// Where the face sits in the reference photo (pixels), tuned by eye.
const FACE = {
  cx: 282, cy: 345, // photo point that lands on the center of the head
  pxWide: 500, // photo pixels spanning the full head width
  rot: 0.075, // levels the slight head tilt
  mask: { x: 0.5, y: 0.47, rx: 0.37, ry: 0.42, soft: 0.78 }, // in canvas fractions
  skinAt: [[225, 440], [330, 245], [345, 430]],
  hairAt: [[300, 105], [240, 115], [370, 110]],
};

/** Planar front projection: head-space x,y -> photo UV. */
function projectFaceUV(geo) {
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) < -0.012) {
      // Behind the ears: plain skin from the edge of the picture, at the same height, so the
      // shading on the jaw carries round without a seam.
      uv[i * 2] = p.getX(i) < 0 ? 0.01 : 0.99;
      uv[i * 2 + 1] = THREE.MathUtils.clamp(p.getY(i) / (2 * HEAD_R * HEAD_SY) + 0.5, 0.01, 0.99);
    } else {
      uv[i * 2] = THREE.MathUtils.clamp(p.getX(i) / (2 * HEAD_R) + 0.5, 0.01, 0.99);
      uv[i * 2 + 1] = THREE.MathUtils.clamp(p.getY(i) / (2 * HEAD_R * HEAD_SY) + 0.5, 0.01, 0.99);
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function buildFaceTexture(img) {
  const W = 1024;
  const H = Math.round(W * HEAD_SY);
  const src = document.createElement('canvas');
  src.width = img.width;
  src.height = img.height;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(img, 0, 0);
  const sample = (pts) => {
    const acc = [0, 0, 0];
    for (const [x, y] of pts) {
      const d = sctx.getImageData(x - 6, y - 6, 12, 12).data;
      for (let i = 0; i < d.length; i += 4) { acc[0] += d[i]; acc[1] += d[i + 1]; acc[2] += d[i + 2]; }
    }
    const n = pts.length * 144 * 255;
    return acc.map((v) => v / n);
  };
  const skin = sample(FACE.skinAt);
  const hair = sample(FACE.hairAt);

  // Face layer: photo placed on the head, with a soft elliptical mask.
  const face = document.createElement('canvas');
  face.width = W;
  face.height = H;
  const f = face.getContext('2d');
  const s = W / FACE.pxWide;
  f.translate(W / 2, H / 2);
  f.rotate(FACE.rot);
  f.scale(s, s);
  f.translate(-FACE.cx, -FACE.cy);
  f.drawImage(img, 0, 0);
  f.setTransform(1, 0, 0, 1, 0, 0);
  f.globalCompositeOperation = 'destination-in';
  const m = FACE.mask;
  f.translate(m.x * W, m.y * H);
  f.scale(m.rx * W, m.ry * H);
  const g = f.createRadialGradient(0, 0, m.soft, 0, 0, 1);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  f.fillStyle = g;
  f.fillRect(-20, -20, 40, 40);

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = `rgb(${skin.map((v) => Math.round(v * 255)).join(',')})`;
  ctx.fillRect(0, 0, W, H);
  // Stubble carries on round the jaw, past the edge of the photo.
  const stubble = ctx.createLinearGradient(0, H * 0.56, 0, H * 0.82);
  const dark = hair.map((v) => Math.round(v * 200)).join(',');
  stubble.addColorStop(0, `rgba(${dark},0)`);
  stubble.addColorStop(1, `rgba(${dark},0.3)`);
  ctx.fillStyle = stubble;
  ctx.fillRect(0, H * 0.56, W, H * 0.44);
  ctx.drawImage(face, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, skin, hair };
}

const smooth = THREE.MathUtils.smoothstep;

/**
 * Shapes a point on the head's base sphere into a skull: fuller cranium, narrower jaw, and
 * (when `face` is set) the relief of a face. The features sit where the photo puts them, so
 * the projected picture and the geometry agree: brow, eye sockets, nose, cheeks, lips, chin.
 */
function sculptHead(x, y0, z0, face = true) {
  const y = y0 * HEAD_SY;
  let z = z0 * HEAD_SZ;
  const t = y / (HEAD_R * HEAD_SY);
  x *= HEAD_NARROW; // a skull is deeper than it is wide
  if (t < 0) {
    // Cheeks stay wide, then the jaw tapers to the chin.
    x *= 1 - 0.3 * Math.pow(-t, 2.2);
    z *= 1 - 0.06 * Math.pow(-t, 1.6);
  }
  if (z > 0) z *= 0.93;
  // Under the jaw the head tucks in towards the throat. The back is left alone: the skull's
  // own curve runs down from the crown, round the occiput and into the nape.
  const back = smooth(-z, -0.03, 0.06);
  const tuck = smooth(-0.2 - y, 0, 0.05) * (1 - back);
  x *= 1 - 0.42 * tuck;
  z *= 1 - 0.5 * tuck;
  // A slight bulge at the back of the skull, above the nape.
  if (z < 0) z -= 0.012 * Math.exp(-(((y - 0.02) / 0.09) ** 2)) * smooth(-z, 0.04, 0.14);
  if (face && z > 0) {
    const ax = Math.abs(x);
    const g = (cx, cy, rx, ry) => Math.exp(-(((ax - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
    let dz = 0;
    // Nose: a bridge that grows from the brow down to the tip, plus the tip and nostrils
    const along = smooth(y, -0.078, -0.056) * (1 - smooth(y, 0.028, 0.055));
    dz += Math.exp(-((x / 0.017) ** 2)) * (0.007 + 0.024 * THREE.MathUtils.clamp((0.04 - y) / 0.09, 0, 1)) * along;
    dz += 0.013 * Math.exp(-((x / 0.023) ** 2) - ((y + 0.052) / 0.017) ** 2);
    dz += 0.007 * g(0.021, -0.06, 0.012, 0.011);
    // Brow ridge and eye sockets
    dz += 0.009 * Math.exp(-(((y - 0.043) / 0.015) ** 2)) * (1 - smooth(ax, 0.08, 0.125));
    dz -= 0.011 * g(0.063, 0.012, 0.028, 0.015);
    // Cheeks, lips, chin
    dz += 0.007 * g(0.08, -0.045, 0.04, 0.035);
    dz += 0.009 * Math.exp(-((x / 0.045) ** 2) - ((y + 0.122) / 0.016) ** 2);
    dz += 0.013 * Math.exp(-((x / 0.04) ** 2) - ((y + 0.195) / 0.03) ** 2);
    z += dz * smooth(z, 0, 0.05);
  }
  return [x, y, z];
}

/** Height of the hairline at an angle round the head (0 = straight ahead, pi = the back). */
const HAIRLINE = [[0, 0.172], [0.7, 0.168], [1.0, 0.09], [1.18, -0.02], [1.32, -0.02], [1.42, 0.045], [1.8, 0.045], [2.0, -0.06], [2.35, -0.115], [2.8, -0.15], [3.2, -0.158]];
function hairlineAt(angle) {
  const a = Math.abs(angle);
  for (let i = 1; i < HAIRLINE.length; i++) {
    if (a <= HAIRLINE[i][0]) {
      const [a0, y0] = HAIRLINE[i - 1];
      const [a1, y1] = HAIRLINE[i];
      return y0 + (y1 - y0) * ((a - a0) / (a1 - a0));
    }
  }
  return -0.158;
}

/** Short cropped hair: a cap that follows the skull and thins to nothing at the hairline. */
function makeHairCap(hairMat) {
  const geo = new THREE.SphereGeometry(HEAD_R, 128, 96);
  const p = geo.attributes.position;
  const above = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = sculptHead(p.getX(i), p.getY(i), p.getZ(i), false);
    const angle = Math.atan2(x, z);
    const nape = smooth(Math.abs(angle), 1.9, 2.5); // the neckline is the most ragged part
    const fray = (Math.sin(angle * 37) * 0.004 + Math.sin(angle * 91 + 1.3) * 0.003) * (1 + 1.6 * nape);
    const d = y - hairlineAt(angle) - fray;
    above[i] = d;
    const tuft = Math.sin(x * 190 + y * 70) * Math.sin(z * 170 - y * 110) * 0.0025;
    const lift = (0.003 + 0.012 * smooth(d, 0, 0.06)) + tuft * smooth(d, 0.01, 0.05);
    const len = Math.hypot(x, y * 0.7, z) || 1;
    p.setXYZ(i, x + (x / len) * lift, y + ((y * 0.7) / len) * lift, z + (z / len) * lift);
  }
  const src = geo.index.array;
  const keep = [];
  for (let i = 0; i < src.length; i += 3) {
    if (above[src[i]] + above[src[i + 1]] + above[src[i + 2]] > 0) keep.push(src[i], src[i + 1], src[i + 2]);
  }
  geo.setIndex(keep);
  geo.computeVertexNormals();

  // Fine strands, as both colour variation and relief.
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c9c9c9';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 110 + Math.floor(Math.random() * 145);
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.lineWidth = 0.6 + Math.random() * 1.2;
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 7, y + 6 + Math.random() * 12);
    ctx.stroke();
  }
  const strands = new THREE.CanvasTexture(c);
  strands.wrapS = strands.wrapT = THREE.RepeatWrapping;
  strands.repeat.set(7, 4);
  strands.colorSpace = THREE.SRGBColorSpace;
  hairMat.map = strands;
  hairMat.bumpMap = strands;
  hairMat.bumpScale = 1.4;
  hairMat.roughness = 0.82;
  hairMat.needsUpdate = true;
  const cap = new THREE.Mesh(geo, hairMat);
  cap.castShadow = true;
  return cap;
}

/** An ear: outer rim, the hollow inside it, and a lobe. `side` is -1 or 1. */
function makeEar(skinMat, side) {
  const ear = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0095, 12, 28), skinMat);
  rim.scale.set(0.82, 1.3, 1);
  rim.rotation.y = Math.PI / 2;
  ear.add(rim);
  const back = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 16), skinMat);
  back.scale.set(0.28, 1.25, 0.8);
  back.position.x = -side * 0.006;
  ear.add(back);
  const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshStandardMaterial({ color: 0x6b3f33, roughness: 0.9 }));
  hollow.scale.set(0.3, 1.1, 0.8);
  hollow.position.set(side * 0.003, 0.002, 0.006);
  ear.add(hollow);
  const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 12), skinMat);
  lobe.scale.set(0.6, 1, 0.9);
  lobe.position.set(0, -0.04, 0.004);
  ear.add(lobe);
  ear.position.set(side * (HEAD_R * HEAD_NARROW + 0.002), -0.012, -0.012);
  ear.rotation.y = side * 0.42; // flares out towards the back
  ear.rotation.z = -side * 0.08;
  ear.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return ear;
}

function makePhotoHead(skinMat, hairMat) {
  const head = new THREE.Group();
  const faceMat = new THREE.MeshStandardMaterial({ color: skinMat.color.clone(), roughness: 0.62 });

  const geo = new THREE.SphereGeometry(HEAD_R, 192, 144);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = sculptHead(p.getX(i), p.getY(i), p.getZ(i));
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  projectFaceUV(geo);
  const skull = new THREE.Mesh(geo, faceMat);
  skull.castShadow = true;
  head.add(skull);

  head.add(makeEar(skinMat, -1), makeEar(skinMat, 1));
  head.add(makeHairCap(hairMat));

  const img = new Image();
  img.onload = () => {
    const { tex, skin, hair } = buildFaceTexture(img);
    faceMat.map = tex;
    faceMat.color.set(0xffffff);
    faceMat.needsUpdate = true;
    skinMat.color.setRGB(skin[0], skin[1], skin[2], THREE.SRGBColorSpace);
    // The strand texture darkens the hair, so the base colour is lifted to compensate.
    hairMat.color.setRGB(Math.min(1, hair[0] * 1.35), Math.min(1, hair[1] * 1.35), Math.min(1, hair[2] * 1.35), THREE.SRGBColorSpace);
  };
  img.src = benFaceUrl;
  return head;
}

// ---------------- Generic head (parents, townsfolk) ----------------
/**
 * A head sculpted out of a sphere: narrower than it is deep, a tapering jaw and chin, cheekbones,
 * a brow ridge over sunken eye sockets, and a nose. Shared by every townsperson.
 */
let sculptedHeadGeo = null;
function headGeometry() {
  if (sculptedHeadGeo) return sculptedHeadGeo;
  let geo = new THREE.SphereGeometry(0.2, 72, 56);
  const p = geo.attributes.position;
  const g2 = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
  const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 0.9;
    let y = p.getY(i) * 1.12;
    let z = p.getZ(i) * 1.04;
    // Jaw and chin: narrower and shallower toward the bottom, more so at the back.
    const low = sstep(0.0, -0.22, y);
    x *= 1 - 0.24 * low;
    z *= z > 0 ? 1 - 0.1 * low : 1 - 0.4 * low;
    if (z > 0) {
      const front = sstep(0.05, 0.17, z);
      z += front * (
        0.016 * g2(x, y, 0, -0.19, 0.05, 0.035) // chin
        + 0.008 * (g2(x, y, 0.1, -0.035, 0.04, 0.035) + g2(x, y, -0.1, -0.035, 0.04, 0.035)) // cheekbones
        - 0.017 * (g2(x, y, 0.072, 0.03, 0.034, 0.024) + g2(x, y, -0.072, 0.03, 0.034, 0.024)) // eye sockets
        + 0.009 * (g2(x, y, 0.068, 0.077, 0.045, 0.014) + g2(x, y, -0.068, 0.077, 0.045, 0.014)) // brow ridge
        + g2(x, 0, 0, 0, 0.019, 1) * (0.012 + 0.036 * sstep(0.05, -0.035, y)) * sstep(-0.068, -0.04, y) * sstep(0.075, 0.03, y) // nose
        + 0.011 * (g2(x, y, 0.024, -0.05, 0.012, 0.012) + g2(x, y, -0.024, -0.05, 0.012, 0.012)) // nostrils
        + 0.008 * g2(x, y, 0, -0.087, 0.03, 0.01) + 0.007 * g2(x, y, 0, -0.11, 0.028, 0.012) // lips
        - 0.004 * g2(x, y, 0, -0.098, 0.03, 0.004) // the line of the mouth
      );
    } else {
      z -= 0.012 * g2(x, y, 0, 0.06, 0.12, 0.09); // the back of the skull
    }
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  sculptedHeadGeo = geo;
  return geo;
}

function makeSimpleHead(o, skin, hair) {
  const head = new THREE.Group();
  if (!o.anime) return makeSculptedHead(o, skin, hair, head);
  head.add(ball(0.2, skin, 0, 0, 0, 1, 1.13, 1.05));
  head.add(ball(0.045, skin, -0.2, 0, 0, 0.6, 1, 1));
  head.add(ball(0.045, skin, 0.2, 0, 0, 0.6, 1, 1));

  const white = mat(0xffffff, { roughness: 0.3 });
  const iris = mat(o.eyes ?? 0x3a6ea8, { roughness: 0.2 });
  const pupil = mat(0x111111, { roughness: 0.2 });
  const browMat = mat(o.brow ?? o.hair ?? 0x6b5035);
  if (o.anime) {
    // Anime styling: huge glossy eyes with highlights, a tiny nose and mouth, and a blush.
    const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const blush = mat(0xff8fa8, { roughness: 1, transparent: true, opacity: 0.55 });
    for (const sx of [-1, 1]) {
      head.add(ball(0.05, white, sx * 0.082, 0.015, 0.168, 0.95, 1.25, 0.6));
      head.add(ball(0.036, iris, sx * 0.082, 0.012, 0.186, 0.95, 1.3, 0.55));
      head.add(ball(0.018, pupil, sx * 0.082, 0.008, 0.2, 1, 1.4, 0.5));
      head.add(ball(0.011, shine, sx * 0.082 + 0.014, 0.036, 0.206));
      head.add(ball(0.006, shine, sx * 0.082 - 0.012, -0.012, 0.207));
      const lash = capsule(0.006, 0.085, pupil, sx * 0.082, 0.078, 0.188);
      lash.rotation.z = Math.PI / 2 - sx * 0.18;
      head.add(lash);
      head.add(ball(0.03, blush, sx * 0.125, -0.05, 0.158, 1.2, 0.6, 0.4));
    }
    head.add(ball(0.012, skin, 0, -0.035, 0.208));
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 10, 20, Math.PI), mat(0xb8455a));
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.082, 0.19);
    head.add(smile);
  } else {
    for (const sx of [-1, 1]) {
      head.add(ball(0.034, white, sx * 0.075, 0.03, 0.185, 1, 0.8, 0.6));
      head.add(ball(0.019, iris, sx * 0.075, 0.03, 0.203));
      head.add(ball(0.009, pupil, sx * 0.075, 0.03, 0.218));
      const brow = capsule(0.011, 0.085, browMat, sx * 0.078, 0.085, 0.197);
      brow.rotation.z = Math.PI / 2 + sx * 0.12;
      head.add(brow);
    }
    head.add(ball(0.035, skin, 0, -0.02, 0.215, 1, 1.15, 1));
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.011, 12, 28, Math.PI), mat(0x8a3b3b));
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.08, 0.188);
    head.add(smile);
  }

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.212, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.5), hair);
  cap.scale.set(1.03, 1.18, 1.08);
  cap.castShadow = true;
  if (o.hairStyle === 'receding') {
    cap.rotation.x = -0.75;
    cap.position.set(0, -0.02, -0.02);
  } else {
    cap.rotation.x = -0.32;
    cap.position.set(0, 0.02, -0.01);
  }
  head.add(cap);
  if (o.hairStyle === 'long' || o.hairStyle === 'twintails') {
    const back = capsule(0.19, 0.62, hair, 0, -0.2, -0.1);
    back.scale.set(1.12, 1, 0.55);
    head.add(back);
  }
  if (o.hairStyle === 'bun') head.add(ball(0.09, hair, 0, 0.16, -0.2));
  if (o.anime) {
    // Spiky bangs across the forehead, side locks framing the face, and one stray strand on top.
    for (let i = -3; i <= 3; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.15, 10), hair);
      spike.position.set(i * 0.045, 0.125 - Math.abs(i) * 0.008, 0.185 - Math.abs(i) * 0.012);
      spike.rotation.set(Math.PI + 0.22, 0, i * 0.07);
      head.add(spike);
    }
    for (const sx of [-1, 1]) {
      const lock = capsule(0.032, 0.26, hair, sx * 0.19, -0.08, 0.07);
      lock.rotation.z = sx * 0.08;
      head.add(lock);
    }
    const ahoge = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.14, 8), hair);
    ahoge.position.set(0.02, 0.29, 0);
    ahoge.rotation.z = -0.5;
    head.add(ahoge);
  }
  if (o.hairStyle === 'twintails') {
    const tie = mat(o.ribbon ?? 0xffffff, { roughness: 0.6 });
    for (const sx of [-1, 1]) {
      head.add(ball(0.045, tie, sx * 0.21, 0.13, -0.06));
      const tail = capsule(0.07, 0.62, hair, sx * 0.3, -0.2, -0.08);
      tail.rotation.z = sx * 0.22;
      tail.scale.set(1, 1, 0.8);
      head.add(tail);
    }
  }
  if (o.mustache) {
    const ms = capsule(0.018, 0.13, hair, 0, -0.05, 0.208);
    ms.rotation.z = Math.PI / 2;
    head.add(ms);
  }
  if (o.glasses) {
    const fr = mat(0x222222, { roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.007, 10, 28), fr);
      ring.position.set(sx * 0.075, 0.03, 0.215);
      head.add(ring);
    }
    const bridge = capsule(0.006, 0.07, fr, 0, 0.035, 0.215);
    bridge.rotation.z = Math.PI / 2;
    head.add(bridge);
  }
  return head;
}

/** A realistic townsperson's head: sculpted skull, eyes under lids, lips, ears and hair. */
function makeSculptedHead(o, skin, hair, head) {
  head.add(shadowed(new THREE.Mesh(headGeometry(), skin)));
  for (const sx of [-1, 1]) {
    const ear = ball(0.045, skin, sx * 0.172, 0.005, -0.012, 0.32, 1.05, 0.68);
    ear.rotation.y = sx * 0.35;
    head.add(ear);
  }
  const white = mat(0xf4f1ea, { roughness: 0.25 });
  const iris = mat(o.eyes ?? 0x4a6e8a, { roughness: 0.15 });
  const pupil = mat(0x0c0c0c, { roughness: 0.1 });
  const lash = mat(0x1a1410, { roughness: 0.8 });
  const brow = mat(o.brow ?? o.hair ?? 0x5b4530, { roughness: 1 });
  const c = new THREE.Color(o.skin ?? 0xf1c9a5).lerp(new THREE.Color(0xa24f55), 0.42);
  const lip = mat(c.getHex(), { roughness: 0.45 });
  for (const sx of [-1, 1]) {
    const ex = sx * 0.07;
    head.add(ball(0.025, white, ex, 0.029, 0.17, 1.1, 0.82, 0.7));
    head.add(ball(0.0125, iris, ex, 0.029, 0.184, 1, 1, 0.5));
    head.add(ball(0.0058, pupil, ex, 0.029, 0.1885, 1, 1, 0.4));
    // Upper and lower lids give the eye its almond shape.
    const lid = ball(0.027, skin, ex, 0.04, 0.171, 1.12, 0.52, 0.74);
    lid.rotation.x = -0.25;
    head.add(lid, ball(0.025, skin, ex, 0.013, 0.17, 1.08, 0.36, 0.7));
    const l = capsule(0.0032, 0.05, lash, ex, 0.04, 0.19);
    l.rotation.z = Math.PI / 2;
    head.add(l);
    const b = capsule(0.0075, 0.068, brow, sx * 0.066, 0.079, 0.198);
    b.rotation.z = Math.PI / 2 + sx * 0.1;
    b.scale.z = 0.6;
    head.add(b);
  }
  head.add(ball(0.03, lip, 0, -0.088, 0.199, 1.12, 0.24, 0.33), ball(0.028, lip, 0, -0.104, 0.197, 1.02, 0.3, 0.36));

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.212, 64, 32, 0, Math.PI * 2, 0, Math.PI * 0.5), hair);
  cap.scale.set(0.93, 1.16, 1.08);
  cap.castShadow = true;
  if (o.hairStyle === 'receding') {
    cap.rotation.x = -0.8;
    cap.position.set(0, -0.02, -0.03);
  } else {
    cap.rotation.x = -0.36;
    cap.position.set(0, 0.025, -0.012);
  }
  head.add(cap);
  // Hair over the temples and down the back of the head, behind the ears.
  if (o.hairStyle !== 'receding') {
    for (const sx of [-1, 1]) head.add(ball(0.07, hair, sx * 0.15, 0.06, -0.04, 0.45, 0.9, 1.25));
  }
  head.add(ball(0.17, hair, 0, 0.0, -0.065, 1.0, 1.0, 0.75));
  if (o.hairStyle === 'long') {
    const back = capsule(0.17, 0.6, hair, 0, -0.2, -0.1);
    back.scale.set(1.1, 1, 0.55);
    head.add(back);
  }
  if (o.hairStyle === 'bun') head.add(ball(0.085, hair, 0, 0.16, -0.2));
  if (o.mustache) {
    const ms = capsule(0.016, 0.12, hair, 0, -0.07, 0.212);
    ms.rotation.z = Math.PI / 2;
    ms.scale.z = 0.6;
    head.add(ms);
  }
  if (o.glasses) {
    const fr = mat(0x222222, { roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.005, 10, 32), fr);
      ring.position.set(sx * 0.07, 0.03, 0.222);
      head.add(ring);
      const arm = capsule(0.004, 0.2, fr, sx * 0.165, 0.035, 0.12);
      arm.rotation.x = Math.PI / 2;
      head.add(arm);
    }
    const bridge = capsule(0.005, 0.04, fr, 0, 0.04, 0.232);
    bridge.rotation.z = Math.PI / 2;
    head.add(bridge);
  }
  return head;
}

/** A tapered limb segment hanging down from its origin, with rounded joints at both ends. */
function segment(rTop, rBot, len, material) {
  const g = new THREE.Group();
  const shaft = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, 28, 1, true), material));
  shaft.position.y = -len / 2;
  g.add(shaft, ball(rTop, material, 0, 0, 0), ball(rBot, material, 0, -len, 0));
  return g;
}

/** A hand: palm, four slightly curled fingers and a thumb, merged into one mesh per side. */
const handGeos = {};
function handGeometry(side) {
  if (handGeos[side]) return handGeos[side];
  const parts = [];
  const add = (geo, x, y, z, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(sx, sy, sz));
    parts.push(geo.applyMatrix4(m));
  };
  add(new THREE.SphereGeometry(0.04, 24, 18), 0, -0.042, 0, 0, 0, 0.55, 1.08, 0.95); // palm
  // Fingers hang from the knuckles in a gentle curl, the middle one longest.
  [[-0.024, 0.06], [-0.008, 0.066], [0.008, 0.063], [0.023, 0.052]].forEach(([z, len], i) => {
    const r = i === 3 ? 0.0075 : 0.0085;
    add(new THREE.CapsuleGeometry(r, len - 2 * r, 6, 12), 0, -0.083 - len / 2 + 0.006, z * 1.0, 0.12, 0);
    add(new THREE.CapsuleGeometry(r * 0.95, 0.018, 6, 12), 0.006, -0.083 - len + 0.004, z, 0.6, 0);
  });
  add(new THREE.CapsuleGeometry(0.0105, 0.04, 6, 12), side * -0.004, -0.06, 0.036, -0.75, side * 0.25); // thumb
  const merged = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }), false);
  for (const g of parts) g.dispose();
  handGeos[side] = merged;
  return merged;
}
function makeHand(skin, side) {
  const g = new THREE.Group();
  g.add(shadowed(new THREE.Mesh(handGeometry(side), skin)));
  return g;
}

let soleMat; // one dark rubber material shared by every shoe
function makeShoe(upper) {
  soleMat ??= mat(0x2a2725, { roughness: 0.9 });
  const g = new THREE.Group();
  g.add(ball(0.05, soleMat, 0, 0.017, 0.045, 0.92, 0.34, 2.7)); // rounded rubber sole
  g.add(ball(0.05, upper, 0, 0.05, 0.085, 0.95, 0.72, 1.9)); // toe box
  g.add(ball(0.052, upper, 0, 0.065, -0.03, 0.95, 1.0, 1.15)); // heel
  return g;
}

/**
 * Humanoid, about 1.8 m tall, facing +Z. Options:
 *  skin, shirt, pants, shoes, hair, eyes,
 *  hairStyle: 'short' | 'long' | 'bun' | 'receding'
 *  mustache, glasses, belly, dress (color), width, shortSleeves, photoHead
 */
export function makeHumanoid(o = {}) {
  const skin = mat(o.skin ?? 0xf1c9a5, { roughness: 0.58 });
  // Cloth is not quite fully rough: a faint sheen lets lamps, headlights and sunsets read on it.
  const shirt = pbr('fabric', { color: o.shirt ?? 0x3b4045, repeat: [10, 10], bump: 0.6, roughness: 0.82 });
  const pants = pbr('fabric', { color: o.pants ?? 0x3d5a80, repeat: [8, 8], bump: 0.9, roughness: 0.85 });
  const shoes = mat(o.shoes ?? 0x2b2b2e, { roughness: 0.6 });
  const hair = mat(o.hair ?? 0x8a6a45, { roughness: 1 });
  const w = o.width ?? 1;

  const g = new THREE.Group();
  const hipY = 0.92;
  const thighLen = 0.44;
  const shinLen = 0.42;

  // Legs: hip pivot -> thigh -> knee pivot -> shin -> shoe
  const mkLeg = (x) => {
    const hip = limbPivot(x, hipY);
    hip.add(segment(0.1 * w, 0.07, thighLen, pants));
    const knee = new THREE.Group();
    knee.position.y = -thighLen;
    knee.add(segment(0.068, 0.05, shinLen, pants));
    const shoe = makeShoe(shoes);
    shoe.position.y = -shinLen - 0.06;
    knee.add(shoe);
    hip.add(knee);
    return { hip, knee };
  };
  const L = mkLeg(-0.098 * w);
  const R = mkLeg(0.098 * w);
  g.add(L.hip, R.hip);
  g.add(ball(0.16, pants, 0, hipY + 0.02, 0, 1.2 * w, 0.72, 0.86 * w)); // pelvis

  if (o.dress) {
    const skirt = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.2 * w, 0.3 * w, 0.52, 40, 1, true), mat(o.dress, { side: THREE.DoubleSide })));
    skirt.position.set(0, hipY - 0.2, 0);
    g.add(skirt);
  }

  // Torso: a lathed profile (hem, waist, chest, shoulders, neck hole), squashed front-to-back.
  const belly = o.belly ? 0.022 : 0;
  const profile = [
    // A straight hem, then waist and chest, then shoulders that slope up into the neck. The
    // top stays narrower than the arms' pivots, so the deltoids form the shoulder line.
    [0.15, 0.872], [0.168 + belly, 0.882], [0.172 + belly, 0.96], [0.166 + belly, 1.08], [0.172, 1.22],
    [0.18, 1.34], [0.176, 1.41], [0.158, 1.468], [0.112, 1.518], [0.066, 1.548],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const torsoGeo = new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(48), 64);
  torsoGeo.rotateY(Math.PI); // put the lathe seam at the back
  torsoGeo.scale(1.26 * w, 1, 0.8 * w);
  if (o.belly) {
    // Push the front of the waist out into a gut.
    const tp = torsoGeo.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const z = tp.getZ(i);
      if (z <= 0) continue;
      const k = Math.exp(-(((tp.getY(i) - 1.05) / 0.15) ** 2)) * Math.exp(-((tp.getX(i) / 0.2) ** 2));
      tp.setZ(i, z + 0.075 * k * (z / 0.15));
    }
    torsoGeo.computeVertexNormals();
  }
  const torso = shadowed(new THREE.Mesh(torsoGeo, shirt));
  g.add(torso);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.012, 12, 32), shirt);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.553;
  if (o.photoHead) {
    // Ben's neck is thicker and set further back, so his collar sits round it.
    // It is an oval that rests on the top of the shirt all the way round, back included.
    collar.scale.set(1.29, 1.1, 1.25);
    collar.position.set(0, 1.542, -0.004);
  }
  g.add(collar);
  // Shoulder slopes (the shirt over the trapezius), from the base of the neck out to each arm.
  for (const side of [-1, 1]) {
    const slope = ball(0.07, shirt, side * 0.14 * w, 1.452, -0.012, 1.75, 0.5, 1.0 * w);
    slope.rotation.z = -side * 0.24;
    g.add(slope);
  }

  // Arms: shoulder pivot -> upper arm -> elbow pivot -> forearm -> hand
  const shoulderY = 1.44;
  const upperLen = 0.3;
  const foreLen = 0.26;
  const mkArm = (side) => {
    const shoulder = limbPivot(side * 0.243 * w, shoulderY);
    shoulder.add(ball(0.069, shirt, -side * 0.008, 0.004, 0, 1, 0.96, 1)); // deltoid
    if (o.shortSleeves) {
      shoulder.add(segment(0.054, 0.046, upperLen, skin));
      // The sleeve hangs from the deltoid and flares a touch at its open end.
      const sleeve = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.068, 0.19, 28, 1, true), shirt));
      sleeve.position.y = -0.1;
      shoulder.add(sleeve);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0045, 8, 28), shirt);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.193;
      shoulder.add(cuff);
    } else {
      shoulder.add(segment(0.058, 0.05, upperLen, shirt));
    }
    const elbow = new THREE.Group();
    elbow.position.y = -upperLen;
    elbow.add(segment(o.shortSleeves ? 0.043 : 0.05, o.shortSleeves ? 0.031 : 0.04, foreLen, o.shortSleeves ? skin : shirt));
    const hand = makeHand(skin, side);
    hand.position.y = -foreLen;
    elbow.add(hand);
    elbow.rotation.x = -0.18;
    shoulder.add(elbow);
    shoulder.rotation.z = side * 0.07;
    return { shoulder, elbow };
  };
  const AL = mkArm(-1);
  const AR = mkArm(1);
  g.add(AL.shoulder, AR.shoulder);

  if (o.photoHead) {
    // Neck: widest at the collar, narrower under the skull, and leaning forward
    // the way a neck does, from between the shoulder blades up to the head.
    const neckProfile = [[0.058, -0.05], [0.06, 0], [0.058, 0.03], [0.0555, 0.065], [0.0555, 0.1], [0.057, 0.13]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const neckGeo = new THREE.LatheGeometry(new THREE.SplineCurve(neckProfile).getPoints(24), 40);
    neckGeo.scale(1, 1, 0.96);
    const neck = shadowed(new THREE.Mesh(neckGeo, skin));
    neck.position.set(0, 1.55, -0.007);
    neck.rotation.x = 0.11;
    g.add(neck);
  } else {
    g.add(cyl(0.05, 0.056, 0.12, skin, 0, 1.59, 0)); // neck
  }

  // Heads are modeled large and scaled down to a believable size.
  const HEAD_SCALE = o.photoHead ? 0.6 : 0.66;
  let head;
  if (o.photoHead) {
    head = makePhotoHead(skin, hair);
    head.position.set(0, 1.607 + HEAD_R * HEAD_SY * HEAD_SCALE * 0.92, 0.012);
  } else {
    head = mergeMeshes(makeSimpleHead(o, skin, hair)); // one mesh per material: a face is a lot of little parts
    head.position.set(0, 1.6 + 0.226 * HEAD_SCALE * 0.92, 0.005);
  }
  head.scale.setScalar(HEAD_SCALE);
  g.add(head);

  return {
    group: g, head, torso,
    legL: L.hip, legR: R.hip, kneeL: L.knee, kneeR: R.knee,
    armL: AL.shoulder, armR: AR.shoulder, elbowL: AL.elbow, elbowR: AR.elbow,
  };
}

export function makeBen() {
  // Face, skin tone and hair color come from the reference photo (src/assets/ben-face.jpg).
  return makeHumanoid({
    skin: 0xe9b79a,
    hair: 0x7a5a3a,
    shirt: 0x40464b,
    pants: 0x3b5578,
    belly: true,
    width: 1.06,
    shortSleeves: true,
    photoHead: true,
  });
}

export function animateWalk(h, t, amount) {
  const s = Math.sin(t) * 0.55 * amount;
  const c = Math.cos(t);
  h.legL.rotation.x = s;
  h.legR.rotation.x = -s;
  // Knees flex while the leg swings forward.
  h.kneeL.rotation.x = Math.max(0, -c) * 0.95 * amount;
  h.kneeR.rotation.x = Math.max(0, c) * 0.95 * amount;
  h.armL.rotation.x = -s * 0.75;
  h.armR.rotation.x = s * 0.75;
  h.elbowL.rotation.x = -0.18 - Math.max(0, s) * 0.7;
  h.elbowR.rotation.x = -0.18 - Math.max(0, -s) * 0.7;
}

/**
 * Blend the current pose toward a run cycle: long strides, high knees, heels kicking back,
 * elbows bent and pumping. `flail` (0..1) throws the arms overhead instead, for panicking.
 * Call after animateWalk; `amount` 0 leaves the walk untouched, 1 is a full run.
 */
export function animateRun(h, t, amount, flail = 0) {
  const k = amount;
  const blend = (joint, target) => { joint.rotation.x += (target - joint.rotation.x) * k; };
  const s = Math.sin(t);
  const c = Math.cos(t);
  // Each leg drives forward with the knee up, then trails behind with the heel kicked back.
  blend(h.legL, s * 0.95 - 0.15);
  blend(h.legR, -s * 0.95 - 0.15);
  blend(h.kneeL, 0.35 + Math.max(0, -c) * 1.55);
  blend(h.kneeR, 0.35 + Math.max(0, c) * 1.55);
  // Arms: elbows locked near 90 degrees, pumping opposite the legs.
  const pumpL = -s * 0.85 - 0.1;
  const pumpR = s * 0.85 - 0.1;
  const wave = Math.sin(t * 1.7);
  blend(h.armL, pumpL + (-2.75 + wave * 0.25 - pumpL) * flail);
  blend(h.armR, pumpR + (-2.75 - wave * 0.25 - pumpR) * flail);
  blend(h.elbowL, -1.5 + 1.15 * flail);
  blend(h.elbowR, -1.5 + 1.15 * flail);
  h.head.rotation.x = (0.1 + Math.abs(s) * 0.06 - 0.3 * flail) * k;
}

// ---------------- Blue sedan ----------------
function plateTexture(text) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#f4f2ea';
  x.fillRect(0, 0, 256, 128);
  x.strokeStyle = '#1d3d8f';
  x.lineWidth = 8;
  x.strokeRect(6, 6, 244, 116);
  x.fillStyle = '#1d3d8f';
  x.font = 'bold 22px Arial';
  x.textAlign = 'center';
  x.fillText('LAKESIDE', 128, 34);
  x.fillStyle = '#1a1a1a';
  x.font = '900 56px "Arial Black", Arial';
  x.fillText(text, 128, 98);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- The sedan's body is lofted: a rounded cross-section swept from the rear bumper to the
// nose, so it reads as one smooth pressed-steel shell instead of stacked boxes. ----
const CAR_L = 2.27; // half length
const WHEEL_Z = 1.42;
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Height of the top of the lower body (bonnet, waist, boot lid) along the car. */
function carTop(z) {
  if (z > 0.95) { const t = (z - 0.95) / (CAR_L - 0.95); return 0.955 - 0.1 * t * t - 0.07 * smoothstep(0.75, 1, t); }
  if (z < -1.72) { const t = (-1.72 - z) / (CAR_L - 1.72); return 0.975 - 0.07 * t * t; }
  return 0.955 + 0.02 * smoothstep(0.95, -1.72, z);
}
/** Bottom of the body: the sills, cut up into round arches over the wheels. */
function carBottom(z) {
  let y = 0.33 + 0.08 * smoothstep(CAR_L - 0.45, CAR_L, Math.abs(z)); // bumpers tuck up at the ends
  for (const wz of [WHEEL_Z, -WHEEL_Z]) {
    const d = z - wz;
    const R = 0.43;
    if (Math.abs(d) < R) y = Math.max(y, 0.37 + Math.sqrt(R * R - d * d));
  }
  return y;
}
const CAR_N = 3.2; // squareness of the cross-section
/** Plan-view rounding at the ends: 1 along the middle, closing to 0 at the bumpers. */
function carEnd(z) {
  const r = 0.34;
  const u = (Math.abs(z) - (CAR_L - r)) / r;
  return u <= 0 ? 1 : Math.pow(Math.max(0, 1 - u ** 3), 1 / 3);
}
const carHalfW = (z) => 0.935 * (1 - 0.05 * (z / CAR_L) ** 4);
/** The lower body's half width at height y, at station z (0 outside it). */
function carSideX(z, y) {
  const e = carEnd(z);
  const yb = carBottom(z);
  const yt = carTop(z);
  const mid = (yb + yt) / 2;
  const h = ((yt - yb) / 2) * (0.25 + 0.75 * e);
  const k = Math.abs(y - mid) / h;
  if (k >= 1) return 0;
  return carHalfW(z) * e * Math.pow(1 - k ** CAR_N, 1 / CAR_N);
}
/** z of the body's surface at (x, y), searching in from one end. */
function carSurfaceZ(x, y, front) {
  for (let z = CAR_L; z > 0; z -= 0.004) {
    const zz = front ? z : -z;
    if (carSideX(zz, y) >= Math.abs(x)) return zz;
  }
  return front ? 0 : 0;
}
/** Roof line of the glasshouse: windscreen, roof, rear screen. */
function cabinTop(z) {
  if (z > 0.3) return 1.5 - (1.5 - 0.93) * smoothstep(0.3, 1.0, z) ** 0.85;
  if (z < -1.0) return 1.5 - (1.5 - 0.96) * smoothstep(-1.0, -1.76, z) ** 0.9;
  return 1.5 + 0.015 * Math.sin(((z + 1.0) / 1.3) * Math.PI);
}

/**
 * How high a sedan's top is at a point in its own frame (side across, along nose-to-tail),
 * for standing on: bonnet, roof or boot lid. 0 off the car.
 */
export function carRoofAt(side, along) {
  if (Math.abs(along) > CAR_L || Math.abs(side) > carHalfW(along) * carEnd(along) - 0.08) return 0;
  const lower = carTop(along);
  return Math.abs(side) < 0.68 && along > -1.76 && along < 1.0 ? Math.max(lower, cabinTop(along)) : lower;
}

/** A ring loft: stations along z, each a closed ring from `ring(z, theta)`. */
function loft(zs, segs, ring) {
  const pos = [];
  const uv = [];
  const idx = [];
  zs.forEach((z, i) => {
    for (let j = 0; j <= segs; j++) {
      const p = ring(z, (j / segs) * Math.PI * 2);
      pos.push(p[0], p[1], z);
      uv.push(j / segs, i / (zs.length - 1));
    }
  });
  const row = segs + 1;
  for (let i = 0; i < zs.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * row + j;
      const b = a + row;
      idx.push(a, a + 1, b, b, a + 1, b + 1); // wound so the outside faces out
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // The seam: give both copies of each seam vertex the same normal.
  const n = geo.attributes.normal;
  for (let i = 0; i < zs.length; i++) {
    const a = i * row;
    const b = a + segs;
    const x = n.getX(a) + n.getX(b);
    const y = n.getY(a) + n.getY(b);
    const zz = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, zz) || 1;
    n.setXYZ(a, x / l, y / l, zz / l);
    n.setXYZ(b, x / l, y / l, zz / l);
  }
  return geo;
}
const superEllipse = (t, n) => [Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / n), Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** (2 / n)];

/** Stations along the car, close enough together to keep the arches round. */
function carStations() {
  const zs = [];
  for (let i = 0; i <= 160; i++) zs.push(-CAR_L + (i / 160) * 2 * CAR_L);
  return zs;
}

let carBodyGeo = null;
function lowerBodyGeo() {
  if (carBodyGeo) return carBodyGeo;
  carBodyGeo = loft(carStations(), 64, (z, t) => {
    const e = carEnd(z);
    const yb = carBottom(z);
    const yt = carTop(z);
    const mid = (yb + yt) / 2;
    const h = ((yt - yb) / 2) * (0.25 + 0.75 * e);
    const [cx, cy] = superEllipse(t, CAR_N);
    return [cx * carHalfW(z) * e, mid + cy * h];
  });
  return carBodyGeo;
}

/** Paint, glass, and the bits of paint (roof, pillars) in the glasshouse, as two geometries. */
let carCabinGeos = null;
function cabinGeos() {
  if (carCabinGeos) return carCabinGeos;
  const zs = [];
  for (let i = 0; i <= 70; i++) zs.push(-1.78 + (i / 70) * 2.8);
  const base = 0.86;
  const geo = loft(zs, 56, (z, t) => {
    const top = Math.max(base + 0.001, cabinTop(z));
    const [cx, cy] = superEllipse(t, 4);
    const k = (1 + cy) / 2; // 0 at the base, 1 on the roof
    const w = 0.745 + (0.6 - 0.745) * k; // tumblehome: the glass leans in toward the roof
    return [cx * w, base + (top - base) * k];
  });
  const pos = geo.attributes.position;
  const index = geo.index.array;
  const glass = [];
  const paint = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(pos, index[i]);
    b.fromBufferAttribute(pos, index[i + 1]);
    c.fromBufferAttribute(pos, index[i + 2]);
    nrm.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    const mx = (a.x + b.x + c.x) / 3;
    const my = (a.y + b.y + c.y) / 3;
    const mz = (a.z + b.z + c.z) / 3;
    const side = Math.abs(nrm.x);
    let isPaint = false;
    if (nrm.y > 0.86 && mz > -1.02 && mz < 0.34) isPaint = true; // roof
    if (side > 0.38 && nrm.z > 0.28) isPaint = true; // A pillars
    if (side > 0.38 && nrm.z < -0.3) isPaint = true; // C pillars
    if (side > 0.6 && mz > -0.36 && mz < -0.2) isPaint = true; // B pillars
    if (side > 0.5 && my > cabinTop(mz) - 0.06 && mz > -1.0 && mz < 0.3) isPaint = true; // roof rail
    if (my < carTop(mz) + 0.035) isPaint = true; // window seal along the waist
    (isPaint ? paint : glass).push(index[i], index[i + 1], index[i + 2]);
  }
  const split = (list) => {
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, geo.attributes[k]);
    g.setIndex(list);
    return g;
  };
  carCabinGeos = { glass: split(glass), paint: split(paint) };
  return carCabinGeos;
}

/** Panel gaps, the black sills and lower bumpers, painted onto the body's UV (around, along). */
let panelTex = null;
function carPanelTexture() {
  if (panelTex) return panelTex;
  const W = 1024;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, H);
  const v = (z) => ((z + CAR_L) / (2 * CAR_L)) * H; // texture row for a station
  // Around the ring: u 0 is the right side's middle, 0.25 the top, 0.5 the left side, 0.75 underneath.
  const sides = [[0, 0.13], [0.37, 0.63], [0.87, 1]];
  const line = (z, w = 3) => { for (const [a, b] of sides) { x.fillStyle = 'rgba(20,20,22,0.85)'; x.fillRect(a * W, v(z) - w / 2, (b - a) * W, w); } };
  // Door shut lines and the fuel flap
  for (const z of [0.97, -0.27, -1.3]) line(z);
  // Bonnet and boot lid shut lines across the top
  x.fillStyle = 'rgba(20,20,22,0.85)';
  x.fillRect(0.14 * W, v(1.96) - 1.5, 0.22 * W, 3);
  x.fillRect(0.14 * W, v(-1.86) - 1.5, 0.22 * W, 3);
  // A chrome waist strip just under the windows
  for (const [a, b] of [[0.105, 0.125], [0.375, 0.395]]) {
    x.fillStyle = 'rgba(235,235,240,1)';
    x.fillRect(a * W, v(-1.7), (b - a) * W, v(0.95) - v(-1.7));
  }
  // Black plastic sills, and the lower halves of both bumpers
  const g = x.createLinearGradient(0, 0, W, 0);
  x.fillStyle = 'rgba(28,28,30,1)';
  x.fillRect(0.66 * W, 0, 0.18 * W, H);
  x.fillRect(0.6 * W, 0, 0.3 * W, v(-CAR_L + 0.22));
  x.fillRect(0.6 * W, v(CAR_L - 0.2), 0.3 * W, H - v(CAR_L - 0.2));
  void g;
  panelTex = new THREE.CanvasTexture(c);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  panelTex.anisotropy = 8;
  return panelTex;
}

/** A tyre with a rounded shoulder and sidewall, and a five-spoke alloy. Axle along X. */
let tyreGeo = null;
function makeWheel(rubber, alloy, dark) {
  if (!tyreGeo) {
    const pts = [];
    const R = 0.36;
    const r = 0.225;
    const hw = 0.12;
    // Inner bead -> sidewall -> rounded shoulder -> tread -> back again (lathed about Y).
    for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push(new THREE.Vector2(r + (R - r - 0.05) * (i / 8), -hw + 0.01 * Math.sin(a))); }
    for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + (i / 10) * Math.PI / 2; pts.push(new THREE.Vector2(R - 0.05 + Math.cos(a) * 0.05, -hw + 0.05 + Math.sin(a) * 0.05)); }
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; pts.push(new THREE.Vector2(R - 0.05 + Math.cos(a) * 0.05, hw - 0.05 + Math.sin(a) * 0.05)); }
    for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector2(R - 0.05 - (R - r - 0.05) * (i / 8), hw));
    tyreGeo = new THREE.LatheGeometry(pts.reverse(), 56);
    tyreGeo.rotateZ(Math.PI / 2);
  }
  const wheel = new THREE.Group();
  wheel.add(shadowed(new THREE.Mesh(tyreGeo, rubber)));
  const dish = cyl(0.225, 0.225, 0.2, dark, 0, 0, 0, 40);
  dish.rotation.z = Math.PI / 2;
  wheel.add(dish);
  for (const sx of [-1, 1]) {
    const face = cyl(0.218, 0.2, 0.025, alloy, sx * 0.1, 0, 0, 40); // rim lip
    face.rotation.z = Math.PI / 2;
    wheel.add(face);
    for (let i = 0; i < 5; i++) {
      const sp = box(0.035, 0.19, 0.06, alloy, sx * 0.105, 0, 0);
      sp.geometry.translate(0, 0.095, 0);
      sp.rotation.x = (i / 5) * Math.PI * 2;
      wheel.add(sp);
    }
    const hub = cyl(0.055, 0.06, 0.03, alloy, sx * 0.11, 0, 0, 24);
    hub.rotation.z = Math.PI / 2;
    wheel.add(hub);
  }
  return wheel;
}

const carMatCache = {};
/**
 * A sedan. Front is +Z. `parked` cars share their materials (so they batch) and have their
 * lights off; Ben's car returns its light materials so they can be switched on at night.
 */
export function makeCar(color = 0x1f55b8, { parked = false, plate = 'BEN 39' } = {}) {
  const g = new THREE.Group();
  const shared = (key, make) => (parked ? (carMatCache[key] ??= make()) : make());
  const paint = shared(`paint${color}`, () => new THREE.MeshPhysicalMaterial({
    color, map: carPanelTexture(), roughness: 0.26, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.25,
  }));
  // Tinted glass you can see the seats through, with a strong sky reflection on top.
  const glass = shared('glass', () => new THREE.MeshPhysicalMaterial({ color: 0x0d141a, roughness: 0.02, metalness: 0.3, clearcoat: 1, transparent: true, opacity: 0.74, envMapIntensity: 2.2 }));
  const rubber = shared('rubber', () => mat(0x161616, { roughness: 0.88 }));
  const trim = shared('trim', () => mat(0x1c1c1e, { roughness: 0.6 }));
  const chrome = shared('chrome', () => mat(0xd8d8d8, { metalness: 1, roughness: 0.16 }));
  const alloy = shared('alloy', () => mat(0xb4b9be, { metalness: 0.95, roughness: 0.28 }));
  const seat = shared('seat', () => pbr('fabric', { color: 0x3a3632, repeat: [4, 4] }));
  const dash = shared('dash', () => mat(0x202022, { roughness: 0.75 }));

  // Interior: seats, dashboard and wheel, seen through the glass.
  for (const sx of [-0.4, 0.4]) {
    g.add(box(0.5, 0.14, 0.5, seat, sx, 0.62, 0.05));
    const back = box(0.5, 0.58, 0.12, seat, sx, 0.94, -0.24);
    back.rotation.x = -0.18;
    g.add(back, box(0.26, 0.14, 0.08, seat, sx, 1.27, -0.3));
  }
  g.add(box(1.3, 0.14, 0.5, seat, 0, 0.62, -1.0), box(1.3, 0.5, 0.12, seat, 0, 0.92, -1.28));
  g.add(box(1.4, 0.2, 0.42, dash, 0, 0.88, 0.74));
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 28), dash);
  wheel.position.set(-0.4, 1.0, 0.5);
  wheel.rotation.x = -0.45;
  g.add(wheel);
  // The floor pan and inner wheel wells, so the arches don't show daylight through the car.
  g.add(box(1.5, 0.3, 3.6, trim, 0, 0.5, 0));

  // The shell, and the glasshouse with its roof and pillars.
  g.add(shadowed(new THREE.Mesh(lowerBodyGeo(), paint)));
  const cab = cabinGeos();
  g.add(shadowed(new THREE.Mesh(cab.paint, paint)), new THREE.Mesh(cab.glass, glass));

  // Mirrors on stalks at the foot of the A pillars, and door handles flush with the doors.
  for (const sx of [-1, 1]) {
    const mz = 0.78;
    const mx = carSideX(mz, 0.98) + 0.02;
    const mirror = ball(0.075, paint, sx * (mx + 0.09), 1.02, mz, 0.75, 0.62, 1.05);
    g.add(mirror, box(0.1, 0.03, 0.05, trim, sx * (mx + 0.03), 0.99, mz + 0.02));
    for (const hz of [0.25, -0.78]) g.add(box(0.025, 0.028, 0.15, chrome, sx * (carSideX(hz, 0.83) + 0.004), 0.83, hz));
  }

  // Lights, grille and plates sit on the curved nose and tail.
  const head = shared('head', () => mat(0xfffbe8, { emissive: 0xfff2b0, emissiveIntensity: parked ? 0 : 0.6, roughness: 0.1, metalness: 0.3 }));
  const tail = shared('tail', () => mat(0xa00c0c, { emissive: 0xff1010, emissiveIntensity: parked ? 0 : 0.3, roughness: 0.25 }));
  const lensBezel = shared('bezel', () => mat(0x2a2c30, { metalness: 0.6, roughness: 0.25 }));
  for (const sx of [-1, 1]) {
    const hz = carSurfaceZ(0.64, 0.74, true);
    const hl = ball(0.12, head, sx * 0.64, 0.74, hz - 0.035, 1.7, 0.55, 0.45);
    hl.rotation.y = sx * 0.35;
    g.add(hl, ball(0.12, lensBezel, sx * 0.64, 0.74, hz - 0.05, 1.82, 0.65, 0.42));
    const tz = carSurfaceZ(0.68, 0.8, false);
    const tl = ball(0.12, tail, sx * 0.68, 0.8, tz + 0.035, 1.9, 0.6, 0.45);
    tl.rotation.y = -sx * 0.3;
    g.add(tl);
  }
  const gz = carSurfaceZ(0.3, 0.6, true);
  const grille = ball(0.15, trim, 0, 0.6, gz - 0.06, 3.4, 0.62, 0.5);
  g.add(grille, box(0.92, 0.018, 0.03, chrome, 0, 0.66, carSurfaceZ(0.46, 0.66, true) - 0.005));
  const plateMat = parked ? shared('plate', () => new THREE.MeshStandardMaterial({ map: plateTexture('LKS 0' + Math.floor(10 + Math.random() * 89)), roughness: 0.5 })) : new THREE.MeshStandardMaterial({ map: plateTexture(plate), roughness: 0.5 });
  const plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.15), plateMat);
  plateF.position.set(0, 0.47, carSurfaceZ(0.22, 0.47, true) + 0.012);
  const plateB = plateF.clone();
  plateB.position.set(0, 0.55, carSurfaceZ(0.22, 0.55, false) - 0.012);
  plateB.rotation.y = Math.PI;
  g.add(plateF, plateB);

  const wheels = [];
  for (const [x, z] of [[-0.83, WHEEL_Z], [0.83, WHEEL_Z], [-0.83, -WHEEL_Z], [0.83, -WHEEL_Z]]) {
    const w = makeWheel(rubber, alloy, trim);
    w.position.set(x, 0.36, z);
    g.add(w);
    wheels.push(w);
  }
  return { group: g, wheels, headMat: head, tailMat: tail };
}

/** Push mower. Front is +Z; the handle rises back to a grip at (0, 1.06, -1.14). */
export function makeMower(color = 0xc0392b) {
  const g = new THREE.Group();
  const body = new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, metalness: 0.2, clearcoat: 0.6 });
  const dark = mat(0x1c1c1c, { roughness: 0.7 });
  const steel = mat(0x9a9a9a, { metalness: 0.9, roughness: 0.35 });
  // Deck with a sloped front and a side discharge chute
  g.add(box(0.62, 0.16, 0.86, body, 0, 0.24, 0));
  g.add(box(0.66, 0.05, 0.9, dark, 0, 0.15, 0)); // skirt
  const nose = box(0.6, 0.1, 0.2, body, 0, 0.27, 0.42);
  nose.rotation.x = 0.5;
  g.add(nose);
  const chute = box(0.2, 0.1, 0.3, dark, 0.38, 0.22, 0.05);
  chute.rotation.z = -0.35;
  g.add(chute);
  // Engine: block, cooling shroud, fuel cap, air filter, pull-cord handle
  g.add(cyl(0.17, 0.19, 0.16, dark, 0, 0.4, 0.02));
  g.add(cyl(0.2, 0.2, 0.07, body, 0, 0.51, 0.02));
  g.add(cyl(0.05, 0.05, 0.03, steel, 0.08, 0.56, 0.08, 16));
  g.add(box(0.12, 0.1, 0.14, mat(0x2b2b2b), -0.2, 0.4, 0.1));
  g.add(box(0.09, 0.025, 0.03, dark, 0.14, 0.56, -0.1)); // pull handle
  // Wheels: bigger at the back, each with a tire and a hubcap
  for (const [x, z, r] of [[-0.36, 0.32, 0.1], [0.36, 0.32, 0.1], [-0.37, -0.34, 0.13], [0.37, -0.34, 0.13]]) {
    const tire = cyl(r, r, 0.07, dark, x, r, z, 28);
    tire.rotation.z = Math.PI / 2;
    const hub = cyl(r * 0.5, r * 0.5, 0.075, mat(0xe2e2e2, { roughness: 0.4 }), x, r, z, 20);
    hub.rotation.z = Math.PI / 2;
    g.add(tire, hub);
  }
  // Handle: two bars from the back of the deck up to the grip, plus a brace.
  const from = new THREE.Vector3(0, 0.3, -0.42);
  const to = new THREE.Vector3(0, 1.06, -1.14);
  const len = from.distanceTo(to);
  const tilt = Math.atan2(to.z - from.z, to.y - from.y); // lean back from vertical
  for (const sx of [-0.27, 0.27]) {
    const bar = capsule(0.018, len, steel, sx, (from.y + to.y) / 2, (from.z + to.z) / 2);
    bar.rotation.x = tilt;
    g.add(bar);
  }
  const brace = capsule(0.012, 0.56, steel, 0, 0.68, -0.78);
  brace.rotation.z = Math.PI / 2;
  g.add(brace);
  const grip = capsule(0.026, 0.62, dark, to.x, to.y, to.z);
  grip.rotation.z = Math.PI / 2;
  g.add(grip);
  return g;
}

export function makeTrashBag() {
  const g = new THREE.Group();
  const m = new THREE.MeshPhysicalMaterial({ color: 0x141414, roughness: 0.35, clearcoat: 0.5 });
  const bag = blob(0.3, m, 0.1, 5);
  bag.position.y = 0.28;
  bag.scale.set(1, 1.12, 1);
  g.add(bag);
  g.add(cyl(0.035, 0.1, 0.16, m, 0, 0.63, 0, 16));
  return g;
}

// Trees share their materials (so the town's trees batch into a few draw calls) and their
// leaves sway in the wind.
let treeMats = null;
function getTreeMats() {
  if (treeMats) return treeMats;
  const greens = [0x2a5c2c, 0x336a30, 0x234f26, 0x3d7436, 0x4a6e2a, 0x2f5530];
  treeMats = {
    bark: pbr('bark', { color: 0x6e5034, repeat: [3, 2] }),
    leaves: greens.map((c) => addSway(pbr('leaves', { color: new THREE.Color(c).multiplyScalar(1.5), repeat: [6, 4] }), { amp: 0.022, base: 1.8, flutter: 0.8 })),
  };
  return treeMats;
}

export function makeTree(scale = 1) {
  const g = new THREE.Group();
  const { bark, leaves } = getTreeMats();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.3 * scale, 2.4 * scale, 20, 6), bark);
  trunk.position.y = 1.2 * scale;
  trunk.castShadow = true;
  g.add(trunk);
  for (const [a, tilt] of [[0.5, 0.7], [2.6, -0.6], [4.4, 0.55]]) {
    const br = capsule(0.07 * scale, 1.1 * scale, bark, Math.cos(a) * 0.3 * scale, 2.3 * scale, Math.sin(a) * 0.3 * scale);
    br.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
    g.add(br);
  }
  const clumps = [[0, 3.0, 0, 1.25], [0.75, 2.75, 0.3, 0.85], [-0.7, 2.8, -0.25, 0.9], [0.15, 2.7, -0.8, 0.8], [-0.2, 2.75, 0.8, 0.8], [0.25, 3.75, 0.1, 0.85], [-0.45, 3.4, 0.45, 0.7], [0.6, 3.35, -0.4, 0.7]];
  const pick = Math.floor(scale * 37) % leaves.length; // each tree leans toward its own shade of green
  clumps.forEach(([x, y, z, r], i) => {
    const c = blob(r * scale, leaves[(pick + (i % 3)) % leaves.length], 0.16, i * 1.9 + scale * 10);
    c.position.set(x * scale, y * scale, z * scale);
    g.add(c);
  });
  return g;
}

/** A beer bottle. Origin is where the hand grips it; the neck points up (+Y). */
export function makeBeerBottle() {
  const g = new THREE.Group();
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x5a3312, roughness: 0.12, metalness: 0.1, clearcoat: 1 });
  const pts = [[0, -0.05], [0.027, -0.05], [0.029, -0.04], [0.029, 0.05], [0.024, 0.075], [0.012, 0.105], [0.011, 0.15], [0.013, 0.155], [0.013, 0.162], [0, 0.162]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  g.add(shadowed(new THREE.Mesh(new THREE.LatheGeometry(pts, 32), glass)));
  g.add(cyl(0.0295, 0.0295, 0.05, mat(0xf3ead2, { roughness: 0.7 }), 0, 0.01, 0, 32)); // label
  g.add(cyl(0.0297, 0.0297, 0.012, mat(0xb3262e, { roughness: 0.6 }), 0, 0.01, 0, 32)); // label stripe
  return g;
}

/** Taco Bell food props. Origin is where the hand grips them; "up" is +Y. */
export function makeFood(kind) {
  const g = new THREE.Group();
  const tortilla = mat(0xe8c98a, { roughness: 0.9 });
  const shell = mat(0xe9b23c, { roughness: 0.8, side: THREE.DoubleSide });
  const meat = mat(0x6b3d1f, { roughness: 1 });
  const lettuce = mat(0x6fb53a, { roughness: 0.9 });
  const cheese = mat(0xf6a21c, { roughness: 0.7 });
  if (kind === 'cup') {
    const cup = mat(0x18b7a6, { roughness: 0.5 });
    g.add(cyl(0.036, 0.027, 0.13, cup, 0, 0.03, 0, 32));
    g.add(cyl(0.038, 0.038, 0.008, mat(0xf2f2f2, { roughness: 0.4 }), 0, 0.099, 0, 32)); // lid
    g.add(cyl(0.004, 0.004, 0.09, mat(0x702cb0), 0.008, 0.14, 0, 12)); // straw
    g.add(cyl(0.0365, 0.033, 0.03, mat(0x702cb0, { roughness: 0.6 }), 0, 0.045, 0, 32)); // logo band
  } else if (kind === 'wrap') {
    // Crunchwrap: a flat hexagon held on edge.
    const hex = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 6), tortilla));
    hex.rotation.x = Math.PI / 2;
    hex.position.y = 0.05;
    g.add(hex);
    const sear = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.032, 6), mat(0xb98a4a, { roughness: 1 }));
    sear.rotation.x = Math.PI / 2;
    sear.position.y = 0.05;
    g.add(sear);
  } else if (kind === 'nachos') {
    g.add(cyl(0.07, 0.05, 0.03, mat(0x1c1c1c, { roughness: 0.6 }), 0, 0, 0, 32)); // tray
    for (let i = 0; i < 9; i++) {
      const chip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 3), shell);
      chip.position.set(Math.cos(i * 2.4) * 0.035, 0.025 + (i % 3) * 0.008, Math.sin(i * 2.4) * 0.035);
      chip.rotation.set(i * 0.7, i * 1.3, 0.5);
      g.add(chip);
    }
    g.add(ball(0.03, cheese, 0, 0.035, 0, 1.3, 0.4, 1.3));
    g.add(ball(0.014, mat(0xf4f1ea), 0.01, 0.05, 0.005));
  } else {
    // Hard-shell taco: two half-discs in a V with fillings between.
    for (const sz of [-1, 1]) {
      const half = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.005, 32, 1, false, Math.PI / 2, Math.PI), shell));
      half.rotation.x = -Math.PI / 2 + sz * 0.26; // stand it up, curved edge down, leaning out
      half.position.set(0, 0.075, sz * 0.026);
      g.add(half);
    }
    const beef = capsule(0.017, 0.11, meat, 0, 0.05, 0);
    beef.rotation.z = Math.PI / 2;
    g.add(beef);
    for (let i = 0; i < 6; i++) {
      const bit = ball(0.014, i % 2 ? cheese : lettuce, -0.045 + i * 0.018, 0.072 + (i % 3) * 0.004, (i % 2 ? 0.006 : -0.006), 1.2, 0.7, 1);
      g.add(bit);
    }
  }
  return g;
}

/**
 * Ben's gaming PC: a black mid-tower with a glass side panel (+X), three RGB intake fans on the
 * front (+Z), and lit components inside. Origin is the bottom centre. `rgb` lists the materials
 * that cycle colour.
 */
export function makeGamingPC() {
  const g = new THREE.Group();
  const W = 0.22;
  const H = 0.48;
  const D = 0.46;
  const steel = mat(0x15161a, { roughness: 0.45, metalness: 0.6 });
  const dark = mat(0x0b0c0f, { roughness: 0.7 });
  const rgb = [];
  const glow = (intensity = 2.2) => {
    const m = mat(0x111111, { emissive: 0xff2bd6, emissiveIntensity: intensity, roughness: 0.4 });
    rgb.push(m);
    return m;
  };
  const put = (mesh) => { g.add(mesh); return mesh; };

  // Chassis: a frame open on the +X side, so the glass shows the inside.
  put(box(W, 0.02, D, steel, 0, 0.03, 0)); // floor
  put(box(W, 0.02, D, steel, 0, H, 0)); // top
  put(box(0.015, H - 0.02, D, steel, -W / 2 + 0.008, H / 2 + 0.015, 0)); // far side (motherboard tray)
  put(box(W, H - 0.02, 0.015, steel, 0, H / 2 + 0.015, -D / 2 + 0.008)); // back
  put(box(W, H - 0.02, 0.02, dark, 0, H / 2 + 0.015, D / 2 - 0.01)); // front panel
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(cyl(0.018, 0.018, 0.02, dark, x * 0.08, 0.01, z * 0.18, 16)); // feet
  // Top vent slots and the power button
  for (let i = 0; i < 6; i++) put(box(W * 0.7, 0.004, 0.012, dark, 0, H + 0.011, -0.14 + i * 0.045));
  put(cyl(0.012, 0.012, 0.006, glow(1.5), 0.06, H + 0.013, 0.19, 20));

  // Front: three RGB ring fans behind a mesh.
  for (let i = 0; i < 3; i++) {
    const y = 0.11 + i * 0.135;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.007, 10, 40), glow());
    ring.position.set(0, y, D / 2 + 0.002);
    put(ring);
    const hub = cyl(0.016, 0.016, 0.006, dark, 0, y, D / 2 + 0.002, 20);
    hub.rotation.x = Math.PI / 2;
    put(hub);
    for (let b = 0; b < 7; b++) {
      const blade = box(0.012, 0.04, 0.003, mat(0x2a2c33, { roughness: 0.5 }), 0, 0, 0);
      const a = (b / 7) * Math.PI * 2;
      blade.position.set(Math.sin(a) * 0.03, y + Math.cos(a) * 0.03, D / 2 + 0.001);
      blade.rotation.z = -a + 0.5;
      put(blade);
    }
  }

  // Inside, seen through the glass: motherboard, CPU cooler, RAM, graphics card, power supply shroud.
  const board = put(box(0.006, 0.3, 0.3, mat(0x16241c, { roughness: 0.6 }), -W / 2 + 0.02, 0.3, -0.04));
  board.castShadow = false;
  const cooler = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 10, 36), glow());
  cooler.rotation.y = Math.PI / 2;
  cooler.position.set(-W / 2 + 0.06, 0.36, -0.07);
  put(cooler);
  put(box(0.05, 0.07, 0.07, dark, -W / 2 + 0.045, 0.36, -0.07)); // pump block
  for (let i = 0; i < 4; i++) {
    put(box(0.035, 0.11, 0.006, dark, -W / 2 + 0.04, 0.36, 0.015 + i * 0.014)); // RAM sticks
    put(box(0.036, 0.008, 0.007, glow(), -W / 2 + 0.04, 0.418, 0.015 + i * 0.014)); // their light bars
  }
  put(box(0.12, 0.045, 0.28, mat(0x1d1f25, { roughness: 0.4, metalness: 0.5 }), -W / 2 + 0.085, 0.23, -0.04)); // graphics card
  put(box(0.004, 0.012, 0.24, glow(), -W / 2 + 0.147, 0.245, -0.04)); // its light strip
  put(box(W - 0.03, 0.09, D - 0.03, dark, 0, 0.085, 0)); // power supply shroud
  put(box(0.004, 0.006, D - 0.06, glow(1.6), W / 2 - 0.016, 0.133, 0)); // light strip along the shroud
  const rear = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 10, 36), glow());
  rear.position.set(0, 0.36, -D / 2 + 0.02);
  put(rear);

  const glass = new THREE.MeshPhysicalMaterial({ color: 0x1a2028, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, clearcoat: 1 });
  const pane = put(box(0.006, H - 0.04, D - 0.02, glass, W / 2 - 0.003, H / 2 + 0.015, 0));
  pane.castShadow = false;
  return { group: g, rgb };
}

/**
 * A weapon for Ben's right hand. Built with the barrel along +Z and the grip at the origin,
 * then turned so the barrel runs down the forearm (-Y), which points forward when he aims.
 */
export function makeWeapon(kind) {
  const inner = new THREE.Group();
  const metal = mat(0x1c1d21, { roughness: 0.35, metalness: 0.8 });
  const wood = mat(0x6a4526, { roughness: 0.7 });
  const olive = mat(0x4a5233, { roughness: 0.7 });
  if (kind === 'pistol') {
    inner.add(box(0.035, 0.05, 0.2, metal, 0, 0.045, 0.06)); // slide
    inner.add(box(0.032, 0.11, 0.045, metal, 0, -0.02, 0)); // grip
    inner.add(box(0.012, 0.03, 0.05, metal, 0, 0.005, 0.05)); // trigger guard
  } else if (kind === 'shotgun') {
    const barrel = cyl(0.016, 0.016, 0.7, metal, 0, 0.04, 0.4, 16);
    barrel.rotation.x = Math.PI / 2;
    inner.add(barrel);
    const tube = cyl(0.014, 0.014, 0.5, metal, 0, 0.01, 0.32, 16);
    tube.rotation.x = Math.PI / 2;
    inner.add(tube);
    inner.add(box(0.045, 0.05, 0.2, wood, 0, 0.015, 0.25)); // pump
    inner.add(box(0.04, 0.07, 0.22, metal, 0, 0.03, 0.02)); // receiver
    const stock = box(0.04, 0.1, 0.24, wood, 0, 0, -0.2);
    stock.rotation.x = 0.15;
    inner.add(stock);
  } else {
    // RPG: a launch tube that rests over the shoulder, with a fat warhead out front.
    const tube = cyl(0.045, 0.045, 1.05, olive, 0, 0.08, -0.1, 20);
    tube.rotation.x = Math.PI / 2;
    inner.add(tube);
    const flare = cyl(0.045, 0.085, 0.16, olive, 0, 0.08, -0.7, 20);
    flare.rotation.x = Math.PI / 2;
    inner.add(flare);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.3, 20), mat(0x3d4a2a, { roughness: 0.5 }));
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 0.08, 0.62);
    inner.add(head);
    inner.add(cyl(0.075, 0.05, 0.12, mat(0x3d4a2a), 0, 0.08, 0.42, 20).rotateX(Math.PI / 2));
    inner.add(box(0.03, 0.12, 0.04, wood, 0, -0.01, 0)); // grip
    inner.add(box(0.03, 0.11, 0.04, wood, 0, -0.005, -0.17)); // rear grip
    inner.add(box(0.02, 0.05, 0.1, metal, 0, 0.15, 0.1)); // sight
  }
  inner.rotation.x = Math.PI / 2;
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

/** The rocket an RPG fires. Points along +Z. */
export function makeRocket() {
  const g = new THREE.Group();
  const body = cyl(0.05, 0.05, 0.45, mat(0x3d4a2a, { roughness: 0.5 }), 0, 0, 0, 16);
  body.rotation.x = Math.PI / 2;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.28, 16), mat(0x3d4a2a, { roughness: 0.5 }));
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.36;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.4, 12), new THREE.MeshBasicMaterial({ color: 0xffb030 }));
  flame.rotation.x = -Math.PI / 2;
  flame.position.z = -0.42;
  g.add(body, nose, flame);
  return g;
}

/**
 * A round-point shovel. The origin is where the lower hand grips the shaft; the handle runs
 * up +Y to a D-grip and the blade is at the bottom, its tip 0.85 below the origin.
 */
export function makeShovel() {
  const g = new THREE.Group();
  const wood = mat(0xb08a55, { roughness: 0.8 });
  const steel = mat(0x8d949c, { roughness: 0.35, metalness: 0.8 });
  g.add(cyl(0.018, 0.02, 1.08, wood, 0, -0.02, 0, 12)); // shaft, from -0.56 to +0.52
  // D-grip
  const grip = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.013, 10, 20), wood);
  grip.position.y = 0.57;
  grip.scale.set(1, 0.85, 1);
  grip.rotation.y = Math.PI / 2;
  grip.castShadow = true;
  g.add(grip);
  // Socket and blade: a slightly dished plate that narrows to a point
  g.add(cyl(0.024, 0.03, 0.12, steel, 0, -0.56, 0, 12));
  const shape = new THREE.Shape();
  shape.moveTo(-0.1, 0);
  shape.lineTo(0.1, 0);
  shape.lineTo(0.105, -0.14);
  shape.quadraticCurveTo(0.08, -0.27, 0, -0.3);
  shape.quadraticCurveTo(-0.08, -0.27, -0.105, -0.14);
  shape.lineTo(-0.1, 0);
  const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false, curveSegments: 10 });
  const bp = bladeGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) + (bp.getX(i) / 0.1) ** 2 * 0.03); // dish it
  bladeGeo.computeVertexNormals();
  const blade = new THREE.Mesh(bladeGeo, steel);
  blade.position.set(0, -0.55, -0.012);
  blade.castShadow = true;
  g.add(blade);
  return g;
}
