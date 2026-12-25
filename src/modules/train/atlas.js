// One canvas atlas for the whole train: LED destination displays, lettering, pictograms, grilles.
// Opaque tiles are used by the detail mesh (albedo / emissive), transparent ones are projected onto the
// paint as decals (the texture is uploaded with premultiplied alpha, so decal edges do not fringe).
import * as THREE from 'three';

const AW = 2048, AH = 1024;            // layout units; the real canvas may be smaller (quality)

// name: [x, y, w, h] in layout units, y down
const LAYOUT = {
  white:      [0, 0, 16, 16],
  ledFront:   [32, 8, 896, 128],
  ledSide:    [960, 8, 640, 96],
  ledNumber:  [1632, 8, 256, 96],
  wordmark:   [8, 160, 1040, 176],
  unit:       [1064, 160, 416, 176],
  roundel:    [1496, 160, 176, 176],
  two:        [1688, 160, 112, 176],
  wheelchair: [1816, 160, 176, 176],
  data0:      [8, 352, 800, 56],
  data1:      [8, 416, 800, 56],
  data2:      [8, 480, 800, 56],
  bike:       [824, 352, 176, 176],
  hv:         [1016, 352, 176, 176],
  button:     [1208, 352, 128, 128],
  buttonOff:  [1352, 352, 128, 128],
  plate:      [1496, 352, 256, 128],
  hazard:     [1768, 352, 256, 48],
  doorArrow:  [1768, 416, 256, 112],
  fan:        [8, 552, 288, 288],
  louvre:     [312, 552, 256, 256],
  mesh:       [584, 552, 256, 256],
  tread:      [856, 552, 256, 256],
  cabNumber:  [1128, 552, 320, 112],
  lens:       [1464, 552, 192, 192],
  lensRed:    [1672, 552, 192, 192],
  one:        [1880, 552, 112, 176],   // class numeral "1" (liveries with a first class; empty on the coast)
};

/** Wordmark, unit number and cab number of a route livery (dark ink for a white body). */
function liveryLettering(g, R, T, INK, SANS) {
  {
    // wordmark: three concentric arcs, then the name in a plain upright face
    const [x, y, w, h] = R.wordmark;
    g.lineCap = 'butt';
    const cx = x + 96, cy = y + h * 0.80;
    [[84, 15], [61, 15], [38, 15]].forEach(([r, lw], i) => {
      g.strokeStyle = INK.arcs[i]; g.lineWidth = lw;
      g.beginPath(); g.arc(cx, cy, r, Math.PI, Math.PI * 2); g.stroke();
    });
    g.fillStyle = INK.word; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.font = `700 ${h * 0.66}px ${SANS}`;
    const tw = g.measureText(T.wordmark).width, sc = Math.min(1, (w - 222) / tw);
    g.save(); g.translate(x + 212, y + h * 0.80); g.scale(sc, 1); g.fillText(T.wordmark, 0, 0); g.restore();
  }
  {
    const [x, y, w, h] = R.unit;
    g.fillStyle = INK.dark; g.textBaseline = 'alphabetic'; g.textAlign = 'center';
    g.font = `700 ${h * 0.62}px ${SANS}`;
    g.fillText(T.unit, x + w / 2, y + h * 0.74, w - 12);
    const [cx, cy, cw, ch] = R.cabNumber;
    g.fillStyle = INK.pale;
    g.font = `700 ${ch * 0.8}px ${SANS}`;
    g.fillText(T.unit, cx + cw / 2, cy + ch * 0.8, cw - 10);
  }
}

