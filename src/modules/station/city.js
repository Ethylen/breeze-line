// Building blocks of the LÉMAN city stations (Lausanne, Genève). Station frame as everywhere in this module:
// x = metres from our track centre line (+x = lake side), y = metres above the platform top, z = world z.
// Nothing in here is used by the coast route.
import { L, S } from './builder.js';
import { picture, pendant, globe, lampLight, bench } from './furniture.js';
import { wall, reveal, mould, windowUnit } from './parts.js';
import { valance } from './canopy.js';

export const EDGE = 1.62;            // platform edge from a track centre (world.PLATFORM_EDGE_OFFSET)
export const DROP = 1.58;            // platform top -> a little below the yard (formation) level
export const RAIL_Y = -0.76;         // top of rail in the station frame (world.PLATFORM_HEIGHT)
const YARD_Y = -1.51;                // formation level (rail - 0.75)

export const G = (layer, tint, o = {}) => S(layer, tint, { b: 'ground', ...o });
export const mul = (st, k) => ({ ...st, tint: st.tint.map((c) => c * k) });
/** sRGB hex -> linear RGB triple (palette colours of route.theme). */
export function lin(hex, k = 1) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => { v /= 255; return (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)) * k; };
  return [f(n >> 16), f((n >> 8) & 255), f(n & 255)];
}
/** Palette colour as a tint for a texture layer whose mean albedo is roughly `mean` (keeps the hue, tames the value). */
export const hue = (hex, gain = 1, mean = 0.5) => lin(hex).map((c) => Math.min(2.2, c * gain / mean));

// ---- shadow stand-ins -----------------------------------------------------------------------------
// Detail built inside b.noCast() casts no shadow; a plain box with the same hull, in the invisible 'caster' bucket,
// casts for it. (uv0 is set so that these primitives draw no random numbers.) Nothing on the low tier: no shadows.
const CAST = { b: 'caster', layer: 0, tint: [0, 0, 0], rough: 1, metal: 0, emis: 0, uv0: [0, 0] };
export function casterBox(b, x0, y0, z0, x1, y1, z1, faces) { if (!b.low) b.box(x0, y0, z0, x1, y1, z1, CAST, faces); }
export function casterQuad(b, p0, p1, p2, p3) { if (!b.low) b.quad(p0, p1, p2, p3, CAST); }
export function casterTri(b, p0, p1, p2) { if (!b.low) b.tri(p0, p1, p2, CAST); }

// =================================================================================================
// Platforms
// =================================================================================================
/** Floor in bays along z, leaving rectangular holes (stair wells) open. */
export function bayFloor(b, x0, x1, z0, z1, st, o = {}) {
  const holes = (o.holes || []).filter((h) => h.x0 < x1 && h.x1 > x0 && h.z0 < z1 && h.z1 > z0);
  const cuts = [z0, z1];
  for (const h of holes) cuts.push(h.z0, h.z1);
  cuts.sort((a, c) => a - c);
  for (let i = 0; i < cuts.length - 1; i++) {
    const za = cuts[i], zb = cuts[i + 1];
    if (zb - za < 0.01 || za < z0 || zb > z1) continue;
    const h = holes.find((q) => q.z0 <= za + 0.001 && q.z1 >= zb - 0.001);
    const spans = h ? [[x0, h.x0], [h.x1, x1]] : [[x0, x1]];
    for (const [xa, xb] of spans) {
      if (xb - xa < 0.01) continue;
      for (let z = za; z < zb - 0.01;) {
        let len = (o.bay ?? 7) * (0.5 + b.rng());
        if (z + len > zb - 1.5) len = zb - z;
        const k = 1 + (b.rng() - 0.5) * 2 * (o.vary ?? 0.1);
        b.floor(xa, z, xb, z + len, o.y ?? 0, { ...st, tint: st.tint.map((c) => c * k) }, o.cell ?? 1.0);
        z += len;
      }
    }
  }
}

/** Two-tone stone slabs laid as a chequerboard ("damier"). cell = slab size. */
export function checkerFloor(b, x0, x1, z0, z1, stA, stB, cell, holes = []) {
  if (b.low) cell *= 1.5;                                 // larger slabs on the low tier (a quad per slab)
  const nx = Math.max(1, Math.round((x1 - x0) / cell)), nz = Math.max(1, Math.round((z1 - z0) / cell));
  const dx = (x1 - x0) / nx, dz = (z1 - z0) / nz;
  // Low tier: a slab this large shows several of the texture's own joints (the masonry courses of the stone layer,
  // the 1 m joints of the concrete layer), each at a random offset, which reads as broken L-shaped patches. There
  // both tones use the concrete layer, mapped so that every slab lies between two of its joints: one clean slab.
  const ts = Math.max(2.6, Math.max(dx, dz) / 0.3);
  const dark = b.low ? { ...stA, tint: [stB.tint[0] * 0.89, stB.tint[1] * 0.9, stB.tint[2] * 0.92] } : stB;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const xa = x0 + i * dx, za = z0 + j * dz, xc = xa + dx / 2, zc = za + dz / 2;
    if (holes.some((h) => xc > h.x0 && xc < h.x1 && zc > h.z0 && zc < h.z1)) continue;
    const st = (i + j) % 2 ? stA : dark, k = 0.93 + 0.14 * b.rng();
    let uv = null;
    if (b.low) {
      // concrete layer: joints at u = 0, 0.5, darkened for 0.1 on both sides; v is free
      const r0 = b.rng(), v0 = b.rng(), u0 = (r0 < 0.5 ? 0 : 0.5) + 0.1 + (r0 * 2 % 1) * Math.max(0, 0.3 - dx / ts), du = dx / ts, dv = dz / ts;
      uv = [[u0, v0 + dv], [u0 + du, v0 + dv], [u0 + du, v0], [u0, v0]];
    }
    b.quad([xa, 0, za + dz], [xa + dx, 0, za + dz], [xa + dx, 0, za], [xa, 0, za], { ...st, tint: st.tint.map((c) => c * k) }, uv);
  }
}

