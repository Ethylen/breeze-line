// Running gear: one bogie frame (instanced six times) and one wheelset (instanced twelve times).
//
// BOGIE-LOCAL FRAME: origin at the bogie pivot on the track centre line at top-of-rail level,
// +Z forward, +Y up, +X left. Wheelsets sit at z = +/- wheelbase/2, axle centre at y = wheelRadius.
// WHEELSET-LOCAL FRAME: origin at the axle centre, axle along X (the instance matrix spins it about X).
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { Builder } from './geo.js';

const R_WHEEL = TRAIN.wheelRadius;               // 0.42 (tread)
const AXLE_Z = TRAIN.wheelbase / 2;              // 1.15
const BEAM_X = 1.0;                              // side beam centre line (outside-frame bogie)

const C = {
  frame: [0.070, 0.074, 0.082],
  cast: [0.16, 0.16, 0.165],
  steel: [0.56, 0.55, 0.53],
  tread: [0.62, 0.61, 0.59],
  rust: [0.092, 0.066, 0.052],
  rubber: [0.016, 0.016, 0.017],
  damper: [0.50, 0.33, 0.035],
  spring: [0.045, 0.047, 0.052],
  motor: [0.105, 0.108, 0.115],
  cable: [0.020, 0.020, 0.022],
  copper: [0.42, 0.20, 0.09],
};

/** Lathe a list of { style, profile } parts about the X axis (profile points are [radius, x]). */
function latheX(b, parts, seg) {
  for (const p of parts) b.with(p.style, () => b.lathe(p.profile, [0, 0, 0], [1, 0, 0], p.seg || seg, !!p.smooth));
}
const mirrorProfile = (profile) => profile.map(([r, t]) => [r, -t]).reverse();

export function buildWheelsetGeometry(level) {
  const b = new Builder();
  const seg = level >= 2 ? 26 : level === 1 ? 20 : 12;
  // one wheel, from the inner face outwards (flange inside, gauge face 1.36 m back-to-back)
  const innerFace = [[0.105, 0.680], [0.445, 0.680]];
  const flange = [[0.445, 0.680], [0.452, 0.690], [0.447, 0.702], [0.424, 0.714]];
  const tread = [[0.424, 0.714], [0.4185, 0.800], [0.412, 0.814]];
  const outerRim = [[0.412, 0.814], [0.372, 0.816], [0.356, 0.800], [0.345, 0.786]];
  const web = [[0.345, 0.786], [0.170, 0.772], [0.150, 0.790], [0.150, 0.842], [0.105, 0.846]];
  const journal = [[0.105, 0.846], [0.070, 0.846], [0.070, 0.900]];
  const sRust = { color: C.rust, rough: 0.82, metal: 0.25 };
  const sTread = { color: C.tread, rough: 0.22, metal: 1.0 };
  const sRim = { color: [0.20, 0.17, 0.15], rough: 0.6, metal: 0.6 };
  const sAxle = { color: [0.085, 0.080, 0.078], rough: 0.7, metal: 0.4 };
  const wheel = [
    { style: sRust, profile: innerFace }, { style: sTread, profile: flange, smooth: true }, { style: sTread, profile: tread },
    { style: sRim, profile: outerRim }, { style: sRust, profile: web, smooth: true }, { style: sAxle, profile: journal },
  ];
  latheX(b, wheel, seg);
  latheX(b, wheel.slice().reverse().map((p) => ({ ...p, profile: mirrorProfile(p.profile) })), seg);
  // axle with two ventilated brake discs and the gear wheel housing seat
  const disc = (x) => [
    { style: sAxle, profile: [[0.085, x - 0.075], [0.125, x - 0.075], [0.125, x - 0.045], [0.185, x - 0.045]] },
    { style: { color: [0.50, 0.49, 0.47], rough: 0.3, metal: 1.0 }, profile: [[0.185, x - 0.045], [0.325, x - 0.045], [0.325, x - 0.018]] },
    { style: { color: [0.05, 0.045, 0.04], rough: 0.9, metal: 0.3 }, profile: [[0.325, x - 0.018], [0.300, x - 0.012], [0.300, x + 0.012], [0.325, x + 0.018]] },
    { style: { color: [0.50, 0.49, 0.47], rough: 0.3, metal: 1.0 }, profile: [[0.325, x + 0.018], [0.325, x + 0.045], [0.185, x + 0.045]] },
    { style: sAxle, profile: [[0.185, x + 0.045], [0.125, x + 0.045], [0.125, x + 0.075], [0.085, x + 0.075]] },
  ];
  const dseg = level >= 2 ? 14 : level === 1 ? 12 : 8;
  latheX(b, [
    { style: sAxle, profile: [[0.105, -0.680], [0.085, -0.660], [0.085, -0.415]] },
    ...disc(-0.34),
    { style: sAxle, profile: [[0.085, -0.265], [0.085, 0.265]], seg: 12 },
    ...disc(0.34),
    { style: sAxle, profile: [[0.085, 0.415], [0.085, 0.660], [0.105, 0.680]] },
  ], dseg);
  // details that make the rotation readable: hub bolts, a balance weight and a white paint mark per wheel
  for (const sx of [-1, 1]) {
    b.with({ color: C.steel, rough: 0.45, metal: 0.9 }, () => {
      const n = level >= 2 ? 8 : level === 1 ? 6 : 0;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        b.cyl([sx * 0.842, Math.cos(a) * 0.128, Math.sin(a) * 0.128], [sx * 0.858, Math.cos(a) * 0.128, Math.sin(a) * 0.128], 0.013, 6, { capA: sx < 0, capB: sx > 0 });
      }
    });
    b.with({ color: [0.62, 0.62, 0.58], rough: 0.7, metal: 0 }, () => b.box(sx * 0.789, 0.262, 0.0, 0.010, 0.150, 0.030));
    b.with({ color: [0.08, 0.08, 0.085], rough: 0.6, metal: 0.5 }, () => b.box(sx * 0.795, -0.300, 0.05, 0.022, 0.050, 0.120, 0.004));
  }
  return b.build();
}

