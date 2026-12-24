// Architectural building blocks: walls with openings, windows, doors, shutters, mouldings, canal-tile
// roofs. Everything is authored in a FACADE FRAME: x to the right (seen from outside), y up,
// +z pointing out of the wall.
import { L, S, TILE } from './builder.js';

/** Sorted cut positions between a and b: the given edges plus subdivisions no longer than `cell`. */
function cuts(a, b, edges, cell) {
  const v = [a, b, ...edges.filter((e) => e > a + 1e-4 && e < b - 1e-4)].sort((p, q) => p - q);
  const out = [v[0]];
  for (let i = 1; i < v.length; i++) {
    if (v[i] - v[i - 1] < 1e-4) continue;
    const n = Math.max(1, Math.ceil((v[i] - v[i - 1]) / cell - 1e-6));
    for (let k = 1; k <= n; k++) out.push(v[i - 1] + (v[i] - v[i - 1]) * k / n);
  }
  return out;
}

/**
 * Wall panel in the facade plane (z = 0) from (x0, y0) to (x1, y1) with rectangular holes.
 * openings: [{ x0, x1, y0, y1, arch? }]. o.shade(x, y) -> tint multiplier (baked ambient occlusion).
 */
export function wall(b, x0, x1, y0, y1, st, openings = [], o = {}) {
  const cell = o.cell ?? 1.5;
  const sst = { ...st, uv0: st.uv0 || [b.rng(), b.rng()] };
  const xs = cuts(x0, x1, openings.flatMap((p) => [p.x0, p.x1]), cell);
  const ys = cuts(y0, y1, openings.flatMap((p) => [p.y0, p.y1]), cell);
  const sh = o.shade || (() => 1);
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    const xa = xs[i], xb = xs[i + 1], ya = ys[j], yb = ys[j + 1];
    const cx = (xa + xb) / 2, cy = (ya + yb) / 2;
    if (openings.some((p) => cx > p.x0 && cx < p.x1 && cy > p.y0 && cy < p.y1)) continue;
    b.quad([xa, ya, 0], [xb, ya, 0], [xb, yb, 0], [xa, yb, 0], sst, null, [sh(xa, ya), sh(xb, ya), sh(xb, yb), sh(xa, yb)]);
  }
  for (const p of openings) if (p.arch) archHead(b, p, sst, o);
  return sst;
}

/** Fill the wall between a semicircular arch (springing at p.y1, radius = half width) and the rectangle above it. */
function archHead(b, p, st, o) {
  const r = (p.x1 - p.x0) / 2, xc = (p.x0 + p.x1) / 2, ys = p.y1 - r, n = o.archSeg ?? 10;
  // the rectangular hole reaches up to p.y1 = crown; fill the two spandrels inside the hole
  for (let i = 0; i < n; i++) {
    const a0 = Math.PI * (i / n), a1 = Math.PI * ((i + 1) / n);
    const xa = xc - Math.cos(a0) * r, xb = xc - Math.cos(a1) * r, ya = ys + Math.sin(a0) * r, yb = ys + Math.sin(a1) * r;
    b.quad([xa, ya, 0], [xb, yb, 0], [xb, p.y1, 0], [xa, p.y1, 0], st);
    // intrados
    const d = p.depth ?? 0.3;
    b.quad([xa, ya, 0], [xa, ya, -d], [xb, yb, -d], [xb, yb, 0], st, null, [1, 0.6, 0.6, 1]);
  }
}

/** The four inner faces of a rectangular opening (jambs, soffit, sill) going `d` into the wall. */
export function reveal(b, p, d, st, o = {}) {
  const { x0, x1, y0, y1 } = p;
  const top = p.arch ? y1 - (x1 - x0) / 2 : y1;
  const t = [1, 0.55, 0.55, 1];
  b.quad([x0, y0, 0], [x0, y0, -d], [x0, top, -d], [x0, top, 0], st, null, t);
  b.quad([x1, y0, -d], [x1, y0, 0], [x1, top, 0], [x1, top, -d], st, null, [0.55, 1, 1, 0.55]);
  if (!p.arch) b.quad([x0, y1, 0], [x0, y1, -d], [x1, y1, -d], [x1, y1, 0], st, null, [0.8, 0.5, 0.5, 0.8]);
  if (o.sill !== false) b.quad([x0, y0, -d], [x0, y0, 0], [x1, y0, 0], [x1, y0, -d], o.sillSt || st, null, [0.6, 1, 1, 0.6]);
}

