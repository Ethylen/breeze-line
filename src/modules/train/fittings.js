// Everything bolted to the shell of a car: cab front equipment (lamps, destination display, wipers,
// coupler, obstacle deflector), gangway bellows, roof gear and pantograph, underframe equipment and
// the small stuff on the body sides (gutters, door headers, displays, handrails, steps, cameras).
// All of it goes into the car's detail / glass builders (see geo.js, materials.js).
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { PART, LAMP } from './materials.js';
import { halfWidth, noseSurface, sectionRows, COLORS, GANGWAY, ARCH_HALF, FLOOR_BOTTOM } from './shell.js';

const HW = TRAIN.halfWidth, END = TRAIN.carLength / 2;
const WS = TRAIN.windscreen;
const ROOF_GREY = [0.40, 0.41, 0.41];
const ALU = [0.52, 0.53, 0.53];
const BLACK = [0.012, 0.012, 0.014];

/** Height of the roof skin at lateral offset x (inverse of the shell's roof superellipse). */
export function roofYAt(x) {
  const N = 2.6, u = Math.min(1, Math.abs(x) / HW);
  return TRAIN.cantRailY + (TRAIN.roofY - TRAIN.cantRailY) * Math.pow(1 - Math.pow(u, N), 1 / N);
}

// ---- cab front helpers ------------------------------------------------------------------------------
const _n = new THREE.Vector3(), _ex = new THREE.Vector3(), _ey = new THREE.Vector3(), _o = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
/** Car-local point on the cab front at height y and lateral offset x, lifted `lift` along the normal. */
function nosePoint(sgn, y, x, lift = 0) {
  const s = noseSurface(y, x);
  const n = [s.n[0], s.n[1], sgn * s.n[2]];
  return { x: s.x + n[0] * lift, y: y + n[1] * lift, z: sgn * (END - s.dist) + n[2] * lift, nx: n[0], ny: n[1], nz: n[2] };
}
/** Frame on the cab front: local +Z = outward normal, +X = to the right of somebody facing the cab, +Y up. */
function noseFrame(sgn, y, x, lift = 0) {
  const p = nosePoint(sgn, y, x, lift);
  _n.set(p.nx, p.ny, p.nz).normalize();
  _ex.crossVectors(_up, _n).normalize(); _ey.crossVectors(_n, _ex);
  return new THREE.Matrix4().makeBasis(_ex, _ey, _n).setPosition(_o.set(p.x, p.y, p.z));
}
/**
 * Patch that hugs the cab front. shape(u, v) -> [xr, y] where xr is measured to the RIGHT of a viewer
 * facing the cab (so atlas tiles read correctly on both ends).
 */
function nosePatch(b, sgn, shape, nu, nv, lift, rect) {
  const P = [];
  for (let r = 0; r <= nv; r++) {
    const row = [];
    for (let c = 0; c <= nu; c++) { const [xr, y] = shape(c / nu, r / nv); row.push(nosePoint(sgn, y, sgn * xr, lift)); }
    P.push(row);
  }
  b.grid(P, rect ? { uv: (r, c) => [rect[0] + (rect[2] - rect[0]) * c / nu, rect[1] + (rect[3] - rect[1]) * r / nv] } : {});
}

// Lamp layout on a cab front (x to the viewer's right is mirrored for the other side)
const LAMP_Y = 1.235;
const LAMP_X = { head: 0.78, marker: 0.99, tail: 1.13 };
const TOP_LAMP_Y = 3.40;

/** Lamp positions / beam directions in car-local coordinates of a cab end (sgn = +1 front, -1 rear). */
export function noseLamps(sgn) {
  const out = [];
  const add = (kind, y, x) => { const p = nosePoint(sgn, y, x, 0.03); out.push({ kind, p: [p.x, p.y, p.z], n: [p.nx, p.ny * 0.3, p.nz] }); };
  for (const sx of [-1, 1]) { add('head', LAMP_Y, sx * LAMP_X.head); add('marker', LAMP_Y, sx * LAMP_X.marker); add('tail', LAMP_Y, sx * LAMP_X.tail); }
  add('top', TOP_LAMP_Y, 0);
  return out;
}