/** LED dot-matrix text: render the text tiny, then draw one round dot per lit pixel. */
function ledText(g, x, y, w, h, text, rows, color, font = 'bold') {
  const cols = Math.round(rows * w / h);
  const c = document.createElement('canvas'); c.width = cols; c.height = rows;
  const t = c.getContext('2d', { willReadFrequently: true });
  t.fillStyle = '#000'; t.fillRect(0, 0, cols, rows);
  t.fillStyle = '#fff'; t.textBaseline = 'middle'; t.textAlign = 'center';
  let size = rows * 0.92;
  t.font = `${font} ${size}px "Helvetica Neue", Arial, "DejaVu Sans", sans-serif`;
  const m = t.measureText(text).width;
  if (m > cols * 0.94) { size *= cols * 0.94 / m; t.font = `${font} ${size}px "Helvetica Neue", Arial, "DejaVu Sans", sans-serif`; }
  t.fillText(text, cols / 2, rows * 0.54);
  const img = t.getImageData(0, 0, cols, rows).data;
  g.fillStyle = '#050505'; g.fillRect(x, y, w, h);
  const px = w / cols, py = h / rows, r = Math.min(px, py) * 0.40;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const on = img[(j * cols + i) * 4] > 96;
    g.fillStyle = on ? color : '#16120c';
    g.beginPath(); g.arc(x + (i + 0.5) * px, y + (j + 0.5) * py, on ? r : r * 0.8, 0, Math.PI * 2); g.fill();
  }
}

