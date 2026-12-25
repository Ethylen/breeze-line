// Léman props: the monuments of world.landmarks (except the Jet d'Eau, see jet.js).
import * as THREE from 'three';
import { C, T } from '../kit.js';
import { LS, FS, quad } from './material.js';
import { addBuilding, roof, frame } from './buildings.js';

const MOLASSE = C(0xb3aa90), MOLASSE_L = C(0xc9c0a6), MOLASSE_D = C(0x8f8872);
const TILE = C(0x7d4a38, 0.85), TILE_D = C(0x643c32, 0.85), TILE_G = C(0x7a6a58);
const BRICK = C(0x8c6a54, 0.9), BRICK_L = C(0xb09274, 0.92);
const WHITE = C(0xe8e2d2), COPPER = C(0x6c9f8c), WOOD = C(0x8c6238), WOOD_D = C(0x5c4026), LEAD = C(0x5d6268);
const DARK = C(0x0c0e11);

/** Local helper bound to one landmark: positions relative to its centre, y relative to its ground. */
function local(L, lm, solid) {
  const { world } = L.ctx;
  const b = L.solid(solid);
  const y = world.height(lm.x, lm.z), yaw = lm.yaw || 0, c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, lz) => [lm.x + lx * c + lz * s, lm.z - lx * s + lz * c];
  const M = (lx, ly, lz, ry = 0, rx = 0, rz = 0) => { const [px, pz] = P(lx, lz); return T(px, y + ly, pz, yaw + ry, rx, rz); };
  const body = (lx, lz, o) => {
    const [px, pz] = P(lx, lz);
    return addBuilding(b, { seed: 7, lit: 0.2, storeyH: 3.2, bay: 3, ...o, x: px, z: pz, yaw: yaw + (o.ry || 0), yBase: y + (o.y || 0), yBot: y + (o.yb ?? -4) });
  };
  const F = (lx, lz, ry = 0) => { const [px, pz] = P(lx, lz); return frame(px, pz, yaw + ry); };
  return { b, y, yaw, P, M, body, F, world };
}
const stone = (col = MOLASSE, rough = 0.92) => ({ color: col, surf: LS.STONE, rough });
const tiles = (col = TILE) => ({ color: col, surf: LS.TILES, rough: 0.85 });
const slate = (col = LEAD) => ({ color: col, surf: LS.SLATE, rough: 0.5 });

/** square tower: shaft (facade style), optional parapet with merlons, pyramid roof */
function sqTower(S, lx, lz, w, h, o = {}) {
  const { b, M } = S;
  S.body(lx, lz, { w, d: w, storeys: o.storeys ?? Math.max(1, Math.round(h / 6)), storeyH: h / (o.storeys ?? Math.max(1, Math.round(h / 6))), bay: w / (o.bays ?? 1), wall: o.wall ?? MOLASSE, style: o.style ?? FS.CASTLE, roof: 'none', seed: o.seed ?? 11, lit: o.lit ?? 0.15, y: o.y ?? 0, ry: o.ry ?? 0 });
  let top = (o.y ?? 0) + h;
  const mat = o.mat ?? stone(o.wall ?? MOLASSE);
  if (o.parapet) {
    const pw = w + 1.3, ph = 2.2;
    b.box(pw, ph, pw, M(lx, top + ph / 2 - 0.8, lz, o.ry ?? 0), mat);
    const n = o.merlons ?? 4, mw = pw / (2 * n - 1);
    for (let i = 0; i < n; i++) for (const sd of [-1, 1]) {
      const a = -pw / 2 + mw / 2 + i * 2 * mw;
      b.box(mw, 1.1, 0.5, M(lx + a, top + ph - 0.8 + 0.55, lz + sd * (pw / 2 - 0.25), o.ry ?? 0), mat);
      b.box(0.5, 1.1, mw, M(lx + sd * (pw / 2 - 0.25), top + ph - 0.8 + 0.55, lz + a, o.ry ?? 0), mat);
    }
    top += ph - 0.8;
  }
  if (o.roofH) {
    const rw = (o.parapet ? w - 0.6 : w + 0.7) * Math.SQRT1_2;
    b.cyl(rw, 0.02, o.roofH, 4, M(lx, top, lz, (o.ry ?? 0) + Math.PI / 4), o.roofMat ?? tiles());
    top += o.roofH;
  }
  return top;
}
/** round tower with a conical roof */
function roundTower(S, lx, lz, r, h, coneH, o = {}) {
  const { b, M } = S;
  const mat = o.mat ?? { color: WHITE, surf: LS.STUCCO, rough: 0.9 };
  b.cyl(r, r, h + (o.yb ?? 4), 14, M(lx, -(o.yb ?? 4) + (o.y ?? 0), lz), { ...mat, open: true });
  b.cyl(r + 0.45, 0.03, coneH, 14, M(lx, h + (o.y ?? 0), lz), { ...(o.roofMat ?? tiles()), open: true });
  // a few small windows
  const n = o.windows ?? 3;
  for (let i = 0; i < n; i++) {
    const a = (o.winA ?? 0.6) + i * 2.1, wy = (o.y ?? 0) + h * (0.45 + 0.17 * (i % 3));
    b.box(0.7, 1.2, 0.2, M(lx + Math.sin(a) * (r - 0.02), wy, lz + Math.cos(a) * (r - 0.02), a), { color: i % 2 ? C(0xffb061) : DARK, surf: LS.WINDOW, emis: i % 2 ? 2.0 : 0, rough: 0.2 });
  }
  return h + coneH;
}

