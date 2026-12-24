// Ocean wave model: the numbers shared by the GLSL generator (GPU) and the CPU height approximation.
//
// The sea is the sum of
//   1. ONE primary swell train whose phase comes from a baked wave travel-time field (see coast.js): out at
//      sea it is a plane wave; as the water shallows the crests slow down, swing parallel to the beach,
//      steepen, break and finally run up the sand as swash;
//   2. a handful of deep-water Gerstner components (a secondary swell + wind sea aligned with the shared
//      wind) that die out in the shallows and in sheltered water;
//   3. texture-space ripple layers (fragment shader only, see bake.js / shaders.js).
export const G = 9.81;
const TAU = Math.PI * 2;

const unit = ([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; };
const rot = ([x, z], deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - z * s, x * s + z * c]; };

export function makeWaveSpec(CONFIG, makeRng) {
  const wind = unit([CONFIG.wind.dir.x, CONFIG.wind.dir.y]);
  const T = 6.5; // s, period of the primary swell
  const swell = {
    T, omega: TAU / T,
    c0: G * T / TAU,            // deep-water phase speed (10.1 m/s, wavelength 66 m)
    dir: unit([0.9, -0.44]),    // comes in from the sun's quarter, ~26 deg off the shore normal
    amp: 0.26,                  // deep-water amplitude (m)
    refDepth: 9.0,              // shoaling (Green's law) is measured from this depth
    breakRatio: 0.42,           // amplitude / depth at which a crest breaks
    runup: 0.34,                // mean vertical run-up of the swash above still water (m)
    sheet: 0.11,                // thickness of the swash sheet right behind its front (m)
    wetTop: 0.72,               // the surface mesh hugs the sand up to this elevation (m)
  };
  const rng = makeRng((CONFIG.seed % 100000) + 77);
  const defs = [
    { lambda: 41.0, amp: 0.085, dir: unit([0.985, 0.17]), q: 0.45 },   // secondary swell
    { lambda: 18.5, amp: 0.075, dir: rot(wind, -16), q: 0.6 },        // wind sea
    { lambda: 11.3, amp: 0.050, dir: rot(wind, 13), q: 0.6 },
    { lambda: 6.7, amp: 0.032, dir: rot(wind, -29), q: 0.65 },
    { lambda: 4.1, amp: 0.020, dir: rot(wind, 24), q: 0.65 },
  ];
  const comps = defs.map((d) => {
    const k = TAU / d.lambda;
    return { ...d, k, omega: Math.sqrt(G * k), phase: rng() * TAU };
  });
  return { swell, comps, wind };
}

/** Phase speed (m/s) of the primary swell over terrain height h (h < 0 under water; h > 0 = beach face, swash). */
export function swellSpeed(spec, h) {
  const { c0, omega } = spec.swell;
  const cShore = c0 * Math.sqrt(Math.tanh(omega * omega * 0.3 / G)); // bore speed in ankle-deep water (~1.7 m/s)
  if (h < 0) return c0 * Math.sqrt(Math.tanh(omega * omega * (0.3 - h) / G));
  // on the sand: the uprush keeps the bore speed over the swash zone, then stalls
  const t = Math.min(1, Math.max(0, (h - 0.6) / 1.6));
  return cShore + (0.45 - cShore) * t * t * (3 - 2 * t);
}

// ---- GLSL helpers ---------------------------------------------------------------------------
export const glf = (n) => { const s = Number(n).toFixed(6); return s.includes('.') ? s : s + '.0'; };
export const glv2 = (v) => `vec2(${glf(v[0])}, ${glf(v[1])})`;

/** Constants for the primary swell. */
export function swellGLSL(spec) {
  const s = spec.swell;
  return /* glsl */`
const float SW_T = ${glf(s.T)};
const float SW_OMEGA = ${glf(s.omega)};
const float SW_C0 = ${glf(s.c0)};
const vec2  SW_DIR = ${glv2(s.dir)};
const float SW_AMP = ${glf(s.amp)};
const float SW_REF_DEPTH = ${glf(s.refDepth)};
const float SW_BREAK = ${glf(s.breakRatio)};
const float SW_RUNUP = ${glf(s.runup)};
const float SW_SHEET = ${glf(s.sheet)};
const float OC_WET_TOP = ${glf(s.wetTop)};
`;
}

/** Vertex stage: displacement by the deep-water components, band-limited by the local grid spacing. */
export function compsDisplaceGLSL(spec) {
  const body = spec.comps.map((c) => /* glsl */`
  al = dot(vd, ${glv2(c.dir)});
  fade = atten * smoothstep(2.2, 5.0, ${glf(c.lambda)} / sqrt(mix(sT * sT, sR * sR, al * al)));
  th = dot(xz, ${glv2(c.dir)}) * ${glf(c.k)} - ${glf(c.omega)} * t + ${glf(c.phase)};
  disp.y += fade * ${glf(c.amp)} * cos(th);
  disp.xz -= (fade * ${glf(c.q * c.amp)} * sin(th)) * ${glv2(c.dir)};`).join('\n');
  return /* glsl */`
// sT / sR: grid spacing across / along the view direction vd (unit, xz)
void ocCompsDisplace(vec2 xz, float t, float atten, float sT, float sR, vec2 vd, inout vec3 disp) {
  float al, fade, th;
${body}
}`;
}

/** Fragment stage: analytic slopes of the deep-water components, band-limited by the pixel footprint. */
export function compsSlopeGLSL(spec, count) {
  const body = spec.comps.slice(0, count).map((c) => /* glsl */`
  fp = abs(dot(dpx, ${glv2(c.dir)})) + abs(dot(dpy, ${glv2(c.dir)}));
  fade = smoothstep(1.5, 4.0, ${glf(c.lambda)} / max(fp, 1e-4));
  th = dot(xz, ${glv2(c.dir)}) * ${glf(c.k)} - ${glf(c.omega)} * t + ${glf(c.phase)};
  a = atten * ${glf(c.amp * c.k)};
  slope -= (fade * a * sin(th)) * ${glv2(c.dir)};
  var += (1.0 - fade * fade) * a * a * 0.5;`).join('\n');
  return /* glsl */`
// dpx / dpy: screen-space derivatives of xz. Waves smaller than the pixel go into the slope variance instead.
void ocCompsSlope(vec2 xz, float t, float atten, vec2 dpx, vec2 dpy, inout vec2 slope, inout float var) {
  float fp, fade, th, a;
${body}
}`;
}
