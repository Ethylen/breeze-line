// Vertex and fragment shaders of the sea surface.
//
// Vertex: primary swell (refracted by the baked coast field) + deep-water Gerstner components, both
//         band-limited by the grid spacing; on the beach face the mesh lies on the sand and carries the swash sheet.
// Fragment: per-pixel slopes (swell + components + three ripple texture layers) with LEAN-style variance
//         tracking, Fresnel sky reflection, sun glitter (slope-space Gaussian, broken into sparkles),
//         water body colour / transparency by depth, subsurface glow in crests, surf / swash / rock foam and
//         whitecaps.  Output is straight alpha: the real sea bed (terrain) shows through shallow water.
import { glf, glv2, swellGLSL, swellFnGLSL, compsDisplaceGLSL, compsSlopeGLSL } from './waves.js';

// ripple texture layers: tile size (m), heading relative to the wind (rad), scroll speed (m/s), RMS slope
const RIPPLE_LAYERS = [
  { tile: 37.0, turn: 0.19, speed: 1.90, cross: 0.12, slope: 0.085, warp: 2.6 },
  { tile: 9.7, turn: -0.33, speed: 0.95, cross: -0.08, slope: 0.100, warp: 1.1 },
  { tile: 2.3, turn: 0.52, speed: 0.45, cross: 0.05, slope: 0.075, warp: 0.3 },
];

export function rippleGLSL(wind, count) {
  let out = '';
  RIPPLE_LAYERS.slice(0, count).forEach((l, i) => {
    const c = Math.cos(l.turn), s = Math.sin(l.turn);
    const eu = [wind[0] * c - wind[1] * s, wind[0] * s + wind[1] * c], ev = [-eu[1], eu[0]];
    out += /* glsl */`
  {
    vec2 uv = vec2(dot(xz, ${glv2(eu)}), dot(xz, ${glv2(ev)})) * ${glf(1 / l.tile)} - uTime * vec2(${glf(l.speed / l.tile)}, ${glf(l.cross / l.tile)}) + warp * ${glf(l.warp / l.tile)};
    vec4 r = texture2D(uRipple, uv);
    float amp = rip * ${glf(l.slope)}${i === 2 ? ' * nearC' : ''};
    slope += amp * (r.x * ${glv2(eu)} + r.y * ${glv2(ev)});
    var2 += amp * amp * max(r.a - dot(r.xy, r.xy), 0.0);
    chop += r.b * ${glf([0.5, 0.35, 0.15][i])};
  }`;
  });
  // the layers a tier leaves out (or that have faded with distance) still roughen the surface
  const missing = RIPPLE_LAYERS.slice(count).reduce((a, l) => a + l.slope * l.slope, 0);
  if (count > 2) out += `\n  var2 += rip * rip * ${glf(RIPPLE_LAYERS[2].slope ** 2)} * (1.0 - nearC * nearC);`;
  if (missing > 0) out += `\n  var2 += rip * rip * ${glf(missing)};`;
  return out;
}

