// The COAST route (Baie des Pins -> Cap Soleil). World definition: track geometry, coastline, terrain height, stations, points of interest.
// Pure data + math (no scene objects). Every module derives its placement from here so that
// everything lines up. Works in the browser and in node (tools/map.mjs).
//
// Conventions
//   +Y up, sea level y = 0.   Sea is on the -X side ("west"), land on +X ("east").
//   The train travels towards +Z. Track distance `s` (metres along the centre line) grows with +Z.
//   Track point y = TOP OF RAIL.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { fbm2, ridged2, noise2, vnoise2, smoothstep, saturate, mix, clamp } from '../noise.js';
import { buildTrack } from './common.js';

const SEED = CONFIG.seed % 100000;

// ------------------------------------------------------------------------------------------------
// Track
// ------------------------------------------------------------------------------------------------
export const FORMATION_DEPTH = 0.75;   // top of rail -> top of earthworks (rail + sleeper + ballast)
export const FORMATION_HALF_WIDTH = 3.4;
export const GAUGE = 1.435;

// Rail-top elevation as a function of z (smooth, gentle gradients)
function railY(z) {
  let y = 6.5;
  y += 3.5 * smoothstep(-260, -640, z);            // climbs into the southern hills
  y -= 0.9 * smoothstep(60, 300, z);               // drops towards the beach run (5.6)
  y += 2.4 * smoothstep(600, 880, z);              // climbs to station B (8.0)
  y += 5.0 * smoothstep(1140, 1560, z);            // climbs away north
  return y;
}

// Control points (x, z). Collinear runs make the station sections perfectly straight.
const CP = [
  [118, -760], [70, -640], [44, -520], [20, -400], [6, -300],
  [0, -220], [0, -160], [0, -100], [0, -40], [0, 20], [0, 70],
  [-7, 140], [-28, 225], [-54, 310], [-72, 390], [-73, 465], [-56, 545],
  [-28, 625], [4, 705], [28, 775], [42, 832],
  [48, 880], [48, 920], [48, 960], [48, 1000], [48, 1040], [48, 1080], [48, 1120],
  [54, 1180], [72, 1260], [104, 1360], [150, 1460], [210, 1560], [282, 1660],
];

export const track = buildTrack(CP, railY);

// ------------------------------------------------------------------------------------------------
// Stations
// ------------------------------------------------------------------------------------------------
export const PLATFORM_HEIGHT = 0.76;      // platform top above top of rail
export const PLATFORM_EDGE_OFFSET = 1.62; // platform edge from track centre line

function makeStation(name, trackX, zStop, zPlat0, zPlat1) {
  const rail = railY(zStop);
  return {
    name,
    trackX,                         // the track is straight and parallel to Z here
    railY: rail,
    stopZ: zStop,                   // where the FRONT of the train stops
    stopS: track.sAtZ(zStop),
    side: 1,                        // platform is on the +X (inland) side of the track
    platformTopY: rail + PLATFORM_HEIGHT,
    platform: { x0: trackX + PLATFORM_EDGE_OFFSET, x1: trackX + 8.2, z0: zPlat0, z1: zPlat1 },
    // flat forecourt behind the platform, at platform level (terrain is graded to this)
    pad: { x0: trackX + 6.0, x1: trackX + 36, z0: zPlat0 - 14, z1: zPlat1 + 14, y: rail + PLATFORM_HEIGHT - 0.06 },
    // suggested footprint for the station building (centre x/z, size) on the pad
    building: { x: trackX + 15.5, z: (zPlat0 + zPlat1) / 2 + 6, w: 9, l: 26 },
  };
}

export const stations = [
  makeStation('Baie des Pins', 0, 20, -72, 28),       // start
  makeStation('Cap Soleil', 48, 1000, 916, 1008),     // end
];

// The viaduct over the tidal inlet. Between s0 and s1 there are no earthworks: the track module
// must carry the rails on a bridge.
const bridgeMidS = track.sAtZ(548);
export const bridge = { s0: bridgeMidS - 31, s1: bridgeMidS + 31, midS: bridgeMidS, deckY: railY(548) };

