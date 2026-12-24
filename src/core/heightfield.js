// A baked copy of world.height over the detailed world bounds, shared by modules that need cheap
// height lookups (vegetation scattering) or a GPU height/depth texture (ocean shallows, shore foam).
//   ctx.shared.heightField = { texture, data, nx, nz, x0, z0, x1, z1, dx, dz, sample(x,z), uvScale, uvOffset }
// texture: R channel = height in metres (half float, linear filtering, clamp).  uv = (x - x0)/(x1 - x0), (z - z0)/(z1 - z0)
import * as THREE from 'three';
import { world } from './world.js';

export async function bakeHeightField(quality, onProgress) {
  const b = world.bounds;
  const res = quality.level >= 2 ? 2.4 : quality.level === 1 ? 3.0 : 3.8; // metres per texel
  const nx = Math.round((b.x1 - b.x0) / res) + 1, nz = Math.round((b.z1 - b.z0) / res) + 1;
  const dx = (b.x1 - b.x0) / (nx - 1), dz = (b.z1 - b.z0) / (nz - 1);
  const data = new Float32Array(nx * nz);
  const half = new Uint16Array(nx * nz);
  let last = performance.now();
  for (let j = 0; j < nz; j++) {
    const z = b.z0 + j * dz;
    for (let i = 0; i < nx; i++) {
      const h = world.height(b.x0 + i * dx, z);
      data[j * nx + i] = h;
      half[j * nx + i] = THREE.DataUtils.toHalfFloat(h);
    }
    if ((j & 31) === 0 && performance.now() - last > 60) {
      onProgress?.(j / nz);
      await new Promise((r) => setTimeout(r, 0));
      last = performance.now();
    }
  }
  const texture = new THREE.DataTexture(half, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  /** Bilinear height lookup (clamped to the bounds). ~20x cheaper than world.height, accurate to the bake resolution. */
  function sample(x, z) {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - b.x0) / dx)), fz = Math.min(nz - 1.001, Math.max(0, (z - b.z0) / dz));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, o = iz * nx + ix;
    const a = data[o], c = data[o + 1], d = data[o + nx], e = data[o + nx + 1];
    return (a + (c - a) * tx) * (1 - tz) + (d + (e - d) * tx) * tz;
  }
  return {
    texture, data, nx, nz, x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, dx, dz, sample,
    // uv = worldXZ * uvScale + uvOffset
    uvScale: new THREE.Vector2(1 / (b.x1 - b.x0), 1 / (b.z1 - b.z0)),
    uvOffset: new THREE.Vector2(-b.x0 / (b.x1 - b.x0), -b.z0 / (b.z1 - b.z0)),
  };
}