/** One platform edge in a frame whose x = 0 is the edge and +x the platform interior. */
function edgeStrip(b, p, z0, z1) {
  const copeTop = { ...p.coping, rot: true };
  const xc = 0.52, xt = xc + 0.4, xl0 = xt + 0.07, xl1 = xl0 + 0.11;
  b.floor(0, z0, xc, z1, 0, copeTop, 1.0);
  b.floor(xc, z0, xt, z1, 0, p.tactile, 1.0);
  b.floor(xt, z0, xl0, z1, 0, p.margin || p.surface, 1.0);
  for (let z = z0; z < z1 - 0.01;) {                    // painted safety line, worn away in places
    const len = Math.min(z1 - z, 2 + b.rng() * 9);
    b.floor(xl0, z, xl1, z + len, 0, { ...p.line, tint: p.line.tint.map((c) => c * (0.75 + 0.35 * b.rng())) }, 1.0);
    z += len;
    if (z < z1 - 1) { const gap = 0.12 + b.rng() * 0.4; b.floor(xl0, z, xl1, z + gap, 0, p.margin || p.surface, 1.0); z += gap; }
  }
  const nose = 0.12, setback = 0.07;
  for (let z = z0; z < z1 - 0.01; z += 4) {
    const za = z, zb = Math.min(z1, z + 4);
    b.quad([0, -nose, za], [0, -nose, zb], [0, 0, zb], [0, 0, za], p.coping, null, [0.8, 0.8, 1, 1]);
    b.quad([0, -nose, za], [setback, -nose, za], [setback, -nose, zb], [0, -nose, zb], mul(p.coping, 0.5));
    b.quad([setback, -DROP, za], [setback, -DROP, zb], [setback, -nose, zb], [setback, -nose, za], p.face, null, [0.5, 0.5, 0.78, 0.78]);
  }
  return xl1;
}

/**
 * A platform slab between x0 and x1 from z0 to z1.
 * p: { x0, x1, z0, z1, lo, hi (true: that side is a platform edge on a track), surface, margin, coping, tactile, line,
 *      face, checker: { a, b, cell }, holes: [{x0,x1,z0,z1}], ends: { lo: kind, hi: kind } with kind =
 *      'ramp' (full width ramp down to the yard), 'wall' (blunt end wall) or { rampX } (ramp along the track edge only,
 *      retaining wall beside it: for a platform backed by higher ground), railing }
 */
export function slab(b, p) {
  const { x0, x1, z0, z1 } = p;
  let xa = x0, xb = x1;
  if (p.lo) { b.push().translate(x0, 0, 0); xa = x0 + edgeStrip(b, p, z0, z1); b.pop(); }
  if (p.hi) { b.push().translate(x1, 0, 0).scale(-1, 1, 1); xb = x1 - edgeStrip(b, p, z0, z1); b.pop(); }
  if (p.checker) checkerFloor(b, xa, xb, z0, z1, p.checker.a, p.checker.b, p.checker.cell, p.holes);
  else bayFloor(b, xa, xb, z0, z1, p.surface, { holes: p.holes, cell: 0.95, vary: 0.09, bay: p.bay ?? 8 });
  // a side that is not a platform edge but stands free (island back, slab over a bank) gets a plain wall
  const wallSide = (x, s) => { for (let z = z0; z < z1 - 0.01; z += 6) { const zb = Math.min(z1, z + 6); b.box(x - 0.02, -DROP, z, x + 0.02, 0, zb, { ...p.face, bot: 0.6 }, s > 0 ? 'X' : 'x'); } };
  if (!p.lo && p.wallLo) wallSide(x0, -1);
  if (!p.hi && p.wallHi) wallSide(x1, 1);
  for (const end of [1, -1]) {
    const kind = (p.ends && (end > 0 ? p.ends.hi : p.ends.lo)) || 'ramp';
    b.push().translate(0, 0, end > 0 ? z1 : z0);
    if (end < 0) b.scale(1, 1, -1);
    slabEnd(b, p, kind);
    b.pop();
  }
}

/** One platform end in a frame whose +z points away from the platform (origin at the platform end). */
function slabEnd(b, p, kind) {
  const { x0, x1 } = p;
  if (kind === 'wall') { b.box(x0, -DROP, -0.02, x1, 0, 0, { ...p.face, bot: 0.6 }, 'Z'); return; }
  const Lr = p.rampLen ?? 6.5, h = DROP - 0.1, n = 5;
  const partial = typeof kind === 'object';
  const xa = x0, xb = partial ? kind.rampX : x1;
  const copeTop = { ...p.coping, rot: true };
  for (let i = 0; i < n; i++) {
    const za = Lr * i / n, zb = Lr * (i + 1) / n, ya = -h * i / n, yb = -h * (i + 1) / n;
    let xi = xa, xo = xb;
    if (p.lo) { b.quad([xa, yb, zb], [xa + 0.52, yb, zb], [xa + 0.52, ya, za], [xa, ya, za], copeTop); xi = xa + 0.52; }
    if (p.hi && !partial) { b.quad([xb - 0.52, yb, zb], [xb, yb, zb], [xb, ya, za], [xb - 0.52, ya, za], copeTop); xo = xb - 0.52; }
    b.quad([xi, yb, zb], [xo, yb, zb], [xo, ya, za], [xi, ya, za], p.surface);
    b.quad([xa, -DROP, za], [xa, -DROP, zb], [xa, yb, zb], [xa, ya, za], p.face, null, [0.5, 0.5, 0.8, 0.8]);
    if (!partial) b.quad([xb, -DROP, zb], [xb, -DROP, za], [xb, ya, za], [xb, yb, zb], p.face, null, [0.5, 0.5, 0.8, 0.8]);
  }
  b.quad([xa, -DROP, Lr], [xb, -DROP, Lr], [xb, -h, Lr], [xa, -h, Lr], p.face);
  if (partial) {
    const t = 0.32;
    b.box(xb, -DROP, 0, xb + t, 0.0, Lr + 0.3, { ...p.face, bot: 0.6 }, 'xXZ');
    b.box(xb - 0.04, 0.0, -0.02, xb + t + 0.04, 0.07, Lr + 0.34, p.coping, 'xXyYZz');
    b.box(xb + t, -DROP, -0.3, x1, 0.0, 0, { ...p.face, bot: 0.6 }, 'Z');
    if (p.railing) {
      for (let i = 0; i <= 4; i++) { const z = 0.2 + (Lr - 0.2) * i / 4; b.cyl(xb + t / 2, 0.07, 1.02, z, 0.022, 0.022, 6, p.railing); }
      b.tube([[xb + t / 2, 1.02, 0.1], [xb + t / 2, 1.02, Lr + 0.1]], 0.026, 6, p.railing, true);
      b.tube([[xb + t / 2, 0.56, 0.2], [xb + t / 2, 0.56, Lr]], 0.018, 5, p.railing);
    }
  }
}

/**
 * Stair well down to the underpass in a platform: opening x0..x1, z0..z1, flight descending towards +z (dir = 1)
 * or -z. Steel-and-glass balustrade on three sides, the fourth is the way in.
 */
