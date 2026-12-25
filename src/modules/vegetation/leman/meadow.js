// Léman ground cover: an early-summer hay meadow that holds up from the window seat at 130 km/h.
//
// The shared rings (vegetation/groundcover.js) are tuned for sparse dune tussocks; seen from above, their crossed
// cards read as stars on bare ground. Here the same idea (camera-following rings, stable world positions, wind in
// the vertex shader) is rebuilt for closed turf: every instance is ONE small card of many fine blades, turned
// roughly towards the viewer, many of them per square metre near the camera, growing larger and sparser with
// distance until the terrain's own meadow colour takes over. Species: 0 rough verge grass, 1 meadow turf, 2 reeds,
// 3 turf in flower. The cards follow the terrain's field patchwork (terrain/leman/material.js: pasture, hay
// just mown, ripening cereal) so that grass and ground always agree.
//
// Cost: 3 draw calls, 2 triangles per card.
import * as THREE from 'three';
import { makeRng } from '../../../core/noise.js';
import { vertPars, vertEnd, fragPars, fragEnd, lightFns } from '../shading.js';
import { newCanvas, inTile, finish, blade, leaf, line, px, LAYERS, paintReeds } from '../atlas.js';
import { PARCEL } from '../../terrain/leman/params.js';

const TAU = Math.PI * 2;
const f = (n) => { const s = Number(n).toFixed(4); return s.includes('.') ? s : s + '.0'; };

// ---- atlas: 4 x 1 tiles ------------------------------------------------------------------------------------------
// R value, G accent (seed heads, petals), B occlusion - the convention of vegetation/atlas.js.
function paintRough(g, t, rng) {
  // tall loose grasses (false oat, cocksfoot): many thin stems, open panicles nodding at the top
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < 80; i++) {
      const x0 = 0.04 + rng() * 0.92, a = (rng() + rng() - 1) * 0.42;
      const l = (0.28 + rng() * 0.42) * (0.8 + 0.2 * Math.sin(x0 * 11 + L * 2));
      const x1 = Math.min(0.97, Math.max(0.03, x0 + Math.sin(a) * l)), y1 = Math.min(0.9, Math.cos(a) * l);
      blade(g, x0, -0.02, x1, y1, -Math.sign(a) * rng() * 0.05, t * (1.2 + rng() * 1.1), px(lay.v[0] + (lay.v[1] - lay.v[0]) * rng(), 0, lay.ao));
    }
  }
  for (let i = 0; i < 12; i++) {
    const x0 = 0.06 + rng() * 0.88, a = (rng() - 0.5) * 0.3, l = 0.62 + rng() * 0.32;
    const x1 = Math.min(0.95, Math.max(0.05, x0 + Math.sin(a) * l)), y1 = Math.min(0.955, Math.cos(a) * l);
    line(g, x0, 0, x1, y1, t * 1.0, px(0.7, 0.45, 1));
    for (let k = 0; k < 7; k++) {
      const fy = 0.72 + 0.28 * (k / 7), sx = x0 + (x1 - x0) * fy, sy = y1 * fy, d = (k % 2 ? 1 : -1) * (0.012 + rng() * 0.02) * (1.2 - fy + 0.4);
      leaf(g, sx + d, sy + 0.004, 0.017, 0.006, Math.PI / 2 - a + d * 9, px(0.75 + rng() * 0.25, 1, 1));
    }
  }
}

