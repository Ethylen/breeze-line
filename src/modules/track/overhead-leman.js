// Léman route: overhead line for a double-track main line, CFF fashion.
//
// All masts stand on the outer, Jura side (-X) so that the lake side stays open:
//   - on the open line a galvanised H-mast at l = offset - 3.0 carries a stayed lattice boom over both tracks; the
//     far track's cantilever is fixed to the mast, ours to a drop post hanging from the boom in the six-foot
//     (instanced, one draw call, per-instance stagger like the coast masts);
//   - in the station yards lattice gantries span every track (a portal where there is room for a second leg, a
//     balanced T-gantry where the platform and the building occupy the lake side), with one drop post per pair of
//     tracks (merged into one static mesh);
//   - contact wire + messenger + droppers over every track, an aerial earth wire along the mast heads.
// Our contact wire stays at TRAIN.contactWireY above our centre line (the pantograph runs on it).
//
// Local frames: x = lateral in the LEVEL track frame (+ = lake side), y = height above top of rail, z = along the line.
import * as THREE from 'three';
import { MeshBuilder, flatBox, tube, lathe, clamp } from './util.js';
import { HW_ATTRS, MAT, makeHardwareMaterial, whiteUV } from './hardware.js';
import { wireMaterial } from './overhead.js';

const SYSTEM_HEIGHT = 1.25;
const MAST_BASE = -0.6, MAST_TOP = 8.9;
const BOOM_Y0 = 7.72, BOOM_Y1 = 8.28;             // lattice boom of the line masts: bottom / top chord
const EARTH_DX = -0.3;

const lerp3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
const len3 = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);

