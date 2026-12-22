// Low-poly character, car and prop builders.
import * as THREE from 'three';

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
}

export function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function cyl(rt, rb, h, material, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function ball(r, material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  return m;
}

// A limb hangs from a pivot at its joint so it can swing.
function limb(w, h, d, material, x, y) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  pivot.add(box(w, h, d, material, 0, -h / 2, 0));
  return pivot;
}

/**
 * Generic humanoid. Faces +Z. Options:
 *  skin, shirt, pants, shoes, hair, eyes,
 *  hairStyle: 'short' | 'long' | 'bun' | 'receding'
 *  beard: 'stubble' | null, mustache, belly, dress (color), width
 */
export function makeHumanoid(o = {}) {
  const skin = mat(o.skin ?? 0xf1c9a5);
  const shirt = mat(o.shirt ?? 0x3b4045);
  const pants = mat(o.pants ?? 0x3d5a80);
  const shoes = mat(o.shoes ?? 0x262626);
  const hair = mat(o.hair ?? 0x8a6a45, { roughness: 1 });
  const w = o.width ?? 1;

  const g = new THREE.Group();
  const hipY = 0.9;
  const legH = 0.86;

  const legL = limb(0.21, legH, 0.23, pants, -0.13 * w, hipY);
  const legR = limb(0.21, legH, 0.23, pants, 0.13 * w, hipY);
  legL.add(box(0.23, 0.1, 0.34, shoes, 0, -legH + 0.03, 0.05));
  legR.add(box(0.23, 0.1, 0.34, shoes, 0, -legH + 0.03, 0.05));
  g.add(legL, legR);

  if (o.dress) {
    const skirt = cyl(0.27 * w, 0.42 * w, 0.62, mat(o.dress), 0, hipY - 0.22, 0);
    g.add(skirt);
  }

  const torsoW = 0.62 * w;
  const torso = box(torsoW, 0.72, 0.36 * w, shirt, 0, hipY + 0.36, 0);
  g.add(torso);
  if (o.belly) g.add(ball(0.27, shirt, 0, hipY + 0.24, 0.1, 1.15 * w, 0.95, 0.85));

  const shoulderY = hipY + 0.68;
  const armL = limb(0.17, 0.66, 0.19, shirt, -(torsoW / 2 + 0.09), shoulderY);
  const armR = limb(0.17, 0.66, 0.19, shirt, torsoW / 2 + 0.09, shoulderY);
  armL.add(ball(0.08, skin, 0, -0.72, 0));
  armR.add(ball(0.08, skin, 0, -0.72, 0));
  g.add(armL, armR);

  g.add(cyl(0.09, 0.1, 0.14, skin, 0, shoulderY + 0.06, 0));

  // Head
  const head = new THREE.Group();
  head.position.set(0, shoulderY + 0.32, 0);
  g.add(head);
  const HS = [1, 1.13, 1.05];
  head.add(ball(0.2, skin, 0, 0, 0, ...HS));
  head.add(ball(0.045, skin, -0.2, 0, 0, 0.6, 1, 1));
  head.add(ball(0.045, skin, 0.2, 0, 0, 0.6, 1, 1));

  const white = mat(0xffffff, { roughness: 0.4 });
  const iris = mat(o.eyes ?? 0x3a6ea8, { roughness: 0.3 });
  const browMat = mat(o.brow ?? o.hair ?? 0x6b5035);
  for (const sx of [-1, 1]) {
    head.add(ball(0.034, white, sx * 0.075, 0.03, 0.185, 1, 0.8, 0.6));
    head.add(ball(0.019, iris, sx * 0.075, 0.03, 0.205));
    head.add(box(0.08, 0.018, 0.02, browMat, sx * 0.078, 0.085, 0.195));
  }
  head.add(ball(0.035, skin, 0, -0.02, 0.215, 1, 1.1, 1));
  // Big grin
  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.065, 0.013, 6, 14, Math.PI),
    mat(0x8a3b3b),
  );
  smile.rotation.z = Math.PI;
  smile.position.set(0, -0.075, 0.19);
  head.add(smile);
  head.add(box(0.09, 0.022, 0.01, white, 0, -0.105, 0.198));

  // Hair
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.212, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hair,
  );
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
  if (o.hairStyle === 'short' || !o.hairStyle) {
    // A little messy fringe on top
    head.add(ball(0.09, hair, 0.03, 0.2, 0.08, 1.4, 0.55, 1));
  }
  if (o.hairStyle === 'long') {
    head.add(box(0.42, 0.5, 0.12, hair, 0, -0.18, -0.16));
  }
  if (o.hairStyle === 'bun') {
    head.add(ball(0.09, hair, 0, 0.16, -0.2));
  }
  if (o.beard === 'stubble') {
    const st = new THREE.Mesh(
      new THREE.SphereGeometry(0.205, 18, 12, Math.PI / 2 - 1.35, 2.7, Math.PI * 0.56, Math.PI * 0.36),
      mat(0x7a5a3c, { transparent: true, opacity: 0.55, roughness: 1 }),
    );
    st.scale.set(1.02, 1.15, 1.07);
    head.add(st);
  }
  if (o.mustache) head.add(box(0.12, 0.03, 0.03, hair, 0, -0.05, 0.205));
  if (o.glasses) {
    const fr = mat(0x222222);
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 14), fr);
      ring.position.set(sx * 0.075, 0.03, 0.215);
      head.add(ring);
    }
  }

  return { group: g, legL, legR, armL, armR, head, torso };
}