function wheelchair(g, x, y, s) {
  g.fillStyle = '#1a4f9c'; roundRect(g, x + 4, y + 4, s - 8, s - 8, s * 0.1); g.fill();
  g.strokeStyle = '#f2f2ee'; g.fillStyle = '#f2f2ee'; g.lineWidth = s * 0.07; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.arc(x + s * 0.47, y + s * 0.23, s * 0.065, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(x + s * 0.46, y + s * 0.33); g.lineTo(x + s * 0.48, y + s * 0.56); g.lineTo(x + s * 0.68, y + s * 0.56); g.lineTo(x + s * 0.76, y + s * 0.76); g.stroke();
  g.beginPath(); g.moveTo(x + s * 0.47, y + s * 0.43); g.lineTo(x + s * 0.64, y + s * 0.43); g.stroke();
  g.beginPath(); g.arc(x + s * 0.46, y + s * 0.64, s * 0.17, Math.PI * 0.05, Math.PI * 1.45); g.stroke();
}
function bike(g, x, y, s) {
  g.fillStyle = '#1a4f9c'; roundRect(g, x + 4, y + 4, s - 8, s - 8, s * 0.1); g.fill();
  g.strokeStyle = '#f2f2ee'; g.lineWidth = s * 0.05; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.arc(x + s * 0.28, y + s * 0.62, s * 0.15, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(x + s * 0.72, y + s * 0.62, s * 0.15, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(x + s * 0.28, y + s * 0.62); g.lineTo(x + s * 0.42, y + s * 0.38); g.lineTo(x + s * 0.64, y + s * 0.38); g.lineTo(x + s * 0.72, y + s * 0.62);
  g.moveTo(x + s * 0.42, y + s * 0.38); g.lineTo(x + s * 0.50, y + s * 0.62); g.lineTo(x + s * 0.28, y + s * 0.62);
  g.moveTo(x + s * 0.50, y + s * 0.62); g.lineTo(x + s * 0.64, y + s * 0.38); g.lineTo(x + s * 0.61, y + s * 0.30); g.lineTo(x + s * 0.70, y + s * 0.30);
  g.moveTo(x + s * 0.37, y + s * 0.33); g.lineTo(x + s * 0.46, y + s * 0.33); g.stroke();
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function makeAtlas(quality, livery = null) {
  const k = quality.textureSize >= 1024 ? 1 : 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = AW * k; canvas.height = AH * k;
  const g = canvas.getContext('2d');
  g.scale(k, k);
  g.clearRect(0, 0, AW, AH);
  const SANS = '"Helvetica Neue", Helvetica, Arial, "DejaVu Sans", sans-serif';
  const PALE = '#e9e8e2';
  const R = LAYOUT;
  const T = livery ? livery.text : null, INK = livery ? livery.ink : null;

  // white block (untextured geometry samples here)
  g.fillStyle = '#fff'; g.fillRect(0, 0, 24, 24);

  // LED displays (amber on black)
  ledText(g, ...R.ledFront, T ? T.ledFront : 'R1  Cap Soleil', 16, T ? T.led : '#ffb224');
  ledText(g, ...R.ledSide, T ? T.ledSide : 'R1 Cap Soleil', 12, T ? T.led : '#ffb224');
  ledText(g, ...R.ledNumber, T ? T.ledNumber : 'R1', 12, T ? T.led : '#ffb224');

  // wordmark: italic bold with a small "breeze" swash
  if (livery) liveryLettering(g, R, T, INK, SANS);
  else {
    const [x, y, w, h] = R.wordmark;
    g.fillStyle = PALE; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.font = `italic 800 ${h * 0.74}px ${SANS}`;
    let tw = g.measureText('Breeze Line').width;
    const sc = Math.min(1, (w - 150) / tw);
    g.save(); g.translate(x + 132, y + h * 0.76); g.scale(sc, 1); g.fillText('Breeze Line', 0, 0); g.restore();
    // three tapering wind lines to the left of the word
    g.strokeStyle = PALE; g.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      g.lineWidth = 13 - i * 2.5;
      g.beginPath(); g.moveTo(x + 14 + i * 26, y + h * (0.34 + i * 0.2)); g.quadraticCurveTo(x + 70 + i * 10, y + h * (0.26 + i * 0.2), x + 122, y + h * (0.36 + i * 0.2)); g.stroke();
    }
  }
  // unit number
  if (!livery) {
    const [x, y, w, h] = R.unit;
    g.fillStyle = PALE; g.textBaseline = 'alphabetic'; g.textAlign = 'center';
    g.font = `700 ${h * 0.62}px ${SANS}`;
    g.fillText('4201', x + w / 2, y + h * 0.74);
    const [cx, cy, cw, ch] = R.cabNumber;
    g.font = `700 ${ch * 0.8}px ${SANS}`;
    g.fillText('4201', cx + cw / 2, cy + ch * 0.8);
  }
  // roundel "BL"
  if (!livery) {
    const [x, y, w, h] = R.roundel;
    g.fillStyle = PALE; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.47, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b3141c'; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.40, 0, Math.PI * 2); g.fill();
    g.fillStyle = PALE; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `italic 800 ${h * 0.44}px ${SANS}`;
    g.fillText('BL', x + w / 2 - 2, y + h * 0.66);
  }
  // class numeral
  {
    const [x, y, w, h] = R.two;
    g.fillStyle = PALE; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `700 ${h * 0.9}px ${SANS}`;
    g.fillText('2', x + w / 2, y + h * 0.84);
    if (livery) { g.fillStyle = INK.first; g.fillText('1', R.one[0] + R.one[2] / 2, R.one[1] + h * 0.84); }
  }
  wheelchair(g, R.wheelchair[0], R.wheelchair[1], R.wheelchair[2]);
  bike(g, R.bike[0], R.bike[1], R.bike[2]);
  // small technical lettering per car
  const lines = T ? T.data : ['BL 4201 A   94 87 0 420 101-4   Bpd', 'BL 4201 B   94 87 0 420 201-2   ABp', 'BL 4201 C   94 87 0 420 301-0   Bpd'];
  lines.forEach((txt, i) => {
    const [x, y, w, h] = R['data' + i];
    g.fillStyle = INK ? INK.dark : PALE; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = `600 ${h * 0.72}px ${SANS}`;
    g.fillText(txt, x + 4, y + h * 0.78, w - 8);
  });
  // high-voltage warning (opaque, yellow)
  {
    const [x, y, w, h] = R.hv;
    g.fillStyle = '#e8b90c'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#111'; g.lineWidth = 9; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x + w / 2, y + 20); g.lineTo(x + w - 18, y + h - 22); g.lineTo(x + 18, y + h - 22); g.closePath(); g.stroke();
    g.fillStyle = '#111'; g.beginPath();
    g.moveTo(x + w * 0.56, y + h * 0.30); g.lineTo(x + w * 0.42, y + h * 0.56); g.lineTo(x + w * 0.51, y + h * 0.56); g.lineTo(x + w * 0.44, y + h * 0.80);
    g.lineTo(x + w * 0.60, y + h * 0.50); g.lineTo(x + w * 0.51, y + h * 0.50); g.closePath(); g.fill();
  }
  // door button (lit / unlit): steel bezel, illuminated ring, arrows
  for (const [name, ring, glyph] of [['button', '#7dffb0', '#eafff2'], ['buttonOff', '#28382e', '#55605a']]) {
    const [x, y, w, h] = R[name];
    g.fillStyle = '#0c0c0c'; g.fillRect(x, y, w, h);
    g.strokeStyle = ring; g.lineWidth = w * 0.11; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.36, 0, Math.PI * 2); g.stroke();
    g.fillStyle = glyph; g.beginPath();
    g.moveTo(x + w * 0.47, y + h * 0.38); g.lineTo(x + w * 0.30, y + h * 0.5); g.lineTo(x + w * 0.47, y + h * 0.62); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + w * 0.53, y + h * 0.38); g.lineTo(x + w * 0.70, y + h * 0.5); g.lineTo(x + w * 0.53, y + h * 0.62); g.closePath(); g.fill();
  }
  // builder's plate
  {
    const [x, y, w, h] = R.plate;
    g.fillStyle = '#8b8d8a'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 3; g.strokeRect(x + 8, y + 8, w - 16, h - 16);
    g.fillStyle = '#1c1c1c'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `700 ${T ? 26 : 30}px ${SANS}`; g.fillText(T ? T.plate[0] : 'BREEZE LINE', x + w / 2, y + 48);
    g.font = `600 19px ${SANS}`; g.fillText(T ? T.plate[1] : 'EMU 4201  ·  2026', x + w / 2, y + 78); g.fillText(T ? T.plate[2] : '3 × 600 kW   Vmax 160', x + w / 2, y + 104);
  }
  // hazard stripes
  {
    const [x, y, w, h] = R.hazard;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#d9ad0a'; g.fillRect(x, y, w, h);
    g.fillStyle = '#141414';
    for (let i = -2; i < 12; i++) { g.beginPath(); g.moveTo(x + i * 32, y + h); g.lineTo(x + i * 32 + 16, y + h); g.lineTo(x + i * 32 + 16 + h, y); g.lineTo(x + i * 32 + h, y); g.closePath(); g.fill(); }
    g.restore();
  }
  // door release arrows strip (white on green, opaque)
  {
    const [x, y, w, h] = R.doorArrow;
    g.fillStyle = '#0f6a3a'; g.fillRect(x, y, w, h);
    g.fillStyle = '#f0f0ea'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `700 ${h * 0.5}px ${SANS}`; g.fillText('◄  ►', x + w / 2, y + h * 0.68);
  }
  // roof fan seen through a guard: dark well, blades, concentric wire guard
  {
    const [x, y, w] = R.fan, cx = x + w / 2, cy = y + w / 2;
    g.fillStyle = '#9a9c98'; g.fillRect(x, y, w, w);
    g.fillStyle = '#0b0b0c'; g.beginPath(); g.arc(cx, cy, w * 0.45, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#26282a';
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * w * 0.07, cy + Math.sin(a) * w * 0.07);
      g.quadraticCurveTo(cx + Math.cos(a + 0.5) * w * 0.28, cy + Math.sin(a + 0.5) * w * 0.28, cx + Math.cos(a + 0.55) * w * 0.42, cy + Math.sin(a + 0.55) * w * 0.42);
      g.lineTo(cx + Math.cos(a + 0.95) * w * 0.42, cy + Math.sin(a + 0.95) * w * 0.42);
      g.quadraticCurveTo(cx + Math.cos(a + 0.75) * w * 0.25, cy + Math.sin(a + 0.75) * w * 0.25, cx + Math.cos(a + 0.5) * w * 0.07, cy + Math.sin(a + 0.5) * w * 0.07);
      g.closePath(); g.fill();
    }
    g.fillStyle = '#3a3c3e'; g.beginPath(); g.arc(cx, cy, w * 0.085, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#8f9290'; g.lineWidth = 2.2;
    for (let i = 1; i <= 9; i++) { g.beginPath(); g.arc(cx, cy, w * 0.045 * i + w * 0.03, 0, Math.PI * 2); g.stroke(); }
    g.lineWidth = 4; for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI + 0.4; g.beginPath(); g.moveTo(cx - Math.cos(a) * w * 0.46, cy - Math.sin(a) * w * 0.46); g.lineTo(cx + Math.cos(a) * w * 0.46, cy + Math.sin(a) * w * 0.46); g.stroke(); }
    g.strokeStyle = '#6f7270'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, w * 0.455, 0, Math.PI * 2); g.stroke();
  }
  // louvre grille
  {
    const [x, y, w, h] = R.louvre;
    g.fillStyle = '#8a8c88'; g.fillRect(x, y, w, h);
    const n = 12, ph = (h - 24) / n;
    for (let i = 0; i < n; i++) {
      const yy = y + 12 + i * ph;
      const gr = g.createLinearGradient(0, yy, 0, yy + ph);
      gr.addColorStop(0, '#b9bbb6'); gr.addColorStop(0.45, '#7d7f7b'); gr.addColorStop(0.55, '#0a0a0a'); gr.addColorStop(1, '#141414');
      g.fillStyle = gr; g.fillRect(x + 14, yy, w - 28, ph);
    }
    g.strokeStyle = '#3c3d3b'; g.lineWidth = 3; g.strokeRect(x + 12, y + 11, w - 24, h - 22);
  }
  // perforated mesh
  {
    const [x, y, w, h] = R.mesh;
    g.fillStyle = '#7c7e7a'; g.fillRect(x, y, w, h);
    g.fillStyle = '#0c0c0c';
    const n = 20, p = w / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { g.beginPath(); g.arc(x + (i + 0.5 + (j % 2) * 0.5) * p % w + (x - x), y + (j + 0.5) * p, p * 0.3, 0, Math.PI * 2); g.fill(); }
  }
  // anti-slip tread plate
  {
    const [x, y, w, h] = R.tread;
    g.fillStyle = '#6f716e'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#a2a4a0'; g.lineWidth = 3.5; g.lineCap = 'round';
    const n = 9, p = w / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const cx = x + (i + 0.5) * p, cy = y + (j + 0.5) * p, s = (i + j) % 2 ? 1 : -1;
      g.beginPath(); g.moveTo(cx - p * 0.28, cy - s * p * 0.28); g.lineTo(cx + p * 0.28, cy + s * p * 0.28); g.stroke();
    }
  }
  // lamp lenses: faceted reflector rings (white) and LED cluster (red)
  for (const [name, a, b] of [['lens', '#fffdf2', '#c8c4b4'], ['lensRed', '#ff2a1c', '#7a0c06']]) {
    const [x, y, w] = R[name], cx = x + w / 2, cy = y + w / 2;
    g.fillStyle = '#111'; g.fillRect(x, y, w, w);
    const gr = g.createRadialGradient(cx, cy, 2, cx, cy, w * 0.48);
    gr.addColorStop(0, a); gr.addColorStop(0.55, a); gr.addColorStop(1, b);
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, w * 0.47, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
      if (Math.hypot(i, j) > 4.3) continue;
      g.beginPath(); g.arc(cx + i * w * 0.1, cy + j * w * 0.1, w * 0.012, 0, Math.PI * 2); g.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.premultiplyAlpha = true;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  // uv rects [u0, v0, u1, v1] (v up), inset by half a layout pixel
  const rects = {};
  for (const [name, [x, y, w, h]] of Object.entries(LAYOUT)) {
    rects[name] = [(x + 0.5) / AW, 1 - (y + h - 0.5) / AH, (x + w - 0.5) / AW, 1 - (y + 0.5) / AH];
  }
  return { texture, rects };
}
