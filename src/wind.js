// Wind: trees, pines and grass sway together, harder when the weather is rough.
import * as THREE from 'three';

export const wind = { uWindTime: { value: 0 }, uWindStrength: { value: 0.7 } };

/**
 * Make a material sway in the wind. Vertices bend more the higher they are above `base`
 * (in world metres), by up to `amp` metres per metre of height; `stiff` adds a fast flutter.
 */
export function addSway(material, { amp = 0.02, base = 1.5, flutter = 0.3 } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    prev?.call(material, shader, r);
    shader.uniforms.uWindTime = wind.uWindTime;
    shader.uniforms.uWindStrength = wind.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uWindStrength;')
      .replace('#include <project_vertex>', /* glsl */ `
        // The sway is applied in world space, so this replaces three.js's own projection.
        #ifdef USE_INSTANCING
          mat4 swayM = modelMatrix * instanceMatrix;
        #else
          mat4 swayM = modelMatrix;
        #endif
        vec4 swayW = swayM * vec4(transformed, 1.0);
        {
          vec3 root = swayM[3].xyz;
          float h = max(0.0, swayW.y - ${base.toFixed(2)});
          float ph = dot(root.xz, vec2(0.21, 0.17)) + dot(swayW.xz, vec2(0.6, 0.5)) * ${flutter.toFixed(2)};
          float gust = 0.6 + 0.4 * sin(uWindTime * 0.37 + root.x * 0.013);
          float s = (sin(uWindTime * 1.7 + ph) * 0.7 + sin(uWindTime * 3.9 + ph * 1.7) * 0.3 * ${flutter.toFixed(2)}) * gust;
          swayW.xz += vec2(0.8, 0.5) * s * h * ${amp.toFixed(4)} * uWindStrength;
        }
        vec4 mvPosition = viewMatrix * swayW;
        gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => `sway${amp}${base}${flutter}`;
  return material;
}

/** Advance the wind clock. */
export function updateWind(dt, strength) {
  wind.uWindTime.value += dt;
  wind.uWindStrength.value += (strength - wind.uWindStrength.value) * Math.min(1, dt);
}

