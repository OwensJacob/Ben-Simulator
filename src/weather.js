// Weather: a drifting cloud layer, rain (streaks and splashes), fog, wet streets and storms.
// The weather changes a few times a day; transitions are gradual.
import * as THREE from 'three';

// ---------------- Clouds ----------------
// A dome that follows the camera. Each pixel looks up through a flat cloud deck and takes a
// few samples of fractal noise: coverage from the weather, a cheap self-shadow toward the sun,
// bright edges near the sun and grey bellies under thick cloud.
const cloudUniforms = {
  uTime: { value: 0 },
  uCover: { value: 0.3 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uAmbient: { value: new THREE.Color(0.6, 0.65, 0.75) },
  uDark: { value: 0 },
  uFlash: { value: 0 },
  uFog: { value: 0 },
  uWind: { value: new THREE.Vector2(0.006, 0.003) },
};

const cloudMat = new THREE.ShaderMaterial({
  uniforms: cloudUniforms,
  transparent: true,
  depthWrite: false,
  side: THREE.BackSide,
  fog: false,
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vDir = wp.xyz - cameraPosition;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uCover;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uAmbient;
    uniform float uDark;
    uniform float uFlash;
    uniform float uFog;
    uniform vec2 uWind;
    varying vec3 vDir;

    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float s = 0.0;
      float a = 0.5;
      mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
      return s;
    }
    float density(vec2 uv) {
      // Big shapes plus billowy detail; coverage pushes the threshold down.
      float base = fbm(uv * 0.9);
      float detail = fbm(uv * 3.1 + 5.3);
      // fbm sits around 0.49 with little spread: stretch it, then threshold by coverage.
      float n = ((base * 0.75 + detail * 0.35) / 1.1 - 0.49) / 0.11;
      float lo = mix(1.5, -1.9, uCover);
      return smoothstep(lo, lo + 0.95, n);
    }
    void main() {
      vec3 dir = normalize(vDir);
      if (dir.y < 0.0) discard;
      // Where this ray meets the cloud deck, flattened toward the horizon.
      vec2 uv = dir.xz / (dir.y + 0.09) * 1.25 + uTime * uWind;
      float d = density(uv);
      if (d < 0.003) discard;
      // Self-shadow: how much cloud lies a little way toward the sun.
      vec2 toSun = normalize(uSunDir.xz + 1e-4) * 0.18;
      float shadow = density(uv + toSun) * 0.7 + density(uv + toSun * 2.2) * 0.3;
      float sunUp = smoothstep(-0.12, 0.1, uSunDir.y);
      float lit = (1.0 - shadow * 0.75) * sunUp;
      float glow = pow(max(dot(dir, normalize(uSunDir)), 0.0), 6.0);
      vec3 base = uAmbient * mix(1.15, 0.55, uDark) * (0.8 + 0.2 * (1.0 - d));
      vec3 col = base + uSunColor * lit * (0.55 + 1.6 * glow) * (1.0 - uDark * 0.85);
      col *= mix(1.0, 0.62, d * uDark); // thick storm cloud has dark bellies
      col += vec3(0.8, 0.85, 1.0) * uFlash * (0.6 + d);
      float horizon = smoothstep(0.0, 0.16, dir.y);
      gl_FragColor = vec4(col, d * horizon * 0.96 * (1.0 - uFog * 0.75));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});

export function makeClouds() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), cloudMat);
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}

// ---------------- Rain ----------------
const RAIN_BOX = new THREE.Vector3(56, 30, 56);
const rainUniforms = {
  uTime: { value: 0 },
  uCenter: { value: new THREE.Vector3() },
  uWind: { value: new THREE.Vector2(0.12, 0.05) },
  uAmount: { value: 0 },
  uLight: { value: new THREE.Color(1, 1, 1) },
  uHouse: { value: new THREE.Vector4(-10, 10, -20, -6) },
  uCut: { value: 0 },
};
const rainShaderHead = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCenter;
  uniform vec2 uWind;
  uniform float uAmount;
  uniform vec4 uHouse;
  uniform float uCut;
  attribute vec4 seed;
  varying float vA;
  vec3 wrapAround(vec3 s, vec3 box) {
    // Fixed in the world, wrapped into a box that travels with the camera.
    return vec3(
      uCenter.x + mod(s.x * box.x - uCenter.x, box.x) - box.x * 0.5,
      s.y,
      uCenter.z + mod(s.z * box.z - uCenter.z, box.z) - box.z * 0.5);
  }
  float hidden(vec3 wp) {
    // Nothing falls through the floor, or into the house while its roof is cut away.
    float inHouse = step(uHouse.x, wp.x) * step(wp.x, uHouse.y) * step(uHouse.z, wp.z) * step(wp.z, uHouse.w) * uCut;
    return max(inHouse, step(wp.y, 0.0));
  }
