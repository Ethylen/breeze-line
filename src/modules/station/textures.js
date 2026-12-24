// Textures of the station module.
//
// 1. A library of TILEABLE surfaces (stucco, masonry, asphalt, pavers, concrete, roof tiles, wood,
//    painted metal, zinc, tactile paving, gravel, granite setts) rendered once on the GPU into two
//    texture ARRAYS (albedo / normal+roughness+height). One material samples them by a per-vertex layer
//    index, so every opaque surface of both stations shares a single draw call per mesh while each
//    surface still tiles at its own real-world scale.
// 2. A canvas ATLAS for everything that carries writing or a picture (name boards, clock, LED
//    displays, posters, lit windows, flowers ...). See atlas.js for its contents.
import * as THREE from 'three';

export const LAYER_COUNT = 12;

const GEN_FRAG = /* glsl */`
precision highp float;
uniform int uLayer;
uniform int uPass;      // 0: albedo (gamma 2.0 encoded)   1: normal.xy, roughness, height
uniform float uTexel;   // 1 / texture size
uniform float uBump;    // height (in tile units) represented by h = 1
varying vec2 vUv;

float h1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }

// periodic value noise (lattice period 'per'), 0..1
float pn(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 i0 = mod(i, per), i1 = mod(i + 1.0, per);
  vec2 s = vec2(seed * 17.0, seed * 31.0);
  return mix(mix(h1(i0 + s), h1(vec2(i1.x, i0.y) + s), u.x), mix(h1(vec2(i0.x, i1.y) + s), h1(i1 + s), u.x), u.y);
}
// periodic fbm over uv 0..1; f0 = base frequency (integers), 0..1
float pf(vec2 uv, vec2 f0, int oct, float seed) {
  float a = 0.5, s = 0.0, n = 0.0;
  vec2 f = f0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    s += a * pn(uv * f + vec2(0.37, 0.71) * float(i), f, seed + float(i) * 3.0);
    n += a; a *= 0.5; f *= 2.0;
  }
  return s / n;
}
// periodic voronoi: x = F1, y = F2, z/w = two hashes of the nearest cell
vec4 pvor(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = fract(p);
  float f1 = 9.0, f2 = 9.0; vec2 idc = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 c = mod(i + g, per) + seed * 13.0;
    vec2 o = h2(c);
    float d = length(g + o - f);
    if (d < f1) { f2 = f1; f1 = d; idc = c; } else if (d < f2) { f2 = d; }
  }
  vec2 hh = h2(idc + 5.5);
  return vec4(f1, f2, hh);
}

struct Sf { vec3 a; float h; float r; };

// ---- 0 stucco / lime render (3 m) -------------------------------------------------------------
Sf stucco(vec2 uv) {
  Sf s;
  float big = pf(uv, vec2(3.0), 4, 1.0);
  float med = pf(uv, vec2(14.0), 4, 2.0);
  float grain = pf(uv, vec2(128.0), 3, 3.0);
  float trowel = pf(uv, vec2(10.0, 22.0), 3, 4.0);
  float c = abs(pf(uv, vec2(5.0), 4, 5.0) - 0.5);
  float crack = (1.0 - smoothstep(0.0, 0.0045, c)) * smoothstep(0.50, 0.60, pf(uv, vec2(3.0), 2, 6.0));
  float streak = smoothstep(0.50, 0.85, pf(uv, vec2(44.0, 2.0), 3, 7.0)) * smoothstep(0.35, 0.65, big);
  float patchM = smoothstep(0.64, 0.66, pf(uv, vec2(4.0), 3, 8.0));
  vec3 a = vec3(0.80, 0.78, 0.74) * (0.86 + 0.26 * big) * (0.93 + 0.14 * med) * (0.95 + 0.1 * grain);
  a *= 1.0 - 0.13 * streak;
  a = mix(a, a * 1.06 + 0.01, patchM * 0.6);
  a = mix(a, a * vec3(0.5, 0.46, 0.42), crack * 0.85);
  s.a = a;
  s.h = grain * 0.45 + med * 0.5 + trowel * 0.35 - crack * 1.3;
  s.r = 0.93 - 0.07 * patchM;
  return s;
}

// ---- 1 coursed limestone masonry (2 m, 8 courses) ---------------------------------------------
Sf stone(vec2 uv) {
  Sf s;
  vec2 n = vec2(4.0, 8.0);
  vec2 p = uv * n; float row = floor(p.y);
  p.x += h1(vec2(row, 7.0)) + 0.2 * sin(6.2832 * (uv.x + h1(vec2(row, 3.0))));
  vec2 id = vec2(mod(floor(p.x), n.x), row);
  vec2 f = fract(p);
  float rnd = h1(id + 11.0), rnd2 = h1(id + 23.0);
  float wob = (pf(uv, vec2(26.0), 3, 4.0) - 0.5) * 0.008;
  float e = min(min(f.x, 1.0 - f.x) / n.x, min(f.y, 1.0 - f.y) / n.y) + wob;
  float joint = 1.0 - smoothstep(0.003, 0.009, e);
  float pillow = smoothstep(0.0, 0.03, e);
  float gr = pf(uv, vec2(56.0), 4, 5.0), bl = pf(uv, vec2(6.0), 3, 6.0);
  vec3 base = mix(vec3(0.63, 0.56, 0.45), vec3(0.55, 0.52, 0.47), rnd) * (0.80 + 0.34 * rnd2);
  base *= (0.88 + 0.24 * gr) * (0.82 + 0.3 * bl);
  float sp = smoothstep(0.60, 0.74, pf(uv, vec2(18.0), 3, 8.0));
  base = mix(base, base * vec3(0.52, 0.54, 0.46), sp * 0.55);
  vec3 mortar = vec3(0.56, 0.53, 0.48) * (0.82 + 0.25 * gr);
  s.a = mix(base, mortar, joint);
  s.h = pillow + gr * 0.4 + (rnd - 0.5) * 0.35 - joint * 0.15;
  s.r = mix(0.86, 0.96, joint);
  return s;
}

// ---- 2 worn asphalt (4 m) -----------------------------------------------------------------------
Sf asphalt(vec2 uv) {
  Sf s;
  float m = pf(uv, vec2(5.0), 4, 1.0);
  float fine = pf(uv, vec2(200.0), 2, 2.0);
  vec4 v = pvor(uv * 150.0, vec2(150.0), 3.0);
  float st = smoothstep(0.34, 0.14, v.x) * step(0.42, v.z);
  vec3 base = vec3(0.105, 0.105, 0.11) * (0.78 + 0.5 * m);
  vec3 sc = mix(vec3(0.24, 0.225, 0.20), vec3(0.40, 0.385, 0.35), v.w);
  vec3 a = mix(base, sc, st * 0.8) * (0.88 + 0.24 * fine);
  vec4 c = pvor(uv * 5.0, vec2(5.0), 9.0);
  float crack = (1.0 - smoothstep(0.0, 0.010, c.y - c.x)) * smoothstep(0.50, 0.66, pf(uv, vec2(3.0), 2, 5.0));
  a *= 1.0 - 0.65 * crack;
  a += vec3(0.05, 0.044, 0.034) * smoothstep(0.52, 0.8, pf(uv, vec2(9.0), 3, 12.0));
  s.a = a;
  s.h = st * 0.7 + fine * 0.5 - crack * 1.6;
  s.r = 0.94 - 0.14 * st;
  return s;
}

// ---- 3 concrete pavers, running bond 40 x 20 cm (2 m) -------------------------------------------
Sf pavers(vec2 uv) {
  Sf s;
  vec2 n = vec2(5.0, 10.0);
  vec2 p = uv * n; float row = floor(p.y);
  p.x += 0.5 * mod(row, 2.0);
  vec2 id = vec2(mod(floor(p.x), n.x), row), f = fract(p);
  float e = min(min(f.x, 1.0 - f.x) / n.x, min(f.y, 1.0 - f.y) / n.y);
  float joint = 1.0 - smoothstep(0.0012, 0.0034, e);
  float bevel = smoothstep(0.0, 0.010, e);
  float rnd = h1(id + 3.0), rnd2 = h1(id + 17.0);
  vec3 c1 = vec3(0.47, 0.44, 0.40), c2 = vec3(0.52, 0.43, 0.36), c3 = vec3(0.40, 0.39, 0.38);
  vec3 base = rnd < 0.5 ? mix(c1, c2, rnd * 2.0) : mix(c2, c3, rnd * 2.0 - 1.0);
  base *= 0.84 + 0.3 * rnd2;
  float gr = pf(uv, vec2(128.0), 3, 2.0), bl = pf(uv, vec2(7.0), 4, 4.0);
  base *= (0.86 + 0.28 * gr) * (0.78 + 0.4 * bl);
  float gum = smoothstep(0.24, 0.16, pvor(uv * 23.0, vec2(23.0), 6.0).x) * step(0.8, h1(floor(uv * 23.0)));
  base *= 1.0 - 0.45 * gum;
  vec3 sand = vec3(0.30, 0.265, 0.21) * (0.7 + 0.5 * gr);
  s.a = mix(base, sand, joint);
  s.h = bevel + (rnd - 0.5) * 0.3 + gr * 0.3 - joint * 0.3;
  s.r = 0.90 - 0.2 * gum;
  return s;
}

// ---- 4 precast concrete / coping stone, joints every 1 m along u (2 m) --------------------------
Sf concrete(vec2 uv) {
  Sf s;
  float bl = pf(uv, vec2(4.0), 5, 1.0), gr = pf(uv, vec2(110.0), 3, 2.0);
  vec4 v = pvor(uv * 96.0, vec2(96.0), 5.0);
  float pore = smoothstep(0.17, 0.05, v.x) * step(0.74, v.z);
  float ju = min(fract(uv.x * 2.0), 1.0 - fract(uv.x * 2.0)) / 2.0;
  float joint = 1.0 - smoothstep(0.0012, 0.0036, ju);
  float edgeDark = 1.0 - smoothstep(0.0, 0.05, ju);
  vec3 base = vec3(0.53, 0.51, 0.47) * (0.78 + 0.4 * bl) * (0.92 + 0.16 * gr);
  float streak = smoothstep(0.5, 0.9, pf(uv, vec2(3.0, 34.0), 3, 7.0));
  base *= 1.0 - 0.12 * streak;
  base *= 1.0 - 0.28 * edgeDark * bl;
  float chip = smoothstep(0.62, 0.7, pf(uv, vec2(9.0), 3, 9.0)) * edgeDark;
  s.a = base * (1.0 - 0.45 * pore) * (1.0 - 0.62 * joint) * (1.0 - 0.3 * chip);
  s.h = gr * 0.3 + bl * 0.3 - pore * 0.8 - joint * 1.6 - chip * 0.6;
  s.r = 0.84 + 0.1 * gr;
  return s;
}

// ---- 5 terracotta canal tiles, 8 columns x 8 courses; u 0..0.5 of a column = cover, 0.5..1 = pan --
Sf roof(vec2 uv) {
  Sf s;
  vec2 p = uv * 8.0;
  float col = floor(p.x), fx = fract(p.x);
  float cover = step(fx, 0.5);
  float py = p.y + (1.0 - cover) * 0.5;
  vec2 tid = vec2(col * 2.0 + cover, mod(floor(py), 8.0));
  float fy = fract(py);
  float rnd = h1(tid + 5.0), rnd2 = h1(tid + 31.0);
  vec3 t1 = vec3(0.50, 0.215, 0.115), t2 = vec3(0.62, 0.33, 0.185), t3 = vec3(0.44, 0.29, 0.20), t4 = vec3(0.60, 0.47, 0.33);
  vec3 base = mix(mix(t1, t2, rnd), mix(t3, t4, rnd), smoothstep(0.58, 0.78, rnd2));
  float gr = pf(uv, vec2(72.0), 3, 1.0), bl = pf(uv, vec2(5.0), 4, 2.0);
  base *= (0.84 + 0.32 * gr) * (0.76 + 0.46 * bl);
  float shadow = smoothstep(0.84, 1.0, fy);
  base *= 1.0 - 0.6 * shadow;
  float lich = smoothstep(0.58, 0.70, pf(uv, vec2(24.0), 3, 9.0)) * smoothstep(0.38, 0.6, bl);
  base = mix(base, vec3(0.58, 0.56, 0.40), lich * 0.5);
  base *= mix(1.0, 0.70, (1.0 - cover) * 0.7);
  float soot = smoothstep(0.55, 0.9, pf(uv, vec2(20.0, 2.0), 3, 12.0));
  base *= 1.0 - 0.2 * soot;
  s.a = base;
  s.h = (1.0 - fy) * 0.9 + gr * 0.25;
  s.r = 0.90 - 0.08 * lich;
  return s;
}

// ---- 6 timber boards, 8 planks across u, grain along v (1 m) ------------------------------------
Sf wood(vec2 uv) {
  Sf s;
  float pl = floor(uv.x * 8.0), fx = fract(uv.x * 8.0);
  float rnd = h1(vec2(pl, 3.0));
  vec2 q = vec2(uv.x, uv.y + rnd * 7.31);
  float grain = pf(q, vec2(96.0, 3.0), 4, 1.0 + pl);
  float bands = pf(q, vec2(16.0, 1.0), 3, 20.0 + pl);
  float joint = 1.0 - smoothstep(0.02, 0.06, min(fx, 1.0 - fx));
  float wear = smoothstep(0.60, 0.8, pf(uv, vec2(10.0, 6.0), 3, 9.0));
  vec4 kv = pvor(q * vec2(8.0, 3.0), vec2(8.0, 3.0), 4.0);
  float knot = smoothstep(0.10, 0.03, kv.x) * step(0.78, kv.z);
  vec3 base = vec3(0.72, 0.70, 0.66) * (0.86 + 0.2 * rnd) * (0.8 + 0.3 * bands) * (0.86 + 0.26 * grain);
  base *= 1.0 - 0.22 * wear;
  base *= 1.0 - 0.5 * knot;
  s.a = base * (1.0 - 0.62 * joint);
  s.h = grain * 0.55 + bands * 0.2 - joint * 1.5 - knot * 0.3;
  s.r = 0.70 + 0.22 * grain;
  return s;
}

// ---- 7 painted metal with chips and rain streaks (1 m) ------------------------------------------
Sf metal(vec2 uv) {
  Sf s;
  float bl = pf(uv, vec2(5.0), 4, 1.0), gr = pf(uv, vec2(128.0), 2, 2.0);
  vec4 v = pvor(uv * 26.0, vec2(26.0), 4.0);
  float chip = smoothstep(0.22, 0.10, v.x + (pf(uv, vec2(60.0), 2, 5.0) - 0.5) * 0.16) * step(0.84, v.z);
  float streak = smoothstep(0.55, 0.95, pf(uv, vec2(40.0, 2.0), 3, 6.0));
  vec3 base = vec3(0.78) * (0.88 + 0.2 * bl);
  base *= 1.0 - 0.15 * streak;
  vec3 rust = mix(vec3(0.30, 0.14, 0.06), vec3(0.44, 0.23, 0.10), v.w);
  s.a = mix(base, rust, chip);
  s.h = gr * 0.15 - chip * 0.6;
  s.r = mix(0.40 + 0.22 * bl + 0.1 * streak, 0.9, chip);
  return s;
}

// ---- 8 standing-seam zinc, seams every 0.5 m along u (2 m) --------------------------------------
Sf zinc(vec2 uv) {
  Sf s;
  float sx = fract(uv.x * 4.0);
  float ds = min(sx, 1.0 - sx) / 4.0;
  float seam = 1.0 - smoothstep(0.003, 0.008, ds);
  float bl = pf(uv, vec2(6.0, 3.0), 4, 1.0), streak = pf(uv, vec2(48.0, 2.0), 3, 2.0), gr = pf(uv, vec2(128.0), 2, 3.0);
  vec3 base = mix(vec3(0.30, 0.32, 0.34), vec3(0.47, 0.49, 0.50), bl) * (0.82 + 0.32 * streak);
  base += 0.07 * smoothstep(0.68, 0.84, pf(uv, vec2(30.0), 3, 7.0));
  float cross = 1.0 - smoothstep(0.0, 0.004, abs(fract(uv.y * 2.0 + floor(uv.x * 4.0) * 0.37) - 0.5));
  s.a = base * (1.0 - 0.2 * seam) * (1.0 - 0.25 * cross);
  s.h = seam * 2.0 + gr * 0.1 - cross * 0.4;
  s.r = 0.40 + 0.28 * bl;
  return s;
}

// ---- 9 tactile blister paving, 8 x 8 studs (0.4 m) ----------------------------------------------
Sf tactile(vec2 uv) {
  Sf s;
  vec2 f = fract(uv * 8.0) - 0.5; float d = length(f);
  float dome = 1.0 - smoothstep(0.17, 0.33, d);
  float gr = pf(uv, vec2(64.0), 3, 1.0), bl = pf(uv, vec2(3.0), 3, 2.0);
  vec3 base = vec3(0.74, 0.72, 0.66) * (0.84 + 0.22 * gr);
  float dirt = smoothstep(0.2, 0.44, d) * (0.45 + 0.55 * bl);
  float slab = 1.0 - smoothstep(0.0, 0.012, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  s.a = base * (1.0 - 0.42 * dirt) * (1.0 - 0.5 * slab);
  s.h = dome * 1.2 + gr * 0.15 - slab;
  s.r = 0.82;
  return s;
}

// ---- 10 gravel / stony soil (2 m) -----------------------------------------------------------------
Sf gravel(vec2 uv) {
  Sf s;
  vec4 v1 = pvor(uv * 44.0, vec2(44.0), 1.0), v2 = pvor(uv * 120.0, vec2(120.0), 2.0);
  float s1 = smoothstep(0.5, 0.15, v1.x) * step(0.5, v1.w), s2 = smoothstep(0.5, 0.2, v2.x);
  vec3 c1 = mix(vec3(0.40, 0.36, 0.30), vec3(0.58, 0.54, 0.47), v1.z);
  vec3 c2 = mix(vec3(0.30, 0.27, 0.22), vec3(0.50, 0.46, 0.39), v2.z);
  vec3 soil = vec3(0.27, 0.225, 0.17) * (0.7 + 0.6 * pf(uv, vec2(6.0), 4, 3.0));
  vec3 a = mix(soil, c2, s2 * 0.8);
  s.a = mix(a, c1, s1);
  s.h = s2 * 0.4 + s1 * 0.9;
  s.r = 0.95;
  return s;
}

// ---- 11 granite setts, 10 rows (1 m) -------------------------------------------------------------
Sf setts(vec2 uv) {
  Sf s;
  vec2 n = vec2(7.0, 10.0);
  vec2 p = uv * n; float row = floor(p.y);
  p.x += h1(vec2(row, 5.0)) + 0.12 * sin(6.2832 * (uv.x * 2.0 + h1(vec2(row, 9.0))));
  vec2 id = vec2(mod(floor(p.x), n.x), row), f = fract(p);
  float rnd = h1(id + 7.0), rnd2 = h1(id + 19.0);
  float wob = (pf(uv, vec2(40.0), 2, 4.0) - 0.5) * 0.012;
  float e = min(min(f.x, 1.0 - f.x) / n.x, min(f.y, 1.0 - f.y) / n.y) + wob;
  float joint = 1.0 - smoothstep(0.004, 0.012, e);
  float dome = smoothstep(0.0, 0.035, e);
  float gr = pf(uv, vec2(140.0), 2, 2.0), bl = pf(uv, vec2(5.0), 3, 6.0);
  vec3 base = mix(vec3(0.33, 0.325, 0.32), vec3(0.45, 0.39, 0.34), rnd) * (0.78 + 0.4 * rnd2) * (0.82 + 0.36 * gr) * (0.85 + 0.25 * bl);
  vec3 earth = vec3(0.15, 0.13, 0.10) * (0.8 + 0.5 * gr);
  earth = mix(earth, vec3(0.13, 0.17, 0.07), smoothstep(0.55, 0.75, bl) * 0.6);
  s.a = mix(base, earth, joint);
  s.h = dome * 1.3 + (rnd - 0.5) * 0.4 + gr * 0.2;
  s.r = mix(0.62 + 0.25 * rnd2, 0.97, joint);
  return s;
}

Sf surface(vec2 uv) {
  if (uLayer == 0) return stucco(uv);
  if (uLayer == 1) return stone(uv);
  if (uLayer == 2) return asphalt(uv);
  if (uLayer == 3) return pavers(uv);
  if (uLayer == 4) return concrete(uv);
  if (uLayer == 5) return roof(uv);
  if (uLayer == 6) return wood(uv);
  if (uLayer == 7) return metal(uv);
  if (uLayer == 8) return zinc(uv);
  if (uLayer == 9) return tactile(uv);
  if (uLayer == 10) return gravel(uv);
  return setts(uv);
}

void main() {
  Sf s = surface(vUv);
  if (uPass == 0) {
    gl_FragColor = vec4(sqrt(clamp(s.a, 0.0, 1.0)), 1.0);
  } else {
    float hx = surface(vUv + vec2(uTexel, 0.0)).h, hy = surface(vUv + vec2(0.0, uTexel)).h;
    vec2 g = vec2(hx - s.h, hy - s.h) / uTexel * uBump;
    vec3 n = normalize(vec3(-g, 1.0));
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, clamp(s.r, 0.0, 1.0), clamp(s.h * 0.4 + 0.3, 0.0, 1.0));
  }
}`;

