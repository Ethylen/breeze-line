// Sign atlas of the LÉMAN route (Lausanne, Genève): Swiss station signage. Same interface and the same rect
// names as atlas.js where the furniture helpers look them up (blank, ticket, flag, wheel, hanging, leaves ...),
// so every helper works unchanged. The coast atlas (atlas.js) is not touched by this file.
//
//   name boards     white mixed-case lettering on railway blue
//   clocks          the Swiss railway clock: white face, black bars, red second hand with its disc
//   boards          blue departure displays, yellow departure and white arrival sheets
//   pictograms      track numbers, sectors, exit, tickets, smoking zone
import * as THREE from 'three';
import { canvasTexture } from '../../core/textures.js';
import { makeRng } from '../../core/noise.js';
import { speckle, streaks, roundRect, fitText, litWindow, darkWindow, foliage, bikeWheel, manhole } from './atlas.js';

const LOGICAL = 2048;
const SANS = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
const BLUE = '#27306f', WHITE = '#f4f3ee', RED = '#c8202a', YELLOW = '#f2c61f';

export function makeLemanAtlas(ctx, names, route) {
  const { quality } = ctx;
  const size = quality.level >= 1 ? 2048 : 1024;
  const k = size / LOGICAL;
  const rects = {};
  const rng = makeRng(4177);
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
      const e = 0.75;
      rects[name] = [(x + e) / LOGICAL, 1 - (y + h - e) / LOGICAL, (x + w - e) / LOGICAL, 1 - (y + e) / LOGICAL];
    };
    drawAll(g, add, names, rng, route);
    if (cy + rowH > LOGICAL) console.warn('[station] leman sign atlas overflow', cy + rowH);
  }, { colorSpace: THREE.SRGBColorSpace, wrap: THREE.ClampToEdgeWrapping, anisotropy: 8 });

  return { texture, rects, r: (name) => rects[name] || rects.blank };
}

// ---- drawing helpers ---------------------------------------------------------------------------------
/** Light soiling of a modern aluminium sign: dust from the top edge, a few specks. */
function soil(g, w, h, rng, amount = 1) {
  const top = g.createLinearGradient(0, 0, 0, h);
  top.addColorStop(0, `rgba(255,236,200,${0.10 * amount})`); top.addColorStop(0.25, 'rgba(255,236,200,0)'); top.addColorStop(1, `rgba(20,14,8,${0.10 * amount})`);
  g.fillStyle = top; g.fillRect(0, 0, w, h);
  speckle(g, w, h, rng, Math.round(26 * amount), '#000', 1.4, 0.12);
  streaks(g, w, h, rng, Math.round(4 * amount), 'rgba(20,14,8,0.8)', 0.05);
}

/** Railway-blue panel with white lettering. align: 'center' | 'left'. */
function bluePanel(g, w, h, rng, text, o = {}) {
  g.fillStyle = o.bg || BLUE; g.fillRect(0, 0, w, h);
  g.fillStyle = o.fg || WHITE; g.textBaseline = 'middle'; g.textAlign = o.align === 'left' ? 'left' : 'center';
  fitText(g, text, w * (o.fit ?? 0.86), `${o.weight ?? 700} $px ${SANS}`, Math.round(h * (o.px ?? 0.6)));
  g.fillText(text, o.align === 'left' ? h * 0.3 : w / 2, h * (o.y ?? 0.54));
  if (o.sub) { g.font = `400 ${Math.round(h * 0.15)}px ${SANS}`; g.textAlign = 'center'; g.fillText(o.sub, w / 2, h * 0.84); }
  soil(g, w, h, rng, o.soil ?? 1);
}

function arrow(g, x, y, s, dir) {
  g.save(); g.translate(x, y); if (dir < 0) g.scale(-1, 1);
  g.beginPath(); g.moveTo(-s * 0.5, -s * 0.12); g.lineTo(s * 0.08, -s * 0.12); g.lineTo(s * 0.08, -s * 0.36); g.lineTo(s * 0.5, 0);
  g.lineTo(s * 0.08, s * 0.36); g.lineTo(s * 0.08, s * 0.12); g.lineTo(-s * 0.5, s * 0.12); g.closePath(); g.fill();
  g.restore();
}

function arrowPanel(g, w, h, rng, text, dir) {
  g.fillStyle = BLUE; g.fillRect(0, 0, w, h);
  g.fillStyle = WHITE; g.textBaseline = 'middle'; g.textAlign = 'left';
  fitText(g, text, w - h * 1.5, `700 $px ${SANS}`, Math.round(h * 0.5));
  if (dir > 0) { g.fillText(text, h * 0.28, h * 0.54); arrow(g, w - h * 0.55, h * 0.5, h * 0.62, 1); }
  else if (dir < 0) { arrow(g, h * 0.55, h * 0.5, h * 0.62, -1); g.fillText(text, h * 1.1, h * 0.54); }
  else { g.textAlign = 'center'; g.fillText(text, w / 2, h * 0.54); }
  soil(g, w, h, rng);
}

