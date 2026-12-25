// Furnishing of the passenger space of one car: 2+2 seats in facing bays aligned with the windows,
// bay tables, luggage racks, draught screens with poles, passenger information displays, signage and
// a few things passengers left behind.
import { TRAIN } from '../../core/trainspec.js';
import { Mesher, hex, xf, box, rbox, cyl, pipe, sweep, roundedRectLoop } from './mesher.js';
import { SURF } from './materials.js';
import { XW, FLOOR, CEIL, END_Z, COL, ALU, decal, saloonRange } from './shell.js';
import { buildSeat, buildSeatCoarse, buildPairHardware, SEAT_PITCH } from './seat.js';
import * as items from './items.js';
import { SK, HERO_SIDE, TINT_SECOND, firstTint, isFirst } from './cff.js';
import * as THREE from 'three';

const PAIR_X = TRAIN.seat.aisleHalf + 0.025 + SEAT_PITCH;     // 0.815: centre of a two-seat unit
const SCREEN_X = 0.35;                                         // aisle edge of draught screens
const TABLE_H = 0.80;                                         // bay table top above the floor (just under the sill)
const PETROL = SK ? COL.panel : hex('#2c5866');
const TABLE_TOP = SK ? COL.table : hex('#b7b0a2');
const FIRST_TINT = SK ? firstTint() : null;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Atlas decal facing along `normal` (text upright along `up`). */
const decalN = (c, normal, w, h, up = [0, 1, 0]) => decal(c, cross(up, normal), up, w, h);
const _ry = new THREE.Matrix4(), _t = new THREE.Matrix4(), _s = new THREE.Matrix4();

/** Seat rows of a car: { z: back plane, dir: facing (+1 = +Z) }. */
function seatRows(car) {
  const rows = [];
  for (const p of [-2.7, -0.9, 0.9, 2.7]) rows.push({ z: p, dir: 1 }, { z: p, dir: -1 });
  rows.push({ z: -4.5, dir: 1 }, { z: 4.5, dir: -1 });
  for (const e of [-1, 1]) {
    if (TRAIN.hasCab(car, e)) continue;
    rows.push({ z: e * 6.56, dir: e }, { z: e * 8.36, dir: -e });
  }
  return rows;
}

