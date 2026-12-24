// Building assembly helpers on top of parts.js: facades described by a small spec, gabled canal-tile
// roofs with a Provencal "genoise" eave, quoins, plinths.
import { L, S } from './builder.js';
import { wall, reveal, mould, surround, windowUnit, doorUnit, shutters, tileSlope, ridgeLine } from './parts.js';

/**
 * Run fn(len) in the facade frame of one side of a rectangular footprint r = { x0, x1, z0, z1 }.
 * side: 'W' faces -x (the track), 'E' faces +x, 'S' faces -z, 'N' faces +z.
 */
export function onSide(b, r, side, fn) {
  if (side === 'W') b.at(r.x0, 0, r.z0, -Math.PI / 2, () => fn(r.z1 - r.z0));
  else if (side === 'E') b.at(r.x1, 0, r.z1, Math.PI / 2, () => fn(r.z1 - r.z0));
  else if (side === 'S') b.at(r.x1, 0, r.z0, Math.PI, () => fn(r.x1 - r.x0));
  else b.at(r.x0, 0, r.z1, 0, () => fn(r.x1 - r.x0));
}

/**
 * A facade from y0 to y1. items: [{ kind: 'win' | 'door', x (centre), w, y0, y1, arch, lit, pic (atlas rect name),
 * shutters, bars, fan, glazed, open }].  k: { stucco, stone, wood (joinery), shutter, atlas, plinth (height),
 * band: [y, ...] string courses, quoin: 'both' | 'left' | 'right' | null }
 */
export function facade(b, len, y0, y1, items, k) {
  const ops = items.map((it) => ({ ...it, x0: it.x - it.w / 2, x1: it.x + it.w / 2, depth: 0.24 }));
  // baked shading: darker under the eaves and where rain splashes back from the ground
  const shade = (x, y) => (0.80 + 0.2 * Math.min(1, (y1 - y) / 0.9)) * (0.86 + 0.14 * Math.min(1, (y - y0) / 0.7)) * (k.shade ?? 1);
  wall(b, 0, len, y0, y1, k.stucco, ops, { shade, cell: 1.6 });
  const dark = { ...k.stucco, tint: k.stucco.tint.map((c) => c * 0.8) };
  for (const p of ops) {
    reveal(b, p, p.depth, dark, { sillSt: k.stone });
    if (k.stone && p.surround !== false) surround(b, p, k.stone, { sill: p.kind === 'win', key: !p.arch, w: p.arch ? 0.12 : 0.16 });
    const pic = p.pic ? k.atlas.r(p.pic) : k.atlas.r('winDark');
    const lit = p.pic && p.pic !== 'winDark' ? (p.lit ?? 2.4) : 0;
    if (p.kind === 'door') doorUnit(b, p, { wood: p.wood || k.wood, depth: 0.2, lit, rect: pic, fan: p.fan ?? 0, glazed: p.glazed ?? 0.5, open: p.open, stepSt: k.stone });
    else windowUnit(b, p, { wood: k.wood, depth: 0.18, lit, rect: pic, bars: p.bars ?? 2 });
    if (p.shutters) shutters(b, p, k.shutter, p.shutters);
  }
  // plinth, string courses and quoins stand proud of the render
  if (k.plinth) {
    let x = 0;
    const doors = ops.filter((p) => p.kind === 'door' && p.y0 < y0 + k.plinth).sort((a, c) => a.x0 - c.x0);
    for (const d of [...doors, { x0: len, x1: len }]) {
      if (d.x0 - 0.16 > x + 0.05) b.box(x, y0, 0, d.x0 - 0.16, y0 + k.plinth, 0.035, { ...k.stone, bot: 0.7 }, 'xXYZ');
      x = d.x1 + 0.16;
    }
  }
  for (const y of k.band || []) mould(b, 0, len, [[0, y + 0.09], [0.05, y + 0.07], [0.05, y - 0.05], [0.025, y - 0.09], [0, y - 0.09]], k.stone);
  if (k.quoin) {
    const n = Math.round((y1 - y0 - (k.plinth || 0)) / 0.3), h = (y1 - y0 - (k.plinth || 0)) / n;
    for (let i = 0; i < n; i++) {
      const ya = y0 + (k.plinth || 0) + i * h, w = i % 2 ? 0.34 : 0.5;
      const st = { ...k.stone, tint: k.stone.tint.map((c) => c * (0.92 + 0.14 * b.rng())) };
      if (k.quoin !== 'right') b.box(0, ya + 0.008, 0, w, ya + h - 0.008, 0.028, st, 'XyYZ');
      if (k.quoin !== 'left') b.box(len - w, ya + 0.008, 0, len, ya + h - 0.008, 0.028, st, 'xyYZ');
    }
  }
}