function paintTurf(g, t, rng, flowers) {
  // closed sward: very many fine upright blades, dense and dark at the foot, feathering out at the top
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    const n = L === 0 ? 150 : 120;
    for (let i = 0; i < n; i++) {
      const x0 = 0.02 + rng() * 0.96, a = (rng() + rng() - 1) * 0.36;
      const l = (L === 0 ? 0.30 + rng() * 0.3 : 0.36 + rng() * 0.5) * (0.82 + 0.18 * Math.sin(x0 * 14 + L * 1.7));
      const x1 = Math.min(0.98, Math.max(0.02, x0 + Math.sin(a) * l)), y1 = Math.min(0.93, Math.cos(a) * l);
      blade(g, x0, -0.02, x1, y1, -Math.sign(a) * rng() * 0.045, t * (1.0 + rng() * 1.0), px(lay.v[0] + (lay.v[1] - lay.v[0]) * rng(), 0, lay.ao));
      if (L === 2 && rng() < 0.16) leaf(g, x1, y1 - 0.012, 0.026, 0.0065, Math.PI / 2 - a, px(0.85, 0.8, 1));     // seed tips
    }
  }
  if (!flowers) return;
  // buttercups, ox-eye daisies, clover heads on thin stalks, most of them just above the sward
  for (let i = 0; i < 30; i++) {
    const x0 = 0.06 + rng() * 0.88, a = (rng() - 0.5) * 0.3, l = 0.45 + rng() * 0.45;
    const x1 = Math.min(0.94, Math.max(0.06, x0 + Math.sin(a) * l)), y1 = Math.min(0.93, Math.cos(a) * l);
    line(g, x0, 0.1, x1, y1, t * 0.9, px(0.6, 0, 1));
    const r = 0.016 + rng() * 0.016;
    for (let k = 0; k < 6; k++) { const b = k / 6 * TAU + rng(); leaf(g, x1 + Math.cos(b) * r * 0.55, y1 + Math.sin(b) * r * 0.5, r * 0.62, r * 0.42, b, px(0.75 + rng() * 0.25, 1, 1)); }
    leaf(g, x1, y1, r * 0.28, r * 0.28, 0, px(0.3, 0.7, 1));
  }
}

function makeMeadowAtlas(tile, seed) {
  const [canvas, g] = newCanvas(tile * 4, tile);
  const rng = makeRng(seed);
  const painters = [paintRough, (c, t, r) => paintTurf(c, t, r, false), paintReeds, (c, t, r) => paintTurf(c, t, r, true)];
  painters.forEach((paint, i) => inTile(g, i * tile, 0, tile, tile, (c, t) => paint(c, t, rng)));
  return finish(canvas, g, 4, 1, { grow: 0.2, anisotropy: 8 });
}

