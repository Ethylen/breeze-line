// Léman route: the double-track masonry viaduct over the mouth of the Aubonne (world.bridge).
//
// Same construction as the coast viaduct (structures.js) - segmental arches with dressed voussoir rings, pointed
// cutwaters, pilasters, string course, parapets with copings - but the deck carries both main tracks, so the
// structure is asymmetric about our centre line: it runs from `lo` (outer face on the -X side, beyond the second
// track) to `hi` (outer face on the lake side). No sea wall, no rock armour, no tide: the water is a lake.
//
// Level track frame throughout: s along the line, l lateral (+ = lake side), y relative to top of rail.
import * as THREE from 'three';
import { MeshBuilder, patchMaterial, WORLD_POS_GLSL, lerp } from './util.js';
import { MASONRY_TILE, MASONRY_COURSES } from './textures.js';

const KIND = { wall: 0, soffit: 1, dressed: 2 };

/** Key dimensions (shared with the permanent way, the overhead line and the lineside equipment). */
export function lemanViaductLayout(world) {
  const b = world.bridge, off = world.secondTrack ? world.secondTrack.offset : 0;
  const sA = b.s0 + 0.5, sB = b.s1 - 0.5;
  const N = 4, PIER = 2.2;
  const span = (sB - sA - (N - 1) * PIER) / N;
  const spans = [], piers = [];
  for (let i = 0; i < N; i++) {
    const s0 = sA + i * (span + PIER);
    spans.push([s0, s0 + span]);
    if (i < N - 1) piers.push(s0 + span + PIER / 2);
  }
  const springY = -5.5, crownY = -1.5;
  const rise = crownY - springY, c = span / 2;
  const HALF = 3.07, WALL = 0.45;
  return {
    a: b.s0 - 7, b: b.s1 + 3, sA, sB, spans, piers, span, pierWidth: PIER, springY, crownY,
    radius: (rise * rise + c * c) / (2 * rise), ring: 0.62,
    lo: Math.min(0, off) - HALF, hi: Math.max(0, off) + HALF,          // outer faces
    wall: WALL, parapetTop: 0.98, deep: -13.0,
    mastL: Math.min(0, off) - 3.36,                                     // the mast on the middle pier stands outside the parapet
  };
}

