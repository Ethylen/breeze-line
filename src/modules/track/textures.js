// Procedural textures for the railway: crushed-stone ballast, cast concrete, ashlar masonry and a
// small atlas of signs. All tileable, generated once at load.
import * as THREE from 'three';
import { tileableFbm, normalMapFromHeight, canvasTexture } from '../../core/textures.js';
import { makeRng, hash2 } from '../../core/noise.js';
import { toSRGB8, smooth } from './util.js';

function rgbaTexture(data, size, colorSpace) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = colorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crushed-stone ballast. One tile covers BALLAST_TILE metres.
 *   map:       rgb = albedo (sRGB), a = height 0..1 (crevices 0, stone tops 1)
 *   normalMap: tangent space
 * Stones are Voronoi cells with a random tilt each, so every stone presents a differently
 * oriented facet to the low sun.
 */
export const BALLAST_TILE = 1.25;
export function makeBallastTextures(size, seed = 7) {
  const rng = makeRng(seed);
  const N2 = size * size, mask = size - 1;             // size is a power of two
  const H = new Float32Array(N2), ID = new Int32Array(N2).fill(-1);
  const pxPerM = size / BALLAST_TILE;
  const count = Math.round(2.6 * (BALLAST_TILE / 0.043) ** 2);   // ~2.6 layers of 30-60 mm stones
  // stone palette (linear albedo): grey granite, dark basalt, pale, brown and rusty pieces
  const palette = [
    [0.31, 0.295, 0.28, 0.36], [0.20, 0.20, 0.21, 0.20], [0.42, 0.40, 0.37, 0.13],
    [0.27, 0.215, 0.165, 0.17], [0.30, 0.185, 0.12, 0.08], [0.14, 0.135, 0.135, 0.06],
  ];
  const col = new Float32Array(count * 3);
  const nx = new Float32Array(7), ny = new Float32Array(7), nr = new Float32Array(7);
  for (let k = 0; k < count; k++) {
    let r = rng(), pi = 0;
    while (pi < palette.length - 1 && r > palette[pi][3]) { r -= palette[pi][3]; pi++; }
    const v = 0.80 + 0.40 * rng();
    col[k * 3] = palette[pi][0] * v; col[k * 3 + 1] = palette[pi][1] * v; col[k * 3 + 2] = palette[pi][2] * v;
    // an irregular convex polygon (4-7 sides) with a two-facet, tilted top
    const cx = rng() * size, cy = rng() * size;
    const rad = (0.015 + 0.017 * rng() * rng() + 0.006 * rng()) * pxPerM;
    const sides = 4 + Math.floor(rng() * 3.6);
    const a0 = rng() * Math.PI * 2;
    for (let i = 0; i < sides; i++) {
      const a = a0 + (i + (rng() - 0.5) * 0.7) * Math.PI * 2 / sides;
      nx[i] = Math.cos(a); ny[i] = Math.sin(a); nr[i] = rad * (0.62 + 0.38 * rng());
    }
    const z0 = rng() * 0.62, thick = 0.16 + 0.22 * rng();
    const slope = thick / (rad * (0.18 + 0.3 * rng()));                 // bevel steepness at the rim
    const ta = rng() * Math.PI * 2, tm = (0.1 + 0.45 * rng()) * thick / rad;
    const t1x = Math.cos(ta) * tm, t1y = Math.sin(ta) * tm;
    const tb = ta + 1.6 + rng() * 2.0, tm2 = (0.2 + 0.6 * rng()) * thick / rad;
    const t2x = Math.cos(tb) * tm2, t2y = Math.sin(tb) * tm2, ridge = thick * (0.1 + 0.5 * rng());
    const R = Math.ceil(rad) + 1, ix = Math.floor(cx), iy = Math.floor(cy);
    for (let oy = -R; oy <= R; oy++) {
      const dy = iy + oy + 0.5 - cy, row = ((iy + oy) & mask) * size;
      for (let ox = -R; ox <= R; ox++) {
        const dx = ix + ox + 0.5 - cx;
        let e = 1e9;
        for (let i = 0; i < sides; i++) { const d = nr[i] - dx * nx[i] - dy * ny[i]; if (d < e) e = d; }
        if (e <= 0) continue;
        const top = Math.min(thick + dx * t1x + dy * t1y, thick + ridge + dx * t2x + dy * t2y);
        const h = z0 + Math.min(e * slope, Math.max(top, thick * 0.35));
        const idx = row + ((ix + ox) & mask);
        if (h > H[idx]) { H[idx] = h; ID[idx] = k; }
      }
    }
  }
  // normalise, then cavity occlusion from a blurred copy (deep gaps between stones go dark)
  let hmax = 0; for (let i = 0; i < N2; i++) if (H[i] > hmax) hmax = H[i];
  for (let i = 0; i < N2; i++) H[i] /= hmax;
  const blur = boxBlurWrap(H, size, Math.max(2, Math.round(size / 150)));
  const grain = tileableFbm(size, { cells: 64, octaves: 3, seed: seed + 11 });
  const data = new Uint8Array(N2 * 4);
  for (let i = 0; i < N2; i++) {
    const k = ID[i], g = grain[i];
    const h = Math.min(1, H[i] + (g - 0.5) * 0.035);
    H[i] = h;
    const cav = Math.min(1, Math.max(0, 0.5 + (h - blur[i]) * 4.2));
    const ao = (0.20 + 0.80 * cav) * (0.45 + 0.55 * smooth(0.02, 0.45, h));
    const sp = 0.84 + 0.32 * g;
    let r = 0.11, gg = 0.10, b = 0.09;                                  // fines at the very bottom
    if (k >= 0) { r = col[k * 3]; gg = col[k * 3 + 1]; b = col[k * 3 + 2]; }
    data[i * 4] = toSRGB8(r * ao * sp); data[i * 4 + 1] = toSRGB8(gg * ao * sp); data[i * 4 + 2] = toSRGB8(b * ao * sp);
    data[i * 4 + 3] = Math.round(h * 255);
  }
  const map = rgbaTexture(data, size, THREE.SRGBColorSpace);
  const normalMap = normalMapFromHeight(H, size, 1.5 * (size / 512), { anisotropy: 8 });
  return { map, normalMap };
}