function buildCabFront(B, sgn, opts) {
  const { detail, glass } = B;
  const { rects, level } = opts;
  const hi = level >= 2, mid = level >= 1;
  const round = hi ? 20 : mid ? 14 : 10;

  // ---- lamp clusters: a glossy black "eye" wrapping the corner, lenses behind a clear cover ----------
  for (const sx of [-1, 1]) {
    const x0 = 0.60, x1 = 1.27, y0 = LAMP_Y - 0.098, y1 = LAMP_Y + 0.098;
    const eye = (u, v) => {
      // parallelogram leaning outwards at the top, with clipped inner / outer ends
      const lean = (v - 0.5) * 0.06;
      const xa = x0 + lean + Math.abs(v - 0.5) * 0.05, xb = x1 + lean * 0.4 - Math.abs(v - 0.5) * 0.07;
      return [sx * (xa + (xb - xa) * u), y0 + (y1 - y0) * v];
    };
    detail.with({ color: BLACK, rough: 0.14, metal: 0.0 }, () => nosePatch(detail, sgn, eye, hi ? 12 : 8, 4, 0.004));
    // thin bright bezel line under the eye
    detail.with({ color: [0.45, 0.45, 0.45], rough: 0.3, metal: 0.9 }, () => nosePatch(detail, sgn, (u, v) => [sx * (x0 + 0.02 + (x1 - x0 - 0.06) * u), y0 - 0.014 + v * 0.008], hi ? 10 : 6, 1, 0.005));
    const lens = (x, d, rect, color, emis, lamp) => detail.xf(noseFrame(sgn, LAMP_Y, sgn * sx * x, 0.0065), () => {
      detail.with({ color: [0.30, 0.30, 0.31], rough: 0.25, metal: 1 }, () => detail.cyl([0, 0, -0.004], [0, 0, 0.004], d * 0.56, round, { capA: false, capB: false }));
      detail.with({ color, rough: 0.3, metal: 0, emis, lamp }, () => detail.label('+z', 0, 0, 0.001, d, d, rect));
    });
    lens(LAMP_X.head, 0.128, rects.lens, [0.62, 0.56, 0.46], 70, LAMP.HEAD);
    lens(LAMP_X.marker, 0.078, rects.lens, [0.55, 0.52, 0.46], 16, LAMP.HEAD);
    lens(LAMP_X.tail, 0.078, rects.lensRed, [0.55, 0.50, 0.50], 26, LAMP.TAIL);
    // clear cover over the whole cluster
    glass.with({ color: [9, 9, 0.01], rough: 3, metal: 0.5, emis: 0.5, lamp: 0 }, () => nosePatch(glass, sgn, eye, hi ? 12 : 8, 3, 0.016, [0, 0, 0, 0]));
  }
  // ---- third headlight in the roof cap ------------------------------------------------------------------
  detail.with({ color: BLACK, rough: 0.14 }, () => nosePatch(detail, sgn, (u, v) => [-0.13 + 0.26 * u, TOP_LAMP_Y - 0.055 + 0.11 * v], 4, 2, 0.004));
  detail.xf(noseFrame(sgn, TOP_LAMP_Y, 0, 0.0065), () => {
    detail.with({ color: [0.30, 0.30, 0.31], rough: 0.25, metal: 1 }, () => detail.cyl([0, 0, -0.004], [0, 0, 0.004], 0.045, round, { capA: false, capB: false }));
    detail.with({ color: [0.62, 0.56, 0.46], rough: 0.3, emis: 40, lamp: LAMP.HEAD }, () => detail.label('+z', 0, 0, 0.001, 0.08, 0.08, rects.lens));
  });

  // ---- windscreen frame of reference ---------------------------------------------------------------------
  const run = WS.z1 - WS.z0, rise = WS.y1 - WS.y0, len = Math.hypot(run, rise);
  const ey = new THREE.Vector3(0, rise / len, -sgn * run / len), nn = new THREE.Vector3(0, run / len, sgn * rise / len);
  const ex = new THREE.Vector3().crossVectors(ey, nn);
  const wsM = new THREE.Matrix4().makeBasis(ex, ey, nn).setPosition(0, WS.y0, sgn * (END - WS.z0));
  // in this frame: x across (to the viewer's right when facing the cab), y up the glass (0..len), z out of the glass

  // ---- LED destination display in the glazed roof cap above the windscreen -------------------------------------
  {
    const w = 1.24, y0 = 3.075, y1 = 3.225;                     // 7:1 on the raked cap
    detail.with({ color: [0.02, 0.02, 0.022], rough: 0.35 }, () => nosePatch(detail, sgn, (u, v) => [-(w / 2 + 0.03) + (w + 0.06) * u, y0 - 0.014 + (y1 - y0 + 0.028) * v], 8, 1, 0.003));
    detail.with({ color: [1, 1, 1], rough: 0.5, emis: 6.0, lamp: LAMP.ALWAYS }, () => nosePatch(detail, sgn, (u, v) => [-w / 2 + w * u, y0 + (y1 - y0) * v], 8, 1, 0.005, rects.ledFront));
  }

  // ---- wipers (parked upright, pantograph-type arms) -----------------------------------------------------------
  detail.xf(wsM, () => {
    for (const sx of [-1, 1]) {
      const px = sx * 0.50, tip = [sx * 0.40, 0.50, 0.030];
      detail.with({ color: [0.05, 0.05, 0.055], rough: 0.45, metal: 0.4 }, () => {
        detail.cyl([px, -0.075, -0.01], [px, -0.075, 0.045], 0.024, 10);                              // spindle boss below the glass
        detail.tube([[px, -0.075, 0.038], [px - sx * 0.01, 0.02, 0.034], tip], 0.0085, 6);
        detail.tube([[px + sx * 0.035, -0.075, 0.038], [px + sx * 0.02, 0.02, 0.034], [tip[0] + sx * 0.03, tip[1], tip[2]]], 0.006, 5);
        detail.box(tip[0] + sx * 0.015, tip[1], 0.024, 0.07, 0.03, 0.018, 0.004);
        detail.box(tip[0] + sx * 0.015, tip[1] - 0.01, 0.016, 0.016, 0.66, 0.012, 0.003);              // blade carrier
      });
      detail.with({ color: COLORS.rubber, rough: 0.85 }, () => detail.box(tip[0] + sx * 0.015, tip[1] - 0.01, 0.006, 0.007, 0.68, 0.012));
    }
  });

  // ---- coupler pocket + Scharfenberg coupler ------------------------------------------------------------------------
  detail.with({ color: [0.006, 0.006, 0.007], rough: 0.9 }, () => nosePatch(detail, sgn, (u, v) => {
    const k = Math.abs(v - 0.45) * 0.10; return [(-0.36 + k) + (0.72 - 2 * k) * u, 0.80 + 0.37 * v];
  }, 6, 4, 0.0035));
  detail.xf(new THREE.Matrix4().makeBasis(new THREE.Vector3(sgn, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, sgn)).setPosition(0, 0.985, sgn * END), () => {
    // local: +z out of the cab front, origin on the front face at coupler height
    const f = 0.30;                                             // coupling face
    detail.with({ color: [0.085, 0.085, 0.09], rough: 0.6, metal: 0.5 }, () => {
      detail.cyl([0, 0, -0.25], [0, 0, f - 0.20], 0.085, round, { capA: false });                      // shank
      detail.box(0, 0, f - 0.11, 0.36, 0.30, 0.22, 0.03);                                           // head casting
      detail.box(0, -0.215, f - 0.10, 0.30, 0.10, 0.16, 0.015);                                     // air pipe block
      detail.box(-0.26, 0.02, f - 0.25, 0.10, 0.06, 0.26, 0.012);                                   // centring / uncoupling gear
    });
    detail.with({ color: [0.34, 0.34, 0.33], rough: 0.38, metal: 0.9 }, () => {
      detail.label('+z', 0, 0, f + 0.0015, 0.325, 0.265);                                           // machined face plate
      detail.cyl([0.078, 0.0, f], [0.078, 0.0, f + 0.105], 0.058, round, { r2: 0.022 });               // cone
      for (const px of [-0.07, 0.07]) detail.cyl([px, -0.215, f - 0.02], [px, -0.215, f + 0.008], 0.026, 10);
    });
    detail.with({ color: [0.004, 0.004, 0.004], rough: 0.9 }, () => detail.cyl([-0.078, 0, f + 0.002], [-0.078, 0, f + 0.0035], 0.058, round));   // funnel
    // electrical head on top with its protective flap
    detail.with({ color: [0.11, 0.11, 0.115], rough: 0.5, metal: 0.3 }, () => detail.box(0, 0.215, f - 0.12, 0.40, 0.12, 0.20, 0.015));
    detail.with({ color: [0.42, 0.30, 0.04], rough: 0.5 }, () => detail.label('+z', 0, 0.215, f - 0.018, 0.36, 0.09));
  });

  // ---- obstacle deflector under the nose ----------------------------------------------------------------------------
  {
    const n = hi ? 20 : mid ? 14 : 8, top = [], bot = [];
    for (let i = 0; i <= n; i++) {
      const x = -1.27 + 2.54 * i / n;
      const p = nosePoint(sgn, 0.46, x, -0.10);
      const kick = 0.06 + 0.10 * (1 - Math.abs(x) / 1.27);     // the blade leans forward, most at the centre (shallow V)
      top.push([p.x, 0.43, p.z]); bot.push([p.x * 0.985, 0.145, p.z + sgn * kick]);
    }
    detail.with({ color: [0.026, 0.027, 0.030], rough: 0.5, metal: 0.3 }, () => {
      // stiffening ribs on the face of the blade
      for (const xr of [-0.78, -0.26, 0.26, 0.78]) {
        const i = Math.round((xr + 1.27) / 2.54 * n), a = top[i], d = bot[i];
        detail.tube([[a[0], a[1] - 0.01, a[2] + sgn * 0.012], [d[0], d[1] + 0.02, d[2] + sgn * 0.012]], 0.016, 5);
      }
      for (let i = 0; i < n; i++) {
        const a = top[i], b2 = top[i + 1], c = bot[i + 1], d = bot[i];
        if (sgn > 0) { detail.quad(d, c, b2, a); detail.quad(a, b2, c, d); } else { detail.quad(a, b2, c, d); detail.quad(d, c, b2, a); }
      }
      // bottom wear strip and the two support struts back to the underframe
      for (const sx of [-1, 1]) detail.tube([[sx * 0.55, 0.30, sgn * (END - 0.25)], [sx * 0.60, 0.50, sgn * (END - 0.95)], [sx * 0.60, 0.80, sgn * (END - 1.05)]], 0.03, 6);
    });
    detail.with({ color: [0.30, 0.29, 0.28], rough: 0.5, metal: 0.8 }, () => {
      for (let i = 0; i < n; i++) { const d = bot[i], c = bot[i + 1]; detail.tube([[d[0], d[1], d[2] + sgn * 0.004], [c[0], c[1], c[2] + sgn * 0.004]], 0.014, 5, false); }
    });
  }

  // ---- cab side: grab rails, steps, rear-view camera pods ----------------------------------------------------------------
  for (const side of [1, -1]) {
    const zr = sgn * (END - 2.45), x = side * (HW + 0.045);
    detail.with({ color: [0.62, 0.62, 0.60], rough: 0.28, metal: 1 }, () => {
      detail.tube([[side * HW, 2.22, zr], [x, 2.20, zr], [x, 1.32, zr], [side * HW, 1.30, zr]], 0.014, 6, false);
      const zf = sgn * (END - 0.93);
      const xs = (y) => { const p = nosePoint(sgn, y, side * 1.4); return [p.x, p.z]; };
      const a = xs(2.15), c = xs(1.35);
      detail.tube([[a[0], 2.17, zf], [a[0] + side * 0.045, 2.15, zf], [c[0] + side * 0.045, 1.37, zf], [c[0], 1.35, zf]], 0.014, 6, false);
    });
    // stirrup steps under the cab door (hang in front of the wheel arch)
    detail.with({ color: [0.07, 0.07, 0.075], rough: 0.6, metal: 0.4 }, () => {
      const z0 = sgn * (END - 1.42), z1 = sgn * (END - 1.94), xo = side * (HW - 0.035);
      for (const z of [z0, z1]) detail.box(xo, 0.69, z, 0.03, 0.46, 0.012);
      for (const y of [0.47, 0.71]) detail.box(side * (HW - 0.075), y, (z0 + z1) / 2, 0.12, 0.016, Math.abs(z1 - z0) + 0.012, 0.003);
    });
    // camera pod (mirror replacement) high on the cab side
    const zc = sgn * (END - 2.52), yc = 3.03;
    detail.with({ color: BLACK, rough: 0.2 }, () => {
      detail.box(side * (HW + 0.03), yc, zc, 0.06, 0.06, 0.17, 0.02);
      detail.cyl([side * (HW + 0.035), yc - 0.004, zc - sgn * 0.086], [side * (HW + 0.035), yc - 0.004, zc - sgn * 0.092], 0.017, 10);
    });
  }
  // roof antennas above the cab: GSM-R fin and a GPS puck
  const za = sgn * (END - 2.9);
  detail.with({ color: [0.72, 0.72, 0.70], rough: 0.45 }, () => {
    detail.box(0.34, roofYAt(0.34) + 0.075, za, 0.022, 0.16, 0.22, 0.01);
    detail.box(0.34, roofYAt(0.34) + 0.006, za, 0.08, 0.02, 0.28, 0.008);
    detail.cyl([-0.36, roofYAt(0.36) - 0.01, za], [-0.36, roofYAt(0.36) + 0.045, za], 0.075, 14, { capA: false });
  });
}

