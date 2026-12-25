// Materials of the train interior.
//
// One opaque MeshStandardMaterial variant draws every solid surface of a car. The look of a surface is
// chosen per vertex (see Mesher in mesher.js):
//   color  linear albedo (or tint)       aSurf = (roughness, metalness, emissive strength, SURF id)
//   aAux   = (baked ambient occlusion, free parameter)
//
// Lighting model. A saloon is not lit by the open sky, so the scene's hemisphere light and the diffuse
// part of the environment map are replaced by an analytic model in car-local space:
//   - two continuous LED strips along the ceiling (diffuse line lights + a glossy streak highlight),
//   - soft daylight from the window bands on both sides (warm sunset side at -X, cool land side at +X),
//   - a little warm bounce where the low sun gets in.
// The direct sun still comes from the scene's DirectionalLight (with the shadow map when there is one),
// but it is additionally gated by an analytic "gobo" of the real window / door-window openings, so the
// light patches have crisp edges with a physically sized penumbra on every quality tier (and exist at
// all on the low tier, which has no shadow map).
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { MOQUETTE_TILE } from './textures.js';

export const SURF = {
  PLAIN: 0,      // painted / moulded parts
  FABRIC: 1,     // seat moquette (triplanar texture, pile bump, sheen); color = tint
  ATLAS: 2,      // printed or glowing graphics from the atlas (uv); emissive strength > 0 = self-lit
  FLOOR: 3,      // speckled vinyl with wear
  BRUSHED: 4,    // brushed / anodised aluminium
  LED: 5,        // light strips and lamps (emissive = color * strength)
  GRAIN: 6,      // textured plastic (fine leather-grain bump, smudges)
  LINER: 7,      // wall and ceiling panels with joints (aux = joint pitch along z, 0 = none)
  GRILLE: 8,     // slotted heater / air grilles (aux = slots per metre, slots stacked along y)
  CLOTH: 9,      // plain woven cloth / paper-ish soft surfaces (fine bump + sheen), color = albedo
};

export const LED_X = 0.57;       // |x| of the two ceiling light strips
export const LED_Y = 3.15;
const f = (n) => Number(n).toFixed(4);
// Daylight colour of the side away from the sun: dim land on the coast; on the Léman route that side is the open
// lake under a bright sky, so it is a little stronger and bluer.
const LAKE_SIDE = !!(TRAIN.skin && TRAIN.skin.interior);
const COOL_SIDE = LAKE_SIDE ? 'vec3(0.25, 0.30, 0.40)' : 'vec3(0.20, 0.23, 0.31)';

/**
 * GLSL: the analytic "gobo" of the body-side openings. sunGate(p, L) is the fraction of the sun disc
 * that a car-local point p sees along the car-local sun direction L. Needs `uniform vec4 uCar`.
 */
export const GATE_GLSL = /* glsl */`
        float inRoundRect(vec2 p, vec2 c, vec2 h, float r, float soft) {
          vec2 d = abs(p - c) - h + r;
          float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
          return 1.0 - smoothstep(-soft, soft, sd);
        }
        // 1 where the body side is open (glass) at the wall point (z, y); same openings on both sides
        float inOpenings(vec2 zy, float soft) {
          float zc = clamp(floor(zy.x / 1.8 + 0.5), -2.0, 2.0) * 1.8;
          float m = inRoundRect(zy, vec2(zc, ${f((TRAIN.sillY + TRAIN.headY) / 2)}), vec2(0.76, ${f((TRAIN.headY - TRAIN.sillY) / 2)}), 0.05, soft);
          float az = abs(zy.x);
          bool cabEnd = zy.x > 0.0 ? uCar.x > 0.5 : uCar.y > 0.5;
          m += cabEnd ? inRoundRect(vec2(az, zy.y), vec2(7.60, 2.42), vec2(0.45, 0.46), 0.05, soft)
                      : inRoundRect(vec2(az, zy.y), vec2(7.46, 2.40), vec2(0.84, 0.54), 0.05, soft);
          // the window of each door leaf
          m += inRoundRect(vec2(abs(az - 5.6), zy.y), vec2(0.3235, 2.28), vec2(0.177, 0.572), 0.06, soft);
          return min(m, 1.0);
        }
        // fraction of the sun disc visible from the car-local point p through the openings
        float sunGate(vec3 p, vec3 L) {
          float gate = 0.0;
          if (abs(L.x) > 0.04) {
            float sx = sign(L.x);
            float t0 = (sx * 1.345 - p.x) / L.x;      // inner face of the wall lining
            float t1 = (sx * 1.420 - p.x) / L.x;      // glass plane
            if (t1 > 0.0) {
              float soft = 0.003 + t1 * 0.0048;       // the sun is half a degree wide
              gate = inOpenings((p + L * t1).zy, soft);
              if (t0 > 0.0) gate *= inOpenings((p + L * t0).zy, soft);
            }
          }
          // raked windscreen of a leading cab
          if (uCar.x > 0.5 && p.z > 6.6 && L.z > 0.05) {
            vec3 n = normalize(vec3(0.0, 0.85, 1.40));              // plane through (y 1.62, z 9.20) and (y 3.02, z 8.35)
            float t = dot(vec3(0.0, 1.62, 9.20) - p, n) / max(dot(L, n), 1e-3);
            vec3 h = p + L * t;
            if (t > 0.0) gate = max(gate, inRoundRect(h.xy, vec2(0.0, 2.32), vec2(1.10, 0.68), 0.10, 0.004 + t * 0.0048));
          }
          return gate;
        }
`;

