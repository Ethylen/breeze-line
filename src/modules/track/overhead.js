// Overhead line equipment: galvanised H-section masts with cantilevers (instanced), and the wires
// (contact wire with stagger, sagging messenger wire, droppers, aerial earth wire) drawn as
// camera-facing ribbons that never get thinner than about a pixel.
//
// Mast geometry lives in the LEVEL track frame of its position: x = lateral (+ = inland), y = height
// above top of rail, z = along the line. The mast stands on the sea side at x = -MAST_X.
import * as THREE from 'three';
import { MeshBuilder, flatBox, tube, lathe, clamp } from './util.js';
import { HW_ATTRS, MAT, makeHardwareMaterial, whiteUV } from './hardware.js';

export const MAST_X = 3.0;             // mast axis from the track centre
const PIER_MAST_X = 3.36;              // on the viaduct the mast stands on a corbel outside the parapet
const MAST_TOP = 7.6, MAST_BASE = -0.6;
const SYSTEM_HEIGHT = 1.25;            // messenger above contact wire at the supports
const EARTH_Y = 7.42, EARTH_DX = -0.27; // aerial earth wire: height above rail, offset from the mast axis

/** Where the masts stand: [{ s, onPier }] */
export function mastStations(ctx, opts) {
  const track = ctx.world.track, L = track.length;
  const spanAt = (s) => {
    let k = 0;
    for (let d = 0; d <= 50; d += 10) k = Math.max(k, Math.abs(track.curvatureAt(Math.min(L, s + d))));
    return clamp(Math.sqrt(3.2 / Math.max(k, 1e-6)), 27, 50);   // keeps the chord within ~0.4 m of the track centre
  };
  const out = [];
  const anchors = [14, opts.bridge.a - 2.6, opts.pierS, opts.bridge.b + 2.6, L - 14];
  for (let a = 0; a < anchors.length - 1; a++) {
    const s0 = anchors[a], s1 = anchors[a + 1];
    const list = [s0];
    let s = s0;
    while (s < s1) { s += spanAt(s); list.push(s); }
    // drop the overshoot and stretch the rest so that the last mast lands exactly on the anchor
    if (list.length > 2 && list[list.length - 1] - s1 > 0.5 * (list[list.length - 1] - list[list.length - 2])) list.pop();
    const scale = (s1 - s0) / (list[list.length - 1] - s0);
    for (let i = 0; i < list.length - 1; i++) out.push({ s: s0 + (list[i] - s0) * scale, onPier: a === 2 && i === 0 });
  }
  out.push({ s: anchors[anchors.length - 1], onPier: false });
  // keep clear of the signals and of terrain boulders
  const rocks = ctx.shared.terrain?.rockInstances || [];
  const P = new THREE.Vector3(), T = new THREE.Vector3();
  for (const m of out) {
    if (m.onPier) continue;
    for (const sg of opts.keepClear) if (Math.abs(m.s - sg) < 7) m.s = sg + (m.s >= sg ? 7 : -7);
    for (let tries = 0; tries < 4; tries++) {
      track.pointAt(m.s, P); track.tangentAt(m.s, T);
      const x = P.x - T.z * MAST_X, z = P.z + T.x * MAST_X;   // sea side = -left
      if (!rocks.some((r) => Math.hypot(r.x - x, r.z - z) < (r.r || 1) + 0.7)) break;
      m.s += 2.5;
    }
  }
  return out;
}

