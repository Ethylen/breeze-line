// Renders a top-down debug map of the world definition to shots/map-<route>.png
//   node tools/map.mjs [metres per pixel] [coast|leman]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const scale = parseFloat(process.argv[2] || '1.5'); // metres per pixel
if (process.argv[3]) process.env.BL_ROUTE = process.argv[3];
const { world } = await import('../src/core/world.js');
const leman = world.id === 'leman';
const { x0, x1, z0, z1 } = leman ? { x0: -760, x1: 900, z0: -700, z1: 2000 } : { x0: -700, x1: 700, z0: -800, z1: 1700 };
// image: x axis = world z (direction of travel to the right), y axis = world x (-X at the top)
const W = Math.floor((z1 - z0) / scale), H = Math.floor((x1 - x0) / scale);
const buf = Buffer.alloc(W * H * 3);
const c = {}, cv = {};
let minH = 1e9, maxH = -1e9;
for (let py = 0; py < H; py++) {
  for (let px = 0; px < W; px++) {
    const z = z0 + px * scale, x = x0 + py * scale;
    const h = world.height(x, z);
    minH = Math.min(minH, h); maxH = Math.max(maxH, h);
    let r, g, b;
    if (h < 0) { const d = Math.min(1, -h / 12); r = 60 - 50 * d; g = 170 - 110 * d; b = 190 - 70 * d; }
    else if (!leman && h < 2.2) { r = 232; g = 214; b = 170; }
    else if (!leman && h < 7) { const t = (h - 2.2) / 4.8; r = 222 - 90 * t; g = 205 - 40 * t; b = 150 - 70 * t; }
    else { const t = Math.min(1, (h - (leman ? 0 : 7)) / 110); r = 120 - 60 * t; g = 160 - 70 * t; b = 80 - 30 * t; }
    if (leman && h >= 0) {
      world.cover(x, z, cv);
      if (cv.vine > 0.5) { const st = Math.abs(((x * -cv.rowZ + z * cv.rowX) / 6) % 1); r = st < 0.5 ? 150 : 120; g = 175; b = 70; }
      if (cv.forest > 0.5) { r = 40; g = 95; b = 60; }
      if (cv.urban > 0.5) { r = 190; g = 170; b = 160; }
      if (cv.quay > 0.5) { r = 230; g = 225; b = 215; }
      if (Number.isFinite(world.sunLimit(x, z))) { r = Math.min(255, r + 50); b *= 0.6; }
    }
    // contour lines
    if (h > 0 && Math.abs((h % 5) - 2.5) > 2.42) { r *= 0.8; g *= 0.8; b *= 0.8; }
    const n = world.track.nearest(x, z, c);
    if (n.found && n.dist < 1.2) { r = 30; g = 30; b = 30; if (world.bridge && n.s > world.bridge.s0 && n.s < world.bridge.s1) { r = 220; g = 30; b = 200; } }
    for (const st of world.stations) {
      const p = st.platform;
      if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) { r = 220; g = 40; b = 40; }
      const bd = st.building;
      if (Math.abs(x - bd.x) < bd.w / 2 && Math.abs(z - bd.z) < bd.l / 2) { r = 120; g = 60; b = 140; }
    }
    for (const lm of world.landmarks || []) if (Math.hypot(x - lm.x, z - lm.z) < lm.r) { r = 250; g = 200; b = 40; }
    const i = (py * W + px) * 3;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b;
  }
}
mkdirSync('shots', { recursive: true });
const out = `shots/map-${world.id}`;
writeFileSync(`${out}.ppm`, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${out}.ppm`, `${out}.png`]);
console.log(`${out}.png ${W}x${H}  height range ${minH.toFixed(1)} .. ${maxH.toFixed(1)}  track length ${world.track.length.toFixed(1)} m`);
for (const st of world.stations) console.log(st.name, 'stopS', st.stopS.toFixed(1), 'railY', st.railY.toFixed(2), 'h beside the platform', world.height(st.trackX + 12, st.stopZ - 30).toFixed(2));
console.log('ride distance', (world.stations[1].stopS - world.stations[0].stopS).toFixed(1));
console.log('bridge', world.bridge);
const zs = leman ? [-100, 20, 150, 300, 430, 520, 600, 700, 766, 884, 1000, 1100, 1218, 1330, 1500, 1642, 1800] : [20, 380, 548, 760, 1000];
for (const z of zs) {
  const tx = world.track.xAtZ(z);
  const row = [];
  for (let dx = leman ? -400 : -160; dx <= (leman ? 320 : 120); dx += leman ? 40 : 20) row.push(`${dx}:${world.height(tx + dx, z).toFixed(1)}`);
  console.log(`z=${z} trackX=${tx.toFixed(1)} shoreX=${world.shoreX(z).toFixed(1)} rail=${world.track.pointAt(world.track.sAtZ(z)).y.toFixed(2)} | ${row.join(' ')}`);
}
let maxC = 0, maxG = 0; const a = world.track.pointAt(0).clone();
for (let s = 0; s < world.track.length; s += 5) { maxC = Math.max(maxC, Math.abs(world.track.curvatureAt(s))); const p = world.track.pointAt(s + 5); maxG = Math.max(maxG, Math.abs(p.y - a.y) / 5); a.copy(p); }
console.log('max curvature', maxC.toFixed(5), 'min radius', (1 / maxC).toFixed(0), 'm', ' max gradient', (maxG * 100).toFixed(2), '%');
