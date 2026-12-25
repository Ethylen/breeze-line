// Reusable prop parts: houses and flags (used by the lighthouse compound and the villages).
import * as THREE from 'three';
import { C, T, SURF } from './kit.js';
import { makeRng } from '../../core/noise.js';

// Unit gable roof prism: footprint 1 x 1 centred on the origin, ridge along z at height 1.
function gableGeometry() {
  const p = [], n = [], u = [];
  const quad = (a, b, c, d, nx, ny, nz) => { for (const v of [a, b, c, a, c, d]) { p.push(...v); n.push(nx, ny, nz); u.push(v[2], v[1] + Math.abs(v[0])); } };
  const s = Math.SQRT1_2;
  quad([-0.5, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5], [-0.5, 0, -0.5], -s, s, 0);
  quad([0.5, 0, -0.5], [0, 1, -0.5], [0, 1, 0.5], [0.5, 0, 0.5], s, s, 0);
  for (const z of [0.5, -0.5]) {
    const tri = z > 0 ? [[-0.5, 0, z], [0.5, 0, z], [0, 1, z]] : [[0.5, 0, z], [-0.5, 0, z], [0, 1, z]];
    for (const v of tri) { p.push(...v); n.push(0, 0, Math.sign(z)); u.push(v[0], v[1]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  return g;
}
const GABLE = gableGeometry();

/** A small Mediterranean house standing on the terrain (with a plinth so it works on slopes). */
export function addHouse(P, b, o) {
  const { world } = P.ctx;
  const { x, z, w, d, storeys = 1, yaw = 0, wall, roof, lit = 0.5, shutters = C(0x2f4a3c), chimneys = 1, seed = 1, storeyH = 2.8 } = o;
  const rng = makeRng(seed * 7919 + 13);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  let y0 = Infinity, y1 = -Infinity;
  for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) { const [px, pz] = at(lx, lz); const h = world.height(px, pz); y0 = Math.min(y0, h); y1 = Math.max(y1, h); }
  const base = y1 + 0.15, H = storeys * storeyH, plinth = base - y0 + 0.8;
  b.box(w + 0.2, plinth, d + 0.2, T(x, base - plinth / 2, z, yaw), { color: C(0x8a8170), surf: SURF.STONE, rough: 0.95 });
  b.box(w, H, d, T(x, base + H / 2, z, yaw), { color: wall, surf: SURF.STUCCO, rough: 0.9 });
  const rh = Math.min(w, d) * 0.28;
  b.add(GABLE, T(x, base + H, z, yaw + (w > d ? Math.PI / 2 : 0)), { color: roof, surf: SURF.TILES, rough: 0.85, s: w > d ? [d + 0.7, rh, w + 0.7] : [w + 0.7, rh, d + 0.7] });
  // windows on the long sides and one gable, shutters beside them, a door
  const face = (lx, lz, fyaw, n, len) => {
    for (let k = 0; k < storeys; k++) for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      const ox = lx + (lz === 0 ? 0 : t * len), oz = lz + (lz === 0 ? t * len : 0);
      const [px, pz] = at(ox, oz);
      const on = rng() < lit, door = k === 0 && i === 0 && lz > 0;
      const wy = base + k * storeyH + (door ? 1.05 : 1.55), wh = door ? 2.1 : 1.25;
      b.box(0.9, wh, 0.12, T(px, wy, pz, yaw + fyaw), door ? { color: shutters, surf: SURF.PLANKS, rough: 0.7 } : { color: on ? C(0xffb061) : C(0x0d1217), surf: SURF.WINDOW, rough: 0.2, emis: on ? 2.6 : 0 });
      if (!door) for (const sd of [-1, 1]) {
        const [sx, sz] = at(ox + (lz === 0 ? 0 : sd * 0.68), oz + (lz === 0 ? sd * 0.68 : 0));
        b.box(0.42, wh, 0.1, T(sx, wy, sz, yaw + fyaw), { color: shutters, surf: SURF.PLANKS, rough: 0.75 });
      }
    }
  };
  face(0, d / 2, 0, Math.max(2, Math.floor(w / 2.6)), w);
  face(0, -d / 2, Math.PI, Math.max(2, Math.floor(w / 2.6)), w);
  face(w / 2, 0, Math.PI / 2, Math.max(1, Math.floor(d / 3.2)), d);
  for (let i = 0; i < chimneys; i++) {
    const [px, pz] = at((rng() - 0.5) * w * 0.5, (rng() - 0.5) * d * 0.3);
    b.box(0.55, 1.5, 0.55, T(px, base + H + rh * 0.75, pz, yaw), { color: wall, surf: SURF.STUCCO, rough: 0.9 });
  }
  return { y: base, height: H + rh };
}

/** A flag streaming downwind from (x, y, z) (y = top of the hoist). */
export function addFlag(P, { x, y, z, w, h, colors, stripes = 'h', phase = 0 }) {
  const wd = P.ctx.CONFIG.wind.dir;
  const yaw = Math.atan2(-wd.y, wd.x);                 // local +x -> downwind
  const n = colors.length;
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(w, h / n, 12, 2);
    g.translate(w / 2, -h / n * (i + 0.5), 0);
    P.cloth.add(g, T(x, y, z, yaw), {
      color: colors[i], surf: SURF.CLOTH, rough: 0.8, wind: [0.34, phase, 0.5], uvScale: [w, h],
      vert: (p, v) => { const k = Math.min(1, p.x / w); v.amp = 0.34 * k; v.droop = 0.5 * k * k; },
    });
  }
}
