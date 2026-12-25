// The sign atlas: one canvas with everything that carries writing or a picture.
// Rects are addressed by name; atlas.r(name) -> [u0, v0, u1, v1] (v0 = bottom).
import * as THREE from 'three';
import { canvasTexture } from '../../core/textures.js';
import { makeRng } from '../../core/noise.js';

const LOGICAL = 2048;
const SANS = '"Arial Narrow", "Liberation Sans Narrow", "Helvetica Neue", Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
const SERIF = 'Georgia, "Times New Roman", "Liberation Serif", "DejaVu Serif", serif';

export function makeAtlas(ctx, names) {
  const { quality } = ctx;
  const size = quality.level >= 1 ? 2048 : 1024;
  const k = size / LOGICAL;
  const rects = {};
  const rng = makeRng(771);
  const PAD = 6;
  let cx = PAD, cy = PAD, rowH = 0;

  const texture = canvasTexture(size, size, (g) => {
    g.clearRect(0, 0, size, size);
    g.scale(k, k);
    const add = (name, w, h, draw) => {
      if (cx + w + PAD > LOGICAL) { cx = PAD; cy += rowH + PAD; rowH = 0; }
      const x = cx, y = cy;
      cx += w + PAD; rowH = Math.max(rowH, h);
      g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip();
      draw(g, w, h);
      g.restore();
      // half-texel inset against bleeding
      const e = 0.75;
      rects[name] = [(x + e) / LOGICAL, 1 - (y + h - e) / LOGICAL, (x + w - e) / LOGICAL, 1 - (y + e) / LOGICAL];
    };
    drawAll(g, add, names, rng);
    if (cy + rowH > LOGICAL) console.warn('[station] sign atlas overflow', cy + rowH);
  }, { colorSpace: THREE.SRGBColorSpace, wrap: THREE.ClampToEdgeWrapping, anisotropy: 8 });

  return { texture, rects, r: (name) => rects[name] || rects.blank };
}

// ---- small drawing helpers ---------------------------------------------------------------------
export function speckle(g, w, h, rng, n, color, maxR = 2.2, alpha = 0.25) {
  g.save(); g.fillStyle = color;
  for (let i = 0; i < n; i++) { g.globalAlpha = alpha * rng(); g.beginPath(); g.arc(rng() * w, rng() * h, 0.4 + rng() * maxR, 0, 7); g.fill(); }
  g.restore();
}
export function streaks(g, w, h, rng, n, color, alpha = 0.12) {
  g.save();
  for (let i = 0; i < n; i++) {
    const x = rng() * w, y0 = rng() * h * 0.6, len = h * (0.2 + rng() * 0.6), ww = 2 + rng() * 10;
    const gr = g.createLinearGradient(0, y0, 0, y0 + len);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = alpha * (0.4 + rng()); g.fillStyle = gr; g.fillRect(x, y0, ww, len);
  }
  g.restore();
}
export function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
export function fitText(g, text, maxW, font, px) {
  let p = px;
  do { g.font = font.replace('$', p); p -= 2; } while (g.measureText(text).width > maxW && p > 8);
}

