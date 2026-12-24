// Textures of the terrain material. Everything is generated at load (no image files).
//
//  bakeWorldMap()      one float texture over world.bounds, derived from the shared height field:
//                        R, G = terrain slope dh/dx, dh/dz   (per-pixel macro normals, independent of mesh LOD)
//                        B    = sun visibility 0..1          (terrain self-shadowing at the fixed 6.5 deg sun)
//                        A    = concavity, about -1..1       (hollows > 0, crests < 0: moisture, AO, wear)
//  makeDetailTextures() four small tileable textures: generic noise, wind-rippled sand, lumpy/pocked ground, rock.
import { tileableFbm } from '../../core/textures.js';
import { makeRng, smoothstep, clamp } from '../../core/noise.js';

// ------------------------------------------------------------------------------------------------
// World map
// ------------------------------------------------------------------------------------------------

/** Separable box blur (radius in texels) of a w x h float field, edges clamped. */
function boxBlur(src, w, h, radius) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const inv = 1 / (2 * radius + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = src[o] * (radius + 1);
    for (let x = 1; x <= radius; x++) sum += src[o + Math.min(w - 1, x)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = sum * inv;
      sum += src[o + Math.min(w - 1, x + radius + 1)] - src[o + Math.max(0, x - radius)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (radius + 1);
    for (let y = 1; y <= radius; y++) sum += tmp[Math.min(h - 1, y) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum * inv;
      sum += tmp[Math.min(h - 1, y + radius + 1) * w + x] - tmp[Math.max(0, y - radius) * w + x];
    }
  }
  return out;
}

/**
 * Terrain self-shadowing for the fixed sun. Sweeps the height field away from the sun, carrying the height
 * of the shadow volume: H(p) = max(h(p), H(p + towards sun) - step * tan(elevation)).  O(texels).
 * Returns visibility 0 (shadow) .. 1 (lit) with a soft edge.
 */
function sunVisibility(hf, sunDir) {
  const { nx, nz, dx, dz, data } = hf;
  const vis = new Float32Array(nx * nz);
  const horiz = Math.hypot(sunDir.x, sunDir.z);
  const ax = sunDir.x / horiz, az = sunDir.z / horiz, tanE = sunDir.y / horiz;
  // sweep along the axis the sun direction is most aligned with (in texels)
  const xMajor = Math.abs(ax) / dx >= Math.abs(az) / dz;
  const nM = xMajor ? nx : nz, nN = xMajor ? nz : nx;
  const aM = xMajor ? ax : az, aN = xMajor ? az : ax, dM = xMajor ? dx : dz, dN = xMajor ? dz : dx;
  const strideM = xMajor ? 1 : nx, strideN = xMajor ? nx : 1;
  const stepLen = dM / Math.abs(aM);          // horizontal distance of one step along the major axis
  const drop = stepLen * tanE;                // the shadow volume sinks this much per step
  const off = (aN / Math.abs(aM)) * (dM / dN); // minor-axis offset (texels) of the sunward sample
  const dir = aM < 0 ? 1 : -1;                // march away from the sun
  const PENUMBRA = 0.55;                      // metres of shadow depth over which the edge fades
  let prev = new Float32Array(nN), cur = new Float32Array(nN);
  for (let s = 0; s < nM; s++) {
    const m = dir > 0 ? s : nM - 1 - s;
    for (let n = 0; n < nN; n++) {
      const h = data[m * strideM + n * strideN];
      let shadowH = -1e9;
      if (s > 0) {
        const f = n + off;
        if (f >= 0 && f <= nN - 1) {
          const i0 = Math.min(nN - 2, f | 0), t = f - i0;
          shadowH = prev[i0] + (prev[i0 + 1] - prev[i0]) * t - drop;
        }
      }
      cur[n] = h > shadowH ? h : shadowH;
      const depth = shadowH - h;
      vis[m * strideM + n * strideN] = depth <= 0 ? 1 : depth >= PENUMBRA ? 0 : 1 - smoothstep(0, PENUMBRA, depth);
    }
    const t = prev; prev = cur; cur = t;
  }
  return vis;
}

/** 2x2 box downsample of an RGBA float image (odd sizes: the last row/column is clamped). */
function halve(src, w, h) {
  const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1);
  const out = new Float32Array(w2 * h2 * 4);
  for (let y = 0; y < h2; y++) {
    const y0 = Math.min(h - 1, y * 2) * w, y1 = Math.min(h - 1, y * 2 + 1) * w;
    for (let x = 0; x < w2; x++) {
      const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1);
      const a = (y0 + x0) * 4, b = (y0 + x1) * 4, c = (y1 + x0) * 4, d = (y1 + x1) * 4, o = (y * w2 + x) * 4;
      out[o] = (src[a] + src[b] + src[c] + src[d]) * 0.25;
      out[o + 1] = (src[a + 1] + src[b + 1] + src[c + 1] + src[d + 1]) * 0.25;
      out[o + 2] = (src[a + 2] + src[b + 2] + src[c + 2] + src[d + 2]) * 0.25;
      out[o + 3] = (src[a + 3] + src[b + 3] + src[c + 3] + src[d + 3]) * 0.25;
    }
  }
  return { data: out, width: w2, height: h2 };
}

