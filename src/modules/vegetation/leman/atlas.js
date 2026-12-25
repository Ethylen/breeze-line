// Léman foliage atlas (4 x 4 tiles, same data layout as ../atlas.js: R value, G accent, B ao, A coverage).
// Painted from its own random stream; the coast atlas is not touched.
//
// Tile index = col + 4 * row (row 0 at the BOTTOM of the texture):
//    0 broadleaf A (lime / walnut)   1 broadleaf B          2 poplar / small leaves   3 hedge, bush
//    4 fir bough A                   5 fir bough B          6 willow curtain A        7 willow curtain B
//    8 fruit tree spray              9 plane (large leaves) 10 vine row, side view A  11 vine row, side view B
//   12 far broadleaf tree           13 far Lombardy poplar  14 far fir                15 far hedge / scrub mound
import { makeRng } from '../../../core/noise.js';
import { newCanvas, inTile, finish, blade, leaf, line, px, LAYERS, paintHillRound, paintHillMaquis, paintCrownBlob } from '../atlas.js';

const TAU = Math.PI * 2;

/** Deciduous foliage: many small leaves in twiggy sprays, a ragged disc with sky holes; optional fruit (accent). */
function paintLeafy(g, t, rng, { leaves = 600, len = 0.027, wid = 0.018, radius = 0.39, sprays = 44, spread = 0.075, fruit = 0 } = {}) {
  const sp = [];
  for (let i = 0; i < sprays; i++) {
    const a = rng() * TAU, r = Math.pow(rng(), 0.6) * radius;
    sp.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r * 0.94, rng() * TAU]);
  }
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    const n = L === 0 ? leaves * 1.2 : L === 1 ? leaves : leaves * 0.75;
    for (let i = 0; i < n; i++) {
      const s = sp[(rng() * sp.length) | 0];
      const a = s[2] + (rng() - 0.5) * 4.4, d = rng() * spread;
      const x = s[0] + Math.cos(a) * d, y = s[1] + Math.sin(a) * d;
      if (Math.hypot(x - 0.5, y - 0.5) > 0.455) continue;
      const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
      leaf(g, x, y, len * (0.7 + rng() * 0.6), wid * (0.7 + rng() * 0.6), a, px(v, 0, lay.ao));
    }
  }
  for (let i = 0; i < fruit; i++) {
    const s = sp[(rng() * sp.length) | 0];
    const x = s[0] + (rng() - 0.5) * 0.1, y = s[1] + (rng() - 0.5) * 0.1;
    leaf(g, x, y, 0.011, 0.011, 0, px(0.6 + rng() * 0.4, 1, 1));
  }
}

/** A flat fir bough seen from above: the branch runs from the bottom of the tile to the top, twigs both sides. */
function paintFirBough(g, t, rng) {
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    const twigs = 15;
    const bendAll = (rng() - 0.5) * 0.08;
    for (let i = 0; i < twigs; i++) {
      const f = (i + rng() * 0.6) / twigs;                       // along the branch
      const by = 0.05 + f * 0.86, bx = 0.5 + bendAll * Math.sin(f * 3);
      const span = 0.40 * Math.pow(Math.sin(Math.PI * Math.min(1, f * 0.78 + 0.2)), 0.8) * (1 - 0.5 * f * f) + 0.03;
      for (const side of [-1, 1]) {
        const a = side * (1.05 - 0.45 * f) + (rng() - 0.5) * 0.25;            // twigs sweep forward towards the tip
        const l = span * (0.75 + rng() * 0.35);
        const ex = bx + Math.sin(a) * l, ey = by + Math.cos(a) * l * 0.9;
        const steps = 7 + ((l * 30) | 0);
        for (let k = 0; k <= steps; k++) {
          const u = k / steps, x = bx + (ex - bx) * u, y = by + (ey - by) * u;
          if (x < 0.05 || x > 0.95 || y > 0.95) continue;
          // short needles brushing both ways along the twig
          for (let q = 0; q < 3; q++) {
            const na = a + (rng() < 0.5 ? 1 : -1) * (0.7 + rng() * 0.7), nl = 0.02 + rng() * 0.02;
            const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
            line(g, x, y, x + Math.sin(na) * nl, y + Math.cos(na) * nl, t * (1.5 + rng()), px(v * (0.75 + 0.25 * u), 0, lay.ao * (0.6 + 0.4 * u)));
          }
        }
      }
    }
    if (L === 0) line(g, 0.5, 0.04, 0.5 + bendAll, 0.9, t * 2.4, px(0.3, 1, 0.5));
  }
}

