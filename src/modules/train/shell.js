// Body shell of one car: outer skin (paint), inner lining, window reveals, glass, cab nose,
// door leaves, floor and end walls. Everything follows TRAIN (src/core/trainspec.js).
//
// The shell is a grid: one axis runs around the cross-section (rows of constant height on each
// side), the other along the car (or, on a cab, around the nose). Windows and doors are real holes:
// grid lines are placed exactly on the opening edges and the cells inside are simply not emitted.
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { offsetGrid, gridNormals } from './geo.js';
import { PART, LAMP } from './materials.js';

const HW = TRAIN.halfWidth;            // 1.43
const SKIRT_Y = TRAIN.skirtY;          // 0.42
const CANT_Y = TRAIN.cantRailY;        // 3.18
const ROOF_Y = TRAIN.roofY;            // 3.74
const ROOF_N = 2.6;                    // superellipse exponent of the roof curve
const WALL_T = 0.078;                  // outer skin -> my inner face (the interior lining sits at 0.09)
const PANE_M = 0.05;                   // bonded glazing overlaps the structural opening by this much
const END = TRAIN.carLength / 2;       // 9.3
const NOSE_BACK = 2.4;                 // the nose grid covers this much of a cab car's end
const NOSE_PLAN_N = 4.5;               // plan-view squircle exponent of the cab front
const WS = TRAIN.windscreen;
const WS_M = 0.05;
export const ARCH_HALF = 1.85;         // wheel-arch cut-out half length around a bogie centre
export const ARCH_TOP = 0.90;
export const FLOOR_TOP = 0.965;        // my floor (the interior lays its own at 1.0)
export const FLOOR_BOTTOM = 0.90;

export const COLORS = {
  lining: [0.46, 0.45, 0.42],
  cabLining: [0.10, 0.10, 0.11],
  under: [0.030, 0.031, 0.034],
  rubber: [0.014, 0.014, 0.015],
  steel: [0.55, 0.55, 0.54],
  anth: [0.040, 0.043, 0.048],
};

// ---- cross-section ----------------------------------------------------------------------------
/** Half width of the body at height y (outer skin). */
export function halfWidth(y) {
  if (y <= 1.0) { const t = Math.max(0, (y - SKIRT_Y) / (1.0 - SKIRT_Y)); return HW - 0.09 * (1 - t) * (1 - t); }
  if (y <= CANT_Y) return HW;
  const v = Math.min(1, (y - CANT_Y) / (ROOF_Y - CANT_Y));
  return HW * Math.pow(Math.max(0, 1 - Math.pow(v, ROOF_N)), 1 / ROOF_N);
}
/** Outward 2D normal of the cross-section at height y on the +X side. */
function sectionNormal(y) {
  if (y < 1.0 - 1e-6) { const t = (y - SKIRT_Y) / (1.0 - SKIRT_Y); const dx = 0.18 * (1 - t), dy = 1.0 - SKIRT_Y; const l = Math.hypot(dx, dy); return [dy / l, -dx / l]; }
  if (y <= CANT_Y + 1e-6) return [1, 0];
  const x = halfWidth(y), v = (y - CANT_Y) / (ROOF_Y - CANT_Y);
  const gx = Math.pow(x / HW, ROOF_N - 1) / HW, gy = Math.pow(v, ROOF_N - 1) / (ROOF_Y - CANT_Y);
  const l = Math.hypot(gx, gy) || 1;
  return [gx / l, gy / l];
}

/** Heights of the grid rows on one side, bottom to crown. They include every opening edge. */
export function sectionRows(level) {
  const ys = new Set();
  const add = (...v) => v.forEach((y) => ys.add(Math.round(y * 1e5) / 1e5));
  add(SKIRT_Y, 0.52, 0.62, 0.69, 0.75, 0.81, ARCH_TOP, 1.0);
  add(1.39, 1.45, 1.51, WS.y0 - 0.06, WS.y0, WS.y0 + 0.06);
  add(TRAIN.sillY - PANE_M, TRAIN.sillY, TRAIN.sillY + 0.05, TRAIN.sillY + 0.1);                 // saloon + cab sills
  add(TRAIN.headY - 0.06, TRAIN.headY - 0.06 + PANE_M, TRAIN.headY, TRAIN.headY + PANE_M);      // cab + saloon heads
  add(TRAIN.doorTopY, WS.y1 + 0.06, CANT_Y);
  // roof: uniform in the superellipse angle, plus the rows that round the cab's roof cap creases
  const nRoof = level >= 2 ? 14 : level === 1 ? 11 : 8;
  for (let i = 1; i <= nRoof; i++) {
    const th = (i / nRoof) * Math.PI / 2;
    add(i === nRoof ? ROOF_Y : CANT_Y + (ROOF_Y - CANT_Y) * Math.pow(Math.sin(th), 2 / ROOF_N));
  }
  add(3.44, 3.50, 3.56);
  const list = [...ys].sort((a, b) => a - b);
  // drop roof rows that ended up closer than 8 mm to a special row
  const out = [];
  for (const y of list) { if (out.length && y - out[out.length - 1] < 0.008 && y > CANT_Y + 0.01 && y < ROOF_Y - 1e-6) continue; out.push(y); }
  return out;
}

