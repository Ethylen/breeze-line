// The LÉMAN route (Lausanne -> Genève). World definition: track, lake shore, terrain height, stations, land cover,
// points of interest. Pure data + math (no scene objects). Works in the browser and in node (tools/map.mjs).
//
// One minute condenses the 57 km of the real line into ~1.3 km: Lausanne station on its terrace above Ouchy, the
// drop to the lake shore at Morges (harbour, Vufflens castle up in the vines), the viaduct over the mouth of the
// Aubonne, the vineyards of La Côte, Nyon castle on its bluff, the woods of Coppet, then Geneva: the Rade, the
// Jet d'Eau, and Genève station. Places and landmarks follow train-study (src/data/places.json, network.json).
//
// Conventions (same as the coast route unless said otherwise)
//   +Y up, LAKE LEVEL y = 0. The train travels towards +Z (geographically: south-west).
//   THE LAKE IS ON THE +X SIDE (left of travel), land / vineyards / Jura on -X (right of travel).  world.waterSide = +1
//   The sun (unchanged) is low over the Jura, ahead-right of the train: the lake and the Alps are front-lit.
//   Trains run on the left in Switzerland: our train is on the lake-side track; a second main track runs
//   parallel on its right (world.secondTrack.offset = -4.3 m). Platforms are on the +X side (doors side).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { fbm2, ridged2, noise2, hash2, smoothstep, saturate, mix, clamp } from '../noise.js';
import { buildTrack, rectDist, knotSpline, gustAt } from './common.js';

const SEED = (CONFIG.seed + 4177) % 100000;

// ------------------------------------------------------------------------------------------------
// Track
// ------------------------------------------------------------------------------------------------
export const FORMATION_DEPTH = 0.75;
export const FORMATION_HALF_WIDTH = 3.4;
export const GAUGE = 1.435;
export const SECOND_TRACK_OFFSET = -4.3;     // centre line of the second main track (car-left = +X, so -4.3 = right of travel)

// Rail-top elevation as a function of z
function railY(z) {
  let y = 18.0;                                    // Lausanne, on its terrace above the lake
  y += 4.0 * smoothstep(-330, -780, z);            // climbs away behind the station
  y -= 9.5 * smoothstep(70, 480, z);               // long drop to the shore at Morges (8.5)
  y += 3.5 * smoothstep(660, 900, z);              // up behind Nyon (12.0)
  y -= 1.0 * smoothstep(1000, 1170, z);            // Genève (11.0)
  return y;
}

// Control points (x, z). Collinear runs make the station sections perfectly straight.
const CP = [
  [-150, -900], [-96, -760], [-52, -640], [-22, -520], [-6, -400],
  [0, -300], [0, -240], [0, -180], [0, -120], [0, -60], [0, 0], [0, 60], [0, 110],     // Lausanne (x = 0)
  [3, 170], [13, 240], [29, 310], [47, 380], [62, 450], [72, 520],
  [76, 580], [76, 630], [72, 690],                                                      // the Aubonne viaduct (z = 600)
  [64, 760], [54, 830], [46, 900], [41.5, 970], [40, 1040], [40, 1100], [40, 1150],
  [40, 1200], [40, 1225], [40, 1250], [40, 1300], [40, 1350], [40, 1400], [40, 1440],               // Genève (x = 40)
  [36, 1510], [20, 1600], [-10, 1700], [-56, 1800], [-120, 1900],
];
const TRACK_Z0 = -895, TRACK_Z1 = 1895;

export const track = buildTrack(CP, railY);

// ------------------------------------------------------------------------------------------------
// Stations
// ------------------------------------------------------------------------------------------------
export const PLATFORM_HEIGHT = 0.76;
export const PLATFORM_EDGE_OFFSET = 1.62;

/**
 * side = +1: the platform the train uses is on the +X side (as on the coast route).
 * buildingSide: which side of the tracks the station building and its forecourt (pad) are on.
 * tracks: x of every track centre line through the station (the first is ours; the others are static scenery).
 * yard: the flat track bed (formation level) that carries all those tracks.
 */