/** Weeping-willow curtain: long thin shoots hanging from the top of the tile, slim leaves along them. */
function paintWillow(g, t, rng) {
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    for (let i = 0; i < 24; i++) {
      let x = 0.08 + rng() * 0.84, y = 0.95 - rng() * 0.12;
      const len = 0.5 + rng() * 0.42, sway = (rng() - 0.5) * 0.05, steps = 20;
      let a = Math.PI + (rng() - 0.5) * 0.5;                       // pointing down
      for (let k = 0; k < steps; k++) {
        const nx = x + Math.sin(a) * len / steps, ny = y + Math.cos(a) * len / steps;
        if (nx < 0.05 || nx > 0.95 || ny < 0.04) break;
        const v = lay.v[0] + (lay.v[1] - lay.v[0]) * rng();
        line(g, x, y, nx, ny, t * 1.1, px(v * 0.85, 0.25, lay.ao));
        for (let s = 0; s < 2; s++) {
          const b = a + (rng() < 0.5 ? 1 : -1) * (0.35 + rng() * 0.5), l = 0.03 + rng() * 0.03;
          leaf(g, nx + Math.sin(b) * l * 0.5, ny + Math.cos(b) * l * 0.5, l * 0.6, 0.006 + rng() * 0.004, Math.PI / 2 - b, px(v, 0, lay.ao));
        }
        x = nx; y = ny; a += sway + (rng() - 0.5) * 0.1; a = a * 0.9 + Math.PI * 0.1;
      }
    }
  }
}

/**
 * A trained vine row seen from the side (the tile stands for ~4 m of row, 1.9 m tall): gnarled stocks, a
 * trimmed wall of big leaves between the wires, a few shoots above. No side margin: quads mirror the tile.
 */
function paintVineRow(g, t, rng) {
  // stocks (accent = bark)
  for (let i = 0; i < 4; i++) {
    let x = 0.125 + i * 0.25 + (rng() - 0.5) * 0.04, y = 0;
    const top = 0.33 + rng() * 0.08;
    while (y < top) {
      const nx = x + (rng() - 0.5) * 0.02, ny = y + 0.05;
      line(g, x, y, nx, ny, t * (3.4 - 1.4 * y / top), px(0.3 + rng() * 0.25, 1, 0.75));
      x = nx; y = ny;
    }
    // the two canes tied along the fruiting wire
    line(g, x, y, x - 0.11, y + 0.02, t * 1.6, px(0.4, 1, 0.7));
    line(g, x, y, x + 0.11, y + 0.02, t * 1.6, px(0.4, 1, 0.7));
  }
  const ragTop = (x) => 0.9 + 0.035 * Math.sin(x * 23 + 1) + 0.03 * Math.sin(x * 61);
  const ragBot = (x) => 0.30 + 0.05 * Math.sin(x * 17 + 2) + 0.04 * Math.sin(x * 43);
  for (let L = 0; L < 3; L++) {
    const lay = LAYERS[L];
    const n = L === 0 ? 520 : 400;
    for (let i = 0; i < n; i++) {
      const x = rng() * 1.1 - 0.05;
      const y0 = ragBot(x) + (L === 2 ? 0.05 : 0), y1 = ragTop(x) - (L === 2 ? 0.02 : 0);
      const y = y0 + (y1 - y0) * rng();
      const v = (lay.v[0] + (lay.v[1] - lay.v[0]) * rng()) * (0.8 + 0.2 * (y - 0.3) / 0.6);
      const s = 0.8 + rng() * 0.5;
      // vine leaves are broad; the tile is about twice as wide (4 m) as it is tall (1.9 m)
      leaf(g, x, y, 0.016 * s, 0.031 * s, (rng() - 0.5) * 0.9, px(v, 0, lay.ao * (0.55 + 0.45 * Math.min(1, (y - 0.25) / 0.4))));
    }
  }
  // free shoots above the top wire
  for (let i = 0; i < 16; i++) {
    const x = 0.03 + rng() * 0.94, h = 0.03 + rng() * 0.06, y = ragTop(x) - 0.02;
    line(g, x, y, x + (rng() - 0.5) * 0.02, Math.min(0.985, y + h), t * 1.2, px(0.6, 0.15, 1));
    leaf(g, x + (rng() - 0.5) * 0.02, Math.min(0.975, y + h * 0.8), 0.014, 0.024, rng() * 3, px(0.75 + rng() * 0.25, 0, 1));
  }
  // a few gaps in the foliage wall
  g.save();
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 5; i++) {
    const x = rng(), y = 0.36 + rng() * 0.3;
    g.fillStyle = 'rgba(0,0,0,1)';
    g.beginPath(); g.ellipse(x, y, 0.012 + rng() * 0.014, 0.03 + rng() * 0.04, rng() * 3, 0, TAU); g.fill();
  }
  g.restore();
}