// ------------------------------------------------------------------------------------------------
// Coastline
// ------------------------------------------------------------------------------------------------
// Shoreline x as a function of z (knots: z, x). Sea is where x < shoreX(z).
const COAST = [
  [-1400, 60], [-1000, 20], [-760, -20], [-600, -70], [-460, -112], [-300, -132], [-100, -136],
  [100, -128], [250, -118], [380, -112], [470, -106], [548, -100], [620, -112], [690, -168],
  [760, -216], [830, -176], [900, -112], [1000, -72], [1100, -76], [1250, -92], [1450, -62],
  [1700, -22], [2000, 40], [2400, 120],
];
function coastBase(z) {
  if (z <= COAST[0][0]) return COAST[0][1];
  const last = COAST.length - 1;
  if (z >= COAST[last][0]) return COAST[last][1];
  let i = 0;
  while (i < last - 1 && COAST[i + 1][0] < z) i++;
  const p0 = COAST[Math.max(0, i - 1)], p1 = COAST[i], p2 = COAST[i + 1], p3 = COAST[Math.min(last, i + 2)];
  const t = (z - p1[0]) / (p2[0] - p1[0]);
  // Catmull-Rom on non-uniform knots (finite-difference tangents)
  const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0]) * (p2[0] - p1[0]);
  const m2 = (p3[1] - p1[1]) / (p3[0] - p1[0]) * (p2[0] - p1[0]);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
}
function shoreXExact(z) {
  return coastBase(z) + 7 * noise2(z / 170, 3.3, SEED + 5) + 2.2 * noise2(z / 47, 8.1, SEED + 6);
}
// lookup tables over z (0.5 m steps): these are evaluated for every terrain query
const LUT_Z0 = -1600, LUT_Z1 = 2600, LUT_STEP = 0.5, LUT_N = Math.round((LUT_Z1 - LUT_Z0) / LUT_STEP) + 1;
const shoreLUT = new Float32Array(LUT_N), trackXLUT = new Float32Array(LUT_N);
for (let i = 0; i < LUT_N; i++) {
  const z = LUT_Z0 + i * LUT_STEP;
  shoreLUT[i] = shoreXExact(z);
  trackXLUT[i] = track.xAtZ(clamp(z, -755, 1655));
}
function lut(table, z) {
  const f = clamp((z - LUT_Z0) / LUT_STEP, 0, LUT_N - 1.001), i = Math.floor(f);
  return table[i] + (table[i + 1] - table[i]) * (f - i);
}
/** x coordinate of the waterline (mean sea level) at z. */
export function shoreX(z) {
  return lut(shoreLUT, z);
}
/** Approximate signed distance from the shoreline: > 0 on land, < 0 in the sea. */
export function shoreDist(x, z) {
  return x - shoreX(z);
}

// ------------------------------------------------------------------------------------------------
// Tidal inlet + lagoon (cuts under the bridge)
// ------------------------------------------------------------------------------------------------
export const inlet = {
  zc(x) { return 548 + 13 * Math.sin(x / 75 + 0.6) + 30 * smoothstep(10, 130, x); },
  halfWidth(x) {
    // wide mouth at the sea, narrowest under the bridge, opening into a lagoon inland
    const mouth = 17 + 42 * smoothstep(-80, -160, x);
    const lagoon = 46 * Math.exp(-((x - 112) * (x - 112)) / (2 * 46 * 46));
    const fadeOut = 1 - smoothstep(168, 232, x);
    return (mouth + lagoon) * fadeOut;
  },
  bedY: -2.1,
  lagoonCenter: { x: 112, z: 588 },
};
/** 0..1 : how much (x,z) is inside the inlet/lagoon water body (1 = channel bed). */
export function inletMask(x, z) {
  const hw = inlet.halfWidth(x);
  if (hw < 1.5) return 0;
  const d = Math.abs(z - inlet.zc(x));
  return 1 - smoothstep(hw * 0.5, hw, d);
}

// ------------------------------------------------------------------------------------------------
// Terrain
// ------------------------------------------------------------------------------------------------
const BUMPS = [
  // x, z, radius, height, ruggedness  (headlands and feature hills)
  { x: -178, z: 762, r: 78, h: 22, rug: 0.5, cliff: 11 },     // lighthouse headland
  { x: -150, z: 720, r: 55, h: 12, rug: 0.4 },
  { x: -70, z: -760, r: 240, h: 58, rug: 0.6 },    // southern cape closing the bay
  { x: -40, z: 1900, r: 300, h: 70, rug: 0.6 },    // northern cape
];

