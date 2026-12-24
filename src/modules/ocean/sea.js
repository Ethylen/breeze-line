// The sea: builds the wave model, the baked coastal fields and textures, the surface mesh and its material.
import { makeRng, vnoise2 } from '../../core/noise.js';
import { makeWaveSpec, makeWaveHeight } from './waves.js';
import { bakeCoast } from './coast.js';
import { bakeRippleTexture, bakeFoamTexture } from './bake.js';
import { buildOceanGrid } from './grid.js';
import { oceanVertexShader, oceanFragmentShader } from './shaders.js';

export async function createSea(ctx) {
  const { THREE, scene, renderer, CONFIG, quality, uniforms } = ctx;
  const level = quality.level ?? 1;

  const spec = makeWaveSpec(CONFIG, makeRng);
  const coast = bakeCoast(ctx, spec);

  const texSize = Math.min(1024, quality.textureSize || 512);
  const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), level >= 2 ? 16 : level === 1 ? 8 : 4);
  const ripple = bakeRippleTexture(ctx, texSize, aniso);
  const foam = bakeFoamTexture(ctx, texSize, Math.min(aniso, 8));

  // the sky with its clouds, when the sky module provides it and the tier allows reflections
  const sky = ctx.shared.sky;
  const env = quality.reflections && sky && sky.envCube ? sky.envCube : null;
  let envLod = -100;                                           // no mip chain: always the base level
  if (env && env.generateMipmaps) {
    const face = sky.skyCubeRT?.width || env.image?.[0]?.width || 256;
    envLod = Math.log2(1.27 * face);
  }

  const own = {
    uPixAngle: { value: 0.002 },
    uField: { value: coast.field }, uAux: { value: coast.aux }, uCoastRect: { value: coast.rect },
    uRipple: { value: ripple }, uFoam: { value: foam },
    uEnv: { value: env }, uEnvLod: { value: envLod },
  };
  // terrain silhouettes in the reflection (medium tier and up)
  const hf = level >= 1 ? ctx.shared.heightField : null;
  if (hf && hf.texture) {
    own.uHeight = { value: hf.texture }; own.uHfScale = { value: hf.uvScale }; own.uHfOffset = { value: hf.uvOffset };
  }
  // Drawn in the opaque pass (after everything else that is opaque: renderOrder 2) but alpha-blended over
  // the sea bed, so that glass and other transparent things in front of the sea are composited correctly.
  const material = new THREE.ShaderMaterial({
    name: 'ocean',
    fog: false, transparent: false, depthWrite: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTime: uniforms.uTime, ...own },
    vertexShader: oceanVertexShader(ctx, spec),
    fragmentShader: oceanFragmentShader(ctx, spec, { level, env: !!env, land: !!own.uHeight }),
  });

  const grid = buildOceanGrid(THREE, quality.oceanSegments || 160);
  const mesh = new THREE.Mesh(grid.geometry, material);
  mesh.name = 'ocean';
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;

  // The grid is centred under whichever camera renders it and turned to face the way that camera looks.
  let yaw = 0;
  mesh.onBeforeRender = (r, s, camera) => {
    const e = camera.matrixWorld.elements;
    const fx = -e[8], fz = -e[10];
    if (fx * fx + fz * fz > 0.02) yaw = Math.atan2(-fx, -fz);
    mesh.matrixWorld.makeRotationY(yaw).setPosition(e[12], 0, e[14]);
    own.uPixAngle.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(uniforms.uResolution.value.y, 1));
  };
  scene.add(mesh);

  ctx.shared.ocean = {
    mesh,
    waveHeightAt: makeWaveHeight(spec, coast, vnoise2),
    spec, coast, triangles: grid.triangles,
  };
  return { update() {} };
}