function cathedralLausanne(L, lm) {
  const S = local(L, lm, 'town-lausanne'), { b, M } = S;
  const g = { wall: MOLASSE, style: FS.GOTHIC, storeys: 1, seed: 21, lit: 0.5 };
  // nave + choir (axis along local z; west front at -z), aisles, transept
  S.body(0, 2, { ...g, w: 11, d: 52, storeyH: 21, bay: 5.2, roof: 'gable', roofCol: TILE_G, roofH: 8.5, eaves: 0.3 });
  for (const sd of [-1, 1]) S.body(sd * 8.2, -2, { ...g, w: 5.6, d: 40, storeyH: 10.5, bay: 5, roof: 'hip', roofCol: TILE_G, roofH: 2.4, eaves: 0.25, hip: 0.3 });
  S.body(0, 12, { ...g, w: 34, d: 10, storeyH: 21, bay: 5, roof: 'gable', roofCol: TILE_G, roofH: 8, eaves: 0.3 });
  // apse
  b.cyl(5.6, 5.6, 25, 12, M(0, -4, 28), { ...stone(), open: true });
  b.cyl(6.0, 0.05, 7.5, 12, M(0, 21, 28), { ...tiles(TILE_G), open: true });
  // lantern tower over the crossing with its spire
  sqTower(S, 0, 12, 9.5, 12, { y: 21, style: FS.GOTHIC, storeys: 1, bays: 2, seed: 23, lit: 0.6 });
  b.cyl(6.9, 6.2, 1.2, 4, M(0, 33, 12, Math.PI / 4), stone(MOLASSE_L));
  b.cyl(5.0, 0.05, 24, 8, M(0, 34.2, 12), { ...slate(), open: true });
  for (const [ax, az] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.cyl(0.9, 0.9, 5, 6, M(ax * 4.6, 31, 12 + az * 4.6), stone(MOLASSE_L)); b.cyl(1.05, 0.02, 4.5, 6, M(ax * 4.6, 36, 12 + az * 4.6), { ...slate(), open: true }); }
  // the belfry at the south-west corner of the west front
  sqTower(S, 7.2, -27, 11, 40, { style: FS.GOTHIC, storeys: 3, bays: 2, seed: 25, lit: 0.3 });
  b.cyl(8.6, 8.0, 1.4, 4, M(7.2, 40, -27, Math.PI / 4), stone(MOLASSE_L));
  b.cyl(4.6, 4.2, 6, 8, M(7.2, 41.4, -27, Math.PI / 8), stone());
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; b.box(1.0, 3.4, 0.3, M(7.2 + Math.sin(a) * 4.25, 44.3, -27 + Math.cos(a) * 4.25, a), { color: DARK, surf: LS.GLASS, rough: 0.3 }); }
  b.cyl(5.0, 0.05, 14.5, 8, M(7.2, 47.4, -27, Math.PI / 8), { ...slate(), open: true });
  for (const [ax, az] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.cyl(1.2, 1.2, 6.5, 6, M(7.2 + ax * 5.1, 38, -27 + az * 5.1), stone(MOLASSE_L)); b.cyl(1.4, 0.02, 6, 6, M(7.2 + ax * 5.1, 44.5, -27 + az * 5.1), { ...slate(), open: true }); }
  // west front: the unfinished north tower stump, the great portal and the rose window (on the transept, lake side)
  sqTower(S, -6.5, -27, 9, 23, { style: FS.GOTHIC, storeys: 1, bays: 1, seed: 27, roofH: 6, roofMat: tiles(TILE_G) });
  b.box(5.5, 10, 0.5, M(0.4, 5, -32.6), { color: C(0x1a1612), surf: LS.GLASS, rough: 0.5 });
  for (const sd of [-1, 1]) {
    const rose = new THREE.CircleGeometry(3.3, 20);
    b.add(rose, M(sd * 17.06, 14.5, 12, sd * Math.PI / 2), { color: C(0xffb870), surf: LS.WINDOW, emis: 1.1, rough: 0.3, uvScale: [1, 1] });
    const rim = new THREE.RingGeometry(3.3, 3.9, 20);
    b.add(rim, M(sd * 17.08, 14.5, 12, sd * Math.PI / 2), { ...stone(MOLASSE_L), uvScale: [3, 3] });
  }
  // the terrace of the Cité: retaining wall round the hill top
  b.cyl(31, 33, 7, 24, M(0, -6.6, 0), { ...stone(MOLASSE_D), open: true });
  const cap = new THREE.RingGeometry(0.1, 31, 24); cap.rotateX(-Math.PI / 2);
  b.add(cap, M(0, 0.4, 0), { color: C(0x7c776a), surf: LS.ASPHALT, rough: 0.95, uvScale: [20, 20] });
}