export function makeBen() {
  // Based on the reference: short light-brown hair, blue eyes, stubble, big grin, dark tee.
  return makeHumanoid({
    skin: 0xf2c6a6,
    hair: 0x8f6c46,
    brow: 0x6e5234,
    eyes: 0x3d6fb0,
    shirt: 0x34393d,
    pants: 0x3b5578,
    hairStyle: 'short',
    beard: 'stubble',
    belly: true,
    width: 1.12,
  });
}

export function animateWalk(h, t, amount) {
  const s = Math.sin(t) * 0.65 * amount;
  h.legL.rotation.x = s;
  h.legR.rotation.x = -s;
  h.armL.rotation.x = -s * 0.8;
  h.armR.rotation.x = s * 0.8;
}

export function makeCar(color = 0x1f55b8) {
  const g = new THREE.Group();
  const paint = mat(color, { roughness: 0.35, metalness: 0.4 });
  const glass = mat(0x1b2633, { roughness: 0.1, metalness: 0.6 });
  const dark = mat(0x1a1a1a);
  const chrome = mat(0xcccccc, { metalness: 0.8, roughness: 0.3 });

  g.add(box(1.9, 0.62, 4.5, paint, 0, 0.62, 0));
  g.add(box(1.7, 0.6, 2.3, paint, 0, 1.2, -0.25));
  g.add(box(1.74, 0.42, 2.0, glass, 0, 1.22, -0.25)); // side windows
  g.add(box(1.6, 0.45, 0.05, glass, 0, 1.2, 0.92)); // windshield
  g.add(box(1.92, 0.12, 0.08, chrome, 0, 0.5, 2.26)); // bumper
  g.add(box(1.92, 0.12, 0.08, chrome, 0, 0.5, -2.26));
  const head = mat(0xfff6d5, { emissive: 0xfff2b0, emissiveIntensity: 0.6 });
  const tail = mat(0xb01010, { emissive: 0x800000, emissiveIntensity: 0.5 });
  for (const sx of [-0.65, 0.65]) {
    g.add(box(0.4, 0.16, 0.05, head, sx, 0.75, 2.26));
    g.add(box(0.4, 0.16, 0.05, tail, sx, 0.75, -2.26));
  }
  const wheels = [];
  for (const [x, z] of [[-0.95, 1.45], [0.95, 1.45], [-0.95, -1.45], [0.95, -1.45]]) {
    const wheel = new THREE.Group();
    wheel.position.set(x, 0.38, z);
    const tire = cyl(0.38, 0.38, 0.28, dark, 0, 0, 0, 18);
    tire.rotation.z = Math.PI / 2;
    const hub = cyl(0.2, 0.2, 0.3, chrome, 0, 0, 0, 10);
    hub.rotation.z = Math.PI / 2;
    wheel.add(tire, hub);
    g.add(wheel);
    wheels.push(wheel);
  }
  return { group: g, wheels };
}

export function makeMower(color = 0xc0392b) {
  const g = new THREE.Group();
  const body = mat(color, { roughness: 0.5 });
  const dark = mat(0x222222);
  g.add(box(0.8, 0.3, 0.9, body, 0, 0.3, 0));
  g.add(cyl(0.18, 0.18, 0.25, mat(0x555555), 0, 0.55, 0));
  for (const [x, z] of [[-0.42, 0.35], [0.42, 0.35], [-0.42, -0.35], [0.42, -0.35]]) {
    const w = cyl(0.12, 0.12, 0.08, dark, x, 0.12, z, 10);
    w.rotation.z = Math.PI / 2;
    g.add(w);
  }
  // handle (points backward toward the pusher, -Z)
  const h1 = box(0.05, 0.05, 0.9, dark, -0.3, 0.75, -0.75);
  const h2 = box(0.05, 0.05, 0.9, dark, 0.3, 0.75, -0.75);
  h1.rotation.x = h2.rotation.x = -0.7;
  g.add(h1, h2, box(0.65, 0.05, 0.05, dark, 0, 1.05, -1.1));
  return g;
}

export function makeTrashBag() {
  const g = new THREE.Group();
  const m = mat(0x1c1c1c, { roughness: 0.4 });
  g.add(ball(0.3, m, 0, 0.28, 0, 1, 1.1, 1));
  g.add(cyl(0.04, 0.09, 0.15, m, 0, 0.62, 0, 8));
  return g;
}

export function makeTree(scale = 1) {
  const g = new THREE.Group();
  g.add(cyl(0.2 * scale, 0.28 * scale, 2 * scale, mat(0x6b4a2b), 0, scale, 0, 8));
  const leaves = mat(0x2f7a3a, { flatShading: true });
  const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * scale, 0), leaves);
  c1.position.y = 2.7 * scale;
  c1.castShadow = true;
  const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1 * scale, 0), leaves);
  c2.position.set(0.4 * scale, 3.6 * scale, 0.2 * scale);
  c2.castShadow = true;
  g.add(c1, c2);
  return g;
}