// ---- cab nose ---------------------------------------------------------------------------------
const NOSE_PTS = TRAIN.noseProfile.map(([d, y]) => [y, d]);   // (height, distance from the car end)
function noseD0(y) {
  if (y <= NOSE_PTS[0][0]) return NOSE_PTS[0][1];
  for (let i = 1; i < NOSE_PTS.length; i++) {
    if (y <= NOSE_PTS[i][0]) { const [y0, d0] = NOSE_PTS[i - 1], [y1, d1] = NOSE_PTS[i]; return d0 + (d1 - d0) * (y - y0) / (y1 - y0); }
  }
  return NOSE_PTS[NOSE_PTS.length - 1][1];
}
/** Distance of the cab front from the car end at height y (the spec profile with softened creases). */
export function noseD(y) {
  const h = 0.06;
  let s = 0;
  for (let i = -3; i <= 3; i++) s += noseD0(Math.min(ROOF_Y, Math.max(SKIRT_Y, y + (i / 3) * h)));
  s /= 7;
  const fade = Math.min(1, Math.max(0, (ROOF_Y - y) / 0.08));
  return noseD0(y) + (s - noseD0(y)) * fade;
}
const noseL = (y) => Math.min(TRAIN.noseLength - noseD(y), 1.0);
/** Point of the nose contour at height y. u <= 0: straight body side (metres back from the corner start); 0..PI/2: the squircle corner to the centre line. */
function nosePoint(y, u) {
  const d = noseD(y), L = noseL(y), xs = halfWidth(y);
  if (u <= 0) return { x: xs, dist: d + L - u };
  const e = 2 / NOSE_PLAN_N;
  return { x: xs * Math.pow(Math.max(0, Math.cos(u)), e), dist: d + L * (1 - Math.pow(Math.sin(u), e)) };
}
function noseUofDist(y, D) {
  const d = noseD(y), L = noseL(y);
  if (D >= d + L) return -(D - d - L);
  return Math.asin(Math.pow(Math.min(1, Math.max(0, 1 - (D - d) / Math.max(L, 1e-6))), NOSE_PLAN_N / 2));
}
function noseUofX(y, X) {
  const xs = halfWidth(y);
  if (X >= xs) return 0;
  return Math.acos(Math.pow(X / xs, NOSE_PLAN_N / 2));
}
/**
 * A point on the cab front surface for placing fittings: at height y and lateral offset x (car-local,
 * measured for a FRONT cab; mirror z for the rear). Returns { x, y, dist, n: [nx, ny, nDist] } where
 * nDist is the normal component pointing out of the front.
 */
export function noseSurface(y, x) {
  const ax = Math.abs(x), sx = x < 0 ? -1 : 1;
  const u = noseUofX(y, ax);
  const p = nosePoint(y, u);
  const e = 0.01;
  const pu = nosePoint(y, Math.min(Math.PI / 2, u + e)), pd = nosePoint(y, Math.max(0, u - e));
  const py = nosePoint(y + e, noseUofX(y + e, ax)), pb = nosePoint(y - e, noseUofX(y - e, ax));
  // tangents in (x, y, front) space, front = -dist
  const tu = new THREE.Vector3(pu.x - pd.x, 0, -(pu.dist - pd.dist));
  const ty = new THREE.Vector3(py.x - pb.x, 2 * e, -(py.dist - pb.dist));
  const n = new THREE.Vector3().crossVectors(ty, tu).normalize();
  if (n.z < 0) n.negate();
  return { x: p.x * sx, y, dist: p.dist, n: [n.x * sx, n.y, n.z] };
}

// ------------------------------------------------------------------------------------------------
const near = (a, b) => Math.abs(a - b) < 1e-4;
function indexOf(list, v) {
  for (let i = 0; i < list.length; i++) if (near(list[i], v)) return i;
  throw new Error('train shell: grid line not found at ' + v);
}

