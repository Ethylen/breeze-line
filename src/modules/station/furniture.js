// Street furniture and lighting: lamp posts, pendants, benches, bins, planters, bicycles, signs ...
// All functions draw in the current builder frame with the object standing on y = 0 at the origin.
// "Front" of an object is its local -x side (towards the track) unless noted.
import { L, S } from './builder.js';

const WARM = [1.0, 0.62, 0.30];                 // colour of the lamps (sodium-warm LED)
const LAMP_GAIN = 2.2;                         // overall strength of the baked lamp light
export const lampLight = (k) => [WARM[0] * k * LAMP_GAIN, WARM[1] * k * 1.08 * LAMP_GAIN, WARM[2] * k * 1.1 * LAMP_GAIN];
const bulb = (k = 9) => S(L.ATLAS, [1.0, 0.74, 0.42], { emis: k, uv0: [0, 0], rough: 0.4 });
const blankUv = (atlas) => { const r = atlas.r('blank'); const u = (r[0] + r[2]) / 2, v = (r[1] + r[3]) / 2; return [u, v, u, v]; };

/** Flat picture from the atlas on a vertical plane facing local -x, centred at (x, y, z). */
export function picture(b, atlas, name, x, y, z, w, h, o = {}) {
  const st = S(L.ATLAS, o.tint || [1, 1, 1], { rough: o.rough ?? 0.35, emis: o.emis ?? 0, uv0: [0, 0] });
  const r = atlas.r(name);
  b.quad([x, y - h / 2, z - w / 2], [x, y - h / 2, z + w / 2], [x, y + h / 2, z + w / 2], [x, y + h / 2, z - w / 2], st, r);
  if (o.back) b.quad([x + o.back, y - h / 2, z + w / 2], [x + o.back, y - h / 2, z - w / 2], [x + o.back, y + h / 2, z - w / 2], [x + o.back, y + h / 2, z + w / 2], st, o.backBlank ? blankUv(atlas) : r);
}

/** Traditional lantern post (station A): fluted base, slender shaft, swan neck, four-sided lantern. */
export function lanternPost(b, metal, o = {}) {
  const H = o.h ?? 3.7, reach = o.reach ?? 0.75, seg = o.seg ?? 8;
  b.lathe(0, 0, [[0.15, 0], [0.15, 0.06], [0.11, 0.12], [0.085, 0.55], [0.1, 0.6], [0.06, 0.68], [0.045, 1.2], [0.04, H - 0.5]], seg, { ...metal, bot: 0.7 }, { tints: [0.6, 0.7, 0.85, 1, 1, 1, 1, 1] });
  // swan neck towards -x
  const neck = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; neck.push([-reach * 0.5 + Math.cos(a) * reach * 0.5, H - 0.5 + Math.sin(a) * 0.42, 0]); }
  neck.push([-reach, H - 0.62, 0]);
  b.tube(neck, 0.024, 6, metal);
  b.tube([[0, H - 0.9, 0], [-reach * 0.42, H - 0.2, 0]], 0.012, 4, metal);        // scroll brace
  lantern(b, -reach, H - 0.62, 0, metal, o);
}

/** Hanging lantern body with its top at (x, y, z); registers the fake light + halo. */
export function lantern(b, x, y, z, metal, o = {}) {
  const s = o.size ?? 1;
  b.lathe(x, z, [[0.03 * s, y], [0.17 * s, y - 0.1 * s], [0.19 * s, y - 0.13 * s]], 4, metal, { smooth: false, a0: Math.PI / 4 });   // cap
  b.lathe(x, z, [[0.155 * s, y - 0.13 * s], [0.1 * s, y - 0.44 * s]], 4, bulb(o.emis ?? 7), { smooth: false, a0: Math.PI / 4 });      // glowing panes
  b.lathe(x, z, [[0.1 * s, y - 0.44 * s], [0.02 * s, y - 0.5 * s]], 4, metal, { smooth: false, a0: Math.PI / 4 });
  b.lamp(x, y - 0.36 * s, z, lampLight(o.power ?? 3.4), o.range ?? 9.5, { down: 0.7 });
  b.sprite(x, y - 0.3 * s, z, o.glow ?? 0.85, lampLight(o.glowGain ?? 0.22));
}

/** Promenade column with two opal globes (station B). */
export function globePost(b, metal, o = {}) {
  const H = o.h ?? 4.3, arm = 0.55, seg = 8;
  b.lathe(0, 0, [[0.17, 0], [0.17, 0.08], [0.12, 0.16], [0.1, 0.8], [0.115, 0.84], [0.07, 0.92], [0.05, H]], seg, { ...metal, bot: 0.7 });
  b.lathe(0, 0, [[0.05, H], [0.075, H + 0.05], [0.02, H + 0.2], [0.0, H + 0.32]], 6, metal);
  for (const sgn of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 0.5; pts.push([0, H - 0.55 + Math.sin(a) * 0.3, sgn * (arm - Math.cos(a) * arm)]); }
    b.tube(pts, 0.02, 5, metal);
    const gy = H - 0.25 + 0.2;
    b.cyl(0, H - 0.26, H - 0.18, sgn * arm, 0.06, 0.08, 6, metal);
    globe(b, 0, gy, sgn * arm, 0.17, o);
  }
}