export function bakeWorldMap({ THREE, renderer, hf, CONFIG }) {
  const { nx, nz, dx, dz, data } = hf;
  // (softened: the bake resolution cannot hold the outline of a small dune's shadow, only its presence)
  const vis = boxBlur(sunVisibility(hf, CONFIG.sun.dir), nx, nz, 1);
  // concavity at two scales (about 10 m and 45 m)
  const r1 = Math.max(2, Math.round(10 / dx)), r2 = Math.max(4, Math.round(45 / dx));
  const blurA = boxBlur(data, nx, nz, r1), blurB = boxBlur(data, nx, nz, r2);

  // Slopes come from a lightly smoothed copy of the heights: plain central differences of the 2.4-3.8 m
  // grid show every texel as a facet under the 6.5 degree sun (the dune ridges are close to the grid's limit).
  const smooth = boxBlur(data, nx, nz, 1);
  const rgba = new Float32Array(nx * nz * 4);
  const ix = 0.5 / dx, iz = 0.5 / dz;
  for (let j = 0; j < nz; j++) {
    const jm = Math.max(0, j - 1) * nx, jp = Math.min(nz - 1, j + 1) * nx, jo = j * nx;
    // one-sided differences at the borders need twice the weight
    const wz = (j === 0 || j === nz - 1) ? 2 * iz : iz;
    for (let i = 0; i < nx; i++) {
      const im = Math.max(0, i - 1), ip = Math.min(nx - 1, i + 1), o = (jo + i) * 4, h = data[jo + i];
      const wx = (i === 0 || i === nx - 1) ? 2 * ix : ix;
      rgba[o] = (smooth[jo + ip] - smooth[jo + im]) * wx;
      rgba[o + 1] = (smooth[jp + i] - smooth[jm + i]) * wz;
      rgba[o + 2] = vis[jo + i];
      rgba[o + 3] = clamp(0.6 * (blurA[jo + i] - h) / 1.2 + 0.4 * (blurB[jo + i] - h) / 5.0, -1, 1);
    }
  }

  // mip chain by hand (float textures cannot rely on generateMipmap everywhere)
  const levels = [{ data: rgba, width: nx, height: nz }];
  while (levels.length < 7 && Math.min(levels[levels.length - 1].width, levels[levels.length - 1].height) > 8) {
    const l = levels[levels.length - 1];
    levels.push(halve(l.data, l.width, l.height));
  }
  // 32-bit float needs OES_texture_float_linear for filtering; otherwise convert to half float
  const floatLinear = renderer.extensions.has('OES_texture_float_linear');
  if (!floatLinear) {
    for (const l of levels) {
      const half = new Uint16Array(l.data.length);
      for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(l.data[i]);
      l.data = half;
    }
  }
  const texture = new THREE.DataTexture(levels[0].data, nx, nz, THREE.RGBAFormat, floatLinear ? THREE.FloatType : THREE.HalfFloatType);
  texture.mipmaps = levels;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  /** CPU lookup of the baked sun visibility (bilinear, clamped; 1 outside the detailed world). */
  function sunVisibilityAt(x, z) {
    const fx = (x - hf.x0) / dx, fz = (z - hf.z0) / dz;
    if (fx < 0 || fz < 0 || fx > nx - 1 || fz > nz - 1) return 1;
    const i = Math.min(nx - 2, fx | 0), j = Math.min(nz - 2, fz | 0), tx = fx - i, tz = fz - j, o = j * nx + i;
    return (vis[o] + (vis[o + 1] - vis[o]) * tx) * (1 - tz) + (vis[o + nx] + (vis[o + nx + 1] - vis[o + nx]) * tx) * tz;
  }
  return { texture, sunVisibilityAt };
}

