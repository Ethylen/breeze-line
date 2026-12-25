// Léman props: the lake-side slope below Lausanne station (the descent to Ouchy) as seen from the window seat.
// Terraced gardens right below the line, then villas on garden terraces stepping down to the lake, then the larger
// houses of Ouchy by the shore. Every roof stays under the sight line from the seat to the lake, and nothing stands
// within 25 m of the line. Everything goes into the town's own builder (no extra draw call).
import * as THREE from 'three';
import { makeRng } from '../../../core/noise.js';
import { C, T } from '../kit.js';
import { LS, FS, quad } from './material.js';
import { addBuilding, frame, roof } from './buildings.js';

const STONE = [0x9a9384, 0x8c8676, 0xa39a86].map((h) => C(h));
const LAWN = [[0.085, 0.165, 0.045], [0.10, 0.18, 0.05], [0.075, 0.15, 0.05], [0.12, 0.17, 0.055]];
const HEDGE = [[0.035, 0.085, 0.03], [0.045, 0.10, 0.035], [0.03, 0.07, 0.035]];
const LEAF = [[0.05, 0.11, 0.035], [0.065, 0.12, 0.03], [0.04, 0.09, 0.04], [0.085, 0.12, 0.035]];
const CYPRESS = [0.022, 0.055, 0.03];
const GRAVEL = C(0x8f8676), SOIL = C(0x5a4836), BARK = C(0x4c4033), SHEDW = C(0x6e5a44);

let BLOB0 = null, BLOB1 = null, BLOB2 = null, CONE = null;
function blobs() {
  if (BLOB0) return;
  BLOB0 = new THREE.IcosahedronGeometry(1, 0); BLOB1 = new THREE.IcosahedronGeometry(1, 1); BLOB2 = new THREE.IcosahedronGeometry(1, 2);
  for (const g of [BLOB0, BLOB1, BLOB2]) {                       // smooth, slightly lumpy
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const k = (1 + 0.16 * Math.sin(x * 5.1 + y * 3.3) * Math.cos(z * 4.7 + y * 2.1) + (g === BLOB2 ? 0.1 * Math.sin(x * 11.3 + z * 7.7) * Math.sin(y * 9.1 + z * 4.3) : 0)) * (y < -0.2 ? 1 + 0.5 * (y + 0.2) : 1);
      N.setXYZ(i, x, y, z); P.setXYZ(i, x * k, y * k, z * k);
    }
  }
  for (const g of [BLOB0, BLOB1, BLOB2]) {                // welded copies for blob(): position doubles as the normal
    const P = g.attributes.position, map = new Map(), pos = [], nor = [], idx = [];
    for (let i = 0; i < P.count; i++) {
      const N = g.attributes.normal, key = `${N.getX(i).toFixed(4)},${N.getY(i).toFixed(4)},${N.getZ(i).toFixed(4)}`;
      let j = map.get(key);
      if (j === undefined) { j = pos.length / 3; map.set(key, j); pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); }
      idx.push(j);
    }
    g.userData.weld = { pos, nor, idx, n: pos.length / 3 };
  }
  CONE = new THREE.ConeGeometry(1, 1, 7, 2, true); CONE.translate(0, 0.5, 0);
  { const P = CONE.attributes.position;                   // bulge the middle: a columnar tree, not a traffic cone
    for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y > 0.3 && y < 0.7) P.setXYZ(i, P.getX(i) * 1.55, y - 0.12, P.getZ(i) * 1.55); }
    CONE.computeVertexNormals(); }
}

/** A cheap shrub / small crown for other files (lineside.js): one lumpy blob, base on the ground at y. */
export function foliage(b, x, y, z, r, h, yaw, col, fine) {
  blobs();
  blob(b, fine ? BLOB1 : BLOB0, x, y + h * 0.45, z, r, h * 0.55, r, yaw, col);
}

