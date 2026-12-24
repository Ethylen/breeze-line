// Lineside equipment: colour-light signals (with live aspects), relay cabinets, concrete cable
// troughs, kilometre posts, speed and whistle boards, and the guard rail on the sea wall.
// Everything static is merged into one mesh that uses the shared "hardware" material; the lit signal
// lenses and their glow are one small additive mesh on top.
import * as THREE from 'three';
import { MeshBuilder, flatBox, flatQuad, tube, smooth, clamp } from './util.js';
import { HW_ATTRS, MAT, makeHardwareMaterial, whiteUV } from './hardware.js';

const SIGNAL_X = -2.55;                 // signal post from the track centre (sea side, right of travel)
const LAMP_Y = [4.71, 4.35, 3.99];      // green, yellow, red lens centres above rail
const LAMP_Z = -0.145;                  // lens plane in front of the post axis (towards approaching trains)
const LAMP_COLORS = [[0.08, 1.0, 0.42], [1.0, 0.55, 0.04], [1.0, 0.05, 0.025]];

export function buildLineside(ctx, atlas, opts) {
  const { world, quality } = ctx;
  const track = world.track, level = quality.level;
  const group = new THREE.Group(); group.name = 'lineside';
  const main = new MeshBuilder(HW_ATTRS);
  const uv = whiteUV(atlas);
  const UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3();
  const leftH = new THREE.Vector3(), tanH = new THREE.Vector3(), M = new THREE.Matrix4(), M3 = new THREE.Matrix3();

  /** level track frame at s as a matrix (X = left/inland, Y = up, Z = direction of travel) */
  const frame = (s) => {
    track.pointAt(s, P); track.tangentAt(s, T);
    leftH.set(T.z, 0, -T.x).normalize(); tanH.set(T.x, 0, T.z).normalize();
    return M.makeBasis(leftH, UP, tanH).setPosition(P).clone();
  };
  const W = (s, l, y) => { track.pointAt(s, P); track.tangentAt(s, T); const h = Math.hypot(T.x, T.z); return [P.x + (T.z / h) * l, P.y + y, P.z - (T.x / h) * l]; };
  /** Build something in the local frame of `s` and append it to the merged mesh. */
  const emit = (s, build) => {
    const mb = new MeshBuilder(HW_ATTRS);
    build(mb);
    const m = frame(s); M3.setFromMatrix4(m);
    const base = main.count, d = mb.data;
    for (let i = 0; i < mb.count; i++) {
      P.set(d.position[i * 3], d.position[i * 3 + 1], d.position[i * 3 + 2]).applyMatrix4(m);
      N.set(d.normal[i * 3], d.normal[i * 3 + 1], d.normal[i * 3 + 2]).applyMatrix3(M3);
      main.vertex({ position: [P.x, P.y, P.z], normal: [N.x, N.y, N.z], uv: [d.uv[i * 2], d.uv[i * 2 + 1]], color: [d.color[i * 3], d.color[i * 3 + 1], d.color[i * 3 + 2]], aMat: d.aMat[i] });
    }
    for (let i = 0; i < mb.index.length; i++) main.index.push(mb.index[i] + base);
    return m;
  };

  // ---- materials (vertex attributes) ----
  const galv = { color: [0.47, 0.48, 0.49], aMat: MAT.galv, uv };
  const conc = { color: [0.45, 0.43, 0.39], aMat: MAT.concrete, uv };
  const black = { color: [0.018, 0.018, 0.02], aMat: MAT.matte, uv };
  const darkGrey = { color: [0.07, 0.072, 0.075], aMat: MAT.paint, uv };
  const cabinetGrey = { color: [0.50, 0.52, 0.50], aMat: MAT.paint, uv };

  /** A plate in the local XY plane showing an atlas rect; `front` = -1 faces -Z (towards approaching trains). */
  const plate = (mb, rect, x0, y0, x1, y1, z, extra = { color: [0.85, 0.85, 0.83], aMat: MAT.gloss }, backExtra = galv) => {
    const r = atlas.rects[rect];
    // front (facing -Z): u runs from +x to -x so that the lettering reads correctly
    flatQuad(mb, [x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], extra, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
    if (backExtra) flatQuad(mb, [x0, y0, z + 0.004], [x1, y0, z + 0.004], [x1, y1, z + 0.004], [x0, y1, z + 0.004], backExtra);
  };
  const disc = (mb, cx, cy, z, r, n, extra) => {
    const c = mb.vertex({ ...extra, position: [cx, cy, z], normal: [0, 0, -1] });
    const ring = [];
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; ring.push(mb.vertex({ ...extra, position: [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z], normal: [0, 0, -1] })); }
    for (let k = 0; k < n; k++) mb.tri(c, ring[(k + 1) % n], ring[k]);
  };

  // =================================================================================================
  // Signals
  // =================================================================================================
  const signals = [];
  const lampSpots = [];     // { pos: Vector3, dir: Vector3, color, index }
  opts.signalS.forEach((s, si) => {
    const m = emit(s, (mb) => {
      const X = SIGNAL_X;
      // foundation, post, cap
      flatBox(mb, X - 0.3, -1.4, -0.3, X + 0.3, -0.58, 0.3, conc, 'xXYzZ');
      tube(mb, [[X, -0.58, 0], [X, 5.05, 0]], 0.07, level >= 1 ? 10 : 6, { ...galv }, { caps: true });
      flatBox(mb, X - 0.11, -0.58, -0.11, X + 0.11, -0.555, 0.11, galv, 'xXYzZ');
      // head: backboard with chamfered corners, lamp housing behind it
      const yc = LAMP_Y[1], hw = 0.27, hh = 0.74, ch = 0.11, zb = LAMP_Z + 0.012;
      const oct = [[-hw + ch, -hh], [hw - ch, -hh], [hw, -hh + ch], [hw, hh - ch], [hw - ch, hh], [-hw + ch, hh], [-hw, hh - ch], [-hw, -hh + ch]];
      const c0 = mb.vertex({ ...black, position: [X, yc, zb], normal: [0, 0, -1] });
      const ids = oct.map(([x, y]) => mb.vertex({ ...black, position: [X + x, yc + y, zb], normal: [0, 0, -1] }));
      for (let k = 0; k < 8; k++) mb.tri(c0, ids[(k + 1) % 8], ids[k]);
      const c1 = mb.vertex({ ...darkGrey, position: [X, yc, zb + 0.006], normal: [0, 0, 1] });
      const ids2 = oct.map(([x, y]) => mb.vertex({ ...darkGrey, position: [X + x, yc + y, zb + 0.006], normal: [0, 0, 1] }));
      for (let k = 0; k < 8; k++) mb.tri(c1, ids2[k], ids2[(k + 1) % 8]);
      flatBox(mb, X - 0.16, yc - 0.58, zb + 0.006, X + 0.16, yc + 0.58, 0.11, darkGrey, 'xXyYZ');
      flatBox(mb, X - 0.09, yc - 0.2, -0.09, X + 0.09, yc + 0.2, 0.09, galv, 'xXyY');      // clamp to the post
      // lenses (dark glass when unlit) with long hoods
      for (let k = 0; k < 3; k++) {
        const ly = LAMP_Y[k];
        disc(mb, X, ly, LAMP_Z, 0.105, level >= 1 ? 12 : 8, { color: LAMP_COLORS[k].map((c) => 0.012 + c * 0.03), aMat: MAT.gloss, uv });
        const n = level >= 1 ? 8 : 5, R = 0.128, Lh = 0.24;
        for (let j = 0; j < n; j++) {
          const a0 = -0.25 + (j / n) * (Math.PI + 0.5), a1 = -0.25 + ((j + 1) / n) * (Math.PI + 0.5);
          const p = (a, z) => [X + Math.cos(a) * R, ly + Math.sin(a) * R, z];
          // the hood is cut back towards its lower edges
          const z0 = LAMP_Z - Lh * (0.45 + 0.55 * Math.max(0, Math.sin(a0))), z1 = LAMP_Z - Lh * (0.45 + 0.55 * Math.max(0, Math.sin(a1)));
          flatQuad(mb, p(a0, zb), p(a1, zb), p(a1, z1), p(a0, z0), black);     // outside
          flatQuad(mb, p(a1, zb), p(a0, zb), p(a0, z0), p(a1, z1), black);     // inside
        }
      }
      // identification plate, junction box, cable conduit
      plate(mb, si === 0 ? 'sigA' : 'sigB', X - 0.17, 3.2, X + 0.17, 3.34, -0.075, { color: [0.8, 0.8, 0.78], aMat: MAT.gloss }, null);
      flatBox(mb, X - 0.13, 0.25, 0.07, X + 0.13, 0.62, 0.21, cabinetGrey, 'xXyYzZ');
      tube(mb, [[X + 0.05, 0.25, 0.14], [X + 0.05, -0.56, 0.14]], 0.02, 5, { ...black });
      // access ladder behind the post with a small landing
      if (level >= 1) {
        const lz = 0.42, lx = 0.19;
        for (const sx of [-1, 1]) flatBox(mb, X + sx * lx - 0.012, -0.6, lz - 0.025, X + sx * lx + 0.012, 4.05, lz + 0.025, galv, 'xXYzZ');
        for (let y = -0.3; y < 3.95; y += 0.28) flatBox(mb, X - lx, y - 0.011, lz - 0.011, X + lx, y + 0.011, lz + 0.011, galv, 'yYzZ');
        flatBox(mb, X - 0.34, 3.03, 0.1, X + 0.34, 3.06, 0.72, galv, 'xXyYzZ');             // landing
        for (const [bx, bz] of [[-0.33, 0.71], [0.33, 0.71], [-0.33, 0.12], [0.33, 0.12]]) flatBox(mb, X + bx - 0.014, 3.06, bz - 0.014, X + bx + 0.014, 4.1, bz + 0.014, galv, 'xXzZ');
        tube(mb, [[X - 0.33, 4.1, 0.12], [X - 0.33, 4.1, 0.71], [X + 0.33, 4.1, 0.71], [X + 0.33, 4.1, 0.12]], 0.016, 5, { ...galv });
        tube(mb, [[X - 0.33, 3.58, 0.12], [X - 0.33, 3.58, 0.71], [X + 0.33, 3.58, 0.71], [X + 0.33, 3.58, 0.12]], 0.012, 4, { ...galv });
      }
    });
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(m);
    for (let k = 0; k < 3; k++) {
      lampSpots.push({ pos: new THREE.Vector3(SIGNAL_X, LAMP_Y[k], LAMP_Z - 0.004).applyMatrix4(m), dir, color: LAMP_COLORS[k], index: si * 3 + k });
    }
    const head = new THREE.Vector3(SIGNAL_X, LAMP_Y[1], LAMP_Z).applyMatrix4(m);
    signals.push({ station: si, s, x: head.x, y: head.y, z: head.z, aspect: 'red', facing: dir.clone() });

    // relay cabinet on a plinth a little beyond the signal (clear of the platform-end views)
    const cs = s + 9, cl = -4.05;
    const cp = W(cs, cl, 0), g = world.height(cp[0], cp[2]) - cp[1];
    emit(cs, (mb) => {
      const y0 = Math.max(g, -0.8) + 0.14, hw = 0.5, hd = 0.24, top = y0 + 1.3;
      flatBox(mb, cl - 0.42, g - 0.6, -0.68, cl + 0.42, y0, 0.68, conc, 'xXYzZ');
      flatBox(mb, cl - hd, y0, -hw, cl + hd, top, hw, cabinetGrey, 'xXzZ');
      flatBox(mb, cl - hd - 0.035, top, -hw - 0.035, cl + hd + 0.035, top + 0.04, hw + 0.035, cabinetGrey, 'xXyYzZ');
      // door seam, hinges and handle on the track side (+x)
      const xf = cl + hd + 0.003;
      flatBox(mb, xf - 0.002, y0 + 0.04, -0.006, xf + 0.001, top - 0.04, 0.006, black, 'X');
      for (const z of [-0.14, 0.14]) flatBox(mb, xf, y0 + 0.62, z - 0.012, xf + 0.03, y0 + 0.78, z + 0.012, galv, 'XyYzZ');
      for (const z of [-0.46, 0.46]) for (const y of [0.2, 1.1]) flatBox(mb, xf, y0 + y - 0.05, z - 0.012, xf + 0.012, y0 + y + 0.05, z + 0.012, galv, 'XyYzZ');
      // label and hazard sticker (plates facing +x: built as quads directly)
      const lab = (rect, z0, z1, ya, yb) => {
        const r = atlas.rects[rect], e = { color: [0.85, 0.85, 0.83], aMat: MAT.paint };
        flatQuad(mb, [xf + 0.002, ya, z1], [xf + 0.002, ya, z0], [xf + 0.002, yb, z0], [xf + 0.002, yb, z1], e, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
      };
      lab('cabinetLabel', -0.42, -0.2, top - 0.2, top - 0.108);
      lab('hazard', 0.24, 0.4, top - 0.24, top - 0.103);
    });
  });

  // =================================================================================================
  // Boards and posts
  // =================================================================================================
  const board = (s, l, rect, w, h, yc, postR = 0.03) => {
    const p = W(s, l, 0), g = clamp(world.height(p[0], p[2]) - p[1], -1.6, -0.55);
    emit(s, (mb) => {
      tube(mb, [[l, g - 0.1, 0], [l, yc + h / 2 - 0.02, 0]], postR, 6, { ...galv }, { caps: true });
      plate(mb, rect, l - w / 2, yc - h / 2, l + w / 2, yc + h / 2, -postR - 0.006);
    });
  };
  for (const b of opts.boards) board(b.s, b.l, b.rect, b.w, b.h, b.y);
  // kilometre posts on the land side, every 200 m
  opts.kmPosts.forEach((s, i) => { if (atlas.rects['km' + i]) board(s, 3.45, 'km' + i, 0.26, 0.39, 0.72, 0.025); });

  // =================================================================================================
  // Concrete cable trough along the land-side cess (not at platforms, not on the viaduct)
  // =================================================================================================
  {
    const r = atlas.rects.trough, SEG = level === 0 ? 8 : 4, L0 = 2.80, L1 = 3.20, Y = -0.668, YB = -0.80;
    const e = { color: [0.50, 0.48, 0.44], aMat: MAT.concrete };
    const blocked = (s) => opts.noTrough.some(([a, b]) => s > a && s < b);
    for (let s = 6; s + SEG < track.length - 6; s += SEG) {
      if (blocked(s) || blocked(s + SEG)) continue;
      const a0 = W(s, L0, Y), a1 = W(s, L1, Y), b0 = W(s + SEG, L0, Y), b1 = W(s + SEG, L1, Y);
      const rep = SEG / 4;      // the atlas strip shows eight 0.5 m lids
      flatQuad(main, a0, b0, b1, a1, e, [[r[0], r[1]], [r[0] + (r[2] - r[0]) * Math.min(1, rep), r[1]], [r[0] + (r[2] - r[0]) * Math.min(1, rep), r[3]], [r[0], r[3]]]);
      const ev = { ...e, uv };
      flatQuad(main, W(s, L0, YB), W(s + SEG, L0, YB), b0, a0, ev);
      if (level >= 1) flatQuad(main, W(s + SEG, L1, YB), W(s, L1, YB), a1, b1, ev);
    }
  }

  // =================================================================================================
  // Guard rail on the sea wall coping
  // =================================================================================================
  if (opts.seaWall) {
    const sw = opts.seaWall, PITCH = level === 0 ? 3.0 : 2.0;
    const s0 = sw.s0 + 21, s1 = sw.s1 - 1.0, n = Math.round((s1 - s0) / PITCH);
    const top = [], mid = [];
    const steel = { color: [0.44, 0.45, 0.46], aMat: MAT.galv, uv };
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n, l = sw.faceAt(s) + 0.2, y = sw.topAt(s);
      const b = W(s, l, y), t = [b[0], b[1] + 1.08, b[2]];
      // post: flat-sided tube with a base plate
      tube(main, [b, t], 0.024, 4, { ...steel }, { phase: Math.PI / 4 });
      flatBox(main, b[0] - 0.07, b[1], b[2] - 0.07, b[0] + 0.07, b[1] + 0.012, b[2] + 0.07, steel, 'xXYzZ');
      top.push([t[0], t[1] + 0.01, t[2]]); mid.push([b[0], b[1] + 0.56, b[2]]);
    }
    tube(main, top, 0.024, level === 0 ? 4 : 6, { ...steel });
    tube(main, mid, 0.017, level === 0 ? 3 : 5, { ...steel });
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
    for (const [size, bill] of [[0.105, 0], [0.5, 1]]) {
      const id = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((c) => lb.vertex({
        position: [sp.pos.x, sp.pos.y, sp.pos.z], color: sp.color, aCorner: c, aInfo: [size, sp.index, bill], aDirn: [sp.dir.x, sp.dir.y, sp.dir.z],
      }));
      lb.quad(id[0], id[1], id[2], id[3]);
    }
  }
  const lampMat = new THREE.ShaderMaterial({
    name: 'bl-signal-lamps',
    uniforms: { uLamp: { value: lampLevel }, uResolution: ctx.uniforms.uResolution },
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${ctx.GLSL.common}
      attribute vec3 color; attribute vec2 aCorner; attribute vec3 aInfo; attribute vec3 aDirn;
      uniform float uLamp[${lampSpots.length}];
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
          // glow: a camera-facing halo, never smaller than a few pixels so the aspect reads from afar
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
        // lens: bright LED cluster with a hot core; glow: soft halo
        float lens = (1.0 - smoothstep(0.9, 1.0, r)) * (0.55 + 1.6 * exp(-r * r * 3.0)) * 16.0;
        float halo = (exp(-r * r * 11.0) * 0.55 + exp(-r * r * 3.0) * 0.10) * (1.0 - smoothstep(0.7, 1.0, r));
        vec3 c = mix(vColor, vec3(1.0), 0.12) * vLevel * mix(lens, halo, vGlow);
        c *= 1.0 - blFogAmount(cameraPosition, vWorldPos);      // additive light: attenuate, do not add fog colour
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const lamps = new THREE.Mesh(lb.build(), lampMat);
  lamps.name = 'signal-lamps'; lamps.frustumCulled = false; lamps.renderOrder = 3;
  group.add(lamps);

  // ---- aspects -------------------------------------------------------------------------------------
  // Station A: red, clears to green shortly before departure, back to red once the train has passed.
  // Station B (the far end of the ride): red.
  function update(frameInfo) {
    const t = frameInfo.time, rideS = frameInfo.ride.s;
    for (let i = 0; i < signals.length; i++) {
      const sg = signals[i];
      let green = 0;
      if (i === 0) {
        const passed = smooth(sg.s + 2, sg.s + 5, rideS);
        green = smooth(opts.clearAt, opts.clearAt + 0.18, t) * (1 - passed);
      }
      lampLevel[i * 3] = green; lampLevel[i * 3 + 1] = 0; lampLevel[i * 3 + 2] = 1 - green;
      sg.aspect = green > 0.5 ? 'green' : 'red';
    }
  }
  return { group, signals, update };
}
