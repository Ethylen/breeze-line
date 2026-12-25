// Léman props: building shells. Walls are four quads whose windows, shutters, shop fronts and dormers are drawn by
// the FACADE surface (material.js), so a whole town costs a few dozen triangles per house.
import { C, T } from '../kit.js';
import { LS, FS, quad, tri } from './material.js';

/** Local frame of a footprint: lx across, lz along; returns world [x, z]. */
export function frame(x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
}

// wall between world points A -> B (xz), outward normal chosen away from (cx, cz)
function wall(b, A, B, cx, cz, y0, y1, u1, v0, v1, col, fx) {
  const mx = (A[0] + B[0]) / 2 - cx, mz = (A[1] + B[1]) / 2 - cz;
  // normal of quad (A,B,up) = (B-A) x up -> ( -(dz)*1 ... ) ; flip when it points inwards
  const dx = B[0] - A[0], dz = B[1] - A[1];
  const nx = -dz, nz = dx;                    // (dx,0,dz) x (0,1,0) = (-dz, 0, dx)
  if (nx * mx + nz * mz < 0) { const t = A; A = B; B = t; }
  quad(b, [A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], [0, v0], [u1, v0], [u1, v1], [0, v1], col, fx);
}

/**
 * Hipped / gabled roof on a w x d footprint (local), eaves at y, ridge height rh, overhang ov.
 * ridge: 0 = pyramid-ish hip, 1 = full gable. Ridge runs along the longer side unless `across`.
 */
export function roof(b, F, w, d, y, rh, ov, col, surf, o = {}) {
  const fx = [0, o.rough ?? 0.85, surf, 0];
  const alongZ = o.across ? w > d : d >= w;
  const L = (alongZ ? d : w) / 2 + ov, S = (alongZ ? w : d) / 2 + ov;       // half length along the ridge, half span
  const gable = o.gable ?? false;
  const r = gable ? L : Math.max(0, L - S * (o.hip ?? 1));                  // half ridge length
  const P = (a, c, yy) => { const [px, pz] = alongZ ? F(a, c) : F(c, a); return [px, yy, pz]; };   // a across, c along ridge
  const ye = y - ov * (rh / S) * 0.0;       // eaves stay at y (overhang is small)
  const sl = Math.hypot(S, rh);
  const e0 = P(-S, -L, ye), e1 = P(S, -L, ye), e2 = P(S, L, ye), e3 = P(-S, L, ye), r0 = P(0, -r, y + rh), r1 = P(0, r, y + rh);
  const q = (p0, p1, p2, p3, u0, u1, u2, u3) => {
    // orient upwards
    const ax = p1[0] - p0[0], az = p1[2] - p0[2], ay = p1[1] - p0[1], bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    const ny = az * bx - ax * bz;
    if (ny >= 0) quad(b, p0, p1, p2, p3, u0, u1, u2, u3, col, fx); else quad(b, p1, p0, p3, p2, u1, u0, u3, u2, col, fx);
    void ay; void by;
  };
  q(e3, e0, r0, r1, [0, 0], [2 * L, 0], [L + r, sl], [L - r, sl]);          // -S slope
  q(e1, e2, r1, r0, [0, 0], [2 * L, 0], [L + r, sl], [L - r, sl]);          // +S slope
  if (gable) {
    // gable walls in the wall colour, at the wall plane
    if (o.wallCol) {
      const wf = [0, 0.9, LS.STUCCO, 0], Sw = S - ov, Lw = L - ov, hy = rh * (Sw / S);
      for (const sgn of [-1, 1]) {
        const a = P(-Sw * sgn, Lw * sgn, y), c = P(Sw * sgn, Lw * sgn, y), t = P(0, Lw * sgn, y + hy);
        triUp(b, a, c, t, o.wallCol, wf, P(0, 0, y));
      }
    }
  } else {
    const hl = Math.hypot(L - r, rh);
    const t3 = (p0, p1, p2) => {
      const ax = p1[0] - p0[0], az = p1[2] - p0[2], bx = p2[0] - p0[0], bz = p2[2] - p0[2];
      if (az * bx - ax * bz >= 0) tri(b, p0, p1, p2, [0, 0], [2 * S, 0], [S, hl], col, fx); else tri(b, p1, p0, p2, [2 * S, 0], [0, 0], [S, hl], col, fx);
    };
    t3(e0, e1, r0); t3(e2, e3, r1);
  }
}
function triUp(b, a, c, t, col, fx, centre) {
  // outward = away from centre
  const ax = c[0] - a[0], ay = c[1] - a[1], az = c[2] - a[2], bx = t[0] - a[0], by = t[1] - a[1], bz = t[2] - a[2];
  const nx = ay * bz - az * by, nz = ax * by - ay * bx;
  const mx = (a[0] + c[0]) / 2 - centre[0], mz = (a[2] + c[2]) / 2 - centre[2];
  const w = Math.hypot(c[0] - a[0], c[2] - a[2]);
  if (nx * mx + nz * mz >= 0) tri(b, a, c, t, [0, 0], [w, 0], [w / 2, t[1] - a[1]], col, fx);
  else tri(b, c, a, t, [w, 0], [0, 0], [w / 2, t[1] - a[1]], col, fx);
}