export function stairWell(b, h, dir, k) {
  const { x0, x1, z0, z1 } = h;
  const len = z1 - z0, n = Math.min(12, Math.floor(len / 0.3)), rise = 0.165;
  const tread = S(L.CONCRETE, [0.8, 0.79, 0.76]), wallSt = S(L.CONCRETE, [0.62, 0.62, 0.6]), dark = S(L.ATLAS, [0.02, 0.02, 0.022], { uv0: [0, 0], rough: 0.9 });
  b.push().translate(0, 0, dir > 0 ? z0 : z1);
  if (dir < 0) b.scale(1, 1, -1);
  for (let i = 0; i < n; i++) {
    const za = i * 0.3, y = -(i + 1) * rise, t = Math.max(0.25, 1 - i * 0.075);
    b.quad([x0, y, za + 0.3], [x1, y, za + 0.3], [x1, y, za], [x0, y, za], mul(tread, t));
    b.quad([x0, y, za], [x1, y, za], [x1, y + rise, za], [x0, y + rise, za], mul(tread, t * 0.7));
    b.quad([x0, y - 0.004, za + 0.3], [x1, y - 0.004, za + 0.3], [x1, y - 0.004, za + 0.255], [x0, y - 0.004, za + 0.255], S(L.STUCCO, [0.8, 0.62, 0.1], { ts: 1.3, tint: [0.8 * t, 0.62 * t, 0.1 * t] }));
  }
  const yb = -n * rise;
  b.quad([x0, yb, len], [x1, yb, len], [x1, yb, n * 0.3], [x0, yb, n * 0.3], dark);
  b.quad([x1, yb, len], [x0, yb, len], [x0, 0, len], [x1, 0, len], dark, null, [1, 1, 3, 3]);           // far wall (in the dark)
  b.quad([x0, yb, 0], [x0, yb, len], [x0, 0, len], [x0, 0, 0], wallSt, null, [0.25, 0.1, 0.7, 1]);
  b.quad([x1, yb, len], [x1, yb, 0], [x1, 0, 0], [x1, 0, len], wallSt, null, [0.1, 0.25, 1, 0.7]);
  // balustrade: kerb, posts, handrail, glass
  const steel = k.steel, glass = { b: 'glass', layer: 0, tint: [0.75, 0.85, 0.86], rough: 1, metal: 0, emis: 0 };
  const run = (pa, pb) => {
    const d = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), m = Math.max(1, Math.round(d / 1.4));
    for (let i = 0; i <= m; i++) { const x = pa[0] + (pb[0] - pa[0]) * i / m, z = pa[1] + (pb[1] - pa[1]) * i / m; b.cyl(x, 0.08, 1.05, z, 0.022, 0.022, 6, steel); }
    b.tube([[pa[0], 1.05, pa[1]], [pb[0], 1.05, pb[1]]], 0.026, 6, steel, true);
    b.quad([pa[0], 0.14, pa[1]], [pb[0], 0.14, pb[1]], [pb[0], 0.98, pb[1]], [pa[0], 0.98, pa[1]], glass);
  };
  const e = 0.09;
  b.box(x0 - 0.16, 0, 0.0, x0, 0.08, len + 0.16, k.kerb, 'xXYzZ'); b.box(x1, 0, 0.0, x1 + 0.16, 0.08, len + 0.16, k.kerb, 'xXYzZ'); b.box(x0, 0, len, x1, 0.08, len + 0.16, k.kerb, 'YzZ');
  run([x0 - e, 0.05], [x0 - e, len + e]); run([x1 + e, len + e], [x1 + e, 0.05]); run([x0 - e, len + e], [x1 + e, len + e]);
  // handrail down the middle of the flight
  b.tube([[(x0 + x1) / 2, 0.95, 0.1], [(x0 + x1) / 2, 0.95 + yb, n * 0.3]], 0.022, 6, steel, true);
  for (let i = 0; i <= 3; i++) { const z = 0.1 + (n * 0.3 - 0.1) * i / 3, y = yb * i / 3; b.cyl((x0 + x1) / 2, y - 0.1, y + 0.95, z, 0.018, 0.018, 5, steel); }
  b.pop();
}

// =================================================================================================
// Extra (static) station tracks
// =================================================================================================
/** Ballast bed, concrete sleepers and rails of a straight track at x from z0 to z1. o.rust 0..1 (sidings). */
export function plainTrack(b, x, z0, z1, o = {}) {
  const ballast = G(L.GRAVEL, o.ballast || [0.86, 0.8, 0.74], { ts: 1.3 });
  const top = RAIL_Y - 0.218, foot = YARD_Y + 0.02;
  b.push().translate(x, 0, 0);
  for (let z = z0; z < z1 - 0.01; z += 12) {
    const zb = Math.min(z1, z + 12);
    b.floor(-1.86, z, 1.86, zb, top, ballast, 2.0);
    b.quad([-2.64, foot, zb], [-1.86, top, zb], [-1.86, top, z], [-2.64, foot, z], mul(ballast, 0.92));
    b.quad([1.86, top, zb], [2.64, foot, zb], [2.64, foot, z], [1.86, top, z], mul(ballast, 0.92));
  }
  // sleepers
  const sl = G(L.CONCRETE, o.sleeper || [0.74, 0.7, 0.64], { ts: 1.1 });
  const pitch = b.low ? 1.2 : 0.6, n = Math.floor((z1 - z0 - 0.4) / pitch);
  for (let i = 0; i <= n; i++) {
    const z = z0 + 0.3 + i * pitch, k = 0.85 + 0.3 * b.rng();
    b.box(-1.25, top - 0.02, z - 0.13, 1.25, RAIL_Y - 0.182, z + 0.13, mul(sl, k), b.low ? 'Y' : 'YzZ');
  }
  // rails: head, web and foot (flat-bottom profile, simplified)
  const rust = o.rust ?? 0.25;
  const side = G(L.METAL, [0.3 + 0.1 * rust, 0.2, 0.14], { rough: 1.2, metal: 0.2, ts: 2 });
  const head = G(L.METAL, [0.62 - 0.3 * rust, 0.6 - 0.36 * rust, 0.58 - 0.42 * rust], { rough: 0.35 + 0.6 * rust, metal: 1 - 0.6 * rust, ts: 2 });
  for (const s of [-1, 1]) {
    const xr = s * 0.7535;
    for (let z = z0; z < z1 - 0.01; z += 24) {
      const zb = Math.min(z1, z + 24);
      b.box(xr - 0.036, RAIL_Y - 0.05, z, xr + 0.036, RAIL_Y, zb, head, 'Y');
      b.box(xr - 0.036, RAIL_Y - 0.05, z, xr + 0.036, RAIL_Y, zb, side, 'xX');
      b.box(xr - 0.009, RAIL_Y - 0.15, z, xr + 0.009, RAIL_Y - 0.05, zb, side, 'xX');
      b.box(xr - 0.075, RAIL_Y - 0.172, z, xr + 0.075, RAIL_Y - 0.15, zb, side, 'xXY');
    }
  }
  b.pop();
}

