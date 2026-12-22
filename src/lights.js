// Night lighting for the whole town on a budget. Every street lamp, porch light and shop front is
// a "light spot". A small pool of real point lights is moved to the spots nearest the camera
// (fading out at the edge of the pool so swaps are invisible), and every spot also gets a soft
// pool of light painted on the ground, so lamps far away still light their patch of sidewalk.
import * as THREE from 'three';

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * spots: [{ pos: Vector3, color, intensity, range, pool (ground glow radius, 0 for none), lit?(hour) }]
 */
export function makeTownLights(scene, spots, poolSize = 10) {
  const lights = [];
  for (let i = 0; i < poolSize; i++) {
    const l = new THREE.PointLight(0xffd9a0, 0, 20, 1.5);
    l.userData.goal = 0;
    lights.push(l);
    scene.add(l);
  }

  // Ground glow: one instanced, additive quad per spot.
  const pooled = spots.filter((s) => s.pool > 0);
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: true,
    polygonOffset: true, polygonOffsetFactor: -4,
  });
  glowMat.userData.noBatch = true;
  const glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glowMat, pooled.length);
  const o = new THREE.Object3D();
  const col = new THREE.Color();
  const placeGlow = (s) => {
    o.position.set(s.pos.x, (s.groundY ?? 0) + 0.13, s.pos.z);
    o.scale.setScalar(s.off ? 0 : s.pool * 2);
    o.updateMatrix();
    glows.setMatrixAt(s.glowIndex, o.matrix);
    glows.instanceMatrix.needsUpdate = true;
  };
  pooled.forEach((s, i) => {
    s.glowIndex = i;
    placeGlow(s);
    glows.setColorAt(i, col.set(s.color).multiplyScalar(0.24 * (s.glow ?? 1)));
  });
  glows.renderOrder = 1;
  scene.add(glows);

  let sortIn = 0;
  const near = [];
  return {
    glows,
    /** Call after switching a spot's `off` flag (a lamp knocked down or repaired). */
    refresh(s) {
      if (s.glowIndex !== undefined) placeGlow(s);
      sortIn = 0;
    },
    /** focus: where the camera is looking from; dark: 0 by day .. 1 at night; hour: 0..24. */
    update(dt, focus, dark, hour) {
      glowMat.opacity = dark;
      glows.visible = dark > 0.02;
      sortIn -= dt;
      if (sortIn <= 0) {
        sortIn = 0.25;
        near.length = 0;
        if (dark > 0.02) {
          for (const s of spots) {
            if (s.off || (s.lit && !s.lit(hour))) continue;
            near.push({ s, d: s.pos.distanceToSquared(focus) });
          }
          near.sort((a, b) => a.d - b.d);
        }
        const edge = near.length > poolSize ? Math.sqrt(near[poolSize].d) : Infinity;
        lights.forEach((l, i) => {
          const n = near[i];
          if (!n) { l.userData.goal = 0; return; }
          const d = Math.sqrt(n.d);
          // The farthest lights in the pool fade toward zero, so the next swap is not noticed.
          const fade = edge === Infinity ? 1 : 1 - THREE.MathUtils.smoothstep(d, edge * 0.55, edge);
          if (l.userData.spot !== n.s) {
            l.userData.spot = n.s;
            l.position.copy(n.s.pos);
            l.color.set(n.s.color);
            l.distance = n.s.range;
            l.intensity = 0;
          }
          l.userData.goal = n.s.intensity * fade;
        });
      }
      const k = Math.min(1, dt * 6);
      for (const l of lights) {
        // Lights stay in the scene at zero rather than being hidden: changing the number of
        // lights would make three.js recompile every material.
        l.intensity += (l.userData.goal * dark - l.intensity) * k;
      }
    },
  };
}
