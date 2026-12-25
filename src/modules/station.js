// "station" module: both stations of the line.
// Coast route (station/layout.js):
//   A "Baie des Pins" (the ride starts here): a small rural halt with an old ochre building.
//   B "Cap Soleil" (the ride ends here): a resort station with a long canopy and a promenade.
// Léman route (station/layout-leman.js, city.js, atlas-leman.js): Lausanne and Genève, two CFF city stations.
//   ctx.shared.station.cameras[i] = { pos, look, fov, wide: { pos, look, fov } }: unobstructed viewpoints of the
//   train standing at station i (empty list on the coast).
//
// All geometry is appended to a few buckets per station (see station/builder.js), so each station costs
// five draw calls: ground (receives light and shadow only), main (everything opaque), soft (alpha-tested
// wind-animated cards: flowers, flags, bunting), glass and glow (lamp halos). Surfaces come from one
// texture array + one sign atlas shared by both stations. Lamps are fake: emissive bulbs, additive
// halos and a per-vertex light bake (no real lights).
// Léman adds two buckets on the shadowed tiers: 'fine' (opaque detail that casts no shadow) and 'caster' (invisible
// plain stand-ins that cast for it), so that the shadow pass does not draw the whole station a second time.
import * as THREE from 'three';
import { makeRng } from '../core/noise.js';
import { makeSurfaceArrays } from './station/textures.js';
import { makeAtlas } from './station/atlas.js';
import { makeMaterials } from './station/materials.js';
import { Builder } from './station/builder.js';
import { buildStationA, buildStationB } from './station/layout.js';

export async function create(ctx) {
  const { scene, world, quality, CONFIG } = ctx;
  const stations = world.stations;
  const hi = quality.level >= 1;                        // phones get a leaner build

  // The Léman route (Lausanne, Genève) has its own layouts and sign atlas in separate files, loaded only on
  // that route; the coast route runs exactly the code path it always did.
  const leman = world.id === 'leman' ? await import('./station/layout-leman.js') : null;
  const names = stations.map((s) => s.name);

  const surf = makeSurfaceArrays(ctx);
  const atlas = leman ? (await import('./station/atlas-leman.js')).makeLemanAtlas(ctx, names, ctx.route) : makeAtlas(ctx, names);
  const mats = leman
    ? makeMaterials(ctx, surf, atlas, stations.map((s) => s.platformTopY), world.stationSplitZ ?? 500)
    : makeMaterials(ctx, surf, atlas, stations.map((s) => s.platformTopY));
  const wind = [CONFIG.wind.dir.x, CONFIG.wind.dir.y];
  const themes = (leman && ctx.route && ctx.route.theme && ctx.route.theme.stations) || {};

  const casterMat = leman ? new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }) : null;   // shadow pass only
  const groups = [];
  const cameras = [];                                    // Léman: one establishing viewpoint per station
  const profile = [];                                    // Léman: triangles per part of each station (tuning aid)
  const builders = leman ? [leman.buildLausanne, leman.buildGeneve] : [buildStationA, buildStationB];
  stations.forEach((st, i) => {
    const b = new Builder(makeRng(leman ? 4300 + i * 91 : 9100 + i * 77));
    b.low = !hi;                                        // helpers use coarser subdivisions on the low tier
    if (leman) { const r = atlas.r('blank'); b.atlasBlank = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; }   // see Builder.vert
    b.translate(st.trackX, st.platformTopY, 0);         // station frame (see station/platform.js)
    const out = builders[i](b, { st, atlas, quality, hi, wind, world, theme: themes[st.style] || themes[st.name], index: i, track: leman ? ctx.shared.track : null });
    if (out && out.camera) cameras[i] = { ...out.camera, wide: out.wide };
    if (b.prof) profile[i] = b.prof;

    const group = new THREE.Group();
    group.name = 'station-' + st.name;
    const add = (bucket, material, o = {}) => {
      const geometry = b.geometry(bucket, { light: o.light !== false });
      if (!geometry) return null;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `station${i}-${bucket}`;
      mesh.castShadow = !!o.cast; mesh.receiveShadow = !!o.receive;
      if (o.order) mesh.renderOrder = o.order;
      group.add(mesh);
      return mesh;
    };
    add('ground', mats.surface, { receive: true });
    add('main', mats.surface, { cast: true, receive: true });
    add('soft', mats.soft, { cast: true });
    if (leman) {
      // Léman: fine detail that casts no shadow of its own, and the invisible stand-ins that cast for it (so the
      // shadow pass draws a few hundred triangles instead of every glazing bar and roof tile a second time)
      add('fine', mats.surface, { receive: true });
      if (quality.shadows) add('caster', casterMat, { cast: true, light: false });
    }
    add('glass', mats.glass, { light: false, order: 3 });
    add('glow', mats.glow, { light: false, order: 4 });
    scene.add(group);
    groups.push(group);
  });

  ctx.shared.station = { groups, materials: mats, cameras };
  if (leman) ctx.shared.station.profile = profile;
  return { update() {} };
}
