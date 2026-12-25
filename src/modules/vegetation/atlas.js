// Painted plant textures (all procedural, drawn once at load with the 2D canvas API).
//
// Every texture is DATA, not colour (NoColorSpace):
//   R = value   (brightness detail of the painted leaves, 0..1; the shader maps it around 1.0)
//   G = accent  (0 = foliage tint, 1 = secondary tint: flowers, seed heads, trunks, frond rachis)
//   B = ao      (1 = outer / lit layer, 0 = deep inside the plant)
//   A = coverage
// so one tile can be tinted per instance (species, season, dryness) without repainting.
import * as THREE from 'three';
import { makeRng } from '../../core/noise.js';

const TAU = Math.PI * 2;
const px = (v, g, ao) => `rgb(${Math.round(Math.max(0, Math.min(1, v)) * 255)},${Math.round(g * 255)},${Math.round(Math.max(0, Math.min(1, ao)) * 255)})`;

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, w, h);
  return [c, g];
}

/** Draw inside one tile with a unit coordinate system: (0,0) bottom-left, (1,1) top-right. */
function inTile(g, x0, y0, w, h, fn) {
  g.save();
  g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  g.translate(x0, y0 + h); g.scale(w, -h);
  fn(g, 1 / w);        // second arg: one texel in tile units
  g.restore();
}

// Alpha level at which leaves are cut out; the shaders (vegCoverage) use the same value.
export const ALPHA_CUT = 0.42;
const MIN_TILE = 8;                                    // smallest tile in the mip chain, texels

// Mip chain for alpha-tested tiles. Plain averaging turns a small tile into one even grey, which an alpha
// test shows either as nothing or as a solid rectangle (dark squares on the horizon). So: every tile is
// filtered on its own (no bleeding from its neighbours), value and occlusion are weighted by coverage
// (the accent is not: thin seed heads and flowers should fade out with distance, not take over), and the alpha of
// each level is rescaled until the same share of the tile passes the cut as in the full-size painting.
//   grow   extra share per level (thin blades and leaflets would look bald if they only kept their area)
//   round  number of leading tiles whose corners are rounded off, more so in the small levels: seen from
//          afar a bush is a heap of these cards and must not show their rectangular outline
function coverageMips(base, w, h, tilesX, tilesY, { grow = 0, round = 0 } = {}) {
  const levels = [{ data: base, width: w, height: h }];
  const cut = ALPHA_CUT * 255;
  const share = (data, lw, tw, th, tx, ty, scale) => {
    let n = 0;
    for (let y = ty * th; y < (ty + 1) * th; y++) for (let x = tx * tw; x < (tx + 1) * tw; x++) if (data[(y * lw + x) * 4 + 3] * scale > cut) n++;
    return n / (tw * th);
  };
  const target = [];
  for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) target.push(share(base, w, w / tilesX, h / tilesY, tx, ty, 1));
  let src = new Float32Array(base), sw = w, sh = h, level = 0;
  while (sw / tilesX / 2 >= MIN_TILE && sh / tilesY / 2 >= MIN_TILE) {
    const dw = sw / 2, dh = sh / 2, dst = new Float32Array(dw * dh * 4);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const o = (y * dw + x) * 4;
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < 4; k++) {
        const i = ((y * 2 + (k >> 1)) * sw + x * 2 + (k & 1)) * 4, wa = src[i + 3] + 0.5;
        r += src[i] * wa; g += src[i + 1]; b += src[i + 2] * wa; a += wa;
      }
      dst[o] = r / a; dst[o + 1] = g / 4; dst[o + 2] = b / a; dst[o + 3] = a / 4 - 0.5;
    }
    const out = new Uint8Array(dst.length), tw = dw / tilesX, th = dh / tilesY;
    level++;
    if (round && level >= 2) {
      const soft = Math.min(1, (level - 1) / 2);
      for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
        if (((x / tw) | 0) + ((y / th) | 0) * tilesX >= round) continue;
        const r = Math.hypot(((x % tw) + 0.5) / tw * 2 - 1, ((y % th) + 0.5) / th * 2 - 1);
        const k = Math.min(1, Math.max(0, (1.02 - r) / 0.3));
        dst[(y * dw + x) * 4 + 3] *= 1 - soft * (1 - k);
      }
    }
    for (let i = 0; i < dst.length; i++) out[i] = Math.round(dst[i]);
    for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
      const want = Math.min(0.8, target[ty * tilesX + tx] * (1 + grow * level));
      let lo = 0.25, hi = 6;
      for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (share(dst, dw, tw, th, tx, ty, mid) < want) lo = mid; else hi = mid; }
      for (let y = ty * th; y < (ty + 1) * th; y++) for (let x = tx * tw; x < (tx + 1) * tw; x++) {
        const i = (y * dw + x) * 4 + 3;
        out[i] = Math.min(255, Math.round(dst[i] * hi));
      }
    }
    levels.push({ data: out, width: dw, height: dh });
    src = dst; sw = dw; sh = dh;
  }
  return levels;
}