/** The Swiss railway clock. */
function swissClock(g, w, h, hour, minute, second) {
  g.fillStyle = '#1b1b1c'; g.fillRect(0, 0, w, h);
  const c = w / 2, R = w * 0.485;
  const grd = g.createRadialGradient(c, c * 0.9, R * 0.1, c, c, R);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.85, '#f3f2ec'); grd.addColorStop(1, '#d9d8d0');
  g.fillStyle = grd; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
  g.fillStyle = '#111';
  for (let i = 0; i < 60; i++) {
    const big = i % 5 === 0;
    g.save(); g.translate(c, c); g.rotate((i / 60) * Math.PI * 2);
    if (big) g.fillRect(-R * 0.035, -R * 0.94, R * 0.07, R * 0.24); else g.fillRect(-R * 0.014, -R * 0.94, R * 0.028, R * 0.07);
    g.restore();
  }
  const bar = (angle, len, wid, tail, color) => { g.save(); g.translate(c, c); g.rotate(angle); g.fillStyle = color; g.fillRect(-wid / 2, -len, wid, len + tail); g.restore(); };
  bar(((hour % 12) + minute / 60) / 12 * Math.PI * 2, R * 0.6, R * 0.105, R * 0.2, '#111');
  bar((minute + second / 60) / 60 * Math.PI * 2, R * 0.9, R * 0.085, R * 0.2, '#111');
  g.save(); g.translate(c, c); g.rotate(second / 60 * Math.PI * 2); g.fillStyle = RED;
  g.fillRect(-R * 0.014, -R * 0.62, R * 0.028, R * 0.92); g.beginPath(); g.arc(0, -R * 0.62, R * 0.095, 0, 7); g.fill();
  g.beginPath(); g.arc(0, 0, R * 0.035, 0, 7); g.fill(); g.restore();
}

/** Blue departure display (the general "Départ" monitor): rows = [time, line, destination, track, note]. */
function display(g, w, h, title, clock, rows) {
  g.fillStyle = '#0d1440'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1c2a86'; g.fillRect(4, 4, w - 8, h - 8);
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff'; g.font = `700 ${h * 0.14}px ${SANS}`; g.textAlign = 'left'; g.fillText(title, w * 0.035, h * 0.115);
  g.textAlign = 'right'; g.fillText(clock, w * 0.965, h * 0.115);
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(w * 0.03, h * 0.215, w * 0.94, 2);
  rows.forEach((r, i) => {
    const y = h * (0.33 + i * 0.165);
    if (i % 2 === 0) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(w * 0.02, y - h * 0.075, w * 0.96, h * 0.15); }
    g.font = `700 ${h * 0.115}px ${SANS}`; g.textAlign = 'left';
    g.fillStyle = '#ffffff'; g.fillText(r[0], w * 0.035, y);
    g.fillStyle = r[1] === 'RE' ? '#ff5a52' : '#ffffff';
    if (r[1] === 'RE' || r[1] === 'IR' || r[1] === 'IC') { g.fillStyle = RED; roundRect(g, w * 0.185, y - h * 0.058, w * 0.085, h * 0.116, 4); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(r[1], w * 0.2275, y + 1); g.textAlign = 'left'; }
    else { g.fillStyle = '#fff'; g.fillText(r[1], w * 0.19, y); }
    g.fillStyle = '#ffffff'; g.fillText(r[2], w * 0.3, y);
    g.textAlign = 'right'; g.fillText(r[3], w * 0.965, y);
    if (r[4]) { g.fillStyle = '#ffe14a'; g.font = `400 ${h * 0.085}px ${SANS}`; g.fillText(r[4], w * 0.86, y); }
  });
  // the faint sheen of the glass front
  const sh = g.createLinearGradient(0, 0, w, h); sh.addColorStop(0, 'rgba(255,255,255,0.10)'); sh.addColorStop(0.4, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(0, 0, w, h);
}