/** A foliage lump written straight into the builder: unit blob scaled (sx, sy, sz), turned by yaw, centred at (x, y, z). */
function blob(b, geo, x, y, z, sx, sy, sz, yaw, col) {
  const { pos, nor, idx, n } = geo.userData.weld;
  const c = Math.cos(yaw), s = Math.sin(yaw), base = b.count;
  for (let i = 0; i < n; i++) {
    const px = pos[i * 3] * sx, py = pos[i * 3 + 1] * sy, pz = pos[i * 3 + 2] * sz;
    let nx = nor[i * 3] / sx, ny = nor[i * 3 + 1] / sy, nz = nor[i * 3 + 2] / sz;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    b.pos.push(x + px * c + pz * s, y + py, z - px * s + pz * c);
    b.nor.push(nx * c + nz * s, ny, -nx * s + nz * c);
    b.uv.push(px * 0.7, pz * 0.7 + py * 0.7);
    b.col.push(col[0], col[1], col[2]); b.fx.push(0, 0.95, LS.LEAF, 0);
  }
  for (let i = 0; i < idx.length; i++) b.idx.push(base + idx[i]);
  b.count += n; b.parts++;
}

/**
 * tools: { site(x, z, w, d, yaw, town, o), list, keepOut, railAt(z), walls, tiles, cityWalls, slate }
 * Returns the number of houses built.
 */