// ---- gangway bellows --------------------------------------------------------------------------------------
/** Double bellows between this car's rear end and the next car (whose pose arrives as PART.NEXT). */
function buildBellows(B, opts) {
  const { detail } = B;
  const { level } = opts;
  const folds = level >= 2 ? 9 : level === 1 ? 7 : 5;
  const zA = -END, gap = TRAIN.carGap;
  // outer loop: the body section inset a little, closed along the bottom
  const rows = sectionRows(Math.min(level, 1)).filter((y) => y >= 0.62 && (y <= 1.0 || y >= 3.0 || Math.abs(y - 2.0) < 0.6));
  const ys = [0.56, ...rows.filter((y, i, a) => i === 0 || y - a[i - 1] > 0.03)];
  const half = ys.map((y) => [Math.max(0, halfWidth(y) - 0.05), y]);
  const loop = [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
  loop[half.length - 1][0] = 0;
  const outerLoop = loop.map(([x, y]) => [x, y >= TRAIN.roofY - 1e-6 ? y - 0.05 : y]);
  const G = GANGWAY;
  const innerLoop = [[G.halfW, G.y0], [G.halfW, G.y1], [-G.halfW, G.y1], [-G.halfW, G.y0]];

  const ring = (pts, closed, outward, amp, colRidge, colValley, extra) => detail.with({}, () => {
    const n = pts.length, cnt = closed ? n : n - 1;
    // per-point 2D normals of the loop
    const nr = pts.map((p, i) => {
      const a = pts[(i - 1 + n) % n], c = pts[(i + 1) % n];
      let tx = c[0] - a[0], ty = c[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      let nx = ty, ny = -tx;                                  // right-hand normal of the travel direction
      const cx = 0, cy = 2.0;
      if ((nx * (p[0] - cx) + ny * (p[1] - cy)) < 0) { nx = -nx; ny = -ny; }
      return [nx, ny];
    });
    const steps = folds * 2;
    for (let k = 0; k < steps; k++) {
      const strip = [];
      for (const kk of [k, k + 1]) {
        const w = kk / steps, ridge = kk % 2 === 1, off = ridge ? amp : 0;
        const tilt = (k % 2 === 0 ? -1 : 1) * 0.8;            // slanted fold faces
        const ids = [];
        detail.style({ ...extra, color: ridge ? colRidge : colValley, part: PART.NEXT, weight: w });
        for (let i = 0; i < n; i++) {
          const p = pts[i], q = nr[i], s = outward ? 1 : -1;
          const nx = q[0] * s, ny = q[1] * s, l = Math.hypot(nx, ny, tilt);
          ids.push(detail.v(p[0] + q[0] * off * s, p[1] + q[1] * off * s, zA - gap * w, nx / l, ny / l, tilt / l));
        }
        strip.push(ids);
      }
      for (let i = 0; i < cnt; i++) {
        const j = (i + 1) % n;
        const a = strip[0][i], b2 = strip[0][j], c = strip[1][j], d = strip[1][i];
        // loops run counter-clockwise seen from +z; the outer skin must face outwards, the inner one inwards
        if (outward) detail.quadI(a, d, c, b2); else detail.quadI(a, b2, c, d);
      }
    }
  });
  const closedOuter = [...outerLoop];
  ring(closedOuter, true, true, 0.045, [0.035, 0.036, 0.040], [0.012, 0.012, 0.014], { rough: 0.8, metal: 0, emis: 0, lamp: 0 });
  ring(innerLoop, true, false, 0.028, [0.33, 0.33, 0.32], [0.16, 0.16, 0.16], { rough: 0.85, metal: 0, emis: 0.10, lamp: LAMP.INTERIOR });
  // bridge plates on the floor of the passage (one fixed to each car, overlapping)
  const st = { rough: 0.45, metal: 0.7, emis: 0.05, lamp: LAMP.INTERIOR, uv: [(opts.rects.tread[0] + opts.rects.tread[2]) / 2, (opts.rects.tread[1] + opts.rects.tread[3]) / 2] };
  detail.with({ ...st, color: [0.50, 0.50, 0.49] }, () => detail.box(0, G.y0 + 0.012, zA - gap * 0.28, G.halfW * 2 - 0.02, 0.012, gap * 0.62, 0.003));
  detail.with({ ...st, color: [0.46, 0.46, 0.45], part: PART.NEXT, weight: 1 }, () => detail.box(0, G.y0 + 0.022, zA - gap * 0.72, G.halfW * 2 - 0.04, 0.010, gap * 0.60, 0.003));
}

// ---- pantograph -----------------------------------------------------------------------------------------------
const PZ = TRAIN.pantograph.z;
const PAN = { Ay: 4.035, Az: PZ - 0.45, a: 0.95, b: 1.30, headDrop: 0.135 };
const _t1 = new THREE.Matrix4(), _t2 = new THREE.Matrix4(), _r = new THREE.Matrix4();
export const PANTO = {
  /** Fill the rig matrices so that the contact strips touch a wire at body-local height wireY. */
  solve(wireY, wireX, P) {
    const { Ay, Az, a, b } = PAN;
    const Hy = wireY - PAN.headDrop, Hz = PZ;
    const vy = Hy - Ay, vz = Hz - Az;
    const d = Math.min(a + b - 0.02, Math.max(Math.abs(a - b) + 0.02, Math.hypot(vy, vz)));
    const gamma = Math.atan2(vy, vz);
    const delta = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))));
    const psi = gamma + delta;                                   // lower arm direction, measured from +Z towards +Y
    const Ky = Ay + a * Math.sin(psi), Kz = Az + a * Math.cos(psi);
    const alpha = Math.PI - psi;                                 // elevation of the lower arm (modelled lying along -Z)
    const beta = Math.atan2(Hy - Ky, Hz - Kz);                   // elevation of the upper arm (modelled lying along +Z)
    P[PART.PAN_LOWER].copy(_t1.makeTranslation(0, Ay, Az)).multiply(_r.makeRotationX(alpha)).multiply(_t2.makeTranslation(0, -Ay, -Az));
    P[PART.PAN_UPPER].copy(_t1.makeTranslation(0, Ky, Kz)).multiply(_r.makeRotationX(-beta)).multiply(_t2.makeTranslation(0, -Ay, -(Az - a)));
    P[PART.PAN_HEAD].makeTranslation(0, wireY, 0);
  },
};

