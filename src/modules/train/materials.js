// Materials of the train. Three surface families, each one draw call per car:
//
//   paint  - MeshPhysicalMaterial with clearcoat. The livery, panel seams, sheet-metal waviness, grime
//            and lettering decals are all computed analytically from the car-local position, so they
//            stay razor sharp at any camera distance and cost no texture memory.
//   detail - MeshStandardMaterial for everything else (frames, underframe, roof gear, bogies ...).
//            Albedo comes from vertex colours x atlas; roughness / metalness / emissive are per vertex.
//   glass  - transparent, reflective, fritted edges; fakes a lit saloon behind it when the interior
//            module is not there.
//
// All of them share the "rig": a few rigid part matrices applied in the vertex shader
// (door leaves, steps, bellows, pantograph, wheels) so moving parts cost no extra draw calls.
import * as THREE from 'three';

export const PART = { DOOR_A: 1, DOOR_B: 2, STEP: 3, NEXT: 4, PAN_LOWER: 5, PAN_UPPER: 6, PAN_HEAD: 7, COUNT: 8 };
export const LAMP = { ALWAYS: 0, HEAD: 1, TAIL: 2, BUTTON: 3, INTERIOR: 4, DOORWARN: 5, COUNT: 6 };
export const NDECAL = 8;

const RIG_PARS = /* glsl */`
attribute vec4 aSurf;
attribute vec2 aRig;
uniform mat4 uPart[${PART.COUNT}];
varying vec3 vLocal;
varying vec4 vSurf;
`;