function sauvabelin(L, lm) {
  const S = local(L, lm, 'town-lausanne'), { b, M } = S;
  const w = { color: WOOD, surf: LS.PLANKS, rough: 0.8 }, wd = { color: WOOD_D, surf: LS.PLANKS, rough: 0.85 };
  const H = 30, R0 = 6.2, R1 = 4.4;
  b.cyl(0.55, 0.45, H + 3, 8, M(0, 0, 0), wd);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, [x0, z0] = S.P(Math.sin(a) * R0, Math.cos(a) * R0), [x1, z1] = S.P(Math.sin(a) * R1, Math.cos(a) * R1);
    b.bar(x0, S.y - 1, z0, x1, S.y + H, z1, 0.2, wd, 5);
  }
  // the double spiral stair: treads and outer stringer
  const n = L.ctx.quality.level === 0 ? 36 : 72;
  for (let k = 0; k < n; k++) for (const ph of [0, Math.PI]) {
    const t = k / n, a = ph + t * Math.PI * 7, r = R0 + (R1 - R0) * t - 1.6;
    b.box(2.6, 0.16, 1.5, M(Math.sin(a) * r, 0.6 + t * (H - 1.2), Math.cos(a) * r, a + Math.PI / 2), w);
    if (k % 2 === 0) b.box(0.12, 1.1, 1.9, M(Math.sin(a) * (r + 1.35), 1.2 + t * (H - 1.2), Math.cos(a) * (r + 1.35), a + Math.PI / 2), wd);
  }
  // platform, railing and the shingled roof
  b.cyl(R1 + 1.2, R1 + 1.2, 0.4, 14, M(0, H, 0), w);
  b.cyl(R1 + 1.25, R1 + 1.25, 1.1, 14, M(0, H + 0.4, 0), { ...wd, open: true });
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; b.cyl(0.14, 0.14, 2.6, 5, M(Math.sin(a) * (R1 + 0.9), H + 0.4, Math.cos(a) * (R1 + 0.9)), wd); }
  b.cyl(R1 + 2.0, 0.05, 2.6, 14, M(0, H + 3.0, 0), { color: WOOD_D, surf: LS.SLATE, rough: 0.8, open: true });
}

