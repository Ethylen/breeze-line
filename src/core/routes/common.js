// Shared building blocks of the route definitions (src/core/routes/*.js): the track sampler and its query API,
// spline and rectangle helpers. Pure maths, no scene objects; works in the browser and in node.
import * as THREE from 'three';
import { clamp, vnoise2, saturate } from '../noise.js';
import { CONFIG } from '../config.js';

const SAMPLE_STEP = 0.5;

function sampleTrack(CP, railY) {
  const pts = CP.map(([x, z]) => new THREE.Vector3(x, railY(z), z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  // dense arc-length resample
  const rough = curve.getPoints(CP.length * 400);
  const cum = [0];
  for (let i = 1; i < rough.length; i++) cum.push(cum[i - 1] + rough[i].distanceTo(rough[i - 1]));
  const length = cum[cum.length - 1];
  const n = Math.floor(length / SAMPLE_STEP) + 1;
  const pos = new Float32Array(n * 3);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const d = i * SAMPLE_STEP;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const t = (d - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    const a = rough[j], b = rough[j + 1];
    pos[i * 3] = a.x + (b.x - a.x) * t;
    pos[i * 3 + 1] = a.y + (b.y - a.y) * t;
    pos[i * 3 + 2] = a.z + (b.z - a.z) * t;
  }
  // tangents (central differences over a few samples for smoothness) + signed curvature
  const tan = new Float32Array(n * 3);
  const curv = new Float32Array(n);
  const K = 4;
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - K), i1 = Math.min(n - 1, i + K);
    let tx = pos[i1 * 3] - pos[i0 * 3], ty = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], tz = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
    const l = Math.hypot(tx, ty, tz) || 1;
    tan[i * 3] = tx / l; tan[i * 3 + 1] = ty / l; tan[i * 3 + 2] = tz / l;
  }
  const KC = 24; // 12 m baseline
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - KC), i1 = Math.min(n - 1, i + KC);
    const a0 = Math.atan2(tan[i0 * 3], tan[i0 * 3 + 2]);
    const a1 = Math.atan2(tan[i1 * 3], tan[i1 * 3 + 2]);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    curv[i] = da / Math.max(1e-6, (i1 - i0) * SAMPLE_STEP); // rad per metre; >0 turns towards +X
  }
  return { length, n, pos, tan, curv };
}


/**
 * Build the track query API from control points [x, z] and a rail-top elevation function railY(z).
 * The centre line must be monotonic in z (the train travels towards +Z).
 */
