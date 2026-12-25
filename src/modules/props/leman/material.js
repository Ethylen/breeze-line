// Léman props: the surface material (MeshStandardMaterial + procedural Swiss surfaces) and fast quad helpers.
// Same vertex format as ../kit.js (position, normal, uv, color, aFx), so the kit's Builder is reused. The coast
// material in kit.js is left untouched; this one has its own program.
//
// aFx = (emissive gain, roughness, surface id, metalness)            for ordinary surfaces
// aFx = (building seed + lit fraction * 0.99, roughness, FACADE, style)   for facades (uv = bay, storey units)
import * as THREE from 'three';

export const LS = {
  PAINT: 0, STUCCO: 1, PLANKS: 2, TILES: 3, STONE: 4, METAL: 5, GLASS: 6, CLOTH: 7, WINDOW: 8,
  FACADE: 9, SLATE: 10, BRICK: 11, ASPHALT: 12, FLOWERS: 13, LAWN: 14, LEAF: 15,
};
// facade styles (aFx.w)
export const FS = { CITY: 0, HOUSE: 1, MANSARD: 2, GOTHIC: 3, CASTLE: 4, SHIP: 5 };

const SURFACE_GLSL = /* glsl */`
float lmBox(vec2 p, vec2 lo, vec2 hi, float aa) {
  vec2 a = smoothstep(lo - aa, lo + aa, p) * (1.0 - smoothstep(hi - aa, hi + aa, p));
  return a.x * a.y;
}
// uv: metres on the surface (or bay/storey units for facades). wuv: world-anchored metric coordinate for weathering.
void lmSurface(float id, vec4 fx, vec2 uv, vec2 wuv, float lod, inout vec3 alb, inout float rough, out float hgt, inout vec3 emis) {
  float n1 = blNoise(wuv * 0.9 + 7.1);
  float n2 = blNoise(wuv * 6.0);
  float n3 = blNoise(wuv * 37.0);
  float near = 1.0 - lod;
  hgt = 0.0;
  if (id < 0.5) {                                   // paint
    alb *= 0.90 + 0.14 * n1 + 0.05 * n2 * near;
    rough += (n2 - 0.5) * 0.12;
    emis = alb * fx.x;
  } else if (id < 1.5) {                            // render (crépi): fairly clean, rain streaks, darker foot
    float streak = blNoise(vec2(wuv.x * 2.1, wuv.y * 0.16) + 3.0);
    alb *= 0.84 + 0.12 * n1 + 0.08 * streak + 0.04 * n3 * near;
    alb = mix(alb, alb * vec3(0.80, 0.76, 0.70), smoothstep(0.55, 0.9, streak * 0.6 + n1 * 0.5) * 0.35);
    hgt = (n3 * 0.002 + n2 * 0.003) * near;
  } else if (id < 2.5) {                            // timber planks along u, 0.145 m wide
    float row = uv.y / 0.145, ri = floor(row), rf = fract(row);
    float rnd = blHash11(ri * 7.13 + 1.7);
    float gap = smoothstep(0.0, 0.07, rf) * smoothstep(1.0, 0.93, rf);
    float grain = blNoise(vec2(uv.x * 3.0 + rnd * 31.0, uv.y * 95.0));
    float pat = (0.78 + 0.34 * rnd) * (0.86 + 0.22 * grain) * mix(0.35, 1.0, gap);
    alb *= mix(pat, 0.9, lod) * (0.9 + 0.16 * n1);
    hgt = (gap * 0.006 + grain * 0.0015) * near;
    rough += 0.06 * grain;
  } else if (id < 3.5) {                            // flat clay tiles (tuiles plates), courses 0.15 m, mottled
    float cv = uv.y / 0.15, vi = floor(cv), vf = fract(cv);
    float cu = uv.x / 0.17 + 0.5 * mod(vi, 2.0), ci = floor(cu), cf = fract(cu);
    float rnd = blHash12(vec2(ci, vi) + 0.5);
    float joint = smoothstep(0.0, 0.08, cf) * smoothstep(1.0, 0.92, cf);
    float lip = smoothstep(0.0, 0.22, vf);
    float pat = (0.62 + 0.76 * rnd * rnd) * mix(0.6, 1.0, joint) * mix(0.55, 1.0, lip);
    float macro = blNoise(wuv * 0.23 + 11.0);
    alb *= mix(pat, 0.86, lod) * (0.74 + 0.36 * n1 + 0.2 * (n2 - 0.5));
    alb = mix(alb, alb * vec3(0.62, 0.60, 0.50), smoothstep(0.45, 0.9, macro) * 0.6);          // moss, soot
    alb = mix(alb, alb * vec3(1.18, 1.0, 0.82), smoothstep(0.6, 0.95, blNoise(wuv * 0.4 - 5.0)) * 0.5);  // newer patches
    hgt = ((1.0 - vf) * 0.012 + joint * 0.004) * near;
    rough += 0.1 * rnd - 0.05;
  } else if (id < 4.5) {                            // ashlar (molasse sandstone), courses 0.32 m
    float rowf = uv.y / 0.32, ri = floor(rowf);
    float colf = uv.x / 0.66 + 0.5 * mod(ri, 2.0);
    vec2 f = vec2(fract(colf), fract(rowf));
    float rnd = blHash12(vec2(floor(colf), ri) + 0.5);
    float mortar = smoothstep(0.0, 0.04, f.x) * smoothstep(1.0, 0.96, f.x) * smoothstep(0.0, 0.08, f.y) * smoothstep(1.0, 0.92, f.y);
    float pat = (0.84 + 0.24 * rnd) * mix(0.66, 1.0, mortar);
    alb *= mix(pat, 0.93, lod) * (0.82 + 0.24 * n1) * (0.95 + 0.1 * n2 * near);
    float streak = blNoise(vec2(wuv.x * 1.3, wuv.y * 0.12) + 9.0);
    alb = mix(alb, alb * vec3(0.66, 0.66, 0.62), smoothstep(0.5, 0.9, streak) * 0.5);            // weather stains
    hgt = (mortar * 0.010 + n3 * 0.003) * near;
  } else if (id < 5.5) {                            // painted metal
    alb *= 0.92 + 0.1 * n1;
    emis = alb * fx.x;
  } else if (id < 6.5) {                            // dark glass
    alb *= 0.9 + 0.1 * n1;
  } else if (id < 7.5) {                            // cloth
    alb *= 0.9 + 0.1 * n2 + 0.05 * n1;
  } else if (id < 8.5) {                            // plain emitter (lamps, lit panes)
    emis = alb * fx.x; alb *= 0.2;
  } else if (id < 9.5) {                            // FACADE: uv = (bay, storey)
    float seed = floor(fx.x), litP = fract(fx.x) / 0.99;
    float style = fx.w;
    vec2 cell = floor(uv), f = fract(uv);
    float hB = blHash11(seed * 0.371 + 0.13);
    float hC = blHash12(cell + seed * 1.37);
    float aa = clamp(max(fwidth(uv.x), fwidth(uv.y)), 0.002, 0.5);
    float far = smoothstep(0.18, 0.45, aa);                       // cells smaller than ~3 px: fade to the mean
    vec3 wall = alb;
    float streak = blNoise(vec2(wuv.x * 1.7, wuv.y * 0.14) + 3.0);
    wall *= 0.86 + 0.12 * n1 + 0.07 * streak;
    wall = mix(wall, wall * vec3(0.78, 0.74, 0.68), smoothstep(0.55, 0.92, streak * 0.6 + n1 * 0.5) * 0.4);
    vec3 col = wall; float r = rough; float h = 0.0; vec3 e = vec3(0.0);
    if (style < 0.5 || (style > 0.5 && style < 1.5)) {
      bool city = style < 0.5;
      vec2 w0 = city ? vec2(0.30, 0.17) : vec2(0.31, 0.30), w1 = city ? vec2(0.70, 0.80) : vec2(0.69, 0.79);
      bool ground = cell.y < 0.5;
      float blank = (!city && hC < 0.13 && !ground) ? 1.0 : 0.0;
      float shop = 0.0;
      if (ground && city) { w0 = vec2(0.10, 0.02); w1 = vec2(0.90, 0.76); shop = step(0.3, blHash12(cell + seed)); if (shop < 0.5) { w0 = vec2(0.30, 0.02); w1 = vec2(0.70, 0.74); } }
      bool door = ground && !city && blHash11(seed + cell.x * 3.1) < 0.3;
      if (door) { w0 = vec2(0.33, 0.0); w1 = vec2(0.67, 0.76); }
      if (uv.y < 0.0) {                                         // plinth below the ground floor
        col = wall * vec3(0.62, 0.61, 0.60);
      } else {
        // string courses, cornice
        float course = city ? (1.0 - smoothstep(0.035, 0.05, f.y)) : 0.0;
        col = mix(col, wall * 1.13 + 0.02, course * 0.8);
        col *= 1.0 - 0.3 * (city ? smoothstep(0.985, 0.94, f.y) * smoothstep(0.90, 0.94, f.y) : 0.0);
        if (blank < 0.5) {
          // stone surround
          float sur = lmBox(f, w0 - vec2(0.045, 0.03), w1 + vec2(0.045, 0.045), aa);
          vec3 trim = city ? mix(wall, vec3(0.62, 0.58, 0.50), 0.55) : mix(wall, vec3(0.74, 0.72, 0.66), 0.6);
          col = mix(col, trim, sur * 0.85);
          // sill
          float sill = lmBox(f, vec2(w0.x - 0.07, w0.y - 0.045), vec2(w1.x + 0.07, w0.y), aa) * (ground ? 0.0 : 1.0);
          col = mix(col, trim * 1.1, sill);
          // shutters (most houses; some city blocks)
          float hasSh = (city ? step(0.45, hB) : step(0.12, hB)) * ((ground && city) || door ? 0.0 : 1.0);
          float shW = city ? 0.13 : 0.17;
          float sh = (lmBox(f, vec2(w0.x - shW, w0.y), vec2(w0.x, w1.y), aa) + lmBox(f, vec2(w1.x, w0.y), vec2(w1.x + shW, w1.y), aa)) * hasSh;
          float pick = fract(hB * 17.3);
          vec3 shCol = pick < 0.3 ? vec3(0.045, 0.10, 0.065) : pick < 0.5 ? vec3(0.16, 0.20, 0.23) : pick < 0.68 ? vec3(0.20, 0.045, 0.035) : pick < 0.84 ? vec3(0.30, 0.31, 0.30) : vec3(0.07, 0.11, 0.17);
          if (city) shCol = mix(shCol, vec3(0.33, 0.35, 0.36), 0.5);
          float louv = 0.8 + 0.2 * step(0.5, fract(f.y * (city ? 46.0 : 34.0))) * (1.0 - far);
          col = mix(col, shCol * louv, sh);
          // the opening
          float win = lmBox(f, w0, w1, aa);
          vec2 q = (f - w0) / (w1 - w0);
          float lit = step(hC, litP * (shop > 0.5 ? 1.7 : 1.0)) * (door ? 0.0 : 1.0);
          float bars = (1.0 - smoothstep(0.0, 0.03 + aa * 2.0, abs(q.x - 0.5))) + (1.0 - smoothstep(0.0, 0.02 + aa * 2.0, abs(q.y - (city ? 0.74 : 0.5))));
          bars = clamp(bars, 0.0, 1.0) * (1.0 - far) * (shop > 0.5 ? 0.3 : 1.0);
          float reveal = max(smoothstep(0.86, 1.0, q.y), smoothstep(0.84, 1.0, q.x) * 0.7);     // shadow of the lintel / jamb
          vec3 glass = mix(vec3(0.035, 0.045, 0.055), vec3(0.09, 0.10, 0.11), blHash12(cell * 1.7 + seed)) * (1.0 - 0.6 * reveal);
          float curtain = step(0.5, blHash12(cell + 3.3 + seed)) * smoothstep(0.42, 0.38, abs(q.x - 0.5) + 0.05 * sin(q.y * 21.0)) * (shop > 0.5 ? 0.0 : 1.0);
          glass = mix(glass, vec3(0.42, 0.40, 0.36) * (1.0 - 0.5 * reveal), curtain * 0.55 * step(lit, 0.5));
          vec3 pane = mix(glass, vec3(0.70, 0.69, 0.66), bars * 0.85);
          if (door) pane = vec3(0.10, 0.065, 0.04) * (0.8 + 0.4 * step(0.5, fract(q.x * 2.0)));
          col = mix(col, pane, win);
          r = mix(r, door ? 0.6 : 0.07, win * (1.0 - bars));
          vec3 warm = mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.74, 0.42), blHash12(cell * 2.3 + seed));
          float glow = (0.55 + 0.45 * q.y) * mix(1.0, 0.55, curtain) * (shop > 0.5 ? 0.8 : 1.0);
          e = warm * (1.5 * lit * win * (1.0 - bars * 0.7) * glow * (1.0 - 0.5 * reveal));
          // balconette railing (city, some storeys)
          float bal = city && !ground ? step(0.55, blHash11(cell.y * 5.3 + seed * 0.77)) : 0.0;
          float rail = lmBox(f, vec2(w0.x - 0.06, w0.y - 0.02), vec2(w1.x + 0.06, w0.y + 0.27), aa) * bal;
          float grille = 0.55 + 0.45 * step(0.5, fract(f.x * 34.0)) * (1.0 - far);
          col = mix(col, vec3(0.03, 0.032, 0.035), rail * 0.72 * grille);
          e *= 1.0 - rail * 0.5;
          // awning over lit shop fronts
          if (shop > 0.5) {
            float aw = lmBox(f, vec2(0.06, 0.76), vec2(0.94, 0.93), aa);
            float ap = fract(hC * 7.7);
            vec3 awc = ap < 0.35 ? vec3(0.34, 0.05, 0.04) : ap < 0.6 ? vec3(0.05, 0.14, 0.10) : ap < 0.8 ? vec3(0.50, 0.44, 0.33) : vec3(0.06, 0.09, 0.18);
            col = mix(col, awc * (0.85 + 0.3 * f.y), aw);
          }
          h = -0.05 * win * (1.0 - far);
        }
      }
    } else if (style < 2.5) {                                 // mansard slope with a dormer in every bay
      float ti = floor(uv.y * 14.0), tf = fract(uv.y * 14.0);
      col = alb * (0.82 + 0.2 * blHash12(vec2(floor(uv.x * 9.0 + 0.5 * mod(ti, 2.0)), ti)) * (1.0 - far)) * (0.85 + 0.25 * n1);
      col *= mix(0.8, 1.0, smoothstep(0.0, 0.25, tf) * (1.0 - far) + far);
      r = 0.42 + 0.2 * n2;
      vec2 w0 = vec2(0.31, 0.14), w1 = vec2(0.69, 0.72);
      float skip = step(0.8, hC);
      float sur = lmBox(f, w0 - vec2(0.06, 0.03), w1 + vec2(0.06, 0.10), aa) * (1.0 - skip);
      col = mix(col, vec3(0.62, 0.60, 0.55) * (0.9 + 0.2 * n1), sur);
      float win = lmBox(f, w0, w1, aa) * (1.0 - skip);
      vec2 q = (f - w0) / (w1 - w0);
      float lit = step(hC, litP * 0.8);
      float bars = clamp(1.0 - smoothstep(0.0, 0.04 + aa * 2.0, abs(q.x - 0.5)), 0.0, 1.0) * (1.0 - far);
      col = mix(col, mix(vec3(0.04, 0.05, 0.06) * (1.0 - 0.6 * smoothstep(0.8, 1.0, q.y)), vec3(0.66), bars * 0.8), win);
      r = mix(r, 0.08, win * (1.0 - bars));
      e = mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.74, 0.42), hC * 3.0) * (1.4 * lit * win * (1.0 - bars * 0.7));
    } else if (style < 3.5) {                                 // gothic bay: buttress, lancet window with tracery
      float ax = abs(f.x - 0.5);
      float butt = smoothstep(0.42, 0.44, ax);
      col = wall * mix(1.0, 1.12, butt);
      col *= 1.0 - 0.35 * smoothstep(0.36, 0.42, ax) * (1.0 - butt) * step(f.x, 0.5);            // buttress shadow
      float wy0 = 0.22, wy1 = 0.66, hw = 0.17;
      float archY = (f.y - wy1) / (hw * 1.7 * (fwidth(uv.x) > 0.0 ? 1.0 : 1.0));
      float wHalf = f.y < wy1 ? hw : hw * sqrt(max(0.0, 1.0 - archY * archY * 0.36));
      float win = step(wy0, f.y) * step(f.y, wy1 + hw * 2.8) * (1.0 - smoothstep(wHalf - aa, wHalf + aa, ax));
      float mull = (1.0 - smoothstep(0.0, 0.012 + aa, ax)) + (1.0 - smoothstep(0.0, 0.012 + aa, abs(ax - hw * 0.5))) * 0.0;
      vec3 stained = mix(vec3(0.03, 0.04, 0.07), vec3(0.10, 0.05, 0.04), blNoise(uv * vec2(18.0, 9.0)));
      float sur = step(wy0 - 0.02, f.y) * step(f.y, wy1 + hw * 3.0) * (1.0 - smoothstep(wHalf + 0.03 - aa, wHalf + 0.03 + aa, ax));
      col = mix(col, wall * 1.15, sur * 0.7);
      col = mix(col, mix(stained, wall * 0.8, clamp(mull, 0.0, 1.0) * (1.0 - far)), win);
      r = mix(r, 0.15, win);
      e = vec3(1.0, 0.62, 0.30) * (0.55 * win * step(hC, litP) * (0.5 + 0.5 * blNoise(uv * vec2(22.0, 11.0))));
      float base = 1.0 - smoothstep(0.03, 0.05, f.y);
      col = mix(col, wall * 0.8, base * 0.6);
      h = -0.08 * win * (1.0 - far) + 0.1 * butt * (1.0 - far);
    } else if (style < 4.5) {                                 // castle wall: few small windows, arrow slits
      vec2 w0 = vec2(0.40, 0.34), w1 = vec2(0.60, 0.70);
      float has = step(0.45, hC);
      float sur = lmBox(f, w0 - vec2(0.04, 0.03), w1 + vec2(0.04, 0.04), aa) * has;
      col = mix(col, mix(wall, vec3(0.6, 0.57, 0.5), 0.5), sur * 0.8);
      float win = lmBox(f, w0, w1, aa) * has;
      vec2 q = (f - w0) / (w1 - w0);
      float lit = step(hC, 0.45 + litP * 0.55);
      float bars = clamp((1.0 - smoothstep(0.0, 0.06 + aa * 2.0, abs(q.x - 0.5))) + (1.0 - smoothstep(0.0, 0.04 + aa * 2.0, abs(q.y - 0.6))), 0.0, 1.0) * (1.0 - far);
      col = mix(col, mix(vec3(0.03, 0.035, 0.045), vec3(0.55), bars * 0.7), win);
      r = mix(r, 0.1, win * (1.0 - bars));
      e = vec3(1.0, 0.6, 0.26) * (1.4 * lit * win * (1.0 - bars * 0.7));
      if (uv.y < 0.0) col = wall * 0.8;
    } else {                                                  // ship saloon: a row of large windows between slim mullions
      vec2 w0 = vec2(0.12, 0.30), w1 = vec2(0.88, 0.84);
      float win = lmBox(f, w0, w1, aa);
      float mul2 = 0.0;
      col = mix(col, mix(vec3(0.06, 0.075, 0.09), wall, mul2), win);
      r = mix(r, 0.06, win * (1.0 - mul2));
      e = vec3(1.0, 0.66, 0.32) * (0.55 * win * (1.0 - mul2) * step(hC, litP) * (0.6 + 0.4 * f.y));
    }
    float meanK = far;
    alb = mix(col, mix(wall, col, 0.75), meanK * 0.3);
    rough = mix(r, max(r, 0.5), far);
    emis = e * (1.0 - 0.45 * far);
    hgt = h * near;
  } else if (id < 10.5) {                           // slate / zinc
    float cv = uv.y / 0.2, vi = floor(cv), vf = fract(cv);
    float cu = uv.x / 0.24 + 0.5 * mod(vi, 2.0);
    float rnd = blHash12(vec2(floor(cu), vi) + 0.5);
    float joint = smoothstep(0.0, 0.07, fract(cu)) * smoothstep(0.0, 0.16, vf);
    alb *= mix((0.8 + 0.4 * rnd) * mix(0.62, 1.0, joint), 0.93, lod) * (0.8 + 0.3 * n1);
    alb = mix(alb, alb * vec3(0.75, 0.82, 0.74), smoothstep(0.6, 0.95, blNoise(wuv * 0.3 + 4.0)) * 0.4);
    rough += -0.12 + 0.2 * rnd;
    hgt = (1.0 - vf) * 0.006 * near;
  } else if (id < 11.5) {                           // brick, 0.25 x 0.075
    float rowf = uv.y / 0.075, ri = floor(rowf);
    float colf = uv.x / 0.25 + 0.5 * mod(ri, 2.0);
    vec2 f = vec2(fract(colf), fract(rowf));
    float rnd = blHash12(vec2(floor(colf), ri) + 0.5);
    float mortar = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.14, f.y) * smoothstep(1.0, 0.86, f.y);
    float pat = (0.74 + 0.5 * rnd) * mix(0.72, 1.0, mortar);
    float fl = smoothstep(0.02, 0.12, length(fwidth(uv)));
    alb *= mix(pat, 0.93, fl) * (0.8 + 0.3 * n1);
    float streak = blNoise(vec2(wuv.x * 1.1, wuv.y * 0.1) + 5.0);
    alb = mix(alb, alb * vec3(0.6, 0.6, 0.62), smoothstep(0.5, 0.9, streak) * 0.5);
    hgt = mortar * 0.006 * (1.0 - fl);
  } else if (id < 12.5) {                           // asphalt / gravel / paving
    alb *= 0.8 + 0.25 * n1 + 0.12 * (n3 - 0.5) * near + 0.1 * (n2 - 0.5);
    hgt = n3 * 0.002 * near;
  } else if (id < 13.5) {                           // flower beds: uv = (angle 0..1, radius 0..1) of the flower clock
    float ring = floor(uv.y * 5.0);
    float seg = floor(uv.x * (12.0 + ring * 12.0));
    float hh = blHash12(vec2(seg, ring) + 2.0);
    vec3 fl = ring < 1.0 ? vec3(0.75, 0.55, 0.04) : mod(ring + seg, 3.0) < 1.0 ? vec3(0.65, 0.04, 0.05) : mod(ring + seg, 3.0) < 2.0 ? vec3(0.75, 0.66, 0.58) : vec3(0.40, 0.08, 0.42);
    if (ring > 3.5) fl = mod(seg, 2.0) < 1.0 ? vec3(0.75, 0.52, 0.05) : vec3(0.65, 0.05, 0.06);
    float petals = 0.55 + 0.9 * blNoise(wuv * 28.0) * near + 0.3 * lod;
    alb = mix(vec3(0.05, 0.12, 0.03), fl * petals, 0.62 + 0.3 * n2 + 0.08 * hh);
    hgt = n3 * 0.02 * near;
  } else if (id < 14.5) {                           // lawn: mown, with worn and lusher patches, clover, a few daisies
    float m1 = blNoise(wuv * 0.21 + 3.0), m2 = blNoise(wuv * 0.07 - 9.0);
    alb *= 0.62 + 0.3 * n1 + 0.36 * m1 + 0.3 * (n3 - 0.5) * near;
    alb = mix(alb, alb * vec3(1.35, 1.2, 0.75), smoothstep(0.5, 0.85, m2) * 0.55);              // drier, yellower
    alb = mix(alb, alb * vec3(0.7, 0.9, 0.75), smoothstep(0.55, 0.8, blNoise(wuv * 0.5 + 21.0)) * 0.5);   // clover, moss
    alb += vec3(0.22, 0.22, 0.18) * step(0.992, blHash12(floor(wuv * 14.0))) * near * near * step(0.5, m1);
    hgt = (n3 * 0.02 + n2 * 0.015) * near;
  } else {                                          // foliage masses (hedges, shrubs, tree crowns): leafy clumps
    vec3 q3 = vLPos * 1.9;
    float l1 = blNoise3(q3), l2 = blNoise3(q3 * 3.1 + l1 * 1.7), l3 = blNoise3(q3 * 9.0);
    float clump = l1 * 0.6 + l2 * 0.4;
    alb *= 0.38 + 1.25 * clump * clump + 0.35 * (l3 - 0.5) * near;
    alb = mix(alb, alb * vec3(1.3, 1.22, 0.7), smoothstep(0.55, 0.85, l2) * 0.5);                // sunlit tips
    hgt = clump * 0.45 + l3 * 0.05 * near;
    rough = 0.9;
  }
}
`;