/** Opal glass globe centred at (x, y, z). */
export function globe(b, x, y, z, r, o = {}) {
  const prof = [];
  const n = o.rings ?? 6;
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; prof.push([Math.max(0.001, Math.cos(a) * r), y + Math.sin(a) * r]); }
  b.lathe(x, z, prof, o.gseg ?? 10, bulb(o.emis ?? 5.5));
  b.lamp(x, y, z, lampLight(o.power ?? 2.6), o.range ?? 9, { down: 0.35 });
  b.sprite(x, y, z, o.glow ?? 0.8, lampLight(o.glowGain ?? 0.19));
}

/** Enamel-shade pendant hanging from (x, y, z) on a rod of the given length (canopy lighting). */
export function pendant(b, x, y, z, len, metal, o = {}) {
  b.cyl(x, y - len, y, z, 0.008, 0.008, 4, metal);
  const yb = y - len;
  const shadeOut = { ...metal }, shadeIn = S(L.ATLAS, [0.95, 0.9, 0.78], { emis: 1.6, uv0: [0, 0], rough: 0.6 });
  b.lathe(x, z, [[0.035, yb + 0.02], [0.06, yb - 0.02], [0.21, yb - 0.12], [0.22, yb - 0.135]], 10, shadeOut);
  b.lathe(x, z, [[0.215, yb - 0.135], [0.055, yb - 0.03]], 10, shadeIn);       // white enamel inside, lit by the bulb
  b.lathe(x, z, [[0.001, yb - 0.17], [0.045, yb - 0.14], [0.04, yb - 0.08], [0.02, yb - 0.04]], 6, bulb(o.emis ?? 14));
  b.lamp(x, yb - 0.14, z, lampLight(o.power ?? 2.5), o.range ?? 8, { down: 1 });
  b.sprite(x, yb - 0.13, z, o.glow ?? 0.6, lampLight(o.glowGain ?? 0.22));
}

/** Slatted timber bench with cast-iron ends. Length along local z, facing -x. */
export function bench(b, wood, iron, len = 1.8) {
  const hz = len / 2;
  for (const z of [-hz + 0.12, hz - 0.12]) {
    // end frame: front leg, back leg + backrest stanchion, seat bearer, armrest
    b.tube([[-0.24, 0, z], [-0.22, 0.42, z]], 0.02, 5, iron);
    b.tube([[0.2, 0, z], [0.16, 0.42, z], [0.22, 0.86, z]], 0.02, 5, iron);
    b.tube([[-0.24, 0.42, z], [0.16, 0.42, z]], 0.018, 5, iron);
    b.tube([[-0.24, 0.42, z], [-0.25, 0.62, z], [-0.1, 0.66, z], [0.18, 0.62, z]], 0.016, 5, iron);
  }
  const slat = { ...wood, rot: false, ts: 0.9 };
  for (let i = 0; i < 5; i++) { const x = -0.24 + i * 0.095; b.box(x, 0.435, -hz, x + 0.075, 0.465, hz, slat, 'xXyYzZ'); }
  for (let i = 0; i < 3; i++) {
    b.push().translate(0.175 + i * 0.018, 0.53 + i * 0.115, 0).rotateZ(-0.16);
    b.box(-0.014, 0, -hz, 0.014, 0.085, hz, slat, 'xXyYzZ');
    b.pop();
  }
}

/** Litter bin: perforated steel drum on a post ring with a hood. */
export function bin(b, metal, o = {}) {
  const r = 0.2;
  b.lathe(0, 0, [[r * 0.85, 0.12], [r, 0.16], [r, 0.78], [r * 1.04, 0.8]], 10, { ...metal, bot: 0.7 });
  b.disc(0, 0.72, 0, r * 0.97, 10, S(L.ATLAS, [0.03, 0.03, 0.03], { uv0: [0, 0] }));
  b.cyl(0, 0, 0.16, 0, 0.04, 0.04, 6, metal);
  if (o.hood !== false) {
    b.lathe(0, 0, [[r * 1.08, 0.98], [r * 0.7, 1.05], [0.001, 1.07]], 10, metal);
    for (const a of [0.5, 2.6, 4.7]) b.cyl(Math.cos(a) * r * 0.98, 0.8, 0.98, Math.sin(a) * r * 0.98, 0.012, 0.012, 4, metal);
  }
}