function makeStation(o) {
  const rail = railY(o.stopZ);
  const top = rail + PLATFORM_HEIGHT;
  return {
    name: o.name, trackX: o.trackX, railY: rail, stopZ: o.stopZ, stopS: track.sAtZ(o.stopZ), side: 1,
    platformTopY: top,
    platform: { x0: o.trackX + PLATFORM_EDGE_OFFSET, x1: o.trackX + 8.2, z0: o.z0, z1: o.z1 },
    buildingSide: o.buildingSide,
    pad: { ...o.pad, y: top - 0.06 },
    building: o.building,
    tracks: o.tracks.map((dx) => o.trackX + dx),
    yard: { ...o.yard, y: rail - FORMATION_DEPTH },
    island: !!o.island,                 // true: the +X platform is an island with another track on its far face
    style: o.style,
  };
}

export const stations = [
  // Lausanne: building and Place de la Gare on the -X (city, uphill) side, across the second main track. Our
  // platform is an island (quai 2); a further track and a siding lie beyond it, then the town falls to the lake.
  makeStation({
    name: 'Lausanne', trackX: 0, stopZ: 20, z0: -150, z1: 32, buildingSide: -1, island: true,
    tracks: [0, SECOND_TRACK_OFFSET, 9.82, 14.12],
    yard: { x0: -5.92, x1: 18.4, z0: -215, z1: 78 },
    pad: { x0: -52, x1: -5.92, z0: -190, z1: 56 },                 // platform 1 (x -5.92 .. -9.5) + building + square
    building: { x: -22, z: -122, w: 15, l: 84 },                  // set back along the platform: see sunLimit()
    style: 'Lausanne',
  }),
  // Genève: building on the +X (lake, town) side right behind our platform; more tracks on the -X side.
  makeStation({
    name: 'Genève', trackX: 40, stopZ: 1330, z0: 1212, z1: 1340, buildingSide: 1, island: false,
    tracks: [0, SECOND_TRACK_OFFSET, -8.6, -18.4],
    yard: { x0: 40 - 22, x1: 40 + 3.4, z0: 1176, z1: 1392 },
    pad: { x0: 40 + 6.0, x1: 40 + 44, z0: 1196, z1: 1362 },
    building: { x: 40 + 17.5, z: 1280, w: 13, l: 74 },
    style: 'Genève',
  }),
];

export const secondTrack = { offset: SECOND_TRACK_OFFSET, s0: 0, s1: track.length };

// The viaduct over the mouth of the Aubonne. No earthworks between s0 and s1 (both main tracks cross it).
const bridgeMidS = track.sAtZ(600);
export const bridge = { s0: bridgeMidS - 27, s1: bridgeMidS + 27, midS: bridgeMidS, deckY: railY(600) };

// ------------------------------------------------------------------------------------------------
// Lake shore
// ------------------------------------------------------------------------------------------------
// Near (Vaud / right-bank) shore: the lake is where x > shoreX(z).
const shoreBase = knotSpline([
  [-1400, 360], [-900, 336], [-500, 312], [-200, 292], [0, 276], [120, 262], [250, 224], [360, 170], [450, 136],
  [540, 127], [600, 128], [680, 141], [760, 166], [840, 212], [900, 228], [960, 208], [1040, 178], [1120, 162],
  [1200, 168], [1280, 182], [1360, 188], [1450, 192], [1560, 198], [1680, 212], [1800, 234], [1900, 250],
  [2000, 262], [2400, 300],
]);
// Far (left) bank at Geneva: the lake narrows into the Rade and leaves as the Rhône. Land again where x > farShoreX(z).
const farBase = knotSpline([
  [1180, 2400], [1300, 1500], [1400, 980], [1500, 730], [1600, 575], [1700, 480], [1800, 405], [1900, 350], [2000, 335], [2400, 335],
]);

// Quays: stretches of shore with a wall instead of a natural bank (0..1)
function quayAt(z) {
  return Math.max(
    smoothstep(-40, 30, z) * (1 - smoothstep(190, 250, z)),          // Ouchy (Lausanne)
    smoothstep(385, 405, z) * (1 - smoothstep(455, 475, z)),          // Morges harbour
    smoothstep(840, 866, z) * (1 - smoothstep(925, 950, z)),          // Nyon
    smoothstep(1150, 1210, z),                                         // Geneva
  );
}
function shoreXExact(z) {
  const wob = 1 - 0.8 * quayAt(z);
  return shoreBase(z) + wob * (5 * noise2(z / 150, 3.3, SEED + 5) + 1.8 * noise2(z / 41, 8.1, SEED + 6));
}