/**
 * Emit a panel with holes.
 *   P        outer grid (points with normals), rows x cols
 *   Q        inner grid (same topology)
 *   holes    [{ r0, r1, c0, c1, margin, kind, ... }] vertex-index bounds of the OUTER hole; margin 1 = glazed
 *            (pane fills the outer hole, the lining opens one cell further in), margin 0 = door-like
 */
function emitPanel(B, P, Q, holes, st) {
  const { paint, detail, glass } = B;
  const inOuter = (r, c) => holes.some((h) => r >= h.r0 && r < h.r1 && c >= h.c0 && c < h.c1);
  const inInner = (r, c) => holes.some((h) => r >= h.r0 + h.margin && r < h.r1 - h.margin && c >= h.c0 + h.margin && c < h.c1 - h.margin);
  // outer skin
  paint.with({ color: [st.paintCode || 0, 0, 0], part: st.part || 0, weight: st.part ? 1 : 0 }, () => paint.grid(P, { hole: inOuter }));
  // inner lining (split so that different row bands can have different colours)
  for (const band of st.inner) {
    detail.with({ color: band.color, rough: band.rough ?? 0.75, metal: 0, emis: band.emis ?? 0, lamp: LAMP.INTERIOR, part: st.part || 0, weight: st.part ? 1 : 0 },
      () => detail.grid(Q, { hole: (r, c) => inInner(r, c) || !band.rows(r), flip: true }));
  }
  const tmp = new THREE.Vector3(), cen = new THREE.Vector3(), nrm = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const emitFacing = (b, pts, target) => {
    // flat quad oriented so that it faces `target`
    cen.set(0, 0, 0); for (const p of pts) cen.add(tmp.set(p[0], p[1], p[2])); cen.multiplyScalar(0.25);
    e1.set(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]); e2.set(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1], pts[3][2] - pts[0][2]);
    nrm.crossVectors(e1, e2);
    if (nrm.lengthSq() < 1e-14) { e1.set(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1], pts[2][2] - pts[1][2]); e2.set(pts[3][0] - pts[1][0], pts[3][1] - pts[1][1], pts[3][2] - pts[1][2]); nrm.crossVectors(e1, e2); }
    if (nrm.dot(tmp.copy(target).sub(cen)) >= 0) b.quad(pts[0], pts[1], pts[2], pts[3]); else b.quad(pts[0], pts[3], pts[2], pts[1]);
  };
  for (const h of holes) {
    // centre of the hole, half way through the wall
    const pa = P[h.r0][h.c0], pb = P[h.r1][h.c1], qa = Q[h.r0][h.c0], qb = Q[h.r1][h.c1];
    const target = new THREE.Vector3((pa.x + pb.x + qa.x + qb.x) / 4, (pa.y + pb.y + qa.y + qb.y) / 4, (pa.z + pb.z + qa.z + qb.z) / 4);
    if (h.kind === 'arch') target.y -= 0.6;
    const revealStyle = { color: h.revealColor || COLORS.lining, rough: 0.7, metal: 0, emis: h.revealEmis ?? 0, lamp: LAMP.INTERIOR, part: st.part || 0, weight: st.part ? 1 : 0 };
    if (h.margin === 1) {
      // reveal: the ring of cells between pane edge (on the skin, just behind the glass) and opening edge (lining)
      const G = 0.012;
      const pick = (r, c) => {
        const onInner = r >= h.r0 + 1 && r <= h.r1 - 1 && c >= h.c0 + 1 && c <= h.c1 - 1;
        const p = onInner ? Q[r][c] : P[r][c];
        return onInner ? [p.x, p.y, p.z] : [p.x - P[r][c].nx * G, p.y - P[r][c].ny * G, p.z - P[r][c].nz * G];
      };
      detail.with(revealStyle, () => {
        for (let r = h.r0; r < h.r1; r++) for (let c = h.c0; c < h.c1; c++) {
          if (r >= h.r0 + 1 && r < h.r1 - 1 && c >= h.c0 + 1 && c < h.c1 - 1) continue;
          emitFacing(detail, [pick(r, c), pick(r, c + 1), pick(r + 1, c + 1), pick(r + 1, c)], target);
        }
      });
      // the pane itself
      const g = h.glass;
      glass.with({ color: [g.halfW, g.halfH, g.radius], rough: g.kind, metal: g.seed[0], emis: g.seed[1], lamp: 0, part: st.part || 0, weight: st.part ? 1 : 0 },
        () => glass.grid(P, { r0: h.r0, r1: h.r1, c0: h.c0, c1: h.c1, uv: (r, c, p) => g.uv(p) }));
    } else {
      // jambs straight through the wall
      detail.with({ ...revealStyle, color: h.revealColor || COLORS.anth, rough: 0.55, emis: 0 }, () => {
        const edge = (r, c, r2, c2) => emitFacing(detail, [[P[r][c].x, P[r][c].y, P[r][c].z], [P[r2][c2].x, P[r2][c2].y, P[r2][c2].z], [Q[r2][c2].x, Q[r2][c2].y, Q[r2][c2].z], [Q[r][c].x, Q[r][c].y, Q[r][c].z]], target);
        for (let c = h.c0; c < h.c1; c++) { if (!h.openR0) edge(h.r0, c, h.r0, c + 1); if (!h.openR1) edge(h.r1, c, h.r1, c + 1); }
        for (let r = h.r0; r < h.r1; r++) { edge(r, h.c0, r + 1, h.c0); edge(r, h.c1, r + 1, h.c1); }
      });
    }
  }
}

