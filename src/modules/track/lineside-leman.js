// Léman route: Swiss lineside equipment. One merged static mesh on the shared "hardware" material plus one small
// additive mesh for the lit lamps (as on the coast).
//
//   - main signals (system L: lamps on a black rectangular target with a white edge) beyond the departure end of
//     both platforms, on the LEFT of our track (Swiss trains run on the left, signals stand on the left)
//   - a distant signal (square target) on the approach to Genève, showing "warning": two orange lights
//   - dwarf signals at the ends of the station tracks, showing "halt": two white lights side by side
//   - buffer stops closing the station tracks
//   - hectometre plates on low posts, speed boards (black figure = tens of km/h; orange = announcement)
//   - relay cabinets on the outer (Jura) side, concrete cable trough along the lake-side cess
//
// Local frames: x = lateral in the level track frame (+ = lake side), y = above top of rail, z = direction of travel.
import * as THREE from 'three';
import { MeshBuilder, flatBox, flatQuad, tube, smooth, clamp } from './util.js';
import { HW_ATTRS, MAT, makeHardwareMaterial, whiteUV } from './hardware.js';

const GREEN = [0.08, 1.0, 0.42], ORANGE = [1.0, 0.50, 0.03], RED = [1.0, 0.05, 0.025], WHITE = [1.0, 0.90, 0.72];

/**
 * opts: { signalS: [s, s], signalL, clearAt, distant: { s, l }, noTrough: [[a, b] ...], kmPosts: [s ...], kmL,
 *         boards: [{ s, l, rect, w, h, y }], cabinets: [{ s, l }], sidings: [{ x, y, z0, z1 }] }
 */
