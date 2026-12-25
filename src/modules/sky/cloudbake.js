// Load-time cloud bake.  The expensive part of the sky (volumetric cumulus with self-shadowing, cirrus,
// altocumulus, haze bands, crepuscular shadowing) is rendered ONCE into two RGBA8 textures; the dome then
// only samples them and applies colour + phase function per pixel (see dome.js).
//
// The textures do not store colours but LIGHTING TERMS (so 8 bits are enough, the HDR range comes from
// the phase function at runtime, and the same data works for the visible dome and the environment map):
//
//   low  (cumulus, volumetric)      r = sqrt(direct single scattering)      g = sqrt(soft multiple scattering)
//                                   b = sqrt(sky/ambient term)              a = opacity
//   high (cirrus, altocumulus,      r = sqrt(sun-lit scattering)            g = sqrt(shaded/ambient term)
//         haze bands, contrail)     b = sun-glow visibility (1 = clear,     a = opacity
//                                       <1 = in the shadow of a cumulus: crepuscular rays)
//
// Mapping: see mapping.js.  All lengths in the shaders are km; observer at the origin; x/z are world x/z.
import * as THREE from 'three';
import { makeRng } from '../../core/noise.js';
import { SKY_MAP_GLSL } from './mapping.js';

export const CLOUD = {
  lowAlt: 2.1,       // km: mean altitude of the cumulus layer (used for the drift parallax)
  highAlt: 7.5,      // km: same for the high layer
  base: 1.25,        // cumulus base
  topMax: 4.3,       // highest cumulus top
  weatherExtent: 96, // km: half-size of the weather map
};

const f = (n) => Number(n).toFixed(4);

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// ---- pass 0: weather map (where the cumulus are, and how tall) ---------------------------------
const NB = 96;
const WEATHER_SIZE = 2048;
const WEATHER_FRAG = (GLSL, comp = null) => /* glsl */`
${GLSL.common}
uniform vec4 uBlobs[${NB}];      // x, z (km), radius (km), top (0..1 of the slab)
uniform vec2 uSunAz;             // unit, horizontal direction to the sun
varying vec2 vUv;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * ${f(CLOUD.weatherExtent)};
  float dist = length(p);
  // ragged outlines: warp the lookup, more strongly at small scale
  // (only smooth, large features here: the map is extruded vertically, the 3D noise adds the detail)
  vec2 w = p + 3.0 * (vec2(blFbm3(p * 0.11 + 3.0), blFbm3(p * 0.11 + 41.0)) - 0.5)
             + 0.7 * (vec2(blNoise(p * 0.62 + 17.0), blNoise(p * 0.62 + 71.0)) - 0.5);
  float cov = 0.0, top = 0.0;
  for (int i = 0; i < ${NB}; i++) {
    vec4 b = uBlobs[i];
    float d = length(w - b.xy) / b.z;
    float k = clamp(1.0 - d * d, 0.0, 1.0);                       // a dome, not a plateau
    cov = max(cov, k);
    top = max(top, b.w * (0.30 + 0.70 * sqrt(k)) * step(0.0001, k));               // each bubble is a rounded turret
  }
  // towers and gaps inside a cloud
  float lumps = blFbm3(p * 0.20 + 9.0);
  cov *= 0.60 + 0.80 * lumps;
  top *= 0.70 + 0.55 * blFbm3(p * 0.16 + 27.0);

  // the far field: a broken line of small fair-weather cumulus towards the horizon
  float ff = blFbm3(p * 0.085 + 13.0);
  float far = smoothstep(0.55, 0.70, ff) * smoothstep(30.0, 44.0, dist) * (1.0 - smoothstep(84.0, 95.0, dist));
  float farTop = 0.30 + 0.35 * blFbm3(p * 0.12 + 55.0);
  if (far > cov) { top = mix(top, farTop, smoothstep(0.0, 0.3, far - cov)); }
${comp ? `  far *= 1.0 - ${f(comp.clearFar)} * ${clearGlsl(comp, 'p')};
` : ''}  cov = max(cov, far * (0.6 + 0.6 * lumps));

  // keep the line of sight to the sun clear (and a little more on the upwind side, so that the
  // drifting clouds do not swallow the sun during the ride)
  float a = dot(p, uSunAz), b = dot(p, vec2(uSunAz.y, -uSunAz.x));     // b > 0: left of the sun
  float hw = 1.6 + 0.085 * max(a, 0.0);
  float lateral = b > 0.0 ? b / hw : -b / (hw + 2.6);
  float keep = smoothstep(0.75, 1.7, lateral) + (1.0 - smoothstep(3.0, 6.0, a));
  cov *= clamp(keep, 0.0, 1.0);

  gl_FragColor = vec4(clamp(cov, 0.0, 1.0), clamp(top, 0.0, 1.0), 0.0, 1.0);
}`;

