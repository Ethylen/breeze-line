// Lake fields baked once at load (CPU) over the detailed world:
//
//   field (R16F):   bed / ground height (m)
//   aux   (RGBA8):  R = sun visibility on the water (the land on the -X side stands between the low sun and the
//                       lake: shadows of the shore, the bluffs and the embankment lie on the water)
//                   G = walled / steep shore next to the water (quays, breakwaters: a faint lapping line)
//                   B = lake-weed mask (dark patches on the pebbles and sand of the shallows)
//                   A = exposure (1 = open lake, 0 = harbour, river mouth, the Rade)
//
// No wave travel-time field: the lake has no swell to refract.
import { fbm2, smoothstep, clamp } from '../../core/noise.js';

export function bakeLake(ctx) {
  const { THREE, world, CONFIG, quality } = ctx;
  const hf = ctx.shared.heightField;
  const sampleH = hf ? hf.sample : world.height;
  const seed = (CONFIG.seed % 100000) + 5300;
  const b = world.bounds;

  const cell = quality.level >= 1 ? 3.0 : 4.0;
  const X0 = b.x0, Z0 = b.z0;
  const nx = Math.ceil((b.x1 - X0) / cell) + 1, nz = Math.ceil((b.z1 - Z0) / cell) + 1;
  const X1 = X0 + (nx - 1) * cell, Z1 = Z0 + (nz - 1) * cell;
  const n = nx * nz;

  const H = new Float32Array(n);
  const toHalf = THREE.DataUtils.toHalfFloat;
  const fieldData = new Uint16Array(n);
  for (let j = 0, o = 0; j < nz; j++) {
    const z = Math.min(Z0 + j * cell, b.z1);
    for (let i = 0; i < nx; i++, o++) {
      const h = sampleH(Math.min(X0 + i * cell, b.x1), z);
      H[o] = h; fieldData[o] = toHalf(h);
    }
  }
  const field = new THREE.DataTexture(fieldData, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  finish(THREE, field);

  // ---- sun visibility: sweep a shadow horizon away from the sun (which is on the -X side) ----------------
  const sun = CONFIG.sun.dir;
  const vis = new Float32Array(n).fill(1);
  if (sun.x < -0.2) {
    const shift = -sun.z / sun.x;                              // cells in z per cell in x, towards the sun (x - 1)
    const drop = cell * Math.hypot(1, shift) * sun.y / Math.hypot(sun.x, sun.z);
    const S = new Float32Array(n);
    for (let j = 0; j < nz; j++) S[j * nx] = H[j * nx];
    for (let i = 1; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const fz = clamp(j - shift, 0, nz - 1.001), j0 = Math.floor(fz), t = fz - j0;
        const up = S[j0 * nx + i - 1] * (1 - t) + S[(j0 + 1) * nx + i - 1] * t - drop;
        const o = j * nx + i;
        S[o] = Math.max(H[o], up);
        vis[o] = 1 - smoothstep(-0.5, 1.6, up - Math.max(H[o], 0.05));
      }
    }
  }

  // ---- walled shore: steep ground meeting the water, spread over a few metres --------------------------
  let wall = new Float32Array(n);
  for (let j = 1; j < nz - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const o = j * nx + i, h = H[o];
      if (h < -1.5 || h > 2.5) continue;
      const s = Math.hypot(H[o + 1] - H[o - 1], H[o + nx] - H[o - nx]) / (2 * cell);
      wall[o] = smoothstep(0.28, 0.5, s);
    }
  }
  wall = blur(dilate(wall, nx, nz, 1), nx, nz, 1);

  const shelter = typeof world.waterShelter === 'function' ? world.waterShelter : null;
  const auxData = new Uint8Array(n * 4);
  for (let j = 0, o = 0; j < nz; j++) {
    const z = Z0 + j * cell;
    for (let i = 0; i < nx; i++, o++) {
      const x = X0 + i * cell, d = -H[o];
      let weed = 0;
      if (d > 0.8 && d < 8) {
        const nse = fbm2(x / 38, z / 38, 3, seed) + 0.4 * fbm2(x / 11, z / 11, 2, seed + 7);
        weed = smoothstep(0.05, 0.32, nse) * smoothstep(1.0, 2.0, d) * (1 - smoothstep(5, 7.5, d));
      }
      const expo = d > -3 && shelter ? 1 - clamp(shelter(x, z), 0, 1) : 1;
      auxData[o * 4] = Math.round(255 * vis[o]);
      auxData[o * 4 + 1] = Math.round(255 * clamp(wall[o], 0, 1));
      auxData[o * 4 + 2] = Math.round(255 * weed);
      auxData[o * 4 + 3] = Math.round(255 * expo);
    }
  }
  const aux = new THREE.DataTexture(auxData, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  finish(THREE, aux);

  /** Bilinear CPU lookups (waveHeightAt, boats). Beyond the +X edge: the open lake; elsewhere clamped. */
  function sample(x, z, out) {
    const fx = (x - X0) / cell;
    if (fx > nx - 1.001) { out.delay = 0; out.h = -22; out.exposure = 1; return out; }
    const fxc = Math.max(fx, 0), fz = clamp((z - Z0) / cell, 0, nz - 1.001);
    const i = fxc | 0, j = fz | 0, tx = fxc - i, tz = fz - j, o = j * nx + i;
    const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
    out.delay = 0;
    out.h = H[o] * w00 + H[o + 1] * w10 + H[o + nx] * w01 + H[o + nx + 1] * w11;
    out.exposure = (auxData[o * 4 + 3] * w00 + auxData[(o + 1) * 4 + 3] * w10 + auxData[(o + nx) * 4 + 3] * w01 + auxData[(o + nx + 1) * 4 + 3] * w11) / 255;
    return out;
  }

  return {
    field, aux, sample, nx, nz, cell,
    rect: new THREE.Vector4(X0, Z0, 1 / (X1 - X0), 1 / (Z1 - Z0)),
  };
}

function finish(THREE, tex) {
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
}

function dilate(src, nx, nz, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let m = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(nx - 1, i + r); k++) m = Math.max(m, src[j * nx + k]);
    tmp[j * nx + i] = m;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let m = 0;
    for (let k = Math.max(0, j - r); k <= Math.min(nz - 1, j + r); k++) m = Math.max(m, tmp[k * nx + i]);
    out[j * nx + i] = m;
  }
  return out;
}

function blur(src, nx, nz, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const w = 1 / (2 * r + 1);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[j * nx + clamp(i + k, 0, nx - 1)];
    tmp[j * nx + i] = s * w;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[clamp(j + k, 0, nz - 1) * nx + i];
    out[j * nx + i] = s * w;
  }
  return out;
}