/** Uniform block of one car. cabFront / cabRear tell the gobo which end has cab side windows. */
export function makeCarUniforms(cabFront, cabRear) {
  return {
    uCar: { value: new THREE.Vector4(cabFront ? 1 : 0, cabRear ? 1 : 0, 1, 1) },   // z: sun gate, w: LED level
  };
}

export function makeInteriorMaterial(ctx, tex, carUniforms) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, envMapIntensity: 1 });
  const shared = { tMoquette: { value: tex.moquette }, tAtlas: { value: tex.atlas } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, carUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aSurf; attribute vec2 aAux;
        varying vec4 vSurf; varying vec2 vAux; varying vec3 vLocalPos; varying vec3 vLocalNormal;
        varying vec3 vLocalCam; varying vec3 vSunLocal; varying vec2 vAtlasUv;
        ${ctx.GLSL.common}`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vSurf = aSurf; vAux = aAux; vLocalPos = position; vLocalNormal = normal; vAtlasUv = uv;
        // the car matrix is rigid, so its transpose takes world directions back into the car
        vLocalCam = (cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz) * mat3(modelMatrix);
        vSunLocal = BL_SUN_DIR * mat3(modelMatrix);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${ctx.GLSL.common}
        uniform sampler2D tMoquette; uniform sampler2D tAtlas; uniform vec4 uCar;
        varying vec4 vSurf; varying vec2 vAux; varying vec3 vLocalPos; varying vec3 vLocalNormal;
        varying vec3 vLocalCam; varying vec3 vSunLocal; varying vec2 vAtlasUv;

        ${GATE_GLSL}
        vec3 bumpNormal(vec3 N, vec3 P, float h, float scale) {
          vec3 dpdx = dFdx(P), dpdy = dFdy(P);
          float dhx = dFdx(h), dhy = dFdy(h);
          vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
          float det = dot(dpdx, r1);
          vec3 g = sign(det) * (dhx * r1 + dhy * r2);
          vec3 n = abs(det) * N - scale * g;                   // det is 0 when the surface is smaller than a pixel
          float l2 = dot(n, n);
          return l2 > 1e-30 ? n * inversesqrt(l2) : N;
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 lp = vLocalPos;
        vec3 ln = normalize(vLocalNormal);
        float sid = floor(vSurf.w + 0.5);
        float blRough = vSurf.x, blMetal = vSurf.y, blAo = vAux.x, blSheen = 0.0, blHeight = 0.0, blBump = 0.0;
        float blDist = length(vViewPosition);
        vec3 blEmissive = diffuseColor.rgb * vSurf.z;
        if (sid == 1.0) {                                    // ---- moquette
          vec3 an = abs(ln);
          vec2 tuv = an.x > an.y && an.x > an.z ? lp.zy : (an.y > an.z ? lp.xz : lp.xy);
          vec4 mq = texture2D(tMoquette, tuv / ${f(MOQUETTE_TILE)});
          diffuseColor.rgb *= mq.rgb;
          blHeight = mq.a; blBump = 0.0016 * smoothstep(3.0, 0.6, blDist);
          blRough = 0.92 - 0.1 * mq.a; blSheen = 0.9; blAo *= 0.75 + 0.25 * mq.a;
          blEmissive = vec3(0.0);
        } else if (sid == 2.0) {                             // ---- atlas graphics
          vec3 tx = texture2D(tAtlas, vAtlasUv).rgb;
          blEmissive = tx * diffuseColor.rgb * vSurf.z;
          diffuseColor.rgb *= vSurf.z > 0.0 ? tx * 0.08 + 0.012 : tx;
        } else if (sid == 3.0) {                             // ---- speckled vinyl floor
          vec2 q = lp.xz * 210.0;
          float fw = max(fwidth(q.x), fwidth(q.y));
          float fade = 1.0 - smoothstep(0.25, 1.1, fw), fade2 = 1.0 - smoothstep(0.25, 1.1, fw * 0.27);
          float h1 = blHash12(floor(q)), h2 = blHash12(floor(q * 0.27) + 17.0);
          float speck = (step(0.90, h1) * 0.85 - step(h1, 0.10) * 0.45) * fade + (step(0.90, h2) * 0.55 - step(h2, 0.12) * 0.40) * fade2;
          float wear = smoothstep(0.42, 0.08, abs(lp.x)) * (0.35 + 0.65 * blNoise(lp.xz * vec2(4.0, 2.6)));
          float scuff = blNoise(lp.xz * 11.0) * blNoise(lp.xz * 3.1 + 5.0);
          float grime = blFbm3(lp.xz * 2.3);
          diffuseColor.rgb *= (1.0 + speck * 0.60) * (0.84 + 0.22 * grime + 0.06 * wear);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.17, 0.13), 0.28 * (1.0 - blAo));
          blRough = clamp(0.40 - 0.10 * wear + 0.30 * scuff + 0.06 * speck, 0.2, 0.9);
          blHeight = h1 * fade; blBump = 0.00025;
          blEmissive = vec3(0.0);
        } else if (sid == 4.0) {                             // ---- brushed aluminium
          float s = blNoise(vec2(dot(lp, vec3(310.0, 870.0, 0.0)), lp.z * 6.0)) - 0.5;
          blRough = clamp(blRough + s * 0.16, 0.08, 1.0);
          diffuseColor.rgb *= 1.0 + s * 0.10;
        } else if (sid == 6.0) {                             // ---- grained plastic
          blHeight = blNoise3(lp * 520.0); blBump = 0.00022 * smoothstep(2.5, 0.5, blDist);
          blRough = clamp(blRough + (blNoise3(lp * 7.0) - 0.5) * 0.22, 0.1, 1.0);
        } else if (sid == 7.0) {                             // ---- lining panels
          float m = blNoise3(lp * vec3(3.0, 5.0, 3.0));
          diffuseColor.rgb *= 0.94 + 0.10 * m;
          blRough = clamp(blRough + (m - 0.5) * 0.14, 0.1, 1.0);
          if (vAux.y > 0.0) {
            float j = abs(fract((lp.z - 0.9) / vAux.y + 0.5) - 0.5) * vAux.y;
            float joint = 1.0 - smoothstep(0.0012, 0.0035 + blDist * 0.0012, j);
            diffuseColor.rgb *= 1.0 - 0.72 * joint; blAo *= 1.0 - 0.5 * joint;
          }
          // scuffs and grime towards the floor
          diffuseColor.rgb *= mix(0.80, 1.0, smoothstep(1.0, 1.5, lp.y + 0.2 * m));
        } else if (sid == 8.0) {                             // ---- slotted grille
          if (vAux.y > 0.0) {
            float sl = fract(lp.y * vAux.y);
            float w = fwidth(lp.y * vAux.y) + 1e-4;
            float slot = smoothstep(0.5 - w, 0.5 + w, sl) * (1.0 - smoothstep(0.5, 2.0, w));
            diffuseColor.rgb *= mix(1.0, 0.12, slot); blAo *= mix(1.0, 0.35, slot);
          }
        } else if (sid == 9.0) {                             // ---- plain cloth
          blHeight = blNoise(lp.xz * 900.0 + lp.y * 700.0) * 0.6 + blNoise3(lp * 240.0) * 0.4;
          blBump = 0.0003 * smoothstep(2.5, 0.5, blDist); blSheen = 0.6;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = blRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = blMetal;')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        if (blBump > 0.0) normal = bumpNormal(normal, -vViewPosition, blHeight, blBump);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = blEmissive * (sid == 5.0 ? uCar.w : 1.0);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= blGate;'))
      .replace('#include <lights_physical_fragment>', /* glsl */`#include <lights_physical_fragment>
        vec3 blL = normalize(vSunLocal);
        float blGate = sunGate(lp, blL) * uCar.z;`)
      .replace('#include <aomap_fragment>', /* glsl */`
        {
          // ---- interior light model (replaces the outdoor hemisphere + diffuse environment) ----
          vec3 Vl = normalize(vLocalCam);
          float ndv = saturate(dot(ln, Vl));
          vec3 Rl = reflect(-Vl, ln);
          vec3 led = vec3(1.0, 0.93, 0.80) * uCar.w;
          vec3 E = vec3(0.0), S = vec3(0.0);
          float alpha = max(material.roughness * material.roughness, 0.02);
          float shin = 2.0 / (alpha * alpha) - 2.0;
          vec3 F = material.specularColorBlended + (1.0 - material.specularColorBlended) * pow(1.0 - ndv, 5.0);
          for (int i = 0; i < 2; i++) {
            vec2 d = vec2((i == 0 ? ${f(LED_X)} : -${f(LED_X)}) - lp.x, ${f(LED_Y)} - lp.y);
            float r = max(length(d), 1e-3);
            vec2 dn = d / r;
            E += led * (0.42 * max(dot(ln.xy, dn) * 0.72 + 0.28, 0.0) / max(r, 0.45));
            float c = dot(Rl.xy, dn);
            float al = c > 0.0 ? sqrt(min(c * c + Rl.z * Rl.z, 1.0)) : 0.0;
            S += led * 6.0 * pow(max(al, 1e-4), shin) * clamp(0.012 / (alpha * r), 0.0, 1.0);
          }
          // daylight from the window bands (the cab has darker lining and gets less)
          vec3 warm = vec3(0.62, 0.42, 0.27), cool = ${COOL_SIDE};
          vec3 bounce = BL_SUN_COLOR * 0.34 * uCar.z;
          float sunSide = vSunLocal.x < 0.0 ? 1.0 : 0.0;
          vec3 cm = mix(cool, warm, sunSide), cp = mix(warm, cool, sunSide) + bounce * 0.9;
          vec3 dm = vec3(-1.36 - lp.x, 2.45 - lp.y, 0.0), dp = vec3(1.36 - lp.x, 2.2 - lp.y, 0.0);
          float rm = length(dm), rp = length(dp);
          E += cm * (max(dot(ln, dm / rm) * 0.65 + 0.35, 0.0) * (0.30 + 0.70 / (1.0 + 1.1 * rm)));
          E += cp * (max(dot(ln, dp / rp) * 0.65 + 0.35, 0.0) * (0.30 + 0.70 / (1.0 + 1.1 * rp)));
          E += vec3(0.085, 0.07, 0.055) * (1.0 - 0.5 * ln.y) + bounce * 0.12;
          float ao = blAo * blAo;
          vec3 diff = E * ao * material.diffuseContribution * RECIPROCAL_PI;
          reflectedLight.indirectDiffuse = diff;
          // what remains of the environment reflection: the windows mirrored in glossy things
          float so = saturate(pow(ndv + ao, 2.0) - 1.0 + ao);
          reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * 0.32 * so + S * F * so;
          // soft fuzz of fabric against the light
          float fuzz = blSheen * pow(1.0 - ndv, 2.5);
          reflectedLight.directDiffuse *= 1.0 + 1.4 * fuzz;
          reflectedLight.indirectDiffuse *= 1.0 + 0.9 * fuzz;
        }`);
  };
  mat.customProgramCacheKey = () => (LAKE_SIDE ? 'bl-interior-v1-lake' : 'bl-interior-v1');
  return mat;
}

/** Clear glass of draught screens, rack shelves, partitions (drawn before the train's own glazing). */
export function makeInteriorGlass() {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.72, 0.80, 0.78), roughness: 0.06, metalness: 0, transparent: true, opacity: 0.16,
    depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.55, specularIntensity: 1,
  });
}
