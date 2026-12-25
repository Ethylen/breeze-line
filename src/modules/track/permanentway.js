// The permanent way: ballast bed + formation, flat-bottom rails, concrete sleepers with fastenings.
//
// Coordinates used throughout ("track frame"): l = lateral offset from the track centre line
// (+ = left of travel = inland), y = height relative to TOP OF RAIL, s = distance along the line.
//
// The low sun makes the rails throw 1.5 m long shadows across the bed, and every sleeper shadows
// the crib next to it. A shadow map cannot resolve that (a rail is 3 texels tall), so those two
// shadows are computed analytically in the ballast / sleeper shaders from the known rail profile.
import * as THREE from 'three';
import { MeshBuilder, patchMaterial, flatQuad, flatBox, flatTri, WORLD_POS_GLSL, smooth, lerp, clamp } from './util.js';
import { BALLAST_TILE } from './textures.js';

export const RAIL_X = 0.7535;          // rail centre from the track centre (gauge / 2 + half head width)
export const SLEEPER_PITCH = 0.6;
const SEAT_Y = -0.182;                 // sleeper top at the rail seat (rail foot bottom - 10 mm pad)
const BALLAST_Y = -0.218;              // crib ballast level

// ---- shared GLSL -----------------------------------------------------------------------------
const SHADOW_GLSL = /* glsl */`
#ifndef BL_TRACK_SHADOW
#define BL_TRACK_SHADOW
// Sun shadow of the two running rails on the track bed. p = (lateral, height) in the canted track
// frame (rail top = 0); sun = sun direction in that frame (lateral, up, along). 1 = lit.
float blRailLit(vec2 p, vec3 sun) {
  float lit = 1.0;
  if (abs(sun.x) < 1e-3) return 1.0;
  for (int i = 0; i < 2; i++) {
    float c = (i == 0) ? -${RAIL_X} : ${RAIL_X};
    float edge = c - sign(sun.x) * 0.036;             // leeward top edge of the rail head
    float t = (edge - p.x) / sun.x;                    // > 0 when that edge is sunward of p
    float yRay = p.y + sun.y * t;                      // height of the sun ray as it passes the rail
    float w = 0.003 + 0.010 * max(t, 0.0);             // penumbra widens with distance
    lit = min(lit, 1.0 - (1.0 - smoothstep(-w, w, yRay)) * step(0.0, t));
  }
  return lit;
}
// Shadow of the next sleeper (towards the sun) on the crib ballast. s = distance along the track.
float blSleeperLit(float s, vec2 p, vec3 sun) {
  float az = abs(sun.z);
  if (az < 0.04) return 1.0;
  float u = fract(s * sign(sun.z) / ${SLEEPER_PITCH}) * ${SLEEPER_PITCH};   // 0 = sleeper centre behind, PITCH = sleeper ahead (sunwards)
  float t = (${SLEEPER_PITCH} - 0.115 - u) / az;
  float lat = abs(p.x + sun.x * t);
  float top = mix(-0.221, ${SEAT_Y}, smoothstep(0.32, 0.5, lat));
  float yRay = p.y + sun.y * t;
  float w = 0.004 + 0.012 * max(t, 0.0);
  return 1.0 - (1.0 - smoothstep(-w, w, yRay - top)) * step(0.0, t) * (1.0 - smoothstep(1.28, 1.32, lat));
}
#endif
`;

/** s values at which the swept meshes get a cross-section: dense in curves, sparse on straights. */
function stationList(track, tol, minStep, maxStep, breaks) {
  const L = track.length;
  const forced = [...breaks].filter((b) => b > 0 && b < L).sort((a, b) => a - b);
  const out = [0];
  let s = 0, fi = 0;
  while (s < L - 1e-6) {
    let k = Math.abs(track.curvatureAt(s));
    let step = clamp(Math.sqrt(8 * tol / Math.max(k, 1e-7)), minStep, maxStep);
    k = Math.max(k, Math.abs(track.curvatureAt(s + step)), Math.abs(track.curvatureAt(s + step * 0.5)));
    step = clamp(Math.sqrt(8 * tol / Math.max(k, 1e-7)), minStep, maxStep);
    step = Math.max(SLEEPER_PITCH, Math.round(step / SLEEPER_PITCH) * SLEEPER_PITCH);
    let next = Math.min(L, s + step);
    while (fi < forced.length && forced[fi] <= s + 1e-6) fi++;
    if (fi < forced.length && forced[fi] < next - 1e-6) next = forced[fi];
    out.push(next); s = next;
  }
  return out;
}

/**
 * route (optional, see routes.js): per-route parameters. Without it the builder does exactly what the coast needs.
 *   sand: false          no wind-blown beach sand on the bed
 *   lowTrim: [a, b]      low tier: sleepers only between s = a and s = length - b
 *   lowLean: true        low tier: the cheap sleeper block is just its top (it stands 3 cm proud of the ballast and
 *                        the detailed pool covers the ones near the camera), the detailed sleeper has no chamfers
 *   lowTol: metres       low tier: chord tolerance of the cross-sections along the line (default 0.005)
 *   sleeperRange: [a, b] other tiers: sleepers only between s = a and s = b (default: the whole line)
 *   breaks: [s, ...]     extra forced cross-sections
 *   leftOpen, leftDeck   ballast half profiles for the -l side (a second track there shares the six-foot)
 *   extra(env)           -> { ballast(bal), rails(rails, prof, isBreak), sleepers() } further tracks (see secondary.js)
 */
