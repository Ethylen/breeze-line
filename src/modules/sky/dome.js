// The runtime sky: analytic sunset gradient (blSkyColor) + sun disc + two baked, drifting cloud layers.
// Per pixel this is blSkyColor, two texture fetches and a handful of mixes: the heavy lifting was done
// at load (cloudbake.js).
import * as THREE from 'three';
import { SKY_MAP_GLSL } from './mapping.js';
import { CLOUD } from './cloudbake.js';

const f = (n) => Number(n).toFixed(5);

export const SUN_ANGULAR_RADIUS = 0.0052;   // rad (0.30 deg: a touch larger than life, like a short telephoto)

// GLSL: vec3 skyLit(vec3 dir, bool disc) -> linear HDR radiance of the sky incl. clouds (and the sun disc)
const SKY_LIT_GLSL = /* glsl */`
uniform sampler2D uCloudLo;
uniform sampler2D uCloudHi;
uniform vec2 uShiftLo;      // km the low layer has drifted since the bake
uniform vec2 uShiftHi;
uniform vec3 uSunRight;     // tangent frame of the sun disc
uniform vec3 uSunUp;

float skyHG(float g, float mu) {
  float d = 1.0 + g * g - 2.0 * g * mu;
  return (1.0 - g * g) / (d * sqrt(d));
}

vec3 skyLit(vec3 dir, float discAmount) {
  vec3 col = blSkyColor(dir);
  if (dir.y < -0.012) return col;

  float mu = dot(dir, BL_SUN_DIR);
  float sunward = smoothstep(-0.25, 0.95, mu);
  float low = 1.0 - smoothstep(0.0, 0.30, dir.y);                 // 1 near the horizon
  vec4 hi = texture2D(uCloudHi, skyCloudUv(dir, ${f(CLOUD.highAlt)}, uShiftHi));
  vec4 lo = texture2D(uCloudLo, skyCloudUv(dir, ${f(CLOUD.lowAlt)}, uShiftLo));

  // crepuscular shadows: cumulus between us and the sun take a bite out of the sunward glow
  col *= 1.0 - 0.42 * (1.0 - hi.b);

  // the sun: limb-darkened, slightly flattened by refraction, reddened by the long air path
  vec2 o = vec2(dot(dir, uSunRight), dot(dir, uSunUp) * 1.06) * ${f(1 / SUN_ANGULAR_RADIUS)};
  float r = length(o);
  float aa = clamp(fwidth(r), 0.04, 0.5);                         // (derivative taken outside the branch)
  if (r < 1.5) {
    float m = sqrt(max(1.0 - r * r, 0.0));
    vec3 limb = 1.0 - vec3(0.42, 0.60, 0.80) * (1.0 - m);        // blue darkens fastest towards the limb
    col += vec3(46.0, 24.0, 7.5) * limb * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, r)) * discAmount;
  }

  // --- high layer: cirrus / altocumulus / far haze bars (thin: strong forward scattering)
  float fwdH = min(skyHG(0.76, mu), 26.0);
  vec3 sunH = mix(vec3(0.95, 0.38, 0.33), vec3(1.15, 0.72, 0.32), sunward);       // rose away from the sun, gold towards it
  sunH *= mix(vec3(1.0), vec3(0.95, 0.60, 0.42), low * low);                       // reddened through the low haze
  vec3 ambH = mix(vec3(0.150, 0.150, 0.235), vec3(0.30, 0.20, 0.20), sunward * low);
  vec3 cH = sunH * (hi.r * hi.r) * (0.15 * fwdH + 0.62) + ambH * (hi.g * hi.g);
  col = col * (1.0 - hi.a) + cH;

  // --- low layer: cumulus (dense: dark body, blazing rim towards the sun, rose-gold when front lit)
  float fwdL = min(skyHG(0.83, mu), 44.0);
  vec3 sunL = mix(vec3(1.06, 0.45, 0.19), vec3(1.30, 0.70, 0.28), sunward);
  vec3 ambL = mix(vec3(0.070, 0.088, 0.160), vec3(0.150, 0.110, 0.130), sunward * (0.4 + 0.6 * low));
  vec3 cL = sunL * ((lo.r * lo.r) * (0.30 * fwdL + 0.70 + 0.12 * max(-mu, 0.0)) + (lo.g * lo.g) * (0.20 + 0.12 * mu * mu))
          + ambL * (lo.b * lo.b);
  col = col * (1.0 - lo.a) + cL;
  return col;
}
`;