// ---- pass 1: volumetric cumulus ----------------------------------------------------------------
const LOW_FRAG = (GLSL) => /* glsl */`
${GLSL.common}
${SKY_MAP_GLSL}
uniform sampler2D uWeather;
varying vec2 vUv;

const float BASE = ${f(CLOUD.base)};
const float TOPMAX = ${f(CLOUD.topMax)};
const float SIGMA = 13.0;            // extinction of solid cloud, per km (softened: real cloud is denser)
const float MAXDIST = 92.0;

// C1-continuous (B-spline) lookup of the weather map: plain bilinear filtering of a height-like map shows
// up as facets / terraces on the extruded clouds
vec4 weatherSmooth(vec2 uv) {
  const float RES = ${f(WEATHER_SIZE)};
  vec2 st = uv * RES - 0.5;
  vec2 i = floor(st), fr = fract(st);
  vec2 f2 = fr * fr, f3 = f2 * fr;
  vec2 w0 = (1.0 - 3.0 * fr + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / RES, h1 = (i + 1.5 + w3 / g1) / RES;
  return g0.y * (g0.x * texture2D(uWeather, h0) + g1.x * texture2D(uWeather, vec2(h1.x, h0.y)))
       + g1.y * (g0.x * texture2D(uWeather, vec2(h0.x, h1.y)) + g1.x * texture2D(uWeather, h1));
}

float altitudeOf(vec3 x) { return x.y + dot(x.xz, x.xz) * (0.5 / SKY_RE); }

// billowy fbm (inverted ridges = cauliflower), 0..1.  The octaves are rotated: the creases of ridged value
// noise follow the lattice planes, and horizontal ones show as terraces under a grazing sun.
const mat3 BILLOW_ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float billow(vec3 p, int oct) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < 5; i++) {
    if (i >= oct) break;
    float v = blNoise3(p);
    s += a * (1.0 - abs(2.0 * v - 1.0));
    n += a; a *= 0.5;
    p = BILLOW_ROT * p * 2.13 + vec3(7.1, 3.3, 5.7);
  }
  return s / n;
}

// "puff" noise: 1 at the centre of randomly scattered spheres, falling to 0 between them (inverted
// Worley F1).  Gives the rounded, creased lobes of convective cloud that value noise cannot.
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float puff(vec3 p) {
  vec3 i = floor(p), fr = fract(p);
  float d = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 r = g + hash33(i + g) - fr;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}

// x: km.  detail = number of noise octaves (the light march uses fewer)
float density(vec3 x, int detail, out float hn) {
  hn = 0.0;
  float alt = altitudeOf(x);
  if (alt <= BASE || alt >= TOPMAX) return 0.0;
  vec2 wuv = x.xz * (0.5 / ${f(CLOUD.weatherExtent)}) + 0.5;
  vec4 wm = detail > 2 ? weatherSmooth(wuv) : texture2D(uWeather, wuv);
  if (wm.r < 0.02) return 0.0;
  float top = BASE + 0.3 + wm.g * (TOPMAX - BASE - 0.3);
  hn = (alt - BASE) / (top - BASE);
  if (hn >= 1.0) return 0.0;
  // a cumulus is a heap of rising bubbles: wide at the flat base, narrowing into turrets
  float body = wm.r * 1.05 - 1.10 * pow(hn, 1.5) - 0.30 * (1.0 - smoothstep(0.0, 0.14, hn))    // (tucked in at the base)
             - 0.60 * (1.0 - smoothstep(0.02, 0.22, wm.r));                          // (no lobes cut off at the footprint's edge)
  // the big shapes lean downwind with height
  vec3 q = x; q.xz -= BL_WIND_DIR * (alt - BASE) * 0.3;
  q.y *= 1.15;
  // flat base, a little ragged and soft
  float baseCut = (alt - BASE - 0.24 * blNoise(x.xz * 0.9 + 5.0) - 0.10 * blNoise(x.xz * 3.1 + 1.0)) * 3.6;
  if (body > 0.75) return clamp(min(body - 0.5, baseCut) * 16.0, 0.0, 1.0);   // deep inside: solid whatever the noise
  if (body < -0.80) return 0.0;
  // big lobes (shared by the view and the light march, so the shadows match the shapes) ...
  float lobes = puff(q * 0.80 + 3.0);
  float shape = 0.62 * lobes + 0.38 * blNoise3(q * 0.33 + 11.0);
  if (detail > 2) {
    // ... carrying smaller lobes, carrying cauliflower detail
    shape = 0.50 * lobes + 0.20 * blNoise3(q * 0.33 + 11.0) + 0.30 * puff(q * 2.05 + 17.0);
    shape += 0.16 * (billow(BILLOW_ROT * q * 4.6 + 31.0, 2) - 0.55);
  }
  float d = min(body + (shape - 0.44) * 1.55, baseCut);
  return clamp(d * 16.0, 0.0, 1.0);
}

void main() {
  vec3 dir = skyUvToDir(vUv);
  float sinE = dir.y;
  float s0 = skyShellDist(sinE, BASE), s1 = min(skyShellDist(sinE, TOPMAX), MAXDIST);
  vec4 acc = vec4(0.0);           // S1, S2, A (premultiplied), and distance * weight
  float T = 1.0, wsum = 0.0;
  if (s0 < MAXDIST) {
    float jitter = blHash12(gl_FragCoord.xy * 1.37 + 0.71);
    float s = s0 + max(0.02, s0 * 0.0028) * jitter;
    for (int i = 0; i < 360; i++) {
      if (s > s1 || T < 0.006) break;
      float fine = max(0.022, s * 0.0028);
      vec3 x = dir * s;
      // empty columns are crossed with long strides, but only while the landing point is empty too: arriving
      // at a cloud on the coarse lattice shows as corduroy bands on its flanks
      if (texture2D(uWeather, x.xz * (0.5 / ${f(CLOUD.weatherExtent)}) + 0.5).r < 0.02) {
        float stride = fine * 5.0;
        s += texture2D(uWeather, dir.xz * (s + stride) * (0.5 / ${f(CLOUD.weatherExtent)}) + 0.5).r < 0.02 ? stride : fine;
        continue;
      }
      float hn;
      float d = density(x, 5, hn);
      if (d > 0.002) {
        // march towards the sun: 12 growing intervals (reach ~5.5 km, so neighbours cast shadows too), one
        // randomly placed sample in each: with the sun this low, regular sampling shows as contour bands
        float tau = 0.0, st = 0.03, along = 0.0, hh;
        float seed = blHash12(gl_FragCoord.xy * 0.73 + float(i) * 3.17);
        for (int j = 0; j < 12; j++) {
          seed = fract(seed * 7.13 + 0.618);
          tau += density(x + BL_SUN_DIR * (along + st * seed), 2, hh) * st;
          along += st;
          st *= 1.45;
        }
        tau *= SIGMA;
        float dT = exp(-d * SIGMA * fine);
        float w = T * (1.0 - dT);
        acc.x += w * exp(-tau);
        acc.y += w * (0.65 * exp(-0.55 * tau) + 0.35 * exp(-0.16 * tau));
        acc.z += w * mix(0.35, 1.0, smoothstep(0.0, 0.85, hn));
        acc.w += w * s; wsum += w;
        T *= dT;
      }
      s += fine;
    }
  }
  float alpha = 1.0 - T;
  // aerial perspective: distant clouds dissolve into the haze (and anything at the very horizon)
  float sm = wsum > 0.0 ? acc.w / wsum : 0.0;
  float fade = exp(-max(sm - 10.0, 0.0) / 75.0) * smoothstep(0.004, 0.035, sinE);
  vec4 o = vec4(sqrt(acc.xyz * fade), alpha * fade);
  o += (blHash12(gl_FragCoord.xy + 0.5) - 0.5) / 255.0;
  gl_FragColor = o;
}`;