/** One mast with foundation and cantilever. Contact wire reference position: x = 0, y = contactY. */
function mastGeometry(ctx, atlas) {
  const level = ctx.quality.level;
  const mb = new MeshBuilder({ ...HW_ATTRS, aShift: 1 });
  const uv = whiteUV(atlas);
  const galv = { color: [0.47, 0.48, 0.49], aMat: MAT.galv, uv };
  const alu = { color: [0.56, 0.57, 0.58], aMat: MAT.galv, uv };
  const conc = { color: [0.44, 0.42, 0.38], aMat: MAT.concrete, uv, aShift: -1 };
  const X0 = -MAST_X, CY = ctx.TRAIN.contactWireY;

  // ---- foundation: concrete block with a chamfered top, mostly buried in the cess ----
  flatBox(mb, X0 - 0.36, -1.7, -0.36, X0 + 0.36, -0.66, 0.36, conc, 'xXzZ');
  flatBox(mb, X0 - 0.31, -0.66, -0.31, X0 + 0.31, MAST_BASE - 0.022, 0.31, conc, 'xXYzZ');
  // base plate, anchor bolts and stiffener gussets
  flatBox(mb, X0 - 0.19, MAST_BASE - 0.022, -0.17, X0 + 0.19, MAST_BASE, 0.17, galv, 'xXYzZ');
  if (level >= 1) for (const bx of [-0.15, 0.15]) for (const bz of [-0.13, 0.13]) {
    flatBox(mb, X0 + bx - 0.017, MAST_BASE, bz - 0.017, X0 + bx + 0.017, MAST_BASE + 0.05, bz + 0.017, galv, 'xXYzZ');
  }
  // ---- H-section (HEB 220-like): flanges parallel to the track, web across ----
  const D = 0.11, B = 0.11, TF = 0.016, TW = 0.006;
  flatBox(mb, X0 - D, MAST_BASE, -B, X0 - D + TF, MAST_TOP, B, galv, 'xXYzZ');
  flatBox(mb, X0 + D - TF, MAST_BASE, -B, X0 + D, MAST_TOP, B, galv, 'xXYzZ');
  flatBox(mb, X0 - D + TF, MAST_BASE, -TW, X0 + D - TF, MAST_TOP, TW, galv, 'YzZ');
  // number plate (black on white enamel) facing approaching trains
  {
    const r = atlas.rects.mastPlate, e = { color: [0.82, 0.82, 0.8], aMat: MAT.gloss };
    const y0 = 1.75, y1 = 2.03, z = -B - 0.004;
    const a = mb.vertex({ ...e, position: [X0 + 0.1, y0, z], normal: [0, 0, -1], uv: [r[0], r[1]] });
    const b = mb.vertex({ ...e, position: [X0 - 0.1, y0, z], normal: [0, 0, -1], uv: [r[2], r[1]] });
    const c = mb.vertex({ ...e, position: [X0 - 0.1, y1, z], normal: [0, 0, -1], uv: [r[2], r[3]] });
    const d = mb.vertex({ ...e, position: [X0 + 0.1, y1, z], normal: [0, 0, -1], uv: [r[0], r[3]] });
    mb.quad(a, b, c, d);
  }

  // ---- cantilever --------------------------------------------------------------------------------
  // A tube whose points carry individual aShift weights (written after the fact: `tube` emits its
  // vertices ring by ring).
  const sides = level >= 2 ? 6 : level === 1 ? 5 : 4;
  const tubeS = (pts, radius, n, extra, shifts) => {
    const start = mb.count;
    tube(mb, pts, radius, n, extra, { caps: false });
    for (let i = 0; i < pts.length; i++) for (let k = 0; k < n; k++) mb.data.aShift[start + i * n + k] = shifts[i];
  };
  const xm = X0 + D;                                           // mast face towards the track
  const A = [xm + 0.03, 6.95, 0], Bp = [0.14, CY + SYSTEM_HEIGHT + 0.085, 0];   // top tube
  const C = [xm + 0.03, CY + 0.22, 0];                         // bracket tube foot
  const lerp3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  const Dp = lerp3(A, Bp, 0.86);                               // where the bracket tube meets the top tube
  const DSHIFT = 0.80;
  // mast clamps (swivel brackets)
  for (const y of [A[1], C[1]]) flatBox(mb, X0 - D - 0.012, y - 0.06, -B - 0.012, xm + 0.035, y + 0.06, B + 0.012, galv, 'xXyYzZ');
  // insulators: glazed brown porcelain sheds on a core, between the clamp and the tube
  const INS = 0.46, sheds = level >= 2 ? 5 : level === 1 ? 4 : 3, insSides = level >= 2 ? 7 : level === 1 ? 6 : 5;
  const insul = (p, q) => {
    const e = lerp3(p, q, INS / len(p, q));
    const prof = [[0, 0.028]];
    for (let i = 0; i < sheds; i++) {
      const t0 = 0.08 + (i / sheds) * 0.84, dt = 0.84 / sheds;
      prof.push([t0, 0.03], [t0 + dt * 0.4, 0.072]);          // saw-tooth sheds: two rings each
    }
    prof.push([1, 0.028]);
    lathe(mb, p, e, prof, insSides, { color: [0.21, 0.075, 0.045], aMat: MAT.gloss, uv });
    return e;
  };
  const A1 = insul(A, Bp), C1 = insul(C, Dp);
  tubeS([A1, lerp3(A1, Bp, 0.05), Bp], 0.021, sides, alu, [0, 0, 1]);
  tubeS([C1, lerp3(C1, Dp, 0.05), Dp], 0.026, sides, alu, [0, 0, DSHIFT]);
  // registration tube, roughly level, from the bracket tube out over the track
  const E = lerp3(C1, Dp, 0.10), G = [0.72, CY + 0.40, 0];
  tubeS([E, G], 0.017, sides, alu, [0, 1]);
  // its support wire up to the top tube
  tubeS([[0.5, CY + 0.40, 0], [0.02, Bp[1] + 0.01, 0]], 0.0045, 3, galv, [1, 1]);
  // steady arm: a light curved arm from the registration tube down to the contact wire clip
  const H = [-0.62, CY + 0.385, 0.03];
  tubeS([H, [-0.36, CY + 0.15, 0.03], [-0.02, CY + 0.035, 0.012]], 0.011, Math.max(3, sides - 2), alu, [0.55, 0.75, 1]);
  // clamps: steady-arm hook, contact wire clip, messenger wire clamp, tube joint
  const clampBox = (x, y, hx, hy, hz, shift) => {
    const start = mb.count;
    flatBox(mb, x - hx, y - hy, -hz, x + hx, y + hy, hz, galv, 'xXyYzZ');
    for (let i = start; i < mb.count; i++) mb.data.aShift[i] = shift;
  };
  clampBox(H[0], H[1] + 0.012, 0.03, 0.03, 0.045, 0.55);
  clampBox(0, CY + 0.022, 0.018, 0.022, 0.05, 1);
  clampBox(0, CY + SYSTEM_HEIGHT + 0.03, 0.022, 0.04, 0.06, 1);
  clampBox(Dp[0], Dp[1] - 0.015, 0.04, 0.05, 0.035, DSHIFT);
  // ---- earth wire bracket at the mast head ----
  flatBox(mb, X0 + EARTH_DX - 0.02, EARTH_Y - 0.045, -0.02, X0 - D, EARTH_Y - 0.005, 0.02, galv, 'xyYzZ');
  return mb.build();
}