`;

function makeRainStreaks(n = 7000) {
  const seeds = new Float32Array(n * 2 * 4);
  const tip = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()];
    seeds.set(s, i * 8);
    seeds.set(s, i * 8 + 4);
    tip[i * 2 + 1] = 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 6), 3));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 4));
  geo.setAttribute('tip', new THREE.Float32BufferAttribute(tip, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: rainShaderHead + /* glsl */ `
      attribute float tip;
      void main() {
        vec3 box = ${'vec3(' + RAIN_BOX.toArray().map((v) => v.toFixed(1)).join(',') + ')'};
        float speed = 16.0 + seed.w * 6.0;
        vec3 wp = wrapAround(seed.xyz, box);
        wp.y = uCenter.y - 8.0 + mod(seed.y * box.y - uTime * speed, box.y);
        // Wind slants the drops; the streak runs back along the direction they came from.
        vec3 vel = normalize(vec3(uWind.x, -1.0, uWind.y));
        wp -= vec3(uWind.x, 0.0, uWind.y) * (wp.y - uCenter.y);
        wp -= vel * tip * (0.45 + seed.w * 0.35);
        vA = (1.0 - hidden(wp)) * step(fract(seed.x * 7.31 + seed.z * 3.7) * 0.999, uAmount) * (0.16 + 0.22 * seed.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying float vA;
      void main() {
        if (vA < 0.01) discard;
        gl_FragColor = vec4(uLight * 0.85, vA);
      }
    `,
  });
  const lines = new THREE.LineSegments(geo, m);
  lines.frustumCulled = false;
  return lines;
}

function makeSplashes(n = 1800) {
  const seeds = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) seeds[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: rainShaderHead + /* glsl */ `
      varying float vPh;
      void main() {
        vec3 box = vec3(30.0, 1.0, 30.0);
        float ph = fract(uTime * (1.6 + seed.w) + seed.y * 7.0);
        // Each splash point jumps to a fresh spot every cycle.
        vec3 s = vec3(fract(seed.x + floor(uTime * (1.6 + seed.w) + seed.y * 7.0) * 0.618), 0.0, fract(seed.z + floor(uTime * (1.6 + seed.w) + seed.y * 7.0) * 0.382));
        vec3 wp = wrapAround(s, box);
        wp.y = 0.12;
        vPh = ph;
        vA = (1.0 - hidden(wp + vec3(0.0, 0.5, 0.0))) * step(fract(seed.x * 7.31 + seed.z * 3.7) * 0.999, uAmount) * step(ph, 0.22);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (2.0 + ph * 22.0) * 10.0 / max(1.0, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying float vA;
      varying float vPh;
      void main() {
        if (vA < 0.01) discard;
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        float ring = smoothstep(0.5, 0.35, r) * smoothstep(0.15, 0.3, r);
        gl_FragColor = vec4(uLight, ring * vA * (1.0 - vPh / 0.22) * 0.6);
      }
    `,
  });
  const pts = new THREE.Points(geo, m);
  pts.frustumCulled = false;
  return pts;
}

// ---------------- The weather itself ----------------
// cover: cloud coverage, dark: how much the clouds dim the sun, rain: 0..1,
// fog: 0..1 (thick valley fog at 1), wind: ripples on the lake and sway in the trees.
export const KINDS = {
  clear: { label: 'Clear', icon: '☀️', cover: 0.12, dark: 0, rain: 0, fog: 0, wind: 0.6 },
  partly: { label: 'Partly cloudy', icon: '⛅', cover: 0.45, dark: 0.08, rain: 0, fog: 0, wind: 0.8 },
  overcast: { label: 'Overcast', icon: '☁️', cover: 0.92, dark: 0.55, rain: 0, fog: 0.25, wind: 1 },
  rain: { label: 'Rain', icon: '🌧️', cover: 1, dark: 0.7, rain: 0.65, fog: 0.4, wind: 1.3 },
  storm: { label: 'Thunderstorm', icon: '⛈️', cover: 1, dark: 0.85, rain: 1, fog: 0.5, wind: 1.9, lightning: true },
  fog: { label: 'Foggy', icon: '🌫️', cover: 0.7, dark: 0.62, rain: 0, fog: 1, wind: 0.3 },
};
const WEIGHTS = { clear: 30, partly: 30, overcast: 14, rain: 12, storm: 6, fog: 8 };

function rollKind(prev) {
  const entries = Object.entries(WEIGHTS).filter(([k]) => k !== prev);
  let r = Math.random() * entries.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of entries) if ((r -= w) <= 0) return k;
  return 'clear';
}

/**
 * Create the weather. `onThunder(distance01)` is called for each lightning strike.
 * Call update(dt, gameMinutes, cameraPos) every frame; read the live values from `now`.
 */
export function makeWeather(scene, { onThunder } = {}) {
  const clouds = makeClouds();
  const rain = makeRainStreaks();
  const splashes = makeSplashes();
  scene.add(clouds, rain, splashes);

  const now = { kind: 'partly', cover: 0.45, dark: 0.08, rain: 0, fog: 0, wind: 0.8, wet: 0, flash: 0 };
  let nextChange = null; // absolute game minutes
  let flashT = 0;
  let strikeIn = 6;
  let forced = null;

  const W = {
    now,
    clouds,
    envClouds: new THREE.Mesh(clouds.geometry, cloudMat), // a copy for the environment bake
    rainParts: [rain, splashes],
    get kind() { return now.kind; },
    get info() { return KINDS[now.kind]; },
    /** Force a weather type (dev and testing), or pass null to resume the schedule. */
    set(kind, instant = false) {
      forced = kind;
      if (!kind) return;
      now.kind = kind;
      if (instant) for (const key of ['cover', 'dark', 'rain', 'fog', 'wind']) now[key] = KINDS[kind][key];
      if (instant) now.wet = KINDS[kind].rain > 0 ? 1 : 0;
    },
    update(dt, absMinutes, camPos, { inside = false } = {}) {
      if (nextChange === null) nextChange = absMinutes + 180 + Math.random() * 120;
      if (!forced && absMinutes >= nextChange) {
        now.kind = rollKind(now.kind);
        nextChange = absMinutes + 120 + Math.random() * 240;
      }
      const goal = KINDS[now.kind];
      const k = 1 - Math.exp(-dt / 10);
      for (const key of ['cover', 'dark', 'rain', 'fog', 'wind']) now[key] += (goal[key] - now[key]) * k;
      // Streets soak quickly in the rain and dry slowly afterwards.
      now.wet = THREE.MathUtils.clamp(now.wet + (now.rain > 0.15 ? dt / 25 : -dt / 140), 0, 1);

      // Lightning: a double flicker, then thunder a moment later.
      if (goal.lightning && now.rain > 0.6) {
        strikeIn -= dt;
        if (strikeIn <= 0) {
          strikeIn = 5 + Math.random() * 14;
          flashT = 0.45;
          const far = Math.random();
          setTimeout(() => onThunder?.(far), 300 + far * 2600);
        }
      }
      flashT = Math.max(0, flashT - dt);
      now.flash = flashT > 0 ? (flashT > 0.3 ? 1 : flashT > 0.22 ? 0.15 : flashT > 0.12 ? 0.8 : flashT / 0.12 * 0.4) : 0;

      cloudUniforms.uTime.value += dt * (0.5 + now.wind);
      cloudUniforms.uCover.value = now.cover;
      cloudUniforms.uDark.value = now.dark;
      cloudUniforms.uFlash.value = now.flash;
      cloudUniforms.uFog.value = now.fog;
      clouds.position.copy(camPos);

      rainUniforms.uTime.value += dt;
      rainUniforms.uCenter.value.copy(camPos);
      rainUniforms.uAmount.value = now.rain;
      rainUniforms.uCut.value = inside ? 1 : 0;
      rainUniforms.uWind.value.set(0.08 + now.wind * 0.08, 0.03 + now.wind * 0.04);
      rain.visible = splashes.visible = now.rain > 0.01;
    },
    /** Lighting for the clouds and the rain from the sky's state. */
    light(sunDir, sunColor, ambient) {
      cloudUniforms.uSunDir.value.copy(sunDir);
      cloudUniforms.uSunColor.value.copy(sunColor);
      cloudUniforms.uAmbient.value.copy(ambient);
      rainUniforms.uLight.value.copy(ambient).multiplyScalar(1.6).addScalar(0.04);
    },
  };
  return W;
}
