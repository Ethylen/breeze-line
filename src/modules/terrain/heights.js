// Terrain height sources for the terrain module.
//
//  * Inside world.bounds the surface is exactly the shared world: world.height close to the railway and the
//    stations (the earthworks have features far smaller than the baked height field), the ~20x cheaper
//    heightField.sample everywhere else.
//  * Outside world.bounds the same function simply continues (world.height is defined everywhere) and the
//    "far backdrop" is added on top: inland mountain ranges and big capes north and south that close the
//    view along the coast. The additions fade in from zero at the bounds, so nothing that other modules
//    place with world.height is affected.
import { fbm2, ridged2, smoothstep, clamp } from '../../core/noise.js';

const SEED = 7741;

/**
 * Capes of the far coast: a spine from the mainland (x0,z0) out to the tip (x1,z1), half-width w, height h.
 * All of them stay well to the right (north) or behind (south) of the sun's azimuth as seen from the line,
 * so the sun always sets over open water.
 */
const CAPES = [
  { x0: 520, z0: 3250, x1: -760, z1: 3720, w: 430, h: 250, seed: 1 },    // first northern cape
  { x0: 900, z0: 4950, x1: -1700, z1: 5550, w: 640, h: 400, seed: 2 },   // far northern cape
  { x0: 560, z0: -2250, x1: -900, z1: -2720, w: 450, h: 230, seed: 3 },  // first southern cape
  { x0: 900, z0: -3900, x1: -1900, z1: -4450, w: 620, h: 380, seed: 4 }, // far southern cape
];

/** Height of the far capes at (x, z) before the bounds fade (0 away from them). */
export function capeHeight(x, z) {
  let sum = 0;
  for (let i = 0; i < CAPES.length; i++) {
    const c = CAPES[i];
    const ex = c.x1 - c.x0, ez = c.z1 - c.z0;
    const t = clamp(((x - c.x0) * ex + (z - c.z0) * ez) / (ex * ex + ez * ez), 0, 1);
    const dx = x - (c.x0 + ex * t), dz = z - (c.z0 + ez * t);
    const d2 = (dx * dx + dz * dz) / (c.w * c.w);
    if (d2 > 5) continue;
    // long back that drops towards the tip, with a broken ridge line
    const ridge = 0.55 + 0.75 * ridged2(x / 900 + c.seed * 7.3, z / 900 - c.seed * 3.1, 4, SEED + c.seed);
    sum += c.h * (1 - 0.6 * t * t) * Math.exp(-d2 * 1.5) * ridge;
  }
  return sum;
}

/** Inland mountain ranges of the backdrop (before the bounds fade). */
function rangeHeight(x, z) {
  const inland = smoothstep(700, 3300, x);
  if (inland <= 0) return 0;
  const big = 0.5 + 0.5 * fbm2(x / 3900 + 2.7, z / 3900 - 1.1, 3, SEED + 11);
  const rid = ridged2(x / 2300 + 0.4, z / 2300 + 5.2, 5, SEED + 12);
  const range1 = Math.exp(-((x - 2500) * (x - 2500)) / (2 * 900 * 900));
  const range2 = smoothstep(2900, 5200, x);
  return inland * (60 + 250 * big * rid + range1 * (90 + 260 * rid) + range2 * (240 + 520 * big * (0.35 + 0.65 * rid)));
}

/**
 * @param world the shared world
 * @param hf    ctx.shared.heightField
 */
export function createHeights(world, hf) {
  const b = world.bounds;
  const stations = world.stations;

  /** Metres outside the detailed world (0 inside). */
  function outside(x, z) {
    return Math.max(b.x0 - x, x - b.x1, b.z0 - z, z - b.z1, 0);
  }

  // world.height is only needed where the earthworks are sharper than the baked height field can hold:
  // the formation and its shoulders, and the cut bench between the track and the platforms.
  function sharpEarthworks(x, z, trackOffset) {
    if (trackOffset < 9.5) return true;
    for (let i = 0; i < stations.length; i++) {
      const p = stations[i].platform;
      if (x > p.x0 - 8 && x < p.x1 + 5 && z > p.z0 - 20 && z < p.z1 + 20) return true;
    }
    return false;
  }

  const api = {
    outside,
    /** Set by height(): how much of the last returned height came from a far cape (metres). */
    lastCape: 0,
    /**
     * Terrain surface height.
     * @param trackOffset lateral distance to the track centre line if known (1e9 otherwise): decides
     *                    whether the exact (slow) world.height is needed.
     */
    height(x, z, trackOffset = 0) {
      const dOut = outside(x, z);
      if (dOut > 0) {
        const fade = smoothstep(0, 650, dOut);
        const cape = capeHeight(x, z) * fade;
        api.lastCape = cape;
        return world.height(x, z) + cape + rangeHeight(x, z) * fade;
      }
      api.lastCape = 0;
      if (sharpEarthworks(x, z, trackOffset)) return world.height(x, z);
      return hf.sample(x, z);
    },
  };
  return api;
}