export function buildLemanLineside(ctx, atlas, opts) {
  const { world, quality } = ctx;
  const track = world.track, level = quality.level;
  const group = new THREE.Group(); group.name = 'lineside';
  const main = new MeshBuilder(HW_ATTRS);
  const uv = whiteUV(atlas);
  const UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3();
  const leftH = new THREE.Vector3(), tanH = new THREE.Vector3(), M = new THREE.Matrix4(), M3 = new THREE.Matrix3();

  const frame = (s) => {
    track.pointAt(s, P); track.tangentAt(s, T);
    leftH.set(T.z, 0, -T.x).normalize(); tanH.set(T.x, 0, T.z).normalize();
    return M.makeBasis(leftH, UP, tanH).setPosition(P).clone();
  };
  const W = (s, l, y) => { track.pointAt(s, P); track.tangentAt(s, T); const h = Math.hypot(T.x, T.z); return [P.x + (T.z / h) * l, P.y + y, P.z - (T.x / h) * l]; };
  /** Build something in a local frame (matrix m) and append it to the merged mesh. */
  const emitM = (m, build) => {
    const mb = new MeshBuilder(HW_ATTRS);
    build(mb);
    M3.setFromMatrix4(m);
    const base = main.count, d = mb.data;
    for (let i = 0; i < mb.count; i++) {
      P.set(d.position[i * 3], d.position[i * 3 + 1], d.position[i * 3 + 2]).applyMatrix4(m);
      N.set(d.normal[i * 3], d.normal[i * 3 + 1], d.normal[i * 3 + 2]).applyMatrix3(M3);
      main.vertex({ position: [P.x, P.y, P.z], normal: [N.x, N.y, N.z], uv: [d.uv[i * 2], d.uv[i * 2 + 1]], color: [d.color[i * 3], d.color[i * 3 + 1], d.color[i * 3 + 2]], aMat: d.aMat[i] });
    }
    for (let i = 0; i < mb.index.length; i++) main.index.push(mb.index[i] + base);
    return m;
  };
  const emit = (s, build) => emitM(frame(s), build);

  const galv = { color: [0.47, 0.48, 0.49], aMat: MAT.galv, uv };
  const conc = { color: [0.45, 0.43, 0.39], aMat: MAT.concrete, uv };
  const black = { color: [0.018, 0.018, 0.02], aMat: MAT.matte, uv };
  const white = { color: [0.80, 0.80, 0.77], aMat: MAT.paint, uv };
  const darkGrey = { color: [0.07, 0.072, 0.075], aMat: MAT.paint, uv };
  const cabinetGrey = { color: [0.52, 0.54, 0.53], aMat: MAT.paint, uv };
  const rust = { color: [0.17, 0.105, 0.07], aMat: MAT.rust, uv };
  const timber = { color: [0.11, 0.085, 0.065], aMat: MAT.matte, uv };

  /** A plate in the local XY plane showing an atlas rect, facing -Z (towards approaching trains). */
  const plate = (mb, rect, x0, y0, x1, y1, z, extra = { color: [0.85, 0.85, 0.83], aMat: MAT.gloss }, backExtra = galv) => {
    const r = atlas.rects[rect];
    flatQuad(mb, [x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], extra, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
    if (backExtra) flatQuad(mb, [x0, y0, z + 0.004], [x1, y0, z + 0.004], [x1, y1, z + 0.004], [x0, y1, z + 0.004], backExtra);
  };
  const disc = (mb, cx, cy, z, r, n, extra) => {
    const c = mb.vertex({ ...extra, position: [cx, cy, z], normal: [0, 0, -1] });
    const ring = [];
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; ring.push(mb.vertex({ ...extra, position: [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z], normal: [0, 0, -1] })); }
    for (let k = 0; k < n; k++) mb.tri(c, ring[(k + 1) % n], ring[k]);
  };
  /** Rectangular target facing -Z: black face, white edge, dark back. */
  const target = (mb, cx, cy, hw, hh, z) => {
    const E = 0.028;
    flatQuad(mb, [cx + hw, cy - hh, z], [cx - hw, cy - hh, z], [cx - hw, cy + hh, z], [cx + hw, cy + hh, z], white);
    flatQuad(mb, [cx + hw - E, cy - hh + E, z - 0.002], [cx - hw + E, cy - hh + E, z - 0.002], [cx - hw + E, cy + hh - E, z - 0.002], [cx + hw - E, cy + hh - E, z - 0.002], black);
    flatBox(mb, cx - hw, cy - hh, z, cx + hw, cy + hh, z + 0.012, darkGrey, 'xXyYZ');
  };
  /** Lens (dark glass when unlit) with a hood. */
  const lens = (mb, x, y, z, r, color, hood = 0.2) => {
    disc(mb, x, y, z - 0.006, r, level >= 1 ? 10 : 7, { color: color.map((c) => 0.012 + c * 0.03), aMat: MAT.gloss, uv });
    if (hood <= 0) return;
    const n = level >= 1 ? 7 : 4, R = r * 1.22;
    for (let j = 0; j < n; j++) {
      const a0 = -0.25 + (j / n) * (Math.PI + 0.5), a1 = -0.25 + ((j + 1) / n) * (Math.PI + 0.5);
      const p = (a, zz) => [x + Math.cos(a) * R, y + Math.sin(a) * R, zz];
      const z0 = z - hood * (0.45 + 0.55 * Math.max(0, Math.sin(a0))), z1 = z - hood * (0.45 + 0.55 * Math.max(0, Math.sin(a1)));
      flatQuad(mb, p(a0, z), p(a1, z), p(a1, z1), p(a0, z0), black);
      flatQuad(mb, p(a1, z), p(a0, z), p(a0, z0), p(a1, z1), black);
    }
  };

  const signals = [];
  const lampSpots = [];     // { pos, dir, color, index, r, halo }
  const addLamp = (m, x, y, z, color, r, halo) => {
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(m);
    lampSpots.push({ pos: new THREE.Vector3(x, y, z - 0.01).applyMatrix4(m), dir, color, index: lampSpots.length, r, halo });
    return lampSpots.length - 1;
  };

  // =================================================================================================
  // Main signals
  // =================================================================================================
  const SX = opts.signalL, TY = 4.72, LZ = -0.15;
  const mainLamps = [];       // per signal: [green, orange, red] lamp indices
  opts.signalS.forEach((s, si) => {
    const spots = [[SX - 0.14, TY + 0.40, GREEN], [SX - 0.14, TY - 0.13, ORANGE], [SX + 0.14, TY + 0.13, RED]];
    const m = emit(s, (mb) => {
      const X = SX;
      flatBox(mb, X - 0.32, -1.5, -0.32, X + 0.32, -0.56, 0.32, conc, 'xXYzZ');
      tube(mb, [[X, -0.56, 0], [X, 5.5, 0]], 0.075, level >= 1 ? 10 : 6, { ...galv }, { caps: true });
      flatBox(mb, X - 0.13, -0.56, -0.13, X + 0.13, -0.535, 0.13, galv, 'xXYzZ');
      target(mb, X, TY, 0.33, 0.68, LZ + 0.014);
      flatBox(mb, X - 0.26, TY - 0.6, LZ + 0.026, X + 0.26, TY + 0.6, 0.1, darkGrey, 'xXyYZ');        // lamp housing
      flatBox(mb, X - 0.1, TY - 0.2, -0.1, X + 0.1, TY + 0.2, 0.1, galv, 'xXyY');
      for (const [x, y, c] of spots) lens(mb, x, y, LZ, 0.075, c, 0.2);
      lens(mb, X + 0.14, TY - 0.40, LZ, 0.075, GREEN, 0.2); lens(mb, X - 0.14, TY - 0.40, LZ, 0.075, ORANGE, 0.2);    // unlit
      // designation plate, black-and-white mast board, junction box, conduit
      plate(mb, si === 0 ? 'sigA' : 'sigB', X - 0.2, 3.66, X + 0.2, 3.83, -0.09, { color: [0.8, 0.8, 0.78], aMat: MAT.gloss }, null);
      flatBox(mb, X - 0.14, 0.25, 0.08, X + 0.14, 0.66, 0.24, cabinetGrey, 'xXyYzZ');
      tube(mb, [[X + 0.05, 0.25, 0.16], [X + 0.05, -0.54, 0.16]], 0.02, 5, { ...black });
      if (level >= 1) {
        const lz = 0.42, lx = 0.19;
        for (const sx of [-1, 1]) flatBox(mb, X + sx * lx - 0.012, -0.6, lz - 0.025, X + sx * lx + 0.012, 4.3, lz + 0.025, galv, 'xXYzZ');
        for (let y = -0.3; y < 4.2; y += 0.28) flatBox(mb, X - lx, y - 0.011, lz - 0.011, X + lx, y + 0.011, lz + 0.011, galv, 'yYzZ');
        flatBox(mb, X - 0.36, 3.33, 0.1, X + 0.36, 3.36, 0.74, galv, 'xXyYzZ');
        for (const [bx, bz] of [[-0.35, 0.73], [0.35, 0.73], [-0.35, 0.12], [0.35, 0.12]]) flatBox(mb, X + bx - 0.014, 3.36, bz - 0.014, X + bx + 0.014, 4.4, bz + 0.014, galv, 'xXzZ');
        tube(mb, [[X - 0.35, 4.4, 0.12], [X - 0.35, 4.4, 0.73], [X + 0.35, 4.4, 0.73], [X + 0.35, 4.4, 0.12]], 0.016, 5, { ...galv });
        tube(mb, [[X - 0.35, 3.88, 0.12], [X - 0.35, 3.88, 0.73], [X + 0.35, 3.88, 0.73], [X + 0.35, 3.88, 0.12]], 0.012, 4, { ...galv });
      }
    });
    mainLamps.push(spots.map(([x, y, c]) => addLamp(m, x, y, LZ, c, 0.075, 0.42)));
    const head = new THREE.Vector3(SX, TY, LZ).applyMatrix4(m);
    signals.push({ station: si, s, x: head.x, y: head.y, z: head.z, aspect: 'red', facing: new THREE.Vector3(0, 0, -1).transformDirection(m), kind: 'main' });
  });

  // =================================================================================================
  // Distant signal: square target, "warning" = two orange lights side by side at the top
  // =================================================================================================
  const steady = [];        // lamp indices that are always lit
  if (opts.distant) {
    const X = opts.distant.l, CYs = 3.55, hw = 0.42;
    const m = emit(opts.distant.s, (mb) => {
      flatBox(mb, X - 0.3, -1.5, -0.3, X + 0.3, -0.56, 0.3, conc, 'xXYzZ');
      tube(mb, [[X, -0.56, 0], [X, CYs + hw + 0.1, 0]], 0.07, level >= 1 ? 10 : 6, { ...galv }, { caps: true });
      target(mb, X, CYs, hw, hw, LZ + 0.014);
      flatBox(mb, X - 0.34, CYs - 0.34, LZ + 0.026, X + 0.34, CYs + 0.34, 0.1, darkGrey, 'xXyYZ');
      for (const [dx, dy, c] of [[-0.2, 0.2, ORANGE], [0.2, 0.2, ORANGE], [-0.2, -0.2, GREEN], [0.2, -0.02, GREEN]]) lens(mb, X + dx, CYs + dy, LZ, 0.07, c, 0.18);
      plate(mb, 'sigD', X - 0.2, CYs - hw - 0.24, X + 0.2, CYs - hw - 0.07, -0.085, { color: [0.8, 0.8, 0.78], aMat: MAT.gloss }, null);
      flatBox(mb, X - 0.13, 0.25, 0.07, X + 0.13, 0.6, 0.21, cabinetGrey, 'xXyYzZ');
    });
    for (const dx of [-0.2, 0.2]) steady.push(addLamp(m, X + dx, CYs + 0.2, LZ, ORANGE, 0.07, 0.36));
    const head = new THREE.Vector3(X, CYs, LZ).applyMatrix4(m);
    signals.push({ station: 1, s: opts.distant.s, x: head.x, y: head.y, z: head.z, aspect: 'warning', facing: new THREE.Vector3(0, 0, -1).transformDirection(m), kind: 'distant' });
  }

  // =================================================================================================
  // Station tracks: buffer stops and dwarf signals
  // =================================================================================================
  const X1 = new THREE.Vector3(1, 0, 0), Z1 = new THREE.Vector3(0, 0, 1);
  for (const sd of opts.sidings || []) {
    for (const end of [-1, 1]) {
      // local frame at the end of the rails, +z pointing back along the track
      const z = end < 0 ? sd.z0 + 2.2 : sd.z1 - 2.2;
      const m = new THREE.Matrix4().makeBasis(X1.clone().multiplyScalar(-end), UP, Z1.clone().multiplyScalar(-end)).setPosition(sd.x, sd.y, z);
      emitM(m, (mb) => {
        // frames made of old rail: raking strut + post on each side, tied by the buffer beam
        for (const sx of [-0.7535, 0.7535]) {
          flatBox(mb, sx - 0.05, -0.2, 0.2, sx + 0.05, 1.02, 0.34, rust, 'xXYzZ');
          tube(mb, [[sx, -0.02, 2.25], [sx, 0.98, 0.3]], 0.062, 4, { ...rust }, { phase: Math.PI / 4, caps: true });
          // buffer plate on the beam
          flatBox(mb, sx - 0.17, 0.72, 0.56, sx + 0.17, 1.06, 0.6, { ...black }, 'xXyYZ');
        }
        flatBox(mb, -1.25, 0.74, 0.34, 1.25, 1.04, 0.56, timber, 'xXyYzZ');
        flatBox(mb, -0.85, 0.3, 0.2, 0.85, 0.38, 0.28, rust, 'xXyYzZ');
        // red board with a white edge, facing the track
        tube(mb, [[0, 1.04, 0.45], [0, 1.62, 0.45]], 0.022, 5, { ...galv });
        const r = atlas.rects.bufferBoard, e = { color: [0.85, 0.85, 0.83], aMat: MAT.gloss };
        flatQuad(mb, [-0.3, 1.24, 0.478], [0.3, 1.24, 0.478], [0.3, 1.64, 0.478], [-0.3, 1.64, 0.478], e, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
        flatQuad(mb, [0.3, 1.24, 0.47], [-0.3, 1.24, 0.47], [-0.3, 1.64, 0.47], [0.3, 1.64, 0.47], galv);
      });
      // dwarf signal beside the track a few metres inside, facing a train that approaches the buffer stop
      const zd = z - end * 7.5, xd = sd.x + (sd.dwarfSide || -1) * 1.72;
      const md = new THREE.Matrix4().makeBasis(X1.clone().multiplyScalar(end), UP, Z1.clone().multiplyScalar(end)).setPosition(xd, sd.y, zd);
      emitM(md, (mb) => {
        flatBox(mb, -0.14, -0.62, -0.1, 0.14, -0.2, 0.1, conc, 'xXYzZ');
        flatBox(mb, -0.035, -0.2, -0.03, 0.035, 0.12, 0.03, galv, 'xXzZ');
        // housing with a sloping face; white edge round the black face
        flatBox(mb, -0.2, 0.12, -0.06, 0.2, 0.56, 0.12, darkGrey, 'xXyYZ');
        flatQuad(mb, [0.2, 0.12, -0.06], [-0.2, 0.12, -0.06], [-0.2, 0.56, -0.06], [0.2, 0.56, -0.06], white);
        flatQuad(mb, [0.175, 0.145, -0.062], [-0.175, 0.145, -0.062], [-0.175, 0.535, -0.062], [0.175, 0.535, -0.062], black);
        for (const [dx, dy] of [[-0.09, 0.25], [0.09, 0.25], [-0.09, 0.43]]) lens(mb, dx, dy, -0.064, 0.042, WHITE, 0.05);
      });
      for (const dx of [-0.09, 0.09]) steady.push(addLamp(md, dx, 0.25, -0.064, WHITE, 0.042, 0.16));
    }
  }

  // =================================================================================================
  // Relay cabinets (outer side), boards and hectometre posts
  // =================================================================================================
  for (const cab of opts.cabinets) {
    const cs = cab.s, cl = cab.l;
    const cp = W(cs, cl, 0), g = clamp(world.height(cp[0], cp[2]) - cp[1], -3, 1.2);
    emit(cs, (mb) => {
      const y0 = Math.max(g, -0.8) + 0.14, hw = 0.55, hd = 0.26, top = y0 + 1.42;
      flatBox(mb, cl - 0.46, g - 0.6, -0.74, cl + 0.46, y0, 0.74, conc, 'xXYzZ');
      flatBox(mb, cl - hd, y0, -hw, cl + hd, top, hw, cabinetGrey, 'xXzZ');
      // shallow pitched roof
      flatBox(mb, cl - hd - 0.04, top, -hw - 0.04, cl + hd + 0.04, top + 0.035, hw + 0.04, cabinetGrey, 'xXyYzZ');
      const xf = cl + hd + 0.003;                                // doors on the track side (+x)
      flatBox(mb, xf - 0.002, y0 + 0.04, -0.006, xf + 0.001, top - 0.04, 0.006, black, 'X');
      for (const z of [-0.14, 0.14]) flatBox(mb, xf, y0 + 0.66, z - 0.012, xf + 0.03, y0 + 0.82, z + 0.012, galv, 'XyYzZ');
      for (const z of [-0.5, 0.5]) for (const y of [0.2, 1.2]) flatBox(mb, xf, y0 + y - 0.05, z - 0.012, xf + 0.012, y0 + y + 0.05, z + 0.012, galv, 'XyYzZ');
      // ventilation louvres
      for (let k = 0; k < 4; k++) flatBox(mb, xf, top - 0.34 + k * 0.045, 0.14, xf + 0.008, top - 0.32 + k * 0.045, 0.44, darkGrey, 'XyY');
      const lab = (rect, z0, z1, ya, yb) => {
        const r = atlas.rects[rect], e = { color: [0.85, 0.85, 0.83], aMat: MAT.paint };
        flatQuad(mb, [xf + 0.002, ya, z1], [xf + 0.002, ya, z0], [xf + 0.002, yb, z0], [xf + 0.002, yb, z1], e, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
      };
      lab('cabinetLabel', -0.44, -0.2, top - 0.2, top - 0.1);
      lab('hazard', -0.42, -0.26, top - 0.5, top - 0.363);
    });
  }
  const board = (s, l, rect, w, h, yc, postR = 0.03) => {
    const p = W(s, l, 0), g = clamp(world.height(p[0], p[2]) - p[1], -1.6, -0.55);
    emit(s, (mb) => {
      tube(mb, [[l, g - 0.1, 0], [l, yc + h / 2 - 0.02, 0]], postR, 6, { ...galv }, { caps: true });
      plate(mb, rect, l - w / 2, yc - h / 2, l + w / 2, yc + h / 2, -postR - 0.006);
    });
  };
  for (const b of opts.boards) board(b.s, b.l, b.rect, b.w, b.h, b.y);
  opts.kmPosts.forEach((s, i) => { if (atlas.rects['km' + i]) board(s, opts.kmL, 'km' + i, 0.24, 0.36, 0.78, 0.024); });

  // =================================================================================================
  // Concrete cable trough along the lake-side cess
  // =================================================================================================
  {
    const r = atlas.rects.trough, SEG = level === 0 ? 8 : 4, L0 = 2.80, L1 = 3.20, Y = -0.668, YB = -0.80;
    const e = { color: [0.50, 0.48, 0.44], aMat: MAT.concrete };
    const blocked = (s) => opts.noTrough.some(([a, b]) => s > a && s < b);
    const [ta, tb] = opts.troughRange || [6, track.length - 6];
    for (let s = ta; s + SEG < tb; s += SEG) {
      if (blocked(s) || blocked(s + SEG)) continue;
      const a0 = W(s, L0, Y), a1 = W(s, L1, Y), b0 = W(s + SEG, L0, Y), b1 = W(s + SEG, L1, Y);
      const rep = SEG / 4;
      flatQuad(main, a0, b0, b1, a1, e, [[r[0], r[1]], [r[0] + (r[2] - r[0]) * Math.min(1, rep), r[1]], [r[0] + (r[2] - r[0]) * Math.min(1, rep), r[3]], [r[0], r[3]]]);
      const ev = { ...e, uv };
      flatQuad(main, W(s, L0, YB), W(s + SEG, L0, YB), b0, a0, ev);
      if (level >= 1) flatQuad(main, W(s + SEG, L1, YB), W(s, L1, YB), a1, b1, ev);
    }
  }

  const mesh = new THREE.Mesh(main.build(), makeHardwareMaterial(ctx, atlas));
  mesh.name = 'lineside'; mesh.castShadow = true; mesh.receiveShadow = true;
  group.add(mesh);

  // =================================================================================================
  // Lit lenses + glow (additive)
  // =================================================================================================
  const lampLevel = new Float32Array(lampSpots.length);
  const lb = new MeshBuilder({ position: 3, color: 3, aCorner: 2, aInfo: 3, aDirn: 3 });
  for (const sp of lampSpots) {
    for (const [size, bill] of [[sp.r, 0], [sp.halo, 1]]) {
      const id = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((c) => lb.vertex({
        position: [sp.pos.x, sp.pos.y, sp.pos.z], color: sp.color, aCorner: c, aInfo: [size, sp.index, bill], aDirn: [sp.dir.x, sp.dir.y, sp.dir.z],
      }));
      lb.quad(id[0], id[1], id[2], id[3]);
    }
  }
  const lampMat = new THREE.ShaderMaterial({
    name: 'bl-signal-lamps-leman',
    uniforms: { uLamp: { value: lampLevel }, uResolution: ctx.uniforms.uResolution },
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${ctx.GLSL.common}
      attribute vec3 color; attribute vec2 aCorner; attribute vec3 aInfo; attribute vec3 aDirn;
      uniform float uLamp[${Math.max(1, lampSpots.length)}];
      uniform vec2 uResolution;
      varying vec3 vColor; varying vec2 vCorner; varying float vLevel; varying float vGlow; varying vec3 vWorldPos;
      void main() {
        vec3 toCam = cameraPosition - position;
        float dist = length(toCam);
        toCam /= dist;
        float facing = max(dot(toCam, aDirn), 0.0);
        float on = uLamp[int(aInfo.y + 0.5)];
        vec3 wp = position;
        if (aInfo.z > 0.5) {
          float px = 2.0 * dist / (projectionMatrix[1][1] * uResolution.y);
          float size = max(aInfo.x, 3.0 * px);
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          wp += (right * aCorner.x + up * aCorner.y) * size + toCam * 0.3;
          vLevel = on * pow(facing, 4.0) * min(1.0, aInfo.x / size * 2.5 + 0.25);
        } else {
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), aDirn));
          wp += (right * aCorner.x + vec3(0.0, 1.0, 0.0) * aCorner.y) * aInfo.x;
          vLevel = on * (0.12 + 0.88 * facing * facing);
        }
        vColor = color; vCorner = aCorner; vGlow = aInfo.z; vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${ctx.GLSL.common}
      varying vec3 vColor; varying vec2 vCorner; varying float vLevel; varying float vGlow; varying vec3 vWorldPos;
      void main() {
        float r = length(vCorner);
        float lens = (1.0 - smoothstep(0.9, 1.0, r)) * (0.55 + 1.6 * exp(-r * r * 3.0)) * 16.0;
        float halo = (exp(-r * r * 11.0) * 0.55 + exp(-r * r * 3.0) * 0.10) * (1.0 - smoothstep(0.7, 1.0, r));
        vec3 c = mix(vColor, vec3(1.0), 0.12) * vLevel * mix(lens, halo, vGlow);
        c *= 1.0 - blFogAmount(cameraPosition, vWorldPos);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const lamps = new THREE.Mesh(lb.build(), lampMat);
  lamps.name = 'signal-lamps'; lamps.frustumCulled = false; lamps.renderOrder = 3;
  group.add(lamps);

  for (const i of steady) lampLevel[i] = 1;
  // ---- aspects: Lausanne's signal clears to green shortly before departure and falls back to red behind the
  // train; Genève's exit signal stays at red.
  function update(frameInfo) {
    const t = frameInfo.time, rideS = frameInfo.ride.s;
    for (let i = 0; i < mainLamps.length; i++) {
      const sg = signals[i], [g, o, r] = mainLamps[i];
      let green = 0;
      if (i === 0) green = smooth(opts.clearAt, opts.clearAt + 0.18, t) * (1 - smooth(sg.s + 2, sg.s + 5, rideS));
      lampLevel[g] = green; lampLevel[o] = 0; lampLevel[r] = 1 - green;
      sg.aspect = green > 0.5 ? 'green' : 'red';
    }
  }
  return { group, signals, update };
}