// ---- pass 1b: the light march samples at random, which leaves salt-and-pepper speckles where sun and shade
// meet on a flank. Smooth the light terms over 5 x 5 texels, only between texels of similar opacity, so the
// outline (alpha) stays exactly as it was.
const DENOISE_FRAG = /* glsl */`
uniform sampler2D uSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uSrc, vUv);
  vec3 sum = vec3(0.0);
  float w = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 o = vec2(float(x), float(y));
    vec4 s = texture2D(uSrc, vUv + o * uTexel);
    float da = (s.a - c.a) * 6.0;
    float k = exp(-dot(o, o) * 0.42 - da * da);
    sum += s.rgb * k; w += k;
  }
  gl_FragColor = vec4(sum / w, c.a);
}`;

// ---- pass 2: high clouds + haze bands + contrail + crepuscular shadowing ---------------------
const HIGH_FRAG = (GLSL, comp = null) => /* glsl */`
${GLSL.common}
${SKY_MAP_GLSL}
uniform sampler2D uLow;          // the baked cumulus (for the crepuscular shadows)
uniform vec2 uStreak;            // unit: direction of the cirrus streaks (the jet stream aloft)
uniform vec4 uAlto[4];           // altocumulus fields: x, z (km), radius (km), strength
uniform vec4 uContrail;          // start xz, end xz (km) on the 10.5 km shell
varying vec2 vUv;

float worley2(vec2 p) {          // distance to the nearest feature point, 0..~1
  vec2 i = floor(p), fr = fract(p);
  float d = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 r = g + blHash22(i + g) - fr;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}

// cirrus: wind-combed strands in loose, meandering bundles.  p in km on the 9.5 km shell.
// lod 0..1 removes the finest fibres far away (they would only alias).
float cirrus(vec2 p, float lod) {
  vec2 q = vec2(dot(p, uStreak), dot(p, vec2(-uStreak.y, uStreak.x)));        // q.x runs along the flow
  vec2 w1 = vec2(blFbm3(q * 0.011 + 3.1), blFbm3(q * 0.011 + 9.7)) - 0.5;
  vec2 s = q + w1 * vec2(34.0, 46.0);                                         // the flow meanders
  vec2 w2 = vec2(blNoise(s * 0.055 + 1.7), blNoise(s * 0.055 + 6.3)) - 0.5;
  s += w2 * vec2(3.0, 5.5);                                                   // and wobbles
  float bundles = blFbm(s * vec2(0.011, 0.030) + 7.0);                        // where the cirrus fields are
  float strands = blFbm(s * vec2(0.040, 0.42));
  float ends = blNoise(s * vec2(0.060, 0.10) + 50.0);                         // strands begin and end
  float fibre = mix(blFbm(s * vec2(0.16, 2.6) + 20.0), 0.5, lod);
  float cov = smoothstep(0.46, 0.68, bundles);
  float d = smoothstep(0.52, 0.80, strands * 0.55 + fibre * 0.45 + (ends - 0.5) * 0.30) * cov;
  // a faint milky veil (cirrostratus) in places
  float veil = smoothstep(0.50, 0.80, blFbm(q * vec2(0.006, 0.011) + 90.0)) * 0.10;
  return d * (0.40 + 0.95 * fibre) + veil;
}

// altocumulus: rippled decks of small soft puffs in rows across the wind.  p in km on the 5.6 km shell.
float altoField(vec2 p) {
  float pref = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 b = uAlto[i];
    pref = max(pref, b.w * (1.0 - smoothstep(0.0, 1.0, length(p - b.xy) / b.z)));
  }
  if (pref < 0.02) return 0.0;
  float n = blFbm(p * 0.05 + 31.0);
  return smoothstep(0.34, 0.80, pref * 0.85 + (n - 0.5) * 1.15);
}
float altocu(vec2 p, float m) {
  if (m < 0.01) return 0.0;
  vec2 q = vec2(dot(p, uStreak), dot(p, vec2(-uStreak.y, uStreak.x)));
  vec2 w = (vec2(blNoise(q * 0.35), blNoise(q * 0.35 + 5.0)) - 0.5) * 1.1;
  float scale = mix(0.95, 1.9, blNoise(q * 0.045 + 80.0));                    // big puffs here, fine ripples there
  vec2 c = (q + w) * scale;
  float cell = 1.0 - worley2(c);                                             // 1 at puff centres
  float soft = blFbm3(c * 0.7 + 5.0);
  float rows = 0.5 + 0.5 * sin(c.x * 2.6 + blNoise(q * 0.3 + 9.0) * 5.0);     // billows across the wind
  float v = cell * 0.50 + soft * 0.30 + rows * 0.20;
  float thr = mix(0.56, 0.24, m);
  return smoothstep(thr, thr + 0.50, v) * smoothstep(0.0, 0.45, m);      // the fringe thins out instead of breaking into pebbles
}

// far stratified haze / stratus bars: a holed sheet at 3 km seen edge-on beyond 45 km
float bars(vec2 p) {
  float r = length(p);
  float n = blFbm(p * 0.016 + 5.0) * 0.7 + blFbm3(p * 0.05 + 40.0) * 0.3;
  return smoothstep(0.50, 0.66, n) * smoothstep(40.0, 75.0, r) * (1.0 - smoothstep(180.0, 240.0, r));
}

void main() {
  vec3 dir = skyUvToDir(vUv);
  float sinE = max(dir.y, 0.0);
  vec2 az = normalize(dir.xz);
  vec2 sunAz = normalize(BL_SUN_DIR.xz);
  float mu = dot(dir, BL_SUN_DIR);
  // thin the high cloud right in front of the sun so the disc stays crisp
  float nearSun = 1.0 - 0.7 * smoothstep(0.985, 0.9975, mu);
  float open = 1.0 - 0.55 * smoothstep(0.55, 0.95, sinE);                     // more open sky overhead

  // --- cirrus, 9.5 km
  float tC = skyShellDist(sinE, 9.5);
  vec2 pC = dir.xz * tC;
  float slC = min(skySlant(sinE, 9.5), 3.5);
  float lodC = smoothstep(45.0, 130.0, tC);
  float farC = 1.0 - smoothstep(110.0, 230.0, tC);
  float dC = cirrus(pC, lodC) * nearSun * open * farC;
  float dCs = cirrus(pC + sunAz * 2.5, lodC);                                 // towards the sun: self shadowing
  float aC = 1.0 - exp(-dC * slC * 0.42);
  float litC = exp(-dCs * 1.1) * 0.6 + 0.4;
  // contrail (10.5 km): a thin bright line, young and sharp at the head, spreading and breaking up behind
  float tK = skyShellDist(sinE, 10.5);
  vec2 pK = dir.xz * tK;
  vec2 ab = uContrail.zw - uContrail.xy;
  float hK = clamp(dot(pK - uContrail.xy, ab) / dot(ab, ab), 0.0, 1.0);
  float wK = mix(0.34, 0.045, hK);                                             // km half width
  float dK = length(pK - uContrail.xy - ab * hK) / wK;
  float puffs = 0.55 + 0.75 * blFbm3(pK * 1.1 + 3.0);
  float trail = exp(-dK * dK * 2.0) * smoothstep(0.0, 0.35, hK) * (1.0 - smoothstep(0.992, 1.0, hK)) * mix(0.18, 1.0, hK * hK) * puffs;
  float aK = 1.0 - exp(-trail * 1.6);

  // --- altocumulus, 5.6 km
  float tA = skyShellDist(sinE, 5.6);
  vec2 pA = dir.xz * tA;
  float slA = min(skySlant(sinE, 5.6), 3.0);
  float field = altoField(pA) * nearSun * (1.0 - smoothstep(60.0, 110.0, tA));
  float dA = altocu(pA, field);
  float dA1 = altocu(pA + sunAz * 0.14, field);
  float aA = 1.0 - exp(-dA * slA * 0.85);
  // embossed by the low sun: the sun side of every puff glows, the far side and the thick middle are greyer
  float litA = clamp(0.70 + 1.1 * (dA - dA1) - 0.20 * dA, 0.30, 1.0);

  // --- far haze bars, 3 km
  float tB = skyShellDist(sinE, 3.0);
  float dB = bars(dir.xz * tB);
  float aB = (1.0 - exp(-dB * min(skySlant(sinE, 3.0), 9.0) * 0.22)) * 0.85;${comp ? `
  // (route composition) the panorama side: no haze bars on the peaks, the cirrus and altocumulus thinned, most
  // of all low down where the crest line is
  float clearSide = ${clearGlsl(comp, 'dir.xz')};
  float lowSide = 1.0 - smoothstep(${f(comp.lowSin[0])}, ${f(comp.lowSin[1])}, sinE);
  aB *= 1.0 - ${f(comp.clearBars)} * clearSide;
  float thinHigh = 1.0 - clearSide * mix(${f(comp.clearCirrus[1])}, ${f(comp.clearCirrus[0])}, lowSide);
  aC *= thinHigh; aA *= thinHigh;` : ''}

  // composite far to near: cirrus+contrail (top), altocumulus, bars; premultiplied
  float S = aC * litC, G = aC * 0.85, A = aC;
  S = S * (1.0 - aK) + aK * 1.0; G = G * (1.0 - aK) + aK * 0.9; A = A + (1.0 - A) * aK;
  S = S * (1.0 - aA) + aA * litA; G = G * (1.0 - aA) + aA * mix(0.45, 1.0, litA); A = A + (1.0 - A) * aA;
  S = S * (1.0 - aB) + aB * 0.22; G = G * (1.0 - aB) + aB * 1.0; A = A + (1.0 - A) * aB;
  // everything dissolves into the haze at the very horizon
  float fade = smoothstep(0.003, 0.05, sinE);
  S *= fade; G *= fade; A *= fade;

  // --- crepuscular shadowing: how much cumulus stands between this direction and the sun
  float occ = 0.0, wsum = 0.0;
  if (mu > 0.35) {
    float ang = acos(clamp(mu, -1.0, 1.0));
    float reach = min(ang, 0.62);
    float j = blHash12(gl_FragCoord.xy);
    for (int i = 0; i < 28; i++) {
      float k = (float(i) + j) / 28.0;
      vec3 d2 = normalize(mix(dir, BL_SUN_DIR, k * reach / max(ang, 1e-3)));
      float w = 1.0 - 0.6 * k;
      occ += texture2D(uLow, skyDirToUv(d2)).a * w; wsum += w;
    }
    occ /= wsum;
  }
  float rays = 1.0 - clamp(occ * 1.6, 0.0, 1.0) * smoothstep(0.35, 0.75, mu);

  vec4 o = vec4(sqrt(S), sqrt(G), rays, A);
  o += (blHash12(gl_FragCoord.xy + 7.5) - 0.5) / 255.0;
  gl_FragColor = o;
}`;