// ------------------------------------------------------------------------------------------------
// Detail textures
// ------------------------------------------------------------------------------------------------

/** Largest |slope| the 8-bit slope channels can hold, in height units per uv unit. */
export const SLOPE_RANGE = { sand: 14, bump: 12, rock: 14 };

/**
 * Pack a tileable height field into RGBA8: RG = slope (dh/du, dh/dv) / range, B = height, A = extra channel.
 * The shader turns RG back into world-space slopes with the tile size and relief height of each use.
 */
function packHeightTexture(THREE, height, size, range, alpha, opts = {}) {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = ((y - 1 + size) % size) * size, yp = ((y + 1) % size) * size, yo = y * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size, o = (yo + x) * 4;
      const su = (height[yo + xp] - height[yo + xm]) * 0.5 * size, sv = (height[yp + x] - height[ym + x]) * 0.5 * size;
      out[o] = clamp(su / range * 0.5 + 0.5, 0, 1) * 255;
      out[o + 1] = clamp(sv / range * 0.5 + 0.5, 0, 1) * 255;
      out[o + 2] = clamp(height[yo + x], 0, 1) * 255;
      out[o + 3] = clamp(alpha ? alpha[yo + x] : 1, 0, 1) * 255;
    }
  }
  return finish(THREE, new THREE.DataTexture(out, size, size, THREE.RGBAFormat), opts);
}

