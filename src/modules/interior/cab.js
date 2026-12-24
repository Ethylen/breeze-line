// Driver's cab: desk with instrument binnacle, master controller and brake handle, glowing screens,
// an analogue speedometer whose needle follows frame.ride.speed, driver's seat on a pedestal with a
// footrest, side consoles, sun visors and the bulkhead with the door to the saloon.
//
// Built in the frame of a LEADING cab (car 0: +Z is forward) and turned by 180 degrees for the
// trailing car, so that printed graphics are never mirrored.
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { Mesher, hex, xf, box, rbox, cyl, pipe, ribbon, fromArrays, lathe } from './mesher.js';
import { SURF } from './materials.js';
import { XW, FLOOR, CEIL, CAB_Z, COL, ALU, face, decal, orient, windowFrame } from './shell.js';
import { buildSeat, buildSeatCoarse } from './seat.js';

const LINING = hex('#2a2c30'), DASH = [0.022, 0.023, 0.026], DESK = hex('#3a3d42');
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const decalN = (c, normal, w, h, up = [0, 1, 0]) => decal(c, cross(up, normal), up, w, h);

// instrument face of the binnacle: from (z 8.60, y 1.90) up to (z 8.70, y 2.10), facing the driver
const FACE = { z0: 8.60, y0: 1.90, z1: 8.70, y1: 2.10, halfW: 0.68 };
const FACE_UP = (() => { const l = Math.hypot(FACE.z1 - FACE.z0, FACE.y1 - FACE.y0); return [0, (FACE.y1 - FACE.y0) / l, (FACE.z1 - FACE.z0) / l]; })();
const FACE_N = [0, FACE_UP[2], -FACE_UP[1]];
/** Point on the instrument face: x across, v = 0..1 bottom to top, lifted `off` metres off the face. */
const onFace = (x, v, off = 0.002) => [x + FACE_N[0] * off, FACE.y0 + (FACE.y1 - FACE.y0) * v + FACE_N[1] * off, FACE.z0 + (FACE.z1 - FACE.z0) * v + FACE_N[2] * off];
const SPEEDO = { x: 0, v: 0.5, r: 0.092 };

export function build(B, car) {
  for (const e of [1, -1]) {
    if (!TRAIN.hasCab(car, e)) continue;
    const C = { ...B, M: new Mesher(), G: new Mesher(), S: B.S && e > 0 ? new Mesher() : null, lead: e > 0 };
    buildCab(C);
    if (C.S) B.S.addMesher(C.S, null);
    const m = new THREE.Matrix4().makeRotationY(e > 0 ? 0 : Math.PI);
    B.M.addMesher(C.M, m);
    B.G.addMesher(C.G, m);
    if (e > 0) B.dynamic.push(makeNeedle(B, car));
  }
}

