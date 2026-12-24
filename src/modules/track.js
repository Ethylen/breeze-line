// Railway infrastructure for Breeze Line: permanent way, overhead line, viaduct, sea defences, lineside equipment.
// Publishes ctx.shared.track = { masts: [{ s, x, y, z }], signals }.
import * as THREE from 'three';
import { makeBallastTextures, makeConcreteTexture } from './track/textures.js';
import { buildPermanentWay } from './track/permanentway.js';

export async function create(ctx) {
  const { scene, world, quality } = ctx;
  const t0 = performance.now();
  const track = world.track;
  const texSize = Math.min(1024, quality.textureSize);
  const tex = {
    ballast: makeBallastTextures(texSize),
    concrete: makeConcreteTexture(Math.min(512, texSize / 2)),
  };
  const t1 = performance.now();
  const zones = {
    bridge: { a: world.bridge.s0 - 7, b: world.bridge.s1 + 3 },
    platforms: world.stations.map((st) => ({ s0: track.sAtZ(st.platform.z0 - 1), s1: track.sAtZ(st.platform.z1 + 1) })),
    stands: world.stations.map((st) => ({ s0: st.stopS - ctx.TRAIN.length - 2, s1: st.stopS + 2 })),
  };
  const pway = buildPermanentWay(ctx, tex, zones);
  scene.add(pway.group);
  const t2 = performance.now();
  if (ctx.debug?.hud || ctx.params?.has?.('trackdebug')) console.log(`[track] textures ${(t1 - t0).toFixed(0)} ms, permanent way ${(t2 - t1).toFixed(0)} ms`);
  console.info(`[track] textures ${(t1 - t0).toFixed(0)} ms, permanent way ${(t2 - t1).toFixed(0)} ms`);
  ctx.shared.track = { masts: [], signals: [] };
  return {
    update(frame) { pway.update(frame); },
  };
}