export function build(B, car) {
  const { M, G, atlas, lod, hero } = B;
  const [zMin, zMax] = saloonRange(car);
  const rows = seatRows(car);

  // ---- seats -----------------------------------------------------------------------------------------
  // Full detail only where the cameras sit: the centre saloon of the hero car. Its end bays, the other
  // cars and the low tier step down (2 > 1 > 0 > -1).
  const low = B.detail < 0.8;
  const seatLodOf = (row) => (hero ? (low ? (Math.abs(row.z) < 1 ? 1 : 0) : (Math.abs(row.z) > 5 ? 1 : 2)) : (low ? -1 : 0));
  const seats = new Map(), hardware = new Map();
  // Léman: the skin's fabric tint, and the first-class colourway (key + 100) in the first-class zone
  const seatOf = (l, first = false) => {
    const k = first ? l + 100 : l;
    return seats.get(k) || seats.set(k, SK ? buildSeat(l, atlas, first ? FIRST_TINT : TINT_SECOND, first ? 'headcover1' : 'headcover') : buildSeat(l, atlas)).get(k);
  };
  const hardwareOf = (l) => hardware.get(l) || hardware.set(l, buildPairHardware(l)).get(l);
  const proxySeat = B.S && hero ? buildSeatCoarse() : null;
  for (const row of rows) {
    const l = seatLodOf(row), lh = hero && low ? 0 : l;
    for (const s of [-1, 1]) {
      _ry.makeRotationY(row.dir > 0 ? 0 : Math.PI);
      for (const k of [-0.5, 0.5]) {
        _t.makeTranslation(s * PAIR_X + k * SEAT_PITCH, FLOOR, row.z).multiply(_ry);
        M.addMesher(seatOf(l, isFirst(car, row.z)), _t);
        if (proxySeat) B.S.addMesher(proxySeat, _t);
      }
      const mirror = row.dir > 0 ? s > 0 : s < 0;
      _t.makeTranslation(s * PAIR_X, FLOOR, row.z).multiply(_ry).multiply(_s.makeScale(mirror ? -1 : 1, 1, 1));
      M.addMesher(hardwareOf(lh), _t);
    }
  }

  // ---- bays: table, waste bin, coat hooks ----------------------------------------------------------------
  const bays = [-3.6, -1.8, 0, 1.8, 3.6];
  for (const e of [-1, 1]) if (!TRAIN.hasCab(car, e)) bays.push(e * 7.46);
  for (const z of bays) for (const s of [-1, 1]) {
    bayTable(B, s, z);
    for (const dz of [-0.9, 0.9]) if (Math.abs(z + dz) < 4.4 || Math.abs(z) > 5) coatHook(B, s, z + dz * 0.86);
  }

  // ---- luggage racks ---------------------------------------------------------------------------------------
  const rackRuns = [[-4.56, 4.56]];
  for (const e of [-1, 1]) if (!TRAIN.hasCab(car, e)) rackRuns.push(e > 0 ? [6.56, END_Z - 0.03] : [-END_Z + 0.03, -6.56]);
  for (const [a, b] of rackRuns) for (const s of [-1, 1]) luggageRack(B, s, a, b);

  // ---- draught screens + information displays ------------------------------------------------------------------
  const screens = [-4.62, 4.62];
  for (const e of [-1, 1]) if (!TRAIN.hasCab(car, e)) screens.push(e * 6.47);
  for (const z of screens) {
    for (const s of [-1, 1]) draughtScreen(B, s, z);
    if (Math.abs(z) < 5) infoDisplay(B, z);
  }

  // ---- vestibules: exit signs, door buttons, emergency brake, stickers, route diagram ----------------------------
  for (const d of TRAIN.doors()) {
    // hanging exit sign (double sided)
    M.add(rbox(0.30, 0.15, 0.028, 0.008), xf(0, CEIL - 0.105, d.zc), { color: COL.dark, rough: 0.4, surf: SURF.GRAIN });
    M.add(box(0.02, 0.04, 0.02), xf(-0.1, CEIL - 0.02, d.zc), ALU);
    M.add(box(0.02, 0.04, 0.02), xf(0.1, CEIL - 0.02, d.zc), ALU);
    for (const n of [-1, 1]) M.add(decalN([0, CEIL - 0.105, d.zc + n * 0.0145], [0, 0, n], 0.27, 0.135), null, { color: [1, 1, 1], rough: 0.3, emit: 2.2, surf: SURF.ATLAS, uvRect: atlas.rect('exit') });
    for (const s of [-1, 1]) {
      const inner = Math.sign(d.zc) * (Math.abs(d.zc) - 0.65 - 0.165);      // wall strip between door and saloon screen
      const x = s * (XW - 0.002), n = [-s, 0, 0];
      // door button
      M.add(rbox(0.016, 0.15, 0.09, 0.006), xf(s * (XW - 0.008), FLOOR + 1.12, inner), { color: COL.yellow, rough: 0.45 });
      M.add(decalN([s * (XW - 0.0165), FLOOR + 1.135, inner], n, 0.066, 0.066), null, { color: [1, 1, 1], rough: 0.35, emit: 1.4, surf: SURF.ATLAS, uvRect: atlas.rect('doorbtn') });
      // emergency brake handle with its sign
      M.add(decalN([x, FLOOR + 1.62, inner], n, 0.17, 0.085), null, { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('emerg') });
      M.add(rbox(0.03, 0.05, 0.11, 0.008), xf(s * (XW - 0.016), FLOOR + 1.50, inner), { color: hex('#b3161b'), rough: 0.4 });
      if (lod >= 1) {
        M.add(decalN([x, FLOOR + 1.84, inner], n, 0.085, 0.085), null, { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect(d.zc > 0 ? 'cctv' : 'nosmoke') });
        // line diagram on the ceiling cove above the door
        const up = [-s * 0.991, 0.131, 0], nn = [-s * 0.131, -0.991, 0];
        M.add(decalN([s * 1.0, 3.118 - 0.004, d.zc], nn, 1.05, 0.115, up), null, { color: [0.85, 0.85, 0.85], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('route') });
      }
    }
  }

  // ---- end walls: display above the gangway, cabinet, signs -------------------------------------------------------------
  for (const e of [-1, 1]) {
    if (TRAIN.hasCab(car, e)) continue;
    const z = e * (END_Z - 0.004);
    M.add(rbox(0.86, 0.10, 0.02, 0.006), xf(0, 3.105, e * (END_Z - 0.012)), { color: COL.dark, rough: 0.35, surf: SURF.GRAIN });
    M.add(decalN([0, 3.105, e * (END_Z - 0.0225)], [0, 0, -e], 0.70, 0.0875), null, { color: [1, 1, 1], rough: 0.3, emit: 4.0, surf: SURF.ATLAS, uvRect: atlas.rect('pis') });
    M.add(decalN([-0.97, FLOOR + 1.45, z], [0, 0, -e], 0.36, 0.505), null, { color: [0.8, 0.8, 0.8], rough: 0.45, surf: SURF.ATLAS, uvRect: atlas.rect('poster') });
    M.add(rbox(0.40, 0.545, 0.012, 0.004), xf(-0.97, FLOOR + 1.45, e * (END_Z - 0.002)), ALU);
    M.add(decalN([0.97, FLOOR + 1.62, z], [0, 0, -e], 0.11, 0.11), null, { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('extinguisher') });
    M.add(decalN([0.82, FLOOR + 1.62, z], [0, 0, -e], 0.11, 0.11), null, { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('hammer') });
    // fire extinguisher on its bracket
    M.add(cyl(0.055, 0.055, 0.36, 12), xf(0.93, FLOOR + 1.22, e * (END_Z - 0.075)), { color: hex('#b3161b'), rough: 0.3 });
    M.add(cyl(0.02, 0.03, 0.07, 8), xf(0.93, FLOOR + 1.435, e * (END_Z - 0.075)), { color: COL.dark, rough: 0.4 });
  }

  // ---- personal belongings -----------------------------------------------------------------------------------------------
  if (lod >= 1) belongings(B, car);
}