function ouchy(L, lm) {
  const S = local(L, lm, 'town-lausanne'), { b, M } = S;
  // the old keep with its four bartizans, steep pyramid roof
  sqTower(S, -9, 0, 10, 19, { storeys: 4, bays: 2, seed: 31, wall: MOLASSE, lit: 0.25 });
  b.cyl(7.9, 7.4, 1.0, 4, M(-9, 19, 0, Math.PI / 4), stone(MOLASSE_L));
  b.cyl(7.2, 0.05, 7, 4, M(-9, 20, 0, Math.PI / 4), tiles(TILE_D));
  for (const [ax, az] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.cyl(1.25, 1.25, 4.6, 8, M(-9 + ax * 5, 15.6, az * 5), stone(MOLASSE_L)); b.cyl(0.5, 1.25, 1.2, 8, M(-9 + ax * 5, 14.4, az * 5), stone(MOLASSE_L)); b.cyl(1.5, 0.02, 3.6, 8, M(-9 + ax * 5, 20.2, az * 5), { ...tiles(TILE_D), open: true }); }
  // the neo-gothic hotel wing in pale brick, tall tiled roof with a turret
  S.body(7, 0, { w: 13, d: 26, ry: Math.PI / 2, storeys: 3, storeyH: 3.6, bay: 3.2, wall: BRICK_L, style: FS.CITY, seed: 33, lit: 0.45, roof: 'hip', roofCol: TILE, roofH: 6.5, eaves: 0.5, hip: 0.8 });
  roundTower(S, 20.5, 5.5, 2.6, 15, 6, { mat: { color: BRICK_L, surf: LS.BRICK, rough: 0.9 }, roofMat: tiles(TILE_D) });
  S.body(1, -9.5, { w: 9, d: 8, storeys: 2, storeyH: 3.6, bay: 3, wall: MOLASSE_L, style: FS.CITY, seed: 35, lit: 0.5, roof: 'hip', roofCol: TILE, roofH: 3.5, eaves: 0.4 });
  // terrace towards the lake
  b.box(46, 2.2, 30, M(4, -0.9, 0), stone(MOLASSE_D));
}

function vufflens(L, lm) {
  const S = local(L, lm, 'town-vufflens'), { b, M } = S;
  const bm = { color: BRICK, surf: LS.BRICK, rough: 0.9 };
  // the great donjon and its four satellite towers, all machicolated
  sqTower(S, -8, 0, 11.5, 36, { wall: BRICK, storeys: 5, bays: 2, seed: 41, parapet: true, merlons: 5, roofH: 8, mat: bm, lit: 0.1 });
  for (const [ax, az, h] of [[-1, -1, 23], [1, -1, 22], [1, 1, 24], [-1, 1, 22]]) {
    sqTower(S, -8 + ax * 11, az * 11, 6.2, h, { wall: BRICK, storeys: 3, bays: 1, seed: 43 + ax + 2 * az, parapet: true, merlons: 3, roofH: 5, mat: bm, lit: 0.1 });
  }
  // curtain walls between the towers
  for (const [ax, az, ry] of [[0, -11, 0], [0, 11, 0], [-11, 0, Math.PI / 2], [11, 0, Math.PI / 2]]) b.box(16, 17, 1.6, M(-8 + ax, 6.5, az, ry), bm);
  // the residential wing (corps de logis) with its round corner towers
  S.body(17, 0, { w: 12, d: 26, storeys: 3, storeyH: 3.5, bay: 3.2, wall: BRICK_L, style: FS.CASTLE, seed: 47, lit: 0.35, roof: 'hip', roofCol: TILE, roofH: 6, eaves: 0.4, hip: 0.8 });
  for (const az of [-13, 13]) roundTower(S, 23, az, 2.9, 13, 6.5, { mat: { color: BRICK_L, surf: LS.BRICK, rough: 0.9 }, roofMat: tiles(TILE_D) });
  // outer terrace wall
  b.cyl(29, 30.5, 6, 20, M(4, -5.4, 0), { ...stone(MOLASSE_D), open: true });
}