const PLINTH = C(0x8a8478);
const CHIM = C(0xb9a58c);

/**
 * A building. o = { x, z, w, d, yaw, yBase, yBot, storeys, storeyH, bay, wall, style, seed, lit,
 *   roof: 'mansard' | 'hip' | 'gable' | 'flat', roofCol, roofH, slate, chimneys, detail, rng }
 * Returns the top y.
 */
export function addBuilding(b, o) {
  const { x, z, w, d, yaw = 0, yBase, yBot, storeys, storeyH = 3.1, bay = 2.7, wall: wc, style = FS.CITY, seed = 1, lit = 0.25 } = o;
  const F = frame(x, z, yaw);
  const H = storeys * storeyH + (style === FS.CITY ? 0.35 : 0.15);
  const fx = [Math.floor(seed) % 4000 + Math.min(0.99, lit * 0.99), 0.88, LS.FACADE, style];
  const c = [F(-w / 2, -d / 2), F(w / 2, -d / 2), F(w / 2, d / 2), F(-w / 2, d / 2)];
  const v0 = (yBot - yBase) / storeyH, v1 = H / storeyH;
  const nbw = Math.max(1, Math.round(w / bay)), nbd = Math.max(1, Math.round(d / bay));
  const skip = o.skipWalls || 0;                     // bit mask of walls hidden by a neighbour
  if (!(skip & 1)) wall(b, c[0], c[1], x, z, yBot, yBase + H, nbw, v0, v1, wc, fx);
  if (!(skip & 2)) wall(b, c[1], c[2], x, z, yBot, yBase + H, nbd, v0, v1, wc, fx);
  if (!(skip & 4)) wall(b, c[2], c[3], x, z, yBot, yBase + H, nbw, v0, v1, wc, fx);
  if (!(skip & 8)) wall(b, c[3], c[0], x, z, yBot, yBase + H, nbd, v0, v1, wc, fx);
  const yE = yBase + H;
  let top = yE;
  const rng = o.rng;
  if (o.roof === 'mansard') {
    const mh = o.roofH ?? 2.7, inset = 1.25, ov = 0.22;
    const zinc = o.slate || C(0x565c66);
    const mfx = [fx[0], 0.5, LS.FACADE, FS.MANSARD];
    const e = [F(-w / 2 - ov, -d / 2 - ov), F(w / 2 + ov, -d / 2 - ov), F(w / 2 + ov, d / 2 + ov), F(-w / 2 - ov, d / 2 + ov)];
    const t = [F(-w / 2 + inset, -d / 2 + inset), F(w / 2 - inset, -d / 2 + inset), F(w / 2 - inset, d / 2 - inset), F(-w / 2 + inset, d / 2 - inset)];
    const nb = [nbw, nbd, nbw, nbd];
    const skipR = o.skipRoof ?? skip;                // mansard slopes hidden by a (taller) neighbour
    for (let i = 0; i < 4; i++) {
      if (skipR & (1 << i)) continue;
      let A = e[i], B = e[(i + 1) % 4], At = t[i], Bt = t[(i + 1) % 4];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      if (-dz * ((A[0] + B[0]) / 2 - x) + dx * ((A[1] + B[1]) / 2 - z) < 0) { let q = A; A = B; B = q; q = At; At = Bt; Bt = q; }
      quad(b, [A[0], yE, A[1]], [B[0], yE, B[1]], [Bt[0], yE + mh, Bt[1]], [At[0], yE + mh, At[1]], [0, 0], [nb[i], 0], [nb[i] - 0.25, 1], [0.25, 1], zinc, mfx);
    }
    roof(b, F, w - 2 * inset, d - 2 * inset, yE + mh, 0.9, 0.05, zinc, LS.SLATE, { rough: 0.5 });
    top = yE + mh + 0.9;
  } else if (o.roof === 'flat') {
    const p = c.map((q) => [q[0], yE + 0.02, q[1]]);
    const f2 = [0, 0.9, LS.ASPHALT, 0], col = C(0x55524c);
    const ax = p[1][0] - p[0][0], az = p[1][2] - p[0][2], bx = p[3][0] - p[0][0], bz = p[3][2] - p[0][2];
    if (az * bx - ax * bz >= 0) quad(b, p[0], p[1], p[2], p[3], [0, 0], [w, 0], [w, d], [0, d], col, f2); else quad(b, p[1], p[0], p[3], p[2], [w, 0], [0, 0], [0, d], [w, d], col, f2);
    top = yE + 0.4;
  } else if (o.roof === 'none' || !o.roofCol) {
    top = yE;
  } else {
    const rh = o.roofH ?? Math.min(w, d) * 0.42;
    const gable = o.roof === 'gable';
    roof(b, F, w, d, yE, rh, o.eaves ?? 0.55, o.roofCol, o.roofSurf ?? LS.TILES, { gable, wallCol: wc, hip: o.hip ?? 1, across: o.across, rough: o.roofRough });
    top = yE + rh;
  }
  // chimneys
  const nCh = o.chimneys || 0;
  for (let i = 0; i < nCh && rng; i++) {
    const along = o.across ? w > d : d >= w;
    const big = o.roof === 'mansard';
    const Lr = (along ? d : w) / 2, Sr = (along ? w : d) / 2;
    // stay on the ridge (hipped roofs fall away towards their ends)
    const ridge = big ? Lr - 2.2 : o.roof === 'gable' ? Lr - 0.6 : Math.max(0, Lr - Sr * (o.hip ?? 1) - 0.3);
    const a = (rng() - 0.5) * 2 * ridge * 0.9, side = rng() < 0.5 ? -1 : 1;
    const cx = side * Sr * 2 * (big ? 0.2 : 0.1);
    const [px, pz] = along ? F(cx, a) : F(a, cx);
    const rhh = big ? 0 : top - yE;
    const ch = big ? 1.9 : 1.5, cy = big ? yE + (o.roofH ?? 2.7) - 0.2 : top - rhh * 0.2 - 0.75;
    b.box(big ? 0.55 : 0.5, ch, big ? 1.5 : 0.7, T(px, cy + ch / 2, pz, yaw + (along ? 0 : Math.PI / 2)), { color: big ? CHIM : wc, surf: big ? LS.BRICK : LS.STUCCO, rough: 0.9 });
  }
  void PLINTH;
  return top;
}
