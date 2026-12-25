// Léman route: everything of the terrain module that is specific to it.
//   heights.js   height source (shared world inside the bounds; full-width lake, Savoy shore, foothills outside)
//   params.js    mesher inputs: z ranges, lake on +X, both tracks and the yards exact, per-vertex masks + land cover
//   material.js  the ground: meadows, vineyards, terrace walls, woods, towns, forecourts, ballast, shore, quays
//   rocks.js     shore armour, river blocks, embankment armour, erratics
//   panorama.js  the far panorama from world.backdrop (own material)
import { createLemanHeights } from './heights.js';
import { lemanRoute, parcelTable, PARCEL } from './params.js';

export { createLemanGroundMaterial } from './material.js';
export { createLemanRocks } from './rocks.js';
export { createPanorama } from './panorama.js';

export function prepare({ world, hf }) {
  const heights = createLemanHeights(world, hf);
  const parcels = parcelTable(world);
  return { heights, parcels, route: lemanRoute({ world, heights, parcels }) };
}

/** Extra handles on ctx.shared.terrain (the coast keys are all there already). */
export function publish({ ctx, lm, panorama, worldMap }) {
  const { world } = ctx;
  const t = ctx.shared.terrain;
  t.panorama = panorama ? {
    mesh: panorama.mesh, center: panorama.center, radius: panorama.radius,
    skylineElevation: panorama.skylineElevation,     // (azimuthDeg from +Z towards +X) => degrees above the horizon
    snowLine: panorama.snowLine,
  } : null;
  t.farShoreX = lm.heights.farShoreX;                // far waterline incl. the Savoy shore outside world.bounds
  t.shoreDist = lm.heights.shoreDist;                // > 0 land, < 0 lake, valid outside world.bounds too
  // the ground draws a vine row on every integer of (x * -rowZ + z * rowX) / rowSpacing (rowX/Z from world.cover)
  t.vineRows = { phase: 0, parcel: { x: PARCEL.X, z: PARCEL.Z, shift: PARCEL.SHIFT } };
  // where the standing or passing train would be in the baked shadow of the land (report / debugging)
  t.sunReport = () => {
    const out = [];
    const tr = world.track, rz = world.rideZ || { z0: -200, z1: 1450 };
    for (let z = rz.z0; z <= rz.z1; z += 10) {
      const sAt = tr.sAtZ(z);
      if (world.bridge && sAt > world.bridge.s0 - 4 && sAt < world.bridge.s1 + 4) continue;   // the deck is high above the shaded river
      const vis = worldMap.sunVisibilityAt(tr.xAtZ(z) - 1.6, z);
      if (vis < 0.9) out.push({ z, vis: +vis.toFixed(2) });
    }
    return out;
  };
}
