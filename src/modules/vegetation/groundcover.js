// Ground cover: marram grass on the dunes, dry meadow grass, reeds on the lagoon banks, wildflowers.
//
// Instead of scattering millions of static tufts, four camera-following "rings" are drawn (one draw call
// each). Every ring owns a fixed set of instances spread over a square tile; the vertex shader wraps them
// around the camera, so each tuft has a stable world position but triangles are only spent where the
// camera is. Ring 0 is real blade geometry for close-ups, rings 1-3 are painted tuft cards that grow
// larger and sparser with distance. Height comes from the shared height-field texture; species and density
// come from the placement mask (see placement.js) plus clumping noise, so nothing grows on the track, the
// platforms, the beach or in the water. All motion is the shared wind (blSway / blGust).
import * as THREE from 'three';
import { makeRng } from '../../core/noise.js';
import { vertPars, vertEnd, fragPars, fragEnd, lightFns } from './shading.js';

// ---- shared GLSL: where does a tuft stand, what is it, how big -------------------------------------------
const COVER_HEAD = /* glsl */`
uniform sampler2D uHeightMap; uniform vec4 uHfXf;      // xy scale, zw offset
uniform sampler2D uMask;      uniform vec4 uMaskXf;
uniform vec2 uCenter;          // tile centre (world xz), a little ahead of the camera
uniform float uTile;           // tile edge length (m)
uniform vec4 uFade;            // x,y: fade IN over camera distance   z,w: fade OUT over distance from the centre
attribute vec4 aSeed;          // xy position in the tile (0..1), z,w randoms

float coverHeight(vec2 xz) { return texture2D(uHeightMap, xz * uHfXf.xy + uHfXf.zw).r; }

// Species at a spot: x = type (0 marram, 1 meadow grass, 2 reed, 3 wildflowers, -1 nothing), y = vigour 0..1
vec2 coverSite(vec2 root, float rnd, float rnd2) {
  vec4 m = texture2D(uMask, root * uMaskXf.xy + uMaskXf.zw);
  float n1 = blNoise(root * 0.55), n2 = blNoise(root * 0.14 + 3.7), n3 = blNoise(root * 0.035 + 9.1);
  float clump = 0.42 * n1 + 0.36 * n2 + 0.22 * n3;                        // tussocks in drifts
  float dM = m.r * smoothstep(0.40, 0.56, clump);
  float dG = m.g * (0.10 + 0.90 * smoothstep(0.36, 0.60, 0.25 * n1 + 0.40 * n2 + 0.35 * n3));   // patchy: bare soil shows between drifts
  float dR = m.b * smoothstep(0.28, 0.46, 0.5 * n2 + 0.5 * n3);
  float type = -1.0;
  if (rnd < dM) type = 0.0; else if (rnd < dM + dG) type = 1.0; else if (rnd < dM + dG + dR) type = 2.0;
  if (type == 1.0 && rnd2 < 0.2 * m.a * smoothstep(0.64, 0.80, blNoise(root * 0.043 + 21.0))) type = 3.0;
  return vec2(type, clamp(0.25 + 1.5 * (clump - 0.3), 0.0, 1.0));
}

// wrap the instance around the tile centre; returns the root xz, outputs the 0..1 visibility
vec2 coverRoot(out float vis, out float ground) {
  vec2 rel = mod(aSeed.xy * uTile - uCenter + 0.5 * uTile, uTile) - 0.5 * uTile;
  vec2 root = uCenter + rel;
  ground = coverHeight(root);
  float jit = aSeed.w - 0.5;                                              // staggers the hand-over between rings
  float dCam = distance(vec3(root.x, ground, root.y), cameraPosition) * (1.0 + 0.4 * jit);
  float half_ = 0.5 * uTile;
  vis = smoothstep(uFade.x, uFade.y, dCam) * (1.0 - smoothstep(uFade.z, uFade.w, length(rel) * (1.0 + 0.3 * jit)));
  vis *= 1.0 - smoothstep(0.90, 0.99, max(abs(rel.x), abs(rel.y)) / half_);
  return root;
}

`;

