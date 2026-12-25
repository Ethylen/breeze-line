// Vegetation: all plant life of the Breeze Line coast, animated by the shared sea breeze.
//
//   vegetation/placement.js    where things grow (site sampler, ground-cover mask, tree / palm / shrub layout)
//   vegetation/shading.js      shared plant lighting (sun + ambient cube + shadow map + fog), GLSL snippets
//   vegetation/atlas.js        painted leaf / tuft / frond textures (procedural, drawn once at load)
//   vegetation/groundcover.js  camera-following rings of marram, meadow grass, reeds and wildflowers
//   vegetation/woody.js        merged solid parts: palm + pine trunks and limbs, agaves (procedural bark)
//   vegetation/palms.js        coconut / date palms: trunks + one merged mesh of frond strips
//   vegetation/canopy.js       pine crowns, maquis, tamarisk, oleander, broom, fan palms as lit foliage cards
//   vegetation/forest.js       the wooded hills: instanced tree impostors
//
// Cost: 8 draw calls (+3 in the shadow pass on tiers with shadows); all motion is in the vertex shaders.
//
// Publishes ctx.shared.vegetation (see the end of create()).
import { createPlacement } from './vegetation/placement.js';
import { createShading } from './vegetation/shading.js';
import { makeGrassAtlas, makeFrondTexture, makeFoliageAtlas } from './vegetation/atlas.js';
import { createWoodBuilder, createWoodMesh } from './vegetation/woody.js';
import { createPalms } from './vegetation/palms.js';
import { createCanopy } from './vegetation/canopy.js';
import { createForest } from './vegetation/forest.js';
import { createGroundCover } from './vegetation/groundcover.js';
import { createLeman } from './vegetation/leman/index.js';

export async function create(ctx) {
  const { quality, CONFIG, scene } = ctx;
  if (!ctx.shared.heightField) { console.warn('[vegetation] no height field: skipped'); return {}; }
  // the Léman route has its own flora and layout (vineyards, broadleaf trees, reeds): vegetation/leman/
  if (ctx.world?.id === 'leman') return createLeman(ctx);

  const t0 = performance.now();
  const placement = createPlacement(ctx);
  const shading = createShading(ctx);
  const stats = { drawCalls: 0, triangles: 0 };
  const meshes = [];

  // ---- ground cover ------------------------------------------------------------------------------
  const mask = placement.buildMask();
  const grassAtlas = makeGrassAtlas(quality.textureSize >= 1024 ? 512 : 256, CONFIG.seed ^ 0x77a1);
  const cover = createGroundCover(ctx, shading, mask, grassAtlas);
  meshes.push(...cover.meshes);
  for (const r of cover.rings) { stats.drawCalls++; stats.triangles += r.triangles; }

  // ---- trees, palms, shrubs -------------------------------------------------------------------------
  const layout = placement.layout(quality);
  // nothing grows out of a boulder
  const rocks = ctx.shared.terrain?.rockInstances || [];
  const clearOfRocks = (p) => { for (const r of rocks) if (Math.hypot(p.x - r.x, p.z - r.z) < r.r + 0.6) return false; return true; };
  for (const k of ['palms', 'pines', 'shrubs', 'agaves']) layout[k] = layout[k].filter(clearOfRocks);
  const add = (part) => { scene.add(part.mesh); meshes.push(part.mesh); stats.drawCalls++; stats.triangles += part.triangles; };

  const wood = createWoodBuilder();
  const hiTex = quality.textureSize >= 1024;
  const frondTex = makeFrondTexture(hiTex ? 256 : 128, hiTex ? 1024 : 512, CONFIG.seed ^ 0x3f0d);
  add(createPalms(ctx, shading, layout.palms, wood, frondTex));
  const foliageAtlas = makeFoliageAtlas(hiTex ? 1024 : 512, CONFIG.seed ^ 0x1eaf);
  add(createCanopy(ctx, shading, layout, wood, foliageAtlas));
  add(createWoodMesh(ctx, shading, wood));
  add(createForest(ctx, shading, layout.far, foliageAtlas));

  stats.buildMs = Math.round(performance.now() - t0);
  console.debug(`[vegetation] ${stats.drawCalls} draw calls, ${Math.round(stats.triangles / 1000)}k triangles, built in ${stats.buildMs} ms`);

  // Published for the other modules:
  //   meshes        every mesh of this module (wood, fronds, canopy, forest, 4 ground-cover rings)
  //   stats         { drawCalls, triangles, buildMs } (main pass, without the shadow pass)
  //   mask          ground-cover habitat texture { texture, scale, offset, region }: R marram, G meadow, B reeds, A flowers
  //   site(x, z)    fast site description used for all placement (see placement.js)
  //   palms, pines, shrubs, agaves   placed plants [{ x, y, z, ... }] (props / audio can avoid or use them)
  //   windUniform   the shared time uniform driving all plant motion
  ctx.shared.vegetation = {
    meshes, stats, mask, site: placement.site, groundCover: cover,
    palms: layout.palms, pines: layout.pines, shrubs: layout.shrubs, agaves: layout.agaves,
    windUniform: shading.uniforms.uTime,
  };

  return {
    update() { shading.update(); },
  };
}