/** Vertex-stage injection shared by all train materials (and their depth materials). */
function injectRig(shader, uniforms, { depth = false, extraPars = '', extraMain = '' } = {}) {
  shader.uniforms.uPart = uniforms.uPart;
  let vs = shader.vertexShader.replace('#include <common>', `#include <common>\n${RIG_PARS}${extraPars}`);
  if (!depth) {
    vs = vs.replace('#include <beginnormal_vertex>', /* glsl */`#include <beginnormal_vertex>
      if (aRig.y > 0.0) objectNormal = normalize(mix(objectNormal, mat3(uPart[int(aRig.x + 0.5)]) * objectNormal, aRig.y));`);
  }
  vs = vs.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
      vLocal = position; vSurf = aSurf;
      if (aRig.y > 0.0) transformed = mix(transformed, (uPart[int(aRig.x + 0.5)] * vec4(transformed, 1.0)).xyz, aRig.y);
      ${extraMain}`);
  shader.vertexShader = vs;
}

const AXES_PARS = /* glsl */`varying vec3 vAxX; varying vec3 vAxY; varying vec3 vAxZ;\n`;
const AXES_MAIN = /* glsl */`
      // car-local axes in view space (for analytic normal perturbation in the fragment stage)
      #ifdef USE_INSTANCING
        mat3 blMV = mat3(modelViewMatrix) * mat3(instanceMatrix);
      #else
        mat3 blMV = mat3(modelViewMatrix);
      #endif
      vAxX = normalize(blMV[0]); vAxY = normalize(blMV[1]); vAxZ = normalize(blMV[2]);`;

// ------------------------------------------------------------------------------------------------
// paint
// ------------------------------------------------------------------------------------------------
const PAINT_PARS = (GLSL) => /* glsl */`
${GLSL.common}
uniform vec4 uCar;                    // car index, has front cab, has rear cab, random seed
uniform sampler2D uAtlas;
uniform vec4 uDecalA[${NDECAL}];      // z centre on the +X side, z centre on the -X side, y centre, enabled
uniform vec4 uDecalB[${NDECAL}];      // half width, half height
uniform vec4 uDecalUV[${NDECAL}];     // atlas rect u0 v0 u1 v1
uniform vec4 uFrontDecal;             // y centre, half width, half height, enabled
uniform vec4 uFrontDecalUV;
varying vec3 vLocal;
varying vec4 vSurf;
varying vec3 vAxX; varying vec3 vAxY; varying vec3 vAxZ;

const vec3 BL_RED   = vec3(0.500, 0.011, 0.017);
const vec3 BL_PALE  = vec3(0.640, 0.640, 0.610);
const vec3 BL_ROOF  = vec3(0.470, 0.480, 0.480);
const vec3 BL_BLACK = vec3(0.012, 0.013, 0.015);
const vec3 BL_ANTH  = vec3(0.055, 0.058, 0.064);

float blEdge(float v) { float w = max(fwidth(v), 1e-5); return smoothstep(-0.75 * w, 0.75 * w, v); }
// groove across coordinate x (metres), half width w: returns (slope, darkening); fades out when sub-pixel
vec2 blGroove(float x, float w) {
  float fw = fwidth(x);
  float lod = clamp(1.6 * w / max(fw, 1e-6), 0.0, 1.0);
  float s = clamp(abs(x) / w, 0.0, 1.0);
  float slope = sign(x) * s * (1.0 - s) * 4.0;
  float dark = (1.0 - smoothstep(0.25, 0.8, s));
  // wider, softer footprint when far away so the line does not sparkle
  float far = (1.0 - smoothstep(0.0, max(w, fw * 1.2), abs(x))) * (1.0 - lod) * clamp(w / max(fw, 1e-6), 0.0, 1.0);
  return vec2(slope * lod, dark * lod + far);
}
`;

const PAINT_COLOR = /* glsl */`
  vec3 P = vLocal;
  float blCode = vColor.r;
  float dF = 9.3 - P.z, dR = 9.3 + P.z;
  float dn = min(uCar.y > 0.5 ? dF : 99.0, uCar.z > 0.5 ? dR : 99.0);     // distance from a cab end
  float endSign = (uCar.y > 0.5 && (uCar.z < 0.5 || dF < dR)) ? 1.0 : -1.0;
  float sideSign = P.x >= 0.0 ? 1.0 : -1.0;

  // ---- livery ---------------------------------------------------------------------------------
  float kNose = smoothstep(2.9, 1.0, dn);
  float bandLo = mix(1.745, 1.49, kNose);
  float bandHi = mix(3.07, 3.56, smoothstep(1.75, 1.2, dn));
  float skirtTop = mix(0.985, 0.74, smoothstep(2.6, 1.3, dn));

  vec3 col = BL_RED;
  float blGloss = 1.0, blRough = 0.42;
  float roofM = blEdge(P.y - 3.178);
  col = mix(col, BL_ROOF, roofM);
  float stripe = blEdge(P.y - (bandLo - 0.090)) * (1.0 - blEdge(P.y - (bandLo - 0.048)));
  col = mix(col, BL_PALE, stripe);
  float band = blEdge(P.y - bandLo) * (1.0 - blEdge(P.y - bandHi));
  col = mix(col, BL_BLACK, band);
  float skirt = 1.0 - blEdge(P.y - skirtTop);
  col = mix(col, BL_ANTH, skirt);
  blGloss = mix(blGloss, 0.55, max(skirt, roofM * (1.0 - band)));
  blRough = mix(blRough, 0.58, max(skirt, roofM * (1.0 - band)));
  blRough = mix(blRough, 0.22, band);
  if (blCode > 0.5 && blCode < 1.5) {            // door leaf: pale, with a dark kick strip at the bottom
    col = mix(BL_ANTH, BL_PALE, blEdge(P.y - 1.085));
    blGloss = 1.0; blRough = 0.40; band = 0.0; skirt = 0.0; roofM = 0.0;
  } else if (blCode > 1.5 && blCode < 2.5) { col = BL_ANTH; blGloss = 0.5; blRough = 0.6; band = 0.0; skirt = 1.0; }
  else if (blCode > 2.5) { col = BL_ROOF; blGloss = 0.55; blRough = 0.58; band = 0.0; roofM = 1.0; }

  // ---- lettering decals (planar projection from the side) ------------------------------------------
  if (abs(P.x) > 1.2 && blCode < 0.5) {
    for (int i = 0; i < ${NDECAL}; i++) {
      vec4 A = uDecalA[i];
      if (A.w < 0.5) continue;
      float zc = sideSign > 0.0 ? A.x : A.y;
      vec2 hs = uDecalB[i].xy;
      vec2 q = vec2(-sideSign * (P.z - zc), P.y - A.z);        // reading coordinates (to the viewer's right, up)
      if (abs(q.x) < hs.x && abs(q.y) < hs.y) {
        vec4 R = uDecalUV[i];
        vec2 sc = vec2(R.z - R.x, R.w - R.y) * 0.5 / hs;
        vec2 uvd = (R.xy + R.zw) * 0.5 + q * sc;
        vec2 gx = vec2(-sideSign * dFdx(P.z), dFdx(P.y)) * sc, gy = vec2(-sideSign * dFdy(P.z), dFdy(P.y)) * sc;
        vec4 t = textureGrad(uAtlas, uvd, gx, gy);
        col = col * (1.0 - t.a) + t.rgb;
      }
    }
  }
  if (uFrontDecal.w > 0.5 && dn < 0.5 && blCode < 0.5) {       // unit number on the cab front
    vec2 q = vec2(endSign * P.x, P.y - uFrontDecal.x);
    vec2 hs = uFrontDecal.yz;
    if (abs(q.x) < hs.x && abs(q.y) < hs.y) {
      vec4 R = uFrontDecalUV;
      vec2 sc = vec2(R.z - R.x, R.w - R.y) * 0.5 / hs;
      vec4 t = textureGrad(uAtlas, (R.xy + R.zw) * 0.5 + q * sc, vec2(endSign * dFdx(P.x), dFdx(P.y)) * sc, vec2(endSign * dFdy(P.x), dFdy(P.y)) * sc);
      col = col * (1.0 - t.a) + t.rgb;
    }
  }

  // ---- panel seams (analytic grooves: slope for the normal, a touch of dirt in the gap) -------------
  vec3 blGrad = vec3(0.0);          // local-space tilt to apply to the normal
  float seamDark = 0.0;
  if (blCode < 0.5) {
    vec2 g;
    float onSide = step(1.2, abs(P.x)) * step(P.y, 3.20);
    // vertical body joints on the window pillars, at the door portals and car ends
    float zp = abs(P.z) < 4.0 ? mod(P.z + 0.9, 1.8) - 0.9 : (abs(P.z) < 5.0 ? abs(P.z) - 4.66 : (abs(P.z) < 8.0 ? abs(P.z) - 6.44 : abs(P.z) - 8.72));
    float cabZone = step(dn, 2.5);
    g = blGroove(zp, 0.0035) * onSide * (1.0 - cabZone) * step(skirtTop, P.y);
    blGrad.z += g.x * 0.55; seamDark += g.y * 0.55;
    // cab door outline (a real seam around the driver's door) on cab cars
    if (dn < 2.5) {
      float inY = step(1.0, P.y) * step(P.y, 3.02);
      g = blGroove(dn - 2.34, 0.004) * inY * onSide; blGrad.z += g.x * 0.7 * -endSign; seamDark += g.y * 0.8;
      g = blGroove(dn - 1.02, 0.004) * inY * onSide * step(1.3, abs(P.x)); blGrad.z += g.x * 0.7 * -endSign; seamDark += g.y * 0.8;
      float inZ = step(1.02, dn) * step(dn, 2.34) * onSide;
      g = blGroove(P.y - 3.02, 0.004) * inZ; blGrad.y += g.x * 0.7; seamDark += g.y * 0.8;
      g = blGroove(P.y - 1.0, 0.004) * inZ; blGrad.y += g.x * 0.7; seamDark += g.y * 0.8;
    }
    // skirt: joint to the body and access hatches between the bogies
    g = blGroove(P.y - 0.985, 0.004) * onSide * step(2.6, dn); blGrad.y += g.x * 0.6; seamDark += g.y * 0.7;
    if (P.y < 0.985 && abs(P.z) < 4.5) {
      float zh = mod(P.z + 0.575, 1.15) - 0.575;
      g = blGroove(zh, 0.004) * onSide; blGrad.z += g.x * 0.6; seamDark += g.y * 0.8;
      g = blGroove(P.y - 0.50, 0.003) * onSide; blGrad.y += g.x * 0.5; seamDark += g.y * 0.6;
      // quarter-turn latches
      vec2 lq = vec2(abs(zh) - 0.50, P.y - 0.90);
      seamDark += (1.0 - smoothstep(0.012, 0.016, length(lq))) * 0.7 * onSide;
    }
    // roof: transverse sheet joints and two longitudinal ones
    if (P.y > 3.22 && dn > 2.2) {
      float zr = mod(P.z + 0.3, 1.55) - 0.775;
      g = blGroove(zr, 0.005); blGrad.z += g.x * 0.5; seamDark += g.y * 0.5;
      g = blGroove(abs(P.x) - 0.86, 0.005); blGrad.x += g.x * 0.5 * sign(P.x); seamDark += g.y * 0.5;
    }
    // glazing band: the glass panels butt against each other with a fine shadow gap
    g = blGroove(P.y - bandLo, 0.003) * onSide; blGrad.y += g.x * 0.45; seamDark += g.y * 0.35;
    g = blGroove(P.y - 3.07, 0.003) * onSide * step(1.8, dn); blGrad.y += g.x * 0.45; seamDark += g.y * 0.35;
  }

  // ---- sheet-metal waviness (very low amplitude, makes reflections of the horizon wobble) -----------
  {
    vec2 wq = vec2(P.z * 1.9 + uCar.w, P.y * 2.6 + sideSign * 3.0);
    float e = 0.11;
    float wz = blNoise(wq + vec2(e, 0.0)) - blNoise(wq - vec2(e, 0.0));
    float wy = blNoise(wq + vec2(0.0, e)) - blNoise(wq - vec2(0.0, e));
    float amp = 0.026 * (1.0 - 0.6 * band);
    blGrad.z += wz * amp; blGrad.y += wy * amp * 0.7;
  }

  // ---- grime -------------------------------------------------------------------------------------
  float n1 = blNoise(vec2(P.z * 0.9 + uCar.w * 7.0, P.y * 1.7 + sideSign * 5.0));
  float n2 = blNoise(vec2(P.z * 3.7 - uCar.w, P.y * 6.0 + P.x));
  float streak = blNoise(vec2(P.z * 17.0 + uCar.w * 3.0, P.y * 0.9));
  float low = smoothstep(1.55, 0.45, P.y);
  float bogie = exp(-pow((abs(P.z) - 6.4) / 2.3, 2.0));
  float dirt = low * (0.09 + 0.26 * n1 + 0.26 * bogie) + low * low * 0.12;
  // rain streaks below the glazing band and below the gutter
  float sBand = smoothstep(bandLo, bandLo - 0.5, P.y) * step(P.y, bandLo) * smoothstep(0.55, 0.9, streak) * 0.16;
  float sGut = smoothstep(3.18, 2.9, P.y) * step(P.y, 3.18) * smoothstep(0.5, 0.95, streak) * 0.10;
  dirt += (sBand + sGut) * (1.0 - band * 0.5);
  // roof: soot and dust, heavier along the centre and around the pantograph on the middle car
  float roofDirt = smoothstep(3.2, 3.55, P.y) * (0.30 + 0.35 * n1 + 0.25 * n2);
  roofDirt += smoothstep(3.3, 3.7, P.y) * (uCar.x > 0.5 && uCar.x < 1.5 ? exp(-pow((P.z + 4.2) / 3.2, 2.0)) * 0.35 : 0.0);
  // nose: insects and dust on the leading face
  float noseDirt = (1.0 - smoothstep(0.0, 0.9, dn)) * (0.10 + 0.22 * n2) * smoothstep(3.3, 1.2, P.y);
  dirt = clamp(dirt + noseDirt + n2 * 0.05, 0.0, 0.85);
  roofDirt = clamp(roofDirt, 0.0, 0.8);
  vec3 dustCol = mix(vec3(0.150, 0.138, 0.122), vec3(0.085, 0.068, 0.056), bogie * low);   // dry dust -> brake dust
  col = mix(col, dustCol, dirt * 0.80);
  col = mix(col, vec3(0.050, 0.047, 0.045), roofDirt * roofM);
  col *= 1.0 - 0.75 * clamp(seamDark, 0.0, 1.0);
  float blDirt = max(dirt, roofDirt * roofM);
  blGloss *= 1.0 - 0.85 * blDirt;
  blRough = mix(blRough, 0.9, blDirt * 0.8);
  diffuseColor.rgb = col;
`;

/** Paint shader body for a livery (see train/livery.js); null = the built-in coast livery, text unchanged. */
function paintColor(livery) {
  if (!livery) return PAINT_COLOR;
  const i0 = PAINT_COLOR.indexOf('  // ---- livery'), i1 = PAINT_COLOR.indexOf('  // ---- lettering decals');
  return PAINT_COLOR.slice(0, i0) + livery.block + (livery.tune ? livery.tune(PAINT_COLOR.slice(i1)) : PAINT_COLOR.slice(i1));
}

export function makePaintMaterial(ctx, atlas, car, livery = null) {
  const { GLSL } = ctx;
  const pars = PAINT_PARS(GLSL) + (livery ? livery.pars : ''), body = paintColor(livery);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.42, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.05,
    vertexColors: true, side: THREE.FrontSide, shadowSide: THREE.DoubleSide, envMapIntensity: 1.0,
  });
  mat.onBeforeCompile = (shader) => {
    injectRig(shader, car.uniforms, { extraPars: AXES_PARS, extraMain: AXES_MAIN });
    Object.assign(shader.uniforms, {
      uCar: car.uniforms.uCar, uAtlas: { value: atlas.texture },
      uDecalA: car.uniforms.uDecalA, uDecalB: car.uniforms.uDecalB, uDecalUV: car.uniforms.uDecalUV,
      uFrontDecal: car.uniforms.uFrontDecal, uFrontDecalUV: car.uniforms.uFrontDecalUV,
    });
    if (livery) shader.uniforms.uLivery = car.uniforms.uLivery;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${pars}`)
      .replace('#include <color_fragment>', body)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = blRough;')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        normal = normalize(normal - blGrad.x * vAxX - blGrad.y * vAxY - blGrad.z * vAxZ);`)
      .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = normal;')
      .replace('#include <lights_physical_fragment>', /* glsl */`#include <lights_physical_fragment>
        material.clearcoat *= blGloss;
        material.clearcoatRoughness = mix(0.045, 0.5, blDirt);`);
  };
  mat.customProgramCacheKey = () => 'bl-train-paint' + (livery ? '-' + livery.id : '');
  return mat;
}