/** Enamel plate: coloured field, white fillet, white capitals; rust at the fixing holes. */
function enamel(g, w, h, rng, text, { bg = '#17386e', fg = '#f1ede2', px = 0.62, border = true, sub = null } = {}) {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, bg); grd.addColorStop(1, shade(bg, 0.86));
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = fg; g.lineWidth = Math.max(3, h * 0.035); roundRect(g, h * 0.07, h * 0.07, w - h * 0.14, h * 0.86, h * 0.07); g.stroke(); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  fitText(g, text, w * 0.84, `700 $px ${SANS}`, Math.round(h * px));
  g.fillText(text, w / 2, h * (sub ? 0.44 : 0.53));
  if (sub) { g.font = `400 ${Math.round(h * 0.16)}px ${SANS}`; g.fillText(sub, w / 2, h * 0.80); }
  // fixing holes with rust runs, chips along the edges
  for (const [fx, fy] of [[0.035, 0.5], [0.965, 0.5]]) {
    const x = w * fx, y = h * fy;
    const rr = g.createLinearGradient(0, y, 0, y + h * 0.4);
    rr.addColorStop(0, 'rgba(96,48,18,0.55)'); rr.addColorStop(1, 'rgba(96,48,18,0)');
    g.fillStyle = rr; g.fillRect(x - 3, y, 6, h * 0.4);
    g.fillStyle = '#3a2a1c'; g.beginPath(); g.arc(x, y, Math.max(2.5, h * 0.022), 0, 7); g.fill();
  }
  g.fillStyle = '#2a1c12';
  for (let i = 0; i < 14; i++) {
    const e = rng() < 0.5; const x = e ? rng() * w : (rng() < 0.5 ? rng() * 5 : w - rng() * 5), y = e ? (rng() < 0.5 ? rng() * 4 : h - rng() * 4) : rng() * h;
    g.globalAlpha = 0.5 + rng() * 0.4; g.beginPath(); g.ellipse(x, y, 1 + rng() * 5, 1 + rng() * 3, rng() * 3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  speckle(g, w, h, rng, 60, '#000', 1.6, 0.18);
  streaks(g, w, h, rng, 6, 'rgba(20,14,8,0.8)', 0.08);
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Dot-matrix LED text: lines = [{ text, color, x (cells), y (cells), px }]. cell = dot pitch in logical px. */
function ledPanel(g, w, h, lines, cell = 3) {
  g.fillStyle = '#050505'; g.fillRect(0, 0, w, h);
  const cw = Math.floor(w / cell), ch = Math.floor(h / cell);
  // unlit dots
  g.fillStyle = '#16120c';
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) g.fillRect(x * cell + cell * 0.25, y * cell + cell * 0.25, cell * 0.5, cell * 0.5);
  const off = document.createElement('canvas'); off.width = cw; off.height = ch;
  const o = off.getContext('2d', { willReadFrequently: true });
  for (const ln of lines) {
    o.clearRect(0, 0, cw, ch);
    o.fillStyle = '#fff'; o.textBaseline = 'top';
    o.font = `700 ${ln.px || 11}px "DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace`;
    o.textAlign = ln.align || 'left';
    o.fillText(ln.text, ln.x, ln.y);
    const d = o.getImageData(0, 0, cw, ch).data;
    g.fillStyle = ln.color || '#ffb028';
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      if (d[(y * cw + x) * 4 + 3] > 105) { g.beginPath(); g.arc((x + 0.5) * cell, (y + 0.5) * cell, cell * 0.44, 0, 7); g.fill(); }
    }
  }
}

function clockFace(g, w, h, hour, minute, second) {
  g.fillStyle = '#14130f'; g.fillRect(0, 0, w, h);
  const c = w / 2, R = w * 0.485;
  const grd = g.createRadialGradient(c, c, R * 0.1, c, c, R);
  grd.addColorStop(0, '#fff9e6'); grd.addColorStop(0.8, '#f6ecd0'); grd.addColorStop(1, '#d9caa4');
  g.fillStyle = grd; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
  g.strokeStyle = '#111'; g.lineCap = 'butt';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, big = i % 5 === 0;
    g.lineWidth = big ? R * 0.055 : R * 0.016;
    const r0 = R * (big ? 0.72 : 0.85), r1 = R * 0.93;
    g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); g.stroke();
  }
  const hand = (angle, len, wid, tail, color) => {
    g.save(); g.translate(c, c); g.rotate(angle); g.fillStyle = color;
    g.beginPath(); g.moveTo(-wid / 2, tail); g.lineTo(-wid * 0.36, -len); g.lineTo(wid * 0.36, -len); g.lineTo(wid / 2, tail); g.closePath(); g.fill();
    g.restore();
  };
  hand(((hour % 12) + minute / 60) / 12 * Math.PI * 2, R * 0.56, R * 0.085, R * 0.13, '#101010');
  hand((minute + second / 60) / 60 * Math.PI * 2, R * 0.86, R * 0.06, R * 0.13, '#101010');
  g.save(); g.translate(c, c); g.rotate(second / 60 * Math.PI * 2); g.fillStyle = '#b3160f';
  g.fillRect(-R * 0.012, -R * 0.62, R * 0.024, R * 0.84); g.beginPath(); g.arc(0, -R * 0.62, R * 0.065, 0, 7); g.fill(); g.restore();
  g.fillStyle = '#101010'; g.beginPath(); g.arc(c, c, R * 0.05, 0, 7); g.fill();
}