/** Printed timetable sheet: yellow = departures, white = arrivals. */
function sheet(g, w, h, rng, title, bg, names) {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = '#141414'; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = `700 ${h * 0.058}px ${SANS}`; g.fillText(title, w * 0.07, h * 0.06);
  g.font = `400 ${h * 0.03}px ${SANS}`; g.fillText(names, w * 0.07, h * 0.108);
  g.fillRect(w * 0.06, h * 0.135, w * 0.88, 3);
  for (let col = 0; col < 3; col++) {
    let y = h * 0.165;
    for (let hour = 0; hour < 7 && y < h * 0.95; hour++) {
      g.fillStyle = '#141414'; g.fillRect(w * (0.07 + col * 0.3), y, w * 0.055, h * 0.02);        // the hour, bold
      const n = 3 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) {
        const yy = y + h * 0.006 + i * h * 0.021;
        g.fillStyle = 'rgba(20,20,20,0.82)'; g.fillRect(w * (0.14 + col * 0.3), yy, w * 0.03, 3);
        g.fillRect(w * (0.18 + col * 0.3), yy, w * (0.05 + rng() * 0.09), 3);
        if (rng() < 0.3) { g.fillStyle = RED; g.fillRect(w * (0.165 + col * 0.3), yy - 1, 5, 5); }
      }
      y += h * (0.03 + n * 0.021);
      g.fillStyle = 'rgba(20,20,20,0.35)'; g.fillRect(w * (0.07 + col * 0.3), y - h * 0.012, w * 0.25, 1.2);
    }
  }
  const fade = g.createLinearGradient(0, 0, w, h); fade.addColorStop(0, 'rgba(255,250,220,0.14)'); fade.addColorStop(1, 'rgba(70,50,20,0.10)');
  g.fillStyle = fade; g.fillRect(0, 0, w, h);
  speckle(g, w, h, rng, 30, '#5a4020', 1.6, 0.1);
}