// Canvas pixels with zero coverage have no colour. Give them the mean colour of their tile so that
// bilinear filtering and mip-mapping never pull black into the leaf edges.
function finish(canvas, g, tilesX, tilesY, { anisotropy = 4, ...mips } = {}) {
  const w = canvas.width, h = canvas.height;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const tw = w / tilesX, th = h / tilesY;
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      let r = 0, gg = 0, b = 0, n = 0;
      for (let y = ty * th; y < (ty + 1) * th; y++) {
        for (let x = tx * tw; x < (tx + 1) * tw; x++) {
          const i = (y * w + x) * 4;
          if (d[i + 3] > 200) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
        }
      }
      if (!n) continue;
      r /= n; gg /= n; b /= n;
      for (let y = ty * th; y < (ty + 1) * th; y++) {
        for (let x = tx * tw; x < (tx + 1) * tw; x++) {
          const i = (y * w + x) * 4, a = d[i + 3];
          if (a < 255) {
            // partially covered texels: canvas un-premultiplication is lossy at low alpha
            const k = a / 255, kk = k * k;
            d[i] = d[i] * kk + r * (1 - kk); d[i + 1] = d[i + 1] * kk + gg * 0.25 * (1 - kk); d[i + 2] = d[i + 2] * kk + b * (1 - kk);
          }
        }
      }
    }
  }
  // flip rows: canvas is top-down, DataTexture is bottom-up
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(d.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.mipmaps = coverageMips(out, w, h, tilesX, tilesY, mips);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;                        // uploaded above, one by one
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

// ---- brushes ------------------------------------------------------------------------------------
/** A tapered, curved blade from (x0,y0) to (x1,y1) bulging sideways by `bend`, base width w. */
function blade(g, x0, y0, x1, y1, bend, w, style) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1e-6;
  const nx = -dy / l, ny = dx / l;
  const mx = (x0 + x1) / 2 + nx * bend, my = (y0 + y1) / 2 + ny * bend;
  g.fillStyle = style;
  g.beginPath();
  g.moveTo(x0 - nx * w, y0 - ny * w);
  g.quadraticCurveTo(mx - nx * w * 0.75, my - ny * w * 0.75, x1, y1);
  g.quadraticCurveTo(mx + nx * w * 0.75, my + ny * w * 0.75, x0 + nx * w, y0 + ny * w);
  g.closePath(); g.fill();
}
function leaf(g, x, y, len, wid, ang, style) {
  g.fillStyle = style;
  g.beginPath(); g.ellipse(x, y, len, wid, ang, 0, TAU); g.fill();
}
function line(g, x0, y0, x1, y1, w, style) {
  g.strokeStyle = style; g.lineWidth = w; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
}

// ---- foliage card tiles ---------------------------------------------------------------------------
// Each painter fills the unit square, leaving a ~5% transparent margin so tiles do not bleed in the mips.
// Layers are painted back to front: dark occluded leaves first, bright outer leaves last.
const LAYERS = [ { v: [0.16, 0.36], ao: 0.25 }, { v: [0.34, 0.6], ao: 0.6 }, { v: [0.55, 1.0], ao: 1.0 } ];

