// Where plants grow: a fast site sampler, the ground-cover density mask and the layout of every tree,
// palm and shrub. Everything is deterministic (makeRng) and derived from world.js so it lines up with the
// terrain, the railway and the stations.
import * as THREE from 'three';
import { makeRng, smoothstep, clamp, vnoise2 } from '../../core/noise.js';

const TAU = Math.PI * 2;

/** Extent of the ground-cover density mask (the corridor the cameras can see up close). */
export const MASK_REGION = { x0: -240, x1: 400, z0: -420, z1: 1420, res: 2 };

export function createPlacement(ctx) {
  const { world } = ctx;
  const hf = ctx.shared.heightField;
  const heightFast = hf ? hf.sample : world.height;
  const track = world.track;

  // ---- railway lookup by z (the line is monotonic in z): lateral offset and distance without searching ----
  const TZ0 = -760, TZ1 = 1660, TN = TZ1 - TZ0 + 1;
  const trackXz = new Float32Array(TN), trackCos = new Float32Array(TN);
  const _t = new THREE.Vector3();
  for (let i = 0; i < TN; i++) {
    const s = track.sAtZ(TZ0 + i);
    trackXz[i] = track.pointAt(s, _t).x;
    trackCos[i] = Math.abs(track.tangentAt(s, _t).z);
  }
  const bridgeZ0 = track.pointAt(world.bridge.s0, _t).z, bridgeZ1 = track.pointAt(world.bridge.s1, _t).z;

  const rectDist = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  const P = world.poi;
  // keep-out discs around points of interest: [x, z, radius for trees/shrubs, radius for ground cover]
  const discs = [
    [P.lighthouse.x, P.lighthouse.z, 17, 9],
    [P.beachClub.x, P.beachClub.z, 25, 21],
    [P.villageA.x, P.villageA.z, P.villageA.r * 0.82, P.villageA.r * 0.6],
    [P.villageB.x, P.villageB.z, P.villageB.r * 0.82, P.villageB.r * 0.6],
    [P.fishermenRocks.x, P.fishermenRocks.z, 11, 8],
    [P.pier.x0, P.pier.z, 10, 6],
  ];

  /**
   * Site description at (x, z):
   *   h height, slope (rise/run), u shore distance, e signed lateral offset from the railway (+ inland),
   *   trackDist, station (distance to the nearest platform/forecourt rectangle), inlet 0..1,
   *   poi (clearance to the nearest keep-out disc for trees, < 0 inside), bridge (true beside the viaduct)
   */
  function site(x, z, o = {}) {
    const h = heightFast(x, z);
    const hx = heightFast(x + 2.5, z) - heightFast(x - 2.5, z), hz = heightFast(x, z + 2.5) - heightFast(x, z - 2.5);
    const zi = clamp(z - TZ0, 0, TN - 1.001), i = zi | 0, f = zi - i;
    const tx = trackXz[i] + (trackXz[i + 1] - trackXz[i]) * f;
    const e = x - tx;
    let td = Math.abs(e) * trackCos[i];
    if (z < TZ0 || z > TZ1) td = Math.hypot(e, z < TZ0 ? TZ0 - z : z - TZ1);
    let st = 1e3;
    for (const s of world.stations) st = Math.min(st, rectDist(x, z, s.pad), rectDist(x, z, s.platform));
    let poi = 1e3, poiGrass = 1e3;
    for (const d of discs) { const dd = Math.hypot(x - d[0], z - d[1]); poi = Math.min(poi, dd - d[2]); poiGrass = Math.min(poiGrass, dd - d[3]); }
    o.h = h; o.slope = Math.hypot(hx, hz) / 5; o.u = world.shoreDist(x, z); o.e = e; o.trackDist = td; o.station = st;
    o.inlet = (z > 430 && z < 720) ? world.inletMask(x, z) : 0;
    o.poi = poi; o.poiGrass = poiGrass;
    o.bridge = td < 15 && z > bridgeZ0 - 14 && z < bridgeZ1 + 14;
    return o;
  }

  /** Tallest plant allowed at a spot so the sea view from the train stays open (metres, Infinity = free). */
  function maxPlantHeight(z, e) {
    if (e > 0) return Infinity;
    if (z > 235 && z < 535) return 1.25;
    for (const s of world.stations) if (z > s.platform.z0 - 10 && z < s.platform.z1 + 16 && e > -75) return 1.4;
    return Infinity;
  }

  // ---- ground cover mask -----------------------------------------------------------------------
  // R marram (dunes), G meadow / dry grass, B reeds (lagoon banks), A wildflower habitat. Patchiness is
  // added in the shaders; this only encodes habitat and keep-outs, so it can be coarse and smooth.
  function buildMask() {
    const R = MASK_REGION, nx = Math.round((R.x1 - R.x0) / R.res), nz = Math.round((R.z1 - R.z0) / R.res);
    const data = new Uint8Array(nx * nz * 4);
    const s = {};
    for (let j = 1; j < nz - 1; j++) {
      const z = R.z0 + (j + 0.5) * R.res;
      for (let i = 1; i < nx - 1; i++) {
        const x = R.x0 + (i + 0.5) * R.res;
        site(x, z, s);
        if (s.h < -0.6) continue;
        let keep = smoothstep(6.3, 8.3, s.trackDist) * smoothstep(1.5, 5.0, s.station) * smoothstep(0, 8, s.poiGrass);
        if (s.bridge) keep *= smoothstep(9, 15, s.trackDist);
        if (keep <= 0) continue;
        const dry = smoothstep(0.7, 1.4, s.h);
        const steep = 1 - smoothstep(0.55, 0.95, s.slope);
        const meadow = Math.max(smoothstep(105, 170, s.u), smoothstep(10, 18, s.h)) * dry * steep;
        // marram: the dune belt, sparse pioneers on the upper beach, and the rough verges of the railway embankment
        const verge = 0.6 * (1 - smoothstep(9, 19, s.trackDist)) * smoothstep(12, 20, s.u) * (s.bridge ? 0 : 1);
        const dune = Math.max(verge, (smoothstep(31, 47, s.u) * (1 - smoothstep(125, 185, s.u)) + 0.28 * smoothstep(15, 27, s.u) * (1 - smoothstep(31, 47, s.u))) * (1 - 0.85 * meadow)) * dry;
        let reed = 0;
        if (s.inlet > 0.004 && x > -92) reed = smoothstep(-0.5, -0.12, s.h) * (1 - smoothstep(0.55, 1.15, s.h)) * smoothstep(-92, -60, x);
        const o = (j * nx + i) * 4;
        data[o] = dune * keep * 255; data[o + 1] = meadow * keep * (1 - reed) * 255; data[o + 2] = reed * keep * 255; data[o + 3] = meadow * keep * 255;
      }
    }
    const tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    // uv = xz * scale + offset
    return { texture: tex, scale: new THREE.Vector2(1 / (R.x1 - R.x0), 1 / (R.z1 - R.z0)), offset: new THREE.Vector2(-R.x0 / (R.x1 - R.x0), -R.z0 / (R.z1 - R.z0)), region: R };
  }

  // ---- occupancy grid so trunks never overlap ------------------------------------------------------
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

  const trackX = (z) => { const zi = clamp(z - TZ0, 0, TN - 1.001), i = zi | 0; return trackXz[i] + (trackXz[i + 1] - trackXz[i]) * (zi - i); };
  // exact ground height where earthworks matter, the baked field elsewhere
  const groundY = (x, z, td) => (td < 26 ? world.height(x, z) : heightFast(x, z));

  // =================================================================================================
  // Layout
  // =================================================================================================
  function layout(quality) {
    const rng = makeRng(ctx.CONFIG.seed ^ 0x51f3);
    const s = {};
    const countScale = Math.max(0.55, Math.sqrt(quality.density));   // low 0.59, medium 0.81, high 1, ultra 1.22
    // Shadow casters: the sun stands over the sea, so shadows fall inland. Plants on the sea side of the line
    // throw theirs across the train from far away; on the land side only the nearest ones matter.
    const casts = (st, seaRange, landRange) => st.trackDist < (st.e < 0 ? seaRange : landRange);

    // ---- palms: hand-placed groups ----------------------------------------------------------------
    // [z, lateral offset from the track (+ inland) or null, absolute x or null, group radius, count, species]
    // species: 0 coconut-style (tall, slender, curved), 1 date-style (stout, straight, dense crown), 2 mixed
    const palmGroups = [
      // around station A
      [-100, 20, null, 11, 4, 1], [52, 21, null, 10, 4, 2], [-104, -20, null, 9, 3, 1], [50, -17, null, 7, 3, 0],
      [-28, null, world.shoreX(-28) + 52, 15, 5, 0], [96, null, world.shoreX(96) + 50, 12, 4, 0],
      // dunes north of the station, back of the beach
      [185, null, world.shoreX(185) + 46, 16, 6, 0], [232, -15, null, 6, 2, 0],
      // beach run: sparse accents only (the sea view stays open), plus a few on the land side
      [331, -10.4, null, 2.2, 2, 0], [404, -10.4, null, 2.2, 2, 0], [312, 17, null, 8, 3, 2], [438, 19, null, 8, 3, 0],
      [492, -14, null, 6, 2, 0],
      // the lagoon and the inlet
      [606, -20, null, 8, 3, 0], [522, null, 62, 9, 3, 2], [548, null, 150, 10, 3, 0], [640, null, 158, 10, 3, 2], [652, null, 92, 9, 3, 0], [600, null, 20, 8, 2, 0],
      // towards the headland and station B
      [712, -44, null, 13, 4, 0], [866, -24, null, 10, 4, 0], [898, 22, null, 9, 4, 1], [1032, 21, null, 9, 4, 1],
      [926, -15, null, 5, 2, 0], [1000, -14.5, null, 5, 2, 1], [972, null, world.shoreX(972) + 48, 14, 5, 0], [1062, -19, null, 8, 3, 0],
      [1128, null, world.shoreX(1128) + 50, 12, 4, 0],
    ];
    const palms = [];
    for (const [gz, ge, gx, gr, gn, gsp] of palmGroups) {
      const cx = gx !== null ? gx : trackX(gz) + ge;
      let placed = 0;
      for (let tries = 0; tries < 60 && placed < gn; tries++) {
        const a = rng() * TAU, r = gr * Math.sqrt(rng());
        const x = cx + Math.cos(a) * r, z = gz + Math.sin(a) * r * 1.5;      // groups stretch along the shore
        site(x, z, s);
        if (s.trackDist < 9.4 || s.station < 3.5 || s.h < 1.25 || s.poi < 0 || s.bridge || s.u < 27.5 || s.slope > 0.6) continue;
        if (!free(x, z, 2.6)) continue;
        const sp = gsp === 2 ? (rng() < 0.5 ? 0 : 1) : gsp;
        const young = rng() < 0.16;
        const H = young ? 3.2 + rng() * 2.2 : sp === 0 ? 8.5 + rng() * 5.5 : 6.2 + rng() * 3.6;
        // coconut palms lean out towards the light and the sea, each its own way
        const leanA = Math.PI + (rng() - 0.5) * 2.6;
        palms.push({
          x, z, y: groundY(x, z, s.trackDist) - 0.18, H, species: sp,
          R: (sp === 0 ? 0.17 + rng() * 0.035 : 0.25 + rng() * 0.06) * (young ? 0.85 : 1),
          leanX: Math.cos(leanA), leanZ: Math.sin(leanA),
          lean: sp === 0 ? 0.06 + rng() * 0.2 : 0.01 + rng() * 0.05,
          phase: rng(), tint: rng(),
          fronds: (sp === 0 ? 17 : 24) + (rng() * 5 | 0), frondLen: (sp === 0 ? 4.3 + rng() * 1.1 : 3.3 + rng() * 0.9) * (young ? 0.8 : 1),
          caster: casts(s, 80, 34), near: s.trackDist < 44,
        });
        occupy(x, z, 2.6);
        placed++;
      }
    }

    // ---- umbrella pines -----------------------------------------------------------------------------
    // groves: [x, z, radius, strength]
    const groves = [
      [34, -175, 70, 1.0], [-38, -190, 62, 0.8], [40, 112, 52, 0.9], [128, -34, 50, 0.9], [60, -40, 78, 0.35],
      [-124, 738, 46, 0.7], [98, 892, 42, 0.8], [104, 1066, 48, 0.9], [150, 1010, 130, 0.25], [70, 260, 40, 0.55], [92, 742, 46, 0.6],
    ];
    const pines = [];
    const pineTarget = Math.round(96 * countScale);
    for (let i = 0; i < 14000 && pines.length < pineTarget * 1.0; i++) {
      const x = -210 + rng() * 440, z = -340 + rng() * 1660, r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng();
      site(x, z, s);
      if (s.trackDist < 12.5 || s.station < 5 || s.h < 2.2 || s.poi < 2 || s.bridge || s.u < 60 || s.slope > 0.7 || s.inlet > 0) continue;
      if (maxPlantHeight(z, s.e) < 5) continue;
      let d = 0;
      for (const g of groves) d = Math.max(d, g[3] * Math.exp(-((x - g[0]) ** 2 + (z - g[1]) ** 2) / (0.5 * g[2] * g[2])));
      // wooded foot of the hills
      const woods = vnoise2(x / 70, z / 70, 311);
      d = Math.max(d, 0.5 * smoothstep(38, 70, s.e) * (1 - smoothstep(125, 160, s.e)) * smoothstep(0.42, 0.7, woods) * smoothstep(5, 9, s.h));
      if (r1 > d) continue;
      const scale = 0.78 + r2 * 0.5;
      if (!free(x, z, 3.4 * scale)) continue;
      occupy(x, z, 3.4 * scale);
      pines.push({ x, z, y: groundY(x, z, s.trackDist) - 0.25, scale, yaw: r3 * TAU, tint: r4, variant: rng() < 0.5 ? 0 : 1, caster: casts(s, 80, 40), near: s.trackDist < 60 });
    }

    // ---- shrubs ---------------------------------------------------------------------------------------
    // species: 0 maquis (lentisk / myrtle), 1 tamarisk, 2 oleander, 3 broom, 4 dwarf fan palm, 5 dune pioneer cushion
    const shrubs = [];
    const shrubTarget = Math.round(1500 * countScale);
    const flowerSpots = [[30, -108, 26], [34, 58, 24], [74, 520, 30], [150, 610, 34], [84, 898, 24], [86, 1034, 26], [-20, 150, 30], [16, 700, 30]];
    for (let i = 0; i < 90000 && shrubs.length < shrubTarget; i++) {
      const x = -235 + rng() * 520, z = -400 + rng() * 1800, r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
      site(x, z, s);
      if (s.trackDist < 6.6 || s.station < 2.5 || s.h < 1.0 || s.poi < 0 || s.bridge || s.slope > 0.9) continue;
      const hmax = maxPlantHeight(z, s.e);
      const clump = vnoise2(x / 26, z / 26, 77), clump2 = vnoise2(x / 9, z / 9, 78);
      const hill = smoothstep(7, 15, s.h) * smoothstep(20, 40, Math.abs(s.e));
      const duneBack = smoothstep(50, 78, s.u) * (1 - smoothstep(150, 210, s.u));
      const near = 1 - smoothstep(60, 190, s.trackDist);      // spend instances where the cameras are
      let fl = 0;
      for (const f of flowerSpots) fl = Math.max(fl, 1 - smoothstep(f[2] * 0.4, f[2], Math.hypot(x - f[0], z - f[1])));
      // candidate densities per species
      const dMaquis = (0.75 * hill + 0.3 * duneBack) * smoothstep(0.4, 0.66, clump) * (0.25 + 0.75 * near);
      const dTam = (hmax > 3 ? 0.14 : 0) * smoothstep(44, 60, s.u) * (1 - smoothstep(105, 150, s.u)) * smoothstep(0.5, 0.75, clump2) * near;
      const dOle = 0.5 * fl * smoothstep(0.35, 0.6, clump2) * (s.u > 70 ? 1 : 0);
      const dBroom = 0.45 * smoothstep(6, 12, s.h) * smoothstep(0.62, 0.8, vnoise2(x / 40, z / 40, 79)) * (0.3 + 0.7 * near) * (s.u > 80 ? 1 : 0);
      const dFan = 0.09 * duneBack * smoothstep(0.55, 0.8, clump2) * near + 0.12 * fl * (clump2 > 0.6 ? 1 : 0);
      const dPio = 0.05 * smoothstep(22, 30, s.u) * (1 - smoothstep(40, 56, s.u)) * near;
      const tot = dMaquis + dTam + dOle + dBroom + dFan + dPio;
      if (r1 > tot) continue;
      let pick = r2 * tot, sp;
      if ((pick -= dMaquis) < 0) sp = 0; else if ((pick -= dTam) < 0) sp = 1; else if ((pick -= dOle) < 0) sp = 2;
      else if ((pick -= dBroom) < 0) sp = 3; else if ((pick -= dFan) < 0) sp = 4; else sp = 5;
      // width, height (m)
      let w, h;
      if (sp === 0) { w = 1.6 + r3 * 2.6; h = w * (0.5 + r4 * 0.3); }
      else if (sp === 1) { w = 2.6 + r3 * 2.2; h = 2.2 + r4 * 1.8; }
      else if (sp === 2) { w = 1.8 + r3 * 1.6; h = 1.6 + r4 * 1.4; }
      else if (sp === 3) { w = 1.3 + r3 * 1.4; h = 1.0 + r4 * 1.0; }
      else if (sp === 4) { w = 1.5 + r3 * 1.2; h = 1.0 + r4 * 0.8; }
      else { w = 0.7 + r3 * 0.8; h = 0.25 + r4 * 0.25; }
      if (h > hmax) { if (sp === 1 || sp === 2) continue; const k = hmax / h; h *= k; w *= Math.max(k, 0.7); }
      if (!free(x, z, w * 0.33)) continue;
      occupy(x, z, w * 0.33);
      shrubs.push({ x, z, y: groundY(x, z, s.trackDist) - 0.12 * h, w, h, yaw: r5 * TAU, species: sp, rnd: rng(), dry: clamp((clump2 - 0.3) * 1.6 + (rng() - 0.5) * 0.5, 0, 1), caster: casts(s, 46, 22) && h > 0.6 });
    }

    // ---- agaves -----------------------------------------------------------------------------------------
    const agaves = [];
    const agaveTarget = Math.round(70 * countScale);
    for (let i = 0; i < 30000 && agaves.length < agaveTarget; i++) {
      const x = -200 + rng() * 380, z = -300 + rng() * 1560, r1 = rng(), r2 = rng(), r3 = rng();
      site(x, z, s);
      if (s.trackDist < 7 || s.trackDist > 70 || s.station < 3 || s.h < 1.6 || s.poi < 0 || s.bridge || s.u < 52 || s.slope > 0.8) continue;
      const d = smoothstep(0.66, 0.82, vnoise2(x / 14, z / 14, 99)) * (0.25 + 0.75 * smoothstep(0.1, 0.45, s.slope));
      if (r1 > d) continue;
      const size = 0.55 + r2 * 0.75;
      if (!free(x, z, size * 0.8)) continue;
      occupy(x, z, size * 0.8);
      agaves.push({ x, z, y: groundY(x, z, s.trackDist) - 0.04, size, yaw: r3 * TAU, rnd: rng() });
    }

    // ---- hill forest (far impostors) ----------------------------------------------------------------------
    // kind: 0 umbrella pine, 1 round-crowned tree, 2 cypress, 3 scrub mound
    const far = [];
    const farTarget = Math.round(12500 * Math.max(0.42, quality.density));
    const B = world.bounds;
    for (let i = 0; i < 260000 && far.length < farTarget; i++) {
      const x = -520 + rng() * (B.x1 - 10 + 520), z = B.z0 + 10 + rng() * (B.z1 - B.z0 - 20), r1 = rng(), r2 = rng(), r3 = rng();
      const h = heightFast(x, z);
      if (h < 5) continue;
      const zi = clamp(z - TZ0, 0, TN - 1.001) | 0;
      const e = x - trackXz[zi], td = (z < TZ0 || z > TZ1) ? Math.hypot(e, z < TZ0 ? TZ0 - z : z - TZ1) : Math.abs(e) * trackCos[zi];
      if (td < 105) continue;                      // the near zone has real geometry
      const u = world.shoreDist(x, z);
      if (u < 70) continue;
      let vill = 1e3;
      for (const d of discs) vill = Math.min(vill, Math.hypot(x - d[0], z - d[1]) - d[2]);
      if (vill < 4) continue;
      if (z > 430 && z < 720 && world.inletMask(x, z) > 0) continue;
      const woods = 0.6 * vnoise2(x / 150, z / 150, 401) + 0.4 * vnoise2(x / 47, z / 47, 402);
      const density = smoothstep(105, 150, td) * smoothstep(6, 16, h) * (0.22 + 0.78 * smoothstep(0.34, 0.56, woods));
      if (r1 > density) continue;
      const farness = smoothstep(380, 800, td);
      const slope = Math.abs(heightFast(x + 4, z) - heightFast(x - 4, z)) / 8;
      let kind = r2 < 0.5 ? 0 : r2 < 0.86 ? 1 : r2 < 0.9 ? 2 : 3;
      if (woods < 0.4 && r3 < 0.6) kind = 3;         // open slopes: scrub
      if (vill < 60 && r3 < 0.3) kind = 2;           // cypresses mark the villages
      const size = (kind === 0 ? 9 + r3 * 5 : kind === 1 ? 7 + r3 * 5 : kind === 2 ? 11 + r3 * 6 : 3 + r3 * 2.5) * (1 + 0.5 * farness);
      far.push({ x, z, y: h - 0.03 * size - slope * 1.2, size, kind, rnd: rng(), dry: clamp(woods * 1.4 - 0.2 + (rng() - 0.5) * 0.4, 0, 1) });
    }

    // casters first: the shadow pass only draws the leading instances
    const casterFirst = (a, b) => (b.caster ? 1 : 0) - (a.caster ? 1 : 0);
    palms.sort(casterFirst); pines.sort(casterFirst); shrubs.sort(casterFirst);
    return { palms, pines, shrubs, agaves, far };
  }

  return { site, buildMask, layout, heightFast, trackX, maxPlantHeight };
}