// ---- shaders -----------------------------------------------------------------------------------------------------
const VERT = (GLSL) => /* glsl */`
${vertPars(GLSL)}
${lightFns}
uniform sampler2D uHeightMap; uniform vec4 uHfXf;
uniform sampler2D uMask;      uniform vec4 uMaskXf;
uniform sampler2D uParcel;    uniform float uHasParcel;
uniform vec2 uCenter; uniform float uTile; uniform vec4 uFade; uniform vec2 uSize; uniform float uAmbLift; uniform float uSunK;
attribute vec4 aSeed;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vAccent;
varying vec3 vLightD;
varying vec3 vLightA;
varying float vAO;

float mHeight(vec2 xz) { return texture2D(uHeightMap, xz * uHfXf.xy + uHfXf.zw).r; }

void main() {
  // ---- where: wrapped around the tile centre -------------------------------------------------------------------
  vec2 rel = mod(aSeed.xy * uTile - uCenter + 0.5 * uTile, uTile) - 0.5 * uTile;
  vec2 root = uCenter + rel;
  float ground = mHeight(root);
  float jit = aSeed.w - 0.5;
  vec3 toRoot = vec3(root.x, ground, root.y) - cameraPosition;
  float dCam = length(toRoot) * (1.0 + 0.4 * jit);
  float vis = smoothstep(uFade.x, uFade.y, dCam) * (1.0 - smoothstep(uFade.z, uFade.w, length(rel) * (1.0 + 0.3 * jit)));
  vis *= 1.0 - smoothstep(0.90, 0.99, max(abs(rel.x), abs(rel.y)) / (0.5 * uTile));
  if (vis < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  // ---- what: species from the habitat mask ----------------------------------------------------------------------
  vec4 m = texture2D(uMask, root * uMaskXf.xy + uMaskXf.zw);
  float n1 = blNoise(root * 0.55), n2 = blNoise(root * 0.14 + 3.7), n3 = blNoise(root * 0.035 + 9.1);
  float clump = 0.42 * n1 + 0.36 * n2 + 0.22 * n3;
  float dM = m.r * (0.45 + 0.55 * smoothstep(0.32, 0.52, clump));
  float dG = m.g * (0.80 + 0.20 * smoothstep(0.30, 0.55, clump));                 // a closed sward
  float dR = m.b * smoothstep(0.28, 0.46, 0.5 * n2 + 0.5 * n3);
  float rnd = aSeed.z, rnd2 = fract(aSeed.w * 7.13), r3 = fract(aSeed.z * 17.3 + aSeed.w * 5.1);
  float type = -1.0;
  if (rnd < dM) type = 0.0; else if (rnd < dM + dG) type = 1.0; else if (rnd < dM + dG + dR) type = 2.0;
  if (type < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float vigour = clamp(0.25 + 1.5 * (clump - 0.3), 0.0, 1.0);

  // ---- the field patchwork of the ground material (terrain/leman/material.js) --------------------------------------
  float pcz = floor(root.y / ${f(PARCEL.Z)});
  float psx = root.x + ${f(PARCEL.SHIFT)} * mod(pcz, 2.0);
  float pcx = floor(psx / ${f(PARCEL.X)});
  vec2 pl = vec2(psx - pcx * ${f(PARCEL.X)}, root.y - pcz * ${f(PARCEL.Z)});
  float edge = min(min(pl.x, ${f(PARCEL.X)} - pl.x), min(pl.y, ${f(PARCEL.Z)} - pl.y));
  float pa = texture2D(uParcel, (vec2(pcx, pcz) + vec2(${f(PARCEL.OX + 0.5)}, ${f(PARCEL.OZ + 0.5)})) / ${f(PARCEL.GRID)}).a;
  vec2 grad = vec2(mHeight(root + vec2(3.0, 0.0)) - mHeight(root - vec2(3.0, 0.0)), mHeight(root + vec2(0.0, 3.0)) - mHeight(root - vec2(0.0, 3.0))) / 6.0;
  float gentle = (1.0 - smoothstep(0.10, 0.17, length(grad))) * smoothstep(0.6, 2.4, edge + (n1 - 0.5) * 1.4) * uHasParcel;
  float hayW = step(0.515, pa) * (1.0 - step(0.815, pa)) * gentle;
  float cropW = step(0.895, pa) * gentle;
  float tall = step(pa, 0.25);                                              // meadows still standing for hay
  if (type == 1.0) {
    float fl = smoothstep(0.50, 0.72, blNoise(root * 0.043 + 21.0)) * (0.25 + 0.5 * tall) * (1.0 - hayW) * (1.0 - cropW);
    if (rnd2 < m.a * fl) type = 3.0;
    if (cropW > 0.5) type = 0.0;                                            // cereal: stems with ears
  }

  // ---- size ---------------------------------------------------------------------------------------------------
  vec2 size = vec2(0.80, 0.52 + 0.36 * vigour); float flex = 0.5;                          // rough verge
  if (type > 0.5) { size = vec2(0.72, (0.24 + 0.16 * vigour) * (1.0 + 0.9 * tall)); flex = 0.42; }    // turf
  if (type > 1.5 && type < 2.5) { size = vec2(1.5, 1.9 + 0.9 * vigour); flex = 0.3; }      // reeds
  if (type > 2.5) { size.y *= 1.25; }
  size.y *= mix(1.0, 0.42, hayW * step(0.5, type));                                         // mown
  if (cropW > 0.5) size = vec2(0.8, 0.78 + 0.1 * n1);
  size *= uSize * (0.70 + 0.60 * r3) * smoothstep(0.0, 1.0, vis);
  if (type > 1.5 && type < 2.5) size = vec2(1.5, 1.9 + 0.9 * vigour) * mix(vec2(1.0), uSize, 0.6) * (0.55 + 0.95 * r3 * r3) * smoothstep(0.0, 1.0, vis);

  // ---- the card: turned towards the viewer, give or take --------------------------------------------------------
  vec2 vd = normalize(toRoot.xz + 1e-4);
  float ang = (aSeed.w * 2.0 - 1.0) * 0.95;
  vec2 dir = vec2(-vd.y, vd.x);
  dir = vec2(dir.x * cos(ang) - dir.y * sin(ang), dir.x * sin(ang) + dir.y * cos(ang));
  vec2 xz = root + dir * position.x * size.x;
  float gy = mHeight(xz);
  float y = position.y * size.y;

  float gust = blGust(root, uTime);
  vec2 sway = blSway(root, uTime, aSeed.z) * flex;
  vec2 disp = sway * size.y * pow(position.y, 1.5) * 0.75;
  // the blades lean away from the viewer a little at the top: the card shows its face, not its edge, from above
  disp += vd * position.y * size.y * 0.30;
  xz += disp;
  y -= 0.4 * dot(disp, disp) / max(size.y, 0.05) * position.y;
  vec3 wp = vec3(xz.x, gy - 0.04 * size.y + y, xz.y);

  float flip = step(0.5, fract(aSeed.z * 53.1));
  float u = mix(position.x + 0.5, 0.5 - position.x, flip);
  vUv = vec2((u * 0.94 + 0.03 + type) * 0.25, position.y * 0.965 + 0.005);

  // ---- colour ---------------------------------------------------------------------------------------------------
  float dry = clamp(-0.15 + 0.50 * blNoise(root * 0.09 + 13.0) + 0.45 * blNoise(root * 0.021 + 5.0) + (aSeed.w - 0.5) * 0.4 + 0.10 * tall, 0.0, 1.0);
  float d = clamp(dry * 0.75 - 0.14 + 0.30 * position.y, 0.0, 1.0);
  vec3 tint;
  if (type < 0.5) tint = mix(vec3(0.078, 0.150, 0.034), vec3(0.185, 0.190, 0.066), d * d);                 // rough grass: green, bleached tops
  else if (type > 1.5 && type < 2.5) tint = mix(vec3(0.070, 0.135, 0.038), vec3(0.230, 0.220, 0.092), d * 0.5);   // reeds
  else tint = mix(vec3(0.080, 0.158, 0.030), vec3(0.235, 0.230, 0.072), d);                                // meadow: fresh green to hay
  tint = mix(tint, vec3(0.250, 0.235, 0.085) * (0.9 + 0.2 * fract(pa * 9.7)), hayW * 0.8);                 // stubble after the cut
  tint = mix(tint, mix(vec3(0.190, 0.160, 0.060), vec3(0.290, 0.225, 0.090), position.y), cropW);          // ripening barley
  vTint = tint * (0.86 + 0.28 * r3) * (0.92 + 0.22 * gust * position.y);
  vec3 acc = type < 0.5 ? vec3(0.26, 0.23, 0.11) : type < 1.5 ? vec3(0.24, 0.22, 0.10) : vec3(0.150, 0.108, 0.082);
  if (type > 2.5) {
    float k = fract(blNoise(root * 0.06 + 40.0) * 3.0 + rnd * 0.35);                                       // drifts: buttercup, daisy, red clover, sage
    acc = k < 0.42 ? vec3(0.62, 0.50, 0.05) : k < 0.72 ? vec3(0.60, 0.59, 0.52) : k < 0.86 ? vec3(0.42, 0.10, 0.16) : vec3(0.22, 0.17, 0.44);
  }
  if (cropW > 0.5) acc = vec3(0.33, 0.26, 0.11);
  vAccent = acc;

  vec3 toCam = normalize(cameraPosition - wp);
  vec3 cn = vec3(-dir.y, 0.0, dir.x);
  cn *= sign(dot(cn, toCam) + 1e-4);
  vec3 N = normalize(cn * 0.5 + vec3(0.0, 0.8, 0.0));
  vLightD = vegSun(N, toCam, 0.62, 0.35) * uSunK;                       // upright blades face the low sun
  vLightA = vegAmbient(normalize(N + vec3(0.0, 0.6, 0.0))) * uAmbLift * vec3(0.80, 1.0, 1.12);
  vAO = mix(0.48, 1.0, smoothstep(0.0, 0.55, position.y));
  ${vertEnd}
}`;

