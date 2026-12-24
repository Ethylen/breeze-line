// Deterministic noise helpers (CPU side). No dependencies.
// All functions are pure and seeded so every module sees the same world.

export function makeRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer hash -> [0,1)
export function hash2(ix, iy, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

// Gradient noise, range roughly [-1, 1]
const GX = new Float32Array(256), GY = new Float32Array(256);
for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
function gi(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) & 255;
}
export function noise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  seed |= 0;
  const a = gi(ix, iy, seed), b = gi(ix + 1, iy, seed), c = gi(ix, iy + 1, seed), d = gi(ix + 1, iy + 1, seed);
  const n00 = GX[a] * fx + GY[a] * fy;
  const n10 = GX[b] * (fx - 1) + GY[b] * fy;
  const n01 = GX[c] * fx + GY[c] * (fy - 1);
  const n11 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
  const u = fade(fx), v = fade(fy);
  return (n00 + (n10 - n00) * u + ((n01 + (n11 - n01) * u) - (n00 + (n10 - n00) * u)) * v) * 1.4142;
}

// Value noise in [0,1]
export function vnoise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(
    lerp(hash2(ix, iy, seed), hash2(ix + 1, iy, seed), u),
    lerp(hash2(ix, iy + 1, seed), hash2(ix + 1, iy + 1, seed), u), v);
}

// Fractal Brownian motion, range roughly [-1, 1]
export function fbm2(x, y, octaves = 5, seed = 0, lacunarity = 2.03, gain = 0.5) {
  let amp = 0.5, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, y, seed + i * 17);
    norm += amp;
    x = x * lacunarity + 13.7; y = y * lacunarity - 7.3;
    amp *= gain;
  }
  return sum / norm;
}

// Ridged multifractal, range [0, 1]
export function ridged2(x, y, octaves = 5, seed = 0) {
  let amp = 0.5, sum = 0, norm = 0, prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2(x, y, seed + i * 31));
    n *= n;
    sum += n * amp * prev;
    norm += amp;
    prev = n;
    x = x * 2.07 + 5.1; y = y * 2.07 + 9.4;
    amp *= 0.5;
  }
  return sum / norm;
}

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const saturate = (x) => Math.min(1, Math.max(0, x));
export const mix = lerp;
export function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = saturate((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