/** Triangular gable above a facade of the given length (facade frame). */
export function gable(b, len, y, slope, st) {
  const sst = { ...st, uv0: [b.rng(), b.rng()] };
  b.tri([0, y, 0], [len, y, 0], [len / 2, y + len / 2 * slope, 0], sst, null, [0.85, 0.85, 0.75]);
}

/**
 * Gabled canal-tile roof over r with the ridge along z. slope = rise / run.
 * o: { oe (eave overhang), og0 / og1 (gable overhang at z0 / z1, 0 where the roof meets a wall), detail }
 * Returns the ridge height.
 */
export function gableRoof(b, r, eaveY, slope, o = {}) {
  const oe = o.oe ?? 0.42, og0 = o.og0 ?? 0.28, og1 = o.og1 ?? 0.28;
  const half = (r.x1 - r.x0) / 2, xc = (r.x0 + r.x1) / 2, run = half + oe, rise = run * slope;
  const yE = eaveY - oe * slope, yR = eaveY + half * slope;
  const za = r.z0 - og0, zb = r.z1 + og1, len = zb - za;
  const tiles = S(L.ROOF, o.tint || [1, 1, 1]);
  b.at(r.x0 - oe, yE, za, 0, () => tileSlope(b, len, run, rise, { st: tiles, detail: o.detail, pitch: b.low ? 0.34 : 0.23 }));
  b.at(r.x1 + oe, yE, zb, Math.PI, () => tileSlope(b, len, run, rise, { st: tiles, detail: o.detail, pitch: b.low ? 0.34 : 0.23 }));
  // boarded underside (seen at the overhangs)
  const under = S(L.WOOD, [0.34, 0.27, 0.2], { ts: 1.6 });
  b.quad([r.x0 - oe, yE - 0.03, zb], [r.x0 - oe, yE - 0.03, za], [xc, yR - 0.03, za], [xc, yR - 0.03, zb], under);
  b.quad([r.x1 + oe, yE - 0.03, za], [r.x1 + oe, yE - 0.03, zb], [xc, yR - 0.03, zb], [xc, yR - 0.03, za], under);
  ridgeLine(b, [[xc, yR + 0.05, za - 0.02], [xc, yR + 0.05, zb + 0.02]], { st: tiles });
  for (const [og, z] of [[og0, za + 0.07], [og1, zb - 0.07]]) {
    if (!og) continue;
    ridgeLine(b, [[r.x0 - oe, yE + 0.05, z], [xc, yR + 0.05, z]], { st: tiles, r: 0.085 });
    ridgeLine(b, [[r.x1 + oe, yE + 0.05, z], [xc, yR + 0.05, z]], { st: tiles, r: 0.085 });
  }
  // genoise: three corbelled rows of tiles carrying the eave
  if (o.genoise !== false) {
    const g = S(L.ROOF, [0.92, 0.84, 0.76], { ts: 0.5 });
    const yu = yE - 0.03;
    const prof = [[oe - 0.04, yu], [oe - 0.04, yu - 0.07], [oe * 0.64, yu - 0.07], [oe * 0.64, yu - 0.16], [oe * 0.32, yu - 0.16], [oe * 0.32, yu - 0.25], [0, yu - 0.25]];
    onSide(b, r, 'W', (l) => mould(b, 0, l, prof, g));
    onSide(b, r, 'E', (l) => mould(b, 0, l, prof, g));
  }
  return yR;
}

/** Same roof with the ridge along x (r is still given in station x / z). */
export function gableRoofX(b, r, eaveY, slope, o = {}) {
  b.push().rotateY(Math.PI / 2);
  // frame: local z -> +x, local x -> -z
  const yR = gableRoof(b, { x0: -r.z1, x1: -r.z0, z0: r.x0, z1: r.x1 }, eaveY, slope, o);
  b.pop();
  return yR;
}