function church(L, lm) {
  const S = local(L, lm, 'town-cote'), { b, M } = S;
  S.body(0, 3, { w: 9.5, d: 19, storeys: 1, storeyH: 7.5, bay: 3.8, wall: WHITE, style: FS.GOTHIC, seed: 51, lit: 0.6, roof: 'gable', roofCol: TILE, roofH: 5.2, eaves: 0.5 });
  sqTower(S, 0, -9, 5.2, 15, { wall: WHITE, style: FS.CASTLE, storeys: 4, bays: 1, seed: 53, lit: 0.0 });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    b.box(1.5, 2.2, 0.2, M(Math.sin(a) * 2.62, 12.4, -9 + Math.cos(a) * 2.62, a), { color: C(0x15120e), surf: LS.GLASS, rough: 0.7 });
    const dial = new THREE.CircleGeometry(0.95, 16);
    b.add(dial, M(Math.sin(a) * 2.63, 9.3, -9 + Math.cos(a) * 2.63, a), { color: C(0xfff0c8), surf: LS.WINDOW, emis: 0.9, rough: 0.4, uvScale: [1, 1] });
  }
  b.cyl(4.1, 2.9, 1.6, 4, M(0, 15, -9, Math.PI / 4), tiles(TILE_D));
  b.cyl(2.9, 0.04, 10.2, 4, M(0, 16.6, -9, Math.PI / 4), tiles(TILE_D));
  b.cyl(0.05, 0.05, 1.6, 4, M(0, 26.6, -9), { color: C(0x8a7a3a), surf: LS.METAL, rough: 0.4, metal: 0.8 });
  // churchyard wall
  for (const [ax, az, w, ry] of [[0, 16, 22, 0], [-11, 3, 26, Math.PI / 2], [11, 3, 26, Math.PI / 2]]) b.box(w, 1.6, 0.5, M(ax, 0.2, az, ry), stone(MOLASSE_L));
}

function nyon(L, lm) {
  const S = local(L, lm, 'town-nyon'), { b, M } = S;
  const wm = { color: WHITE, surf: LS.STUCCO, rough: 0.9 };
  // main block and the wing, steep tiled roofs
  S.body(0, 0, { w: 13, d: 30, storeys: 4, storeyH: 3.4, bay: 3.3, wall: WHITE, style: FS.CASTLE, seed: 61, lit: 0.55, roof: 'hip', roofCol: TILE, roofH: 7.5, eaves: 0.4, hip: 0.75 });
  S.body(-11, -9, { w: 12, d: 11, storeys: 3, storeyH: 3.4, bay: 3.3, wall: WHITE, style: FS.CASTLE, seed: 63, lit: 0.5, roof: 'hip', roofCol: TILE, roofH: 5.5, eaves: 0.4 });
  // five towers: four round ones with pointed roofs, one square
  roundTower(S, 7.2, 15.5, 3.6, 17.5, 9, { mat: wm });
  roundTower(S, 7.2, -15.5, 3.3, 16, 8, { mat: wm, winA: 1.4 });
  roundTower(S, -7.0, 15.5, 2.8, 15, 7, { mat: wm, winA: 3.3 });
  roundTower(S, -17.5, -14.5, 2.9, 14, 7, { mat: wm, winA: 2.2 });
  sqTower(S, -6.8, -1, 5.4, 19, { wall: WHITE, storeys: 5, bays: 1, seed: 65, roofH: 6.5, lit: 0.4 });
  // the terrace above the lake and its retaining wall
  const [tx, tz] = S.P(10, 0);
  void tx; void tz;
  b.box(22, 9, 44, M(13, -4.6, 0), stone(MOLASSE_D));
  b.box(22.6, 1.0, 0.5, M(13, 0.4, 22), stone(MOLASSE_L)); b.box(22.6, 1.0, 0.5, M(13, 0.4, -22), stone(MOLASSE_L)); b.box(0.5, 1.0, 44, M(24, 0.4, 0), stone(MOLASSE_L));
}