function finish(THREE, tex, { anisotropy = 8 } = {}) {
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** Add `count` soft blobs to a tileable field: fn(rho) gives the contribution at normalised radius rho (0..~2). */
function stampBlobs(field, size, rng, count, rMin, rMax, fn) {
  for (let n = 0; n < count; n++) {
    const cx = rng() * size, cy = rng() * size, r = (rMin + (rMax - rMin) * rng()) * size, amp = 0.55 + 0.45 * rng();
    const stretch = 0.75 + 0.6 * rng(), ang = rng() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
    const ext = Math.ceil(r * 2.2);
    for (let yy = -ext; yy <= ext; yy++) {
      for (let xx = -ext; xx <= ext; xx++) {
        const px = Math.floor(cx) + xx, py = Math.floor(cy) + yy;
        const ddx = px - cx, ddy = py - cy;
        const u = (ddx * ca + ddy * sa) / (r * stretch), v = (-ddx * sa + ddy * ca) / r;
        const rho = Math.hypot(u, v);
        if (rho > 2.2) continue;
        field[((py % size + size) % size) * size + ((px % size + size) % size)] += amp * fn(rho);
      }
    }
  }
}

/** Tileable bilinear 2x upsample of a square field (for the smooth, low-frequency fields: 4x less noise work). */
function upsample2(src, n) {
  const N2 = n * 2, out = new Float32Array(N2 * N2);
  for (let y = 0; y < N2; y++) {
    const fy = (y - 0.5) / 2, y0 = Math.floor(fy), ty = fy - y0, ya = ((y0 + n) % n) * n, yb = ((y0 + 1 + n) % n) * n;
    for (let x = 0; x < N2; x++) {
      const fx = (x - 0.5) / 2, x0 = Math.floor(fx), tx = fx - x0, xa = (x0 + n) % n, xb = (x0 + 1 + n) % n;
      out[y * N2 + x] = (src[ya + xa] * (1 - tx) + src[ya + xb] * tx) * (1 - ty) + (src[yb + xa] * (1 - tx) + src[yb + xb] * tx) * ty;
    }
  }
  return out;
}
const smoothFbm = (size, opts) => upsample2(tileableFbm(size / 2, opts), size / 2);

export function makeDetailTextures({ THREE, quality, anisotropy }) {
  const size = quality.level >= 2 ? 512 : 256;
  const rng = makeRng(90210);
  const opts = { anisotropy };

  // ---- generic noise: R soft fbm, G second fbm, B ridged, A fine grain --------------------------
  const NS = 256;
  const nR = tileableFbm(NS, { cells: 3, octaves: 6, seed: 11 });
  const nG = tileableFbm(NS, { cells: 5, octaves: 6, seed: 23 });
  const nB = tileableFbm(NS, { cells: 4, octaves: 5, seed: 37, ridged: true });
  const nA = tileableFbm(NS, { cells: 24, octaves: 3, seed: 51, gain: 0.7 });
  const noiseData = new Uint8Array(NS * NS * 4);
  // stretch the contrast: fbm of value noise bunches around 0.5
  const stretch = (v, lo, hi) => clamp((v - lo) / (hi - lo), 0, 1) * 255;
  for (let i = 0; i < NS * NS; i++) {
    noiseData[i * 4] = stretch(nR[i], 0.22, 0.78); noiseData[i * 4 + 1] = stretch(nG[i], 0.22, 0.78);
    noiseData[i * 4 + 2] = stretch(nB[i], 0.25, 0.95); noiseData[i * 4 + 3] = stretch(nA[i], 0.2, 0.8);
  }
  const noise = finish(THREE, new THREE.DataTexture(noiseData, NS, NS, THREE.RGBAFormat), opts);

  // ---- wind ripples: crests run along v, the wind blows along +u ---------------------------------
  // (asymmetric profile: long windward slope, short lee slope; a warped phase makes the crests fork and wander)
  const warp = smoothFbm(size, { cells: 3, octaves: 4, seed: 71 });
  const amp = smoothFbm(size, { cells: 4, octaves: 3, seed: 83 });
  const grain = tileableFbm(size, { cells: 48, octaves: 2, seed: 97, gain: 0.6 });
  const ripple = new Float32Array(size * size);
  const PERIODS = 11;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let t = PERIODS * x / size + 2.6 * (warp[i] - 0.5);
      t -= Math.floor(t);
      const prof = t < 0.66 ? 0.5 - 0.5 * Math.cos(Math.PI * t / 0.66) : 0.5 + 0.5 * Math.cos(Math.PI * (t - 0.66) / 0.34);
      ripple[i] = clamp(0.12 + prof * (0.45 + 0.75 * amp[i]) * 0.72 + 0.10 * (grain[i] - 0.5), 0, 1);
    }
  }
  const sand = packHeightTexture(THREE, ripple, size, SLOPE_RANGE.sand, grain, opts);

  // ---- lumpy, pocked ground (trodden dry sand, clods, tufts); A = pebbles / shell debris ---------
  const lump = smoothFbm(size, { cells: 5, octaves: 5, seed: 113 });
  const bump = new Float32Array(size * size);
  for (let i = 0; i < bump.length; i++) bump[i] = 0.5 + 0.55 * (lump[i] - 0.5);
  // footprints / pocks: a dimple with a raised rim
  stampBlobs(bump, size, rng, 70, 0.022, 0.05, (rho) => -0.34 * Math.exp(-rho * rho * 2.4) + 0.12 * Math.exp(-(rho - 1.25) * (rho - 1.25) * 9));
  const pebble = new Float32Array(size * size);
  stampBlobs(pebble, size, rng, 110, 0.006, 0.02, (rho) => 1.6 * (1 - smoothstep(0.55, 1.0, rho)));
  for (let i = 0; i < bump.length; i++) { pebble[i] = clamp(pebble[i], 0, 1); bump[i] += 0.16 * pebble[i]; }
  const ground = packHeightTexture(THREE, bump, size, SLOPE_RANGE.bump, pebble, opts);

  // ---- rock: blocky relief with cracks; A = broad colour variation ----------------------------
  const rA = tileableFbm(size, { cells: 4, octaves: 6, seed: 131, ridged: true });
  const rB = smoothFbm(size, { cells: 3, octaves: 5, seed: 149 });
  const rC = tileableFbm(size, { cells: 6, octaves: 4, seed: 163 });
  const rT = smoothFbm(size, { cells: 2, octaves: 4, seed: 177 });
  const rockH = new Float32Array(size * size);
  for (let i = 0; i < rockH.length; i++) {
    const crack = 1 - smoothstep(0.0, 0.035, Math.abs(rC[i] - 0.5));   // thin fracture lines along a noise iso-contour
    const crack2 = 1 - smoothstep(0.0, 0.02, Math.abs(rB[i] - 0.46));
    rockH[i] = clamp(0.2 + 0.55 * rA[i] + 0.4 * (rB[i] - 0.5) - 0.45 * Math.max(crack, crack2 * 0.7), 0, 1);
  }
  const rock = packHeightTexture(THREE, rockH, size, SLOPE_RANGE.rock, rT, opts);

  return { noise, sand, ground, rock };
}