// species palette (replaceable: createGroundCover's `palette` option)
const COAST_PALETTE = /* glsl */`// palette (linear albedo): x = type; "dry" 0 green .. 1 straw
vec3 coverTint(float type, float dry) {
  if (type < 0.5) return mix(vec3(0.115, 0.160, 0.082), vec3(0.340, 0.285, 0.150), dry * dry);        // marram: grey-green to pale straw
  if (type < 1.5 || type > 2.5) return mix(vec3(0.095, 0.145, 0.042), vec3(0.315, 0.245, 0.110), dry);   // meadow: green to gold
  return mix(vec3(0.085, 0.150, 0.042), vec3(0.300, 0.250, 0.120), dry * 0.4);                     // reeds
}
vec3 coverAccent(float type, vec2 root, float rnd) {
  if (type < 0.5) return vec3(0.46, 0.37, 0.19);                 // marram seed heads
  if (type < 1.5) return vec3(0.44, 0.34, 0.16);                 // grass seed tips
  if (type < 2.5) return vec3(0.30, 0.215, 0.165);               // reed plumes, purplish tan
  float k = fract(blNoise(root * 0.06 + 40.0) * 3.0 + rnd * 0.35); // flowers: drifts of one colour
  return k < 0.3 ? vec3(0.44, 0.045, 0.03) : k < 0.58 ? vec3(0.50, 0.38, 0.04) : k < 0.82 ? vec3(0.50, 0.49, 0.43) : vec3(0.26, 0.17, 0.40);
}
float coverDryness(float type, vec2 root, float rnd) {
  return clamp(0.08 + 0.5 * blNoise(root * 0.09 + 13.0) + 0.5 * blNoise(root * 0.021 + 5.0) + (rnd - 0.5) * 0.5, 0.0, 1.0);
}
`;


// ---- ring 0: real blades ------------------------------------------------------------------------------------
const BLADES_PER_TUFT = 5;

function bladeGeometry(count, rng) {
  // per tuft: 5 blades, each 3 rows of 2 vertices + a tip = 7 vertices, 5 triangles
  const pos = [], blade = [], idx = [];
  for (let b = 0; b < BLADES_PER_TUFT; b++) {
    const base = b * 7;
    const az = (b / BLADES_PER_TUFT) * Math.PI * 2 + rng() * 0.9, lean = 0.55 + rng() * 0.9, len = 0.72 + rng() * 0.5, r = rng();
    for (let row = 0; row < 3; row++) for (const side of [-1, 1]) { pos.push(side, row, b); blade.push(az, lean, len, r); }
    pos.push(0, 3, b); blade.push(az, lean, len, r);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 4));
  g.setIndex(idx);
  seedAttribute(g, count, rng);
  return g;
}

function seedAttribute(g, count, rng) {
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seed[i] = rng();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = count;
  // positions are generated in the shader: never cull
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-1e6, -1e6, -1e6), new THREE.Vector3(1e6, 1e6, 1e6));
}