export function buildHillside(L, b, town, tools) {
  const { world, quality } = L.ctx;
  const low = quality.level === 0;
  const track = world.track;
  const rng = makeRng(L.seed + 9101);
  const cv = {};
  blobs();
  const pick = (a) => a[(rng() * a.length) | 0];
  const clampZ = (z) => Math.max((track.zMin ?? -890) + 10, Math.min((track.zMax ?? 1890) - 10, z));
  const wave = (z) => 7 * Math.sin(z * 0.011 + 1.3) + 4 * Math.sin(z * 0.029 + 0.4);
  const lineX = (z, d) => track.xAtZ(clampZ(z)) + d + wave(z) * Math.min(1, (d - 20) / 40);
  const eyeAt = (z) => tools.railAt(z) + 2.2;
  /** highest roof at lateral distance d that leaves the lake visible over it from the window seat */
  const capAt = (z, d) => eyeAt(z) - 0.6 - 0.011 * d;

  const bedFx = [0, 0.95, LS.LEAF, 0], BEDG = [0.07, 0.13, 0.04];
  const lawnFx = [0, 0.95, LS.LAWN, 0], stoneFx = [0, 0.9, LS.STONE, 0], gravFx = [0, 0.95, LS.ASPHALT, 0];
  let houses = 0;

  function shrub(x, y, z, r, h, col, fine) {
    blob(b, fine && r > 1.1 ? BLOB1 : BLOB0, x, y + h * 0.42, z, r, h * 0.5, r * (0.85 + 0.3 * rng()), rng() * 6.28, col);
  }
  /** A garden tree: trunk and a crown of several overlapping lumps (an irregular outline, never a ball). */
  function tree(x, y, z, h, r, fine) {
    b.cyl(0.18, 0.12, h * 0.55, 5, T(x, y, z), { color: BARK, rough: 0.95, surf: LS.PLANKS, open: true });
    const col = pick(LEAF), n = fine === 2 ? 4 : fine ? 2 : fine === 0 ? 3 : 2, geo = fine === 2 ? BLOB1 : BLOB0;
    for (let i = 0; i < n; i++) {
      const a = rng() * 6.28, k = i === 0 ? 0 : 0.45 + 0.25 * rng(), s = i === 0 ? 0.82 : 0.5 + 0.22 * rng(), sh = 0.85 + 0.3 * rng();
      blob(b, geo, x + Math.sin(a) * r * k, y + h * (0.66 + (i === 0 ? 0 : (rng() - 0.35) * 0.3)), z + Math.cos(a) * r * k, r * s, h * 0.34 * s * 1.05, r * s * (0.9 + 0.2 * rng()), rng() * 6.28, [col[0] * sh, col[1] * sh, col[2] * sh]);
    }
  }
  function cypress(x, y, z, h, r) {
    b.add(CONE, T(x, y + 0.3, z, rng() * 6.28), { color: CYPRESS, rough: 0.95, surf: LS.LEAF, s: [r, h, r], uvScale: [3, h] });
    tools.list.push({ x, z, r: r + 0.5, top: y + h });
  }

  // bands of plots parallel to the line: [d0, d1, kind]
  const bands = [
    [12, 24, 0], [26, 43, 0], [45.5, 62, 0], [64.5, 81, 0], [83.5, 100, 0],
    [106, 130, 1], [137, 161, 1], [168, 192, 1], [199, 223, 1], [230, 256, 2], [263, 287, 2],
  ];
  const Z0 = town.z - town.rz - 20, Z1 = town.z + town.rz + 20;
  for (let bi = 0; bi < bands.length; bi++) {
    const [d0, d1, kind] = bands[bi];
    const dm = (d0 + d1) / 2, wd = d1 - d0;
    let z = Z0 + rng() * 12;
    while (z < Z1) {
      const len = kind === 0 ? 12 + rng() * 11 : kind === 1 ? 15 + rng() * 8 : 24 + rng() * 12;
      const gap = rng() < 0.14 ? 5.5 : 1.6 + rng() * 1.6;
      const zc = z + len / 2; z += len + gap;
      const r0 = rng(), r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng(), r6 = rng(), sd = rng() * 3999;
      const lawnC = pick(LAWN), hedgeC = pick(HEDGE), wallC = pick(tools.walls), tile = pick(tools.tiles), stoneC = pick(STONE);
      if (r0 < 0.06 || (low && kind === 0 && d0 > 25 && r6 < 0.4)) continue;   // a lane, a gap
      const x = lineX(zc, dm);
      const yaw = Math.atan((lineX(zc + 4, dm) - lineX(zc - 4, dm)) / 8);
      const F = frame(x, zc, yaw);
      const hw = wd / 2, hl = len / 2;
      const cs = [F(-hw, -hl), F(hw, -hl), F(hw, hl), F(-hw, hl)];
      let y0 = Infinity, y1 = -Infinity, ok = true;
      for (let i = 0; i < 4 && ok; i++) {
        const [px, pz] = cs[i];
        if (world.shoreDist(px, pz) < 9 || world.inletMask(px, pz) > 0) ok = false;
        if (d0 < 25) for (const st of world.stations) if (px > st.yard.x0 - 2 && px < st.yard.x1 + 1.5 && pz > st.yard.z0 - 4 && pz < st.yard.z1 + 4) ok = false;
        for (const k of tools.keepOut) if (Math.hypot(px - k.x, pz - k.z) < k.r) ok = false;
        const h = world.height(px, pz);
        y0 = Math.min(y0, h); y1 = Math.max(y1, h);
      }
      if (!ok || y0 < 1.3 || y1 - y0 > 3.4) continue;
      for (const k of tools.keepOut) if (Math.hypot(x - k.x, zc - k.z) < k.r + Math.max(hw, hl)) ok = false;
      if (!ok) continue;
      world.cover(x, zc, cv);
      if (cv.town !== town.index || cv.urban < 0.2 + 0.45 * r1) continue;
      const far = zc < -230 || low;                              // behind the station throat: hardly ever seen
      const fine = !far && dm < 70 && zc > -170;                 // what the window seat sees close up
      const yT = y1 + 0.1, yB = y0 - 0.5;
      const cap = capAt(zc, dm), avail = cap - yT;

      if (L.footprints) L.footprints.push({ x, z: zc, w: wd, d: len, yaw });
      // the terrace: lawn and its retaining walls
      const P = cs.map((q) => [q[0], yT, q[1]]);
      quad(b, P[0], P[3], P[2], P[1], [0, 0], [0, len], [wd, len], [wd, 0], lawnC, lawnFx);
      for (let i = 0; i < 4; i++) {
        const A = cs[i], B = cs[(i + 1) % 4], wl = i % 2 ? len : wd;
        quad(b, [B[0], yB, B[1]], [A[0], yB, A[1]], [A[0], yT + 0.02, A[1]], [B[0], yT + 0.02, B[1]], [0, 0], [wl, 0], [wl, yT - yB], [0, yT - yB], stoneC, stoneFx);
      }
      // hedges along some edges (never higher than the sight line)
      const hh = Math.min(0.7 + r2 * (kind ? 0.9 : 0.5), Math.max(0.5, avail + 0.6));
      const edge = (i, h, inset = 0.45) => {
        const along = i % 2 ? len : wd, lx = i === 1 ? hw - inset : i === 3 ? -hw + inset : 0, lz = i === 0 ? -hl + inset : i === 2 ? hl - inset : 0;
        const [px, pz] = F(lx, lz);
        b.box(i % 2 ? 0.7 : along - 0.3, h, i % 2 ? along - 0.3 : 0.7, T(px, yT + h / 2 - 0.02, pz, yaw), { color: hedgeC, rough: 0.95, surf: LS.LEAF });
      };
      if (low) { if (kind && r3 < 0.6) edge(3, hh); }
      else if (kind) {
        if (r3 < 0.75) edge(3, hh);                              // towards the line
        if (r3 > 0.35) edge(r4 < 0.5 ? 0 : 2, hh * 0.9);
        if (!far && r3 > 0.6) edge(1, hh * 0.8);
      } else if (r3 < 0.3 && d0 > 25) edge(r4 < 0.5 ? 0 : 3, hh);

      let built = false;
      if (kind > 0) {
        // a house on its garden terrace
        const big = kind === 2 && avail > 10.2 && r5 < 0.8;
        const w = big ? 12.5 : Math.min(wd - 9, 8 + r4 * 2.6), d = big ? len - 7 - r6 * 4 : Math.min(len - 5, 9 + r6 * 4.5);
        const turn = !big && r5 > 0.72 && d < wd - 7;
        const hyaw = yaw + (turn ? Math.PI / 2 : 0) + (r6 - 0.5) * (big ? 0.04 : 0.16);
        const [hx, hz] = F((r2 - 0.5) * 2.5 + (big ? 0 : 1.2), (r3 - 0.5) * 2);
        const span = Math.min(w, d);
        const bonus = r1 > 0.88 ? 2.4 : 0;                       // the odd taller house
        const av = Math.min(avail + bonus, eyeAt(zc) - 0.5 - yT);
        const st = tools.site(hx, hz, w, d, hyaw, town, { maxDrop: 5, shore: 10 });
        if (st) {
          if (big) {
            const n = Math.max(2, Math.min(4, Math.floor((av - 0.35 - 3.5) / 3.1)));
            const top = addBuilding(b, {
              x: hx, z: hz, w, d, yaw: hyaw, yBase: yT, yBot: yB, storeys: n, storeyH: 3.1, bay: 2.7, wall: pick(tools.cityWalls), style: FS.CITY, seed: sd,
              lit: 0.12, roof: r6 < 0.7 ? 'mansard' : 'hip', roofCol: tile, roofH: 3.4, slate: pick(tools.slate), eaves: 0.4, chimneys: low ? 1 : 2, rng,
            });
            tools.list.push({ x: hx, z: hz, r: Math.hypot(w, d) / 2, top }); built = true; houses++;
          } else {
            const sH = 2.75;
            let n = 0;
            if (av >= 3 * sH + 0.15 + 0.3 * span && r5 < 0.3) n = 3;
            else if (av >= 2 * sH + 0.15 + 0.25 * span) n = 2;
            else if (av >= sH + 0.15 + 0.25 * span) n = 1;
            if (n) {
              const rh = Math.max(0.25 * span, Math.min((0.4 + 0.1 * r2) * span, av - n * sH - 0.15));
              const gable = r4 < 0.3;
              const top = addBuilding(b, {
                x: hx, z: hz, w, d, yaw: hyaw, yBase: yT, yBot: yB, storeys: n, storeyH: sH, bay: 2.4, wall: wallC, style: FS.HOUSE, seed: sd, lit: 0.22,
                roof: gable ? 'gable' : 'hip', hip: 0.8, roofCol: tile, roofH: rh, eaves: 0.6, chimneys: 1, rng,
              });
              tools.list.push({ x: hx, z: hz, r: Math.hypot(w, d) / 2, top }); built = true; houses++;
              // a path from the gate
              if (!far) {
                const [g0x, g0z] = F(-hw + 0.8, (r3 - 0.5) * 2), gl = hw - 0.8 + (r2 - 0.5) * 2.5 + 1.2 - (turn ? d : w) / 2;
                if (gl > 1) { const [gx, gz] = F(-hw + 0.8 + gl / 2, (r3 - 0.5) * 2); void g0x; void g0z; pathQuad(gx, gz, gl, 1.3, yaw); }
              }
            }
          }
        }
      }
      function pathQuad(px, pz, l, w, a, col = GRAVEL, fx = gravFx) {
        const G = frame(px, pz, a), y = yT + 0.035;
        const q0 = G(-l / 2, -w / 2), q1 = G(l / 2, -w / 2), q2 = G(l / 2, w / 2), q3 = G(-l / 2, w / 2);
        quad(b, [q0[0], y, q0[1]], [q3[0], y, q3[1]], [q2[0], y, q2[1]], [q1[0], y, q1[1]], [0, 0], [0, w], [l, w], [l, 0], col, fx);
      }
      if (!built) {
        // a garden: beds, a gravel path, perhaps a garden house
        if (!far) {
          const [px, pz] = F(0, (r5 - 0.5) * (len - 4));
          pathQuad(px, pz, wd - 1.6, 0.9, yaw);
          const nb = 2 + ((r6 * 3) | 0);
          for (let i = 0; i < nb; i++) {
            const [bx, bz] = F(-hw + 3 + r4 * 2 + (wd - 7) * 0.5 * (i % 2), -hl + 2.5 + (len - 5) * (i + 0.5) / nb);
            if (Math.abs(bz - pz) + Math.abs(bx - px) > 2.4) pathQuad(bx, bz, (wd - 7) * 0.42, 1.3 + r2, yaw, i % 2 ? SOIL : BEDG, i % 2 ? gravFx : bedFx);
          }
        }
        if (avail > 3.3 && r5 < 0.5 && !far) {
          const [sx, sz] = F(hw - 3, (r6 - 0.5) * (len - 6));
          const SF = frame(sx, sz, yaw);
          const sw = 2.6 + r2, sl = 3.4 + r4 * 1.4;
          b.box(sw, 2.1, sl, T(sx, yT + 1.05, sz, yaw), { color: SHEDW, rough: 0.9, surf: LS.PLANKS });
          roof(b, SF, sw, sl, yT + 2.1, 0.95, 0.35, tile, LS.TILES, { gable: true, wallCol: SHEDW });
        }
      }
      // planting
      if (!built && !far && d0 > 25 && r1 > 0.6) {
        // an orchard or a clump of garden trees; one plot in five lets its crowns rise into the view
        const tall = r1 > 0.88, room = cap - 0.3 - yT;
        const step = tall ? 6.5 : 4.6, th = tall ? 6 + r4 * 3.5 : Math.min(room, 3.4);
        if (th > 2.3) for (let lx = -hw + 2.6; lx < hw - 2; lx += step) for (let lz = -hl + 2.6; lz < hl - 2; lz += step) {
          const j0 = rng(), j1 = rng();
          if (j0 < (tall ? 0.45 : 0.2)) continue;
          const [px, pz] = F(lx + (j1 - 0.5) * (tall ? 3 : 0.8), lz + (j0 - 0.5) * (tall ? 3 : 0.8));
          tree(px, yT, pz, th * (0.8 + 0.3 * j1), (tall ? 2.6 : 1.5) * (0.8 + 0.4 * j0), tall ? (fine ? 2 : 0) : fine);
          if (tall) tools.list.push({ x: px, z: pz, r: 3, top: yT + th * 1.1 });
        }
      }
      const nS = low ? (kind && r2 < 0.6 ? 1 : 0) : far ? 1 : 2 + ((r2 * 3) | 0);
      for (let i = 0; i < nS; i++) {
        const a = rng(), c2 = rng(), q = rng();
        const lx = (a < 0.5 ? -1 : 1) * (hw - 1.6 - q * 1.5), lz = (c2 - 0.5) * (len - 3.5);
        const [px, pz] = F(lx, lz);
        const room = (kind ? eyeAt(zc) + 0.8 : cap - 0.4) - yT;                               // crowns may just touch the sight line
        if (q < 0.6 && room > 3.2) tree(px, yT, pz, Math.min(room, 3.6 + q * 5), 1.5 + q * 2.2, fine);
        else shrub(px, yT, pz, 0.8 + q * 0.9, Math.min(Math.max(room, 1), 1.1 + q * 1.4), q < 0.7 ? hedgeC : pick(LEAF), fine);
      }
      // now and then a columnar tree that does rise above the horizon: a slim dark accent, not a wall
      if (!far && r0 > 0.9 && dm > 40) {
        const [px, pz] = F(-hw + 1.6, (r4 - 0.5) * (len - 4));
        cypress(px, yT, pz, 8 + r5 * 5, 1.0 + r6 * 0.5);
      }
    }
  }
  return houses;
}

