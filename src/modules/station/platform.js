// Platforms, forecourt paving and boundary fences.
//
// STATION FRAME (used by all layout code): x = distance inland from the track centre line,
// y = height above the platform top, z = world z. The entry file sets the builder matrix accordingly.
import { L, S } from './builder.js';

export const EDGE = 1.62;            // platform edge from the track centre (world.PLATFORM_EDGE_OFFSET)
const DROP = 1.58;                   // platform top -> a little below the track formation

/** Ground style: receives shadows and lamp light but does not cast (bucket 'ground'). */
export const G = (layer, tint, o = {}) => S(layer, tint, { b: 'ground', ...o });

/**
 * Floor made of irregular bays along z with slightly different tints and texture offsets: asphalt laid
 * and patched over decades, or paving re-laid in sections. o.trench = probability of a narrow service
 * trench repair between two bays.
 */
export function patchedFloor(b, x0, x1, z0, z1, y, st, o = {}) {
  const rng = b.rng, cell = o.cell ?? 1.0;
  const vary = o.vary ?? 0.14;
  let z = z0;
  while (z < z1 - 0.01) {
    let len = (o.bay ?? 7) * (0.5 + rng());
    if (z + len > z1 - 1.5) len = z1 - z;
    const k = 1 + (rng() - 0.5) * 2 * vary;
    b.floor(x0, z, x1, z + len, y, { ...st, tint: st.tint.map((c) => c * k) }, cell);
    z += len;
    if (z < z1 - 2 && rng() < (o.trench ?? 0)) {
      const w = 0.45 + rng() * 0.5;
      b.floor(x0, z, x1, z + w, y, { ...st, tint: st.tint.map((c) => c * (o.trenchTint ?? 0.62)) }, cell);
      z += w;
    }
  }
}

/**
 * The platform body: coping, tactile strip, safety line, surface, face wall and ramped ends.
 * p: { z0, z1, xb (back edge), surface, coping, face, line (tint multiplier of the painted line), tactile }
 */
export function platform(b, p) {
  const { z0, z1, xb } = p;
  const copeTop = { ...p.coping, rot: true };
  const xc = EDGE + 0.52, xt = xc + 0.4, xl0 = xt + 0.07, xl1 = xl0 + 0.11;

  // --- top surface, from the edge inwards ---
  b.floor(EDGE, z0, xc, z1, 0, copeTop, 1.0);
  b.floor(xc, z0, xt, z1, 0, p.tactile, 1.0);
  b.floor(xt, z0, xl0, z1, 0, p.surface, 1.0);
  // painted safety line, worn away in places (short dashes of missing paint)
  for (let z = z0; z < z1 - 0.01;) {
    const len = Math.min(z1 - z, 2 + b.rng() * 9);
    b.floor(xl0, z, xl1, z + len, 0, { ...p.line, tint: p.line.tint.map((c) => c * (0.7 + 0.4 * b.rng())) }, 1.0);
    z += len;
    if (z < z1 - 1) { const gap = 0.15 + b.rng() * 0.5; b.floor(xl0, z, xl1, z + gap, 0, p.surface, 1.0); z += gap; }
  }
  patchedFloor(b, xl1, xb, z0, z1, 0, p.surface, { trench: 0.3, cell: 0.9 });

  // --- coping nose and face wall towards the track ---
  const nose = 0.12, setback = 0.07;
  const seg = 4;
  for (let z = z0; z < z1 - 0.01; z += seg) {
    const za = z, zb = Math.min(z1, z + seg);
    b.quad([EDGE, -nose, za], [EDGE, -nose, zb], [EDGE, 0, zb], [EDGE, 0, za], p.coping, null, [0.8, 0.8, 1, 1]);
    b.quad([EDGE, -nose, za], [EDGE + setback, -nose, za], [EDGE + setback, -nose, zb], [EDGE, -nose, zb], { ...p.coping, tint: p.coping.tint.map((c) => c * 0.5) });
    // the wall gets darker towards the ballast (brake dust, rust water, weeds)
    b.quad([EDGE + setback, -DROP, za], [EDGE + setback, -DROP, zb], [EDGE + setback, -nose, zb], [EDGE + setback, -nose, za], p.face, null, [0.5, 0.5, 0.78, 0.78]);
  }

  // --- ramped ends ---
  for (const end of [1, -1]) {
    b.push().translate(0, 0, end > 0 ? z1 : z0);
    if (end < 0) b.scale(1, 1, -1);
    rampEnd(b, p);
    b.pop();
  }
}

