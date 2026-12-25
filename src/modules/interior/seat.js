// High-back commuter seat (moquette on a plastic shell) and the hardware a pair of seats shares.
//
// Seat-local frame: the seat faces +Z, x = 0 is its centre line, y = 0 the floor, z = 0 the plane its
// back leans against (back-to-back rows share that plane). Dimensions follow TRAIN.seat.
import { TRAIN } from '../../core/trainspec.js';
import { Mesher, xf, box, rbox, loft, pipe } from './mesher.js';
import { SURF } from './materials.js';
import { COL, ALU, FLOOR } from './shell.js';

const CUSHION_Y = TRAIN.seat.cushionY - FLOOR;        // 0.46
const TOP_Y = TRAIN.seat.backTopY - FLOOR;            // 1.28
export const SEAT_W = 0.47, SEAT_PITCH = 0.50;        // seat width, centre distance within a pair
const sat = (v) => Math.min(1, Math.max(0, v));

// backrest sections, bottom to top (lumbar bulge, waisted neck, winged headrest)
const BACK = [
  { y: 0.40, zc: 0.165, hd: 0.045, hw: 0.215, r: 0.030, bulge: 0.000 },
  { y: 0.50, zc: 0.150, hd: 0.055, hw: 0.226, r: 0.040, bulge: 0.012 },
  { y: 0.66, zc: 0.130, hd: 0.058, hw: 0.232, r: 0.045, bulge: 0.022 },
  { y: 0.85, zc: 0.105, hd: 0.052, hw: 0.234, r: 0.045, bulge: 0.010 },
  { y: 0.98, zc: 0.088, hd: 0.046, hw: 0.222, r: 0.040, bulge: 0.003 },
  { y: 1.06, zc: 0.080, hd: 0.050, hw: 0.216, r: 0.042, bulge: 0.016 },
  { y: 1.18, zc: 0.068, hd: 0.050, hw: 0.212, r: 0.042, bulge: 0.020 },
  { y: TOP_Y - 0.03, zc: 0.060, hd: 0.042, hw: 0.198, r: 0.040, bulge: 0.012 },
  { y: TOP_Y - 0.006, zc: 0.057, hd: 0.024, hw: 0.172, r: 0.022, bulge: 0.004 },
  { y: TOP_Y, zc: 0.056, hd: 0.005, hw: 0.130, r: 0.005, bulge: 0.0 },
];

const CUSHION = [
  { y: -0.050, zc: 0, hw: 0.200, hd: 0.190, r: 0.05 },
  { y: -0.030, zc: 0, hw: 0.226, hd: 0.216, r: 0.06 },
  { y: 0.022, zc: 0, hw: 0.232, hd: 0.222, r: 0.07, bulge: 0.006 },
  { y: 0.042, zc: 0, hw: 0.220, hd: 0.208, r: 0.08, bulge: 0.004 },
  { y: 0.050, zc: 0, hw: 0.185, hd: 0.170, r: 0.09 },
];
const CUSHION_XF = xf(0, CUSHION_Y - 0.045, 0.345, -0.05);
const COARSE = { cs: 1, fs: 1, ss: 1 };

/**
 * The coarsest closed version of a seat (about 130 triangles). With a style it is the far-away seat of
 * the low tier; without, the stand-in that is rendered into the shadow map instead of the real seats.
 */
export function buildSeatCoarse(atlas = null, tint = [1.35, 1.35, 1.35], coverRect = 'headcover') {
  const S = new Mesher();
  const fabric = atlas ? { color: tint, rough: 0.9, surf: SURF.FABRIC, ao: (x, y) => 0.5 + 0.5 * sat((y - 0.42) / 0.3) } : {};
  S.add(loft([BACK[0], BACK[2], BACK[4], BACK[7], BACK[9]], COARSE), null, fabric);
  S.add(loft([CUSHION[1], CUSHION[3]], COARSE), CUSHION_XF, fabric);
  if (atlas) {
    const c = [BACK[5], BACK[6], BACK[8]].map((r) => ({ ...r, hd: r.hd + 0.004, hw: r.hw + 0.004 }));
    S.add(loft(c, { ...COARSE, fs: 2, part: 'front' }), null, { color: [0.9, 0.9, 0.9], rough: 0.88, surf: SURF.ATLAS, uvRect: atlas.rect(coverRect) });
  }
  return S;
}

