// Sky: the sunset dome (analytic gradient + sun disc + baked, drifting clouds), the sun and sky-fill
// lights with their shadow rig, and the image-based lighting.
//
// Publishes ctx.shared.sky = {
//   sun, hemi,                 the ONLY lights in the scene (DirectionalLight with the shadow map, HemisphereLight)
//   dome,                      the sky mesh (1 draw call, 12 triangles, drawn last of the opaque pass)
//   envCube,                   linear HDR cube texture of the sky INCLUDING clouds, without the sun disc (mip-mapped)
//   skyCubeRT,                 its WebGLCubeRenderTarget
//   environment,               the PMREM texture also set as scene.environment
//   cloudTextures: {low, high} the baked cloud lighting terms (see sky/cloudbake.js); cloudTargets: their render targets
//   setShadowFocus(vec3|null)  pin the centre of the shadowed area (null = automatic: train / camera)
//   shadowArea                 { halfWidth, up, down, texelX, texelY } of the shadow frustum, metres
// }
import * as THREE from 'three';
import { bakeClouds } from './sky/cloudbake.js';
import { createDome, renderSkyCube } from './sky/dome.js';
import { createSunRig } from './sky/sunrig.js';

// Cloud drift.  Clouds move downwind; the low layer is close, so it visibly slides, the high layer
// barely creeps.  Drift time saturates (after several minutes on the title screen the clouds come to
// rest) so that the composition around the sun that the bake was designed for can never drift away.
const DRIFT_SATURATION = 320;        // s
const LOW_SPEED = 0.011, HIGH_SPEED = 0.023;   // km/s

export async function create(ctx) {
  const { scene, renderer, CONFIG, quality, uniforms } = ctx;

  // ---- clouds: baked once ---------------------------------------------------------------------
  const maxTex = renderer.capabilities.maxTextureSize || 2048;
  const width = Math.min(maxTex, quality.level >= 2 ? 4096 : quality.level === 1 ? 3072 : 2048);
  const clouds = await bakeClouds(ctx, { width, height: width / 4 });

  const shift = { low: { value: new THREE.Vector2() }, high: { value: new THREE.Vector2() } };
  const wind = CONFIG.wind.dir;
  function setDrift(time) {
    const tau = DRIFT_SATURATION * (1 - Math.exp(-Math.max(time, 0) / DRIFT_SATURATION));
    shift.low.value.set(wind.x, wind.y).multiplyScalar(LOW_SPEED * tau);
    shift.high.value.set(wind.x, wind.y).multiplyScalar(HIGH_SPEED * tau);
  }

  // ---- image based lighting from the final sky (clouds as they are mid-ride) ---------------------
  setDrift(70);
  const skyCubeRT = renderSkyCube(ctx, clouds, shift, quality.level >= 2 ? 512 : quality.level === 1 ? 256 : 128);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromCubemap(skyCubeRT.texture).texture;
  pmrem.dispose();
  scene.environment = environment;
  scene.environmentIntensity = CONFIG.ambient.envIntensity;

  // ---- the visible dome ---------------------------------------------------------------------------
  const dome = createDome(ctx, clouds, shift);
  scene.add(dome);
  scene.background = null;

  // ---- lights + shadows ---------------------------------------------------------------------------
  const rig = createSunRig(ctx);

  ctx.shared.sky = {
    sun: rig.sun, hemi: rig.hemi, dome,
    envCube: skyCubeRT.texture, skyCubeRT, environment,
    cloudTextures: { low: clouds.low, high: clouds.high },
    cloudTargets: { low: clouds.lowRT, high: clouds.highRT },
    setShadowFocus: rig.setShadowFocus, shadowArea: rig.shadowArea,
  };

  return {
    update(frame) {
      setDrift(uniforms.uTime.value);
      rig.update(frame);
    },
  };
}