export function buildLemanViaduct(ctx, tex, opts) {
  const { world, GLSL, quality } = ctx;
  const track = world.track, level = quality.level;
  const group = new THREE.Group(); group.name = 'structures';
  const V = lemanViaductLayout(world);
  const edge = (side) => (side < 0 ? V.lo : V.hi);
  const inner = (side) => edge(side) - side * V.wall;

  const P = new THREE.Vector3(), T = new THREE.Vector3();
  const _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const W = (s, l, y) => {
    track.pointAt(s, P); track.tangentAt(s, T);
    const h = Math.hypot(T.x, T.z);
    return [P.x + (T.z / h) * l, P.y + y, P.z - (T.x / h) * l];
  };
  const leftAt = (s) => { track.tangentAt(s, T); const h = Math.hypot(T.x, T.z); return [T.z / h, 0, -T.x / h]; };
  const tanAt = (s) => { track.tangentAt(s, T); const h = Math.hypot(T.x, T.z); return [T.x / h, 0, T.z / h]; };
  const groundAt = (s, l) => { const p = W(s, l, 0); return world.height(p[0], p[2]); };

  const mb = new MeshBuilder({ position: 3, normal: 3, uv: 2, aKind: 1, aBase: 1 });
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
  const wallQuad = (l, c, out, kind, base, uoff = 0) =>
    quad(c.map(([s, y]) => W(s, l, y)), c.map(([s, y]) => [s / MT + uoff, y / MT]), out, kind, base);
  const crossQuad = (s, c, out, kind, base) =>
    quad(c.map(([l, y]) => W(s, l, y)), c.map(([l, y]) => [l / MT + 0.37, y / MT]), out, kind, base);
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

  const R = V.radius, RT = V.ring, half = V.span / 2, theta0 = Math.asin(Math.min(1, half / R));
  const spanOf = (s) => V.spans.find(([s0, s1]) => s >= s0 - 1e-6 && s <= s1 + 1e-6);
  const intrados = (s, sp) => { const d = s - (sp[0] + sp[1]) / 2; return V.crownY - R + Math.sqrt(Math.max(0, R * R - d * d)); };
  const DEEP = V.deep;
  // waterline / ground line (absolute y) used for the damp band at the foot of the masonry
  const baseY = (s, side) => Math.max(0, groundAt(s, edge(side) + side * 0.4));

  const grid = new Set([V.a, V.b, V.sA, V.sB]);
  const NSEG = level === 0 ? 8 : 14;
  for (const [s0, s1] of V.spans) for (let i = 0; i <= NSEG; i++) {
    // even steps in angle: the haunches of these deep arches are steep
    const t = lerp(-theta0, theta0, i / NSEG);
    grid.add((s0 + s1) / 2 + R * Math.sin(t));
  }
  for (const p of V.piers) grid.add(p);
  for (let i = 1; i < 4; i++) grid.add(lerp(V.a, V.sA, i / 4));
  grid.add((V.sB + V.b) / 2);
  const S = [...grid].sort((x, y) => x - y).filter((s, i, arr) => i === 0 || s - arr[i - 1] > 1e-4);

  const PAR_Y = 0.86;
  for (const side of [-1, 1]) {
    const E = edge(side), IN = inner(side);
    const out = (s) => leftAt(s).map((v) => v * side);
    for (let i = 0; i < S.length - 1; i++) {
      const s0 = S[i], s1 = S[i + 1], sm = (s0 + s1) / 2, o = out(sm);
      const sp = spanOf(sm);
      const b0 = sp ? intrados(s0, sp) : DEEP, b1 = sp ? intrados(s1, sp) : DEEP;
      const base = [baseY(s0, side), baseY(s1, side), baseY(s1, side), baseY(s0, side)];
      wallQuad(E, [[s0, b0], [s1, b1], [s1, PAR_Y], [s0, PAR_Y]], o, KIND.wall, base);
      // string course at deck level
      const c = (l, y) => [W(s0, E + side * l, y), W(s1, E + side * l, y)];
      const strip = (A, B, outv, vy) => quad([A[0], A[1], B[1], B[0]], [[s0 / MT, vy], [s1 / MT, vy], [s1 / MT, vy + 0.06], [s0 / MT, vy + 0.06]], outv, KIND.dressed, base);
      strip(c(0, -0.56), c(0.12, -0.56), [0, -1, 0], 0.02);
      strip(c(0.12, -0.56), c(0.12, -0.36), o, 0.03);
      strip(c(0.12, -0.36), c(0, -0.29), [o[0] * 0.5, 0.86, o[2] * 0.5], 0.04);
      // parapet: inner face and coping
      wallQuad(IN, [[s0, -0.3], [s1, -0.3], [s1, PAR_Y], [s0, PAR_Y]], o.map((v) => -v), KIND.wall, base, 0.21);
      const k = (l, y) => [W(s0, l, y), W(s1, l, y)];
      const TOP = V.parapetTop, LI = IN - side * 0.06, LO = E + side * 0.08;
      strip(k(LI, PAR_Y), k(LI, TOP), o.map((v) => -v), 0.03);
      strip(k(LI, TOP), k(LO, TOP), [0, 1, 0], 0.035);
      strip(k(LO, TOP), k(LO, PAR_Y), o, 0.03);
      strip(k(LO, PAR_Y), k(E, PAR_Y), [0, -1, 0], 0.03);
      strip(k(LI, PAR_Y), k(IN, PAR_Y), [0, -1, 0], 0.03);
    }
    // voussoir rings, standing a little proud of the spandrels
    const PROUD = 0.04, lr = E + side * PROUD;
    for (const sp of V.spans) {
      const sc = (sp[0] + sp[1]) / 2, yc = V.crownY - R;
      for (let i = 0; i < NSEG; i++) {
        const t0 = lerp(-theta0, theta0, i / NSEG), t1 = lerp(-theta0, theta0, (i + 1) / NSEG);
        const pt = (t, r) => [sc + r * Math.sin(t), yc + r * Math.cos(t)];
        const i0 = pt(t0, R), i1 = pt(t1, R), o0 = pt(t0, R + RT), o1 = pt(t1, R + RT);
        const o = out((i0[0] + i1[0]) / 2), base = baseY(sc, side);
        const u0 = t0 * (R + RT / 2) / 1.3, u1 = t1 * (R + RT / 2) / 1.3, vv = 1 / MASONRY_COURSES;
        quad([W(i0[0], lr, i0[1]), W(i1[0], lr, i1[1]), W(o1[0], lr, o1[1]), W(o0[0], lr, o0[1])], [[u0, 0], [u1, 0], [u1, vv], [u0, vv]], o, KIND.dressed, base);
        const tm = (t0 + t1) / 2, tl = tanAt(sc);
        quad([W(o0[0], E, o0[1]), W(o1[0], E, o1[1]), W(o1[0], lr, o1[1]), W(o0[0], lr, o0[1])], [[u0, 0.5], [u1, 0.5], [u1, 0.51], [u0, 0.51]],
          [tl[0] * Math.sin(tm), Math.cos(tm), tl[2] * Math.sin(tm)], KIND.dressed, base);
      }
    }
  }
  // corbel table under the string course and a projecting keystone on every arch (left out on phones)
  if (level >= 1) for (const side of [-1, 1]) {
    const E = edge(side), f = (side > 0 ? 'L' : 'l') + 'sSy';
    const lA = side > 0 ? E : E - 0.085, lB = side > 0 ? E + 0.085 : E;
    const n = Math.round((V.b - V.a - 2.4) / 0.72), d = (V.b - V.a - 2.4) / n;
    for (let i = 0; i <= n; i++) {
      const sc = V.a + 1.2 + i * d;
      if (V.piers.some((p) => Math.abs(p - sc) < 0.85) || Math.abs(sc - (V.sA - 0.95)) < 1.1 || Math.abs(sc - (V.sB + 0.95)) < 1.1) continue;   // pilasters
      box(sc - 0.11, sc + 0.11, lA, lB, -0.77, -0.56, f, KIND.dressed, baseY(sc, side));
    }
    const kA = side > 0 ? E : E - 0.1, kB = side > 0 ? E + 0.1 : E;
    for (const sp of V.spans) {
      const sc = (sp[0] + sp[1]) / 2;
      box(sc - 0.2, sc + 0.2, kA, kB, V.crownY - 0.06, V.crownY + V.ring + 0.12, (side > 0 ? 'L' : 'l') + 'sSyY', KIND.dressed, baseY(sc, side));
    }
  }
  // arch soffits (the stone courses run across the bridge)
  const LA = V.lo - 0.04, LB = V.hi + 0.04;
  for (const sp of V.spans) {
    const sc = (sp[0] + sp[1]) / 2, yc = V.crownY - R;
    for (let i = 0; i < NSEG; i++) {
      const t0 = lerp(-theta0, theta0, i / NSEG), t1 = lerp(-theta0, theta0, (i + 1) / NSEG);
      const sa = sc + R * Math.sin(t0), ya = yc + R * Math.cos(t0), sb = sc + R * Math.sin(t1), yb = yc + R * Math.cos(t1);
      quad([W(sa, LA, ya), W(sa, LB, ya), W(sb, LB, yb), W(sb, LA, yb)], [[LA / MT, t0 * R / MT], [LB / MT, t0 * R / MT], [LB / MT, t1 * R / MT], [LA / MT, t1 * R / MT]],
        [0, -1, 0], KIND.soffit, 0);
    }
    // pier / abutment faces below the springing
    for (const [s, dir] of [[sp[0], 1], [sp[1], -1]]) {
      const base = Math.max(0, groundAt(s + dir * 0.5, (V.lo + V.hi) / 2));
      crossQuad(s, [[V.lo, DEEP], [V.hi, DEEP], [V.hi, V.springY], [V.lo, V.springY]], tanAt(s).map((v) => v * dir), KIND.wall, base);
    }
  }
  // piers: pointed cutwaters with weathered caps, pilasters rising to the parapet
  const CW = 1.6, capY = V.springY + 0.4, apexY = V.springY + 1.7, pw = V.pierWidth / 2;
  const pilaster = (sc, w, y0) => {
    for (const side of [-1, 1]) {
      const E = edge(side), l0 = side > 0 ? E : E - 0.16, l1 = side > 0 ? E + 0.16 : E;
      box(sc - w / 2, sc + w / 2, l0, l1, y0, PAR_Y + 0.001, (side > 0 ? 'L' : 'l') + 'sSY', KIND.wall, baseY(sc, side));
      // the string course returns around the pilaster
      const m0 = side > 0 ? E : E - 0.28, m1 = side > 0 ? E + 0.28 : E;
      box(sc - w / 2 - 0.12, sc + w / 2 + 0.12, m0, m1, -0.56, -0.32, (side > 0 ? 'L' : 'l') + 'sSyY', KIND.dressed, baseY(sc, side));
    }
  };
  for (const pc of V.piers) {
    for (const side of [-1, 1]) {
      const E = edge(side);
      const A = [pc - pw, E], B = [pc + pw, E], C = [pc, E + side * CW];
      const tl = leftAt(pc), tt = tanAt(pc);
      const nrm = (sgn) => [tl[0] * side * 0.57 + tt[0] * sgn * 0.82, 0, tl[2] * side * 0.57 + tt[2] * sgn * 0.82];
      const base = baseY(pc, side);
      for (const [Ep, sgn] of [[A, -1], [B, 1]]) {
        const d = Math.hypot(C[0] - Ep[0], C[1] - Ep[1]);
        quad([W(Ep[0], Ep[1], DEEP), W(C[0], C[1], DEEP), W(C[0], C[1], capY), W(Ep[0], Ep[1], capY)],
          [[0, DEEP / MT], [d / MT, DEEP / MT], [d / MT, capY / MT], [0, capY / MT]], nrm(sgn), KIND.wall, base);
        const apex = W(pc, E, apexY), n = nrm(sgn);
        quad([W(Ep[0], Ep[1], capY), W(C[0], C[1], capY), apex, apex], [[0, 0.02], [d / MT, 0.02], [d / 2 / MT, 0.1], [d / 2 / MT, 0.1]], [n[0], 1.2, n[2]], KIND.dressed, base);
      }
    }
    pilaster(pc, 1.4, apexY - 0.25);
  }
  pilaster(V.sA - 0.95, 1.9, DEEP); pilaster(V.sB + 0.95, 1.9, DEEP);
  // end piers closing the parapets and wing walls
  for (const [s, dir] of [[V.a, -1], [V.b, 1]]) {
    for (const side of [-1, 1]) {
      const E = edge(side), IN = inner(side);
      const l0 = Math.min(IN - side * 0.12, E + side * 0.16), l1 = Math.max(IN - side * 0.12, E + side * 0.16);
      const s0 = dir < 0 ? s - 0.95 : s - 0.05, s1 = dir < 0 ? s + 0.05 : s + 0.95;
      box(s0, s1, l0, l1, -4.5, V.parapetTop + 0.1, 'sSlL', KIND.wall, baseY(s, side));
      box(s0 - 0.05, s1 + 0.05, l0 - 0.05, l1 + 0.05, V.parapetTop + 0.1, V.parapetTop + 0.24, 'sSlLyY', KIND.dressed, baseY(s, side));
    }
  }
  // stone corbel carrying the overhead-line mast on the middle pier (outside the parapet, Jura side)
  {
    const pc = opts.pierS, l1 = V.lo, l0 = l1 - 0.62, top = opts.mastBaseY - 0.003;
    box(pc - 0.36, pc + 0.36, l0, l1, top - 0.34, top, 'sSlY', KIND.dressed, 0);
    box(pc - 0.27, pc + 0.27, l0 + 0.2, l1, top - 0.68, top - 0.34, 'sSly', KIND.dressed, 0);
    box(pc - 0.2, pc + 0.2, l0 + 0.4, l1, top - 1.0, top - 0.68, 'sSly', KIND.dressed, 0);
  }

  // ---- masonry material: Jura limestone, weathered by rain and by the lake, not by the sea ------------------
  const along = tanAt(world.bridge.midS);
  const masonryMat = patchMaterial(new THREE.MeshStandardMaterial({
    map: tex.masonry.map, normalMap: tex.masonry.normalMap, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.9, metalness: 0,
  }), 'bl-masonry-leman', {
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
      float msAlong = dot(vMsWorld.xz, vec2(${along[0].toFixed(4)}, ${along[2].toFixed(4)}));
      float msY = vMsWorld.y;
      float msN = blNoise(vec2(msAlong * 0.45, msY * 0.6) + 3.0);
      float msM = blFbm3(vec2(msAlong * 0.9 + vMsWorld.x * 0.3, msY * 0.8));
      float msDressed = step(1.5, vMsKind) * step(vMsKind, 2.5);
      float msSoffit = step(0.5, vMsKind) * step(vMsKind, 1.5);
      // pale yellow-grey Jura limestone, a little cooler and lighter than the coast's sandstone
      vec3 msC = diffuseColor.rgb * vec3(0.97, 0.99, 1.0) * (0.72 + 0.56 * msM);
      msC = mix(msC, mix(msC, vec3(dot(msC, vec3(0.36))), 0.35) * 1.18, msDressed);
      // grey-black crust and lichen in blotches
      float msL = smoothstep(0.58, 0.80, blFbm3(vec2(msAlong * 2.3, msY * 2.3 + vMsWorld.x)));
      msC = mix(msC, msC * vec3(0.50, 0.50, 0.47), msL * 0.5);
      // rain streaks: dark vertical runs below the copings and the string course
      float msStreak = smoothstep(0.42, 0.78, blNoise(vec2(msAlong * 3.1, msY * 0.22 + 1.7)));
      float msStreak2 = smoothstep(0.55, 0.85, blNoise(vec2(msAlong * 9.0 + 4.0, msY * 0.5)));
      float msRun = (1.0 - msDressed) * (1.0 - msSoffit);
      msC *= mix(1.0, 0.50, max(msStreak, msStreak2 * 0.7) * msRun);
      // moss on the ledges and caps (the gully is shady and damp)
      float msMoss = smoothstep(0.56, 0.78, blNoise(vMsWorld.xz * 2.7 + msY * 3.1)) * msDressed;
      msC = mix(msC, vec3(0.10, 0.13, 0.04), msMoss * 0.45);
      // soffits: damp, sooty, with pale lime leaching out of the joints
      msC *= mix(1.0, 0.66, msSoffit);
      float msLime = smoothstep(0.62, 0.9, blNoise(vec2(vMsWorld.x * 0.9 + msAlong * 6.0, msAlong * 0.7))) * (1.0 - sampledDiffuseColor.a * 0.6);
      msC = mix(msC, vec3(0.50, 0.49, 0.45), msSoffit * msLime * 0.5);
      // foot of the piers: a dark damp band with green algae just above the water / the river bank
      float msH = msY - vMsBase + (msN - 0.5) * 0.35;
      float msWet = 1.0 - smoothstep(0.25, 0.75, msH);
      float msAlgae = (1.0 - smoothstep(0.1, 0.55, msH)) * (0.5 + 0.5 * msM);
      msC = mix(msC, msC * vec3(0.46, 0.45, 0.41), msWet * 0.8);
      msC = mix(msC, vec3(0.055, 0.085, 0.035) * (0.6 + 0.8 * msM), msAlgae * 0.6);
      diffuseColor.rgb = msC;`,
    fPbr: /* glsl */`
      roughnessFactor = mix(roughnessFactor, 0.35, msWet * 0.8);`,
  });
  const masonry = new THREE.Mesh(mb.build(), masonryMat);
  masonry.name = 'viaduct'; masonry.castShadow = true; masonry.receiveShadow = true;
  group.add(masonry);

  return { group, layout: V };
}