/** A lit window seen from outside at dusk: warm room, curtains / blinds / furniture silhouettes. */
export function litWindow(g, w, h, rng, kind) {
  const grd = g.createRadialGradient(w * 0.5, h * 0.42, 4, w * 0.5, h * 0.5, h * 0.75);
  grd.addColorStop(0, '#ffe3a0'); grd.addColorStop(0.5, '#f0a94e'); grd.addColorStop(1, '#8a4a1a');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  if (kind === 0) {            // living room: back wall, picture, lamp, sheer curtains
    g.fillStyle = 'rgba(120,60,20,0.35)'; g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = 'rgba(70,35,15,0.55)'; g.fillRect(w * 0.56, h * 0.22, w * 0.26, h * 0.2);
    g.fillStyle = '#fff3c8'; g.beginPath(); g.ellipse(w * 0.3, h * 0.46, w * 0.13, h * 0.07, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(60,30,12,0.7)'; g.fillRect(w * 0.29, h * 0.5, w * 0.025, h * 0.2);
    for (const side of [0, 1]) {
      const x0 = side ? w * 0.74 : 0, cwid = w * 0.26;
      for (let i = 0; i < 6; i++) {
        g.fillStyle = `rgba(255,${228 + (i % 2) * 14},${180 + (i % 2) * 30},${0.42 + (i % 2) * 0.16})`;
        g.fillRect(x0 + (i / 6) * cwid, 0, cwid / 6 + 1, h);
      }
    }
  } else if (kind === 1) {     // roller blind half down, plant on the sill
    g.fillStyle = 'rgba(90,46,18,0.4)'; g.fillRect(0, h * 0.55, w, h * 0.45);
    g.fillStyle = '#e9c78a'; g.fillRect(0, 0, w, h * 0.44);
    g.strokeStyle = 'rgba(140,90,40,0.35)'; g.lineWidth = 1.5;
    for (let y = 6; y < h * 0.44; y += 9) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.fillStyle = 'rgba(60,30,12,0.8)'; g.fillRect(0, h * 0.44, w, 4);
    g.fillStyle = 'rgba(30,40,14,0.85)';
    for (let i = 0; i < 9; i++) { g.save(); g.translate(w * 0.7, h * 0.93); g.rotate(-1.1 + i * 0.28); g.beginPath(); g.ellipse(0, -h * 0.13, w * 0.035, h * 0.13, 0, 0, 7); g.fill(); g.restore(); }
    g.fillStyle = 'rgba(70,32,14,0.9)'; g.fillRect(w * 0.62, h * 0.92, w * 0.16, h * 0.08);
  } else if (kind === 2) {     // ticket hall: ceiling lights, notice boards, counter
    g.fillStyle = 'rgba(255,236,190,0.9)'; g.fillRect(0, 0, w, h * 0.5);
    g.fillStyle = '#fffbe8'; g.fillRect(w * 0.12, h * 0.06, w * 0.76, h * 0.035);
    g.fillStyle = 'rgba(96,60,30,0.55)'; g.fillRect(w * 0.1, h * 0.2, w * 0.3, h * 0.22); g.fillRect(w * 0.55, h * 0.18, w * 0.2, h * 0.26);
    g.fillStyle = 'rgba(240,230,200,0.7)'; g.fillRect(w * 0.13, h * 0.22, w * 0.11, h * 0.17); g.fillRect(w * 0.27, h * 0.22, w * 0.1, h * 0.12);
    g.fillStyle = 'rgba(86,44,18,0.75)'; g.fillRect(0, h * 0.6, w, h * 0.4);
    g.fillStyle = 'rgba(40,22,10,0.5)'; g.fillRect(0, h * 0.6, w, h * 0.02);
    g.fillStyle = 'rgba(30,18,10,0.55)'; g.fillRect(w * 0.82, h * 0.3, w * 0.07, h * 0.3);  // a coat stand
  } else {                     // shutters ajar / net curtain: dimmer, cooler
    g.fillStyle = 'rgba(255,240,214,0.55)'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(180,140,90,0.25)'; g.lineWidth = 2;
    for (let x = 5; x < w; x += 11) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 3 * Math.sin(x), h); g.stroke(); }
  }
  // vignette (the reveal shades the edges of the pane)
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(40,16,4,0.45)'); v.addColorStop(0.18, 'rgba(40,16,4,0)'); v.addColorStop(1, 'rgba(40,16,4,0.12)');
  g.fillStyle = v; g.fillRect(0, 0, w, h);
}

export function darkWindow(g, w, h, rng) {
  const grd = g.createLinearGradient(0, 0, w * 0.4, h);
  grd.addColorStop(0, '#27323f'); grd.addColorStop(0.55, '#141b24'); grd.addColorStop(1, '#0b0f14');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(200,205,200,0.10)';
  for (let x = 0; x < w; x += 14) g.fillRect(x, 0, 7, h * 0.94);        // faint net curtain
  g.fillStyle = 'rgba(255,170,90,0.10)'; g.fillRect(0, 0, w, h * 0.5);   // a little warm sky reflection
}

