// The two stations of the LÉMAN route, authored relative to world.stations[i] (station frame: x = metres from
// our track, +x = lake side; y = above the platform top; z = world z).
//
//   Lausanne  "maison": long cream station house with a red tile roof on the -X (town) side, across the second
//             main track, with platform 1 and its marquise along it and the station square behind. Our train stands
//             at an island platform under a long "auvent" roof with a red-and-cream scalloped valance, lampions,
//             hanging baskets and flower planters; cobbles and pavers on the ground.
//   Genève    "verrière": a stone and glass hall right behind our platform, a glazed steel vault over the
//             platform, chequered stone floor, opal globes, flowers, a plaza towards the lake.
//
// Everything on the -X side stays below world.sunLimit(): the sun is low on that side and must reach the train.
import { L, S } from './builder.js';
import { wall, reveal, mould, chimney } from './parts.js';
import { onSide, facade, gable, gableRoof, gableRoofX } from './buildings.js';
import { marquise, shelter } from './canopy.js';
import {
  picture, lanternPost, globePost, bench, bin, foliage, pot, planterBox, hangingBasket, flag, bicycle, bikeRack,
  fountain, posterCase, ticketMachine, clock, letterBox, lantern,
} from './furniture.js';
import {
  EDGE, RAIL_Y, G, mul, hue, slab, stairWell, bayFloor, checkerFloor, plainTrack, bufferStop, yardFence,
  postSign, hangingSign, crossPanel, sheetStand, smokingZone, roofColumns, islandRoof, glassHall, lampion, twinGlobes, mastLight,
  benchC, facadeLite, marquiseLite, bollardLight, casterBox, casterQuad, casterTri,
} from './city.js';
import { TRAIN } from '../../core/trainspec.js';

const YARD_Y = RAIL_Y - 0.75;

/** Triangle bookkeeping per part of a station (published as ctx.shared.station.profile, for tuning the tiers). */
function profiler(b) {
  const out = b.prof = {};
  const count = () => { let n = 0; for (const k of b.buckets.values()) n += k.idx.length / 3; return n; };
  let last = count(), name = 'start';
  return (next) => { const n = count(); out[name] = (out[name] || 0) + n - last; last = n; name = next; };
}

function flagPole(b, atlas, x, z, H, metal, wind, o = {}) {
  b.lathe(x, z, [[0.09, 0], [0.09, 0.3], [0.055, 0.34], [0.03, H]], 8, { ...metal, bot: 0.7 });
  b.lathe(x, z, [[0.03, H], [0.055, H + 0.04], [0.001, H + 0.1]], 6, S(L.METAL, [0.8, 0.62, 0.25], { metal: 1, rough: 0.4 }));
  flag(b, atlas, x + wind[0] * 0.04, H - 0.06, z + wind[1] * 0.04, o.w ?? 1.5, o.h ?? 0.95, wind, o);
}

// ---- things whose shadow comes from a plain stand-in (see Builder.noCast and the casters in city.js) -------------
/** Flower trough: furniture.planterBox drawn without a shadow of its own, its hull casts. */
function trough(b, atlas, len, st, o = {}) {
  b.noCast(() => planterBox(b, atlas, len, st, o));
  const w = o.w ?? 0.55, h = o.h ?? 0.5;
  casterBox(b, -w / 2 - 0.03, 0, -len / 2 - 0.03, w / 2 + 0.03, h + 0.05, len / 2 + 0.03);
}
/** A post-like thing at the origin of the current frame (lamp post, mast, flag pole): a slim box of height h casts. */
function slim(b, h, fn, r = 0.045) {
  b.noCast(fn);
  casterBox(b, -r, 0, -r, r, h, r, 'xXzZ');
}
/** city.postSign with the board and its two posts as casters. */
function sign(b, atlas, name, w, h, yc, post, o) {
  b.noCast(() => postSign(b, atlas, name, w, h, yc, post, o));
  casterBox(b, 0, yc - h / 2, -w / 2, 0.084, yc + h / 2, w / 2);
  for (const z of [-w / 2 + 0.08, w / 2 - 0.08]) casterBox(b, 0.012, 0, z - 0.03, 0.072, yc - h / 2, z + 0.03, 'xXzZ');
}
/** The hull of a gabled house over r (ridge along z, as buildings.gableRoof): walls, soffits of both slopes, gables. */
function houseCaster(b, r, eaveY, slope, o = {}) {
  const oe = o.oe ?? 0.42, og0 = o.og0 ?? 0.28, og1 = o.og1 ?? 0.28;
  const half = (r.x1 - r.x0) / 2, xc = (r.x0 + r.x1) / 2, yE = eaveY - oe * slope - 0.03, yR = eaveY + half * slope - 0.03;
  const za = r.z0 - og0, zb = r.z1 + og1;
  casterBox(b, r.x0, -0.2, r.z0, r.x1, eaveY, r.z1, 'xXzZ');
  casterQuad(b, [r.x0 - oe, yE, zb], [r.x0 - oe, yE, za], [xc, yR, za], [xc, yR, zb]);
  casterQuad(b, [r.x1 + oe, yE, za], [r.x1 + oe, yE, zb], [xc, yR, zb], [xc, yR, za]);
  casterTri(b, [r.x1, eaveY, r.z0], [r.x0, eaveY, r.z0], [xc, yR, r.z0]);
  casterTri(b, [r.x0, eaveY, r.z1], [r.x1, eaveY, r.z1], [xc, yR, r.z1]);
}

/** z of the window seat's eye while the train stands at the stop (the nose is at st.stopZ). */
function seatZ(st) {
  const seat = TRAIN.cameras.seat;
  return st.stopZ - TRAIN.length / 2 + (1 - seat.car) * TRAIN.carPitch + seat.pos[2];
}
/** The stretch [z0, z1] of the line x = const (station frame) that the window seat sees between two bearings. */
function seatView(st, x, a0, a1) {
  const d = x - Math.abs(TRAIN.cameras.seat.pos[0]), rad = Math.PI / 180;
  return [seatZ(st) + d * Math.tan(a0 * rad), seatZ(st) + d * Math.tan(a1 * rad)];
}

/**
 * Where to put the columns of a platform roof so that the window seat looks out between them while the train stands
 * at the stop. x = column line (station frame), a0 / a1 = bearings (degrees from straight across, + = ahead) of the
 * left and right limit of what the seat camera shows through its window at this stop. Returns column z from lo to hi
 * at the given pitch, one column standing just outside the left limit (and, when the bay is wide enough for the
 * view, the next one just outside the right limit).
 */
function columnsClearOfSeat(st, x, lo, hi, bay, a0, a1) {
  const [v0, v1] = seatView(st, x, a0, a1);
  const t = v0 - Math.max(0.34, (bay - (v1 - v0)) / 2);       // (0.34: the column base stays out of view too)
  const out = [];
  for (let z = t - Math.floor((t - lo) / bay) * bay; z <= hi + 1e-6; z += bay) out.push(z);
  return out;
}

/** Window box with flowers below a window (facade frame). */
function flowerBox(b, atlas, x, y, w, st, plant = 'fleurs') {
  b.box(x - w / 2, y - 0.2, 0.03, x + w / 2, y - 0.02, 0.24, st, 'xXyYZ');
  const n = Math.max(1, Math.round(w / 0.5));
  for (let i = 0; i < n; i++) foliage(b, atlas, plant, x - w / 2 + (i + 0.5) * w / n, y + 0.1, 0.14, 0.62, 0.42, { flex: 0.03, cards: 2 });
}

/** Clipped hedge along z at x (a dense dark-green block with leaf cards breaking its outline). */
function hedge(b, atlas, x, za, zb, h, w, o = {}) {
  const green = S(L.STUCCO, o.tint || [0.062, 0.115, 0.045], { ts: 0.5, rough: 1.3 });
  for (let z = za; z < zb - 0.01; z += 4) {
    const z1 = Math.min(zb, z + 4), k = 0.85 + 0.3 * b.rng();
    b.box(x - w / 2, 0, z, x + w / 2, h, z1, { ...green, tint: green.tint.map((c) => c * k), bot: 0.55 }, z === za ? 'xXYz' : z1 === zb ? 'xXYZ' : 'xXY');
  }
  const step = b.low ? 1.5 : 0.75;
  for (let z = za + step / 2; z < zb; z += step) {
    foliage(b, atlas, 'leaves', x + (b.rng() - 0.5) * w * 0.3, h - 0.08, z, w * 1.35, 0.5, { flex: 0.02, cards: 2, tint: [0.42, 0.5, 0.36] });
  }
}

/**
 * One bed of a formal station garden: stone kerb, lawn, a flower border inside a low box hedge in the middle.
 * (x0..x1, z0..z1) in the station frame; nothing rises above ~0.8 m.
 */
