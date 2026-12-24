// Shared lighting for all plant materials.
//
// Plants use small custom ShaderMaterials instead of MeshStandardMaterial: foliage needs wrap lighting,
// transmission towards the sun and soft "volume" normals, and it is drawn with a lot of overdraw, so the
// fragment shaders must stay lean. To sit correctly next to the PBR materials of the other modules the
// same light sources are used:
//   - the sun colour/intensity is read from the scene's DirectionalLight every frame,
//   - the shadow map is sampled through three's own shader chunks (`lights: true`),
//   - sky + bounce light is an "ambient cube" (6 irradiance colours) integrated once on the GPU from the
//     shared analytic sky (GLSL blSkyColor) plus the scene's HemisphereLight - the same energy a
//     MeshStandardMaterial receives from scene.environment + the hemisphere light,
//   - aerial perspective via blApplyFog, tone mapping / colour space via three's chunks.
import * as THREE from 'three';

/**
 * Integrate the analytic sky into six cosine-weighted irradiance colours (+X,-X,+Y,-Y,+Z,-Z).
 * The GPU only evaluates blSkyColor once per texel of a tiny equal-area sky map (a trivial shader: an
 * in-shader integration loop takes many seconds to compile on some drivers); the hemisphere integrals are
 * done on the CPU from the read-back.
 */