function poster(g, w, h, rng, kind, names) {
  const band = (y0, y1, c) => { g.fillStyle = c; g.fillRect(0, h * y0, w, h * (y1 - y0) + 1); };
  if (kind === 0) {            // Cap Soleil: sun over the sea, palm
    band(0, 0.5, '#f3b23c'); band(0.12, 0.5, '#f08a2a'); band(0.26, 0.5, '#e2602a');
    g.fillStyle = '#fbe9a8'; g.beginPath(); g.arc(w * 0.5, h * 0.44, w * 0.2, 0, 7); g.fill();
    band(0.44, 0.74, '#1d6c86'); band(0.5, 0.74, '#17586f'); band(0.6, 0.74, '#104558');
    g.fillStyle = '#fbe9a8'; for (let i = 0; i < 7; i++) g.fillRect(w * (0.5 - 0.1 + i * 0.008), h * (0.47 + i * 0.035), w * (0.2 - i * 0.016), h * 0.012);
    g.fillStyle = '#e8cf9a'; g.beginPath(); g.moveTo(0, h * 0.74); g.quadraticCurveTo(w * 0.5, h * 0.66, w, h * 0.72); g.lineTo(w, h * 0.8); g.lineTo(0, h * 0.8); g.fill();
    g.strokeStyle = '#1a2a22'; g.lineWidth = w * 0.03; g.beginPath(); g.moveTo(w * 0.2, h * 0.8); g.quadraticCurveTo(w * 0.24, h * 0.5, w * 0.3, h * 0.26); g.stroke();
    g.fillStyle = '#1a2a22';
    for (let i = 0; i < 8; i++) { g.save(); g.translate(w * 0.3, h * 0.26); g.rotate(-2.6 + i * 0.62); g.beginPath(); g.ellipse(w * 0.14, 0, w * 0.16, h * 0.018, 0.25, 0, 7); g.fill(); g.restore(); }
    band(0.8, 1, '#f4ead2');
    g.fillStyle = '#b3261a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, names[1].toUpperCase(), w * 0.86, `700 $px ${SANS}`, h * 0.1); g.fillText(names[1].toUpperCase(), w / 2, h * 0.875);
    g.fillStyle = '#243a48'; g.font = `400 ${h * 0.04}px ${SANS}`; g.fillText('PLAGES \u00b7 SOLEIL \u00b7 BRISE MARINE', w / 2, h * 0.955);
  } else if (kind === 1) {     // Baie des Pins: umbrella pines over a turquoise bay
    band(0, 0.6, '#f6d7a0'); band(0.3, 0.6, '#f2b98a');
    band(0.5, 0.8, '#2b8b93'); band(0.62, 0.8, '#1f737e');
    g.fillStyle = '#b9532c'; g.beginPath(); g.moveTo(0, h * 0.8); g.lineTo(0, h * 0.56); g.quadraticCurveTo(w * 0.3, h * 0.5, w * 0.46, h * 0.68); g.lineTo(w * 0.6, h * 0.8); g.fill();
    for (const [px, py, s] of [[0.2, 0.5, 1], [0.72, 0.46, 1.3], [0.42, 0.56, 0.7]]) {
      g.strokeStyle = '#3a2416'; g.lineWidth = w * 0.022 * s; g.beginPath(); g.moveTo(w * px, h * (py + 0.26 * s)); g.quadraticCurveTo(w * (px + 0.03), h * (py + 0.1), w * px, h * py); g.stroke();
      g.fillStyle = '#254d2a'; g.beginPath(); g.ellipse(w * px, h * (py - 0.02), w * 0.2 * s, h * 0.06 * s, 0, 0, 7); g.fill();
      g.fillStyle = '#1b3b20'; g.beginPath(); g.ellipse(w * (px + 0.03), h * py, w * 0.16 * s, h * 0.035 * s, 0, 0, 7); g.fill();
    }
    band(0.8, 1, '#1d3148');
    g.fillStyle = '#f6e7c4'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, names[0].toUpperCase(), w * 0.86, `700 $px ${SANS}`, h * 0.095); g.fillText(names[0].toUpperCase(), w / 2, h * 0.875);
    g.font = `400 ${h * 0.04}px ${SANS}`; g.fillText('LA C\u00d4TE EN TRAIN', w / 2, h * 0.955);
  } else if (kind === 2) {     // the line: red train on a viaduct at sunset
    const sky = g.createLinearGradient(0, 0, 0, h * 0.7);
    sky.addColorStop(0, '#31406e'); sky.addColorStop(0.5, '#d86a4a'); sky.addColorStop(1, '#f7c56a');
    g.fillStyle = sky; g.fillRect(0, 0, w, h * 0.7);
    g.fillStyle = '#fff0bf'; g.beginPath(); g.arc(w * 0.72, h * 0.56, w * 0.1, 0, 7); g.fill();
    band(0.62, 0.82, '#274f6a');
    g.fillStyle = '#3b2c2a';
    g.fillRect(0, h * 0.50, w, h * 0.03);
    for (let i = 0; i < 4; i++) { g.fillRect(w * (0.08 + i * 0.28), h * 0.52, w * 0.05, h * 0.3); }
    g.fillStyle = '#b8201a'; roundRect(g, w * 0.1, h * 0.43, w * 0.72, h * 0.07, 6); g.fill();
    g.fillStyle = '#ffe9a8'; for (let i = 0; i < 9; i++) g.fillRect(w * (0.14 + i * 0.072), h * 0.447, w * 0.05, h * 0.025);
    band(0.82, 1, '#f4ead2');
    g.fillStyle = '#b3261a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${h * 0.075}px ${SANS}`; g.fillText('LA LIGNE DE LA BRISE', w / 2, h * 0.885);
    g.fillStyle = '#243a48'; g.font = `400 ${h * 0.038}px ${SANS}`; g.fillText(`${names[0]} \u2014 ${names[1]}`, w / 2, h * 0.955);
  } else if (kind === 3) {     // timetable sheet
    g.fillStyle = '#efe9d6'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b3261a'; g.fillRect(0, 0, w, h * 0.09);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${h * 0.05}px ${SANS}`; g.fillText('HORAIRES', w / 2, h * 0.048);
    g.fillStyle = '#222'; g.font = `700 ${h * 0.032}px ${SANS}`; g.textAlign = 'left';
    g.fillText(`${names[0]}  \u2192  ${names[1]}`, w * 0.07, h * 0.13);
    for (let col = 0; col < 3; col++) for (let row = 0; row < 26; row++) {
      const x = w * (0.07 + col * 0.31), y = h * (0.17 + row * 0.03);
      g.fillStyle = row % 2 ? '#e4dcc4' : '#efe9d6'; g.fillRect(x - 2, y - h * 0.012, w * 0.27, h * 0.03);
      g.fillStyle = '#333'; g.fillRect(x, y - 2, w * 0.07, 3.5); g.fillRect(x + w * 0.1, y - 2, w * (0.06 + rng() * 0.08), 3.5);
      if (rng() < 0.3) { g.fillStyle = '#b3261a'; g.fillRect(x + w * 0.22, y - 2, w * 0.03, 3.5); }
    }
  } else {                     // notice: "Avis aux voyageurs"
    g.fillStyle = '#f2ecc4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#222'; g.lineWidth = 4; g.strokeRect(w * 0.05, h * 0.035, w * 0.9, h * 0.93);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${h * 0.085}px ${SERIF}`; g.fillText('AVIS', w / 2, h * 0.12);
    g.font = `400 ${h * 0.042}px ${SERIF}`; g.fillText('aux voyageurs', w / 2, h * 0.19);
    g.fillRect(w * 0.3, h * 0.225, w * 0.4, 2.5);
    for (let row = 0; row < 20; row++) { const y = h * (0.27 + row * 0.031); const l = row % 6 === 5 ? 0.3 + rng() * 0.3 : 0.74 + rng() * 0.06; g.fillStyle = '#3a3a34'; g.fillRect(w * 0.12, y, w * l, 3); }
    g.fillStyle = '#b3261a'; g.font = `700 ${h * 0.04}px ${SANS}`; g.fillText('Ne traversez pas les voies', w / 2, h * 0.925);
  }
  // paper ageing: sun fade and foxing
  const fade = g.createLinearGradient(0, 0, w, h); fade.addColorStop(0, 'rgba(255,240,200,0.16)'); fade.addColorStop(1, 'rgba(70,50,20,0.14)');
  g.fillStyle = fade; g.fillRect(0, 0, w, h);
  speckle(g, w, h, rng, 50, '#5a4020', 2.0, 0.16);
}

function ticketMachine(g, w, h, rng) {
  const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, '#d8d4c8'); grd.addColorStop(1, '#bcb8ac');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1d4f8f'; g.fillRect(0, 0, w, h * 0.13);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${h * 0.07}px ${SANS}`; g.fillText('BILLETS', w / 2, h * 0.068);
  // screen (lit)
  g.fillStyle = '#0c1220'; roundRect(g, w * 0.1, h * 0.17, w * 0.8, h * 0.27, 8); g.fill();
  const sg = g.createLinearGradient(0, h * 0.18, 0, h * 0.43); sg.addColorStop(0, '#8fd0ff'); sg.addColorStop(1, '#3f86d8');
  g.fillStyle = sg; g.fillRect(w * 0.13, h * 0.185, w * 0.74, h * 0.24);
  g.fillStyle = '#ffffff'; g.fillRect(w * 0.17, h * 0.205, w * 0.5, h * 0.022);
  for (let i = 0; i < 4; i++) { g.fillStyle = i === 0 ? '#ffd76a' : '#eaf5ff'; roundRect(g, w * (0.17 + (i % 2) * 0.35), h * (0.25 + Math.floor(i / 2) * 0.08), w * 0.31, h * 0.06, 5); g.fill(); }
  // card reader, keypad, coin slot, tray
  g.fillStyle = '#2a2a2c'; roundRect(g, w * 0.56, h * 0.49, w * 0.32, h * 0.17, 6); g.fill();
  g.fillStyle = '#9aa0a6'; for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) g.fillRect(w * (0.6 + c * 0.085), h * (0.505 + r * 0.037), w * 0.06, h * 0.025);
  g.fillStyle = '#2a2a2c'; roundRect(g, w * 0.12, h * 0.5, w * 0.34, h * 0.06, 5); g.fill();
  g.fillStyle = '#0a0a0a'; g.fillRect(w * 0.16, h * 0.525, w * 0.26, h * 0.012);
  g.fillStyle = '#e8b420'; g.fillRect(w * 0.12, h * 0.6, w * 0.34, h * 0.05);
  g.fillStyle = '#111'; g.font = `700 ${h * 0.028}px ${SANS}`; g.fillText('CARTES', w * 0.29, h * 0.627);
  g.fillStyle = '#141414'; roundRect(g, w * 0.14, h * 0.74, w * 0.72, h * 0.14, 8); g.fill();
  g.fillStyle = '#2c2c2c'; g.fillRect(w * 0.18, h * 0.77, w * 0.64, h * 0.09);
  speckle(g, w, h, rng, 120, '#000', 1.8, 0.15);
  streaks(g, w, h, rng, 8, 'rgba(40,30,20,0.8)', 0.1);
}