function skyUniforms(ctx, clouds, shift) {
  const sunDir = ctx.CONFIG.sun.dir;
  const right = new THREE.Vector3().crossVectors(sunDir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, sunDir).normalize();
  return {
    uCloudLo: { value: clouds.low }, uCloudHi: { value: clouds.high },
    uShiftLo: shift.low, uShiftHi: shift.high,
    uSunRight: { value: right }, uSunUp: { value: up },
  };
}

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  // rotation only (the sky is infinitely far), pinned to the far plane so that it is depth-tested
  // against the scene and only the visible sky pixels are shaded
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

/** The visible sky. `shift` = { low: {value: Vector2}, high: {value: Vector2} } (shared uniform objects). */
export function createDome(ctx, clouds, shift) {
  const mat = new THREE.ShaderMaterial({
    name: 'sky-dome',
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, dithering: true,
    uniforms: skyUniforms(ctx, clouds, shift),
    vertexShader: VERT,
    fragmentShader: /* glsl */`
      #include <common>
      #include <dithering_pars_fragment>
      ${ctx.GLSL.common}
      ${SKY_MAP_GLSL}
      ${SKY_LIT_GLSL}
      varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(skyLit(normalize(vDir), 1.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  dome.name = 'sky-dome';
  dome.frustumCulled = false;
  dome.renderOrder = 1000;          // last of the opaque objects: everything in front has already written depth
  dome.matrixAutoUpdate = false;
  dome.castShadow = dome.receiveShadow = false;
  return dome;
}

/**
 * Renders the sky (with clouds, WITHOUT the sun disc: the DirectionalLight provides the sun's highlight)
 * into a cube render target.  Below the horizon it paints a rough impression of the sea and the land so
 * that reflections on the underside of things are not just "more sky".  The water side follows world.waterSide.
 */
export function renderSkyCube(ctx, clouds, shift, size) {
  const { renderer } = ctx;
  // Which side the water is on, and what the land looks like from below (route-resolved; the coast strings are
  // the original shader text). Léman: the lake on +X, deep blue; vineyards, meadows and gravel on -X.
  const lake = ctx.world && ctx.world.waterSide === 1;
  const WATER = lake ? 'vec3(0.012, 0.034, 0.070)' : 'vec3(0.010, 0.040, 0.060)';
  const LAND = lake ? 'vec3(0.185, 0.200, 0.095)' : 'vec3(0.34, 0.27, 0.17)';
  const LANDWARD = lake ? '-dir.x' : 'dir.x';
  const cubeRT = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  cubeRT.texture.name = 'sky-env-cube';
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
    uniforms: skyUniforms(ctx, clouds, shift),
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      ${ctx.GLSL.common}
      ${SKY_MAP_GLSL}
      ${SKY_LIT_GLSL}
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = skyLit(vec3(dir.x, max(dir.y, 0.0), dir.z), 0.0);
        if (dir.y < 0.0) {
          // sea on the -X side (dark, with the sunset mirrored in it), warm sand and dune grass on the +X side
          vec3 mirrored = blSkyColor(vec3(dir.x, -dir.y, dir.z));
          float fres = 0.04 + 0.96 * pow(1.0 - min(-dir.y, 1.0), 5.0);
          vec3 sea = mix(${WATER}, mirrored, fres);
          float sunGround = max(BL_SUN_DIR.y, 0.0) * BL_SUN_INTENSITY;
          vec3 land = ${LAND} * (BL_SUN_COLOR * sunGround * 0.32 + blSkyColor(vec3(0.0, 1.0, 0.0)) * 1.6 + 0.05);
          vec3 ground = mix(sea, land, smoothstep(-0.35, 0.25, ${LANDWARD} / max(length(dir.xz), 1e-4)));
          col = mix(col, ground, smoothstep(0.0, -0.03, dir.y));
        }
        gl_FragColor = vec4(min(col, vec3(48.0)), 1.0);
      }`,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  const scene = new THREE.Scene();
  scene.add(box);
  const cubeCam = new THREE.CubeCamera(0.1, 10, cubeRT);
  cubeCam.update(renderer, scene);
  mat.dispose(); box.geometry.dispose();
  return cubeRT;
}