function buildCab(C) {
  const { M, G, atlas, lod, lead } = C;
  const zB = CAB_Z, zWall = 8.22;
  const dark = { color: LINING, rough: 0.6, surf: SURF.GRAIN };
  const aoLow = (x, y) => 0.6 + 0.4 * Math.min(1, (y - FLOOR) / 0.3);

  // ---- floor, side walls with the cab windows, ceiling ---------------------------------------------------
  M.add(face([-XW, FLOOR, zB], [XW, FLOOR, zB], [XW, FLOOR, 8.34], [-XW, FLOOR, 8.34], 0, 1, 0), null, { color: [0.05, 0.052, 0.056], rough: 0.6, surf: SURF.FLOOR, ao: 0.8 });
  const win = TRAIN.windows(0).find((w) => w.kind === 'cab');
  const zs = [zB, win.z0, win.z1, zWall], ys = [FLOOR, win.y0, win.y1, CEIL];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i === 1 && j === 1) continue;
      M.add(face([s * XW, ys[j], zs[i]], [s * XW, ys[j], zs[i + 1]], [s * XW, ys[j + 1], zs[i + 1]], [s * XW, ys[j + 1], zs[i]], -s, 0, 0), null, { ...dark, surf: SURF.LINER, aux: 0, ao: aoLow });
    }
    windowFrame({ ...C, lod: Math.min(lod, 1) }, s, win);
  }
  M.add(face([-XW, CEIL, zB], [XW, CEIL, zB], [XW, CEIL, zWall], [-XW, CEIL, zWall], 0, -1, 0), null, { ...dark, surf: SURF.LINER, aux: 0, ao: 0.85 });
  M.add(face([-1.2, CEIL, zWall], [1.2, CEIL, zWall], [1.12, 3.045, 8.34], [-1.12, 3.045, 8.34], 0, -1, -0.5), null, { ...dark, ao: 0.8 });
  // sun visors folded up against the header (one a little lower, as left by the last driver)
  for (const [x, drop] of [[0.5, 0.0], [-0.5, 0.035]]) {
    M.add(rbox(0.62, 0.012, 0.19, 0.005), xf(x, 3.085 - drop, 8.17, 0.16 + drop * 6, 0, 0), { color: [0.03, 0.045, 0.04], rough: 0.25, surf: SURF.PLAIN, ao: 0.9 });
    for (const dx of [-0.24, 0.24]) M.add(box(0.03, 0.05, 0.03), xf(x + dx, 3.135, 8.09), ALU);
  }

  // ---- bulkhead with the door to the saloon ------------------------------------------------------------------
  M.add(box(2 * XW, CEIL - FLOOR, 0.05), xf(0, (FLOOR + CEIL) / 2, zB), { color: COL.endWall, rough: 0.6, surf: SURF.LINER, aux: 0, ao: aoLow });
  for (const n of [-1, 1]) {
    const z = zB + n * 0.027;
    const leaf = n < 0 ? { color: hex('#8e8f8c'), rough: 0.5, surf: SURF.GRAIN } : dark;
    if (n > 0) M.add(face([-XW, FLOOR, z], [XW, FLOOR, z], [XW, CEIL, z], [-XW, CEIL, z], 0, 0, 1), null, { ...dark, surf: SURF.LINER, aux: 0, ao: aoLow });
    M.add(rbox(0.66, 1.98, 0.014, 0.006), xf(0, FLOOR + 0.995, z + n * 0.004), { ...leaf, ao: 0.95 });
    M.add(box(0.74, 2.05, 0.008), xf(0, FLOOR + 1.02, z), ALU);
    // privacy glazing and the handle
    M.add(rbox(0.26, 0.42, 0.006, 0.003), xf(0, FLOOR + 1.52, z + n * 0.011), { color: [0.012, 0.014, 0.016], rough: 0.06, surf: SURF.PLAIN });
    M.add(pipe([[0.26 * -n, FLOOR + 1.02, z + n * 0.012], [0.26 * -n, FLOOR + 1.02, z + n * 0.05], [0.26 * -n, FLOOR + 1.16, z + n * 0.05], [0.26 * -n, FLOOR + 1.16, z + n * 0.012]], 0.009, { radial: 6, bend: 0.015, bendSeg: 2 }), null, ALU);
  }
  // saloon side: staff sign, poster, display
  M.add(decalN([0, FLOOR + 1.20, zB - 0.039], [0, 0, -1], 0.26, 0.0975), null, { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('staff') });
  M.add(decalN([0.86, FLOOR + 1.45, zB - 0.0285], [0, 0, -1], 0.36, 0.505), null, { color: [0.8, 0.8, 0.8], rough: 0.45, surf: SURF.ATLAS, uvRect: atlas.rect('poster') });
  M.add(rbox(0.40, 0.545, 0.012, 0.004), xf(0.86, FLOOR + 1.45, zB - 0.026), ALU);
  M.add(rbox(0.86, 0.10, 0.02, 0.006), xf(0, 3.085, zB - 0.035), { color: COL.dark, rough: 0.35, surf: SURF.GRAIN });
  M.add(decalN([0, 3.085, zB - 0.0455], [0, 0, -1], 0.70, 0.0875), null, { color: [1, 1, 1], rough: 0.3, emit: 4.0, surf: SURF.ATLAS, uvRect: atlas.rect('pis') });
  M.add(decalN([-0.9, FLOOR + 1.62, zB - 0.0285], [0, 0, -1], 0.11, 0.11), null, { color: [0.9, 0.9, 0.9], rough: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('extinguisher') });
  M.add(cyl(0.055, 0.055, 0.36, 12), xf(-0.9, FLOOR + 1.22, zB - 0.09), { color: hex('#b3161b'), rough: 0.3 });
  // cab side: data plate
  M.add(decalN([0.8, FLOOR + 1.55, zB + 0.0285], [0, 0, 1], 0.21, 0.072), null, { color: [0.8, 0.8, 0.8], rough: 0.4, surf: SURF.ATLAS, uvRect: atlas.rect('cabplate') });

  // ---- desk ---------------------------------------------------------------------------------------------------
  const acrossX = (a, b, c) => [c, b, a];                    // profiles are (z, y), extruded along x
  const deskTop = { color: DESK, rough: 0.55, surf: SURF.GRAIN };
  // knee wall, rounded front lip, desk top (full width)
  const front = [[8.30, FLOOR], [8.30, 1.25], [8.13, 1.86], [8.062, 1.895], [8.066, 1.922], [8.085, 1.932], [FACE.z0, FACE.y0]];
  M.add(orient(ribbon(front, -1.30, 1.30, acrossX), 0, 0.5, -1), null, { ...deskTop, ao: (x, y) => 0.45 + 0.55 * Math.min(1, Math.max(0, (y - 1.2) / 0.6)) });
  // binnacle: instrument face, top lip, anti-glare shroud running down to the windscreen
  const hood = [[FACE.z0, FACE.y0], [FACE.z1, FACE.y1], [8.712, 2.112], [8.75, 2.108], [9.13, 1.69]];
  M.add(orient(ribbon(hood.slice(0, 2), -FACE.halfW, FACE.halfW, acrossX), 0, 0.4, -1), null, { color: [0.055, 0.057, 0.062], rough: 0.5, surf: SURF.GRAIN, ao: 0.9 });
  // padded hood lip shading the instruments
  M.add(rbox(2 * FACE.halfW + 0.03, 0.022, 0.075, 0.01), xf(0, 2.117, 8.705, 0.12), { color: DASH, rough: 0.8, surf: SURF.CLOTH });
  M.add(orient(ribbon(hood.slice(1), -FACE.halfW, FACE.halfW, acrossX), 0, 1, 0.2), null, { color: DASH, rough: 0.85, surf: SURF.CLOTH });
  for (const s of [-1, 1]) {
    // cheeks of the binnacle
    const x = s * FACE.halfW;
    const pos = [x, FACE.y0, FACE.z0, x, FACE.y1, FACE.z1, x, 2.112, 8.712, x, 2.108, 8.75, x, 1.69, 9.13, x, 1.70, 9.10];
    M.add(orient(fromArrays(pos, null, null, [0, 1, 2, 0, 2, 3, 0, 3, 5, 3, 4, 5]), s, 0, 0), null, { color: DASH, rough: 0.7 });
    // outer dash top, tapering with the rounded nose
    const yAt = (z) => FACE.y0 - (z - FACE.z0) * 0.385;
    const pts = [[0.68, 8.60], [1.30, 8.60], [1.30, 8.70], [1.20, 8.86], [0.90, 9.04], [0.68, 9.12]];
    const p2 = pts.flatMap(([px, pz]) => [s * px, yAt(pz), pz]);
    M.add(orient(fromArrays(p2, null, null, [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]), 0, 1, 0), null, { color: DASH, rough: 0.85, surf: SURF.CLOTH, ao: 0.9 });
  }

  // ---- instruments on the face -------------------------------------------------------------------------------------
  const screen = (name, x, w, h, emit = 2.4) => {
    M.add(decal(onFace(x, 0.5, 0.0035), [-1, 0, 0], FACE_UP, w, h), null, { color: [1, 1, 1], rough: 0.12, emit, surf: SURF.ATLAS, uvRect: atlas.rect(name) });
    M.add(decal(onFace(x, 0.5, 0.0025), [-1, 0, 0], FACE_UP, w + 0.022, h + 0.022), null, { color: [0.012, 0.012, 0.014], rough: 0.25, surf: SURF.PLAIN });
  };
  screen('screenL', 0.285, 0.262, 0.196);
  screen('screenR', -0.285, 0.258, 0.196);
  screen('radio', -0.545, 0.17, 0.17, 1.6);
  M.add(decal(onFace(SPEEDO.x, SPEEDO.v, 0.004), [-1, 0, 0], FACE_UP, 2 * SPEEDO.r, 2 * SPEEDO.r), null, { color: [1, 1, 1], rough: 0.2, emit: 0.9, surf: SURF.ATLAS, uvRect: atlas.rect('speedo') });
  M.add(decal(onFace(0.545, 0.5, 0.004), [-1, 0, 0], FACE_UP, 0.16, 0.16), null, { color: [1, 1, 1], rough: 0.2, emit: 0.5, surf: SURF.ATLAS, uvRect: atlas.rect('gauge') });

  // chrome bezels around the round instruments
  for (const [x, r] of [[SPEEDO.x, SPEEDO.r], [0.545, 0.08]]) {
    const ring = [];
    for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2, c = onFace(x, 0.5, 0.006); ring.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r * FACE_UP[1], c[2] + Math.sin(a) * r * FACE_UP[2]]); }
    M.add(pipe(ring, 0.004, { radial: 5, bend: 0, closed: true }), null, { ...ALU, color: [0.5, 0.5, 0.5], rough: 0.22 });
  }

  // ---- controls on the desk top ----------------------------------------------------------------------------------------
  const deskY = (z) => 1.932 + (z - 8.085) * (FACE.y0 - 1.932) / (FACE.z0 - 8.085);
  const flat = [0, 0.998, -0.062];                                    // desk top normal (it slopes ~3.5 degrees)
  M.add(decalN([0, deskY(8.50) + 0.002, 8.50], flat, 0.80, 0.107, [0, 0.062, 0.998]), null, { color: [0.9, 0.9, 0.9], rough: 0.4, emit: 0.35, surf: SURF.ATLAS, uvRect: atlas.rect('switches') });
  // master controller (driver's left): slotted quadrant, lever, T-handle
  const lever = (x, lean, knob, len) => {
    const z = 8.30, y = deskY(z);
    M.add(rbox(0.09, 0.012, 0.20, 0.004), xf(x, y + 0.006, z, -0.062), ALU);
    M.add(box(0.014, 0.004, 0.15), xf(x, y + 0.0125, z, -0.062), { color: [0.01, 0.01, 0.01], rough: 0.8 });
    const top = [x, y + len * Math.cos(lean), z + len * Math.sin(lean)];
    M.add(pipe([[x, y, z], top], 0.008, { radial: 7 }), null, { ...ALU, rough: 0.25 });
    if (knob === 'T') M.add(pipe([[x - 0.05, top[1], top[2]], [x + 0.05, top[1], top[2]]], 0.016, { radial: 8 }), null, { color: [0.02, 0.02, 0.022], rough: 0.5, surf: SURF.GRAIN });
    else M.add(lathe([[0, -0.02], [0.016, -0.018], [0.024, 0], [0.02, 0.022], [0, 0.03]], 10), xf(top[0], top[1], top[2], lean), { color: hex('#a3161b'), rough: 0.35 });
  };
  lever(0.36, -0.35, 'T', 0.13);
  lever(-0.36, 0.25, 'ball', 0.10);
  // emergency stop mushroom, a few illuminated push buttons
  M.add(cyl(0.028, 0.028, 0.022, 12), xf(-0.62, deskY(8.34) + 0.03, 8.34), { color: hex('#b3161b'), rough: 0.35 });
  M.add(cyl(0.04, 0.04, 0.02, 12), xf(-0.62, deskY(8.34) + 0.01, 8.34), { color: COL.yellow, rough: 0.5 });
  for (let k = 0; k < 4; k++) {
    const lit = k === 1;
    M.add(cyl(0.013, 0.013, 0.012, 8), xf(0.58 + k * 0.045, deskY(8.34) + 0.006, 8.34),
      { color: lit ? [0.3, 1.0, 0.45] : [0.05, 0.05, 0.055], rough: 0.3, emit: lit ? 1.6 : 0, surf: lit ? SURF.LED : SURF.PLAIN });
  }

  // ---- side consoles ------------------------------------------------------------------------------------------------------
  for (const s of [-1, 1]) {
    M.add(rbox(0.36, 0.86, 0.62, 0.02), xf(s * (XW - 0.18), FLOOR + 0.43, 7.74), { ...deskTop, ao: aoLow });
    if (s > 0) {
      M.add(decalN([s * (XW - 0.19), FLOOR + 0.862, 7.80], [0, 1, 0], 0.12, 0.16, [0, 0, 1]), null, { color: [0.9, 0.9, 0.9], rough: 0.4, emit: 0.3, surf: SURF.ATLAS, uvRect: atlas.rect('keypad') });
      // radio handset in its cradle
      M.add(rbox(0.05, 0.035, 0.20, 0.014), xf(s * (XW - 0.07), FLOOR + 0.885, 7.72), { color: [0.02, 0.02, 0.022], rough: 0.45, surf: SURF.GRAIN });
    } else if (lod >= 1) {
      // a thermos and the driver's bag
      M.add(lathe([[0, 0], [0.036, 0], [0.036, 0.19], [0.030, 0.20], [0.030, 0.235], [0, 0.24]], 12), xf(s * (XW - 0.16), FLOOR + 0.86, 7.62), { color: [0.55, 0.57, 0.58], rough: 0.3, metal: 1, surf: SURF.BRUSHED });
      M.add(rbox(0.22, 0.16, 0.30, 0.04), xf(s * (XW - 0.19), FLOOR + 0.94, 7.88), { color: hex('#40382c'), rough: 0.9, surf: SURF.CLOTH });
    }
  }

  // ---- driver's seat on a pedestal, footrest ---------------------------------------------------------------------------------
  const seatFloor = FLOOR + 0.19, zSeat = 7.22;
  M.addMesher(buildSeat(lead ? Math.max(1, lod) : 0, atlas, [0.75, 0.72, 0.78]), xf(0, seatFloor, zSeat));
  M.add(cyl(0.055, 0.075, 0.50, 12), xf(0, FLOOR + 0.27, zSeat + 0.33), { ...ALU, color: [0.3, 0.3, 0.3], ao: 0.6 });
  M.add(cyl(0.24, 0.26, 0.03, 16), xf(0, FLOOR + 0.015, zSeat + 0.33), { ...ALU, color: [0.25, 0.25, 0.25], ao: 0.6 });
  for (const s of [-1, 1]) {
    M.add(rbox(0.05, 0.04, 0.28, 0.014), xf(s * 0.275, seatFloor + 0.66, zSeat + 0.31), { color: COL.dark, rough: 0.6, surf: SURF.GRAIN });
    M.add(box(0.025, 0.22, 0.05), xf(s * 0.275, seatFloor + 0.55, zSeat + 0.19), { color: COL.dark, rough: 0.6 });
  }
  M.add(box(0.70, 0.02, 0.26), xf(0, FLOOR + 0.24, 8.19, -0.45), { ...ALU, rough: 0.5, surf: SURF.GRILLE, aux: 0, ao: 0.7 });
  for (const s of [-1, 1]) M.add(box(0.03, 0.28, 0.03), xf(s * 0.33, FLOOR + 0.13, 8.26), { ...ALU, color: [0.3, 0.3, 0.3], ao: 0.6 });
  // stand-ins for the shadow map: seat, desk with binnacle, consoles, bulkhead
  if (C.S) {
    C.S.addMesher(buildSeatCoarse(), xf(0, seatFloor, zSeat));
    C.S.add(box(2.6, 0.9, 0.5), xf(0, 1.45, 8.35), {});
    C.S.add(box(2 * FACE.halfW, 0.2, 0.42), xf(0, 1.98, 8.86, -0.75), {});
    for (const s of [-1, 1]) C.S.add(box(0.36, 0.86, 0.62), xf(s * (XW - 0.18), FLOOR + 0.43, 7.74), {});
    C.S.add(box(2 * XW, CEIL - FLOOR, 0.05), xf(0, (FLOOR + CEIL) / 2, zB), {});
  }
  void G;
}

/** The speedometer needle: a tiny glowing mesh turned every frame from frame.ride.speed. */
function makeNeedle(B, car) {
  const geo = new THREE.BoxGeometry(0.005, 0.076, 0.002).translate(0, 0.028, 0);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.55, 0.12) });
  const needle = new THREE.Mesh(geo, mat);
  needle.name = 'interior-speedo-needle';
  needle.matrixAutoUpdate = false;
  const c = onFace(SPEEDO.x, SPEEDO.v, 0.006);
  // dial frame: X to the viewer's right, Y up the face, Z towards the driver
  const base = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(...FACE_UP), new THREE.Vector3(...FACE_N)).setPosition(c[0], c[1], c[2]);
  const rot = new THREE.Matrix4();
  return {
    car, object: needle,
    update(frame) {
      const kmh = Math.min(140, Math.abs(frame.ride.speed) * 3.6);
      rot.makeRotationZ((135 - 270 * kmh / 140) * Math.PI / 180);
      needle.matrix.multiplyMatrices(base, rot);
    },
  };
}