/** Crossed alpha cards of foliage / flowers (bucket 'soft'), centred at (x, y, z). flex = wind flexibility in m. */
export function foliage(b, atlas, name, x, y, z, w, h, o = {}) {
  const n = o.cards ?? 3, rect = atlas.r(name);
  const ph = b.rng();
  const tint = o.tint || (name === 'bougain' ? [0.72, 0.6, 0.66] : [0.74, 0.74, 0.72]);
  const mk = (flex) => ({ b: 'soft', layer: L.ATLAS, tint, wind: [flex, ph, 0, 0], uv0: [0, 0], double: false });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + (o.rot ?? ph * 3), c = Math.cos(a) * w / 2, s = Math.sin(a) * w / 2;
    const f0 = (o.flex ?? 0.03) * (o.hang ? 1 : 0.15), f1 = (o.flex ?? 0.03) * (o.hang ? 0.15 : 1);
    // two triangles with different wind weight at the bottom and the top edge
    const bk = b.bucket('soft');
    const i0 = b.vert(bk, mk(f0), x - c, y - h / 2, z - s, 0, 1, 0, rect[0], rect[1]);
    const i1 = b.vert(bk, mk(f0), x + c, y - h / 2, z + s, 0, 1, 0, rect[2], rect[1]);
    const i2 = b.vert(bk, mk(f1), x + c, y + h / 2, z + s, 0, 1, 0, rect[2], rect[3]);
    const i3 = b.vert(bk, mk(f1), x - c, y + h / 2, z - s, 0, 1, 0, rect[0], rect[3]);
    b._tri(bk, i0, i1, i2); b._tri(bk, i0, i2, i3);
  }
}

/** Terracotta pot with a flowering plant. */
export function pot(b, atlas, o = {}) {
  const r = o.r ?? 0.3, h = o.h ?? 0.5;
  const terra = S(L.ROOF, o.tint || [0.95, 0.8, 0.7], { ts: 3, rough: 1 });
  b.lathe(0, 0, [[r * 0.62, 0], [r * 0.95, h * 0.86], [r * 1.06, h * 0.87], [r * 1.06, h], [r * 0.9, h]], 10, { ...terra, bot: 0.7 });
  b.disc(0, h - 0.04, 0, r * 0.9, 10, S(L.GRAVEL, [0.4, 0.33, 0.26]));
  const ph = o.plantH ?? r * 2.2;
  foliage(b, atlas, o.plant || 'geranium', 0, h + ph * 0.36, 0, r * 2.9, ph, { flex: 0.05, cards: o.cards ?? 3 });
}

/** Long rectangular planter (rendered masonry or timber) with a row of plants. Length along z. */
export function planterBox(b, atlas, len, st, o = {}) {
  const w = o.w ?? 0.55, h = o.h ?? 0.5, hz = len / 2;
  b.box(-w / 2, 0, -hz, w / 2, h, hz, { ...st, bot: 0.7 }, 'xXzZ');
  b.box(-w / 2 - 0.03, h, -hz - 0.03, w / 2 + 0.03, h + 0.05, hz + 0.03, o.cope || st, 'xXyYzZ');
  b.box(-w / 2 + 0.06, h + 0.02, -hz + 0.06, w / 2 - 0.06, h + 0.06, hz - 0.06, S(L.GRAVEL, [0.36, 0.3, 0.24]), 'Y');
  const plants = o.plants || ['lavender', 'geranium'];
  const n = Math.max(1, Math.round(len / 0.55));
  for (let i = 0; i < n; i++) {
    const z = -hz + (i + 0.5) * len / n, name = plants[i % plants.length];
    const ph = name === 'lavender' ? 0.62 : 0.5;
    foliage(b, atlas, name, (b.rng() - 0.5) * 0.1, h + ph * 0.38, z, 0.72, ph, { flex: name === 'lavender' ? 0.09 : 0.04, cards: 2 });
  }
}

/** Hanging basket below (x, y, z): swings like a pendulum and trails flowers. */
export function hangingBasket(b, atlas, x, y, z, metal, o = {}) {
  const len = o.len ?? 0.55, ph = b.rng(), head = o.heading ?? 0.4;
  const bk = b.bucket('soft');
  const rect = atlas.r('hanging'), blank = atlas.r('blank');
  const wind = (d) => ({ b: 'soft', layer: L.ATLAS, tint: [1, 1, 1], wind: [d, ph, 2, head], uv0: [0, 0] });
  // chains (thin dark cards) + flowers, all sharing one pendulum phase
  for (const a of [0, 2.1, 4.2]) {
    const cx = Math.cos(a) * 0.17, cz = Math.sin(a) * 0.17, t = 0.006;
    const st0 = { ...wind(0), tint: [0.05, 0.05, 0.05] }, st1 = { ...wind(len), tint: [0.05, 0.05, 0.05] };
    const um = (blank[0] + blank[2]) / 2, vm = (blank[1] + blank[3]) / 2;
    const i0 = b.vert(bk, st0, x - t, y, z, 0, 1, 0, um, vm), i1 = b.vert(bk, st0, x + t, y, z, 0, 1, 0, um, vm);
    const i2 = b.vert(bk, st1, x + cx + t, y - len, z + cz, 0, 1, 0, um, vm), i3 = b.vert(bk, st1, x + cx - t, y - len, z + cz, 0, 1, 0, um, vm);
    b._tri(bk, i0, i1, i2); b._tri(bk, i0, i2, i3);
  }
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3 + ph, c = Math.cos(a) * 0.36, s = Math.sin(a) * 0.36;
    const top = y - len + 0.2, bot = y - len - 0.5;
    const i0 = b.vert(bk, wind(len + 0.5), x - c, bot, z - s, 0, 1, 0, rect[0], rect[1]);
    const i1 = b.vert(bk, wind(len + 0.5), x + c, bot, z + s, 0, 1, 0, rect[2], rect[1]);
    const i2 = b.vert(bk, wind(len - 0.2), x + c, top, z + s, 0, 1, 0, rect[2], rect[3]);
    const i3 = b.vert(bk, wind(len - 0.2), x - c, top, z - s, 0, 1, 0, rect[0], rect[3]);
    b._tri(bk, i0, i1, i2); b._tri(bk, i0, i2, i3);
  }
}