/** Wires as ribbons expanded in the vertex shader. */
export function wireMaterial(ctx) {
  return new THREE.ShaderMaterial({
    name: 'bl-wires',
    uniforms: { uResolution: ctx.uniforms.uResolution },
    alphaToCoverage: true, fog: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${ctx.GLSL.common}
      attribute vec3 aDir; attribute vec3 aParam;       // aParam = (side -1/+1, radius, kind)
      uniform vec2 uResolution;
      varying vec3 vWorldPos; varying vec3 vTan; varying vec3 vSide; varying float vAlpha; varying float vAcross; varying float vKind;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 toCam = cameraPosition - wp.xyz;
        float dist = length(toCam);
        vec3 side = cross(aDir, toCam);
        float sl = length(side);
        side = sl > 1e-5 ? side / sl : vec3(1.0, 0.0, 0.0);
        // world size of a pixel at this distance: the ribbon never gets narrower than ~1.3 px;
        // what it gains in width it loses in coverage
        float px = 2.0 * dist / (projectionMatrix[1][1] * uResolution.y);
        float hw = max(aParam.y, 0.55 * px);
        vAlpha = aParam.y / hw;
        wp.xyz += side * (aParam.x * hw);
        vWorldPos = wp.xyz; vTan = aDir; vSide = side; vAcross = aParam.x; vKind = aParam.z;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${ctx.GLSL.common}
      varying vec3 vWorldPos; varying vec3 vTan; varying vec3 vSide; varying float vAlpha; varying float vAcross; varying float vKind;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 T = normalize(vTan);
        // round wire: normal fans from one silhouette to the other
        float ax = clamp(vAcross, -1.0, 1.0);
        vec3 N = normalize(normalize(vSide) * ax + V * sqrt(max(1.0 - ax * ax, 0.0)));
        // hard-drawn copper contact wire (dark oxide, brighter worn underside), bronze / steel strands
        vec3 albedo = vKind < 0.5 ? mix(vec3(0.060, 0.045, 0.034), vec3(0.25, 0.145, 0.085), smoothstep(-0.2, -0.9, N.y))
                                  : vec3(0.070, 0.066, 0.058);
        float ndl = max(dot(N, BL_SUN_DIR), 0.0);
        vec3 sunC = BL_SUN_COLOR * BL_SUN_INTENSITY;
        vec3 amb = mix(vec3(0.30, 0.21, 0.15), blSkyColor(vec3(0.0, 1.0, 0.0)) * 1.2, N.y * 0.5 + 0.5);
        vec3 color = albedo * (sunC * ndl / BL_PI * 2.2 + amb);
        // stranded metal: the sun's highlight runs along the wire wherever the half vector is square to it
        vec3 Hv = normalize(BL_SUN_DIR + V);
        float th = dot(T, Hv);
        color += sunC * exp(-th * th * 90.0) * pow(max(dot(N, Hv), 0.0), 6.0) * 0.16;
        // coverage: sub-pixel wires fade instead of breaking into dots; dithered because
        // alpha-to-coverage has only a few levels; nothing left beyond ~700 m
        float dist = length(cameraPosition - vWorldPos);
        float a = pow(clamp(vAlpha, 0.0, 1.0), 0.75);
        // (droppers are hair-thin: they are gone after ~150 m, the running wires stay as a faint line)
        a = vKind > 1.5 ? a * (1.0 - smoothstep(50.0, 160.0, dist)) : max(a, 0.2) * (1.0 - smoothstep(300.0, 700.0, dist));
        a += (blHash12(gl_FragCoord.xy) - 0.5) * 0.25 * step(a, 0.98);
        gl_FragColor = vec4(color, clamp(a, 0.0, 1.0));
        gl_FragColor.rgb = blApplyFog(gl_FragColor.rgb, cameraPosition, vWorldPos);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * opts: { bridge: {a, b} (viaduct zone incl. wing walls), pierS (s of the pier that carries a mast),
 *         keepClear: [s, ...] (signals) }
 */
export function buildOverhead(ctx, atlas, opts) {
  const { world, TRAIN } = ctx;
  const track = world.track;
  const group = new THREE.Group(); group.name = 'overhead-line';
  const UP = new THREE.Vector3(0, 1, 0);
  const F = {}, leftH = new THREE.Vector3(), tanH = new THREE.Vector3(), O = new THREE.Vector3(), M = new THREE.Matrix4();
  const CY = TRAIN.contactWireY;

  const list = mastStations(ctx, opts);
  const n = list.length;
  const geo = mastGeometry(ctx, atlas);
  const inst = new Float32Array(n * 2);
  const mesh = new THREE.InstancedMesh(geo, makeHardwareMaterial(ctx, atlas, { shift: true }), n);
  mesh.name = 'masts'; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;

  const contact = [], messenger = [], earth = [], masts = [];
  for (let i = 0; i < n; i++) {
    const m = list[i], s = m.s;
    track.frameAt(s, F);
    leftH.set(F.tan.z, 0, -F.tan.x).normalize();
    tanH.set(F.tan.x, 0, F.tan.z).normalize();
    // stagger: all to the outside of a curve (the chord cuts the inside), zig-zag on the straights
    const span = i < n - 1 ? list[i + 1].s - s : s - list[i - 1].s;
    const k = track.curvatureAt(s);
    const mid = k * span * span / 8;
    const a = Math.min(0.22, Math.abs(mid) / 2);
    const stagger = -Math.sign(k) * a + (i % 2 ? 1 : -1) * Math.max(0, 0.2 - a);
    const c = F.pos.clone().addScaledVector(F.up, CY).addScaledVector(F.left, stagger);
    const dx = m.onPier ? -(PIER_MAST_X - MAST_X) : 0;
    O.copy(F.pos).addScaledVector(leftH, dx);
    M.makeBasis(leftH, UP, tanH).setPosition(O);
    mesh.setMatrixAt(i, M);
    inst[i * 2] = c.clone().sub(O).dot(leftH); inst[i * 2 + 1] = m.onPier ? 1 : 0;
    contact.push(c);
    messenger.push(c.clone().addScaledVector(UP, SYSTEM_HEIGHT));
    earth.push(O.clone().addScaledVector(leftH, -MAST_X + EARTH_DX).addScaledVector(UP, EARTH_Y));
    const base = O.clone().addScaledVector(leftH, -MAST_X);
    masts.push({ s, x: base.x, y: base.y, z: base.z, height: MAST_TOP, onPier: m.onPier });
  }
  geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 2));
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);

  // ---- wires ------------------------------------------------------------------------------------
  const wb = new MeshBuilder({ position: 3, aDir: 3, aParam: 3 });
  const dir = new THREE.Vector3();
  /** One ribbon through the points (each point becomes a pair of vertices). */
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
  const level = ctx.quality.level;
  const SEG = level === 0 ? 4 : 8;                       // messenger segments per span = dropper spacing
  const R_CONTACT = 0.0105, R_MESS = 0.0095, R_DROP = 0.0045, R_EARTH = 0.008;
  const mess = [], ew = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < n - 1; i++) {
    const span = list[i + 1].s - list[i].s;
    const sag = 0.72 * (span / 50) ** 2, sagE = 0.55 * (span / 50) ** 2;
    for (let j = 0; j < SEG; j++) {
      const t = j / SEG, drop = 4 * t * (1 - t);
      const pm = messenger[i].clone().lerp(messenger[i + 1], t); pm.y -= sag * drop;
      mess.push(pm);
      const pe = earth[i].clone().lerp(earth[i + 1], t); pe.y -= sagE * drop;
      ew.push(pe);
      if (j > 0) {                                       // dropper down to the contact wire
        a.copy(contact[i]).lerp(contact[i + 1], t);
        b.copy(pm);
        ribbon([a.clone(), b.clone()], R_DROP, 2);
      }
    }
  }
  mess.push(messenger[n - 1]); ew.push(earth[n - 1]);
  ribbon(contact, R_CONTACT, 0);
  ribbon(mess, R_MESS, 1);
  ribbon(ew, R_EARTH, 1);
  const wires = new THREE.Mesh(wb.build(), wireMaterial(ctx));
  wires.name = 'wires'; wires.frustumCulled = false;
  group.add(wires);

  return { group, masts };
}