const LUT_Z0 = -1600, LUT_Z1 = 2600, LUT_STEP = 0.5, LUT_N = Math.round((LUT_Z1 - LUT_Z0) / LUT_STEP) + 1;
const shoreLUT = new Float32Array(LUT_N), farLUT = new Float32Array(LUT_N), trackXLUT = new Float32Array(LUT_N), railLUT = new Float32Array(LUT_N);
for (let i = 0; i < LUT_N; i++) {
  const z = LUT_Z0 + i * LUT_STEP;
  shoreLUT[i] = shoreXExact(z);
  farLUT[i] = farBase(z) + 4 * noise2(z / 120, 5.7, SEED + 7);
  const zc = clamp(z, TRACK_Z0, TRACK_Z1);
  const p = track.pointAt(track.sAtZ(zc));
  trackXLUT[i] = p.x; railLUT[i] = p.y;
}
function lut(table, z) {
  const f = clamp((z - LUT_Z0) / LUT_STEP, 0, LUT_N - 1.001), i = Math.floor(f);
  return table[i] + (table[i + 1] - table[i]) * (f - i);
}
/** x of the near waterline at z (the lake is on the +X side of it). */
export function shoreX(z) { return lut(shoreLUT, z); }
/** x of the far bank's waterline at z (Geneva's left bank; beyond the world bounds for z < 1400). */
export function farShoreX(z) { return lut(farLUT, z); }
/** Approximate signed distance from the nearest waterline: > 0 on land, < 0 on the lake. */
export function shoreDist(x, z) {
  return Math.max(shoreX(z) - x, x - farShoreX(z));
}

// ------------------------------------------------------------------------------------------------
// The mouth of the Aubonne (a short lake-level inlet with a reed pond, crossed by the viaduct)
// ------------------------------------------------------------------------------------------------
export const inlet = {
  zc(x) { return 600 + 9 * Math.sin(x / 55 + 0.4) - 24 * smoothstep(40, -70, x); },
  halfWidth(x) {
    const mouth = 12 + 26 * smoothstep(112, 190, x);                          // opens into the lake
    const pond = 15 * Math.exp(-((x - 14) * (x - 14)) / (2 * 30 * 30));       // reed pond behind the viaduct
    const fadeOut = smoothstep(-96, -42, x);                                   // the stream goes on as a wooded gully
    return (mouth + pond) * fadeOut;
  },
  bedY: -1.7,
  lagoonCenter: { x: 14, z: 600 + 9 * Math.sin(14 / 55 + 0.4) - 24 * smoothstep(40, -70, 14) },
};
/** 0..1 : how much (x, z) is inside the river-mouth water body (1 = channel bed). */
export function inletMask(x, z) {
  const hw = inlet.halfWidth(x);
  if (hw < 1.5) return 0;
  const d = Math.abs(z - inlet.zc(x));
  return 1 - smoothstep(hw * 0.5, hw, d);
}

// ------------------------------------------------------------------------------------------------
// Towns and land cover
// ------------------------------------------------------------------------------------------------
// Built-up areas (ellipses). `kind`: city (4-6 storey blocks), town (old town, 3-4 storeys), village, hamlet.
export const towns = [
  { id: 'lausanne', name: 'Lausanne', kind: 'city', x: -20, z: -70, rx: 340, rz: 330 },
  { id: 'morges', name: 'Morges', kind: 'village', x: 112, z: 404, rx: 44, rz: 62 },
  { id: 'vufflens', name: 'Vufflens-le-Château', kind: 'hamlet', x: -250, z: 455, rx: 58, rz: 58 },
  { id: 'cote', name: 'Féchy', kind: 'village', x: -176, z: 766, rx: 72, rz: 60 },
  { id: 'nyon', name: 'Nyon', kind: 'town', x: 128, z: 892, rx: 84, rz: 96 },
  { id: 'geneve', name: 'Genève', kind: 'city', x: 40, z: 1470, rx: 430, rz: 370 },
  { id: 'rivegauche', name: 'Genève, rive gauche', kind: 'city', x: 700, z: 1830, rx: 330, rz: 360 },
];
function townWeight(t, x, z) {
  const dx = (x - t.x) / t.rx, dz = (z - t.z) / t.rz;
  return 1 - smoothstep(0.72, 1.04, Math.sqrt(dx * dx + dz * dz));
}