function parterre(b, atlas, x0, x1, z0, z1, k) {
  const kerb = k.kerb, e = 0.22, yk = 0.13;
  b.box(x0, -0.02, z0, x1, yk, z0 + e, kerb, 'xXYzZ'); b.box(x0, -0.02, z1 - e, x1, yk, z1, kerb, 'xXYzZ');
  b.box(x0, -0.02, z0 + e, x0 + e, yk, z1 - e, { ...kerb, rot: true }, 'xXY'); b.box(x1 - e, -0.02, z0 + e, x1, yk, z1 - e, { ...kerb, rot: true }, 'xXY');
  // lawn in mown stripes (two slightly different greens)
  const nz = Math.max(1, Math.round((z1 - z0 - 2 * e) / (b.low ? 3.2 : 1.6))), dz = (z1 - z0 - 2 * e) / nz;
  for (let i = 0; i < nz; i++) {
    const t = (i % 2 ? 0.86 : 1.12) * (0.94 + 0.12 * b.rng());
    b.floor(x0 + e, z0 + e + i * dz, x1 - e, z0 + e + (i + 1) * dz, yk - 0.035, { ...k.lawn, tint: k.lawn.tint.map((c) => c * t) }, 3.2);
  }
  // flower bed: dark soil, a clipped box border, flowers massed inside
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, bx = Math.min(2.6, (x1 - x0) * 0.24), bz = Math.min(4.6, (z1 - z0) * 0.3);
  b.floor(cx - bx, cz - bz, cx + bx, cz + bz, yk + 0.02, G(L.GRAVEL, [0.3, 0.24, 0.19], { ts: 1.4 }), 3.0);
  const hh = 0.36, hw = 0.34;
  for (const s of [-1, 1]) hedge(b, atlas, cx + s * (bx - hw / 2), cz - bz, cz + bz, hh, hw, { tint: [0.058, 0.11, 0.042] });
  for (const s of [-1, 1]) b.at(cx, 0, cz + s * (bz - hw / 2), Math.PI / 2, () => hedge(b, atlas, 0, -bx + hw, bx - hw, hh, hw, { tint: [0.058, 0.11, 0.042] }));
  const plants = k.plants || ['fleurs', 'geranium', 'fleurs', 'lavender'];
  const step = b.low ? 1.1 : 0.72;
  let q = 0;
  for (let x = cx - bx + hw + 0.35; x < cx + bx - hw - 0.2; x += step) for (let z = cz - bz + hw + 0.35; z < cz + bz - hw - 0.2; z += step) {
    const name = plants[(q++ + (x > cx ? 1 : 0)) % plants.length], ph = name === 'lavender' ? 0.66 : 0.56;
    foliage(b, atlas, name, x + (b.rng() - 0.5) * 0.25, yk + ph * 0.42, z + (b.rng() - 0.5) * 0.25, 0.86, ph, { flex: name === 'lavender' ? 0.08 : 0.04, cards: 2 });
  }
}

/**
 * What the track module (loaded before us) built in this station, in the station frame:
 *   posts   [{x, z}] catenary masts and gantry legs near the station (things to keep clear of and not to look through)
 *   sidings [{x, z0, z1}] the station tracks it laid itself, or null when it is not loaded (then we lay them).
 */
function trackInfo(k) {
  const { st, track } = k, posts = [];
  if (!track) return { posts, sidings: null };
  const near = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.z) && p.z > st.yard.z0 - 30 && p.z < st.yard.z1 + 30 && Math.abs(p.x - st.trackX) < 60;
  for (const m of track.masts || []) if (near(m)) posts.push({ x: m.x - st.trackX, z: m.z });
  for (const g of track.gantries || []) for (const l of g.legs || []) if (near(l)) posts.push({ x: l.x - st.trackX, z: l.z });
  const sidings = Array.isArray(track.stationTracks)
    ? track.stationTracks.filter((t) => t.station === k.index || (t.station === undefined && t.z0 < st.yard.z1 && t.z1 > st.yard.z0)).map((t) => ({ x: t.x - st.trackX, z0: t.z0, z1: t.z1 }))
    : null;
  return { posts, sidings };
}

/**
 * Pick the candidate viewpoint with the clearest view of the standing train: no post close in front of the lens and
 * none on the sight lines to the nose and along the flank. cands: [{ pos, look }] (station frame), best first.
 */
function clearView(cands, posts, targets) {
  let best = cands[0], bestCost = Infinity;
  for (const c of cands) {
    const dx = c.look[0] - c.pos[0], dz = c.look[2] - c.pos[2], dl = Math.hypot(dx, dz) || 1;
    let cost = 0;
    for (const p of posts) {
      const px = p.x - c.pos[0], pz = p.z - c.pos[2];
      const along = (px * dx + pz * dz) / dl, across = Math.abs(px * dz - pz * dx) / dl;
      if (along < 0.3) { if (Math.hypot(px, pz) < 0.8) cost += 100; continue; }
      if (across < along * 0.55 && along < 16) cost += (16 - along) * 0.5;                 // large in the frame
      for (const t of targets) {
        const tx = t[0] - c.pos[0], tz = t[1] - c.pos[2], tl = Math.hypot(tx, tz) || 1;
        const a = (px * tx + pz * tz) / tl, d = Math.abs(px * tz - pz * tx) / tl;
        if (a > 0 && a < tl && d < 0.45 + a * 0.012) cost += 6;                          // in front of the train
      }
    }
    if (cost < bestCost - 1e-6) { best = c; bestCost = cost; }
    if (cost === 0) break;
  }
  return best;
}

/** Camera description in world coordinates from station-frame points. */
function cam(st, pos, look, fov) {
  const w = (p) => [st.trackX + p[0], st.platformTopY + p[1], p[2]];
  return { pos: w(pos), look: w(look), fov };
}

