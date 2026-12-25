// Lining of one car body: floor, side walls with the window and door openings of TRAIN, window frames
// with gaskets and sills, ceiling with the two LED strips, end walls with the gangway portal, door
// portals and thresholds. Everything is car-local (see trainspec.js) and goes into the Mesher B.M.
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { hex, xf, box, rbox, quad, ribbon, roundedRectLoop, fromArrays } from './mesher.js';
import { SURF, LED_X, LED_Y } from './materials.js';

export const XW = TRAIN.halfWidth - TRAIN.wallThickness;    // 1.34: inner wall surface
export const FLOOR = TRAIN.floorY;                           // 1.0
export const CEIL = TRAIN.ceilingY;                          // 3.16
export const WALL_TOP = 3.07;                                // where the wall lining meets the ceiling cove
export const END_Z = TRAIN.carLength / 2 - 0.085;            // lining of a gangway end wall
export const CAB_Z = TRAIN.carLength / 2 - TRAIN.cabLength;  // 6.7: cab bulkhead
export const GANGWAY = { halfW: 0.60, y1: 3.04 };

const COAST_COL = {
  wall: hex('#b9b5ab'), wallLow: hex('#a5a299'), ceiling: hex('#c2c0b9'), floor: hex('#474d55'),
  frame: hex('#85878a'), rubber: [0.012, 0.012, 0.013], anth: hex('#2b2d31'), dark: hex('#1a1b1e'),
  alu: [0.78, 0.78, 0.76], yellow: hex('#e2a400'), endWall: hex('#a79c8c'), led: [1.0, 0.93, 0.80],
  shellPlastic: hex('#4b4e54'), white: [0.8, 0.8, 0.8],
};
// The Léman route dresses the same lining in the colours of its skin (light grey walls, pale ceiling, yellow rails).
const SK = (TRAIN.skin && TRAIN.skin.interior) || null;
const tone = (h, k) => hex(h).map((c) => c * k);
export const COL = !SK ? COAST_COL : {
  ...COAST_COL,
  wall: tone(SK.wall, 0.74), wallLow: tone(SK.wall, 0.64), ceiling: tone(SK.ceiling, 0.76), floor: hex(SK.floor),
  frame: hex(SK.trim), yellow: hex(SK.handrail), endWall: tone(SK.wall, 0.66), shellPlastic: tone(SK.trim, 0.42),
  table: tone(SK.tableTop, 0.80), panel: tone(SK.seatFabricAlt, 0.80),
};
export const ALU = { color: COL.alu, rough: 0.34, metal: 1, surf: SURF.BRUSHED };

/** Quad whose normal points along (nx, ny, nz). */
export function face(a, b, c, d, nx, ny, nz) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
  return dot >= 0 ? quad(a, b, c, d) : quad(a, d, c, b);
}

/**
 * Atlas decal: a w x h rectangle centred at c, spanned by the unit vectors `right` and `up`
 * (its visible side is right x up). style.uvRect picks the atlas region.
 */
export function decal(c, right, up, w, h) {
  const p = (sr, su) => [c[0] + right[0] * sr * w / 2 + up[0] * su * h / 2, c[1] + right[1] * sr * w / 2 + up[1] * su * h / 2, c[2] + right[2] * sr * w / 2 + up[2] * su * h / 2];
  return quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1));
}

/** Closed band between two loops of equal length; normals are made to face the point/direction test `toward(x,y,z) -> [nx,ny,nz]`. */
function band(loopA, loopB, toward) {
  const n = loopA.length, pos = [], idx = [];
  for (let i = 0; i < n; i++) pos.push(...loopA[i], ...loopB[i]);
  for (let i = 0; i < n; i++) { const a = i * 2, b = a + 1, c = ((i + 1) % n) * 2 + 1, d = ((i + 1) % n) * 2; idx.push(a, b, c, a, c, d); }
  const g = fromArrays(pos, null, null, idx);
  // orientation check on the first triangle
  const nor = g.attributes.normal, t = toward(pos[0], pos[1], pos[2]);
  if (nor.getX(0) * t[0] + nor.getY(0) * t[1] + nor.getZ(0) * t[2] < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const tmp = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = tmp; }
    for (let k = 0; k < nor.count; k++) nor.setXYZ(k, -nor.getX(k), -nor.getY(k), -nor.getZ(k));
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  return g;
}