/** Tourist posters in the flat-colour tradition of Swiss travel posters. */
function poster(g, w, h, rng, kind, names) {
  const band = (y0, y1, c) => { g.fillStyle = c; g.fillRect(0, h * y0, w, h * (y1 - y0) + 1); };
  const caption = (title, sub, bg, fg, fg2) => {
    band(0.8, 1, bg);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, title, w * 0.86, `700 $px ${SANS}`, h * 0.095); g.fillText(title, w / 2, h * 0.875);
    g.fillStyle = fg2 || fg; g.font = `400 ${h * 0.037}px ${SANS}`; g.fillText(sub, w / 2, h * 0.955);
  };
  if (kind === 0) {            // Lavaux: terraced vineyards above the lake, the Alps behind
    const sky = g.createLinearGradient(0, 0, 0, h * 0.4); sky.addColorStop(0, '#9fc3dc'); sky.addColorStop(1, '#f6e3c0');
    g.fillStyle = sky; g.fillRect(0, 0, w, h * 0.42);
    g.fillStyle = '#b9bfd6'; g.beginPath(); g.moveTo(0, h * 0.36);
    for (const [x, y] of [[0.1, 0.24], [0.2, 0.3], [0.32, 0.17], [0.45, 0.28], [0.58, 0.2], [0.7, 0.29], [0.84, 0.22], [1, 0.32]]) g.lineTo(w * x, h * y);
    g.lineTo(w, h * 0.42); g.lineTo(0, h * 0.42); g.fill();
    g.fillStyle = '#fbf6ea'; g.beginPath(); g.moveTo(w * 0.27, h * 0.215); g.lineTo(w * 0.32, h * 0.17); g.lineTo(w * 0.37, h * 0.21); g.lineTo(w * 0.33, h * 0.2); g.fill();
    band(0.4, 0.58, '#5f9fc0'); band(0.46, 0.58, '#4a89ae');
    for (let t = 0; t < 6; t++) {       // terraces falling to the right
      const y = 0.46 + t * 0.06;
      g.fillStyle = t % 2 ? '#6f9a4a' : '#86ad52';
      g.beginPath(); g.moveTo(0, h * y); g.quadraticCurveTo(w * 0.4, h * (y + 0.01), w * (0.95 - t * 0.1), h * (y + 0.13)); g.lineTo(w * (0.95 - t * 0.1), h * 0.8); g.lineTo(0, h * 0.8); g.fill();
      g.strokeStyle = '#e6d2a8'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, h * y); g.quadraticCurveTo(w * 0.4, h * (y + 0.01), w * (0.95 - t * 0.1), h * (y + 0.13)); g.stroke();
    }
    g.fillStyle = '#f6ecd4'; g.fillRect(w * 0.12, h * 0.6, w * 0.12, h * 0.05); g.fillStyle = '#b4484a'; g.beginPath(); g.moveTo(w * 0.1, h * 0.6); g.lineTo(w * 0.18, h * 0.565); g.lineTo(w * 0.26, h * 0.6); g.fill();
    caption('LAVAUX', 'Vignobles en terrasses \u00b7 Lac L\u00e9man', '#f4ead2', '#7a2a2c', '#243a48');
  } else if (kind === 1) {     // Genève: the Jet d'eau on the Rade
    const sky = g.createLinearGradient(0, 0, 0, h * 0.5); sky.addColorStop(0, '#2f5f9a'); sky.addColorStop(1, '#bcd9ea');
    g.fillStyle = sky; g.fillRect(0, 0, w, h * 0.52);
    g.fillStyle = '#dfe8f0'; g.beginPath(); g.moveTo(0, h * 0.47); g.lineTo(w * 0.2, h * 0.4); g.lineTo(w * 0.38, h * 0.45); g.lineTo(w * 0.62, h * 0.37); g.lineTo(w * 0.8, h * 0.44); g.lineTo(w, h * 0.41); g.lineTo(w, h * 0.52); g.lineTo(0, h * 0.52); g.fill();
    g.fillStyle = '#6d8fb2'; g.fillRect(0, h * 0.49, w, h * 0.04);
    band(0.52, 0.8, '#2d6f9f'); band(0.62, 0.8, '#245c88');
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(w * 0.47, h * 0.6); g.quadraticCurveTo(w * 0.47, h * 0.2, w * 0.5, h * 0.07); g.quadraticCurveTo(w * 0.6, h * 0.14, w * 0.66, h * 0.42); g.quadraticCurveTo(w * 0.56, h * 0.3, w * 0.53, h * 0.6); g.fill();
    g.fillStyle = '#e9e2d0'; g.fillRect(w * 0.3, h * 0.595, w * 0.3, h * 0.012);
    g.fillStyle = '#fff'; for (const [x, y, s] of [[0.2, 0.68, 1], [0.78, 0.64, 0.7]]) { g.beginPath(); g.moveTo(w * x, h * y); g.lineTo(w * x, h * (y - 0.1 * s)); g.lineTo(w * (x + 0.07 * s), h * y); g.fill(); g.fillRect(w * (x - 0.03 * s), h * y, w * 0.12 * s, h * 0.008); }
    caption(names[1].toUpperCase(), 'La Rade \u00b7 le Jet d\u2019eau', '#1d3148', '#f6e7c4');
  } else {                     // the line: a white and red train along the lake
    const sky = g.createLinearGradient(0, 0, 0, h * 0.5); sky.addColorStop(0, '#f3c98a'); sky.addColorStop(1, '#fbe6cc');
    g.fillStyle = sky; g.fillRect(0, 0, w, h * 0.5);
    g.fillStyle = '#c9a9b8'; g.beginPath(); g.moveTo(0, h * 0.4); g.lineTo(w * 0.25, h * 0.27); g.lineTo(w * 0.45, h * 0.36); g.lineTo(w * 0.7, h * 0.22); g.lineTo(w, h * 0.38); g.lineTo(w, h * 0.5); g.lineTo(0, h * 0.5); g.fill();
    band(0.46, 0.62, '#8fb9cc');
    g.fillStyle = '#86ad52'; g.beginPath(); g.moveTo(0, h * 0.62); g.quadraticCurveTo(w * 0.5, h * 0.55, w, h * 0.6); g.lineTo(w, h * 0.8); g.lineTo(0, h * 0.8); g.fill();
    g.fillStyle = '#5c544f'; g.fillRect(0, h * 0.72, w, h * 0.02);
    g.fillStyle = '#fbf7ee'; roundRect(g, w * 0.08, h * 0.635, w * 0.8, h * 0.085, 7); g.fill();
    g.fillStyle = '#c8303c'; roundRect(g, w * 0.76, h * 0.635, w * 0.12, h * 0.085, 7); g.fill();
    g.fillStyle = '#3a2f44'; g.fillRect(w * 0.11, h * 0.65, w * 0.63, h * 0.03);
    g.strokeStyle = '#4f86c6'; g.lineWidth = 2.5; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(w * (0.2 + i * 0.2), h * 0.74, w * 0.09, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    caption('ARC L\u00c9MANIQUE', `${names[0]} \u2014 ${names[1]}`, '#f4ead2', '#b3261a', '#243a48');
  }
  const fade = g.createLinearGradient(0, 0, w, h); fade.addColorStop(0, 'rgba(255,240,200,0.12)'); fade.addColorStop(1, 'rgba(70,50,20,0.10)');
  g.fillStyle = fade; g.fillRect(0, 0, w, h);
  speckle(g, w, h, rng, 36, '#5a4020', 1.8, 0.12);
}