/** Moulding running along the facade x axis. profile: open path of [out, y] from the top down. */
export function mould(b, x0, x1, profile, st, o = {}) {
  b.push().rotateY(Math.PI / 2);
  b.extrude(profile.map(([out, y]) => [-out, y]), x0, x1, st, { closed: false, caps: '', ...o });
  b.pop();
}

/**
 * Stone surround of an opening: jambs, lintel (with keystone) and a projecting sill, standing `proud`
 * of the wall.
 */
export function surround(b, p, st, o = {}) {
  const w = o.w ?? 0.16, proud = o.proud ?? 0.03;
  const { x0, x1, y0, y1 } = p;
  b.box(x0 - w, y0, 0, x0, y1, proud, st, 'xXZ');
  b.box(x1, y0, 0, x1 + w, y1, proud, st, 'xXZ');
  b.box(x0 - w, y1, 0, x1 + w, y1 + w * 1.15, proud, st, 'xXyYZ');
  if (o.key !== false) { const xc = (x0 + x1) / 2; b.box(xc - w * 0.55, y1 - 0.01, 0, xc + w * 0.55, y1 + w * 1.4, proud + 0.02, { ...st, tint: st.tint.map((c) => c * 0.94) }, 'xXyYZ'); }
  if (o.sill !== false && y0 > 0.2) {
    b.box(x0 - w - 0.04, y0 - 0.09, 0, x1 + w + 0.04, y0, proud + 0.07, st, 'xXyYZ');
  }
}

/**
 * Timber window in an opening: frame, casement stiles, glazing bars and the pane (an atlas picture of
 * the lit room, or a dark reflective pane). depth = how far the window sits behind the wall face.
 */
export function windowUnit(b, p, o) {
  const { x0, x1, y0, y1 } = p;
  const d = o.depth ?? 0.2, f = o.frame ?? 0.055, z = -d;
  const wood = o.wood;
  // frame
  b.box(x0, y0, z, x0 + f, y1, z + 0.05, wood, 'XZ');
  b.box(x1 - f, y0, z, x1, y1, z + 0.05, wood, 'xZ');
  b.box(x0 + f, y1 - f, z, x1 - f, y1, z + 0.05, wood, 'yZ');
  b.box(x0 + f, y0, z, x1 - f, y0 + f * 1.3, z + 0.06, wood, 'YZ');
  // casement meeting stile + glazing bars
  const xc = (x0 + x1) / 2;
  if (o.stile !== false) b.box(xc - 0.04, y0 + f, z, xc + 0.04, y1 - f, z + 0.045, wood, 'xXZ');
  const bars = o.bars ?? 2;
  for (let i = 1; i <= bars; i++) {
    const y = y0 + (y1 - y0) * i / (bars + 1);
    b.box(x0 + f, y - 0.016, z, x1 - f, y + 0.016, z + 0.035, wood, 'yYZ');
  }
  // pane
  const lit = o.lit ?? 0;
  const pane = S(L.ATLAS, lit > 0 ? [1, 1, 1] : [0.9, 0.9, 0.9], { rough: lit > 0 ? 0.16 : 0.07, emis: lit, uv0: [0, 0] });
  b.quad([x0 + f, y0 + f, z + 0.012], [x1 - f, y0 + f, z + 0.012], [x1 - f, y1 - f, z + 0.012], [x0 + f, y1 - f, z + 0.012], pane, o.rect);
}

/**
 * Louvred shutters. state: 'open' (folded back against the wall), 'closed', 'ajar'.
 */
