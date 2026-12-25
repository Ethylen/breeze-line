// Terrain mesh: a static, crack-free level-of-detail mesh built on a lattice that follows the railway.
//
// Lattice.  Vertices live on an integer lattice (i, k) in "track space": z = k * D and p = i * D, where p is
// the lateral offset from the track centre line near the railway and blends into the plain world x further
// out:  x = p + trackX(z) * f(|p|).  Columns of the lattice therefore run parallel to the rails, so the
// formation shoulders (+-3.4 m = +-2 columns) and the embankment slopes are straight edges of the mesh
// instead of a saw-tooth, and a regular grid is left far away from the line.
//
// Level of detail.  A quadtree over the lattice; a leaf of level L is an 8x8 quad tile with a vertex
// spacing of D * 2^L (1.7 m ... 218 m).  Tiles are refined by their distance to the part of the line the
// cameras travel along, plus a thinner strip along the rest of the railway so the track bed is always
// resolved.
//
// Cracks.  Where a tile borders a coarser one, the vertices on that edge are snapped onto the coarser
// tile's vertices (the surplus triangles collapse and are dropped). All vertices are shared through one
// table keyed by lattice position, so the mesh is watertight with no T-junctions and no skirts.
import { smoothstep, clamp } from '../../core/noise.js';

export const LATTICE = 1.7;          // metres, vertex spacing of level 0 (FORMATION_HALF_WIDTH / 2)
const N = 8;                         // quads per tile side
const LMAX = 7;                      // coarsest level
const ROOT = N << LMAX;              // root tile size in lattice units (1740.8 m)
const I0 = -2 * ROOT, I1 = 3 * ROOT; // lattice coverage: p from -3.5 km (sea) to +5.2 km (inland)
const K0 = -3 * ROOT, K1 = 4 * ROOT; // z from -5.2 km to +7 km
const GW = (I1 - I0) / N, GH = (K1 - K0) / N;
/** World extent of the lattice (metres; x is exact away from the track warp, i.e. at all four edges). */
export const EXTENT = { x0: I0 * LATTICE, x1: I1 * LATTICE, z0: K0 * LATTICE, z1: K1 * LATTICE };

// Outer radius (metres from the camera corridor) of each level, per quality tier. The low tier has no
// level 0 at all (3.4 m is its finest spacing, still two columns per formation shoulder).
const LEVEL_RADIUS = {
  low:    [0, 54, 150, 370, 900, 2200, 1e9],
  medium: [26, 92, 240, 580, 1400, 3000, 1e9],
  high:   [38, 112, 290, 700, 1650, 3600, 1e9],
  ultra:  [46, 128, 330, 800, 1900, 4000, 1e9],
};

/** Lateral warp weight: 1 near the line (lattice follows the track), 0 far away (plain world grid). */
const warpWeight = (p) => 1 - smoothstep(80, 800, Math.abs(p));

/**
 * Everything that depends on the route. The defaults are the coast (the original literals); the Léman route
 * passes its own set (terrain/leman/params.js). `masks` replaces the per-vertex mask pass and may return an
 * extra per-vertex attribute.
 */
const COAST = {
  zClamp: [-755, 1655],        // track x per lattice row is taken inside this z range
  ride: [-130, 1100],          // the ridden part of the line (camera corridor)
  rail: [-760, 1660],          // the whole railway
  offRange: [-775, 1675],      // where the lattice offset counts as a distance to the track
  slabs: [180, 500, 820],      // z limits of the near chunks
  names: ['near-south', 'near-beach', 'near-inlet', 'near-north', 'middle', 'backdrop'],
  latShift: null,              // (i) => metres: lateral nudge of a lattice column
  waterSide: -1,
  trackOffset: null,           // (i, z) => distance used by heights.height to decide on exact earthworks
  masks: null,                 // ({ count, px, py, pz, vi, vk, D }) => { mask: Float32Array(count*4), extra?: {name, array, itemSize, normalized} }
  levelRadius: null,           // { tier: [radius per level] } replaces LEVEL_RADIUS for the tiers it names
  wetScale: null,              // { tier: k } tiles lying wholly under `wetDepth` of water count as k times further away
  wetDepth: -1.5,
};