function paintNeedles(g, t, rng, opts = {}) {
  // dense tufts of long pine needles radiating from twig tips
  const puffs = opts.puffs || 26;
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < puffs; i++) {
      const a = rng() * TAU, r = Math.sqrt(rng()) * (0.36 - L * 0.03);
      const cx = 0.5 + Math.cos(a) * r * 1.05, cy = 0.5 + Math.sin(a) * r * 0.9;
      const n = 26 + (rng() * 18 | 0), len = 0.075 + rng() * 0.05;
      const up = rng() * TAU;                      // tufts point every way
      for (let k = 0; k < n; k++) {
        const b = up + (rng() - 0.5) * 3.6;
        const l = len * (0.6 + rng() * 0.5);
        const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
        line(g, cx, cy, cx + Math.cos(b) * l, cy + Math.sin(b) * l, t * (1.5 + rng() * 1.2), px(v, 0, lay.ao));
      }
      // twig core (dark)
      if (L < 2) leaf(g, cx, cy, 0.016, 0.016, 0, px(0.2, 0, lay.ao * 0.7));
    }
  }
}

function paintBroadleaf(g, t, rng, { leaves = 240, len = 0.045, wid = 0.017, radius = 0.4, flowers = 0, flowerSize = 0.016, lance = false } = {}) {
  // small evergreen leaves in loose sprays: a ragged disc with holes
  const sprays = [];
  for (let i = 0; i < 20; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * radius;
    sprays.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r * 0.92, rng() * TAU]);
  }
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < leaves; i++) {
      const s = sprays[(rng() * sprays.length) | 0];
      const a = s[2] + (rng() - 0.5) * (lance ? 2.6 : 5.0), d = rng() * (lance ? 0.11 : 0.085);
      const x = s[0] + Math.cos(a) * d, y = s[1] + Math.sin(a) * d;
      const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
      leaf(g, x, y, len * (0.7 + rng() * 0.6), wid * (0.7 + rng() * 0.6), a, px(v, 0, lay.ao));
    }
  }
  for (let i = 0; i < flowers; i++) {
    const s = sprays[(rng() * sprays.length) | 0];
    const n = 3 + (rng() * 5 | 0);
    for (let k = 0; k < n; k++) {
      const x = s[0] + (rng() - 0.5) * 0.09, y = s[1] + (rng() - 0.5) * 0.09;
      leaf(g, x, y, flowerSize * (0.8 + rng() * 0.5), flowerSize * (0.7 + rng() * 0.5), rng() * 3, px(0.55 + rng() * 0.45, 1, 1));
    }
  }
}

function paintTamarisk(g, t, rng) {
  // feathery, drooping plumes of tiny scale leaves
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < 20; i++) {
      let x = 0.5 + (rng() - 0.5) * 0.36, y = 0.3 + rng() * 0.3;
      let a = Math.PI / 2 + (rng() - 0.5) * 2.4;
      const droop = (rng() - 0.5) * 0.12, steps = 14 + (rng() * 8 | 0);
      for (let k = 0; k < steps; k++) {
        const nx = x + Math.cos(a) * 0.024, ny = y + Math.sin(a) * 0.024;
        if (nx < 0.06 || nx > 0.94 || ny < 0.06 || ny > 0.94) break;
        const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
        line(g, x, y, nx, ny, t * 1.4, px(v * 0.8, 0, lay.ao));
        // feathery side sprigs
        for (let s = 0; s < 4; s++) {
          const b = a + (rng() < 0.5 ? 1 : -1) * (0.5 + rng() * 0.7), l = 0.02 + rng() * 0.028;
          line(g, nx, ny, nx + Math.cos(b) * l, ny + Math.sin(b) * l, t * (1.6 + rng() * 1.4), px(v, 0, lay.ao));
        }
        x = nx; y = ny; a += droop + (rng() - 0.5) * 0.25;
      }
    }
  }
}