// ---- per-route composition ------------------------------------------------------------------------
// GLSL for "how much is this horizontal direction inside the sector that must stay clear" (0..1)
const clearGlsl = (comp, v) => `smoothstep(${f(Math.cos(comp.clearOuter * Math.PI / 180))}, ${f(Math.cos(comp.clearInner * Math.PI / 180))}, dot(normalize(${v}), vec2(${f(comp.clearDir[0])}, ${f(comp.clearDir[1])})))`;

// ---- art direction: where the clouds are ---------------------------------------------------------
// Cumulus are placed relative to the sun: [azimuth from the sun in degrees (+ = left of the sun, i.e. towards
// +Z, the direction of travel), distance km, radius km, top 0..1].
const CUMULUS = [
  // right of the sunset: a broad heap with companions (window seat, drone-against-the-sun)
  [-27, 17.0, 3.6, 0.64], [-41, 24.0, 2.6, 0.45], [-17, 30.0, 2.4, 0.40], [-56, 16.5, 2.2, 0.48],
  // left of the sunset, further out and lower
  [21, 26.0, 3.2, 0.52], [34, 34.0, 2.6, 0.42], [12, 40.0, 2.2, 0.36],
  // ahead of the train (the driver's cab looks along +Z = +59 deg)
  [63, 17.0, 3.2, 0.72], [78, 26.0, 3.6, 0.58],
  // over the inland hills, opposite the sun: front-lit rose towers (beach camera, station shots)
  [168, 15.0, 4.0, 0.95], [-164, 23.0, 4.4, 0.80], [139, 27.0, 3.3, 0.65], [115, 19.0, 2.6, 0.50],
  // behind the train / to the south
  [-104, 14.0, 3.0, 0.66], [-127, 21.0, 3.3, 0.60], [-82, 24.0, 2.6, 0.45],
];
const BUBBLES = 6;   // each cumulus is a heap of this many overlapping bubbles (NB >= CUMULUS.length * BUBBLES)
// altocumulus fields: [azimuth from the sun (deg), distance km, radius km, strength]
const ALTO = [[34, 15, 12, 1.0], [-58, 20, 11, 0.85], [-150, 17, 12, 0.9], [150, 30, 13, 0.75]];

