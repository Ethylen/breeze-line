// Canopies and shelters (station frame: x inland from the track centre, y above the platform, z along the line).
import { L, S } from './builder.js';
import { pendant, bench, picture } from './furniture.js';

/** Timber valance (lambrequin): pointed boards hanging below the line p0 -> p1 (same y). */
export function valance(b, p0, p1, h, st, o = {}) {
  const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  const n = Math.max(1, Math.round(len / (o.w ?? (b.low ? 0.32 : 0.16))));
  const y = p0[1];
  const dst = { ...st, double: true, ts: 0.6 };
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, tm = (t0 + t1) / 2, g = 0.006 / len;
    const a = [p0[0] + (p1[0] - p0[0]) * (t0 + g), 0, p0[2] + (p1[2] - p0[2]) * (t0 + g)];
    const c = [p0[0] + (p1[0] - p0[0]) * (t1 - g), 0, p0[2] + (p1[2] - p0[2]) * (t1 - g)];
    const m = [p0[0] + (p1[0] - p0[0]) * tm, 0, p0[2] + (p1[2] - p0[2]) * tm];
    const k = 0.9 + 0.2 * b.rng(), s = { ...dst, tint: st.tint.map((v) => v * k) };
    const hh = h * 0.72;
    b.quad([a[0], y - hh, a[2]], [c[0], y - hh, c[2]], [c[0], y, c[2]], [a[0], y, a[2]], s, null, [0.8, 0.8, 1, 1]);
    b.tri([a[0], y - hh, a[2]], [m[0], y - h, m[2]], [c[0], y - hh, c[2]], s, null, [0.8, 0.7, 0.8]);
  }
}

/** Slender cast-iron column from y = 0 to y = h at (x, z). */
export function ironColumn(b, x, z, h, st, o = {}) {
  const r = o.r ?? 0.055, seg = o.seg ?? 8;
  b.lathe(x, z, [[r * 2.3, 0], [r * 2.3, 0.08], [r * 1.6, 0.16], [r * 1.5, 0.5], [r * 1.75, 0.54], [r, 0.62], [r * 0.85, h - 0.3], [r * 1.3, h - 0.26], [r * 0.9, h - 0.2], [r * 1.9, h - 0.04], [r * 1.9, h]], seg,
    { ...st, bot: 0.7 }, { tints: [0.6, 0.7, 0.8, 0.9, 1, 1, 1, 1, 1, 1, 1] });
}

/** Quarter-circle ornamental bracket in the plane through (x, y, z) -> direction (dx, dz), reach r. */
function bracket(b, x, y, z, dx, dz, r, st) {
  const pts = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; pts.push([x + dx * (r - Math.cos(a) * r), y - r + Math.sin(a) * r, z + dz * (r - Math.cos(a) * r)]); }
  b.tube(pts, 0.016, 4, st);
  b.tube([[x, y, z], [x + dx * r, y, z + dz * r]], 0.012, 4, st);
}

/**
 * Lean-to "marquise" against a facade: wall line at x = xw, outer edge at x = xo, from za to zb.
 * k: { iron, zinc, boards, valance, yw, yo, cols (number of columns) }
 */