function paintBroom(g, t, rng) {
  // thin green rush-like stems in a fan, loaded with yellow pea flowers
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < 46; i++) {
      const x0 = 0.5 + (rng() - 0.5) * 0.3, y0 = 0.08 + rng() * 0.2;
      const a = Math.PI / 2 + (rng() - 0.5) * 1.7, l = 0.4 + rng() * 0.42;
      const x1 = Math.min(0.94, Math.max(0.06, x0 + Math.cos(a) * l)), y1 = Math.min(0.94, y0 + Math.sin(a) * l);
      const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
      blade(g, x0, y0, x1, y1, (rng() - 0.5) * 0.08, t * 1.5, px(v, 0, lay.ao));
      const nf = L === 0 ? 1 : 4;
      for (let k = 0; k < nf; k++) {
        const f = 0.35 + rng() * 0.65;
        const fx = x0 + (x1 - x0) * f + (rng() - 0.5) * 0.03, fy = y0 + (y1 - y0) * f + (rng() - 0.5) * 0.03;
        leaf(g, fx, fy, 0.013 + rng() * 0.008, 0.01 + rng() * 0.006, rng() * 3, px(0.5 + rng() * 0.5, 1, lay.ao));
      }
    }
  }
}

function paintFan(g, t, rng) {
  // one pleated fan leaf of a dwarf fan palm on its petiole
  const cx = 0.5, cy = 0.3, spread = 2.5 + rng() * 0.5, n = 19, tilt = (rng() - 0.5) * 0.25;
  line(g, 0.5 + tilt * 0.2, 0.05, cx, cy, t * 3.2, px(0.45, 0, 0.6));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      if ((i + pass) % 2) continue;
      const f = i / (n - 1) - 0.5;
      const a = Math.PI / 2 + tilt + f * spread;
      const l = (0.6 - Math.abs(f) * 0.18) * (0.9 + rng() * 0.15);
      const x1 = cx + Math.cos(a) * l, y1 = cy + Math.sin(a) * l;
      const v = 0.42 + rng() * 0.5 + pass * 0.08;
      // each segment: narrow at the hub, widest at ~55%, pointed tip
      const mx = cx + Math.cos(a) * l * 0.55, my = cy + Math.sin(a) * l * 0.55;
      const nx = -Math.sin(a) * 0.03, ny = Math.cos(a) * 0.03;
      g.fillStyle = px(v, 0, 0.55 + pass * 0.45);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(mx + nx, my + ny); g.lineTo(x1, y1); g.lineTo(mx - nx, my - ny); g.closePath(); g.fill();
      line(g, cx, cy, x1, y1, t * 0.9, px(v * 0.7, 0, 0.5));   // pleat shadow
    }
  }
}

// ---- far tree impostor tiles ------------------------------------------------------------------------
// Whole tree painted from the side; the shader lights it with a rounded normal so the painting itself
// carries only texture (clumps, gaps) and occlusion, never a light direction.
function paintCrownBlob(g, t, rng, shape, { dabs = 420, dab = 0.035, needle = false } = {}) {
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < dabs; i++) {
      const p = shape(rng);
      if (!p) continue;
      const [x, y, depth] = p;                      // depth 0 = underside/inside, 1 = top/outside
      const v = (lay.v[0] + (lay.v[1] - lay.v[0]) * rng()) * (0.75 + 0.25 * depth);
      const ao = lay.ao * (0.35 + 0.65 * depth);
      if (needle) {
        const a = rng() * TAU, l = dab * (0.7 + rng() * 0.8);
        for (let k = 0; k < 5; k++) { const b = a + (rng() - 0.5) * 2.4; line(g, x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, t * 2.2, px(v, 0, ao)); }
      } else {
        leaf(g, x, y, dab * (0.6 + rng() * 0.8), dab * (0.45 + rng() * 0.5), rng() * 3, px(v, 0, ao));
      }
    }
  }
}