/** One seat (cushion, backrest skin, back shell, headrest cover). lod 0..2 (-1: see buildSeatCoarse). */
export function buildSeat(lod, atlas, tint = [1.35, 1.35, 1.35], coverRect = 'headcover') {
  if (lod < 0) return buildSeatCoarse(atlas, tint, coverRect);
  const S = new Mesher();
  const seg = lod >= 2 ? { cs: 3, fs: 4, ss: 1 } : lod === 1 ? { cs: 2, fs: 2, ss: 1 } : { cs: 1, fs: 2, ss: 1 };
  const fabric = { color: tint, rough: 0.9, surf: SURF.FABRIC };
  const back = lod === 0 ? BACK.filter((r, i) => ![1, 3, 6].includes(i)) : BACK;
  // backrest: fabric skin in front, moulded shell behind
  S.add(loft(back, { ...seg, part: 'front' }), null, { ...fabric, ao: (x, y, z) => 0.45 + 0.55 * sat((y - 0.44) / 0.22) });
  S.add(loft(back, { ...seg, fs: 1, part: 'back' }), null,
    { color: COL.shellPlastic, rough: 0.5, surf: SURF.GRAIN, ao: (x, y) => 0.6 + 0.4 * sat((y - 0.45) / 0.5) });
  // headrest cover (antimacassar) with the operator's logo
  const cover = BACK.slice(5, 9).map((r) => ({ ...r, hd: r.hd + 0.004, hw: r.hw + 0.004, bulge: r.bulge + 0.001 }));
  cover.unshift({ ...cover[0], y: 1.035, zc: 0.0825, hd: 0.0515, hw: 0.2225, bulge: 0.012 });
  S.add(loft(lod === 0 ? [cover[0], cover[2], cover[4]] : cover, { ...seg, part: 'front' }), null, { color: [0.9, 0.9, 0.9], rough: 0.88, surf: SURF.ATLAS, uvRect: atlas.rect(coverRect), ao: 0.97 });
  // cushion: a pillow with a waterfall front, tilted back a little
  const cushion = CUSHION;
  S.add(loft(lod === 0 ? cushion.filter((r, i) => i !== 1) : cushion, { ...seg, capBottom: false }), CUSHION_XF,
    { ...fabric, ao: (x, y, z) => (0.5 + 0.5 * sat((z - 0.16) / 0.14)) * (0.6 + 0.4 * sat((y - 0.37) / 0.06)) });
  // seat pan
  S.add(box(SEAT_W - 0.02, 0.05, 0.40), xf(0, CUSHION_Y - 0.115, 0.33, -0.05),
    { color: COL.shellPlastic, rough: 0.5, surf: SURF.GRAIN, ao: 0.6 });
  return S;
}

/**
 * Hardware of a two-seat unit, unit centre at x = 0, aisle on +x: cantilever beam off the wall,
 * pedestal leg and armrest on the aisle side, grab handle on the aisle-side shoulder.
 */
export function buildPairHardware(lod) {
  const S = new Mesher();
  const dark = { color: COL.dark, rough: 0.55, surf: SURF.GRAIN };
  // beam and leg
  S.add(box(1.02, 0.06, 0.09), xf(-0.02, 0.29, 0.30), { ...ALU, color: [0.42, 0.42, 0.42], rough: 0.45, ao: 0.6 });
  if (lod < 0) return S;
  S.add(lod >= 2 ? rbox(0.04, 0.30, 0.22, 0.012) : box(0.04, 0.30, 0.22), xf(0.44, 0.15, 0.30), { color: COL.anth, rough: 0.45, surf: SURF.GRAIN, ao: (x, y) => 0.45 + 0.55 * sat(y / 0.12) });
  S.add(box(0.07, 0.012, 0.28), xf(0.44, 0.006, 0.30), { ...ALU, color: [0.35, 0.35, 0.35], ao: 0.5 });
  // armrest with its bracket
  S.add(lod >= 1 ? rbox(0.05, 0.042, 0.31, 0.016, 1) : box(0.05, 0.042, 0.31), xf(0.497, 0.665, 0.315), { ...dark, rough: 0.6 });
  S.add(box(0.026, 0.25, 0.07), xf(0.497, 0.53, 0.20, -0.12), { ...dark, ao: 0.8 });
  // grab handle
  if (lod >= 1) {
    S.add(pipe([[0.44, 1.01, 0.088], [0.522, 1.01, 0.088], [0.522, 1.205, 0.066], [0.43, 1.205, 0.066]], 0.012, { radial: lod >= 2 ? 7 : 5, bend: 0.035, bendSeg: lod >= 2 ? 3 : 1 }), null,
      { color: COL.yellow, rough: 0.42, ao: 0.95 });
  } else {
    S.add(box(0.02, 0.2, 0.02), xf(0.515, 1.11, 0.077), { color: COL.yellow, rough: 0.42 });
  }
  return S;
}