/** Buffer stop at (x, z) closing a track that arrives from -z (dir = 1) or from +z (dir = -1). */
export function bufferStop(b, x, z, dir = 1) {
  const steel = S(L.METAL, [0.3, 0.2, 0.15], { rough: 1.2, metal: 0.2 }), red = S(L.METAL, [0.62, 0.08, 0.06], { rough: 0.8 }), white = S(L.METAL, [0.85, 0.84, 0.8], { rough: 0.8 });
  b.push().translate(x, RAIL_Y, z);
  if (dir < 0) b.rotateY(Math.PI);
  for (const s of [-1, 1]) {
    const xr = s * 0.7535;
    b.tube([[xr, 0, -2.3], [xr, 0.95, 0]], 0.05, 5, steel);                       // raking rail
    b.tube([[xr, -0.1, 0.0], [xr, 1.0, 0.0]], 0.055, 5, steel);
    b.tube([[xr, 0.0, 1.3], [xr, 0.8, 0.0]], 0.045, 5, steel);
  }
  b.box(-1.25, 0.82, -0.13, 1.25, 1.1, 0.02, white, 'xXyYzZ');                    // buffer beam, red and white
  for (const xs of [-0.95, -0.32, 0.32, 0.95]) b.box(xs - 0.16, 0.822, -0.135, xs + 0.16, 1.098, -0.13, red, 'z');
  b.cyl(0, 1.1, 1.5, -0.05, 0.02, 0.02, 5, steel);
  b.box(-0.09, 1.5, -0.1, 0.09, 1.68, 0.0, S(L.ATLAS, [0.7, 0.05, 0.03], { uv0: [0, 0], emis: 2.2, rough: 0.3 }), 'xXyYzZ');
  b.sprite(0, 1.59, -0.14, 0.45, [0.5, 0.03, 0.02]);
  b.pop();
}

/** Yard boundary: low concrete upstand with a steel mesh fence, along z at x. */
export function yardFence(b, x, za, zb, y0, k) {
  const h = k.h ?? 1.5;
  for (let z = za; z < zb - 0.01; z += 8) b.box(x - 0.1, y0 - 0.2, z, x + 0.1, y0 + 0.32, Math.min(zb, z + 8), { ...k.concrete, bot: 0.7 }, 'xXY');
  const n = Math.max(1, Math.round((zb - za) / 2.5)), dz = (zb - za) / n;
  for (let i = 0; i <= n; i++) b.box(x - 0.025, y0 + 0.32, za + i * dz - 0.025, x + 0.025, y0 + 0.32 + h, za + i * dz + 0.025, k.steel, 'xXzZY');
  for (const y of [0.4, 0.32 + h * 0.5, 0.3 + h]) b.box(x - 0.012, y0 + y - 0.015, za, x + 0.012, y0 + y + 0.015, zb, k.steel, 'xXyY');
  if (!b.low) for (let i = 0; i < n; i++) for (let q = 1; q < 6; q++) { const z = za + (i + q / 6) * dz; b.box(x - 0.005, y0 + 0.4, z - 0.005, x + 0.005, y0 + 0.3 + h, z + 0.005, k.steel, 'xX'); }
}

// =================================================================================================
// Signs
// =================================================================================================
/** Sign on two posts facing local -x (readable from behind too). Origin at the foot, centre of the sign. */
export function postSign(b, atlas, name, w, h, yc, post, o = {}) {
  for (const z of [-w / 2 + 0.08, w / 2 - 0.08]) b.box(0.012, 0, z - 0.03, 0.072, yc + h / 2 + 0.06, z + 0.03, { ...post, bot: 0.7 }, 'xXYzZ');
  b.box(0, yc - h / 2 - 0.015, -w / 2 - 0.015, 0.012, yc + h / 2 + 0.015, w / 2 + 0.015, post, 'XyYzZ');
  picture(b, atlas, name, -0.003, yc, 0, w, h, { rough: 0.34, emis: o.emis ?? 0.0 });
  if (o.both) b.at(0.084, 0, 0, Math.PI, () => picture(b, atlas, name, 0, yc, 0, w, h, { rough: 0.34, emis: o.emis ?? 0.0 }));
}

/** Sign hanging from two rods below y = top, parallel to the track, readable from both sides. */
export function hangingSign(b, atlas, name, x, top, z, w, h, drop, metal, o = {}) {
  for (const dz of [-w * 0.38, w * 0.38]) b.cyl(x, top - drop, top, z + dz, 0.012, 0.012, 4, metal);
  b.box(x - 0.016, top - drop - h - 0.012, z - w / 2 - 0.012, x + 0.016, top - drop + 0.012, z + w / 2 + 0.012, metal, 'yYzZ');
  picture(b, atlas, name, x - 0.018, top - drop - h / 2, z, w, h, { rough: 0.34, back: 0.036, emis: o.emis ?? 0 });
}

/** Double-sided panel across the platform (seen when walking along it), hanging below y = top. */
export function crossPanel(b, atlas, name, x, top, z, w, h, drop, metal, emis = 0, o = {}) {
  for (const dx of [-w * 0.36, w * 0.36]) b.cyl(x + dx, top - drop, top, z, 0.014, 0.014, 4, metal);
  b.box(x - w / 2 - 0.04, top - drop - h - 0.04, z - 0.05, x + w / 2 + 0.04, top - drop + 0.04, z + 0.05, metal, 'xXyYzZ');
  b.at(x, top - drop - h / 2, z + 0.052, Math.PI / 2, () => picture(b, atlas, o.back || name, 0, 0, 0, w, h, { emis, rough: 0.25 }));
  b.at(x, top - drop - h / 2, z - 0.052, -Math.PI / 2, () => picture(b, atlas, name, 0, 0, 0, w, h, { emis, rough: 0.25 }));
  if (emis > 0.5) { b.lamp(x, top - drop - h, z + 0.6, [0.12, 0.16, 0.4], 2.5, {}); b.lamp(x, top - drop - h, z - 0.6, [0.12, 0.16, 0.4], 2.5, {}); }
}