function naturalHeight(x, z) {
  const sx = shoreX(z);
  const u = x - sx;
  let h;
  if (u < 0) {
    const a = -u;
    h = -(0.062 * a + 0.00032 * a * a);
    h += 0.5 * noise2(x / 38, z / 55, SEED + 11) * smoothstep(0, 40, a); // sand bars
    h = Math.max(h, -22);
  } else {
    // beach face + berm
    h = 2.35 * (1 - Math.exp(-u / 24));
    h += 0.16 * noise2(x / 9, z / 21, SEED + 12) * smoothstep(8, 30, u);
    // dune belt
    const duneBand = smoothstep(36, 62, u) * (1 - 0.65 * smoothstep(82, 135, u));
    const dn = ridged2(x / 44 + 3.1, z / 70 - 1.7, 3, SEED + 13);
    h += smoothstep(36, 74, u) * 1.7;
    h += duneBand * (0.35 + dn * 2.3);
    // gentle back-dune undulation
    h += 0.55 * fbm2(x / 60, z / 60, 3, SEED + 14) * smoothstep(60, 120, u);
  }
  // inland hills (measured from the railway so the line always has open ground around it)
  const e = x - lut(trackXLUT, z);
  if (e > 30) {
    const valley = 1 - 0.9 * Math.exp(-((z - 580) * (z - 580)) / (2 * 130 * 130)) * (1 - smoothstep(260, 520, e));
    const rise = Math.pow(smoothstep(30, 380, e), 1.25);
    const big = 0.5 + 0.5 * fbm2(x / 310, z / 310, 4, SEED + 21);
    const rid = ridged2(x / 190, z / 190, 5, SEED + 22);
    h += rise * valley * (16 + 78 * big + 30 * rid);
    h += smoothstep(380, 900, e) * (40 + 60 * big);
  }
  // hills close in at both ends of the line so the railway disappears into cuttings
  const south = smoothstep(-300, -700, z), north = smoothstep(1180, 1600, z);
  const endRise = Math.max(south, north);
  if (endRise > 0 && u > 20) {
    h += endRise * smoothstep(20, 160, u) * (14 + 26 * (0.5 + 0.5 * fbm2(x / 150, z / 150, 4, SEED + 23)));
  }
  // headlands
  for (let i = 0; i < BUMPS.length; i++) {
    const b = BUMPS[i];
    const dx = x - b.x, dz = z - b.z;
    const d2 = (dx * dx + dz * dz) / (b.r * b.r);
    if (d2 < 6) {
      const g = Math.exp(-d2 * 1.6);
      const rough = 1 + b.rug * (ridged2(x / 46, z / 46, 4, SEED + 31 + i) - 0.5);
      h += b.h * g * rough;
      // sea cliffs: a steep rock step around the seaward flanks of a headland
      if (b.cliff) {
        const edge = 0.30 + 0.07 * noise2(x / 23, z / 23, SEED + 51 + i);
        h += b.cliff * smoothstep(edge, edge + 0.075, g) * smoothstep(b.x + 70, b.x + 15, x);
      }
    }
  }
  // tidal inlet / lagoon: a deep channel, a nearly flat intertidal shelf (mud flats), then the bank
  const hw = inlet.halfWidth(x);
  if (hw > 1.5) {
    const r = Math.abs(z - inlet.zc(x)) / hw;
    if (r < 1.1) {
      const bed = inlet.bedY + 0.5 * noise2(x / 17, z / 17, SEED + 41);
      const shelf = mix(-0.35, 0.55, smoothstep(0.42, 0.86, r)) + 0.12 * noise2(x / 9, z / 9, SEED + 42);
      const target = mix(shelf, bed, 1 - smoothstep(0.28, 0.48, r));
      h = mix(h, Math.min(h, target), 1 - smoothstep(0.84, 1.08, r));
    }
  }
  return h;
}

const _near = {};
function formationWeight(s) {
  // no earthworks on the bridge span
  return 1 - smoothstep(bridge.s0 - 3, bridge.s0 + 5, s) * (1 - smoothstep(bridge.s1 - 5, bridge.s1 + 3, s));
}

function rectDist(x, z, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

/** Terrain height (metres) at world (x, z). Below 0 = under water. Includes railway earthworks and station pads. */
export function height(x, z) {
  let h = naturalHeight(x, z);
  // station forecourts (graded first; the railway formation then cuts its own bench, hidden under the platform)
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const d = rectDist(x, z, st.pad);
    if (d < 16) h = mix(h, st.pad.y, 1 - smoothstep(0, 16, d));
  }
  // railway formation (embankments / cuttings)
  const n = track.nearest(x, z, _near);
  if (n.found && n.dist < 40) {
    const fy = n.y - FORMATION_DEPTH;
    const diff = Math.abs(h - fy);
    const run = clamp(diff * 1.9, 4.5, 34);
    const w = (1 - smoothstep(FORMATION_HALF_WIDTH, FORMATION_HALF_WIDTH + run, n.dist)) * formationWeight(n.s);
    h = mix(h, fy, w);
  }
  return h;
}

