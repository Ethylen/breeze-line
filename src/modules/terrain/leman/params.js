// Léman: the route-dependent inputs of the terrain mesher (terrain/geometry.js) — z ranges from the world, the
// lake on +X, both main tracks inside the exact-height zone, and the per-vertex masks:
//   aMask  = (signed shore distance, metres outside the double-track ballast strip / station yard, river mouth, station forecourt)
//   aCover = (urban, vineyard envelope, forest, quay) from world.cover(), 8 bit
import { smoothstep, clamp, fbm2 } from '../../../core/noise.js';

export const PARCEL = { X: 62, Z: 88, SHIFT: 31, GRID: 64, OX: 32, OZ: 16 };   // vineyard parcel grid of world.cover()

/** Per-parcel table (GRID x GRID cells): planted flag and row direction, straight from world.cover(). */
export function parcelTable(world) {
  const { X, Z, SHIFT, GRID, OX, OZ } = PARCEL;
  const data = new Float32Array(GRID * GRID * 4);
  const c = {};
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const cx = i - OX, cz = j - OZ;
      const x = cx * X - SHIFT * (cz & 1) + X / 2, z = cz * Z + Z / 2;
      world.cover(x, z, c);
      const o = (j * GRID + i) * 4;
      data[o] = c.parcel ? 1 : 0; data[o + 1] = c.rowX; data[o + 2] = c.rowZ;
      // a stable random per parcel (colour of the crop / of the meadow)
      let hsh = Math.imul(cx * 374761393 + cz * 668265263, 1274126177); hsh ^= hsh >>> 15;
      data[o + 3] = ((hsh >>> 0) % 4096) / 4096;
    }
  }
  return data;
}

const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

export function lemanRoute({ world, heights, parcels }) {
  const tr = world.track, br = world.bridge, off2 = world.secondTrack ? world.secondTrack.offset : 0;
  const Z0 = tr.zMin, Z1 = tr.zMax;
  const ride = world.rideZ || { z0: -200, z1: 1450 };
  const span = ride.z1 - ride.z0;
  const bz0 = tr.pointAt(br.s0).z - 12, bz1 = tr.pointAt(br.s1).z + 12;
  const { X, Z, SHIFT, GRID, OX, OZ } = PARCEL;

  return {
    zClamp: [Z0 + 5, Z1 - 5],
    ride: [ride.z0, ride.z1],
    rail: [Z0, Z1],
    offRange: [Z0 - 15, Z1 + 15],
    slabs: [ride.z0 + span * 0.27, ride.z0 + span * 0.52, ride.z0 + span * 0.77],
    names: ['near-lausanne', 'near-morges', 'near-lacote', 'near-geneve', 'middle', 'far'],
    waterSide: 1,
    // low tier: a tighter fine strip along the line, and the lake bed (seen only through the water) far coarser
    levelRadius: { low: [0, 36, 100, 300, 720, 1700, 1e9] },
    wetScale: { low: 2.6 },
    // the far shoulder of the second main track (-4.3 - 3.4 m) gets a lattice column of its own
    latShift: (i) => (i === -5 ? 0.8 : i === -6 ? 0.4 : 0),
    trackOffset: (i, z) => { if (z <= Z0 - 15 || z >= Z1 + 15) return 1e9; const p = i * 1.7; return Math.max(p, off2 - p, 0); },

    masks({ count, px, py, pz, vi, D }) {
      const mask = new Float32Array(count * 4), cover = new Uint8Array(count * 4);
      const near = {}, c = {}, c2 = {};
      const b = world.bounds;
      for (let v = 0; v < count; v++) {
        const x = px[v], z = pz[v], o = v * 4;
        // ---- railway: metres outside the strip between the two centre lines (0 inside), yards count as track
        let td = 60;
        const p = vi[v] * D, lat0 = Math.max(p, off2 - p, 0);
        if (lat0 < 60 && z > Z0 - 15 && z < Z1 + 15) {
          td = lat0;
          if (lat0 < 20) {
            tr.nearest(x, z, near);
            if (near.found) {
              const lat = near.side * near.dist;
              td = Math.max(lat, off2 - lat, 0);
              if (z > bz0 && z < bz1 && near.s > br.s0 - 2 && near.s < br.s1 + 2) td = 60;
            }
          }
        }
        let pad = 0;
        for (let s = 0; s < world.stations.length; s++) {
          const st = world.stations[s];
          if (st.yard) { const d = rectDist(x, z, st.yard); if (d < td) td = d; }
          const d = rectDist(x, z, st.pad);
          if (d < 3) pad = Math.max(pad, 1 - smoothstep(0, 2.2, d));
        }
        if (td < 3.6) pad = 0;
        mask[o] = clamp(heights.shoreDist(x, z), -400, 800);
        mask[o + 1] = td;
        mask[o + 2] = (x > -120 && x < 260 && z > bz0 - 70 && z < bz1 + 70) ? world.inletMask(x, z) : 0;
        mask[o + 3] = pad;

        // ---- land cover
        if (py[v] < -4) continue;
        if (x < b.x0 - 2600 || x > b.x1 + 400 || z < b.z0 - 1500 || z > b.z1 + 1500) {
          // far field: woods on the upper slopes, fields below (a soft rule, nothing is planted or built there)
          const wood = x > b.x1 ? 0.55 + 0.45 * smoothstep(-0.2, 0.3, fbm2(x / 420, z / 420, 3, 8812)) : 0;
          cover[o + 2] = 255 * Math.max(smoothstep(70, 150, py[v]), wood);
          continue;
        }
        world.cover(x, z, c);
        let env = 0;
        const cz = Math.floor(z / Z), sh = SHIFT * (cz & 1), cx = Math.floor((x + sh) / X);
        const gi = cx + OX, gj = cz + OZ;
        if (gi >= 0 && gj >= 0 && gi < GRID && gj < GRID && parcels[(gj * GRID + gi) * 4] > 0.5) {
          // vineyard weight without the parcel's edge fade (the shader draws the edges): sample it inside the parcel
          const lx = x + sh - cx * X, lz = z - cz * Z;
          const nx = clamp(lx, 3.2, X - 3.2), nz = clamp(lz, 3.2, Z - 3.2);
          if (nx === lx && nz === lz) env = c.vine;
          else env = world.cover(x + nx - lx, z + nz - lz, c2).vine;
        }
        let forest = c.forest;
        // the far bank (Cologny, the Savoy shore): parks and woods between the houses rather than open meadow
        if (x > heights.farShoreX(z) + 25) forest = Math.max(forest, (0.45 + 0.5 * smoothstep(-0.25, 0.3, fbm2(x / 260, z / 260, 3, 8811))) * (1 - c.urban));
        cover[o] = 255 * c.urban; cover[o + 1] = 255 * env; cover[o + 2] = 255 * forest; cover[o + 3] = 255 * c.quay;
      }
      return { mask, extra: { name: 'aCover', array: cover, itemSize: 4, normalized: true } };
    },
  };
}