export function buildTerrainGeometry({ THREE, world, heights, quality, route = null }) {
  const P = route ? { ...COAST, ...route } : COAST;
  const D = LATTICE;
  const radius = (P.levelRadius && P.levelRadius[quality.tier]) || LEVEL_RADIUS[quality.tier] || LEVEL_RADIUS.high;
  const wetScale = (P.wetScale && P.wetScale[quality.tier]) || 0;
  const minLevel = radius[0] > 0 ? 0 : 1;

  // ---- track x per lattice row -------------------------------------------------------------------
  const trackX = new Float32Array(K1 - K0 + 1);
  for (let k = K0; k <= K1; k++) trackX[k - K0] = world.track.xAtZ(clamp(k * D, P.zClamp[0], P.zClamp[1]));
  const latShift = P.latShift;
  const xAt = latShift
    ? (i, k) => { const p = i * D + latShift(i); return p + trackX[k - K0] * warpWeight(p); }
    : (i, k) => { const p = i * D; return p + trackX[k - K0] * warpWeight(p); };

  // ---- quadtree -------------------------------------------------------------------------------
  // Camera corridor: the ridden part of the line (z -130 .. 1100) in track space; the rest of the railway
  // (z -760 .. 1660) counts as "42 m away" so it gets a 3.4 m strip that resolves the track bed.
  function corridorDistance(p0, p1, z0, z1) {
    const dp = Math.max(p0, -p1, 0);
    const d1 = Math.hypot(dp, Math.max(z0 - P.ride[1], P.ride[0] - z1, 0));
    const d2 = radius[0] + 4 + 2.5 * Math.hypot(dp, Math.max(z0 - P.rail[1], P.rail[0] - z1, 0));
    return Math.min(d1, d2);
  }
  // deep, flat sea bed is not meshed (one big quad lies under all of it)
  function isDeepSea(i0, k0, size) {
    if (P.waterSide > 0) { if (xAt(i0, k0) < 150 && xAt(i0, k0 + size) < 150) return false; }
    else if (xAt(i0 + size, k0) > -150 && xAt(i0 + size, k0 + size) > -150) return false;
    for (let b = 0; b <= 4; b++) {
      for (let a = 0; a <= 4; a++) {
        const i = i0 + (size * a >> 2), k = k0 + (size * b >> 2);
        if (heights.height(xAt(i, k), k * D, 1e9) > -21.95) return false;
      }
    }
    return true;
  }

  // (route option) a tile whose every lattice point lies under water: the bed needs no detail there
  function isSubmerged(i0, k0, size) {
    const st = size / N;
    for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) {
      if (heights.height(xAt(i0 + a * st, k0 + b * st), (k0 + b * st) * D, 1e9) > P.wetDepth) return false;
    }
    return true;
  }
  const tileDistance = wetScale
    ? (L, i0, k0, size) => {
      const d = corridorDistance(i0 * D, (i0 + size) * D, k0 * D, (k0 + size) * D);
      return d < radius[L - 1] && L <= 5 && isSubmerged(i0, k0, size) ? d * wetScale : d;
    }
    : (L, i0, k0, size) => corridorDistance(i0 * D, (i0 + size) * D, k0 * D, (k0 + size) * D);

  const leaves = []; // flat triples: level, i0, k0
  const levelGrid = new Int8Array(GW * GH).fill(-1);
  function visit(L, i0, k0) {
    const size = N << L;
    if (isDeepSea(i0, k0, size)) return;
    if (L > minLevel && tileDistance(L, i0, k0, size) < radius[L - 1]) {
      const h = size >> 1;
      visit(L - 1, i0, k0); visit(L - 1, i0 + h, k0); visit(L - 1, i0, k0 + h); visit(L - 1, i0 + h, k0 + h);
      return;
    }
    leaves.push(L, i0, k0);
    const gx = (i0 - I0) / N, gz = (k0 - K0) / N, gs = size / N;
    for (let b = 0; b < gs; b++) levelGrid.fill(L, (gz + b) * GW + gx, (gz + b) * GW + gx + gs);
  }
  for (let k0 = K0; k0 < K1; k0 += ROOT) for (let i0 = I0; i0 < I1; i0 += ROOT) visit(LMAX, i0, k0);

  const levelAtCell = (gx, gz) => (gx < 0 || gz < 0 || gx >= GW || gz >= GH ? -1 : levelGrid[gz * GW + gx]);

  // ---- shared vertex table --------------------------------------------------------------------
  // (an open-addressing hash on typed arrays: several times faster than Map for a few 100k integer keys)
  const KEY = 32768;
  const key = (i, k) => (i - I0 + 4096) * KEY + (k - K0 + 4096);
  let hashBits = 19, hashKeys = new Int32Array(1 << hashBits).fill(-1), hashIds = new Int32Array(1 << hashBits);
  let cap = 1 << 18, count = 0;
  let vi = new Int32Array(cap), vk = new Int32Array(cap), vlev = new Uint8Array(cap);
  const slotOf = (q) => {
    const m = (1 << hashBits) - 1;
    let s = Math.imul(q, -1640531535) >>> (32 - hashBits);
    while (hashKeys[s] !== -1 && hashKeys[s] !== q) s = (s + 1) & m;
    return s;
  };
  /** id of the vertex at lattice (i, k), or -1 */
  const find = (i, k) => { const s = slotOf(key(i, k)); return hashKeys[s] === -1 ? -1 : hashIds[s]; };
  function grow() {
    cap *= 2; hashBits++;
    const a = new Int32Array(cap); a.set(vi); vi = a;
    const c = new Int32Array(cap); c.set(vk); vk = c;
    const l = new Uint8Array(cap); l.set(vlev); vlev = l;
    hashKeys = new Int32Array(1 << hashBits).fill(-1); hashIds = new Int32Array(1 << hashBits);
    for (let id = 0; id < count; id++) { const s = slotOf(key(vi[id], vk[id])); hashKeys[s] = key(vi[id], vk[id]); hashIds[s] = id; }
  }
  function vertex(i, k, L) {
    const q = key(i, k);
    let s = slotOf(q);
    if (hashKeys[s] === -1) {
      if (count === cap) { grow(); s = slotOf(q); }
      hashKeys[s] = q; hashIds[s] = count;
      vi[count] = i; vk[count] = k; vlev[count] = L;
      return count++;
    }
    const id = hashIds[s];
    if (L < vlev[id]) vlev[id] = L;
    return id;
  }
  const snap = (c, stride) => Math.round(c / stride) * stride;

  const nLeaves = leaves.length / 3;
  const tileVerts = new Int32Array(nLeaves * (N + 1) * (N + 1));
  for (let t = 0, o = 0; t < nLeaves; t++) {
    const L = leaves[t * 3], i0 = leaves[t * 3 + 1], k0 = leaves[t * 3 + 2];
    const S = 1 << L, size = N << L;
    const gx = (i0 - I0) / N, gz = (k0 - K0) / N, gs = size / N;
    const lw = levelAtCell(gx - 1, gz), le = levelAtCell(gx + gs, gz), ls = levelAtCell(gx, gz - 1), ln = levelAtCell(gx, gz + gs);
    for (let b = 0; b <= N; b++) {
      for (let a = 0; a <= N; a++) {
        let i = i0 + a * S, k = k0 + b * S;
        if (a === 0 && lw > L) k = snap(k, 1 << lw);
        else if (a === N && le > L) k = snap(k, 1 << le);
        if (b === 0 && ls > L) i = snap(i, 1 << ls);
        else if (b === N && ln > L) i = snap(i, 1 << ln);
        tileVerts[o++] = vertex(i, k, L);
      }
    }
  }

  // ---- heights -----------------------------------------------------------------------------------
  const px = new Float32Array(count), py = new Float32Array(count), pz = new Float32Array(count);
  const cape = new Float32Array(count);
  const trackOffset = P.trackOffset || ((i, z) => (z > P.offRange[0] && z < P.offRange[1] ? Math.abs(i * D) : 1e9));
  for (let v = 0; v < count; v++) {
    const i = vi[v], k = vk[v], x = xAt(i, k), z = k * D;
    px[v] = x; pz[v] = z;
    py[v] = heights.height(x, z, trackOffset(i, z));
    cape[v] = heights.lastCape;
  }

  // ---- normals (central differences over the lattice, at the spacing of the finest tile using the vertex;
  //      one-sided where a neighbour does not exist, i.e. along borders to coarser tiles) -------------
  const nx = new Float32Array(count), ny = new Float32Array(count), nz = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    const i = vi[v], k = vk[v], S = 1 << vlev[v];
    let e = find(i + S, k), w = find(i - S, k), n = find(i, k + S), s = find(i, k - S);
    if (e < 0) e = v; if (w < 0) w = v; if (n < 0) n = v; if (s < 0) s = v;
    const dh_p = py[e] - py[w], dx_p = px[e] - px[w] || 1;
    const dh_z = py[n] - py[s], dx_z = px[n] - px[s], dz_z = pz[n] - pz[s] || 1;
    // tangentZ x tangentP
    const ax = -dz_z * dh_p, ay = dz_z * dx_p, az = dx_z * dh_p - dh_z * dx_p;
    const l = 1 / Math.hypot(ax, ay, az);
    nx[v] = ax * l; ny[v] = ay * l; nz[v] = az * l;
  }

  // ---- per-vertex masks: shore distance, track distance, inlet, station pad -----------------------
  const custom = P.masks ? P.masks({ count, px, py, pz, vi, vk, D }) : null;
  const mask = custom ? custom.mask : new Float32Array(count * 4);
  const extraAttr = custom && custom.extra ? custom.extra : null;
  const near = {};
  const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  const br = world.bridge;
  for (let v = 0; v < count && !custom; v++) {
    const x = px[v], z = pz[v];
    const shore = cape[v] > 2 ? 400 : x - world.shoreX(z);
    // distance to the railway: exact close to it, the lattice offset further out, "far" on the viaduct
    let td = 60;
    const off = Math.abs(vi[v] * D);
    if (off < 60 && z > P.offRange[0] && z < P.offRange[1]) {
      td = off;
      if (off < 18) { world.track.nearest(x, z, near); if (near.found) td = near.dist; }
      if (td < 30 && z > 500 && z < 600) {
        world.track.nearest(x, z, near);
        if (near.s > br.s0 - 2 && near.s < br.s1 + 2) td = 60;
      }
    }
    const inlet = (x > -320 && x < 260 && z > 420 && z < 720) ? world.inletMask(x, z) : 0;
    let pad = 0;
    for (let s = 0; s < world.stations.length; s++) {
      const st = world.stations[s];
      if (Math.abs(z - st.stopZ) > 220 || Math.abs(x - st.trackX) > 80) continue;
      pad = Math.max(pad, 1 - smoothstep(0, 5, Math.min(rectDist(x, z, st.pad), rectDist(x, z, st.platform))));
    }
    mask[v * 4] = clamp(shore, -400, 800); mask[v * 4 + 1] = td; mask[v * 4 + 2] = inlet; mask[v * 4 + 3] = pad;
  }

  // ---- chunks ---------------------------------------------------------------------------------
  // near (levels 0-2) in four slabs along the line, then the middle distance, then the far backdrop
  // (two slabs on the low tier: draw calls are what phones pay for)
  const SLABS = quality.level === 0 ? [P.slabs[1], 1e9, 1e9] : P.slabs;
  const chunkOf = (L, k0, size) => {
    if (L >= 5) return 5;
    if (L >= 3) return 4;
    const zc = (k0 + size / 2) * D;
    return zc < SLABS[0] ? 0 : zc < SLABS[1] ? 1 : zc < SLABS[2] ? 2 : 3;
  };
  const NAMES = P.names;
  const tilesByChunk = NAMES.map(() => []);
  for (let t = 0; t < nLeaves; t++) tilesByChunk[chunkOf(leaves[t * 3], leaves[t * 3 + 2], N << leaves[t * 3])].push(t);

  const local = new Int32Array(count), order = new Int32Array(count);
  const chunks = [];
  let triangles = 0;
  for (let c = 0; c < NAMES.length; c++) {
    const tiles = tilesByChunk[c];
    if (!tiles.length) continue;
    local.fill(-1);
    let nLocal = 0;
    const index = new Uint32Array(tiles.length * N * N * 6 + (c === 5 ? 6 : 0));
    let ni = 0;
    const loc = (g) => { let l = local[g]; if (l < 0) { l = local[g] = nLocal; order[nLocal++] = g; } return l; };
    for (const t of tiles) {
      const base = t * (N + 1) * (N + 1);
      for (let b = 0; b < N; b++) {
        for (let a = 0; a < N; a++) {
          const o = base + b * (N + 1) + a;
          const v00 = tileVerts[o], v10 = tileVerts[o + 1], v01 = tileVerts[o + N + 1], v11 = tileVerts[o + N + 2];
          // split along the diagonal with the smaller height difference (follows ridges and creases)
          if (Math.abs(py[v00] - py[v11]) <= Math.abs(py[v10] - py[v01])) {
            if (v00 !== v01 && v01 !== v11 && v00 !== v11) { index[ni++] = loc(v00); index[ni++] = loc(v01); index[ni++] = loc(v11); }
            if (v00 !== v11 && v11 !== v10 && v00 !== v10) { index[ni++] = loc(v00); index[ni++] = loc(v11); index[ni++] = loc(v10); }
          } else {
            if (v00 !== v01 && v01 !== v10 && v00 !== v10) { index[ni++] = loc(v00); index[ni++] = loc(v01); index[ni++] = loc(v10); }
            if (v10 !== v01 && v01 !== v11 && v10 !== v11) { index[ni++] = loc(v10); index[ni++] = loc(v01); index[ni++] = loc(v11); }
          }
        }
      }
    }
    const extra = c === 5 ? 4 : 0; // the deep sea floor quad
    const nv = nLocal + extra;
    const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), aMask = new Float32Array(nv * 4);
    const ex = extraAttr ? new extraAttr.array.constructor(nv * extraAttr.itemSize) : null;
    for (let l = 0; l < nLocal; l++) {
      const g = order[l];
      position[l * 3] = px[g]; position[l * 3 + 1] = py[g]; position[l * 3 + 2] = pz[g];
      normal[l * 3] = nx[g]; normal[l * 3 + 1] = ny[g]; normal[l * 3 + 2] = nz[g];
      aMask[l * 4] = mask[g * 4]; aMask[l * 4 + 1] = mask[g * 4 + 1]; aMask[l * 4 + 2] = mask[g * 4 + 2]; aMask[l * 4 + 3] = mask[g * 4 + 3];
      if (ex) for (let q = 0; q < extraAttr.itemSize; q++) ex[l * extraAttr.itemSize + q] = extraAttr.array[g * extraAttr.itemSize + q];
    }
    if (extra) {
      const R = 13000, o = nLocal;
      const corners = [[-R, -R], [-R, R], [R, -R], [R, R]];
      corners.forEach(([x, z], j) => {
        position.set([x, -22.6, z], (o + j) * 3); normal.set([0, 1, 0], (o + j) * 3); aMask.set([-400, 60, 0, 0], (o + j) * 4);
      });
      index[ni++] = o; index[ni++] = o + 1; index[ni++] = o + 3; index[ni++] = o; index[ni++] = o + 3; index[ni++] = o + 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('aMask', new THREE.BufferAttribute(aMask, 4));
    if (ex) geometry.setAttribute(extraAttr.name, new THREE.BufferAttribute(ex, extraAttr.itemSize, !!extraAttr.normalized));
    geometry.setIndex(new THREE.BufferAttribute(nv > 65535 ? index.slice(0, ni) : new Uint16Array(index.subarray(0, ni)), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    triangles += ni / 3;
    chunks.push({ name: NAMES[c], geometry, near: c < 4, triangles: ni / 3, vertices: nv });
  }
  return { chunks, triangles, vertices: count, leaves: nLeaves };
}
