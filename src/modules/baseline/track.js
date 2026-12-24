// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) track: ballast ribbon and two rails. To be replaced by the real permanent way.
import * as THREE from 'three';

function ribbon(world, s0, s1, step, profile) {
  // profile: array of [lateral, vertical] offsets (left to right) swept along the track
  const pos = [], idx = [];
  const f = {};
  const n = Math.ceil((s1 - s0) / step);
  const m = profile.length;
  for (let i = 0; i <= n; i++) {
    world.track.frameAt(s0 + (s1 - s0) * i / n, f);
    for (const [l, v] of profile) pos.push(f.pos.x + f.left.x * l + f.up.x * v, f.pos.y + f.left.y * l + f.up.y * v, f.pos.z + f.left.z * l + f.up.z * v);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export async function create(ctx) {
  const { scene, world } = ctx;
  const L = world.track.length;
  const ballast = new THREE.Mesh(ribbon(world, 0, L, 2, [[2.6, -0.78], [1.5, -0.2], [-1.5, -0.2], [-2.6, -0.78]]), new THREE.MeshStandardMaterial({ color: 0x5a5148, roughness: 1 }));
  ballast.receiveShadow = true;
  const railMat = new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.35, metalness: 0.9 });
  const g = world.GAUGE / 2;
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(ribbon(world, 0, L, 1, [[side * g + 0.036, -0.17], [side * g + 0.036, 0], [side * g - 0.036, 0], [side * g - 0.036, -0.17]]), railMat);
    rail.castShadow = true;
    scene.add(rail);
  }
  scene.add(ballast);
  return {};
}