/** Separable wrap-around box blur (two passes ~ tent filter). */
function boxBlurWrap(src, size, r) {
  const mask = size - 1, n = 2 * r + 1;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < size; y++) {
    const row = y * size; let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + (x & mask)];
    for (let x = 0; x < size; x++) { tmp[row + x] = acc / n; acc += src[row + ((x + r + 1) & mask)] - src[row + ((x - r) & mask)]; }
  }
  for (let x = 0; x < size; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[(y & mask) * size + x];
    for (let y = 0; y < size; y++) { out[y * size + x] = acc / n; acc += tmp[((y + r + 1) & mask) * size + x] - tmp[((y - r) & mask) * size + x]; }
  }
  return out;
}

/** Cast concrete: pale, pitted, slightly mottled. rgb = albedo, a = unused. One tile ~0.9 m. */
export function makeConcreteTexture(size, seed = 23) {
  const big = tileableFbm(size, { cells: 4, octaves: 4, seed });
  const fine = tileableFbm(size, { cells: 48, octaves: 3, seed: seed + 5 });
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = (i / size) | 0;
    const pit = hash2(x, y, seed) > 0.985 ? 0.55 : 1.0;                 // air-bubble pits
    const v = (0.80 + 0.30 * big[i]) * (0.90 + 0.20 * fine[i]) * pit;
    data[i * 4] = toSRGB8(0.47 * v); data[i * 4 + 1] = toSRGB8(0.45 * v); data[i * 4 + 2] = toSRGB8(0.41 * v); data[i * 4 + 3] = 255;
    height[i] = fine[i] * 0.6 + (pit < 1 ? -0.5 : 0);
  }
  return { map: rgbaTexture(data, size, THREE.SRGBColorSpace), normalMap: normalMapFromHeight(height, size, 0.35 * (size / 256), { anisotropy: 4 }) };
}

/**
 * Coursed ashlar masonry (warm limestone). One tile = MASONRY_TILE metres, MASONRY_COURSES courses.
 *   map: rgb albedo, a = 1 on stone / 0 in joints;  normalMap: rock-faced blocks with recessed joints.
 */
