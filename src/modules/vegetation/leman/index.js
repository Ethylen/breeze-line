// Vegetation of the Léman route (Lausanne -> Genève), a summer evening on La Côte:
//
//   placement.js   site sampler, ground-cover habitat mask, tree / bush / far-tree layout
//   vineyard.js    the vine rows (instanced row segments, 3 levels of detail)
//   trees.js       broadleaf, Lombardy poplar, fir, willow, fruit and plane trees, hedges (cards + wood mesh)
//   atlas.js       the Léman foliage atlas
//   meadow.js      the ground cover: three camera-following rings of fine grass cards (turf, verge grass, reeds, flowers)
// and from the shared machinery: the wood mesh (two more bark kinds) and the far-tree impostors (broadleaf, poplar,
// fir, hedge).
//
// Cost: 3 rings + vines 3 + canopy + wood + far trees = 9 draw calls (+2 in the shadow pass).
import { createShading } from '../shading.js';
import { createWoodBuilder, createWoodMesh } from '../woody.js';
import { createForest } from '../forest.js';
import { createLemanPlacement } from './placement.js';
import { makeLemanFoliageAtlas } from './atlas.js';
import { createLemanTrees } from './trees.js';
import { createVineyard } from './vineyard.js';
import { createLemanMeadow } from './meadow.js';

// ---- GLSL variants ---------------------------------------------------------------------------------------------
// Bark: 4 = grey-brown furrowed bark (lime, walnut, poplar, willow; dark and scaly for firs when rnd is low),
//       5 = plane tree (flaking camouflage patches)
const LEMAN_BARK = /* glsl */` else if (kind > 3.5 && kind < 4.5) {
    vec2 q = vec2(u * 9.0, v * 1.1 + rnd * 7.0);
    float n1 = blNoise(q), n2 = blNoise(q * vec2(2.6, 1.7) + 4.1);
    float ridge = abs(n1 - 0.5) * 1.3 + abs(n2 - 0.5) * 0.7;
    float fiss = 1.0 - smoothstep(0.03, 0.16, ridge);
    alb = mix(vec3(0.070, 0.066, 0.060), vec3(0.135, 0.130, 0.118), blNoise(vec2(u * 23.0, v * 6.0)));
    alb *= mix(0.62, 1.0, smoothstep(0.0, 0.5, rnd));
    alb = mix(alb, vec3(0.105, 0.125, 0.070), 0.35 * smoothstep(0.55, 0.8, blNoise(vec2(u * 4.0 + rnd * 9.0, v * 0.7))));   // moss and lichen
    alb = mix(alb, vec3(0.040, 0.032, 0.026), fiss);
    ao = 1.0 - 0.4 * fiss;
  } else if (kind > 4.5) {
    float p1 = blNoise(vec2(u * 5.0 + rnd * 11.0, v * 1.6)), p2 = blNoise(vec2(u * 9.0 - 3.0, v * 3.1 + rnd * 5.0));
    alb = mix(vec3(0.150, 0.140, 0.110), vec3(0.330, 0.310, 0.240), smoothstep(0.42, 0.5, p1));      // fresh cream bark under old grey
    alb = mix(alb, vec3(0.150, 0.165, 0.100), smoothstep(0.55, 0.62, p2) * 0.8);                    // olive patches
    alb *= 0.88 + 0.24 * blNoise(vec2(u * 40.0, v * 20.0));
  }`;

// Far trees: 0 broadleaf, 1 Lombardy poplar, 2 fir, 3 hedge / scrub mound
const LEMAN_SPECIES = {
  crown: /* glsl */`  float cy = kind < 0.5 ? 0.58 : kind < 1.5 ? 0.5 : kind < 2.5 ? 0.4 : 0.25;
  vec2 q = vec2(vCard.x * (kind > 0.5 && kind < 1.5 ? 3.0 : kind > 1.5 && kind < 2.5 ? 1.5 : 1.0), (vCard.y - cy) * (kind < 0.5 ? 1.7 : kind < 2.5 ? 1.2 : 2.4));
`,
  green: /* glsl */`  vec3 green = kind < 0.5 ? vec3(0.062, 0.104, 0.034) : kind < 1.5 ? vec3(0.068, 0.114, 0.038) : kind < 2.5 ? vec3(0.028, 0.055, 0.032) : vec3(0.060, 0.094, 0.036);
`,
};