// ------------------------------------------------------------------------------------------------
// detail
// ------------------------------------------------------------------------------------------------
export function makeDetailMaterial(ctx, atlas, uniforms, { bogie = false } = {}) {
  const { GLSL } = ctx;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.6, metalness: 0.0, vertexColors: true, map: atlas.texture,
    side: THREE.FrontSide, shadowSide: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    injectRig(shader, uniforms);
    shader.uniforms.uLamp = uniforms.uLamp;
    shader.uniforms.uCar = uniforms.uCar;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        uniform float uLamp[${LAMP.COUNT}];
        uniform vec4 uCar;
        varying vec3 vLocal; varying vec4 vSurf;`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 blBase = diffuseColor.rgb;
        float blDirt = 0.0;
        {
          vec3 P = vLocal;
          float n1 = blNoise(vec2(P.z * 2.3 + uCar.w * 5.0, P.y * 3.1 + P.x * 2.0));
          float n2 = blNoise(vec2(P.z * 11.0 + P.x * 7.0, P.y * 9.0 - uCar.w));
          ${bogie
    ? 'blDirt = 0.42 + 0.30 * n1 + 0.18 * n2 - 0.25 * smoothstep(0.3, 0.9, vSurf.y);'
    : `float low = smoothstep(1.25, 0.30, P.y);
          float roof = smoothstep(3.3, 3.8, P.y);
          blDirt = low * (0.20 + 0.32 * n1) + roof * (0.22 + 0.3 * n1) + 0.10 * n2 * (low + roof);
          blDirt *= step(P.y, 1.0) + step(3.2, P.y) * step(1.44, abs(P.x) + step(3.6, P.y) * 9.0) + step(1.44, abs(P.x)) + step(9.2, abs(P.z));`}
          blDirt = clamp(blDirt, 0.0, 0.85) * (1.0 - step(0.01, vSurf.z));
          vec3 dust = mix(vec3(0.095, 0.078, 0.064), vec3(0.165, 0.150, 0.130), n2);
          diffuseColor.rgb = mix(diffuseColor.rgb, dust, blDirt * 0.85);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vSurf.x, 0.92, blDirt);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y * (1.0 - blDirt * 0.9);')
      .replace('#include <emissivemap_fragment>', /* glsl */`
        totalEmissiveRadiance += blBase * vSurf.z * uLamp[int(vSurf.w + 0.5)];`);
  };
  mat.customProgramCacheKey = () => 'bl-train-detail' + (bogie ? '-bogie' : '');
  return mat;
}

// ------------------------------------------------------------------------------------------------
// glass
// ------------------------------------------------------------------------------------------------
// Vertex data of the glass mesh:  uv = position on the pane in metres relative to the opening centre,
// color = (half width, half height, corner radius) of the clear zone (everything outside is black frit),
// aSurf = (kind, tilt seed a, tilt seed b, _).  kind 0 saloon, 1 door, 2 windscreen / cab, 3 lamp or display cover.
export function makeGlassMaterial(ctx, car) {
  const { GLSL } = ctx;
  const mat = new THREE.MeshStandardMaterial({
    color: 0x6f6a62, roughness: 0.035, metalness: 0.0, vertexColors: false,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.25,
  });
  mat.onBeforeCompile = (shader) => {
    injectRig(shader, car.uniforms, {
      extraPars: AXES_PARS + /* glsl */`attribute vec3 color; varying vec3 vPane; varying vec2 vPaneUv; varying vec3 vCamLocal; varying vec3 vGlassPos;\n`,
      extraMain: AXES_MAIN + /* glsl */`
      vPane = color; vPaneUv = uv; vGlassPos = transformed;
      vCamLocal = (cameraPosition - modelMatrix[3].xyz) * mat3(modelMatrix);`,
    });
    shader.uniforms.uGlass = car.uniforms.uGlass;
    shader.uniforms.uCar = car.uniforms.uCar;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        uniform vec4 uGlass;          // fake interior strength, interior light level, _, _
        uniform vec4 uCar;
        varying vec3 vLocal; varying vec4 vSurf;
        varying vec3 vPane; varying vec2 vPaneUv; varying vec3 vCamLocal; varying vec3 vGlassPos;
        varying vec3 vAxX; varying vec3 vAxY; varying vec3 vAxZ;`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        // Which face of the pane is this? three.js draws transparent double-sided meshes in two passes
        // (BackSide with the winding flipped, then FrontSide), so gl_FrontFacing alone is not enough.
        #ifdef FLIP_SIDED
          float blOutside = gl_FrontFacing ? 0.0 : 1.0;
        #else
          float blOutside = gl_FrontFacing ? 1.0 : 0.0;
        #endif
        {
          // every pane sits at a very slightly different angle (and bows a little): reflections break up per window
          vec2 tilt = (vSurf.yz - 0.5) * 0.012 + vPaneUv * vec2(0.004, 0.003) * (vSurf.y - 0.3);
          vec3 tz = vAxZ, ty = vAxY;
          if (abs(dot(normal, vAxZ)) > 0.7) tz = vAxX;      // windscreen: tilt in x / y
          normal = normalize(normal + (tz * tilt.x + ty * tilt.y) * (blOutside > 0.5 ? 1.0 : -1.0));
        }`)
      .replace('#include <opaque_fragment>', /* glsl */`
        {
          float kind = vSurf.x;
          float outside = blOutside;
          float nv = saturate(dot(normal, geometryViewDir));
          float fres = 0.045 + 0.955 * pow(1.0 - nv, 5.0);
          vec3 spec = totalSpecular;
          // frit: rounded clear zone
          vec2 q = abs(vPaneUv) - (vPane.xy - vPane.z);
          float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vPane.z;
          float aaw = max(fwidth(sd), 1e-4);
          float frit = smoothstep(-aaw, aaw, sd);
          // dotted fade-out of the frit (2 cm band of dots), only resolved up close
          float dots = (1.0 - smoothstep(0.0025, 0.0040, length(fract(vPaneUv / 0.012) - 0.5) * 0.012)) * smoothstep(-0.03, -0.002, sd) * (1.0 - frit);
          dots *= clamp(0.004 / max(fwidth(vPaneUv.x), 1e-5), 0.0, 1.0);
          frit = max(frit, dots * 0.8);
          if (kind > 2.5) frit = 0.0;

          // dust film: a little sun-lit haze, heavier towards the lower edge
          float film = (0.022 + 0.05 * smoothstep(0.1, -vPane.y, vPaneUv.y) * blNoise(vPaneUv * 9.0 + vSurf.yz * 40.0)) * (kind > 2.5 ? 0.3 : 1.0);
          vec3 haze = totalDiffuse * film;

          float absorb = mix(0.10, kind > 1.5 && kind < 2.5 ? 0.42 : 0.30, outside);
          if (kind > 2.5) absorb = 0.05;
          float T = (1.0 - fres * mix(0.35, 1.0, outside)) * (1.0 - absorb) * (1.0 - film * 2.0);
          if (outside < 0.5) spec *= 0.18;${ctx.world.waterSide === 1 ? `
          // Léman: the hero seat looks away from the sun; the car body stands between the sun and the inner face of this pane
          if (outside < 0.5) spec = reflectedLight.indirectSpecular * 0.18;` : ''}

          // ---- fake lit saloon (only from outside, only when the real interior is absent) ----------
          vec3 inner = vec3(0.0);
          float cover = 0.0;
          if (outside > 0.5 && kind < 1.5 && uGlass.x > 0.001) {
            vec3 ro = vGlassPos;
            vec3 rd = normalize(vGlassPos - vCamLocal);
            float sgn = rd.x > 0.0 ? 1.0 : -1.0;
            float tx = (sgn * 1.31 - ro.x) / (abs(rd.x) > 1e-4 ? rd.x : 1e-4);
            float ty = rd.y > 0.0 ? (3.16 - ro.y) / max(rd.y, 1e-4) : (1.02 - ro.y) / min(rd.y, -1e-4);
            float t = min(tx, ty);
            vec3 h = ro + rd * t;
            float L = uGlass.y;
            cover = 1.0;
            if (ty < tx) {
              if (rd.y > 0.0) {
                float strip = 1.0 - smoothstep(0.045, 0.075, abs(abs(h.x) - 0.47));
                float seg = smoothstep(0.02, 0.05, abs(mod(h.z, 1.2) - 0.6) - 0.0);
                inner = vec3(0.36, 0.33, 0.28) * L + strip * seg * vec3(5.2, 4.4, 3.2) * L;
              } else {
                inner = vec3(0.030, 0.030, 0.036) * L;
              }
            } else {
              float zc = mod(h.z + 0.9, 1.8) - 0.9;
              float win = step(abs(zc), 0.76) * step(abs(h.z), 4.4) * step(1.86, h.y) * step(h.y, 2.94);
              cover = 1.0 - win * 0.6;                 // the far panes are tinted too
              inner = mix(vec3(0.21, 0.19, 0.16), vec3(0.30, 0.27, 0.23), smoothstep(2.9, 3.16, h.y)) * L;
            }
            // seat backs along both walls (blue moquette), with gaps between the bays
            if (kind < 0.5) {
              float ts = rd.y < -1e-4 ? (2.26 - ro.y) / rd.y : -1.0;
              bool below = ro.y < 2.26;
              if (below || (ts > 0.0 && ts < t)) {
                vec3 hs = below ? ro : ro + rd * ts;
                float gap = smoothstep(0.05, 0.09, abs(mod(hs.z + 0.9, 1.8) - 0.9) - 0.30) ;
                float rim = smoothstep(2.26, 2.10, hs.y);
                vec3 seat = mix(vec3(0.050, 0.075, 0.150), vec3(0.018, 0.028, 0.060), rim) * L * 1.2;
                float m = mix(0.55, 1.0, gap);
                inner = mix(inner, seat, m); cover = mix(cover, 1.0, m);
              }
            }
            cover *= uGlass.x;
            inner *= uGlass.x;
          }
          // no interior module: hint at a dim cab behind the windscreen / cab side windows instead of
          // looking straight through the car (dark trim, a faint glow from the desk low down)
          if (outside > 0.5 && kind > 1.5 && kind < 2.5 && uGlass.x > 0.001) {
            cover = 0.84 * uGlass.x;
            inner = (vec3(0.014, 0.014, 0.016) + vec3(0.018, 0.030, 0.036) * smoothstep(0.0, -vPane.y, vPaneUv.y)) * uGlass.y;
          }
          // a faint warm veil from the lit interior even when the real one is present
          vec3 glow = vec3(0.060, 0.050, 0.036) * uGlass.y * outside * (kind < 1.5 ? 1.0 : 0.0) * (1.0 - cover);

          vec3 premul = spec + haze + T * inner * cover + glow * T;
          float alpha = 1.0 - T * (1.0 - cover);
          // frit is simply opaque black enamel behind the outer glass surface
          premul = mix(premul, spec + haze + vec3(0.004) , frit);
          alpha = mix(alpha, 1.0, frit);
          alpha = clamp(alpha, 0.02, 1.0);
          gl_FragColor = vec4(premul / alpha, alpha);
        }`);
  };
  mat.customProgramCacheKey = () => (ctx.world.waterSide === 1 ? 'bl-train-glass-lake' : 'bl-train-glass');
  return mat;
}

// ------------------------------------------------------------------------------------------------
// depth (shadow) material that follows the rig, so open doors / bent bellows cast correct shadows
// ------------------------------------------------------------------------------------------------
export function makeRigDepthMaterial(uniforms) {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    injectRig(shader, uniforms, { depth: true });
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal; varying vec4 vSurf;');
  };
  mat.customProgramCacheKey = () => 'bl-train-depth';
  return mat;
}

// ------------------------------------------------------------------------------------------------
// lamp glow sprites (camera-facing halos; additive)
// ------------------------------------------------------------------------------------------------
export function makeGlowMaterial(ctx) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uCarMat: { value: [new THREE.Matrix4(), new THREE.Matrix4()] }, uGain: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 aGlow;      // corner x, corner y, size (m), matrix index
      attribute vec4 aDir;       // beam direction in car space (xyz), beam tightness
      uniform mat4 uCarMat[2];
      varying vec2 vC; varying vec3 vCol; varying float vI;
      void main() {
        mat4 M = aGlow.w < 0.5 ? uCarMat[0] : uCarMat[1];
        vec4 wp = M * vec4(position, 1.0);
        vec3 beam = normalize(mat3(M) * aDir.xyz);
        vec3 toCam = normalize(cameraPosition - wp.xyz);
        float facing = max(dot(beam, toCam), 0.0);
        // wide soft visibility + a much brighter core when you look straight into the beam
        vI = smoothstep(0.02, 0.35, facing) * (0.35 + 0.65 * pow(facing, aDir.w));
        vec4 mv = viewMatrix * wp;
        float dist = -mv.z;
        float size = aGlow.z * (1.0 + 0.012 * dist) * (0.55 + 0.75 * pow(facing, aDir.w));
        mv.xy += aGlow.xy * size;
        mv.z += 0.12;                                   // pull towards the camera so the lens does not clip it
        gl_Position = projectionMatrix * mv;
        vC = aGlow.xy; vCol = color;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying vec3 vCol; varying float vI;
      uniform float uGain;
      void main() {
        float r = length(vC);
        float core = exp(-r * r * 38.0);
        float halo = exp(-r * 4.2) * 0.16;
        float streak = exp(-abs(vC.y) * 46.0) * exp(-abs(vC.x) * 2.6) * 0.22;    // horizontal lens streak
        float a = (core * 2.4 + halo + streak) * vI * uGain * (1.0 - smoothstep(0.85, 1.0, r));
        gl_FragColor = vec4(vCol * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    vertexColors: true,
  });
}