export const MASONRY_TILE = 3.2;
export const MASONRY_COURSES = 8;
export function makeMasonryTextures(size, seed = 41) {
  const rng = makeRng(seed);
  const C = MASONRY_COURSES, ch = size / C;
  // block layout per course: joint x positions (in texels), block tone
  const courses = [];
  for (let c = 0; c < C; c++) {
    const xs = []; let x = rng() * size * 0.2;
    while (x < size + size * 0.2) { xs.push(x); x += size * (0.15 + 0.17 * rng()); }
    const blocks = xs.map(() => ({ tone: 0.80 + 0.34 * rng(), warm: rng(), bulge: 0.5 + 0.5 * rng() }));
    courses.push({ xs, blocks, x0: xs[0] });
  }
  const rough = tileableFbm(size, { cells: 12, octaves: 5, seed: seed + 3 });
  const stain = tileableFbm(size, { cells: 3, octaves: 4, seed: seed + 9 });
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const jw = Math.max(1.5, size / 512 * 2.2);   // half joint width in texels
  for (let y = 0; y < size; y++) {
    const c = Math.min(C - 1, Math.floor(y / ch)), cy = y - c * ch;
    const co = courses[c];
    const span = co.xs[co.xs.length - 1] - co.xs[0];     // wrap period is `size`; blocks listed beyond it are ignored
    const dyJ = Math.min(cy, ch - cy);
    for (let x = 0; x < size; x++) {
      // find the block (wrapping): joints at xs[k] (mod size)
      let xx = x - co.x0; xx -= Math.floor(xx / size) * size; xx += co.x0;
      let k = 0; while (k < co.xs.length - 1 && co.xs[k + 1] <= xx && co.xs[k + 1] < co.x0 + size) k++;
      const left = co.xs[k], right = Math.min(co.xs[k + 1] ?? (co.x0 + size), co.x0 + size);
      const dxJ = Math.min(xx - left, right - xx);
      const dj = Math.min(dxJ, dyJ);
      const stone = smooth(jw * 0.6, jw * 1.6, dj);
      const b = co.blocks[k];
      const i = y * size + x;
      const r = rough[i], s = stain[i];
      // rock-faced: pillowed towards the block centre + rough fbm
      const pillow = smooth(0, ch * 0.42, dj);
      height[i] = stone * (0.35 + 0.35 * pillow * b.bulge + 0.55 * r);
      const tone = b.tone * (0.82 + 0.36 * r) * (0.86 + 0.26 * s);
      let cr = 0.46 * tone, cg = (0.405 - 0.03 * b.warm) * tone, cb = (0.315 - 0.055 * b.warm) * tone;
      // mortar: pale grey, slightly recessed and dirty
      const mr = 0.30 * (0.8 + 0.4 * r), mg = 0.285 * (0.8 + 0.4 * r), mbl = 0.26 * (0.8 + 0.4 * r);
      cr = mr + (cr - mr) * stone; cg = mg + (cg - mg) * stone; cb = mbl + (cb - mbl) * stone;
      data[i * 4] = toSRGB8(cr); data[i * 4 + 1] = toSRGB8(cg); data[i * 4 + 2] = toSRGB8(cb); data[i * 4 + 3] = Math.round(stone * 255);
    }
    void span;
  }
  return { map: rgbaTexture(data, size, THREE.SRGBColorSpace), normalMap: normalMapFromHeight(height, size, 0.55 * (size / 512), { anisotropy: 8 }) };
}

/**
 * Sign atlas (512 x 512, sRGB). Regions (u0, v0, u1, v1 with v up) are returned in `rects`.
 * The top-left 32 px block is plain white so untextured geometry can map there.
 */