/** z range of the passenger space of a car: [zMin, zMax] (a cab end stops at the bulkhead). */
export function saloonRange(car) {
  return [TRAIN.hasCab(car, -1) ? -CAB_Z : -END_Z, TRAIN.hasCab(car, 1) ? CAB_Z : END_Z];
}

export function buildShell(B, car) {
  const { M } = B;
  const [zMin, zMax] = saloonRange(car);
  const doors = TRAIN.doors();
  const windows = TRAIN.windows(car).filter((w) => w.kind === 'saloon' && w.z0 > zMin && w.z1 < zMax);
  const seatZone = (z) => Math.abs(z) < 4.6 || Math.abs(z) > 6.5;

  // ---- floor ---------------------------------------------------------------------------------------
  {
    const xs = [-XW - 0.008, -1.2, -0.42, -0.27, 0.27, 0.42, 1.2, XW + 0.008];
    const zs = [zMin, -6.5, -6.3, -4.9, -4.62, 4.62, 4.9, 6.3, 6.5, zMax].filter((z) => z >= zMin && z <= zMax);
    const ao = (x, y, z) => {
      const ax = Math.abs(x);
      const seats = seatZone(z) ? (ax > 0.4 ? 0.55 : ax > 0.3 ? 0.8 : 1) : 1;
      return Math.min(seats, ax > 1.3 ? 0.6 : 1) * (Math.abs(z - zMin) < 0.01 || Math.abs(z - zMax) < 0.01 ? 0.7 : 1);
    };
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      M.add(face([xs[i], FLOOR, zs[j]], [xs[i + 1], FLOOR, zs[j]], [xs[i + 1], FLOOR, zs[j + 1]], [xs[i], FLOOR, zs[j + 1]], 0, 1, 0), null,
        { color: COL.floor, rough: 0.5, surf: SURF.FLOOR, ao });
    }
  }

  // ---- side walls (grid with holes) -------------------------------------------------------------------
  const openings = [...windows, ...doors.map((d) => ({ z0: d.z0, z1: d.z1, y0: FLOOR - 1, y1: d.y1 }))];
  const uniq = (list) => [...new Set(list.map((v) => Math.round(v * 1e4) / 1e4))].sort((a, b) => a - b);
  const zs = uniq([zMin, zMax, ...openings.flatMap((o) => [o.z0, o.z1])]).filter((z) => z >= zMin - 1e-6 && z <= zMax + 1e-6);
  const ys = uniq([FLOOR, 1.22, TRAIN.sillY, TRAIN.headY, TRAIN.doorTopY, WALL_TOP]);
  const wallAo = (x, y) => 0.62 + 0.38 * Math.min(1, (y - FLOOR) / 0.25) - (y > 2.95 ? 0.25 : 0);
  for (const side of [-1, 1]) {
    const x = side * XW;
    for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
      const zc = (zs[i] + zs[i + 1]) / 2, yc = (ys[j] + ys[j + 1]) / 2;
      if (openings.some((o) => zc > o.z0 && zc < o.z1 && yc > o.y0 && yc < o.y1)) continue;
      M.add(face([x, ys[j], zs[i]], [x, ys[j], zs[i + 1]], [x, ys[j + 1], zs[i + 1]], [x, ys[j + 1], zs[i]], -side, 0, 0), null,
        { color: yc < TRAIN.sillY ? COL.wallLow : COL.wall, rough: 0.62, surf: SURF.LINER, aux: 1.8, ao: wallAo });
    }
    for (const w of windows) windowFrame(B, side, w);
    for (const d of doors) doorPortal(B, side, d);
    // heater duct with a slotted grille along the wall foot of the seating areas
    for (const [a, b] of [[-4.58, 4.58], [6.52, zMax - 0.5], [zMin + 0.5, -6.52]]) {
      if (b - a < 0.6 || a < zMin || b > zMax) continue;
      const prof = [[XW, 1.235], [XW - 0.058, 1.20], [XW - 0.062, 1.19], [XW - 0.062, FLOOR]];
      const g = ribbon(prof, a, b, (px, py, pz) => [side * px, py, pz]);
      orient(g, -side, 0.3, 0);
      M.add(g, null, { color: COL.anth, rough: 0.5, surf: SURF.GRILLE, aux: 70, ao: (px, py) => 0.55 + 0.45 * Math.min(1, (py - FLOOR) / 0.15) });
      for (const e of [a, b]) M.add(face([side * XW, FLOOR, e], [side * (XW - 0.062), FLOOR, e], [side * (XW - 0.062), 1.2, e], [side * XW, 1.235, e], 0, 0, e === a ? -1 : 1), null, { color: COL.anth, rough: 0.5 });
    }
  }

  // ---- ceiling: cove, side panels, light strips in aluminium bezels, centre panel ----------------------
  for (const side of [-1, 1]) {
    const map = (px, py, pz) => [side * px, py, pz];
    const cove = [[XW, WALL_TOP], [XW - 0.015, WALL_TOP + 0.035], [XW - 0.07, WALL_TOP + 0.06], [LED_X + 0.085, CEIL]];
    const gc = ribbon(cove, zMin, zMax, map); orient(gc, 0, -1, 0);
    M.add(gc, null, { color: COL.ceiling, rough: 0.55, surf: SURF.LINER, aux: 0.9, ao: (x) => 1 - 0.4 * Math.min(1, Math.max(0, (Math.abs(x) - 0.9) / 0.44)) });
    // bezel + diffuser
    const bez = [[LED_X + 0.085, CEIL], [LED_X + 0.075, CEIL - 0.006], [LED_X + 0.065, CEIL - 0.006], [LED_X + 0.062, CEIL + 0.004]];
    for (const m of [1, -1]) {
      const gb = ribbon(bez.map(([px, py]) => [LED_X + m * (px - LED_X), py]), zMin, zMax, map); orient(gb, 0, -1, 0);
      M.add(gb, null, { ...ALU, rough: 0.4 });
    }
    M.add(face([side * (LED_X - 0.062), LED_Y + 0.014, zMin + 0.05], [side * (LED_X + 0.062), LED_Y + 0.014, zMin + 0.05], [side * (LED_X + 0.062), LED_Y + 0.014, zMax - 0.05], [side * (LED_X - 0.062), LED_Y + 0.014, zMax - 0.05], 0, -1, 0), null,
      { color: COL.led, rough: 0.5, emit: 7.5, surf: SURF.LED });
  }
  M.add(face([-(LED_X - 0.085), CEIL, zMin], [LED_X - 0.085, CEIL, zMin], [LED_X - 0.085, CEIL, zMax], [-(LED_X - 0.085), CEIL, zMax], 0, -1, 0), null,
    { color: COL.ceiling, rough: 0.55, surf: SURF.LINER, aux: 0.9 });
  // ventilation slots along the centre line
  for (let z = Math.ceil((zMin + 0.6) / 1.8) * 1.8; z < zMax - 0.6; z += 1.8) {
    if (!seatZone(z + 0.01) && Math.abs(Math.abs(z) - 5.6) > 0.5) continue;
    M.add(face([-0.09, CEIL - 0.004, z - 0.36], [0.09, CEIL - 0.004, z - 0.36], [0.09, CEIL - 0.004, z + 0.36], [-0.09, CEIL - 0.004, z + 0.36], 0, -1, 0), xf(0, 0, 0),
      { color: COL.frame, rough: 0.5, surf: SURF.PLAIN, ao: 0.8 });
    for (let k = -3; k <= 3; k++) M.add(face([k * 0.022 - 0.006, CEIL - 0.0045, z - 0.34], [k * 0.022 + 0.006, CEIL - 0.0045, z - 0.34], [k * 0.022 + 0.006, CEIL - 0.0045, z + 0.34], [k * 0.022 - 0.006, CEIL - 0.0045, z + 0.34], 0, -1, 0), null,
      { color: [0.02, 0.02, 0.022], rough: 0.8, ao: 0.3 });
  }

  // ---- end walls with the gangway portal ---------------------------------------------------------------
  for (const e of [-1, 1]) {
    if (TRAIN.hasCab(car, e)) continue;
    const z = e * END_Z, G = GANGWAY;
    const st = { color: COL.endWall, rough: 0.6, surf: SURF.LINER, aux: 0, ao: (x, y) => 0.7 + 0.3 * Math.min(1, (y - FLOOR) / 0.3) };
    M.add(face([-XW, FLOOR, z], [-G.halfW, FLOOR, z], [-G.halfW, CEIL, z], [-XW, CEIL, z], 0, 0, -e), null, st);
    M.add(face([G.halfW, FLOOR, z], [XW, FLOOR, z], [XW, CEIL, z], [G.halfW, CEIL, z], 0, 0, -e), null, st);
    M.add(face([-G.halfW, G.y1, z], [G.halfW, G.y1, z], [G.halfW, CEIL, z], [-G.halfW, CEIL, z], 0, 0, -e), null, st);
    // aluminium door frame around the portal and the tunnel through the end wall
    const zo = e * (TRAIN.carLength / 2 + 0.02);
    for (const s of [-1, 1]) {
      M.add(box(0.05, G.y1 - FLOOR + 0.05, 0.03), xf(s * (G.halfW + 0.025), (FLOOR + G.y1 + 0.05) / 2, z - e * 0.015), ALU);
      M.add(face([s * G.halfW, FLOOR, z], [s * G.halfW, FLOOR, zo], [s * G.halfW, G.y1, zo], [s * G.halfW, G.y1, z], -s, 0, 0), null, { color: COL.anth, rough: 0.55, ao: 0.7 });
    }
    M.add(box(2 * G.halfW + 0.1, 0.05, 0.03), xf(0, G.y1 + 0.025, z - e * 0.015), ALU);
    M.add(face([-G.halfW, G.y1, z], [G.halfW, G.y1, z], [G.halfW, G.y1, zo], [-G.halfW, G.y1, zo], 0, -1, 0), null, { color: COL.anth, rough: 0.55, ao: 0.6 });
    // bridge plate over the gap to the next car
    M.add(face([-G.halfW, FLOOR + 0.004, z - e * 0.25], [G.halfW, FLOOR + 0.004, z - e * 0.25], [G.halfW, FLOOR + 0.004, e * (TRAIN.carLength / 2 + 0.42)], [-G.halfW, FLOOR + 0.004, e * (TRAIN.carLength / 2 + 0.42)], 0, 1, 0), null,
      { ...ALU, rough: 0.5, surf: SURF.GRILLE, aux: 0, ao: 0.8 });
  }
}