/** Flag flying from a pole top at (x, y, z); the cloth streams downwind (world wind direction wd = [x, z]). */
export function flag(b, atlas, x, y, z, w, h, wd, o = {}) {
  const bk = b.bucket('soft'), rect = atlas.r(o.name || 'flag'), ph = b.rng();
  const nu = 10, nv = 4;
  const p = b.world(x, y, z);
  const base = bk.n;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const s = i / nu, t = j / nv, d = s * w;
    // written directly in world space (the cloth must align with the world wind)
    bk.pos.push(p.x + wd[0] * d, p.y - h * (1 - t), p.z + wd[1] * d);
    bk.nrm.push(-wd[1], 0.15, wd[0]);
    bk.uv.push(rect[0] + (rect[2] - rect[0]) * s, rect[1] + (rect[3] - rect[1]) * t);
    bk.col.push(1, 1, 1); bk.mat.push(d, ph, 1, 1); bk.n++;
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const q = base + j * (nu + 1) + i;
    bk.idx.push(q, q + 1, q + nu + 2, q, q + nu + 2, q + nu + 1);
  }
}

/**
 * Bunting: a sagging line from p0 to p1 (station frame) with small triangular pennants that flutter.
 * colors: list of linear tints.
 */
export function bunting(b, atlas, p0, p1, colors, o = {}) {
  const n = Math.max(4, Math.round(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) / 0.42));
  const sag = o.sag ?? 0.35, blank = atlas.r('blank'), um = (blank[0] + blank[2]) / 2, vm = (blank[1] + blank[3]) / 2;
  const bk = b.bucket('soft');
  const at = (t) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - sag * 4 * t * (1 - t), p0[2] + (p1[2] - p0[2]) * t];
  const line = [];
  for (let i = 0; i <= n; i++) line.push(at(i / n));
  b.tube(line, 0.004, 3, S(L.ATLAS, [0.06, 0.06, 0.06], { uv0: [0, 0] }));
  for (let i = 0; i < n; i++) {
    const a = at((i + 0.12) / n), c = at((i + 0.88) / n), m = at((i + 0.5) / n), ph = b.rng();
    const tint = colors[i % colors.length];
    const top = { b: 'soft', layer: L.ATLAS, tint, wind: [0.0, ph, 1, 0] }, tip = { b: 'soft', layer: L.ATLAS, tint, wind: [0.34, ph, 1, 0] };
    const i0 = b.vert(bk, top, a[0], a[1], a[2], 1, 0, 0, um, vm), i1 = b.vert(bk, top, c[0], c[1], c[2], 1, 0, 0, um, vm);
    const i2 = b.vert(bk, tip, m[0], m[1] - 0.3, m[2], 1, 0, 0, um, vm);
    b._tri(bk, i0, i1, i2);
  }
}

/** Bicycle leaning in a rack. Length along local z, wheels are alpha cards. */
export function bicycle(b, atlas, paint, o = {}) {
  const R = 0.34, wb = 1.04, lean = o.lean ?? 0.1;
  b.push().rotateZ(lean);
  const dark = S(L.METAL, [0.05, 0.05, 0.05], { metal: 0.5, rough: 0.7 });
  const chrome = S(L.METAL, [0.7, 0.7, 0.7], { metal: 1, rough: 0.35 });
  const rear = [0, R, -wb / 2], front = [0, R, wb / 2], bb = [0, R - 0.06, -0.08], seat = [0, R + 0.5, -0.28], head = [0, R + 0.5, 0.3], headTop = [0, R + 0.62, 0.26];
  const t = 0.016;
  b.tube([bb, seat], t, 5, paint); b.tube([seat, head], t, 5, paint); b.tube([bb, head], t * 1.1, 5, paint);
  b.tube([rear, bb], t * 0.7, 4, paint); b.tube([rear, seat], t * 0.7, 4, paint);
  b.tube([head, [0, R + 0.2, 0.42], front], t * 0.8, 4, paint);                           // fork
  b.tube([head, headTop], t, 5, chrome);
  b.tube([[-0.24, R + 0.64, 0.2], [-0.2, R + 0.66, 0.26], headTop, [0.2, R + 0.66, 0.26], [0.24, R + 0.64, 0.2]], 0.011, 4, chrome);   // handlebar
  b.tube([seat, [0, R + 0.62, -0.3]], 0.012, 4, chrome);
  b.box(-0.06, R + 0.62, -0.42, 0.06, R + 0.66, -0.18, dark, 'xXyYzZ');                   // saddle
  b.cyl(0, bb[1] - 0.09, bb[1] + 0.09, bb[2], 0.008, 0.008, 4, dark);                     // crank (schematic)
  // wheels + chainring
  const wr = atlas.r('wheel');
  const card = { b: 'soft', layer: L.ATLAS, tint: [1, 1, 1], wind: [0, 0, 0, 0], uv0: [0, 0] };
  for (const c of [rear, front]) b.quad([0, c[1] - R, c[2] - R], [0, c[1] - R, c[2] + R], [0, c[1] + R, c[2] + R], [0, c[1] + R, c[2] - R], card, wr);
  if (o.basket) b.box(-0.17, R + 0.42, 0.42, 0.17, R + 0.62, 0.66, S(L.WOOD, [0.62, 0.48, 0.3], { ts: 0.3 }), 'xXyzZ');
  b.pop();
}