const PARCEL_X = 62, PARCEL_Z = 88;     // vineyard parcel grid (jittered by rows of cells)
const VINE_ROW_SPACING = 2.0;
/**
 * Land cover at (x, z). Weights 0..1:
 *   urban   built-up (props put buildings here; vegetation and vines stay out)
 *   vine    vineyard (rows: rowX/rowZ = unit direction ALONG the rows, rowSpacing metres between rows, parcel = id)
 *   forest  woods     meadow  grass / fields (the remainder)     quay  walled shore
 *   town    index into world.towns of the strongest built-up area, or -1
 */
export function cover(x, z, out = {}) {
  const tx = lut(trackXLUT, z), sx = lut(shoreLUT, z);
  const e = tx - x;                    // > 0 on the Jura side of the line
  const u = shoreDist(x, z);
  let urban = 0, town = -1;
  for (let i = 0; i < towns.length; i++) { const w = townWeight(towns[i], x, z); if (w > urban) { urban = w; town = i; } }
  // woods: the upper slope, the Sauvabelin hill, the Aubonne gully, the lakeside woods of Coppet
  const n = fbm2(x / 150 + 7.7, z / 150 - 2.1, 3, SEED + 61);
  let forest = smoothstep(390, 520, e + 130 * n);
  const dS = Math.hypot(x + 560, z + 470) / 200; forest = Math.max(forest, 1 - smoothstep(0.55, 1.0, dS));
  const hw = inlet.halfWidth(x) + 26 * smoothstep(-150, -60, x) * (1 - smoothstep(180, 230, x));
  forest = Math.max(forest, (1 - smoothstep(hw * 0.9, hw * 1.7 + 10, Math.abs(z - inlet.zc(x)))) * smoothstep(-330, -200, x) * 0.95);
  const coppet = smoothstep(985, 1030, z) * (1 - smoothstep(1100, 1150, z));
  forest = Math.max(forest, coppet * smoothstep(-0.25, 0.15, n + 0.25 * noise2(x / 40, z / 40, SEED + 62)) * (Math.abs(e) > 16 ? 1 : 0));
  forest *= 1 - urban;
  // vineyards: both sides of the line between the towns, in parcels
  const jura = smoothstep(13, 26, e) * (1 - smoothstep(330, 450, e + 110 * n));
  const lakeSide = smoothstep(11, 20, -e) * smoothstep(14, 30, u);
  const along = smoothstep(190, 260, z) * (1 - smoothstep(1010, 1070, z));
  const cz = Math.floor(z / PARCEL_Z), cx = Math.floor((x + 31 * (cz & 1)) / PARCEL_X);
  const px = (x + 31 * (cz & 1)) - cx * PARCEL_X, pz = z - cz * PARCEL_Z;
  const edge = Math.min(px, PARCEL_X - px, pz, PARCEL_Z - pz);
  const hsh = hash2(cx, cz, SEED + 63);
  const planted = hsh < 0.82 ? 1 : 0;                                    // the rest are meadows / orchards
  let vine = Math.max(jura, lakeSide) * along * planted * smoothstep(1.2, 3.0, edge) * (1 - forest) * (1 - urban);
  vine *= 1 - inletMask(x, z);
  const ang = (hash2(cx + 17, cz - 5, SEED + 64) - 0.5) * 0.7;           // rows run down the slope (along X), a little skewed
  out.urban = urban; out.town = town; out.forest = saturate(forest); out.vine = saturate(vine);
  out.meadow = saturate(1 - urban - out.forest - out.vine) * (u > 3 ? 1 : 0);
  out.quay = quayAt(z) * (1 - smoothstep(8, 26, Math.abs(sx - x)));
  out.rowX = Math.cos(ang); out.rowZ = Math.sin(ang); out.rowSpacing = VINE_ROW_SPACING;
  out.parcel = planted ? ((cx * 73856093) ^ (cz * 19349663)) >>> 0 : 0;
  return out;
}

