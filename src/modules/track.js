// Railway infrastructure for Breeze Line: permanent way, overhead line, viaduct, sea defences, lineside equipment.
// Publishes ctx.shared.track = { masts: [{ s, x, y, z }], signals }.
//
//   track/permanentway.js  ballast bed, rails, sleepers + fastenings
//   track/overhead.js      masts with cantilevers (instanced), contact / messenger / earth wires
//   track/structures.js    masonry viaduct, sea wall, rock armour
//   track/lineside.js      signals, cabinets, cable troughs, boards, guard rail
//   track/hardware.js      the shared steel / concrete / sign material
//   track/textures.js      ballast, concrete, masonry, sign atlas
import { makeBallastTextures, makeConcreteTexture, makeMasonryTextures, makeSignAtlas } from './track/textures.js';
import { buildPermanentWay } from './track/permanentway.js';
import { buildOverhead } from './track/overhead.js';
import { buildStructures, viaductLayout } from './track/structures.js';
import { buildLineside } from './track/lineside.js';
import { createLeman } from './track/leman.js';

export async function create(ctx) {
  if (ctx.world.id === 'leman') return createLeman(ctx);      // the double-track CFF line: track/leman.js
  const { scene, world, quality } = ctx;
  const track = world.track;
  const texSize = Math.min(1024, quality.textureSize);
  const tex = {
    ballast: makeBallastTextures(texSize),
    concrete: makeConcreteTexture(Math.min(512, texSize / 2)),
  };
  const atlas = makeSignAtlas();
  const viaduct = viaductLayout(world);
  // stretches of the line that need special treatment
  const zones = {
    bridge: { a: viaduct.a, b: viaduct.b },                           // viaduct incl. its wing walls
    platforms: world.stations.map((st) => ({ s0: track.sAtZ(st.platform.z0 - 1), s1: track.sAtZ(st.platform.z1 + 1) })),
    stands: world.stations.map((st) => ({ s0: st.stopS - ctx.TRAIN.length - 2, s1: st.stopS + 2 })),
  };
  // a colour-light signal stands a little beyond the departure end of each platform
  const signalS = world.stations.map((st) => st.stopS + 14);

  const updaters = [];
  const shared = { masts: [], signals: [] };
  ctx.shared.track = shared;

  const pway = buildPermanentWay(ctx, tex, zones);
  scene.add(pway.group);
  updaters.push(pway.update);

  // Each further part is optional: a failure in one must not take the railway away.
  const part = (name, fn) => { try { fn(); } catch (e) { console.error(`[track] ${name} failed`, e); } };

  part('overhead line', () => {
    const ohl = buildOverhead(ctx, atlas, { bridge: zones.bridge, pierS: viaduct.piers[1], keepClear: signalS });
    scene.add(ohl.group);
    shared.masts = ohl.masts;
  });

  part('structures', () => {
    tex.masonry = makeMasonryTextures(Math.min(1024, texSize));
    const st = buildStructures(ctx, tex, { pierS: viaduct.piers[1], mastBaseY: -0.622, seaWallZ0: 296 });
    scene.add(st.group);
    shared.seaWall = st.seaWall;
  });

  part('lineside', () => {
    const plat = zones.platforms;
    const ls = buildLineside(ctx, atlas, {
      signalS,
      clearAt: 1.5,                                             // station A's signal clears at this ride time
      seaWall: shared.seaWall,
      noTrough: [[viaduct.a - 2, viaduct.b + 2], ...plat.map((p) => [p.s0 - 6, p.s1 + 6])],
      kmPosts: [660, 860, 1060, 1260, 1460, 1660, 1860],
      boards: [
        { s: signalS[0] + 30, l: -2.5, rect: 'speed100', w: 0.5, h: 0.5, y: 2.3 },
        { s: viaduct.a - 150, l: -2.5, rect: 'whistle', w: 0.36, h: 0.55, y: 2.2 },
        { s: plat[1].s0 - 180, l: -2.5, rect: 'speed60', w: 0.5, h: 0.5, y: 2.3 },
        { s: plat[1].s0 - 34, l: -2.5, rect: 'speed30', w: 0.5, h: 0.5, y: 2.3 },
      ],
    });
    scene.add(ls.group);
    shared.signals = ls.signals;
    updaters.push(ls.update);
  });

  if (ctx.debug?.hud) {      // per-mesh triangle counts (add ?hud to the URL)
    scene.traverse((o) => { if (o.isMesh && /ballast|rails|sleepers|masts|wires|viaduct|armour|lineside|lamps/.test(o.name)) console.info(`[track] ${o.name}: ${Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1))} tris`); });
  }
  return {
    update(frame) { for (let i = 0; i < updaters.length; i++) updaters[i](frame); },
  };
}