let paneCounter = 0;
const paneSeed = (rng) => [rng(), rng()];

// ------------------------------------------------------------------------------------------------
/**
 * Build the shell of car `car` into the three builders B = { paint, detail, glass }.
 * Returns placement info used by the fittings (detail.js).
 */
export function buildShell(B, car, opts) {
  const { level, rng } = opts;
  const { paint, detail } = B;
  const rowsY = sectionRows(level);
  const R = rowsY.length - 1;                       // crown row index
  const frontCab = TRAIN.hasCab(car, 1), rearCab = TRAIN.hasCab(car, -1);
  const zA = rearCab ? -END + NOSE_BACK : -END, zB = frontCab ? END - NOSE_BACK : END;
  const windows = TRAIN.windows(car), doors = TRAIN.doors();
  const bogieZ = [-TRAIN.bogieOffset, TRAIN.bogieOffset];
  const rowY = (k) => rowsY[k <= R ? k : 2 * R - k];
  const yIdx = (y) => indexOf(rowsY, y);

  // ---- regular body ----------------------------------------------------------------------------
  const zsSet = new Set();
  const addZ = (z) => { if (z > zA + 1e-4 && z < zB - 1e-4) zsSet.add(Math.round(z * 1e5) / 1e5); };
  const bodyWindows = windows.filter((w) => w.kind === 'saloon');
  for (const w of bodyWindows) [w.z0 - PANE_M, w.z0, w.z1, w.z1 + PANE_M].forEach(addZ);
  for (const d of doors) [d.z0, d.z1].forEach(addZ);
  for (const zb of bogieZ) [zb - ARCH_HALF, zb + ARCH_HALF].forEach(addZ);
  const zs = [zA, ...[...zsSet].sort((a, b) => a - b), zB];
  const zIdx = (z) => indexOf(zs, z);

  // P[k][c]: k around the section (0..R on +X bottom->crown, R..2R on -X crown->bottom), c along z
  const P = [];
  for (let k = 0; k <= 2 * R; k++) {
    const y = rowY(k), side = k <= R ? 1 : -1;
    const x = k === R ? 0 : halfWidth(y) * side;
    const n = k === R ? [0, 1] : sectionNormal(y);
    P.push(zs.map((z) => ({ x, y, z, nx: n[0] * side, ny: n[1], nz: 0 })));
  }
  const Q = offsetGrid(P, WALL_T);
  const holes = [];
  const sideRows = (side, ya, yb) => {
    // vertex-row bounds [r0, r1] of the band ya..yb on a side
    const a = yIdx(ya), b = yIdx(yb);
    return side > 0 ? [a, b] : [2 * R - b, 2 * R - a];
  };
  for (const side of [1, -1]) {
    for (const w of bodyWindows) {
      const [r0, r1] = sideRows(side, w.y0 - PANE_M, w.y1 + PANE_M);
      const zc = (w.z0 + w.z1) / 2, yc = (w.y0 + w.y1) / 2;
      holes.push({
        r0, r1, c0: zIdx(w.z0 - PANE_M), c1: zIdx(w.z1 + PANE_M), margin: 1, kind: 'window', revealEmis: 0.10,
        glass: { halfW: (w.z1 - w.z0) / 2 - 0.012, halfH: (w.y1 - w.y0) / 2 - 0.012, radius: 0.085, kind: 0, seed: paneSeed(rng), uv: (p) => [-side * (p.z - zc), p.y - yc] },
      });
    }
    for (const d of doors) {
      const [r0, r1] = sideRows(side, d.y0, d.y1);
      holes.push({ r0, r1, c0: zIdx(d.z0), c1: zIdx(d.z1), margin: 0, kind: 'door', revealColor: COLORS.anth });
    }
    for (const zb of bogieZ) {
      const z0 = Math.max(zA, zb - ARCH_HALF), z1 = Math.min(zB, zb + ARCH_HALF);
      const [r0, r1] = sideRows(side, SKIRT_Y, ARCH_TOP);
      holes.push({ r0, r1, c0: zIdx(z0), c1: zIdx(z1), margin: 0, kind: 'arch', revealColor: COLORS.under, openR0: side > 0, openR1: side < 0 });
    }
  }
  const floorRow = yIdx(1.0);
  const aboveFloor = (r) => { const kr = r < R ? r : 2 * R - 1 - r; return kr >= floorRow; };
  emitPanel(B, P, Q, holes, {
    inner: [
      { color: COLORS.lining, emis: 0.10, rows: aboveFloor },
      { color: COLORS.under, emis: 0, rough: 0.8, rows: (r) => !aboveFloor(r) },
    ],
  });
  // bottom lip of the skirt (thickness of the valance), outside the wheel arches
  detail.with({ color: COLORS.under, rough: 0.7 }, () => {
    for (const k of [0, 2 * R]) for (let c = 0; c < zs.length - 1; c++) {
      const zm = (zs[c] + zs[c + 1]) / 2;
      if (bogieZ.some((zb) => Math.abs(zm - zb) < ARCH_HALF)) continue;
      const a = P[k][c], b = P[k][c + 1], qa = Q[k][c], qb = Q[k][c + 1];
      const pts = [[a.x, a.y, a.z], [b.x, b.y, b.z], [qb.x, qb.y, qb.z], [qa.x, qa.y, qa.z]];
      if (k === 0) detail.quad(pts[0], pts[3], pts[2], pts[1]); else detail.quad(pts[0], pts[1], pts[2], pts[3]);
    }
  });

  // ---- floor (regular part) -------------------------------------------------------------------------
  const fx = HW - WALL_T - 0.002;
  detail.with({ color: [0.07, 0.07, 0.075], rough: 0.8, emis: 0.06, lamp: LAMP.INTERIOR }, () => detail.quad([-fx, FLOOR_TOP, zB], [fx, FLOOR_TOP, zB], [fx, FLOOR_TOP, zA], [-fx, FLOOR_TOP, zA]));
  detail.with({ color: COLORS.under, rough: 0.85 }, () => detail.quad([-fx, FLOOR_BOTTOM, zA], [fx, FLOOR_BOTTOM, zA], [fx, FLOOR_BOTTOM, zB], [-fx, FLOOR_BOTTOM, zB]));

  // ---- ends ------------------------------------------------------------------------------------------
  const noseInfo = {};
  for (const sgn of [1, -1]) {
    if (TRAIN.hasCab(car, sgn)) noseInfo[sgn] = buildNose(B, car, sgn, rowsY, opts);
    else buildEndWall(B, sgn, rowsY);
  }

  // ---- doors ------------------------------------------------------------------------------------------
  for (const side of [1, -1]) for (const d of doors) buildDoor(B, d, side, opts);

  return { rowsY, zA, zB, noseInfo };
}

