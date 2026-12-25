// Léman route: where plants grow. Site sampler, ground-cover habitat mask and the layout of every tree, bush
// and far tree impostor between Lausanne and Genève. Deterministic (own makeRng streams), derived from the
// world definition (world.cover, world.sunLimit, world.landmarks ...) so it lines up with terrain and props.
//
// Geometry facts used here: the lake is on +X; the double-track formation spans lateral -7.7 .. +3.4 m; the
// sun is low on the -X side, so tree tops there are capped by world.sunLimit; on the lake side nothing may
// rise into the view from the +X window seat except in a few "framing" stretches.
import * as THREE from 'three';
import { makeRng, smoothstep, clamp, vnoise2 } from '../../../core/noise.js';

const TAU = Math.PI * 2;

/** Extent of the ground-cover habitat mask (the corridor the cameras see up close). */
export const LEMAN_MASK_REGION = { x0: -330, x1: 310, z0: -330, z1: 1490, res: 2.5 };

// vineyard parcel grid of the core (routes/leman.js: PARCEL_X, PARCEL_Z). Only used to give unplanted parcels
// an identity (orchard or meadow); the vines themselves follow world.cover().
const PARCEL_X = 62, PARCEL_Z = 88;
const hashCell = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Tree kinds of the Léman layout. */
export const KIND = { BROADLEAF: 0, POPLAR: 1, FIR: 2, WILLOW: 3, FRUIT: 4, PLANE: 5 };