/** One platform end in a frame whose +z points away from the platform (origin at the platform end). */
function rampEnd(b, p) {
  const Lr = p.rampLen ?? 7.5, h = DROP - 0.1, xr = p.rampX ?? 5.0, xb = p.xb;
  const xc = EDGE + 0.52, setback = 0.07;
  const n = 5;
  const copeTop = { ...p.coping, rot: true };
  for (let i = 0; i < n; i++) {
    const za = Lr * i / n, zb = Lr * (i + 1) / n, ya = -h * i / n, yb = -h * (i + 1) / n;
    b.quad([EDGE, yb, zb], [xc, yb, zb], [xc, ya, za], [EDGE, ya, za], copeTop);
    b.quad([xc, yb, zb], [xr, yb, zb], [xr, ya, za], [xc, ya, za], p.surface);
    // track-side cheek
    b.quad([EDGE, -DROP, za], [EDGE, -DROP, zb], [EDGE, yb, zb], [EDGE, ya, za], p.face, null, [0.5, 0.5, 0.8, 0.8]);
  }
  b.quad([EDGE, -DROP, Lr], [xr, -DROP, Lr], [xr, -h, Lr], [EDGE, -h, Lr], p.face);
  // retaining wall between the ramp and the bank, with a coping and the platform end wall behind it
  const wall = p.face, t = 0.32;
  b.box(xr, -DROP, 0, xr + t, 0.0, Lr + 0.3, { ...wall, bot: 0.6 }, 'xXZ');
  b.box(xr - 0.04, 0.0, -0.02, xr + t + 0.04, 0.07, Lr + 0.34, p.coping, 'xXyYZz');
  b.box(xr + t, -DROP, -0.3, xb, 0.0, 0, { ...wall, bot: 0.6 }, 'Z');
  // steel handrail on the wall
  const rail = p.railing;
  if (rail) {
    for (let i = 0; i <= 4; i++) { const z = 0.2 + (Lr - 0.2) * i / 4; b.cyl(xr + t / 2, 0.07, 1.02, z, 0.022, 0.022, 6, rail); }
    b.tube([[xr + t / 2, 1.02, 0.1], [xr + t / 2, 1.02, Lr + 0.1]], 0.026, 6, rail, true);
    b.tube([[xr + t / 2, 0.56, 0.2], [xr + t / 2, 0.56, Lr]], 0.018, 5, rail);
  }
}

/** Precast concrete post-and-rail fence (the classic French railway fence) from za to zb at x. */
export function concreteFence(b, x, za, zb, st, o = {}) {
  const pitch = 2.0, n = Math.max(1, Math.round(Math.abs(zb - za) / pitch)), dz = (zb - za) / n;
  const hgt = o.h ?? 1.2;
  for (let i = 0; i <= n; i++) {
    const z = za + i * dz, lean = (b.rng() - 0.5) * 0.03;
    b.push().translate(x, 0, z).rotateZ(lean);
    b.box(-0.06, -0.1, -0.06, 0.06, hgt, 0.06, { ...st, bot: 0.6 }, 'xXzZ');
    // pointed post head
    b.quad([-0.06, hgt, 0.06], [0.06, hgt, 0.06], [0, hgt + 0.07, 0], [0, hgt + 0.07, 0], st);
    b.quad([0.06, hgt, -0.06], [-0.06, hgt, -0.06], [0, hgt + 0.07, 0], [0, hgt + 0.07, 0], st);
    b.quad([0.06, hgt, 0.06], [0.06, hgt, -0.06], [0, hgt + 0.07, 0], [0, hgt + 0.07, 0], st);
    b.quad([-0.06, hgt, -0.06], [-0.06, hgt, 0.06], [0, hgt + 0.07, 0], [0, hgt + 0.07, 0], st);
    b.pop();
  }
  // rails: slightly sagging / displaced so the run is not ruler straight
  for (const y of [hgt - 0.14, hgt - 0.58, hgt - 1.0]) {
    if (y < 0.1) continue;
    for (let i = 0; i < n; i++) {
      if (b.rng() < (o.missing ?? 0.04)) continue;
      const z = za + i * dz, dy = (b.rng() - 0.5) * 0.02;
      b.box(x - 0.025, y - 0.045 + dy, z, x + 0.025, y + 0.045 + dy, z + dz, st, 'xXyY');
    }
  }
}

/** Low rendered wall with a coping and a painted steel railing on top (resort promenade). */
export function wallAndRailing(b, x, za, zb, wallSt, copeSt, railSt, o = {}) {
  const hw = o.wallH ?? 0.5, t = 0.3, top = o.h ?? 1.05;
  const z0 = Math.min(za, zb), z1 = Math.max(za, zb);
  for (let z = z0; z < z1 - 0.01; z += 4) {
    const ze = Math.min(z1, z + 4);
    b.box(x - t / 2, -0.08, z, x + t / 2, hw, ze, { ...wallSt, bot: 0.7 }, 'xX');
  }
  b.box(x - t / 2, -0.08, z0, x + t / 2, hw, z1, wallSt, 'zZ');
  b.box(x - t / 2 - 0.04, hw, z0 - 0.04, x + t / 2 + 0.04, hw + 0.07, z1 + 0.04, { ...copeSt, rot: true }, 'xXyYzZ');
  const n = Math.max(1, Math.round((z1 - z0) / 1.5)), dz = (z1 - z0) / n;
  for (let i = 0; i <= n; i++) b.cyl(x, hw + 0.07, top, z0 + i * dz, 0.02, 0.02, 5, railSt);
  b.tube([[x, top, z0], [x, top, z1]], 0.026, 6, railSt, true);
  b.tube([[x, hw + 0.07 + (top - hw) * 0.5, z0], [x, hw + 0.07 + (top - hw) * 0.5, z1]], 0.014, 5, railSt);
}