export function orient(g, nx, ny, nz) {
  const nor = g.attributes.normal;
  let s = 0;
  for (let k = 0; k < nor.count; k++) s += nor.getX(k) * nx + nor.getY(k) * ny + nor.getZ(k) * nz;
  if (s < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; }
    for (let k = 0; k < nor.count; k++) nor.setXYZ(k, -nor.getX(k), -nor.getY(k), -nor.getZ(k));
  }
  return g;
}

/**
 * Moulded window frame: a flange on the lining, a reveal running out to the glass and a black rubber
 * gasket against the pane, all with rounded corners, plus a slim aluminium sill ledge.
 */
export function windowFrame(B, side, w) {
  const { M, lod } = B;
  const seg = lod >= 2 ? 4 : lod === 1 ? 2 : 1;
  const xRoom = XW - 0.010, xGasket = TRAIN.halfWidth - 0.034, xGlass = TRAIN.halfWidth - 0.016;
  const cy = (w.y0 + w.y1) / 2, cz = (w.z0 + w.z1) / 2;
  const loop = (grow, r, x) => roundedRectLoop(w.z0 - grow, w.y0 - grow, w.z1 + grow, w.y1 + grow, r, seg).map(([a, b]) => [side * x, b, a]);
  const inward = (x, y, z) => [0, cy - y, cz - z];
  const room = () => [-side, 0, 0];
  const frame = { color: COL.frame, rough: 0.48, surf: SURF.GRAIN, ao: 0.95 };
  const rubber = { color: COL.rubber, rough: 0.75, ao: 0.7 };
  // flange on the wall (outer bevel + flat face)
  M.add(band(loop(0.050, 0.10, XW + 0.002), loop(0.042, 0.095, xRoom), room), null, { ...frame, ao: 0.8 });
  M.add(band(loop(0.042, 0.095, xRoom), loop(-0.004, 0.075, xRoom), room), null, frame);
  // rounded inner edge and the reveal
  M.add(band(loop(-0.004, 0.075, xRoom), loop(-0.012, 0.068, xRoom + 0.008), inward), null, frame);
  M.add(band(loop(-0.012, 0.068, xRoom + 0.008), loop(-0.014, 0.066, xGasket), inward), null, { ...frame, ao: (x) => 0.95 - 0.35 * Math.min(1, (Math.abs(x) - xRoom) / 0.06) });
  // gasket: a step in, then onto the glass
  M.add(band(loop(-0.014, 0.066, xGasket), loop(-0.026, 0.056, xGasket), room), null, rubber);
  M.add(band(loop(-0.026, 0.056, xGasket), loop(-0.030, 0.052, xGlass), inward), null, rubber);
  // sill ledge
  M.add(lod >= 2 ? rbox(0.030, 0.014, w.z1 - w.z0 - 0.10, 0.005) : box(0.030, 0.014, w.z1 - w.z0 - 0.10), xf(side * (XW - 0.014), w.y0 - 0.052, cz), { ...ALU, ao: 0.9 });
}

