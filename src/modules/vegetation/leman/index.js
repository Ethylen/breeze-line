// Vegetation of the Léman route (Lausanne -> Genève), a summer evening on La Côte:
//
//   placement.js   site sampler, ground-cover habitat mask, tree / bush / far-tree layout
//   vineyard.js    the vine rows (instanced row segments, 3 levels of detail)
//   trees.js       broadleaf, Lombardy poplar, fir, willow, fruit and plane trees, hedges (cards + wood mesh)
//   atlas.js       the Léman foliage atlas
// and from the shared machinery: the ground-cover rings (meadow grass, verge grass, reeds, wildflowers; green
// palette), the wood mesh (two more bark kinds) and the far-tree impostors (broadleaf, poplar, fir, hedge).
//
// Cost: 4 rings + vines 3 + canopy + wood + far trees = 10 draw calls (+2 in the shadow pass).
import { createShading } from '../shading.js';
import { makeGrassAtlas } from '../atlas.js';
import { createWoodBuilder, createWoodMesh } from '../woody.js';
import { createForest } from '../forest.js';
import { createGroundCover } from '../groundcover.js';
import { createLemanPlacement } from './placement.js';
import { makeLemanFoliageAtlas } from './atlas.js';
import { createLemanTrees } from './trees.js';
import { createVineyard } from './vineyard.js';

// ---- GLSL variants ---------------------------------------------------------------------------------------------
// Ground cover: type 0 is rough verge / lakeshore grass here (not marram), everything is greener than on the
// dry coast: early summer, hay not yet cut, the low sun turning the seed heads gold.
const LEMAN_PALETTE = /* glsl */`// palette (linear albedo): x = type; "dry" 0 green .. 1 straw
vec3 coverTint(float type, float dry) {
  if (type < 0.5) return mix(vec3(0.062, 0.118, 0.034), vec3(0.230, 0.215, 0.095), dry * dry);        // rough grass: deep green, bleached tips
  if (type < 1.5 || type > 2.5) return mix(vec3(0.060, 0.125, 0.028), vec3(0.200, 0.200, 0.070), dry);   // meadow: lush green to hay
  return mix(vec3(0.060, 0.125, 0.034), vec3(0.220, 0.215, 0.090), dry * 0.5);                     // reeds
}
vec3 coverAccent(float type, vec2 root, float rnd) {
  if (type < 0.5) return vec3(0.38, 0.33, 0.17);                 // seed heads
  if (type < 1.5) return vec3(0.36, 0.31, 0.15);                 // grass seed tips
  if (type < 2.5) return vec3(0.27, 0.20, 0.15);                 // reed plumes, purplish tan
  float k = fract(blNoise(root * 0.06 + 40.0) * 3.0 + rnd * 0.35); // flowers: buttercup, ox-eye daisy, poppy, meadow sage
  return k < 0.36 ? vec3(0.50, 0.40, 0.04) : k < 0.62 ? vec3(0.52, 0.51, 0.45) : k < 0.78 ? vec3(0.44, 0.045, 0.03) : vec3(0.20, 0.15, 0.42);
}
float coverDryness(float type, vec2 root, float rnd) {
  return clamp(-0.12 + 0.45 * blNoise(root * 0.09 + 13.0) + 0.45 * blNoise(root * 0.021 + 5.0) + (rnd - 0.5) * 0.45, 0.0, 1.0);
}
`;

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
  green: /* glsl */`  vec3 green = kind < 0.5 ? vec3(0.046, 0.076, 0.024) : kind < 1.5 ? vec3(0.052, 0.086, 0.028) : kind < 2.5 ? vec3(0.020, 0.039, 0.022) : vec3(0.044, 0.068, 0.026);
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
  const grassAtlas = makeGrassAtlas(quality.textureSize >= 1024 ? 512 : 256, CONFIG.seed ^ 0x77a1);
  const cover = createGroundCover(ctx, shading, mask, grassAtlas, LEMAN_PALETTE);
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

  for (let k = 0; k < 6; k++) console.debug('[vegdebug] kind ' + k + ': ' + layout.trees.filter((t) => t.kind === k && t.z > 500 && t.z < 900).slice(0, 5).map((t) => [t.x, t.y, t.z, t.H].map((v) => v.toFixed(0)).join(',')).join(' | '));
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