// ------------------------------------------------------------------------------------------------------
/** Wall-mounted bay table with a waste bin underneath. */
function bayTable(B, s, z) {
  const { M, lod } = B;
  const top = FLOOR + TABLE_H, x0 = XW - 0.006, x1 = XW - 0.44, hz = 0.275;
  const loop = (inset) => roundedRectLoop(x1 + inset, z - hz + inset, x0, z + hz - inset, 0.075 - inset, lod >= 2 ? 4 : Math.max(1, lod));
  const map = (a, b, c) => [s * a, c, b];
  M.add(sweep(loop(0), top - 0.026, top - 0.001, map, { edge: 0.007, edgeSeg: lod >= 2 ? 2 : 1 }), null, { color: [0.03, 0.03, 0.032], rough: 0.55, surf: SURF.GRAIN, ao: 0.85 });
  M.add(sweep(loop(0.007), top - 0.004, top, map, { edge: 0.0015, edgeSeg: 1 }), null, { color: TABLE_TOP, rough: 0.3, surf: SURF.LINER, aux: 0, ao: 1 });
  if (B.S && B.hero) B.S.add(box(0.43, 0.024, 2 * hz), xf(s * (XW - 0.22), top - 0.013, z), {});
  // cantilever bracket and strut
  M.add(box(0.30, 0.03, 0.05), xf(s * (XW - 0.16), top - 0.041, z), { ...ALU, color: [0.4, 0.4, 0.4], ao: 0.6 });
  M.add(pipe([[s * (XW - 0.01), top - 0.33, z], [s * (XW - 0.30), top - 0.05, z]], 0.012, { radial: 6 }), null, { ...ALU, color: [0.4, 0.4, 0.4], ao: 0.6 });
  // waste bin with a brushed flap
  M.add(lod >= 2 ? rbox(0.085, 0.22, 0.24, 0.012) : box(0.085, 0.22, 0.24), xf(s * (XW - 0.045), FLOOR + 0.50, z), { color: COL.anth, rough: 0.5, surf: SURF.GRAIN, ao: 0.75 });
  M.add(box(0.008, 0.075, 0.20), xf(s * (XW - 0.091), FLOOR + 0.565, z, 0, 0, s * 0.10), { ...ALU, ao: 0.9 });
}

function coatHook(B, s, z) {
  const { M, lod } = B;
  const y = 2.60;
  M.add(cyl(0.016, 0.016, 0.006, lod >= 2 ? 10 : 6), xf(s * (XW - 0.003), y, z, 0, 0, Math.PI / 2), ALU);
  if (lod >= 2) M.add(pipe([[s * XW, y, z], [s * (XW - 0.034), y, z], [s * (XW - 0.046), y - 0.012, z], [s * (XW - 0.044), y - 0.034, z]], 0.005, { radial: 5, bend: 0.01, bendSeg: 2 }), null, ALU);
}

