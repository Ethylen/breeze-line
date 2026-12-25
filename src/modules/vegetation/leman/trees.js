// Léman trees and bushes near the line, as real geometry: trunks and limbs go into the shared wood mesh, the
// foliage of every tree is ONE merged mesh of alpha-tested cards from the Léman atlas (same technique as
// ../canopy.js: cards are lit with the normal of the whole crown volume, so a tree shades as a rounded mass).
//
//   broadleaf (lime, walnut, oak)   Lombardy poplar   fir / spruce   weeping willow   fruit tree   pollarded plane
//   + hedges and bushes
import * as THREE from 'three';
import { makeRng } from '../../../core/noise.js';
import { vertPars, vertEnd, fragPars, fragEnd, depthFragment } from '../shading.js';
import { limitShadowRange } from '../woody.js';
import { KIND } from './placement.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;

const WIND = /* glsl */`
attribute vec4 aWind;        // root x, root z, phase, bend weight (m)
attribute vec2 aMisc;        // ao, flutter amplitude (m)
vec3 canopyWind(vec3 p) {
  float g = blGust(aWind.xy, uTime);
  p.xz += blSway(aWind.xy, uTime, aWind.z) * aWind.w;
  float ph = dot(position, vec3(1.7, 2.3, 1.3)) + aWind.z * 30.0;
  float fl = sin(uTime * 4.3 + ph) + 0.6 * sin(uTime * 7.9 + ph * 1.7);
  p += vec3(BL_WIND_DIR.x * fl, 0.6 * cos(uTime * 5.1 + ph), BL_WIND_DIR.y * fl) * aMisc.y * (0.3 + g);
  return p;
}`;

const VERT = (GLSL) => /* glsl */`
#define VEG_SHADOW_PUSH 0.3
${vertPars(GLSL)}
${WIND}
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec3 aTint;
attribute vec3 aAccent;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vAccent;
varying float vAo;
void main() {
  vec3 wp = canopyWind(position);
  vN = aNormal; vUv = aUv; vTint = aTint; vAccent = aAccent; vAo = aMisc.x;
  ${vertEnd}
}`;

const FRAG = (GLSL) => /* glsl */`
${fragPars(GLSL)}
uniform sampler2D uAtlas;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vAccent;
varying float vAo;
void main() {
  vec4 tx = texture2D(uAtlas, vUv);
  float a = vegCoverage(tx.a);
  if (a < 0.12) discard;
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vN);
  vec3 alb = mix(vTint, vAccent, tx.g) * (0.40 + 0.95 * tx.r);
  float ao = vAo * mix(0.42, 1.0, tx.b);
  float shadow = mix(0.3, 1.0, getShadowMask());
  // deciduous leaves are thin: strong transmission when the low sun stands behind the crown
  vec3 col = alb * (vegAmbient(N) * ao * 1.9 + vegSun(N, V, 0.62 * (1.0 - tx.g), 0.42) * shadow * mix(0.5, 1.0, ao));
  gl_FragColor = vec4(col, a);
  ${fragEnd}
}`;

const DEPTH_VERT = (GLSL) => /* glsl */`
${GLSL.common}
uniform float uTime;
${WIND}
attribute vec2 aUv;
varying vec2 vUv;
void main() { vUv = aUv; gl_Position = projectionMatrix * viewMatrix * vec4(canopyWind(position), 1.0); }`;

// foliage tints (linear albedo) [fresh, dry / sunny variety]
const TINT = {
  [KIND.BROADLEAF]: [[0.046, 0.082, 0.024], [0.074, 0.104, 0.028]],
  [KIND.POPLAR]: [[0.052, 0.090, 0.028], [0.070, 0.104, 0.034]],
  [KIND.FIR]: [[0.020, 0.040, 0.022], [0.030, 0.050, 0.024]],
  [KIND.WILLOW]: [[0.078, 0.112, 0.050], [0.100, 0.128, 0.058]],
  [KIND.FRUIT]: [[0.050, 0.090, 0.026], [0.070, 0.105, 0.030]],
  [KIND.PLANE]: [[0.060, 0.098, 0.030], [0.080, 0.110, 0.034]],
};
const HEDGE = [[0.036, 0.064, 0.024], [0.060, 0.084, 0.030]];
const FRUIT_ACCENT = [0.42, 0.10, 0.05];

