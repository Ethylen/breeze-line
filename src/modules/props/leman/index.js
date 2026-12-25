// Léman props: towns, landmarks, harbour, boats, the paddle steamer and the Jet d'Eau.
// Publishes ctx.shared.props = { group, lighthouse: null, landmarks, buildings, steamer, jet }.
import * as THREE from 'three';
import { Builder, GlowBuilder, makeSurfaceMaterial, makeGlowMaterial } from '../kit.js';
import { makeLemanMaterial } from './material.js';
import { buildTowns } from './towns.js';

export async function createLeman(ctx) {
  const { scene, world, CONFIG, quality } = ctx;
  const group = new THREE.Group(); group.name = 'props';
  scene.add(group);
  const solids = new Map();
  const L = {
    ctx, group, seed: CONFIG.seed + 177, updaters: [], glow: new GlowBuilder(), cloth: new Builder({ wind: true }),
    beamAngle: { value: 0 }, keepOut: [],
    solid(name) { let b = solids.get(name); if (!b) { b = new Builder(); b.name = name; solids.set(name, b); } return b; },
    mat: makeLemanMaterial(ctx),
  };
  L.P = { ctx, group, cloth: L.cloth, glow: L.glow };          // what ../parts.js addFlag expects
  const part = async (name, fn) => { try { await fn(); } catch (err) { console.error(`[props] ${name} failed`, err); } };
  const shared = { group, lighthouse: null, landmarks: [], buildings: [] };

  const want = () => true;

  if (want('landmarks')) await part('landmarks', async () => { const m = await import('./landmarks.js'); shared.landmarks = m.buildLandmarks(L); });
  if (want('towns')) await part('towns', () => { shared.buildings = buildTowns(L, (id) => L.solid('town-' + id)); });
  if (want('lake')) await part('lake', async () => { const m = await import('./lake.js'); Object.assign(shared, m.buildLake(L)); });
  if (want('jet')) await part('jet', async () => { const m = await import('./jet.js'); shared.jet = m.buildJet(L); });

  for (const b of solids.values()) {
    if (!b.count) continue;
    const mesh = new THREE.Mesh(b.build(), L.mat);
    mesh.name = 'props-' + b.name; mesh.receiveShadow = true;
    if (b.castShadow && quality.shadows !== false) mesh.castShadow = true;
    group.add(mesh);
  }
  if (L.cloth.count) {
    const mesh = new THREE.Mesh(L.cloth.build(), makeSurfaceMaterial(ctx, { cloth: true }));
    mesh.name = 'props-cloth';
    group.add(mesh);
  }
  if (L.glow.count) {
    const mesh = new THREE.Mesh(L.glow.build(), makeGlowMaterial(ctx, L.beamAngle));
    mesh.name = 'props-glow'; mesh.frustumCulled = false; mesh.renderOrder = 5;
    group.add(mesh);
  }
  ctx.shared.props = shared;
  const ups = L.updaters;
  return { update(frame) { for (let i = 0; i < ups.length; i++) ups[i](frame); } };
}
