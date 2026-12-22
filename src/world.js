// Builds the town: Ben's parents' house, the street, Taco Bell, Mega Mart, the office, NPCs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mat, box, cyl, makeHumanoid, makeCar, makeMower, makeTrashBag, makeTree,
} from './models.js';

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
  const geo = new THREE.ConeGeometry(Math.SQRT2, 1, 4, 1);
  geo.rotateY(Math.PI / 4);
  geo.translate(0, 0.5, 0);
  geo.scale(halfW, height, halfD);
  const m = new THREE.Mesh(geo, mat(color, { flatShading: true }));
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
    let y = 0;
    for (const s of W.slabs) if (s.top > y && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) y = s.top;
    return y;
  };
  const collide = (minX, maxX, minZ, maxZ) => W.colliders.push({ minX, maxX, minZ, maxZ });
  const solid = (mesh, w, d) => {
    collide(mesh.position.x - w / 2, mesh.position.x + w / 2, mesh.position.z - d / 2, mesh.position.z + d / 2);
    return add(mesh);
  };

  // ---- Ground, road, sidewalks ----
  const noiseTex = (base, spread, repeat, size = 256) => {
    const t = canvasTexture((x, w, h) => {
      const img = x.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const n = (Math.random() - 0.5) * spread;
        img.data[i * 4] = base[0] + n;
        img.data[i * 4 + 1] = base[1] + n * 1.2;
        img.data[i * 4 + 2] = base[2] + n;
        img.data[i * 4 + 3] = 255;
      }
      x.putImageData(img, 0, 0);
    }, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    return t;
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), mat(0xffffff, { map: noiseTex([98, 160, 74], 46, 1040), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  add(ground);

  const asphalt = mat(0xffffff, { map: noiseTex([60, 60, 64], 26, 6), roughness: 0.95 });
  const concrete = mat(0xffffff, { map: noiseTex([186, 183, 175], 18, 4), roughness: 0.9 });
  slab(box(200, 0.04, 8, asphalt, 0, 0.02, 10));
  for (let x = -96; x < 100; x += 6) add(box(2.5, 0.05, 0.18, mat(0xf2c94c), x, 0.03, 10));
  slab(box(200, 0.1, 1.6, concrete, 0, 0.05, 5.2));
  slab(box(200, 0.1, 2, concrete, 0, 0.05, 15));
  slab(box(6, 0.05, 10.4, concrete, 15, 0.025, -0.8)); // driveway
  slab(box(2, 0.05, 10.4, concrete, 0, 0.025, -0.8)); // front walk

  // ---- Parents' house ----
  slab(box(20, 0.1, 14, mat(0xb08358), 0, 0.05, -13));
  const siding = mat(0xe8dcb5);
  const wall = (x1, z1, x2, z2) => {
    const t = 0.3;
    const horiz = z1 === z2;
    const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const geo = new THREE.BoxGeometry(horiz ? len + t : t, 3, horiz ? t : len + t);
    geo.translate(0, 1.5, 0);
    const m = new THREE.Mesh(geo, siding);
    m.castShadow = m.receiveShadow = true;
    m.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
    add(m);
    W.walls.push(m);
    const hw = (horiz ? len + t : t) / 2;
    const hd = (horiz ? t : len + t) / 2;
    collide(m.position.x - hw, m.position.x + hw, m.position.z - hd, m.position.z + hd);
  };
  wall(-10, -20, 10, -20);
  wall(-10, -20, -10, -6);
  wall(10, -20, 10, -6);
  wall(-10, -6, -1.2, -6);
  wall(1.2, -6, 10, -6);
  wall(-3, -20, -3, -10.2);
  wall(-3, -8, -3, -6);

  const glass = mat(0x9cc6e0, { roughness: 0.1, metalness: 0.3, emissive: 0x332200, emissiveIntensity: 0 });
  W.windowMat = glass;
  for (const x of [-6.5, 5.5]) {
    W.wallDecor.push(add(box(2.2, 1.3, 0.1, glass, x, 1.6, -5.82)));
    W.wallDecor.push(add(box(2.5, 0.12, 0.2, mat(0xffffff), x, 0.92, -5.78)));
  }
  W.wallDecor.push(add(box(2.4, 0.15, 0.4, mat(0xffffff), 0, 2.95, -5.8)));

  const roof = new THREE.Group();
  roof.add(pyramidRoof(11, 3.2, 8, 0x7a3b2e, 3), box(1, 2, 1, mat(0x8b4a3a), 6, 4.6, -2));
  roof.position.z = -13;
  add(roof);
  W.roof = roof;
  add(box(1.6, 0.03, 1, mat(0x7a5c3a), 0, 0.11, -5.2)); // doormat

  // Ben's room
  const bed = box(1.8, 0.45, 2.4, mat(0x5a4632), -8.6, 0.25, -18.6);
  solid(bed, 1.8, 2.4);
  add(box(1.75, 0.16, 1.8, mat(0x2b4a8a), -8.6, 0.55, -18.3));
  add(box(1.2, 0.16, 0.5, mat(0xf2f2f2), -8.6, 0.58, -19.5));
  W.spots.bed = new THREE.Vector3(-8.6, 0, -17);

  const desk = box(2.4, 0.08, 0.9, mat(0x222222), -5.3, 0.78, -19.3);
  solid(desk, 2.4, 0.9);
  for (const [x, z] of [[-6.4, -19.65], [-4.2, -19.65], [-6.4, -18.95], [-4.2, -18.95]]) add(box(0.06, 0.78, 0.06, mat(0x111111), x, 0.39, z));
  const screen = mat(0x6fd3ff, { emissive: 0x3aa8e0, emissiveIntensity: 1.2 });
  add(box(1.0, 0.58, 0.05, screen, -5.5, 1.2, -19.55));
  const m2 = add(box(0.8, 0.5, 0.05, screen, -4.5, 1.17, -19.45));
  m2.rotation.y = -0.35;
  add(box(0.08, 0.3, 0.08, mat(0x111111), -5.5, 0.95, -19.6));
  add(box(0.25, 0.55, 0.5, mat(0x111111, { emissive: 0xff2bd6, emissiveIntensity: 0.5 }), -6.85, 1.1, -19.3));
  add(box(0.7, 0.03, 0.22, mat(0x333333, { emissive: 0x00ffaa, emissiveIntensity: 0.4 }), -5.4, 0.835, -19.0));
  const chair = new THREE.Group();
  chair.add(box(0.6, 0.12, 0.6, mat(0xb3262e), 0, 0.5, 0), box(0.6, 0.9, 0.12, mat(0xb3262e), 0, 1.0, 0.28), cyl(0.05, 0.05, 0.45, mat(0x111111), 0, 0.22, 0));
  chair.position.set(-5.4, 0, -18.2);
  add(chair);
  W.spots.pc = new THREE.Vector3(-5.4, 0, -18);
  add(box(3, 0.02, 2.2, mat(0x5b3f8c), -6.5, 0.11, -14)); // rug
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
  W.laundry.position.set(-8.5, 0.1, -8);
  add(W.laundry);
  W.spots.laundry = new THREE.Vector3(-8.5, 0, -8.2);
  W.carriedLaundry = clothes(false); // the armful Ben carries
  W.carriedLaundry.scale.setScalar(0.6);
  W.carriedLaundry.visible = false;
  W.shelfClothes = clothes(true); // folded on the shelf afterwards
  W.shelfClothes.position.set(-9.58, 0.97, -10.84);
  W.shelfClothes.visible = false;
  add(W.shelfClothes);
  W.spots.shelf = new THREE.Vector3(-9, 0, -11);
  add(box(0.6, 1.8, 0.3, mat(0x4a3826), -9.6, 0.9, -11)); // shelf
  for (let i = 0; i < 3; i++) add(box(0.5, 0.03, 0.28, mat(0x4a3826), -9.6, 0.4 + i * 0.55, -10.84));

  // Living room
  const stand = box(2.6, 0.5, 0.5, mat(0x3d2d1e), 1, 0.25, -19.55);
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
  const couchMat = mat(0x6b5a44);
  const couch = box(3.2, 0.45, 1, couchMat, 1, 0.3, -12.5);
  solid(couch, 3.2, 1);
  add(box(3.2, 0.7, 0.3, couchMat, 1, 0.75, -12.1), box(0.3, 0.6, 1, couchMat, -0.6, 0.55, -12.5), box(0.3, 0.6, 1, couchMat, 2.6, 0.55, -12.5));
  const table = box(1.6, 0.4, 0.8, mat(0x4a3826), 1, 0.2, -15);
  solid(table, 1.6, 0.8);
  add(cyl(0.05, 0.05, 0.22, mat(0x5a3d1e), 0.6, 0.5, -15)); // empty beer bottle
  W.spots.couch = new THREE.Vector3(1, 0, -13.6);

  const recliner = box(1.1, 0.5, 1.1, mat(0x4f3a2a), -1.6, 0.3, -15.5);
  solid(recliner, 1.1, 1.1);
  add(box(1.1, 1.0, 0.3, mat(0x4f3a2a), -1.6, 0.8, -15.05));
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
  solid(box(1.6, 0.08, 1.2, mat(0x8a6a45), 6.3, 0.75, -16), 1.6, 1.2);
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

  W.mowerHome = new THREE.Vector3(11, 0, -5);
  W.mower = makeMower();
  W.mower.position.copy(W.mowerHome);
  W.mower.rotation.y = Math.PI;
  add(W.mower);

  add(cyl(0.06, 0.06, 1.1, mat(0x555555), 12.4, 0.55, 3.8), box(0.4, 0.3, 0.6, mat(0x2a2a2a), 12.4, 1.2, 3.8)); // mailbox

  const tallGrass = mat(0x4a8a30);
  const bladeMats = [mat(0x3f7f2a), mat(0x5a9a35), mat(0x6f9a30)];
  const bladeGeo = new THREE.ConeGeometry(0.045, 1, 6);
  bladeGeo.translate(0, 0.5, 0);
  const tileGeo = new THREE.BoxGeometry(0.99, 0.22, 0.99);
  tileGeo.translate(0, 0.11, 0);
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
    solid(box(14, 3.4, 11, mat(color), x, 1.7, -12), 14, 11);
    const r = pyramidRoof(7.6, 3, 6.2, 0x4d4d4d, 3.4);
    r.position.x = x;
    r.position.z = -12;
    add(r);
    slab(box(2, 0.05, 10, concrete, x, 0.025, 0));
  }

  // ---- Businesses across the street ----
  const shop = ({ cx, cz, w, d, h, wallColor, accent, text, fg, icon }) => {
    solid(box(w, h, d, mat(wallColor), cx, h / 2, cz), w, d);
    add(box(w + 0.4, 0.8, d + 0.4, mat(accent), cx, h + 0.4, cz));
    const s = sign(text, `#${accent.toString(16).padStart(6, '0')}`, fg, Math.min(w * 0.8, 12), 1.6, icon);
    s.position.set(cx, h - 0.9, cz - d / 2 - 0.06);
    s.rotation.y = Math.PI;
    add(s);
    add(box(2.2, 2.4, 0.1, mat(0x2b3440, { roughness: 0.2, metalness: 0.4 }), cx, 1.2, cz - d / 2 - 0.05));
    for (const off of [-w * 0.3, w * 0.3]) add(box(w * 0.22, 1.6, 0.08, mat(0x9cc6e0, { roughness: 0.1 }), cx + off, 1.6, cz - d / 2 - 0.05));
    slab(box(w + 6, 0.04, 3, asphalt, cx, 0.02, cz - d / 2 - 1.5));
  };
  shop({ cx: -50, cz: 25, w: 12, d: 10, h: 5, wallColor: 0xf2e4c9, accent: 0x702cb0, text: 'TACO BELL', fg: '#ffffff', icon: bellIcon });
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

  // ---- Trees & street lamps ----
  const trees = [[-16, -6], [-20, 2], [-24, -18], [20, -18], [24, 1], [-62, -8], [-70, 6], [62, -6], [70, 3], [-30, 36], [10, 38], [28, 36], [-78, 30], [76, 34], [-5, -26], [12, -28]];
  for (const [x, z] of trees) {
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

  return W;
}