// ------------------------------------------------------------------------------------------------
function buildNose(B, car, sgn, rowsY, opts) {
  const { level, rng } = opts;
  const { detail } = B;
  const R = rowsY.length - 1;
  const zEnd = sgn * END;
  // column plan for one half (side -> centre): breakpoints and the number of segments up to the next one
  const seg = level >= 2 ? [1, 1, 2, 1, 7, 1, 5] : level === 1 ? [1, 1, 2, 1, 5, 1, 4] : [1, 1, 1, 1, 4, 1, 3];
  const breaks = (y) => [-(NOSE_BACK - noseD(y) - noseL(y)), noseUofDist(y, 2.20), noseUofDist(y, 2.15), noseUofDist(y, 1.25), noseUofDist(y, 1.20), noseUofX(y, WS.halfWidth + WS_M), noseUofX(y, WS.halfWidth), Math.PI / 2];
  const yFreeze = WS.y1 + 0.06;
  const bz = breaks(yFreeze);
  const frac = bz.map((u) => (u - bz[0]) / (Math.PI / 2 - bz[0]));
  const colsHalf = seg.reduce((a, b) => a + b, 0);        // segments in one half
  const bIdx = [0]; for (const s of seg) bIdx.push(bIdx[bIdx.length - 1] + s);   // column index of each breakpoint (from the side)
  const C = 2 * colsHalf;                                  // last column index
  const P = [];
  for (let r = 0; r <= R; r++) {
    const y = rowsY[r];
    let br = breaks(y);
    if (y > yFreeze + 1e-6) br = frac.map((f) => br[0] + f * (Math.PI / 2 - br[0]));
    // enforce monotonic breakpoints (rows far from any opening may violate it slightly)
    for (let i = 1; i < br.length; i++) br[i] = Math.max(br[i], br[i - 1] + 1e-4);
    br[br.length - 1] = Math.PI / 2;
    for (let i = br.length - 2; i > 0; i--) br[i] = Math.min(br[i], br[i + 1] - 1e-4);
    const us = [];
    for (let i = 0; i < seg.length; i++) for (let j = 0; j < seg[i]; j++) us.push(br[i] + (br[i + 1] - br[i]) * j / seg[i]);
    us.push(Math.PI / 2);
    const row = new Array(C + 1);
    for (let i = 0; i <= colsHalf; i++) {
      const p = nosePoint(y, us[i]);
      const z = zEnd - sgn * p.dist;
      // column 0 = the +X side when looking along the row for a front cab; keep the same orientation for both ends
      row[i] = { x: p.x, y, z, nx: 0, ny: 0, nz: 0, dist: p.dist };
      row[C - i] = { x: -p.x, y, z, nx: 0, ny: 0, nz: 0, dist: p.dist };
    }
    row[colsHalf].x = 0;
    P.push(row);
  }
  gridNormals(P, (p) => [p.x * 0.7, (p.y - 2.1) * 0.5, sgn * Math.max(0, 2.6 - p.dist) * 0.6]);
  // exact side normals where the nose joins the regular body
  for (let r = 0; r <= R; r++) for (const c of [0, C]) {
    const n = r === R ? [0, 1] : sectionNormal(rowsY[r]); const s = c === 0 ? 1 : -1;
    P[r][c].nx = n[0] * s; P[r][c].ny = n[1]; P[r][c].nz = 0;
  }
  const Q = offsetGrid(P, WALL_T);
  const yIdx = (y) => indexOf(rowsY, y);
  const holes = [];
  // windscreen
  const wsLen = Math.hypot(WS.z1 - WS.z0, WS.y1 - WS.y0) / (WS.y1 - WS.y0);
  holes.push({
    r0: yIdx(WS.y0 - 0.06), r1: yIdx(WS.y1 + 0.06), c0: bIdx[5], c1: C - bIdx[5], margin: 1, kind: 'windscreen', revealColor: COLORS.rubber,
    glass: { halfW: WS.halfWidth - 0.02, halfH: (WS.y1 - WS.y0) / 2 * wsLen - 0.02, radius: 0.16, kind: 2, seed: [0.5, 0.5], uv: (p) => [sgn * p.x, (p.y - (WS.y0 + WS.y1) / 2) * wsLen] },
  });
  // cab side windows
  const cabWin = TRAIN.windows(car).find((w) => w.kind === 'cab' && Math.sign(w.z0 + w.z1) === sgn);
  if (cabWin) {
    const zc = (cabWin.z0 + cabWin.z1) / 2, yc = (cabWin.y0 + cabWin.y1) / 2;
    for (const side of [1, -1]) {
      const c0 = side > 0 ? bIdx[1] : C - bIdx[4], c1 = side > 0 ? bIdx[4] : C - bIdx[1];
      holes.push({
        r0: yIdx(cabWin.y0 - PANE_M), r1: yIdx(cabWin.y1 + PANE_M), c0, c1, margin: 1, kind: 'cabside', revealColor: COLORS.rubber,
        glass: { halfW: (cabWin.z1 - cabWin.z0) / 2 - 0.012, halfH: (cabWin.y1 - cabWin.y0) / 2 - 0.012, radius: 0.10, kind: 2, seed: paneSeed(rng), uv: (p) => [-side * (p.z - zc), p.y - yc] },
      });
    }
  }
  // wheel arches continue into the nose (the leading bogie sits under the cab)
  const archR1 = yIdx(ARCH_TOP);
  holes.push({ r0: 0, r1: archR1, c0: 0, c1: bIdx[4], margin: 0, kind: 'arch', revealColor: COLORS.under, openR0: true });
  holes.push({ r0: 0, r1: archR1, c0: C - bIdx[4], c1: C, margin: 0, kind: 'arch', revealColor: COLORS.under, openR0: true });

  const floorRow = yIdx(1.0);
  emitPanel(B, P, Q, holes, {
    inner: [
      { color: COLORS.cabLining, emis: 0.04, rows: (r) => r >= floorRow },
      { color: COLORS.under, emis: 0, rough: 0.8, rows: (r) => r < floorRow },
    ],
  });
  // floor inside the nose: fan from the back centre to the lining contour at floor height
  const zBack = zEnd - sgn * NOSE_BACK;
  const fanTop = [], fanBot = [];
  for (let c = 0; c <= C; c++) { const q = Q[floorRow][c]; fanTop.push([q.x, FLOOR_TOP, q.z]); fanBot.push([q.x, FLOOR_BOTTOM, q.z]); }
  detail.with({ color: [0.07, 0.07, 0.075], rough: 0.8, emis: 0.03, lamp: LAMP.INTERIOR }, () => {
    for (let c = 0; c < C; c++) { if (sgn > 0) detail.tri3([0, FLOOR_TOP, zBack], fanTop[c], fanTop[c + 1]); else detail.tri3([0, FLOOR_TOP, zBack], fanTop[c + 1], fanTop[c]); }
  });
  detail.with({ color: COLORS.under, rough: 0.85 }, () => {
    for (let c = 0; c < C; c++) { if (sgn > 0) detail.tri3([0, FLOOR_BOTTOM, zBack], fanBot[c + 1], fanBot[c]); else detail.tri3([0, FLOOR_BOTTOM, zBack], fanBot[c], fanBot[c + 1]); }
  });
  // close the underside of the nose valance (between the skirt bottom contour and the floor pan)
  detail.with({ color: COLORS.under, rough: 0.85 }, () => {
    for (let c = bIdx[4]; c < C - bIdx[4]; c++) {
      const a = P[0][c], b = P[0][c + 1];
      const pts = [[a.x, a.y, a.z], [b.x, b.y, b.z], [b.x * 0.9, FLOOR_BOTTOM, b.z - sgn * 0.25], [a.x * 0.9, FLOOR_BOTTOM, a.z - sgn * 0.25]];
      if (sgn > 0) detail.quad(pts[0], pts[3], pts[2], pts[1]); else detail.quad(pts[0], pts[1], pts[2], pts[3]);
    }
  });
  return { P, bIdx, C, R };
}