// =================================================================================================
// Lausanne
// =================================================================================================
export function buildLausanne(b, k) {
  const { st, atlas, hi, wind, world } = k;
  const { z0, z1 } = st.platform;
  const xb = st.platform.x1 - st.trackX;
  const pal = (k.theme && k.theme.palette) || {};
  const lim = (x, z) => world.sunLimit(st.trackX + x, z) - st.platformTopY;       // free height above the platform top
  const ok = (x, z, h) => lim(x, z) >= h + 0.05;
  const info = trackInfo(k);
  const free = (x, z, r = 1.1) => !info.posts.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  const P = profiler(b);
  if (b.low) b.floorScale = 1.7;                          // phones: coarser floor grids (the baked lamp pools get softer)

  // ---- materials (hues from train-study's "ville" palette) --------------------------------------------
  const stucco = S(L.STUCCO, [0.98, 0.8, 0.56]);                                  // warm cream render
  const stone = S(L.STONE, [1.12, 1.04, 0.92]);
  const joinery = S(L.WOOD, [0.95, 0.93, 0.86], { ts: 0.7 });
  const shutter = S(L.WOOD, [0.36, 0.5, 0.52], { ts: 0.8 });                      // grey-blue (palette "sign")
  const doorWood = S(L.WOOD, [0.5, 0.26, 0.2], { ts: 0.8 });
  const steel = S(L.METAL, [0.2, 0.12, 0.16], { metal: 0.3, rough: 1.05 });       // dark plum-brown painted steel
  const zinc = S(L.ZINC, [1, 1, 1], { metal: 0.85 });
  const boards = S(L.WOOD, [0.9, 0.84, 0.72]);
  const rose = S(L.WOOD, hue(pal.awning || '#c4676a', 0.62, 0.42).map((c, i) => c + [0.0, 0.14, 0.14][i]), { ts: 0.8 });
  const cream = S(L.WOOD, [1.0, 0.94, 0.8], { ts: 0.8 });
  const concrete = S(L.CONCRETE, [1.0, 0.97, 0.9]);
  const benchWood = S(L.WOOD, [0.62, 0.36, 0.24], { ts: 0.9 });
  const roofTint = [0.92, 0.6, 0.56];

  const pav = G(L.PAVERS, [1.22, 1.04, 0.84], { rot: true });                     // warm concrete pavers
  const plat = {
    surface: pav, margin: pav,
    coping: G(L.CONCRETE, [1.05, 1.0, 0.92]),
    tactile: G(L.TACTILE, [1.05, 1.02, 0.94]),
    line: G(L.STUCCO, [0.95, 0.6, 0.2], { ts: 1.2 }),
    face: G(L.CONCRETE, [0.84, 0.8, 0.74]),
  };

  P('slab');
  // ---- the island platform (quai 2 / 3) ----------------------------------------------------------------
  const xc = (EDGE + xb) / 2, hw = 2.72, ye = 4.25, yc = 3.72;
  // the roof: columns every 6.3 m, phased so that none stands in the middle of the window seat's view at the stop
  // (the seat looks ahead-left there: from 4 degrees to the window's front edge at 68 degrees)
  const seatSees = seatView(st, xc, 3.9, 67.7);
  const cols = columnsClearOfSeat(st, xc, z0 + 25.2, z1 - 5.7, 6.3, 3.9, 67.7);
  const ra = cols[0] - 1.2, rb = cols[cols.length - 1] + 1.2;
  const stairBay = Math.max(1, cols.findIndex((z) => z > st.stopZ - 57.2 - 34) - 1);
  const sm = (cols[stairBay] + cols[stairBay + 1]) / 2;
  const hole = { x0: xc - 0.98, x1: xc + 0.98, z0: sm - 2.25, z1: sm + 2.25 };
  slab(b, { ...plat, x0: EDGE, x1: xb, z0, z1, lo: true, hi: true, holes: [hole], ends: { lo: 'ramp', hi: 'ramp' } });
  // Everything from here on is drawn without a shadow of its own (b.fine), except the island roof; what should cast
  // (the house, the roofs, posts, benches, troughs) does so through plain stand-ins: see houseCaster, slim, trough.
  b.fine = 1;
  stairWell(b, hole, -1, { steel: S(L.METAL, [0.62, 0.62, 0.6], { metal: 0.9, rough: 0.45 }), kerb: concrete });

  P('islandRoof');
  b.fine = 0;
  const soffit = islandRoof(b, { xc, hw, ye, yc, za: ra, zb: rb, cols, steel, zinc, boards, fascia: rose, valA: rose, valB: cream });
  b.fine = 1;
  P('underRoof');
  const dark = S(L.METAL, [0.07, 0.07, 0.08], { rough: 0.9 });
  const nb = cols.length - 1;
  const clockBays = [Math.round(nb * 0.84), Math.round(nb * 0.4)], ledBays = [Math.round(nb * 0.72), Math.round(nb * 0.28)];
  let sector = 0;
  for (let i = 0; i < nb; i++) {
    const zm = (cols[i] + cols[i + 1]) / 2, side = i % 2 ? 1 : -1;
    if (i === stairBay) {
      crossPanel(b, atlas, 'sortieL', xc, soffit(0) - 0.3, hole.z1 + 0.5, 1.5, 0.42, 0.25, dark, 0, { back: 'sortieR' });
      lampion(b, xc - 1.7, soffit(1.7), zm, 0.45, steel); lampion(b, xc + 1.7, soffit(1.7), zm, 0.45, steel);
      continue;
    }
    if (clockBays.includes(i)) {
      b.cyl(xc, soffit(0) - 0.62, soffit(0) - 0.3, zm, 0.016, 0.016, 5, steel);
      clock(b, atlas, 'clockA', xc, soffit(0) - 1.0, zm, 0.38, dark, { emis: 0.7 });
    } else if (ledBays.includes(i)) {
      crossPanel(b, atlas, 'ledA', xc, soffit(0) - 0.3, zm, 1.5, 0.52, 0.22, dark, 2.6);
    } else if (i % 4 === 1) {
      hangingSign(b, atlas, 'nameA', xc, soffit(0) - 0.3, zm, 2.7, 0.506, 0.2, dark);
    }
    // lampions alternate with hanging flower baskets, as on the drawing of the station
    lampion(b, xc + side * 1.55, soffit(1.55), zm, 0.5, steel);
    if (hi || i % 2 === 0) hangingBasket(b, atlas, xc - side * 1.7, soffit(1.7) - 0.02, zm, steel, { len: 0.6 });
    // track number + sector on small panels across the platform, near each edge
    if (i % 4 === 3 && sector < 4) {
      const s = 'ABCD'[3 - sector]; sector++;
      crossPanel(b, atlas, 'voie2', xc - hw + 0.75, soffit(hw - 0.75), cols[i] + 0.9, 0.4, 0.4, 0.2, dark, 0);
      crossPanel(b, atlas, 'sec' + s, xc - hw + 1.22, soffit(hw - 1.22), cols[i] + 0.9, 0.4, 0.4, 0.2 + 0.47 / hw * (ye - yc), dark, 0);
      crossPanel(b, atlas, 'voie3', xc + hw - 0.75, soffit(hw - 0.75), cols[i] + 0.9, 0.4, 0.4, 0.2, dark, 0);
    }
  }
  P('islandFurniture');
  // furniture along the column line: benches back to back, bins, flower planters, timetable sheets, ticket machine
  const tub = S(L.WOOD, [0.36, 0.22, 0.18], { ts: 0.8 });                               // timber troughs, oxblood stain
  for (let i = 1; i < cols.length - 1; i++) {
    const z = cols[i];
    if (i === stairBay || i === stairBay + 1) continue;
    if (i % 2 === 1) {
      if (hi || i % 4 === 1) b.at(xc - 0.42, 0, z + 2.0, 0, () => benchC(b, benchWood, steel, 2.0));
      if (hi || i % 4 === 3) b.at(xc + 0.42, 0, z + 2.0, Math.PI, () => benchC(b, benchWood, steel, 2.0));
      if (i % 4 === 1) b.at(xc, 0, z - 0.75, 0, () => { bin(b, steel); casterBox(b, -0.17, 0.12, -0.17, 0.17, 0.8, 0.17); });
    } else {
      // (no trough right in front of the window seat: the view there goes out over the tracks to the lake)
      if (z + 2.8 < seatSees[0] || z + 0.6 > seatSees[1]) b.at(xc, 0, z + 1.7, 0, () => trough(b, atlas, 2.2, tub, { w: 0.62, h: 0.52, cope: tub, plants: ['fleurs', 'geranium', 'fleurs', 'lavender'] }));
      if (i % 4 === 0 && hi) b.at(xc, 0, z - 1.5, 0, () => pot(b, atlas, { r: 0.3, h: 0.5, plant: 'fleurs', plantH: 0.7 }));
    }
  }
  const tz = cols[Math.round(nb * 0.62)];
  b.at(xc - 0.24, 0, tz - 1.2, 0, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.8, 0.78], { rough: 0.9 })));
  b.at(xc + 0.24, 0, tz - 1.2, Math.PI, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.8, 0.78], { rough: 0.9 })));
  casterBox(b, xc - 0.46, 0, tz - 1.6, xc + 0.46, 1.84, tz - 0.8);
  for (const f of [0.5, 0.92]) {
    const zs = cols[Math.round(nb * f)] - (f < 0.6 ? 1.4 : 1.6);
    sheetStand(b, atlas, f < 0.6 ? 'poster3' : 'poster0', f < 0.6 ? 'poster4' : 'poster2', xc, zs, steel);
    casterBox(b, xc - 0.45, 0.71, zs - 0.035, xc + 0.45, 1.99, zs + 0.035);
  }
  // open-air ends: name boards, mast lights, the smoking zone, the warning plate
  b.at(xc, 0, z1 - 2.2, 0, () => sign(b, atlas, 'nameA', 2.75, 0.516, 2.2, steel, { both: true }));
  b.at(xc, 0, z0 + 3.5, 0, () => sign(b, atlas, 'nameA', 2.75, 0.516, 2.2, steel, { both: true }));
  for (const z of [z0 + 7, z0 + 17]) b.at(xc + 0.6, 0, z, 0, () => slim(b, 5.0, () => mastLight(b, steel)));
  smokingZone(b, atlas, xc - 1.6, z0 + 10, xc + 1.4, z0 + 13.2, S(L.METAL, [0.6, 0.6, 0.58], { metal: 0.9, rough: 0.5 }));
  b.at(xc - 0.4, 0, z0 + 15.2, 0, () => benchC(b, benchWood, steel, 2.0));
  b.at(xc, YARD_Y, z1 + 7.6, 0, () => postSign(b, atlas, 'warn', 1.2, 0.43, 1.25, steel, { both: true }));

  P('yard');
  // ---- the yard on the lake side: two more tracks, buffer stops, boundary fence --------------------------
  const yard = st.yard || { x0: st.trackX - 5.92, x1: st.trackX + 18.4, z0: z0 - 60, z1: z1 + 40 };
  const yx1 = yard.x1 - st.trackX;
  bayFloor(b, xb + 0.09, yx1 - 0.1, yard.z0 + 1, yard.z1 - 1, G(L.GRAVEL, [0.62, 0.56, 0.5], { ts: 2.4 }), { y: YARD_Y + 0.03, bay: 16, cell: 3.2, vary: 0.07 });
  const extra = (st.tracks || []).slice(2).map((x) => x - st.trackX);
  extra.forEach((x, i) => {
    const mine = info.sidings && info.sidings.find((t) => Math.abs(t.x - x) < 0.2);     // laid by the track module
    const za = mine ? mine.z0 : yard.z0 + 9 + i * 9, zb = mine ? mine.z1 : yard.z1 - 10 - i * 8;
    if (!mine) plainTrack(b, x, za, zb, { rust: i ? 0.8 : 0.2 });
    bufferStop(b, x, zb - 0.4, 1); bufferStop(b, x, za + 0.4, -1);
  });
  yardFence(b, yx1 - 0.25, yard.z0 + 1, yard.z1 - 1, YARD_Y, { concrete: mul(concrete, 0.85), steel: S(L.METAL, [0.3, 0.32, 0.3], { rough: 0.9, metal: 0.4 }), h: 1.5 });

  P('p1floors');
  // ---- platform 1 on the town side (the pad edge) and the station square ---------------------------------
  const pad = st.pad, px0 = pad.x0 - st.trackX, pz0 = pad.z0 + 6, pz1 = pad.z1 - 6;
  const e1 = (st.tracks ? st.tracks[1] - st.trackX : -4.3) - EDGE;                  // platform 1 edge (-5.92)
  const s1 = e1 - 7.1;                                                               // back of the platform slab
  // viewpoints (chosen first, so that the furniture can keep out of them):
  // camera: standing at the back of platform 1 level with the nose: the whole sunlit flank in three-quarter view
  //         under the long roof, the town on the lake side behind. wide: from higher up, ahead of the train, with the
  //         garden. Both step along the platform until no catenary post stands in the way.
  const targets = [[-1.5, st.stopZ - 1], [-1.5, st.stopZ - 14], [-1.5, st.stopZ - 30]];
  const cands = [], wides = [];
  for (const dz of [2.5, 1, 4, -0.5, 5.5, 7]) cands.push({ pos: [e1 - 6.4, 1.72, st.stopZ + dz], look: [1.0, 1.3, st.stopZ - 12.5 + dz] });
  for (const dz of [23, 20, 26, 17, 29]) wides.push({ pos: [e1 - 4.5, 5.2, st.stopZ + dz], look: [1.5, 1.4, st.stopZ - 16] });
  const view = clearView(cands, info.posts, targets), wideView = clearView(wides, info.posts, targets);
  const offCam = (x, z) => Math.hypot(x - view.pos[0], z - view.pos[2]) > 3.6;
  slab(b, { ...plat, x0: s1, x1: e1, z0: pz0, z1: pz1, hi: true, ends: { lo: 'wall', hi: 'wall' }, bay: 9 });
  const B = st.building, R = { x0: B.x - st.trackX - B.w / 2, x1: B.x - st.trackX + B.w / 2, z0: B.z - B.l / 2, z1: B.z + B.l / 2 };
  bayFloor(b, R.x0 - 0.6, s1, pz0, pz1, pav, { y: -0.004, bay: 12, cell: 2.4, vary: 0.08 });
  bayFloor(b, px0 + 1, R.x0 - 0.6, pz0, pz1, G(L.SETTS, [1.1, 1.02, 0.92]), { y: -0.006, bay: 14, cell: 2.6, vary: 0.07 });   // cobbled square
  b.box(px0 + 0.82, -0.14, pz0, px0 + 1, 0.02, pz1, { ...concrete, rot: true }, 'xXY');
  b.box(px0 + 0.82, -0.14, pz0 - 0.18, s1, 0.02, pz0, concrete, 'zZY'); b.box(px0 + 0.82, -0.14, pz1, s1, 0.02, pz1 + 0.18, concrete, 'zZY');

  P('house');
  // ---- the station house -----------------------------------------------------------------------------------
  const cz = (R.z0 + R.z1) / 2, cl = 10;
  const C = { x0: R.x0 - 0.9, x1: R.x1 + 0.9, z0: cz - cl, z1: cz + cl }, eC = 11.2, sC = 0.5;
  const WS = { ...R, z1: C.z0 }, WN = { ...R, z0: C.z1 }, eW = 7.7, sW = 0.46;
  const fk = { stucco, stone, wood: joinery, shutter, atlas, plinth: 0.6 };
  const fac = hi ? facade : facadeLite, marq = hi ? marquise : marquiseLite;
  const arch = (x, kind, pic, o = {}) => ({ kind, x, w: 1.5, y0: kind === 'door' ? 0.03 : 0.9, y1: 3.45, arch: true, fan: 0.75, pic, wood: doorWood, glazed: 0.6, bars: 3, ...o });
  const win = (x, y0, y1, pic, o = {}) => ({ kind: 'win', x, w: 1.15, y0, y1, pic, shutters: hi ? (o.sh || 'open') : null, ...o });
  const pics = ['win0', 'winDark', 'win1', 'win3', 'winDark', 'win2', 'winDark', 'win0', 'win3'];
  const wing = (r, side, seed) => onSide(b, r, side, (len) => {
    const n = Math.max(2, Math.round(len / 3.6)), dx = len / n, items = [];
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * dx, p = pics[(i * 2 + seed) % pics.length], q = pics[(i * 3 + seed + 4) % pics.length];
      items.push(arch(x, (i + seed) % 3 === 1 ? 'door' : 'win', (i + seed) % 3 === 1 ? 'win2' : p, {}));
      items.push(win(x, 4.95, 6.6, q, { sh: q === 'winDark' && i % 2 ? 'closed' : 'open' }));
    }
    fac(b, len, 0, eW, items, { ...fk, band: [4.2, eW - 0.12], quoin: hi ? (r === WS ? 'right' : 'left') : null });
    if (hi || side === 'E') for (const it of items) if (it.kind === 'win' && it.y0 > 4) flowerBox(b, atlas, it.x, it.y0 - 0.08, 1.25, tub, (Math.round(it.x) + seed) % 3 ? 'fleurs' : 'geranium');
  });
  wing(WS, 'E', 0); wing(WS, 'W', 1); wing(WN, 'E', 2); wing(WN, 'W', 3);
  for (const [r, side] of [[WS, 'S'], [WN, 'N']]) onSide(b, r, side, (len) => {
    fac(b, len, 0, eW, [arch(len * 0.27, 'win', 'win1'), arch(len * 0.73, 'win', 'winDark'), win(len * 0.27, 4.95, 6.6, 'winDark'), win(len * 0.73, 4.95, 6.6, 'win0'),
    ], { ...fk, band: [4.2], quoin: hi ? 'both' : null });
    gable(b, len, eW, sW, stucco);
    b.box(len / 2 - 2.2, eW + 0.3, 0, len / 2 + 2.2, eW + 1.2, 0.04, mul(steel, 0.8), 'xXyYZ');
    b.at(len / 2, eW + 0.75, 0.046, Math.PI / 2, () => picture(b, atlas, 'nameA', 0, 0, 0, 4.26, 0.8, { rough: 0.34 }));
  });
  gableRoof(b, WS, eW, sW, { og1: 0, detail: hi, genoise: false, tint: roofTint, oe: 0.55 });
  gableRoof(b, WN, eW, sW, { og0: 0, detail: hi, genoise: false, tint: roofTint, oe: 0.55 });
  for (const z of [WS.z0 + 7, WS.z0 + 21, WN.z0 + 9, WN.z0 + 24]) b.at((R.x0 + R.x1) / 2 + 2.2, eW + 2.3, z, 0, () => { chimney(b, 1.0, 0.6, 1.9, stucco, { pots: 3 }); casterBox(b, -0.5, -1, -0.3, 0.5, 1.99, 0.3); });
  houseCaster(b, WS, eW, sW, { og1: 0, oe: 0.55 });
  houseCaster(b, WN, eW, sW, { og0: 0, oe: 0.55 });
  b.push().rotateY(Math.PI / 2);                             // the pavilion's ridge runs across (as gableRoofX)
  houseCaster(b, { x0: -C.z1, x1: -C.z0, z0: C.x0, z1: C.x1 }, eC, sC, { oe: 0.55 });
  b.pop();

  // centre pavilion: three storeys, a gable with the clock and the name towards the tracks and towards the square
  for (const side of ['E', 'W']) onSide(b, C, side, (len) => {
    const items = [];
    for (let i = 0; i < 5; i++) {
      const x = len * (0.1 + 0.2 * i);
      items.push(arch(x, i % 2 ? 'win' : 'door', 'win2', { w: 2.0, y1: 4.0, fan: 1.0 }));
      items.push(win(x, 5.3, 7.2, pics[(i * 2 + 1) % pics.length], { w: 1.25, shutters: null }));
      items.push(win(x, 8.4, 10.0, pics[(i * 3 + 2) % pics.length], { w: 1.25, shutters: null }));
    }
    fac(b, len, 0, eC, items, { ...fk, band: [4.75, 7.9, eC - 0.14], quoin: hi ? 'both' : null });
    gable(b, len, eC, sC, stucco);
    if (hi || side === 'E') for (const it of items) if (it.kind === 'win' && it.y0 > 5 && it.y0 < 6) flowerBox(b, atlas, it.x, it.y0 - 0.08, 1.35, tub, 'geranium');
    b.box(len / 2 - 3.5, eC + 0.35, 0, len / 2 + 3.5, eC + 1.75, 0.05, mul(steel, 0.8), 'xXyYZ');
    b.at(len / 2, eC + 1.05, 0.056, Math.PI / 2, () => picture(b, atlas, 'nameA', 0, 0, 0, 6.8, 1.275, { rough: 0.34 }));
    b.at(len / 2, eC + 3.25, 0.03, 0, () => clock(b, atlas, 'clockA', 0, 0, 0, 0.8, mul(steel, 0.6), { single: true, d: 0.07, emis: 0.6 }));
  });
  for (const side of ['S', 'N']) onSide(b, C, side, (len) => fac(b, len, 0, eC, [], { ...fk, plinth: 0, band: [eC - 0.14], quoin: hi ? 'both' : null }));
  gableRoofX(b, C, eC, sC, { detail: hi, genoise: false, tint: roofTint, oe: 0.55 });

  P('marquise');
  // ---- marquise over platform 1, along the house (mirrored frame: no text inside) --------------------------
  const mz0 = R.z0 + 2, mz1 = R.z1 - 2, mxo = R.x1 + 5.6;
  if (ok(mxo, mz1, 4.2)) {
    b.push().scale(-1, 1, 1);
    for (const [za, zb] of [[mz0, C.z0 - 0.4], [C.z1 + 0.4, mz1]]) marq(b, -R.x1, -mxo, za, zb, { iron: steel, zinc, boards, valance: rose, yw: 4.55, yo: 3.75, cols: hi ? 6 : 4 });
    marq(b, -C.x1, -mxo, C.z0 - 0.4, C.z1 + 0.4, { iron: steel, zinc, boards, valance: cream, yw: 4.6, yo: 3.75, cols: 4 });
    // their soffits and front boards as casters
    for (const [xw, yw, za, zb] of [[-R.x1, 4.55, mz0, C.z0 - 0.4], [-R.x1, 4.55, C.z1 + 0.4, mz1], [-C.x1, 4.6, C.z0 - 0.4, C.z1 + 0.4]]) {
      casterQuad(b, [-mxo, 3.68, za], [xw, yw - 0.07, za], [xw, yw - 0.07, zb], [-mxo, 3.68, zb]);
      casterBox(b, -mxo - 0.02, 3.45, za, -mxo, 3.77, zb, 'xX');
    }
    b.pop();
    for (const z of [mz0 + 9, cz, mz1 - 9]) hangingSign(b, atlas, 'nameA', mxo - 0.25, 3.5, z, 2.7, 0.506, 0.14, dark);
    crossPanel(b, atlas, 'ledA', mxo - 2.4, 3.95, cz + 13, 1.5, 0.52, 0.3, dark, 2.6);
    crossPanel(b, atlas, 'voie1', mxo - 0.9, 3.7, cz - 13, 0.4, 0.4, 0.3, dark, 0);
  }
  P('houseFurniture');
  // against the house, under the marquise: benches, ticket machine, signs, posters, planters
  onSide(b, WS, 'E', (len) => {
    b.at(len * 0.5, 3.85, 0.04, Math.PI / 2, () => picture(b, atlas, 'buffet', 0, 0, 0, 3.0, 0.646, { rough: 0.4 }));
    b.at(len - 2.0, 0, 0, Math.PI / 2, () => posterCase(b, atlas, 'poster0', 1.75, 0.8, 1.14, mul(steel, 0.9)));
  });
  onSide(b, WN, 'E', (len) => {
    b.at(len * 0.5, 3.85, 0.04, Math.PI / 2, () => picture(b, atlas, 'attente', 0, 0, 0, 2.4, 0.517, { rough: 0.34 }));
    b.at(2.0, 0, 0, Math.PI / 2, () => posterCase(b, atlas, 'poster1', 1.75, 0.8, 1.14, mul(steel, 0.9)));
    b.at(5.5, 0, 0, Math.PI / 2, () => posterCase(b, atlas, 'poster3', 1.75, 0.8, 1.14, mul(steel, 0.9)));
  });
  onSide(b, C, 'E', (len) => {
    b.at(len * 0.2, 4.35, 0.04, Math.PI / 2, () => picture(b, atlas, 'billets', 0, 0, 0, 1.5, 0.42, { rough: 0.34 }));
    b.at(len * 0.8, 4.35, 0.04, Math.PI / 2, () => picture(b, atlas, 'sortieL', 0, 0, 0, 1.5, 0.42, { rough: 0.34 }));
  });
  const wallX = R.x1 + 0.55;
  for (const z of hi ? [WS.z0 + 5, WS.z0 + 16, WS.z0 + 26, WN.z0 + 6, WN.z0 + 17, WN.z0 + 27] : [WS.z0 + 16, WN.z0 + 6, WN.z0 + 27]) b.at(wallX, 0, z, Math.PI, () => benchC(b, benchWood, steel, 2.0));
  b.at(C.x1 + 0.3, 0, cz + 4, Math.PI, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.8, 0.78], { rough: 0.9 })));
  b.at(C.x1 + 0.3, 0, cz - 4, Math.PI, () => letterBox(b));
  for (const z of [WS.z0 + 10.5, WS.z0 + 21, WN.z0 + 11.5, WN.z0 + 22]) b.at(wallX - 0.1, 0, z, 0, () => pot(b, atlas, { r: 0.34, h: 0.55, plant: 'fleurs', plantH: 0.8, tint: [0.9, 0.62, 0.56] }));

  P('p1Furniture');
  // ---- platform 1: what stands near the edge is kept under the sun-path limit ------------------------------
  const p1x = e1 - 2.3;
  for (let z = pz0 + 8; z < pz1 - 4; z += 13) {
    const inHouse = z > R.z0 - 3 && z < R.z1 + 3;
    if (!free(p1x - 0.6, z, 1.5)) continue;
    if (!inHouse && ok(p1x, z, 3.9)) b.at(p1x - 0.6, 0, z, Math.PI, () => slim(b, 3.2, () => lanternPost(b, steel, { seg: hi ? 8 : 6 })));
    else if (!inHouse && ok(p1x - 1.2, z + 4, 1.0) && offCam(p1x - 1.2, z + 4)) b.at(p1x - 1.2, 0, z + 4, Math.PI, () => benchC(b, benchWood, steel, 2.0));
    if (!inHouse && ok(p1x - 2.4, z - 3, 1.15) && offCam(p1x - 2.4, z - 3)) b.at(p1x - 2.4, 0, z - 3, 0, () => trough(b, atlas, 2.6, tub, { w: 0.62, h: 0.5, cope: tub, plants: ['fleurs', 'lavender', 'geranium'] }));
  }
  for (const z of [R.z1 + 8, pz1 - 5, R.z0 - 8]) if (ok(p1x - 0.5, z, 2.6) && free(p1x - 0.5, z, 1.9)) b.at(p1x - 0.5, 0, z, Math.PI, () => sign(b, atlas, 'nameA', 2.75, 0.516, 2.2, steel, { both: true }));

  P('square');
  // ---- the square (Place de la Gare) --------------------------------------------------------------------------
  const sqx = (px0 + 1 + R.x0) / 2;
  for (let z = pz0 + 10; z < pz1 - 6; z += 18) {
    for (const x of [px0 + 3.2, R.x0 - 2.6]) if (ok(x, z, 4.0) && (!b.low || Math.round((z - pz0) / 18) % 2 === 0)) b.at(x, 0, z, x < sqx ? Math.PI : 0, () => slim(b, 3.2, () => lanternPost(b, steel, { seg: hi ? 8 : 6 })));
    if (z < R.z1 + 2) {                                    // the forecourt on the town side of the house
      if (ok(sqx, z + 9, 1.2)) b.at(sqx, 0, z + 9, 0, () => trough(b, atlas, 3.4, stone, { w: 0.9, h: 0.55, cope: concrete, plants: ['fleurs', 'geranium', 'lavender', 'fleurs'] }));
      if (ok(sqx + 1.4, z + 9, 1.0) && (hi || z < R.z0)) b.at(sqx + 1.4, 0, z + 9, Math.PI, () => benchC(b, benchWood, steel, 2.0));
    }
  }
  P('garden');
  // the station garden between the house and the end of the square, beside platform 1: two rows of lawn beds with
  // flower borders (everything here lies in the sun's path to the train: nothing higher than a hedge)
  {
    const gz0 = R.z1 + 7, gz1 = pz1 - 3, lawn = G(L.ASPHALT, [0.8, 1.3, 0.42], { ts: 0.8, rough: 1.3 });
    const kerb = G(L.STONE, [1.1, 1.04, 0.94]);
    const xs = [[px0 + 5.2, R.x0 - 4.6], [R.x0 - 0.6, s1 - 3.4]];              // two rows, the lamp-lined walk between them
    const n = Math.max(1, Math.round((gz1 - gz0) / 21)), dz = (gz1 - gz0) / n, gap = 2.1;
    for (let i = 0; i < n; i++) {
      const za = gz0 + i * dz + gap, zb = gz0 + (i + 1) * dz - gap;
      xs.forEach(([xa, xc2], j) => parterre(b, atlas, xa, xc2, za, zb, { kerb, lawn, plants: (i + j) % 2 ? ['fleurs', 'geranium', 'fleurs', 'lavender'] : ['geranium', 'fleurs', 'lavender', 'fleurs'] }));
      // benches on the cross walks, facing the beds
      const zc = gz0 + i * dz;
      if (i > 0 && ok(xs[1][0] + 4, zc, 1.0)) b.at(xs[1][0] + 4, 0, zc - 0.5, Math.PI / 2, () => benchC(b, benchWood, steel, 2.0));
      if (i > 0 && hi && ok(xs[0][1] - 4, zc, 1.0)) b.at(xs[0][1] - 4, 0, zc + 0.5, -Math.PI / 2, () => benchC(b, benchWood, steel, 2.0));
    }
    // low wall and hedge between platform 1 and the garden, with gaps at the cross walks
    const hx = s1 - 0.5, wallSt = S(L.STONE, [1.08, 1.02, 0.92]);
    for (let i = 0; i < n; i++) {
      const za = gz0 + i * dz + 1.6, zb = gz0 + (i + 1) * dz - 1.6;
      const hh = Math.min(1.05, lim(hx, (za + zb) / 2) - 0.1);
      if (hh < 0.5) continue;
      b.box(hx + 0.32, 0, za, hx + 0.6, 0.42, zb, { ...wallSt, bot: 0.7 }, 'xXzZ');
      b.box(hx + 0.29, 0.42, za - 0.03, hx + 0.63, 0.5, zb + 0.03, concrete, 'xXyYzZ');
      hedge(b, atlas, hx, za, zb, hh, 0.62);
      casterBox(b, hx - 0.31, 0, za, hx + 0.6, hh, zb);
    }
  }
  P('squareMisc');
  onSide(b, C, 'W', (len) => {
    b.at(len * 0.2, 4.35, 0.04, Math.PI / 2, () => picture(b, atlas, 'billets', 0, 0, 0, 1.5, 0.42, { rough: 0.34 }));
    b.at(-1.2, 0, 0, Math.PI / 2, () => posterCase(b, atlas, 'poster2', 1.75, 0.8, 1.14, mul(steel, 0.9)));
  });
  const fx = C.x0 - 6.5;
  if (ok(fx, cz - 7, 9)) { flagPole(b, atlas, fx, cz - 7, 8.0, S(L.METAL, [0.82, 0.8, 0.74], { rough: 0.8 }), wind, { name: 'flag', w: 1.3, h: 1.3 }); casterBox(b, fx - 0.05, 0, cz - 7.05, fx + 0.05, 8, cz - 6.95, 'xXzZ'); }
  if (ok(fx, cz + 7, 9)) { flagPole(b, atlas, fx, cz + 7, 8.0, S(L.METAL, [0.82, 0.8, 0.74], { rough: 0.8 }), wind, { name: 'flagVD', w: 1.7, h: 1.13 }); casterBox(b, fx - 0.05, 0, cz + 6.95, fx + 0.05, 8, cz + 7.05, 'xXzZ'); }
  b.at(fx - 3, 0, cz, 0, () => fountain(b, steel));
  b.at(R.x0 - 1.4, 0, R.z1 - 6, Math.PI / 2, () => {
    bikeRack(b, S(L.METAL, [0.6, 0.6, 0.6], { metal: 1, rough: 0.6 }), hi ? 6 : 4);
    b.at(0.02, 0, -1.03, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.1, 0.25, 0.5], { metal: 0.2, rough: 0.7 }), { lean: 0.1 }));
    b.at(-0.04, 0, 0.47, -Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.62, 0.12, 0.1], { metal: 0.2, rough: 0.7 }), { lean: 0.12, basket: true }));
    if (hi) b.at(0.0, 0, 1.22, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.62, 0.6, 0.52], { metal: 0.2, rough: 0.7 }), { lean: -0.08 }));
  });
  b.at(R.x0 - 1.0, 0, R.z1 - 11, Math.PI, () => postSign(b, atlas, 'pVelo', 0.4, 0.4, 2.1, steel));
  b.at(C.x0 - 9, 0, cz - 12, Math.PI, () => { b.cyl(0, 0, 2.3, 0, 0.03, 0.03, 6, steel); picture(b, atlas, 'taxi', -0.035, 2.5, 0, 0.9, 0.34, { rough: 0.25, back: 0.07 }); });

  b.fine = 0;
  P('end');
  return { camera: cam(st, view.pos, view.look, 54), wide: cam(st, wideView.pos, wideView.look, 50) };
}

