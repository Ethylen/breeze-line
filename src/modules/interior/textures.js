// Procedural textures of the interior: the seat moquette (tileable RGBA: colour + pile height) and
// one canvas atlas with every printed / glowing graphic (signage, displays, newspaper, cab screens).
import * as THREE from 'three';
import { hash2 } from '../../core/noise.js';
import { makeMoquetteCff } from './cff.js';

// ------------------------------------------------------------------------------------------------
// Moquette: short woven dashes in an offset brick layout, accent colours running in diagonals.
// RGB = sRGB colour, A = pile height (used for bump). One tile covers MOQUETTE_TILE metres.
// ------------------------------------------------------------------------------------------------
export const MOQUETTE_TILE = 0.15;

export function makeMoquette(size, skin = null) {
  if (skin) return makeMoquetteCff(size);            // Léman route: its own weave (cff.js)
  const data = new Uint8Array(size * size * 4);
  const COLS = 12, ROWS = 24;                     // dashes per tile
  const cw = size / COLS, ch = size / ROWS;
  // palette (sRGB 0..255): deep petrol base tones + turquoise, sand and coral accents
  const base = [[36, 82, 102], [42, 94, 116], [31, 72, 90], [47, 102, 122]];
  const turquoise = [50, 118, 128], sand = [176, 150, 108], coral = [178, 86, 62], ground = [18, 42, 55];
  for (let y = 0; y < size; y++) {
    const j = Math.floor(y / ch);
    const fy = y / ch - j;
    const shift = (j & 1) * 0.5;
    for (let x = 0; x < size; x++) {
      const gx = x / cw + shift;
      const i = ((Math.floor(gx) % COLS) + COLS) % COLS;
      const fx = gx - Math.floor(gx);
      // dash footprint inside its cell (rounded, with a dark ground weave between dashes)
      const ex = Math.min(fx, 1 - fx) * cw, ey = Math.min(fy, 1 - fy) * ch;
      const m = Math.min(1, Math.max(0, (ex - 0.9) / 1.6)) * Math.min(1, Math.max(0, (ey - 0.7) / 1.4));
      // accent pattern: period 12 along the diagonal (tiles because 12 | COLS*5 and 12 | ROWS*... )
      const k = (i * 5 + j * 3 + (j & 1) * 2) % 12;
      const h = hash2(i, j, 91);
      let c = base[(i + j * 3 + ((h * 3) | 0)) & 3];
      if (k === 0 && (j % 6) < 3) c = coral; else if (k === 4 || k === 5) c = turquoise; else if (k === 8 && (j % 4) < 2) c = sand;
      // fibre noise: fine per-texel grain plus streaks along the dash
      const grain = hash2(x, y, 7) * 0.5 + hash2(x >> 2, y, 8) * 0.5;
      const lum = 0.82 + 0.36 * grain;
      const o = (y * size + x) * 4;
      for (let q = 0; q < 3; q++) data[o + q] = Math.min(255, (ground[q] * (1 - m) + c[q] * m) * lum);
      // pile height: tufts are raised and slightly domed, with fibre grain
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
// Atlas
// ------------------------------------------------------------------------------------------------
// Layout on a 2048 x 2048 design grid: name -> [x, y, w, h] (pixels, y down).
const LAYOUT = {
  pis: [0, 0, 1024, 128],             // LED matrix passenger information line
  route: [0, 136, 1024, 112],         // line diagram strip above the doors
  mind: [0, 256, 1024, 56],           // yellow / black threshold strip text
  newspaper: [0, 320, 640, 448],
  poster: [648, 320, 376, 528],
  ticket: [0, 776, 256, 120],
  cupwrap: [264, 776, 376, 120],
  exit: [0, 904, 256, 128],
  emerg: [264, 904, 256, 128],
  staff: [528, 904, 256, 96],
  logo: [792, 904, 224, 112],
  nosmoke: [0, 1040, 128, 128],
  priority: [136, 1040, 128, 128],
  bike: [272, 1040, 192, 192],
  doorbtn: [472, 1040, 128, 128],
  hammer: [608, 1040, 128, 128],
  extinguisher: [744, 1040, 128, 128],
  cctv: [880, 1040, 128, 128],
  seatnum: [0, 1176, 256, 64],
  headcover: [0, 1256, 512, 256],
  speedo: [520, 1256, 256, 256],
  // driver's cab
  screenL: [1032, 0, 512, 384],
  screenR: [1544, 0, 504, 384],
  switches: [1032, 392, 1016, 136],
  keypad: [1032, 536, 192, 256],
  gauge: [1232, 536, 256, 256],
  radio: [1496, 536, 256, 256],
  cabplate: [1760, 536, 280, 96],
  white: [1760, 640, 32, 32],
  // only painted by a skin (Léman route); unused, black, on the coast
  headcover1: [0, 1528, 512, 256],
  tft: [520, 1528, 500, 200],
  class1: [0, 1792, 128, 128],
  class2: [136, 1792, 128, 128],
};

const FONT = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", "DejaVu Sans", sans-serif';

/**
 * @param over optional painters by region name (a route skin, see cff.js): fn(w, h, { g, text, rr, rng, FONT })
 *             replaces the built-in painter of that region. Without it the atlas is the coast original.
 */
export function makeAtlas(size, rng, over = null) {
  const S = size / 2048;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size);

  /** run fn in the local pixel space (design units) of a layout rectangle */
  const region = (name, fn) => {
    const [x, y, w, h] = LAYOUT[name];
    g.save();
    g.setTransform(S, 0, 0, S, x * S, y * S);
    g.beginPath(); g.rect(0, 0, w, h); g.clip();
    if (over && over[name]) over[name](w, h, T); else fn(w, h);
    g.restore();
  };
  const text = (str, x, y, px, color, { weight = 600, align = 'left', font = FONT, spacing = 0 } = {}) => {
    g.font = `${weight} ${px}px ${font}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
    if (spacing && 'letterSpacing' in g) g.letterSpacing = `${spacing}px`;
    g.fillText(str, x, y);
    if (spacing && 'letterSpacing' in g) g.letterSpacing = '0px';
  };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const T = { g, text, rr, rng, FONT };

  // ---- LED matrix line: text rasterised on a coarse grid, then every LED drawn as a dot ----------
  region('pis', (w, h) => {
    const COLS = 240, ROWS = 24;
    const small = document.createElement('canvas');
    small.width = COLS; small.height = ROWS;
    const s = small.getContext('2d', { willReadFrequently: true });
    s.fillStyle = '#000'; s.fillRect(0, 0, COLS, ROWS);
    s.fillStyle = '#fff'; s.textBaseline = 'alphabetic';
    s.font = `700 17px ${FONT}`;
    s.fillText('Next stop: Cap Soleil', 4, 18);
    s.font = `700 15px ${FONT}`; s.textAlign = 'right';
    s.fillText('19:42', COLS - 3, 18);
    const px = s.getImageData(0, 0, COLS, ROWS).data;
    g.fillStyle = '#050403'; g.fillRect(0, 0, w, h);
    const pw = w / COLS, ph = h / ROWS, r = Math.min(pw, ph) * 0.40;
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const on = px[(j * COLS + i) * 4] > 110;
        g.fillStyle = on ? '#ffb02a' : '#1c1206';
        g.beginPath(); g.arc((i + 0.5) * pw, (j + 0.5) * ph, r, 0, Math.PI * 2); g.fill();
      }
    }
  });

  // ---- line diagram --------------------------------------------------------------------------
  region('route', (w, h) => {
    g.fillStyle = '#f3f0e8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b3261e'; g.fillRect(0, 0, 150, h);
    text('BREEZE', 14, 50, 30, '#fff', { weight: 800, spacing: 2 });
    text('LINE', 14, 86, 30, '#fff', { weight: 300, spacing: 6 });
    const names = ['Port Vieux', 'Les Salines', 'Baie des Pins', 'Cap Soleil', 'Phare Nord', 'Sainte-Mer'];
    const x0 = 210, x1 = w - 70, yl = 42;
    g.strokeStyle = '#b3261e'; g.lineWidth = 7; g.beginPath(); g.moveTo(x0, yl); g.lineTo(x1, yl); g.stroke();
    names.forEach((n, i) => {
      const x = x0 + (x1 - x0) * i / (names.length - 1);
      g.fillStyle = '#fff'; g.strokeStyle = i === 3 ? '#e2761b' : '#b3261e'; g.lineWidth = 5;
      g.beginPath(); g.arc(x, yl, i === 3 ? 12 : 9, 0, Math.PI * 2); g.fill(); g.stroke();
      text(n, x, 84, 19, i === 3 ? '#b3261e' : '#2a2c30', { weight: i === 2 || i === 3 ? 700 : 500, align: 'center' });
    });
  });

  region('mind', (w, h) => {
    g.fillStyle = '#e8b80c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#15130c';
    for (let x = -h; x < 160; x += 36) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 18, h); g.lineTo(x + 18 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    for (let x = w - 170; x < w + h; x += 36) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 18, h); g.lineTo(x + 18 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    text('MIND THE GAP  ·  ATTENTION À LA MARCHE', w / 2, 39, 30, '#15130c', { weight: 800, align: 'center', spacing: 2 });
  });

  // ---- folded newspaper ---------------------------------------------------------------------------
  region('newspaper', (w, h) => {
    g.fillStyle = '#e4ddcc'; g.fillRect(0, 0, w, h);
    // paper fibre mottling
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${90 + rng() * 60},${80 + rng() * 50},${60 + rng() * 40},${0.03 + rng() * 0.04})`; g.fillRect(rng() * w, rng() * h, 2 + rng() * 14, 1 + rng() * 2); }
    text('Le Courrier du Littoral', w / 2, 62, 50, '#16171a', { weight: 800, align: 'center', font: 'Georgia, "Times New Roman", "Liberation Serif", serif' });
    g.fillStyle = '#16171a'; g.fillRect(24, 76, w - 48, 3); g.fillRect(24, 100, w - 48, 1);
    text('ÉDITION DU SOIR', 26, 95, 13, '#3a3b40', { weight: 600, spacing: 1 });
    text('1,80 €', w - 26, 95, 13, '#3a3b40', { weight: 600, align: 'right' });
    text('La ligne de la côte fête ses', 26, 142, 33, '#16171a', { weight: 700, font: 'Georgia, "Liberation Serif", serif' });
    text('cent ans au soleil couchant', 26, 180, 33, '#16171a', { weight: 700, font: 'Georgia, "Liberation Serif", serif' });
    // photo: a tiny sunset over the sea
    const px = 26, py = 200, pw = 300, ph = 200;
    const sky = g.createLinearGradient(0, py, 0, py + ph * 0.6);
    sky.addColorStop(0, '#5b6b86'); sky.addColorStop(1, '#d9a06a');
    g.fillStyle = sky; g.fillRect(px, py, pw, ph * 0.6);
    g.fillStyle = '#f2d7a6'; g.beginPath(); g.arc(px + pw * 0.68, py + ph * 0.6, 22, Math.PI, 0); g.fill();
    g.fillStyle = '#42566a'; g.fillRect(px, py + ph * 0.6, pw, ph * 0.4);
    g.fillStyle = '#2d2a2a'; g.beginPath(); g.moveTo(px, py + ph); g.lineTo(px, py + ph * 0.72); g.quadraticCurveTo(px + pw * 0.4, py + ph * 0.66, px + pw, py + ph * 0.9); g.lineTo(px + pw, py + ph); g.fill();
    g.fillStyle = '#8a2a22'; g.fillRect(px + 30, py + ph * 0.705, 120, 13);
    text('Le train rouge longe la plage du Levant.', px, py + ph + 18, 12, '#55565a', { weight: 500 });
    // text columns (grey lines)
    const col = (cx, cy, cwid, lines) => {
      for (let k = 0; k < lines; k++) {
        const lw = (k % 7 === 6) ? cwid * (0.3 + rng() * 0.5) : cwid * (0.93 + rng() * 0.07);
        g.fillStyle = `rgba(40,41,46,${0.55 + rng() * 0.2})`;
        g.fillRect(cx, cy + k * 9.2, lw, 4.2);
      }
    };
    col(344, 204, 128, 24); col(486, 204, 128, 24);
    col(26, 438 - 6, 0, 0);
  });

  // ---- tourism poster ----------------------------------------------------------------------------
  region('poster', (w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
    sky.addColorStop(0, '#1e3a64'); sky.addColorStop(0.55, '#e0794a'); sky.addColorStop(1, '#f8c66d');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fbe3a4'; g.beginPath(); g.arc(w * 0.62, h * 0.62, 54, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b4f66'; g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = 'rgba(251,227,164,0.55)';
    for (let k = 0; k < 9; k++) g.fillRect(w * 0.62 - 50 + k * 4, h * 0.63 + k * 9, 100 - k * 8, 3);
    g.fillStyle = '#e9cf9a'; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.78); g.quadraticCurveTo(w * 0.5, h * 0.70, w, h * 0.92); g.lineTo(w, h); g.fill();
    g.fillStyle = '#a82219'; rr(w * 0.06, h * 0.745, w * 0.5, 22, 5); g.fill();
    g.fillStyle = '#10222c'; g.beginPath(); g.moveTo(w * 0.86, h * 0.62); g.lineTo(w * 0.875, h * 0.36); g.lineTo(w * 0.905, h * 0.36); g.lineTo(w * 0.92, h * 0.62); g.fill();
    text('CAP SOLEIL', w / 2, 74, 54, '#fff4dc', { weight: 800, align: 'center', spacing: 3 });
    text('la côte en train', w / 2, 112, 30, '#fff4dc', { weight: 300, align: 'center' });
    text('Breeze Line · toutes les 30 min', w / 2, h - 22, 19, '#28343a', { weight: 600, align: 'center' });
  });

  region('ticket', (w, h) => {
    g.fillStyle = '#f1ead8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e2761b'; g.fillRect(0, 0, w, 24);
    text('BREEZE LINE', 10, 18, 15, '#fff', { weight: 800, spacing: 1 });
    text('Baie des Pins', 10, 52, 19, '#1c1d21', { weight: 700 });
    text('→ Cap Soleil', 10, 76, 19, '#1c1d21', { weight: 700 });
    text('Aller simple · 2e cl. · 19:38', 10, 100, 12, '#4a4b50', { weight: 500 });
    g.fillStyle = '#1c1d21';
    for (let k = 0; k < 22; k++) g.fillRect(w - 62 + k * 2.4, 40, rng() > 0.5 ? 1.6 : 0.8, 60);
  });

  region('cupwrap', (w, h) => {
    g.fillStyle = '#efe9dd'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9a6a3c'; g.fillRect(0, 26, w, 70);
    g.fillStyle = 'rgba(60,35,10,0.18)';
    for (let x = 0; x < w; x += 6) g.fillRect(x, 26, 2, 70);
    text('café du quai', w * 0.25, 70, 26, '#f6ecd9', { weight: 700, align: 'center' });
    text('café du quai', w * 0.75, 70, 26, '#f6ecd9', { weight: 700, align: 'center' });
  });

  const pictogramMan = (cx, cy, s, color) => {
    g.fillStyle = color; g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.arc(cx + 2 * s, cy - 15 * s, 4.6 * s, 0, Math.PI * 2); g.fill();
    g.lineWidth = 6 * s;
    g.beginPath(); g.moveTo(cx + 1 * s, cy - 9 * s); g.lineTo(cx - 3 * s, cy + 3 * s); g.stroke();                 // torso
    g.lineWidth = 4.4 * s;
    g.beginPath(); g.moveTo(cx, cy - 7 * s); g.lineTo(cx + 9 * s, cy - 3 * s); g.lineTo(cx + 14 * s, cy - 8 * s); g.stroke(); // front arm
    g.beginPath(); g.moveTo(cx, cy - 7 * s); g.lineTo(cx - 9 * s, cy - 5 * s); g.lineTo(cx - 12 * s, cy + 1 * s); g.stroke();  // rear arm
    g.beginPath(); g.moveTo(cx - 3 * s, cy + 3 * s); g.lineTo(cx + 6 * s, cy + 8 * s); g.lineTo(cx + 5 * s, cy + 19 * s); g.stroke(); // front leg
    g.beginPath(); g.moveTo(cx - 3 * s, cy + 3 * s); g.lineTo(cx - 9 * s, cy + 11 * s); g.lineTo(cx - 18 * s, cy + 13 * s); g.stroke(); // rear leg
  };

  region('exit', (w, h) => {
    g.fillStyle = '#0d8f4f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f4f7f3'; g.fillRect(150, 16, 84, 96);
    g.fillStyle = '#0d8f4f'; g.fillRect(158, 24, 68, 88);
    pictogramMan(186, 66, 2.1, '#f4f7f3');
    // arrow
    g.fillStyle = '#f4f7f3'; g.beginPath(); g.moveTo(22, 64); g.lineTo(62, 30); g.lineTo(62, 52); g.lineTo(128, 52); g.lineTo(128, 76); g.lineTo(62, 76); g.lineTo(62, 98); g.fill();
  });
  region('emerg', (w, h) => {
    g.fillStyle = '#c4161c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
    text('ARRÊT D’URGENCE', w / 2, 46, 24, '#fff', { weight: 800, align: 'center' });
    text('EMERGENCY BRAKE', w / 2, 76, 21, '#fff', { weight: 700, align: 'center' });
    text('Tirer la poignée · Pull handle', w / 2, 104, 14, '#ffdcd8', { weight: 500, align: 'center' });
  });
  region('staff', (w, h) => {
    g.fillStyle = '#e9e6de'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c4161c'; g.beginPath(); g.arc(44, h / 2, 30, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.fillRect(22, h / 2 - 7, 44, 14);
    text('Accès réservé', 88, 42, 22, '#1c1d21', { weight: 700 });
    text('Staff only', 88, 70, 20, '#4a4b50', { weight: 500 });
  });
  region('logo', (w, h) => {
    g.fillStyle = '#cbb894'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8f2a1e'; g.lineWidth = 7; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= 80; x += 4) { const yy = 34 + k * 17 + Math.sin(x / 80 * Math.PI * 2 + k * 0.8) * 5; if (x === 0) g.moveTo(30 + x, yy); else g.lineTo(30 + x + k * 6, yy); }
      g.stroke();
    }
    text('breeze', 132, 68, 30, '#8f2a1e', { weight: 700 });
  });
  region('nosmoke', (w, h) => {
    g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#222'; g.fillRect(30, 58, 54, 12); g.fillStyle = '#8a8a8a'; g.fillRect(84, 58, 14, 12);
    g.strokeStyle = '#555'; g.lineWidth = 3; g.beginPath(); g.moveTo(92, 52); g.bezierCurveTo(86, 40, 104, 40, 96, 26); g.stroke();
    g.strokeStyle = '#cf1c20'; g.lineWidth = 11; g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(29, 29); g.lineTo(99, 99); g.stroke();
  });
  region('priority', (w, h) => {
    g.fillStyle = '#1b56a5'; rr(0, 0, w, h, 14); g.fill();
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.arc(54, 26, 10, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(54, 44); g.lineTo(54, 76); g.lineTo(84, 76); g.lineTo(84, 110); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(96, 44); g.lineTo(96, 112); g.stroke(); g.beginPath(); g.moveTo(96, 60); g.lineTo(106, 60); g.stroke();
  });
  region('bike', (w, h) => {
    g.fillStyle = '#1b56a5'; rr(0, 0, w, h, 18); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 8; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.arc(52, 122, 30, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(140, 122, 30, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(52, 122); g.lineTo(78, 76); g.lineTo(126, 76); g.lineTo(140, 122); g.moveTo(78, 76); g.lineTo(98, 122); g.lineTo(126, 76); g.moveTo(98, 122); g.lineTo(52, 122); g.stroke();
    g.beginPath(); g.moveTo(70, 62); g.lineTo(90, 62); g.moveTo(122, 62); g.lineTo(126, 76); g.moveTo(112, 58); g.lineTo(134, 60); g.stroke();
  });
  region('doorbtn', (w, h) => {
    g.fillStyle = '#1a1b1e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d9d9d6'; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#35e07a'; g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1d2422'; g.beginPath(); g.arc(64, 64, 38, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#eafff2';
    g.beginPath(); g.moveTo(58, 64); g.lineTo(42, 50); g.lineTo(42, 78); g.fill();
    g.beginPath(); g.moveTo(70, 64); g.lineTo(86, 50); g.lineTo(86, 78); g.fill();
    g.fillRect(61, 46, 6, 36);
  });
  region('hammer', (w, h) => {
    g.fillStyle = '#c4161c'; rr(0, 0, w, h, 10); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(36, 96); g.lineTo(82, 44); g.stroke();
    g.lineWidth = 16; g.beginPath(); g.moveTo(68, 30); g.lineTo(98, 58); g.stroke();
  });
  region('extinguisher', (w, h) => {
    g.fillStyle = '#c4161c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; rr(46, 40, 34, 70, 8); g.fill(); g.fillRect(56, 24, 14, 18);
    g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(68, 30); g.quadraticCurveTo(100, 28, 98, 60); g.stroke();
  });
  region('cctv', (w, h) => {
    g.fillStyle = '#f2c20d'; rr(0, 0, w, h, 10); g.fill();
    g.fillStyle = '#15130c'; g.save(); g.translate(60, 56); g.rotate(-0.35); g.fillRect(-34, -14, 62, 28); g.fillRect(28, -8, 12, 16); g.restore();
    g.fillRect(34, 72, 8, 26); g.fillRect(22, 96, 32, 7);
    text('CCTV', w / 2 + 22, 116, 20, '#15130c', { weight: 800, align: 'center' });
  });
  region('seatnum', (w, h) => {
    g.fillStyle = '#2a2c30'; g.fillRect(0, 0, w, h);
    text('45', 44, 46, 40, '#e9e6de', { weight: 700, align: 'center' });
    text('46', 172, 46, 40, '#e9e6de', { weight: 700, align: 'center' });
    g.fillStyle = '#e9e6de'; g.fillRect(84, 14, 28, 36); g.fillStyle = '#2a2c30'; g.fillRect(88, 18, 20, 28); // window icon
  });

  // headrest cover: plain woven cloth with a small embroidered logo and a hem
  region('headcover', (w, h) => {
    g.fillStyle = '#c3b08b'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) { g.fillStyle = `rgba(90,70,40,${0.05 + rng() * 0.05})`; g.fillRect(0, y, w, 1); }
    for (let x = 0; x < w; x += 3) { g.fillStyle = `rgba(255,245,220,${0.04 + rng() * 0.05})`; g.fillRect(x, 0, 1, h); }
    g.fillStyle = 'rgba(70,50,30,0.22)'; g.fillRect(0, h - 16, w, 2); g.fillRect(0, h - 10, w, 1);
    g.translate(256, 140); g.scale(1.5, 1.5); g.translate(-256, -140);      // embroidered logo, about 14 cm wide
    g.strokeStyle = '#8f2a1e'; g.lineWidth = 3.2; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= 34; x += 2) { const yy = 132 + k * 8 + Math.sin(x / 34 * Math.PI * 2 + k * 0.8) * 2.4; if (x === 0) g.moveTo(205 + x, yy); else g.lineTo(205 + x + k * 2.5, yy); }
      g.stroke();
    }
    text('breeze', 250, 148, 19, '#8f2a1e', { weight: 700 });
  });

  // ---- driver's cab ---------------------------------------------------------------------------
  const screenFrame = (w, h, title) => {
    g.fillStyle = '#04070b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0d1a26'; g.fillRect(0, 0, w, 34);
    text(title, 12, 24, 18, '#9fd0ff', { weight: 600 });
    text('19:42:07', w - 12, 24, 18, '#9fd0ff', { weight: 500, align: 'right' });
  };
  region('screenL', (w, h) => {
    screenFrame(w, h, 'TRAIN  ·  BL 4107');
    // consist diagram: three cars
    for (let c = 0; c < 3; c++) {
      const x = 28 + c * 156;
      g.strokeStyle = '#4de08a'; g.lineWidth = 3; rr(x, 62, 146, 46, c === 0 ? [22, 6, 6, 22] : c === 2 ? [6, 22, 22, 6] : 6); g.stroke();
      g.fillStyle = '#4de08a'; for (const dx of [34, 104]) g.fillRect(x + dx, 100, 14, 8);
      text(['A', 'B', 'C'][c], x + 73, 93, 22, '#4de08a', { weight: 600, align: 'center' });
    }
    text('Portes fermées · Doors closed', 28, 140, 17, '#d7e6f2', { weight: 500 });
    // bar gauges
    const bars = [['Ligne 1,5 kV', 0.92, '#4de08a'], ['Effort traction', 0.58, '#ffc23d'], ['Frein', 0.12, '#5ab4ff'], ['Batterie 110 V', 0.81, '#4de08a']];
    bars.forEach(([label, v, col], k) => {
      const y = 170 + k * 46;
      text(label, 28, y + 15, 16, '#9db2c4', { weight: 500 });
      g.fillStyle = '#12202c'; g.fillRect(190, y, 290, 18);
      g.fillStyle = col; g.fillRect(190, y, 290 * v, 18);
    });
    g.fillStyle = '#12202c'; g.fillRect(0, h - 34, w, 34);
    ['Info', 'Portes', 'HVAC', 'Diag', 'Menu'].forEach((s, k) => { g.strokeStyle = '#2d4558'; g.lineWidth = 2; g.strokeRect(8 + k * 100, h - 30, 94, 26); text(s, 55 + k * 100, h - 11, 15, '#9fd0ff', { weight: 500, align: 'center' }); });
  });
  region('screenR', (w, h) => {
    screenFrame(w, h, 'HORAIRE  ·  Ligne B');
    const rows = [['Baie des Pins', '19:38', true], ['Cap Soleil', '19:39', false], ['Phare Nord', '19:44', false], ['Sainte-Mer', '19:51', false]];
    g.strokeStyle = '#ffc23d'; g.lineWidth = 4; g.beginPath(); g.moveTo(44, 70); g.lineTo(44, 70 + 3 * 62); g.stroke();
    rows.forEach(([n, t, done], k) => {
      const y = 70 + k * 62;
      g.fillStyle = done ? '#ffc23d' : '#04070b'; g.strokeStyle = '#ffc23d'; g.lineWidth = 4;
      g.beginPath(); g.arc(44, y, 10, 0, Math.PI * 2); g.fill(); g.stroke();
      text(n, 72, y + 8, k === 1 ? 26 : 21, k === 1 ? '#ffffff' : '#9db2c4', { weight: k === 1 ? 700 : 500 });
      text(t, w - 24, y + 8, 22, k === 1 ? '#ffffff' : '#9db2c4', { weight: 500, align: 'right' });
    });
    g.fillStyle = '#0d1a26'; g.fillRect(0, h - 70, w, 70);
    text('Prochain arrêt', 20, h - 42, 16, '#9db2c4', { weight: 500 });
    text('CAP SOLEIL', 20, h - 14, 26, '#ffc23d', { weight: 700 });
    text('+0 min', w - 20, h - 18, 24, '#4de08a', { weight: 600, align: 'right' });
  });
  region('switches', (w, h) => {
    g.fillStyle = '#1a1b1e'; g.fillRect(0, 0, w, h);
    const labels = ['PANTO', 'DISJ', 'PHARES', 'FEUX', 'ESSUIE', 'SABLE', 'CAB', 'ÉCL.', 'PORTES G', 'PORTES D', 'ANNONCE', 'VEILLE', 'ACQ', 'TEST'];
    const lit = { 0: '#4de08a', 1: '#4de08a', 2: '#ffe6a8', 6: '#ffe6a8', 7: '#ffe6a8', 11: '#5ab4ff' };
    labels.forEach((s, k) => {
      const x = 12 + k * 71.5;
      g.fillStyle = '#0a0a0c'; rr(x, 14, 58, 58, 6); g.fill();
      g.fillStyle = lit[k] || '#34363b'; rr(x + 6, 20, 46, 46, 4); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 6, 44, 46, 22);
      text(s, x + 29, 96, 12.5, '#d8d6cf', { weight: 600, align: 'center' });
      g.fillStyle = '#d8d6cf'; g.fillRect(x + 4, 104, 50, 1.5);
    });
  });
  region('keypad', (w, h) => {
    g.fillStyle = '#17181b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0c2a18'; g.fillRect(14, 12, w - 28, 44); text('GSM-R  4107', 22, 42, 20, '#5dff9a', { weight: 500 });
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    keys.forEach((k, i) => { const x = 16 + (i % 3) * 56, y = 68 + Math.floor(i / 3) * 46; g.fillStyle = '#34363b'; rr(x, y, 48, 38, 5); g.fill(); text(k, x + 24, y + 27, 22, '#e9e6de', { weight: 600, align: 'center' }); });
  });
  region('gauge', (w, h) => {
    g.fillStyle = '#111214'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e9e6de'; g.beginPath(); g.arc(128, 128, 118, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0c0d0f'; g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#f1efe9'; g.lineCap = 'butt';
    for (let k = 0; k <= 50; k++) {
      const a = Math.PI * 0.75 + (k / 50) * Math.PI * 1.5, major = k % 5 === 0;
      g.lineWidth = major ? 4 : 1.6;
      g.beginPath(); g.moveTo(128 + Math.cos(a) * (major ? 84 : 92), 128 + Math.sin(a) * (major ? 84 : 92)); g.lineTo(128 + Math.cos(a) * 102, 128 + Math.sin(a) * 102); g.stroke();
      if (k % 10 === 0) text(String(k / 5), 128 + Math.cos(a) * 68, 128 + Math.sin(a) * 68 + 7, 19, '#f1efe9', { weight: 600, align: 'center' });
    }
    text('bar', 128, 196, 17, '#b9b7b0', { weight: 500, align: 'center' });
    const needle = (v, col) => { const a = Math.PI * 0.75 + (v / 10) * Math.PI * 1.5; g.strokeStyle = col; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(128 - Math.cos(a) * 18, 128 - Math.sin(a) * 18); g.lineTo(128 + Math.cos(a) * 90, 128 + Math.sin(a) * 90); g.stroke(); };
    needle(5.0, '#e9e6de'); needle(8.6, '#e63a2e');
    g.fillStyle = '#2a2c30'; g.beginPath(); g.arc(128, 128, 12, 0, Math.PI * 2); g.fill();
  });
  region('radio', (w, h) => {
    g.fillStyle = '#04070b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0d1a26'; g.fillRect(0, 0, w, 30); text('CCTV · Voiture B', 10, 21, 16, '#9fd0ff', { weight: 500 });
    // four tiny camera tiles
    for (let k = 0; k < 4; k++) {
      const x = 8 + (k % 2) * 124, y = 38 + Math.floor(k / 2) * 108;
      const gr = g.createLinearGradient(x, y, x + 116, y + 100); gr.addColorStop(0, '#2b3a44'); gr.addColorStop(1, '#75604a');
      g.fillStyle = gr; g.fillRect(x, y, 116, 100);
      g.fillStyle = 'rgba(10,14,18,0.6)'; g.fillRect(x + 20 + k * 6, y + 44, 30, 56); g.fillRect(x + 66, y + 52, 34, 48);
      g.fillStyle = 'rgba(255,214,150,0.5)'; g.fillRect(x, y + 14, 14, 40); g.fillRect(x + 102, y + 14, 14, 40);
    }
  });
  region('cabplate', (w, h) => {
    g.fillStyle = '#b9b7b0'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2a2c30'; g.lineWidth = 2; g.strokeRect(5, 5, w - 10, h - 10);
    text('BL 4107', 14, 40, 28, '#2a2c30', { weight: 800 });
    text('V max 120 km/h  ·  1,5 kV cc', 14, 66, 15, '#2a2c30', { weight: 500 });
    text('Atelier du Littoral 2021', 14, 85, 12, '#4a4b50', { weight: 500 });
  });
  // speedometer dial 0..140 km/h over 270 degrees (the needle is a separate, animated mesh)
  region('speedo', (w, h) => {
    g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c9c7c0'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#08090b'; g.beginPath(); g.arc(128, 128, 116, 0, Math.PI * 2); g.fill();
    for (let v = 0; v <= 140; v += 5) {
      const a = (225 - 270 * v / 140) * Math.PI / 180, major = v % 20 === 0, c = Math.cos(a), sn = -Math.sin(a);
      g.strokeStyle = v > 120 ? '#ff5a3c' : '#fff6e2'; g.lineWidth = major ? 4.5 : v % 10 === 0 ? 2.6 : 1.4; g.lineCap = 'butt';
      g.beginPath(); g.moveTo(128 + c * (major ? 90 : 98), 128 + sn * (major ? 90 : 98)); g.lineTo(128 + c * 110, 128 + sn * 110); g.stroke();
      if (major) text(String(v), 128 + c * 71, 128 + sn * 71 + 8, 22, '#fff6e2', { weight: 600, align: 'center' });
    }
    text('km/h', 128, 190, 17, '#b9c6d2', { weight: 500, align: 'center' });
    g.fillStyle = '#2a2c30'; g.beginPath(); g.arc(128, 128, 13, 0, Math.PI * 2); g.fill();
  });
  region('white', (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); });
  if (over) for (const name of ['headcover1', 'tft', 'class1', 'class2']) if (over[name]) region(name, () => {});

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  /** uv rectangle [u0, v0, u1, v1] of a named region (v up), slightly inset against bleeding */
  const rect = (name, inset = 1.5) => {
    const [x, y, w, h] = LAYOUT[name];
    return [(x + inset) / 2048, 1 - (y + h - inset) / 2048, (x + w - inset) / 2048, 1 - (y + inset) / 2048];
  };
  /** aspect ratio (w / h) of a region */
  const aspect = (name) => LAYOUT[name][2] / LAYOUT[name][3];
  return { texture: tex, rect, aspect };
}