export function makeSignAtlas() {
  const W = 512, H = 512;
  const rects = {};
  const reg = (name, x, y, w, h) => { rects[name] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]; };
  const tex = canvasTexture(W, H, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    reg('white', 4, 4, 24, 24);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // --- speed boards (white numerals on black, white rim) ---
    const speed = (name, txt, x, y) => {
      g.fillStyle = '#f2f0e8'; g.fillRect(x, y, 128, 128);
      g.fillStyle = '#101010'; g.fillRect(x + 7, y + 7, 114, 114);
      g.fillStyle = '#f4f2ea'; g.font = '700 64px "Helvetica Neue", Arial, sans-serif';
      g.fillText(txt, x + 64, y + 68);
      reg(name, x, y, 128, 128);
    };
    speed('speed100', '100', 40, 0); speed('speed60', '60', 168, 0); speed('speed30', '30', 296, 0);
    // --- kilometre posts: white plate, black figures, small hectometre figure ---
    const km = (name, big, small, x, y) => {
      g.fillStyle = '#ecebe4'; g.fillRect(x, y, 64, 96);
      g.strokeStyle = '#151515'; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, 58, 90);
      g.fillStyle = '#121212'; g.font = '700 34px Arial, sans-serif'; g.fillText(big, x + 32, y + 34);
      g.font = '700 26px Arial, sans-serif'; g.fillText(small, x + 32, y + 72);
      reg(name, x, y, 64, 96);
    };
    const kms = [['27', '8'], ['28', '0'], ['28', '2'], ['28', '4'], ['28', '6'], ['28', '8'], ['29', '0']];
    kms.forEach(([b, s], i) => km('km' + i, b, s, 4 + i * 68, 136));
    // --- signal identification plates (white on black) ---
    const plate = (name, txt, x, y) => {
      g.fillStyle = '#0d0d0d'; g.fillRect(x, y, 96, 40);
      g.strokeStyle = '#e8e6de'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, 92, 36);
      g.fillStyle = '#f0eee6'; g.font = '700 24px Arial, sans-serif'; g.fillText(txt, x + 48, y + 21);
      reg(name, x, y, 96, 40);
    };
    plate('sigA', 'BP 12', 4, 240); plate('sigB', 'CS 21', 104, 240);
    // --- mast number plate (black on white, portrait) ---
    g.fillStyle = '#ecebe4'; g.fillRect(204, 240, 40, 56); g.fillStyle = '#111'; g.font = '700 20px Arial, sans-serif';
    g.fillText('28', 224, 256); g.fillText('14', 224, 280); reg('mastPlate', 204, 240, 40, 56);
    // --- electrical hazard sticker (yellow triangle) + cabinet label ---
    g.fillStyle = '#e9b90c'; g.beginPath(); g.moveTo(284, 242); g.lineTo(316, 296); g.lineTo(252, 296); g.closePath(); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(287, 258); g.lineTo(278, 276); g.lineTo(285, 276); g.lineTo(280, 290); g.lineTo(293, 270); g.lineTo(286, 270); g.closePath(); g.fill();
    reg('hazard', 250, 240, 68, 58);
    g.fillStyle = '#e4e2da'; g.fillRect(324, 240, 96, 40); g.fillStyle = '#222'; g.font = '600 13px Arial, sans-serif';
    g.fillText('SIGNALISATION', 372, 253); g.font = '700 15px Arial, sans-serif'; g.fillText('AR 28-1', 372, 270);
    reg('cabinetLabel', 324, 240, 96, 40);
    // --- whistle board "S" (white on black disc-less plate) ---
    g.fillStyle = '#101010'; g.fillRect(424, 0, 84, 128); g.fillStyle = '#f2f0e8'; g.font = '700 84px Arial, sans-serif'; g.fillText('S', 466, 68);
    reg('whistle', 424, 0, 84, 128);
    // --- cable trough lids: joints every 0.5 m with a lifting recess (tileable strip, grey scale) ---
    const ty = 320;
    g.fillStyle = '#c9c7c0'; g.fillRect(0, ty, 512, 64);
    for (let i = 0; i < 8; i++) {
      const x = i * 64;
      g.fillStyle = `rgba(${90 + (i * 37) % 50},${88 + (i * 37) % 50},${84 + (i * 37) % 50},0.35)`; g.fillRect(x, ty, 64, 64);
      g.fillStyle = '#3a3936'; g.fillRect(x, ty, 2, 64);
      g.fillStyle = '#55534f'; g.fillRect(x + 26, ty + 26, 12, 12);
    }
    reg('trough', 0, ty, 512, 64);
  }, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8, wrap: THREE.ClampToEdgeWrapping });
  return { tex, rects };
}