function arrowSign(g, w, h, rng, text, { bg = '#17386e', arrow = 0 } = {}) {
  enamel(g, w, h, rng, '', { bg, border: true });
  g.fillStyle = '#f1ede2'; g.textBaseline = 'middle';
  const ax = arrow > 0 ? w - h * 0.6 : h * 0.6;
  if (arrow !== 0) {
    g.save(); g.translate(ax, h / 2); if (arrow < 0) g.scale(-1, 1);
    g.beginPath(); g.moveTo(-h * 0.26, -h * 0.07); g.lineTo(h * 0.04, -h * 0.07); g.lineTo(h * 0.04, -h * 0.2); g.lineTo(h * 0.3, 0); g.lineTo(h * 0.04, h * 0.2); g.lineTo(h * 0.04, h * 0.07); g.lineTo(-h * 0.26, h * 0.07); g.closePath(); g.fill();
    g.restore();
  }
  g.textAlign = 'center';
  const tx = arrow > 0 ? (w - h * 1.0) / 2 + h * 0.1 : arrow < 0 ? (w + h * 1.0) / 2 - h * 0.1 : w / 2;
  fitText(g, text, w - h * (arrow ? 1.5 : 0.5), `700 $px ${SANS}`, Math.round(h * 0.5));
  g.fillText(text, tx, h * 0.53);
}