export function shutters(b, p, st, state = 'open') {
  const { x0, x1, y0, y1 } = p;
  const w = (x1 - x0) / 2, t = 0.035;
  const slat = { ...st, rot: true, ts: 0.42 };
  const leaf = (xa, xb, za, ang, hingeX) => {
    b.push().translate(hingeX, 0, za);
    if (ang) b.rotateY(ang);
    const a = Math.min(xa, xb) - hingeX, c = Math.max(xa, xb) - hingeX, sw = 0.05;
    const dark = { ...st, tint: st.tint.map((v) => v * 0.42) }, fr = { ...st, tint: st.tint.map((v) => v * 1.05), ts: 0.9 };
    // backing + frame (stiles, three rails) + tilted louvre slats in the two panels
    b.box(a, y0 + 0.01, 0, c, y1 - 0.01, t * 0.5, dark, 'xXyYzZ');
    b.box(a, y0 + 0.01, t * 0.5, a + sw, y1 - 0.01, t + 0.01, fr, 'xXyYZ');
    b.box(c - sw, y0 + 0.01, t * 0.5, c, y1 - 0.01, t + 0.01, fr, 'xXyYZ');
    const ym = (y0 + y1) / 2, rails = [[y0 + 0.01, y0 + 0.09], [ym - 0.035, ym + 0.035], [y1 - 0.09, y1 - 0.01]];
    for (const [ya, yb] of rails) b.box(a + sw, ya, t * 0.5, c - sw, yb, t + 0.01, fr, 'yYZ');
    for (let k = 0; k < 2; k++) {
      const ya = rails[k][1], yb = rails[k + 1][0], n = Math.max(1, Math.round((yb - ya) / 0.052)), dy = (yb - ya) / n;
      for (let i = 0; i < n; i++) {
        const y = ya + i * dy;
        b.quad([a + sw, y, t + 0.006], [c - sw, y, t + 0.006], [c - sw, y + dy * 1.05, t * 0.5 + 0.002], [a + sw, y + dy * 1.05, t * 0.5 + 0.002], slat, null, [1.05, 1.05, 0.5, 0.5]);
      }
    }
    b.pop();
  };
  if (state === 'closed') {
    leaf(x0, x0 + w - 0.004, -0.07, 0, x0); leaf(x1 - w + 0.004, x1, -0.07, 0, x1);
  } else if (state === 'ajar') {
    leaf(x0, x0 + w, -0.02, -1.05, x0); leaf(x1 - w, x1, -0.02, 1.05, x1);
  } else {
    leaf(x0 - w, x0, 0.025, 0.06, x0); leaf(x1, x1 + w, 0.025, -0.06, x1);
  }
}