function paintHillPine(g, t, rng) {
  // umbrella pine: bare leaning trunk, forking limbs, a flat lumpy parasol of needles
  const lean = (rng() - 0.5) * 0.08;
  const trunk = (x0, y0, x1, y1, w) => blade(g, x0, y0, x1, y1, (rng() - 0.5) * 0.03, w, px(0.5 + rng() * 0.2, 1, 0.75));
  trunk(0.5, 0.03, 0.5 + lean, 0.56, 0.022);
  for (let i = 0; i < 5; i++) trunk(0.5 + lean, 0.5 + rng() * 0.06, 0.5 + lean + (i - 2) * 0.13 + (rng() - 0.5) * 0.05, 0.72 + rng() * 0.05, 0.011);
  const pads = [];
  // a shallow dome: the outer pads sit lower and are smaller, so the silhouette is rounded, never a slab
  for (let i = 0; i < 7; i++) { const e = Math.abs(i - 3) / 3; pads.push([0.5 + lean + (i - 3) * 0.1 + (rng() - 0.5) * 0.04, 0.745 + (1 - e * e) * 0.085 + (rng() - 0.5) * 0.025, (0.1 + rng() * 0.035) * (1 - 0.3 * e)]); }
  paintCrownBlob(g, t, rng, (r) => {
    const p = pads[(r() * pads.length) | 0];
    const a = r() * TAU, d = Math.sqrt(r());
    const x = p[0] + Math.cos(a) * d * p[2] * 1.15, y = p[1] + Math.sin(a) * d * p[2] * 0.62;
    if (x < 0.05 || x > 0.95 || y > 0.95) return null;
    return [x, y, Math.min(1, Math.max(0, (y - p[1]) / (p[2] * 0.62) * 0.5 + 0.62))];
  }, { dabs: 520, dab: 0.03, needle: true });
}

function paintHillRound(g, t, rng) {
  // holm oak / Aleppo pine: irregular billowing crown almost down to the ground
  blade(g, 0.5, 0.03, 0.5 + (rng() - 0.5) * 0.05, 0.4, 0.01, 0.022, px(0.4, 1, 0.5));
  const lobes = [];
  for (let i = 0; i < 8; i++) { const a = rng() * TAU, d = Math.sqrt(rng()) * 0.2; lobes.push([0.5 + Math.cos(a) * d * 1.1, 0.56 + Math.sin(a) * d, 0.13 + rng() * 0.07]); }
  paintCrownBlob(g, t, rng, (r) => {
    const p = lobes[(r() * lobes.length) | 0];
    const a = r() * TAU, d = Math.sqrt(r());
    const x = p[0] + Math.cos(a) * d * p[2], y = p[1] + Math.sin(a) * d * p[2];
    if (x < 0.05 || x > 0.95 || y < 0.14 || y > 0.95) return null;
    return [x, y, Math.min(1, Math.max(0, (y - 0.2) / 0.6))];
  }, { dabs: 640, dab: 0.032 });
}

function paintHillCypress(g, t, rng) {
  // Italian cypress: a narrow dark flame
  paintCrownBlob(g, t, rng, (r) => {
    const y = 0.05 + r() * 0.9;
    const f = (y - 0.05) / 0.9;
    const w = 0.085 * Math.pow(Math.sin(Math.PI * Math.min(1, f * 0.82 + 0.16)), 0.8) * (1 - f * 0.55) + 0.006;
    const x = 0.5 + (r() + r() - 1) * w;
    return [x, y, 0.45 + 0.55 * f];
  }, { dabs: 520, dab: 0.022 });
}

function paintHillMaquis(g, t, rng) {
  // a low mound of scrub: several rounded bushes merged together
  const lobes = [];
  // highest in the middle, tapering to low small bushes at both ends: a mound, not a hedge
  for (let i = 0; i < 7; i++) {
    const e = Math.abs(i - 3) / 3, k = 1 - e * e;
    lobes.push([0.17 + (i / 6) * 0.66 + (rng() - 0.5) * 0.05, 0.07 + k * 0.13 + rng() * 0.07, (0.07 + rng() * 0.05) * (0.75 + 0.6 * k)]);
  }
  paintCrownBlob(g, t, rng, (r) => {
    const p = lobes[(r() * lobes.length) | 0];
    const a = r() * Math.PI, d = Math.sqrt(r());
    const x = p[0] + Math.cos(a) * d * p[2] * 1.2, y = p[1] - p[2] * 0.6 + Math.sin(a) * d * p[2] * 1.7;
    if (x < 0.04 || x > 0.96 || y < 0.03 || y > 0.95) return null;
    return [x, y, Math.min(1, Math.max(0, y / 0.45))];
  }, { dabs: 620, dab: 0.03 });
}