function paintFarPoplar(g, t, rng) {
  // Lombardy poplar: a tall narrow column, widest below the middle, bare foot
  blade(g, 0.5, 0.02, 0.5, 0.3, 0.004, 0.012, px(0.4, 1, 0.5));
  paintCrownBlob(g, t, rng, (r) => {
    const y = 0.1 + r() * 0.86;
    const f = (y - 0.1) / 0.86;
    const w = 0.125 * Math.pow(Math.sin(Math.PI * Math.min(1, f * 0.8 + 0.17)), 0.7) * (1 - f * 0.5) + 0.008;
    const x = 0.5 + (r() + r() - 1) * w;
    return [x, y, 0.4 + 0.6 * f];
  }, { dabs: 620, dab: 0.022 });
}

function paintFarFir(g, t, rng) {
  // spruce / fir: a dark cone of drooping tiers on a straight stem
  blade(g, 0.5, 0.02, 0.5, 0.15, 0.002, 0.012, px(0.35, 1, 0.5));
  paintCrownBlob(g, t, rng, (r) => {
    const y = 0.09 + r() * 0.87;
    const f = (y - 0.09) / 0.87;
    const tier = 0.72 + 0.28 * Math.abs(Math.sin(f * 30));
    const w = (0.30 * Math.pow(1 - f, 0.9) + 0.012) * tier;
    const q = r() + r() - 1;
    const x = 0.5 + q * w;
    return [x, y - Math.abs(q) * w * 0.22, 0.35 + 0.65 * Math.max(f, Math.abs(q))];
  }, { dabs: 720, dab: 0.024, needle: true });
}

export function makeLemanFoliageAtlas(size, seed) {
  const [canvas, g] = newCanvas(size, size);
  const rng = makeRng(seed);
  const ts = size / 4;
  const painters = [
    (c, t) => paintLeafy(c, t, rng, { leaves: 620, len: 0.027, wid: 0.018 }),
    (c, t) => paintLeafy(c, t, rng, { leaves: 540, len: 0.029, wid: 0.017, radius: 0.37, sprays: 36 }),
    (c, t) => paintLeafy(c, t, rng, { leaves: 760, len: 0.020, wid: 0.014, radius: 0.40, sprays: 54, spread: 0.06 }),
    (c, t) => paintLeafy(c, t, rng, { leaves: 700, len: 0.022, wid: 0.012, radius: 0.41, sprays: 60, spread: 0.06 }),
    (c, t) => paintFirBough(c, t, rng), (c, t) => paintFirBough(c, t, rng),
    (c, t) => paintWillow(c, t, rng), (c, t) => paintWillow(c, t, rng),
    (c, t) => paintLeafy(c, t, rng, { leaves: 440, len: 0.030, wid: 0.017, radius: 0.38, sprays: 30, fruit: 26 }),
    (c, t) => paintLeafy(c, t, rng, { leaves: 400, len: 0.036, wid: 0.027, radius: 0.38, sprays: 34 }),
    (c, t) => paintVineRow(c, t, rng), (c, t) => paintVineRow(c, t, rng),
    (c, t) => paintHillRound(c, t, rng), (c, t) => paintFarPoplar(c, t, rng), (c, t) => paintFarFir(c, t, rng), (c, t) => paintHillMaquis(c, t, rng),
  ];
  painters.forEach((paint, i) => {
    const col = i % 4, row = (i / 4) | 0;
    inTile(g, col * ts, size - (row + 1) * ts, ts, ts, paint);
  });
  return finish(canvas, g, 4, 4, { round: 10 });
}