// ------------------------------------------------------------------------------------------------
export const GANGWAY = { halfW: 0.60, y0: 1.0, y1: 3.04 };

function buildEndWall(B, sgn, rowsY) {
  const { detail } = B;
  const R = rowsY.length - 1;
  const z = sgn * END;
  const G = GANGWAY;
  // outline: full section loop + the bottom edge
  const outline = [];
  for (let k = 0; k <= 2 * R; k++) { const y = rowsY[k <= R ? k : 2 * R - k]; outline.push([k === R ? 0 : halfWidth(y) * (k <= R ? 1 : -1), y]); }
  outline.push([-G.halfW, SKIRT_Y], [G.halfW, SKIRT_Y]);
  const clampPt = ([x, y]) => [Math.min(G.halfW, Math.max(-G.halfW, x)), Math.min(G.y1, Math.max(G.y0, y))];
  const ring = (zz, shrink, facing, style) => detail.with(style, () => {
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length];
      const ca = clampPt(a), cb = clampPt(b);
      const sa = [a[0] * shrink, a[1] === SKIRT_Y ? a[1] : a[1] - (1 - shrink) * (a[1] - 2.0)], sb = [b[0] * shrink, b[1] === SKIRT_Y ? b[1] : b[1] - (1 - shrink) * (b[1] - 2.0)];
      const pts = [[sa[0], sa[1], zz], [sb[0], sb[1], zz], [cb[0], cb[1], zz], [ca[0], ca[1], zz]];
      // outline runs counter-clockwise seen from +z
      if (facing > 0) detail.quad(pts[0], pts[1], pts[2], pts[3]); else detail.quad(pts[0], pts[3], pts[2], pts[1]);
    }
  });
  ring(z, 1.0, sgn, { color: COLORS.anth, rough: 0.6 });
  ring(z - sgn * 0.07, (HW - WALL_T) / HW, -sgn, { color: COLORS.lining, rough: 0.75, emis: 0.10, lamp: LAMP.INTERIOR });
  // portal through the end wall
  detail.with({ color: COLORS.steel, rough: 0.4, metal: 0.8 }, () => {
    const z0 = z, z1 = z - sgn * 0.07;
    const c = [[-G.halfW, G.y0], [G.halfW, G.y0], [G.halfW, G.y1], [-G.halfW, G.y1]];
    for (let i = 0; i < 4; i++) {
      const a = c[i], b = c[(i + 1) % 4];
      const pts = [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]];
      if (sgn > 0) detail.quad(pts[0], pts[3], pts[2], pts[1]); else detail.quad(pts[0], pts[1], pts[2], pts[3]);
    }
  });
}

