// Dust motes drifting in the sunbeams of the hero bay. A few hundred points in car-local space; each
// one glows only while it is inside a shaft of sunlight (the same analytic window gobo as the surface
// shader) and far more when seen against the light, like real dust in a low sun.
import * as THREE from 'three';
import { GATE_GLSL } from './materials.js';

export function makeMotes(ctx, carUniforms, count, rng, box) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = box.min[0] + rng() * box.size[0];
    pos[i * 3 + 1] = box.min[1] + rng() * box.size[1];
    pos[i * 3 + 2] = box.min[2] + rng() * box.size[2];
    seed[i * 4] = rng(); seed[i * 4 + 1] = rng(); seed[i * 4 + 2] = rng(); seed[i * 4 + 3] = 0.5 + rng() * rng() * 1.6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(box.min[0] + box.size[0] / 2, box.min[1] + box.size[1] / 2, box.min[2] + box.size[2] / 2), Math.hypot(...box.size) / 2 + 0.3);
  const uniforms = {
    uTime: ctx.uniforms.uTime, uCar: carUniforms.uCar, uPx: { value: 2.0 },
    uBoxMin: { value: new THREE.Vector3(...box.min) }, uBoxSize: { value: new THREE.Vector3(...box.size) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: /* glsl */`
      ${ctx.GLSL.common}
      uniform float uTime; uniform vec4 uCar; uniform float uPx; uniform vec3 uBoxMin; uniform vec3 uBoxSize;
      attribute vec4 aSeed;
      varying float vGlow; varying vec3 vWorldPos;
      ${GATE_GLSL}
      void main() {
        // slow convection: each mote wanders on its own little loop and sinks very slowly
        vec3 p = position;
        p.x += 0.07 * sin(uTime * (0.21 + aSeed.x * 0.2) + aSeed.y * 6.28) + 0.012 * uTime * (aSeed.z - 0.5);
        p.y += 0.05 * sin(uTime * (0.17 + aSeed.y * 0.2) + aSeed.z * 6.28) - 0.008 * uTime * (0.4 + aSeed.x);
        p.z += 0.07 * cos(uTime * (0.19 + aSeed.z * 0.2) + aSeed.x * 6.28) + 0.010 * uTime * (aSeed.y - 0.5);
        p = uBoxMin + mod(p - uBoxMin, uBoxSize);
        vec3 L = normalize(BL_SUN_DIR * mat3(modelMatrix));
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vec3 toCam = normalize(cameraPosition - wp.xyz);
        float fwd = pow(max(dot(-toCam, BL_SUN_DIR), 0.0), 5.0);            // forward scattering
        float twinkle = 0.55 + 0.45 * sin(uTime * (1.3 + aSeed.y * 2.5) + aSeed.z * 40.0);
        float edge = min(min(p.y - uBoxMin.y, uBoxMin.y + uBoxSize.y - p.y), 0.12) / 0.12;
        vGlow = sunGate(p, L) * uCar.z * (0.35 + 1.1 * fwd) * twinkle * edge * smoothstep(0.12, 0.45, -mv.z);
        gl_PointSize = clamp(aSeed.w * uPx / max(-mv.z, 0.05), 1.0, 3.2);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      ${ctx.GLSL.common}
      varying float vGlow; varying vec3 vWorldPos;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.1, length(d));
        gl_FragColor = vec4(BL_SUN_COLOR * BL_SUN_INTENSITY * 0.20 * vGlow * a, 1.0);
        gl_FragColor.rgb = blApplyFog(gl_FragColor.rgb, cameraPosition, vWorldPos);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'interior-dust-motes';
  points.renderOrder = 5;                 // between the interior glass (4) and the train glazing (6)
  const size = new THREE.Vector2();
  return {
    object: points,
    update() { ctx.renderer.getDrawingBufferSize(size); uniforms.uPx.value = 1.7 * size.y / 540; },
  };
}