export function oceanVertexShader(ctx, spec) {
  return /* glsl */`
${ctx.GLSL.common}
${swellGLSL(spec)}
${swellFnGLSL()}
${compsDisplaceGLSL(spec)}
uniform float uTime;
attribute vec2 aCell;          // grid spacing: x across the spoke, y along it (m)
varying vec3 vWorld;
varying float vComps;          // height of the deep-water components (m)

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 xz = wp.xz;
  vec2 rel = xz - modelMatrix[3].xz;
  float rr = length(rel);
  vec2 vd = rr > 1e-3 ? rel / rr : vec2(1.0, 0.0);

  vec4 fld, aux;
  ocCoast(xz, fld, aux);
  float h = fld.a, expo = aux.a, d = max(-h, 0.0);
  OcSwell sw = ocSwell(xz, uTime, fld, expo);

  // band limit: a wave shorter than a few grid cells is left to the fragment shader
  float gl = max(length(fld.gb), 1e-4);
  float al = dot(vd, fld.gb / gl);
  float cell = sqrt(mix(aCell.x * aCell.x, aCell.y * aCell.y, al * al));
  float keep = smoothstep(1.6, 4.0, SW_T / (gl * cell) * mix(1.0, OC_FRONT * 6.0, sw.steep));

  vec3 disp = vec3(0.0);
  ocCompsDisplace(xz, uTime, expo * smoothstep(0.1, 2.5, d), aCell.x, aCell.y, vd, disp);
  float y = sw.eta * keep + disp.y;

  // the beach face: lie on the sand (a hair above it) and carry the swash sheet; further inland stay at sea level
  float hug = h + sw.sheet * smoothstep(5.0, 1.5, cell) + 0.012;
  y = max(y, mix(hug, -1.0, smoothstep(0.62, OC_WET_TOP, h)));

  wp.xz += disp.xz;
  wp.y = y;
  vWorld = wp.xyz;
  vComps = disp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
}

export function oceanFragmentShader(ctx, spec, opts) {
  const { level, env, land } = opts;
  const layers = level >= 1 ? 3 : 2;
  const comps = level >= 1 ? spec.comps.length : 3;
  return /* glsl */`
${env ? '#define OC_ENV' : ''}
${level >= 1 ? '#define OC_FINE' : ''}
${land ? '#define OC_LAND' : ''}
${ctx.GLSL.common}
${swellGLSL(spec)}
${swellFnGLSL()}
${compsSlopeGLSL(spec, comps)}
uniform float uTime;
uniform float uPixAngle;        // angle subtended by one pixel (rad)
uniform sampler2D uRipple;      // slope.xy, height, |slope|^2  (see bake.js)
uniform sampler2D uFoam;        // lace A, lace B, clumps, caustics
#ifdef OC_ENV
uniform samplerCube uEnv;       // the sky with its clouds
uniform float uEnvLod;          // log2(1.27 * face size): mip level = uEnvLod + log2(roughness)
#endif
#ifdef OC_LAND
uniform sampler2D uHeight;      // terrain height (m), uv = xz * uHfScale + uHfOffset
uniform vec2 uHfScale, uHfOffset;
#endif
varying vec3 vWorld;
varying float vComps;

const vec3 OC_SUN_E = BL_SUN_COLOR * BL_SUN_INTENSITY;       // sun irradiance on a surface facing it
const vec3 OC_SKY_E = vec3(0.205, 0.240, 0.365);             // sky irradiance on the sea

// Smith shadowing term (Walter's rational fit); a = cos / (alpha * sin)
float ocLambda(float a) {
  return a < 1.6 ? (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a) : 0.0;
}

// Glitter: turns a mean specular radiance into discrete sparkles with the same mean.  Cells live in
// direction space (about 1.7 pixels wide, re-rolled several times a second), so they neither crawl with
// sub-pixel motion nor change size with distance.  P = share of the cells that are lit.
float ocSparkle(vec3 dir, float P) {
  vec2 g = vec2(atan(dir.z, dir.x), dir.y / max(length(dir.xz), 1e-3)) / (uPixAngle * 1.7);
  vec2 id = floor(g), f = fract(g) - 0.5;
  float rnd = blHash12(id);
  float tick = floor(uTime * 9.0 + rnd * 7.0);
  float lit = step(blHash12(id + vec2(17.13, 5.71) * (tick + 1.0)), P);
  float dotShape = max(1.0 - dot(f, f) * 5.0, 0.0);          // mean over the cell = 0.2
  return mix(lit * dotShape / (0.2 * max(P, 1e-4)), 1.0, smoothstep(0.35, 1.0, P));
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 xz = vWorld.xz;
  vec2 dpx = dFdx(xz), dpy = dFdy(xz);

  // ---- coast: bed height, exposure, sun shadow ----------------------------------------------------
  vec4 fld, aux;
  ocCoast(xz, fld, aux);
  float h = fld.a, d = max(-h, 0.0);
  float expo = aux.a, sunVis = aux.r;
  OcSwell sw = ocSwell(xz, uTime, fld, expo);
  float wd = max(vWorld.y - h - 0.012, sw.sheet * step(0.0, h + 0.3));   // water column under this pixel (m)
  if (wd <= 0.0005 && h > 0.0) discard;

  // ---- slopes ---------------------------------------------------------------------------------------
  vec2 slope = vec2(0.0);
  float var2 = 0.0;                                           // slope variance of everything smaller than a pixel
  // primary swell, band-limited by the pixel footprint
  float gl = max(length(fld.gb), 1e-4);
  vec2 gdir = fld.gb / gl;
  float fpS = abs(dot(dpx, gdir)) + abs(dot(dpy, gdir));
  float keepS = smoothstep(1.2, 3.5, SW_T / (gl * max(fpS, 1e-4)) * mix(1.0, OC_FRONT * 4.0, sw.steep));
  slope += sw.slope * keepS;
  float deepAtten = expo * smoothstep(0.1, 2.5, d);
  ocCompsSlope(xz, uTime, deepAtten, dpx, dpy, slope, var2);

  // wind ripples: gusts ruffle the water in travelling patches (cat's paws on the sheltered lagoon)
  float gust = blGust(xz, uTime);
  float calm = 1.0 - expo;
  // a slow wobble of the lookups and of the amplitude hides the repetition of the ripple tiles
  vec2 warp = vec2(blNoise(xz * 0.043 + uTime * 0.02), blNoise(xz * 0.043 + 37.0 - uTime * 0.02)) - 0.5;
  float rip = mix(0.62 + 0.62 * gust, 0.05 + 0.55 * gust * gust * gust, calm) * (0.80 + 0.45 * (warp.x + 0.5));
  rip *= mix(0.35, 1.0, smoothstep(0.03, 0.6, wd));          // thin sheets of water are smooth
  float nearC = 1.0 - smoothstep(18.0, 70.0, dist);
  float chop = 0.0;
  ${rippleGLSL(spec.wind, layers)}
  var2 += 0.0004 + 0.0022 * rip * rip;                        // capillaries no texture resolves

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float sig = sqrt(var2);

  // ---- reflection of the sky ---------------------------------------------------------------------
  float NoV = max(dot(N, V), 0.0);
  // unresolved facets that we can see lean towards us: less grazing Fresnel, and the mirror image comes from higher up
  float cosF = min(sqrt(NoV * NoV + 1.3 * var2), 1.0);
  float F = 0.02 + 0.98 * pow(1.0 - cosF, 5.0);
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.0) + 0.9 * sig;
  R = normalize(R);
#ifdef OC_ENV
  vec3 sky = textureCubeLodEXT(uEnv, R, max(uEnvLod + log2(max(sig, 0.004)), 0.0)).rgb;
#else
  vec3 sky = blSkyColor(R);
#endif

#ifdef OC_LAND
  // land in the mirror: march the reflected ray over the terrain height field (dunes, hills, the headland)
  // (skipped over the deep open sea, where the bed is clamped at -22 m and the land is far away)
  float nearLand = max(calm, 1.0 - smoothstep(18.0, 21.9, d));
  if (nearLand > 0.0 && R.y < 0.5) {
    float occ = 0.0, tHit = 1.0, t = 6.0;
    for (int i = 0; i < 6; i++) {
      float hh = texture2D(uHeight, (xz + R.xz * t) * uHfScale + uHfOffset).r;
      float o = smoothstep(0.0, 0.5 + 0.04 * t, hh - (vWorld.y + R.y * t));
      if (o > occ) { occ = o; tHit = t; }
      t *= 2.4;
    }
    // slopes that face the low sun glow warm, the rest is a dark silhouette
    float lit = clamp(0.5 - 0.6 * dot(normalize(R.xz + vec2(1e-5)), normalize(BL_SUN_DIR.xz)), 0.0, 1.0);
    vec3 landCol = mix(vec3(0.030, 0.032, 0.036), vec3(0.200, 0.135, 0.070), lit);
    sky = mix(sky, blApplyFog(landCol, vWorld, vWorld + R * tHit), occ * nearLand);
  }
#endif

  // ---- sun glitter ---------------------------------------------------------------------------------
  // Slope distribution around the resolved slope, Smith shadowing for the low sun.  The distribution has the
  // peak of the Cox-Munk Gaussian but longer tails (real seas are "peaked"): the tails are what scatters lone
  // sparkles outside the solid part of the path; they die out a few standard deviations away.
  vec3 Hv = normalize(V + BL_SUN_DIR);
  vec2 dz = -Hv.xz / max(Hv.y, 0.02) - slope;
  float r2 = dot(dz, dz) / var2;
  float D = exp(-0.11 * r2) / (BL_PI * var2 * (1.0 + r2) * (1.0 + r2));
  float hy2 = Hv.y * Hv.y;
  float Fs = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, Hv), 0.0, 1.0), 5.0);
  float alphaS = 0.05 + 0.15 * rip;
  float cv = max(V.y, 0.004), cl = BL_SUN_DIR.y;
  float G = 1.0 / (1.0 + ocLambda(cv / (alphaS * sqrt(1.0 - cv * cv))) + ocLambda(cl / (alphaS * sqrt(1.0 - cl * cl))));
  float spec = Fs * D * G / (4.0 * hy2 * hy2 * cv) * sunVis;
  spec = min(spec, 2.2);                                      // the solid core of the path: bright, but bloom must not swallow the frame
  // rows of wave faces too small to resolve: short horizontal streaks that fray the edges of the path
  vec2 sdir = vec2(atan(V.z, V.x), V.y / max(length(V.xz), 1e-3)) / uPixAngle;
  float rows = blNoise(sdir * vec2(0.07, 0.55) + uTime * vec2(0.9, 2.3));
  spec *= 0.30 + 2.1 * rows * rows;
  spec *= ocSparkle(-V, clamp(spec * BL_SUN_INTENSITY * 0.17, 0.0, 1.0));
  vec3 sun = OC_SUN_E * spec;

  // ---- the water body ------------------------------------------------------------------------------
  float cosT = sqrt(1.0 - (1.0 - NoV * NoV) * 0.5625);       // refracted view ray
  float path = wd / cosT;
  float T = exp(-0.34 * path);                                // how much of the sea bed still shows
  vec3 Ed = OC_SUN_E * (0.17 * sunVis) + OC_SKY_E;            // light that made it under the surface
  float surfMix = smoothstep(0.7, 1.4, sw.rel) * expo;       // churned-up, aerated water of the surf zone
  vec3 scatter = mix(vec3(0.0050, 0.0260, 0.0440), vec3(0.0220, 0.1250, 0.1150), exp(-0.20 * wd));
  scatter = mix(scatter, vec3(0.050, 0.150, 0.135), 0.6 * surfMix);
  scatter = mix(scatter, vec3(0.020, 0.050, 0.038), 0.55 * calm);     // the lagoon: greener, siltier
  vec3 body = scatter * Ed * (1.0 - T);
  // back-lit crests: sunlight passing through the thin top of a wave that faces us
  vec2 vh = normalize(V.xz + vec2(1e-5));
  float through = pow(max(dot(-vh, normalize(BL_SUN_DIR.xz)), 0.0), 3.0);
  float crest = clamp((sw.eta / max(sw.amp, 0.05) - 0.35) * 1.5 * sw.steep * keepS + vComps * 3.0 + chop * 0.22 * rip, 0.0, 1.0);
  float facing = clamp(dot(-slope, vh) * 3.0 + 0.15, 0.0, 1.0);
  body += vec3(0.010, 0.080, 0.066) * OC_SUN_E * (through * crest * facing * sunVis * smoothstep(0.1, 0.6, wd));

  vec3 col = F * sky + sun + (1.0 - F) * body;                // premultiplied
  float alpha = 1.0 - T * (1.0 - F) * (1.0 - 0.5 * aux.b);    // sea-grass meadows darken the bed