export function buildPermanentWay(ctx, tex, zones, route = null) {
  const { world, CONFIG, GLSL, quality } = ctx;
  const track = world.track, L = track.length;
  const level = quality.level;
  const sun = CONFIG.sun.dir;
  const group = new THREE.Group(); group.name = 'permanent-way';
  const F = {};
  const UP = new THREE.Vector3(0, 1, 0), leftH = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3();

  // 0..1 masks along the line
  const inRange = (s, a, b, soft) => smooth(a - soft, a, s) * (1 - smooth(b, b + soft, s));
  const bridgeW = (s) => inRange(s, zones.bridge.a, zones.bridge.b, 1.2);
  const platformW = (s) => { let w = 0; for (const p of zones.platforms) w = Math.max(w, inRange(s, p.s0, p.s1, 1.5)); return w; };
  const standW = (s) => { let w = 0; for (const p of zones.stands) w = Math.max(w, inRange(s, p.s0, p.s1, 9)); return w; };
  const sandOn = !route || route.sand !== false;
  const sandW = (x, z) => (sandOn ? 1 - smooth(34, 92, world.shoreDist(x, z)) : 0);

  const breaks = [zones.bridge.a - 1.2, zones.bridge.a, zones.bridge.b, zones.bridge.b + 1.2];
  for (const p of zones.platforms) breaks.push(p.s0 - 1.5, p.s0, p.s1, p.s1 + 1.5);
  if (route && route.breaks) breaks.push(...route.breaks);
  const lean = level === 0 && !!(route && route.lowLean);
  const stations = stationList(track, level === 0 ? ((route && route.lowTol) || 0.005) : 0.002, level === 0 ? 2.4 : 1.2, 9.6, breaks);

  // =============================================================================================
  // Ballast bed + formation
  // =============================================================================================
  // half profile from the centre outwards: [l, y, canted?]  (formation points are in the level frame)
  const OPEN = [[0, -0.224, 1], [0.76, -0.216, 1], [1.5, -0.197, 1], [1.86, -0.222, 1], [2.64, -0.735, 0], [3.5, -0.742, 0], [4.45, -1.7, 0]];
  const DECK = [[0, -0.224, 1], [0.76, -0.216, 1], [1.5, -0.205, 1], [2.0, -0.212, 1], [2.45, -0.215, 0], [2.67, -0.217, 0], [2.67, -0.95, 0]];
  const PLAT = [[0, -0.224, 1], [0.76, -0.216, 1], [1.36, -0.202, 1], [1.575, -0.206, 1], [1.60, -0.72, 0], [1.63, -0.742, 0], [1.66, -1.3, 0]];
  const NP = OPEN.length;
  const OPENL = (route && route.leftOpen) || OPEN, DECKL = (route && route.leftDeck) || DECK;   // -l side
  const bal = new MeshBuilder({ position: 3, uv: 2, aTrack: 2, aSun: 3, aMask: 4 });
  const ring = new Array(2 * NP - 1);
  let prevRing = null;
  const pts = [];
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    track.frameAt(s, F);
    leftH.set(F.tan.z, 0, -F.tan.x).normalize();
    const wb = bridgeW(s), wp = platformW(s);
    const sunT = [sun.dot(F.left), sun.dot(F.up), sun.dot(F.tan)];
    const mask = [standW(s), sandW(F.pos.x, F.pos.z), wb, 0];
    // build the 2*NP-1 points (sea side first)
    pts.length = 0;
    for (let j = -(NP - 1); j <= NP - 1; j++) {
      const a = Math.abs(j), side = j < 0 ? -1 : 1;
      const OP = side < 0 ? OPENL : OPEN, DK = side < 0 ? DECKL : DECK;
      let l = OP[a][0], y = OP[a][1];
      if (wb > 0) { l = lerp(l, DK[a][0], wb); y = lerp(y, DK[a][1], wb); }
      if (side > 0 && wp > 0) { l = lerp(l, PLAT[a][0], wp); y = lerp(y, PLAT[a][1], wp); }
      l *= side;
      if (OP[a][2]) P.copy(F.pos).addScaledVector(F.left, l).addScaledVector(F.up, y);
      else P.copy(F.pos).addScaledVector(leftH, l).addScaledVector(UP, y);
      pts.push(P.x, P.y, P.z);
    }
    // arc length across the section for texture u (0 at the centre)
    const arc = new Array(2 * NP - 1).fill(0);
    for (let dir = -1; dir <= 1; dir += 2) {
      let acc = 0;
      for (let a = 1; a < NP; a++) {
        const j0 = (NP - 1) + dir * (a - 1), j1 = (NP - 1) + dir * a;
        acc += Math.hypot(pts[j1 * 3] - pts[j0 * 3], pts[j1 * 3 + 1] - pts[j0 * 3 + 1], pts[j1 * 3 + 2] - pts[j0 * 3 + 2]);
        arc[j1] = dir * acc;
      }
    }
    for (let j = 0; j < 2 * NP - 1; j++) {
      Q.set(pts[j * 3] - F.pos.x, pts[j * 3 + 1] - F.pos.y, pts[j * 3 + 2] - F.pos.z);
      ring[j] = bal.vertex({
        position: [pts[j * 3], pts[j * 3 + 1], pts[j * 3 + 2]],
        uv: [arc[j] / BALLAST_TILE, s / BALLAST_TILE],
        aTrack: [Q.dot(F.left), Q.dot(F.up)], aSun: sunT, aMask: mask,
      });
    }
    if (prevRing) for (let j = 0; j < 2 * NP - 2; j++) bal.quad(prevRing[j], ring[j], ring[j + 1], prevRing[j + 1]);
    prevRing = ring.slice();
  }
  // further tracks (second main track, station sidings): appended to the same meshes
  const extra = route && route.extra
    ? route.extra({ ctx, track, zones, stations, sun, level, bridgeW, platformW, standW, profiles: { OPEN, DECK, PLAT }, RAIL_X, SLEEPER_PITCH, BALLAST_TILE })
    : null;
  if (extra) extra.ballast(bal);
  const ballastGeo = bal.build({ normals: true });
  const ballastMat = patchMaterial(new THREE.MeshStandardMaterial({
    map: tex.ballast.map, normalMap: tex.ballast.normalMap, normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.94, metalness: 0,
  }), 'bl-ballast', {
    vPars: /* glsl */`
      attribute vec2 aTrack; attribute vec3 aSun; attribute vec4 aMask;
      varying vec2 vBlTrack; varying vec3 vBlSun; varying vec4 vBlMask; varying vec3 vBlWorld;`,
    vEnd: /* glsl */`
      vBlTrack = aTrack; vBlSun = aSun; vBlMask = aMask;
      ${WORLD_POS_GLSL}
      vBlWorld = blW4.xyz;`,
    fPars: /* glsl */`
      ${GLSL.common}
      ${SHADOW_GLSL}
      varying vec2 vBlTrack; varying vec3 vBlSun; varying vec4 vBlMask; varying vec3 vBlWorld;`,
    fColor: /* glsl */`
      float blH = sampledDiffuseColor.a;                         // stone height from the texture
      float blAl = abs(vBlTrack.x);
      float blS = vMapUv.y * ${BALLAST_TILE.toFixed(3)};
      // formation / cess: finer, earthier material outside the ballast toe
      float blCess = smoothstep(-0.60, -0.715, vBlTrack.y) * smoothstep(2.3, 2.62, blAl) * (1.0 - vBlMask.z);
      vec4 blFine = texture2D(map, vMapUv * 3.3 + vec2(0.37, 0.11));
      float blMacro = blNoise(vBlWorld.xz * 0.55) * 0.6 + blNoise(vBlWorld.xz * 2.3 + 7.0) * 0.4;
      vec3 blC = diffuseColor.rgb * (0.80 + 0.42 * blMacro);
      // iron dust / rust wash near the rails and in the four-foot
      float blNearRail = exp(-pow((blAl - ${RAIL_X}) / 0.26, 2.0));
      float blFour = 1.0 - smoothstep(0.55, 0.80, blAl);
      float blRustN = blNoise(vec2(vBlTrack.x * 5.0, blS * 0.9)) * 0.7 + 0.3;
      float blRust = clamp((0.55 * blNearRail + 0.30 * blFour) * blRustN, 0.0, 1.0);
      blC = mix(blC, dot(blC, vec3(0.34)) * vec3(1.55, 0.98, 0.60), blRust);
      // oil and grease drips along the centre line, heavy where trains stand
      float blOilN = blNoise(vec2(vBlTrack.x * 9.0, blS * 0.35)) * blNoise(vec2(blS * 2.1, 3.0));
      float blOil = (1.0 - smoothstep(0.08, 0.50, blAl)) * (0.10 + 0.90 * vBlMask.x) * smoothstep(0.10, 0.45, blOilN + 0.25 * vBlMask.x);
      blC *= mix(1.0, 0.30, blOil);
      // pale dust on the shoulders
      float blDust = smoothstep(1.25, 1.9, blAl) * (0.5 + 0.5 * blNoise(vBlWorld.xz * 1.3));
      blC = mix(blC, vec3(0.36, 0.33, 0.29) * (0.55 + 0.6 * blH), 0.42 * blDust);
      // cess: compacted fines and earth
      vec3 blEarth = mix(vec3(0.30, 0.245, 0.185), vec3(0.40, 0.35, 0.28), blMacro) * (0.62 + 0.55 * blFine.a);
      blC = mix(blC, blEarth, blCess * 0.88);
      // wind-blown sand: fills the crevices first (low stone heights), sea side and cess get more
      float blSandN = blNoise(vBlWorld.xz * 0.9 + 3.0) * 0.65 + blNoise(vBlWorld.xz * 4.7) * 0.35;
      float blSandAmt = vBlMask.y * (0.30 + 0.55 * smoothstep(1.2, 2.6, blAl) + 0.25 * step(vBlTrack.x, 0.0)) * smoothstep(0.25, 0.75, blSandN + 0.35 * vBlMask.y);
      float blSand = clamp(blSandAmt * (1.6 - 1.25 * mix(blH, blFine.a, blCess)), 0.0, 1.0);
      blC = mix(blC, vec3(0.60, 0.50, 0.36) * (0.85 + 0.3 * blFine.a), blSand);
      diffuseColor.rgb = blC;`,
    fPbr: /* glsl */`
      roughnessFactor = mix(roughnessFactor, 0.55, blOil * 0.8);`,
    fNormal: /* glsl */`
      // flatter micro relief on the cess and where sand has filled in
      normal = normalize(mix(normal, nonPerturbedNormal, clamp(blCess * 0.55 + blSand * 0.7, 0.0, 0.9)));`,
    fLight: /* glsl */`
      {
        vec2 blP = vec2(vBlTrack.x, vBlTrack.y + (blH - 0.6) * 0.03);
        float blLit = blRailLit(blP, vBlSun);
        blLit = min(blLit, mix(blSleeperLit(blS, blP, vBlSun), 1.0, max(blCess, step(1.34, blAl))));
        // stones shadow each other at this sun angle: the crevices never see the sun
        blLit *= mix(1.0, smoothstep(0.22, 0.60, blH), 0.85 * (1.0 - blSand) * (1.0 - 0.6 * blCess));
        reflectedLight.directDiffuse *= blLit; reflectedLight.directSpecular *= blLit;
      }`,
  });
  const ballast = new THREE.Mesh(ballastGeo, ballastMat);
  ballast.name = 'ballast'; ballast.receiveShadow = true;
  group.add(ballast);

  // =============================================================================================
  // Rails (60E1-like flat-bottom profile, inclined 1:20)
  // =============================================================================================
  // half profile: [x outwards from the rail centre, y below the top, normal x, normal y]
  const HEAD = [
    [0.000, 0.0000, 0.00, 1.00], [0.022, -0.0012, 0.11, 0.994], [0.031, -0.0050, 0.50, 0.87],
    [0.036, -0.0140, 0.98, 0.20], [0.036, -0.0380, 1.00, 0.00],
  ];
  const BODY = [
    [0.036, -0.0380, 0.45, -0.89], [0.0100, -0.0520, 0.80, -0.60], [0.0085, -0.1330, 0.85, 0.53],
    [0.0750, -0.1600, 0.62, 0.78], [0.0750, -0.1720, 1.00, 0.00],
  ];
  let half = HEAD.concat(BODY);
  if (level === 0) half = [HEAD[0], HEAD[2], HEAD[3], HEAD[4], BODY[0], BODY[1], BODY[2], BODY[3]];
  // full profile, gauge side (+gx) to field side: mirror
  const prof = [];
  for (let i = half.length - 1; i >= 1; i--) prof.push([half[i][0], half[i][1], half[i][2], half[i][3]]);
  for (let i = 0; i < half.length; i++) prof.push([-half[i][0], half[i][1], -half[i][2], half[i][3]]);
  const isBreak = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6; // duplicated point = hard edge
  const INCL = 1 / 20;
  const rails = new MeshBuilder({ position: 3, normal: 3, aProf: 4, aTan: 3 });
  const N3 = new THREE.Vector3();
  for (const side of [-1, 1]) {
    let prev = null;
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      track.frameAt(s, F);
      const cur = [];
      for (let j = 0; j < prof.length; j++) {
        const [gx, py, ngx, ny] = prof[j];
        // incline towards the track centre, rotating about the head top
        const gxr = gx - py * INCL, pyr = py + gx * INCL, nxr = ngx - ny * INCL, nyr = ny + ngx * INCL;
        const l = side * RAIL_X - side * gxr;      // +gx points to the track centre
        P.copy(F.pos).addScaledVector(F.left, l).addScaledVector(F.up, pyr);
        N3.set(0, 0, 0).addScaledVector(F.left, -side * nxr).addScaledVector(F.up, nyr).normalize();
        cur.push(rails.vertex({ position: [P.x, P.y, P.z], normal: [N3.x, N3.y, N3.z], aProf: [gx, py, s, side], aTan: [F.tan.x, F.tan.y, F.tan.z] }));
      }
      if (prev) for (let j = 0; j < prof.length - 1; j++) {
        if (isBreak(prof[j], prof[j + 1])) continue;
        if (side > 0) rails.quad(prev[j], cur[j], cur[j + 1], prev[j + 1]); else rails.quad(prev[j], prev[j + 1], cur[j + 1], cur[j]);
      }
      prev = cur;
    }
  }
  if (extra) extra.rails(rails, prof, isBreak, INCL);
  const railMat = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 1.0 }), 'bl-rail', {
    vPars: /* glsl */`
      attribute vec4 aProf; attribute vec3 aTan;
      varying vec4 vBlProf; varying vec3 vBlTanV;`,
    vEnd: /* glsl */`
      vBlProf = aProf; vBlTanV = normalize((viewMatrix * vec4(aTan, 0.0)).xyz);`,
    fPars: /* glsl */`
      ${GLSL.common}
      varying vec4 vBlProf; varying vec3 vBlTanV;`,
    fColor: /* glsl */`
      float blGx = vBlProf.x, blPy = vBlProf.y, blS = vBlProf.z;
      float blWander = blNoise(vec2(blS * 0.9, vBlProf.w * 7.0)) - 0.5;
      float blRag = blNoise(vec2(blS * 31.0, vBlProf.w * 3.0 + 1.7)) - 0.5;
      float blC0 = 0.0065 + 0.004 * blWander;                         // the wheels run towards the gauge side
      float blHw = 0.0185 + 0.004 * blWander + 0.003 * blRag;
      float blBand = (1.0 - smoothstep(blHw - 0.0025, blHw + 0.0015, abs(blGx - blC0))) * smoothstep(-0.010, -0.004, blPy);
      float blHead = smoothstep(-0.047, -0.037, blPy);
      float blR1 = blFbm3(vec2(blS * 2.7 + vBlProf.w * 17.0, blPy * 55.0 + blGx * 30.0));
      float blR2 = blNoise(vec2(blS * 41.0, blPy * 300.0 + blGx * 200.0));
      vec3 blRustC = mix(vec3(0.105, 0.052, 0.028), vec3(0.27, 0.135, 0.062), blR1) * (0.82 + 0.36 * blR2);
      // web and foot collect pale ballast dust; the foot top also holds grit
      vec3 blDustC = vec3(0.21, 0.175, 0.14) * (0.8 + 0.4 * blR2);
      blRustC = mix(blRustC, blDustC, (1.0 - blHead) * (0.35 + 0.45 * smoothstep(-0.12, -0.16, blPy)));
      // dark oxide film on the unpolished part of the head top
      blRustC = mix(blRustC, vec3(0.075, 0.058, 0.048), smoothstep(-0.012, -0.004, blPy) * 0.6);
      float blScratch = blNoise(vec2(blGx * 1400.0, blS * 1.3));
      vec3 blSteel = vec3(0.62, 0.605, 0.58) * (0.9 + 0.12 * blScratch);
      diffuseColor.rgb = mix(blRustC, blSteel, blBand);`,
    fPbr: /* glsl */`
      metalnessFactor = mix(0.08, 1.0, blBand);
      roughnessFactor = mix(0.88, 0.17 + 0.16 * blScratch, blBand);`,
    fLight: /* glsl */`
      #if NUM_DIR_LIGHTS > 0
      {
        // Wheel-polished steel is brushed along the rail: stretch the sun's highlight into a long
        // streak along the running band (a cylinder-like fan of normals across, tight along the axis).
        vec3 blHv = normalize(directLight.direction + geometryViewDir);
        float blTh = dot(normalize(vBlTanV), blHv);
        float blStreak = exp(-blTh * blTh * 420.0);
        float blFan = pow(saturate(dot(normal, blHv)), 10.0);
        float blFacing = saturate(dot(normal, directLight.direction) * 6.0);
        reflectedLight.directSpecular += directLight.color * vec3(1.0, 0.96, 0.9) * (blBand * blStreak * blFan * blFacing * 1.15);
      }
      #endif`,
  });
  const railMesh = new THREE.Mesh(rails.build(), railMat);
  railMesh.name = 'rails'; railMesh.receiveShadow = true;
  group.add(railMesh);

  // =============================================================================================
  // Sleepers (instanced): a cheap block for the whole line + a detailed pool around the camera
  // =============================================================================================
  const sleeperAttrs = { position: 3, normal: 3, uv: 2, color: 3, aMat: 1 };
  const uvTop = (p) => [p[0] * 1.1, p[2] * 1.1 + 0.5];
  const uvSide = (p) => [p[0] * 1.1, p[1] * 1.1 + 0.2];
  const quadUV = (mb, a, b, c, d, extra, fn) => flatQuad(mb, a, b, c, d, extra, [fn(a), fn(b), fn(c), fn(d)]);

  // ---- low detail: top, two long sides, two ends -------------------------------------------------
  function lowSleeperGeometry() {
    const mb = new MeshBuilder(sleeperAttrs);
    const e = { color: [1, 1, 1], aMat: -1 };
    const X = 1.3, yt = -0.188, yb = -0.31, wt = 0.11, wb = 0.145;
    quadUV(mb, [-X, yt, wt], [X, yt, wt], [X, yt, -wt], [-X, yt, -wt], e, uvTop);
    if (lean) return mb.build();
    quadUV(mb, [-X, yb, wb], [X, yb, wb], [X, yt, wt], [-X, yt, wt], e, uvSide);
    quadUV(mb, [X, yb, -wb], [-X, yb, -wb], [-X, yt, -wt], [X, yt, -wt], e, uvSide);
    quadUV(mb, [-X, yb, -wb], [-X, yb, wb], [-X, yt, wt], [-X, yt, -wt], e, uvSide);
    if (level >= 1) quadUV(mb, [X, yb, wb], [X, yb, -wb], [X, yt, -wt], [X, yt, wt], e, uvSide);
    return mb.build();
  }

  // ---- high detail: shaped monoblock + rail pads + tension-clamp fastenings ------------------------
  function nearSleeperGeometry() {
    const mb = new MeshBuilder(sleeperAttrs);
    const conc = { color: [1, 1, 1], aMat: 0 };
    // stations along the sleeper (half): x, top y, top half width
    const ST = [[0, -0.221, 0.085], [0.33, -0.221, 0.085], [0.52, -0.171, 0.108], [0.565, SEAT_Y, 0.11], [0.945, SEAT_Y, 0.11], [0.99, -0.171, 0.11], [1.3, -0.186, 0.105]];
    const full = [];
    for (let i = ST.length - 1; i >= 1; i--) full.push([-ST[i][0], ST[i][1], ST[i][2]]);
    for (const st of ST) full.push(st);
    const CH = 0.012, YB = -0.31, SL = 0.036;
    const section = ([x, y, w]) => [[x, YB, -(w + SL)], [x, y - CH, -w], [x, y, -(w - CH)], [x, y, w - CH], [x, y - CH, w], [x, YB, w + SL]];
    for (let i = 0; i < full.length - 1; i++) {
      const A = section(full[i]), B = section(full[i + 1]);
      if (lean) {                                              // no 12 mm chamfers: sides and top meet in an edge
        quadUV(mb, A[0], [A[1][0], A[2][1], A[1][2]], [B[1][0], B[2][1], B[1][2]], B[0], conc, uvSide);
        quadUV(mb, [A[1][0], A[2][1], A[1][2]], [A[4][0], A[3][1], A[4][2]], [B[4][0], B[3][1], B[4][2]], [B[1][0], B[2][1], B[1][2]], conc, uvTop);
        quadUV(mb, [A[4][0], A[3][1], A[4][2]], A[5], B[5], [B[4][0], B[3][1], B[4][2]], conc, uvSide);
        continue;
      }
      for (let j = 0; j < 5; j++) quadUV(mb, A[j], A[j + 1], B[j + 1], B[j], conc, j === 2 ? uvTop : uvSide);
    }
    for (const [st, sign] of [[full[0], -1], [full[full.length - 1], 1]]) {
      const A = section(st);
      // end face (fan of two quads)
      if (sign < 0) { quadUV(mb, A[0], A[5], A[4], A[1], conc, uvSide); quadUV(mb, A[1], A[4], A[3], A[2], conc, uvSide); }
      else { quadUV(mb, A[5], A[0], A[1], A[4], conc, uvSide); quadUV(mb, A[4], A[1], A[2], A[3], conc, uvSide); }
    }
    // fastenings
    const pad = { color: [0.035, 0.035, 0.038], aMat: 1 };
    const plastic = { color: [0.028, 0.028, 0.03], aMat: 1 };
    const clip = { color: [0.075, 0.055, 0.042], aMat: 2 };
    const bolt = { color: [0.34, 0.33, 0.31], aMat: 3 };
    const simple = level === 0;
    for (const rs of [-1, 1]) {
      const xr = rs * RAIL_X;
      // elastic rail pad just showing under the foot
      flatBox(mb, xr - 0.079, SEAT_Y, -0.085, xr + 0.079, SEAT_Y + 0.0095, 0.085, pad, 'zZ');
      for (const d of [-1, 1]) {
        const X = (dx) => xr + d * dx;
        const y0 = SEAT_Y;
        // angled guide plate: wedge rising away from the rail
        {
          const a = 0.078, b = 0.19, zh = 0.078, ya = y0 + 0.020, yb2 = y0 + 0.034;
          const p = (dx, y, z) => [X(dx), y, z];
          const fq = (p0, p1, p2, p3) => (d > 0 ? flatQuad(mb, p0, p1, p2, p3, plastic) : flatQuad(mb, p3, p2, p1, p0, plastic));
          fq(p(a, ya, zh), p(b, yb2, zh), p(b, yb2, -zh), p(a, ya, -zh));                 // top
          fq(p(b, y0, zh), p(b, y0, -zh), p(b, yb2, -zh), p(b, yb2, zh));                 // outer end
          fq(p(a, y0, zh), p(b, y0, zh), p(b, yb2, zh), p(a, ya, zh));                    // +z side
          fq(p(b, y0, -zh), p(a, y0, -zh), p(a, ya, -zh), p(b, yb2, -zh));                // -z side
        }
        if (simple) {
          // low tier: clip + screw as one dark block
          flatBox(mb, Math.min(X(0.045), X(0.165)), y0 + 0.02, -0.06, Math.max(X(0.045), X(0.165)), y0 + 0.062, 0.06, clip, 'xXYzZ');
          continue;
        }
        // sleeper screw: hexagonal head on a collar
        {
          const cx = X(0.128), r = 0.021, yb2 = y0 + 0.040, yt = y0 + 0.078;
          const ringB = [], ringT = [];
          for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.3; ringB.push([cx + Math.cos(a) * r, yb2, Math.sin(a) * r]); ringT.push([cx + Math.cos(a) * r, yt, Math.sin(a) * r]); }
          for (let k = 0; k < 6; k++) { const k2 = (k + 1) % 6; flatQuad(mb, ringB[k2], ringB[k], ringT[k], ringT[k2], bolt); }
          flatQuad(mb, ringT[0], ringT[5], ringT[4], ringT[3], bolt); flatQuad(mb, ringT[0], ringT[3], ringT[2], ringT[1], bolt);
        }
        // tension clamp: two spring arms from behind the screw down onto the rail foot + the rear loop
        {
          const zc = 0.052, r = 0.0075;
          const arm = (z) => [[X(0.178), y0 + 0.036, z], [X(0.118), y0 + 0.060, z], [X(0.048), y0 + 0.043, z * 0.92]];
          for (const z of [-zc, zc]) {
            const pl = arm(z);
            for (let k = 0; k < 2; k++) {
              const a = pl[k], b = pl[k + 1];
              // triangular section bar: top ridge + two flanks
              const ta = [a[0], a[1] + r, a[2]], tb = [b[0], b[1] + r, b[2]];
              const la = [a[0], a[1] - r * 0.6, a[2] - r], lb = [b[0], b[1] - r * 0.6, b[2] - r];
              const ra = [a[0], a[1] - r * 0.6, a[2] + r], rb = [b[0], b[1] - r * 0.6, b[2] + r];
              if (d > 0) { flatQuad(mb, la, lb, tb, ta, clip); flatQuad(mb, ta, tb, rb, ra, clip); }
              else { flatQuad(mb, ta, tb, lb, la, clip); flatQuad(mb, ra, rb, tb, ta, clip); }
            }
            // arm tip
            const tp = pl[2];
            const tt = [tp[0], tp[1] + r, tp[2]], tl = [tp[0], tp[1] - r * 0.6, tp[2] - r], tr = [tp[0], tp[1] - r * 0.6, tp[2] + r];
            if (d > 0) flatTri(mb, tt, tl, tr, clip); else flatTri(mb, tt, tr, tl, clip);
          }
          // rear loop joining the arms
          flatBox(mb, Math.min(X(0.17), X(0.186)), y0 + 0.028, -zc - r, Math.max(X(0.17), X(0.186)), y0 + 0.044, zc + r, clip, d > 0 ? 'XYzZ' : 'xYzZ');
          // centre loop under the screw head
          flatBox(mb, Math.min(X(0.095), X(0.165)), y0 + 0.034, -0.016, Math.max(X(0.095), X(0.165)), y0 + 0.046, 0.016, clip, 'YzZ');
        }
      }
    }
    return mb.build();
  }

  const concrete = tex.concrete;
  const winUniform = { value: new THREE.Vector2(-1e6, -1e6) };
  const sleeperMat = patchMaterial(new THREE.MeshStandardMaterial({
    map: concrete.map, normalMap: concrete.normalMap, normalScale: new THREE.Vector2(0.6, 0.6),
    vertexColors: true, roughness: 0.9, metalness: 0,
  }), 'bl-sleeper', {
    uniforms: { uBlWin: winUniform },
    vPars: /* glsl */`
      attribute float aMat; attribute vec4 aInfo;
      uniform vec2 uBlWin;
      varying float vBlMat; varying vec4 vBlInfo; varying vec3 vBlLocal; varying vec3 vBlSun;`,
    vBegin: /* glsl */`
      vBlMat = aMat; vBlInfo = aInfo; vBlLocal = position;
      #ifdef USE_INSTANCING
        // sun direction in the sleeper's own frame (the instance matrix is a pure rotation + translation)
        vBlSun = vec3(dot(instanceMatrix[0].xyz, vec3(${sun.x.toFixed(6)}, ${sun.y.toFixed(6)}, ${sun.z.toFixed(6)})),
                      dot(instanceMatrix[1].xyz, vec3(${sun.x.toFixed(6)}, ${sun.y.toFixed(6)}, ${sun.z.toFixed(6)})),
                      dot(instanceMatrix[2].xyz, vec3(${sun.x.toFixed(6)}, ${sun.y.toFixed(6)}, ${sun.z.toFixed(6)})));
      #else
        vBlSun = vec3(0.0, 1.0, 0.0);
      #endif
      // the cheap block steps aside where the detailed sleepers are
      if (aMat < -0.5 && aInfo.x > uBlWin.x && aInfo.x < uBlWin.y) transformed = vec3(0.0);`,
    fPars: /* glsl */`
      ${GLSL.common}
      ${SHADOW_GLSL}
      varying float vBlMat; varying vec4 vBlInfo; varying vec3 vBlLocal; varying vec3 vBlSun;`,
    fColor: /* glsl */`
      float blConc = 1.0 - step(0.5, vBlMat);
      float blAx = abs(vBlLocal.x);
      float blRnd = vBlInfo.y;
      vec3 blC = diffuseColor.rgb;
      {
        float n1 = blNoise(vBlLocal.xz * vec2(11.0, 27.0) + blRnd * 57.0);
        float n2 = blNoise(vec2(vBlLocal.x * 2.6 + blRnd * 13.0, vBlLocal.z * 9.0 + blRnd * 91.0));
        vec3 c = blC * mix(0.80, 1.10, blRnd);
        c *= mix(vec3(1.0), vec3(1.03, 0.99, 0.93), fract(blRnd * 7.3));          // some sleepers are warmer
        // rust bleeding out of the fastenings
        float seat = exp(-pow((blAx - ${RAIL_X}) / 0.20, 2.0));
        c = mix(c, c * vec3(0.78, 0.47, 0.27), seat * (0.30 + 0.55 * n1));
        // brake dust between the rails, oil where trains stand
        float four = 1.0 - smoothstep(0.30, 0.66, blAx);
        c *= mix(1.0, 0.60, four * (0.35 + 0.65 * n2));
        float oil = (1.0 - smoothstep(0.04, 0.42, blAx)) * (0.12 + 0.88 * vBlInfo.z) * smoothstep(0.2, 0.6, n2 + 0.3 * vBlInfo.z);
        c *= mix(1.0, 0.33, oil);
        // sand dusting near the beach
        c = mix(c, vec3(0.58, 0.49, 0.36), vBlInfo.w * 0.45 * smoothstep(0.35, 0.8, n1 + 0.3 * step(vBlLocal.x, 0.0)));
        // distant sleepers: paint the fastenings as dark blobs beside the rail foot
        float fake = step(vBlMat, -0.5) * smoothstep(0.075, 0.09, abs(blAx - ${RAIL_X})) * (1.0 - smoothstep(0.17, 0.19, abs(blAx - ${RAIL_X}))) * (1.0 - smoothstep(0.065, 0.08, abs(vBlLocal.z)));
        c = mix(c, vec3(0.045, 0.04, 0.037), fake * 0.9);
        blC = mix(blC, c, blConc);
      }
      diffuseColor.rgb = blC;`,
    fPbr: /* glsl */`
      // 1 = plastic / rubber, 2 = spring steel, 3 = galvanised screw
      if (vBlMat > 0.5) { roughnessFactor = 0.62; metalnessFactor = 0.0; }
      if (vBlMat > 1.5) { roughnessFactor = 0.55; metalnessFactor = 0.75; }
      if (vBlMat > 2.5) { roughnessFactor = 0.48; metalnessFactor = 0.9; }`,
    fNormal: /* glsl */`
      normal = normalize(mix(nonPerturbedNormal, normal, blConc));`,
    fLight: /* glsl */`
      {
        float blLit = blRailLit(vBlLocal.xy, vBlSun);
        reflectedLight.directDiffuse *= blLit; reflectedLight.directSpecular *= blLit;
      }`,
  });

  // instance transforms for every sleeper on the line
  const trim = (route && route.lowTrim) || [430, 330];
  const full = (route && route.sleeperRange) || [0, L];        // where the line has sleepers on the upper tiers
  const sMin = level === 0 ? trim[0] : full[0], sMax = level === 0 ? L - trim[1] : full[1];
  const kMin = Math.ceil(sMin / SLEEPER_PITCH), kMax = Math.floor(sMax / SLEEPER_PITCH);
  const count = kMax - kMin + 1;
  const allM = new Float32Array(count * 16), allInfo = new Float32Array(count * 4);
  const M = new THREE.Matrix4();
  let seed = 9173;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < count; i++) {
    const s = (kMin + i) * SLEEPER_PITCH;
    track.frameAt(s, F);
    M.makeBasis(F.left, F.up, F.tan).setPosition(F.pos);
    M.toArray(allM, i * 16);
    allInfo[i * 4] = s; allInfo[i * 4 + 1] = rnd(); allInfo[i * 4 + 2] = standW(s); allInfo[i * 4 + 3] = sandW(F.pos.x, F.pos.z);
  }
  const lowGeo = lowSleeperGeometry();
  lowGeo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(allInfo, 4));
  const low = new THREE.InstancedMesh(lowGeo, sleeperMat, count);
  low.instanceMatrix.array.set(allM); low.instanceMatrix.needsUpdate = true;
  low.name = 'sleepers'; low.receiveShadow = true; low.frustumCulled = false;
  group.add(low);

  const windowCount = Math.min(count, level === 0 ? 56 : level === 1 ? 96 : 128);
  const nearGeo = nearSleeperGeometry();
  const nearInfo = new THREE.InstancedBufferAttribute(new Float32Array(windowCount * 4), 4);
  nearInfo.setUsage(THREE.DynamicDrawUsage);
  nearGeo.setAttribute('aInfo', nearInfo);
  const near = new THREE.InstancedMesh(nearGeo, sleeperMat, windowCount);
  near.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  near.name = 'sleepers-detail'; near.receiveShadow = true; near.frustumCulled = false;
  group.add(near);

  // sleepers of the further tracks: never under the camera, and only 3 cm proud of the ballast: just their tops
  const ex = extra ? extra.sleepers() : null;
  if (ex && ex.n > 0) {
    const mb = new MeshBuilder(sleeperAttrs);
    const e = { color: [1, 1, 1], aMat: -1 };
    const X = 1.3, yt = -0.188, wt = 0.118;
    quadUV(mb, [-X, yt, wt], [X, yt, wt], [X, yt, -wt], [-X, yt, -wt], e, uvTop);
    const geo2 = mb.build();
    geo2.setAttribute('aInfo', new THREE.InstancedBufferAttribute(ex.info, 4));
    const far = new THREE.InstancedMesh(geo2, sleeperMat, ex.n);
    far.instanceMatrix.array.set(ex.M); far.instanceMatrix.needsUpdate = true;
    far.name = 'sleepers-2'; far.receiveShadow = true; far.frustumCulled = false;
    group.add(far);
  }

  // ---- per-frame: slide the detailed pool along the line to stay under the camera ------------------
  const nearQ = {}, fwd = new THREE.Vector3(), tanv = new THREE.Vector3();
  let curStart = -1;
  const STEP = 8; // sleepers; the pool moves in jumps so the buffers are rewritten a few times per second at most
  function placeWindow(start) {
    start = clamp(start, 0, count - windowCount);
    if (start === curStart) return;
    curStart = start;
    near.instanceMatrix.array.set(allM.subarray(start * 16, (start + windowCount) * 16));
    near.instanceMatrix.needsUpdate = true;
    nearInfo.array.set(allInfo.subarray(start * 4, (start + windowCount) * 4));
    nearInfo.needsUpdate = true;
    winUniform.value.set((kMin + start) * SLEEPER_PITCH - 0.3, (kMin + start + windowCount - 1) * SLEEPER_PITCH + 0.3);
  }
  function update(frame) {
    const cam = frame.camera;
    const n = track.nearest(cam.position.x, cam.position.z, nearQ);
    let sc = n.found ? n.s : frame.ride.s - 20;
    // bias the pool towards where the camera looks
    cam.getWorldDirection(fwd);
    track.tangentAt(sc, tanv);
    sc += clamp(fwd.dot(tanv) * 1.4, -1, 1) * 0.40 * windowCount * SLEEPER_PITCH;
    const start = Math.round((sc / SLEEPER_PITCH - kMin - windowCount / 2) / STEP) * STEP;
    placeWindow(start);
  }
  placeWindow(Math.round((world.stations[0].stopS / SLEEPER_PITCH - kMin - windowCount / 2) / STEP) * STEP);

  return { group, update, stations };
}