/** Luggage rack between z0 and z1: glass shelf on aluminium arms with a rounded front rail. */
function luggageRack(B, s, z0, z1) {
  const { M, G, lod } = B;
  const depth = 0.375, yWall = 2.875, yFront = 2.905, L = z1 - z0, zc = (z0 + z1) / 2;
  const tilt = Math.atan2(yFront - yWall, depth);
  G.add(box(depth - 0.03, 0.008, L - 0.02), xf(s * (XW - depth / 2), (yWall + yFront) / 2 + 0.004, zc, 0, 0, -s * tilt), {});
  // front rail (extrusion) and wall rail
  M.add(lod >= 1 ? rbox(0.032, 0.026, L, 0.011, 2) : box(0.032, 0.026, L), xf(s * (XW - depth), yFront + 0.004, zc), { ...ALU, rough: 0.42 });
  M.add(box(0.014, 0.034, L), xf(s * (XW - 0.007), yWall, zc), { ...ALU, ao: 0.8 });
  // arms at the pillars
  const n = Math.max(1, Math.round(L / 1.8));
  for (let i = 0; i <= n; i++) {
    const z = z0 + 0.03 + (L - 0.06) * i / n;
    M.add(pipe([[s * XW, yWall - 0.10, z], [s * (XW - 0.035), yWall - 0.075, z], [s * (XW - depth + 0.012), yFront - 0.012, z]], 0.011, { radial: lod >= 2 ? 7 : 5, bend: 0.06, bendSeg: lod >= 2 ? 3 : 1 }), null, { ...ALU, rough: 0.42, ao: 0.85 });
    M.add(cyl(0.022, 0.022, 0.008, 8), xf(s * (XW - 0.004), yWall - 0.10, z, 0, 0, Math.PI / 2), { ...ALU, ao: 0.8 });
  }
}

/** Draught screen: laminate panel, glass above, yellow pole floor to ceiling at the aisle edge. */
function draughtScreen(B, s, z) {
  const { M, G, atlas, lod } = B;
  const w = XW - SCREEN_X, xc = s * (XW + SCREEN_X) / 2, yPanel = FLOOR + 1.06;
  M.add(box(w, yPanel - FLOOR, 0.032), xf(xc, (FLOOR + yPanel) / 2, z), { color: PETROL, rough: 0.5, surf: SURF.LINER, aux: 0, ao: (x, y) => 0.6 + 0.4 * Math.min(1, (y - FLOOR) / 0.3) });
  if (B.S && B.hero) B.S.add(box(w, yPanel - FLOOR, 0.032), xf(xc, (FLOOR + yPanel) / 2, z), {});
  M.add(box(w, 0.022, 0.042), xf(xc, yPanel + 0.011, z), ALU);
  M.add(box(w, 0.05, 0.036), xf(xc, FLOOR + 0.025, z), { ...ALU, color: [0.4, 0.4, 0.4], ao: 0.6 });
  G.add(box(w - 0.02, 2.93 - yPanel - 0.02, 0.010), xf(xc + s * 0.005, (yPanel + 0.02 + 2.93) / 2, z), {});
  M.add(box(w - 0.01, 0.018, 0.02), xf(xc + s * 0.005, 2.935, z), ALU);
  M.add(pipe([[s * SCREEN_X, FLOOR, z], [s * SCREEN_X, CEIL, z]], 0.0165, { radial: lod >= 2 ? 12 : 8 }), null, { color: COL.yellow, rough: 0.4, ao: 0.95 });
  for (const y of [FLOOR + 0.012, CEIL - 0.012]) M.add(cyl(0.03, 0.03, 0.024, 12), xf(s * SCREEN_X, y, z), ALU);
  if (lod >= 1 && s < 0) {
    const n = Math.abs(z) < 5 ? Math.sign(z) : -Math.sign(z);       // sticker faces the vestibule
    M.add(decalN([xc, FLOOR + 0.86, z + n * 0.0168], [0, 0, n], 0.11, 0.11), null,
      { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('priority') });
  }
  if (SK && s > 0) {
    // class numeral facing the vestibule (yellow "1" where the screen closes the first-class saloon)
    const n = Math.abs(z) < 5 ? Math.sign(z) : -Math.sign(z);
    M.add(decalN([xc, FLOOR + 0.86, z + n * 0.0168], [0, 0, n], 0.11, 0.11), null,
      { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect(isFirst(B.car, z - n * 0.6) ? 'class1' : 'class2') });
  }
}

