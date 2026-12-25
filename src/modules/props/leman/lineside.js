// Léman props: what fills the strip between the railway and the first houses in the towns. Along every built-up
// stretch of the line, on both sides: a boundary wall or clipped hedge, a lineside street with a kerb, a pavement,
// parked cars and street lamps, then (where there is room) car parks, allotments and small gardens, and a row of
// lock-up garages beyond the 25 m strip that is kept free of anything large. Everything is low: on the lake side
// nothing rises above the sight line from the window seat, so the view of the lake stays open.
//
// The free strip is measured, not assumed: at every step along the line the builder scans outwards for ground that is
// urban, not water, not a station, not a landmark and not one of the footprints the towns recorded (L.footprints).
// Two builders, 'lineside' (ground surfaces) and 'lineside-things'; neither casts shadows (cars get a painted one).
import { makeRng } from '../../../core/noise.js';
import { C, T } from '../kit.js';
import { LS, quad } from './material.js';
import { foliage } from './hillside.js';

const SEG = 12;                                            // metres of line per step
const ASPHALT = C(0x4a4946), PAVE = C(0x8b8679), KERB = C(0x9a968c), GRAVEL = C(0x8f8676), SOIL = C(0x4e3f30);
const WALLS = [0x9a9384, 0xa39a86, 0xb5ac98, 0xc9c0aa].map((h) => C(h));
const HEDGE = [[0.035, 0.085, 0.03], [0.045, 0.10, 0.035], [0.03, 0.07, 0.035]];
const LAWN = [[0.085, 0.165, 0.045], [0.10, 0.18, 0.05], [0.075, 0.15, 0.05]];
const BEDS = [[0.07, 0.13, 0.04], [0.10, 0.15, 0.04], [0.05, 0.10, 0.045]];
const LEAF = [[0.05, 0.11, 0.035], [0.065, 0.12, 0.03], [0.04, 0.09, 0.04]];
const CARS = [0xd9d9d6, 0xb4b8bc, 0x8d9298, 0x3b3e42, 0x18191b, 0x1e2c44, 0x7a1a17, 0x2c4636, 0xc9c4b4, 0x5a6470].map((h) => C(h));
const SHADOW = [0.012, 0.013, 0.016];
const GLASS = [0.03, 0.04, 0.05], TYRE = [0.012, 0.012, 0.013], LAMP_POST = C(0x2a3330);
const GARAGE = [0xcfc8b6, 0xbdb6a6, 0xd8cdb4].map((h) => C(h)), DOORS = [0x6f7478, 0x7c5a3c, 0x4d5a52, 0x8a8f92].map((h) => C(h));
const SHED = C(0x6e5a44), SHED_ROOF = C(0x4a4f58);

const rectOut = (x, z, r, m) => Math.max(r.x0 - m - x, x - r.x1 - m, r.z0 - m - z, z - r.z1 - m);   // > 0 outside

