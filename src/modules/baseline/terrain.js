// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) terrain: one height-mapped grid with vertex colours. To be replaced by the real terrain.
import * as THREE from 'three';

export async function create(ctx) {
  const { scene, world, quality } = ctx;
  const b = world.bounds;
  const step = 7 / quality.terrainDetail;
  const nx = Math.round((b.x1 - b.x0) / step), nz = Math.round((b.z1 - b.z0) / step);
  const geo = new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0, nx, nz);
  geo.rotateX(-Math.PI / 2);
  geo.translate((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = {};
  const sand = new THREE.Color(0.80, 0.66, 0.46), wet = new THREE.Color(0.42, 0.34, 0.26), grass = new THREE.Color(0.20, 0.30, 0.10), rock = new THREE.Color(0.30, 0.27, 0.24), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    world.classify(x, z, c);
    pos.setY(i, c.h);
    tmp.copy(grass);
    tmp.lerp(sand, Math.max(c.beach, c.dune * 0.75));
    if (c.h < 0.5) tmp.lerp(wet, 1 - Math.max(0, c.h) / 0.5);
    tmp.lerp(rock, c.rock);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
  mesh.receiveShadow = true; mesh.name = 'terrain-baseline';
  scene.add(mesh);
  return {};
}