// ------------------------------------------------------------------------------------------------
function buildDoor(B, d, side, opts) {
  const { rng, rects } = opts;
  const { detail } = B;
  const T = 0.042;                                  // leaf thickness
  const moving = side > 0;                           // platform side
  const y0 = d.y0 + 0.014, y1 = d.y1 - 0.010;
  const wy0 = 1.70, wy1 = 2.86, wm = 0.04, wh = 0.185;
  for (const leaf of [1, -1]) {
    const part = moving ? (leaf > 0 ? PART.DOOR_A : PART.DOOR_B) : 0;
    const za = leaf > 0 ? d.zc + 0.004 : d.z0 + 0.007, zb = leaf > 0 ? d.z1 - 0.007 : d.zc - 0.004;
    const zm = (za + zb) / 2;
    const ys = [y0, wy0 - wm, wy0, wy1, wy1 + wm, y1], zz = [za, zm - wh - wm, zm - wh, zm + wh, zm + wh + wm, zb];
    const P = ys.map((y) => zz.map((z) => ({ x: side * HW, y, z, nx: side, ny: 0, nz: 0 })));
    const Q = offsetGrid(P, T);
    emitPanel(B, P, Q, [{
      r0: 1, r1: 4, c0: 1, c1: 4, margin: 1, kind: 'doorwin', revealColor: COLORS.rubber,
      glass: { halfW: wh - 0.008, halfH: (wy1 - wy0) / 2 - 0.008, radius: 0.06, kind: 1, seed: paneSeed(rng), uv: (p) => [-side * (p.z - zm), p.y - (wy0 + wy1) / 2] },
    }], { paintCode: 1, part, inner: [{ color: [0.50, 0.50, 0.48], emis: 0.08, rough: 0.6, rows: () => true }] });
    // leaf edges (rubber profile) and the meeting-edge seal
    detail.with({ color: COLORS.rubber, rough: 0.8, part, weight: part ? 1 : 0 }, () => {
      const xo = side * HW, xi = side * (HW - T);
      const corners = [[za, y0], [zb, y0], [zb, y1], [za, y1]];
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4];
        const pts = [[xo, a[1], a[0]], [xo, b[1], b[0]], [xi, b[1], b[0]], [xi, a[1], a[0]]];
        if (side > 0) detail.quad(pts[0], pts[1], pts[2], pts[3]); else detail.quad(pts[0], pts[3], pts[2], pts[1]);
      }
      const zs = leaf > 0 ? za + 0.006 : zb - 0.006;
      detail.box(side * (HW - 0.012), (y0 + y1) / 2, zs, 0.034, y1 - y0, 0.014, 0.004);
    });
    // push button with an illuminated ring on the leading leaf
    if (leaf > 0) {
      const bz = za + 0.13, by = 1.36;
      detail.with({ color: COLORS.steel, rough: 0.35, metal: 0.9, part, weight: part ? 1 : 0 }, () => detail.cyl([side * (HW - 0.002), by, bz], [side * (HW + 0.012), by, bz], 0.052, 14, { capA: false }));
      detail.with({ color: [1, 1, 1], rough: 0.4, metal: 0, emis: 2.2, lamp: LAMP.BUTTON, part, weight: part ? 1 : 0 }, () => detail.label(side > 0 ? '+x' : '-x', side * (HW + 0.0135), by, bz, 0.078, 0.078, rects.button));
    }
  }
  // sliding step plate under the threshold
  const part = moving ? PART.STEP : 0;
  detail.with({ color: [0.62, 0.62, 0.60], rough: 0.5, metal: 0.6, part, weight: part ? 1 : 0 }, () => {
    detail.box(side * (HW - 0.115), 0.972, d.zc, 0.25, 0.028, 1.22, 0.004);
  });
  detail.with({ color: [1, 1, 1], rough: 0.6, metal: 0.3, part, weight: part ? 1 : 0 }, () => {
    const r = rects.hazard;
    detail.label('+y', side * (HW - 0.02), 0.9865, d.zc, 0.045, 1.2, [r[0], r[1], r[0] + (r[2] - r[0]) * 0.18, r[3]]);
  });
  // stainless threshold on the jamb
  detail.with({ color: COLORS.steel, rough: 0.3, metal: 0.9 }, () => detail.box(side * (HW - 0.05), 1.004, d.zc, 0.085, 0.012, 1.29, 0.003));
}