export function buildLineside(L) {
  const { world, quality } = L.ctx;
  const low = quality.level === 0;
  const track = world.track;
  const g = L.solid('lineside'), b = L.solid('lineside-things');   // (neither casts shadows: the budget)
  const rng = makeRng(L.seed + 5151);
  const pick = (a) => a[(rng() * a.length) | 0];
  const cv = {};
  const foot = (L.footprints || []).map((f) => ({ ...f, c: Math.cos(f.yaw), s: Math.sin(f.yaw), r: Math.hypot(f.w, f.d) / 2 }));
  foot.sort((p, q) => p.z - q.z);
  const circles = [];
  for (const lm of world.landmarks) if (!lm.onWater) circles.push({ x: lm.x, z: lm.z, r: lm.r + 2.5 });
  const poi = world.poi;
  if (poi.horloge) circles.push({ x: poi.horloge.x, z: poi.horloge.z, r: 11 });
  if (poi.harbour) circles.push({ x: poi.harbour.x - 12, z: poi.harbour.z, r: 30 });
  const trees = (L.ctx.shared.vegetation && L.ctx.shared.vegetation.trees) || [];
  const zLo = (track.zMin ?? -890) + 30, zHi = (track.zMax ?? 1890) - 30;

  const _p = { x: 0, z: 0, tx: 0, tz: 0 };
  /** World xz at lateral distance l (+ = lake side) from the running line at track distance s. */
  const P = (s, l) => {
    const p = track.pointAt(s), t = track.tangentAt(s), h = Math.hypot(t.x, t.z) || 1;
    _p.tx = t.x / h; _p.tz = t.z / h;
    _p.x = p.x + _p.tz * l; _p.z = p.z - _p.tx * l;
    return _p;
  };
  const H = (x, z) => world.height(x, z);

  /** Is (x, z) open town ground? m = clearance in metres. */
  function free(x, z, m, urbanMin) {
    world.cover(x, z, cv);
    if (!(cv.town >= 0) || cv.urban < urbanMin) return false;
    if (world.shoreDist(x, z) < 9 || world.inletMask(x, z) > 0 || H(x, z) < 1.4) return false;
    for (const st of world.stations) {
      if (rectOut(x, z, st.yard, m + 3) < 0 || rectOut(x, z, st.pad, m + 1.5) < 0 || rectOut(x, z, st.platform, m + 3) < 0) return false;
    }
    for (const k of circles) if (Math.hypot(x - k.x, z - k.z) < k.r + m) return false;
    for (let i = 0; i < foot.length; i++) {
      const f = foot[i], dz = z - f.z;
      if (dz > f.r + m) continue;
      if (dz < -f.r - m - 40) break;                       // sorted by z; nothing has a radius over 40 m
      const dx = x - f.x, lx = dx * f.c - dz * f.s, lz = dx * f.s + dz * f.c;
      if (Math.abs(lx) < f.w / 2 + m && Math.abs(lz) < f.d / 2 + m) return false;
    }
    return true;
  }
  const treeNear = (x, z, r) => { for (const t of trees) if (Math.abs(t.z - z) < r + 3 && Math.hypot(t.x - x, t.z - z) < r + (t.r || 1.5)) return true; return false; };

  /** A ground surface following the terrain between laterals l0..l1 and track distances s0..s1. */
  function ground(s0, s1, l0, l1, col, surf, lift, nA = 2, nL = 1) {
    if (low) { nA = 1; nL = 1; }
    else if (nA * nL > 1) {                                // one quad is enough where the ground is a plane
      const q = [[s0, l0], [s1, l0], [s1, l1], [s0, l1], [(s0 + s1) / 2, (l0 + l1) / 2], [(s0 + s1) / 2, l0], [(s0 + s1) / 2, l1]].map(([s, l]) => { const p = P(s, l); return H(p.x, p.z); });
      if (Math.abs(q[4] - (q[0] + q[1] + q[2] + q[3]) / 4) < 0.04 && Math.abs(q[5] - (q[0] + q[1]) / 2) < 0.04 && Math.abs(q[6] - (q[2] + q[3]) / 2) < 0.04) { nA = 1; nL = 1; }
    }
    const fx = [0, 0.93, surf, 0];
    for (let i = 0; i < nA; i++) for (let j = 0; j < nL; j++) {
      const sa = s0 + (s1 - s0) * i / nA, sb = s0 + (s1 - s0) * (i + 1) / nA;
      const la = l0 + (l1 - l0) * j / nL, lb = l0 + (l1 - l0) * (j + 1) / nL;
      const c = [[sa, la], [sb, la], [sb, lb], [sa, lb]].map(([s, l]) => { const p = P(s, l); return [p.x, H(p.x, p.z), p.z]; });
      const pm = P((sa + sb) / 2, (la + lb) / 2);
      const up = Math.max(0, H(pm.x, pm.z) - (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4) + lift;   // stay above a bump
      for (const q of c) q[1] += up;
      const u = [[la, sa], [la, sb], [lb, sb], [lb, sa]];
      const ax = c[1][0] - c[0][0], az = c[1][2] - c[0][2], bx = c[3][0] - c[0][0], bz = c[3][2] - c[0][2];
      if (az * bx - ax * bz >= 0) quad(g, c[0], c[1], c[2], c[3], u[0], u[1], u[2], u[3], col, fx);
      else quad(g, c[1], c[0], c[3], c[2], u[1], u[0], u[3], u[2], col, fx);
    }
  }
  /** A quad whose normal is turned towards (hx, hy, hz). */
  function oq(bb, p0, p1, p2, p3, uw, uh, hx, hy, hz, col, fx) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    if ((ay * bz - az * by) * hx + (az * bx - ax * bz) * hy + (ax * by - ay * bx) * hz >= 0) quad(bb, p0, p1, p2, p3, [0, 0], [uw, 0], [uw, uh], [0, uh], col, fx);
    else quad(bb, p1, p0, p3, p2, [uw, 0], [0, 0], [0, uh], [uw, uh], col, fx);
  }
  /**
   * A long low wall, hedge or kerb along the line: centre lateral l, from s0 to s1, top h above the ground at both
   * ends (it follows the gradient). Two faces and a top; `caps` closes the ends (thick hedges).
   */
  function run(bb, s0, s1, l, w, h, o, sink = 0.25, caps = false) {
    if (low && (bb === g || behind)) return;               // phones: only the boundary along the railway
    if (low) caps = false;
    const col = o.color, fx = [0, o.rough ?? 0.9, o.surf, 0];
    const c = [];
    for (const s of [s0, s1]) {
      const m = P(s, l), y = H(m.x, m.z), tx = m.tx, tz = m.tz;
      for (const sd of [-1, 1]) { const q = P(s, l + sd * w / 2); c.push([q.x, y - sink, q.z], [q.x, y + h, q.z]); }
      c.push([tx, 0, tz]);
    }
    // c: 0,1 = start -side (bottom, top), 2,3 = start +side, 4 = tangent, 5,6 = end -side, 7,8 = end +side
    const len = Math.hypot(c[5][0] - c[0][0], c[5][2] - c[0][2]), tx = c[4][0], tz = c[4][2], ht = h + sink;
    const sl = l >= 0 ? 1 : -1;                              // which face looks at the railway
    if (bb !== g || sl > 0) oq(bb, c[0], c[5], c[6], c[1], len, ht, -tz, 0, tx, col, fx);
    if (bb !== g || sl < 0) oq(bb, c[2], c[7], c[8], c[3], len, ht, tz, 0, -tx, col, fx);
    if (bb === g) return;                                  // a kerb: only the face towards the street
    oq(bb, c[1], c[6], c[8], c[3], len, w, 0, 1, 0, col, fx);
    if (caps) { oq(bb, c[0], c[2], c[3], c[1], w, ht, -tx, 0, -tz, col, fx); oq(bb, c[5], c[7], c[8], c[6], w, ht, tx, 0, tz, col, fx); }
  }
  function car(s, l, turn) {
    const p = P(s, l), x = p.x, z = p.z;
    if (treeNear(x, z, 2.2)) return;
    const yaw = Math.atan2(p.tx, p.tz) + (turn ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.05 + (rng() < 0.5 ? Math.PI : 0);
    const van = rng() < 0.12, y = H(x, z) + 0.07, col = van ? CARS[(rng() * 3) | 0] : pick(CARS);   // vans are white or silver
    const len = van ? 4.9 : 3.9 + rng() * 0.6, wd = van ? 1.9 : 1.74, hb = van ? 0.95 : 0.56, hc = van ? 0.8 : 0.52;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const q = (lx, ly, lz) => [x + lx * c + lz * sn, y + ly, z - lx * sn + lz * c];
    const paint = { color: col, surf: LS.PAINT, rough: 0.32, metal: 0.35 };
    // wheels: the outer faces of one dark block per axle, and a contact shadow on the road
    if (!low) {
      const hw2 = wd / 2 + 0.015, tf2 = [0, 0.9, LS.PAINT, 0];
      for (const a of [-1, 1]) for (const sd of [-1, 1]) {
        const za = a * len * 0.31;
        oq(b, q(sd * hw2, 0, za - 0.31), q(sd * hw2, 0, za + 0.31), q(sd * hw2, 0.62, za + 0.31), q(sd * hw2, 0.62, za - 0.31), 0.6, 0.6, sd * c, 0, -sd * sn, TYRE, tf2);
      }
      const e = 0.35, sh = [[-wd / 2 - e, -len / 2 - e], [wd / 2 + e, -len / 2 - e], [wd / 2 + e, len / 2 + e], [-wd / 2 - e, len / 2 + e]].map(([lx, lz]) => { const v = q(lx, 0, lz); v[0] += 0.5; v[1] = H(v[0], v[2]) + 0.1; return v; });
      oq(g, sh[0], sh[1], sh[2], sh[3], 1, 1, 0, 1, 0, SHADOW, [0, 1, LS.PAINT, 0]);
    }
    const y0 = low ? 0.1 : 0.24, m = q(0, y0 + hb / 2, 0);
    b.box(wd, hb, len, T(m[0], m[1], m[2], yaw), paint);
    // the cabin: a tapered glasshouse under a roof panel in the body colour
    const yc = y0 + hb, zb = van ? -len / 2 + 0.05 : -len * 0.36, zf = van ? len * 0.2 : len * 0.2, hw = wd / 2 - 0.05;
    const tb = van ? 0.04 : 0.42, tf = van ? 0.5 : 0.6, ts = van ? 0.06 : 0.17;
    const B = [q(-hw, yc, zb), q(hw, yc, zb), q(hw, yc, zf), q(-hw, yc, zf)];
    const U = [q(-hw + ts, yc + hc, zb + tb), q(hw - ts, yc + hc, zb + tb), q(hw - ts, yc + hc, zf - tf), q(-hw + ts, yc + hc, zf - tf)];
    const gfx = van ? [0, 0.32, LS.PAINT, 0.35] : [0, 0.12, LS.GLASS, 0.2], gc = van ? col : GLASS;
    for (let i = 0; i < 4; i++) { const k = (i + 1) % 4; quad(b, B[k], B[i], U[i], U[k], [0, 0], [1, 0], [1, 1], [0, 1], gc, gfx); }
    quad(b, U[0], U[3], U[2], U[1], [0, 0], [0, 1], [1, 1], [1, 0], col, [0, 0.32, LS.PAINT, 0.35]);
    if (van && !low) { const w0 = q(-hw + 0.1, yc + 0.12, zf - 0.02), w1 = q(hw - 0.1, yc + 0.12, zf - 0.02), w2 = q(hw - 0.2, yc + hc - 0.08, zf - tf + 0.06), w3 = q(-hw + 0.2, yc + hc - 0.08, zf - tf + 0.06); quad(b, w1, w0, w3, w2, [0, 0], [1, 0], [1, 1], [0, 1], GLASS, [0, 0.12, LS.GLASS, 0.2]); }
  }
  function lamp(s, l, h) {
    const p = P(s, l), x = p.x, z = p.z, y = H(x, z);
    b.cyl(0.075, 0.05, h, 5, T(x, y - 0.1, z), { color: LAMP_POST, surf: LS.METAL, rough: 0.55, metal: 0.5, open: true });
    b.box(0.5, 0.12, 0.26, T(x, y + h - 0.02, z, Math.atan2(p.tx, p.tz) + Math.PI / 2), { color: C(0xffdcaa), surf: LS.WINDOW, emis: 3.0, rough: 0.3 });
    L.glow.halo(x, y + h - 0.1, z, 1.3, [0.5, 0.38, 0.2]);
    if (!low) L.glow.pool(x, y + 0.3, z, 5.5, [0.16, 0.115, 0.055]);
  }
  /** Lock-ups: a long flat-roofed block, doors towards the line. sg = side. */
  function garages(s0, s1, l, sg) {
    const sm = (s0 + s1) / 2, p = P(sm, l), x = p.x, z = p.z, tx = p.tx, tz = p.tz;
    const len = s1 - s0, dep = 5.4, ht = 2.5;
    let y0 = Infinity, y1 = -Infinity;
    for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = P(sm + a * len / 2, l + c * dep / 2); const h = H(q.x, q.z); y0 = Math.min(y0, h); y1 = Math.max(y1, h); }
    if (y1 - y0 > 1.6 || treeNear(x, z, len / 2)) return false;
    const yaw = Math.atan2(tx, tz), wc = pick(GARAGE);
    b.box(dep, y1 + ht - y0 + 0.4, len, T(x, (y1 + ht + y0 - 0.4) / 2, z, yaw), { color: wc, surf: LS.STUCCO, rough: 0.9 });
    b.box(dep + 0.3, 0.14, len + 0.3, T(x, y1 + ht + 0.07, z, yaw), { color: SHED_ROOF, surf: LS.ASPHALT, rough: 0.9 });
    const n = Math.max(2, Math.floor(len / 2.9)), dc = pick(DOORS), lf = l - sg * (dep / 2 + 0.03);
    for (let i = 0; i < n; i++) {
      const sa = s0 + (i + 0.12) * len / n, sb = s0 + (i + 0.88) * len / n;
      const A = P(sa, lf), a0 = [A.x, y1 + 0.05, A.z], a1 = [A.x, y1 + 2.1, A.z];
      const B = P(sb, lf), b0 = [B.x, y1 + 0.05, B.z], b1 = [B.x, y1 + 2.1, B.z];
      if (sg > 0) quad(b, a0, b0, b1, a1, [0, 0], [2.2, 0], [2.2, 2.05], [0, 2.05], dc, [0, 0.6, LS.PLANKS, 0.2]);
      else quad(b, b0, a0, a1, b1, [0, 0], [2.2, 0], [2.2, 2.05], [0, 2.05], dc, [0, 0.6, LS.PLANKS, 0.2]);
    }
    return true;
  }

  let behind = false;                                      // true while building what lies behind the pavement
  const eyeTop = (s) => track.pointAt(s).y + 1.75;         // nothing on the lake side may rise above this near the line

  for (const sg of [1, -1]) {
    const lStart = sg > 0 ? 6.5 : 10.2;                    // lake side: beyond the cess; land side: beyond the masts
    const sA = track.sAtZ(Math.max(zLo, world.rideZ.z0 - 40)), sB = track.sAtZ(Math.min(zHi, world.rideZ.z1 + 130));
    let runKind = 0, runLeft = 0, idx = 0;
    for (let s = sA; s + SEG <= sB; s += SEG, idx++) {
      const s0 = s, s1 = s + SEG, sm = s + SEG / 2;
      behind = false;
      const r = [rng(), rng(), rng(), rng(), rng(), rng(), rng(), rng()];       // fixed draw per step
      if (runLeft-- <= 0) { runKind = (r[0] * 4) | 0; runLeft = 2 + ((r[1] * 4) | 0); }
      if (world.bridge && s1 > world.bridge.s0 - 25 && s0 < world.bridge.s1 + 25) continue;
      const zm = track.pointAt(sm).z;
      const seen = zm > world.rideZ.z0 + 150 && zm < world.rideZ.z1 + 10;        // what the ride passes
      // the free strip: first open lateral dA, last contiguous dB
      let dA = -1, dB = -1;
      for (let d = lStart; d <= 62; d += 1.5) {
        let ok = true;
        for (const sx of [s0 - 0.5, sm, s1 + 0.5]) { const p = P(sx, sg * d); if (!free(p.x, p.z, 0.9, d < lStart + 6 ? 0.5 : 0.42)) { ok = false; break; } }
        if (ok) { if (dA < 0) dA = d; dB = d; } else if (dA >= 0) break; else if (d > lStart + 26) break;
      }
      if (dA < 0) continue;
      const width = dB - dA;
      if (width < 3) continue;
      const pe = P(sm, sg * dA), ye = H(pe.x, pe.z), pf = P(sm, sg * Math.min(dB, dA + 8)), yf = H(pf.x, pf.z);
      if (Math.abs(yf - ye) > 2.2) continue;                                     // a bank: leave it alone
      const L1 = (d) => sg * (dA + d);
      const hedgeC = HEDGE[(r[2] * HEDGE.length) | 0], wallC = WALLS[(r[3] * WALLS.length) | 0];
      const capH = sg > 0 ? Math.max(0.5, eyeTop(sm) - ye) : 9;

      let dG;                                              // where the gardens may start (from dA)
      if (width >= 9.3) {
        // boundary towards the railway, street, kerb, pavement
        if (runKind < 2 || sg > 0) run(b, s0, s1, L1(0.35), 0.32, Math.min(0.55, capH), { color: wallC, surf: LS.STONE, rough: 0.92 });   // (lake side: always the low wall)
        else run(b, s0, s1, L1(0.45), 0.7, Math.min(0.8, capH), { color: hedgeC, surf: LS.LEAF, rough: 0.95 }, 0.25, true);
        ground(s0, s1, L1(1.3), L1(6.9), ASPHALT, LS.ASPHALT, 0.07, 2);
        run(g, s0, s1, L1(7.0), 0.2, 0.2, { color: KERB, surf: LS.STONE, rough: 0.9 }, 0.1);
        ground(s0, s1, L1(7.1), L1(8.7), PAVE, LS.ASPHALT, 0.2, 2);
        for (let k = 0; k < 2; k++) if (r[4 + k] < (!seen ? (low ? 0 : 0.2) : low ? 0.3 : 0.45)) car(s0 + 3.2 + k * 5.6, L1(5.95), false);
        if (idx % (low ? 6 : 3) === 0) lamp(s0 + 0.3, L1(7.55), sg > 0 ? Math.min(5.2, capH + 2.6) : 5.6);
        dG = 9.1;
      } else if (width >= 6) {
        // a service lane with cars parked along its far side
        const w = Math.min(width - 0.3, 5.2);
        ground(s0, s1, L1(0.4), L1(0.4 + w), ASPHALT, LS.ASPHALT, 0.07, 2);
        for (let k = 0; k < 2; k++) if (r[4 + k] < (!seen ? (low ? 0 : 0.2) : low ? 0.28 : 0.45)) car(s0 + 3.2 + k * 5.6, L1(0.4 + w - 1.05), false);
        if (idx % (low ? 6 : 3) === 0) lamp(s0 + 0.3, L1(0.4 + w - 0.15), sg > 0 ? Math.min(5.2, capH + 2.6) : 5.6);
        continue;
      } else {
        // a footpath behind a hedge or a low wall
        if (runKind < 2) run(b, s0, s1, L1(0.45), 0.7, Math.min(0.8, capH), { color: hedgeC, surf: LS.LEAF, rough: 0.95 }, 0.25, true);
        else run(b, s0, s1, L1(0.35), 0.32, Math.min(0.55, capH), { color: wallC, surf: LS.STONE, rough: 0.92 });
        ground(s0, s1, L1(1.2), L1(Math.min(width - 0.2, 3.4)), GRAVEL, LS.ASPHALT, 0.07, 2);
        if (idx % 4 === 0 && !low) lamp(s0 + 0.3, L1(1.05), sg > 0 ? Math.min(3.8, capH + 1.6) : 4.2);
        continue;
      }

      // ---- behind the pavement -----------------------------------------------------------------------------------
      behind = true;
      const room = Math.min(width - 0.6, dG + 17) - dG;
      if (room < 5) continue;
      const pg = P(sm, L1(dG + room)), yg = H(pg.x, pg.z), pg0 = P(sm, L1(dG)), yg0 = H(pg0.x, pg0.z);
      if (Math.abs(yg - yg0) > 2.6) continue;
      const g0 = s0 + 0.5, g1 = s1 - 0.5;
      // lock-up garages beyond the 25 m strip, behind whatever lies in front
      let back = room;
      const lG = Math.max(dA + dG + 6, 26.5 + 2.7);
      if (r[6] < 0.5 && dA + dG + room >= lG + 3.2 && !(low && r[6] > 0.25)) {
        if (garages(g0, g1, sg * lG, sg)) {
          back = lG - 2.7 - dA - dG;
          ground(g0, g1, L1(dG), L1(dG + back), ASPHALT, LS.ASPHALT, 0.08, 2, 2);
          if (r[7] < 0.6) car(g0 + 2.5 + r[5] * 5, L1(dG + back - 2.9), true);
          continue;
        }
      }
      const kind = runKind;
      if (kind === 0 && room >= 6.5) {
        // a small car park
        const dep = Math.min(room, 11.5);
        ground(g0, g1, L1(dG), L1(dG + dep), ASPHALT, LS.ASPHALT, 0.08, 2, 2);
        const n = low ? 2 : 4;
        for (let k = 0; k < n; k++) if (rng() < (seen ? 0.5 : 0.35)) car(g0 + 1.6 + k * (SEG - 3.2) / (n - 1 || 1), L1(dG + 2.9), true);
        if (dep >= 11 && !low) for (let k = 0; k < 4; k++) if (rng() < 0.35) car(g0 + 1.6 + k * (SEG - 3.2) / 3, L1(dG + dep - 2.7), true);
        run(b, g0, g1, L1(dG + dep + 0.4), 0.7, Math.min(0.9, capH), { color: hedgeC, surf: LS.LEAF, rough: 0.95 }, 0.25, true);
      } else if (kind === 1 || kind === 0) {
        // allotments: a hedge, beds in rows, a tool shed at the back where that is allowed
        const dep = Math.min(room, 13);
        run(b, g0, g1, L1(dG + 0.4), 0.7, Math.min(0.85, capH), { color: hedgeC, surf: LS.LEAF, rough: 0.95 }, 0.25, true);
        ground(g0, g1, L1(dG + 0.8), L1(dG + dep), LAWN[(r[4] * LAWN.length) | 0], LS.LAWN, 0.07, 2, 2);
        if (!low) {
          const nb = 3 + ((r[5] * 3) | 0);
          for (let k = 0; k < nb; k++) {
            const sa = g0 + 0.8 + k * (SEG - 2.6) / nb, sb = sa + (SEG - 2.6) / nb - 0.7;
            ground(sa, sb, L1(dG + 1.8), L1(dG + dep - 1.4), k % 2 ? SOIL : BEDS[(rng() * BEDS.length) | 0], k % 2 ? LS.ASPHALT : LS.LEAF, 0.13, 1, 2);
          }
          const lS = dA + dG + dep - 1.6;
          if (lS > 26.3 && r[7] < 0.7) {
            const p = P(g0 + 2 + r[6] * 7, sg * lS), y = H(p.x, p.z), yaw = Math.atan2(p.tx, p.tz);
            b.box(2.4, 2.3, 3.0, T(p.x, y + 0.95, p.z, yaw), { color: SHED, surf: LS.PLANKS, rough: 0.9 });
            b.box(2.8, 0.1, 3.4, T(p.x, y + 2.15, p.z, yaw, 0, 0.12), { color: SHED_ROOF, surf: LS.SLATE, rough: 0.7 });
          }
        }
      } else {
        // a garden: wall or hedge to the street, lawn, shrubs, a small tree kept under the sight line
        const dep = Math.min(room, 12);
        if (kind === 2) run(b, g0, g1, L1(dG + 0.35), 0.3, Math.min(1.1, capH), { color: wallC, surf: LS.STUCCO, rough: 0.9 });
        else run(b, g0, g1, L1(dG + 0.45), 0.8, Math.min(1.2, capH), { color: hedgeC, surf: LS.LEAF, rough: 0.95 }, 0.25, true);
        ground(g0, g1, L1(dG + 0.8), L1(dG + dep), LAWN[(r[4] * LAWN.length) | 0], LS.LAWN, 0.07, 2, 2);
        const n = low ? 1 : 3;
        for (let k = 0; k < n; k++) {
          const p = P(g0 + 1.5 + rng() * (SEG - 4), L1(dG + 2 + rng() * (dep - 3.5))), x = p.x, z = p.z, y = H(x, z), q = rng();
          const top = sg > 0 ? Math.max(1.0, Math.min(eyeTop(sm) + 0.9 - y, 4.2)) : 5.5;
          if (q < 0.4 && top > 2.6 && !low) {
            // a small garden tree: two overlapping lumps on a short trunk (an irregular crown, not a ball)
            const lc = pick(LEAF), rr = 1.1 + q * 1.8, a2 = rng() * 6.28;
            b.cyl(0.13, 0.09, top * 0.5, 5, T(x, y - 0.1, z), { color: C(0x4c4033), surf: LS.PLANKS, rough: 0.95, open: true });
            foliage(b, x, y + top * 0.36, z, rr, top * 0.64, rng() * 6.28, lc, false);
            foliage(b, x + Math.sin(a2) * rr * 0.55, y + top * 0.3, z + Math.cos(a2) * rr * 0.55, rr * 0.72, top * 0.5, rng() * 6.28, [lc[0] * 0.85, lc[1] * 0.85, lc[2] * 0.85], false);
          } else foliage(b, x, y - 0.1, z, 0.8 + q * 0.8, Math.min(top, 1.0 + q * 1.1), rng() * 6.28, q < 0.7 ? hedgeC : pick(LEAF), false);
        }
      }
    }
  }
}