/** Shared part builders. Everything writes an `aShift` weight (how far a vertex follows the wire's stagger). */
function parts(ctx, atlas) {
  const level = ctx.quality.level, CY = ctx.TRAIN.contactWireY;
  const uv = whiteUV(atlas);
  const galv = { color: [0.47, 0.48, 0.49], aMat: MAT.galv, uv };
  const alu = { color: [0.56, 0.57, 0.58], aMat: MAT.galv, uv };
  const conc = { color: [0.44, 0.42, 0.38], aMat: MAT.concrete, uv };
  const sides = level >= 2 ? 5 : level >= 1 ? 4 : 3;
  const lite = level === 0;                                  // phones: three-sided tubes, plain insulators, flat lattice bars
  const setShift = (mb, start, v) => { for (let i = start; i < mb.count; i++) mb.data.aShift[i] = v; };
  const tubeS = (mb, pts, radius, n, extra, shifts) => {
    const start = mb.count;
    tube(mb, pts, radius, n, extra, { caps: false });
    for (let i = 0; i < pts.length; i++) for (let k = 0; k < n; k++) mb.data.aShift[start + i * n + k] = shifts[i];
  };
  const boxS = (mb, x0, y0, z0, x1, y1, z1, extra, faces, shift = 0) => {
    const start = mb.count;
    flatBox(mb, Math.min(x0, x1), y0, z0, Math.max(x0, x1), y1, z1, extra, faces);
    setShift(mb, start, shift);
  };
  /** A bar between two points in the XY plane (thin box: front, back, top and bottom faces). */
  const bar = (mb, a, b, w, t, z, extra, flat = false) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
    const P = (p, sx, sz) => [p[0] + sx * nx, p[1] + sx * ny, z + sz * t / 2];
    const q = (p0, p1, p2, p3, n) => {
      const id = [p0, p1, p2, p3].map((p) => mb.vertex({ ...extra, position: p, normal: n }));
      mb.quad(id[0], id[1], id[2], id[3]);
    };
    q(P(a, -1, 1), P(b, -1, 1), P(b, 1, 1), P(a, 1, 1), [0, 0, 1]);
    q(P(b, -1, -1), P(a, -1, -1), P(a, 1, -1), P(b, 1, -1), [0, 0, -1]);
    if (flat) return;
    const n1 = [nx / (w / 2), ny / (w / 2), 0];
    q(P(a, 1, 1), P(b, 1, 1), P(b, 1, -1), P(a, 1, -1), n1);
    q(P(b, -1, 1), P(a, -1, 1), P(a, -1, -1), P(b, -1, -1), [-n1[0], -n1[1], 0]);
  };
  /** H-section mast between y0 and y1 at x (flanges parallel to the track). */
  const hMast = (mb, x, y0, y1, D, B) => {
    const TF = 0.018, TW = 0.007;
    flatBox(mb, x - D, y0, -B, x - D + TF, y1, B, galv, 'xXYzZ');
    flatBox(mb, x + D - TF, y0, -B, x + D, y1, B, galv, 'xXYzZ');
    flatBox(mb, x - D + TF, y0, -TW, x + D - TF, y1, TW, galv, 'YzZ');
  };
  /** Concrete foundation block with base plate. Returns nothing; aShift = -1 lets the shader drop it on a pier. */
  const foundation = (mb, x, yTop, depth, flag) => {
    const c = { ...conc, aShift: flag };
    flatBox(mb, x - 0.42, yTop - depth, -0.42, x + 0.42, yTop - 0.06, 0.42, c, 'xXzZ');
    flatBox(mb, x - 0.36, yTop - 0.06, -0.36, x + 0.36, yTop - 0.022, 0.36, c, lite ? 'Y' : 'xXYzZ');
    if (!lite) flatBox(mb, x - 0.22, yTop - 0.022, -0.2, x + 0.22, yTop, 0.2, galv, 'xXYzZ');
    if (level >= 3) for (const bx of [-0.17, 0.17]) for (const bz of [-0.15, 0.15]) {
      flatBox(mb, x + bx - 0.018, yTop, bz - 0.018, x + bx + 0.018, yTop + 0.05, bz + 0.018, galv, 'xXYzZ');
    }
  };
  /** Planar lattice girder in the XY plane at z (N-truss: chords, posts, diagonals). */
  const girder = (mb, x0, x1, yb, yt, z, chord, web, flat = false) => {
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    flatBox(mb, lo, yt - chord, z - chord / 2, hi, yt, z + chord / 2, galv, lite ? 'yYzZ' : 'xXyYzZ');
    flatBox(mb, lo, yb, z - chord / 2, hi, yb + chord, z + chord / 2, galv, lite ? 'yYzZ' : 'xXyYzZ');
    const n = Math.max(2, Math.round((hi - lo) / ((yt - yb) * 1.25)));
    for (let i = 0; i < n; i++) {
      const xa = lo + (hi - lo) * i / n, xb = lo + (hi - lo) * (i + 1) / n;
      const a = i % 2 ? [xa, yt - chord] : [xa, yb + chord], b = i % 2 ? [xb, yb + chord] : [xb, yt - chord];
      bar(mb, a, b, web, web * 0.5, z, galv, flat || lite);
    }
  };
  /**
   * A cantilever: top tube and bracket tube with insulators, registration tube, steady arm, clamps.
   * xa = x of the face it is fixed to, dir = +1 if the wire lies on the +x side of that face, cx = wire position.
   */
  const INS = 0.44, sheds = level >= 2 ? 3 : 2, insSides = level >= 1 ? 5 : 4;
  const cantilever = (mb, xa, dir, cx, yA = 6.95) => {
    const X = (d) => cx + dir * d;                              // measured from the wire, + = away from the support
    const A = [xa + dir * 0.03, yA, 0], Bp = [X(0.14), CY + SYSTEM_HEIGHT + 0.085, 0];
    const C = [xa + dir * 0.03, CY + 0.22, 0];
    const Dp = lerp3(A, Bp, 0.86), DSHIFT = 0.80;
    const insul = (p, q) => {
      const e = lerp3(p, q, INS / len3(p, q));
      // composite (silicone) insulator: slim grey sheds on a rod
      const prof = [[0, 0.024]];
      if (lite) prof.push([0.12, 0.055], [0.88, 0.055]);        // one plain barrel instead of the sheds
      else for (let i = 0; i < sheds; i++) { const t0 = 0.1 + (i / sheds) * 0.8, dt = 0.8 / sheds; prof.push([t0, 0.024], [t0 + dt * 0.35, 0.062]); }
      prof.push([1, 0.024]);
      const start = mb.count;
      lathe(mb, p, e, prof, lite ? 3 : insSides, { color: [0.20, 0.21, 0.23], aMat: MAT.gloss, uv });
      setShift(mb, start, 0);
      return e;
    };
    const A1 = insul(A, Bp), C1 = insul(C, Dp);
    if (lite) { tubeS(mb, [A1, Bp], 0.023, sides, alu, [0, 1]); tubeS(mb, [C1, Dp], 0.028, sides, alu, [0, DSHIFT]); }
    else { tubeS(mb, [A1, lerp3(A1, Bp, 0.05), Bp], 0.021, sides, alu, [0, 0, 1]); tubeS(mb, [C1, lerp3(C1, Dp, 0.05), Dp], 0.026, sides, alu, [0, 0, DSHIFT]); }
    const E = lerp3(C1, Dp, 0.10), G = [X(0.72), CY + 0.40, 0];
    tubeS(mb, [E, G], 0.017, sides, alu, [0, 1]);
    if (!lite) tubeS(mb, [[X(0.5), CY + 0.40, 0], [X(0.02), Bp[1] + 0.01, 0]], 0.0045, 3, galv, [1, 1]);
    const H = [X(-0.62), CY + 0.385, 0.03];
    if (lite) tubeS(mb, [H, [X(-0.02), CY + 0.035, 0.012]], 0.013, 3, alu, [0.55, 1]);
    else tubeS(mb, [H, [X(-0.36), CY + 0.15, 0.03], [X(-0.02), CY + 0.035, 0.012]], 0.011, Math.max(3, sides - 2), alu, [0.55, 0.75, 1]);
    const clampBox = (x, y, hx, hy, hz, shift) => boxS(mb, x - hx, y - hy, -hz, x + hx, y + hy, hz, galv, 'xXyYzZ', shift);
    clampBox(cx, CY + SYSTEM_HEIGHT + 0.03, 0.022, 0.04, 0.06, 1);
    if (lite) return;
    clampBox(H[0], H[1] + 0.012, 0.03, 0.03, 0.045, 0.55);
    clampBox(cx, CY + 0.022, 0.018, 0.022, 0.05, 1);
    clampBox(Dp[0], Dp[1] - 0.015, 0.04, 0.05, 0.035, DSHIFT);
    // swivel brackets on the support
    for (const y of [A[1], C[1]]) boxS(mb, xa - dir * 0.02, y - 0.06, -0.075, xa + dir * 0.045, y + 0.06, 0.075, galv, 'xXyYzZ', 0);
  };
  /** Drop post hanging from a boom, for one or two cantilevers. */
  const dropPost = (mb, x, yTop, yBot) => {
    flatBox(mb, x - 0.06, yBot, -0.06, x + 0.06, yTop, 0.06, galv, 'xXyzZ');
    if (!lite) flatBox(mb, x - 0.13, yTop - 0.012, -0.13, x + 0.13, yTop + 0.012, 0.13, galv, 'xXyYzZ');
  };
  return { CY, uv, galv, alu, conc, sides, level, tubeS, boxS, bar, hMast, foundation, girder, cantilever, dropPost };
}