/** Terrain normal (unit) from central differences. */
export function normal(x, z, eps = 1.0, target = new THREE.Vector3()) {
  const hx = height(x + eps, z) - height(x - eps, z);
  const hz = height(x, z + eps) - height(x, z - eps);
  return target.set(-hx, 2 * eps, -hz).normalize();
}

/**
 * Coarse land-cover classification for scattering things. Returns weights/flags:
 *   { h, u, slope, trackDist, water, beach, dune, meadow, hill, rock, station, inlet }
 * u = signed distance to the shoreline (>0 land). slope = 1 - normal.y (0 flat .. 1 vertical).
 */
const _n = new THREE.Vector3();
export function classify(x, z, out = {}) {
  const h = height(x, z);
  const u = shoreDist(x, z);
  normal(x, z, 1.5, _n);
  const slope = 1 - _n.y;
  const n = track.nearest(x, z, _near);
  const trackDist = n.found ? n.dist : 1000;
  let station = 0;
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const d = Math.min(rectDist(x, z, st.pad), rectDist(x, z, st.platform));
    station = Math.max(station, 1 - smoothstep(0, 6, d));
  }
  const im = inletMask(x, z);
  out.h = h; out.u = u; out.slope = slope; out.trackDist = trackDist; out.trackS = n.found ? n.s : -1; out.trackSide = n.side;
  out.water = h < 0.05 ? 1 : 0;
  out.inlet = im;
  out.station = station;
  out.rock = saturate(smoothstep(0.16, 0.34, slope));
  const beachBand = (1 - smoothstep(34, 52, u)) * smoothstep(-2, 2, u);
  out.beach = saturate(Math.max(beachBand, (h < 1.4 && h > -0.3) ? 1 - smoothstep(0.9, 1.4, h) : 0));
  out.dune = saturate(smoothstep(34, 52, u) * (1 - smoothstep(95, 140, u))) * (1 - out.beach);
  out.hill = saturate(smoothstep(14, 30, h));
  out.meadow = saturate(1 - out.beach - out.dune) * (h > 0.6 ? 1 : 0);
  return out;
}

// ------------------------------------------------------------------------------------------------
// Wind (CPU version of the GLSL blGust) - for flags, CPU-animated props, audio
// ------------------------------------------------------------------------------------------------
/** Gust factor 0..1 at a position and time. */
export function gustAt(x, z, t) {
  const wd = CONFIG.wind.dir, sp = CONFIG.wind.speed;
  const px = (x - wd.x * sp * t) * 0.011, pz = (z - wd.y * sp * t) * 0.011;
  const g = 0.62 * vnoise2(px, pz, 91) + 0.38 * vnoise2(px * 2.7 + 3.1, pz * 2.7 - 1.3, 92);
  return saturate(g);
}

// ------------------------------------------------------------------------------------------------
// Points of interest - shared so different modules agree on where things are
// ------------------------------------------------------------------------------------------------
export const poi = {
  lighthouse: { x: -182, z: 764 },                         // on the headland summit
  pier: { x0: shoreX(1052) + 6, z: 1052, length: 92, dir: -1 },   // wooden pier, runs out to sea (-X) near station B
  beachClub: { x: shoreX(360) + 34, z: 360 },              // parasols + loungers on the beach beside the line
  boatsAtSea: [ { x: -420, z: 300 }, { x: -640, z: 820 }, { x: -330, z: 1180 }, { x: -900, z: -120 } ],
  lagoonBoat: { x: 104, z: 592 },
  villageA: { x: 70, z: -40, r: 60 },                      // a few houses on the slope behind station A
  villageB: { x: 150, z: 1010, r: 110 },                   // hillside village above station B
  fishermenRocks: { x: shoreX(640) + 4, z: 640 },
};

/** Extent of the detailed world (terrain mesh should cover at least this). */
export const bounds = { x0: -900, x1: 900, z0: -900, z1: 1900 };

export const world = {
  track, stations, bridge, inlet, poi, bounds,
  height, normal, classify, shoreX, shoreDist, inletMask, gustAt,
  FORMATION_DEPTH, FORMATION_HALF_WIDTH, GAUGE, PLATFORM_HEIGHT, PLATFORM_EDGE_OFFSET,
  seaLevel: 0,
  id: 'coast',
  waterSide: -1,   // the sea is on the -X side
  secondTrack: null, landmarks: [], towns: [], backdrop: null, chapters: [],
  stationSplitZ: 500, rideZ: { z0: -130, z1: 1100 },
};
export default world;