/** Bar with a rectangular section following a path of [z, yCentre, height] points in the plane x = cx. */
function beam(b, cx, width, path) {
  const hw = width / 2;
  for (let i = 0; i < path.length - 1; i++) {
    const [z0, y0, h0] = path[i], [z1, y1, h1] = path[i + 1];
    const A = [z0, y0 - h0 / 2, y0 + h0 / 2], Bq = [z1, y1 - h1 / 2, y1 + h1 / 2];
    b.quad([cx - hw, A[2], A[0]], [cx + hw, A[2], A[0]], [cx + hw, Bq[2], Bq[0]], [cx - hw, Bq[2], Bq[0]]);          // top
    b.quad([cx - hw, A[1], A[0]], [cx - hw, Bq[1], Bq[0]], [cx + hw, Bq[1], Bq[0]], [cx + hw, A[1], A[0]]);          // bottom
    b.quad([cx + hw, A[1], A[0]], [cx + hw, Bq[1], Bq[0]], [cx + hw, Bq[2], Bq[0]], [cx + hw, A[2], A[0]]);          // +x
    b.quad([cx - hw, A[1], A[0]], [cx - hw, A[2], A[0]], [cx - hw, Bq[2], Bq[0]], [cx - hw, Bq[1], Bq[0]]);          // -x
  }
  const [za, ya, ha] = path[0], [zb, yb, hb] = path[path.length - 1];
  b.quad([cx - hw, ya - ha / 2, za], [cx - hw, ya + ha / 2, za], [cx + hw, ya + ha / 2, za], [cx + hw, ya - ha / 2, za]);
  b.quad([cx - hw, yb - hb / 2, zb], [cx + hw, yb - hb / 2, zb], [cx + hw, yb + hb / 2, zb], [cx - hw, yb + hb / 2, zb]);
}

/** Coil spring standing on (x, y0, z): a helix tube. */
function coil(b, x, z, y0, y1, r, wire, turns, seg) {
  const pts = [], n = Math.round(turns * seg);
  for (let i = 0; i <= n; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push([x + Math.cos(a) * r, y0 + (y1 - y0) * (i / n), z + Math.sin(a) * r]);
  }
  b.tube(pts, wire, 4, false);
}

