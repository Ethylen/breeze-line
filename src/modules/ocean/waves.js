// Ocean wave model: the numbers shared by the GLSL generator (GPU) and the CPU height approximation.
//
// The sea is the sum of
//   1. ONE primary swell train whose phase comes from a baked wave travel-time field (see coast.js): out at
//      sea it is a plane wave; as the water shallows the crests slow down, swing parallel to the beach,
//      steepen, break and finally run up the sand as swash;
//   2. a handful of deep-water Gerstner components (a secondary swell + wind sea aligned with the shared
//      wind) that die out in the shallows and in sheltered water;
//   3. texture-space ripple layers (fragment shader only, see bake.js / shaders.js).
//
// swellFnGLSL() is the single definition of the primary swell, pasted into both shader stages;
// makeWaveHeight() is its CPU twin (boats, birds).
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
    amp: 0.38,                  // deep-water amplitude (m)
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

/**
 * The primary swell, surf and swash (both shader stages). Needs GLSL.common, swellGLSL() and the uniforms
 * uField / uAux / uCoastRect.
 *
 * Phase:  ph = (t - arrival time) / T.  fract(ph) = "age" a: 0 when a crest front passes, -> 1 just before the next.
 * The crest index floor(ph) is constant between two fronts, so every wave gets its own size along the crest
 * (sets, sections that break earlier) and its own run-up on the beach.
 */
export function swellFnGLSL() {
  return /* glsl */`
uniform sampler2D uField;     // delay, d(arrival)/dx, d(arrival)/dz, bed height
uniform sampler2D uAux;       // sun visibility, rocky shore, sea grass, exposure
uniform vec4 uCoastRect;      // x0, z0, 1/width, 1/depth of the baked coastal fields

void ocCoast(vec2 xz, out vec4 fld, out vec4 aux) {
  vec2 uv = (xz - uCoastRect.xy) * uCoastRect.zw;
  vec2 q = abs(uv - 0.5) - 0.5;
  float outside = smoothstep(0.0, 0.03, max(q.x, q.y));       // beyond the baked area: open, deep sea
  fld = texture2D(uField, uv);
  aux = texture2D(uAux, uv);
  fld.a = mix(fld.a, -22.0, outside);
  fld.gb = mix(fld.gb, SW_DIR / SW_C0, outside);
  aux = mix(aux, vec4(1.0, 0.0, 0.0, 1.0), outside);
}

struct OcSwell {
  float eta;      // elevation of the swell (m)
  vec2  slope;    // its gradient
  float sheet;    // thickness of the swash sheet lying on the beach face (m)
  float age;      // 0..1 since the last front passed
  float rel;      // wave size relative to the breaking limit (> 1: broken)
  float steep;    // 0 = sine swell .. 1 = bore
  float k;        // swash: 1 at still-water level .. 0 at the limit of this wave's run-up
  float x;        // swash: 0 when the front arrives .. 1 when the sheet has drained away
  float amp;      // local amplitude (m)
};

const float OC_FRONT = 0.07;   // share of the period taken by the steep front of a bore

OcSwell ocSwell(vec2 xz, float t, vec4 fld, float expo) {
  OcSwell s;
  float h = fld.a, d = max(-h, 0.0);
  float ph = (t - dot(xz, SW_DIR) / SW_C0 - fld.r) / SW_T;
  float n = floor(ph), a = ph - n;
  float along = dot(xz, vec2(-SW_DIR.y, SW_DIR.x)) * 0.021;
  // size of this wave: value noise whose lattice rows are the crests, so it only changes in the troughs
  float m = 0.70 + 0.60 * blNoise(vec2(along, ph));
  float Ag = SW_AMP * m * expo * pow(SW_REF_DEPTH / clamp(d, 0.25, SW_REF_DEPTH), 0.25);   // shoaling (Green's law)
  float cap = SW_BREAK * (d + 0.10);                                                       // depth-limited once broken
  s.rel = Ag / cap;
  s.amp = min(Ag, cap);
  s.steep = smoothstep(0.40, 1.0, s.rel);
  s.age = a;

  // profile: cosine swell -> bore (steep front in the last OC_FRONT of the cycle, then a decaying back)
  float th = 6.2831853 * a;
  float back = 1.30 * exp(-3.4 * a);
  float pB = back - 0.30, dB = -3.4 * back;
  float u = (a - (1.0 - OC_FRONT)) / OC_FRONT;
  if (u > 0.0) {
    float lo = 1.30 * exp(-3.4 * (1.0 - OC_FRONT)) - 0.30;
    pB = mix(lo, 1.0, u * u * (3.0 - 2.0 * u));
    dB = (1.0 - lo) * 6.0 * u * (1.0 - u) / OC_FRONT;
  }
  float p = mix(cos(th), pB, s.steep), dp = mix(-6.2831853 * sin(th), dB, s.steep);
  s.eta = s.amp * p;
  s.slope = -(s.amp * dp / SW_T) * fld.gb;

  // swash: behind each front a thin sheet runs up the sand as far as this wave's run-up, then drains back
  float R = SW_RUNUP * expo * (0.30 + 1.40 * blNoise(vec2(along, n)));
  s.k = clamp(1.0 - h / max(R, 1e-3), 0.0, 1.0);
  float wetFrac = 0.12 + 0.80 * s.k;                          // the lower beach stays wet longer
  s.x = a / wetFrac;
  s.sheet = SW_SHEET * sqrt(s.k) * pow(max(1.0 - s.x, 0.0), 1.5) * expo;
  return s;
}
`;
}

/** CPU approximation of the surface height (primary swell + deep-water components), for boats and birds. */
export function makeWaveHeight(spec, coast, vnoise2) {
  const sw = spec.swell, c = { delay: 0, h: -22, exposure: 1 };
  const FRONT = 0.07, lo = 1.3 * Math.exp(-3.4 * (1 - FRONT)) - 0.3;
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  return function waveHeightAt(x, z, t) {
    coast.sample(x, z, c);
    const d = Math.max(-c.h, 0), expo = c.exposure;
    const ph = (t - (x * sw.dir[0] + z * sw.dir[1]) / sw.c0 - c.delay) / sw.T;
    const a = ph - Math.floor(ph);
    const along = (-x * sw.dir[1] + z * sw.dir[0]) * 0.021;
    const m = 0.70 + 0.60 * vnoise2(along, ph, 5);           // same statistics as the GPU version, not the same hash
    const Ag = sw.amp * m * expo * Math.pow(sw.refDepth / Math.min(sw.refDepth, Math.max(d, 0.25)), 0.25);
    const cap = sw.breakRatio * (d + 0.10);
    const steep = sstep(0.40, 1.0, Ag / cap);
    let pB = 1.3 * Math.exp(-3.4 * a) - 0.3;
    const u = (a - (1 - FRONT)) / FRONT;
    if (u > 0) pB = lo + (1 - lo) * u * u * (3 - 2 * u);
    let y = Math.min(Ag, cap) * (Math.cos(TAU * a) * (1 - steep) + pB * steep);
    const atten = expo * sstep(0.1, 2.5, d);
    for (const k of spec.comps) y += atten * k.amp * Math.cos((x * k.dir[0] + z * k.dir[1]) * k.k - k.omega * t + k.phase);
    return Math.max(y, c.h);
  };
}