/** Free-standing double-sided case on two legs across the platform (timetable sheets): faces +z and -z. */
export function sheetStand(b, atlas, nameA, nameB, x, z, metal) {
  const w = 0.84, h = 1.2, yc = 1.35;
  for (const dx of [-w / 2 - 0.03, w / 2 + 0.03]) b.box(x + dx - 0.025, 0, z - 0.025, x + dx + 0.025, yc + h / 2 + 0.05, z + 0.025, { ...metal, bot: 0.7 }, 'xXzZY');
  b.box(x - w / 2 - 0.03, yc - h / 2 - 0.04, z - 0.035, x + w / 2 + 0.03, yc + h / 2 + 0.04, z + 0.035, metal, 'xXyYzZ');
  b.at(x, yc, z + 0.037, Math.PI / 2, () => picture(b, atlas, nameA, 0, 0, 0, w, h, { rough: 0.14 }));
  b.at(x, yc, z - 0.037, -Math.PI / 2, () => picture(b, atlas, nameB, 0, 0, 0, w, h, { rough: 0.14 }));
}

/** Smoking zone: yellow frame painted on the platform, an ashtray column and its pictogram. */
export function smokingZone(b, atlas, x0, z0, x1, z1, metal) {
  const paint = G(L.STUCCO, [0.85, 0.62, 0.06], { ts: 1.2 }), t = 0.09, y = 0.006;
  b.floor(x0, z0, x1, z0 + t, y, paint, 1.5); b.floor(x0, z1 - t, x1, z1, y, paint, 1.5);
  b.floor(x0, z0 + t, x0 + t, z1 - t, y, paint, 1.5); b.floor(x1 - t, z0 + t, x1, z1 - t, y, paint, 1.5);
  const xc = (x0 + x1) / 2 + 0.5, zc = (z0 + z1) / 2;
  b.lathe(xc, zc, [[0.11, 0], [0.11, 0.03], [0.075, 0.05], [0.075, 0.98], [0.09, 1.0], [0.09, 1.06], [0.001, 1.07]], 10, { ...metal, bot: 0.7 });
  b.box(xc - 0.012, 1.07, zc - 0.012, xc + 0.012, 1.75, zc + 0.012, metal, 'xXzZ');
  picture(b, atlas, 'fumeur', xc - 0.014, 1.93, zc, 0.36, 0.36, { rough: 0.4, back: 0.028 });
}

// =================================================================================================
// Platform roofs
// =================================================================================================
/** Positions of the columns of a platform roof from za to zb. */
export function roofColumns(za, zb, bay, inset = 1.2) {
  const n = Math.max(1, Math.round((zb - za - 2 * inset) / bay)), d = (zb - za - 2 * inset) / n, out = [];
  for (let i = 0; i <= n; i++) out.push(za + inset + i * d);
  return out;
}

/** Scalloped timber valance in two alternating colours below the line (x, y) from za to zb. out = +-1 (facing). */
export function scallops(b, x, y, za, zb, h, stA, stB) {
  const w = b.low ? 0.56 : 0.28, n = Math.max(1, Math.round((zb - za) / w)), dz = (zb - za) / n, seg = b.low ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const z0 = za + i * dz + 0.004, z1 = za + (i + 1) * dz - 0.004, zm = (z0 + z1) / 2, r = (z1 - z0) / 2;
    const base = i % 2 ? stA : stB, k = 0.9 + 0.2 * b.rng();
    const st = { ...base, double: true, ts: 0.6, tint: base.tint.map((c) => c * k) };
    const yb = y - h + r * 0.8;
    b.quad([x, yb, z0], [x, yb, z1], [x, y, z1], [x, y, z0], st, null, [0.82, 0.82, 1, 1]);
    for (let q = 0; q < seg; q++) {
      const a0 = Math.PI * q / seg, a1 = Math.PI * (q + 1) / seg;
      b.tri([x, yb, zm], [x, yb - Math.sin(a1) * r * 0.8, zm + Math.cos(a1) * r], [x, yb - Math.sin(a0) * r * 0.8, zm + Math.cos(a0) * r], st, null, [0.82, 0.74, 0.74]);
    }
  }
}

/**
 * The long island-platform roof of Lausanne ("auvent"): one row of riveted steel columns, tapered cantilever arms,
 * a shallow butterfly roof draining to the middle, boarded soffit, two-colour scalloped valance.
 * k: { xc, hw, ye, yc, cols: [z...], za, zb, steel, zinc, boards, fascia, valA, valB }
 */