/** The line mast (instanced). Our wire: x = 0; the second track's wire: x = off. */
function lineMastGeometry(ctx, atlas, off) {
  const mb = new MeshBuilder({ ...HW_ATTRS, aShift: 1 });
  const K = parts(ctx, atlas), { galv, CY } = K;
  const X0 = off - 3.0, D = 0.13, B = 0.13;
  K.foundation(mb, X0, MAST_BASE, 1.3, -1);
  K.hMast(mb, X0, MAST_BASE, MAST_TOP, D, B);
  // number plate facing approaching trains
  {
    const r = atlas.rects.mastPlate, e = { color: [0.82, 0.82, 0.8], aMat: MAT.gloss };
    const y0 = 1.75, y1 = 2.03, z = -B - 0.004;
    const id = [[X0 + 0.1, y0, r[0], r[1]], [X0 - 0.1, y0, r[2], r[1]], [X0 - 0.1, y1, r[2], r[3]], [X0 + 0.1, y1, r[0], r[3]]]
      .map(([x, y, u, v]) => mb.vertex({ ...e, position: [x, y, z], normal: [0, 0, -1], uv: [u, v] }));
    mb.quad(id[0], id[1], id[2], id[3]);
  }
  // the far track's cantilever, on the mast
  K.cantilever(mb, X0 + D, 1, off);
  // stayed lattice boom out to the six-foot, drop post, our cantilever
  const xp = off / 2, xe = xp + 0.42;
  K.girder(mb, X0 + D, xe, BOOM_Y0, BOOM_Y1, 0, 0.07, 0.05);
  flatBox(mb, X0 - D - 0.012, BOOM_Y0 - 0.05, -B - 0.012, X0 + D + 0.02, BOOM_Y1 + 0.05, B + 0.012, galv, 'xXyYzZ');     // boom shoe
  for (const xt of [X0 + (xe - X0) * 0.52, xe - 0.12]) K.tubeS(mb, [[X0 + D, MAST_TOP - 0.1, 0], [xt, BOOM_Y1, 0]], K.level === 0 ? 0.014 : 0.012, K.level === 0 ? 3 : 4, galv, [0, 0]);
  K.dropPost(mb, xp, BOOM_Y0, CY + 0.06);
  K.cantilever(mb, xp + 0.06, 1, 0, 6.9);
  // earth wire bracket at the mast head
  flatBox(mb, X0 + EARTH_DX - 0.02, MAST_TOP - 0.22, -0.02, X0 - D, MAST_TOP - 0.18, 0.02, galv, 'xyYzZ');
  return mb.build();
}