#ifdef OC_FINE
  // caustics on shallow sand (weak: the sun is low)
  float cz = smoothstep(0.05, 0.5, wd) * (1.0 - smoothstep(1.2, 3.0, wd)) * sunVis * expo;
  if (cz > 0.001 && dist < 160.0) {
    vec2 cu = xz / 5.3;
    float ca = min(texture2D(uFoam, cu + uTime * vec2(0.021, 0.013)).a, texture2D(uFoam, cu * 1.37 - uTime * vec2(0.017, -0.019)).a);
    col += vec3(0.80, 0.62, 0.42) * OC_SUN_E * (ca * cz * T * (1.0 - F) * 0.22);
  }
#endif

  // ---- foam ------------------------------------------------------------------------------------------
  // one lace pattern at two scales; "coverage" decides whether it is a solid sheet, a net, or a few flecks
  vec2 fuv = xz + BL_WIND_DIR * (uTime * 0.10) + warp * 2.2;
  vec4 f1 = texture2D(uFoam, fuv / 9.3);                      // cells about 0.9 m and 0.35 m
  vec4 f2 = texture2D(uFoam, fuv.yx / 2.9 + 0.37);            // bubbles, 0.3 m and 0.1 m
  float lace = f1.r * (0.62 + 0.38 * f2.g) + 0.20 * f2.g;
  float pat = 0.70 * lace + 0.38 * f1.b;

  // ragged edges: the pattern nudges the clock and the size of the wave
  float jit = 0.62 * f1.b + 0.38 * f2.r - 0.5;
  float a = fract(sw.age + 0.035 * jit * sw.steep);
  float relF = sw.rel * (1.0 + 0.30 * jit);
  // surf: the roller on the front of a broken wave, the sheet it leaves behind, the net that lingers
  float broken = smoothstep(0.95, 1.12, relF);
  float roller = smoothstep(1.0 - 1.4 * OC_FRONT, 1.0 - 0.5 * OC_FRONT, a) + exp(-22.0 * a);
  float cSurf = broken * (min(roller, 1.0) + 0.72 * exp(-4.2 * a)) + 0.24 * smoothstep(1.05, 1.9, relF);
  // swash: a dense rim at the uprush front, lace behind it that thins as the sheet drains
  float onBeach = smoothstep(-0.30, -0.04, h) * step(sw.x, 1.0) * step(0.001, sw.k);
  float xs = sw.x + 0.05 * jit;
  float cSwash = onBeach * ((1.0 - smoothstep(0.0, 0.05, xs)) + 0.31 * exp(-2.4 * sw.x) * (0.35 + 0.65 * sw.k));
  // rocks: the swell slaps against steep shores
  float cRock = aux.g * smoothstep(1.6, 0.1, wd) * (0.36 + 0.40 * cos(6.2831853 * (a - 0.12)));
  // whitecaps: sparse, streaked, living where two drifting fields meet
  vec2 wuv = vec2(dot(xz, BL_WIND_DIR), dot(xz, vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x)));
  float capField = texture2D(uFoam, wuv / vec2(41.0, 97.0) - uTime * vec2(0.050, 0.0)).b
                 * texture2D(uFoam, wuv / vec2(12.0, 31.0) - uTime * vec2(0.19, 0.01) + 0.5).b;
  float cCap = smoothstep(0.47, 0.57, capField + 0.07 * gust + vComps * 0.30) * smoothstep(2.5, 6.0, d) * 0.50;

  float cover = clamp(max(max(cSurf, cSwash), max(cRock, cCap)) * expo, 0.0, 1.0);
  float foam = smoothstep(1.06 - 1.12 * cover, 1.30 - 1.12 * cover, pat);
  // far away the pattern is smaller than a pixel: what is left is the share of the surface it covers
  float foamFar = smoothstep(0.25, 1.0, cover) * (0.35 + 0.65 * cover);
  foam = mix(foam, foamFar, smoothstep(0.35, 1.4, max(length(dpx), 0.12 * length(dpy))));
  foam *= smoothstep(0.0, 0.08, cover) * smoothstep(0.0, 0.02, wd) * (0.60 + 0.40 * cover);
  // foam is a diffuse, slightly translucent white: warm where the low sun reaches it, sky-blue in the shade
  float wrap = clamp((dot(N, BL_SUN_DIR) + 0.45) / 1.45, 0.0, 1.0);
  vec3 foamCol = (0.80 * (0.66 + 0.34 * lace)) * (OC_SUN_E * (sunVis * (0.05 + 0.40 * wrap)) + OC_SKY_E * 1.15);
  col = mix(col, foamCol, foam);
  alpha = mix(alpha, 1.0, foam);

  // ---- soft waterline, haze ----------------------------------------------------------------------------
  float edge = smoothstep(0.0, 0.035, wd);
  col *= edge; alpha *= edge;
  float fog = blFogAmount(cameraPosition, vWorld);
  col = mix(col, blFogColor(-V) * alpha, fog);

  gl_FragColor = vec4(col / max(alpha, 1e-4), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
}