// =================================================================================================
// Genève
// =================================================================================================
/** Stone front with tall round-arched glazed bays (facade frame). Returns the openings. */
function glassFront(b, len, y1, nb, k, o = {}) {
  const bay = len / nb, w = o.w ?? 5.4, spring = o.spring ?? 4.3, r = w / 2, crown = spring + r, d = 0.36;
  const ops = [];
  for (let i = 0; i < nb; i++) { const x = (i + 0.5) * bay; ops.push({ x, x0: x - r, x1: x + r, y0: o.doors && o.doors.includes(i) ? 0.03 : 0.7, y1: crown, arch: true, depth: d, door: o.doors && o.doors.includes(i) }); }
  const shade = (x, y) => (0.8 + 0.2 * Math.min(1, (y1 - y) / 1.0)) * (0.86 + 0.14 * Math.min(1, y / 0.7));
  wall(b, 0, len, 0, y1, k.stone, ops, { shade, cell: 1.8, archSeg: b.low ? 8 : 14 });
  const dark = mul(k.stone, 0.78), fr = k.steel;
  const hallR = k.atlas.r('hall'), du = hallR[2] - hallR[0];
  ops.forEach((p, i) => {
    reveal(b, p, d, dark, { sillSt: k.trim });
    const yArc = (x) => spring + Math.sqrt(Math.max(0, r * r - (x - p.x) * (x - p.x)));
    // the lit hall behind the glass
    const pane = S(L.ATLAS, [1, 1, 1], { rough: 0.1, emis: o.lit ?? 1.7, uv0: [0, 0] });
    const off = ((i * 37) % 10) / 10 * 0.3;
    b.quad([p.x0, p.y0, -d + 0.02], [p.x1, p.y0, -d + 0.02], [p.x1, crown, -d + 0.02], [p.x0, crown, -d + 0.02], pane, [hallR[0] + du * off, hallR[1], hallR[0] + du * (off + 0.7), hallR[3]]);
    // steel glazing frame: mullions up to the arch, two transoms, arch bar; doors get heavier frames
    const nm = b.low ? 4 : 6;
    for (let m = 0; m <= nm; m++) {
      const x = p.x0 + 0.04 + (w - 0.08) * m / nm, top = m === 0 || m === nm ? spring : yArc(x) - 0.02;
      b.box(x - 0.035, p.y0, -d + 0.03, x + 0.035, top, -d + 0.12, fr, 'xXZ');
    }
    for (const y of [2.6, spring]) b.box(p.x0, y - 0.05, -d + 0.03, p.x1, y + 0.05, -d + 0.13, fr, 'yYZ');
    const pts = [];
    const na = b.low ? 8 : 14;
    for (let q = 0; q <= na; q++) { const a = Math.PI * q / na; pts.push([p.x - Math.cos(a) * (r - 0.05), spring + Math.sin(a) * (r - 0.05), -d + 0.08]); }
    b.tube(pts, 0.05, 4, fr);
    if (p.door) {
      b.box(p.x - 1.9, 0.03, -d + 0.03, p.x + 1.9, 2.55, -d + 0.1, mul(fr, 0.8), 'xXYZ');
      for (const dx of [-1.4, -0.47, 0.47, 1.4]) {
        b.quad([p.x + dx - 0.4, 0.2, -d + 0.105], [p.x + dx + 0.4, 0.2, -d + 0.105], [p.x + dx + 0.4, 2.4, -d + 0.105], [p.x + dx - 0.4, 2.4, -d + 0.105], pane, [hallR[0] + du * 0.3, hallR[1], hallR[0] + du * 0.5, hallR[3] - (hallR[3] - hallR[1]) * 0.4]);
        b.box(p.x + dx + (dx < 0 ? 0.3 : -0.34), 1.0, -d + 0.105, p.x + dx + (dx < 0 ? 0.34 : -0.3), 1.5, -d + 0.15, S(L.METAL, [0.75, 0.75, 0.72], { metal: 1, rough: 0.35 }), 'xXyYZ');
      }
      b.box(p.x0 - 0.1, -0.02, -d, p.x1 + 0.1, 0.035, 0.14, k.trim, 'xXYZ');
    } else b.box(p.x0 - 0.12, p.y0 - 0.1, 0, p.x1 + 0.12, p.y0, 0.1, k.trim, 'xXyYZ');
    // archivolt and keystone, standing proud of the wall
    for (let q = 0; q < na; q++) {
      const a0 = Math.PI * q / na, a1 = Math.PI * (q + 1) / na;
      const P = (a, rr, z) => [p.x - Math.cos(a) * rr, spring + Math.sin(a) * rr, z];
      const t = mul(k.trim, 0.94 + 0.1 * ((q * 7) % 5) / 5);
      b.quad(P(a0, r, 0.05), P(a1, r, 0.05), P(a1, r + 0.34, 0.05), P(a0, r + 0.34, 0.05), t);
      b.quad(P(a0, r + 0.34, 0), P(a0, r + 0.34, 0.05), P(a1, r + 0.34, 0.05), P(a1, r + 0.34, 0), t);
    }
    b.box(p.x - 0.2, crown - 0.02, 0, p.x + 0.2, crown + 0.5, 0.09, k.trim, 'xXyYZ');
  });
  // piers (pilasters with a capital), plinth, cornice
  for (let i = 0; i <= nb; i++) {
    const x = Math.min(len - 0.55, Math.max(0.55, i * bay)), pw = i === 0 || i === nb ? 0.55 : 0.6;
    b.box(x - pw, 0, 0, x + pw, y1 - 0.75, 0.13, { ...k.trim, bot: 0.75 }, 'xXZ');
    b.box(x - pw - 0.08, y1 - 0.95, 0, x + pw + 0.08, y1 - 0.75, 0.19, k.trim, 'xXyYZ');
    b.box(x - pw - 0.06, 0, 0, x + pw + 0.06, 0.7, 0.18, { ...k.trim, bot: 0.7 }, 'xXYZ');
    if (o.lamps && i > 0 && i < nb && i % 2 === 0) {
      b.tube([[x, 3.3, 0.13], [x, 3.42, 0.5], [x, 3.25, 0.55]], 0.018, 4, fr);
      lantern(b, x, 3.25, 0.55, fr, { size: 1.0, power: 2.6, range: 8 });
    }
  }
  mould(b, 0, len, [[0, y1 + 0.02], [0.3, y1], [0.3, y1 - 0.12], [0.2, y1 - 0.2], [0.2, y1 - 0.42], [0.13, y1 - 0.5], [0.13, y1 - 0.72], [0, y1 - 0.75]], k.trim);
  return ops;
}