/** Ceiling-hung LED matrix display across the aisle, readable from both sides. */
function infoDisplay(B, z) {
  const { M, atlas } = B;
  if (SK) {
    // Léman: a flat colour screen in a slim housing (next stop, the line), both faces
    const yc = CEIL - 0.14;
    M.add(rbox(0.60, 0.25, 0.055, 0.012), xf(0, yc, z), { color: COL.dark, rough: 0.38, surf: SURF.GRAIN });
    for (const x of [-0.22, 0.22]) M.add(box(0.03, 0.03, 0.03), xf(x, CEIL - 0.012, z), ALU);
    for (const n of [-1, 1]) M.add(decalN([0, yc, z + n * 0.028], [0, 0, n], 0.53, 0.212), null, { color: [1, 1, 1], rough: 0.15, emit: 2.4, surf: SURF.ATLAS, uvRect: atlas.rect('tft') });
    return;
  }
  const y = CEIL - 0.105;
  M.add(rbox(0.78, 0.135, 0.07, 0.012), xf(0, y, z), { color: COL.dark, rough: 0.38, surf: SURF.GRAIN });
  for (const x of [-0.3, 0.3]) M.add(box(0.03, 0.04, 0.03), xf(x, CEIL - 0.02, z), ALU);
  for (const n of [-1, 1]) M.add(decalN([0, y, z + n * 0.0355], [0, 0, n], 0.72, 0.09), null, { color: [1, 1, 1], rough: 0.25, emit: 4.0, surf: SURF.ATLAS, uvRect: atlas.rect('pis') });
}

/** Things passengers left on tables, seats and racks. The hero bay (car 1, sea side, z = 0) gets the still life. */
function belongings(B, car) {
  const { M, atlas, hero, lod } = B;
  const tableY = FLOOR + TABLE_H, seatY = TRAIN.seat.cushionY + 0.012, rackY = 2.90;
  const P = items.place;
  // The still life belongs to the hero window seat: on the Léman route that is the +X side, so the whole
  // arrangement is turned over to it (positions mirrored, yaw negated: nothing printed is mirrored).
  const mx = -HERO_SIDE;                                   // +1 on the coast
  const H = (x, y, z, ry = 0, rx = 0, rz = 0) => P(mx * x, y, z, mx * ry, rx, mx * rz);
  const Hx = (x, y, z) => xf(mx * x, y, z);
  if (hero) {
    // still life on the hero table
    items.cup(M, atlas, H(-1.16, tableY, 0.13));
    items.bottle(M, B.G, H(-1.265, tableY, 0.215));
    if (B.S) {
      B.S.add(cyl(0.041, 0.029, 0.115, 8), H(-1.16, tableY + 0.058, 0.13), {});
      B.S.add(cyl(0.031, 0.031, 0.17, 8), H(-1.265, tableY + 0.086, 0.215), {});
      B.S.add(box(0.36, 0.22, 0.52), Hx(-1.13, rackY + 0.125, 1.82), {});            // luggage on the racks
      B.S.add(box(0.28, 0.17, 0.42), Hx(-1.14, rackY + 0.10, -2.5), {});
      B.S.add(box(0.28, 0.42, 0.18), Hx(1.07, seatY + 0.21, 2.40), {});               // backpack on a seat
    }
    items.newspaper(M, atlas, H(-1.085, tableY, -0.085, Math.PI / 2 + 0.16));
    // sunglasses left on the window ledge, catching the low sun
    items.sunglasses(M, H(-(XW + 0.036), TRAIN.sillY + 0.0125, 0.33, Math.PI / 2 + 0.12));
    items.ticket(M, atlas, H(-1.02, tableY, 0.17, 0.5));
    // on the seats and racks around
    items.backpack(M, H(1.07, seatY, 2.40, Math.PI), hex('#b8862b'), lod);
    items.jacket(M, H(-1.07, seatY + 0.005, 4.06, Math.PI), hex('#6e3a2e'), lod);
    items.book(M, H(1.12, tableY, 0.05, 0.3));
    items.cup(M, atlas, H(1.2, tableY, -1.95), 12);
    items.suitcase(M, H(-1.13, rackY + 0.125, 1.55, 0, Math.PI / 2), hex('#1f6f78'), lod);
    items.backpack(M, H(-1.14, rackY + 0.10, -2.3, 0, -Math.PI / 2 + 0.1), hex('#35506e'), lod);
    items.jacket(M, H(1.13, rackY + 0.01, -0.6, Math.PI / 2), hex('#3e4a3a'), lod, false);
    items.suitcase(M, H(1.0, FLOOR, -8.78, -Math.PI / 2), hex('#8a3b2a'), lod);
    items.suitcase(M, H(-0.98, FLOOR, 8.80, Math.PI / 2), hex('#2b2e36'), lod);
  } else {
    items.backpack(M, P(-1.07, seatY, 1.21, 0), hex('#7a2f2f'), 1);
    items.jacket(M, P(1.07, seatY + 0.005, -2.36, 0), hex('#3a4660'), 1);
    items.suitcase(M, P(1.13, rackY + 0.125, 2.2, 0, Math.PI / 2), hex('#c08a2a'), 1);
    items.cup(M, atlas, P(-1.2, tableY, -3.5), 10);
  }
}
