// Leafy volumes built from alpha-tested cards of the foliage atlas: umbrella-pine crowns (plus their trunks
// and limbs, which go into the wood mesh), maquis / tamarisk / oleander / broom shrubs, dwarf fan palms and
// dune pioneers; agave rosettes (solid leaves, wood mesh). All cards of all plants are ONE merged mesh.
//
// Cards lie roughly on the surface of the lumps that make up a crown, but they are LIT with the normal of
// the whole crown volume (direction from the crown centre), so a tree shades as a rounded mass with a sunlit
// and a shaded side instead of as a pile of flat cards.
import * as THREE from 'three';
import { makeRng } from '../../core/noise.js';
import { vertPars, vertEnd, fragPars, fragEnd, depthFragment } from './shading.js';
import { limitShadowRange } from './woody.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;

const WIND = /* glsl */`
attribute vec4 aWind;        // root x, root z, phase, bend weight (m)
attribute vec2 aMisc;        // ao, flutter amplitude (m)
vec3 canopyWind(vec3 p) {
  float g = blGust(aWind.xy, uTime);
  p.xz += blSway(aWind.xy, uTime, aWind.z) * aWind.w;
  // leaves shiver: every card corner moves a little on its own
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
uniform vec2 uAtlasSize;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vAccent;
varying float vAo;
void main() {
  vec4 tx = texture2D(uAtlas, vUv);
  float a = vegCoverage(tx.a, vUv * uAtlasSize, 0.42);
  if (a < 0.12) discard;
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vN);
  vec3 alb = mix(vTint, vAccent, tx.g) * (0.40 + 0.95 * tx.r);
  float ao = vAo * mix(0.42, 1.0, tx.b);
  // a crown is porous: light filters and scatters through it, so its self-shadow is never black
  float shadow = mix(0.3, 1.0, getShadowMask());
  vec3 col = alb * (vegAmbient(N) * ao + vegSun(N, V, 0.5 * (1.0 - tx.g), 0.42) * shadow * mix(0.55, 1.0, ao));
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

// species palettes (linear albedo): [fresh, dry] foliage tints and the accent (flowers / seed)
const SHRUB = [
  { tiles: [2, 3], a: [0.046, 0.068, 0.026], b: [0.088, 0.088, 0.040], flex: 0.035, flutter: 0.012 },    // maquis: dark olive
  { tiles: [4, 5], a: [0.070, 0.098, 0.058], b: [0.105, 0.120, 0.075], flex: 0.110, flutter: 0.035 },    // tamarisk: feathery grey-green
  { tiles: [6, 7], a: [0.040, 0.078, 0.030], b: [0.060, 0.090, 0.036], flex: 0.070, flutter: 0.020 },    // oleander
  { tiles: [8, 9], a: [0.060, 0.100, 0.030], b: [0.090, 0.110, 0.040], flex: 0.100, flutter: 0.025 },    // broom
  { tiles: [10, 11], a: [0.060, 0.098, 0.044], b: [0.090, 0.110, 0.055], flex: 0.060, flutter: 0.030 },  // dwarf fan palm
  { tiles: [2, 3], a: [0.100, 0.125, 0.082], b: [0.150, 0.150, 0.100], flex: 0.020, flutter: 0.010 },    // dune pioneer cushion
];
const OLEANDER = [[0.46, 0.09, 0.17], [0.50, 0.17, 0.25], [0.50, 0.48, 0.43], [0.40, 0.035, 0.06]];
const BROOM = [0.46, 0.33, 0.03];

/**
 * Build pines, shrubs and agaves. Layout lists must be sorted shadow casters first. Trunks, limbs and agave
 * leaves are appended to the wood builder; returns the card mesh.
 */
export function createCanopy(ctx, shading, layout, wood, atlas) {
  const { GLSL, quality } = ctx;
  const rng = makeRng(ctx.CONFIG.seed ^ 0xc4a9);
  const hi = quality.level >= 1;
  const B = { pos: [], nrm: [], uv: [], tint: [], accent: [], wind: [], misc: [], idxCast: [], idxRest: [], count: 0 };

  /**
   * One card. c centre, n plane normal (need not be unit), hw/hh half sizes, tile atlas index.
   * shade(x, y, z) -> writes the volume normal + ao + bend weight of a vertex into `sv`.
   */
  const sv = { nx: 0, ny: 1, nz: 0, ao: 1, w: 0 };
  function card(c, n, hw, hh, tile, shade, tint, accent, root, phase, flutter, caster, upHint) {
    let nl = Math.hypot(n[0], n[1], n[2]) || 1;
    const nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
    // right = up x n (falls back to X when the card is horizontal), up = n x right
    let rx = nz, ry = 0, rz = -nx, rl = Math.hypot(rx, rz);
    if (rl < 0.05) { rx = 1; rz = 0; rl = 1; }
    rx /= rl; rz /= rl;
    let ux = ny * rz - nz * ry, uy = nz * rx - nx * rz, uz = nx * ry - ny * rx;
    if (upHint) {
      // spin the card in its plane by a random angle so tiles never line up
      const a = upHint, ca = Math.cos(a), sa = Math.sin(a);
      const r2 = [rx * ca + ux * sa, ry * ca + uy * sa, rz * ca + uz * sa];
      ux = ux * ca - rx * sa; uy = uy * ca - ry * sa; uz = uz * ca - rz * sa;
      rx = r2[0]; ry = r2[1]; rz = r2[2];
    }
    const col = tile % 4, row = (tile / 4) | 0, base = B.count, flip = rng() < 0.5 ? 1 : 0;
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

  // ---- umbrella (stone) pines ---------------------------------------------------------------------------
  for (const p of layout.pines) {
    const near = p.near && hi, s = p.scale, root = [p.x, p.z], phase = p.tint;
    const H = 10.5 * s * (0.92 + 0.2 * rng());            // top of the crown
    const Tc = 2.5 * s * (0.9 + 0.3 * rng());             // crown thickness
    const Rc = 4.7 * s * (0.88 + 0.3 * rng());            // crown radius
    const Hc = H - Tc;                                    // underside of the crown
    const forkY = Hc - 1.6 * s * (0.8 + 0.5 * rng());      // heights are above the foot (p.y) until used
    const la = rng() * TAU, lean = (0.04 + 0.09 * rng()) * H, bendW = 0.006 * H;
    const radial = near ? 8 : 5;
    const windAt = (y) => bendW * Math.pow(Math.max(0, (y - p.y) / H), 2);
    const tubeOpts = { kind: 2, rnd: p.tint, root, phase, caster: p.caster };
    // trunk: bare, gently curved, swollen at the foot
    const tp = [], tr = [], nT = near ? 8 : 5;
    for (let i = 0; i < nT; i++) {
      const t = i / (nT - 1), y = t * (forkY + 0.3);
      const o = lean * (t * t * 0.7 + 0.3 * t) + Math.sin(t * 4 + la) * 0.12 * s * t;
      tp.push([p.x + Math.cos(la) * o, p.y + y, p.z + Math.sin(la) * o]);
      tr.push(s * (0.30 - 0.11 * t) * (1 + 0.45 * Math.exp(-y / 0.5)));
    }
    wood.tube(tp, tr, radial, { ...tubeOpts, wind: (i) => windAt(tp[i][1]) });
    const fork = tp[nT - 1], cx = fork[0] + Math.cos(la) * lean * 0.15, cz = fork[2] + Math.sin(la) * lean * 0.15;
    const crownC = [cx, Hc + p.y + Tc * 0.15, cz];
    // limbs: umbrella ribs, each forking once
    const nL = 3 + (rng() * 3 | 0), pads = [], a0 = p.yaw;
    const limb = (from, to, r0, r1, segs, rad) => {
      const pts = [], radii = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs, e = Math.pow(t, 0.75), u = Math.pow(t, 1.5);     // out first, then up
        pts.push([lerp(from[0], to[0], e), lerp(from[1], to[1], u), lerp(from[2], to[2], e)]);
        radii.push(lerp(r0, r1, t));
      }
      wood.tube(pts, radii, rad, { ...tubeOpts, wind: (i) => windAt(pts[i][1]), v0: rng() * 5 });
      return pts;
    };
    for (let i = 0; i < nL; i++) {
      const a = a0 + (i + (rng() - 0.5) * 0.5) * TAU / nL, rr = Rc * (0.42 + 0.14 * rng());
      const end = [cx + Math.cos(a) * rr, p.y + Hc + Tc * 0.3, cz + Math.sin(a) * rr];
      const pts = limb([fork[0], fork[1] - 0.25, fork[2]], end, 0.16 * s, 0.085 * s, near ? 5 : 3, near ? 6 : 4);
      pads.push([end[0], end[1] + Tc * 0.28, end[2], 0.6]);
      const mid = pts[pts.length - 2];
      for (const side of [-1, 1]) {
        const b = a + side * (0.42 + 0.3 * rng()), r2 = Rc * (0.74 + 0.2 * rng());
        const tip = [cx + Math.cos(b) * r2, p.y + Hc + Tc * (0.18 + 0.12 * rng()), cz + Math.sin(b) * r2];
        if (near) limb(mid, tip, 0.08 * s, 0.032 * s, 3, 4);
        pads.push([tip[0], tip[1] + Tc * 0.16, tip[2], 1]);
      }
    }
    for (let i = 0; i < 2; i++) { const a = rng() * TAU, r = Rc * 0.2 * rng(); pads.push([cx + Math.cos(a) * r, p.y + Hc + Tc * 0.62, cz + Math.sin(a) * r, 0.3]); }
    // needle cards on the pads
    const tint = [lerp(0.048, 0.074, p.tint), lerp(0.078, 0.104, p.tint), lerp(0.030, 0.038, p.tint)];
    const flexC = bendW, perPad = near ? 8 : quality.level >= 2 ? 6 : 5;
    const shade = (x, y, z) => {
      const dx = (x - crownC[0]) / Rc, dy = (y - crownC[1]) / (Tc * 0.75), dz = (z - crownC[2]) / Rc;
      const l = Math.hypot(dx, dy + 0.25, dz) || 1;
      sv.nx = dx / l; sv.ny = (dy + 0.25) / l; sv.nz = dz / l;
      const hgt = (y - (p.y + Hc)) / Tc;
      sv.ao = lerp(0.6, 1.0, Math.min(1, Math.max(0, hgt * 0.9 + 0.15))) * lerp(0.78, 1, Math.min(1, Math.hypot(dx, dz)));
      sv.w = flexC * (1 + 0.6 * Math.max(0, hgt)) + 0.02 * Math.hypot(dx, dz);
    };
    for (const pad of pads) {
      const rp = Rc * (0.35 + 0.1 * rng()) * (0.85 + 0.15 * pad[3]);
      for (let k = 0; k < perPad; k++) {
        const d = sphereDir(-0.45);
        const c = [pad[0] + d[0] * rp * 0.75, pad[1] + d[1] * Tc * 0.34, pad[2] + d[2] * rp * 0.75];
        const n = [d[0] + (rng() - 0.5) * 0.7, d[1] * 0.8 + (rng() - 0.5) * 0.5, d[2] + (rng() - 0.5) * 0.7];
        const hs = rp * (0.62 + 0.25 * rng());
        card(c, n, hs, hs * 0.82, p.variant + (rng() < 0.3 ? 1 - 2 * p.variant : 0), shade, tint.map((v) => v * (0.85 + 0.3 * rng())), tint, root, phase, 0.02, p.caster, rng() * TAU);
      }
    }
  }

  // ---- shrubs ---------------------------------------------------------------------------------------------
  for (const p of layout.shrubs) {
    const sp = SHRUB[p.species], root = [p.x, p.z], phase = p.rnd;
    const tint = sp.a.map((v, i) => lerp(v, sp.b[i], p.dry) * (0.88 + 0.24 * p.rnd));
    const accent = p.species === 2 ? OLEANDER[(p.rnd * 3.999 * 7) % 4 | 0] : p.species === 3 ? BROOM : tint;
    const hw = p.w / 2, h = p.h;
    const shade = (x, y, z) => {
      const dx = (x - p.x) / hw, dy = (y - p.y) / h, dz = (z - p.z) / hw;
      const l = Math.hypot(dx, dy + 0.35, dz) || 1;
      sv.nx = dx / l; sv.ny = (dy + 0.35) / l; sv.nz = dz / l;
      const t = Math.min(1.2, Math.max(0, dy));
      sv.ao = lerp(0.36, 1.0, Math.min(1, t * 1.15));
      sv.w = sp.flex * Math.pow(t, 1.3) * h;
    };
    const tile = () => sp.tiles[rng() < 0.5 ? 0 : 1];
    if (p.species === 4 || p.species === 3) {
      // fans of upright cards anchored at the stool: fan-palm leaves on their petioles, broom stems
      const n = p.species === 4 ? (hi ? 10 : 7) : (hi ? 8 : 6), a0 = rng() * TAU, size = p.species === 4 ? Math.max(hw, h) * 0.62 : h * 0.56;
      for (let i = 0; i < n; i++) {
        const a = a0 + i * 2.39996, tiltOut = p.species === 4 ? lerp(0.15, 1.15, (i + rng()) / n) : lerp(0.05, 0.6, rng());
        const up = [Math.cos(a) * Math.sin(tiltOut), Math.cos(tiltOut), Math.sin(a) * Math.sin(tiltOut)];
        const yaw = a + Math.PI / 2 + (rng() - 0.5) * 1.2;
        // card plane contains `up`; its normal is horizontal-ish, perpendicular to up
        let nrm = [Math.cos(yaw), 0, Math.sin(yaw)];
        const d = nrm[0] * up[0] + nrm[2] * up[2];
        nrm = [nrm[0] - d * up[0], -d * up[1], nrm[2] - d * up[2]];
        const s2 = size * (0.8 + 0.4 * rng());
        const c = [p.x + up[0] * s2 * 0.96, p.y + 0.02 + up[1] * s2 * 0.96, p.z + up[2] * s2 * 0.96];
        upright(c, nrm, up, s2 * (p.species === 4 ? 0.9 : 0.75), s2, tile(), shade, tint.map((v) => v * (0.85 + 0.3 * rng())), accent, root, phase, sp.flutter, p.caster);
      }
    } else {
      // a mound of leaf sprays
      const n = Math.round(Math.min(hi ? 13 : 8, Math.max(p.species === 5 ? 3 : 5, (4 + p.w * 2.3) * (hi ? 1 : 0.7))));
      const tall = p.species === 1 ? 1.25 : 1;
      for (let i = 0; i < n; i++) {
        if (i < 2) {
          // two upright sprays crossing through the middle: the bush is never a hollow shell, from any angle
          const a = p.yaw + i * Math.PI / 2 + (rng() - 0.5) * 0.5;
          card([p.x, p.y + h * 0.5, p.z], [Math.cos(a), (rng() - 0.5) * 0.2, Math.sin(a)], hw * 0.98, h * 0.56, tile(), shade, tint, accent, root, phase, sp.flutter, p.caster, 0);
          continue;
        }
        const d = sphereDir(0.08);
        const c = [p.x + d[0] * hw * 0.62, p.y + d[1] * h * 0.66 + h * 0.08, p.z + d[2] * hw * 0.62];
        const nrm = [d[0] + (rng() - 0.5) * 0.6, d[1] * 0.7 + (rng() - 0.5) * 0.4, d[2] + (rng() - 0.5) * 0.6];
        const hs = Math.max(hw * 0.62, 0.3) * (0.8 + 0.35 * rng());
        card(c, nrm, hs, Math.min(hs * tall, h * 0.62 + 0.15), tile(), shade, tint.map((v) => v * (0.82 + 0.36 * rng())), accent, root, phase, sp.flutter, p.caster, p.species === 1 ? (rng() - 0.5) * 0.7 : rng() * TAU);
      }
    }
  }
  // an upright card whose "up" edge is given explicitly (leaf on a petiole)
  function upright(c, n, up, hw, hh, tile, shade, tint, accent, root, phase, flutter, caster) {
    const nl = Math.hypot(n[0], n[1], n[2]) || 1, nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
    const rx = up[1] * nz - up[2] * ny, ry = up[2] * nx - up[0] * nz, rz = up[0] * ny - up[1] * nx;
    const col = tile % 4, row = (tile / 4) | 0, base = B.count;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const sx = i * 2 - 1, sy = j * 2 - 1;
      const x = c[0] + rx * hw * sx + up[0] * hh * sy, y = c[1] + ry * hw * sx + up[1] * hh * sy, z = c[2] + rz * hw * sx + up[2] * hh * sy;
      shade(x, y, z);
      // leaves on stalks are lit as surfaces: blend the volume normal with the card's own facing
      const mx = sv.nx * 0.6 + nx * 0.4, my = sv.ny * 0.6 + ny * 0.4 + 0.2, mz = sv.nz * 0.6 + nz * 0.4, ml = Math.hypot(mx, my, mz) || 1;
      B.pos.push(x, y, z); B.nrm.push(mx / ml, my / ml, mz / ml);
      B.uv.push((col + 0.02 + 0.96 * i) / 4, (row + 0.02 + 0.96 * j) / 4);
      B.tint.push(tint[0], tint[1], tint[2]); B.accent.push(accent[0], accent[1], accent[2]);
      B.wind.push(root[0], root[1], phase, sv.w); B.misc.push(sv.ao, flutter);
    }
    (caster ? B.idxCast : B.idxRest).push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    B.count += 4;
  }

  // ---- agaves: rosettes of thick, channelled, spine-tipped leaves ---------------------------------------
  for (const p of layout.agaves) {
    const n = hi ? 17 : 12, a0 = p.yaw, rows = 5, root = [p.x, p.z];
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), a = a0 + i * 2.39996;
      const elev = lerp(1.35, 0.22, Math.pow(f, 0.8)) + (rng() - 0.5) * 0.12;      // young leaves stand upright
      const L = p.size * lerp(0.75, 1.25, Math.sin(Math.PI * Math.min(1, f + 0.25))) * (0.9 + 0.2 * rng());
      const recurve = lerp(0.05, 0.55, f) * (0.6 + 0.8 * rng());
      const d = [Math.cos(a), Math.sin(a)], side = [-d[1], 0, d[0]];
      const data = [];
      let px = p.x + d[0] * 0.05, py = p.y + 0.06 * p.size * (1 - f), pz = p.z + d[1] * 0.05;
      for (let r = 0; r < rows; r++) {
        const t = r / (rows - 1), th = elev - recurve * t * t;
        const T = [d[0] * Math.cos(th), Math.sin(th), d[1] * Math.cos(th)];
        const up = [-d[0] * Math.sin(th), Math.cos(th), -d[1] * Math.sin(th)];
        const w = L * 0.105 * (t < 0.3 ? lerp(0.7, 1, t / 0.3) : Math.pow(Math.max(0, 1 - (t - 0.3) / 0.7), 0.8)) + 0.002;
        data.push({ p: [px, py, pz], side, up, w });
        px += T[0] * L / (rows - 1); py += T[1] * L / (rows - 1); pz += T[2] * L / (rows - 1);
      }
      wood.leaf(data, { rnd: p.rnd, root, phase: p.rnd });
    }
  }

  // ---- mesh ---------------------------------------------------------------------------------------------------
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

  const atlasUniforms = { uAtlas: { value: atlas }, uAtlasSize: { value: new THREE.Vector2(atlas.image.width, atlas.image.height) } };
  const material = new THREE.ShaderMaterial({
    name: 'veg-canopy', uniforms: shading.litUniforms(atlasUniforms), lights: true, fog: false, side: THREE.DoubleSide, alphaToCoverage: true,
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
      name: 'veg-canopy-depth', uniforms: { uTime: shading.uniforms.uTime, uAtlas: atlasUniforms.uAtlas }, side: THREE.DoubleSide,
      vertexShader: DEPTH_VERT(GLSL), fragmentShader: depthFragment,
    });
    limitShadowRange(mesh, casterIndexCount);
  }
  return { mesh, triangles: idx.length / 3 };
}