export function createLemanPlacement(ctx) {
  const { world } = ctx;
  const hf = ctx.shared.heightField;
  const heightFast = hf ? hf.sample : world.height;
  const track = world.track;
  const FORM_LAKE = world.FORMATION_HALF_WIDTH ?? 3.4;
  const FORM_JURA = (world.secondTrack ? -world.secondTrack.offset : 0) + FORM_LAKE;      // 7.7

  // ---- railway lookup by z (the line is monotonic in z) --------------------------------------------------
  const TZ0 = Math.ceil(track.zMin ?? -895) + 1, TZ1 = Math.floor(track.zMax ?? 1895) - 1, TN = TZ1 - TZ0 + 1;
  const trackXz = new Float32Array(TN), trackCos = new Float32Array(TN), trackYz = new Float32Array(TN);
  const _t = new THREE.Vector3();
  for (let i = 0; i < TN; i++) {
    const s = track.sAtZ(TZ0 + i);
    track.pointAt(s, _t); trackXz[i] = _t.x; trackYz[i] = _t.y;
    trackCos[i] = Math.abs(track.tangentAt(s, _t).z);
  }
  const lutAt = (tab, z) => { const zi = clamp(z - TZ0, 0, TN - 1.001), i = zi | 0; return tab[i] + (tab[i + 1] - tab[i]) * (zi - i); };
  const trackX = (z) => lutAt(trackXz, z);
  const railY = (z) => lutAt(trackYz, z);
  const br = world.bridge;
  const bridgeZ0 = br ? track.pointAt(br.s0, _t).z : 1e9, bridgeZ1 = br ? track.pointAt(br.s1, _t).z : -1e9;

  // ---- views to keep open ------------------------------------------------------------------------------------
  // The two locked-off beauty shots of the ride look ACROSS the land from the Jura side: the viaduct over the
  // Aubonne seen from the slope above the pond (the camera stands 90-130 m from the line, 40-75 m before the
  // bridge), and Nyon castle seen across the line from the meadow. Nothing tall may grow in those sight lines,
  // wherever exactly the director puts the camera; the woods on either side frame the picture.
  const bridgeMidZ = br ? track.pointAt(br.midS, _t).z : 1e9;
  const castle = world.poi?.nyonCastle;
  /** 0 outside, 1 inside a view corridor (soft edge over ~10 m). */
  function viewCorridor(x, z) {
    let v = 0;
    if (br) {
      const d = trackX(z) - x;                                       // metres on the Jura side of the line
      if (d > -12 && d < 165) {
        const k = clamp(d / 110, 0, 1);
        const za = (bridgeZ0 - 26) + ((bridgeMidZ - 92) - (bridgeZ0 - 26)) * k, zb = (bridgeZ1 + 30) + ((bridgeMidZ - 22) - (bridgeZ1 + 30)) * k;
        v = Math.max(v, smoothstep(za - 10, za, z) * (1 - smoothstep(zb, zb + 10, z)) * (1 - smoothstep(150, 165, d)));
      }
    }
    if (castle) {
      // from 40-64 m on the Jura side, 0-40 m beyond the castle's z, to the castle
      const d = trackX(z) - x;
      if (d > -Math.abs(castle.x - trackX(castle.z)) - 10 && d < 82) {
        const k = clamp((d + 20) / 80, 0, 1);
        const za = castle.z - 34 + 26 * k, zb = castle.z + 34 + 16 * k;
        v = Math.max(v, smoothstep(za - 10, za, z) * (1 - smoothstep(zb, zb + 10, z)) * (1 - smoothstep(70, 82, d)));
      }
    }
    return v;
  }

  const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  // keep-out discs: the landmarks props builds (+ the harbour basin edge)
  const discs = [];
  for (const l of world.landmarks || []) if (!l.onWater) discs.push([l.x, l.z, l.r + 5, l.r + 1.5]);
  const stationRects = [];
  for (const s of world.stations) { stationRects.push(s.pad, s.platform); if (s.yard) stationRects.push(s.yard); }

  const _c = {};
  /**
   * Site description at (x, z):
   *   h, slope (rise/run), u shore distance (> 0 land), e = x - trackX (+ = lake side), lat signed lateral
   *   distance from our track (+ = lake side), trackDist, fd distance outside the double-track formation,
   *   station (distance to the nearest yard / platform / forecourt), inlet 0..1, poi / poiGrass (clearance to
   *   the nearest landmark for trees / for grass), bridge (beside the viaduct), and the land cover weights
   *   urban, vine, forest, meadow, quay (+ rowX, rowZ, parcel) of world.cover.
   */
  function site(x, z, o = {}) {
    const h = heightFast(x, z);
    const hx = heightFast(x + 2.5, z) - heightFast(x - 2.5, z), hz = heightFast(x, z + 2.5) - heightFast(x, z - 2.5);
    const zi = clamp(z - TZ0, 0, TN - 1.001), i = zi | 0, f = zi - i;
    const e = x - (trackXz[i] + (trackXz[i + 1] - trackXz[i]) * f);
    let lat = e * trackCos[i], td = Math.abs(lat);
    if (z < TZ0 || z > TZ1) { td = Math.hypot(e, z < TZ0 ? TZ0 - z : z - TZ1); lat = Math.sign(e) * td; }
    let st = 1e3;
    for (let k = 0; k < stationRects.length; k++) { const d = rectDist(x, z, stationRects[k]); if (d < st) st = d; }
    let poi = 1e3, poiGrass = 1e3;
    for (let k = 0; k < discs.length; k++) { const d = discs[k], dd = Math.hypot(x - d[0], z - d[1]); poi = Math.min(poi, dd - d[2]); poiGrass = Math.min(poiGrass, dd - d[3]); }
    world.cover(x, z, _c);
    o.h = h; o.slope = Math.hypot(hx, hz) / 5; o.u = world.shoreDist(x, z); o.e = e; o.lat = lat; o.trackDist = td;
    o.fd = Math.max(lat - FORM_LAKE, -FORM_JURA - lat, 0);
    o.station = st; o.inlet = world.inletMask ? world.inletMask(x, z) : 0; o.poi = poi; o.poiGrass = poiGrass;
    o.bridge = td < 16 && z > bridgeZ0 - 12 && z < bridgeZ1 + 12;
    o.urban = _c.urban; o.vine = _c.vine; o.forest = _c.forest; o.meadow = _c.meadow; o.quay = _c.quay;
    o.rowX = _c.rowX; o.rowZ = _c.rowZ; o.parcel = _c.parcel; o.town = _c.town;
    return o;
  }

  /** Stretches of the lake side where a few tall trees may frame the view (0..1). */
  const frameAt = (z) => smoothstep(0.64, 0.72, vnoise2(z / 46, 3.7, 1877));
  /**
   * Highest allowed top (absolute y) for a plant at a site: the sun's path to the stations on the -X side,
   * the open lake view on the +X side (below the window sill of the passing train, except in framing stretches
   * and down by the shore, where the land lies well below the line).
   */
  function maxTop(x, z, s) {
    let lim = world.sunLimit ? world.sunLimit(x, z) : Infinity;
    if (s.lat > 0 && frameAt(z) < 0.5) lim = Math.min(lim, railY(z) + 1.3 + Math.max(0, s.lat - 60) * 0.05);
    return lim;
  }

  // ---- ground cover mask -----------------------------------------------------------------------------------
  // R rough grass (railway verges, lakeshore, wood edges), G meadow, B reeds (natural shore, the Aubonne pond),
  // A wildflower habitat. Patchiness comes from the shaders.
  function buildMask() {
    const R = LEMAN_MASK_REGION, nx = Math.round((R.x1 - R.x0) / R.res), nz = Math.round((R.z1 - R.z0) / R.res);
    const data = new Uint8Array(nx * nz * 4);
    const s = {};
    for (let j = 1; j < nz - 1; j++) {
      const z = R.z0 + (j + 0.5) * R.res;
      const sx = world.shoreX(z);
      const reedBed = smoothstep(0.42, 0.6, vnoise2(z / 34, 9.1, 2203));       // reed beds alternate with open pebble shore
      for (let i = 1; i < nx - 1; i++) {
        const x = R.x0 + (i + 0.5) * R.res;
        if (x > sx + 9) break;                                                 // open lake
        site(x, z, s);
        if (s.h < -0.7) continue;
        let keep = smoothstep(0.5, 1.8, s.fd) * smoothstep(1.5, 5.0, s.station) * smoothstep(0, 5, s.poiGrass) * (1 - smoothstep(0.3, 0.62, s.urban));
        if (s.bridge) keep *= smoothstep(8, 13, s.trackDist);
        if (keep <= 0) continue;
        const natural = 1 - smoothstep(0.15, 0.5, s.quay);
        const dry = smoothstep(0.55, 1.1, s.h);
        const steep = 1 - smoothstep(0.7, 1.1, s.slope);
        const shore = smoothstep(6.5, 11, s.u) * (1 - 0.9 * s.quay);            // pebble strip / quay paving stay bare
        const open = Math.max(s.meadow, 0.55 * s.forest, 0.5 * smoothstep(0.05, 0.3, s.urban)) * (1 - smoothstep(0.35, 0.6, s.vine));
        // rough: the cess and the earthwork slopes beside the line, the back of the shore, the wood floor
        const verge = (1 - smoothstep(2.5, 9, s.fd)) * (1 - smoothstep(0.3, 0.6, s.vine)) * (s.bridge ? 0 : 1);
        const rough = Math.max(0.75 * verge, 0.6 * smoothstep(7, 10, s.u) * (1 - smoothstep(13, 20, s.u)) * natural, 0.35 * s.forest) * dry * shore;
        const meadow = open * dry * steep * shore * (1 - 0.8 * rough);
        let reed = 0;
        if (s.h < 0.75 && s.trackDist > 9) {
          const wet = smoothstep(-0.6, -0.2, s.h) * (1 - smoothstep(0.3, 0.7, s.h));
          const lake = (Math.abs(s.u) < 9 ? 1 : 0) * natural * reedBed * (1 - smoothstep(0.25, 0.5, s.urban));
          const pond = s.inlet > 0.004 ? 1 : 0;
          reed = wet * Math.max(lake, pond);
        }
        const o = (j * nx + i) * 4;
        data[o] = rough * keep * (1 - reed) * 255; data[o + 1] = meadow * keep * (1 - reed) * 255; data[o + 2] = reed * keep * 255;
        data[o + 3] = meadow * keep * (1 - smoothstep(0.02, 0.2, s.urban)) * 255;
      }
    }
    const tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return { texture: tex, scale: new THREE.Vector2(1 / (R.x1 - R.x0), 1 / (R.z1 - R.z0)), offset: new THREE.Vector2(-R.x0 / (R.x1 - R.x0), -R.z0 / (R.z1 - R.z0)), region: R };
  }

  // ---- occupancy grid so trunks never overlap ----------------------------------------------------------------
  const CELL = 6, occ = new Map();
  const okey = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  function free(x, z, r) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), n = Math.ceil((r + 6) / CELL);
    for (let ix = cx - n; ix <= cx + n; ix++) for (let iz = cz - n; iz <= cz + n; iz++) {
      const a = occ.get(okey(ix, iz));
      if (a) for (const p of a) if (Math.hypot(p[0] - x, p[1] - z) < r + p[2]) return false;
    }
    return true;
  }
  function occupy(x, z, r) {
    const k = okey(Math.floor(x / CELL), Math.floor(z / CELL));
    let a = occ.get(k); if (!a) occ.set(k, (a = []));
    a.push([x, z, r]);
  }
  const groundY = (x, z, td) => (td < 30 ? world.height(x, z) : heightFast(x, z));

  /** Is this spot inside an unplanted parcel of the vineyard belt, and is that parcel an orchard? */
  function orchardAt(x, z, s) {
    if (s.parcel !== 0 || z < 235 || z > 1030 || s.forest > 0.15 || s.urban > 0.12 || s.meadow < 0.6) return false;
    const J = -s.lat;
    if (!((J > 22 && J < 330) || (s.lat > 18 && s.u > 26))) return false;
    const cz = Math.floor(z / PARCEL_Z), cx = Math.floor((x + 31 * (cz & 1)) / PARCEL_X);
    const px = (x + 31 * (cz & 1)) - cx * PARCEL_X, pz = z - cz * PARCEL_Z;
    if (Math.min(px, PARCEL_X - px, pz, PARCEL_Z - pz) < 5) return false;
    return hashCell(cx, cz) < 0.6;
  }

  // =================================================================================================
  // Layout
  // =================================================================================================
  function layout(quality) {
    const rng = makeRng(ctx.CONFIG.seed ^ 0x1e3a17);
    const s = {};
    const countScale = Math.max(0.55, Math.sqrt(quality.density));
    const NEAR = 118;
    // props builds houses where cover.urban > ~0.2 (and loads after us): near trees and hedges stop short of that
    const URBAN_MAX = 0.19;                                         // real geometry within this distance of the line
    // The sun is on the -X side: plants there throw long shadows across the line; on the lake side only close ones matter.
    const casts = (st, sunRange, lakeRange) => st.trackDist < (st.lat < 0 ? sunRange : lakeRange);
    const trees = [], shrubs = [];

    const sizeOf = (kind, r) => {
      // [height, crown radius]
      if (kind === KIND.POPLAR) return [19 + r * 7, 1.9 + r * 0.6];
      if (kind === KIND.FIR) return [14 + r * 9, 3.0 + r * 1.2];
      if (kind === KIND.WILLOW) return [9.5 + r * 3.5, 3.5 + r * 1.1];
      if (kind === KIND.FRUIT) return [3.6 + r * 1.6, 2.0 + r * 0.7];
      if (kind === KIND.PLANE) return [8.2 + r * 1.6, 3.4 + r * 0.6];
      return [10.5 + r * 6.5, 4.0 + r * 2.2];
    };
    /** Try to plant one tree. Returns true when planted. */
    function plant(x, z, kind, r, opt = {}) {
      site(x, z, s);
      if (s.h < 0.9 || s.fd < (opt.fd ?? 6) || s.station < 6 || s.poi < 0 || s.bridge || s.slope > 0.8 || s.inlet > 0.02) return false;
      if (viewCorridor(x, z) > 0.5) return false;
      if (!opt.vineOk && s.vine > 0.25) return false;
      if (!opt.urbanOk && s.urban > URBAN_MAX) return false;
      let [H, R] = sizeOf(kind, r);
      if (opt.scale) { H *= opt.scale; R *= opt.scale; }
      const y = groundY(x, z, s.trackDist) - 0.2;
      const lim = maxTop(x, z, s) - y;
      if (H > lim) {
        // a smaller tree of the same kind, or none: never a poplar stump
        if (lim < H * 0.62 || lim < 3.2 || kind === KIND.POPLAR || kind === KIND.FIR) return false;
        const k = lim / H; H *= k; R *= Math.max(k, 0.8);
      }
      const rr = kind === KIND.POPLAR ? 1.5 : R * 0.62;
      if (!free(x, z, rr)) return false;
      occupy(x, z, rr);
      trees.push({
        x, z, y, kind, H, R, r: R, top: H, topY: y + H, yaw: rng() * TAU, tint: rng(), rnd: rng(),
        caster: casts(s, 90, 30), near: s.trackDist < 55,
      });
      return true;
    }

    // ---- 1. hand-set accents: poplar rows, framing groups by the lake -------------------------------------------
    // [z, lateral offset (+ = lake side), count, step along z, step lateral, kind]
    const rows = [
      [262, -46, 6, 9, -1.5, KIND.POPLAR], [372, -74, 5, 8, 3, KIND.POPLAR], [528, -58, 7, 8.5, -2.5, KIND.POPLAR],
      [640, -64, 6, 9, 2, KIND.POPLAR], [704, -96, 5, 9, 0, KIND.POPLAR], [828, -52, 6, 8.5, -3, KIND.POPLAR],
      [948, -70, 5, 9, 2, KIND.POPLAR], [1090, -44, 5, 9, -2, KIND.POPLAR], [1168, -62, 4, 10, 0, KIND.POPLAR],
      [318, 62, 3, 7, 4, KIND.POPLAR], [742, 54, 3, 8, 5, KIND.POPLAR], [958, 44, 3, 8, 3, KIND.POPLAR],
      [176, -40, 4, 12, 0, KIND.BROADLEAF], [486, -30, 3, 13, -1, KIND.BROADLEAF], [776, -34, 3, 14, 0, KIND.BROADLEAF],
    ];
    for (const [z0, l0, n, dz, dl, kind] of rows) {
      for (let i = 0; i < n; i++) {
        const z = z0 + i * dz + (rng() - 0.5) * 1.2, x = trackX(z) + l0 + i * dl + (rng() - 0.5) * 1.2;
        plant(x, z, kind, 0.3 + rng() * 0.7);
      }
    }

    // ---- 2. plane trees on the quays (pollarded, in a row behind the wall) -------------------------------------------
    for (let z = -60; z < 1480; z += 11.5) {
      const zz = z + (rng() - 0.5) * 1.5, x = world.shoreX(zz) - 12.5 + (rng() - 0.5) * 0.8, r = rng();
      site(x, zz, s);
      if (s.quay < 0.7 || s.u < 9) continue;
      plant(x, zz, KIND.PLANE, r, { urbanOk: true });
    }

    // ---- 3. orchards: the unplanted parcels, fruit trees on a grid aligned with the vine rows ----------------------
    const farTrees = [];
    for (let z = 236; z < 1030; z += 7.4) {
      const tx = trackX(z);
      for (let lx = -330; lx < 200; lx += 7.4) {
        const jx = rng() - 0.5, jz = rng() - 0.5, r = rng();
        const x = tx + lx + jx * 1.6, zz = z + jz * 1.6;
        site(x, zz, s);
        if (!orchardAt(x, zz, s)) continue;
        if (r < 0.1) continue;                                     // a missing tree here and there
        if (s.trackDist < NEAR) plant(x, zz, KIND.FRUIT, r);
        else if (s.h > 1 && s.poi > 0 && viewCorridor(x, zz) < 0.5) farTrees.push({ x, z: zz, y: s.h - 0.15, size: 4.2 + r * 1.8, kind: 0, rnd: rng(), dry: 0.25 + 0.3 * rng() });
      }
    }

    // ---- 4. scattered and woodland trees near the line ---------------------------------------------------------------
    const nearTarget = Math.round(300 * countScale) + trees.length;
    for (let i = 0; i < 60000 && trees.length < nearTarget; i++) {
      const z = -330 + rng() * 1830, lat = (rng() * 2 - 1) * NEAR, r1 = rng(), r2 = rng(), r3 = rng();
      const x = trackX(z) + lat;
      site(x, z, s);
      if (s.h < 0.9 || s.fd < 6 || s.vine > 0.25 || s.urban > URBAN_MAX || s.trackDist > NEAR) continue;
      const clump = vnoise2(x / 38, z / 38, 5501), fine = vnoise2(x / 11, z / 11, 5502);
      const lake = s.lat > 0;
      let d = 0, kind = KIND.BROADLEAF;
      // woods (Coppet, the Aubonne gully): thinner on the lake side, with glades
      const dWood = s.forest > 0.35 ? (lake ? 0.3 * smoothstep(0.35, 0.6, fine) : 0.8) : 0;
      // open land: loose groups, single trees in the meadows, garden trees on the edge of the villages
      const dOpen = s.meadow * (0.012 + 0.11 * smoothstep(0.66, 0.82, clump)) * (lake ? 0.6 : 1) + 0.09 * smoothstep(0.03, 0.14, s.urban);
      // willows and alders by the water
      const dShore = (s.u > 9 && s.u < 26 && s.quay < 0.2 && s.h < 4.5) ? 0.22 * smoothstep(0.5, 0.7, clump) + 0.03 : 0;
      d = Math.max(dWood, dOpen, dShore);
      if (r1 > d) continue;
      if (dShore >= d) kind = r2 < 0.7 ? KIND.WILLOW : KIND.BROADLEAF;
      else if (dWood >= d) kind = r2 < 0.14 ? KIND.FIR : r2 < 0.2 ? KIND.POPLAR : KIND.BROADLEAF;
      else kind = s.urban > 0.05 && r2 < 0.35 ? KIND.FRUIT : r2 < 0.06 ? KIND.FIR : KIND.BROADLEAF;
      plant(x, z, kind, r3);
    }

    // ---- 5. hedges and bushes: garden hedges at the village edges, scrub along the line and the wood edges -----------
    const shrubTarget = Math.round(420 * countScale);
    for (let i = 0; i < 60000 && shrubs.length < shrubTarget; i++) {
      const z = -330 + rng() * 1830, lat = (rng() * 2 - 1) * 95, r1 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
      const x = trackX(z) + lat;
      site(x, z, s);
      if (s.h < 1.0 || s.fd < 3.2 || s.station < 3 || s.poi < 0 || s.bridge || s.vine > 0.2 || s.urban > URBAN_MAX || s.slope > 0.9 || s.inlet > 0.02) continue;
      const clump = vnoise2(x / 21, z / 21, 5601);
      const verge = (1 - smoothstep(4, 15, s.fd)) * 0.10 * smoothstep(0.5, 0.75, clump);            // bramble and hazel on the railway bank
      const edge = s.forest > 0.2 ? 0.25 : 0;
      const garden = 0.14 * smoothstep(0.03, 0.14, s.urban);
      const shoreScrub = (s.u > 8 && s.u < 22 && s.quay < 0.2) ? 0.08 * smoothstep(0.45, 0.7, clump) : 0;
      const d = Math.max(verge, edge, garden, shoreScrub, 0.012 * s.meadow);
      if (r1 > d) continue;
      let w = 1.6 + r3 * 2.4, h = 1.0 + r4 * 1.5;
      const y = groundY(x, z, s.trackDist);
      const lim = maxTop(x, z, s) - y;
      if (h > lim) { if (lim < 0.6) continue; h = lim; }
      if (viewCorridor(x, z) > 0.5) h = Math.min(h, 1.1);
      // the lake-side foreground belongs to the meadow: no dark bramble mounds in front of the window
      if (s.lat > 0 && s.trackDist < 30) { if (s.trackDist < 16) continue; h = Math.min(h, 0.9); w = Math.min(w, 2.2); }
      if (!free(x, z, w * 0.35)) continue;
      occupy(x, z, w * 0.35);
      shrubs.push({ x, z, y: y - 0.1 * h, w, h, yaw: r5 * TAU, species: 0, rnd: rng(), dry: clamp(clump + (rng() - 0.5) * 0.4, 0, 1), caster: casts(s, 40, 14) && h > 0.8 });
    }

    // ---- 6. far trees (impostors): the woods of the upper slope, Sauvabelin, hedgerows, parks -------------------------
    // kind: 0 broadleaf, 1 Lombardy poplar, 2 fir, 3 hedge / scrub mound
    const far = farTrees;
    const farTarget = Math.round(15500 * Math.max(0.42, quality.density)) + far.length;
    const B = world.bounds;
    const sau = world.poi?.sauvabelin;
    for (let i = 0; i < 420000 && far.length < farTarget; i++) {
      const x = B.x0 + 8 + rng() * (B.x1 - B.x0 - 16), z = B.z0 + 8 + rng() * (B.z1 - B.z0 - 16), r1 = rng(), r2 = rng(), r3 = rng();
      const u = world.shoreDist(x, z);
      if (u < 9) continue;
      const h = heightFast(x, z);
      if (h < 1.2) continue;
      const zi = clamp(z - TZ0, 0, TN - 1.001) | 0;
      const e = x - trackXz[zi], td = (z < TZ0 || z > TZ1) ? Math.hypot(e, z < TZ0 ? TZ0 - z : z - TZ1) : Math.abs(e) * trackCos[zi];
      if (td < NEAR) continue;                                   // the near zone has real geometry
      world.cover(x, z, _c);
      if (_c.vine > 0.2 || _c.urban > 0.62) continue;
      if (td < 240 && viewCorridor(x, z) > 0.5) continue;
      let lm = 1e3;
      for (const d of discs) lm = Math.min(lm, Math.hypot(x - d[0], z - d[1]) - d[2]);
      if (lm < 2) continue;
      let st = 1e3;
      for (let k = 0; k < stationRects.length; k++) st = Math.min(st, rectDist(x, z, stationRects[k]));
      if (st < 8) continue;
      const clump = 0.6 * vnoise2(x / 120, z / 120, 6401) + 0.4 * vnoise2(x / 37, z / 37, 6402);
      const upper = _c.forest * smoothstep(250, 420, -e);         // the wooded upper slope
      const hill = sau ? 1 - smoothstep(0.7, 1.2, Math.hypot(x - sau.x, z - sau.z) / 200) : 0;
      const density = Math.max(
        0.9 * _c.forest,
        _c.meadow * (0.012 + 0.16 * smoothstep(0.58, 0.74, clump)),
        0.10 * smoothstep(0.08, 0.3, _c.urban) * (1 - smoothstep(0.45, 0.62, _c.urban)),
      ) * (0.45 + 0.55 * smoothstep(900, 300, td));               // spend instances where they are seen
      if (r1 > density) continue;
      const size0 = (k) => (k === 0 ? 10 + r3 * 6 : k === 1 ? 19 + r3 * 7 : k === 2 ? 15 + r3 * 9 : 2.6 + r3 * 2.2);
      let kind;
      const firShare = Math.max(0.62 * upper, 0.5 * hill * _c.forest, 0.05);
      if (_c.forest > 0.4) kind = r2 < firShare ? 2 : r2 > 0.97 ? 1 : 0;
      else kind = r2 < 0.05 ? 2 : r2 < 0.12 ? 1 : r2 < 0.24 ? 3 : 0;
      let size = size0(kind);
      const lim = (world.sunLimit ? world.sunLimit(x, z) : Infinity) - h;
      if (size > lim) { if (lim < 4) continue; kind = lim < 8 ? 3 : 0; size = Math.min(size0(kind), lim); }
      const farness = smoothstep(380, 800, td);
      size *= 1 + 0.35 * farness;
      const slope = Math.abs(heightFast(x + 4, z) - heightFast(x - 4, z)) / 8;
      far.push({ x, z, y: h - 0.03 * size - slope * 1.2, size, kind, rnd: rng(), dry: clamp(clump * 1.2 - 0.25 + (rng() - 0.5) * 0.4, 0, 1) });
    }

    // casters first: the shadow pass only draws the leading part of each merged mesh
    const casterFirst = (a, b) => (b.caster ? 1 : 0) - (a.caster ? 1 : 0);
    trees.sort(casterFirst); shrubs.sort(casterFirst);
    return { palms: [], pines: [], agaves: [], trees, shrubs, far };
  }

  return { site, buildMask, layout, heightFast, trackX, railY, maxTop, frameAt, viewCorridor };
}