function bakeAmbientCube(ctx) {
  const { renderer, GLSL, CONFIG, scene } = ctx;
  const amb = [];
  const SCALE = 4.0, W = 48, H = 24;
  try {
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    rt.texture.colorSpace = THREE.NoColorSpace;
    const mat = new THREE.ShaderMaterial({
      fog: false, toneMapped: false, depthTest: false, depthWrite: false,
      vertexShader: /* glsl */`void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
        ${GLSL.common}
        void main() {
          // equal-area map: x = azimuth, y = cos(polar angle)
          float phi = gl_FragCoord.x / ${W.toFixed(1)} * 6.2831853;
          float y = 1.0 - 2.0 * gl_FragCoord.y / ${H.toFixed(1)};
          float r = sqrt(max(0.0, 1.0 - y * y));
          vec3 sky = min(blSkyColor(vec3(cos(phi) * r, y, sin(phi) * r)), vec3(${SCALE.toFixed(1)}));
          gl_FragColor = vec4(sqrt(sky / ${SCALE.toFixed(1)}), 1.0);            // sqrt: keep precision in 8 bits
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    const tmpScene = new THREE.Scene();
    tmpScene.add(quad);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const prevRT = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(tmpScene, cam);
    const buf = new Uint8Array(W * H * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    renderer.setRenderTarget(prevRT);
    rt.dispose(); mat.dispose(); quad.geometry.dispose();
    const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const sum = N.map(() => [0, 0, 0, 0]);
    for (let j = 0; j < H; j++) {
      const y = 1 - 2 * (j + 0.5) / H, r = Math.sqrt(Math.max(0, 1 - y * y));
      for (let i = 0; i < W; i++) {
        const phi = (i + 0.5) / W * Math.PI * 2, dx = Math.cos(phi) * r, dz = Math.sin(phi) * r, o = (j * W + i) * 4;
        const c0 = (buf[o] / 255) ** 2 * SCALE, c1 = (buf[o + 1] / 255) ** 2 * SCALE, c2 = (buf[o + 2] / 255) ** 2 * SCALE;
        for (let f = 0; f < 6; f++) {
          const w = N[f][0] * dx + N[f][1] * y + N[f][2] * dz;
          if (w > 0) { const a = sum[f]; a[0] += c0 * w; a[1] += c1 * w; a[2] += c2 * w; a[3] += w; }
        }
      }
    }
    for (const a of sum) amb.push(new THREE.Vector3(a[0] / a[3], a[1] / a[3], a[2] / a[3]));
    if (!(amb[2].lengthSq() > 1e-6)) throw new Error('empty readback');
  } catch (err) {
    // conservative constants measured from the default sky
    amb.length = 0;
    for (const c of [[0.17, 0.16, 0.2], [0.36, 0.2, 0.14], [0.2, 0.2, 0.3], [0.2, 0.14, 0.12], [0.3, 0.18, 0.15], [0.19, 0.15, 0.2]]) amb.push(new THREE.Vector3(...c));
  }
  const envI = scene.environmentIntensity ?? CONFIG.ambient.envIntensity;
  for (const a of amb) a.multiplyScalar(envI);
  // hemisphere light (three: irradiance = mix(ground, sky, 0.5 + 0.5 n.y), outgoing = albedo * irradiance / PI)
  let hemi = ctx.shared.sky?.hemi || null;
  if (!hemi) scene.traverse((o) => { if (o.isHemisphereLight && !hemi) hemi = o; });
  if (hemi) {
    const k = hemi.intensity / Math.PI;
    const sky = new THREE.Vector3(hemi.color.r, hemi.color.g, hemi.color.b).multiplyScalar(k);
    const gnd = new THREE.Vector3(hemi.groundColor.r, hemi.groundColor.g, hemi.groundColor.b).multiplyScalar(k);
    const mid = sky.clone().add(gnd).multiplyScalar(0.5);
    amb[2].add(sky); amb[3].add(gnd);
    for (const i of [0, 1, 4, 5]) amb[i].add(mid);
  }
  return amb;
}

export function createShading(ctx) {
  const { CONFIG, scene } = ctx;
  const uniforms = {
    uTime: ctx.uniforms.uTime,
    uSunColor: { value: new THREE.Color().copy(CONFIG.sun.color).multiplyScalar(CONFIG.sun.intensity) },
    uAmb: { value: bakeAmbientCube(ctx) },
  };
  let sun = ctx.shared.sky?.sun || null;
  if (!sun) scene.traverse((o) => { if (o.isDirectionalLight && !sun) sun = o; });

  /** Uniform block for a lit plant material (shares the global uniform objects). */
  function litUniforms(extra = {}) {
    return { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uTime: uniforms.uTime, uSunColor: uniforms.uSunColor, uAmb: uniforms.uAmb, ...extra };
  }

  return {
    uniforms, litUniforms,
    /** Per frame: follow the sun light if the sky module changes it. */
    update() {
      if (!sun) { scene.traverse((o) => { if (o.isDirectionalLight && !sun) sun = o; }); if (!sun) return; }
      uniforms.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
    },
  };
}

/**
 * Light uniforms + the plant shading functions (include-guarded: usable in the vertex stage for per-vertex
 * lighting of thin blades and in the fragment stage). Needs three's <common> chunk (RECIPROCAL_PI) before it.
 */
export const lightFns = /* glsl */`
#ifndef VEG_LIGHT_FNS
#define VEG_LIGHT_FNS
uniform vec3 uSunColor;
uniform vec3 uAmb[6];

// sky + bounce light arriving at a surface with normal n ("ambient cube"); already divided by PI
vec3 vegAmbient(vec3 n) {
  vec3 n2 = n * n;
  return n2.x * (n.x > 0.0 ? uAmb[0] : uAmb[1]) + n2.y * (n.y > 0.0 ? uAmb[2] : uAmb[3]) + n2.z * (n.z > 0.0 ? uAmb[4] : uAmb[5]);
}

// Sunlight on foliage. Returns the direct light factor (multiply by albedo):
//   front: wrapped Lambert (a leaf card stands for many small facets)
//   trans: light transmitted through thin leaves, seen from the unlit side, strongest looking into the sun
vec3 vegSun(vec3 N, vec3 V, float trans, float wrap) {
  float ndl = dot(N, BL_SUN_DIR);
  float front = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
  float back = clamp((-ndl + 0.35) / 1.35, 0.0, 1.0);
  float vdl = max(dot(V, -BL_SUN_DIR), 0.0);
  float glow = trans * back * (0.45 + 2.2 * vdl * vdl * vdl * vdl);
  // transmitted light is filtered by chlorophyll: yellower and more saturated than reflected light
  return uSunColor * RECIPROCAL_PI * (vec3(front) + glow * vec3(1.30, 1.22, 0.42));
}
#endif
`;

// ---- GLSL -------------------------------------------------------------------------------------------
/** Vertex-stage declarations: shared library, time, shadow coordinates. Requires `worldPosition`/`mvPosition` in main. */
export const vertPars = (GLSL) => /* glsl */`
${GLSL.common}
#include <common>
#include <shadowmap_pars_vertex>
uniform float uTime;
varying vec3 vWorldPos;
`;

/** Paste at the end of main() once `vec3 wp` (world position) is final. */
export const vertEnd = /* glsl */`
  vWorldPos = wp;
  vec4 worldPosition = vec4(wp, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #ifdef VEG_SHADOW_PUSH
    // foliage is drawn double-sided into the shadow map: look the shadow up a little towards the sun (no acne)
    worldPosition.xyz += BL_SUN_DIR * VEG_SHADOW_PUSH;
  #endif
  #include <shadowmap_vertex>
`;

/** Fragment-stage declarations and the plant shading model. */
export const fragPars = (GLSL) => /* glsl */`
${GLSL.common}
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
varying vec3 vWorldPos;
${lightFns}

// coverage from a mip-mapped alpha channel. The cut-off drops with distance so thin leaflets and needles do
// not dissolve when the texture is minified; the edge is sharpened to about one pixel so that
// alpha-to-coverage (MSAA) antialiases it and a plain alpha test stays crisp.
float vegCoverage(float a, vec2 texelUV, float nearCut) {
  vec2 dx = dFdx(texelUV), dy = dFdy(texelUV);
  float lod = 0.5 * log2(max(dot(dx, dx), dot(dy, dy)) + 1e-8);
  float cut = mix(nearCut, 0.14, clamp(lod * 0.28, 0.0, 1.0));
  return clamp((a - cut) / max(fwidth(a), 1e-4) + 0.5, 0.0, 1.0);
}

`;

/** Contract epilogue: paste after `gl_FragColor = vec4(colour, alpha);` */
export const fragEnd = /* glsl */`
  gl_FragColor.rgb = blApplyFog(gl_FragColor.rgb, cameraPosition, vWorldPos);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/** Depth-only fragment shader for alpha-tested, wind-animated shadow casters. */
export const depthFragment = /* glsl */`
uniform sampler2D uAtlas;
varying vec2 vUv;
void main() {
  if (texture2D(uAtlas, vUv).a < 0.4) discard;
  gl_FragColor = vec4(1.0);
}`;
export const depthFragmentSolid = /* glsl */`void main() { gl_FragColor = vec4(1.0); }`;

/**
 * Restrict shadow casting of an instanced mesh to its first `count` instances (the ones near the railway):
 * instances are sorted so that casters come first, and the instance count is swapped around the shadow pass.
 */
export function limitShadowInstances(mesh, count) {
  const isIM = mesh.isInstancedMesh;
  let full = 0;
  mesh.onBeforeShadow = () => {
    if (isIM) { full = mesh.count; mesh.count = Math.min(full, count); }
    else { full = mesh.geometry.instanceCount; mesh.geometry.instanceCount = Math.min(full, count); }
  };
  mesh.onAfterShadow = () => { if (isIM) mesh.count = full; else mesh.geometry.instanceCount = full; };
}