/** Ticket machine front: red header, touch screen, card terminal, tray. */
function ticketFront(g, w, h, rng) {
  const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, '#d9d8d4'); grd.addColorStop(1, '#bfbeba');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = RED; g.fillRect(0, 0, w, h * 0.115);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${h * 0.058}px ${SANS}`; g.fillText('Billets', w / 2, h * 0.06);
  g.fillStyle = '#0c1220'; roundRect(g, w * 0.09, h * 0.15, w * 0.82, h * 0.3, 8); g.fill();
  const sg = g.createLinearGradient(0, h * 0.16, 0, h * 0.44); sg.addColorStop(0, '#f4f6fa'); sg.addColorStop(1, '#cfd8e6');
  g.fillStyle = sg; g.fillRect(w * 0.12, h * 0.165, w * 0.76, h * 0.27);
  g.fillStyle = RED; g.fillRect(w * 0.12, h * 0.165, w * 0.76, h * 0.03);
  for (let i = 0; i < 6; i++) { g.fillStyle = i === 0 ? '#27306f' : '#8fa0c8'; roundRect(g, w * (0.15 + (i % 2) * 0.37), h * (0.215 + Math.floor(i / 2) * 0.07), w * 0.33, h * 0.055, 5); g.fill(); }
  g.fillStyle = '#2a2a2c'; roundRect(g, w * 0.56, h * 0.5, w * 0.32, h * 0.16, 6); g.fill();
  g.fillStyle = '#9aa0a6'; for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) g.fillRect(w * (0.6 + c * 0.085), h * (0.512 + r * 0.035), w * 0.06, h * 0.024);
  g.fillStyle = '#2a2a2c'; roundRect(g, w * 0.12, h * 0.5, w * 0.34, h * 0.06, 5); g.fill();
  g.fillStyle = '#0a0a0a'; g.fillRect(w * 0.16, h * 0.525, w * 0.26, h * 0.012);
  g.fillStyle = '#27306f'; g.fillRect(w * 0.12, h * 0.6, w * 0.34, h * 0.05);
  g.fillStyle = '#fff'; g.font = `700 ${h * 0.026}px ${SANS}`; g.fillText('Cartes', w * 0.29, h * 0.627);
  g.fillStyle = '#141414'; roundRect(g, w * 0.14, h * 0.74, w * 0.72, h * 0.14, 8); g.fill();
  g.fillStyle = '#2c2c2c'; g.fillRect(w * 0.18, h * 0.77, w * 0.64, h * 0.09);
  speckle(g, w, h, rng, 80, '#000', 1.6, 0.12);
  streaks(g, w, h, rng, 6, 'rgba(40,30,20,0.8)', 0.07);
}

/** The glass hall seen from outside at dusk: warm light, a steel roof truss, kiosks and people as soft shapes. */
function hall(g, w, h, rng) {
  for (let i = 0; i < 18; i++) rng();                                            // (keeps the shared sequence of the atlas)
  const r = makeRng(2291);
  // warm lit concourse: ceiling, back wall with arched openings, stone floor
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#c99a5c'); grd.addColorStop(0.2, '#f6d79a'); grd.addColorStop(0.62, '#f0c383'); grd.addColorStop(0.8, '#c98f52'); grd.addColorStop(1, '#6f4424');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  const floorY = h * 0.8;
  g.strokeStyle = 'rgba(80,52,32,0.45)'; g.lineWidth = 2.5;                        // roof trusses
  for (let i = -1; i < 6; i++) { g.beginPath(); g.moveTo(w * i * 0.2, h * 0.02); g.lineTo(w * (i * 0.2 + 0.1), h * 0.13); g.lineTo(w * (i + 1) * 0.2, h * 0.02); g.stroke(); }
  g.fillStyle = 'rgba(80,52,32,0.5)'; g.fillRect(0, h * 0.13, w, 2.5);
  // far wall: tall arched windows to the square, dusk blue behind them
  for (let i = 0; i < 7; i++) {
    const x = w * (0.04 + i * 0.14), ww = w * 0.075, top = h * 0.3, bot = h * 0.66;
    g.fillStyle = 'rgba(104,112,150,0.55)';
    g.beginPath(); g.moveTo(x, bot); g.lineTo(x, top + ww / 2); g.arc(x + ww / 2, top + ww / 2, ww / 2, Math.PI, 0); g.lineTo(x + ww, bot); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(120,84,48,0.6)'; g.lineWidth = 1.2; g.stroke();
    g.beginPath(); g.moveTo(x + ww / 2, top); g.lineTo(x + ww / 2, bot); g.moveTo(x, (top + bot) / 2); g.lineTo(x + ww, (top + bot) / 2); g.stroke();
  }
  // kiosk with a lit front, ticket counters, the departure board
  g.fillStyle = 'rgba(92,56,30,0.7)'; g.fillRect(w * 0.05, h * 0.5, w * 0.2, h * 0.3); g.fillRect(w * 0.66, h * 0.48, w * 0.3, h * 0.32);
  g.fillStyle = 'rgba(255,240,200,0.85)'; g.fillRect(w * 0.065, h * 0.545, w * 0.17, h * 0.11); g.fillRect(w * 0.675, h * 0.52, w * 0.28, h * 0.1);
  g.fillStyle = 'rgba(190,60,50,0.75)'; g.fillRect(w * 0.05, h * 0.5, w * 0.2, h * 0.03);
  g.fillStyle = 'rgba(24,28,60,0.9)'; g.fillRect(w * 0.37, h * 0.3, w * 0.2, h * 0.13);
  g.fillStyle = 'rgba(255,190,70,0.85)';
  for (let i = 0; i < 5; i++) { g.fillRect(w * 0.38, h * (0.315 + i * 0.022), w * (0.07 + r() * 0.05), 1.3); g.fillRect(w * 0.52, h * (0.315 + i * 0.022), w * 0.03, 1.3); }
  // pendant lamps with their glow
  for (let i = 0; i < 6; i++) {
    const x = w * (0.08 + i * 0.168), y = h * 0.22;
    const gl = g.createRadialGradient(x, y, 0, x, y, w * 0.07);
    gl.addColorStop(0, 'rgba(255,250,225,1)'); gl.addColorStop(0.25, 'rgba(255,236,180,0.6)'); gl.addColorStop(1, 'rgba(255,230,170,0)');
    g.fillStyle = gl; g.fillRect(x - w * 0.07, y - w * 0.07, w * 0.14, w * 0.14);
    g.strokeStyle = 'rgba(70,46,30,0.5)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, h * 0.13); g.lineTo(x, y - 3); g.stroke();
  }
  // polished floor with the lamps mirrored in it
  const fl = g.createLinearGradient(0, floorY, 0, h);
  fl.addColorStop(0, 'rgba(150,104,62,0.9)'); fl.addColorStop(0.3, 'rgba(196,150,96,0.8)'); fl.addColorStop(1, 'rgba(90,56,30,0.95)');
  g.fillStyle = fl; g.fillRect(0, floorY, w, h - floorY);
  // travellers: soft silhouettes at three depths (the far ones smaller, paler and higher up the floor)
  const person = (x, foot, H, a) => {
    const lean = (r() - 0.5) * 0.04 * H, stride = (r() < 0.6 ? 0.05 + r() * 0.07 : 0.02) * H, sh = (0.115 + r() * 0.03) * H;
    g.fillStyle = `rgba(${44 + (r() * 30 | 0)},${28 + (r() * 16 | 0)},${22 + (r() * 22 | 0)},${a})`;
    g.beginPath(); g.ellipse(x + lean, foot - H * 0.93, H * 0.058, H * 0.07, 0, 0, 7); g.fill();                   // head
    g.beginPath();                                                                                             // coat
    g.moveTo(x + lean - H * 0.03, foot - H * 0.86); g.quadraticCurveTo(x - sh, foot - H * 0.84, x - sh * 1.05, foot - H * 0.7);
    g.lineTo(x - sh * 0.95, foot - H * 0.46); g.lineTo(x + sh * 0.95, foot - H * 0.46); g.lineTo(x + sh * 1.05, foot - H * 0.7);
    g.quadraticCurveTo(x + sh, foot - H * 0.84, x + lean + H * 0.03, foot - H * 0.86); g.closePath(); g.fill();
    for (const d of [-1, 1]) {                                                                                 // legs
      g.beginPath(); g.moveTo(x + d * sh * 0.85, foot - H * 0.47); g.lineTo(x + d * sh * 0.1, foot - H * 0.47);
      g.lineTo(x + d * (stride + H * 0.012), foot); g.lineTo(x + d * (stride + H * 0.062), foot); g.closePath(); g.fill();
    }
    if (r() < 0.45) g.fillRect(x + (r() < 0.5 ? -1 : 1) * sh * 1.5 - H * 0.07, foot - H * 0.3, H * 0.14, H * 0.3);   // suitcase
    g.fillStyle = `rgba(40,24,14,${a * 0.28})`; g.beginPath(); g.ellipse(x, foot + H * 0.02, H * 0.2, H * 0.03, 0, 0, 7); g.fill();
  };
  g.save();
  try { g.filter = 'blur(0.6px)'; } catch (e) { /* no canvas filters */ }
  for (let i = 0; i < 9; i++) person(w * (0.04 + r() * 0.92), floorY + h * 0.012, h * (0.105 + r() * 0.02), 0.42);
  for (let i = 0; i < 7; i++) person(w * (0.03 + (i + r() * 0.8) * 0.135), floorY + h * 0.07, h * (0.165 + r() * 0.025), 0.62);
  for (let i = 0; i < 5; i++) person(w * (0.06 + (i + r() * 0.7) * 0.19), floorY + h * 0.17, h * (0.235 + r() * 0.03), 0.8);
  g.restore();
}

/** Mixed summer flowers of the station planters (rose, cream, yellow, mauve: the colours of train-study). */
function mixedFlowers(g, w, h, rng, hang) {
  foliage(g, w, h, rng, { leaf: [52, 96, 48], hang });
  const cols = [[233, 141, 146], [255, 246, 224], [247, 208, 138], [195, 162, 196], [214, 70, 84]];
  for (let i = 0; i < 130; i++) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * 0.95;
    const x = w / 2 + Math.cos(a) * rr * w * 0.42;
    let y = h / 2 + Math.sin(a) * rr * h * (hang ? 0.3 : 0.42);
    if (hang) y = h * 0.2 + rng() * h * 0.62 * (1 - Math.abs(x / w - 0.5) * 1.3);
    const c = cols[Math.floor(rng() * cols.length)], l = 0.75 + rng() * 0.3;
    g.fillStyle = `rgb(${Math.min(255, c[0] * l) | 0},${Math.min(255, c[1] * l) | 0},${Math.min(255, c[2] * l) | 0})`;
    const pr = w * (0.013 + rng() * 0.012);
    for (let p = 0; p < 5; p++) { const pa = p * 1.257 + rng(); g.beginPath(); g.arc(x + Math.cos(pa) * pr * 0.9, y + Math.sin(pa) * pr * 0.9, pr, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(120,80,20,0.8)'; g.beginPath(); g.arc(x, y, pr * 0.45, 0, 7); g.fill();
  }
}

function cloth(g, w, h) {
  const f = g.createLinearGradient(0, 0, w, 0); f.addColorStop(0, 'rgba(0,0,0,0.12)'); f.addColorStop(0.3, 'rgba(255,255,255,0.05)'); f.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = f; g.fillRect(0, 0, w, h);
}

function drawAll(g, add, names, rng) {
  add('blank', 16, 16, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); });
  add('nameA', 960, 180, (g, w, h) => bluePanel(g, w, h, rng, names[0], { px: 0.66 }));
  add('nameB', 960, 180, (g, w, h) => bluePanel(g, w, h, rng, names[1], { px: 0.66 }));

  // tallest first: ticket machine, clocks, posters and sheets
  add('ticket', 224, 448, (g, w, h) => ticketFront(g, w, h, rng));
  add('clockA', 320, 320, (g, w, h) => swissClock(g, w, h, 19, 42, 14));
  add('clockB', 320, 320, (g, w, h) => swissClock(g, w, h, 19, 43, 22));
  for (let i = 0; i < 3; i++) add('poster' + i, 224, 320, (g, w, h) => poster(g, w, h, rng, i, names));
  add('poster3', 224, 320, (g, w, h) => sheet(g, w, h, rng, 'D\u00e9part', '#f4d21f', `${names[0]}`));
  add('poster4', 224, 320, (g, w, h) => sheet(g, w, h, rng, 'Arriv\u00e9e', '#f1efe8', `${names[1]}`));

  for (let i = 0; i < 4; i++) add('win' + i, 176, 264, (g, w, h) => litWindow(g, w, h, rng, i));
  add('winDark', 176, 264, (g, w, h) => darkWindow(g, w, h, rng));
  add('hall', 400, 264, (g, w, h) => hall(g, w, h, rng));
  add('leaves', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [44, 82, 34] }));
  add('geranium', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [40, 84, 34], flower: [205, 36, 40], flowerN: 60 }));
  add('fleurs', 256, 256, (g, w, h) => mixedFlowers(g, w, h, rng, false));
  add('lavender', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [86, 104, 70], flower: [120, 86, 170], spikes: true }));
  add('hanging', 256, 256, (g, w, h) => mixedFlowers(g, w, h, rng, true));
  add('bougain', 256, 256, (g, w, h) => foliage(g, w, h, rng, { leaf: [40, 80, 34], flower: [233, 141, 146], flowerN: 120 }));
  add('wheel', 256, 256, (g, w, h) => bikeWheel(g, w, h));
  // flags: Switzerland (square), Vaud (white over green), Genève (yellow and red)
  add('flag', 180, 180, (g, w, h) => {
    g.fillStyle = '#d2222d'; g.fillRect(0, 0, w, h); g.fillStyle = '#fbfbf8';
    g.fillRect(w * 0.4, h * 0.19, w * 0.2, h * 0.62); g.fillRect(w * 0.19, h * 0.4, w * 0.62, h * 0.2); cloth(g, w, h);
  });
  add('flagVD', 270, 180, (g, w, h) => {
    g.fillStyle = '#f6f5ef'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#1f8a3b'; g.fillRect(0, h / 2, w, h / 2);
    g.fillStyle = '#c9a227'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${h * 0.1}px ${SANS}`;
    g.fillText('LIBERT\u00c9', w / 2, h * 0.2); g.fillText('ET PATRIE', w / 2, h * 0.34); cloth(g, w, h);
  });
  add('flagGE', 270, 180, (g, w, h) => { g.fillStyle = '#f2c61f'; g.fillRect(0, 0, w / 2, h); g.fillStyle = '#d2222d'; g.fillRect(w / 2, 0, w / 2, h); cloth(g, w, h); });
  add('manhole', 128, 128, (g, w, h) => manhole(g, w, h));

  const dest = names[1], orig = names[0];
  add('ledA', 660, 228, (g, w, h) => display(g, w, h, 'D\u00e9part', '19:42', [
    ['19:42', 'RE', dest, '2', ''], ['19:45', 'S3', 'Allaman', '4', ''], ['19:51', 'IR', 'Brig', '1', ''], ['20:12', 'RE', dest, '2', ''],
  ]));
  add('ledB', 660, 228, (g, w, h) => display(g, w, h, 'Arriv\u00e9e', '19:43', [
    ['19:43', 'RE', orig, '1', ''], ['19:48', 'IR', 'Brig', '3', '+3\u2032'], ['19:56', 'S3', 'Coppet', '2', ''], ['20:13', 'RE', orig, '1', ''],
  ]));
  for (const s of 'ABCD') add('sec' + s, 128, 128, (g, w, h) => bluePanel(g, w, h, rng, s, { px: 0.72, soil: 0.6 }));
  for (let i = 1; i <= 4; i++) add('voie' + i, 128, 128, (g, w, h) => bluePanel(g, w, h, rng, String(i), { px: 0.74, y: 0.52, soil: 0.6 }));

  add('sortieR', 400, 112, (g, w, h) => arrowPanel(g, w, h, rng, 'Sortie', 1));
  add('sortieL', 400, 112, (g, w, h) => arrowPanel(g, w, h, rng, 'Sortie', -1));
  add('billets', 400, 112, (g, w, h) => arrowPanel(g, w, h, rng, 'Billets', 0));
  add('attente', 520, 112, (g, w, h) => arrowPanel(g, w, h, rng, 'Salle d\u2019attente', 0));
  add('buffet', 520, 112, (g, w, h) => {
    g.fillStyle = '#efe6cf'; g.fillRect(0, 0, w, h); g.fillStyle = '#7c1f17'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${h * 0.5}px Georgia, "Times New Roman", "Liberation Serif", serif`; g.fillText('Buffet de la Gare', w / 2, h * 0.54); soil(g, w, h, rng, 1.5);
  });
  add('lac', 400, 112, (g, w, h) => arrowPanel(g, w, h, rng, 'Lac \u00b7 Ville', 1));
  add('taxi', 256, 96, (g, w, h) => { g.fillStyle = YELLOW; g.fillRect(0, 0, w, h); g.fillStyle = '#151515'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${h * 0.6}px ${SANS}`; g.fillText('TAXI', w / 2, h * 0.55); soil(g, w, h, rng); });
  add('pVelo', 128, 128, (g, w, h) => bluePanel(g, w, h, rng, 'P', { px: 0.6, y: 0.42, sub: 'V\u00e9los' }));
  add('voie1o', 8, 8, (g, w, h) => { g.fillStyle = BLUE; g.fillRect(0, 0, w, h); });
  // smoking zone: a cigarette pictogram on white, framed in yellow like the marking on the platform
  add('fumeur', 128, 128, (g, w, h) => {
    g.fillStyle = '#f6f5ef'; g.fillRect(0, 0, w, h); g.strokeStyle = YELLOW; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#1a1a1a'; g.fillRect(w * 0.2, h * 0.52, w * 0.46, h * 0.1); g.fillStyle = '#c96a2a'; g.fillRect(w * 0.66, h * 0.52, w * 0.12, h * 0.1);
    g.strokeStyle = '#555'; g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.74, h * 0.46); g.bezierCurveTo(w * 0.66, h * 0.36, w * 0.84, h * 0.32, w * 0.74, h * 0.2); g.stroke();
    soil(g, w, h, rng, 0.6);
  });
  add('warn', 448, 160, (g, w, h) => {
    g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, w, h);
    g.strokeStyle = RED; g.lineWidth = 9; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#141414'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${h * 0.2}px ${SANS}`; g.fillText('Il est interdit de traverser', w / 2, h * 0.3); g.fillText('les voies', w / 2, h * 0.52);
    g.font = `400 ${h * 0.13}px ${SANS}`; g.fillText('\u00dcberschreiten der Gleise verboten', w / 2, h * 0.78);
    speckle(g, w, h, rng, 40, '#3a2a1c', 1.8, 0.2);
  });
}