/** Row of hoop bicycle stands along z. */
export function bikeRack(b, metal, n, pitch = 0.75) {
  for (let i = 0; i < n; i++) {
    const z = (i - (n - 1) / 2) * pitch;
    const pts = [];
    for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; pts.push([-Math.cos(a) * 0.35, 0.5 + Math.sin(a) * 0.3, z]); }
    b.tube([[-0.35, 0, z], ...pts, [0.35, 0, z]], 0.022, 5, metal);
  }
}

/** Cast-iron drinking fountain with a basin. */
export function fountain(b, metal) {
  b.lathe(0, 0, [[0.2, 0], [0.2, 0.05], [0.12, 0.1], [0.09, 0.72], [0.12, 0.76], [0.3, 0.88], [0.31, 0.94], [0.26, 0.94]], 10, { ...metal, bot: 0.7 });
  b.disc(0, 0.9, 0, 0.26, 10, S(L.ATLAS, [0.1, 0.13, 0.13], { uv0: [0, 0], rough: 0.08 }));   // water in the basin
  b.lathe(0, 0, [[0.035, 0.9], [0.03, 1.18], [0.05, 1.22], [0.001, 1.3]], 6, metal);
  b.tube([[0, 1.14, 0], [-0.1, 1.17, 0], [-0.15, 1.1, 0]], 0.012, 4, S(L.METAL, [0.75, 0.56, 0.24], { metal: 0.9, rough: 0.5 }));
}

/** Glazed notice / poster case on the wall or on two legs. Faces -x; centre at height y. */
export function posterCase(b, atlas, name, y, w, h, frame, o = {}) {
  const d = 0.07;
  b.box(-d, y - h / 2 - 0.04, -w / 2 - 0.04, 0, y + h / 2 + 0.04, w / 2 + 0.04, frame, 'xXyYzZ');
  picture(b, atlas, name, -d - 0.004, y, 0, w, h, { emis: o.emis ?? 0.0, rough: 0.12 });
  if (o.legs) for (const z of [-w / 2 + 0.03, w / 2 - 0.03]) b.box(-0.05, 0, z - 0.025, -0.01, y - h / 2 - 0.04, z + 0.025, frame, 'xXzZ');
}

/** Free-standing ticket machine (0.75 wide, 1.75 high) facing -x. */
export function ticketMachine(b, atlas, body) {
  b.box(-0.22, 0.0, -0.4, 0.22, 1.78, 0.4, { ...body, bot: 0.7 }, 'XYzZ');
  b.box(-0.26, 1.78, -0.44, 0.26, 1.84, 0.44, body, 'xXyYzZ');
  // the front is one atlas picture; the screen is bright enough to glow at dusk
  picture(b, atlas, 'ticket', -0.221, 0.93, 0, 0.8, 1.7, { emis: 0.55, rough: 0.3 });
  b.lamp(-0.5, 1.4, 0, [0.25, 0.4, 0.6], 2.2, {});
}

/** Drum clock: axis along local z, centre at (x, y, z); faces on both ends. */
export function clock(b, atlas, name, x, y, z, r, metal, o = {}) {
  const d = o.d ?? 0.08;
  b.push().translate(x, y, z).rotateX(Math.PI / 2);
  b.lathe(0, 0, [[r * 1.07, -d], [r * 1.1, -d * 0.6], [r * 1.1, d * 0.6], [r * 1.07, d]], 20, metal);
  const face = S(L.ATLAS, [1, 1, 1], { emis: o.emis ?? 0.9, rough: 0.2, uv0: [0, 0] });
  const rect = atlas.r(name);
  // after rotateX(+90deg) local +y points to world +z: disc(dir=+1) faces +z; uv v must be flipped for one side
  b.disc(0, d, 0, r * 1.06, 20, face, 1, [rect[0], rect[3], rect[2], rect[1]]);
  if (o.single !== true) b.disc(0, -d, 0, r * 1.06, 20, face, -1, [rect[2], rect[3], rect[0], rect[1]]);
  b.pop();
}