/** Léman surface material. `dyn`: none (the moving steamer is a Group). */
export function makeLemanMaterial(ctx) {
  const { GLSL } = ctx;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aFx;
        varying vec4 vFx;
        varying vec2 vPUv;
        varying vec3 vLPos;
        varying vec3 vLNrm;`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vFx = aFx; vPUv = uv; vLPos = position; vLNrm = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        varying vec4 vFx;
        varying vec2 vPUv;
        varying vec3 vLPos;
        varying vec3 vLNrm;
        ${SURFACE_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        float lmRough = vFx.y, lmHgt = 0.0; vec3 lmEmis = vec3(0.0);
        {
          float lod = smoothstep(0.04, 0.2, length(fwidth(vPUv)));
          vec3 an = abs(vLNrm);
          vec2 wuv = an.y > 0.7 ? vLPos.xz : (an.x > an.z ? vLPos.zy : vLPos.xy);
          lmSurface(vFx.z, vFx, vPUv, wuv, lod, diffuseColor.rgb, lmRough, lmHgt, lmEmis);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(lmRough, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFx.z > 8.5 ? 0.0 : vFx.w;')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          vec3 sp = -vViewPosition;
          vec3 sx = dFdx(sp), sy = dFdy(sp);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(lmHgt) * r1 + dFdy(lmHgt) * r2);
          vec3 bumped = abs(det) * normal - grad;
          float bumpLen2 = dot(bumped, bumped);
          if (bumpLen2 > 1e-30) normal = bumped * inversesqrt(bumpLen2);
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        totalEmissiveRadiance += lmEmis;`);
  };
  mat.customProgramCacheKey = () => 'props-leman-surface';
  return mat;
}