export function islandRoof(b, k) {
  const { xc, hw, ye, yc, za, zb, cols } = k;
  b.occluder(xc - hw, za, xc + hw, zb, yc - 0.2);
  const zincTop = { ...k.zinc, rot: true }, th = 0.14;
  const segs = Math.max(1, Math.round((zb - za) / 3));
  for (let i = 0; i < segs; i++) {
    const z0 = za + (zb - za) * i / segs, z1 = za + (zb - za) * (i + 1) / segs;
    for (const s of [-1, 1]) {
      const xe = xc + s * hw;
      if (s < 0) {
        b.quad([xe, ye, z1], [xc, yc, z1], [xc, yc, z0], [xe, ye, z0], zincTop);
        b.quad([xe, ye - th, z0], [xc, yc - th, z0], [xc, yc - th, z1], [xe, ye - th, z1], k.boards, null, [1, 0.7, 0.7, 1]);
      } else {
        b.quad([xc, yc, z1], [xe, ye, z1], [xe, ye, z0], [xc, yc, z0], zincTop);
        b.quad([xc, yc - th, z0], [xe, ye - th, z0], [xe, ye - th, z1], [xc, yc - th, z1], k.boards, null, [0.7, 1, 1, 0.7]);
      }
    }
  }
  const fas = { ...k.fascia, double: true };
  for (const s of [-1, 1]) {
    const xe = xc + s * hw;
    b.quad([xe, ye - th - 0.06, za], [xe, ye - th - 0.06, zb], [xe, ye + 0.03, zb], [xe, ye + 0.03, za], fas);
    b.noCast(() => scallops(b, xe + s * 0.014, ye - th - 0.03, za, zb, 0.36, k.valA, k.valB));   // the fascia casts
    for (const z of [za, zb]) b.quad([xe, ye - th - 0.06, z], [xc, yc - th - 0.06, z], [xc, yc + 0.03, z], [xe, ye + 0.03, z], fas);
    // edge roll of the zinc
    b.noCast(() => b.tube([[xe, ye + 0.035, za], [xe, ye + 0.035, zb]], 0.03, 5, k.zinc, true));
  }
  // riveted box girder along the column line
  const ytop = yc - th - 0.3;
  b.box(xc - 0.11, ytop, za + 0.3, xc + 0.11, yc - th, zb - 0.3, k.steel, 'xXyzZ');
  for (const yy of [ytop + 0.012, yc - th - 0.03]) b.box(xc - 0.135, yy - 0.012, za + 0.3, xc + 0.135, yy + 0.012, zb - 0.3, k.steel, 'xXyY');
  const slope = (ye - yc) / hw;
  cols.forEach((z, i) => {
    // H column on a cast base
    b.box(xc - 0.2, 0, z - 0.2, xc + 0.2, 0.1, z + 0.2, { ...k.steel, bot: 0.6 }, 'xXYzZ');
    b.box(xc - 0.15, 0.1, z - 0.15, xc + 0.15, 0.55, z + 0.15, { ...k.steel, bot: 0.75 }, 'xXYzZ');
    b.box(xc - 0.012, 0.55, z - 0.085, xc + 0.012, ytop, z + 0.085, k.steel, 'xX');              // web
    for (const sz of [-1, 1]) b.box(xc - 0.1, 0.55, z + sz * 0.085 - 0.012, xc + 0.1, ytop, z + sz * 0.085 + 0.012, k.steel, 'xXzZ');   // flanges
    b.box(xc - 0.13, ytop - 0.1, z - 0.12, xc + 0.13, ytop, z + 0.12, k.steel, 'xXyzZ');
    for (const s of [-1, 1]) {
      b.push().translate(xc, yc - th, z);
      if (s < 0) b.scale(-1, 1, 1);
      b.rotateZ(Math.atan(slope));
      const Lr = hw / Math.cos(Math.atan(slope)) - 0.14;
      b.extrude([[0.06, -0.34], [Lr, -0.08], [Lr, 0], [0.06, 0]], -0.04, 0.04, k.steel, { caps: 'zZ' });
      b.pop();
      // curved knee brace
      const pts = [];
      const nq = b.low ? 3 : 6;
      for (let q = 0; q <= nq; q++) { const a = (q / nq) * Math.PI / 2; pts.push([xc + s * (0.1 + (1 - Math.cos(a)) * 1.3), ytop - 1.1 + Math.sin(a) * (1.0 + 1.3 * slope), z]); }
      b.noCast(() => b.tube(pts, 0.026, b.low ? 3 : 5, k.steel));
    }
    if (!b.low) for (const s of [-1, 1]) {
      if ((s < 0 && i === 0) || (s > 0 && i === cols.length - 1)) continue;
      const pts = [];
      for (let q = 0; q <= 5; q++) { const a = (q / 5) * Math.PI / 2; pts.push([xc, ytop - 0.75 + Math.sin(a) * 0.75, z + s * (0.1 + (1 - Math.cos(a)) * 0.75)]); }
      b.noCast(() => b.tube(pts, 0.02, 4, k.steel));
    }
    if (i % 2 === 1) b.noCast(() => b.tube([[xc + 0.14, ytop, z + 0.2], [xc + 0.14, 0, z + 0.2]], 0.04, 5, k.zinc));      // downpipe
  });
  for (const s of [-1, 1]) for (const f of [0.36, 0.7, 0.97]) {
    const x = xc + s * hw * f, y = yc + (ye - yc) * f - th;
    b.box(x - 0.035, y - 0.08, za + 0.05, x + 0.035, y, zb - 0.05, k.boards, 'xXy');
  }
  return (dx) => yc + (ye - yc) * Math.abs(dx) / hw - th;       // soffit height at distance dx from the column line
}

/**
 * The glazed platform hall of Genève ("verrière"): steel arch ribs on two rows of columns, glazing bars and glass,
 * fanlight gables at both ends.
 * k: { xa, xb (column rows), ys (springing), rise, frames: [z...], steel, light (lighter steel), glassTint, wallFrom / wallTo
 *      (z range where the xb row stands against a building: no columns there, the ribs sit on corbels) }
 * Returns { y(x) } = underside height.
 */
export function glassHall(b, k) {
  const { xa, xb, ys, rise, frames } = k;
  const za = frames[0], zb = frames[frames.length - 1];
  const xm = (xa + xb) / 2, half = (xb - xa) / 2;
  const R = (half * half + rise * rise) / (2 * rise), yc = ys + rise - R;           // circle through the springings
  const a0 = Math.asin(half / R);
  const N = b.low ? 6 : 10;
  const arc = (t) => { const a = -a0 + 2 * a0 * t; return [xm + Math.sin(a) * R, yc + Math.cos(a) * R]; };
  b.occluder(xa, za, xb, zb, ys + rise * 0.6, 0.22);
  const glass = { b: 'glass', layer: 0, tint: k.glassTint || [0.62, 0.86, 0.84], rough: 1, metal: 0, emis: 0 };
  // glass skin + glazing bars
  for (let f = 0; f < frames.length - 1; f++) {
    const z0 = frames[f], z1 = frames[f + 1];
    for (let i = 0; i < N; i++) {
      const p = arc(i / N), q = arc((i + 1) / N);
      b.quad([p[0], p[1], z1], [q[0], q[1], z1], [q[0], q[1], z0], [p[0], p[1], z0], glass);
    }
    const nb = Math.max(1, Math.round((z1 - z0) / (b.low ? 2.0 : 1.0)));
    for (let j = 1; j < nb; j++) {
      const z = z0 + (z1 - z0) * j / nb, pts = [];
      for (let i = 0; i <= N; i += 1) { const p = arc(i / N); pts.push([p[0], p[1] - 0.02, z]); }
      b.tube(pts, 0.018, 3, k.light);
    }
  }
  // purlins
  for (const t of [0.0, 0.2, 0.4, 0.5, 0.6, 0.8, 1.0]) {
    const p = arc(t), big = t === 0 || t === 1 || t === 0.5;
    b.box(p[0] - (big ? 0.07 : 0.035), p[1] - (big ? 0.2 : 0.11), za, p[0] + (big ? 0.07 : 0.035), p[1] - 0.02, zb, k.steel, 'xXy');
  }
  // gutters on the springing lines
  for (const x of [xa, xb]) b.box(x - 0.14, ys - 0.02, za - 0.1, x + 0.14, ys + 0.1, zb + 0.1, k.steel, 'xXyYzZ');
  // frames: arch rib (I section as a deep box), tie rod, columns
  frames.forEach((z, fi) => {
    for (let i = 0; i < N; i++) {
      const p = arc(i / N), q = arc((i + 1) / N);
      const ang = Math.atan2(q[1] - p[1], q[0] - p[0]), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      b.push().translate(p[0], p[1], z).rotateZ(ang);
      b.box(-0.01, -0.26, -0.045, len + 0.01, -0.03, 0.045, k.steel, 'yYzZ');
      b.pop();
    }
    b.tube([[xa, ys + 0.05, z], [xb, ys + 0.05, z]], 0.014, 4, k.light);                       // tie rod
    const pm = arc(0.5); b.cyl(xm, ys + 0.05, pm[1] - 0.26, z, 0.012, 0.012, 4, k.light);      // king rod
    const against = k.wallFrom !== undefined && z > k.wallFrom - 0.01 && z < k.wallTo + 0.01;
    for (const x of against ? [xa] : [xa, xb]) {
      if (b.low) b.lathe(x, z, [[0.2, 0], [0.2, 0.08], [0.12, 0.2], [0.12, 0.8], [0.09, 0.92], [0.085, ys - 0.5], [0.13, ys - 0.42], [0.17, ys - 0.06], [0.17, ys - 0.02]], 6, { ...k.steel, bot: 0.7 }, { tints: [0.6, 0.7, 0.85, 1, 1, 1, 1, 1, 1] });
      else b.lathe(x, z, [[0.2, 0], [0.2, 0.08], [0.13, 0.16], [0.12, 0.8], [0.145, 0.84], [0.095, 0.92], [0.085, ys - 0.5], [0.13, ys - 0.44], [0.1, ys - 0.38], [0.17, ys - 0.06], [0.17, ys - 0.02]], 10, { ...k.steel, bot: 0.7 }, { tints: [0.6, 0.7, 0.8, 0.9, 1, 1, 1, 1, 1, 1, 1] });
      // brackets along the platform
      for (const s of [-1, 1]) {
        if ((s < 0 && fi === 0) || (s > 0 && fi === frames.length - 1)) continue;
        const pts = [];
        const nq = b.low ? 3 : 5;
        for (let q = 0; q <= nq; q++) { const a = (q / nq) * Math.PI / 2; pts.push([x, ys - 0.9 + Math.sin(a) * 0.85, z + s * (0.1 + (1 - Math.cos(a)) * 0.85)]); }
        b.tube(pts, 0.022, b.low ? 3 : 4, k.steel);
      }
    }
    if (against) b.box(xb - 0.02, ys - 0.5, z - 0.12, xb + 0.2, ys - 0.02, z + 0.12, k.steel, 'xyzZ');   // corbel on the building
  });
  // gables: radial bars and glass above the tie
  for (const z of [za, zb]) {
    const pm = arc(0.5);
    for (let i = 0; i < N; i++) {
      const p = arc(i / N), q = arc((i + 1) / N);
      b.tri([xm, ys + 0.05, z], [p[0], p[1], z], [q[0], q[1], z], { ...glass, double: false });
    }
    for (const t of [0.14, 0.3, 0.5, 0.7, 0.86]) { const p = arc(t); b.tube([[xm, ys + 0.06, z], [p[0], p[1] - 0.05, z]], 0.016, 3, k.light); }
    b.box(xa, ys - 0.14, z - 0.05, xb, ys + 0.06, z + 0.05, k.steel, 'yYzZ');
    b.lathe(xm, z, [[0.001, pm[1] + 0.55], [0.05, pm[1] + 0.2], [0.03, pm[1] - 0.02]], 6, k.steel);        // finial
  }
  return { y: (x) => { const dx = x - xm; return yc + Math.sqrt(Math.max(0, R * R - dx * dx)) - 0.28; } };
}

