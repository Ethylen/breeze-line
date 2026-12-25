// Water profiles: which body of water a route has.
//
//   coast  the sea of the original ride. Its numbers live where they always did (waves.js, coast.js, shaders.js)
//          and that code path is left untouched, so the generated GLSL and the baked fields stay identical.
//   lake   Lake Geneva on the Léman route: short wind waves, no swell, no surf, clear blue-green water
//          (lake.js, lakebake.js, lakeshaders.js).
const TAU = Math.PI * 2, G = 9.81;
const unit = ([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; };
const rot = ([x, z], deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - z * s, x * s + z * c]; };

export function waterKind(world) {
  return world && (world.id === 'leman' || world.waterSide === 1) ? 'lake' : 'sea';
}

export const LAKE = {
  // light evening breeze over a fetch of a few kilometres: waves of 4-8 m, a few centimetres high
  waves: [
    { lambda: 11.5, amp: 0.030, turn: 9, q: 0.35 },      // what is left of the afternoon's wind sea
    { lambda: 7.1, amp: 0.034, turn: -26, q: 0.5 },
    { lambda: 4.3, amp: 0.022, turn: 34, q: 0.55 },
    { lambda: 2.7, amp: 0.009, turn: -49, q: 0.6 },
    { lambda: 1.7, amp: 0.005, turn: 57, q: 0.6 },
  ],
  shelterAmp: 0.10,                 // share of the waves that gets into a harbour
  wetTop: 0.14,                     // the surface mesh hugs the shore up to this elevation (m)
  lap: { base: 0.012, amp: 0.045, T: 2.3 },   // the waterline wanders this much up the pebbles (m), every T seconds
  // water body (linear): single-scattering colour over deep water / over the shallows, extinction per metre
  deep: [0.0075, 0.0540, 0.0680],
  shallow: [0.0170, 0.1120, 0.1010],
  harbour: [0.0110, 0.0460, 0.0400],
  shallowFalloff: 0.24,
  extinction: 0.27,
  airHaze: { start: 1400, k: 0.00007 },   // = AIR_HAZE of terrain/leman/material.js
  ripple: { open: [0.40, 0.60], calm: [0.035, 0.34], slick: 0.34 },   // ripple strength = a + b * gust; inside a slick: x slick
};

/** Wave numbers of the lake, in the shape the sea publishes ({ swell, comps, wind }). */
export function makeLakeSpec(CONFIG, makeRng) {
  const wind = unit([CONFIG.wind.dir.x, CONFIG.wind.dir.y]);
  const rng = makeRng((CONFIG.seed % 100000) + 6151);
  const comps = LAKE.waves.map((d) => {
    const k = TAU / d.lambda;
    return { lambda: d.lambda, amp: d.amp, dir: rot(wind, d.turn), q: d.q, k, omega: Math.sqrt(G * k), phase: rng() * TAU };
  });
  // "swell": the dominant wind wave, for consumers that want a period and a direction (audio, boats). No surf.
  const T = TAU / comps[1].omega;
  const swell = {
    T, omega: TAU / T, c0: G * T / TAU, dir: comps[1].dir, amp: comps[1].amp,
    refDepth: 9.0, breakRatio: 0.42, runup: LAKE.lap.amp, sheet: 0, wetTop: LAKE.wetTop,
  };
  return { kind: 'lake', swell, comps, wind };
}
