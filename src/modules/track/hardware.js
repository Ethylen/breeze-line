// "Hardware" material shared by the overhead-line masts and the lineside equipment: one PBR material
// whose surface type comes from a per-vertex id, so that galvanised steel, paint, concrete, glazed
// insulators and sign faces all live in the same draw call.
//
// Vertex attributes: position, normal, uv (into the sign atlas; untextured parts map to its white
// patch), color (linear albedo), aMat (surface id, see MAT) and - for the instanced masts only -
// aShift (see overhead.js).
import * as THREE from 'three';
import { patchMaterial, WORLD_POS_GLSL } from './util.js';

export const MAT = { paint: 0, galv: 1, concrete: 2, gloss: 3, matte: 4, rust: 5 };
export const HW_ATTRS = { position: 3, normal: 3, uv: 2, color: 3, aMat: 1 };

/** uv of the plain white patch of the sign atlas. */
export const whiteUV = (atlas) => { const r = atlas.rects.white; return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; };

export function makeHardwareMaterial(ctx, atlas, { shift = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: atlas.tex, vertexColors: true, roughness: 0.6, metalness: 0 });
  return patchMaterial(mat, shift ? 'bl-hardware-shift' : 'bl-hardware', {
    vPars: /* glsl */`
      attribute float aMat;
      ${shift ? 'attribute float aShift; attribute vec2 aInst;' : ''}
      varying float vHwMat; varying vec3 vHwWorld; varying vec3 vHwLocal;`,
    vBegin: shift ? /* glsl */`
      // aShift 0..1: how far this vertex follows the contact wire's lateral position (aInst.x);
      // aShift < 0 marks the ground foundation, dropped where the mast stands on a bridge pier (aInst.y)
      transformed.x += max(aShift, 0.0) * aInst.x;
      if (aShift < -0.5 && aInst.y > 0.5) transformed = vec3(0.0, 2.0, 0.0);` : '',
    vEnd: /* glsl */`
      vHwMat = aMat; vHwLocal = position;
      ${WORLD_POS_GLSL}
      vHwWorld = blW4.xyz;`,
    fPars: /* glsl */`
      ${ctx.GLSL.common}
      varying float vHwMat; varying vec3 vHwWorld; varying vec3 vHwLocal;`,
    fColor: /* glsl */`
      float hwN = blNoise(vHwWorld.xz * 2.7 + vHwWorld.y * 1.9);
      float hwF = blNoise(vHwWorld.xy * 43.0 + vHwWorld.z * 31.0);
      // dirt creeping up from the ground / down from fixings: long vertical streaks
      float hwStreak = blNoise(vec2(vHwWorld.x * 23.0 + vHwWorld.z * 19.0, vHwWorld.y * 1.3));
      if (vHwMat > 0.5 && vHwMat < 1.5) {
        // hot-dip galvanising: crystalline spangle, dull grey patina, a little white rust in streaks
        diffuseColor.rgb *= 0.80 + 0.34 * hwF;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.49, 0.46) * (0.6 + 0.5 * hwN), 0.35 * smoothstep(0.45, 0.8, hwStreak));
      } else if (vHwMat > 1.5 && vHwMat < 2.5) {
        diffuseColor.rgb *= (0.74 + 0.40 * hwN) * (0.9 + 0.2 * hwF);
        diffuseColor.rgb *= mix(1.0, 0.62, smoothstep(0.5, 0.85, hwStreak) * 0.7);
      } else if (vHwMat > 4.5) {
        float hwR = blFbm3(vHwWorld.xy * 9.0 + vHwWorld.z * 7.0);
        diffuseColor.rgb *= mix(vec3(0.55, 0.40, 0.30), vec3(1.25, 1.0, 0.8), hwR);
      } else if (vHwMat < 0.5) {
        diffuseColor.rgb *= 0.88 + 0.2 * hwN;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.52, 0.42), 0.55 * smoothstep(0.55, 0.9, hwStreak));
      }`,
    fPbr: /* glsl */`
      if (vHwMat < 0.5) { roughnessFactor = 0.50 + 0.2 * hwN; metalnessFactor = 0.0; }
      else if (vHwMat < 1.5) { roughnessFactor = 0.40 + 0.28 * hwF; metalnessFactor = 0.62; }
      else if (vHwMat < 2.5) { roughnessFactor = 0.93; metalnessFactor = 0.0; }
      else if (vHwMat < 3.5) { roughnessFactor = 0.20; metalnessFactor = 0.0; }
      else if (vHwMat < 4.5) { roughnessFactor = 0.85; metalnessFactor = 0.0; }
      else { roughnessFactor = 0.82; metalnessFactor = 0.25; }`,
  });
}