// ------------------------------------------------------------------------------------------------
// Terrain
// ------------------------------------------------------------------------------------------------
const BUMPS = [
  // x, z, radius, height, ruggedness
  { x: -232, z: -236, r: 112, h: 30, rug: 0.25 },   // the Cité hill (Lausanne cathedral), behind-right of the station:
                                                      // clear of the sun's path to the platforms
  { x: -560, z: -470, r: 200, h: 50, rug: 0.4 },    // Sauvabelin
  { x: -250, z: 455, r: 82, h: 16, rug: 0.2 },      // the knoll of Vufflens castle
  { x: 152, z: 884, r: 60, h: 12.5, rug: 0.12 },     // Nyon castle bluff, above the lake
  { x: 660, z: 1860, r: 170, h: 27, rug: 0.25 },    // Geneva old town (Saint-Pierre), on the far bank
];

function naturalHeight(x, z) {
  const sx = lut(shoreLUT, z), tx = lut(trackXLUT, z), rb = lut(railLUT, z) - FORMATION_DEPTH;
  const fx = lut(farLUT, z);
  const q = quayAt(z);
  const u = sx - x;                     // > 0 on the near bank
  let h;
  if (u < 0 && x < fx) {
    // the lake bed (steeper where the shore is a quay wall)
    const a = Math.min(-u, fx - x);
    h = -(mix(0.10, 0.02, q) * a + 0.0009 * a * a) - mix(0, 2.6, q) * smoothstep(0, 1.4, a);
    h += 0.4 * noise2(x / 31, z / 47, SEED + 11) * smoothstep(0, 30, a);
    h = Math.max(h, -22);
  } else if (u >= 0) {
    // near bank. Lake side of the line: from the shore strip up to the level of the railway
    const D = Math.max(40, sx - tx);
    const strip = mix(1.5 * (1 - Math.exp(-u / 6)), 1.9, q);
    const k = smoothstep(0.08 * D, 0.92 * D, u);
    h = mix(strip, rb - 0.2, k);
    h += 0.5 * fbm2(x / 55, z / 55, 3, SEED + 12) * smoothstep(10, 40, u);
    // Jura side: the slope of La Côte, vineyard terraces, then the wooded upper slope
    const e = tx - x;
    if (e > 0) {
      // (kept under ~0.08 m per metre: the sun is only 6.5 deg above this side and must reach the train)
      const big = 0.5 + 0.5 * fbm2(x / 330, z / 330, 4, SEED + 21);
      const ee = Math.max(0, e - 12);
      h += (0.052 + 0.022 * big) * ee * smoothstep(0, 90, ee) * (1 - 0.35 * smoothstep(520, 900, ee));
      h += 1.3 * fbm2(x / 70, z / 70, 3, SEED + 22) * smoothstep(20, 90, e);
      // dry-stone terraces in the vines: a staircase laid over the slope
      const cv = smoothstep(30, 70, e) * (1 - smoothstep(280, 400, e)) * smoothstep(200, 270, z) * (1 - smoothstep(1010, 1080, z));
      if (cv > 0) {
        const step = 2.6, t = h / step, f = t - Math.floor(t);
        h += cv * 0.5 * step * (smoothstep(0.78, 0.98, f) - f * 0.35);
      }
    }
  } else {
    // far (left) bank of Geneva: quay, then the town rising gently
    const a = x - fx;
    h = 1.9 + 9 * smoothstep(20, 420, a) + 0.5 * fbm2(x / 60, z / 60, 3, SEED + 13) * smoothstep(20, 80, a);
  }
  // the line leaves both stations in a cutting so that it disappears between the houses
  const lat = Math.abs(x - tx);
  const south = smoothstep(-340, -720, z), north = smoothstep(1500, 1800, z);
  const endRise = Math.max(south, north);
  if (endRise > 0 && h > 0.5) h += endRise * smoothstep(9, 110, lat) * (13 + 9 * (0.5 + 0.5 * fbm2(x / 140, z / 140, 3, SEED + 23)));
  // hills
  for (let i = 0; i < BUMPS.length; i++) {
    const b = BUMPS[i];
    const dx = x - b.x, dz = z - b.z;
    const d2 = (dx * dx + dz * dz) / (b.r * b.r);
    if (d2 < 6 && h > 0.3) {
      const g = Math.exp(-d2 * 1.6);
      h += b.h * g * (1 + b.rug * (ridged2(x / 46, z / 46, 4, SEED + 31 + i) - 0.5));
    }
  }
  // the Aubonne: lake-level channel through the mouth and the pond, a wooded gully above
  const hw = inlet.halfWidth(x);
  if (hw > 1.5) {
    const r = Math.abs(z - inlet.zc(x)) / hw;
    if (r < 2.4) {
      const bed = inlet.bedY + 0.4 * noise2(x / 17, z / 17, SEED + 41);
      const shelf = mix(-0.3, 0.5, smoothstep(0.5, 0.9, r)) + 0.1 * noise2(x / 9, z / 9, SEED + 42);
      const target = mix(shelf, bed, 1 - smoothstep(0.3, 0.55, r));
      h = mix(h, Math.min(h, target), 1 - smoothstep(0.9, 2.3, r));
    }
  }
  return h;
}

