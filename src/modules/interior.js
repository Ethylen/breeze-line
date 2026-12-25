// Interior of the train: the passenger saloons of the three cars and the driver's cabs.
//
// Per car there is ONE opaque mesh (every solid surface, merged; the look is chosen per vertex, see
// interior/materials.js) and one small transparent mesh (draught screens, luggage rack shelves).
// The geometry is built once from TRAIN so that the lining and the window frames line up with the
// exterior shell. Car 1 (the hero car with the window-seat and aisle cameras) and the cab of car 0
// get full detail; the other saloons use lighter seats and fewer props.
//
// Publishes ctx.shared.interior = { cars: [Group x3], meshes, uniforms, setLights(v) }.
import * as THREE from 'three';
import { makeRng } from '../core/noise.js';
import { Mesher } from './interior/mesher.js';
import { makeMoquette, makeAtlas } from './interior/textures.js';
import { makeInteriorMaterial, makeInteriorGlass, makeCarUniforms } from './interior/materials.js';
import { buildShell } from './interior/shell.js';
import * as saloon from './interior/saloon.js';
import * as cab from './interior/cab.js';
import { makeMotes } from './interior/motes.js';
import { SK, HERO_SIDE, cffPainters } from './interior/cff.js';

export async function create(ctx) {
  const { scene, TRAIN, quality, CONFIG } = ctx;
  const detail = quality.interiorDetail ?? 1;
  const rng = makeRng(CONFIG.seed + 7707);
  const tex = {
    // SK: the interior skin of the route (null on the coast, which keeps its own weave and print)
    moquette: makeMoquette(quality.textureSize >= 1024 ? 512 : 256, SK),
    atlasInfo: makeAtlas(quality.textureSize >= 1024 ? 2048 : 1024, rng, SK ? cffPainters(TRAIN.skin) : null),
  };
  tex.atlas = tex.atlasInfo.texture;
  const glassMat = makeInteriorGlass();

  const parts = [{ name: 'saloon', build: saloon.build }, { name: 'cab', build: cab.build }];

  const cars = [], meshes = [], uniforms = [], dynamic = [], stats = [];
  for (let i = 0; i < TRAIN.carCount; i++) {
    const hero = i === TRAIN.cameras.seat.car;
    const B = {
      car: i, hero, M: new Mesher(), G: new Mesher(),
      // S: coarse stand-ins that are rendered into the shadow map INSTEAD of the detailed geometry
      S: quality.shadows && (hero || TRAIN.hasCab(i, 1)) ? new Mesher() : null, atlas: tex.atlasInfo, rng: makeRng(CONFIG.seed + 7707 + i * 131),
      // lod: 2 = hero detail, 1 = light, 0 = minimal (seen through the windows from outside)
      lod: hero ? (detail >= 0.8 ? 2 : 1) : (detail >= 0.8 ? 1 : 0), detail, quality, ctx, dynamic,
    };
    buildShell(B, i);
    stats.push({ car: i, shell: B.M.triangles });
    for (const p of parts) { p.build(B, i); stats[i][p.name] = B.M.triangles; }
    stats[i].glass = B.G.triangles;

    const u = makeCarUniforms(TRAIN.hasCab(i, 1), TRAIN.hasCab(i, -1));
    uniforms.push(u);
    const g = new THREE.Group();
    g.name = `interior-car-${i}`;
    g.matrixAutoUpdate = false;
    // The stand-ins are appended to the same buffers; the draw range switches between the two sets
    // (main pass: detailed geometry only, shadow pass: stand-ins only), so shadows cost ~10k triangles.
    const nMain = B.M.i.length, nProxy = B.S ? B.S.i.length : 0;
    if (nProxy) B.M.addMesher(B.S, null);
    const geo = B.M.build();
    geo.setDrawRange(0, nMain);
    const solid = new THREE.Mesh(geo, makeInteriorMaterial(ctx, tex, u));
    solid.name = 'interior-solid';
    solid.receiveShadow = true;
    solid.castShadow = nProxy > 0;
    if (nProxy) {
      solid.onBeforeShadow = () => geo.setDrawRange(nMain, nProxy);
      solid.onAfterShadow = () => geo.setDrawRange(0, nMain);
    }
    stats[i].shadowProxy = nProxy / 3;
    g.add(solid); meshes.push(solid);
    if (B.G.count > 0) {
      const glass = new THREE.Mesh(B.G.build(), glassMat);
      glass.name = 'interior-glass';
      glass.renderOrder = 4;               // after the ocean (2), before the train's glazing (6)
      g.add(glass); meshes.push(glass);
    }
    // dust in the sunbeams around the hero bay (not on the low tier)
    if (hero && detail >= 0.8) {
      const seat = TRAIN.cameras.seat.pos;
      dynamic.push({ car: i, ...makeMotes(ctx, u, Math.round(520 * detail), B.rng, { min: [HERO_SIDE < 0 ? -1.32 : -0.38, 1.5, seat[2] - 1.0], size: [1.7, 1.4, 2.6] }) });
    }
    for (const d of dynamic) if (d.car === i && d.object) g.add(d.object);
    scene.add(g); cars.push(g);
  }

  if (ctx.debug?.still || ctx.params?.has?.('hud')) console.info('[interior] cumulative triangles', JSON.stringify(stats));
  const state = { lights: 1 };
  ctx.shared.interior = { cars, meshes, uniforms, setLights(v) { state.lights = v; } };

  const sunVis = [1, 1, 1];
  return {
    update(frame) {
      const ride = frame.ride;
      const vis = ctx.shared.terrain?.sunVisibilityAt;
      for (let i = 0; i < cars.length; i++) {
        const rc = ride.cars[i], g = cars[i];
        g.matrix.copy(rc.bodyMatrix); g.matrixWorldNeedsUpdate = true;
        // without a shadow map the terrain cannot shade the sun patches: use the baked visibility
        let v = 1;
        if (!quality.shadows && vis) {
          const target = vis(rc.position.x, rc.position.z);
          sunVis[i] += (target - sunVis[i]) * Math.min(1, frame.dt * 6 + (frame.dt === 0 ? 1 : 0));
          v = sunVis[i];
        }
        uniforms[i].uCar.value.z = v;
        uniforms[i].uCar.value.w = state.lights;
      }
      for (const d of dynamic) d.update?.(frame);
    },
  };
}
