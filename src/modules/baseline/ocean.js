// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) ocean: flat sheet with analytic sky reflection. To be replaced by the real ocean.
import * as THREE from 'three';

export async function create(ctx) {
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
        vec2 p = vWorld.xz;
        float dist = length(cameraPosition - vWorld);
        float e = 0.35 / (1.0 + dist * 0.01);
        vec2 q = p * 0.18 + BL_WIND_DIR * uTime * 0.25;
        vec2 g = vec2(blFbm(q + vec2(e, 0.0)) - blFbm(q - vec2(e, 0.0)), blFbm(q + vec2(0.0, e)) - blFbm(q - vec2(0.0, e)));
        vec3 N = normalize(vec3(-g.x * 1.6, 1.0, -g.y * 1.6));
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 deep = vec3(0.012, 0.06, 0.09);
        vec3 col = mix(deep, blSkyColor(R), fres);
        col += BL_SUN_COLOR * 40.0 * pow(max(dot(R, BL_SUN_DIR), 0.0), 900.0);
        col = blApplyFog(col, cameraPosition, vWorld);
        gl_FragColor = vec4(col, 0.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000, 1, 1).rotateX(-Math.PI / 2), mat);
  mesh.name = 'ocean-baseline'; mesh.renderOrder = 2;
  scene.add(mesh);
  return { update(frame) { mesh.position.set(frame.camera.position.x, 0, frame.camera.position.z); } };
}