const _near = {};
function formationWeight(s) {
  return 1 - smoothstep(bridge.s0 - 3, bridge.s0 + 5, s) * (1 - smoothstep(bridge.s1 - 5, bridge.s1 + 3, s));
}

/** Terrain height (metres) at world (x, z). Below 0 = under water. Includes the earthworks, yards and station pads. */
export function height(x, z) {
  let h = naturalHeight(x, z);
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    let d = rectDist(x, z, st.yard);
    if (d < 14) h = mix(h, st.yard.y, 1 - smoothstep(0, 14, d));
    d = rectDist(x, z, st.pad);
    if (d < 16) h = mix(h, st.pad.y, 1 - smoothstep(0, 16, d));
  }
  // double-track formation: from the second track's far shoulder to our track's lake-side shoulder
  const n = track.nearest(x, z, _near);
  if (n.found && n.dist < 44) {
    const lat = n.side * n.dist;                        // + = lake side
    const out = Math.max(lat - FORMATION_HALF_WIDTH, SECOND_TRACK_OFFSET - FORMATION_HALF_WIDTH - lat, 0);
    const fy = n.y - FORMATION_DEPTH;
    const run = clamp(Math.abs(h - fy) * 1.9, 4.5, 34);
    const w = (1 - smoothstep(0, run, out)) * formationWeight(n.s);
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
 * Coarse land-cover classification. Same keys as the coast route, plus the Léman ones:
 *   { h, u, slope, trackDist, trackS, trackSide, water, beach, dune, meadow, hill, rock, station, inlet,
 *     urban, vine, forest, quay, town }
 * u = signed distance to the waterline (> 0 land). beach = the narrow pebble strip of the natural shore. dune = 0.
 */
const _n = new THREE.Vector3(), _c = {};
export function classify(x, z, out = {}) {
  const h = height(x, z);
  const u = shoreDist(x, z);
  normal(x, z, 1.5, _n);
  const slope = 1 - _n.y;
  const n = track.nearest(x, z, _near);
  let station = 0;
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const d = Math.min(rectDist(x, z, st.pad), rectDist(x, z, st.platform), rectDist(x, z, st.yard));
    station = Math.max(station, 1 - smoothstep(0, 6, d));
  }
  cover(x, z, _c);
  out.h = h; out.u = u; out.slope = slope;
  out.trackDist = n.found ? n.dist : 1000; out.trackS = n.found ? n.s : -1; out.trackSide = n.side;
  out.water = h < 0.05 ? 1 : 0;
  out.inlet = inletMask(x, z);
  out.station = station;
  out.rock = saturate(smoothstep(0.2, 0.4, slope)) * (1 - _c.urban);
  out.beach = saturate((1 - smoothstep(3, 9, u)) * smoothstep(-1.5, 1, u) * (1 - _c.quay)) * (h < 2.4 ? 1 : 0);
  out.dune = 0;
  out.hill = saturate(smoothstep(45, 75, h));
  out.urban = _c.urban; out.vine = _c.vine; out.forest = _c.forest; out.quay = _c.quay; out.town = _c.town;
  out.meadow = saturate(1 - out.beach - _c.urban - _c.forest - _c.vine) * (h > 0.4 ? 1 : 0);
  return out;
}

