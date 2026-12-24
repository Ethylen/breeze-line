// Small lived-in objects: things left on tables, seats and luggage racks. Each builder appends to a
// Mesher under a placement matrix; the object's origin is the point it rests on, +Y up.
import * as THREE from 'three';
import { xf, box, rbox, cyl, loft, lathe, pipe, quad } from './mesher.js';
import { SURF } from './materials.js';
import { hex } from './mesher.js';

const mul = (m, ...rest) => rest.reduce((a, b) => a.clone().multiply(b), m);

/** Take-away paper cup with a sleeve print and a plastic lid. */
export function cup(M, atlas, m, seg = 20) {
  const body = lathe([[0.0, 0.001], [0.0275, 0.001], [0.0285, 0.004], [0.0400, 0.104], [0.0412, 0.107]], seg);
  M.add(body, m, { color: [0.86, 0.86, 0.86], rough: 0.7, surf: SURF.ATLAS, uvRect: atlas.rect('cupwrap'), ao: 0.95 });
  const lid = lathe([[0.0420, 0.103], [0.0432, 0.106], [0.0432, 0.112], [0.0405, 0.114], [0.0385, 0.120], [0.034, 0.122], [0.030, 0.1185], [0.0, 0.1185]], seg);
  M.add(lid, m, { color: hex('#2a211c'), rough: 0.32, surf: SURF.PLAIN });
}

/** Half-litre PET water bottle: clear body (glass mesher), label and cap. */
export function bottle(M, G, m, seg = 14) {
  G.add(lathe([[0.0, 0.002], [0.026, 0.002], [0.032, 0.012], [0.032, 0.062], [0.0295, 0.072], [0.032, 0.082], [0.032, 0.150], [0.027, 0.170], [0.0135, 0.194], [0.0135, 0.205]], seg), m, {});
  M.add(lathe([[0.0326, 0.086], [0.0326, 0.142]], seg), m, { color: hex('#2f6f9a'), rough: 0.45, surf: SURF.PLAIN });
  M.add(lathe([[0.0145, 0.199], [0.0155, 0.201], [0.0155, 0.214], [0.0135, 0.216], [0.0, 0.216]], seg), m, { color: hex('#2f6f9a'), rough: 0.4, surf: SURF.PLAIN });
  // the water: a slightly bluish, glossy core up to two thirds
  M.add(lathe([[0.0, 0.006], [0.0285, 0.012], [0.0285, 0.062], [0.026, 0.072], [0.0285, 0.082], [0.0285, 0.128], [0.0, 0.128]], seg), m, { color: [0.36, 0.42, 0.44], rough: 0.08, surf: SURF.PLAIN });
}

/** Folded newspaper, masthead up. */
export function newspaper(M, atlas, m) {
  const w = 0.30, d = 0.21;
  M.add(rbox(w, 0.011, d, 0.004), mul(m, xf(0, 0.0055, 0)), { color: [0.62, 0.60, 0.54], rough: 0.9, surf: SURF.CLOTH, ao: 0.9 });
  // the fold bulges a little: a second, slightly shifted layer
  M.add(rbox(w - 0.004, 0.004, d - 0.003, 0.002), mul(m, xf(0.001, 0.0125, 0.001, 0, 0.012, 0)), { color: [0.66, 0.64, 0.58], rough: 0.9, surf: SURF.CLOTH });
  const y = 0.0149, a = w / 2 - 0.003, b = d / 2 - 0.003;
  M.add(quad([-a, y, b], [a, y, b], [a, y, -b], [-a, y, -b]), mul(m, xf(0.001, 0, 0.001, 0, 0.012, 0)),
    { color: [0.88, 0.88, 0.88], rough: 0.88, surf: SURF.ATLAS, uvRect: atlas.rect('newspaper') });
}

/** Train ticket lying flat. */
export function ticket(M, atlas, m) {
  M.add(quad([-0.043, 0.0012, 0.02], [0.043, 0.0012, 0.02], [0.043, 0.0012, -0.02], [-0.043, 0.0012, -0.02]), m,
    { color: [0.9, 0.9, 0.9], rough: 0.8, surf: SURF.ATLAS, uvRect: atlas.rect('ticket') });
}

