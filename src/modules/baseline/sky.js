// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) sky: analytic sunset dome, sun + hemisphere lights, shadow rig, image-based lighting.
// Publishes ctx.shared.sky = { sun, hemi, dome, envCube, setShadowFocus(vec3) }.
import * as THREE from 'three';

export async function create(ctx) {
  const { scene, renderer, CONFIG, GLSL, quality, uniforms } = ctx;

  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { uTime: uniforms.uTime },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL.common}
      uniform float uTime;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = blSkyColor(dir);
        float mu = dot(dir, BL_SUN_DIR);
        col += vec3(60.0, 34.0, 14.0) * smoothstep(0.99996, 0.99999, mu);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), domeMat);
  dome.renderOrder = -1000; dome.frustumCulled = false; dome.name = 'sky-dome';
  scene.add(dome);
  scene.background = null;

  const hemi = new THREE.HemisphereLight(CONFIG.ambient.sky, CONFIG.ambient.ground, CONFIG.ambient.intensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(CONFIG.sun.color, CONFIG.sun.intensity);
  sun.name = 'sun';
  sun.castShadow = !!quality.shadows;
  const R = 70;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  // image based lighting from the sky itself
  const cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cubeCam = new THREE.CubeCamera(1, 20000, cubeRT);
  const tmpScene = new THREE.Scene();
  const dome2 = new THREE.Mesh(dome.geometry, domeMat);
  tmpScene.add(dome2);
  cubeCam.update(renderer, tmpScene);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromCubemap(cubeRT.texture).texture;
  scene.environmentIntensity = CONFIG.ambient.envIntensity;
  pmrem.dispose();

  const focus = new THREE.Vector3();
  let hasFocus = false;
  const sky = {
    sun, hemi, dome, envCube: cubeRT.texture,
    setShadowFocus(v) { focus.copy(v); hasFocus = true; },
  };
  ctx.shared.sky = sky;

  const tmp = new THREE.Vector3();
  return {
    update(frame) {
      dome.position.copy(frame.camera.position);
      if (!hasFocus) {
        // default: centre the shadow box on the middle car
        const c = frame.ride.cars[1];
        focus.copy(c.position);
      }
      sun.target.position.copy(focus);
      sun.position.copy(focus).add(tmp.copy(CONFIG.sun.dir).multiplyScalar(420));
      sun.target.updateMatrixWorld();
    },
  };
}