// ------------------------------------------------------------------------------------------------
// Points of interest (train-study places.json: what is seen from the Lausanne – Genève line)
// ------------------------------------------------------------------------------------------------
export const poi = {
  // Lausanne
  cathedral: { x: -232, z: -236 },                                   // la cathédrale de Lausanne, on the Cité hill
  sauvabelin: { x: -560, z: -470 },                                // la tour de Sauvabelin, wooden tower above the woods
  ouchy: { castle: { x: shoreX(150) - 24, z: 150 }, pier: { x0: shoreX(112) - 2, z: 112, length: 48, dir: 1 } },
  // a Belle Époque paddle steamer under way along the shore: position = (x, z0 + speed * max(0, rideTime))
  steamer: { x: 430, z0: 260, speed: 5.5, heading: 1 },
  // Morges
  harbour: { x: shoreX(430), z: 430, r: 46 },                      // marina: breakwater, moored sailing boats
  vufflens: { x: -250, z: 455 },                                   // le château de Vufflens, up in the vines
  boatsOnLake: [ { x: 330, z: 330 }, { x: 520, z: 610 }, { x: 390, z: 790 }, { x: 640, z: 1010 }, { x: 420, z: 1210 }, { x: 760, z: 380 } ],
  // La Côte
  village: { x: -176, z: 766, r: 60, church: { x: -168, z: 752 } },   // wine village with its church
  // Nyon
  nyonCastle: { x: 152, z: 884 },                                  // le château de Nyon: white, five towers, above the lake
  // Genève
  cernGlobe: { x: -300, z: 1150 },                                 // le Globe du CERN (wooden sphere), on the Jura side
  jet: { x: 478, z: 1642, height: 140 },                           // le Jet d'eau, at the end of its jetty from the far bank
  jetJetty: { x0: farShoreX(1642), x1: 478, z: 1642 },
  stPierre: { x: 660, z: 1860 },                                   // la cathédrale Saint-Pierre, on the old-town hill
  montBlancBridge: { z: 1808, x0: shoreX(1808), x1: farShoreX(1808) },
  horloge: { x: 40 + 36, z: 1218 },                                // l'Horloge fleurie, on the square beside Genève station
  riverMouth: { x: 76, z: 600 },
  towns,
};

// Far panorama, outside the detailed world (build it as backdrop geometry between ~6 and 12 km).
// az = bearing in degrees measured from +Z (direction of travel) towards +X (the lake); negative = Jura side.
// elev = apparent elevation angle of the crest in degrees as seen from the line (already a little flattering).
export const backdrop = {
  ranges: [
    { id: 'alps', label: 'Savoy Alps', az0: 18, az1: 172, elev: 2.6, rugged: 1.0, snowAbove: 2.2, far: true },
    { id: 'prealps', label: 'Chablais / Voirons', az0: 30, az1: 165, elev: 1.9, rugged: 0.6, snowAbove: 9, far: false },
    { id: 'saleve', label: 'Le Salève', az0: 2, az1: 34, elev: 4.6, rugged: 0.25, cliff: true, snowAbove: 9, far: false },
    { id: 'jura', label: 'Jura', az0: -176, az1: -6, elev: 4.4, rugged: 0.22, snowAbove: 9, far: false },
  ],
  peaks: [
    { id: 'montblanc', label: 'Mont Blanc', az: 74, elev: 5.2, width: 13, snow: true },
    { id: 'dentsdumidi', label: 'Dents du Midi', az: 128, elev: 3.6, width: 7, snow: true },
    { id: 'dentdoche', label: 'Dent d’Oche', az: 104, elev: 3.3, width: 5, snow: false },
    { id: 'mole', label: 'Le Môle', az: 58, elev: 3.0, width: 5, snow: false },
    { id: 'dole', label: 'La Dôle', az: -78, elev: 5.6, width: 9, snow: false },
  ],
  farLakeShore: { dist: 4200 },          // the Savoy shore: a low dark line with a few lights, ~4 km across the water
};

// Stretches of the line and the real places they stand for (z ranges; km = distance from Lausanne on the real line)
export const chapters = [
  { name: 'Lausanne', z0: -1e9, z1: 230, km: 0 },
  { name: 'Morges', z0: 230, z1: 540, km: 11.5 },
  { name: 'Allaman', z0: 540, z1: 660, km: 19.6, note: 'viaduc sur l’Aubonne' },
  { name: 'Rolle', z0: 660, z1: 830, km: 24.7, note: 'vignobles de La Côte' },
  { name: 'Nyon', z0: 830, z1: 985, km: 36.4 },
  { name: 'Coppet', z0: 985, z1: 1150, km: 44.7 },
  { name: 'Genève', z0: 1150, z1: 1e9, km: 57.1 },
];