/**
 * Foliage atlas, 4 x 4 tiles. Tile index = col + 4 * row (row 0 at the BOTTOM of the texture):
 *   0 needle A   1 needle B   2 maquis A   3 maquis B
 *   4 tamarisk A 5 tamarisk B 6 oleander A 7 oleander B
 *   8 broom A    9 broom B   10 fan palm A 11 fan palm B
 *  12 far pine  13 far round tree  14 far cypress  15 far scrub mound
 */
export function makeFoliageAtlas(size, seed) {
  const [canvas, g] = newCanvas(size, size);
  const rng = makeRng(seed);
  const ts = size / 4;
  const painters = [
    (c, t) => paintNeedles(c, t, rng), (c, t) => paintNeedles(c, t, rng, { puffs: 20 }),
    (c, t) => paintBroadleaf(c, t, rng), (c, t) => paintBroadleaf(c, t, rng, { leaves: 200, radius: 0.36 }),
    (c, t) => paintTamarisk(c, t, rng), (c, t) => paintTamarisk(c, t, rng),
    (c, t) => paintBroadleaf(c, t, rng, { leaves: 150, len: 0.07, wid: 0.014, lance: true, flowers: 9, flowerSize: 0.02 }),
    (c, t) => paintBroadleaf(c, t, rng, { leaves: 150, len: 0.07, wid: 0.014, lance: true, flowers: 14, flowerSize: 0.02 }),
    (c, t) => paintBroom(c, t, rng), (c, t) => paintBroom(c, t, rng),
    (c, t) => paintFan(c, t, rng), (c, t) => paintFan(c, t, rng),
    (c, t) => paintHillPine(c, t, rng), (c, t) => paintHillRound(c, t, rng), (c, t) => paintHillCypress(c, t, rng), (c, t) => paintHillMaquis(c, t, rng),
  ];
  painters.forEach((paint, i) => {
    const col = i % 4, row = (i / 4) | 0;
    inTile(g, col * ts, size - (row + 1) * ts, ts, ts, paint);
  });
  return finish(canvas, g, 4, 4, { round: 12 });
}

// ---- grass tufts ------------------------------------------------------------------------------------
function paintMarram(g, t, rng) {
  // a tussock of long arching leaves, a few stiff flowering stalks with pale seed heads
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    const n = L === 0 ? 46 : 38;
    for (let i = 0; i < n; i++) {
      const x0 = 0.5 + (rng() + rng() - 1) * 0.2, a = (rng() + rng() - 1) * 0.95;
      const l = 0.42 + rng() * 0.5;
      const x1 = Math.min(0.96, Math.max(0.04, x0 + Math.sin(a) * l * 0.82)), y1 = Math.min(0.95, Math.cos(a) * l + 0.02);
      const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
      blade(g, x0, -0.02, x1, y1, -Math.sign(a) * (0.03 + rng() * 0.1), t * (1.6 + rng() * 1.5), px(v, 0, lay.ao));
    }
  }
  for (let i = 0; i < 6; i++) {
    const x0 = 0.5 + (rng() - 0.5) * 0.24, a = (rng() - 0.5) * 0.36, l = 0.74 + rng() * 0.2;
    const x1 = x0 + Math.sin(a) * l, y1 = Math.min(0.955, Math.cos(a) * l);
    line(g, x0, 0, x1, y1, t * 1.5, px(0.75, 0.6, 1));
    leaf(g, x1 - Math.sin(a) * 0.07, y1 - 0.07, 0.085, 0.014, Math.PI / 2 - a, px(0.8 + rng() * 0.2, 1, 1));
  }
}

