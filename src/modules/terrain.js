// Terrain: beach, dunes, meadows, hills, headland cliffs, lagoon banks, sea bed and the far backdrop.
//
//   terrain/heights.js   height source (shared world inside the bounds, far capes + mountain ranges outside)
//   terrain/geometry.js  crack-free LOD mesh on a lattice that follows the railway (6 chunks = 6 draw calls)
//   terrain/maps.js      baked world map (per-pixel slope, terrain sun shadow, concavity) + detail textures
//   terrain/material.js  the one procedural ground material (MeshStandardMaterial + onBeforeCompile)
//   terrain/rocks.js     instanced boulders (headland, cliff foot, inlet mouth, beach)
//
// Publishes ctx.shared.terrain = { meshes, material, rocks, rockMaterial, heights, worldMap, sunVisibilityAt, stats }.
import { createHeights } from './terrain/heights.js';
import { buildTerrainGeometry } from './terrain/geometry.js';
import { bakeWorldMap, makeDetailTextures } from './terrain/maps.js';
import { createGroundMaterial } from './terrain/material.js';

export async function create(ctx) {
  const { THREE, scene, world, quality, renderer, CONFIG, GLSL, uniforms } = ctx;
  const hf = ctx.shared.heightField;
  const t0 = performance.now();

  // The Léman route has its own height source, mesher inputs, ground material, stones and far panorama
  // (terrain/leman/*). Everything else is shared; the coast takes exactly the original path.
  const leman = world.id === 'leman' ? await import('./terrain/leman/index.js') : null;
  const lm = leman ? leman.prepare({ world, hf }) : null;

  const heights = lm ? lm.heights : createHeights(world, hf);
  const built = lm ? buildTerrainGeometry({ THREE, world, heights, quality, route: lm.route }) : buildTerrainGeometry({ THREE, world, heights, quality });
  const t1 = performance.now();

  const worldMap = bakeWorldMap({ THREE, renderer, hf, CONFIG });
  const t1b = performance.now();
  const anisotropy = Math.min(quality.level >= 2 ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
  const detail = makeDetailTextures({ THREE, quality, anisotropy });
  const material = lm
    ? leman.createLemanGroundMaterial({ THREE, GLSL, uniforms, worldMap, hf, detail, quality, world, parcels: lm.parcels })
    : createGroundMaterial({ THREE, GLSL, uniforms, worldMap, hf, detail, quality });
  const t2 = performance.now();

  const group = new THREE.Group();
  group.name = 'terrain';
  const meshes = [];
  for (const chunk of built.chunks) {
    const mesh = new THREE.Mesh(chunk.geometry, material);
    mesh.name = `terrain-${chunk.name}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;          // terrain self-shadowing is baked into the world map
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    meshes.push(mesh);
  }

  // boulders (optional part: the terrain must still load if it fails)
  let rocks = null;
  try {
    if (lm) rocks = leman.createLemanRocks({ ctx, heights, groundUniforms: material.userData.uniforms });
    else {
      const { createRocks } = await import('./terrain/rocks.js');
      rocks = createRocks({ ctx, heights, worldMap, detail, groundUniforms: material.userData.uniforms });
    }
    if (rocks) for (const m of rocks.meshes) group.add(m);
  } catch (e) {
    console.info('[terrain] rocks not available:', e.message);
  }
  // the far panorama (Léman): Savoy hinterland, pre-Alps, Alps, Salève, Jura
  let panorama = null;
  if (lm) {
    try {
      panorama = leman.createPanorama({ ctx, heights, detail });
      if (panorama) group.add(panorama.mesh);
    } catch (e) {
      console.warn('[terrain] panorama failed:', e.message);
    }
  }
  scene.add(group);

  const stats = {
    triangles: built.triangles + (rocks ? rocks.triangles : 0) + (panorama ? panorama.triangles : 0), rocks: rocks ? rocks.counts : null,
    parts: { ground: built.triangles, rocks: rocks ? rocks.triangles : 0, panorama: panorama ? panorama.triangles : 0 },
    drawCalls: meshes.length + (rocks ? rocks.meshes.length : 0) + (panorama ? panorama.drawCalls || 1 : 0),
    msGeometry: Math.round(t1 - t0), msWorldMap: Math.round(t1b - t1), msDetail: Math.round(t2 - t1b), msTotal: Math.round(performance.now() - t0),
  };
  ctx.shared.terrain = {
    group, meshes, material,
    rocks: rocks ? rocks.meshes : [], rockMaterial: rocks ? rocks.material : null,
    rockInstances: rocks ? rocks.instances : [],
    heights, worldMap: worldMap.texture, sunVisibilityAt: worldMap.sunVisibilityAt, detail, stats,
  };
  if (lm) leman.publish({ ctx, lm, panorama, worldMap });
  if (ctx.debug?.still || ctx.params?.has?.('hud')) console.info('[terrain]', JSON.stringify(stats));
  return {};
}