/** Folded sunglasses resting on their temples (lenses facing +Z). */
export function sunglasses(M, m) {
  const frame = { color: hex('#3b2414'), rough: 0.25, surf: SURF.PLAIN };
  const lens = { color: [0.012, 0.010, 0.008], rough: 0.04, metal: 0.0, surf: SURF.PLAIN };
  for (const s of [-1, 1]) {
    const c = [s * 0.033, 0.024, 0.0];
    M.add(cyl(0.0235, 0.0235, 0.0024, 16), mul(m, xf(c[0], c[1], c[2], Math.PI / 2 - 0.12, 0, 0, 1, 1, 0.86)), lens);
    const ring = [];
    for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; ring.push([c[0] + Math.cos(a) * 0.0245, c[1] + Math.sin(a) * 0.0212, 0.0005 + Math.sin(a) * 0.0025]); }
    M.add(pipe(ring, 0.0022, { radial: 5, bend: 0, closed: true }), m, frame);
    // temple, folded behind the lenses
    M.add(pipe([[s * 0.058, 0.030, 0.0], [s * 0.060, 0.030, -0.012], [-s * 0.040, 0.012, -0.020 - (s > 0 ? 0.006 : 0)], [-s * 0.062, 0.004, -0.024]], 0.0019, { radial: 5, bend: 0.006, bendSeg: 2 }), m, frame);
  }
  M.add(pipe([[-0.012, 0.031, 0.002], [0, 0.035, 0.004], [0.012, 0.031, 0.002]], 0.0022, { radial: 5, bend: 0.006, bendSeg: 2 }), m, frame);
}

/** Paperback lying flat. */
export function book(M, m, color = hex('#a8442c')) {
  M.add(rbox(0.125, 0.024, 0.185, 0.003), mul(m, xf(0, 0.012, 0)), { color, rough: 0.6, surf: SURF.CLOTH });
  M.add(box(0.119, 0.019, 0.186), mul(m, xf(0.004, 0.012, 0)), { color: [0.72, 0.70, 0.62], rough: 0.9, surf: SURF.GRILLE, aux: 900 });
}

/** Day pack standing upright (back panel towards -Z). */
export function backpack(M, m, color = hex('#b8862b'), lod = 2) {
  const seg = lod >= 2 ? { cs: 3, fs: 3, ss: 1 } : { cs: 2, fs: 1, ss: 1 };
  const cloth = { color, rough: 0.85, surf: SURF.CLOTH };
  M.add(loft([
    { y: 0.0, hw: 0.135, hd: 0.075, r: 0.05 }, { y: 0.03, hw: 0.150, hd: 0.090, r: 0.06 }, { y: 0.22, hw: 0.152, hd: 0.095, r: 0.06, bulge: 0.012 },
    { y: 0.36, hw: 0.140, hd: 0.085, r: 0.06, bulge: 0.008 }, { y: 0.42, hw: 0.110, hd: 0.065, r: 0.055 }, { y: 0.445, hw: 0.060, hd: 0.035, r: 0.03 },
  ], seg), m, { ...cloth, ao: (x, y) => 0.9 });
  // front pocket
  M.add(loft([{ y: 0.05, zc: 0.095, hw: 0.105, hd: 0.02, r: 0.02 }, { y: 0.08, zc: 0.10, hw: 0.115, hd: 0.03, r: 0.03, bulge: 0.008 }, { y: 0.21, zc: 0.10, hw: 0.115, hd: 0.03, r: 0.03, bulge: 0.008 }, { y: 0.235, zc: 0.095, hw: 0.10, hd: 0.018, r: 0.018 }],
    { ...seg, part: 'front' }), m, { ...cloth, color: color.map((c) => c * 0.82) });
  // zip line, haul loop, shoulder straps
  M.add(box(0.25, 0.006, 0.004), mul(m, xf(0, 0.30, 0.094)), { color: [0.03, 0.03, 0.03], rough: 0.5 });
  M.add(pipe([[-0.035, 0.44, -0.02], [-0.03, 0.485, -0.025], [0.03, 0.485, -0.025], [0.035, 0.44, -0.02]], 0.007, { radial: 5, bend: 0.02, bendSeg: 2 }), m, { color: [0.03, 0.03, 0.035], rough: 0.8, surf: SURF.CLOTH });
  for (const s of [-1, 1]) M.add(box(0.05, 0.36, 0.012), mul(m, xf(s * 0.075, 0.22, -0.098, 0.03, 0, s * 0.05)), { color: [0.035, 0.035, 0.04], rough: 0.85, surf: SURF.CLOTH });
}