const BLADE_VERT = (GLSL, COVER_PARS) => /* glsl */`
${vertPars(GLSL)}
${lightFns}
${COVER_PARS}
attribute vec4 aBlade;        // azimuth, lean, relative length, random
varying vec3 vDirect;
varying vec3 vAmbient;

void main() {
  float vis, ground;
  vec2 root = coverRoot(vis, ground);
  vec2 st = coverSite(root, aSeed.z, fract(aSeed.w * 7.13));
  if (st.x < 0.0 || vis < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float type = st.x, vigour = st.y;
  float side = position.x, row = position.y, bi = position.z;
  float brnd = fract(aBlade.w + aSeed.z * 7.31 + bi * 0.37);

  // species habit: height, lean (rad from vertical), droop curvature (rad along the blade), half width, flexibility
  float H = 0.50 + 0.42 * vigour, lean = 0.34, droop = 0.9, hw = 0.0085, flex = 0.62;
  if (type > 0.5) { H = 0.22 + 0.22 * vigour; lean = 0.38; droop = 0.8; hw = 0.006; flex = 0.5; }
  if (type > 1.5 && type < 2.5) { H = 1.55 + 0.8 * vigour; lean = 0.07; droop = 0.3; hw = 0.016; flex = 0.34; }
  if (type > 2.5) { H = 0.26 + 0.2 * vigour; }

  // blade 0 of some tufts is a stiff flowering stalk carrying a seed head / flower / plume
  float headChance = type < 0.5 ? 0.24 : type < 1.5 ? 0.22 : type < 2.5 ? 0.7 : 1.0;
  bool head = bi < 0.5 && fract(aSeed.z * 31.7) < headChance;
  float t = row / 3.0;
  float L = H * aBlade.z * (0.55 + 0.45 * vis);
  float az = aBlade.x + aSeed.w * 6.2831;
  float th0 = lean * aBlade.y, kap = droop * (0.6 + 0.8 * brnd);
  float width = hw * (1.0 - 0.55 * t * t);
  if (head) {
    t = row < 0.5 ? 0.0 : row < 1.5 ? 0.76 : row < 2.5 ? 0.85 : 1.0;
    L *= type < 0.5 ? 1.42 : type < 2.5 ? 1.25 : 1.3;
    th0 = 0.06 + 0.1 * brnd; kap = 0.22;
    float fat = type < 0.5 ? 1.7 : type < 1.5 ? 1.5 : type < 2.5 ? 3.2 : 5.0;
    width = hw * (row < 1.5 ? 0.45 : fat);
    if (type > 2.5) { t = row < 0.5 ? 0.0 : row < 1.5 ? 0.88 : row < 2.5 ? 0.94 : 1.0; }
  }

  // rest pose: a circular arc leaning outwards (length preserving)
  vec2 d = vec2(cos(az), sin(az));
  float th = th0 + kap * t;
  float out_ = L * (cos(th0) - cos(th)) / kap, up_ = L * (sin(th) - sin(th0)) / kap;
  vec3 p = vec3(root.x, ground - 0.015, root.y) + vec3(d.x * (out_ + 0.03 * vigour), up_, d.y * (out_ + 0.03 * vigour));

  // wind: the whole tussock leans and streams downwind with the gust, blades shiver individually
  float gust = blGust(root, uTime);
  vec2 sway = blSway(root, uTime, aSeed.z) * flex;
  float bend = pow(t, 1.5) * L;
  vec2 disp = sway * bend;
  vec2 crossW = vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x);
  disp += crossW * sin(uTime * (5.0 + 4.0 * brnd) + brnd * 40.0 + root.x * 0.7) * 0.05 * (0.4 + gust) * bend;
  p.xz += disp;
  p.y -= 0.45 * dot(disp, disp) / max(L * t, 0.05);

  // ribbon facing the camera; a little wider with distance so far blades do not dissolve into noise
  vec3 T = normalize(vec3(d.x * sin(th) + sway.x * 1.3 * sqrt(t), cos(th), d.y * sin(th) + sway.y * 1.3 * sqrt(t)));
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  toCam /= dist;
  vec3 sideV = normalize(cross(T, toCam));
  vec3 wp = p + sideV * side * width * (1.0 + 0.085 * dist) * (0.75 + 0.5 * brnd);

  // lighting per vertex (blades are thin): camera-facing ribbon normal blended with "up"
  vec3 N = normalize(cross(sideV, T) * 0.55 + vec3(0.0, 0.75, 0.0));
  float dry = coverDryness(type, root, aSeed.w);
  // blades are greenest at the base and bleach towards the tip
  vec3 albedo = coverTint(type, clamp(dry * 0.8 - 0.14 + 0.42 * t + (brnd - 0.5) * 0.4, 0.0, 1.0)) * (0.82 + 0.36 * brnd);
  float ao = mix(0.26, 1.0, smoothstep(0.0, 0.6, t));
  if (head && row > 0.5) { albedo = coverAccent(type, root, aSeed.z) * (0.85 + 0.3 * brnd); ao = 1.0; }
  albedo *= 0.92 + 0.22 * gust * t;                                    // gusts flash the pale undersides
  vec3 sun = vegSun(N, toCam, head ? 0.4 : 0.7, 0.35);
  // waxy glint along the blade
  vec3 Hv = normalize(BL_SUN_DIR + toCam);
  float spec = pow(max(dot(N, Hv), 0.0), 26.0) * 0.5 * t;
  vDirect = (albedo * sun + uSunColor * spec * 0.05) * ao;
  vAmbient = albedo * vegAmbient(normalize(N + vec3(0.0, 0.6, 0.0))) * ao;
  ${vertEnd}
}`;

const BLADE_FRAG = (GLSL) => /* glsl */`
${fragPars(GLSL)}
varying vec3 vDirect;
varying vec3 vAmbient;
void main() {
  vec3 col = vAmbient + vDirect * getShadowMask();
  gl_FragColor = vec4(col, 1.0);
  ${fragEnd}
}`;