export function buildBogieGeometry(level) {
  const b = new Builder();
  const hi = level >= 2, mid = level >= 1;
  const round = hi ? 14 : mid ? 10 : 7;

  for (const sx of [-1, 1]) {
    const X = sx * BEAM_X;
    // ---- side beam: high ends over the axle boxes, dropped centre carrying the air spring ----
    b.with({ color: C.frame, rough: 0.6, metal: 0.3 }, () => {
      beam(b, X, 0.20, [[-1.56, 0.70, 0.13], [-1.50, 0.69, 0.17], [-0.80, 0.69, 0.18], [-0.56, 0.45, 0.20], [0.56, 0.45, 0.20], [0.80, 0.69, 0.18], [1.50, 0.69, 0.17], [1.56, 0.70, 0.13]]);
      // air spring pedestal and the spring seat pockets under the beam ends
      b.box(X, 0.565, 0, 0.42, 0.035, 0.56, 0.008);
      for (const sz of [-1, 1]) for (const dz of [-0.235, 0.235]) b.cyl([X, 0.565, sz * AXLE_Z + dz], [X, 0.605, sz * AXLE_Z + dz], 0.098, round, { capB: false });
      // lifting lugs / brackets on the outer face
      if (mid) for (const z of [-0.70, 0.70]) b.box(X + sx * 0.108, 0.60, z, 0.02, 0.11, 0.09, 0.004);
    });

    for (const sz of [-1, 1]) {
      const Z = sz * AXLE_Z;
      // ---- axle box with spring wings, end cover, primary coil springs, vertical damper ----
      b.with({ color: C.cast, rough: 0.55, metal: 0.5 }, () => {
        b.box(X - sx * 0.005, R_WHEEL, Z, 0.23, 0.27, 0.27, 0.025);
        b.box(X, 0.285, Z, 0.21, 0.06, 0.70, 0.015);                                 // wings carrying the springs
        b.cyl([X + sx * 0.10, R_WHEEL, Z], [X + sx * 0.135, R_WHEEL, Z], 0.112, round, { capA: false });
        b.cyl([X + sx * 0.135, R_WHEEL, Z], [X + sx * 0.150, R_WHEEL, Z], 0.062, round, { capA: false });
      });
      b.with({ color: C.steel, rough: 0.4, metal: 0.9 }, () => {
        const n = mid ? 6 : 3;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + 0.3;
          b.cyl([X + sx * 0.135, R_WHEEL + Math.cos(a) * 0.088, Z + Math.sin(a) * 0.088], [X + sx * 0.147, R_WHEEL + Math.cos(a) * 0.088, Z + Math.sin(a) * 0.088], 0.011, 6, { capA: false });
        }
      });
      b.with({ color: C.spring, rough: 0.5, metal: 0.6 }, () => {
        for (const dz of [-0.235, 0.235]) {
          if (mid) coil(b, X, Z + dz, 0.318, 0.570, 0.070, 0.017, 4.5, hi ? 10 : 8);
          else b.cyl([X, 0.318, Z + dz], [X, 0.570, Z + dz], 0.082, 8, { capA: false, capB: false });
          b.with({ color: C.rubber, rough: 0.9, metal: 0 }, () => b.cyl([X, 0.318, Z + dz], [X, 0.565, Z + dz], 0.040, 6, { capA: false, capB: false }));
        }
      });
      // vertical damper outboard of the axle box (yellow body, chromed rod, rubber eyes)
      const dx = X + sx * 0.135, dzz = Z - sz * 0.19;
      b.with({ color: C.damper, rough: 0.45, metal: 0.2 }, () => b.cyl([dx, 0.33, dzz], [dx, 0.58, dzz], 0.031, 10));
      b.with({ color: C.steel, rough: 0.2, metal: 1 }, () => b.cyl([dx, 0.58, dzz], [dx, 0.73, dzz], 0.013, 8));
      b.with({ color: C.frame, rough: 0.6, metal: 0.3 }, () => {
        b.box(dx - sx * 0.03, 0.745, dzz, 0.10, 0.035, 0.07, 0.004);
        b.box(dx - sx * 0.03, 0.305, dzz, 0.08, 0.04, 0.06, 0.004);
      });
      // wheel-slide sensor lead from the axle end up into the frame
      if (mid) b.with({ color: C.cable, rough: 0.7 }, () => b.tube([[X + sx * 0.150, R_WHEEL, Z], [X + sx * 0.175, R_WHEEL + 0.02, Z + sz * 0.03], [X + sx * 0.17, 0.56, Z + sz * 0.13], [X + sx * 0.105, 0.70, Z + sz * 0.16]], 0.011, 5));
      // sand pipe and lifeguard iron ahead of the outer wheels
      if (mid) b.with({ color: C.frame, rough: 0.6, metal: 0.4 }, () => {
        b.tube([[sx * 0.86, 0.66, sz * 1.56], [sx * 0.80, 0.52, sz * 1.63], [sx * 0.735, 0.20, sz * 1.64], [sx * 0.725, 0.085, sz * 1.60]], 0.017, 6);
        b.box(sx * 0.7175, 0.135, sz * 1.70, 0.07, 0.15, 0.022, 0.004);
        b.tube([[sx * 0.90, 0.70, sz * 1.56], [sx * 0.78, 0.44, sz * 1.70], [sx * 0.7175, 0.21, sz * 1.70]], 0.02, 6);
      });
      // brake caliper gripping the disc, hung from the transom side
      b.with({ color: C.cast, rough: 0.6, metal: 0.4 }, () => {
        b.box(sx * 0.34, R_WHEEL + 0.03, Z - sz * 0.31, 0.24, 0.20, 0.16, 0.02);
        b.cyl([sx * 0.34, R_WHEEL + 0.03, Z - sz * 0.39], [sx * 0.34, R_WHEEL + 0.03, Z - sz * 0.58], 0.075, 10);
      });
    }

    // ---- secondary air spring: plate, rubber bellows, top plate with the levelling valve -------------
    b.with({ color: C.rubber, rough: 0.85, metal: 0 }, () => b.lathe([[0.215, 0.585], [0.262, 0.615], [0.285, 0.675], [0.285, 0.74], [0.262, 0.80], [0.215, 0.83]], [X, 0, 0], [0, 1, 0], round, true));
    b.with({ color: C.frame, rough: 0.55, metal: 0.4 }, () => {
      b.cyl([X, 0.83, 0], [X, 0.885, 0], 0.245, round);
      b.cyl([X, 0.583, 0], [X, 0.60, 0], 0.235, round, { capA: false });
    });
    // ---- yaw damper along the outside of the frame (bogie bracket -> body bracket) --------------------
    const yx = sx * 1.165, yy = 0.60;
    b.with({ color: C.damper, rough: 0.45, metal: 0.2 }, () => b.cyl([yx, yy, -0.62], [yx, yy, 0.35], 0.042, 12));
    b.with({ color: C.steel, rough: 0.2, metal: 1 }, () => b.cyl([yx, yy, 0.35], [yx, yy, 1.02], 0.017, 8));
    b.with({ color: C.rubber, rough: 0.8 }, () => { b.cyl([yx - 0.03, yy, -0.66], [yx + 0.03, yy, -0.66], 0.045, 10); b.cyl([yx - 0.03, yy, 1.05], [yx + 0.03, yy, 1.05], 0.040, 10); });
    b.with({ color: C.frame, rough: 0.6, metal: 0.3 }, () => {
      b.box(yx - sx * 0.04, yy, -0.66, 0.06, 0.12, 0.10, 0.006);
      b.box(yx - sx * 0.03, 0.72, 1.05, 0.07, 0.34, 0.09, 0.006);                     // drop bracket from the car body
    });
    // ---- magnetic track brake between the wheels ---------------------------------------------------------
    b.with({ color: [0.11, 0.105, 0.10], rough: 0.65, metal: 0.5 }, () => {
      b.box(sx * 0.7175, 0.165, 0, 0.105, 0.13, 1.16, 0.012);
      for (const z of [-0.44, 0.44]) b.box(sx * 0.7175, 0.30, z, 0.06, 0.16, 0.08, 0.006);
      for (const z of [-0.61, 0.61]) b.box(sx * 0.7175, 0.115, z, 0.075, 0.05, 0.07, 0.006);
    });
    b.with({ color: [0.46, 0.44, 0.42], rough: 0.35, metal: 1 }, () => b.box(sx * 0.7175, 0.092, 0, 0.07, 0.022, 1.10));
    // cables / air lines along the beam
    if (mid) b.with({ color: C.cable, rough: 0.7 }, () => {
      b.tube([[X + sx * 0.105, 0.50, -0.50], [X + sx * 0.115, 0.47, -0.2], [X + sx * 0.115, 0.47, 0.25], [X + sx * 0.105, 0.52, 0.50], [X + sx * 0.02, 0.60, 0.3]], 0.014, 5);
    });
  }

  // ---- transoms, traction motors, gearboxes, traction rod -------------------------------------------------
  b.with({ color: C.frame, rough: 0.6, metal: 0.3 }, () => {
    for (const z of [-0.30, 0.30]) b.cyl([-BEAM_X + 0.1, 0.45, z], [BEAM_X - 0.1, 0.45, z], 0.095, round, { capA: false, capB: false });
    b.box(0, 0.50, 0, 0.50, 0.18, 0.72, 0.02);                                         // centre pivot casting
    b.cyl([0, 0.59, 0], [0, 0.89, 0], 0.11, round, { capA: false });
  });
  for (const sz of [-1, 1]) {
    b.with({ color: C.motor, rough: 0.55, metal: 0.4 }, () => {
      b.cyl([-0.14, 0.44, sz * 0.66], [0.52, 0.44, sz * 0.66], 0.225, round);
      b.box(-0.37, 0.43, sz * 0.92, 0.26, 0.52, 0.62, 0.05);                            // gearbox on the axle
    });
    if (mid) b.with({ color: C.copper, rough: 0.5, metal: 0.4 }, () => b.tube([[0.52, 0.50, sz * 0.66], [0.62, 0.62, sz * 0.60], [0.62, 0.80, sz * 0.45], [0.40, 0.88, sz * 0.30]], 0.022, 6));
  }
  return b.build();
}
