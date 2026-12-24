// Tall palms: coconut-style (slender curved trunk, long arching fronds) and date-style (stout straight trunk,
// dense stiff crown). Trunks go into the shared wood mesh; all fronds of all palms are ONE merged mesh of
// alpha-tested strips carrying the painted pinnate-leaf texture (rachis + individual leaflets). Each strip
// follows the arc of its rachis and is folded along it so the leaflets hang (or, on date palms, rise in a V).
// The wind bends the trunk, folds the whole crown downwind, heaves each frond and ripples its leaflets.
import * as THREE from 'three';
import { makeRng } from '../../core/noise.js';
import { vertPars, vertEnd, fragPars, fragEnd, depthFragment } from './shading.js';
import { limitShadowRange } from './woody.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180, GOLDEN = 2.39996;
const lerp = (a, b, t) => a + (b - a) * t;

const WIND = /* glsl */`
attribute vec4 aPalm;     // root x, root z, phase, trunk deflection at the crown (m per unit sway)
attribute vec4 aFrond;    // t along the rachis 0..1, leaflet coordinate -1..1 (0 = rachis), azimuth (rad), length (m)
attribute vec2 aFrond2;   // flexibility, random
vec3 palmWind(vec3 p) {
  vec2 root = aPalm.xy;
  float g = blGust(root, uTime);
  p.xz += blSway(root, uTime, aPalm.z) * aPalm.w;                  // the crown rides on the swaying trunk
  float t = aFrond.x, leaf = aFrond.y, L = aFrond.w, flex = aFrond2.x, rnd = aFrond2.y;
  vec2 fd = vec2(cos(aFrond.z), sin(aFrond.z));
  float along = dot(fd, BL_WIND_DIR);                             // +1: the frond points downwind
  float bend = t * t * L * flex;
  // the breeze folds the crown downwind: windward fronds are lifted and blown back, leeward ones stream out
  float push = (0.07 + 0.24 * g) * bend;
  p.xz += BL_WIND_DIR * push;
  p.y -= along * push * 0.5 + (1.0 - abs(along)) * push * 0.15;
  // slow heave of each frond, a wave running out to the tip
  float ph = rnd * 40.0 + aPalm.z * 20.0;
  float heave = sin(uTime * (1.25 + rnd * 0.9) + ph - t * 2.4);
  p.y += heave * bend * 0.05 * (0.45 + g);
  p.xz += vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x) * cos(uTime * (0.9 + rnd * 0.7) + ph) * bend * 0.035 * (0.45 + g);
  // leaflets ripple and flutter, strongest at their tips and towards the end of the frond
  float fl = sin(uTime * (6.0 + 4.5 * rnd) - t * 12.0 + ph + leaf * 2.1) + 0.5 * sin(uTime * 11.3 + t * 31.0 + ph * 1.7);
  p.y += fl * abs(leaf) * (0.3 + 0.7 * t) * L * 0.012 * (0.35 + g) * (0.5 + flex);
  return p;
}`;

const VERT = (GLSL) => /* glsl */`
#define VEG_SHADOW_PUSH 0.22
${vertPars(GLSL)}
${WIND}
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec3 aTint;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vTint;
varying float vT;
void main() {
  vec3 wp = palmWind(position);
  vN = aNormal; vUv = aUv; vTint = aTint; vT = aFrond.x;
  ${vertEnd}
}`;

const FRAG = (GLSL) => /* glsl */`
${fragPars(GLSL)}
uniform sampler2D uAtlas;
uniform vec2 uAtlasSize;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vTint;
varying float vT;
void main() {
  vec4 tx = texture2D(uAtlas, vUv);
  // unlike bushy foliage a frond must thin out with distance, not fill in: keep the cut-off high
  vec2 tuv = vUv * uAtlasSize;
  float lod = 0.5 * log2(max(dot(dFdx(tuv), dFdx(tuv)), dot(dFdy(tuv), dFdy(tuv))) + 1e-8);
  float a = clamp((tx.a - mix(0.42, 0.30, clamp(lod * 0.3, 0.0, 1.0))) / max(fwidth(tx.a), 1e-4) + 0.5, 0.0, 1.0);
  if (a < 0.12) discard;
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  vec3 alb = mix(vTint, vec3(0.27, 0.215, 0.085), tx.g) * (0.42 + 0.95 * tx.r);
  float ao = mix(0.5, 1.0, tx.b) * mix(0.45, 1.0, smoothstep(0.0, 0.28, vT));     // dark inside the crown
  float shadow = getShadowMask();
  vec3 col = alb * ao * (vegAmbient(N) + vegSun(N, V, 0.8 * (1.0 - 0.7 * tx.g), 0.2) * shadow);
  // waxy leaflets: a soft sheen when the low sun rakes across them
  vec3 Hv = normalize(BL_SUN_DIR + V);
  col += uSunColor * shadow * ao * 0.035 * pow(max(dot(N, Hv), 0.0), 24.0) * step(0.0, dot(N, BL_SUN_DIR));
  gl_FragColor = vec4(col, a);
  ${fragEnd}
}`;