// The Léman route.  The sun is where it was (low over the Jura, ahead-right), so the sunset side keeps its
// heaps; but the anti-solar side is now the lake with the Alps behind it, and that is where the window seat
// looks: the crest line (2 - 5 degrees up, Mont Blanc at +133 deg from the sun) must stand against clear pastel
// sky.  No towers there: a few small fair-weather cumulus far out behind the ranges, and thinner high cloud.
const LEMAN = {
  seed: 177,
  cumulus: [
    // right of the sunset, over the Jura
    [-27, 17.0, 3.6, 0.64], [-41, 24.0, 2.6, 0.45], [-17, 30.0, 2.4, 0.40], [-56, 16.5, 2.2, 0.48],
    // left of the sunset, further out and lower
    [21, 26.0, 3.2, 0.52], [34, 34.0, 2.6, 0.42], [12, 40.0, 2.2, 0.36],
    // ahead, towards Geneva (the cab looks along +59 deg): one modest heap right of the line, a small one beyond the Salève
    [52, 21.0, 2.8, 0.52], [84, 36.0, 1.9, 0.30],
    // across the lake: small flat cumulus humilis behind the Savoy ranges, none near Mont Blanc
    [108, 40.0, 1.5, 0.22], [151, 27.0, 1.5, 0.24], [172, 40.0, 1.4, 0.18], [-151, 30.0, 1.7, 0.26],
    // behind the train: over Lausanne and the Jura foot
    [-104, 14.0, 3.0, 0.66], [-124, 25.0, 2.6, 0.46], [-82, 24.0, 2.6, 0.45],
  ],
  alto: [[34, 15, 12, 1.0], [-58, 20, 11, 0.85], [-112, 24, 11, 0.7], [0, 0, 1, 0]],
  // the sector kept clear: centred on the bearing of the middle of the Alps panorama (world x, z), fully clear
  // within clearInner degrees of it, untouched beyond clearOuter
  clearDir: [0.9962, -0.0872], clearInner: 62, clearOuter: 96,
  clearFar: 0.86,              // share of the far-field cumulus line removed in the sector
  clearBars: 0.92,             // ... of the far haze bars
  clearCirrus: [0.72, 0.38],   // ... of the cirrus / altocumulus: low down, high up
  lowSin: [0.10, 0.36],        // sine of the elevation between which "low down" fades out
};

