// Civil engineering: the four-span masonry viaduct over the tidal inlet, the sea wall with its
// stone-pitched slope along the beach run, and the rock armour piled against it.
//
// Everything is modelled in the LEVEL track frame (s along the line, l lateral with + = inland,
// y relative to top of rail), so the structures follow the curve of the line.
import * as THREE from 'three';
import { MeshBuilder, patchMaterial, WORLD_POS_GLSL, smooth, lerp } from './util.js';
import { MASONRY_TILE, MASONRY_COURSES } from './textures.js';
import { makeRng, vnoise2 } from '../../core/noise.js';

const KIND = { wall: 0, soffit: 1, dressed: 2, pitching: 3 };

/** Key dimensions of the viaduct (shared with the overhead line, which stands a mast on the middle pier). */
export function viaductLayout(world) {
  const b = world.bridge;
  const sA = b.s0 + 0.5, sB = b.s1 - 0.5;                 // abutment faces
  const N = 4, PIER = 2.0;
  const span = (sB - sA - (N - 1) * PIER) / N;
  const spans = [], piers = [];
  for (let i = 0; i < N; i++) {
    const s0 = sA + i * (span + PIER);
    spans.push([s0, s0 + span]);
    if (i < N - 1) piers.push(s0 + span + PIER / 2);
  }
  const springY = -4.3, crownY = -1.45;                   // intrados, relative to top of rail
  const rise = crownY - springY, c = span / 2;
  return {
    a: b.s0 - 7, b: b.s1 + 3, sA, sB, spans, piers, span, pierWidth: PIER, springY, crownY,
    radius: (rise * rise + c * c) / (2 * rise), ring: 0.6,
    halfWidth: 3.07,                                       // outer face of the spandrel walls / parapets
    innerHalf: 2.62,                                       // inner face of the parapets
    parapetTop: 0.98,
  };
}