/** Classic step-through scooter on its stand. Length along local z (front = +z), about 1.75 m long. */
export function scooter(b, paint, o = {}) {
  const dark = S(L.METAL, [0.04, 0.04, 0.04], { rough: 0.9 }), chrome = S(L.METAL, [0.75, 0.75, 0.75], { metal: 1, rough: 0.3 });
  const seat = S(L.WOOD, [0.16, 0.1, 0.07], { ts: 3, rough: 0.7 });
  const body = { ...paint, uv0: [0.3, 0.3] };
  b.push().rotateZ(o.lean ?? 0.07);
  // wheels (axis across the scooter)
  for (const z of [-0.6, 0.62]) {
    b.push().translate(0, 0.2, z).rotateZ(Math.PI / 2);
    b.lathe(0, 0, [[0.09, -0.045], [0.17, -0.055], [0.2, -0.03], [0.2, 0.03], [0.17, 0.055], [0.09, 0.045]], 12, dark);
    b.lathe(0, 0, [[0.001, -0.05], [0.09, -0.045]], 8, chrome); b.lathe(0, 0, [[0.09, 0.045], [0.001, 0.05]], 8, chrome);
    b.pop();
  }
  // bodywork: the profiles are drawn in the side view (-z, y) and extruded across the width
  b.push().rotateY(Math.PI / 2);
  const P = (pts) => pts.map(([z, y]) => [-z, y]).reverse();
  b.extrude(P([[-0.9, 0.42], [-0.86, 0.6], [-0.7, 0.72], [-0.42, 0.76], [-0.16, 0.7], [-0.08, 0.5], [-0.12, 0.3], [-0.5, 0.24], [-0.8, 0.3]]), -0.17, 0.17, body, { smooth: true });
  b.extrude(P([[-0.12, 0.24], [-0.12, 0.3], [0.36, 0.3], [0.36, 0.24]]), -0.19, 0.19, body);                       // floorboard
  b.extrude(P([[0.34, 0.26], [0.3, 0.6], [0.36, 0.96], [0.42, 0.96], [0.4, 0.6], [0.46, 0.3]]), -0.21, 0.21, body, { smooth: true });   // leg shield
  b.extrude(P([[0.38, 0.4], [0.5, 0.47], [0.68, 0.46], [0.84, 0.36], [0.86, 0.26], [0.78, 0.3], [0.62, 0.4], [0.46, 0.36]]), -0.075, 0.075, body, { smooth: true });  // front mudguard
  b.extrude(P([[-0.72, 0.74], [-0.7, 0.82], [-0.3, 0.84], [-0.16, 0.8], [-0.16, 0.72], [-0.4, 0.76]]), -0.13, 0.13, seat, { smooth: true });
  b.pop();
  // steering column, handlebar, headlight, mirrors, stand
  b.tube([[0, 0.3, 0.62], [0, 0.6, 0.5], [0, 1.02, 0.4]], 0.028, 6, body);
  b.tube([[-0.3, 1.0, 0.33], [-0.12, 1.04, 0.4], [0.12, 1.04, 0.4], [0.3, 1.0, 0.33]], 0.022, 6, body, true);
  b.tube([[-0.3, 1.0, 0.33], [-0.19, 1.02, 0.36]], 0.026, 6, dark); b.tube([[0.3, 1.0, 0.33], [0.19, 1.02, 0.36]], 0.026, 6, dark);
  b.push().translate(0, 1.0, 0.46).rotateX(Math.PI / 2);
  b.lathe(0, 0, [[0.085, -0.06], [0.09, 0.0], [0.07, 0.03]], 10, body); b.disc(0, 0.03, 0, 0.07, 10, S(L.ATLAS, [0.75, 0.75, 0.7], { uv0: [0, 0], rough: 0.1, metal: 0.6 }));
  b.pop();
  for (const sx of [-1, 1]) { b.tube([[sx * 0.2, 1.03, 0.38], [sx * 0.27, 1.22, 0.36]], 0.006, 4, chrome); b.box(sx * 0.27 - 0.05, 1.2, 0.355, sx * 0.27 + 0.05, 1.27, 0.365, chrome, 'xXyYzZ'); }
  b.tube([[-0.12, 0.26, -0.05], [-0.2, 0.0, 0.02]], 0.012, 4, chrome); b.tube([[0.12, 0.26, -0.05], [0.2, 0.0, 0.02]], 0.012, 4, chrome);
  b.box(-0.06, 0.34, -0.93, 0.06, 0.43, -0.9, S(L.ATLAS, [0.5, 0.03, 0.02], { uv0: [0, 0], rough: 0.3, emis: 0.2 }), 'xXyYz');   // tail light
  b.pop();
}