/**
 * Where the supports stand: [{ s, kind: 'mast' | 'pier' | 'gantry', yard }]
 * opts: { bridge: {a, b}, pierS, yards: [{ s0, s1 }] }
 */
export function lemanSupports(ctx, opts) {
  const track = ctx.world.track, L = track.length;
  const spanAt = (s) => {
    let k = 0;
    for (let d = 0; d <= 50; d += 10) k = Math.max(k, Math.abs(track.curvatureAt(Math.min(L, s + d))));
    return clamp(Math.sqrt(3.2 / Math.max(k, 1e-6)), 27, 50);
  };
  // fixed points: line ends, yard gantries, the viaduct
  const fixed = [{ s: 14, kind: 'mast' }];
  const gantries = (y, yi) => {
    const a = y.s0 + 5, b = y.s1 - 5, n = Math.max(1, Math.ceil((b - a) / 48));
    for (let i = 0; i <= n; i++) fixed.push({ s: a + (b - a) * i / n, kind: 'gantry', yard: yi });
  };
  const items = [
    ...opts.yards.map((y, yi) => ({ s: y.s0, add: () => gantries(y, yi) })),
    { s: opts.bridge.a, add: () => fixed.push({ s: opts.bridge.a - 2.6, kind: 'mast' }, { s: opts.pierS, kind: 'pier' }, { s: opts.bridge.b + 2.6, kind: 'mast' }) },
  ].sort((p, q) => p.s - q.s);
  for (const it of items) it.add();
  fixed.push({ s: L - 14, kind: 'mast' });
  const out = [];
  for (let a = 0; a < fixed.length - 1; a++) {
    const s0 = fixed[a].s, s1 = fixed[a + 1].s;
    out.push(fixed[a]);
    if (s1 - s0 <= 50.5) continue;
    const list = [s0];
    let s = s0;
    while (s < s1) { s += spanAt(s); list.push(s); }
    if (list.length > 2 && list[list.length - 1] - s1 > 0.5 * (list[list.length - 1] - list[list.length - 2])) list.pop();
    const scale = (s1 - s0) / (list[list.length - 1] - s0);
    for (let i = 1; i < list.length - 1; i++) out.push({ s: s0 + (list[i] - s0) * scale, kind: 'mast' });
  }
  out.push(fixed[fixed.length - 1]);
  return out;
}