/** Hard-shell cabin trolley standing on its wheels (front towards +Z). */
export function suitcase(M, m, color = hex('#1f6f78'), lod = 2) {
  const shell = { color, rough: 0.36, surf: SURF.GRAIN };
  M.add(rbox(0.38, 0.54, 0.23, 0.04, lod >= 2 ? 3 : 1), mul(m, xf(0, 0.32, 0)), shell);
  // ribs and the zip band around the middle
  for (const x of [-0.11, 0, 0.11]) M.add(rbox(0.035, 0.46, 0.01, 0.004), mul(m, xf(x, 0.32, 0.116)), { ...shell, color: color.map((c) => c * 0.8) });
  M.add(box(0.384, 0.544, 0.012), mul(m, xf(0, 0.32, 0)), { color: [0.02, 0.02, 0.022], rough: 0.6 });
  for (const s of [-1, 1]) {
    M.add(cyl(0.025, 0.025, 0.03, 10), mul(m, xf(s * 0.15, 0.025, 0.07, 0, 0, Math.PI / 2)), { color: [0.02, 0.02, 0.02], rough: 0.6 });
    M.add(cyl(0.025, 0.025, 0.03, 10), mul(m, xf(s * 0.15, 0.025, -0.07, 0, 0, Math.PI / 2)), { color: [0.02, 0.02, 0.02], rough: 0.6 });
  }
  M.add(pipe([[-0.09, 0.58, -0.07], [-0.09, 0.66, -0.07], [0.09, 0.66, -0.07], [0.09, 0.58, -0.07]], 0.008, { radial: 6, bend: 0.02, bendSeg: 2 }), m, { color: [0.6, 0.6, 0.6], rough: 0.35, metal: 1, surf: SURF.BRUSHED });
}

/** A jacket folded over (roughly 0.42 x 0.30 m footprint). */
export function jacket(M, m, color = hex('#6e3a2e'), lod = 2, sleeve = true) {
  const seg = lod >= 2 ? { cs: 3, fs: 3, ss: 1 } : { cs: 2, fs: 1, ss: 1 };
  const cloth = { color, rough: 0.9, surf: SURF.CLOTH };
  M.add(loft([{ y: 0.0, hw: 0.20, hd: 0.14, r: 0.07 }, { y: 0.03, hw: 0.215, hd: 0.15, r: 0.08, bulge: 0.01 }, { y: 0.07, hw: 0.20, hd: 0.135, r: 0.08 }, { y: 0.09, hw: 0.14, hd: 0.09, r: 0.07 }], seg), m, cloth);
  // collar roll and a sleeve hanging over the edge
  M.add(loft([{ y: 0.06, zc: -0.08, hw: 0.11, hd: 0.035, r: 0.03 }, { y: 0.10, zc: -0.085, hw: 0.12, hd: 0.04, r: 0.035 }, { y: 0.125, zc: -0.08, hw: 0.09, hd: 0.02, r: 0.02 }], seg), m, { ...cloth, color: color.map((c) => c * 0.8) });
  if (sleeve) M.add(loft([{ y: -0.20, xc: 0.17, zc: 0.13, hw: 0.045, hd: 0.02, r: 0.02 }, { y: -0.05, xc: 0.165, zc: 0.14, hw: 0.055, hd: 0.025, r: 0.025 }, { y: 0.04, xc: 0.15, zc: 0.10, hw: 0.06, hd: 0.035, r: 0.03 }], seg), m, cloth);
}

export const place = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