function insulator(b, x, y0, y1, z, seg, ribs = 4) {
  const prof = [[0.045, y0]];
  const h = (y1 - y0) / ribs;
  for (let i = 0; i < ribs; i++) { const y = y0 + i * h; prof.push([0.034, y + h * 0.12], [0.062, y + h * 0.45], [0.066, y + h * 0.62], [0.034, y + h * 0.82]); }
  prof.push([0.040, y1]);
  b.with({ color: [0.30, 0.13, 0.085], rough: 0.25, metal: 0 }, () => b.lathe(prof, [x, 0, z], [0, 1, 0], seg, false));
  b.with({ color: ALU, rough: 0.4, metal: 0.8 }, () => b.cyl([x, y1, z], [x, y1 + 0.02, z], 0.045, seg, { capA: false }));
}

function buildPantograph(B, opts) {
  const { detail } = B;
  const { level } = opts;
  const seg = level >= 2 ? 12 : level === 1 ? 10 : 8;
  const { Ay, Az, a, b } = PAN;
  const frameY = 3.975;
  // base frame on four insulators
  for (const sx of [-1, 1]) for (const dz of [-0.62, 0.62]) insulator(detail, sx * 0.46, roofYAt(0.46) - 0.02, frameY - 0.045, PZ + dz, seg);
  detail.with({ color: [0.36, 0.10, 0.07], rough: 0.5, metal: 0.3 }, () => {
    for (const sx of [-1, 1]) detail.box(sx * 0.46, frameY, PZ, 0.06, 0.05, 1.46, 0.006);
    for (const dz of [-0.62, 0.0, 0.62]) detail.box(0, frameY, PZ + dz, 0.92, 0.045, 0.06, 0.006);
    // pivot bearings, raising cylinder and spring box
    for (const sx of [-1, 1]) detail.box(sx * 0.16, Ay - 0.01, Az, 0.035, 0.10, 0.09, 0.006);
    detail.box(0, frameY, PZ - 0.62 + 0.14, 0.30, 0.05, 0.22, 0.006);
  });
  detail.with({ color: ALU, rough: 0.35, metal: 0.8 }, () => {
    detail.cyl([-0.18, Ay, Az], [0.18, Ay, Az], 0.028, seg);
    detail.cyl([0.0, frameY + 0.06, PZ + 0.52], [0.0, frameY + 0.06, PZ - 0.10], 0.055, seg);            // air raising cylinder
  });
  // lower arm (modelled lying along -Z from the pivot A), with the thin coupling rod below it
  const lower = { part: PART.PAN_LOWER, weight: 1 }, upper = { part: PART.PAN_UPPER, weight: 1 }, head = { part: PART.PAN_HEAD, weight: 1 };
  detail.with({ ...lower, color: [0.36, 0.10, 0.07], rough: 0.5, metal: 0.3 }, () => {
    detail.cyl([0, Ay, Az], [0, Ay, Az - a], 0.046, seg, { r2: 0.036 });
    detail.cyl([-0.07, Ay, Az - a], [0.07, Ay, Az - a], 0.040, seg);
    detail.tube([[0.10, Ay - 0.07, Az + 0.05], [0.10, Ay - 0.055, Az - a + 0.06]], 0.011, 5);
  });
  // upper arm (modelled lying along +Z from the knee): a narrow frame of two tubes that spreads to the head
  const kz = Az - a;
  detail.with({ ...upper, color: ALU, rough: 0.35, metal: 0.8 }, () => {
    for (const sx of [-1, 1]) detail.tube([[sx * 0.05, Ay, kz], [sx * 0.07, Ay, kz + b * 0.5], [sx * 0.20, Ay, kz + b]], 0.019, 6);
    detail.cyl([-0.22, Ay, kz + b], [0.22, Ay, kz + b], 0.018, 8);
    detail.tube([[0.0, Ay + 0.03, kz + 0.05], [0.0, Ay + 0.045, kz + b - 0.04]], 0.008, 5);             // head guide rod
  });
  // head: two carbon strips on sprung carriers, with down-swept horns (modelled with the strip top at y = 0)
  const sweep = (dz) => {
    const pts = [];
    for (let i = -6; i <= 6; i++) {
      const u = i / 6, x = u * 0.80;
      const drop = Math.abs(u) > 0.62 ? Math.pow((Math.abs(u) - 0.62) / 0.38, 1.7) * 0.24 : 0;
      pts.push([x, -0.012 - drop, PZ + dz]);
    }
    return pts;
  };
  for (const dz of [-0.17, 0.17]) {
    detail.with({ ...head, color: ALU, rough: 0.4, metal: 0.8 }, () => detail.tube(sweep(dz), 0.014, 6));
    detail.with({ ...head, color: [0.03, 0.03, 0.032], rough: 0.55, metal: 0.2 }, () => detail.box(0, -0.007, PZ + dz, 1.02, 0.014, 0.036));
  }
  detail.with({ ...head, color: ALU, rough: 0.4, metal: 0.8 }, () => {
    for (const sx of [-1, 1]) {
      detail.tube([[sx * 0.24, -0.03, PZ - 0.17], [sx * 0.22, -PAN.headDrop, PZ], [sx * 0.24, -0.03, PZ + 0.17]], 0.010, 5);
      detail.cyl([sx * 0.50, -0.03, PZ - 0.17], [sx * 0.50, -0.03, PZ + 0.17], 0.008, 5);
    }
  });
  // roof line: high-voltage cable from the pantograph to the main circuit breaker, surge arrester
  insulator(detail, 0.0, roofYAt(0) - 0.01, 4.02, PZ + 1.55, seg, 5);
  insulator(detail, -0.42, roofYAt(0.42) - 0.01, 3.98, PZ + 1.55, seg, 4);
  detail.with({ color: [0.33, 0.34, 0.34], rough: 0.5, metal: 0.4 }, () => detail.box(0.0, 4.07, PZ + 1.55, 0.14, 0.07, 0.42, 0.012));
  detail.with({ color: [0.55, 0.30, 0.14], rough: 0.4, metal: 0.9 }, () => {
    detail.tube([[0.46, frameY + 0.03, PZ + 0.62], [0.36, frameY + 0.10, PZ + 1.0], [0.06, 4.08, PZ + 1.38]], 0.013, 5);
    detail.tube([[-0.02, 4.08, PZ + 1.70], [-0.20, 4.06, PZ + 1.75], [-0.42, 4.0, PZ + 1.57]], 0.011, 5);
  });
}