export function marquise(b, xw, xo, za, zb, k) {
  const { yw, yo } = k;
  const slope = (yw - yo) / (xw - xo), xcol = xo + 0.4, ycol = yo + (xcol - xo) * slope - 0.2;
  b.occluder(xo, za, xw, zb, yo - 0.1);
  const zincTop = { ...k.zinc, rot: true };
  const nz = Math.max(1, Math.round((zb - za) / 3));
  for (let i = 0; i < nz; i++) {
    const z0 = za + (zb - za) * i / nz, z1 = za + (zb - za) * (i + 1) / nz;
    b.quad([xo, yo, z1], [xw, yw, z1], [xw, yw, z0], [xo, yo, z0], zincTop);
    b.quad([xo, yo - 0.07, z0], [xw, yw - 0.07, z0], [xw, yw - 0.07, z1], [xo, yo - 0.07, z1], k.boards, null, [0.95, 0.7, 0.7, 0.95]);
  }
  // fascia boards on the three free edges
  const fas = { ...k.valance, double: true };
  b.quad([xo, yo - 0.16, za], [xo, yo - 0.16, zb], [xo, yo + 0.02, zb], [xo, yo + 0.02, za], fas);
  b.quad([xo, yo - 0.16, za], [xw, yw - 0.16, za], [xw, yw + 0.02, za], [xo, yo + 0.02, za], fas);
  b.quad([xo, yo - 0.16, zb], [xw, yw - 0.16, zb], [xw, yw + 0.02, zb], [xo, yo + 0.02, zb], fas);
  valance(b, [xo - 0.012, yo - 0.14, za], [xo - 0.012, yo - 0.14, zb], 0.3, k.valance);
  // gutter + downpipe
  b.tube([[xo - 0.07, yo - 0.03, za - 0.05], [xo - 0.07, yo - 0.05, zb + 0.05]], 0.06, 6, k.zinc, true);
  // rafters
  const nr = Math.round((zb - za) / 1.1);
  for (let i = 0; i <= nr; i++) {
    const z = za + 0.06 + (zb - za - 0.12) * i / nr;
    b.push().translate(xo, yo - 0.07, z).rotateZ(Math.atan(slope));
    b.box(0.05, -0.13, -0.03, (xw - xo) / Math.cos(Math.atan(slope)) - 0.02, 0, 0.03, k.boards, 'xyzZ');
    b.pop();
  }
  // beam on columns with brackets
  b.box(xcol - 0.05, ycol, za + 0.1, xcol + 0.05, ycol + 0.2, zb - 0.1, k.iron, 'xXyzZ');
  const nc = k.cols ?? 4;
  for (let i = 0; i < nc; i++) {
    const z = za + 0.45 + (zb - za - 0.9) * i / (nc - 1);
    ironColumn(b, xcol, z, ycol, k.iron);
    if (i > 0) bracket(b, xcol, ycol, z, 0, -1, 0.5, k.iron);
    if (i < nc - 1) bracket(b, xcol, ycol, z, 0, 1, 0.5, k.iron);
    bracket(b, xcol, ycol, z, 1, 0, 0.5, k.iron);
    if (i === 0) b.tube([[xo - 0.07, yo - 0.08, z + 0.2], [xcol - 0.1, yo - 0.3, z + 0.12], [xcol - 0.1, 0, z + 0.12]], 0.035, 5, k.zinc);
  }
  // pendants between the columns
  for (let i = 0; i < nc - 1; i++) {
    const z = za + 0.45 + (zb - za - 0.9) * (i + 0.5) / (nc - 1), x = (xw + xo) / 2 + 0.3;
    pendant(b, x, yo + (x - xo) * slope - 0.07, z, 0.55, k.iron, { power: 2.6 });
  }
}

/**
 * Free-standing butterfly canopy on a single row of columns (station B).
 * k: { xc, hw, ye (edge height), yc (valley height), za, zb, bay, iron, zinc, boards, valance }
 * Returns the column z positions.
 */