/**
 * opts: { offset, bridge, pierS, pierMastL, yards: [{ s0, s1, station, railY, tracks: [l ...] (lateral, incl. 0 and
 *         offset), legs: [l ...] (one leg = T-gantry, two = portal) }] }
 */
export function buildLemanOverhead(ctx, atlas, opts) {
  const { world, TRAIN } = ctx;
  const track = world.track, level = ctx.quality.level, off = opts.offset;
  const group = new THREE.Group(); group.name = 'overhead-line';
  const UP = new THREE.Vector3(0, 1, 0);
  const F = {}, leftH = new THREE.Vector3(), tanH = new THREE.Vector3(), O = new THREE.Vector3(), M = new THREE.Matrix4(), M3 = new THREE.Matrix3();
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  const CY = TRAIN.contactWireY;
  const X0 = off - 3.0;

  // supports far outside the part of the line the cameras travel are left out (the wires fade with distance anyway)
  const list = lemanSupports(ctx, opts).filter((m) => !opts.range || (m.s >= opts.range[0] && m.s <= opts.range[1]));
  const n = list.length;
  const nLine = list.filter((m) => m.kind !== 'gantry').length;
  const geo = lineMastGeometry(ctx, atlas, off);
  const inst = new Float32Array(nLine * 2);
  const mesh = new THREE.InstancedMesh(geo, makeHardwareMaterial(ctx, atlas, { shift: true }), nLine);
  mesh.name = 'masts'; mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false;
  // Shadows come from plain stand-ins (mast, boom and drop post as three boxes): a shadow map cannot resolve the
  // tubes and lattice bars, and the detailed mast would cost its triangles twice.
  const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const pg = new MeshBuilder({ position: 3, normal: 3 });
  flatBox(pg, X0 - 0.13, MAST_BASE, -0.13, X0 + 0.13, MAST_TOP, 0.13, {}, 'xXzZ');
  flatBox(pg, X0, BOOM_Y0, -0.04, off / 2 + 0.42, BOOM_Y1, 0.04, {}, 'zZyY');
  flatBox(pg, off / 2 - 0.06, CY + 0.06, -0.06, off / 2 + 0.06, BOOM_Y0, 0.06, {}, 'xXzZ');
  const proxy = new THREE.InstancedMesh(pg.build(), shadowMat, nLine);
  proxy.name = 'masts-shadow'; proxy.castShadow = true; proxy.frustumCulled = false;
  const sb = new MeshBuilder({ position: 3, normal: 3 });      // the gantries' stand-ins (world space)

  // static gantries of the station yards
  const K = parts(ctx, atlas);
  const gb = new MeshBuilder(HW_ATTRS);
  const emit = (m, mb, stagger) => {
    M3.setFromMatrix4(m);
    const base = gb.count, d = mb.data;
    for (let i = 0; i < mb.count; i++) {
      P.set(d.position[i * 3] + Math.max(d.aShift[i], 0) * stagger, d.position[i * 3 + 1], d.position[i * 3 + 2]).applyMatrix4(m);
      N.set(d.normal[i * 3], d.normal[i * 3 + 1], d.normal[i * 3 + 2]).applyMatrix3(M3);
      gb.vertex({ position: [P.x, P.y, P.z], normal: [N.x, N.y, N.z], uv: [d.uv[i * 2], d.uv[i * 2 + 1]], color: [d.color[i * 3], d.color[i * 3 + 1], d.color[i * 3 + 2]], aMat: d.aMat[i] });
    }
    for (let i = 0; i < mb.index.length; i++) gb.index.push(mb.index[i] + base);
  };

  // per-track wire supports: wires[key] = { contact: [], messenger: [] }; keys: 0 = ours, 1 = second main, then sidings
  const runs = [{ pts: [] }, { pts: [] }];
  const yardRuns = opts.yards.map((y) => y.tracks.filter((l) => Math.abs(l) > 0.01 && Math.abs(l - off) > 0.01).map((l) => ({ l, pts: [] })));
  const earthRuns = [[]];
  const masts = [], gantryInfo = [];
  let li = 0;
  for (let i = 0; i < n; i++) {
    const m = list[i], s = m.s;
    track.frameAt(s, F);
    leftH.set(F.tan.z, 0, -F.tan.x).normalize();
    tanH.set(F.tan.x, 0, F.tan.z).normalize();
    const span = i < n - 1 ? list[i + 1].s - s : s - list[i - 1].s;
    const k = track.curvatureAt(s);
    const mid = k * span * span / 8;
    const a = Math.min(0.22, Math.abs(mid) / 2);
    const stagger = -Math.sign(k) * a + (i % 2 ? 1 : -1) * Math.max(0, 0.2 - a);
    const c = F.pos.clone().addScaledVector(F.up, CY).addScaledVector(F.left, stagger);
    runs[0].pts.push(c);
    runs[1].pts.push(c.clone().addScaledVector(leftH, off));
    if (m.kind !== 'gantry') {
      const dx = m.kind === 'pier' ? opts.pierMastL - X0 : 0;
      O.copy(F.pos).addScaledVector(leftH, dx);
      M.makeBasis(leftH, UP, tanH).setPosition(O);
      mesh.setMatrixAt(li, M); proxy.setMatrixAt(li, M);
      inst[li * 2] = c.clone().sub(O).dot(leftH); inst[li * 2 + 1] = m.kind === 'pier' ? 1 : 0;
      li++;
      earthRuns[earthRuns.length - 1].push(O.clone().addScaledVector(leftH, X0 + EARTH_DX).addScaledVector(UP, MAST_TOP - 0.2));
      const base = O.clone().addScaledVector(leftH, X0);
      masts.push({ s, x: base.x, y: base.y, z: base.z, height: MAST_TOP, onPier: m.kind === 'pier', kind: 'mast' });
      continue;
    }
    // ---- a yard gantry ---------------------------------------------------------------------------------
    const y = opts.yards[m.yard];
    const st = c.clone().sub(F.pos).dot(leftH);                // lateral stagger of this support
    const mb = new MeshBuilder({ ...HW_ATTRS, aShift: 1 });
    const tracks = [...y.tracks].sort((p, q) => p - q);
    const portal = y.legs.length === 2;
    const legTop = portal ? 9.35 : 11.2, gY0 = 8.35, gY1 = 9.15, ZW = 0.24;
    // drop posts: one between two tracks 4.3 m apart, else beside the track on the side of the gantry's middle
    const mid0 = (y.legs[0] + y.legs[y.legs.length - 1]) / 2;
    const posts = [];
    for (let t = 0; t < tracks.length; t++) {
      if (t + 1 < tracks.length && tracks[t + 1] - tracks[t] < 4.6) { posts.push({ x: (tracks[t] + tracks[t + 1]) / 2, c: [[-1, tracks[t]], [1, tracks[t + 1]]] }); t++; }
      else { const d = mid0 < tracks[t] ? -1 : 1; posts.push({ x: tracks[t] + d * 2.15, c: [[-d, tracks[t]]] }); }
    }
    const bx0 = portal ? y.legs[0] : Math.min(y.legs[0] - 1.2, posts[0].x - 0.4);
    const bx1 = portal ? y.legs[1] : Math.max(y.legs[0] + 1.2, posts[posts.length - 1].x + 0.4);
    // legs: stand on whatever is there (yard formation, a platform)
    const legs = [];
    for (const lx of y.legs) {
      P.copy(F.pos).addScaledVector(leftH, lx);
      const g = clamp(world.height(P.x, P.z) - F.pos.y, -1.2, 1.2);
      K.foundation(mb, lx, g + 0.05, 1.0, 0);
      K.hMast(mb, lx, g + 0.05, legTop, 0.15, 0.14);
      legs.push({ x: P.x, y: F.pos.y + g, z: P.z, l: lx });
    }
    // box girder: two lattice faces, tied across top and bottom
    for (const z of [-ZW, ZW]) K.girder(mb, bx0, bx1, gY0, gY1, z, 0.08, 0.06, true);
    {
      const nx = Math.max(2, Math.round((bx1 - bx0) / (level === 0 ? 8.0 : 4.0)));
      for (let j = 0; j <= nx; j++) {
        const x = bx0 + (bx1 - bx0) * j / nx;
        for (const yy of [gY0 + 0.04, gY1 - 0.04]) flatBox(mb, x - 0.025, yy - 0.025, -ZW, x + 0.025, yy + 0.025, ZW, K.galv, yy < gY1 - 0.1 ? 'xXy' : 'xXY');
      }
    }
    if (!portal) {
      // stays from the mast head to both arms
      const lx = y.legs[0];
      for (const xt of [bx0 + 0.3, lx + (bx1 - lx) * 0.5, bx1 - 0.3]) K.tubeS(mb, [[lx, legTop - 0.1, 0], [xt, gY1, 0]], 0.016, level === 0 ? 3 : 4, K.galv, [0, 0]);
    } else {
      // knee braces
      for (const [lx, d] of [[y.legs[0], 1], [y.legs[1], -1]]) K.bar(mb, [lx + d * 0.15, gY0 - 1.1], [lx + d * 1.3, gY0 + 0.04], 0.07, 0.07, 0, K.galv);
    }
    for (const p of posts) {
      K.dropPost(mb, p.x, gY0, CY + 0.06);
      for (const [d, cx] of p.c) K.cantilever(mb, p.x + d * 0.06, d, cx, 6.9);
    }
    M.makeBasis(leftH, UP, tanH).setPosition(F.pos);
    emit(M, mb, st);
    {
      const pm = new MeshBuilder({ position: 3, normal: 3 });
      for (const lx of y.legs) flatBox(pm, lx - 0.15, -0.6, -0.14, lx + 0.15, legTop, 0.14, {}, 'xXzZ');
      flatBox(pm, bx0, gY0, -ZW, bx1, gY1, ZW, {}, 'zZyY');
      for (const p of posts) flatBox(pm, p.x - 0.06, CY + 0.06, -0.06, p.x + 0.06, gY0, 0.06, {}, 'xXzZ');
      const d = pm.data.position, base = sb.count;
      for (let v = 0; v < pm.count; v++) { P.set(d[v * 3], d[v * 3 + 1], d[v * 3 + 2]).applyMatrix4(M); sb.vertex({ position: [P.x, P.y, P.z], normal: [0, 1, 0] }); }
      for (let v = 0; v < pm.index.length; v++) sb.index.push(pm.index[v] + base);
    }
    // wires of the station tracks at this gantry
    for (const r of yardRuns[m.yard]) r.pts.push(F.pos.clone().addScaledVector(leftH, r.l + st).setY(y.railY + CY));
    // earth wire: only where the gantry leg continues the line of masts
    if (Math.abs(y.legs[0] - X0) < 0.5) earthRuns[earthRuns.length - 1].push(F.pos.clone().addScaledVector(leftH, X0 + EARTH_DX).addScaledVector(UP, legTop - 0.2));
    else if (earthRuns[earthRuns.length - 1].length) earthRuns.push([]);
    masts.push({ s, x: legs[0].x, y: legs[0].y, z: legs[0].z, height: legTop, onPier: false, kind: portal ? 'portal' : 'gantry' });
    gantryInfo.push({ s, station: y.station, legs, girderY0: F.pos.y + gY0, girderY1: F.pos.y + gY1, top: F.pos.y + legTop, x0: bx0, x1: bx1 });
  }
  geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 2));
  mesh.instanceMatrix.needsUpdate = true; proxy.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  const shadows = ctx.quality.shadows !== false;
  if (shadows) group.add(proxy);
  if (gb.count) {
    const gm = new THREE.Mesh(gb.build(), makeHardwareMaterial(ctx, atlas));
    gm.name = 'gantries'; gm.castShadow = false; gm.receiveShadow = true;
    group.add(gm);
    if (shadows) {
      const sm = new THREE.Mesh(sb.build(), shadowMat);
      sm.name = 'gantries-shadow'; sm.castShadow = true;
      group.add(sm);
    }
  }

  // ---- wires ------------------------------------------------------------------------------------
  const wb = new MeshBuilder({ position: 3, aDir: 3, aParam: 3 });
  const dir = new THREE.Vector3();
  const ribbon = (pts, radius, kind) => {
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      dir.subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      const p = [pts[i].x, pts[i].y, pts[i].z], d = [dir.x, dir.y, dir.z];
      const a = wb.vertex({ position: p, aDir: d, aParam: [-1, radius, kind] });
      const b = wb.vertex({ position: p, aDir: d, aParam: [1, radius, kind] });
      if (prev) wb.quad(prev[0], a, b, prev[1]);
      prev = [a, b];
    }
  };
  const R_CONTACT = 0.0105, R_MESS = 0.0095, R_DROP = 0.0045, R_EARTH = 0.008;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  /** contact wire + sagging messenger + droppers through the support points of one track */
  const catenary = (contact, SEG, droppers) => {
    if (contact.length < 2) return;
    const mess = [];
    for (let i = 0; i < contact.length - 1; i++) {
      const c0 = contact[i], c1 = contact[i + 1], span = c0.distanceTo(c1);
      const sag = 0.72 * (span / 50) ** 2;
      for (let j = 0; j < SEG; j++) {
        const t = j / SEG, drop = 4 * t * (1 - t);
        const pm = c0.clone().lerp(c1, t); pm.y += SYSTEM_HEIGHT - sag * drop;
        mess.push(pm);
        if (j > 0 && droppers) { a.copy(c0).lerp(c1, t); b.copy(pm); ribbon([a.clone(), b.clone()], R_DROP, 2); }
      }
    }
    const last = contact[contact.length - 1].clone(); last.y += SYSTEM_HEIGHT;
    mess.push(last);
    ribbon(contact, R_CONTACT, 0);
    ribbon(mess, R_MESS, 1);
  };
  const SEG = level === 0 ? 4 : 8;
  catenary(runs[0].pts, SEG, true);
  catenary(runs[1].pts, level === 0 ? 3 : 6, level >= 1);
  for (const yr of yardRuns) for (const r of yr) catenary(r.pts, 4, level >= 1);
  for (const run of earthRuns) {
    if (run.length < 2) continue;
    const ew = [];
    for (let i = 0; i < run.length - 1; i++) {
      const span = run[i].distanceTo(run[i + 1]), sagE = 0.55 * (span / 50) ** 2, NS = level === 0 ? 3 : 5;
      for (let j = 0; j < NS; j++) { const t = j / NS; const pe = run[i].clone().lerp(run[i + 1], t); pe.y -= sagE * 4 * t * (1 - t); ew.push(pe); }
    }
    ew.push(run[run.length - 1]);
    ribbon(ew, R_EARTH, 1);
  }
  const wires = new THREE.Mesh(wb.build(), wireMaterial(ctx));
  wires.name = 'wires'; wires.frustumCulled = false;
  group.add(wires);

  return { group, masts, gantries: gantryInfo };
}
