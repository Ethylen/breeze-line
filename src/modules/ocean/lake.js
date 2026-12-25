// The lake (Léman route): wave numbers, baked fields and textures, the surface mesh and its material.
// Same shape as the sea (sea.js): publishes ctx.shared.ocean = { mesh, waveHeightAt(x, z, t), spec, coast, triangles }.
import { makeRng } from '../../core/noise.js';
import { LAKE, makeLakeSpec } from './profile.js';
import { bakeLake } from './lakebake.js';
import { bakeRippleTexture, bakeFoamTexture } from './bake.js';
import { buildOceanGrid } from './grid.js';
import { lakeVertexShader, lakeFragmentShader } from './lakeshaders.js';

export async function createLake(ctx) {
  const { THREE, scene, renderer, CONFIG, quality, uniforms } = ctx;
  const level = quality.level ?? 1;

  const spec = makeLakeSpec(CONFIG, makeRng);
  const coast = bakeLake(ctx);

  const texSize = Math.min(1024, quality.textureSize || 512);
  const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), level >= 2 ? 16 : level === 1 ? 8 : 4);
  const ripple = bakeRippleTexture(ctx, texSize, aniso);
  const foam = bakeFoamTexture(ctx, texSize, Math.min(aniso, 8));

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
  // the near land in the reflection (medium tier and up)
  const hf = level >= 1 ? ctx.shared.heightField : null;
  if (hf && hf.texture) {
    own.uHeight = { value: hf.texture }; own.uHfScale = { value: hf.uvScale }; own.uHfOffset = { value: hf.uvOffset };
  }
  // opaque pass, renderOrder 2, alpha-blended over the lake bed (as the sea)
  const material = new THREE.ShaderMaterial({
    name: 'lake',
    fog: false, transparent: false, depthWrite: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTime: uniforms.uTime, ...own },
    vertexShader: lakeVertexShader(ctx, spec),
    fragmentShader: lakeFragmentShader(ctx, spec, { level, env: !!env, land: !!own.uHeight }),
  });

  const grid = buildOceanGrid(THREE, quality.oceanSegments || 160);
  const mesh = new THREE.Mesh(grid.geometry, material);
  mesh.name = 'ocean';
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;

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
    waveHeightAt: makeLakeHeight(spec, coast),
    spec, coast, triangles: grid.triangles,
    kind: 'lake',
  };
  return { update() {} };
}

/** CPU twin of the vertex shader's wave sum (boats, the steamer, buoys, swans). */
function makeLakeHeight(spec, coast) {
  const c = { delay: 0, h: -22, exposure: 1 };
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const comps = spec.comps;
  return function waveHeightAt(x, z, t) {
    coast.sample(x, z, c);
    const atten = (LAKE.shelterAmp + (1 - LAKE.shelterAmp) * c.exposure) * sstep(0.05, 1.4, Math.max(-c.h, 0));
    let y = 0;
    for (let i = 0; i < comps.length; i++) {
      const k = comps[i];
      y += atten * k.amp * Math.cos((x * k.dir[0] + z * k.dir[1]) * k.k - k.omega * t + k.phase);
    }
    return Math.max(y, c.h);
  };
}