// ---- roof equipment -----------------------------------------------------------------------------------------------
function acPod(b, zc, len, rects, level) {
  const w = 1.62, y0 = roofYAt(w / 2) - 0.03, y1 = roofYAt(0) + 0.275, h = y1 - y0;
  b.with({ color: ROOF_GREY, rough: 0.55, metal: 0.1 }, () => b.box(0, y0 + h / 2, zc, w, h, len, 0.045, 'y-'));
  // side fairings that blend the pod into the roof curve
  b.with({ color: ROOF_GREY, rough: 0.55, metal: 0.1 }, () => {
    for (const sx of [-1, 1]) b.quad([sx * (w / 2 - 0.01), y1 - 0.09, zc - sx * (len / 2 - 0.05)], [sx * (w / 2 + 0.22), roofYAt(w / 2 + 0.22) + 0.004, zc - sx * (len / 2 - 0.02)], [sx * (w / 2 + 0.22), roofYAt(w / 2 + 0.22) + 0.004, zc + sx * (len / 2 - 0.02)], [sx * (w / 2 - 0.01), y1 - 0.09, zc + sx * (len / 2 - 0.05)]);
  });
  // condenser fans under guards on top, louvres on the long sides
  const nf = Math.max(1, Math.round((len - 0.5) / 1.0));
  b.with({ color: [1, 1, 1], rough: 0.5, metal: 0.5 }, () => {
    for (let i = 0; i < nf; i++) b.label('+y', 0.30 * (i % 2 ? -1 : 1) * (nf > 1 ? 1 : 0), y1 + 0.002, zc + (i - (nf - 1) / 2) * (len - 0.5) / nf, 0.82, 0.82, rects.fan);
  });
  if (level >= 1) b.with({ color: [0.9, 0.9, 0.9], rough: 0.5, metal: 0.4 }, () => {
    const r = rects.louvre, n = Math.max(1, Math.round(len / 1.1));
    for (const sx of [-1, 1]) for (let i = 0; i < n; i++) {
      // slightly tilted panels do not exist on a box: keep them flat on the +x / -x faces
      b.label(sx > 0 ? '+x' : '-x', sx * (w / 2 + 0.002), y0 + h * 0.60, zc + (i - (n - 1) / 2) * (len - 0.3) / n, 0.78, h * 0.42, r);
    }
  });
}