// ---------------------------------------------------------------------------------------------------
// Fast primitives that write straight into a kit Builder (explicit uv, flat normal)
// ---------------------------------------------------------------------------------------------------
const FALLBACK_COL = [0.5, 0.47, 0.42], FALLBACK_FX = [0, 0.9, 1, 0];
/** fx = [emis|seed, rough, surf, metal|style] */
export function quad(b, p0, p1, p2, p3, u0, u1, u2, u3, col, fx) {
  if (!col) col = FALLBACK_COL; if (!fx) fx = FALLBACK_FX;       // a missing colour must never abort a whole landmark
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  const base = b.count;
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
  b.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  b.uv.push(u0[0], u0[1], u1[0], u1[1], u2[0], u2[1], u3[0], u3[1]);
  for (let i = 0; i < 4; i++) { b.col.push(col[0], col[1], col[2]); b.fx.push(fx[0], fx[1], fx[2], fx[3]); }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  b.count += 4; b.parts++;
}
export function tri(b, p0, p1, p2, u0, u1, u2, col, fx) {
  if (!col) col = FALLBACK_COL; if (!fx) fx = FALLBACK_FX;
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  const base = b.count;
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  b.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  b.uv.push(u0[0], u0[1], u1[0], u1[1], u2[0], u2[1]);
  for (let i = 0; i < 3; i++) { b.col.push(col[0], col[1], col[2]); b.fx.push(fx[0], fx[1], fx[2], fx[3]); }
  b.idx.push(base, base + 1, base + 2);
  b.count += 3; b.parts++;
}