export function butterflyCanopy(b, k) {
  const { xc, hw, ye, yc, za, zb } = k;
  const n = Math.round((zb - za - 2.4) / k.bay), bay = (zb - za - 2.4) / n;
  const cols = [];
  b.occluder(xc - hw, za, xc + hw, zb, yc - 0.2);
  const zincTop = { ...k.zinc, rot: true };
  const th = 0.13;                                  // roof build-up
  const segs = Math.max(1, Math.round((zb - za) / 3));
  for (let i = 0; i < segs; i++) {
    const z0 = za + (zb - za) * i / segs, z1 = za + (zb - za) * (i + 1) / segs;
    for (const s of [-1, 1]) {
      const xe = xc + s * hw;
      // top (zinc) and boarded soffit; winding depends on the side
      if (s < 0) {
        b.quad([xe, ye, z1], [xc, yc, z1], [xc, yc, z0], [xe, ye, z0], zincTop);
        b.quad([xe, ye - th, z0], [xc, yc - th, z0], [xc, yc - th, z1], [xe, ye - th, z1], k.boards, null, [1, 0.72, 0.72, 1]);
      } else {
        b.quad([xc, yc, z1], [xe, ye, z1], [xe, ye, z0], [xc, yc, z0], zincTop);
        b.quad([xc, yc - th, z0], [xe, ye - th, z0], [xe, ye - th, z1], [xc, yc - th, z1], k.boards, null, [0.72, 1, 1, 0.72]);
      }
    }
  }
  const fas = { ...k.fascia, double: true };
  for (const s of [-1, 1]) {
    const xe = xc + s * hw;
    b.quad([xe, ye - th - 0.04, za], [xe, ye - th - 0.04, zb], [xe, ye + 0.03, zb], [xe, ye + 0.03, za], fas);
    valance(b, [xe + s * 0.012, ye - th - 0.02, za], [xe + s * 0.012, ye - th - 0.02, zb], 0.3, k.valance);
    for (const z of [za, zb]) b.quad([xe, ye - th - 0.04, z], [xc, yc - th - 0.04, z], [xc, yc + 0.03, z], [xe, ye + 0.03, z], fas);
  }
  // valley gutter beam along the column line
  b.box(xc - 0.09, yc - th - 0.24, za + 0.3, xc + 0.09, yc - th, zb - 0.3, k.iron, 'xXyzZ');
  for (let i = 0; i <= n; i++) {
    const z = za + 1.2 + i * bay;
    cols.push(z);
    const ytop = yc - th - 0.24;
    b.lathe(xc, z, [[0.2, 0], [0.2, 0.06], [0.13, 0.14], [0.115, 0.7], [0.14, 0.74], [0.085, 0.82], [0.075, ytop - 0.12], [0.13, ytop - 0.06], [0.13, ytop]], 10, { ...k.iron, bot: 0.7 }, { tints: [0.6, 0.7, 0.8, 0.9, 1, 1, 1, 1, 1] });
    for (const s of [-1, 1]) {
      // tapered cantilever arm under the soffit
      const slope = (ye - yc) / hw;
      b.push().translate(xc, yc - th, z);
      if (s < 0) b.scale(-1, 1, 1);
      b.rotateZ(Math.atan(slope));
      const Lr = hw / Math.cos(Math.atan(slope)) - 0.12;
      b.extrude([[0.05, -0.26], [Lr, -0.07], [Lr, 0], [0.05, 0]], -0.035, 0.035, k.iron, { caps: 'zZ' });
      b.pop();
      // curved brace
      const pts = [];
      for (let q = 0; q <= 6; q++) { const a = (q / 6) * Math.PI / 2; pts.push([xc + s * (0.08 + (1 - Math.cos(a)) * 1.25), ytop - 1.05 + Math.sin(a) * (0.95 + 1.25 * slope), z]); }
      b.tube(pts, 0.022, 5, k.iron);
    }
    // along-platform braces to the valley beam
    for (const s of [-1, 1]) {
      if ((s < 0 && i === 0) || (s > 0 && i === n)) continue;
      const pts = [];
      for (let q = 0; q <= 5; q++) { const a = (q / 5) * Math.PI / 2; pts.push([xc, ytop - 0.7 + Math.sin(a) * 0.7, z + s * (0.08 + (1 - Math.cos(a)) * 0.7)]); }
      b.tube(pts, 0.018, 4, k.iron);
    }
    if (i % 2 === 1) b.tube([[xc + 0.12, ytop, z + 0.14], [xc + 0.12, 0, z + 0.14]], 0.035, 5, k.zinc);   // downpipe
  }
  // purlin lines visible under the boards
  for (const s of [-1, 1]) for (const f of [0.36, 0.7, 0.97]) {
    const x = xc + s * hw * f, y = yc + (ye - yc) * f - th;
    b.box(x - 0.03, y - 0.07, za + 0.05, x + 0.03, y, zb - 0.05, k.boards, 'xXy');
  }
  return cols;
}