/**
 * A small public garden on a w x d footprint: a level lawn held by low stone walls, gravel walks crossing it, clipped
 * hedges, trees no higher than capY (absolute). Used where a height limit forbids houses (the sun's path to the
 * platforms) and for the esplanade of Nyon castle. Returns false when the ground does not allow it.
 */
export function parkBlock(L, b, x, z, w, d, yaw, capY, seed, o = {}) {
  const { world } = L.ctx;
  const rng = makeRng(seed);
  blobs();
  const F = frame(x, z, yaw), hw = w / 2, hl = d / 2;
  const cs = [F(-hw, -hl), F(hw, -hl), F(hw, hl), F(-hw, hl)];
  let y0 = Infinity, y1 = -Infinity;
  for (const [px, pz] of [...cs, [x, z]]) {
    if (world.shoreDist(px, pz) < 6) return false;
    const h = world.height(px, pz); y0 = Math.min(y0, h); y1 = Math.max(y1, h);
  }
  if (y1 - y0 > (o.maxDrop ?? 4.5)) return false;
  const yT = y1 + 0.1, yB = y0 - 0.5;
  if (L.footprints) L.footprints.push({ x, z, w, d, yaw });
  const lawnC = LAWN[(rng() * LAWN.length) | 0], stoneC = STONE[(rng() * STONE.length) | 0], hedgeC = HEDGE[(rng() * HEDGE.length) | 0];
  const P = cs.map((q) => [q[0], yT, q[1]]);
  quad(b, P[0], P[3], P[2], P[1], [0, 0], [0, d], [w, d], [w, 0], lawnC, [0, 0.95, LS.LAWN, 0]);
  for (let i = 0; i < 4; i++) {
    const A = cs[i], B = cs[(i + 1) % 4], wl = i % 2 ? d : w;
    quad(b, [B[0], yB, B[1]], [A[0], yB, A[1]], [A[0], yT + 0.02, A[1]], [B[0], yT + 0.02, B[1]], [0, 0], [wl, 0], [wl, yT - yB], [0, yT - yB], stoneC, [0, 0.9, LS.STONE, 0]);
  }
  const strip = (lx, lz, l, wd2, turn) => {
    const G = frame(...F(lx, lz), yaw + (turn ? Math.PI / 2 : 0)), y = yT + 0.035;
    const q0 = G(-wd2 / 2, -l / 2), q1 = G(wd2 / 2, -l / 2), q2 = G(wd2 / 2, l / 2), q3 = G(-wd2 / 2, l / 2);
    quad(b, [q0[0], y, q0[1]], [q3[0], y, q3[1]], [q2[0], y, q2[1]], [q1[0], y, q1[1]], [0, 0], [0, l], [wd2, l], [wd2, 0], GRAVEL, [0, 0.95, LS.ASPHALT, 0]);
  };
  strip(0, 0, d - 1.2, 2.2, false); strip(0, 0, w - 1.2, 2.2, true);
  // low clipped hedges framing the four lawns
  const hh = Math.min(0.8, Math.max(0.3, capY - yT)), lowTier = L.ctx.quality.level === 0;
  if (!lowTier) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const [px, pz] = F(sx * (hw - 0.6), sz * hl * 0.5);
    b.box(0.7, hh, hl - 3, T(px, yT + hh / 2, pz, yaw), { color: hedgeC, rough: 0.95, surf: LS.LEAF });
  }
  // trees in the quarters, as tall as the limit allows
  const room = capY - yT, out = o.list;
  if (room > 2.6) for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < (o.trees ?? 2); k++) {
    if (lowTier && sx * sz < 0) continue;
    const [px, pz] = F(sx * hw * (0.3 + 0.45 * rng()), sz * hl * (0.2 + 0.6 * rng()));
    const h = Math.min(room, 4 + rng() * 5), r = Math.min(3.2, h * 0.42), col = LEAF[(rng() * LEAF.length) | 0];
    b.cyl(0.18, 0.12, h * 0.55, 5, T(px, yT, pz), { color: BARK, rough: 0.95, surf: LS.PLANKS, open: true });
    for (let i = 0; i < (lowTier ? 2 : 3); i++) {
      const a = rng() * 6.28, kk = i ? 0.5 : 0, sc = i ? 0.6 : 0.85;
      blob(b, o.fine ? BLOB1 : BLOB0, px + Math.sin(a) * r * kk, yT + h * (0.66 + (i ? (rng() - 0.4) * 0.25 : 0)), pz + Math.cos(a) * r * kk, r * sc, h * 0.34 * sc, r * sc, rng() * 6.28, col);
    }
    if (out) out.push({ x: px, z: pz, r: r + 0.5, top: yT + h });
  }
  return true;
}
