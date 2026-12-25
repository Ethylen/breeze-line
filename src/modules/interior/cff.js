// The Léman route's interior skin: a Swiss regional unit ("Arc lémanique"). Everything here is only used
// when TRAIN.skin.interior is set, so the coast route never runs any of it (its textures, colours and
// random sequences stay exactly as they were).
//
//   SK              the interior palette of the route (null on the coast)
//   makeMoquetteCff blue moquette with lighter flecks (same tile and channel layout as the coast moquette)
//   cffPainters     painters that replace regions of the print atlas: French passenger information, the line
//                   diagram of the RE Lausanne – Genève, newspaper, poster, ticket, headrest covers, cab screens
import * as THREE from 'three';
import { TRAIN } from '../../core/trainspec.js';
import { hash2 } from '../../core/noise.js';

export const SK = (TRAIN.skin && TRAIN.skin.interior) || null;
/** Side of the hero window seat (-1 on the coast). */
export const HERO_SIDE = TRAIN.seatSide > 0 ? 1 : -1;

const srgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/** Seat fabric tints (the moquette texture carries the real colours). */
export const TINT_SECOND = [1.45, 1.45, 1.45];
export function firstTint() {
  // turns the blue weave into the dark first-class cloth; the flecks come out a soft grey
  const a = srgb(SK.seatFabric), b = srgb(SK.firstFabric);
  const lin = (v) => Math.pow(v / 255, 2.2);
  return [0, 1, 2].map((q) => 1.25 * lin(b[q]) / lin(a[q]));
}
/** true if the seat row at z of this car is in the first-class zone. */
export function isFirst(car, z) {
  const f = TRAIN.skin && TRAIN.skin.firstClass;
  return !!(SK && f && f.car === car && z > f.z0 && z < f.z1);
}