const DEPTH_VERT = (GLSL) => /* glsl */`
${GLSL.common}
uniform float uTime;
${WIND}
attribute vec2 aUv;
varying vec2 vUv;
void main() { vUv = aUv; gl_Position = projectionMatrix * viewMatrix * vec4(palmWind(position), 1.0); }`;

/**
 * Build every palm. `palms` must be sorted shadow casters first. Trunks are appended to the wood builder
 * `wood`; returns the frond mesh.
 */
export function createPalms(ctx, shading, palms, wood, frondTex) {
  const { GLSL, quality } = ctx;
  const rng = makeRng(ctx.CONFIG.seed ^ 0x7a11);
  const hi = quality.level >= 1;
  const F = { pos: [], nrm: [], uv: [], palm: [], frond: [], frond2: [], tint: [], idx: [], count: 0 };
  let casterIndexCount = 0, casters = true;

  function addFrond(C, palmAttr, o) {
    const { phi, th0, droop, L, W, leafDroop, roll, tint, flex, rnd, segs, ks } = o;
    const d0 = Math.cos(phi), d2 = Math.sin(phi);
    const S0 = [-d2, 0, d0];
    let px = C[0] + d0 * o.r0, py = C[1], pz = C[2] + d2 * o.r0;
    const base = F.count, row = ks.length, ds = L / segs;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, th = th0 - droop * Math.pow(t, 1.35);
      const T = [d0 * Math.cos(th), Math.sin(th), d2 * Math.cos(th)];
      // frond "up": cross(S, T)
      let N = [S0[1] * T[2] - S0[2] * T[1], S0[2] * T[0] - S0[0] * T[2], S0[0] * T[1] - S0[1] * T[0]];
      const r = roll * (0.3 + 0.7 * t), cr = Math.cos(r), sr = Math.sin(r);
      const S = [S0[0] * cr + N[0] * sr, S0[1] * cr + N[1] * sr, S0[2] * cr + N[2] * sr];
      N = [N[0] * cr - S0[0] * sr, N[1] * cr - S0[1] * sr, N[2] * cr - S0[2] * sr];
      const ld = leafDroop * (0.75 + 0.5 * t);              // leaflets hang more towards the tip
      const reach = W / Math.sqrt(1 + ld * ld);
      for (const k of ks) {
        const ak = Math.abs(k), lat = k * reach, drop = ld * reach * Math.pow(ak, 1.5);
        F.pos.push(px + S[0] * lat - N[0] * drop, py + S[1] * lat - N[1] * drop, pz + S[2] * lat - N[2] * drop);
        const tl = Math.sign(k) * Math.sqrt(ak) * ld * 1.1;
        const nx = N[0] + S[0] * tl, ny = N[1] + S[1] * tl, nz = N[2] + S[2] * tl, nl = Math.hypot(nx, ny, nz) || 1;
        F.nrm.push(nx / nl, ny / nl, nz / nl);
        F.uv.push(0.5 + k * 0.5, t);
        F.palm.push(palmAttr[0], palmAttr[1], palmAttr[2], palmAttr[3]);
        F.frond.push(t, k, phi, L);
        F.frond2.push(flex, rnd);
        F.tint.push(tint[0], tint[1], tint[2]);
      }
      px += T[0] * ds; py += T[1] * ds; pz += T[2] * ds;
    }
    for (let i = 0; i < segs; i++) for (let k = 0; k < row - 1; k++) {
      const a = base + i * row + k, c = a + row;
      F.idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
    F.count += (segs + 1) * row;
  }

  for (const p of palms) {
    if (casters && !p.caster) { casters = false; casterIndexCount = F.idx.length; }
    const coco = p.species === 0;
    const near = p.near && hi;
    const root = [p.x, p.z];
    const trunkFlex = (coco ? 0.034 : 0.014) * p.H;
    // ---- trunk: leaning at the foot, straightening towards the crown ----
    const rings = Math.max(6, Math.round(p.H / (near ? 0.75 : 1.5)) + 2), pts = [], radii = [];
    const leanAmt = p.lean * p.H;
    const wob = rng() * TAU, wobA = (coco ? 0.12 : 0.03) * (0.4 + rng());
    for (let i = 0; i < rings; i++) {
      // closer rings near the swollen foot and under the crown
      const s = i / (rings - 1), h = p.H * s;
      const off = leanAmt * (1.55 * s - 0.55 * s * s);
      const wx = Math.sin(s * 3.1 + wob) * wobA * s, wz = Math.cos(s * 2.3 + wob) * wobA * s;
      pts.push([p.x + p.leanX * off + wx, p.y + h, p.z + p.leanZ * off + wz]);
      const foot = coco ? 1 + 0.85 * Math.exp(-h / 0.4) : 1 + 0.35 * Math.exp(-h / 0.5);
      const taper = coco ? 1 - 0.22 * s : 1 - 0.08 * s;
      const head = coco ? 1 + 0.5 * Math.exp(-(p.H - h) / 0.3) : 1 + 0.6 * Math.exp(-(p.H - h) / 0.7);
      radii.push(p.R * foot * taper * head);
    }
    wood.tube(pts, radii, near ? 9 : 6, { kind: coco ? 0 : 1, rnd: p.phase, root, phase: p.phase, wind: (i) => trunkFlex * Math.pow(i / (rings - 1), 2), cap: true, caster: p.caster });

    // ---- crown ----
    const top = pts[rings - 1], C = [top[0], top[1] - 0.05, top[2]];
    const palmAttr = [p.x, p.z, p.phase, trunkFlex];
    const n = Math.max(8, Math.round(p.fronds * (near ? 1 : quality.level >= 2 ? 0.8 : 0.62)));
    const segs = near ? 8 : 6, ks = near ? [-1, -0.5, 0, 0.5, 1] : [-1, 0, 1];
    const az0 = rng() * TAU;
    const green = coco ? [lerp(0.052, 0.082, p.tint), lerp(0.098, 0.122, p.tint), lerp(0.030, 0.036, p.tint)]
                       : [lerp(0.046, 0.066, p.tint), lerp(0.084, 0.100, p.tint), lerp(0.050, 0.058, p.tint)];
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), r1 = rng(), r2 = rng(), r3 = rng();
      const old = f * f * 0.34;                                   // lower fronds yellow with age
      const tint = [lerp(green[0], 0.17, old), lerp(green[1], 0.155, old), lerp(green[2], 0.045, old)].map((c) => c * (0.88 + 0.24 * r3));
      const grow = 0.5 + 0.5 * Math.min(1, f / 0.3);              // the youngest leaves are still short
      addFrond([C[0], C[1] + (coco ? 0.35 : 0.5) * (1 - f) - 0.1, C[2]], palmAttr, {
        phi: az0 + i * GOLDEN + (r1 - 0.5) * 0.5,
        th0: (coco ? lerp(80, -30, Math.pow(f, 1.1)) : lerp(85, -46, f)) * DEG + (r2 - 0.5) * 12 * DEG,
        droop: (coco ? lerp(30, 66, f) : lerp(12, 40, f)) * DEG * (0.85 + 0.3 * r1),
        L: p.frondLen * grow * (0.9 + 0.2 * r2), W: (coco ? 0.74 : 0.42) * (0.7 + 0.3 * grow) * (p.frondLen / (coco ? 4.8 : 3.7)),
        leafDroop: coco ? lerp(0.25, 0.8, f) : lerp(-0.45, -0.15, f),
        roll: (r3 - 0.5) * (coco ? 1.5 : 0.7), tint, flex: coco ? 1.0 : 0.55, rnd: rng(), segs, ks, r0: p.R * 0.5,
      });
    }
    // dead fronds hanging against the trunk
    const dead = coco ? 2 + (rng() * 3 | 0) : 1 + (rng() * 3 | 0);
    for (let i = 0; i < dead; i++) {
      const r1 = rng(), r2 = rng();
      addFrond([C[0], C[1] - 0.25, C[2]], palmAttr, {
        phi: rng() * TAU, th0: -lerp(52, 78, r1) * DEG, droop: lerp(4, 16, r2) * DEG, L: p.frondLen * lerp(0.6, 0.9, r2),
        W: (coco ? 0.5 : 0.3), leafDroop: 1.4, roll: (rng() - 0.5) * 1.2,
        tint: [lerp(0.2, 0.3, r1), lerp(0.14, 0.2, r1), lerp(0.07, 0.09, r1)], flex: 0.5, rnd: rng(), segs: near ? 6 : 4, ks: [-1, 0, 1], r0: p.R * 0.8,
      });
    }
  }
  if (casters) casterIndexCount = F.idx.length;

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(F.pos, 3));
  g.setAttribute('aNormal', new THREE.Float32BufferAttribute(F.nrm, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(F.uv, 2));
  g.setAttribute('aPalm', new THREE.Float32BufferAttribute(F.palm, 4));
  g.setAttribute('aFrond', new THREE.Float32BufferAttribute(F.frond, 4));
  g.setAttribute('aFrond2', new THREE.Float32BufferAttribute(F.frond2, 2));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(F.tint, 3));
  g.setIndex(new THREE.Uint32BufferAttribute(F.idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();

  const atlasUniforms = { uAtlas: { value: frondTex }, uAtlasSize: { value: new THREE.Vector2(frondTex.image.width, frondTex.image.height) } };
  const material = new THREE.ShaderMaterial({
    name: 'veg-fronds', uniforms: shading.litUniforms(atlasUniforms), lights: true, fog: false, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: VERT(GLSL), fragmentShader: FRAG(GLSL),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'vegetation-fronds';
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = !!quality.shadows && casterIndexCount > 0;
  if (mesh.castShadow) {
    mesh.customDepthMaterial = new THREE.ShaderMaterial({
      name: 'veg-fronds-depth', uniforms: { uTime: shading.uniforms.uTime, uAtlas: atlasUniforms.uAtlas }, side: THREE.DoubleSide,
      vertexShader: DEPTH_VERT(GLSL), fragmentShader: depthFragment,
    });
    limitShadowRange(mesh, casterIndexCount);
  }
  return { mesh, triangles: F.idx.length / 3 };
}