function fullscreenPass(fragmentShader, uniforms) {
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { scene, mat, mesh };
}

function makeTarget(w, h, wrapS, type = THREE.UnsignedByteType) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace,
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS, wrapT: THREE.ClampToEdgeWrapping,
  });
  return rt;
}

/**
 * Bake the cloud textures.  Returns { low, high } (THREE.Texture, RGBA8, linear data).
 * The work is cut into strips so that no single draw call is long enough to trip a GPU watchdog,
 * and the loading screen gets a chance to repaint.
 */
export async function bakeClouds(ctx, { width, height }) {
  const { renderer, CONFIG, GLSL } = ctx;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sunAz = new THREE.Vector2(CONFIG.sun.dir.x, CONFIG.sun.dir.z).normalize();
  const left = new THREE.Vector2(sunAz.y, -sunAz.x);
  const place = (azDeg, dist) => {
    const a = azDeg * Math.PI / 180;
    return [dist * (Math.cos(a) * sunAz.x + Math.sin(a) * left.x), dist * (Math.cos(a) * sunAz.y + Math.sin(a) * left.y)];
  };

  // route composition: the coast uses the original tables, seed and shader text
  const comp = ctx.routeId === 'leman' ? LEMAN : null;
  const rng = makeRng(CONFIG.seed + (comp ? comp.seed : 77));
  const blobs = [];
  const wind = CONFIG.wind.dir;
  for (const c of (comp ? comp.cumulus : CUMULUS)) {
    const [cx, cz] = place(c[0] + (rng() - 0.5) * 3, c[1] * (0.96 + rng() * 0.08));
    const R = c[2], top = c[3];
    blobs.push(new THREE.Vector4(cx, cz, R * 0.62, top));
    for (let j = 1; j < BUBBLES; j++) {
      // satellites: smaller, lower bubbles around the main one, the heap stretched a little downwind
      const a = rng() * Math.PI * 2, r = R * (0.32 + 0.50 * rng());
      const along = Math.cos(a) * r * 1.35, across = Math.sin(a) * r;
      blobs.push(new THREE.Vector4(
        cx + wind.x * along - wind.y * across, cz + wind.y * along + wind.x * across,
        R * (0.26 + 0.26 * rng()), top * (0.38 + 0.50 * rng())));
    }
  }
  while (blobs.length < NB) blobs.push(new THREE.Vector4(0, 0, 0.001, 0));
  const alto = (comp ? comp.alto : ALTO).map((c) => { const [x, z] = place(c[0], c[1]); return new THREE.Vector4(x, z, c[2], c[3]); });
  // cirrus streaks run roughly towards the sunset so that perspective fans them out of the glow
  const sa = 52 * Math.PI / 180;
  const streak = new THREE.Vector2(sunAz.x * Math.cos(sa) - sunAz.y * Math.sin(sa), sunAz.x * Math.sin(sa) + sunAz.y * Math.cos(sa));
  const k0 = place(62, 46), k1 = place(47, 26);

  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  renderer.autoClear = false;

  async function run(pass, target, strips) {
    target.scissorTest = true;
    const sh = Math.ceil(target.height / strips);
    for (let i = 0; i < strips; i++) {
      target.scissor.set(0, i * sh, target.width, Math.min(sh, target.height - i * sh));
      renderer.setRenderTarget(target);
      renderer.render(pass.scene, cam);
      if ((i & 3) === 3) { renderer.setRenderTarget(prevTarget); await new Promise((r) => setTimeout(r, 0)); }
    }
    target.scissorTest = false;
    target.scissor.set(0, 0, target.width, target.height);
    renderer.setRenderTarget(prevTarget);
    pass.mat.dispose(); pass.mesh.geometry.dispose();
  }

  // pass 0: weather map
  // (half float: with 8 bits the cloud tops come out terraced, and the grazing sun finds every step)
  const weather = makeTarget(WEATHER_SIZE, WEATHER_SIZE, THREE.ClampToEdgeWrapping, THREE.HalfFloatType);
  await run(fullscreenPass(WEATHER_FRAG(GLSL, comp), { uBlobs: { value: blobs }, uSunAz: { value: sunAz } }), weather, 1);

  // pass 1: cumulus
  const noisy = makeTarget(width, height, THREE.RepeatWrapping);
  await run(fullscreenPass(LOW_FRAG(GLSL), { uWeather: { value: weather.texture } }), noisy, 16);
  const low = makeTarget(width, height, THREE.RepeatWrapping);
  await run(fullscreenPass(DENOISE_FRAG, { uSrc: { value: noisy.texture }, uTexel: { value: new THREE.Vector2(1 / width, 1 / height) } }), low, 1);
  noisy.dispose();

  // pass 2: high clouds
  const high = makeTarget(width, height, THREE.RepeatWrapping);
  await run(fullscreenPass(HIGH_FRAG(GLSL, comp), {
    uLow: { value: low.texture }, uStreak: { value: streak }, uAlto: { value: alto },
    uContrail: { value: new THREE.Vector4(k0[0], k0[1], k1[0], k1[1]) },
  }), high, 8);

  weather.dispose();
  renderer.autoClear = prevAutoClear;
  renderer.setRenderTarget(prevTarget);
  low.texture.name = 'sky-clouds-low'; high.texture.name = 'sky-clouds-high';
  return { low: low.texture, high: high.texture, lowRT: low, highRT: high };
}