function globe(L, lm) {
  const S = local(L, lm, 'town-geneve'), { b, M } = S;
  const R = 20, cy = 7.2, rows = 18, seg = 30;
  for (let i = 0; i < rows; i++) {
    const a0 = -0.37 + (i / rows) * (Math.PI / 2 + 0.37), a1 = -0.37 + ((i + 1) / rows) * (Math.PI / 2 + 0.37);
    const r0 = Math.cos(a0) * R, r1 = Math.max(0.05, Math.cos(a1) * R), y0 = cy + Math.sin(a0) * R, y1 = cy + Math.sin(a1) * R;
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, true); g.translate(0, (y0 + y1) / 2, 0);
    const k = i % 2 ? 1.0 : 0.72;
    b.add(g, M(0, 0, 0), { color: [0.34 * k, 0.21 * k, 0.10 * k], surf: LS.PLANKS, rough: 0.7, uvScale: [Math.PI * 2 * R * 0.25, 2.4] });
  }
  // outer ribs
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    for (let k = 0; k < 6; k++) {
      const t0 = -0.3 + k * 0.31, t1 = t0 + 0.31, rr = R + 0.5;
      const [x0, z0] = S.P(Math.sin(a) * Math.cos(t0) * rr, Math.cos(a) * Math.cos(t0) * rr), [x1, z1] = S.P(Math.sin(a) * Math.cos(t1) * rr, Math.cos(a) * Math.cos(t1) * rr);
      b.bar(x0, S.y + cy + Math.sin(t0) * rr, z0, x1, S.y + cy + Math.sin(t1) * rr, z1, 0.22, { color: WOOD_D, surf: LS.PLANKS, rough: 0.8 }, 4);
    }
  }
  // glazed entrance and forecourt
  b.box(9, 4.2, 5, M(19, 2.1, 0), { color: C(0xffc98a), surf: LS.FACADE, emis: 0, rough: 0.2, metal: FS.SHIP });
  b.box(9.6, 0.4, 5.6, M(19, 4.4, 0), { color: C(0x8a8d90), surf: LS.METAL, rough: 0.5, metal: 0.5 });
  const pl = new THREE.CircleGeometry(30, 24); pl.rotateX(-Math.PI / 2);
  b.add(pl, M(4, 0.12, 0), { color: C(0x8f8a7e), surf: LS.ASPHALT, rough: 0.95, uvScale: [30, 30] });
}

function horloge(L, lm) {
  const S = local(L, lm, 'town-geneve'), { b, M } = S;
  // a lawn bank tilted towards the square (+x here = towards the lake), the dial of flowers on it
  const tilt = 0.42, R = 2.6;
  const [cx, cz] = S.P(0, 0);
  const y0 = S.y + 0.75;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const pt = (r, a, lift = 0) => { const u = Math.sin(a) * r, v = Math.cos(a) * r; const [px, pz] = S.P(-(v * ct - lift * st), -u); return [px, y0 - v * st + lift * ct + 0.0, pz]; };     // the dial faces the platforms (-X)
  void cx; void cz;
  const N = 48;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    // flower dial
    quad(b, pt(0.05, a0, 0.06), pt(0.05, a1, 0.06), pt(R, a1, 0.06), pt(R, a0, 0.06), [i / N, 0], [(i + 1) / N, 0], [(i + 1) / N, 1], [i / N, 1], [0.5, 0.5, 0.5], [0, 0.9, LS.FLOWERS, 0]);
    // clipped box hedge border and the lawn bank around
    quad(b, pt(R, a0, 0.06), pt(R, a1, 0.06), pt(R + 0.35, a1, 0.16), pt(R + 0.35, a0, 0.16), [0, 0], [0, 0.4], [0.4, 0.4], [0.4, 0], C(0x24401c), [0, 0.95, LS.LAWN, 0]);
    const g0 = pt(R + 0.35, a0, 0.16), g1 = pt(R + 0.35, a1, 0.16);
    const o0 = S.P(-Math.cos(a0) * 5.6, -Math.sin(a0) * 5.6), o1 = S.P(-Math.cos(a1) * 5.6, -Math.sin(a1) * 5.6);
    quad(b, g0, g1, [o1[0], S.world.height(o1[0], o1[1]) + 0.04, o1[1]], [o0[0], S.world.height(o0[0], o0[1]) + 0.04, o0[1]], [0, 0], [0, 1], [3, 1], [3, 0], C(0x3d5c26), [0, 0.95, LS.LAWN, 0]);
  }
  // hour marks, hands
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, p = pt(R * 0.86, a, 0.1); b.box(k % 3 ? 0.12 : 0.2, 0.05, k % 3 ? 0.3 : 0.42, T(p[0], p[1], p[2], S.yaw + a + Math.PI / 2 + Math.PI, 0, 0), { color: C(0xe8e2d0), surf: LS.PAINT, rough: 0.6 }); }
  const hand = (turn, len, wdt, col) => {
    const a = turn * Math.PI * 2, p0 = pt(-0.3, a, 0.16), p1 = pt(len, a, 0.16);
    b.beam(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], wdt, 0.04, { color: col, surf: LS.METAL, rough: 0.4, metal: 0.6 });
  };
  hand(0.84, 1.45, 0.16, C(0x15171a)); hand(0.16, 2.1, 0.12, C(0x15171a)); hand(0.52, 2.35, 0.05, C(0xb02a24));
  const hub = pt(0, 0, 0.18); b.cyl(0.14, 0.14, 0.08, 10, T(hub[0], hub[1], hub[2]), { color: C(0xb89a3a), surf: LS.METAL, rough: 0.35, metal: 0.9 });
}