/** Build all near trees and bushes. Trunks and limbs are appended to the wood builder; returns the card mesh. */
export function createLemanTrees(ctx, shading, layout, wood, atlas) {
  const { GLSL, quality } = ctx;
  const rng = makeRng(ctx.CONFIG.seed ^ 0x2b7e11);
  const hi = quality.level >= 1;
  const B = { pos: [], nrm: [], uv: [], tint: [], accent: [], wind: [], misc: [], idxCast: [], idxRest: [], count: 0 };
  const sv = { nx: 0, ny: 1, nz: 0, ao: 1, w: 0 };

  /** One card: c centre, n plane normal, hw / hh half sizes, tile, shade(x, y, z) writes the vertex shading into sv. */
  function card(c, n, hw, hh, tile, shade, tint, accent, root, phase, flutter, caster, spin, noFlip) {
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    const nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
    let rx = nz, ry = 0, rz = -nx, rl = Math.hypot(rx, rz);
    if (rl < 0.05) { rx = 1; rz = 0; rl = 1; }
    rx /= rl; rz /= rl;
    let ux = ny * rz - nz * ry, uy = nz * rx - nx * rz, uz = nx * ry - ny * rx;
    if (spin) {
      const ca = Math.cos(spin), sa = Math.sin(spin);
      const r2 = [rx * ca + ux * sa, ry * ca + uy * sa, rz * ca + uz * sa];
      ux = ux * ca - rx * sa; uy = uy * ca - ry * sa; uz = uz * ca - rz * sa;
      rx = r2[0]; ry = r2[1]; rz = r2[2];
    }
    const col = tile % 4, row = (tile / 4) | 0, base = B.count, flip = !noFlip && rng() < 0.5 ? 1 : 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const sx = i * 2 - 1, sy = j * 2 - 1;
      const x = c[0] + rx * hw * sx + ux * hh * sy, y = c[1] + ry * hw * sx + uy * hh * sy, z = c[2] + rz * hw * sx + uz * hh * sy;
      shade(x, y, z);
      B.pos.push(x, y, z); B.nrm.push(sv.nx, sv.ny, sv.nz);
      B.uv.push((col + 0.02 + 0.96 * (flip ? 1 - i : i)) / 4, (row + 0.02 + 0.96 * j) / 4);
      B.tint.push(tint[0], tint[1], tint[2]); B.accent.push(accent[0], accent[1], accent[2]);
      B.wind.push(root[0], root[1], phase, sv.w); B.misc.push(sv.ao, flutter);
    }
    (caster ? B.idxCast : B.idxRest).push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    B.count += 4;
  }
  const sphereDir = (yMin) => { const y = lerp(yMin, 1, rng()), a = rng() * TAU, r = Math.sqrt(Math.max(0, 1 - y * y)); return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  const vary = (t, k = 0.3) => t.map((v) => v * (1 - k / 2 + k * rng()));
  const tintOf = (kind, t) => { const [a, b] = TINT[kind]; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };

  /** Ellipsoid volume shading around centre c with radii (rx, ry, rx). */
  const ellipsoidShade = (c, rx, ry, yFoot, H, flex, bias = 0.2) => (x, y, z) => {
    const dx = (x - c[0]) / rx, dy = (y - c[1]) / ry, dz = (z - c[2]) / rx;
    const l = Math.hypot(dx, dy + bias, dz) || 1;
    sv.nx = dx / l; sv.ny = (dy + bias) / l; sv.nz = dz / l;
    const rad = Math.min(1, Math.hypot(dx, dy, dz));
    sv.ao = lerp(0.5, 1.0, Math.min(1, Math.max(0, dy * 0.45 + 0.6))) * lerp(0.62, 1, rad);
    const t = Math.max(0, (y - yFoot) / H);
    sv.w = flex * t * t + 0.03 * rad;
  };

  // ---- rounded crowns: broadleaf, fruit, plane, the dome of a willow -----------------------------------------------
  function roundTree(p) {
    const near = p.near && hi, root = [p.x, p.z], phase = p.rnd, H = p.H, R = p.R, kind = p.kind;
    const small = kind === KIND.FRUIT;
    const trunkFrac = kind === KIND.PLANE ? 0.42 : kind === KIND.WILLOW ? 0.3 : small ? 0.3 : 0.26 + 0.1 * p.tint;
    const forkY = H * trunkFrac;
    const crownRy = (H - forkY * 0.8) * 0.54, cy = p.y + H - crownRy * 1.02;
    const la = p.yaw, lean = (0.01 + 0.035 * p.rnd) * H;
    const cx = p.x + Math.cos(la) * lean, cz = p.z + Math.sin(la) * lean;
    const C = [cx, cy, cz];
    const flex = (kind === KIND.WILLOW ? 0.016 : 0.007) * H;
    const r0 = small ? 0.09 + 0.012 * H : 0.1 + 0.021 * H;
    const barkKind = kind === KIND.PLANE ? 5 : 4;
    const windAt = (y) => flex * Math.pow(Math.max(0, (y - p.y) / H), 2);
    const tubeOpts = { kind: barkKind, rnd: p.tint, root, phase, caster: p.caster };
    // trunk
    const nT = near ? 6 : 4, tp = [], tr = [];
    for (let i = 0; i < nT; i++) {
      const t = i / (nT - 1), y = t * (forkY + crownRy * 0.25);
      const o = lean * t * t + Math.sin(t * 3 + la) * 0.05 * H * 0.1 * t;
      tp.push([p.x + Math.cos(la) * o, p.y + y, p.z + Math.sin(la) * o]);
      tr.push(r0 * (1 - 0.4 * t) * (1 + 0.5 * Math.exp(-y / 0.45)));
    }
    wood.tube(tp, tr, near ? 8 : 5, { ...tubeOpts, wind: (i) => windAt(tp[i][1]) });
    // limbs into the crown
    const fork = tp[nT - 2];
    const nL = small ? 3 : 3 + (rng() * 3 | 0);
    for (let i = 0; i < nL; i++) {
      const a = p.yaw + (i + (rng() - 0.5) * 0.5) * TAU / nL, rr = R * (0.5 + 0.25 * rng());
      const end = [cx + Math.cos(a) * rr, cy + crownRy * (0.05 + 0.4 * rng()), cz + Math.sin(a) * rr];
      const segs = near ? 4 : 2, pts = [], radii = [];
      for (let k = 0; k <= segs; k++) {
        const t = k / segs, e = Math.pow(t, 0.8), u = Math.pow(t, 1.25);
        pts.push([lerp(fork[0], end[0], e), lerp(fork[1], end[1], u), lerp(fork[2], end[2], e)]);
        radii.push(lerp(r0 * 0.4, r0 * 0.1, t));
      }
      wood.tube(pts, radii, near ? 6 : 4, { ...tubeOpts, wind: (k) => windAt(pts[k][1]), v0: rng() * 5 });
    }
    // foliage
    const tint = tintOf(kind, p.tint), accent = kind === KIND.FRUIT && p.rnd < 0.6 ? FRUIT_ACCENT : tint;
    const tiles = kind === KIND.FRUIT ? [8, 8] : kind === KIND.PLANE ? [9, 9] : kind === KIND.WILLOW ? [2, 3] : p.tint < 0.5 ? [0, 1] : [1, 9];
    const shade = ellipsoidShade(C, R, crownRy, p.y, H, flex);
    const flutter = kind === KIND.WILLOW ? 0.035 : 0.022;
    // two upright sheets through the middle: the crown is never a hollow shell
    for (let i = 0; i < 2; i++) {
      const a = p.yaw + i * Math.PI / 2 + (rng() - 0.5) * 0.4;
      card([cx, cy, cz], [Math.cos(a), (rng() - 0.5) * 0.15, Math.sin(a)], R * 0.92, crownRy * 0.95, tiles[i % 2], shade, tint, accent, root, phase, flutter, p.caster, 0);
    }
    const nLobes = small ? (near ? 6 : 4) : near ? 11 : quality.level >= 2 ? 8 : 6;
    const perLobe = small ? 3 : near ? 6 : 4;
    for (let l = 0; l < nLobes; l++) {
      const d = sphereDir(-0.35), k = 0.5 + 0.22 * rng();
      const L = [cx + d[0] * R * k, cy + d[1] * crownRy * k, cz + d[2] * R * k];
      const rl = R * (small ? 0.5 : 0.42) * (0.85 + 0.35 * rng());
      for (let q = 0; q < perLobe; q++) {
        const e = sphereDir(-0.5);
        const c = [L[0] + e[0] * rl * 0.6, L[1] + e[1] * rl * 0.5, L[2] + e[2] * rl * 0.6];
        const n = [e[0] + d[0] * 0.6 + (rng() - 0.5) * 0.5, e[1] * 0.8 + d[1] * 0.4 + (rng() - 0.5) * 0.4, e[2] + d[2] * 0.6 + (rng() - 0.5) * 0.5];
        const hs = rl * (0.8 + 0.3 * rng());
        card(c, n, hs, hs * 0.9, tiles[rng() < 0.5 ? 0 : 1], shade, vary(tint), accent, root, phase, flutter, p.caster, rng() * TAU);
      }
    }
    if (kind === KIND.WILLOW) {
      // the curtain: long shoots hanging from the rim of the dome almost to the ground
      const nC = near ? 13 : 9, a0 = rng() * TAU;
      const wt = tintOf(KIND.WILLOW, Math.min(1, p.tint + 0.3));
      for (let i = 0; i < nC; i++) {
        // a ragged skirt: strands of different length at different depths, never a lampshade
        const a = a0 + i * TAU / nC + (rng() - 0.5) * 0.5, rr = R * (0.38 + 0.44 * rng());
        // (hung well inside the dome's rim, ending at very different heights: a mound with a torn hem, not a drum)
        const top = cy + crownRy * (-0.15 + 0.45 * rng()), bot = p.y + 0.9 + (top - p.y - 0.9) * (i % 3 === 0 ? 0.08 + 0.3 * rng() : 0.35 + 0.5 * rng());
        const c = [cx + Math.cos(a) * rr, (top + bot) / 2, cz + Math.sin(a) * rr];
        card(c, [Math.cos(a) + (rng() - 0.5) * 0.5, 0, Math.sin(a) + (rng() - 0.5) * 0.5], R * (0.22 + 0.14 * rng()), (top - bot) / 2, 6 + (rng() < 0.5 ? 0 : 1), (x, y, z) => {
          shade(x, y, z);
          const t = Math.max(0, (top - y) / (top - bot));
          sv.w += 0.25 * t * t; sv.ao = lerp(1.0, 0.72, t);
        }, vary(wt, 0.2), wt, root, phase, 0.05, p.caster, 0);
      }
    }
  }

  // ---- Lombardy poplar -------------------------------------------------------------------------------------------------
  function poplar(p) {
    const near = p.near && hi, root = [p.x, p.z], phase = p.rnd, H = p.H, R = p.R;
    const flex = 0.016 * H;
    const windAt = (y) => flex * Math.pow(Math.max(0, (y - p.y) / H), 2);
    const tp = [], tr = [], nT = near ? 6 : 4;
    for (let i = 0; i < nT; i++) { const t = i / (nT - 1); tp.push([p.x, p.y + t * H * 0.82, p.z]); tr.push((0.11 + 0.011 * H) * (1 - 0.85 * t) * (1 + 0.4 * Math.exp(-t * H / 0.5))); }
    wood.tube(tp, tr, near ? 7 : 5, { kind: 4, rnd: p.tint, root, phase, caster: p.caster, wind: (i) => windAt(tp[i][1]) });
    const tint = tintOf(KIND.POPLAR, p.tint);
    const prof = (t) => R * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.16)), 0.75) * (1 - 0.5 * t) + 0.12;
    const shade = (x, y, z) => {
      const t = Math.min(1, Math.max(0, (y - p.y) / H)), r = prof(t) + 0.2;
      const dx = (x - p.x) / r, dz = (z - p.z) / r, l = Math.hypot(dx, 0.3, dz) || 1;
      sv.nx = dx / l; sv.ny = 0.3 / l; sv.nz = dz / l;
      sv.ao = lerp(0.55, 1.0, Math.min(1, Math.hypot(dx, dz))) * lerp(0.7, 1, t);
      sv.w = flex * t * t + 0.03 * t;
    };
    const n = near ? 46 : quality.level >= 2 ? 30 : 22, a0 = rng() * TAU;
    for (let i = 0; i < n; i++) {
      const t = 0.09 + 0.9 * (i + rng() * 0.8) / n, r = prof(t), a = a0 + i * 2.39996;
      const y = p.y + t * H;
      const c = [p.x + Math.cos(a) * r * 0.5, y, p.z + Math.sin(a) * r * 0.5];
      const nrm = [Math.cos(a) + (rng() - 0.5) * 0.9, 0.15 + rng() * 0.3, Math.sin(a) + (rng() - 0.5) * 0.9];
      const hw = Math.max(0.7, r * 0.95) * (0.85 + 0.3 * rng());
      card(c, nrm, hw, hw * 1.35, 2 + (rng() < 0.3 ? 1 : 0), shade, vary(tint), tint, root, phase, 0.03, p.caster, (rng() - 0.5) * 0.6);
    }
  }

  // ---- fir / spruce --------------------------------------------------------------------------------------------------------
  function fir(p) {
    const near = p.near && hi, root = [p.x, p.z], phase = p.rnd, H = p.H, R = p.R;
    const flex = 0.006 * H;
    const windAt = (y) => flex * Math.pow(Math.max(0, (y - p.y) / H), 2);
    const tp = [], tr = [], nT = 4;
    for (let i = 0; i < nT; i++) { const t = i / (nT - 1); tp.push([p.x, p.y + t * H * 0.9, p.z]); tr.push((0.09 + 0.014 * H) * (1 - 0.9 * t)); }
    wood.tube(tp, tr, near ? 7 : 5, { kind: 4, rnd: 0.2 * p.tint, root, phase, caster: p.caster, wind: (i) => windAt(tp[i][1]) });
    const tint = tintOf(KIND.FIR, p.tint), tip = tint.map((v, i) => v * [1.5, 1.6, 1.2][i]);
    const shade = (x, y, z) => {
      const t = Math.min(1, Math.max(0, (y - p.y) / H)), r = R * (1 - t) + 0.4;
      const dx = (x - p.x) / r, dz = (z - p.z) / r, l = Math.hypot(dx, 0.55, dz) || 1;
      sv.nx = dx / l; sv.ny = 0.55 / l; sv.nz = dz / l;
      sv.ao = lerp(0.4, 1.0, Math.min(1, Math.hypot(dx, dz) * 1.1)) * lerp(0.75, 1, t);
      sv.w = flex * t * t;
    };
    // the silhouette: two crossed sheets of the whole-tree painting
    for (let i = 0; i < 2; i++) {
      const a = p.yaw + i * Math.PI / 2;
      card([p.x, p.y + H * 0.5, p.z], [Math.cos(a), 0, Math.sin(a)], R * 1.55, H * 0.5, 14, shade, tint, [0.07, 0.05, 0.04], root, phase, 0.01, p.caster, 0, true);
    }
    // tiers of drooping boughs
    const nTier = Math.round(H / (near ? 1.25 : 1.9));
    for (let j = 0; j < nTier; j++) {
      const t = (j + 0.5) / nTier, yT = p.y + H * (0.13 + 0.8 * t), rT = R * Math.pow(1 - t, 0.85) + 0.3;
      const k = t > 0.75 ? 3 : near ? 5 : 4, a0 = rng() * TAU, droop = 0.36 + 0.2 * (1 - t);
      for (let q = 0; q < k; q++) {
        const a = a0 + (q + (rng() - 0.5) * 0.4) * TAU / k;
        const c = [p.x + Math.cos(a) * rT * 0.5, yT - rT * 0.5 * Math.sin(droop) + rT * 0.12, p.z + Math.sin(a) * rT * 0.5];
        // plane containing the outward-and-down bough direction; the tile's branch runs along the card's v axis
        const n = [Math.cos(a) * Math.sin(droop), Math.cos(droop), Math.sin(a) * Math.sin(droop)];
        card(c, n, rT * 0.62, rT * 0.56, 4 + (rng() < 0.5 ? 0 : 1), shade, vary(tint, 0.25), tip, root, phase, 0.012, p.caster, Math.PI);
      }
    }
  }

  for (const p of layout.trees) {
    if (p.kind === KIND.POPLAR) poplar(p); else if (p.kind === KIND.FIR) fir(p); else roundTree(p);
  }

  // ---- hedges and bushes: mounds of leaf sprays ---------------------------------------------------------------------------
  for (const p of layout.shrubs) {
    const root = [p.x, p.z], phase = p.rnd, hw = p.w / 2, h = p.h;
    const tint = HEDGE[0].map((v, i) => lerp(v, HEDGE[1][i], p.dry) * (0.88 + 0.24 * p.rnd));
    const shade = (x, y, z) => {
      const dx = (x - p.x) / hw, dy = (y - p.y) / h, dz = (z - p.z) / hw;
      const l = Math.hypot(dx, dy + 0.35, dz) || 1;
      sv.nx = dx / l; sv.ny = (dy + 0.35) / l; sv.nz = dz / l;
      const t = Math.min(1.2, Math.max(0, dy));
      sv.ao = lerp(0.36, 1.0, Math.min(1, t * 1.15));
      sv.w = 0.04 * Math.pow(t, 1.3) * h;
    };
    const n = Math.round(Math.min(hi ? 11 : 7, (4 + p.w * 2.0) * (hi ? 1 : 0.7)));
    for (let i = 0; i < n; i++) {
      if (i < 2) {
        const a = p.yaw + i * Math.PI / 2 + (rng() - 0.5) * 0.5;
        card([p.x, p.y + h * 0.5, p.z], [Math.cos(a), (rng() - 0.5) * 0.2, Math.sin(a)], hw * 0.98, h * 0.56, 3, shade, tint, tint, root, phase, 0.014, p.caster, 0);
        continue;
      }
      const d = sphereDir(0.08);
      const c = [p.x + d[0] * hw * 0.62, p.y + d[1] * h * 0.66 + h * 0.08, p.z + d[2] * hw * 0.62];
      const nrm = [d[0] + (rng() - 0.5) * 0.6, d[1] * 0.7 + (rng() - 0.5) * 0.4, d[2] + (rng() - 0.5) * 0.6];
      const hs = Math.max(hw * 0.62, 0.3) * (0.8 + 0.35 * rng());
      card(c, nrm, hs, Math.min(hs, h * 0.62 + 0.15), rng() < 0.6 ? 3 : 2, shade, vary(tint, 0.36), tint, root, phase, 0.014, p.caster, rng() * TAU);
    }
  }

  // ---- mesh -------------------------------------------------------------------------------------------------------------------
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
  g.setAttribute('aNormal', new THREE.Float32BufferAttribute(B.nrm, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(B.uv, 2));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(B.tint, 3));
  g.setAttribute('aAccent', new THREE.Float32BufferAttribute(B.accent, 3));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(B.wind, 4));
  g.setAttribute('aMisc', new THREE.Float32BufferAttribute(B.misc, 2));
  const casterIndexCount = B.idxCast.length, idx = B.idxCast.concat(B.idxRest);
  g.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();

  const atlasUniforms = { uAtlas: { value: atlas } };
  const material = new THREE.ShaderMaterial({
    name: 'veg-leman-canopy', uniforms: shading.litUniforms(atlasUniforms), lights: true, fog: false, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: VERT(GLSL), fragmentShader: FRAG(GLSL),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'vegetation-canopy';
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = !!quality.shadows && casterIndexCount > 0;
  if (mesh.castShadow) {
    mesh.customDepthMaterial = new THREE.ShaderMaterial({
      name: 'veg-leman-canopy-depth', uniforms: { uTime: shading.uniforms.uTime, uAtlas: atlasUniforms.uAtlas }, side: THREE.DoubleSide,
      vertexShader: DEPTH_VERT(GLSL), fragmentShader: depthFragment,
    });
    limitShadowRange(mesh, casterIndexCount);
  }
  return { mesh, triangles: idx.length / 3 };
}
