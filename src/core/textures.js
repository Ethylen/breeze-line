// Small procedural texture toolkit. Everything is generated at runtime (no image downloads).
import * as THREE from 'three';
import { hash2 } from './noise.js';

/** Tileable value-noise fbm on a size x size grid. Returns Float32Array in [0,1]. */
export function tileableFbm(size, { cells = 8, octaves = 5, seed = 1, gain = 0.5, ridged = false } = {}) {
  const out = new Float32Array(size * size);
  let amp = 1, norm = 0, c = cells;
  for (let o = 0; o < octaves; o++) {
    const lattice = new Float32Array(c * c);
    for (let i = 0; i < c * c; i++) lattice[i] = hash2(i % c, (i / c) | 0, seed + o * 101);
    const inv = c / size;
    for (let y = 0; y < size; y++) {
      const fy = y * inv, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
      const y0 = (iy % c) * c, y1 = ((iy + 1) % c) * c;
      for (let x = 0; x < size; x++) {
        const fx = x * inv, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
        const x0 = ix % c, x1 = (ix + 1) % c;
        let v = (lattice[y0 + x0] * (1 - sx) + lattice[y0 + x1] * sx) * (1 - sy) + (lattice[y1 + x0] * (1 - sx) + lattice[y1 + x1] * sx) * sy;
        if (ridged) v = 1 - Math.abs(v * 2 - 1);
        out[y * size + x] += v * amp;
      }
    }
    norm += amp; amp *= gain; c *= 2;
    if (c > size) break;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/** Build a tangent-space normal map (RGBA8 DataTexture, tileable) from a height field. */
export function normalMapFromHeight(height, size, strength = 2.0, opts = {}) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x - 1 + size) % size)], r = height[y * size + ((x + 1) % size)];
      const d = height[((y - 1 + size) % size) * size + x], u = height[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (d - u) * strength, nz = 1 / size * 64;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = (nx / len * 0.5 + 0.5) * 255; data[i + 1] = (ny / len * 0.5 + 0.5) * 255; data[i + 2] = (nz / len * 0.5 + 0.5) * 255; data[i + 3] = 255;
    }
  }
  return finishTexture(new THREE.DataTexture(data, size, size, THREE.RGBAFormat), { colorSpace: THREE.NoColorSpace, ...opts });
}

/** RGBA8 DataTexture from a per-texel function fn(u, v, x, y) -> [r, g, b, a] in 0..1. */
export function dataTexture(size, fn, opts = {}) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = fn(x / size, y / size, x, y), i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, c[0] * 255)); data[i + 1] = Math.max(0, Math.min(255, c[1] * 255));
      data[i + 2] = Math.max(0, Math.min(255, c[2] * 255)); data[i + 3] = c.length > 3 ? Math.max(0, Math.min(255, c[3] * 255)) : 255;
    }
  }
  return finishTexture(new THREE.DataTexture(data, size, size, THREE.RGBAFormat), opts);
}

/** Texture drawn with the 2D canvas API: draw(ctx2d, w, h). */
export function canvasTexture(w, h, draw, opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  return finishTexture(new THREE.CanvasTexture(canvas), opts);
}

function finishTexture(tex, { colorSpace = THREE.SRGBColorSpace, repeat = null, wrap = THREE.RepeatWrapping, anisotropy = 8, mipmaps = true } = {}) {
  tex.colorSpace = colorSpace;
  tex.wrapS = tex.wrapT = wrap;
  if (repeat) tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = mipmaps;
  tex.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