export function buildTrack(CP, railY) {
  const T = sampleTrack(CP, railY);
  // spatial grid for nearest-point queries
  const CELL = 40;
  const grid = new Map();
  const gkey = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  for (let i = 0; i < T.n; i += 2) {
    const cx = Math.floor(T.pos[i * 3] / CELL), cz = Math.floor(T.pos[i * 3 + 2] / CELL);
    const k = gkey(cx, cz);
    let arr = grid.get(k);
    if (!arr) grid.set(k, (arr = []));
    arr.push(i);
  }

  const _v = new THREE.Vector3();

  const track = {
    length: T.length,
    zMin: T.pos[2], zMax: T.pos[(T.n - 1) * 3 + 2],   // z of the first and last samples
    sampleStep: SAMPLE_STEP,
    gauge: 1.435,

    /** Position of the track centre line at top-of-rail level. */
    pointAt(s, target = new THREE.Vector3()) {
      const f = clamp(s, 0, T.length - 1e-3) / SAMPLE_STEP;
      const i = Math.min(T.n - 2, Math.floor(f)), t = f - i;
      const p = T.pos, a = i * 3, b = a + 3;
      return target.set(p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t);
    },
    /** Unit tangent (direction of travel). */
    tangentAt(s, target = new THREE.Vector3()) {
      const f = clamp(s, 0, T.length - 1e-3) / SAMPLE_STEP;
      const i = Math.min(T.n - 2, Math.floor(f)), t = f - i;
      const p = T.tan, a = i * 3, b = a + 3;
      return target.set(p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t).normalize();
    },
    /** Signed horizontal curvature in rad/m (positive = curving towards +X / inland). */
    curvatureAt(s) {
      const f = clamp(s, 0, T.length - 1e-3) / SAMPLE_STEP;
      const i = Math.min(T.n - 2, Math.floor(f)), t = f - i;
      return T.curv[i] + (T.curv[i + 1] - T.curv[i]) * t;
    },
    /** Track cant (roll) in radians: positive when curving towards +X; frameAt leans `up` into the curve. */
    cantAt(s) {
      return clamp(track.curvatureAt(s) * 26, -0.05, 0.05);
    },
    /**
     * Full frame at s. Returns { pos, tan, left, up } where `left` is the horizontal-ish unit vector
     * pointing to the LEFT of travel (= +X / inland side when heading +Z) and `up` includes cant.
     */
    frameAt(s, out = {}) {
      const pos = track.pointAt(s, out.pos || (out.pos = new THREE.Vector3()));
      const tan = track.tangentAt(s, out.tan || (out.tan = new THREE.Vector3()));
      const left = (out.left || (out.left = new THREE.Vector3())).set(tan.z, 0, -tan.x).normalize(); // up x tan
      const up = (out.up || (out.up = new THREE.Vector3())).crossVectors(tan, left).normalize();
      const cant = track.cantAt(s); // lean into the curve
      if (cant !== 0) {
        left.applyAxisAngle(tan, -cant);
        up.applyAxisAngle(tan, -cant);
      }
      out.pos = pos; out.tan = tan; out.left = left; out.up = up;
      return out;
    },
    /** Arc length s of the track point whose z equals the given z (track is monotonic in z). */
    sAtZ(z) {
      let lo = 0, hi = T.n - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (T.pos[m * 3 + 2] < z) lo = m; else hi = m;
      }
      const z0 = T.pos[lo * 3 + 2], z1 = T.pos[hi * 3 + 2];
      return (lo + (z1 > z0 ? clamp((z - z0) / (z1 - z0), 0, 1) : 0)) * SAMPLE_STEP;
    },
    /** x of the track centre line at a given z. */
    xAtZ(z) {
      return track.pointAt(track.sAtZ(z), _v).x;
    },
    /**
     * Nearest track point to (x, z). Exact within ~40 m of the line; further away it returns
     * { found: false, dist: 1000 }.  `side` is +1 on the left/inland (+X) side, -1 on the sea side.
     */
    nearest(x, z, out = {}) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      let best = -1, bd = Infinity;
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        for (let iz = cz - 1; iz <= cz + 1; iz++) {
          const arr = grid.get(gkey(ix, iz));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const i = arr[k];
            const dx = T.pos[i * 3] - x, dz = T.pos[i * 3 + 2] - z;
            const d = dx * dx + dz * dz;
            if (d < bd) { bd = d; best = i; }
          }
        }
      }
      if (best < 0) { out.found = false; out.dist = 1000; out.s = 0; out.y = 0; out.side = 1; return out; }
      // refine on the two adjacent segments
      let bs = best * SAMPLE_STEP, bdist = Math.sqrt(bd), bside = 1, by = T.pos[best * 3 + 1];
      for (let i = Math.max(0, best - 2); i < Math.min(T.n - 1, best + 2); i++) {
        const ax = T.pos[i * 3], az = T.pos[i * 3 + 2], bx = T.pos[i * 3 + 3], bz = T.pos[i * 3 + 5];
        const ex = bx - ax, ez = bz - az;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1);
        const px = ax + ex * t, pz = az + ez * t;
        const d = Math.hypot(x - px, z - pz);
        if (d <= bdist + 1e-6) {
          bdist = d; bs = (i + t) * SAMPLE_STEP;
          by = T.pos[i * 3 + 1] + (T.pos[i * 3 + 4] - T.pos[i * 3 + 1]) * t;
          // left of travel: cross(tan, toPoint).y < 0  => (ez*(x-px) - ex*(z-pz)) > 0
          bside = (ez * (x - px) - ex * (z - pz)) >= 0 ? 1 : -1;
        }
      }
      out.found = true; out.dist = bdist; out.s = bs; out.y = by; out.side = bside;
      return out;
    },
  };
  return track;
}

/** Distance from (x, z) to an axis-aligned rectangle { x0, x1, z0, z1 } (0 inside). */
export function rectDist(x, z, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

/** Catmull-Rom interpolation through non-uniform knots [[z, value], ...] (finite-difference tangents), clamped at the ends. */
export function knotSpline(K) {
  const last = K.length - 1;
  return function at(z) {
    if (z <= K[0][0]) return K[0][1];
    if (z >= K[last][0]) return K[last][1];
    let i = 0;
    while (i < last - 1 && K[i + 1][0] < z) i++;
    const p0 = K[Math.max(0, i - 1)], p1 = K[i], p2 = K[i + 1], p3 = K[Math.min(last, i + 2)];
    const t = (z - p1[0]) / (p2[0] - p1[0]);
    const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0]) * (p2[0] - p1[0]);
    const m2 = (p3[1] - p1[1]) / (p3[0] - p1[0]) * (p2[0] - p1[0]);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
}

/** CPU version of the GLSL blGust: gust factor 0..1 at a position and time. */
export function gustAt(x, z, t) {
  const wd = CONFIG.wind.dir, sp = CONFIG.wind.speed;
  const px = (x - wd.x * sp * t) * 0.011, pz = (z - wd.y * sp * t) * 0.011;
  const g = 0.62 * vnoise2(px, pz, 91) + 0.38 * vnoise2(px * 2.7 + 3.1, pz * 2.7 - 1.3, 92);
  return saturate(g);
}