// =================================================================================================
// Lamps
// =================================================================================================
/** Paper-lantern-like opal pendant ("lampion") hanging from (x, y, z). */
export function lampion(b, x, y, z, len, metal, o = {}) {
  b.cyl(x, y - len, y, z, 0.008, 0.008, 4, metal);
  const yb = y - len, r = o.r ?? 0.17;
  b.lathe(x, z, [[0.03, yb + 0.02], [0.075, yb - 0.02], [0.08, yb - 0.05]], 8, metal);
  globe(b, x, yb - 0.05 - r * 0.9, z, r, { rings: b.low ? 4 : 6, gseg: b.low ? 8 : 10, power: o.power ?? 2.4, range: o.range ?? 8.5, emis: o.emis ?? 4.2, glow: 0.7 });
  b.lathe(x, z, [[0.05, yb - 0.05 - r * 1.75], [0.03, yb - 0.05 - r * 1.95], [0.001, yb - 0.05 - r * 2.0]], 6, metal);
}

/** Two opal globes on a cross arm fixed to a column at (x, z), arm along z ("globes"). */
export function twinGlobes(b, x, y, z, metal, o = {}) {
  const arm = o.arm ?? 0.48;
  b.tube([[x, y, z - arm], [x, y + 0.06, z], [x, y, z + arm]], 0.018, 5, metal);
  for (const s of [-1, 1]) {
    b.cyl(x, y - 0.1, y, z + s * arm, 0.012, 0.012, 4, metal);
    b.lathe(x, z + s * arm, [[0.03, y - 0.08], [0.07, y - 0.12], [0.075, y - 0.15]], 8, metal);
    globe(b, x, y - 0.15 - 0.15, z + s * arm, 0.16, { rings: b.low ? 4 : 6, gseg: b.low ? 8 : 10, power: o.power ?? 2.0, range: o.range ?? 8, emis: 3.6, glow: 0.55 });
  }
}

/** Modern station light on a slim mast (used where the sun-path height limit allows). */
export function mastLight(b, metal, o = {}) {
  const H = o.h ?? 5.0;
  b.lathe(0, 0, [[0.11, 0], [0.11, 0.25], [0.07, 0.3], [0.05, H]], 8, { ...metal, bot: 0.7 });
  b.box(-0.55, H - 0.04, -0.09, 0.12, H + 0.03, 0.09, metal, 'xXyYzZ');
  b.box(-0.52, H - 0.05, -0.07, -0.12, H - 0.04, 0.07, S(L.ATLAS, [1.0, 0.86, 0.6], { emis: 7, uv0: [0, 0], rough: 0.4 }), 'y');
  b.lamp(-0.3, H - 0.1, 0, lampLight(o.power ?? 3.4), o.range ?? 11, { down: 1 });
  b.sprite(-0.32, H - 0.07, 0, 0.6, lampLight(0.18));
}

// =================================================================================================
// Low-tier stand-ins (phones): the same things with a fraction of the triangles
// =================================================================================================
/** Platform bench: furniture.bench, or on the low tier plain end frames, one seat board and one back board. */
export function benchC(b, wood, iron, len = 2.0) {
  const hz = len / 2, slat = { ...wood, rot: false, ts: 0.9 };
  if (!b.low) {
    b.noCast(() => bench(b, wood, iron, len));
    casterBox(b, -0.24, 0.435, -hz, 0.215, 0.465, hz);                       // seat and back as two slabs
    b.push().translate(0.193, 0.53, 0).rotateZ(-0.16); casterBox(b, -0.014, 0, -hz, 0.014, 0.33, hz); b.pop();
    return;
  }
  for (const z of [-hz + 0.12, hz - 0.12]) {
    b.box(-0.255, 0, z - 0.02, -0.215, 0.64, z + 0.02, iron, 'xXzZ');
    b.box(0.165, 0, z - 0.02, 0.205, 0.86, z + 0.02, iron, 'xXzZ');
    b.box(-0.255, 0.62, z - 0.022, 0.18, 0.66, z + 0.022, iron, 'YzZ');
  }
  b.box(-0.24, 0.435, -hz, 0.215, 0.465, hz, slat, 'xXYzZ');
  b.push().translate(0.193, 0.53, 0).rotateZ(-0.16);
  b.box(-0.014, 0, -hz, 0.014, 0.33, hz, slat, 'xXYzZ');
  b.pop();
}

