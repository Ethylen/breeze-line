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

  const heights = createHeights(world, hf);
  const built = buildTerrainGeometry({ THREE, world, heights, quality });
  const t1 = performance.now();

  const worldMap = bakeWorldMap({ THREE, renderer, hf, CONFIG });
  const t1b = performance.now();
  const anisotropy = Math.min(quality.level >= 2 ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
  const detail = makeDetailTextures({ THREE, quality, anisotropy });
  const material = createGroundMaterial({ THREE, GLSL, uniforms, worldMap, hf, detail, quality });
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
    const { createRocks } = await import('./terrain/rocks.js');
    rocks = createRocks({ ctx, heights, worldMap, detail, groundUniforms: material.userData.uniforms });
    if (rocks) for (const m of rocks.meshes) group.add(m);
  } catch (e) {
    console.info('[terrain] rocks not available:', e.message);
  }
  scene.add(group);

  const stats = {
    triangles: built.triangles + (rocks ? rocks.triangles : 0), rocks: rocks ? rocks.counts : null,
    drawCalls: meshes.length + (rocks ? rocks.meshes.length : 0),
    msGeometry: Math.round(t1 - t0), msWorldMap: Math.round(t1b - t1), msDetail: Math.round(t2 - t1b), msTotal: Math.round(performance.now() - t0),
  };
  ctx.shared.terrain = {
    group, meshes, material,
    rocks: rocks ? rocks.meshes : [], rockMaterial: rocks ? rocks.material : null,
    rockInstances: rocks ? rocks.instances : [],
    heights, worldMap: worldMap.texture, sunVisibilityAt: worldMap.sunVisibilityAt, detail, stats,
  };
  if (ctx.debug?.still || ctx.params?.has?.('hud')) console.info('[terrain]', JSON.stringify(stats));
  return {};
}
