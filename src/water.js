// The lake: a planar mirror for true reflections of the shore, mountains and sky, broken up by
// layered wind ripples; Fresnel between reflection and the water's own colour; a sharp sun glint;
// clear shallows that fade from sand to deep blue; lapping foam on the beach; and rain rings.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

/** A tiling normal map of wind ripples, built from wrapped gradient noise (no visible sine pattern). */
function rippleNormals(N = 512) {
  const h = new Float32Array(N * N);
  let s = 91;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Sum of randomly placed, randomly oriented short wavelets on a torus: organic but tileable.
  const octaves = [[6, 1], [12, 0.55], [24, 0.3], [48, 0.16]];
  for (const [cells, amp] of octaves) {
    const g = new Float32Array(cells * cells * 2);
    for (let i = 0; i < cells * cells; i++) { const a = rnd() * Math.PI * 2; g[i * 2] = Math.cos(a); g[i * 2 + 1] = Math.sin(a); }
    const grad = (ix, iy, fx, fy) => {
      const k = (((iy % cells) + cells) % cells) * cells + (((ix % cells) + cells) % cells);
      return g[k * 2] * fx + g[k * 2 + 1] * fy;
    };
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = (x / N) * cells;
        const v = (y / N) * cells;
        const ix = Math.floor(u);
        const iy = Math.floor(v);
        const fx = u - ix;
        const fy = v - iy;
        const a = grad(ix, iy, fx, fy);
        const b = grad(ix + 1, iy, fx - 1, fy);
        const c = grad(ix, iy + 1, fx, fy - 1);
        const d = grad(ix + 1, iy + 1, fx - 1, fy - 1);
        const sx = fade(fx);
        const sy = fade(fy);
        const n = a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * sy;
        // Sharpen crests a little, as wind-blown water does.
        h[y * N + x] += amp * (1 - Math.abs(n) * 1.6);
      }
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const k = 2.2;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const l = h[y * N + ((x + N - 1) % N)];
      const r = h[y * N + ((x + 1) % N)];
      const u = h[((y + N - 1) % N) * N + x];
      const d = h[((y + 1) % N) * N + x];
      const nx = (l - r) * k;
      const ny = (d - u) * k;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const i = (y * N + x) * 4;
      img.data[i] = (nx * inv * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * inv * 0.5 + 0.5) * 255;
      img.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const WaterShader = {
  name: 'LakeShader',
  uniforms: THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      tNormal: { value: null },
      uTime: { value: 0 },
      uShore: { value: 118 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uAmbient: { value: new THREE.Color(0.5, 0.6, 0.7) },
      uSkyHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) },
      uSkyZenith: { value: new THREE.Color(0.3, 0.5, 0.8) },
      uShallow: { value: new THREE.Color(0x2f8f86) },
      uDeep: { value: new THREE.Color(0x06324f) },
      uSand: { value: new THREE.Color(0xb8a274) },
      uMirror: { value: 1 },
      uChop: { value: 1 }, // wind: how rough the surface is
      uRain: { value: 0 },
    },
  ]),
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    uniform float uTime;
    uniform float uChop;
    varying vec4 vMirror;
    varying vec3 vWorld;
    #include <fog_pars_vertex>
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      // Long, slow swells (the mesh is coarse, so these only bend the big picture).
      float sw = sin(wp.x * 0.07 + uTime * 0.6) * 0.05 + sin(wp.z * 0.11 - uTime * 0.45) * 0.04
        + sin((wp.x - wp.z) * 0.035 + uTime * 0.3) * 0.06;
      float nearShore = smoothstep(0.0, 6.0, wp.z - 118.0);
      wp.y += sw * uChop * nearShore;
      vWorld = wp.xyz;
      vMirror = textureMatrix * vec4(position, 1.0);
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform float uTime;
    uniform float uShore;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uAmbient;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyZenith;
    uniform vec3 uShallow;
    uniform vec3 uDeep;
    uniform vec3 uSand;
    uniform float uMirror;
    uniform float uChop;
    uniform float uRain;
    varying vec4 vMirror;
    varying vec3 vWorld;
    #include <common>
    #include <fog_pars_fragment>

    vec3 sampleN(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }

    float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

    // Expanding rings where raindrops land: one drop per cell, each on its own clock.
    vec2 rainRings(vec2 p, float t) {
      vec2 cell = floor(p);
      vec2 acc = vec2(0.0);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = cell + vec2(float(i), float(j));
        float h = hash12(c);
        vec2 centre = c + 0.5 + (vec2(hash12(c + 3.1), hash12(c + 7.7)) - 0.5) * 0.7;
        float ph = fract(t * (0.7 + 0.5 * h) + h * 9.0);
        vec2 d = p - centre;
        float r = length(d);
        float rad = ph * 0.9;
        float ring = sin((r - rad) * 38.0) * exp(-abs(r - rad) * 18.0) * (1.0 - ph);
        acc += d / max(r, 1e-3) * ring;
      }
      return acc;
    }

    void main() {
      vec3 toCam = cameraPosition - vWorld;
      float dist = length(toCam);
      vec3 V = toCam / dist;
      vec2 p = vWorld.xz;
      float t = uTime;

      // Three ripple layers drifting in different directions, fading to calm in the distance.
      vec3 n = sampleN(p * 0.06 + t * vec2(0.010, 0.006)) * 0.55
             + sampleN(p * 0.15 + t * vec2(-0.017, 0.012)) * 0.35
             + sampleN(p * 0.017 + t * vec2(0.003, -0.004)) * 0.6;
      float far = smoothstep(40.0, 400.0, dist);
      float strength = mix(0.55, 0.16, far) * uChop;
      vec2 slope = n.xy * strength;
      if (uRain > 0.01) slope += (rainRings(p * 1.3, t) + rainRings(p * 1.3 + 17.0, t * 1.13 + 0.4)) * 0.35 * uRain * (1.0 - far);
      vec3 N = normalize(vec3(slope.x, 1.0, slope.y));

      // Reflection: the mirror image, nudged by the ripples.
      vec4 mc = vMirror;
      mc.xy += slope * 4.0 * (1.0 - far * 0.7);
      vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflect(-V, N).y * 1.6, 0.0, 1.0));
      vec3 refl = mix(skyRefl, texture2DProj(tDiffuse, mc).rgb, uMirror);

      // Fresnel for water (n = 1.33).
      float cosT = clamp(dot(N, V), 0.0, 1.0);
      float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

      // The water's own colour: you see the sand bed in the shallows, then green, then deep blue.
      float out_ = vWorld.z - uShore;
      float depth = smoothstep(0.0, 28.0, out_);
      vec3 body = mix(uShallow, uDeep, smoothstep(3.0, 60.0, out_));
      body = mix(uSand * 0.85, body, smoothstep(0.0, 7.0, out_));
      // Light scattered up out of the water is brighter looking down into it than at a glance.
      body *= uAmbient * (0.6 + 0.6 * cosT);

      vec3 col = mix(body, refl, F);

      // Sun glint: a tight core and a softer sheen. Sharp ripples break it into sparkles.
      vec3 H = normalize(uSunDir + V);
      float nh = max(dot(N, H), 0.0);
      float sunUp = smoothstep(-0.05, 0.05, uSunDir.y);
      col += uSunColor * sunUp * (pow(nh, 900.0) * 30.0 + pow(nh, 90.0) * 0.5) * (1.0 - uRain * 0.8);

      // Foam where small waves lap at the sand; the line breathes in and out.
      float lap = 0.5 + 0.5 * sin(t * 0.9 + vWorld.x * 0.045) * sin(t * 0.37 - vWorld.x * 0.013);
      float edge = 1.0 - smoothstep(0.0, 0.6 + lap * 1.6, out_);
      float froth = texture2D(tNormal, p * 0.35 + vec2(t * 0.02, -t * 0.03)).r;
      float foam = edge * smoothstep(0.42, 0.62, froth + edge * 0.25);
      col = mix(col, uAmbient * 1.25 + uSunColor * 0.06 * sunUp, foam * 0.8);

      // Very shallow water is clear: let the beach show through right at the edge.
      float alpha = mix(0.55, 1.0, smoothstep(0.0, 3.5, out_));
      alpha = max(alpha, foam);

      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }
  `,
};

/**
 * Build the lake. `w` x `d` metres, its near (north) edge on z = `shore`.
 * Returns { mesh, update(t, frame), uniforms, setReflections(on) }.
 */
export function makeLake({ w = 900, d = 420, cx = -5, shore = 118, y = 0.07 } = {}) {
  const geo = new THREE.PlaneGeometry(w, d, 180, 90);
  const lake = new Reflector(geo, {
    shader: WaterShader,
    textureWidth: 768,
    textureHeight: 384,
    clipBias: 0.003,
    multisample: 0,
  });
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(cx, y, shore + d / 2);
  const mat = lake.material;
  mat.fog = true;
  mat.transparent = true;
  const U = mat.uniforms;
  U.tNormal.value = rippleNormals();
  U.uShore.value = shore;

  // Only refresh the mirror once per game frame (the AO pass draws the scene again), skip it
  // when the player has turned effects down, and leave out things too small to matter.
  const mirrorRender = lake.onBeforeRender;
  let frame = 0;
  let drawnFrame = -1;
  let reflections = true;
  const hideInMirror = [];
  lake.onBeforeRender = function (renderer, scene, camera, ...rest) {
    if (!reflections || drawnFrame === frame) return;
    drawnFrame = frame;
    const was = hideInMirror.map((o) => o.visible);
    hideInMirror.forEach((o) => { o.visible = false; });
    mirrorRender.call(this, renderer, scene, camera, ...rest);
    hideInMirror.forEach((o, i) => { o.visible = was[i]; });
  };
  return {
    mesh: lake,
    uniforms: U,
    hideInMirror,
    update(t) {
      frame++;
      U.uTime.value = t;
    },
    setReflections(on) {
      reflections = on;
      U.uMirror.value = on ? 1 : 0;
    },
  };
}