/** Round clump of leaves with optional flowers, on a transparent background. */
export function foliage(g, w, h, rng, { leaf = [38, 74, 30], flower = null, flowerN = 0, spikes = false, hang = false }) {
  const n = spikes ? 70 : 260;
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng());
    let x = w / 2 + Math.cos(a) * rr * w * 0.44, y = h / 2 + Math.sin(a) * rr * h * (hang ? 0.3 : 0.44);
    if (hang) y = h * 0.22 + rr * Math.abs(Math.sin(a)) * h * 0.2 + Math.pow(rng(), 2.0) * h * 0.6 * (1 - Math.abs(x / w - 0.5) * 1.2);
    const l = 0.55 + rng() * 0.75;
    g.fillStyle = `rgb(${Math.round(leaf[0] * l)},${Math.round(leaf[1] * l)},${Math.round(leaf[2] * l)})`;
    g.save(); g.translate(x, y);
    if (spikes) {
      g.rotate((rng() - 0.5) * 0.7);
      const len = h * (0.25 + rng() * 0.3);
      g.fillRect(-1.6, -len, 3.2, len + h * 0.1);
      if (flower) { g.fillStyle = `rgb(${flower[0] + rng() * 30 | 0},${flower[1] + rng() * 30 | 0},${flower[2] + rng() * 30 | 0})`; g.beginPath(); g.ellipse(0, -len, 4, h * 0.08, 0, 0, 7); g.fill(); }
    } else {
      g.rotate(rng() * Math.PI * 2);
      g.beginPath(); g.ellipse(0, 0, w * (0.035 + rng() * 0.03), w * (0.016 + rng() * 0.014), 0, 0, 7); g.fill();
    }
    g.restore();
  }
  for (let i = 0; i < flowerN; i++) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * 0.95;
    let x = w / 2 + Math.cos(a) * rr * w * 0.42, y = h / 2 + Math.sin(a) * rr * h * (hang ? 0.3 : 0.42);
    if (hang) y = h * 0.2 + rng() * h * 0.62 * (1 - Math.abs(x / w - 0.5) * 1.3);
    const l = 0.7 + rng() * 0.45;
    g.fillStyle = `rgb(${Math.min(255, flower[0] * l) | 0},${Math.min(255, flower[1] * l) | 0},${Math.min(255, flower[2] * l) | 0})`;
    const pr = w * (0.014 + rng() * 0.012);
    for (let p = 0; p < 4; p++) { const pa = p * 1.57 + rng(); g.beginPath(); g.arc(x + Math.cos(pa) * pr * 0.9, y + Math.sin(pa) * pr * 0.9, pr, 0, 7); g.fill(); }
  }
}