function buildRoof(B, car, opts) {
  const { detail } = B;
  const { rects, level } = opts;
  const front = TRAIN.hasCab(car, 1), rear = TRAIN.hasCab(car, -1);
  if (car === TRAIN.pantograph.car) {
    buildPantograph(B, opts);
    acPod(detail, 3.4, 4.6, rects, level);
    // brake resistor / transformer cooler behind the pantograph
    detail.with({ color: [0.33, 0.34, 0.345], rough: 0.5, metal: 0.3 }, () => detail.box(0, roofYAt(0.6) + 0.11, -7.55, 1.5, 0.30, 1.9, 0.04, 'y-'));
    detail.with({ color: [0.85, 0.85, 0.85], rough: 0.5, metal: 0.5 }, () => detail.label('+y', 0, roofYAt(0.6) + 0.262, -7.55, 1.3, 1.7, rects.mesh));
  } else {
    const s = front ? -1 : 1;                                     // towards the inner end
    acPod(detail, s * 3.6, 4.2, rects, level);
    acPod(detail, -s * 3.5, 1.9, rects, level);                   // cab air conditioning (smaller)
    detail.with({ color: [0.33, 0.34, 0.345], rough: 0.5, metal: 0.3 }, () => detail.box(0, roofYAt(0.55) + 0.09, -s * 0.35, 1.35, 0.26, 2.6, 0.04, 'y-'));
    detail.with({ color: [0.85, 0.85, 0.85], rough: 0.5, metal: 0.5 }, () => detail.label('+y', 0, roofYAt(0.55) + 0.222, -s * 0.35, 1.15, 2.3, rects.mesh));
  }
  // cable ducts along both roof shoulders, and the roof-line jumper cables at the inner ends
  const z0 = rear ? -END + 2.7 : -END + 0.12, z1 = front ? END - 2.7 : END - 0.12;
  detail.with({ color: ROOF_GREY, rough: 0.6, metal: 0.1 }, () => {
    for (const sx of [-1, 1]) detail.box(sx * 1.03, roofYAt(1.03) + 0.025, (z0 + z1) / 2, 0.16, 0.085, z1 - z0, 0.012, 'y-');
  });
  // rain gutters over the cant rail
  detail.with({ color: [0.30, 0.31, 0.31], rough: 0.5, metal: 0.3 }, () => {
    for (const sx of [-1, 1]) detail.box(sx * (HW + 0.004), TRAIN.cantRailY + 0.012, (z0 + z1) / 2, 0.022, 0.026, z1 - z0 - 0.1, 0.005);
  });
  // high-voltage jumpers between the cars (rigid pieces on insulators at the inner ends)
  for (const sgn of [1, -1]) {
    if (TRAIN.hasCab(car, sgn)) continue;
    const z = sgn * (END - 0.55);
    insulator(detail, 0.55, roofYAt(0.55) - 0.01, 3.93, z, level >= 1 ? 10 : 8, 3);
    detail.with({ color: [0.05, 0.05, 0.055], rough: 0.6 }, () => detail.tube([[0.55, 3.95, z], [0.55, 4.0, z + sgn * 0.3], [0.55, 3.86, z + sgn * 0.62], [0.55, 3.80, z + sgn * 0.90]], 0.022, 6));
  }
}