export function buildGeneve(b, k) {
  const { st, atlas, hi, wind, world } = k;
  const { z0, z1 } = st.platform;
  const xb = st.platform.x1 - st.trackX;
  const pal = (k.theme && k.theme.palette) || {};
  const lim = (x, z) => world.sunLimit(st.trackX + x, z) - st.platformTopY;
  const ok = (x, z, h) => lim(x, z) >= h + 0.05;
  const info = trackInfo(k);
  const free = (x, z, r = 1.1) => !info.posts.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  const P = profiler(b);
  if (b.low) b.floorScale = 1.7;                          // phones: coarser floor grids (the baked lamp pools get softer)

  // ---- materials (hues from train-study's "verrière" palette) -------------------------------------------
  const stone = S(L.STONE, [0.98, 1.06, 1.02]);                                    // pale grey-green stone
  const trim = S(L.CONCRETE, [1.12, 1.14, 1.08]);
  const steel = S(L.METAL, [0.14, 0.2, 0.3], { metal: 0.35, rough: 1.0 });          // blue-grey painted steel
  const light = S(L.METAL, [0.36, 0.48, 0.54], { metal: 0.35, rough: 0.9 });
  const patina = S(L.ZINC, [0.5, 0.84, 0.8], { metal: 0.25, rough: 1.2 });          // verdigris roof
  const concrete = S(L.CONCRETE, [1.05, 1.04, 1.0]);
  const benchWood = S(L.WOOD, [0.5, 0.36, 0.26], { ts: 0.9 });
  const dark = S(L.METAL, [0.07, 0.07, 0.08], { rough: 0.9 });
  const chrome = S(L.METAL, [0.62, 0.62, 0.6], { metal: 0.9, rough: 0.45 });
  const tub = S(L.CONCRETE, [0.74, 0.86, 0.84]);

  const slabA = G(L.CONCRETE, [1.22, 1.24, 1.14], { ts: 2.6 }), slabB = G(L.STONE, [0.7, 0.78, 0.76], { ts: 3.1 });
  const plaza = G(L.PAVERS, [1.16, 1.14, 1.04], { rot: true });
  const plat = {
    surface: slabA, margin: G(L.CONCRETE, [1.1, 1.1, 1.04]),
    coping: G(L.CONCRETE, [1.12, 1.1, 1.05]),
    tactile: G(L.TACTILE, [1.05, 1.04, 1.0]),
    line: G(L.STUCCO, [0.95, 0.72, 0.3], { ts: 1.2 }),
    face: G(L.CONCRETE, [0.82, 0.8, 0.76]),
    railing: chrome,
  };
  const cell = 0.685;

  P('slab');
  // ---- our platform (quai 1) and the concourse in front of the hall -------------------------------------
  slab(b, { ...plat, x0: EDGE, x1: xb, z0, z1, lo: true, checker: { a: slabA, b: slabB, cell }, ends: { lo: { rampX: 4.6 }, hi: { rampX: 4.6 } } });
  const B = st.building, R = { x0: B.x - st.trackX - B.w / 2, x1: B.x - st.trackX + B.w / 2, z0: B.z - B.l / 2, z1: B.z + B.l / 2 };
  const pad = st.pad, px1 = pad.x1 - st.trackX - 1, pz0 = pad.z0 + 3, pz1 = pad.z1 - 3;
  checkerFloor(b, xb, R.x0, z0, z1, slabA, slabB, cell);
  bayFloor(b, xb, R.x0, pz0, z0, plaza, { y: -0.004, bay: 9, cell: 1.4 }); bayFloor(b, xb, R.x0, z1, pz1, plaza, { y: -0.004, bay: 9, cell: 1.4 });
  bayFloor(b, R.x0, px1, pz0, pz1, plaza, { y: -0.004, bay: 12, cell: 2.4, vary: 0.07 });
  b.box(px1, -0.14, pz0, px1 + 0.18, 0.02, pz1, { ...concrete, rot: true }, 'xXY');
  b.box(xb, -0.14, pz0 - 0.18, px1 + 0.18, 0.02, pz0, concrete, 'zZY'); b.box(xb, -0.14, pz1, px1 + 0.18, 0.02, pz1 + 0.18, concrete, 'zZY');

  P('building');
  // ---- the hall building ---------------------------------------------------------------------------------
  const eave = 8.4, nbay = Math.max(3, Math.round((R.z1 - R.z0) / 8.2));
  const fk = { stone, trim, steel, atlas };
  const mid = (nbay - 1) / 2;
  onSide(b, R, 'W', (len) => {
    glassFront(b, len, eave, nbay, fk, { doors: [1, mid, nbay - 2].map(Math.round), lit: 1.7 });
  });
  onSide(b, R, 'E', (len) => {
    glassFront(b, len, eave, nbay, fk, { doors: [mid - 1, mid, mid + 1].map(Math.round), lit: 1.5, lamps: true });
    b.box(len / 2 - 3.6, eave + 0.25, 0, len / 2 + 3.6, eave + 1.7, 0.06, mul(steel, 0.8), 'xXyYZ');
  });
  for (const side of ['S', 'N']) onSide(b, R, side, (len) => {
    glassFront(b, len, eave, 1, fk, { w: 6.4, spring: 3.6, doors: [0], lit: 1.5 });
    b.tri([0, eave, 0], [len, eave, 0], [len / 2, eave + len / 2 * 0.34, 0], { ...stone, uv0: [0.3, 0.6] }, null, [0.85, 0.85, 0.75]);
  });
  // verdigris roof: two slopes with standing seams, ridge roll, attic with the clock and the name over the middle bay
  const oe = 0.5, xm = (R.x0 + R.x1) / 2, half = (R.x1 - R.x0) / 2, yR = eave + half * 0.34, yE = eave - oe * 0.34 + 0.06;
  for (let z = R.z0 - 0.35; z < R.z1 + 0.34; z += 6.2) {
    const zb = Math.min(R.z1 + 0.35, z + 6.2), pt = { ...patina, rot: true };
    b.quad([R.x0 - oe, yE, zb], [xm, yR + 0.06, zb], [xm, yR + 0.06, z], [R.x0 - oe, yE, z], pt);
    b.quad([xm, yR + 0.06, zb], [R.x1 + oe, yE, zb], [R.x1 + oe, yE, z], [xm, yR + 0.06, z], pt);
  }
  b.tube([[xm, yR + 0.1, R.z0 - 0.4], [xm, yR + 0.1, R.z1 + 0.4]], 0.1, 6, patina, true);
  if (hi) for (let z = R.z0; z <= R.z1 + 0.01; z += 1.85) for (const s of [-1, 1]) {
    b.tube([[xm + s * 0.1, yR + 0.1, z], [xm + s * (half + oe), yE + 0.035, z]], 0.028, 3, mul(patina, 0.9));
  }
  for (const s of [-1, 1]) b.box(xm + s * (half + oe) - 0.09, yE - 0.14, R.z0 - 0.4, xm + s * (half + oe) + 0.09, yE + 0.02, R.z1 + 0.4, mul(patina, 0.8), 'xXyYzZ');
  const cz = (R.z0 + R.z1) / 2;
  const A = { x0: R.x0 - 0.25, x1: R.x1 + 0.25, z0: cz - 4.6, z1: cz + 4.6 }, eA = eave + 3.2;
  for (const side of ['W', 'E']) onSide(b, A, side, (len) => {
    wall(b, 0, len, eave, eA, stone, [], { cell: 1.6, shade: (x, y) => 0.82 + 0.18 * Math.min(1, (eA - y) / 0.9) });
    mould(b, 0, len, [[0, eA + 0.02], [0.24, eA], [0.24, eA - 0.1], [0.12, eA - 0.2], [0, eA - 0.24]], trim);
    b.tri([0, eA, 0], [len, eA, 0], [len / 2, eA + len / 2 * 0.36, 0], { ...stone, uv0: [0.1, 0.2] }, null, [0.85, 0.85, 0.78]);
    mould(b, 0, len, [[0, eave + 0.2], [0.1, eave + 0.18], [0.1, eave + 0.04], [0, eave]], trim);
    b.box(len / 2 - 3.5, eave + 0.36, 0, len / 2 + 3.5, eave + 1.76, 0.05, mul(steel, 0.8), 'xXyYZ');
    b.at(len / 2, eave + 1.06, 0.056, Math.PI / 2, () => picture(b, atlas, 'nameB', 0, 0, 0, 6.8, 1.275, { rough: 0.34 }));
    b.at(len / 2, eA + 0.42, 0.03, 0, () => clock(b, atlas, 'clockB', 0, 0, 0, 0.78, mul(steel, 0.6), { single: true, d: 0.07, emis: 0.6 }));
  });
  for (const side of ['S', 'N']) onSide(b, A, side, (len) => wall(b, 0, len, eave, eA, stone, [], { cell: 2.2 }));
  {                                               // attic roof, ridge across the building
    const hz = (A.z1 - A.z0) / 2, yr = eA + hz * 0.36, pt = { ...patina };
    b.quad([A.x0 - 0.3, eA - 0.05, A.z0 - 0.3], [A.x0 - 0.3, yr + 0.05, cz], [A.x1 + 0.3, yr + 0.05, cz], [A.x1 + 0.3, eA - 0.05, A.z0 - 0.3], pt);
    b.quad([A.x0 - 0.3, yr + 0.05, cz], [A.x0 - 0.3, eA - 0.05, A.z1 + 0.3], [A.x1 + 0.3, eA - 0.05, A.z1 + 0.3], [A.x1 + 0.3, yr + 0.05, cz], pt);
    b.tube([[A.x0 - 0.35, yr + 0.08, cz], [A.x1 + 0.35, yr + 0.08, cz]], 0.09, 6, patina, true);
  }

  P('glassHall');
  // ---- the glazed platform hall -----------------------------------------------------------------------------
  const ha = z0 + 5, hb = z1 - 4;
  const xa = EDGE + 1.33, xw = R.x0 - 0.22, ys = 4.75;
  // frames every 5.9 m, phased so that the window seat looks out between two columns when the train has stopped
  // (the seat camera shows the column line from 26 degrees behind to 65 degrees ahead: 5.35 m of it)
  const frames = columnsClearOfSeat(st, xa, ha, hb, 5.9, -26.2, 65.3);
  const hall = glassHall(b, { xa, xb: xw, ys, rise: 1.95, frames, steel, light, glassTint: [0.55, 0.86, 0.82], wallFrom: R.z0, wallTo: R.z1 });
  const under = (x) => hall.y(x);
  P('underHall');
  const nf = frames.length - 1;
  const clockF = [Math.round(nf * 0.8), Math.round(nf * 0.3)], ledF = [Math.round(nf * 0.66), Math.round(nf * 0.16)];
  let sector = 0;
  for (let i = 0; i < nf; i++) {
    const z = frames[i], zm = (frames[i] + frames[i + 1]) / 2;
    if (i % 2 === 0) twinGlobes(b, xa + 0.02, 3.6, z, steel);
    if (i % 2 === 1 && !(z > R.z0 && z < R.z1)) twinGlobes(b, xw - 0.02, 3.6, z, steel);
    const xs = xa + 2.3, top = under(xs) + 0.2, drop = (x, y) => under(x) + 0.2 - y;      // rods from the glazing bars
    if (clockF.includes(i)) {
      b.cyl(xs, 3.72, top, zm, 0.016, 0.016, 5, steel);
      clock(b, atlas, 'clockB', xs, 3.3, zm, 0.4, dark, { emis: 0.7 });
    } else if (ledF.includes(i)) crossPanel(b, atlas, 'ledB', xs, top, zm, 1.5, 0.52, drop(xs, 3.75), dark, 2.6);
    else if (i % 4 === 0) hangingSign(b, atlas, 'nameB', xs, top, zm, 2.7, 0.506, drop(xs, 3.72), dark);
    if (i % 4 === 2 && sector < 4) {
      const s = 'ABCD'[3 - sector]; sector++;
      crossPanel(b, atlas, 'voie1', xa + 0.75, under(xa + 0.75) + 0.2, zm + 1.5, 0.4, 0.4, drop(xa + 0.75, 3.75), dark, 0);
      crossPanel(b, atlas, 'sec' + s, xa + 1.21, under(xa + 1.21) + 0.2, zm + 1.5, 0.4, 0.4, drop(xa + 1.21, 3.75), dark, 0);
    }
  }
  P('platFurniture');
  // furniture: planters and benches on the column line, benches and machines against the hall
  // (the flower troughs stand well back from the platform edge, and the bay the window seat looks into at the stop
  // is left clear: from the seat one sees the floor and the hall, not the back of a bench)
  const heroZ = seatZ(st) + 1.7;
  for (let i = 1; i < nf; i++) {
    const z = frames[i];
    if (heroZ > z && heroZ < frames[i + 1]) continue;
    if (i % 2 === 1) b.at(xa + 1.6, 0, z + 2.9, 0, () => trough(b, atlas, 2.4, tub, { w: 0.62, h: 0.52, cope: trim, plants: ['fleurs', 'lavender', 'fleurs', 'geranium'] }));
    else { b.at(xa + 0.5, 0, z + 2.9, Math.PI, () => benchC(b, benchWood, chrome, 2.0)); if (i % 4 === 0) b.at(xa + 0.1, 0, z + 1.2, 0, () => bin(b, chrome)); }
  }
  onSide(b, R, 'W', (len) => {
    const bay = len / nbay;
    for (let i = 1; i < nbay; i++) {
      const x = i * bay;
      b.at(x, 0, 0.14, Math.PI / 2, () => posterCase(b, atlas, ['poster1', 'poster3', 'poster2', 'poster4', 'poster0'][i % 5], 1.8, 0.8, 1.14, mul(steel, 0.9)));
      if (i % 3 === 1) b.at(x, 3.3, 0.15, Math.PI / 2, () => picture(b, atlas, i % 2 ? 'sortieR' : 'billets', 0, 0, 0, 1.1, 0.31, { rough: 0.34 }));
    }
    for (const i of [0, nbay - 1]) b.at((i + 0.5) * bay, 0, 0.75, Math.PI / 2, () => benchC(b, benchWood, chrome, 2.0));
  });
  const doorZ = (i) => R.z0 + (i + 0.5) * (R.z1 - R.z0) / nbay;
  b.at(R.x0 - 0.42, 0, doorZ(2) - 0.3, 0, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.8, 0.78], { rough: 0.9 })));
  b.at(R.x0 - 0.42, 0, doorZ(2) + 0.6, 0, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.8, 0.78], { rough: 0.9 })));
  sheetStand(b, atlas, 'poster3', 'poster4', xa + 2.6, doorZ(nbay - 3), chrome);
  // open-air ends of the platform
  b.at(xb - 0.5, 0, z0 + 2.2, 0, () => postSign(b, atlas, 'nameB', 2.75, 0.516, 2.2, steel, { both: true }));
  b.at(xb - 0.5, 0, z1 - 1.8, 0, () => postSign(b, atlas, 'nameB', 2.75, 0.516, 2.2, steel, { both: true }));
  smokingZone(b, atlas, xb - 2.9, z0 + 0.6, xb - 0.3, z0 + 3.6, chrome);
  b.at(4.76, 0, z1 + 1.6, 0, () => picture(b, atlas, 'warn', -0.02, 0.62, 0, 1.2, 0.43, { rough: 0.3, back: 0.02 }));

  P('plaza');
  // ---- plaza towards the lake -------------------------------------------------------------------------------
  const hx = world.poi && world.poi.horloge ? world.poi.horloge.x - st.trackX : 36, hz = world.poi && world.poi.horloge ? world.poi.horloge.z : z0 + 6;
  const clear = (x, z, r = 8.5) => Math.hypot(x - hx, z - hz) > r;
  const gx = R.x1 + 5.2, gx2 = px1 - 2.4;
  for (let z = pz0 + 5; z < pz1 - 2; z += 14) {
    for (const x of [gx, gx2]) if (clear(x, z) && (hi || (x === gx) === (Math.round((z - pz0) / 14) % 2 === 0))) b.at(x, 0, z, 0, () => globePost(b, steel, { gseg: hi ? 10 : 8, rings: hi ? 6 : 4 }));
    const zp = z + 7;
    if (zp < pz1 - 3 && clear(gx2, zp)) b.at(gx2 - 0.2, 0, zp, 0, () => planterBox(b, atlas, 3.6, tub, { w: 0.9, h: 0.55, cope: trim, plants: ['fleurs', 'geranium', 'fleurs', 'lavender'] }));
    if (zp < pz1 - 3 && clear(gx2 - 1.5, zp) && (hi || Math.round((z - pz0) / 14) % 2 === 0)) b.at(gx2 - 1.5, 0, zp, 0, () => benchC(b, benchWood, chrome, 2.0));
  }
  const fz = cz, fxp = R.x1 + 9.5;
  flagPole(b, atlas, fxp, fz - 6, 8.5, S(L.METAL, [0.82, 0.8, 0.74], { rough: 0.8 }), wind, { name: 'flag', w: 1.35, h: 1.35 });
  flagPole(b, atlas, fxp, fz + 6, 8.5, S(L.METAL, [0.82, 0.8, 0.74], { rough: 0.8 }), wind, { name: 'flagGE', w: 1.75, h: 1.17 });
  for (const z of [doorZ(Math.round(mid - 1)) - 4.1, doorZ(Math.round(mid + 1)) + 4.1]) b.at(R.x1 + 1.0, 0, z, 0, () => pot(b, atlas, { r: 0.46, h: 0.66, plant: 'fleurs', plantH: 1.0, cards: 3, tint: [0.7, 0.8, 0.78] }));
  b.at(R.x1 + 0.4, 0, doorZ(1), Math.PI, () => letterBox(b));
  b.at(R.x1 + 0.6, 0, doorZ(nbay - 2), Math.PI, () => benchC(b, benchWood, chrome, 2.0));
  b.at(R.x1 + 3.2, 0, R.z1 + 6, 0, () => {
    bikeRack(b, chrome, hi ? 6 : 4);
    b.at(0.02, 0, -1.03, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.1, 0.4, 0.42], { metal: 0.2, rough: 0.7 }), { lean: 0.1, basket: true }));
    b.at(0.0, 0, 0.47, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.7, 0.45, 0.08], { metal: 0.2, rough: 0.7 }), { lean: -0.1 }));
  });
  b.at(R.x1 + 2.2, 0, R.z1 + 9.2, Math.PI, () => postSign(b, atlas, 'pVelo', 0.4, 0.4, 2.1, steel));
  b.at(gx + 0.6, 0, fz + 12, Math.PI, () => { b.cyl(0, 0, 2.3, 0, 0.03, 0.03, 6, steel); picture(b, atlas, 'taxi', -0.035, 2.5, 0, 0.9, 0.34, { rough: 0.25, back: 0.07 }); });
  b.at(gx + 0.6, 0, fz - 13, Math.PI, () => { b.cyl(0, 0, 2.3, 0, 0.03, 0.03, 6, steel); picture(b, atlas, 'lac', -0.035, 2.52, 0, 1.3, 0.364, { rough: 0.3, back: 0.07 }); });
  if (clear(gx + 6, R.z0 - 12, 10)) b.at(gx + 6, 0, R.z0 - 12, 0, () => fountain(b, steel));

  P('yard');
  // ---- the other tracks on the town side: island platform 2 / 3, yard, fence --------------------------------
  const yard = st.yard || { x0: st.trackX - 22, x1: st.trackX + 3.4, z0: z0 - 36, z1: z1 + 52 };
  const yx0 = yard.x0 - st.trackX;
  const t1 = st.tracks ? st.tracks[1] - st.trackX : -4.3;
  const extra = (st.tracks || []).slice(2).map((x) => x - st.trackX).sort((a, c) => c - a);    // nearest first
  // ---- viewpoints: from the island platform across the tracks (sunlit flank, the glazed hall behind it), and a
  // higher one from beyond the end of that platform
  const targets = [[-1.5, st.stopZ - 1], [-1.5, st.stopZ - 14], [-1.5, st.stopZ - 30]];
  const cx0 = extra.length >= 2 ? (extra[0] + extra[1]) / 2 + 1.2 : t1 - 4;
  const cands = [], wides = [];
  for (const dz of [3, 1.5, 4.5, 0, 6, -1.5]) cands.push({ pos: [cx0, 1.72, st.stopZ + dz], look: [1.0, 1.4, st.stopZ - 10] });
  for (const dz of [20, 17, 23, 14, 26]) wides.push({ pos: [t1 - 6.5, 5.0, st.stopZ + dz], look: [2.5, 1.6, st.stopZ - 20] });
  const c = clearView(cands, info.posts, targets), w = clearView(wides, info.posts, targets);
  const offCam = (x, z) => Math.hypot(x - c.pos[0], z - c.pos[2]) > 3.2;
  const gravel = G(L.GRAVEL, [0.62, 0.56, 0.5], { ts: 2.4 });
  if (extra.length) bayFloor(b, yx0 + 0.1, t1 - 2.7, yard.z0 + 1, yard.z1 - 1, gravel, { y: YARD_Y + 0.03, bay: 16, cell: 3.2, vary: 0.07 });
  extra.forEach((x, i) => {
    const mine = info.sidings && info.sidings.find((t) => Math.abs(t.x - x) < 0.2);     // laid by the track module
    const za = mine ? mine.z0 : yard.z0 + 8 + i * 10, zb = mine ? mine.z1 : yard.z1 - 9 - i * 9;
    if (!mine) plainTrack(b, x, za, zb, { rust: i ? 0.55 : 0.2 });
    bufferStop(b, x, zb - 0.4, 1); bufferStop(b, x, za + 0.4, -1);
    // shared ballast shoulder with the neighbouring main track
    if (!mine && Math.abs(x - t1) < 4.6) b.floor(Math.min(x, t1) + 1.8, za, Math.max(x, t1) - 1.8, zb, RAIL_Y - 0.226, G(L.GRAVEL, [0.86, 0.8, 0.74], { ts: 1.3 }), 2.4);
  });
  if (extra.length >= 2 && extra[0] - extra[1] > 2 * EDGE + 3) {
    const i0 = extra[1] + EDGE, i1 = extra[0] - EDGE, ic = (i0 + i1) / 2, iz0 = z0 + 12, iz1 = z1 - 6;
    slab(b, { ...plat, surface: plaza, margin: plaza, railing: null, x0: i0, x1: i1, z0: iz0, z1: iz1, lo: true, hi: true, ends: { lo: 'ramp', hi: 'ramp' }, bay: 9 });
    let nIsl = 0;
    for (let z = iz0 + 6; z < iz1 - 3; z += 12) {
      if (!free(ic, z, 1.6) || !offCam(ic, z)) { /* a gantry leg stands here, or the viewpoint */ } else if (ok(ic, z, 5.2)) b.at(ic, 0, z, 0, () => mastLight(b, steel));
      else if (ok(ic, z, 1.0)) { b.at(ic - 0.42, 0, z, 0, () => benchC(b, benchWood, chrome, 2.0)); b.at(ic + 0.42, 0, z, Math.PI, () => benchC(b, benchWood, chrome, 2.0)); }
      // where the sun-path limit rules out lamp masts: knee-high bollard lights along the middle of the platform
      for (const dz of [3, 9]) if (!ok(ic, z + dz, 5.2) && ok(ic, z + dz, 1.0) && free(ic, z + dz, 1.2) && offCam(ic, z + dz)) b.at(ic, 0, z + dz, 0, () => bollardLight(b, steel));
      if (!ok(ic, z, 5.2) && ok(ic - 0.9, z - 1.7, 1.05) && free(ic, z - 1.7, 1.2) && offCam(ic, z - 1.7) && (hi || nIsl % 2 === 0)) b.at(ic, 0, z - 1.7, 0, () => bin(b, chrome));
      nIsl++;
      if (!free(ic, z + 6, 1.9) || !offCam(ic, z + 6)) continue;
      if (ok(ic, z + 6, 2.6)) b.at(ic, 0, z + 6, 0, () => postSign(b, atlas, 'nameB', 2.75, 0.516, 2.2, steel, { both: true }));
      // a low name board (top at 1.55 m) alternates with the flower troughs
      else if (nIsl % 2 === 0 && ok(ic, z + 6, 1.6)) b.at(ic, 0, z + 6, 0, () => postSign(b, atlas, 'nameB', 2.75, 0.516, 1.22, steel, { both: true }));
      else if (ok(ic, z + 6, 1.1)) b.at(ic, 0, z + 6, 0, () => planterBox(b, atlas, 2.4, tub, { w: 0.62, h: 0.5, cope: trim, plants: ['fleurs', 'geranium'] }));
    }
    if (ok(ic, iz0 + 3, 2.8) && free(ic, iz0 + 9, 3.2)) b.at(ic + 0.1, 0, iz0 + 9, 0, () => shelter(b, atlas, 4.6, 1.55, { frame: steel, boards: S(L.WOOD, [0.7, 0.74, 0.72]), zinc: S(L.ZINC, [1, 1, 1], { metal: 0.85 }), iron: chrome, poster: 'poster1' }));
  }
  yardFence(b, yx0 + 0.25, yard.z0 + 1, yard.z1 - 1, YARD_Y, { concrete: mul(concrete, 0.85), steel: S(L.METAL, [0.3, 0.32, 0.3], { rough: 0.9, metal: 0.4 }), h: Math.max(0.6, Math.min(1.5, lim(yx0 + 0.25, st.stopZ - 20) - YARD_Y - 0.5)) });

  P('end');
  return { camera: cam(st, c.pos, c.look, 54), wide: cam(st, w.pos, w.look, 50) };
}