export function bikeWheel(g, w, h) {
  const c = w / 2, R = w * 0.485;
  g.strokeStyle = '#191919'; g.lineWidth = w * 0.045; g.beginPath(); g.arc(c, c, R - w * 0.0225, 0, 7); g.stroke();
  g.strokeStyle = '#9c9c98'; g.lineWidth = w * 0.022; g.beginPath(); g.arc(c, c, R - w * 0.058, 0, 7); g.stroke();
  g.strokeStyle = '#b8b8b4'; g.lineWidth = w * 0.011;
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2, b = a + (i % 2 ? 0.5 : -0.5);
    g.beginPath(); g.moveTo(c + Math.cos(b) * w * 0.03, c + Math.sin(b) * w * 0.03); g.lineTo(c + Math.cos(a) * (R - w * 0.06), c + Math.sin(a) * (R - w * 0.06)); g.stroke();
  }
  g.fillStyle = '#555'; g.beginPath(); g.arc(c, c, w * 0.04, 0, 7); g.fill();
}

function flag(g, w, h, rng) {
  // the line's house flag: deep blue with a sun and two wave bands
  g.fillStyle = '#1b4a8c'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f2ede0'; g.fillRect(0, h * 0.62, w, h * 0.1);
  g.fillStyle = '#d8402a'; g.fillRect(0, h * 0.78, w, h * 0.22);
  g.fillStyle = '#f6c544'; g.beginPath(); g.arc(w * 0.3, h * 0.33, h * 0.19, 0, 7); g.fill();
  for (let i = 0; i < 12; i++) { g.save(); g.translate(w * 0.3, h * 0.33); g.rotate(i * Math.PI / 6); g.fillRect(h * 0.23, -h * 0.018, h * 0.09, h * 0.036); g.restore(); }
  const f = g.createLinearGradient(0, 0, w, 0); f.addColorStop(0, 'rgba(0,0,0,0.12)'); f.addColorStop(0.3, 'rgba(255,255,255,0.05)'); f.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = f; g.fillRect(0, 0, w, h);
}

export function manhole(g, w, h) {
  const c = w / 2;
  g.fillStyle = '#2c2a27'; g.beginPath(); g.arc(c, c, w * 0.5, 0, 7); g.fill();
  g.strokeStyle = '#4a4641'; g.lineWidth = w * 0.035; g.beginPath(); g.arc(c, c, w * 0.44, 0, 7); g.stroke();
  g.lineWidth = w * 0.03;
  for (let i = -3; i <= 3; i++) { const y = c + i * w * 0.1, hw = Math.sqrt(Math.max(0, 0.36 * 0.36 - (i * 0.1) ** 2)) * w; g.beginPath(); g.moveTo(c - hw, y); g.lineTo(c + hw, y); g.stroke(); }
}