export function buildStructures(ctx, tex, opts) {
  const { world, GLSL, quality } = ctx;
  const track = world.track;
  const level = quality.level;
  const group = new THREE.Group(); group.name = 'structures';
  const V = viaductLayout(world);
  const HW = V.halfWidth, railY0 = world.bridge.deckY;

  // ---- frame helpers -----------------------------------------------------------------------------
  const P = new THREE.Vector3(), T = new THREE.Vector3();
  const _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  /** world position of (s, l, y) in the level track frame */
  const W = (s, l, y) => {
    track.pointAt(s, P); track.tangentAt(s, T);
    const h = Math.hypot(T.x, T.z);
    return [P.x + (T.z / h) * l, P.y + y, P.z - (T.x / h) * l];
  };
  const leftAt = (s) => { track.tangentAt(s, T); const h = Math.hypot(T.x, T.z); return [T.z / h, 0, -T.x / h]; };
  const tanAt = (s) => { track.tangentAt(s, T); const h = Math.hypot(T.x, T.z); return [T.x / h, 0, T.z / h]; };
  const groundAt = (s, l) => { const p = W(s, l, 0); return world.height(p[0], p[2]); };

  const mb = new MeshBuilder({ position: 3, normal: 3, uv: 2, aKind: 1, aBase: 1 });
  /** Flat quad wound so that its normal points along `out`. corners: [x,y,z] x4, uvs x4. */
  const quad = (p, uvs, out, kind, base) => {
    _a.set(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]);
    _b.set(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]);
    _n.crossVectors(_a, _b);
    if (_n.lengthSq() < 1e-12) {
      _a.set(p[3][0] - p[2][0], p[3][1] - p[2][1], p[3][2] - p[2][2]); _b.set(p[1][0] - p[2][0], p[1][1] - p[2][1], p[1][2] - p[2][2]);
      _n.crossVectors(_a, _b);
    }
    _n.normalize();
    const flip = _n.x * out[0] + _n.y * out[1] + _n.z * out[2] < 0;
    if (flip) _n.negate();
    const n = [_n.x, _n.y, _n.z], id = [];
    for (let i = 0; i < 4; i++) id.push(mb.vertex({ position: p[i], normal: n, uv: uvs[i], aKind: kind, aBase: typeof base === 'number' ? base : base[i] }));
    if (flip) mb.quad(id[3], id[2], id[1], id[0]); else mb.quad(id[0], id[1], id[2], id[3]);
  };
  const MT = MASONRY_TILE;
  /** Quad in a plane of constant l (a wall face): corners given as [s, y]. */
  const wallQuad = (l, c, out, kind, base, uoff = 0) =>
    quad(c.map(([s, y]) => W(s, l, y)), c.map(([s, y]) => [s / MT + uoff, y / MT]), out, kind, base);
  /** Quad in a plane of constant s (a cross face): corners given as [l, y]. */
  const crossQuad = (s, c, out, kind, base) =>
    quad(c.map(([l, y]) => W(s, l, y)), c.map(([l, y]) => [l / MT + 0.37, y / MT]), out, kind, base);
  /** Box between s0..s1, l0..l1, y0..y1; faces = subset of 'sSlLyY' (lower case = min side). */
  const box = (s0, s1, l0, l1, y0, y1, faces, kind, base) => {
    const sm = (s0 + s1) / 2, tl = leftAt(sm), tt = tanAt(sm);
    if (faces.includes('l')) wallQuad(l0, [[s0, y0], [s1, y0], [s1, y1], [s0, y1]], tl.map((v) => -v), kind, base);
    if (faces.includes('L')) wallQuad(l1, [[s0, y0], [s1, y0], [s1, y1], [s0, y1]], tl, kind, base);
    if (faces.includes('s')) crossQuad(s0, [[l0, y0], [l1, y0], [l1, y1], [l0, y1]], tt.map((v) => -v), kind, base);
    if (faces.includes('S')) crossQuad(s1, [[l0, y0], [l1, y0], [l1, y1], [l0, y1]], tt, kind, base);
    for (const [f, y, o] of [['y', y0, -1], ['Y', y1, 1]]) {
      if (!faces.includes(f)) continue;
      quad([W(s0, l0, y), W(s1, l0, y), W(s1, l1, y), W(s0, l1, y)], [[s0 / MT, l0 / MT], [s1 / MT, l0 / MT], [s1 / MT, l1 / MT], [s0 / MT, l1 / MT]], [0, o, 0], kind, base);
    }
  };

  // =================================================================================================
  // Viaduct
  // =================================================================================================
  const R = V.radius, RT = V.ring, half = V.span / 2, theta0 = Math.asin(half / R);
  const spanOf = (s) => V.spans.find(([s0, s1]) => s >= s0 - 1e-6 && s <= s1 + 1e-6);
  const intrados = (s, sp) => { const d = s - (sp[0] + sp[1]) / 2; return V.crownY - R + Math.sqrt(Math.max(0, R * R - d * d)); };
  const DEEP = -9.5;                                         // bottom of everything: below the channel bed
  // ground line used for tide marks and damp bases (sea level where the ground is under water)
  const baseY = (s, side) => Math.max(0, groundAt(s, side * (HW + 0.4)));

  // s grid: fine in the arches, coarser along the wing walls, with all the break points
  const grid = new Set([V.a, V.b, V.sA, V.sB]);
  const NSEG = level === 0 ? 8 : 12;
  for (const [s0, s1] of V.spans) for (let i = 0; i <= NSEG; i++) grid.add(lerp(s0, s1, i / NSEG));
  for (const p of V.piers) grid.add(p);
  for (let i = 1; i < 4; i++) { grid.add(lerp(V.a, V.sA, i / 4)); }
  grid.add((V.sB + V.b) / 2);
  const S = [...grid].sort((x, y) => x - y).filter((s, i, arr) => i === 0 || s - arr[i - 1] > 1e-4);

  const PAR_Y = 0.86;                                        // underside of the coping
  for (const side of [-1, 1]) {
    const out = (s) => leftAt(s).map((v) => v * side);
    for (let i = 0; i < S.length - 1; i++) {
      const s0 = S[i], s1 = S[i + 1], sm = (s0 + s1) / 2, o = out(sm);
      const sp = spanOf(sm);
      const b0 = sp ? intrados(s0, sp) : DEEP, b1 = sp ? intrados(s1, sp) : DEEP;
      const base = [baseY(s0, side), baseY(s1, side), baseY(s1, side), baseY(s0, side)];
      // spandrel wall / pier side / parapet outer face in one piece
      wallQuad(side * HW, [[s0, b0], [s1, b1], [s1, PAR_Y], [s0, PAR_Y]], o, KIND.wall, base);
      // string course at deck level
      const c = (l, y) => [W(s0, side * (HW + l), y), W(s1, side * (HW + l), y)];
      const strip = (A, B, outv, vy) => quad([A[0], A[1], B[1], B[0]], [[s0 / MT, vy], [s1 / MT, vy], [s1 / MT, vy + 0.06], [s0 / MT, vy + 0.06]], outv, KIND.dressed, base);
      strip(c(0, -0.52), c(0.10, -0.52), [0, -1, 0], 0.02);
      strip(c(0.10, -0.52), c(0.10, -0.36), o, 0.03);
      strip(c(0.10, -0.36), c(0, -0.30), [o[0] * 0.5, 0.86, o[2] * 0.5], 0.04);
      // parapet: inner face and coping
      wallQuad(side * V.innerHalf, [[s0, -0.3], [s1, -0.3], [s1, PAR_Y], [s0, PAR_Y]], o.map((v) => -v), KIND.wall, base, 0.21);
      const k = (l, y) => [W(s0, side * l, y), W(s1, side * l, y)];
      const TOP = V.parapetTop, LI = V.innerHalf - 0.06, LO = HW + 0.08;
      strip(k(LI, PAR_Y), k(LI, TOP), o.map((v) => -v), 0.03);
      strip(k(LI, TOP), k(LO, TOP), [0, 1, 0], 0.035);
      strip(k(LO, TOP), k(LO, PAR_Y), o, 0.03);
      strip(k(LO, PAR_Y), k(HW, PAR_Y), [0, -1, 0], 0.03);
      strip(k(LI, PAR_Y), k(V.innerHalf, PAR_Y), [0, -1, 0], 0.03);
    }
    // voussoir rings, standing a little proud of the spandrels
    const PROUD = 0.035, lr = side * (HW + PROUD);
    for (const sp of V.spans) {
      const sc = (sp[0] + sp[1]) / 2, yc = V.crownY - R;
      for (let i = 0; i < NSEG; i++) {
        const t0 = lerp(-theta0, theta0, i / NSEG), t1 = lerp(-theta0, theta0, (i + 1) / NSEG);
        const pt = (t, r) => [sc + r * Math.sin(t), yc + r * Math.cos(t)];
        const i0 = pt(t0, R), i1 = pt(t1, R), o0 = pt(t0, R + RT), o1 = pt(t1, R + RT);
        const o = out((i0[0] + i1[0]) / 2), base = baseY(sc, side);
        const u0 = t0 * (R + RT / 2) / 1.3, u1 = t1 * (R + RT / 2) / 1.3, vv = 1 / MASONRY_COURSES;
        quad([W(i0[0], lr, i0[1]), W(i1[0], lr, i1[1]), W(o1[0], lr, o1[1]), W(o0[0], lr, o0[1])], [[u0, 0], [u1, 0], [u1, vv], [u0, vv]], o, KIND.dressed, base);
        // the lip along the extrados
        const tm = (t0 + t1) / 2, tl = tanAt(sc);
        quad([W(o0[0], side * HW, o0[1]), W(o1[0], side * HW, o1[1]), W(o1[0], lr, o1[1]), W(o0[0], lr, o0[1])], [[u0, 0.5], [u1, 0.5], [u1, 0.51], [u0, 0.51]],
          [tl[0] * Math.sin(tm), Math.cos(tm), tl[2] * Math.sin(tm)], KIND.dressed, base);
      }
    }
  }
  // arch soffits (the stone courses run across the bridge)
  for (const sp of V.spans) {
    const sc = (sp[0] + sp[1]) / 2, yc = V.crownY - R, le = HW + 0.035;
    for (let i = 0; i < NSEG; i++) {
      const t0 = lerp(-theta0, theta0, i / NSEG), t1 = lerp(-theta0, theta0, (i + 1) / NSEG);
      const sa = sc + R * Math.sin(t0), ya = yc + R * Math.cos(t0), sb = sc + R * Math.sin(t1), yb = yc + R * Math.cos(t1);
      quad([W(sa, -le, ya), W(sa, le, ya), W(sb, le, yb), W(sb, -le, yb)], [[-le / MT, t0 * R / MT], [le / MT, t0 * R / MT], [le / MT, t1 * R / MT], [-le / MT, t1 * R / MT]],
        [0, -1, 0], KIND.soffit, 0);
    }
    // pier / abutment faces below the springing
    for (const [s, dir] of [[sp[0], 1], [sp[1], -1]]) {
      const base = Math.max(0, groundAt(s + dir * 0.5, 0));
      crossQuad(s, [[-HW, DEEP], [HW, DEEP], [HW, V.springY], [-HW, V.springY]], tanAt(s).map((v) => v * dir), KIND.wall, base);
    }
  }
  // piers: pointed cutwaters with weathered caps, pilasters rising to the parapet
  const CW = 1.45, capY = V.springY + 0.35, apexY = V.springY + 1.5, pw = V.pierWidth / 2;
  const pilaster = (sc, w, y0) => {
    for (const side of [-1, 1]) {
      const l0 = side > 0 ? HW : -(HW + 0.14), l1 = side > 0 ? HW + 0.14 : -HW;
      box(sc - w / 2, sc + w / 2, l0, l1, y0, PAR_Y + 0.001, (side > 0 ? 'L' : 'l') + 'sSY', KIND.wall, baseY(sc, side));
    }
  };
  for (const pc of V.piers) {
    for (const side of [-1, 1]) {
      const A = [pc - pw, side * HW], B = [pc + pw, side * HW], C = [pc, side * (HW + CW)];
      const tl = leftAt(pc), tt = tanAt(pc);
      const nrm = (sgn) => [tl[0] * side * 0.57 + tt[0] * sgn * 0.82, 0, tl[2] * side * 0.57 + tt[2] * sgn * 0.82];
      for (const [E, sgn] of [[A, -1], [B, 1]]) {
        const d = Math.hypot(C[0] - E[0], C[1] - E[1]);
        quad([W(E[0], E[1], DEEP), W(C[0], C[1], DEEP), W(C[0], C[1], capY), W(E[0], E[1], capY)],
          [[0, DEEP / MT], [d / MT, DEEP / MT], [d / MT, capY / MT], [0, capY / MT]], nrm(sgn), KIND.wall, 0);
        // sloping cap: a half pyramid leaning against the pier
        const apex = W(pc, side * HW, apexY), n = nrm(sgn);
        quad([W(E[0], E[1], capY), W(C[0], C[1], capY), apex, apex], [[0, 0.02], [d / MT, 0.02], [d / 2 / MT, 0.1], [d / 2 / MT, 0.1]], [n[0], 1.2, n[2]], KIND.dressed, 0);
      }
    }
    pilaster(pc, 1.3, apexY - 0.25);
  }
  pilaster(V.sA - 0.95, 1.9, DEEP); pilaster(V.sB + 0.95, 1.9, DEEP);
  // end piers closing the parapets and wing walls
  for (const [s, dir] of [[V.a, -1], [V.b, 1]]) {
    for (const side of [-1, 1]) {
      const l0 = side > 0 ? V.innerHalf - 0.12 : -(HW + 0.16), l1 = side > 0 ? HW + 0.16 : -(V.innerHalf - 0.12);
      const s0 = dir < 0 ? s - 0.95 : s - 0.05, s1 = dir < 0 ? s + 0.05 : s + 0.95;
      box(s0, s1, l0, l1, -4.5, V.parapetTop + 0.1, 'sSlL', KIND.wall, baseY(s, side));
      box(s0 - 0.05, s1 + 0.05, l0 - 0.05, l1 + 0.05, V.parapetTop + 0.1, V.parapetTop + 0.24, 'sSlLyY', KIND.dressed, baseY(s, side));
    }
  }
  // stone corbel carrying the overhead-line mast on the middle pier (sea side)
  {
    const pc = opts.pierS, l0 = -(HW + 0.62), l1 = -HW, top = opts.mastBaseY - 0.003;
    box(pc - 0.36, pc + 0.36, l0, l1, top - 0.34, top, 'sSlY', KIND.dressed, 0);
    box(pc - 0.27, pc + 0.27, l0 + 0.2, l1, top - 0.68, top - 0.34, 'sSly', KIND.dressed, 0);
    box(pc - 0.2, pc + 0.2, l0 + 0.4, l1, top - 1.0, top - 0.68, 'sSly', KIND.dressed, 0);
  }

  // =================================================================================================
  // Sea wall along the beach run (sea side), dying into the viaduct's wing wall
  // =================================================================================================
  const wall = { s0: track.sAtZ(opts.seaWallZ0), s1: V.a - 0.2 };
  const wallFace = (s) => lerp(-7.3, -4.45, smooth(wall.s1 - 10, wall.s1, s));          // l of the wall face
  const wallTop = (s) => lerp(-1.85, -0.98, smooth(wall.s1 - 10, wall.s1, s)) - 1.6 * (1 - smooth(wall.s0, wall.s0 + 18, s));
  {
    const n = Math.ceil((wall.s1 - wall.s0) / (level === 0 ? 4 : 2.5));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const s = lerp(wall.s0, wall.s1, i / n);
      const lf = wallFace(s), top = wallTop(s);
      const lBack = lf + 0.62, lUp = Math.max(lBack + 0.05, Math.min(lf + 2.8, -4.5));
      const ground = groundAt(s, lf - 0.6);
      const yUp = Math.min(groundAt(s, lUp) - railY0 + 0.04, -0.77);
      const sec = {
        s, base: ground,
        up: W(s, lUp, Math.max(yUp, top)), back: W(s, lBack, top), front: W(s, lf - 0.07, top), frontLo: W(s, lf - 0.07, top - 0.17),
        face: W(s, lf, top - 0.17), foot: W(s, lf, Math.min(ground - railY0 - 1.0, top - 0.4)),
        dUp: Math.hypot(lUp - lBack, Math.max(yUp, top) - top), top, footY: Math.min(ground - railY0 - 1.0, top - 0.4),
      };
      if (prev) {
        const a = prev, b = sec, o = leftAt((a.s + b.s) / 2).map((v) => -v), base = [a.base, b.base, b.base, a.base];
        const ua = a.s / MT, ub = b.s / MT;
        quad([a.back, b.back, b.up, a.up], [[a.s / 2.2, 0], [b.s / 2.2, 0], [b.s / 2.2, b.dUp / 2.2], [a.s / 2.2, a.dUp / 2.2]], [0, 1, 0], KIND.pitching, base);
        quad([a.front, b.front, b.back, a.back], [[ua, 0.02], [ub, 0.02], [ub, 0.1], [ua, 0.1]], [0, 1, 0], KIND.dressed, base);
        quad([a.frontLo, b.frontLo, b.front, a.front], [[ua, 0.02], [ub, 0.02], [ub, 0.07], [ua, 0.07]], o, KIND.dressed, base);
        quad([a.face, b.face, b.frontLo, a.frontLo], [[ua, 0.02], [ub, 0.02], [ub, 0.03], [ua, 0.03]], [0, -1, 0], KIND.dressed, base);
        quad([a.foot, b.foot, b.face, a.face], [[ua, a.footY / MT], [ub, b.footY / MT], [ub, (b.top - 0.17) / MT], [ua, (a.top - 0.17) / MT]], o, KIND.wall, base);
      }
      prev = sec;
    }
  }

  // ---- masonry material -------------------------------------------------------------------------------
  const masonryMat = patchMaterial(new THREE.MeshStandardMaterial({
    map: tex.masonry.map, normalMap: tex.masonry.normalMap, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.9, metalness: 0,
  }), 'bl-masonry', {
    vPars: /* glsl */`
      attribute float aKind; attribute float aBase;
      varying float vMsKind; varying float vMsBase; varying vec3 vMsWorld;`,
    vEnd: /* glsl */`
      vMsKind = aKind; vMsBase = aBase;
      ${WORLD_POS_GLSL}
      vMsWorld = blW4.xyz;`,
    fPars: /* glsl */`
      ${GLSL.common}
      varying float vMsKind; varying float vMsBase; varying vec3 vMsWorld;`,
    fColor: /* glsl */`
      float msAlong = dot(vMsWorld.xz, vec2(0.34, 0.94));
      float msY = vMsWorld.y;
      float msN = blNoise(vec2(msAlong * 0.45, msY * 0.6) + 3.0);
      float msM = blFbm3(vec2(msAlong * 0.9 + vMsWorld.x * 0.3, msY * 0.8));
      float msDressed = step(1.5, vMsKind) * step(vMsKind, 2.5);
      float msSoffit = step(0.5, vMsKind) * step(vMsKind, 1.5);
      float msPitch = step(2.5, vMsKind);
      vec3 msC = diffuseColor.rgb * (0.68 + 0.58 * msM);
      // dressed stone (copings, string course, voussoirs) is a paler, finer limestone
      msC = mix(msC, mix(msC, vec3(dot(msC, vec3(0.36))), 0.3) * 1.16, msDressed);
      // lichen and soot: blotches of ochre and grey-black, more of them high up and on horizontal ledges
      float msL = smoothstep(0.58, 0.80, blFbm3(vec2(msAlong * 2.3, msY * 2.3 + vMsWorld.x)));
      msC = mix(msC, msC * vec3(0.52, 0.50, 0.44), msL * 0.55);
      // rain streaks: dark vertical runs below the copings and the string course
      float msStreak = smoothstep(0.42, 0.78, blNoise(vec2(msAlong * 3.1, msY * 0.22 + 1.7)));
      float msStreak2 = smoothstep(0.55, 0.85, blNoise(vec2(msAlong * 9.0 + 4.0, msY * 0.5)));
      float msRun = (1.0 - msDressed) * (1.0 - msPitch) * (1.0 - msSoffit);
      msC *= mix(1.0, 0.46, max(msStreak, msStreak2 * 0.7) * msRun);
      // orange-yellow maritime lichen on the dressed stone of copings and caps
      float msYl = smoothstep(0.60, 0.78, blNoise(vMsWorld.xz * 2.7 + msY * 3.1)) * msDressed;
      msC = mix(msC, vec3(0.40, 0.27, 0.05), msYl * 0.4);
      // soffits: permanently damp, sooty, with pale lime leaching out of the joints
      msC *= mix(1.0, 0.66, msSoffit);
      float msLime = smoothstep(0.62, 0.9, blNoise(vec2(vMsWorld.x * 0.9 + msAlong * 6.0, msAlong * 0.7))) * (1.0 - sampledDiffuseColor.a * 0.6);
      msC = mix(msC, vec3(0.50, 0.49, 0.45), msSoffit * msLime * 0.5);
      // stone pitching behind the sea wall: rougher, sand in the joints
      float msDrift = smoothstep(0.35, 0.75, blFbm3(vMsWorld.xz * 0.8) + 0.25 * (1.0 - sampledDiffuseColor.a));
      vec3 msSandC = vec3(0.56, 0.46, 0.33) * (0.9 + 0.2 * msN);
      msC = mix(msC, mix(msSandC, msC * 0.92, sampledDiffuseColor.a * (1.0 - 0.85 * msDrift)), msPitch);
      // tide marks: wet and dark with green weed up to high water, a pale salt band above it
      float msH = msY - vMsBase + (msN - 0.5) * 0.5;
      float msWet = 1.0 - smoothstep(0.55, 1.25, msH);
      float msWeed = (1.0 - smoothstep(0.25, 1.0, msH)) * (0.5 + 0.5 * msM);
      float msSalt = smoothstep(0.9, 1.3, msH) * (1.0 - smoothstep(1.4, 2.3, msH));
      msC = mix(msC, msC * vec3(0.42, 0.40, 0.36), msWet * 0.85);
      msC = mix(msC, vec3(0.060, 0.085, 0.035) * (0.6 + 0.8 * msM), msWeed * 0.7);
      msC = mix(msC, msC * 1.12 + 0.02, msSalt * 0.35 * (1.0 - msPitch));
      diffuseColor.rgb = msC;`,
    fPbr: /* glsl */`
      roughnessFactor = mix(roughnessFactor, 0.32, msWet * 0.8);`,
  });
  const masonry = new THREE.Mesh(mb.build(), masonryMat);
  masonry.name = 'viaduct+seawall'; masonry.castShadow = true; masonry.receiveShadow = true;
  group.add(masonry);

  // =================================================================================================
  // Rock armour: quarried blocks tipped against the toe of the sea wall
  // =================================================================================================
  {
    const rng = makeRng(4711);
    const src = new THREE.IcosahedronGeometry(1, level === 0 ? 0 : 1);
    const pos = src.attributes.position, v = new THREE.Vector3();
    // angular lumps: noisy radius, then a few random cleavage planes
    const planes = [];
    for (let i = 0; i < 5; i++) planes.push({ n: new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(), d: 0.62 + 0.22 * rng() });
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const r = 0.82 + 0.42 * vnoise2(v.x * 1.9 + v.z * 2.3 + 5, v.y * 2.1 - v.z * 1.3 + 9, 77);
      v.multiplyScalar(r);
      for (const pl of planes) { const d = v.dot(pl.n) - pl.d; if (d > 0) v.addScaledVector(pl.n, -d); }
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    src.computeVertexNormals();                               // non-indexed: flat facets
    const rows = level === 0 ? [[0.75, 1.9], [1.9, 2.6]] : [[0.7, 1.25], [1.7, 1.55], [2.8, 2.3]];
    const items = [];
    for (const [dl, pitch] of rows) {
      for (let s = wall.s0 + 22 + rng() * pitch; s < wall.s1 - 7; s += pitch * (0.75 + 0.5 * rng())) {
        const r = (0.48 + 0.42 * rng() * rng()) * (dl > 2.5 ? 0.8 : 1) * (level === 0 ? 1.2 : 1);
        const l = wallFace(s) - dl - (rng() - 0.5) * 0.7;
        const p = W(s, l, 0);
        const g = world.height(p[0], p[2]);
        if (g < 0.2) continue;
        items.push({ x: p[0], y: g + r * (0.12 + 0.3 * rng()), z: p[2], r });
      }
    }
    const rockMat = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 }), 'bl-armour', {
      vPars: /* glsl */`varying vec3 vArWorld; varying vec3 vArLocal;`,
      vEnd: /* glsl */`
        vArLocal = position;
        ${WORLD_POS_GLSL}
        vArWorld = blW4.xyz;`,
      fPars: /* glsl */`
        ${GLSL.common}
        varying vec3 vArWorld; varying vec3 vArLocal;`,
      fColor: /* glsl */`
        float arN = blFbm3(vArWorld.xz * 2.1 + vArWorld.y * 1.7);
        float arF = blNoise(vArWorld.xy * 23.0 + vArWorld.z * 17.0);
        vec3 arC = diffuseColor.rgb * (0.66 + 0.55 * arN) * (0.88 + 0.24 * arF);
        // dark lichen in blotches, wind-blown sand banked up around the lower half
        arC = mix(arC, arC * vec3(0.45, 0.44, 0.40), smoothstep(0.55, 0.75, blNoise(vArWorld.zy * 3.3 + vArWorld.x * 2.0)) * 0.6);
        float arSand = (1.0 - smoothstep(-0.55, 0.05, vArLocal.y + (arN - 0.5) * 0.5));
        arC = mix(arC, vec3(0.56, 0.46, 0.33) * (0.85 + 0.3 * arF), arSand * 0.8);
        diffuseColor.rgb = arC;`,
    });
    const rocks = new THREE.InstancedMesh(src, rockMat, items.length);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), col = new THREE.Color();
    items.forEach((it, i) => {
      e.set((rng() - 0.5) * 0.9, rng() * Math.PI * 2, (rng() - 0.5) * 0.9);
      q.setFromEuler(e);
      sc.set(it.r * (0.95 + 0.5 * rng()), it.r * (0.6 + 0.3 * rng()), it.r * (0.85 + 0.4 * rng()));
      M.compose(v.set(it.x, it.y, it.z), q, sc);
      rocks.setMatrixAt(i, M);
      const t = rng(), w = rng();
      col.setRGB(lerp(0.33, 0.47, t) * (1 + 0.08 * w), lerp(0.31, 0.43, t), lerp(0.275, 0.365, t) * (1 - 0.06 * w));
      rocks.setColorAt(i, col);
    });
    rocks.instanceMatrix.needsUpdate = true; rocks.instanceColor.needsUpdate = true;
    rocks.computeBoundingSphere();
    rocks.name = 'rock-armour'; rocks.castShadow = level >= 1; rocks.receiveShadow = true;
    group.add(rocks);
  }

  return { group, layout: V, seaWall: { ...wall, faceAt: wallFace, topAt: wallTop } };
}