const FRAG = (GLSL) => /* glsl */`
${fragPars(GLSL)}
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vAccent;
varying vec3 vLightD;
varying vec3 vLightA;
varying float vAO;
void main() {
  vec4 tx = texture2D(uAtlas, vUv);
  float a = vegCoverage(tx.a);
  if (a < 0.12) discard;
  vec3 albedo = mix(vTint, vAccent, tx.g) * (0.66 + 0.52 * tx.r);
  float ao = vAO * mix(0.68, 1.0, tx.b);
  vec3 col = albedo * ao * (vLightA + vLightD * getShadowMask());
  gl_FragColor = vec4(col, a);
  ${fragEnd}
}`;

export const MEADOW_AMBIENT_LIFT = 2.4;

/** Build the Léman ground cover. Returns { meshes, rings } like createGroundCover. */
export function createLemanMeadow(ctx, shading, mask) {
  const { GLSL, quality, scene } = ctx;
  const hf = ctx.shared.heightField;
  const rng = makeRng(ctx.CONFIG.seed ^ 0x51ad);
  const atlas = makeMeadowAtlas(quality.textureSize >= 1024 ? 512 : 256, ctx.CONFIG.seed ^ 0x2b77);
  const k = Math.sqrt(quality.grassBlades / 220000);      // low 0.43, medium 0.71, high 1, ultra 1.31
  const rs = Math.pow(k, 0.3);
  const R1 = 26 * rs, R2 = 72 * rs, R3 = 210 * rs;
  const rings = [
    { name: 'turf', R: R1, n: Math.round(52000 * k), size: [1.0, 1.0], fade: [0, 0.01, 0.74 * R1, R1], shadows: true },
    { name: 'sward', R: R2, n: Math.round(50000 * k), size: [2.1, 1.35], fade: [0.60 * R1, 1.10 * R1, 0.74 * R2, R2], shadows: true },
    { name: 'far', R: R3, n: Math.round(26000 * k), size: [4.6, 1.9], fade: [0.60 * R2, 1.12 * R2, 0.76 * R3, R3], shadows: false },
  ];
  let parcelTex = ctx.shared.terrain?.material?.userData?.parcelTexture || null;
  const hasParcel = parcelTex ? 1 : 0;
  if (!parcelTex) {
    parcelTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
    parcelTex.needsUpdate = true;
  }

  const geometry = (count) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) seed[i] = rng();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = count;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-1e6, -1e6, -1e6), new THREE.Vector3(1e6, 1e6, 1e6));
    return g;
  };

  const meshes = [];
  for (const ring of rings) {
    const uniforms = shading.litUniforms({
      uHeightMap: { value: hf.texture }, uHfXf: { value: new THREE.Vector4(hf.uvScale.x, hf.uvScale.y, hf.uvOffset.x, hf.uvOffset.y) },
      uMask: { value: mask.texture }, uMaskXf: { value: new THREE.Vector4(mask.scale.x, mask.scale.y, mask.offset.x, mask.offset.y) },
      uParcel: { value: parcelTex }, uHasParcel: { value: hasParcel },
      uCenter: { value: new THREE.Vector2() }, uTile: { value: ring.R * 2 }, uFade: { value: new THREE.Vector4().fromArray(ring.fade) },
      uSize: { value: new THREE.Vector2(ring.size[0], ring.size[1]) }, uAmbLift: { value: MEADOW_AMBIENT_LIFT },
      // without a shadow map (low tier) nothing stands in the train's long shadow: hold the sunlit sward back a little
      uSunK: { value: quality.shadows ? 1.1 : 0.62 },
      uAtlas: { value: atlas },
    });
    const material = new THREE.ShaderMaterial({
      name: 'veg-leman-' + ring.name, uniforms, lights: true, fog: false, side: THREE.DoubleSide, alphaToCoverage: true,
      vertexShader: VERT(GLSL), fragmentShader: FRAG(GLSL),
    });
    const mesh = new THREE.Mesh(geometry(ring.n), material);
    mesh.name = 'vegetation-' + ring.name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = ring.shadows;
    mesh.matrixAutoUpdate = false;
    const center = uniforms.uCenter.value, R = ring.R;
    mesh.onBeforeRender = (renderer, sc, camera) => {
      const e = camera.matrixWorld.elements;
      center.set(e[12] - e[8] * R * 0.5, e[14] - e[10] * R * 0.5);
      material.uniformsNeedUpdate = true;
    };
    scene.add(mesh);
    meshes.push(mesh);
    ring.triangles = ring.n * 2;
  }
  return { meshes, rings, atlas };
}