function drawAll(g, add, names, rng) {
  // 1 px of neutral colour used by plain atlas-mapped geometry
  add('blank', 16, 16, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); });
  add('nameA', 960, 180, (g, w, h) => enamel(g, w, h, rng, names[0].toUpperCase()));
  add('nameB', 960, 180, (g, w, h) => enamel(g, w, h, rng, names[1].toUpperCase()));

  const dest = names[1].toUpperCase(), orig = names[0].toUpperCase();
  add('ledA', 660, 228, (g, w, h) => ledPanel(g, w, h, [
    { text: 'D\u00c9PARTS', x: 3, y: 1, color: '#f4f4ee', px: 12 }, { text: '19:42', x: 217, y: 1, color: '#f4f4ee', px: 12, align: 'right' },
    { text: '19:42 ' + dest, x: 3, y: 19, px: 12 }, { text: 'Voie 1', x: 217, y: 19, px: 12, align: 'right' },
    { text: '      d\u00e9part imminent', x: 3, y: 33, color: '#7fe36a', px: 11 },
    { text: '20:12 ' + dest, x: 3, y: 47, px: 12 }, { text: 'Voie 1', x: 217, y: 47, px: 12, align: 'right' },
    { text: '20:42 ' + dest, x: 3, y: 61, px: 12 }, { text: 'Voie 1', x: 217, y: 61, px: 12, align: 'right' },
  ]));
  add('ledB', 660, 228, (g, w, h) => ledPanel(g, w, h, [
    { text: 'ARRIV\u00c9ES', x: 3, y: 1, color: '#f4f4ee', px: 12 }, { text: '19:43', x: 217, y: 1, color: '#f4f4ee', px: 12, align: 'right' },
    { text: '19:43 ' + orig, x: 3, y: 19, px: 12 }, { text: 'Voie 1', x: 217, y: 19, px: 12, align: 'right' },
    { text: '      \u00e0 quai', x: 3, y: 33, color: '#7fe36a', px: 11 },
    { text: '20:13 ' + orig, x: 3, y: 47, px: 12 }, { text: 'Voie 1', x: 217, y: 47, px: 12, align: 'right' },
    { text: '20:43 ' + orig, x: 3, y: 61, px: 12 }, { text: 'Voie 1', x: 217, y: 61, px: 12, align: 'right' },
  ]));
  add('clockA', 320, 320, (g, w, h) => clockFace(g, w, h, 19, 42, 14));
  add('clockB', 320, 320, (g, w, h) => clockFace(g, w, h, 19, 43, 22));

  for (let i = 0; i < 4; i++) add('win' + i, 176, 264, (g, w, h) => litWindow(g, w, h, rng, i));
  add('winDark', 176, 264, (g, w, h) => darkWindow(g, w, h, rng));
  for (let i = 0; i < 5; i++) add('poster' + i, 224, 320, (g, w, h) => poster(g, w, h, rng, i, names));
  add('ticket', 224, 448, (g, w, h) => ticketMachine(g, w, h, rng));

  add('sortieR', 400, 112, (g, w, h) => arrowSign(g, w, h, rng, 'SORTIE', { arrow: 1 }));
  add('sortieL', 400, 112, (g, w, h) => arrowSign(g, w, h, rng, 'SORTIE', { arrow: -1 }));
  add('billets', 400, 112, (g, w, h) => arrowSign(g, w, h, rng, 'BILLETS'));
  add('attente', 520, 112, (g, w, h) => arrowSign(g, w, h, rng, "SALLE D'ATTENTE"));
  add('buffet', 520, 112, (g, w, h) => enamel(g, w, h, rng, 'BUFFET DE LA GARE', { bg: '#efe6cf', fg: '#7c1f17', px: 0.5 }));
  add('voie1', 128, 128, (g, w, h) => enamel(g, w, h, rng, '1', { px: 0.6, sub: 'VOIE' }));
  add('warn', 448, 160, (g, w, h) => {
    g.fillStyle = '#f1ede2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#b3201a'; g.lineWidth = 10; g.strokeRect(9, 9, w - 18, h - 18);
    g.fillStyle = '#141414'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${h * 0.25}px ${SANS}`; g.fillText('D\u00c9FENSE DE TRAVERSER', w / 2, h * 0.36); g.fillText('LES VOIES', w / 2, h * 0.67);
    speckle(g, w, h, rng, 60, '#3a2a1c', 2.2, 0.3); streaks(g, w, h, rng, 5, 'rgba(90,50,20,0.9)', 0.12);
  });
  add('pVelo', 128, 128, (g, w, h) => enamel(g, w, h, rng, 'P', { px: 0.62, sub: 'V\u00c9LOS' }));
  add('taxi', 256, 96, (g, w, h) => enamel(g, w, h, rng, 'TAXI', { bg: '#e8b420', fg: '#151515', px: 0.6 }));

  add('leaves', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [44, 82, 34] }));
  add('geranium', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [40, 84, 34], flower: [205, 36, 40], flowerN: 46 }));
  add('bougain', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [36, 70, 30], flower: [200, 34, 128], flowerN: 150 }));
  add('lavender', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [86, 104, 70], flower: [120, 86, 170], spikes: true }));
  add('hanging', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [40, 84, 34], flower: [226, 118, 150], flowerN: 70, hang: true }));
  add('wheel', 256, 256, (g, w, h) => bikeWheel(g, w, h));
  add('flag', 288, 180, (g, w, h) => flag(g, w, h, rng));
  add('manhole', 128, 128, (g, w, h) => manhole(g, w, h));
}
