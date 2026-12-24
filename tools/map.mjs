// Renders a top-down debug map of the world definition to shots/map.png  (node tools/map.mjs [scale])
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { world } from '../src/core/world.js';

const scale = parseFloat(process.argv[2] || '1.5'); // metres per pixel
const { x0, x1, z0, z1 } = { x0: -700, x1: 700, z0: -800, z1: 1700 };
// image: x axis = world z (north to the right), y axis = world x (sea at the top)
const W = Math.floor((z1 - z0) / scale), H = Math.floor((x1 - x0) / scale);
const buf = Buffer.alloc(W * H * 3);
const c = {};
let minH = 1e9, maxH = -1e9;
for (let py = 0; py < H; py++) {
  for (let px = 0; px < W; px++) {
    const z = z0 + px * scale, x = x0 + py * scale;
    const h = world.height(x, z);
    minH = Math.min(minH, h); maxH = Math.max(maxH, h);
    let r, g, b;
    if (h < 0) { const d = Math.min(1, -h / 12); r = 60 - 50 * d; g = 170 - 110 * d; b = 190 - 70 * d; }
    else if (h < 2.2) { r = 232; g = 214; b = 170; }
    else if (h < 7) { const t = (h - 2.2) / 4.8; r = 222 - 90 * t; g = 205 - 40 * t; b = 150 - 70 * t; }
    else { const t = Math.min(1, (h - 7) / 110); r = 120 - 60 * t; g = 160 - 70 * t; b = 80 - 30 * t; }
    // contour lines
    if (h > 0 && Math.abs((h % 5) - 2.5) > 2.42) { r *= 0.8; g *= 0.8; b *= 0.8; }
    const n = world.track.nearest(x, z, c);
    if (n.found && n.dist < 1.2) { r = 30; g = 30; b = 30; if (n.s > world.bridge.s0 && n.s < world.bridge.s1) { r = 220; g = 30; b = 200; } }
    for (const st of world.stations) {
      const p = st.platform;
      if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) { r = 220; g = 40; b = 40; }
    }
    const i = (py * W + px) * 3;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b;
  }
}
mkdirSync('shots', { recursive: true });
writeFileSync('shots/map.ppm', Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'shots/map.ppm', 'shots/map.png']);
console.log(`map ${W}x${H}  height range ${minH.toFixed(1)} .. ${maxH.toFixed(1)}  track length ${world.track.length.toFixed(1)} m`);
for (const st of world.stations) console.log(st.name, 'stopS', st.stopS.toFixed(1), 'railY', st.railY.toFixed(2), 'natural-ish h at platform', world.height(st.trackX + 12, st.stopZ - 30).toFixed(2));
console.log('ride distance', (world.stations[1].stopS - world.stations[0].stopS).toFixed(1));
console.log('bridge', world.bridge);
// profile across the beach run
for (const z of [20, 380, 548, 760, 1000]) {
  const tx = world.track.xAtZ(z);
  const row = [];
  for (let dx = -160; dx <= 120; dx += 20) row.push(`${dx}:${world.height(tx + dx, z).toFixed(1)}`);
  console.log(`z=${z} trackX=${tx.toFixed(1)} shoreX=${world.shoreX(z).toFixed(1)} rail=${world.track.pointAt(world.track.sAtZ(z)).y.toFixed(2)} | ${row.join(' ')}`);
}
let maxC = 0; for (let s = 0; s < world.track.length; s += 5) maxC = Math.max(maxC, Math.abs(world.track.curvatureAt(s)));
console.log('max curvature', maxC.toFixed(5), 'min radius', (1 / maxC).toFixed(0), 'm');