// ------------------------------------------------------------------------------------------------
export function makeMoquetteCff(size) {
  const data = new Uint8Array(size * size * 4);
  const COLS = 12, ROWS = 24;
  const cw = size / COLS, ch = size / ROWS;
  const A = srgb(SK.seatFabric), B = srgb(SK.seatFabricAlt), F = srgb(SK.seatPattern);
  const mix = (a, b, t) => a.map((v, q) => v + (b[q] - v) * t);
  const base = [A, mix(A, B, 0.55), B, mix(A, F, 0.12)];
  const fleck = F, fleck2 = mix(F, [214, 226, 240], 0.35), deep = mix(B, [10, 14, 30], 0.45), ground = mix(B, [6, 8, 18], 0.62);
  for (let y = 0; y < size; y++) {
    const j = Math.floor(y / ch);
    const fy = y / ch - j;
    const shift = (j & 1) * 0.5;
    for (let x = 0; x < size; x++) {
      const gx = x / cw + shift;
      const i = ((Math.floor(gx) % COLS) + COLS) % COLS;
      const fx = gx - Math.floor(gx);
      const ex = Math.min(fx, 1 - fx) * cw, ey = Math.min(fy, 1 - fy) * ch;
      const m = Math.min(1, Math.max(0, (ex - 0.9) / 1.6)) * Math.min(1, Math.max(0, (ey - 0.7) / 1.4));
      // flecks: short light dashes in a loose diagonal scatter, a few paler ones, a few deep ones
      const k = (i * 5 + j * 3 + (j & 1) * 2) % 12;
      const h = hash2(i, j, 191);
      let c = base[(i + j * 3 + ((h * 3) | 0)) & 3];
      if (k === 0 && (j % 6) < 2) c = fleck; else if (k === 7 && (j % 8) === 3) c = fleck2; else if (k === 4 && (j % 4) === 1) c = deep; else if (k === 9 && (j % 12) === 6) c = fleck;
      const grain = hash2(x, y, 7) * 0.5 + hash2(x >> 2, y, 8) * 0.5;
      const lum = 0.82 + 0.36 * grain;
      const o = (y * size + x) * 4;
      for (let q = 0; q < 3; q++) data[o + q] = Math.min(255, (ground[q] * (1 - m) + c[q] * m) * lum);
      const dome = Math.sin(Math.PI * fx) * Math.sin(Math.PI * fy);
      data[o + 3] = Math.min(255, 255 * (0.12 + m * (0.5 + 0.22 * dome) + 0.16 * grain));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------------------------------------
const SERIF = 'Georgia, "Times New Roman", "Liberation Serif", serif';
const addMin = (hhmm, m) => { const [h, mi] = hhmm.split(':').map(Number); const t = h * 60 + mi + m; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

/**
 * Painters by atlas region name. Each is called as fn(w, h, T) in the region's design pixel space with
 * T = { g, text, rr, rng, FONT } (the 2D context and the helpers of textures.js).
 */
export function cffPainters(skin) {
  const L = skin.livery || {};
  const RED = L.red || '#d3404c', RED_D = L.redDark || '#a02c46', ARC = L.arc || '#6fa5d8', ARC_D = L.arcDark || '#3c66ad', ARC_L = L.arcLight || '#aed0ea';
  const YEL = SK.handrail, FIRST = SK.firstHeadrest;
  const stops = skin.lineStops && skin.lineStops.length ? skin.lineStops : [skin.origin, skin.destination];
  const dest = skin.destination, origin = skin.origin, dep = skin.departureTime || '19:42';
  const next = stops.length - 1;                                   // the next stop is the terminus
  const arr = addMin(dep, 36), now = addMin(dep, 1);
  const lineName = `${skin.line || 'RE'} ${origin} – ${dest}`;
  const unit = skin.unitNumber || '523 042';

  /** concentric arcs of the livery (the mark of the "Arc lémanique"), centre below the baseline */
  const arcs = (g, cx, cy, r, lw, cols) => {
    g.lineCap = 'round';
    cols.forEach((c, k) => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(cx, cy, r - k * lw * 1.55, Math.PI * 1.14, Math.PI * 1.86); g.stroke(); });
  };
  /** the lake seen from La Côte: sky, Alps with snow, water, far shore, vines in the foreground */
  const lakeView = (g, x, y, w, h, rng, { train = true, sun = 0.74 } = {}) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const hz = y + h * 0.50;
    const sky = g.createLinearGradient(0, y, 0, hz);
    sky.addColorStop(0, '#4d76ae'); sky.addColorStop(0.6, '#a9c3dc'); sky.addColorStop(1, '#f1d9b4');
    g.fillStyle = sky; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,238,200,0.55)'; g.beginPath(); g.arc(x + w * sun, hz - h * 0.30, h * 0.16, 0, Math.PI * 2); g.fill();
    // Alps: two ridges, the far one with snow
    const ridge = (base, amp, col, seed, snow) => {
      const pts = [];
      for (let k = 0; k <= 24; k++) { const u = k / 24; pts.push([x + u * w, base - amp * (0.35 + 0.65 * Math.abs(Math.sin(u * 7.3 + seed) * Math.cos(u * 3.1 + seed * 2.0))) * (0.6 + 0.4 * Math.sin(u * Math.PI))]); }
      g.fillStyle = col; g.beginPath(); g.moveTo(x, hz); pts.forEach((p) => g.lineTo(p[0], p[1])); g.lineTo(x + w, hz); g.fill();
      if (snow) {
        g.fillStyle = snow;
        for (let k = 1; k < pts.length - 1; k++) {
          const p = pts[k]; if (p[1] > base - amp * 0.52) continue;
          g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] - w * 0.028, p[1] + amp * 0.30); g.lineTo(p[0] - w * 0.006, p[1] + amp * 0.2); g.lineTo(p[0] + w * 0.012, p[1] + amp * 0.34); g.lineTo(p[0] + w * 0.03, p[1] + amp * 0.24); g.fill();
        }
      }
    };
    ridge(hz, h * 0.34, '#8ea2c2', 0.6, '#fbf4ea');
    ridge(hz, h * 0.17, '#5f7da3', 2.1, null);
    // water with a band of light, far shore line
    const lake = g.createLinearGradient(0, hz, 0, y + h * 0.80);
    lake.addColorStop(0, '#9fc3d8'); lake.addColorStop(1, '#3f7fa6');
    g.fillStyle = lake; g.fillRect(x, hz, w, h * 0.5);
    g.fillStyle = 'rgba(255,240,205,0.5)';
    for (let k = 0; k < 8; k++) g.fillRect(x + w * sun - w * 0.10 + k * w * 0.009, hz + 3 + k * h * 0.028, w * 0.20 - k * w * 0.018, Math.max(1.5, h * 0.008));
    g.fillStyle = '#44607c'; g.fillRect(x, hz - 1.5, w, 3);
    // a white sail
    g.fillStyle = '#f7f3ea'; g.beginPath(); g.moveTo(x + w * 0.30, hz + h * 0.12); g.lineTo(x + w * 0.30, hz + h * 0.03); g.lineTo(x + w * 0.335, hz + h * 0.12); g.fill();
    // vineyard slope with rows running down to the shore
    g.fillStyle = '#7d9a4c'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * 0.70); g.quadraticCurveTo(x + w * 0.45, y + h * 0.66, x + w, y + h * 0.90); g.lineTo(x + w, y + h); g.fill();
    g.strokeStyle = 'rgba(52,84,38,0.75)'; g.lineWidth = Math.max(1.2, h * 0.012);
    for (let k = 0; k < 16; k++) { const u = k / 15; g.beginPath(); g.moveTo(x + w * (u * 1.25 - 0.2), y + h); g.lineTo(x + w * (u * 0.9 + 0.02), y + h * (0.705 + 0.17 * u * u)); g.stroke(); }
    g.strokeStyle = 'rgba(232,196,104,0.5)'; g.lineWidth = Math.max(1, h * 0.006);
    for (let k = 0; k < 16; k++) { const u = (k + 0.5) / 15; g.beginPath(); g.moveTo(x + w * (u * 1.25 - 0.2), y + h); g.lineTo(x + w * (u * 0.9 + 0.02), y + h * (0.705 + 0.17 * u * u)); g.stroke(); }
    if (train) {
      // the white train with its red front on the shore line
      const ty = y + h * 0.672, th = Math.max(5, h * 0.05), tw = w * 0.42, tx = x + w * 0.08;
      g.fillStyle = '#f6f2ea'; g.beginPath(); g.roundRect(tx, ty, tw, th, th * 0.3); g.fill();
      g.fillStyle = '#3a3044'; g.fillRect(tx + th * 0.6, ty + th * 0.18, tw - th * 1.6, th * 0.34);
      g.fillStyle = RED; g.beginPath(); g.roundRect(tx + tw - th * 0.9, ty, th * 0.9, th, [0, th * 0.45, th * 0.3, 0]); g.fill();
      g.fillStyle = ARC; g.fillRect(tx + tw * 0.12, ty + th * 0.68, tw * 0.5, th * 0.14);
    }
    void rng;
    g.restore();
  };

  return {
    // ---- LED matrix line ----------------------------------------------------------------------
    pis(w, h, { g, FONT }) {
      const COLS = 240, ROWS = 24;
      const small = document.createElement('canvas');
      small.width = COLS; small.height = ROWS;
      const s = small.getContext('2d', { willReadFrequently: true });
      s.fillStyle = '#000'; s.fillRect(0, 0, COLS, ROWS);
      s.fillStyle = '#fff'; s.textBaseline = 'alphabetic';
      s.font = `700 16px ${FONT}`;
      s.fillText(`Prochain arrêt: ${dest}`, 4, 19);
      s.font = `700 15px ${FONT}`; s.textAlign = 'right';
      s.fillText(now, COLS - 3, 19);
      const px = s.getImageData(0, 0, COLS, ROWS).data;
      g.fillStyle = '#050403'; g.fillRect(0, 0, w, h);
      const pw = w / COLS, ph = h / ROWS, r = Math.min(pw, ph) * 0.40;
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        const on = px[(j * COLS + i) * 4] > 110;
        g.fillStyle = on ? '#ffb02a' : '#1c1206';
        g.beginPath(); g.arc((i + 0.5) * pw, (j + 0.5) * ph, r, 0, Math.PI * 2); g.fill();
      }
    },

    // ---- line diagram above the doors: the stops of the RE ---------------------------------------
    route(w, h, { g, text }) {
      g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, w, h);
      g.fillStyle = RED; g.fillRect(0, 0, 138, h);
      text(skin.line || 'RE', 14, 56, 46, '#fff', { weight: 800 });
      text('Arc lémanique', 14, 86, 15.5, '#fff', { weight: 500 });
      const x0 = 190, x1 = w - 58, yl = 40;
      g.strokeStyle = RED; g.lineWidth = 7; g.lineCap = 'butt'; g.beginPath(); g.moveTo(x0, yl); g.lineTo(x1, yl); g.stroke();
      stops.forEach((n, i) => {
        const x = x0 + (x1 - x0) * i / (stops.length - 1), hot = i === next, end = i === 0 || i === stops.length - 1;
        g.fillStyle = hot ? RED : '#fff'; g.strokeStyle = RED; g.lineWidth = 5;
        g.beginPath(); g.arc(x, yl, hot ? 12 : end ? 10 : 7.5, 0, Math.PI * 2); g.fill(); g.stroke();
        text(n, x, i % 2 ? 98 : 78, end ? 19 : 16.5, hot ? RED_D : '#2a2c30', { weight: end ? 700 : 500, align: 'center' });
        if (i % 2) { g.fillStyle = '#9a9ca3'; g.fillRect(x - 0.75, yl + 12, 1.5, 68 - yl); }
      });
    },

    mind(w, h, { g, text }) {
      g.fillStyle = '#eec21a'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#15130c';
      for (let x = -h; x < 130; x += 36) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 18, h); g.lineTo(x + 18 + h, 0); g.lineTo(x + h, 0); g.fill(); }
      for (let x = w - 140; x < w + h; x += 36) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 18, h); g.lineTo(x + 18 + h, 0); g.lineTo(x + h, 0); g.fill(); }
      text('ATTENTION À LA MARCHE  ·  VORSICHT STUFE', w / 2, 37, 25, '#15130c', { weight: 800, align: 'center', spacing: 2 });
    },

    // ---- folded newspaper ------------------------------------------------------------------------
    newspaper(w, h, { g, text, rng }) {
      g.fillStyle = '#e6dfcf'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${90 + rng() * 60},${80 + rng() * 50},${60 + rng() * 40},${0.03 + rng() * 0.04})`; g.fillRect(rng() * w, rng() * h, 2 + rng() * 14, 1 + rng() * 2); }
      text('L’Écho du Léman', w / 2, 62, 52, '#16171a', { weight: 800, align: 'center', font: SERIF });
      g.fillStyle = '#16171a'; g.fillRect(24, 76, w - 48, 3); g.fillRect(24, 100, w - 48, 1);
      text('ÉDITION DU SOIR  ·  LAUSANNE', 26, 95, 13, '#3a3b40', { weight: 600, spacing: 1 });
      text('CHF 3.20', w - 26, 95, 13, '#3a3b40', { weight: 600, align: 'right' });
      text('Sur La Côte, les vendanges', 26, 142, 33, '#16171a', { weight: 700, font: SERIF });
      text('s’annoncent dorées', 26, 180, 33, '#16171a', { weight: 700, font: SERIF });
      const px = 26, py = 200, pw = 300, ph = 200;
      lakeView(g, px, py, pw, ph, rng);
      text('Le vignoble face au lac et aux Alpes, près de Rolle.', px, py + ph + 18, 12, '#55565a', { weight: 500 });
      const col = (cx, cy, cwid, lines) => {
        for (let k = 0; k < lines; k++) {
          const lw = (k % 7 === 6) ? cwid * (0.3 + rng() * 0.5) : cwid * (0.93 + rng() * 0.07);
          g.fillStyle = `rgba(40,41,46,${0.55 + rng() * 0.2})`;
          g.fillRect(cx, cy + k * 9.2, lw, 4.2);
        }
      };
      col(344, 204, 128, 24); col(486, 204, 128, 24);
    },

    // ---- tourism poster --------------------------------------------------------------------------
    poster(w, h, { g, text, rng }) {
      g.fillStyle = '#f4efe2'; g.fillRect(0, 0, w, h);
      lakeView(g, 0, 0, w, h * 0.80, rng, { sun: 0.70 });
      // the Jet d'Eau far away on the water
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2.4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(w * 0.86, h * 0.405); g.quadraticCurveTo(w * 0.862, h * 0.30, w * 0.875, h * 0.405); g.stroke();
      const top = g.createLinearGradient(0, 0, 0, 150);
      top.addColorStop(0, 'rgba(28,52,96,0.78)'); top.addColorStop(1, 'rgba(28,52,96,0)');
      g.fillStyle = top; g.fillRect(0, 0, w, 150);
      text('LÉMAN', w / 2, 76, 66, '#fff8e6', { weight: 800, align: 'center', spacing: 6 });
      text('le lac en train', w / 2, 112, 28, '#fff8e6', { weight: 300, align: 'center' });
      g.fillStyle = RED; g.fillRect(0, h * 0.80, w, 5);
      arcs(g, 58, h - 22, 40, 6, [ARC_D, ARC, ARC_L]);
      text('Arc lémanique', 104, h - 54, 24, '#23324a', { weight: 700 });
      text(`${lineName} · toutes les 30 min`, 104, h - 26, 12.2, '#3d4656', { weight: 500 });
    },

    ticket(w, h, { g, text, rng }) {
      g.fillStyle = '#f3efe4'; g.fillRect(0, 0, w, h);
      g.fillStyle = RED; g.fillRect(0, 0, w, 24);
      text('ARC LÉMANIQUE', 10, 18, 14, '#fff', { weight: 800, spacing: 1 });
      text('BILLET', w - 10, 18, 12, '#fff', { weight: 600, align: 'right', spacing: 1 });
      text(origin, 10, 52, 19, '#1c1d21', { weight: 700 });
      text(`→ ${dest}`, 10, 76, 19, '#1c1d21', { weight: 700 });
      text(`Aller simple · 2e cl. · ${dep}`, 10, 100, 12, '#4a4b50', { weight: 500 });
      g.fillStyle = '#1c1d21';
      for (let k = 0; k < 22; k++) g.fillRect(w - 62 + k * 2.4, 40, rng() > 0.5 ? 1.6 : 0.8, 60);
    },

    cupwrap(w, h, { g, text }) {
      g.fillStyle = '#efe9dd'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#7b4a2c'; g.fillRect(0, 26, w, 70);
      g.fillStyle = 'rgba(40,20,5,0.18)';
      for (let x = 0; x < w; x += 6) g.fillRect(x, 26, 2, 70);
      text('café de la gare', w * 0.25, 69, 23, '#f6ecd9', { weight: 700, align: 'center' });
      text('café de la gare', w * 0.75, 69, 23, '#f6ecd9', { weight: 700, align: 'center' });
    },

    emerg(w, h, { g, text }) {
      g.fillStyle = '#c4161c'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
      text('FREIN D’URGENCE', w / 2, 46, 24, '#fff', { weight: 800, align: 'center' });
      text('NOTBREMSE', w / 2, 76, 22, '#fff', { weight: 700, align: 'center' });
      text('Tirer la poignée · Griff ziehen', w / 2, 104, 14, '#ffdcd8', { weight: 500, align: 'center' });
    },
    staff(w, h, { g, text }) {
      g.fillStyle = '#e9e6de'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#c4161c'; g.beginPath(); g.arc(44, h / 2, 30, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.fillRect(22, h / 2 - 7, 44, 14);
      text('Accès réservé', 88, 42, 22, '#1c1d21', { weight: 700 });
      text('au personnel', 88, 70, 20, '#4a4b50', { weight: 500 });
    },
    logo(w, h, { g, text }) {
      g.fillStyle = '#e9e6e0'; g.fillRect(0, 0, w, h);
      arcs(g, 58, 92, 46, 7, [ARC_D, ARC, ARC_L]);
      text('arc', 116, 56, 26, '#23324a', { weight: 700 });
      text('lémanique', 116, 84, 19, '#23324a', { weight: 400 });
    },
    // the yellow door button of Swiss stock: yellow housing, illuminated green ring
    doorbtn(w, h, { g }) {
      g.fillStyle = '#1a1b1e'; g.fillRect(0, 0, w, h);
      g.fillStyle = YEL; g.beginPath(); g.arc(64, 64, 59, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#35e07a'; g.beginPath(); g.arc(64, 64, 47, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1d2422'; g.beginPath(); g.arc(64, 64, 37, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#eafff2';
      g.beginPath(); g.moveTo(58, 64); g.lineTo(42, 50); g.lineTo(42, 78); g.fill();
      g.beginPath(); g.moveTo(70, 64); g.lineTo(86, 50); g.lineTo(86, 78); g.fill();
      g.fillRect(61, 46, 6, 36);
    },
    cctv(w, h, { g, text }) {
      g.fillStyle = '#f2c20d'; g.beginPath(); g.roundRect(0, 0, w, h, 10); g.fill();
      g.fillStyle = '#15130c'; g.save(); g.translate(60, 52); g.rotate(-0.35); g.fillRect(-34, -14, 62, 28); g.fillRect(28, -8, 12, 16); g.restore();
      g.fillRect(34, 68, 8, 24); g.fillRect(22, 90, 32, 7);
      text('VIDÉO', w / 2 + 20, 118, 19, '#15130c', { weight: 800, align: 'center' });
    },

    // ---- headrest covers: red in second class, yellow in first -----------------------------------
    headcover(w, h, { g, text, rng }) { headcover(g, text, rng, w, h, SK.headrest, 'rgba(255,255,255,0.86)', 'rgba(40,0,10,'); },
    headcover1(w, h, { g, text, rng }) { headcover(g, text, rng, w, h, FIRST, 'rgba(60,44,10,0.85)', 'rgba(90,60,0,'); },

    // ---- passenger information screen (TFT, hung across the aisle) ---------------------------------
    tft(w, h, { g, text }) {
      g.fillStyle = '#0b1830'; g.fillRect(0, 0, w, h);
      g.fillStyle = RED; g.fillRect(0, 0, w, 40);
      text(`${skin.line || 'RE'}  ${dest}`, 14, 29, 23, '#fff', { weight: 700 });
      text(now, w - 14, 29, 23, '#fff', { weight: 600, align: 'right' });
      text('Prochain arrêt', 16, 72, 19, '#a9bfdc', { weight: 500 });
      text(dest, 14, 120, 48, '#ffffff', { weight: 700 });
      text(`Arrivée ${arr}  ·  Terminus`, 16, 146, 15, '#a9bfdc', { weight: 500 });
      // the line with the stops already passed
      const x0 = 20, x1 = w - 20, yl = 170;
      g.strokeStyle = '#3d5a86'; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, yl); g.lineTo(x1, yl); g.stroke();
      stops.forEach((n, i) => {
        const x = x0 + (x1 - x0) * i / (stops.length - 1), hot = i === next;
        g.fillStyle = hot ? '#ffd23d' : '#6f8fbe'; g.beginPath(); g.arc(x, yl, hot ? 8 : 4.5, 0, Math.PI * 2); g.fill();
        if (i === 0 || hot || i === 2 || i === 6) text(n, Math.min(Math.max(x, 44), w - 40), yl + 22, 13, hot ? '#ffd23d' : '#8fa7cb', { weight: hot ? 700 : 500, align: 'center' });
      });
    },
    class1(w, h, { g, text }) {
      g.fillStyle = FIRST; g.beginPath(); g.roundRect(0, 0, w, h, 14); g.fill();
      text('1', w / 2, 100, 104, '#1c1d21', { weight: 800, align: 'center' });
    },
    class2(w, h, { g, text }) {
      g.fillStyle = '#2a2c30'; g.beginPath(); g.roundRect(0, 0, w, h, 14); g.fill();
      text('2', w / 2, 100, 104, '#f1efe9', { weight: 800, align: 'center' });
    },

    // ---- driver's cab ----------------------------------------------------------------------------
    screenL(w, h, { g, text }) {
      cabFrame(g, text, w, h, `TRAIN  ·  ${unit}`, now);
      for (let c = 0; c < 3; c++) {
        const x = 28 + c * 156;
        g.strokeStyle = '#4de08a'; g.lineWidth = 3; g.beginPath(); g.roundRect(x, 62, 146, 46, c === 0 ? [22, 6, 6, 22] : c === 2 ? [6, 22, 22, 6] : 6); g.stroke();
        g.fillStyle = '#4de08a'; for (const dx of [34, 104]) g.fillRect(x + dx, 100, 14, 8);
        text(['A', 'B', 'C'][c], x + 73, 93, 22, '#4de08a', { weight: 600, align: 'center' });
      }
      text('Portes fermées et verrouillées', 28, 140, 17, '#d7e6f2', { weight: 500 });
      const bars = [[`Ligne ${(skin.voltageLabel || '15 kV').split(' ').slice(0, 2).join(' ')}`, 0.94, '#4de08a'], ['Effort traction', 0.58, '#ffc23d'], ['Frein', 0.12, '#5ab4ff'], ['Batterie 36 V', 0.81, '#4de08a']];
      bars.forEach(([label, v, col], k) => {
        const y = 170 + k * 46;
        text(label, 28, y + 15, 16, '#9db2c4', { weight: 500 });
        g.fillStyle = '#12202c'; g.fillRect(190, y, 290, 18);
        g.fillStyle = col; g.fillRect(190, y, 290 * v, 18);
      });
      g.fillStyle = '#12202c'; g.fillRect(0, h - 34, w, 34);
      ['Info', 'Portes', 'Clim', 'Diag', 'Menu'].forEach((s, k) => { g.strokeStyle = '#2d4558'; g.lineWidth = 2; g.strokeRect(8 + k * 100, h - 30, 94, 26); text(s, 55 + k * 100, h - 11, 15, '#9fd0ff', { weight: 500, align: 'center' }); });
    },
    screenR(w, h, { g, text }) {
      cabFrame(g, text, w, h, `HORAIRE  ·  ${skin.line || 'RE'} ${dest}`, now);
      const pick = stops.length >= 9 ? [0, 2, 6, stops.length - 1] : stops.map((_, i) => i).slice(-4);
      const mins = [0, 11, 23, 36];
      const rows = pick.map((si, k) => [stops[si], addMin(dep, mins[Math.min(k, 3)]), k === 0, si === next]);
      g.strokeStyle = '#ffc23d'; g.lineWidth = 4; g.beginPath(); g.moveTo(44, 70); g.lineTo(44, 70 + (rows.length - 1) * 62); g.stroke();
      rows.forEach(([n, t, done, hot], k) => {
        const y = 70 + k * 62;
        g.fillStyle = done ? '#ffc23d' : '#04070b'; g.strokeStyle = '#ffc23d'; g.lineWidth = 4;
        g.beginPath(); g.arc(44, y, 10, 0, Math.PI * 2); g.fill(); g.stroke();
        text(n, 72, y + 8, hot ? 26 : 21, hot ? '#ffffff' : '#9db2c4', { weight: hot ? 700 : 500 });
        text(k === 1 || k === 2 ? `(${t})` : t, w - 24, y + 8, 22, hot ? '#ffffff' : '#9db2c4', { weight: 500, align: 'right' });
      });
      g.fillStyle = '#0d1a26'; g.fillRect(0, h - 70, w, 70);
      text('Prochain arrêt', 20, h - 42, 16, '#9db2c4', { weight: 500 });
      text(dest.toUpperCase(), 20, h - 14, 26, '#ffc23d', { weight: 700 });
      text('+0 min', w - 20, h - 18, 24, '#4de08a', { weight: 600, align: 'right' });
    },
    keypad(w, h, { g, text }) {
      g.fillStyle = '#17181b'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#0c2a18'; g.fillRect(14, 12, w - 28, 44); text(`GSM-R ${unit.replace(/\s/g, '').slice(-5)}`, 22, 42, 20, '#5dff9a', { weight: 500 });
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].forEach((k, i) => { const x = 16 + (i % 3) * 56, y = 68 + Math.floor(i / 3) * 46; g.fillStyle = '#34363b'; g.beginPath(); g.roundRect(x, y, 48, 38, 5); g.fill(); text(k, x + 24, y + 27, 22, '#e9e6de', { weight: 600, align: 'center' }); });
    },
    cabplate(w, h, { g, text }) {
      g.fillStyle = '#b9b7b0'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#2a2c30'; g.lineWidth = 2; g.strokeRect(5, 5, w - 10, h - 10);
      text(`RABe ${unit}`, 14, 40, 27, '#2a2c30', { weight: 800 });
      text(`V max 140 km/h  ·  ${skin.voltageLabel || '15 kV 16,7 Hz'}`, 14, 66, 14.5, '#2a2c30', { weight: 500 });
      text('Ateliers du Léman 2021', 14, 85, 12, '#4a4b50', { weight: 500 });
    },
    // speedometer 0..140 km/h over 270 degrees (same scale as the coast dial, so the needle code is shared);
    // the line speed is 140: no red sector, a yellow marker at the limit
    speedo(w, h, { g, text }) {
      g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#c9c7c0'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#08090b'; g.beginPath(); g.arc(128, 128, 116, 0, Math.PI * 2); g.fill();
      for (let v = 0; v <= 140; v += 5) {
        const a = (225 - 270 * v / 140) * Math.PI / 180, major = v % 20 === 0, c = Math.cos(a), sn = -Math.sin(a);
        g.strokeStyle = '#fff6e2'; g.lineWidth = major ? 4.5 : v % 10 === 0 ? 2.6 : 1.4; g.lineCap = 'butt';
        g.beginPath(); g.moveTo(128 + c * (major ? 90 : 98), 128 + sn * (major ? 90 : 98)); g.lineTo(128 + c * 110, 128 + sn * 110); g.stroke();
        if (major) text(String(v), 128 + c * 71, 128 + sn * 71 + 8, 22, '#fff6e2', { weight: 600, align: 'center' });
      }
      { // limit marker at 140
        const a = (225 - 270) * Math.PI / 180, c = Math.cos(a), sn = -Math.sin(a);
        g.fillStyle = '#ffd23d'; g.beginPath(); g.moveTo(128 + c * 112, 128 + sn * 112); g.lineTo(128 + c * 122 - sn * 6, 128 + sn * 122 + c * 6); g.lineTo(128 + c * 122 + sn * 6, 128 + sn * 122 - c * 6); g.fill();
      }
      text('km/h', 128, 190, 17, '#b9c6d2', { weight: 500, align: 'center' });
      g.fillStyle = '#2a2c30'; g.beginPath(); g.arc(128, 128, 13, 0, Math.PI * 2); g.fill();
    },
  };

  function cabFrame(g, text, w, h, title, clock) {
    g.fillStyle = '#04070b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0d1a26'; g.fillRect(0, 0, w, 34);
    text(title, 12, 24, 18, '#9fd0ff', { weight: 600 });
    text(`${clock}:07`, w - 12, 24, 18, '#9fd0ff', { weight: 500, align: 'right' });
  }
  function headcover(g, text, rng, w, h, cloth, ink, hem) {
    g.fillStyle = cloth; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) { g.fillStyle = `rgba(20,0,8,${0.05 + rng() * 0.06})`; g.fillRect(0, y, w, 1); }
    for (let x = 0; x < w; x += 3) { g.fillStyle = `rgba(255,235,225,${0.03 + rng() * 0.05})`; g.fillRect(x, 0, 1, h); }
    g.fillStyle = `${hem}0.30)`; g.fillRect(0, h - 16, w, 2); g.fillRect(0, h - 10, w, 1);
    // embroidered mark: three arcs and the name, about 13 cm wide
    g.lineCap = 'round';
    [0, 1, 2].forEach((k) => { g.strokeStyle = ink; g.lineWidth = 4.2; g.beginPath(); g.arc(256, 160, 38 - k * 8.5, Math.PI * 1.14, Math.PI * 1.86); g.stroke(); });
    text('arc lémanique', 256, 182, 21, ink, { weight: 600, align: 'center' });
  }
}
