// Léman props: the built-up areas of world.towns. City blocks (perimeter blocks with mansards) for Lausanne and
// Geneva, terraced old-town rows for Nyon, free-standing Vaud houses for the villages and hamlets.
import { makeRng } from '../../../core/noise.js';
import { C } from '../kit.js';
import { FS, LS } from './material.js';
import { addBuilding } from './buildings.js';
import { buildHillside, parkBlock } from './hillside.js';

const CITY_WALLS = [0xe3d6ba, 0xd6c9ae, 0xcbc3b2, 0xe0cda2, 0xd5bfa6, 0xc6bfae, 0xe6dcc6, 0xd9c7b4, 0xbfc0b8, 0xdcc49c].map((h) => C(h));
const HOUSE_WALLS = [0xece0c4, 0xe6d0ae, 0xe2c68a, 0xdad3c2, 0xdfc0a0, 0xe9e2d0, 0xd8c6a4, 0xcfd2c6, 0xe8cfa0].map((h) => C(h));
const TOWN_WALLS = [0xe8dcc2, 0xe3c98e, 0xdcb694, 0xd6d0c0, 0xc9d0c2, 0xe6c3a4, 0xdbc7a0, 0xc8b8a0, 0xead9b6].map((h) => C(h));
const TILE = [0x7d4a38, 0x6f4236, 0x86553e, 0x643c32, 0x76503e, 0x8a5a42].map((h) => C(h, 0.82));
const SLATE = [0x565c66, 0x4a4f58, 0x6a6f74, 0x5a5650].map((h) => C(h));

const rectOut = (x, z, r, m) => Math.max(r.x0 - m - x, x - r.x1 - m, r.z0 - m - z, z - r.z1 - m);   // > 0 outside the rectangle grown by m

