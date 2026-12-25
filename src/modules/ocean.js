// Ocean: the sea surface with swell, surf, swash, foam and sun glitter (see ocean/sea.js).
//
// Publishes ctx.shared.ocean = { mesh, waveHeightAt(x, z, t), spec, coast, triangles }.
//   waveHeightAt: CPU approximation of the water surface height (m) for boats, birds, floating things.
//
// If the real sea cannot be built (e.g. no float render targets), a plain reflective sheet takes its place.
import * as THREE from 'three';
import { createSea } from './ocean/sea.js';
import { createLake } from './ocean/lake.js';
import { waterKind } from './ocean/profile.js';

export async function create(ctx) {
  try {
    // the Léman route has a lake (ocean/lake.js); the coast keeps the sea, untouched
    if (waterKind(ctx.world) === 'lake') return await createLake(ctx);
    return await createSea(ctx);
  } catch (err) {
    console.error('[ocean] falling back to the flat sea:', err);
    return createFlatSea(ctx);
  }
}

function createFlatSea(ctx) {
  const { scene, GLSL, uniforms } = ctx;
  const mat = new THREE.ShaderMaterial({
    fog: false, transparent: true,
    uniforms: { uTime: uniforms.uTime },
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      ${GLSL.common}
      uniform float uTime;
      varying vec3 vWorld;
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = length(cameraPosition - vWorld);
        float e = 0.35 / (1.0 + dist * 0.01);
        vec2 q = vWorld.xz * 0.18 + BL_WIND_DIR * uTime * 0.25;
        vec2 g = vec2(blFbm(q + vec2(e, 0.0)) - blFbm(q - vec2(e, 0.0)), blFbm(q + vec2(0.0, e)) - blFbm(q - vec2(0.0, e)));
        vec3 N = normalize(vec3(-g.x * 1.6, 1.0, -g.y * 1.6));
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 col = mix(vec3(0.012, 0.06, 0.09), blSkyColor(R), fres);
        col += BL_SUN_COLOR * 40.0 * pow(max(dot(R, BL_SUN_DIR), 0.0), 900.0);
        gl_FragColor = vec4(blApplyFog(col, cameraPosition, vWorld), 0.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000, 1, 1).rotateX(-Math.PI / 2), mat);
  mesh.name = 'ocean-flat'; mesh.renderOrder = 2;
  scene.add(mesh);
  ctx.shared.ocean = { mesh, waveHeightAt: () => 0 };
  return { update(frame) { mesh.position.set(frame.camera.position.x, 0, frame.camera.position.z); } };
}