function stPierre(L, lm) {
  const S = local(L, lm, 'town-rivegauche'), { b, M } = S;
  const g = { wall: MOLASSE, style: FS.GOTHIC, storeys: 1, seed: 71, lit: 0.5 };
  S.body(0, 0, { ...g, w: 13, d: 50, storeyH: 19, bay: 5.5, roof: 'gable', roofCol: C(0x6e7a70), roofH: 8, eaves: 0.3, roofSurf: LS.SLATE });
  S.body(0, 12, { ...g, w: 32, d: 10, storeyH: 19, bay: 5, roof: 'gable', roofCol: C(0x6e7a70), roofH: 7.5, eaves: 0.3, roofSurf: LS.SLATE });
  // the two towers flanking the choir and the green copper flèche between them
  for (const sd of [-1, 1]) {
    sqTower(S, sd * 11.5, 21, 9, 36, { style: FS.GOTHIC, storeys: 3, bays: 1, seed: 73 + sd, lit: 0.3 });
    b.cyl(6.6, sd > 0 ? 4.0 : 0.05, sd > 0 ? 5 : 9, 4, M(sd * 11.5, 36, 21, Math.PI / 4), sd > 0 ? { color: COPPER, surf: LS.SLATE, rough: 0.6 } : tiles(TILE_G));
    if (sd > 0) b.cyl(1.6, 0.03, 6, 6, M(sd * 11.5, 41, 21), { color: COPPER, surf: LS.SLATE, rough: 0.6, open: true });
  }
  b.cyl(2.6, 2.2, 8, 8, M(0, 27, 21), { color: COPPER, surf: LS.SLATE, rough: 0.6, open: true });
  b.cyl(2.9, 0.03, 23, 8, M(0, 35, 21), { color: COPPER, surf: LS.SLATE, rough: 0.6, open: true });
  b.cyl(6.5, 6.5, 22, 12, M(0, -4, 27), { ...stone(), open: true });
  b.cyl(6.9, 0.05, 6, 12, M(0, 18, 27), { color: C(0x6e7a70), surf: LS.SLATE, rough: 0.6, open: true });
  // the neoclassical portico of the west front
  for (let i = 0; i < 6; i++) b.cyl(0.75, 0.65, 13, 10, M(-7.5 + i * 3, 0, -28.5), { ...stone(MOLASSE_L), open: true });
  b.box(18, 1.6, 4.5, M(0, 13.8, -27.5), stone(MOLASSE_L));
  roof(b, S.F(0, -27.5, Math.PI / 2), 4.5, 18, S.y + 14.6, 3.4, 0.2, C(0x6e7a70), LS.SLATE, { gable: true, wallCol: MOLASSE_L });
  b.cyl(31, 33, 7, 20, M(0, -6.6, 0), { ...stone(MOLASSE_D), open: true });
}

const BUILD = { cathedral: cathedralLausanne, sauvabelin, ouchy, vufflens, church, nyon, globe, horloge, stpierre: stPierre };

export function buildLandmarks(L) {
  const { world } = L.ctx;
  const out = [];
  for (const lm of world.landmarks) {
    const y = lm.onWater ? 0 : world.height(lm.x, lm.z);
    out.push({ id: lm.id, name: lm.name, x: lm.x, y, z: lm.z, r: lm.r, top: lm.top, topY: y + lm.top, yaw: lm.yaw || 0, onWater: !!lm.onWater });
    const fn = BUILD[lm.id];
    if (!fn) continue;
    // each landmark builds on its own: one failing never takes the others (or the town it shares a mesh with) down
    try { fn(L, lm); out[out.length - 1].built = true; } catch (err) { out[out.length - 1].built = false; console.error(`[props] landmark ${lm.id} failed`, err); }
  }
  return out;
}
