// Further tracks beside the running line: the second main track (parallel at a fixed offset over the whole line)
// and the straight station tracks of the yards. They are appended to the meshes of permanentway.js (same
// materials, no extra draw calls) through its `route.extra` hook; only their sleepers are a mesh of their own.
//
// Frames: the second main track lives in the main track's frame, shifted sideways in the LEVEL frame, so that the
// six-foot between the two beds closes exactly. Station tracks are straight lines x = const in world space.
import * as THREE from 'three';
import { lerp, smooth } from './util.js';

/** Ballast half profile of a track whose neighbour is 2 * half away: the bed runs through, level, to the middle. */
export const sixFoot = (half) => [[0, -0.224, 1], [0.76, -0.216, 1], [1.5, -0.197, 1], [1.86, -0.204, 1], [2.0, -0.208, 0], [2.08, -0.21, 0], [half, -0.21, 0]];

const blend = (A, B, w) => (w <= 0 ? A : w >= 1 ? B : A.map((p, i) => [lerp(p[0], B[i][0], w), lerp(p[1], B[i][1], w), p[2]]));

/**
 * env: what permanentway.js hands over (track, stations list, masks, profiles ...)
 * cfg: { offset, range: [s0, s1] (sleepers and rails of the second track), lowRange: [s0, s1] (low tier),
 *        leftAt(s) -> { plat, six } weights for the outer side of the second track,
 *        sidings: [{ x, y, z0, z1, neg: 'open'|'six'|'plat', pos: ..., half }] }
 */
