// Coastal fields baked once at load (CPU, ~100 ms):
//
//   field (RGBA16F):  R = delay of the primary swell relative to a plane wave (s)
//                     G,B = gradient of the arrival time (s/m): direction the crests travel, length = 1/speed
//                     A = unused
//   aux   (RGBA8):    R = sun visibility on the water surface (terrain shadows, e.g. behind the headland)
//                     G = "rocky shore" foam potential (steep ground meeting exposed water)
//                     B = sea-bed vegetation mask (dark sea-grass meadows on the sand)
//                     A = exposure to the open sea (0 in the sheltered inlet and lagoon)
//
// The arrival time solves the eikonal equation |grad tau| = 1 / c(depth) with a plane wave entering from
// the open sea (fast sweeping). That is ray-theory wave refraction: crests slow down over the shallows and
// swing parallel to the depth contours, wrap around the headland and funnel into the inlet.
import { swellSpeed } from './waves.js';
import { fbm2, smoothstep, clamp } from '../../core/noise.js';

export function bakeCoast(ctx, spec) {
  const { THREE, world, CONFIG, quality } = ctx;
  const hf = ctx.shared.heightField;
  const sampleH = hf ? hf.sample : world.height;
  const seed = (CONFIG.seed % 100000) + 300;

  const cell = quality.level >= 1 ? 3.0 : 4.0;
  // the sea bed bottoms out ~280 m off the shore; further out the swell is a plane wave and needs no baking
  const X0 = Math.max(world.bounds.x0, -620), Z0 = world.bounds.z0;
  const nx = Math.ceil((260 - X0) / cell) + 1, nz = Math.ceil((world.bounds.z1 - Z0) / cell) + 1;
  const X1 = X0 + (nx - 1) * cell, Z1 = Z0 + (nz - 1) * cell;
  const n = nx * nz;
  const sw = spec.swell;
  const [dx0, dz0] = sw.dir;

  // ---- terrain heights + slowness ------------------------------------------------------------
  const H = new Float32Array(n), slow = new Float32Array(n);
  for (let j = 0, o = 0; j < nz; j++) {
    const z = Z0 + j * cell;
    for (let i = 0; i < nx; i++, o++) {
      const h = sampleH(X0 + i * cell, z);
      H[o] = h;
      slow[o] = cell / swellSpeed(spec, h);
    }
  }

  // ---- arrival time (fast sweeping) -----------------------------------------------------------
  const BIG = 1e9;
  const tau = new Float32Array(n).fill(BIG);
  const fixed = new Uint8Array(n);
  const plane = (i, j) => ((X0 + i * cell) * dx0 + (Z0 + j * cell) * dz0) / sw.c0;
  const fix = (i, j) => { const o = j * nx + i; if (H[o] < -15) { tau[o] = plane(i, j); fixed[o] = 1; } };
  for (let j = 0; j < nz; j++) { fix(0, j); fix(1, j); }
  const jIn = dz0 < 0 ? nz - 1 : 0;   // the lateral edge the swell enters through
  for (let i = 0; i < nx; i++) { fix(i, jIn); fix(i, jIn + (dz0 < 0 ? -1 : 1)); }

  function sweep(iStart, iEnd, di, jStart, jEnd, dj) {
    for (let j = jStart; j !== jEnd; j += dj) {
      const row = j * nx;
      for (let i = iStart; i !== iEnd; i += di) {
        const o = row + i;
        if (fixed[o]) continue;
        const a = Math.min(i > 0 ? tau[o - 1] : BIG, i < nx - 1 ? tau[o + 1] : BIG);
        const b = Math.min(j > 0 ? tau[o - nx] : BIG, j < nz - 1 ? tau[o + nx] : BIG);
        const lo = Math.min(a, b);
        if (lo >= BIG) continue;
        const f = slow[o], d = Math.abs(a - b);
        const u = d >= f ? lo + f : 0.5 * (a + b + Math.sqrt(2 * f * f - d * d));
        if (u < tau[o]) tau[o] = u;
      }
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    sweep(0, nx, 1, 0, nz, 1);
    sweep(0, nx, 1, nz - 1, -1, -1);
    sweep(nx - 1, -1, -1, 0, nz, 1);
    sweep(nx - 1, -1, -1, nz - 1, -1, -1);
  }

  // ---- pack delay + gradient -------------------------------------------------------------------
  const toHalf = THREE.DataUtils.toHalfFloat;
  const fieldData = new Uint16Array(n * 4);
  const delay = new Float32Array(n), gx = new Float32Array(n), gz = new Float32Array(n);
  const gMax = 1 / 0.45;
  for (let j = 0, o = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, o++) {
      const t = tau[o] >= BIG ? plane(i, j) + 200 : tau[o];
      delay[o] = clamp(t - plane(i, j), -20, 400);
      const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
      let ax = (tau[j * nx + i1] - tau[j * nx + i0]) / ((i1 - i0) * cell);
      let az = (tau[j1 * nx + i] - tau[j0 * nx + i]) / ((j1 - j0) * cell);
      if (!(Math.abs(ax) < 10) || !(Math.abs(az) < 10)) { ax = dx0 / sw.c0; az = dz0 / sw.c0; }
      const l = Math.hypot(ax, az);
      if (l > gMax) { ax *= gMax / l; az *= gMax / l; }
      gx[o] = ax; gz[o] = az;
      fieldData[o * 4] = toHalf(delay[o]); fieldData[o * 4 + 1] = toHalf(ax); fieldData[o * 4 + 2] = toHalf(az); fieldData[o * 4 + 3] = toHalf(H[o]);
    }
  }
  const field = new THREE.DataTexture(fieldData, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
  finish(THREE, field);

  // ---- exposure: the inlet channel and the lagoon are sheltered ---------------------------------
  const inlet = world.inlet;
  function exposureAt(x, z) {
    const hw = inlet.halfWidth(x);
    const band = hw < 1.5 ? 0 : 1 - smoothstep(hw + 2, hw + 16, Math.abs(z - inlet.zc(x)));
    return 1 - band * smoothstep(-128, -78, x);
  }

  // ---- sun visibility: sweep a shadow horizon away from the sun ----------------------------------
  // S = height of the shadow volume above each cell; marching one column down-sun the shadow sinks by `drop`.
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
        vis[o] = 1 - smoothstep(-0.6, 1.4, up - Math.max(H[o], 0.1));
      }
    }
  }

  // ---- rocky shore foam potential: steep ground next to exposed water, spread over ~12 m ---------
  let rock = new Float32Array(n);
  for (let j = 1; j < nz - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const o = j * nx + i, h = H[o];
      if (h < -0.6 || h > 5) continue;
      const s = Math.hypot(H[o + 1] - H[o - 1], H[o + nx] - H[o - nx]) / (2 * cell);
      rock[o] = smoothstep(0.2, 0.42, s);
    }
  }
  rock = blur(dilate(rock, nx, nz, 3), nx, nz, 2);

  const auxData = new Uint8Array(n * 4);
  for (let j = 0, o = 0; j < nz; j++) {
    const z = Z0 + j * cell;
    for (let i = 0; i < nx; i++, o++) {
      const x = X0 + i * cell, d = -H[o];
      // sea-grass meadows: patchy, between ~1.6 and 9 m of water, never in the surf
      let grass = 0;
      if (d > 1.2 && d < 11) {
        const nse = fbm2(x / 46, z / 46, 3, seed) + 0.45 * fbm2(x / 13, z / 13, 2, seed + 7);
        grass = smoothstep(0.02, 0.3, nse) * smoothstep(1.4, 2.6, d) * (1 - smoothstep(7, 10.5, d));
      }
      auxData[o * 4] = Math.round(255 * vis[o]);
      auxData[o * 4 + 1] = Math.round(255 * clamp(rock[o], 0, 1));
      auxData[o * 4 + 2] = Math.round(255 * grass);
      auxData[o * 4 + 3] = Math.round(255 * exposureAt(x, z));
    }
  }
  const aux = new THREE.DataTexture(auxData, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  finish(THREE, aux);

  /** Bilinear CPU lookups (for waveHeightAt). Outside the baked area: open sea. */
  function sample(x, z, out) {
    const fx = (x - X0) / cell, fz = (z - Z0) / cell;
    if (fx < 0 || fz < 0 || fx > nx - 1.001 || fz > nz - 1.001) { out.delay = 0; out.h = -22; out.exposure = 1; return out; }
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, o = j * nx + i;
    const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
    out.delay = delay[o] * w00 + delay[o + 1] * w10 + delay[o + nx] * w01 + delay[o + nx + 1] * w11;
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

// separable max filter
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

// separable box blur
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
