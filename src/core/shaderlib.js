// Shared GLSL. Import { GLSL } and paste `${GLSL.common}` at the top of custom shaders
// (it is include-guarded, so pasting it in both vertex and fragment stages or twice is harmless).
import { CONFIG } from './config.js';
import { SKY_GLSL } from './skymodel.js';

const f = (n) => { const s = Number(n).toFixed(6); return s.includes('.') ? s : s + '.0'; };
const v3 = (v) => `vec3(${f(v.x ?? v.r)}, ${f(v.y ?? v.g)}, ${f(v.z ?? v.b)})`;
const v2 = (v) => `vec2(${f(v.x)}, ${f(v.y)})`;

const common = /* glsl */`
#ifndef BL_COMMON
#define BL_COMMON
const vec3  BL_SUN_DIR = ${v3(CONFIG.sun.dir)};          // unit, towards the sun
const vec3  BL_SUN_COLOR = ${v3(CONFIG.sun.color)};      // linear tint of direct sunlight
const float BL_SUN_INTENSITY = ${f(CONFIG.sun.intensity)};
const vec2  BL_WIND_DIR = ${v2(CONFIG.wind.dir)};        // unit (x, z), direction the wind blows TO
const float BL_WIND_SPEED = ${f(CONFIG.wind.speed)};
const float BL_FOG_DENSITY = ${f(CONFIG.fog.density)};
const float BL_FOG_FALLOFF = ${f(CONFIG.fog.heightFalloff)};
const float BL_FOG_MAX = ${f(CONFIG.fog.maxOpacity)};
const float BL_PI = 3.14159265359;

// ---- hashes / noise (no textures, no trig) -------------------------------------------------
float blHash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float blHash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float blHash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2  blHash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }

// value noise, 0..1
float blNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(blHash12(i), blHash12(i + vec2(1.0, 0.0)), u.x),
             mix(blHash12(i + vec2(0.0, 1.0)), blHash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float blNoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(blHash13(i), blHash13(i + vec3(1,0,0)), u.x), mix(blHash13(i + vec3(0,1,0)), blHash13(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(blHash13(i + vec3(0,0,1)), blHash13(i + vec3(1,0,1)), u.x), mix(blHash13(i + vec3(0,1,1)), blHash13(i + vec3(1,1,1)), u.x), u.y), u.z);
}
// fbm, 0..1  (rotated octaves to hide the lattice)
float blFbm(vec2 p) {
  const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * blNoise(p); p = R * p * 2.02 + 11.3; a *= 0.5; }
  return s / 0.96875;
}
float blFbm3(vec2 p) {
  const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * blNoise(p); p = R * p * 2.02 + 11.3; a *= 0.5; }
  return s / 0.875;
}

// ---- sky -----------------------------------------------------------------------------------
${SKY_GLSL}

// ---- aerial perspective (height fog whose colour is the sky at the horizon behind the object) ----
vec3 blFogColor(vec3 viewDir) {
  vec3 d = normalize(vec3(viewDir.x, max(viewDir.y, 0.0) * 0.22 + 0.035, viewDir.z));
  return blSkyColor(d) * 0.94;
}
float blFogAmount(vec3 camPos, vec3 worldPos) {
  vec3 ray = worldPos - camPos;
  float dist = length(ray);
  float dy = ray.y;
  float k = BL_FOG_FALLOFF;
  float base = exp(-k * max(camPos.y, 0.0));
  float t = k * dy;
  float integral = abs(t) > 1e-3 ? (1.0 - exp(-t)) / t : 1.0 - 0.5 * t;
  float od = BL_FOG_DENSITY * dist * base * integral;
  return min(1.0 - exp(-od), BL_FOG_MAX);
}
vec3 blApplyFog(vec3 color, vec3 camPos, vec3 worldPos) {
  float a = blFogAmount(camPos, worldPos);
  return mix(color, blFogColor(worldPos - camPos), a);
}

// ---- wind ----------------------------------------------------------------------------------
// Gust strength 0..1 at a world xz position: broad bands of stronger wind travelling downwind.
float blGust(vec2 xz, float time) {
  vec2 p = (xz - BL_WIND_DIR * BL_WIND_SPEED * time) * 0.011;
  return clamp(0.62 * blNoise(p) + 0.38 * blNoise(p * 2.7 + vec2(3.1, -1.3)), 0.0, 1.0);
}
// Convenience: horizontal sway offset (metres per unit of "flexibility") for a plant rooted at xz.
// phase = any per-instance random 0..1.  Returns a vec2 in world xz.
vec2 blSway(vec2 xz, float time, float phase) {
  float g = blGust(xz, time);
  float flutter = sin(time * (2.3 + phase * 1.9) + phase * 39.0 + dot(xz, vec2(0.37, 0.23))) * 0.5
                + sin(time * (5.1 + phase * 2.3) + phase * 17.0) * 0.18;
  vec2 lean = BL_WIND_DIR * (0.25 + 0.95 * g);
  vec2 cross = vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x);
  return lean + (BL_WIND_DIR * flutter * (0.18 + 0.3 * g)) + cross * flutter * 0.12;
}
#endif
`;

export const GLSL = { common, sky: SKY_GLSL };
export default GLSL;