export async function createLeman(ctx) {
  const { quality, CONFIG, scene } = ctx;
  const t0 = performance.now();
  const placement = createLemanPlacement(ctx);
  const shading = createShading(ctx);
  const stats = { drawCalls: 0, triangles: 0 };
  const meshes = [];
  const add = (part) => { scene.add(part.mesh); meshes.push(part.mesh); stats.drawCalls++; stats.triangles += part.triangles; };

  // ---- ground cover ----------------------------------------------------------------------------------
  const tA = performance.now();
  const mask = placement.buildMask();
  const tB = performance.now();
  // the meadow: dense fine cards following the terrain's field patchwork (meadow.js)
  const cover = createLemanMeadow(ctx, shading, mask);
  meshes.push(...cover.meshes);
  for (const r of cover.rings) { stats.drawCalls++; stats.triangles += r.triangles; }
  const tMask = performance.now();

  // ---- vines --------------------------------------------------------------------------------------------
  const hiTex = quality.textureSize >= 1024;
  const foliageAtlas = makeLemanFoliageAtlas(hiTex ? 1024 : 512, CONFIG.seed ^ 0x1e3a);
  const vineyard = createVineyard(ctx, shading, placement, foliageAtlas);
  for (const m of vineyard.meshes) { scene.add(m); meshes.push(m); }
  stats.drawCalls += vineyard.drawCalls; stats.triangles += vineyard.triangles;
  const tVines = performance.now();

  // ---- trees, hedges, far trees ------------------------------------------------------------------------------
  const layout = placement.layout(quality);
  const rocks = ctx.shared.terrain?.rockInstances || [];
  const clearOfRocks = (p) => { for (const r of rocks) if (Math.hypot(p.x - r.x, p.z - r.z) < r.r + 0.6) return false; return true; };
  for (const k of ['trees', 'shrubs']) layout[k] = layout[k].filter(clearOfRocks);
  const wood = createWoodBuilder();
  add(createLemanTrees(ctx, shading, layout, wood, foliageAtlas));
  add(createWoodMesh(ctx, shading, wood, LEMAN_BARK));
  add(createForest(ctx, shading, layout.far, foliageAtlas, LEMAN_SPECIES));

  stats.buildMs = Math.round(performance.now() - t0);
  console.debug(`[vegetation] léman: ${stats.drawCalls} draw calls, ${Math.round(stats.triangles / 1000)}k triangles, ${layout.trees.length} trees, ${layout.shrubs.length} bushes, ${layout.far.length} far trees, vine segments ${vineyard.samples.segments.join('/')}, built in ${stats.buildMs} ms (shading ${Math.round(tA - t0)}, mask ${Math.round(tB - tA)}, rings ${Math.round(tMask - tB)}, vines ${Math.round(tVines - tMask)})`);

  // Published for the other modules (same keys as on the coast; the coast-only lists are empty):
  //   trees   [{ x, y, z, r, top, topY, kind, H, R }]  y = foot, r = crown radius, top = height above the foot,
  //           topY = absolute top; kind: 0 broadleaf, 1 poplar, 2 fir, 3 willow, 4 fruit tree, 5 plane
  //   vines   [{ x, y, z }] one point per 16 m of vine row (thousands), with .rowSpacing, .height, .rowPhase,
  //           .segments [near, mid, far]
  //   shrubs  hedges and bushes [{ x, y, z, w, h }]
  //   mask    ground-cover habitat texture: R rough grass, G meadow, B reeds, A wildflowers
  ctx.shared.vegetation = {
    meshes, stats, mask, site: placement.site, groundCover: cover,
    palms: [], pines: [], shrubs: layout.shrubs, agaves: [],
    trees: layout.trees, vines: vineyard.samples, farTrees: layout.far,
    maxTop: placement.maxTop,
    windUniform: shading.uniforms.uTime,
  };

  return {
    update() { shading.update(); },
  };
}
