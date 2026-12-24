// The wooded hills: thousands of tree impostors (umbrella pines, round-crowned oaks / Aleppo pines,
// cypresses, scrub mounds) in ONE instanced draw call of camera-facing cards (2 triangles each).
// The painted tiles carry only leaf texture and occlusion; the light comes from a rounded "crown" normal
// reconstructed in the shader, so every tree has a sunlit and a shaded flank that agrees with the real sun.
// Trees standing in the shadow of a ridge (terrain.sunVisibilityAt) lose their direct light.
import * as THREE from 'three';
import { lightFns, fragEnd } from './shading.js';

const VERT = (GLSL) => /* glsl */`
${GLSL.common}
uniform float uTime;
attribute vec4 aTree;      // x, y, z, size (m)
attribute vec4 aTree2;     // kind, random, dryness, sun visibility
varying vec2 vUv;
varying vec2 vCard;
varying vec3 vRight;
varying vec3 vFwd;
varying vec4 vInfo;
varying vec3 vWorldPos;
void main() {
  vec3 root = aTree.xyz;
  float size = aTree.w, kind = aTree2.x, rnd = aTree2.y;
  vec3 toCam = cameraPosition - root;
  vec3 fwd = normalize(vec3(toCam.x, 0.0, toCam.z) + 1e-5);
  vec3 right = vec3(fwd.z, 0.0, -fwd.x);
  float flip = rnd < 0.5 ? -1.0 : 1.0;                         // mirror half of the trees
  float wide = kind > 2.5 ? 1.7 : 1.0;                         // scrub mounds are broad
  vec3 wp = root + right * position.x * size * wide + vec3(0.0, position.y * size, 0.0);
  // crowns nod in the gusts (tiny at this distance, but the hills are never frozen)
  wp.xz += blSway(root.xz, uTime, rnd) * 0.022 * size * position.y * position.y;
  float tile = 12.0 + kind;
  vUv = vec2((mod(tile, 4.0) + 0.5 + position.x * flip * 0.96) * 0.25, (floor(tile * 0.25) + 0.02 + 0.96 * position.y) * 0.25);
  vCard = vec2(position.x * 2.0, position.y);
  vRight = right; vFwd = fwd; vInfo = aTree2;
  vWorldPos = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

const FRAG = (GLSL) => /* glsl */`
${GLSL.common}
#include <common>
${lightFns}
uniform sampler2D uAtlas;
uniform vec2 uAtlasSize;
varying vec2 vUv;
varying vec2 vCard;
varying vec3 vRight;
varying vec3 vFwd;
varying vec4 vInfo;
varying vec3 vWorldPos;
float vegCoverage(float a, vec2 texelUV, float nearCut) {
  vec2 dx = dFdx(texelUV), dy = dFdy(texelUV);
  float lod = 0.5 * log2(max(dot(dx, dx), dot(dy, dy)) + 1e-8);
  float cut = mix(nearCut, 0.16, clamp(lod * 0.3, 0.0, 1.0));
  return clamp((a - cut) / max(fwidth(a), 1e-4) + 0.5, 0.0, 1.0);
}
void main() {
  vec4 tx = texture2D(uAtlas, vUv);
  float a = vegCoverage(tx.a, vUv * uAtlasSize, 0.4);
  if (a < 0.12) discard;
  float kind = vInfo.x, rnd = vInfo.y, dry = vInfo.z;
  // rounded crown normal: where is the crown's centre on the card? (pines carry it high, scrub low)
  float cy = kind < 0.5 ? 0.78 : kind < 1.5 ? 0.55 : kind < 2.5 ? 0.5 : 0.25;
  vec2 q = vec2(vCard.x, (vCard.y - cy) * (kind < 0.5 ? 3.2 : kind < 2.5 ? 1.6 : 2.4));
  float qz = sqrt(max(0.08, 1.0 - min(dot(q, q), 1.0)));
  vec3 N = normalize(vRight * q.x + vec3(0.0, q.y + 0.35, 0.0) + vFwd * qz);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 green = kind < 0.5 ? vec3(0.046, 0.074, 0.028) : kind < 1.5 ? vec3(0.052, 0.072, 0.026) : kind < 2.5 ? vec3(0.026, 0.044, 0.022) : vec3(0.060, 0.072, 0.030);
  vec3 tint = mix(green, green * vec3(1.75, 1.35, 1.25), dry * 0.6) * (0.8 + 0.4 * rnd);
  vec3 alb = mix(tint, vec3(0.16, 0.10, 0.07), tx.g) * (0.42 + 0.95 * tx.r);
  float ao = mix(0.42, 1.0, tx.b) * mix(0.5, 1.0, smoothstep(0.0, 0.7, vCard.y));
  vec3 col = alb * (vegAmbient(N) * ao + vegSun(N, V, 0.3, 0.45) * vInfo.w * mix(0.6, 1.0, ao));
  gl_FragColor = vec4(col, a);
  ${fragEnd}
}`;

export function createForest(ctx, shading, trees, atlas) {
  const { GLSL } = ctx;
  const n = trees.length;
  const sunVis = ctx.shared.terrain?.sunVisibilityAt;
  const a1 = new Float32Array(n * 4), a2 = new Float32Array(n * 4);
  const sd = ctx.CONFIG.sun.dir;
  for (let i = 0; i < n; i++) {
    const t = trees[i];
    a1.set([t.x, t.y, t.z, t.size], i * 4);
    // the crown catches the sun a little longer than the ground under it: probe half a crown towards the sun
    let vis = 1;
    if (sunVis) vis = Math.max(sunVis(t.x, t.z), sunVis(t.x + sd.x * t.size * 4, t.z + sd.z * t.size * 4));
    a2.set([t.kind, t.rnd, t.dry, vis], i * 4);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  g.setAttribute('aTree', new THREE.InstancedBufferAttribute(a1, 4));
  g.setAttribute('aTree2', new THREE.InstancedBufferAttribute(a2, 4));
  g.instanceCount = n;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const material = new THREE.ShaderMaterial({
    name: 'veg-forest', fog: false, alphaToCoverage: true,
    uniforms: {
      uTime: shading.uniforms.uTime, uSunColor: shading.uniforms.uSunColor, uAmb: shading.uniforms.uAmb,
      uAtlas: { value: atlas }, uAtlasSize: { value: new THREE.Vector2(atlas.image.width, atlas.image.height) },
    },
    vertexShader: VERT(GLSL), fragmentShader: FRAG(GLSL),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'vegetation-forest';
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  return { mesh, triangles: n * 2 };
}
