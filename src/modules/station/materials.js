// Materials of the station module (5 in total, shared by both stations):
//   surface - every opaque thing: texture-array surfaces + the sign atlas, baked lamp light, emissive
//   soft    - alpha-tested, wind-animated cards: flowers, flags, bunting, hanging signs, bicycle wheels
//   glass   - shelter panes and lantern glazing
//   glow    - additive camera-facing halos around the lamps
import * as THREE from 'three';
import { dataTexture } from '../../core/textures.js';

export function makeMaterials(ctx, surf, atlas, groundY, splitZ = 500) {
  const { GLSL, uniforms, quality } = ctx;
  const flatNormal = dataTexture(2, () => [0.5, 0.5, 1, 1], { colorSpace: THREE.NoColorSpace, mipmaps: false });
  const detail = quality.level >= 1;    // world-space weathering noise (skipped on phones)

  // ---- surface ------------------------------------------------------------------------------------
  const surface = new THREE.MeshStandardMaterial({ vertexColors: true, normalMap: flatNormal, roughness: 1, metalness: 0 });
  surface.onBeforeCompile = (shader) => {
    shader.uniforms.uAlb = { value: surf.albedo };
    shader.uniforms.uNrh = { value: surf.nrh };
    shader.uniforms.uAtlas = { value: atlas.texture };
    shader.uniforms.uGroundY = { value: new THREE.Vector2(groundY[0], groundY[1]) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aMat;
        attribute vec3 aLamp;
        varying vec4 vMat;
        varying vec3 vLamp;
        varying vec3 vWPos;
        varying float vWNy;`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vMat = aMat; vLamp = aLamp;
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vWNy = normal.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        precision highp sampler2DArray;
        ${GLSL.common}
        uniform sampler2DArray uAlb;
        uniform sampler2DArray uNrh;
        uniform sampler2D uAtlas;
        uniform vec2 uGroundY;
        varying vec4 vMat;
        varying vec3 vLamp;
        varying vec3 vWPos;
        varying float vWNy;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 sUvw = vec3(vNormalMapUv, floor(max(vMat.x, 0.0) + 0.5));
        vec4 sAlb = texture(uAlb, sUvw);
        vec4 sNrh = texture(uNrh, sUvw);
        vec4 sAtl = texture2D(uAtlas, vNormalMapUv);
        float isAtlas = step(vMat.x, -0.5);
        vec3 sCol = mix(sAlb.rgb * sAlb.rgb, sAtl.rgb, isAtlas);
        ${detail ? /* glsl */`
        // large-scale weathering in world space: breaks up the tiling and every big flat surface
        float wN = blNoise(vWPos.xz * 0.62 + vWPos.y * 0.83) * 0.55 + blNoise(vWPos.xz * 0.11 + vWPos.y * 0.19 + 3.7) * 0.45;
        float wF = blNoise(vWPos.xz * 3.1 + vWPos.y * 2.3);
        float vert = 1.0 - abs(vWNy);
        sCol *= mix(0.74 + 0.46 * wN + 0.10 * (wF - 0.5), 1.0, isAtlas);
        // rain streaks running down vertical surfaces (stronger high up, under eaves and sills)
        float sk = blNoise(vec2((vWPos.x + vWPos.z) * 4.3, vWPos.y * 0.33)) * 0.65 + blNoise(vec2((vWPos.x + vWPos.z) * 13.0, vWPos.y * 0.9)) * 0.35;
        sCol *= 1.0 - 0.30 * smoothstep(0.52, 0.85, sk) * vert * (1.0 - isAtlas) * (0.4 + 0.6 * wN);
        // splash zone: vertical surfaces get dirty near the ground
        float hg = vWPos.y - (vWPos.z < ${splitZ.toFixed(1)} ? uGroundY.x : uGroundY.y);
        float splash = (1.0 - smoothstep(0.02, 0.5 + 0.3 * wN, hg)) * step(-0.02, hg) * vert * (1.0 - isAtlas);
        sCol = mix(sCol, sCol * vec3(0.62, 0.57, 0.50), splash * 0.75);
        ` : ''}
        diffuseColor.rgb *= sCol;`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float roughnessFactor = clamp(mix(sNrh.b, 1.0, isAtlas) * vMat.y, 0.045, 1.0);`)
      .replace('#include <metalnessmap_fragment>', /* glsl */`
        float metalnessFactor = clamp(vMat.z, 0.0, 1.0);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        vec2 sNxy = (sNrh.rg * 2.0 - 1.0) * (1.0 - isAtlas);
        normal = normalize(tbn * vec3(sNxy, sqrt(max(1.0 - dot(sNxy, sNxy), 0.0))));`)
      .replace('#include <emissivemap_fragment>', /* glsl */`
        // self-lit parts (windows, LEDs, bulbs) + the baked light of the station lamps
        totalEmissiveRadiance = diffuseColor.rgb * (vMat.w + vLamp * (1.0 - 0.6 * metalnessFactor));`);
  };
  surface.customProgramCacheKey = () => 'bl-station-surface-' + (detail ? 1 : 0);

  // ---- soft ---------------------------------------------------------------------------------------
  const soft = new THREE.MeshStandardMaterial({
    map: atlas.texture, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78, metalness: 0,
  });
  soft.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        attribute vec4 aMat;      // x flexibility (m), y phase 0..1, z mode (0 plant, 1 cloth, 2 pendulum), w extra
        attribute vec3 aLamp;
        uniform float uTime;
        varying vec3 vLamp;
        varying float vTrans;`)
      .replace('#include <beginnormal_vertex>', /* glsl */`#include <beginnormal_vertex>
        vec3 blDisp = vec3(0.0);
        vLamp = aLamp;
        vTrans = aMat.z < 0.5 ? 1.0 : 0.0;
        if (aMat.x > 0.0) {
          vec2 wxz = position.xz;
          float gust = blGust(wxz, uTime);
          if (aMat.z < 0.5) {
            // plants lean and flutter with the travelling gusts
            vec2 sw = blSway(wxz, uTime, aMat.y);
            blDisp.xz = sw * aMat.x;
            blDisp.y = -0.25 * aMat.x * length(sw);
          } else if (aMat.z < 1.5) {
            // cloth streaming downwind: x = distance from the hoist. A travelling wave, growing along the fly.
            float ph = aMat.x * 3.4 - uTime * (6.5 + 3.5 * gust) + aMat.y * 6.2832;
            float amp = 0.085 * pow(aMat.x, 0.8) * (0.5 + 0.7 * gust);
            vec2 cr = vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x);
            blDisp.xz = cr * (sin(ph) + 0.4 * sin(ph * 2.3 + 1.0)) * amp;
            blDisp.y = sin(ph * 0.63 + 1.3) * 0.5 * amp - aMat.x * aMat.x * 0.06 * (1.0 - gust) * aMat.w;
            objectNormal = normalize(objectNormal + vec3(BL_WIND_DIR.x, 0.0, BL_WIND_DIR.y) * (-cos(ph) * 3.4 * amp * 1.4));
          } else {
            // pendulum: x = distance below the pivot, w = heading of the swing direction
            float a = (sin(uTime * 2.2 + aMat.y * 6.2832) * 0.55 + sin(uTime * 3.7 + aMat.y * 11.0) * 0.22) * (0.25 + 0.75 * gust) + 0.45 * gust;
            blDisp.xz = vec2(cos(aMat.w), sin(aMat.w)) * a * aMat.x * 0.075;
          }
        }`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        transformed += blDisp;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        varying vec3 vLamp;
        varying float vTrans;`)
      .replace('#include <emissivemap_fragment>', /* glsl */`
        // lamp light + a little light scattered through thin leaves and petals
        totalEmissiveRadiance = diffuseColor.rgb * (vLamp + vTrans * BL_SUN_COLOR * 0.16);`);
  };
  soft.customProgramCacheKey = () => 'bl-station-soft';

  // ---- glass ----------------------------------------------------------------------------------------
  const glass = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.26, roughness: 0.07, metalness: 0.0,
    envMapIntensity: 1.5, depthWrite: false, side: THREE.DoubleSide,
  });

  // ---- glow -----------------------------------------------------------------------------------------
  const glow = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: /* glsl */`
      attribute vec4 aMat;
      attribute vec3 color;
      varying vec2 vUv;
      varying vec3 vCol;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv; vCol = color;
        vWorldPos = position;
        vec4 mv = viewMatrix * vec4(position, 1.0);
        mv.xy += uv * aMat.x;
        mv.z += 0.12;                      // towards the camera, so the halo is not cut by the lamp itself
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL.common}
      varying vec2 vUv;
      varying vec3 vCol;
      varying vec3 vWorldPos;
      void main() {
        float d = length(vUv);
        float a = exp(-d * d * 9.0) * 0.55 + pow(max(1.0 - d, 0.0), 3.0) * 0.45;
        a *= 1.0 - blFogAmount(cameraPosition, vWorldPos);
        gl_FragColor = vec4(vCol * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  return { surface, soft, glass, glow };
}