export function buildTowns(L, parts) {
  const { world, quality } = L.ctx;
  const low = quality.level === 0;
  const track = world.track;
  const cv = {}, nr = {};
  const list = [];                                         // published footprints { x, z, r, top }
  const foot = L.footprints || (L.footprints = []);        // exact rectangles { x, z, w, d, yaw } of everything built (lineside.js)
  const keepOut = [];
  for (const lm of world.landmarks) if (!lm.onWater) keepOut.push({ x: lm.x, z: lm.z, r: lm.r + 3 });
  const p = world.poi;
  keepOut.push({ x: p.harbour.x - 12, z: p.harbour.z, r: 30 }, { x: p.horloge.x, z: p.horloge.z, r: 16 });
  // the esplanade in front of Nyon castle: the white castle must be seen whole from the line
  if (p.nyonCastle) keepOut.push({ x: p.nyonCastle.x - 36, z: p.nyonCastle.z - 2, r: 24 }, { x: p.nyonCastle.x - 62, z: p.nyonCastle.z - 4, r: 20 });
  for (const k of (L.keepOut || [])) keepOut.push(k);

  const railAt = (z) => track.pointAt(track.sAtZ(Math.max(world.track.zMin ?? -890, Math.min(world.track.zMax ?? 1890, z)))).y;

  /** Can a w x d footprint stand at (x, z)? Returns { yBase, yBot, cap } or null. */
  function site(x, z, w, d, yaw, town, o) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let y0 = Infinity, y1 = -Infinity, cap = Infinity;
    const hw = w / 2, hd = d / 2, rad = Math.hypot(hw, hd);
    for (const k of keepOut) if (Math.hypot(x - k.x, z - k.z) < k.r + rad * 0.8) return null;
    if (world.inletMask(x, z) > 0) return null;
    for (let i = 0; i < 5; i++) {
      const lx = i === 4 ? 0 : (i === 0 || i === 3 ? -hw : hw), lz = i === 4 ? 0 : (i < 2 ? -hd : hd);
      const px = x + lx * c + lz * s, pz = z - lx * s + lz * c;
      if (world.shoreDist(px, pz) < (o.shore ?? 11)) return null;
      for (const st of world.stations) {
        if (rectOut(px, pz, st.yard, 7) < 0 || rectOut(px, pz, st.pad, 2.5) < 0 || rectOut(px, pz, st.platform, 4) < 0) return null;
      }
      track.nearest(px, pz, nr);
      if (nr.found) {
        const lat = nr.side * nr.dist;                     // + = lake side
        if (lat > -15.5 && lat < (o.lake ?? 25)) return null;   // nothing large beside the line on the lake side
      }
      const h = world.height(px, pz);
      if (h < 1.2) return null;
      y0 = Math.min(y0, h); y1 = Math.max(y1, h);
      cap = Math.min(cap, world.sunLimit(px, pz));
    }
    if (y1 - y0 > (o.maxDrop ?? 6)) return null;
    world.cover(x, z, cv);
    if (cv.town !== town.index) return null;
    return { yBase: y1 + 0.12, yBot: y0 - 0.6, cap, urban: cv.urban };
  }

  /** Lake-view cap: buildings between the line and the lake stay under the sight line from the window seat. */
  function viewCap(x, z, town, rng) {
    const tx = track.xAtZ(Math.max(-880, Math.min(1880, z)));
    const dLake = x - tx;
    if (dLake < 0 || !town.view) return Infinity;
    if (rng() < town.view.except) return Infinity;
    return railAt(z) + 2.3 + town.view.lift - town.view.slope * dLake;
  }

  function put(b, o, town, rng, minStoreys) {
    // fit under the sun limit and the view cap by dropping storeys
    let roofH = o.roof === 'mansard' ? 3.6 : o.roof === 'flat' ? 0.4 : (o.roofH ?? Math.min(o.w, o.d) * 0.42);
    const cap = Math.min(o.cap, viewCap(o.x, o.z, town, rng));
    const want = o.storeys;
    while (o.storeys >= minStoreys && o.yBase + o.storeys * o.storeyH + 0.35 + roofH > cap) o.storeys--;
    if (o.storeys < minStoreys) {
      // under a height limit (the sun's path to the platforms, the view of the lake): a plain two-storey town house
      // with a proper pitched roof if that fits, otherwise the plot stays open (a square, a garden)
      if (o.d > 30 || o.w > 30) return false;
      o.storeys = 2; o.roof = 'hip'; o.hip = 0.85; o.roofH = roofH = Math.min(o.w, o.d) * 0.3; o.eaves = 0.5; o.chimneys = Math.min(o.chimneys || 0, 1);
      if (o.yBase + o.storeys * o.storeyH + 0.35 + roofH > cap) return false;
    }
    if (o.fitSkip) o.fitSkip(o);                           // (the storeys are final only now)
    const top = addBuilding(b, o);
    list.push({ x: o.x, z: o.z, r: Math.hypot(o.w, o.d) / 2, top });
    foot.push({ x: o.x, z: o.z, w: o.w, d: o.d, yaw: o.yaw || 0 });
    return true;
  }

  world.towns.forEach((town, index) => {
    const rng = makeRng(L.seed + 311 * (index + 1));
    const t = { ...town, index };
    const kind = town.kind;
    const b = parts(town.id);
    if (kind === 'city') {
      const far = town.id === 'rivegauche';
      const yaw = far ? -0.62 : 0;
      t.view = town.id === 'lausanne' ? { slope: 0.012, lift: 3.0, except: 0.1 } : town.id === 'geneve' ? { slope: 0.0, lift: 7.5, except: 0.2 } : null;
      const BL = 56, BW = 34, ST = 11, dep = 11.5;                 // block length (along), width (across), street, building depth
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const nA = Math.ceil((town.rx + town.rz) / (BW + ST)), nL = Math.ceil((town.rx + town.rz) / (BL + ST));
      // streets are not ruled lines: the block lattice is bent by a slow displacement field and every block turns with it
      const ph = index * 1.9;
      const warpX = (lx, lz) => 24 * Math.sin(lz / 118 + ph) + 9 * Math.sin(lz / 47 + lx / 160 + 2 * ph);
      const warpZ = (lx, lz) => 15 * Math.sin(lx / 97 + 1.3 + ph) + 6 * Math.sin(lx / 39 + lz / 140 + ph);
      const hill = town.id === 'lausanne';                         // its lake side is the terraced slope (hillside.js)
      for (let ia = -nA; ia <= nA; ia++) for (let il = -nL; il <= nL; il++) {
        const jl = ((ia & 1) ? 0.5 : 0) * (BL + ST) * 0.6;
        const gx = ia * (BW + ST) + (far ? 0 : 23), gz = il * (BL + ST) + jl;
        // (the blocks along the line keep their places: the cameras' flight paths were set against them)
        const ux = town.x + gx * c + gz * s, uz = town.z - gx * s + gz * c;
        const wk = far ? 1 : Math.min(1, Math.max(0, (Math.abs(ux - track.xAtZ(Math.max(-880, Math.min(1880, uz)))) - 55) / 150));
        const lx = gx + wk * warpX(gx, gz), lz = gz + wk * warpZ(gx, gz);
        const byaw = yaw + wk * Math.atan((warpX(gx, gz + 6) - warpX(gx, gz - 6)) / 12) * 0.9;
        const bc = Math.cos(byaw), bs = Math.sin(byaw);
        const bx = town.x + lx * c + lz * s, bz = town.z - lx * s + lz * c;
        const blk = (px, pz) => [bx + px * bc + pz * bs, bz - px * bs + pz * bc];      // block-local -> world
        const e = Math.hypot((bx - town.x) / (town.rx * 1.06), (bz - town.z) / (town.rz * 1.06));
        const r0 = rng(), r1 = rng(), r2 = rng(), r3 = rng();
        if (e > 1.08) continue;
        if (r0 < 0.07) continue;                                   // a square, a park
        const tx = track.xAtZ(Math.max(-880, Math.min(1880, bz)));
        if (hill && bx > tx - 4) continue;
        const dTrack = Math.abs(bx - tx);
        const front = far ? world.shoreDist(bx, bz) < 75 : false;
        const detail = far ? front && !low : low ? (dTrack < 90 || (bx > tx && dTrack < 150)) : (dTrack < 170 || (bx > tx && dTrack < 300));
        if (low && !detail && r1 < 0.5) continue;
        if (!detail && e > 0.6 && r1 < (e - 0.6) * 1.6) continue;  // thins out towards the edge
        const baseSt = far ? 5 : 4 + (r2 < 0.55 ? 1 : 0) + (r2 < 0.12 ? 1 : 0) - (e > 0.8 ? 1 : 0);
        const mans = r3 < 0.72;
        const slate = SLATE[(rng() * SLATE.length) | 0], tile = TILE[(rng() * TILE.length) | 0];
        let nBuilt = 0;
        // what stands at each end of the two long rows ([side][end] -> { eave, mans }): an end building may leave out
        // a side wall only where a row really covers it (rows are missing in the 25 m strip by the line, under the
        // height limits and at the edge of town, and may be lower than the end building)
        const rowAt = [[null, null], [null, null]];
        // the two long rows
        for (const side of [-1, 1]) {
          const nSeg = detail ? 2 + (rng() < 0.5 ? 1 : 0) : 1;
          let z0 = -BL / 2;
          for (let k = 0; k < nSeg; k++) {
            const len = k === nSeg - 1 ? BL / 2 - z0 : (BL / nSeg) * (0.8 + 0.4 * rng());
            const sl = z0 + len / 2; z0 += len;
            const [wx, wz] = blk(side * (BW / 2 - dep / 2), sl);
            const st = site(wx, wz, dep, len, byaw, t, { maxDrop: 7 });
            const wallC = CITY_WALLS[(rng() * CITY_WALLS.length) | 0], q = rng(), sd = rng() * 3999;
            if (!st) continue;
            if (put(b, {
              x: wx, z: wz, w: dep, d: len, yaw: byaw, yBase: st.yBase, yBot: st.yBot, cap: st.cap,
              storeys: baseSt + (q < 0.25 ? -1 : q > 0.85 ? 1 : 0), storeyH: 3.15, bay: 2.7, wall: wallC, style: FS.CITY, seed: sd,
              lit: far ? 0.1 : 0.08, roof: mans ? 'mansard' : 'hip', roofCol: tile, roofH: 3.4, slate, eaves: 0.4,
              chimneys: detail ? (low ? 1 : 2 + ((q * 10) | 0) % 2) : 0, rng,
              fitSkip: (o) => {
                const info = { eave: o.yBase + o.storeys * o.storeyH + 0.35, mans: o.roof === 'mansard' };
                if (k === 0) rowAt[side < 0 ? 0 : 1][0] = info;
                if (k === nSeg - 1) rowAt[side < 0 ? 0 : 1][1] = info;
              },
            }, t, rng, 2)) nBuilt++;
            // under the sun's path to the platforms nothing tall may stand: that plot is a strip of public garden
            else if (st.cap < 1e6 && detail) parkBlock(L, b, wx, wz, dep + 5, len - 1.5, byaw, st.cap - 0.3, L.seed + 77 * ia + 13 * il + 5 * k + side, { list, fine: dTrack < 110, trees: 1 });
          }
        }
        // the two ends of the block
        if (detail || !low) for (const end of [-1, 1]) {
          const wEnd = BW - 2 * dep;
          const [wx, wz] = blk(0, end * (BL / 2 - dep / 2));
          const st = site(wx, wz, wEnd, dep, byaw, t, { maxDrop: 7 });
          const wallC = CITY_WALLS[(rng() * CITY_WALLS.length) | 0], sd = rng() * 3999;
          if (!st) continue;
          put(b, {
            x: wx, z: wz, w: wEnd, d: dep, yaw: byaw, yBase: st.yBase, yBot: st.yBot, cap: st.cap,
            storeys: baseSt, storeyH: 3.15, bay: 2.7, wall: wallC, style: FS.CITY, seed: sd, lit: 0.08,
            roof: mans ? 'mansard' : 'hip', roofCol: tile, roofH: 3.4, slate, eaves: 0.4, chimneys: detail ? 1 : 0, rng, skipWalls: 0,
            fitSkip: (o) => {
              const eave = o.yBase + o.storeys * o.storeyH + 0.35, ei = end < 0 ? 0 : 1;
              let walls = 0, slopes = 0;
              for (const [si, bit] of [[0, 8], [1, 2]]) {            // wall 8 faces the -x row, wall 2 the +x row
                const nb = rowAt[si][ei];
                if (!nb || nb.eave < eave - 0.05) continue;
                walls |= bit;
                if (o.roof !== 'mansard' || nb.eave >= eave + 3.4) slopes |= bit;
              }
              o.skipWalls = walls; o.skipRoof = slopes;
            },
          }, t, rng, 2);
        }
      }
      if (hill) buildHillside(L, b, t, { site, list, keepOut, railAt, walls: HOUSE_WALLS, tiles: TILE, cityWalls: CITY_WALLS, slate: SLATE });
    } else if (kind === 'town') {
      if (town.id === 'nyon' && p.nyonCastle) {                      // the castle esplanade towards the line
        parkBlock(L, b, p.nyonCastle.x - 42, p.nyonCastle.z - 3, 30, 44, 0.15, Infinity, L.seed + 4242, { list, fine: true, trees: 1, maxDrop: 7 });
      }
      // old town: terraces of narrow houses, 3-4 storeys, steep tiled roofs, ridge along the street
      const yaw = 0.12, c = Math.cos(yaw), s = Math.sin(yaw);
      const RL = 34, RW = 24;
      const nA = Math.ceil(town.rx / RW) + 1, nL = Math.ceil(town.rz / RL) + 1;
      for (let ia = -nA; ia <= nA; ia++) for (let il = -nL; il <= nL; il++) {
        const lx = ia * RW + (rng() - 0.5) * 4, lz = il * RL + ((ia & 1) ? RL / 2 : 0);
        const rowYaw = yaw + (rng() - 0.5) * 0.16 + (rng() < 0.2 ? Math.PI / 2 : 0);
        const n = 2 + ((rng() * 3) | 0), depth = 9.5 + rng() * 2.5;
        let off = -RL / 2 + 2;
        const cr = Math.cos(rowYaw), sr = Math.sin(rowYaw);
        const bx = town.x + lx * c + lz * s, bz = town.z - lx * s + lz * c;
        if (rng() < 0.1) continue;
        for (let k = 0; k < n; k++) {
          const len = 6.5 + rng() * 4.5;
          const pz = off + len / 2; off += len;
          const wx = bx + pz * sr, wz = bz + pz * cr;
          const wallC = TOWN_WALLS[(rng() * TOWN_WALLS.length) | 0], tile = TILE[(rng() * TILE.length) | 0], q = rng(), sd = rng() * 3999;
          if (off > RL / 2 + 1) break;
          const st = site(wx, wz, depth, len, rowYaw, t, { maxDrop: 5, shore: 9 });
          if (!st || st.urban < 0.25 + 0.5 * q) continue;
          put(b, {
            x: wx, z: wz, w: depth, d: len, yaw: rowYaw, yBase: st.yBase, yBot: st.yBot, cap: st.cap,
            storeys: 3 + (q > 0.6 ? 1 : 0) - (q < 0.15 ? 1 : 0), storeyH: 2.85, bay: 2.3, wall: wallC, style: FS.HOUSE, seed: sd, lit: 0.14,
            roof: 'gable', roofCol: tile, roofH: depth * (0.40 + 0.1 * rng()), eaves: 0.45, chimneys: 1, rng, across: len < depth,
          }, t, rng, 2);
        }
      }
    } else {
      // village / hamlet: free-standing Vaud houses with broad hipped roofs
      const hamlet = kind === 'hamlet';
      const cell = hamlet ? 24 : 19;
      const yaw0 = town.id === 'morges' ? 0.25 : town.id === 'cote' ? -0.15 : 0.5;
      const n = Math.ceil(Math.max(town.rx, town.rz) / cell) + 1;
      for (let ia = -n; ia <= n; ia++) for (let il = -n; il <= n; il++) {
        const x = town.x + ia * cell + (rng() - 0.5) * cell * 0.5, z = town.z + il * cell + (rng() - 0.5) * cell * 0.5;
        const w = 8.5 + rng() * 3.5, d = 10 + rng() * 6;
        const yaw = yaw0 + (rng() < 0.3 ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.3;
        const q = rng(), sd = rng() * 3999;
        const wallC = HOUSE_WALLS[(rng() * HOUSE_WALLS.length) | 0], tile = TILE[(rng() * TILE.length) | 0];
        const st = site(x, z, w, d, yaw, t, { maxDrop: 4, shore: 12 });
        if (!st || st.urban < (hamlet ? 0.35 : 0.2) + 0.6 * q) continue;
        const gable = rng() < 0.35;
        put(b, {
          x, z, w, d, yaw, yBase: st.yBase, yBot: st.yBot, cap: st.cap,
          storeys: 2 + (q < 0.2 && !hamlet ? 1 : 0), storeyH: 2.75, bay: 2.4, wall: wallC, style: FS.HOUSE, seed: sd, lit: 0.15,
          roof: gable ? 'gable' : 'hip', hip: 0.75, roofCol: tile, roofH: w * (0.40 + 0.08 * rng()), eaves: 0.7, chimneys: 1, rng,
        }, t, rng, 1);
      }
    }
  });
  return list;
}