/** Yellow letter box on a post, facing -x. */
export function letterBox(b, o = {}) {
  const yellow = S(L.METAL, [0.95, 0.66, 0.05], { rough: 0.9 });
  b.box(-0.04, 0, -0.04, 0.04, 0.95, 0.04, S(L.METAL, [0.3, 0.3, 0.3], { rough: 1, bot: 0.7 }), 'xXzZ');
  b.box(-0.17, 0.95, -0.24, 0.17, 1.5, 0.24, yellow, 'xXyzZ');
  b.extrude([[-0.19, 1.5], [0.19, 1.5], [0.15, 1.56], [-0.15, 1.56]], -0.26, 0.26, yellow);
  b.box(-0.176, 1.33, -0.17, -0.17, 1.37, 0.17, S(L.ATLAS, [0.02, 0.02, 0.02], { uv0: [0, 0] }), 'x');
  b.box(-0.176, 1.02, -0.15, -0.17, 1.26, 0.15, S(L.ATLAS, [0.85, 0.82, 0.7], { uv0: [0, 0], rough: 0.5 }), 'x');
}

/** Cafe parasol: striped cloth gores (bucket 'soft': back-lit, the rim flutters), pole and weighted base. */
export function parasol(b, atlas, o = {}) {
  const R = o.r ?? 1.3, H = o.h ?? 2.35, n = 8, drop = 0.42;
  const pole = S(L.WOOD, [0.75, 0.6, 0.42], { ts: 2 });
  b.cyl(0, 0, H + 0.08, 0, 0.022, 0.02, 6, pole);
  b.lathe(0, 0, [[0.24, 0], [0.24, 0.05], [0.06, 0.1], [0.04, 0.3]], 8, S(L.CONCRETE, [0.8, 0.8, 0.78], { bot: 0.7 }));
  const bk = b.bucket('soft'), blank = atlas.r('blank'), um = (blank[0] + blank[2]) / 2, vm = (blank[1] + blank[3]) / 2;
  const ph = b.rng(), cols = o.colors || [[0.82, 0.78, 0.66], [0.7, 0.2, 0.12]];
  const st = (tint, flex) => ({ b: 'soft', layer: L.ATLAS, tint, wind: [flex, ph, 0, 0] });
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const tint = cols[i % cols.length];
    const nx = Math.cos(am) * 0.32, nz = Math.sin(am) * 0.32, ny = 0.95;
    const p0 = [Math.cos(a0) * R, H - drop, Math.sin(a0) * R], p1 = [Math.cos(a1) * R, H - drop, Math.sin(a1) * R];
    const i0 = b.vert(bk, st(tint, 0), 0, H, 0, nx, ny, nz, um, vm);
    const i1 = b.vert(bk, st(tint, 0.03), p0[0], p0[1], p0[2], nx, ny, nz, um, vm);
    const i2 = b.vert(bk, st(tint, 0.03), p1[0], p1[1], p1[2], nx, ny, nz, um, vm);
    b._tri(bk, i0, i2, i1);
    // scalloped valance
    const i3 = b.vert(bk, st(tint, 0.07), p0[0] * 1.01, p0[1] - 0.13, p0[2] * 1.01, nx * 2.5, 0.3, nz * 2.5, um, vm, 0.85);
    const i4 = b.vert(bk, st(tint, 0.07), p1[0] * 1.01, p1[1] - 0.13, p1[2] * 1.01, nx * 2.5, 0.3, nz * 2.5, um, vm, 0.85);
    b._tri(bk, i1, i2, i4); b._tri(bk, i1, i4, i3);
    b.tube([[0, H - 0.02, 0], [p0[0] * 0.98, p0[1] - 0.01, p0[2] * 0.98]], 0.007, 3, pole);       // rib
  }
}

/** Round bistro table with two folding-style chairs. */
export function bistroSet(b, metal, o = {}) {
  const top = S(L.METAL, o.topTint || [0.78, 0.76, 0.7], { metal: 0.6, rough: 0.7 });
  b.lathe(0, 0, [[0.23, 0], [0.23, 0.025], [0.035, 0.05], [0.028, 0.7], [0.1, 0.715]], 10, { ...metal, bot: 0.7 });
  b.lathe(0, 0, [[0.36, 0.715], [0.37, 0.73], [0.36, 0.745]], 14, top); b.disc(0, 0.745, 0, 0.36, 14, top);
  for (const a of o.chairs || [0.3, 3.3]) {
    b.push().rotateY(a).translate(0.62, 0, 0);          // chair faces the table (-x)
    for (const [x, z] of [[-0.17, -0.17], [-0.17, 0.17], [0.17, -0.17], [0.17, 0.17]]) b.tube([[x * 1.15, 0, z * 1.15], [x, 0.45, z]], 0.011, 4, metal);
    b.lathe(0, 0, [[0.2, 0.45], [0.205, 0.465], [0.2, 0.48]], 10, top); b.disc(0, 0.48, 0, 0.2, 10, top);
    const back = [];
    for (let k = 0; k <= 8; k++) { const t = (k / 8) * Math.PI; back.push([0.19 + 0.05 * Math.sin(t), 0.46 + Math.sin(t) * 0.42, Math.cos(t) * 0.17]); }
    b.tube(back, 0.011, 4, metal);
    b.tube([[0.225, 0.72, -0.12], [0.225, 0.72, 0.12]], 0.009, 4, metal);
    b.pop();
  }
}

