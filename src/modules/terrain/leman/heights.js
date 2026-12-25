// Léman: height source of the terrain module.
//
//  * Inside world.bounds: exactly the shared world (world.height on the double-track formation, the station yards
//    and platforms, where the earthworks are sharper than the baked height field; heightField.sample elsewhere).
//  * Outside world.bounds: the same world function continues, with the far field laid over it:
//      - the lake keeps its full width (the Savoy shore is ~4.2 km across the water, it only closes in at Geneva),
//      - low wooded hills behind the Savoy shore and behind Geneva's left bank,
//      - the foot of the Jura rolling on beyond the detailed slope, land beyond both ends of the line.
//    The mountains themselves (Jura crest, Salève, pre-Alps, Alps) are the panorama mesh (leman/panorama.js),
//    which continues this very function beyond the edge of the terrain mesh.
import { fbm2, ridged2, noise2, smoothstep, clamp } from '../../../core/noise.js';

const SEED = 5521;
const FAR_Z = 1180;            // north of this z the world's far bank is a constant placeholder: we take over

export function createLemanHeights(world, hf) {
  const b = world.bounds;
  const stations = world.stations;
  const second = world.secondTrack ? world.secondTrack.offset : 0;

  const outside = (x, z) => Math.max(b.x0 - x, x - b.x1, b.z0 - z, z - b.z1, 0);

  /** x of the far (Savoy / Geneva left bank) waterline. Equals world.farShoreX where the world defines it. */
  function farShoreX(z) {
    const w = world.farShoreX(z);
    if (z >= FAR_Z) return w;
    const d = FAR_Z - z;
    return w + 1850 * (1 - Math.exp(-d / 250)) + 170 * noise2(z / 1300, 3.1, SEED) * smoothstep(0, 700, d)
      + 60 * noise2(z / 420, 7.7, SEED + 1) * smoothstep(0, 500, d);
  }
  /** > 0 on land, < 0 on the lake (same as world.shoreDist inside the bounds). */
  function shoreDist(x, z) {
    return Math.max(world.shoreX(z) - x, x - farShoreX(z));
  }
  /** Hills behind the far shore: a = metres inland from the far waterline. */
  function farBankRise(a, x, z) {
    // (low: across 4 km of water the Savoy shore is a thin dark line under the pre-Alps, not a wall)
    return 0.02 * a * (1 - 0.5 * smoothstep(600, 2000, a))
      + (8 + 34 * ridged2(x / 1100 + 3.3, z / 1100 - 1.7, 4, SEED + 2)) * smoothstep(60, 900, a);
  }

  function far(x, z, dOut) {
    const fade = smoothstep(0, 650, dOut);
    const sx = world.shoreX(z);
    // the Rhône leaves the lake as a narrow channel that the world continues for ever: close it with rising ground
    const endClose = 46 * smoothstep(2150, 2800, z);
    if (x > sx) {
      const fx = farShoreX(z);
      if (z < FAR_Z) {
        if (x < fx) {
          const a = Math.min(x - sx, fx - x);
          return Math.max(-22, -(0.10 * a + 0.0009 * a * a));
        }
        const a = x - fx;
        return 1.9 * (1 - Math.exp(-a / 6)) + 9 * smoothstep(20, 420, a) + farBankRise(a, x, z);
      }
      let h = world.height(x, z);
      if (x > fx) h += farBankRise(x - fx, x, z) * fade * smoothstep(0, 300, x - b.x1 + 300 * smoothstep(b.z1 - 300, b.z1 + 300, z));
      return h + endClose;
    }
    // the near bank: the foot of the Jura (kept low: the sun is only 6.5 degrees above this side), and both ends
    const roll = 30 * Math.max(0, fbm2(x / 800 + 1.3, z / 800 + 4.1, 3, SEED + 3)) + 10 * fbm2(x / 260, z / 260, 3, SEED + 4);
    return world.height(x, z) + roll * fade + endClose;
  }

  function sharpEarthworks(x, z, trackOffset) {
    if (trackOffset < 9.5) return true;
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i], p = st.platform, y = st.yard;
      if (x > p.x0 - 8 && x < p.x1 + 5 && z > p.z0 - 20 && z < p.z1 + 20) return true;
      if (y && x > y.x0 - 9 && x < y.x1 + 9 && z > y.z0 - 9 && z < y.z1 + 9) return true;
      if (st.pad && x > st.pad.x0 - 4 && x < st.pad.x1 + 4 && z > st.pad.z0 - 4 && z < st.pad.z1 + 4 && Math.min(x - st.pad.x0, st.pad.x1 - x) < 12) return true;
    }
    return false;
  }

  const api = {
    outside, farShoreX, shoreDist, secondOffset: second,
    lastCape: 0,
    /** trackOffset: metres outside the strip between the two main tracks' centre lines (1e9 if unknown / far). */
    height(x, z, trackOffset = 0) {
      const dOut = outside(x, z);
      if (dOut > 0) return far(x, z, dOut);
      if (sharpEarthworks(x, z, trackOffset)) return world.height(x, z);
      return hf.sample(x, z);
    },
    /** The far-field function on its own (used by the panorama beyond the terrain mesh). */
    farHeight(x, z) { return far(x, z, Math.max(outside(x, z), 1e-3)); },
  };
  return api;
}