/**
 * Small three-sided waiting shelter, open towards the track (-x). Origin at the middle of the back wall
 * foot; w = length along z, d = depth.
 */
export function shelter(b, atlas, w, d, k) {
  const h0 = 2.25, h1 = 2.55, hz = w / 2;           // eave at the back, front edge higher (mono-pitch)
  b.occluder(-d - 0.3, -hz - 0.2, 0.18, hz + 0.2, h0, 0.5);
  const post = { ...k.frame, bot: 0.75 };
  for (const z of [-hz, 0, hz]) {
    b.box(-0.05, 0, z - 0.05, 0.05, h0, z + 0.05, post, 'xXzZ');
    b.box(-d - 0.05, 0, z - 0.05, -d + 0.05, h1, z + 0.05, post, 'xXzZ');
  }
  // boarded dado on the back and the ends, glazing above
  const board = { ...k.boards, rot: true, double: true };
  const glass = { b: 'glass', layer: 0, tint: [0.7, 0.82, 0.86], rough: 1, metal: 0, emis: 0 };
  b.box(-0.03, 0.06, -hz, 0.03, 0.95, hz, board, 'xX');
  b.quad([0, 0.95, -hz], [0, 0.95, hz], [0, h0 - 0.1, hz], [0, h0 - 0.1, -hz], glass);
  for (const z of [-hz, hz]) {
    b.box(-d, 0.06, z - 0.03, 0, 0.95, z + 0.03, board, 'zZ');
    b.quad([-d, 0.95, z], [0, 0.95, z], [0, h0 - 0.1, z], [-d, h1 - 0.1, z], glass);
    b.box(-d, 0.95, z - 0.035, 0, 1.0, z + 0.035, k.frame, 'yYzZ');
  }
  b.box(-0.04, 0.95, -hz, 0.04, 1.0, hz, k.frame, 'xXyY');
  b.box(-0.05, h0 - 0.1, -hz, 0.05, h0, hz, k.frame, 'xXy');
  b.box(-d - 0.05, h1 - 0.1, -hz, -d + 0.05, h1, hz, k.frame, 'xXy');
  // roof with a slight overhang
  const xa = -d - 0.3, xb = 0.18, ya = h1 + 0.035, yb = h0 - 0.02;
  b.quad([xa, ya, hz + 0.2], [xb, yb, hz + 0.2], [xb, yb, -hz - 0.2], [xa, ya, -hz - 0.2], { ...k.zinc, rot: true });
  b.quad([xa, ya - 0.05, -hz - 0.2], [xb, yb - 0.05, -hz - 0.2], [xb, yb - 0.05, hz + 0.2], [xa, ya - 0.05, hz + 0.2], k.boards, null, [1, 0.7, 0.7, 1]);
  const fas = { ...k.frame, double: true };
  b.quad([xa, ya - 0.12, -hz - 0.2], [xa, ya - 0.12, hz + 0.2], [xa, ya + 0.01, hz + 0.2], [xa, ya + 0.01, -hz - 0.2], fas);
  for (const z of [-hz - 0.2, hz + 0.2]) b.quad([xa, ya - 0.12, z], [xb, yb - 0.12, z], [xb, yb + 0.01, z], [xa, ya + 0.01, z], fas);
  // inside: bench, poster, light
  b.at(-0.42, 0, 0, 0, () => bench(b, k.boards, k.iron, Math.min(2.2, w - 1.2)));
  if (k.poster) picture(b, atlas, k.poster, -0.04, 1.5, hz * 0.55, 0.62, 0.88, { rough: 0.15 });
  pendant(b, -d * 0.5, h0 + 0.1, 0, 0.12, k.iron, { power: 1.6, range: 6, glow: 0.45 });
}