function paintMeadow(g, t, rng) {
  // a strip of mixed fine grasses, uneven height, some with nodding seed tips
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < 70; i++) {
      const x0 = 0.06 + rng() * 0.88, a = (rng() + rng() - 1) * 0.55;
      const l = (0.3 + rng() * 0.5) * (0.75 + 0.25 * Math.sin(x0 * 9 + L));
      const x1 = Math.min(0.96, Math.max(0.04, x0 + Math.sin(a) * l)), y1 = Math.min(0.95, Math.cos(a) * l);
      const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
      blade(g, x0, -0.02, x1, y1, -Math.sign(a) * rng() * 0.06, t * (1.4 + rng() * 1.3), px(v, 0, lay.ao));
      if (L > 0 && rng() < 0.22) leaf(g, x1, y1 - 0.02, 0.035, 0.009, Math.PI / 2 - a, px(0.85, 1, 1));
    }
  }
}

function paintReeds(g, t, rng) {
  // common reed: tall canes with long alternate leaves streaming one way, feathery plumes on top
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < 9; i++) {
      const x0 = 0.1 + rng() * 0.8, lean = (rng() - 0.5) * 0.1, top = 0.62 + rng() * 0.26;
      const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
      const x1 = x0 + lean;
      blade(g, x0, -0.02, x1, top, lean * 0.3, t * 1.7, px(v * 0.9, 0, lay.ao));
      const leaves = 5 + (rng() * 3 | 0);
      for (let k = 0; k < leaves; k++) {
        const f = 0.2 + (k / leaves) * 0.72, lx = x0 + lean * f, ly = top * f;
        const dir = (k % 2 ? 1 : -1) * (0.35 + rng() * 0.5), ll = 0.12 + rng() * 0.12;
        const ex = Math.min(0.96, Math.max(0.04, lx + Math.sin(dir) * ll + 0.03)), ey = Math.min(0.95, ly + Math.cos(dir) * ll * 0.9);
        blade(g, lx, ly, ex, ey, -Math.sign(dir) * 0.035, t * (2.2 + rng()), px(v + (rng() - 0.5) * 0.15, 0, lay.ao));
      }
      if (L > 0) {
        // plume
        for (let k = 0; k < 22; k++) {
          const py = top + rng() * 0.11, a = (rng() - 0.3) * 1.2, l = 0.02 + rng() * 0.05;
          line(g, x1 + (py - top) * 0.25, py, Math.min(0.96, x1 + (py - top) * 0.25 + Math.sin(a) * l), Math.min(0.96, py + Math.cos(a) * l * 0.6), t * 1.8, px(0.55 + rng() * 0.45, 1, 1));
        }
      }
    }
  }
}

function paintFlowers(g, t, rng) {
  // sparse meadow grass with flower heads on thin stalks
  for (let L = 0; L < 2; L++) {
    const lay = LAYERS[L + 1];
    for (let i = 0; i < 46; i++) {
      const x0 = 0.08 + rng() * 0.84, a = (rng() + rng() - 1) * 0.5, l = 0.25 + rng() * 0.4;
      blade(g, x0, -0.02, Math.min(0.95, Math.max(0.05, x0 + Math.sin(a) * l)), Math.cos(a) * l, (rng() - 0.5) * 0.05, t * (1.4 + rng()), px(lay.v[0] + (lay.v[1] - lay.v[0]) * rng(), 0, lay.ao));
    }
  }
  for (let i = 0; i < 15; i++) {
    const x0 = 0.1 + rng() * 0.8, a = (rng() - 0.5) * 0.4, l = 0.4 + rng() * 0.45;
    const x1 = Math.min(0.92, Math.max(0.08, x0 + Math.sin(a) * l)), y1 = Math.min(0.9, Math.cos(a) * l);
    line(g, x0, 0, x1, y1, t * 1.2, px(0.6, 0, 1));
    const r = 0.03 + rng() * 0.022;
    for (let k = 0; k < 6; k++) { const b = k / 6 * TAU + rng(); leaf(g, x1 + Math.cos(b) * r * 0.55, y1 + Math.sin(b) * r * 0.5, r * 0.62, r * 0.42, b, px(0.7 + rng() * 0.3, 1, 1)); }
    leaf(g, x1, y1, r * 0.3, r * 0.3, 0, px(0.25, 0.6, 1));
  }
}

