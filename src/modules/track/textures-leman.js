// Léman route: the sign atlas (512 x 512, sRGB) with CFF-style lineside lettering. Same contract as makeSignAtlas()
// in textures.js: `rects` are (u0, v0, u1, v1) with v up, and `white` is a plain patch for untextured geometry.
import * as THREE from 'three';
import { canvasTexture } from '../../core/textures.js';

/**
 * labels: { km: [[km, hectometre], ...] (up to 14), sigA, sigB, sigD (signal designations), mast: [top, bottom],
 *           cabinet, speeds: { start, announce, execute } (figures in tens of km/h, as on Swiss speed boards) }
 */
export function makeLemanSignAtlas(labels) {
  const W = 512, H = 512;
  const rects = {};
  const reg = (name, x, y, w, h) => { rects[name] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]; };
  const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const tex = canvasTexture(W, H, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    reg('white', 4, 4, 24, 24);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // --- speed boards: black figure (tens of km/h) on a white board; the announcement board is orange ---
    const speed = (name, txt, x, y, bg) => {
      g.fillStyle = '#16161a'; g.fillRect(x, y, 96, 128);
      g.fillStyle = bg; g.fillRect(x + 5, y + 5, 86, 118);
      g.fillStyle = '#121214'; g.font = `700 ${txt.length > 1 ? 62 : 84}px ${FONT}`;
      g.fillText(txt, x + 48, y + 68);
      reg(name, x, y, 96, 128);
    };
    speed('speedStart', labels.speeds.start, 36, 0, '#f1efe6');
    speed('speedAnnounce', labels.speeds.announce, 136, 0, '#e8891c');
    speed('speedExecute', labels.speeds.execute, 236, 0, '#f1efe6');
    // --- buffer stop board: red with a white edge ---
    g.fillStyle = '#eeece4'; g.fillRect(336, 0, 96, 64); g.fillStyle = '#b3161c'; g.fillRect(343, 7, 82, 50);
    reg('bufferBoard', 336, 0, 96, 64);
    // --- section insulator / "pantograph" style small blue information plate used on gantry legs ---
    g.fillStyle = '#1d4f9c'; g.fillRect(336, 68, 64, 60); g.fillStyle = '#f2f2ee'; g.font = `700 30px ${FONT}`;
    g.fillText(labels.gantry || 'A', 368, 100);
    reg('legPlate', 336, 68, 64, 60);
    // --- hectometre plates: white enamel, kilometre above a line, hectometre below ---
    const km = (name, big, small, x, y) => {
      g.fillStyle = '#eeede6'; g.fillRect(x, y, 56, 84);
      g.strokeStyle = '#17171a'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, 52, 80);
      g.fillStyle = '#131316'; g.font = `700 ${big.length > 1 ? 30 : 34}px ${FONT}`; g.fillText(big, x + 28, y + 26);
      g.fillRect(x + 8, y + 45, 40, 2.5);
      g.font = `700 30px ${FONT}`; g.fillText(small, x + 28, y + 66);
      reg(name, x, y, 56, 84);
    };
    labels.km.slice(0, 14).forEach(([b, s], i) => km('km' + i, String(b), String(s), 4 + (i % 8) * 60, 136 + Math.floor(i / 8) * 88));
    // --- signal designation plates (white on black) ---
    const plate = (name, txt, x, y) => {
      g.fillStyle = '#0d0d0f'; g.fillRect(x, y, 96, 40);
      g.strokeStyle = '#e8e6de'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, 92, 36);
      g.fillStyle = '#f0eee6'; g.font = `700 23px ${FONT}`; g.fillText(txt, x + 48, y + 21);
      reg(name, x, y, 96, 40);
    };
    plate('sigA', labels.sigA, 4, 316); plate('sigB', labels.sigB, 104, 316); plate('sigD', labels.sigD, 204, 316);
    // --- mast number plate (black on white, portrait) ---
    g.fillStyle = '#ecebe4'; g.fillRect(304, 316, 40, 56); g.fillStyle = '#111'; g.font = `700 19px ${FONT}`;
    g.fillText(labels.mast[0], 324, 332); g.fillText(labels.mast[1], 324, 356); reg('mastPlate', 304, 316, 40, 56);
    // --- electrical hazard sticker + cabinet label ---
    g.fillStyle = '#e9b90c'; g.beginPath(); g.moveTo(384, 318); g.lineTo(416, 372); g.lineTo(352, 372); g.closePath(); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(387, 334); g.lineTo(378, 352); g.lineTo(385, 352); g.lineTo(380, 366); g.lineTo(393, 346); g.lineTo(386, 346); g.closePath(); g.fill();
    reg('hazard', 350, 316, 68, 58);
    g.fillStyle = '#e4e2da'; g.fillRect(4, 360, 96, 40); g.fillStyle = '#222'; g.font = `600 12px ${FONT}`;
    g.fillText('ENCLENCHEMENT', 52, 373); g.font = `700 15px ${FONT}`; g.fillText(labels.cabinet, 52, 390);
    reg('cabinetLabel', 4, 360, 96, 40);
    // --- cable trough lids (tileable strip) ---
    const ty = 420;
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