// ---- underframe ---------------------------------------------------------------------------------------------------
function buildUnderframe(B, car, opts) {
  const { detail } = B;
  const { rng, rects, level } = opts;
  const zLim = TRAIN.bogieOffset - ARCH_HALF - 0.08;             // between the wheel arches
  const top = FLOOR_BOTTOM - 0.01;
  // equipment cases hung from the underframe (converter, battery, compressor ...), with gaps for tanks
  let z = -zLim + 0.05;
  const dark = [0.045, 0.047, 0.052];
  while (z < zLim - 0.6) {
    const len = Math.min(zLim - 0.05 - z, 0.9 + rng() * 1.5);
    const bottom = 0.21 + rng() * 0.10, hw = 1.12 + rng() * 0.12;
    if (rng() < 0.72 || len < 1.0) {
      detail.with({ color: dark, rough: 0.6, metal: 0.3 }, () => detail.box(0, (top + bottom) / 2, z + len / 2, hw * 2, top - bottom, len, 0.03, 'y+'));
      if (level >= 1) {
        // cover with a louvre and hinges, visible under the skirt edge
        detail.with({ color: [0.5, 0.5, 0.5], rough: 0.6, metal: 0.4 }, () => {
          for (const sx of [-1, 1]) detail.label(sx > 0 ? '+x' : '-x', sx * (hw + 0.002), bottom + 0.16, z + len / 2, Math.min(len - 0.2, 0.9), 0.24, rects.louvre);
        });
      }
    } else {
      // pair of air reservoirs along the car with straps and piping
      detail.with({ color: [0.10, 0.105, 0.11], rough: 0.5, metal: 0.4 }, () => {
        for (const sx of [-1, 1]) {
          detail.cyl([sx * 0.86, 0.40, z + 0.12], [sx * 0.86, 0.40, z + len - 0.12], 0.19, level >= 1 ? 14 : 8);
          for (const zz of [z + 0.35, z + len - 0.35]) detail.box(sx * 0.86, 0.62, zz, 0.42, 0.5, 0.05, 0.004);
        }
        detail.box(0, 0.62, z + len / 2, 0.9, 0.5, len * 0.7, 0.03, 'y+');
      });
    }
    z += len + 0.06 + rng() * 0.05;
  }
  // cable trunking and brake pipes along the underframe edge (seen in the gap under the skirt)
  detail.with({ color: [0.02, 0.02, 0.022], rough: 0.7 }, () => {
    for (const sx of [-1, 1]) detail.box(sx * 1.25, 0.80, 0, 0.10, 0.10, zLim * 2 + 0.3, 0.01);
  });
  if (level >= 1) detail.with({ color: [0.30, 0.17, 0.08], rough: 0.5, metal: 0.6 }, () => {
    for (const sx of [-1, 1]) detail.tube([[sx * 1.27, 0.47, -zLim - 0.2], [sx * 1.27, 0.46, 0], [sx * 1.27, 0.47, zLim + 0.2]], 0.013, 5, false);
  });
  // centre sill / bolster box above each bogie (stops you seeing daylight straight through the arches)
  detail.with({ color: COLORS.under, rough: 0.85 }, () => {
    for (const zb of [-TRAIN.bogieOffset, TRAIN.bogieOffset]) detail.box(0, 0.80, zb, 1.24, 0.19, ARCH_HALF * 2 - 0.1, 0.02, 'y+');
  });
  // plate closing the wheel arches above the bogies (the body floor seen through the arch)
  detail.with({ color: COLORS.under, rough: 0.85 }, () => {
    for (const zb of [-TRAIN.bogieOffset, TRAIN.bogieOffset]) {
      for (const sx of [-1, 1]) detail.box(sx * (HW - 0.14), 0.70, zb + (zb > 0 ? -1 : 1) * (ARCH_HALF - 0.02), 0.20, 0.42, 0.03);
    }
  });
}