/** Platform luggage trolley with a few pieces of luggage (rural halt clutter). Length along z. */
export function luggageTrolley(b, wood, metal) {
  for (const z of [-0.6, 0.6]) for (const x of [-0.36, 0.36]) {
    b.push().translate(x, 0.2, z).rotateZ(Math.PI / 2);
    b.lathe(0, 0, [[0.03, -0.025], [0.2, -0.025], [0.2, 0.025], [0.03, 0.025]], 10, metal);
    b.pop();
  }
  b.box(-0.42, 0.42, -0.9, 0.42, 0.47, 0.9, { ...wood, ts: 0.8 }, 'xXyYzZ');
  b.box(-0.3, 0.2, -0.62, 0.3, 0.42, -0.58, metal, 'xXzZ'); b.box(-0.3, 0.2, 0.58, 0.3, 0.42, 0.62, metal, 'xXzZ');
  b.tube([[-0.36, 0.47, 0.88], [-0.36, 1.05, 1.02], [0.36, 1.05, 1.02], [0.36, 0.47, 0.88]], 0.016, 5, metal);
  const leather = S(L.WOOD, [0.42, 0.24, 0.13], { ts: 3, rough: 0.75 }), canvas = S(L.STUCCO, [0.5, 0.52, 0.4], { ts: 1 });
  b.box(-0.34, 0.47, -0.8, 0.3, 0.7, -0.05, leather, 'xXYzZ');
  b.box(-0.28, 0.7, -0.7, 0.22, 0.88, -0.12, { ...leather, tint: [0.25, 0.3, 0.36] }, 'xXYzZ');
  b.at(0.02, 0.47, 0.42, 0.25, () => b.box(-0.3, 0, -0.25, 0.3, 0.42, 0.25, { ...wood, tint: [0.72, 0.6, 0.42], ts: 0.5, rot: true }, 'xXYzZ'));
  b.lathe(-0.1, -0.33, [[0.12, 0.88], [0.17, 0.95], [0.15, 1.12], [0.05, 1.18], [0.07, 1.22]], 8, canvas);   // a sack on top
}

/** Climbing plant on a wall (facade frame: x right, y up, +z out of the wall), spreading over w x h from the foot at x = 0. */
export function climber(b, atlas, name, w, h, n, o = {}) {
  const bk = b.bucket('soft');
  n = Math.round(n * 4.5);
  for (let i = 0; i < n; i++) {
    // cards follow a few wandering shoots, so the outline is ragged and the wall shows through
    const shoot = i % 5, t = Math.pow(b.rng(), 0.75), y = 0.1 + t * h * (0.72 + 0.07 * shoot);
    const dir = (shoot - 2) / 2 * 0.5 + (o.lean ?? 0);
    const x = dir * t * w + Math.sin(t * 5 + shoot * 2.1) * 0.22 + (b.rng() - 0.5) * 0.42 * (0.35 + t);
    const flowers = name !== 'leaves' && b.rng() < 0.38;
    const rect = atlas.r(flowers ? name : 'leaves');
    const s = (0.13 + 0.17 * b.rng()) * (o.size ?? 1), z = 0.04 + 0.12 * b.rng(), ph = b.rng(), k = 0.5 + 0.4 * b.rng();
    const tint = flowers ? [0.8 * k + 0.2, 0.62 * k + 0.1, 0.72 * k + 0.1] : [k, k, k * 0.9];
    const st = (f) => ({ b: 'soft', layer: L.ATLAS, tint, wind: [f, ph, 0, 0] });
    const tilt = (b.rng() - 0.5) * 0.2, ca = Math.cos(ph * 6.28) * s, sa = Math.sin(ph * 6.28) * s;
    const i0 = b.vert(bk, st(0.01), x - ca + sa, y - sa - ca, z - tilt, 0, 0.3, 1, rect[0], rect[1]);
    const i1 = b.vert(bk, st(0.01), x + ca + sa, y + sa - ca, z + tilt, 0, 0.3, 1, rect[2], rect[1]);
    const i2 = b.vert(bk, st(0.03), x + ca - sa, y + sa + ca, z + tilt + 0.05, 0, 0.3, 1, rect[2], rect[3]);
    const i3 = b.vert(bk, st(0.03), x - ca - sa, y - sa + ca, z - tilt + 0.05, 0, 0.3, 1, rect[0], rect[3]);
    b._tri(bk, i0, i1, i2); b._tri(bk, i0, i2, i3);
  }
  // main stems
  const stem = S(L.WOOD, [0.3, 0.24, 0.18], { ts: 2 });
  for (let k = 0; k < 3; k++) {
    const pts = [[(k - 1) * 0.06, 0, 0.03]];
    for (let j = 1; j <= 5; j++) { const t = j / 5; pts.push([((k - 1) * 0.5 + (o.lean ?? 0)) * t * w + Math.sin(t * 5 + k * 4.2) * 0.22, h * 0.75 * t, 0.03]); }
    b.tube(pts, 0.013, 4, stem);
  }
}
