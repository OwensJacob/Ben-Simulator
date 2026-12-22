// Builds the town: Ben's parents' house, the street, Taco Bell, Mega Mart, the office, NPCs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mat, box, cyl, makeGamingPC, makeHumanoid, makeCar, makeMower, makeShovel, makeTrashBag, makeTree,
} from './models.js';
import { pbr, worldUV } from './textures.js';

export const HOUSE = { minX: -10, maxX: 10, minZ: -20, maxZ: -6 };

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

export function buildWorld(scene) {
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
  const solid = (mesh, w, d) => {
    collide(mesh.position.x - w / 2, mesh.position.x + w / 2, mesh.position.z - d / 2, mesh.position.z + d / 2);
    return add(mesh);
  };

  // ---- Ground, road, sidewalks ----
  // The back yard is cut out of the ground and built from 1 m cells instead, because Ben digs
  // there. Each cell can go down in half-metre steps to 8 m.
  const YARD = { x0: -9, x1: 9, z0: -41, z1: -23, step: 0.5, max: 16 };
  W.yard = YARD;
  const grassMat = pbr('grass', { repeat: 600 });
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
  groundPiece(-1500, YARD.x0, -1500, 1500);
  groundPiece(YARD.x1, 1500, -1500, 1500);
  groundPiece(YARD.x0, YARD.x1, -1500, YARD.z0);
  groundPiece(YARD.x0, YARD.x1, YARD.z1, 1500);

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
  /** Share of the whole yard's dirt that has been dug out, 0..1. */
  W.holeProgress = () => holeDepth.reduce((a, b) => a + b, 0) / (NX * NZ * YARD.max);

  const asphalt = pbr('asphalt');
  const concrete = pbr('concrete');
  // The town is a grid: three east-west streets crossed by four north-south avenues.
  // Ben's street is the middle one (z = 10).
  const GX = [-170, -78, 68, 160];
  const GZ = [-70, 10, 90];
  const ROAD = 8;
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

  const glass = mat(0x9cc6e0, { roughness: 0.1, metalness: 0.3, emissive: 0x332200, emissiveIntensity: 0 });
  W.windowMat = glass;
  for (const x of [-6.5, 5.5]) {
    W.wallDecor.push(add(box(2.2, 1.3, 0.1, glass, x, 1.6, -5.82)));
    W.wallDecor.push(add(box(2.5, 0.12, 0.2, mat(0xffffff), x, 0.92, -5.78)));
  }
  W.wallDecor.push(add(box(2.4, 0.15, 0.4, mat(0xffffff), 0, 2.95, -5.8)));

  const roof = new THREE.Group();
  roof.add(pyramidRoof(11, 3.2, 8, 0x7a3b2e, 3), box(1, 2, 1, pbr('block', { color: 0x9a5646 }), 6, 4.6, -2));
  roof.position.z = -13;
  add(roof);
  W.roof = roof;
  add(box(1.6, 0.03, 1, pbr('fabric', { color: 0x8a6a44 }), 0, 0.11, -5.2)); // doormat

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
  const bin = cyl(0.45, 0.4, 1.2, mat(0x2d5e3a), 10.8, 0.6, 3.4, 12);
  solid(bin, 0.9, 0.9);
  add(box(1, 0.1, 1, mat(0x244a2e), 10.8, 1.23, 3.4));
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

  add(cyl(0.06, 0.06, 1.1, mat(0x555555), 12.4, 0.55, 3.8), box(0.4, 0.3, 0.6, mat(0x2a2a2a), 12.4, 1.2, 3.8)); // mailbox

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

  // ---- Neighbors ----
  for (const [x, color] of [[-34, 0xc9d6df], [34, 0xe3c9a8]]) {
    solid(box(14, 3.4, 11, pbr('siding', { color }), x, 1.7, -12), 14, 11);
    const r = pyramidRoof(7.6, 3, 6.2, 0x4d4d4d, 3.4);
    r.position.x = x;
    r.position.z = -12;
    add(r);
    slab(box(2, 0.05, 10, concrete, x, 0.025, 0));

    // Front door with a frame, step and knob, in each neighbor's own colour.
    const front = -6.5;
    const trim = mat(0xffffff, { roughness: 0.6 });
    const doorMat = mat(x < 0 ? 0xf08fb8 : 0x8f7fd6, { roughness: 0.5 });
    add(box(1.5, 2.4, 0.1, trim, x, 1.2, front + 0.03));
    add(box(1.2, 2.2, 0.1, doorMat, x, 1.1, front + 0.07));
    add(box(0.5, 0.5, 0.04, glass, x, 1.75, front + 0.11)); // little window in the door
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), mat(0xd9b24c, { roughness: 0.3, metalness: 0.8 }));
    knob.position.set(x + 0.45, 1.05, front + 0.16);
    add(knob);
    add(box(2.2, 0.16, 1, concrete, x, 0.08, front + 0.5)); // doorstep
    add(box(0.9, 0.03, 0.6, mat(x < 0 ? 0xd9567f : 0x5b4aa8, { roughness: 1 }), x, 0.175, front + 0.55)); // doormat

    // Windows: framed, with a cross bar; the front pair get flower boxes.
    const win = (wx, wz, facing, w = 1.9, flowers = false) => {
      // `facing`: 'z+' / 'z-' for the front and back walls, 'x+' / 'x-' for the sides.
      const alongX = facing[0] === 'z';
      const out = facing[1] === '+' ? 1 : -1;
      const place = (bw, bh, depth, material, y, off, slide = 0) => {
        const m = alongX ? box(bw, bh, depth, material, wx + slide, y, wz + out * off) : box(depth, bh, bw, material, wx + out * off, y, wz + slide);
        add(m);
      };
      place(w + 0.24, 1.54, 0.08, trim, 1.9, 0.02);
      place(w, 1.3, 0.08, glass, 1.9, 0.05);
      place(0.06, 1.3, 0.08, trim, 1.9, 0.08);
      place(w, 0.06, 0.08, trim, 1.9, 0.08);
      place(w + 0.4, 0.08, 0.22, trim, 1.1, 0.1); // sill
      if (flowers) {
        place(w + 0.1, 0.22, 0.3, pbr('wood', { color: 0x7a5a3c }), 0.95, 0.2);
        const petals = [0xff6f91, 0xffd166, 0xffffff, 0xc77dff, 0xff9770];
        for (let i = 0; i < 7; i++) {
          const f = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), mat(petals[(i + (x < 0 ? 0 : 2)) % petals.length], { roughness: 0.9 }));
          f.position.set(wx - w / 2 + 0.15 + (i * (w - 0.3)) / 6, 1.12 + (i % 2) * 0.04, wz + out * 0.22);
          add(f);
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(0x4f9a4a, { roughness: 1 }));
          leaf.position.set(f.position.x + 0.08, 1.06, wz + out * 0.2);
          add(leaf);
        }
      }
    };
    win(x - 4.2, front, 'z+', 2.2, true);
    win(x + 4.2, front, 'z+', 2.2, true);
    win(x - 3.5, -17.5, 'z-');
    win(x + 3.5, -17.5, 'z-');
    for (const wz of [-9.5, -14.5]) {
      win(x - 7, wz, 'x-', 1.7);
      win(x + 7, wz, 'x+', 1.7);
    }
    // A porch light over the door
    add(box(0.22, 0.26, 0.18, mat(0xfff3c4, { emissive: 0xffd77a, emissiveIntensity: 0.6 }), x + 1.05, 2.25, front + 0.1));
  }

  // ---- Businesses across the street ----
  const shop = ({ cx, cz, w, d, h, wallColor, accent, text, fg, icon, surface = 'block' }) => {
    solid(box(w, h, d, pbr(surface, { color: wallColor }), cx, h / 2, cz), w, d);
    add(box(w + 0.4, 0.8, d + 0.4, mat(accent), cx, h + 0.4, cz));
    const s = sign(text, `#${accent.toString(16).padStart(6, '0')}`, fg, Math.min(w * 0.8, 12), 1.6, icon);
    s.position.set(cx, h - 0.9, cz - d / 2 - 0.06);
    s.rotation.y = Math.PI;
    add(s);
    add(box(2.2, 2.4, 0.1, mat(0x2b3440, { roughness: 0.2, metalness: 0.4 }), cx, 1.2, cz - d / 2 - 0.05));
    for (const off of [-w * 0.3, w * 0.3]) add(box(w * 0.22, 1.6, 0.08, mat(0x9cc6e0, { roughness: 0.1 }), cx + off, 1.6, cz - d / 2 - 0.05));
    slab(box(w + 6, 0.04, 3, asphalt, cx, 0.02, cz - d / 2 - 1.5));
  };
  shop({ cx: -50, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xf2e4c9, accent: 0x702cb0, text: 'TACO BELL', fg: '#ffffff', icon: bellIcon, surface: 'stucco' });
  add(box(0.1, 1.2, 1.6, mat(0x9cc6e0), -43.95, 1.6, 25)); // drive-thru window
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
  for (let y = 4; y < 13; y += 2.6) add(box(13, 1.1, 0.08, mat(0x6fa8c8, { roughness: 0.1, metalness: 0.5 }), 45, y, 18.95));
  W.spots.office = new THREE.Vector3(45, 0, 18.4);

  shop({ cx: 20, cz: 26, w: 12, d: 10, h: 5, wallColor: 0x8a8d78, accent: 0x7a1f1f, text: "BIG AL'S GUNS", fg: '#ffe9a8' });
  W.spots.guns = new THREE.Vector3(20, 0, 19.6);

  // Generic houses for the other lots. `face` is +1 if the front door looks toward +Z, -1 toward -Z.
  const sidingMats = {};
  const houseColors = [0xd9c9a8, 0xbcc9d4, 0xc9b8b0, 0xb9c7a8, 0xd8d2c4, 0xa9b4c4];
  const roofColors = [0x4d4d4d, 0x5a4034, 0x3f4a55, 0x6b3a30];
  let houseN = 0;
  const house = (x, z, face) => {
    const color = houseColors[houseN % houseColors.length];
    const sm = (sidingMats[color] ??= pbr('siding', { color }));
    solid(box(12, 3.2, 9, sm, x, 1.6, z), 12, 9);
    const r = pyramidRoof(6.7, 2.6, 5.2, roofColors[houseN % roofColors.length], 3.2);
    r.position.set(x, 3.2, z);
    add(r);
    add(box(1.1, 2.1, 0.1, woodDark, x + 1.5, 1.05, z + face * 4.52)); // front door
    for (const off of [-3, 4.2]) add(box(1.8, 1.2, 0.1, glass, x + off, 1.7, z + face * 4.52));
    slab(box(1.6, 0.05, 8.7, concrete, x + 1.5, 0.025, z + face * 8.85)); // path to the sidewalk
    houseN++;
  };
  const rowsX = { a: [-152, -130, -108], b: [-60, -38, -16, 6, 28, 50], c: [88, 110, 132] };
  for (const x of [...rowsX.a, ...rowsX.c, -60, 56]) house(x, -8, 1); // facing Ben's street
  for (const x of [...rowsX.a, ...rowsX.b, ...rowsX.c]) house(x, -52, -1); // facing the north street
  for (const x of [...rowsX.a, ...rowsX.b, ...rowsX.c]) house(x, 72, 1); // facing the south street
  shop({ cx: -150, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xe8d0b0, accent: 0xb5332a, text: 'PIZZA', fg: '#ffffff', surface: 'stucco' });
  shop({ cx: -126, cz: 25, w: 14, d: 10, h: 5, wallColor: 0xd5e2ea, accent: 0x2a7f9e, text: 'LAUNDROMAT', fg: '#ffffff' });
  shop({ cx: -100, cz: 26, w: 14, d: 12, h: 6, wallColor: 0x9a9a9a, accent: 0x1f1f1f, text: 'IRON GYM', fg: '#ff5a36' });
  shop({ cx: 90, cz: 26, w: 14, d: 12, h: 7, wallColor: 0xd8d4c8, accent: 0x1e4d2b, text: 'FIRST BANK', fg: '#e8d48a', surface: 'stucco' });
  shop({ cx: 114, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xcbb294, accent: 0x5a3a22, text: 'COFFEE', fg: '#ffffff' });
  shop({ cx: 138, cz: 25, w: 14, d: 10, h: 5, wallColor: 0x4a4a68, accent: 0xb02c8f, text: 'ARCADE', fg: '#7ff0ff' });

  // ---- The edge of town: mountains to the north, woods east and west, a lake to the south ----
  // Ben never gets past them (see EDGE in main.js); that would be too far from home.
  {

  // Mountains: rugged cones with snow on the tall ones.
  const rock = new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.95, flatShading: true });
  const rockDark = new THREE.MeshStandardMaterial({ color: 0x545049, roughness: 0.95, flatShading: true });
  const snow = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.7, flatShading: true });
  const mountain = (x, z, r, h) => {
    const geo = new THREE.ConeGeometry(r, h, 9, 5);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > h / 2 - 0.01) continue; // leave the summit alone
      const k = 1 + (rnd() - 0.5) * 0.45;
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
      pos.setY(i, y + (rnd() - 0.5) * h * 0.06);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, rnd() < 0.5 ? rock : rockDark);
    m.position.set(x, h / 2 - 2, z);
    m.rotation.y = rnd() * Math.PI;
    add(m);
    if (h > 55) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, h * 0.28, 9, 1), snow);
      cap.position.set(x, h - 2 - h * 0.14 + 0.4, z);
      cap.rotation.y = m.rotation.y;
      add(cap);
    }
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
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rnd() < 0.5 ? rock : rockDark);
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
    const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rnd() < 0.5 ? rock : rockDark);
    b.position.set(x, r * 0.35, -100 - rnd() * 12);
    b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    b.scale.y = 0.6 + rnd() * 0.5;
    b.castShadow = true;
    add(b);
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
  const needleGeo = new THREE.ConeGeometry(2.1, 8.5, 8).translate(0, 6.6, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, pbr('bark', { color: 0x5c432c, repeat: [2, 2] }), pines.length);
  const needles = new THREE.InstancedMesh(needleGeo, new THREE.MeshStandardMaterial({ color: 0x24492c, roughness: 0.95 }), pines.length);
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

  // The lake, with a sandy shore.
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(700, 14), new THREE.MeshStandardMaterial({ color: 0xd9c693, roughness: 0.95 }));
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(-5, 0.03, 113);
  sand.receiveShadow = true;
  add(sand);
  // Ripples: a tiling normal map built from a handful of sine waves, so its edges match.
  const rippleTex = (() => {
    const N = 256;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx2 = c.getContext('2d');
    const img = ctx2.createImageData(N, N);
    const waves = [[1, 2, 0.0, 1], [3, -1, 1.3, 0.7], [-2, 3, 2.1, 0.6], [5, 2, 0.7, 0.35], [-4, -5, 3.9, 0.3], [7, -3, 5.2, 0.2], [2, 9, 1.9, 0.15]];
    const TAU = Math.PI * 2;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let dx = 0;
        let dy = 0;
        for (const [fx, fy, ph, amp] of waves) {
          const cs = Math.cos(TAU * ((fx * x + fy * y) / N) + ph) * amp;
          dx += cs * fx;
          dy += cs * fy;
        }
        const n = new THREE.Vector3(-dx * 0.16, -dy * 0.16, 1).normalize();
        const k = (y * N + x) * 4;
        img.data[k] = (n.x * 0.5 + 0.5) * 255;
        img.data[k + 1] = (n.y * 0.5 + 0.5) * 255;
        img.data[k + 2] = (n.z * 0.5 + 0.5) * 255;
        img.data[k + 3] = 255;
      }
    }
    ctx2.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(900 / 14, 420 / 14);
    t.anisotropy = 8;
    return t;
  })();
  // Pale and green in the shallows, deep blue further out.
  const waterGeo = new THREE.PlaneGeometry(900, 420, 110, 70);
  {
    const wp = waterGeo.attributes.position;
    const col = new Float32Array(wp.count * 3);
    const shallow = new THREE.Color(0x3a8f98);
    const deep = new THREE.Color(0x0c3f6e);
    const foam = new THREE.Color(0xd8eef0);
    const tmp = new THREE.Color();
    for (let i = 0; i < wp.count; i++) {
      const out = 210 - wp.getY(i); // metres from the shore
      tmp.copy(shallow).lerp(deep, THREE.MathUtils.smoothstep(out, 1, 40));
      tmp.lerp(foam, 0.55 * (1 - THREE.MathUtils.smoothstep(out, 0, 5)));
      col.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    waterGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.12, metalness: 0, envMapIntensity: 0.8,
    normalMap: rippleTex, normalScale: new THREE.Vector2(0.4, 0.4),
  });
  const waterTime = { value: 0 };
  let shaderRipples = false;
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterTime;
    // A slow swell that laps at the sand...
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += sin(position.x * 0.11 + uTime * 0.9) * 0.024 + sin(position.y * 0.19 - uTime * 0.7) * 0.02 + sin((position.x + position.y) * 0.05 + uTime * 0.4) * 0.012; // stays above the lake bed`);
    // ...and two layers of ripples drifting across each other.
    const one = 'texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0';
    const chunk = THREE.ShaderChunk.normal_fragment_maps;
    if (chunk.includes(one)) {
      shaderRipples = true;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <normal_fragment_maps>', chunk.replace(one,
          'normalize( 0.6 * ( texture2D( normalMap, vNormalMapUv.yx * 1.37 + uTime * vec2( 0.021, 0.013 ) ).xyz * 2.0 - 1.0 ) + ( texture2D( normalMap, vNormalMapUv * 0.29 + uTime * vec2( -0.006, 0.009 ) ).xyz * 2.0 - 1.0 ) )'));
    }
  };
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(-5, 0.07, 118 + 210);
  water.receiveShadow = true;
  add(water);
  W.water = water;
  /** Advance the lake. `t` is seconds. */
  W.updateWater = (t) => {
    waterTime.value = t;
    if (!shaderRipples) rippleTex.offset.set(t * 0.02, t * 0.012); // plain drift if the shader hook did not take
  };
  // A little dock and some shore rocks
  slab(box(2.4, 0.2, 12, pbr('wood', { color: 0x8a6a45 }), 6, 0.5, 122)); // safe to stand on
  for (const [dx, dz] of [[-1, -5], [1, -5], [-1, 0], [1, 0], [-1, 5], [1, 5]]) add(cyl(0.14, 0.14, 1.6, mat(0x5c4630), 6 + dx, 0, 122 + dz, 8));
  for (let x = -180; x <= 170; x += 14 + rnd() * 16) {
    const r = 0.6 + rnd() * 1.3;
    if (Math.abs(x - 6) < 5) continue; // keep the dock clear
    const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rock);
    b.position.set(x, r * 0.3, 116 + rnd() * 4);
    b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    add(b);
  }
  }

  // Front doors of the other shops; Ben can walk up or pull the sedan into the lot.
  W.spots.pizza = new THREE.Vector3(-150, 0, 18.6);
  W.spots.laundromat = new THREE.Vector3(-126, 0, 18.6);
  W.spots.gym = new THREE.Vector3(-100, 0, 18.6);
  W.spots.bank = new THREE.Vector3(90, 0, 18.6);
  W.spots.coffee = new THREE.Vector3(114, 0, 18.6);
  W.spots.arcade = new THREE.Vector3(138, 0, 18.6);

  // ---- Trees & street lamps ----
  const trees = [[-16, -6], [-20, 2], [-24, -18], [20, -18], [24, 1], [-46, -2], [-70, -24], [46, -2], [60, -24], [-30, 36], [4, 40], [30, 40], [-68, 34], [60, 40], [-5, -26], [12, -28]];
  for (const zz of [-30, 46]) {
    for (const xx of [-160, -141, -119, -96, 78, 99, 121, 143]) trees.push([xx, zz + ((xx * 13) % 7) - 3]);
  }
  for (const xx of [-66, -44, -22, 0, 22, 44]) trees.push([xx, -34 - ((xx * 7) % 5)], [xx + 9, 54 + ((xx * 5) % 6)]);
  for (const [tx, z] of trees) {
    // Nothing grows in the back yard itself; those trees stand just outside it.
    const x = W.inYard(tx, z) ? (tx < 0 ? YARD.x0 - 3 : YARD.x1 + 3) : tx;
    const t = makeTree(0.9 + ((x * 7 + z * 3) % 5) * 0.08);
    t.position.set(x, 0, z);
    add(t);
    collide(x - 0.35, x + 0.35, z - 0.35, z + 0.35);
  }
  W.lampMats = [];
  for (let x = -90; x <= 90; x += 30) {
    add(cyl(0.08, 0.1, 4.2, mat(0x3a3a3a), x, 2.1, 4.5, 8));
    const bulbMat = mat(0xfff3c4, { emissive: 0xffd77a, emissiveIntensity: 0 });
    W.lampMats.push(bulbMat);
    add(box(0.7, 0.2, 0.4, bulbMat, x, 4.25, 4.9));
    collide(x - 0.15, x + 0.15, 4.35, 4.65);
  }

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

  return W;
}