/** Ground-cover atlas, 4 x 1 tiles: 0 marram tussock, 1 meadow grass, 2 reeds, 3 wildflowers. */
export function makeGrassAtlas(tile, seed) {
  const [canvas, g] = newCanvas(tile * 4, tile);
  const rng = makeRng(seed);
  [paintMarram, paintMeadow, paintReeds, paintFlowers].forEach((paint, i) => inTile(g, i * tile, 0, tile, tile, (c, t) => paint(c, t, rng)));
  return finish(canvas, g, 4, 1, { grow: 0.16 });
}

// ---- palm frond ---------------------------------------------------------------------------------------
/**
 * One pinnate frond, base at v = 0 (bottom of the texture), tip at v = 1, rachis along u = 0.5.
 * Leaflets are individually painted, with gaps, sweeping forward and shortening to a point at the tip.
 */
export function makeFrondTexture(w, h, seed) {
  const [canvas, g] = newCanvas(w, h);
  const rng = makeRng(seed);
  inTile(g, 0, 0, w, h, (c) => {
    const tx = 1 / w, ty = 1 / h;
    const pairs = 36;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < pairs; i++) {
        const f = (i + 0.5) / pairs;                         // position along the rachis
        const y0 = 0.07 + f * 0.9;
        const span = 0.47 * Math.pow(Math.sin(Math.PI * Math.min(1, f * 0.9 + 0.07)), 0.55) * (1 - 0.35 * f * f);
        for (const side of [-1, 1]) {
          if ((i + (side > 0 ? 1 : 0) + pass) % 2) continue;  // alternate leaflets between the two passes
          const sweep = (0.05 + 0.05 * f) * (0.8 + rng() * 0.5);   // forward sweep, in v units
          if (rng() < 0.05) continue;                         // a few leaflets are torn off
          const sp = span * (0.68 + rng() * 0.38);            // ragged outline, never a smooth blade
          const x1 = 0.5 + side * sp, y1 = Math.min(0.985, y0 + sweep + (rng() - 0.5) * 0.012);
          const v = pass === 0 ? 0.3 + rng() * 0.25 : 0.55 + rng() * 0.45;
          const wl = (0.0040 + rng() * 0.0018) * (1 - 0.35 * f);   // narrow: sky shows between the leaflets    // leaflet half width, in v units
          c.fillStyle = px(v, 0, pass === 0 ? 0.55 : 1);
          c.beginPath();
          c.moveTo(0.5, y0 - wl); c.quadraticCurveTo(0.5 + side * sp * 0.55, y0 + sweep * 0.45 - wl * 1.3, x1, y1);
          c.quadraticCurveTo(0.5 + side * sp * 0.5, y0 + sweep * 0.55 + wl * 1.5, 0.5, y0 + wl);
          c.closePath(); c.fill();
          // midrib highlight
          c.strokeStyle = px(Math.min(1, v + 0.18), 0.15, 1); c.lineWidth = ty * 0.8;
          c.beginPath(); c.moveTo(0.5, y0); c.quadraticCurveTo(0.5 + side * sp * 0.52, y0 + sweep * 0.5, x1, y1); c.stroke();
        }
      }
    }
    // rachis: thick woody petiole at the base, thinning to the tip
    c.fillStyle = px(0.8, 1, 1);
    c.beginPath(); c.moveTo(0.5 - tx * 5.5, 0); c.lineTo(0.5 - tx * 0.6, 0.985); c.lineTo(0.5 + tx * 0.6, 0.985); c.lineTo(0.5 + tx * 5.5, 0); c.closePath(); c.fill();
  });
  const tex = finish(canvas, g, 1, 1, { anisotropy: 8, grow: 0.14 });
  return tex;
}

// building blocks for the atlases of other routes (vegetation/leman/atlas.js)
export { newCanvas, inTile, finish, blade, leaf, line, px, LAYERS, paintBroadleaf, paintHillRound, paintHillCypress, paintHillMaquis, paintCrownBlob, paintReeds, paintMarram };