// ---- rings 1..3: painted tuft cards -----------------------------------------------------------------------------
function cardGeometry(count, quads, rng) {
  const pos = [], dir = [], uv = [], idx = [];
  for (let q = 0; q < quads; q++) {
    const a = (q / quads) * Math.PI + (rng() - 0.5) * 0.3;
    const base = q * 4;
    for (const [x, y] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
      pos.push(x, y, q); dir.push(Math.cos(a), Math.sin(a)); uv.push((x + 0.5) * (q % 2 ? -1 : 1) + (q % 2 ? 1 : 0), y);
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  seedAttribute(g, count, rng);
  return g;
}

const CARD_VERT = (GLSL, COVER_PARS) => /* glsl */`
${vertPars(GLSL)}
${lightFns}
${COVER_PARS}
uniform vec2 uSize;           // ring size multiplier (width, height)
attribute vec2 aDir;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vAccent;
varying vec3 vLightD;
varying vec3 vLightA;
varying float vAO;

void main() {
  float vis, ground;
  vec2 root = coverRoot(vis, ground);
  vec2 st = coverSite(root, aSeed.z, fract(aSeed.w * 7.13));
  if (st.x < 0.0 || vis < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float type = st.x, vigour = st.y;
  float r3 = fract(aSeed.z * 17.3 + aSeed.w * 5.1);

  // card size (m) and flexibility by species
  vec2 size = vec2(1.15, 0.72 + 0.4 * vigour); float flex = 0.5;
  if (type > 0.5) { size = vec2(1.25, 0.34 + 0.26 * vigour); flex = 0.42; }
  if (type > 1.5 && type < 2.5) { size = vec2(1.5, 1.9 + 0.9 * vigour); flex = 0.3; }
  if (type > 2.5) { size = vec2(1.1, 0.42 + 0.2 * vigour); }
  size *= uSize * (0.55 + 0.95 * r3 * r3) * smoothstep(0.0, 1.0, vis);      // many small tufts, a few big tussocks

  float rot = aSeed.w * 6.2831;
  vec2 dir = vec2(aDir.x * cos(rot) - aDir.y * sin(rot), aDir.x * sin(rot) + aDir.y * cos(rot));
  vec2 xz = root + dir * position.x * size.x;
  float gy = coverHeight(xz);                                           // every corner follows the slope
  float y = position.y * size.y;

  float gust = blGust(root, uTime);
  vec2 sway = blSway(root, uTime, aSeed.z) * flex;
  vec2 disp = sway * size.y * pow(position.y, 1.5) * 0.75;
  xz += disp;
  y -= 0.4 * dot(disp, disp) / max(size.y, 0.05) * position.y;
  vec3 wp = vec3(xz.x, gy - 0.05 * size.y + y, xz.y);

  float tile = type;
  float u = (uv.x * 0.94 + 0.03 + tile) * 0.25;
  vUv = vec2(u, uv.y * 0.97 + 0.005);

  vec3 toCam = normalize(cameraPosition - wp);
  vec3 cn = vec3(-dir.y, 0.0, dir.x);
  cn *= sign(dot(cn, toCam) + 1e-4);
  vec3 N = normalize(cn * 0.5 + vec3(0.0, 0.8, 0.0));
  float dry = coverDryness(type, root, aSeed.w);
  vTint = coverTint(type, clamp(dry * 0.8 - 0.12 + 0.36 * position.y, 0.0, 1.0)) * (0.86 + 0.28 * r3) * (0.92 + 0.22 * gust);
  vAccent = coverAccent(type, root, aSeed.z);
  vLightD = vegSun(N, toCam, 0.62, 0.35);
  vLightA = vegAmbient(normalize(N + vec3(0.0, 0.6, 0.0)));
  vAO = mix(0.26, 1.0, smoothstep(0.0, 0.6, position.y));
  ${vertEnd}
}`;

const CARD_FRAG = (GLSL) => /* glsl */`
${fragPars(GLSL)}
${lightFns}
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
  vec3 albedo = mix(vTint, vAccent, tx.g) * (0.42 + 0.95 * tx.r);
  float ao = vAO * mix(0.5, 1.0, tx.b);
  vec3 col = albedo * ao * (vLightA + vLightD * getShadowMask());
  gl_FragColor = vec4(col, a);
  ${fragEnd}
}`;

/**
 * Build the ground cover (palette: GLSL defining coverTint / coverAccent / coverDryness; default = the coast).
 * Returns { meshes, rings, update-free } - the rings re-centre themselves in
 * onBeforeRender, so there is no per-frame work in update().
 */
export function createGroundCover(ctx, shading, mask, grassAtlas, palette = COAST_PALETTE) {
  const { GLSL, quality, scene } = ctx;
  const COVER_PARS = COVER_HEAD + palette;
  const hf = ctx.shared.heightField;
  const rng = makeRng(ctx.CONFIG.seed ^ 0x9a55);
  const f = Math.sqrt(quality.grassBlades / 220000);      // low 0.43, medium 0.71, high 1, ultra 1.31
  const rs = Math.pow(f, 0.3);                            // ring radii shrink a little on low tiers to keep density
  const R0 = 17 * rs, R1 = 46 * rs, R2 = 125 * rs, R3 = 340 * rs;
  const rings = [
    { name: 'blades', R: R0, n: Math.round(6200 * f), fade: [0, 0.01, 0.72 * R0, R0], shadows: true },
    { name: 'tufts', R: R1, n: Math.round(14000 * f), quads: 3, size: [1.0, 1.0], fade: [0.58 * R0, 1.0 * R0, 0.74 * R1, R1], shadows: true },
    { name: 'clumps', R: R2, n: Math.round(11000 * f), quads: 2, size: [1.75, 1.3], fade: [0.62 * R1, 1.15 * R1, 0.74 * R2, R2], shadows: false },
    { name: 'far', R: R3, n: Math.round(6000 * f), quads: 2, size: [3.1, 1.8], fade: [0.62 * R2, 1.15 * R2, 0.76 * R3, R3], shadows: false },
  ];

  const common = () => ({
    uHeightMap: { value: hf.texture }, uHfXf: { value: new THREE.Vector4(hf.uvScale.x, hf.uvScale.y, hf.uvOffset.x, hf.uvOffset.y) },
    uMask: { value: mask.texture }, uMaskXf: { value: new THREE.Vector4(mask.scale.x, mask.scale.y, mask.offset.x, mask.offset.y) },
    uCenter: { value: new THREE.Vector2() }, uTile: { value: 1 }, uFade: { value: new THREE.Vector4() },
  });

  const meshes = [];
  for (const ring of rings) {
    const isBlades = ring.name === 'blades';
    const uniforms = shading.litUniforms(common());
    uniforms.uTile.value = ring.R * 2;
    uniforms.uFade.value.fromArray(ring.fade);
    let material;
    if (isBlades) {
      material = new THREE.ShaderMaterial({
        name: 'veg-blades', uniforms, lights: true, fog: false, side: THREE.DoubleSide,
        vertexShader: BLADE_VERT(GLSL, COVER_PARS), fragmentShader: BLADE_FRAG(GLSL),
      });
    } else {
      uniforms.uAtlas = { value: grassAtlas };
      uniforms.uSize = { value: new THREE.Vector2(ring.size[0], ring.size[1]) };
      material = new THREE.ShaderMaterial({
        name: 'veg-' + ring.name, uniforms, lights: true, fog: false, side: THREE.DoubleSide, alphaToCoverage: true,
        vertexShader: CARD_VERT(GLSL, COVER_PARS), fragmentShader: CARD_FRAG(GLSL),
      });
    }
    const geometry = isBlades ? bladeGeometry(ring.n, rng) : cardGeometry(ring.n, ring.quads, rng);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'vegetation-' + ring.name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = ring.shadows;
    mesh.matrixAutoUpdate = false;
    // re-centre the tile a little ahead of whichever camera is rendering
    const center = uniforms.uCenter.value, R = ring.R;
    mesh.onBeforeRender = (renderer, sc, camera) => {
      const e = camera.matrixWorld.elements;
      center.set(e[12] - e[8] * R * 0.5, e[14] - e[10] * R * 0.5);     // -Z axis of the camera, horizontal part
      material.uniformsNeedUpdate = true;
    };
    scene.add(mesh);
    meshes.push(mesh);
    ring.triangles = ring.n * (isBlades ? BLADES_PER_TUFT * 5 : ring.quads * 2);
  }
  return { meshes, rings };
}