// ---- body sides -------------------------------------------------------------------------------------------------------
function buildSides(B, car, opts) {
  const { detail } = B;
  const { rects } = opts;
  for (const side of [1, -1]) {
    const ax = side > 0 ? '+x' : '-x';
    for (const d of TRAIN.doors()) {
      // door header: drip rail, status lamp and the guide rail cover of the plug door
      detail.with({ color: COLORS.anth, rough: 0.45, metal: 0.3 }, () => detail.box(side * (HW + 0.006), d.y1 + 0.035, d.zc, 0.03, 0.03, 1.46, 0.008));
      detail.with({ color: [0.9, 0.42, 0.05], rough: 0.35, emis: side > 0 ? 9 : 0, lamp: LAMP.DOORWARN }, () => detail.box(side * (HW + 0.004), d.y1 + 0.095, d.zc, 0.018, 0.035, 0.11, 0.006));
      // lower guide rail under the threshold
      detail.with({ color: [0.25, 0.25, 0.25], rough: 0.4, metal: 0.8 }, () => detail.box(side * (HW + 0.004), d.y0 - 0.045, d.zc, 0.02, 0.022, 2.5, 0.004));
    }
    // side destination display in the glazing band next to the leading door
    const zd = side * 4.655;
    detail.with({ color: [1, 1, 1], rough: 0.4, emis: 4.5, lamp: LAMP.ALWAYS }, () => detail.label(ax, side * (HW + 0.0025), 2.83, zd, 0.50, 0.075, rects.ledSide));
    detail.with({ color: BLACK, rough: 0.2 }, () => detail.label(ax, side * (HW + 0.0018), 2.83, zd, 0.54, 0.105));
    // builder's plate and the high-voltage warning low on the body
    detail.with({ color: [0.8, 0.8, 0.8], rough: 0.45, metal: 0.6 }, () => detail.label(ax, side * (HW + 0.002), 1.13, side * -4.72, 0.20, 0.10, rects.plate));
    if (car === TRAIN.pantograph.car) detail.with({ color: [0.9, 0.9, 0.9], rough: 0.5 }, () => detail.label(ax, side * (HW + 0.002), 3.11, PZ + side * 1.2, 0.09, 0.09, rects.hv));
  }
}

/** Add all fittings of car `car` to the builders. `info` is what buildShell returned. */
export function buildFittings(B, car, info, opts) {
  for (const sgn of [1, -1]) if (TRAIN.hasCab(car, sgn)) buildCabFront(B, sgn, opts);
  if (car < TRAIN.carCount - 1) buildBellows(B, opts);
  buildRoof(B, car, opts);
  buildUnderframe(B, car, opts);
  buildSides(B, car, opts);
}