// Relief depth of each layer: the height (in tile-uv units) that h = 1 stands for.
// (e.g. stone: 6 mm of relief on a 2 m tile = 0.003)
const BUMP = [0.0007, 0.0035, 0.0009, 0.0018, 0.0010, 0.012, 0.0022, 0.0010, 0.0030, 0.012, 0.0030, 0.010];

/**
 * Render the tiling surface library. Returns { albedo, nrh } (DataArrayTexture-like render target
 * textures, sampler2DArray) and the layer size.
 */
export function makeSurfaceArrays(ctx) {
  const { renderer, quality } = ctx;
  const size = quality.level >= 2 ? 1024 : 512;
  const mk = () => {
    const rt = new THREE.WebGLArrayRenderTarget(size, size, LAYER_COUNT, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat });
    const t = rt.texture;
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.mipmapsAutoUpdate = false;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return rt;
  };
  const albedo = mk(), nrh = mk();

  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { uLayer: { value: 0 }, uPass: { value: 0 }, uTexel: { value: 1 / size }, uBump: { value: 0.001 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: GEN_FRAG,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const prevTarget = renderer.getRenderTarget();
  const prevAuto = renderer.autoClear;
  renderer.autoClear = true;
  for (let pass = 0; pass < 2; pass++) {
    const rt = pass === 0 ? albedo : nrh;
    for (let layer = 0; layer < LAYER_COUNT; layer++) {
      mat.uniforms.uLayer.value = layer; mat.uniforms.uPass.value = pass; mat.uniforms.uBump.value = BUMP[layer];
      if (layer === LAYER_COUNT - 1) rt.texture.mipmapsAutoUpdate = true;   // build the mip chain once, after the last layer
      renderer.setRenderTarget(rt, layer);
      renderer.render(scene, cam);
    }
    rt.texture.mipmapsAutoUpdate = false;
  }
  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = prevAuto;
  mat.dispose(); quad.geometry.dispose();
  return { albedo: albedo.texture, nrh: nrh.texture, size };
}