/**
 * Low-tier facade: the openings of buildings.facade with plain joinery (one glazing bar, a sill, no surrounds,
 * quoins or shutters) in a coarser wall. Same arguments.
 */
export function facadeLite(b, len, y0, y1, items, k) {
  const ops = items.map((it) => ({ ...it, x0: it.x - it.w / 2, x1: it.x + it.w / 2, depth: 0.24 }));
  const shade = (x, y) => (0.80 + 0.2 * Math.min(1, (y1 - y) / 0.9)) * (0.86 + 0.14 * Math.min(1, (y - y0) / 0.7)) * (k.shade ?? 1);
  wall(b, 0, len, y0, y1, k.stucco, ops, { shade, cell: 3.4, archSeg: 5 });
  const dark = { ...k.stucco, tint: k.stucco.tint.map((c) => c * 0.8) };
  for (const p of ops) {
    reveal(b, p, p.depth, dark, { sillSt: k.stone });
    const pic = p.pic ? k.atlas.r(p.pic) : k.atlas.r('winDark');
    const lit = p.pic && p.pic !== 'winDark' ? (p.lit ?? 2.4) : 0;
    windowUnit(b, p, { wood: p.kind === 'door' ? (p.wood || k.wood) : k.wood, depth: 0.18, lit, rect: pic, bars: p.kind === 'door' ? 0 : 1 });
    if (p.kind === 'win' && p.y0 > 0.2) b.box(p.x0 - 0.16, p.y0 - 0.09, 0, p.x1 + 0.16, p.y0, 0.1, k.stone, 'xXYZ');
  }
  if (k.plinth) {
    let x = 0;
    const doors = ops.filter((p) => p.kind === 'door' && p.y0 < y0 + k.plinth).sort((a, c) => a.x0 - c.x0);
    for (const d of [...doors, { x0: len, x1: len }]) {
      if (d.x0 - 0.16 > x + 0.05) b.box(x, y0, 0, d.x0 - 0.16, y0 + k.plinth, 0.035, { ...k.stone, bot: 0.7 }, 'YZ');
      x = d.x1 + 0.16;
    }
  }
  for (const y of k.band || []) mould(b, 0, len, [[0, y + 0.09], [0.05, y + 0.07], [0.05, y - 0.07], [0, y - 0.09]], k.stone);
}

/** Low-tier marquise (canopy.marquise without rafters and scroll brackets, plain columns, wider valance boards). */
export function marquiseLite(b, xw, xo, za, zb, k) {
  const { yw, yo } = k;
  const slope = (yw - yo) / (xw - xo), xcol = xo + 0.4, ycol = yo + (xcol - xo) * slope - 0.2;
  b.occluder(xo, za, xw, zb, yo - 0.1);
  const nz = Math.max(1, Math.round((zb - za) / 6));
  for (let i = 0; i < nz; i++) {
    const z0 = za + (zb - za) * i / nz, z1 = za + (zb - za) * (i + 1) / nz;
    b.quad([xo, yo, z1], [xw, yw, z1], [xw, yw, z0], [xo, yo, z0], { ...k.zinc, rot: true });
    b.quad([xo, yo - 0.07, z0], [xw, yw - 0.07, z0], [xw, yw - 0.07, z1], [xo, yo - 0.07, z1], k.boards, null, [0.95, 0.7, 0.7, 0.95]);
  }
  const fas = { ...k.valance, double: true };
  b.quad([xo, yo - 0.16, za], [xo, yo - 0.16, zb], [xo, yo + 0.02, zb], [xo, yo + 0.02, za], fas);
  b.quad([xo, yo - 0.16, za], [xw, yw - 0.16, za], [xw, yw + 0.02, za], [xo, yo + 0.02, za], fas);
  b.quad([xo, yo - 0.16, zb], [xw, yw - 0.16, zb], [xw, yw + 0.02, zb], [xo, yo + 0.02, zb], fas);
  valance(b, [xo - 0.012, yo - 0.14, za], [xo - 0.012, yo - 0.14, zb], 0.3, k.valance, { w: 0.64 });
  b.box(xo - 0.13, yo - 0.1, za - 0.05, xo - 0.01, yo + 0.01, zb + 0.05, k.zinc, 'xyYzZ');             // gutter
  b.box(xcol - 0.05, ycol, za + 0.1, xcol + 0.05, ycol + 0.2, zb - 0.1, k.iron, 'xXy');
  const nc = k.cols ?? 4;
  for (let i = 0; i < nc; i++) {
    const z = za + 0.45 + (zb - za - 0.9) * i / (nc - 1);
    b.cyl(xcol, 0, ycol, z, 0.075, 0.05, 6, { ...k.iron, bot: 0.7 });
    b.tube([[xcol, ycol - 0.55, z], [xcol, ycol, z + 0.55 * (i < nc - 1 ? 1 : -1)]], 0.02, 3, k.iron);            // strut
    if (i < nc - 1 && i % 2 === 0) {
      const zp = za + 0.45 + (zb - za - 0.9) * (i + 0.5) / (nc - 1), x = (xw + xo) / 2 + 0.3;
      pendant(b, x, yo + (x - xo) * slope - 0.07, zp, 0.55, k.iron, { power: 3.2 });
    }
  }
}

/** Knee-high bollard light with an opal band under its cap (where the sun-path limit rules out lamp masts). */
export function bollardLight(b, metal, o = {}) {
  const H = o.h ?? 0.95, seg = b.low ? 6 : 8;
  b.lathe(0, 0, [[0.1, 0], [0.1, 0.04], [0.07, 0.07], [0.07, H - 0.2]], seg, { ...metal, bot: 0.7 });
  b.lathe(0, 0, [[0.064, H - 0.2], [0.064, H - 0.05]], seg, S(L.ATLAS, [1.0, 0.8, 0.52], { emis: 4.5, uv0: [0, 0], rough: 0.5 }));
  b.lathe(0, 0, [[0.085, H - 0.05], [0.085, H - 0.02], [0.001, H]], seg, metal);
  b.lamp(0, H - 0.12, 0, lampLight(o.power ?? 1.5), o.range ?? 5.5, { down: 0.5 });
  b.sprite(0, H - 0.12, 0, 0.32, lampLight(0.1));
}

export { pendant };