/** Door portal: jambs and header between the lining and the door leaves, threshold with warning strip. */
function doorPortal(B, side, d) {
  const { M, atlas } = B;
  const x0 = side * XW, x1 = side * (TRAIN.halfWidth - 0.040);
  const st = { color: COL.anth, rough: 0.5, surf: SURF.GRAIN, ao: 0.8 };
  for (const [z, n] of [[d.z0, 1], [d.z1, -1]]) M.add(face([x0, FLOOR, z], [x1, FLOOR, z], [x1, d.y1, z], [x0, d.y1, z], 0, 0, n), null, st);
  M.add(face([x0, d.y1, d.z0], [x1, d.y1, d.z0], [x1, d.y1, d.z1], [x0, d.y1, d.z1], 0, -1, 0), null, st);
  // portal trim on the lining: yellow edge strips (visibility for partially sighted passengers)
  for (const z of [d.z0 - 0.012, d.z1 + 0.012]) M.add(box(0.008, d.y1 - FLOOR, 0.024), xf(side * (XW - 0.004), (FLOOR + d.y1) / 2, z), { color: COL.yellow, rough: 0.5 });
  M.add(box(0.008, 0.024, d.z1 - d.z0 + 0.048), xf(side * (XW - 0.004), d.y1 + 0.012, d.zc), { color: COL.yellow, rough: 0.5 });
  // threshold: floor into the portal, tread plate and the printed warning strip
  M.add(face([x0, FLOOR, d.z0], [x1, FLOOR, d.z0], [x1, FLOOR, d.z1], [x0, FLOOR, d.z1], 0, 1, 0), null, { ...ALU, rough: 0.55, surf: SURF.GRILLE, aux: 0, ao: 0.85 });
  const cx = side * (XW - 0.065);
  M.add(decal([cx, FLOOR + 0.003, d.zc], [0, 0, side], [side, 0, 0], d.z1 - d.z0 - 0.04, 0.085), null,
    { color: [0.85, 0.85, 0.85], rough: 0.6, surf: SURF.ATLAS, uvRect: atlas.rect('mind') });
}
