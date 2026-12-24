// "station" module: both stations of the line.
//   A "Baie des Pins" (the ride starts here): a small rural halt with an old ochre building.
//   B "Cap Soleil" (the ride ends here): a resort station with a long canopy and a promenade.
//
// All geometry is appended to a few buckets per station (see station/builder.js), so each station costs
// five draw calls: ground (receives light and shadow only), main (everything opaque), soft (alpha-tested
// wind-animated cards: flowers, flags, bunting), glass and glow (lamp halos). Surfaces come from one
// texture array + one sign atlas shared by both stations. Lamps are fake: emissive bulbs, additive
// halos and a per-vertex light bake (no real lights).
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

  const surf = makeSurfaceArrays(ctx);
  const atlas = makeAtlas(ctx, stations.map((s) => s.name));
  const mats = makeMaterials(ctx, surf, atlas, stations.map((s) => s.platformTopY));
  const wind = [CONFIG.wind.dir.x, CONFIG.wind.dir.y];

  const groups = [];
  const builders = [buildStationA, buildStationB];
  stations.forEach((st, i) => {
    const b = new Builder(makeRng(9100 + i * 77));
    b.low = !hi;                                        // helpers use coarser subdivisions on the low tier
    b.translate(st.trackX, st.platformTopY, 0);         // station frame (see station/platform.js)
    builders[i](b, { st, atlas, quality, hi, wind });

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
    add('glass', mats.glass, { light: false, order: 3 });
    add('glow', mats.glow, { light: false, order: 4 });
    scene.add(group);
    groups.push(group);
  });

  ctx.shared.station = { groups, materials: mats };
  return { update() {} };
}