export function makeSecondary(env, cfg) {
  const { track, stations, sun, level, bridgeW, platformW, profiles, RAIL_X, SLEEPER_PITCH, BALLAST_TILE } = env;
  const { OPEN, DECK, PLAT } = profiles;
  const NP = OPEN.length, off = cfg.offset, SIX = sixFoot(Math.abs(off) / 2);
  const FLAT = OPEN.map(([l]) => [Math.min(l, 2.64), -0.742, 0]);          // a bed that has run out: formation level
  const F = {}, UP = new THREE.Vector3(0, 1, 0), leftH = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), O = new THREE.Vector3();
  const X1 = new THREE.Vector3(1, 0, 0), Z1 = new THREE.Vector3(0, 0, 1);
  const range = level === 0 ? cfg.lowRange : cfg.range;

  /** one cross-section of a bed: 2 * NP - 1 vertices from the -l edge to the +l edge */
  const pts = [], arc = new Array(2 * NP - 1);
  function section(bal, o, pos, left, up, lH, s, neg, posP, mask, sunT, uoff) {
    pts.length = 0;
    for (let j = -(NP - 1); j <= NP - 1; j++) {
      const a = Math.abs(j), pr = j < 0 ? neg : posP;
      const l = pr[a][0] * (j < 0 ? -1 : 1), y = pr[a][1];
      if (pr[a][2]) P.copy(pos).addScaledVector(left, l).addScaledVector(up, y);
      else P.copy(pos).addScaledVector(lH, l).addScaledVector(UP, y);
      pts.push(P.x, P.y, P.z);
    }
    arc.fill(0);
    for (let dir = -1; dir <= 1; dir += 2) {
      let acc = 0;
      for (let a = 1; a < NP; a++) {
        const j0 = (NP - 1) + dir * (a - 1), j1 = (NP - 1) + dir * a;
        acc += Math.hypot(pts[j1 * 3] - pts[j0 * 3], pts[j1 * 3 + 1] - pts[j0 * 3 + 1], pts[j1 * 3 + 2] - pts[j0 * 3 + 2]);
        arc[j1] = dir * acc;
      }
    }
    const ring = new Array(2 * NP - 1);
    for (let j = 0; j < 2 * NP - 1; j++) {
      Q.set(pts[j * 3] - pos.x, pts[j * 3 + 1] - pos.y, pts[j * 3 + 2] - pos.z);
      ring[j] = bal.vertex({
        position: [pts[j * 3], pts[j * 3 + 1], pts[j * 3 + 2]],
        uv: [(arc[j] + uoff) / BALLAST_TILE, s / BALLAST_TILE],
        aTrack: [Q.dot(left), Q.dot(up)], aSun: sunT, aMask: mask,
      });
    }
    if (o.prev) for (let j = 0; j < 2 * NP - 2; j++) bal.quad(o.prev[j], ring[j], ring[j + 1], o.prev[j + 1]);
    o.prev = ring;
  }

  const sidingS = (z) => track.sAtZ(z);
  const sidingProfile = (kind, half) => (kind === 'six' ? sixFoot(half) : kind === 'plat' ? PLAT : OPEN);

  function ballast(bal) {
    // ---- second main track: same cross-sections as the main bed so that the six-foot seam is watertight ----
    const o = { prev: null };
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      track.frameAt(s, F);
      leftH.set(F.tan.z, 0, -F.tan.x).normalize();
      O.copy(F.pos).addScaledVector(leftH, off);
      const wb = bridgeW(s), w = cfg.leftAt(s);
      let neg = OPEN;
      if (wb > 0) neg = blend(neg, DECK, wb);
      if (w.plat > 0) neg = blend(neg, PLAT, w.plat);
      if (w.six > 0) neg = blend(neg, SIX, w.six);
      section(bal, o, O, F.left, F.up, leftH, s, neg, SIX, [0.45 * platformW(s), 0, wb, 0], [sun.dot(F.left), sun.dot(F.up), sun.dot(F.tan)], 5.3);
    }
    // ---- station tracks ----
    cfg.sidings.forEach((sd, k) => {
      const os = { prev: null };
      const neg = sidingProfile(sd.neg, sd.half), pos = sidingProfile(sd.pos, sd.half);
      const sunT = [sun.x, sun.y, sun.z];
      // the bed ends in a short ramp down to the formation (a platform wall stays where it is)
      const keep = (pr, kind) => (kind === 'open' ? FLAT : kind === 'six' ? pr.map(([l]) => [l, -0.742, 0]) : pr);
      // a platform face only exists along the platform (sd.platZ): beyond it the bed has its open shoulder
      const pz = sd.platZ || [sd.z0, sd.z1];
      const at = (pr, kind, z) => (kind === 'plat' ? blend(OPEN, PLAT, inRange(z, pz[0], pz[1], 1.5)) : pr);
      const zs = [[sd.z0, 1], [sd.z0 + 1.6, 0]];
      if (sd.neg === 'plat' || sd.pos === 'plat') for (const z of [pz[0] - 1.5, pz[0], pz[1], pz[1] + 1.5]) if (z > sd.z0 + 1.7 && z < sd.z1 - 1.7) zs.push([z, 0]);
      zs.push([sd.z1 - 1.6, 0], [sd.z1, 1]);
      for (const [z, flat] of zs) {
        O.set(sd.x, sd.y, z);
        const a = at(neg, sd.neg, z), b = at(pos, sd.pos, z);
        const kn = sd.neg === 'plat' && a !== PLAT ? 'open' : sd.neg, kp = sd.pos === 'plat' && b !== PLAT ? 'open' : sd.pos;
        section(bal, os, O, X1, UP, X1, sidingS(z), flat ? keep(a, kn) : a, flat ? keep(b, kp) : b, [0.5, 0, 0, 0], sunT, 9.1 + 3.7 * k);
      }
    });
  }

  function rails(mb, prof, isBreak, INCL) {
    const N3 = new THREE.Vector3();
    /** one rail (side = -1 / +1) through a list of frames */
    const rail = (frames, side, tag) => {
      let prev = null;
      for (const f of frames) {
        const cur = [];
        for (let j = 0; j < prof.length; j++) {
          const [gx, py, ngx, ny] = prof[j];
          const gxr = gx - py * INCL, pyr = py + gx * INCL, nxr = ngx - ny * INCL, nyr = ny + ngx * INCL;
          const l = side * RAIL_X - side * gxr;
          P.copy(f.pos).addScaledVector(f.left, l).addScaledVector(f.up, pyr);
          N3.set(0, 0, 0).addScaledVector(f.left, -side * nxr).addScaledVector(f.up, nyr).normalize();
          cur.push(mb.vertex({ position: [P.x, P.y, P.z], normal: [N3.x, N3.y, N3.z], aProf: [gx, py, f.s, side + tag], aTan: [f.tan.x, f.tan.y, f.tan.z] }));
        }
        if (prev) for (let j = 0; j < prof.length - 1; j++) {
          if (isBreak(prof[j], prof[j + 1])) continue;
          if (side > 0) mb.quad(prev[j], cur[j], cur[j + 1], prev[j + 1]); else mb.quad(prev[j], prev[j + 1], cur[j + 1], cur[j]);
        }
        prev = cur;
      }
    };
    // lighter rail section (no crown facet, no foot edge) and every other cross-section: these rails are never
    // seen from closer than a few metres
    const full = prof;
    prof = full.filter((p) => !(Math.abs(Math.abs(p[0]) - 0.022) < 1e-4 || (Math.abs(Math.abs(p[0]) - 0.075) < 1e-4 && p[1] < -0.165)));
    // phones: head and a plain slanted side down to the foot edge (no web, no head corner facet)
    if (level === 0) prof = prof.filter((p) => !(Math.abs(p[0]) < 0.0105 && p[1] < -0.04) && Math.abs(Math.abs(p[0]) - 0.031) > 1e-4);
    const frames = [];
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      if (s < range[0] - 10 || s > range[1] + 10) continue;
      if ((i & 1) && i < stations.length - 1 && stations[i + 1] - stations[i - 1] < 13) continue;
      track.frameAt(s, F);
      leftH.set(F.tan.z, 0, -F.tan.x).normalize();
      frames.push({ pos: F.pos.clone().addScaledVector(leftH, off), left: F.left.clone(), up: F.up.clone(), tan: F.tan.clone(), s });
    }
    rail(frames, -1, 4); rail(frames, 1, 4);
    cfg.sidings.forEach((sd, k) => {
      const fr = [sd.z0 + 2.2, sd.z1 - 2.2].map((z) => ({ pos: new THREE.Vector3(sd.x, sd.y, z), left: X1, up: UP, tan: Z1, s: sidingS(z) }));
      rail(fr, -1, 8 + 3 * k); rail(fr, 1, 8 + 3 * k);
    });
  }

  function sleepers() {
    const M = [], info = [], m4 = new THREE.Matrix4();
    let seed = 40213;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const push = (pos, left, up, tan, stand) => {
      m4.makeBasis(left, up, tan).setPosition(pos);
      for (let i = 0; i < 16; i++) M.push(m4.elements[i]);
      info.push(-1e6, rnd(), stand, 0);                         // never inside the detailed window
    };
    const k0 = Math.ceil(range[0] / SLEEPER_PITCH), k1 = Math.floor(range[1] / SLEEPER_PITCH);
    for (let k = k0; k <= k1; k++) {
      const s = k * SLEEPER_PITCH;
      track.frameAt(s, F);
      leftH.set(F.tan.z, 0, -F.tan.x).normalize();
      O.copy(F.pos).addScaledVector(leftH, off);
      push(O, F.left, F.up, F.tan, 0.45 * platformW(s));
    }
    for (const sd of cfg.sidings) {
      const ka = Math.ceil(sidingS(sd.z0 + 2.4) / SLEEPER_PITCH), kb = Math.floor(sidingS(sd.z1 - 2.4) / SLEEPER_PITCH);
      const sRef = sidingS(sd.z0), zRef = sd.z0;                // the yard is straight: s and z differ by a constant
      for (let k = ka; k <= kb; k++) push(O.set(sd.x, sd.y, zRef + (k * SLEEPER_PITCH - sRef)), X1, UP, Z1, 0.5);
    }
    return { n: info.length / 4, M: new Float32Array(M), info: new Float32Array(info) };
  }

  return { ballast, rails, sleepers };
}

/** Weight helper: 1 inside [a, b] with soft edges. */
export const inRange = (s, a, b, soft) => smooth(a - soft, a, s) * (1 - smooth(b, b + soft, s));