// ------------------------------------------------------------------------------------------------
// Things that stand on the ground: one list for whoever builds them (props), keeps clear of them (vegetation,
// terrain rocks) or must not fly through them (director). r = footprint radius, top = height above the ground.
// ------------------------------------------------------------------------------------------------
export const landmarks = [
  { id: 'cathedral', name: 'la cathédrale de Lausanne', x: poi.cathedral.x, z: poi.cathedral.z, r: 34, top: 62, yaw: 0.35 },
  { id: 'sauvabelin', name: 'la tour de Sauvabelin', x: poi.sauvabelin.x, z: poi.sauvabelin.z, r: 9, top: 35, yaw: 0 },
  { id: 'ouchy', name: 'le château d’Ouchy', x: poi.ouchy.castle.x, z: poi.ouchy.castle.z, r: 20, top: 26, yaw: 0 },
  { id: 'vufflens', name: 'le château de Vufflens', x: poi.vufflens.x, z: poi.vufflens.z, r: 30, top: 48, yaw: -0.4 },
  { id: 'church', name: 'le temple du village', x: poi.village.church.x, z: poi.village.church.z, r: 11, top: 27, yaw: 0.2 },
  { id: 'nyon', name: 'le château de Nyon', x: poi.nyonCastle.x, z: poi.nyonCastle.z, r: 24, top: 30, yaw: 0.15 },
  { id: 'globe', name: 'le Globe du CERN', x: poi.cernGlobe.x, z: poi.cernGlobe.z, r: 22, top: 27, yaw: 0 },
  { id: 'horloge', name: 'l’Horloge fleurie', x: poi.horloge.x, z: poi.horloge.z, r: 6, top: 1.2, yaw: 0 },
  { id: 'stpierre', name: 'la cathédrale Saint-Pierre', x: poi.stPierre.x, z: poi.stPierre.z, r: 30, top: 58, yaw: -0.3 },
  { id: 'jet', name: 'le Jet d’eau', x: poi.jet.x, z: poi.jet.z, r: 14, top: poi.jet.height, yaw: 0, onWater: true },
];

/** 0..1: sheltered water (harbours, the river mouth, the Rade behind its jetties). 0 = open lake. */
export function waterShelter(x, z) {
  const rade = smoothstep(1480, 1700, z);
  const h = poi.harbour, dh = Math.hypot(x - h.x - 14, z - h.z) / (h.r + 10);
  const ouchy = (1 - smoothstep(0.6, 1.2, Math.hypot(x - shoreX(120) - 20, z - 120) / 70));
  return saturate(Math.max(rade, 1 - smoothstep(0.7, 1.15, dh), ouchy, inletMask(x, z)));
}

/**
 * The sun is low over the -X side. So that the train is sunlit while it stands at both stations (title and end
 * screens), nothing on that side may rise into the light's path: returns the highest allowed y (absolute) for
 * the top of anything built or planted at (x, z); Infinity where there is no constraint.
 */
export function sunLimit(x, z) {
  const sd = CONFIG.sun.dir;
  let lim = Infinity;
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const dx = st.trackX - 1.6 - x;               // to the sun-side flank of the standing train
    if (dx <= 0) continue;
    const t = dx / -sd.x;                         // metres along the light's path (3D)
    const zHit = z - sd.z * t;
    const w = smoothstep(st.stopZ - 57.2 - 26, st.stopZ - 57.2 - 8, zHit) * (1 - smoothstep(st.stopZ + 6, st.stopZ + 22, zHit));
    if (w <= 0) continue;
    lim = Math.min(lim, st.railY + 0.9 + sd.y * t + (1 - w) * 40);
  }
  return lim;
}

/** Extent of the detailed world. */
export const bounds = { x0: -900, x1: 900, z0: -900, z1: 2000 };

export const world = {
  id: 'leman', waterSide: 1,
  track, stations, bridge, inlet, poi, bounds, towns, backdrop, chapters, secondTrack, landmarks,
  height, normal, classify, cover, shoreX, farShoreX, shoreDist, inletMask, gustAt, waterShelter, sunLimit,
  stationSplitZ: 675,                 // stations[0] lies entirely below this z, stations[1] above
  rideZ: { z0: -200, z1: 1450 },      // z range the cameras travel through
  FORMATION_DEPTH, FORMATION_HALF_WIDTH, GAUGE, PLATFORM_HEIGHT, PLATFORM_EDGE_OFFSET,
  seaLevel: 0,
};
export default world;