/** Double timber door with glazed upper panels and an optional fanlight. */
export function doorUnit(b, p, o) {
  const { x0, x1, y0, y1 } = p;
  const d = o.depth ?? 0.22, z = -d, f = 0.07, wood = o.wood;
  const fan = o.fan ?? 0;                               // fanlight height
  const yd = y1 - fan;
  b.box(x0, y0, z, x0 + f, y1, z + 0.06, wood, 'XZ');
  b.box(x1 - f, y0, z, x1, y1, z + 0.06, wood, 'xZ');
  b.box(x0 + f, y1 - f, z, x1 - f, y1, z + 0.06, wood, 'yZ');
  const lit = o.lit ?? 0;
  const pane = S(L.ATLAS, [1, 1, 1], { rough: 0.12, emis: lit, uv0: [0, 0] });
  if (fan > 0) {
    b.box(x0 + f, yd - 0.07, z, x1 - f, yd, z + 0.06, wood, 'yYZ');
    b.quad([x0 + f, yd, z + 0.01], [x1 - f, yd, z + 0.01], [x1 - f, y1 - f, z + 0.01], [x0 + f, y1 - f, z + 0.01], pane, o.fanRect || o.rect);
    const xc = (x0 + x1) / 2;
    b.box(xc - 0.02, yd, z, xc + 0.02, y1 - f, z + 0.035, wood, 'xXZ');
  }
  const leaves = o.leaves ?? 2, lw = (x1 - x0 - 2 * f) / leaves;
  const board = { ...wood, ts: 0.9 };
  for (let i = 0; i < leaves; i++) {
    const a = x0 + f + i * lw, c = a + lw;
    const open = o.open && i === (o.openLeaf ?? 0);
    b.push().translate(i === 0 ? a : c, 0, z + 0.01);
    if (open) b.rotateY(i === 0 ? 1.25 : -1.25);
    const xa = i === 0 ? 0 : -lw, xb = xa + lw;
    b.box(xa + 0.004, y0 + 0.01, 0, xb - 0.004, yd - 0.07, 0.045, board, 'xXYzZ');
    // raised panels and glazing
    const gl = o.glazed ?? 0.5;                          // fraction of the leaf height that is glazed
    const yg = y0 + (yd - y0) * (1 - gl);
    const m = 0.11;
    const proud = { ...wood, tint: wood.tint.map((v) => v * 0.9) };
    b.box(xa + m, y0 + 0.16, 0.045, xb - m, yg - 0.1, 0.06, proud, 'xXyYZ');
    if (gl > 0) {
      b.quad([xa + m, yg, 0.047], [xb - m, yg, 0.047], [xb - m, yd - 0.2, 0.047], [xa + m, yd - 0.2, 0.047], pane, o.rect);
      b.box((xa + xb) / 2 - 0.012, yg, 0.045, (xa + xb) / 2 + 0.012, yd - 0.2, 0.058, wood, 'xXZ');
      b.box(xa + m, (yg + yd - 0.2) / 2 - 0.012, 0.045, xb - m, (yg + yd - 0.2) / 2 + 0.012, 0.058, wood, 'yYZ');
    }
    // handle + kick plate
    const brass = S(L.METAL, [0.75, 0.56, 0.24], { metal: 0.9, rough: 0.6 });
    const hx = i === 0 ? xb - 0.06 : xa + 0.06;
    b.box(hx - 0.015, y0 + 1.0, 0.045, hx + 0.015, y0 + 1.16, 0.085, brass, 'xXyYZ');
    b.box(xa + 0.02, y0 + 0.02, 0.045, xb - 0.02, y0 + 0.13, 0.05, S(L.METAL, [0.5, 0.42, 0.26], { metal: 0.8, rough: 0.9 }), 'YZ');
    b.pop();
  }
  // stone threshold
  if (o.step !== false) b.box(x0 - 0.1, y0 - 0.02, -d, x1 + 0.1, y0 + 0.035, 0.12, o.stepSt || S(L.CONCRETE, [1, 0.97, 0.9]), 'xXYZ');
}

/**
 * One slope of a canal-tile ("tuile canal") roof with real relief: convex cover tiles and concave pans.
 * Local frame: z runs along the eave (0..len), x runs horizontally from the eave (0) up to the ridge (run),
 * y rises from 0 to rise. o.topAt(z) / o.botAt(z) clip the slope for hips and valleys.
 */
export function tileSlope(b, len, run, rise, o = {}) {
  const st = o.st || S(L.ROOF, [1, 1, 1]);
  const bk = b.bucket(st.b || 'main');
  const pitch = o.pitch ?? 0.23;
  const n = Math.max(1, Math.round(len / pitch)), dz = len / n;
  const sl = Math.hypot(run, rise), sx = run / sl, sy = rise / sl;     // unit vector up the slope
  const nx = -sy, ny = sx;                                           // slope normal
  const hi = o.detail !== false;
  const coverW = dz * 0.56, panW = dz - coverW, hC = 0.062, hP = -0.022, lift = 0.02;
  // profile sections: [[zOffset, height], ...]
  const cover = hi ? [[0, 0], [0.16, 0.62], [0.5, 1], [0.84, 0.62], [1, 0]] : [[0, 0], [0.5, 1], [1, 0]];
  const pan = hi ? [[0, 0], [0.5, 1], [1, 0]] : [[0, 0], [1, 0]];
  const topAt = o.topAt || (() => run), botAt = o.botAt || (() => 0);
  const course = 0.37;
  const uo = Math.floor(b.rng() * 8), vo = b.rng();
  const emit = (z, h, pnz, pnh, x, u) => {
    // position on the slope at horizontal distance x, lifted h along the slope normal
    return b.vert(bk, st, x + nx * (h + lift), x * rise / run + ny * (h + lift), z, nx * pnh, ny * pnh, pnz, u, (x / sx / course) / 8 + vo);
  };
  const strip = (c, z0, w, hgt, prof, u0, u1) => {
    const idx = [];
    for (let k = 0; k < prof.length; k++) {
      const z = z0 + prof[k][0] * w, h = prof[k][1] * hgt;
      const pa = prof[Math.max(0, k - 1)], pb = prof[Math.min(prof.length - 1, k + 1)];
      const tz = (pb[0] - pa[0]) * w, th = (pb[1] - pa[1]) * hgt;
      const tl = Math.hypot(tz, th) || 1;
      const pnz = -th / tl, pnh = tz / tl;
      const u = (c + uo + u0 + (u1 - u0) * prof[k][0]) / 8;
      const xb = botAt(z), xt = topAt(z);
      if (xt - xb < 0.02) { idx.push(null); continue; }
      idx.push([emit(z, h, pnz, pnh, xb, u), emit(z, h, pnz, pnh, xt, u)]);
    }
    for (let k = 0; k < prof.length - 1; k++) {
      const p = idx[k], q = idx[k + 1];
      if (!p || !q) continue;
      b._tri(bk, p[0], q[0], q[1]); b._tri(bk, p[0], q[1], p[1]);
    }
  };
  const dark = { ...st, tint: [0.2, 0.17, 0.15] };
  for (let c = 0; c < n; c++) {
    const z0 = c * dz;
    strip(c, z0, coverW, hC, cover, 0.0, 0.5);
    strip(c, z0 + coverW, panW, hP, pan, 0.5, 1.0);
    // open tile ends at the eave: the dark mouth under each cover tile
    if (o.eaveCaps !== false && !o.botAt) {
      const zc = z0 + coverW / 2;
      const base = [nx * lift, ny * lift, zc];
      for (let k = 0; k < cover.length - 1; k++) {
        const za = z0 + cover[k][0] * coverW, zb = z0 + cover[k + 1][0] * coverW, ha = cover[k][1] * hC + lift, hb = cover[k + 1][1] * hC + lift;
        b.tri([nx * ha, ny * ha, za], base, [nx * hb, ny * hb, zb], dark, [[0, 0], [0, 0], [0, 0]]);
      }
    }
  }
}

/** Half-round ridge / hip tiles along a 3D polyline (current frame). */
export function ridgeLine(b, path, o = {}) {
  const st = { ...(o.st || S(L.ROOF, [0.96, 0.96, 0.96])), ts: 5.2, uv0: [0.012, b.rng()] };
  b.tube(path, o.r ?? 0.105, o.seg ?? 6, st, true);
}

/** Chimney stack with a cap and terracotta pots. Local frame: base centre at the origin. */
export function chimney(b, w, d, h, stucco, o = {}) {
  b.box(-w / 2, 0, -d / 2, w / 2, h, d / 2, { ...stucco, bot: 0.8 }, 'xXzZ');
  const cap = S(L.CONCRETE, [0.9, 0.86, 0.8]);
  b.box(-w / 2 - 0.05, h, -d / 2 - 0.05, w / 2 + 0.05, h + 0.09, d / 2 + 0.05, cap);
  const pot = S(L.ROOF, [0.9, 0.8, 0.72], { ts: 3 });
  const n = o.pots ?? 2;
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i / (n - 1) - 0.5) * (w - 0.34);
    b.lathe(x, 0, [[0.1, h + 0.09], [0.085, h + 0.36], [0.1, h + 0.38], [0.1, h + 0.42], [0.07, h + 0.42]], 8, pot);
    b.disc(x, h + 0.40, 0, 0.07, 8, { ...pot, tint: [0.05, 0.04, 0.04] });
  }
}

export { cuts, TILE };
