// Vertex and fragment shaders of the lake surface (Léman route).
//
// Vertex: a handful of short wind-wave Gerstner components, band-limited by the grid spacing; at the shore the
//         mesh lies on the bed so that the waterline can wander up and down the pebbles.
// Fragment: per-pixel slopes (components + ripple texture layers, LEAN variance), with long smooth "slicks" and
//         sheltered water left almost glassy; Fresnel reflection of the sky, of the far mountains (analytic
//         silhouette from world.backdrop) and of the near land (height-field march); sun glitter where the low
//         sun over the land can be seen in the water; clear blue-green water body, turquoise over the shallows;
//         a faint lapping line on the shore and against quay walls. No swell, no surf, no whitecaps.
import { glf, glv2, compsDisplaceGLSL, compsSlopeGLSL } from './waves.js';
import { rippleGLSL } from './shaders.js';
import { LAKE } from './profile.js';

const v3 = (a) => `vec3(${glf(a[0])}, ${glf(a[1])}, ${glf(a[2])})`;

const LAKE_FIELDS = /* glsl */`
uniform sampler2D uField;     // bed height (m)
uniform sampler2D uAux;       // sun visibility, walled shore, lake weed, exposure
uniform vec4 uCoastRect;      // x0, z0, 1/width, 1/depth of the baked fields

void lkFields(vec2 xz, out float h, out vec4 aux) {
  vec2 uv = (xz - uCoastRect.xy) * uCoastRect.zw;
  float outside = smoothstep(0.0, 0.02, uv.x - 1.0);          // beyond the +X edge: the open lake
  h = mix(texture2D(uField, uv).r, -22.0, outside);
  aux = mix(texture2D(uAux, uv), vec4(1.0, 0.0, 0.0, 1.0), outside);
}
// how far up the shore the water reaches right now (m above the mean level)
float lkLap(vec2 xz, float t, float expo) {
  float n = blNoise(xz * 0.09);
  float s = sin(6.2831853 * (t / ${glf(LAKE.lap.T)} + 2.3 * n) + 0.07 * (xz.x + xz.y));
  return ${glf(LAKE.lap.base)} + ${glf(LAKE.lap.amp)} * mix(0.25, 1.0, expo) * (0.5 + 0.5 * s) * (0.55 + 0.9 * blNoise(xz * 0.31 + 5.0));
}
// wave groups: the wind sea comes in patches of higher and lower waves that travel downwind (mean 1)
float lkGroups(vec2 xz, float t) {
  vec2 p = (xz - BL_WIND_DIR * (1.4 * t)) * 0.045;
  return 0.50 + blNoise(p) * 0.62 + blNoise(p * 2.3 + 7.1) * 0.38;
}
const float LK_WET_TOP = ${glf(LAKE.wetTop)};
const float LK_SHELTER_AMP = ${glf(LAKE.shelterAmp)};
`;

/** Far panorama in the mirror: crest elevation (degrees) by bearing, from world.backdrop. */
function silhouetteGLSL(backdrop) {
  if (!backdrop || !backdrop.ranges) return '';
  let body = '';
  for (const r of backdrop.ranges) {
    body += `\n  e = max(e, ${glf(r.elev * 0.82)} * smoothstep(${glf(r.az0 - 7)}, ${glf(r.az0 + 7)}, az) * (1.0 - smoothstep(${glf(r.az1 - 7)}, ${glf(r.az1 + 7)}, az)) * (${glf(1 - 0.22 * r.rugged)} + ${glf(0.44 * r.rugged)} * blNoise(vec2(az * 0.21, ${glf(r.elev)}))));`;
  }
  for (const p of backdrop.peaks || []) {
    body += `\n  d = (az - ${glf(p.az)}) / ${glf(p.width)}; e = max(e, ${glf(p.elev)} * exp(-d * d));`;
  }
  return /* glsl */`
#define LK_BACKDROP
float lkSilhouette(float az) {
  float e = 0.0, d;${body}
  return e;
}`;
}

export function lakeVertexShader(ctx, spec) {
  return /* glsl */`
${ctx.GLSL.common}
${LAKE_FIELDS}
${compsDisplaceGLSL(spec)}
uniform float uTime;
attribute vec2 aCell;          // grid spacing: x across the spoke, y along it (m)
varying vec3 vWorld;
varying float vComps;          // height of the wave components (m)

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 xz = wp.xz;
  vec2 rel = xz - modelMatrix[3].xz;
  float rr = length(rel);
  vec2 vd = rr > 1e-3 ? rel / rr : vec2(1.0, 0.0);

  float h; vec4 aux;
  lkFields(xz, h, aux);
  float d = max(-h, 0.0);
  vec3 disp = vec3(0.0);
  ocCompsDisplace(xz, uTime, mix(LK_SHELTER_AMP, 1.0, aux.a) * smoothstep(0.05, 1.4, d) * lkGroups(xz, uTime), aCell.x, aCell.y, vd, disp);
  float y = disp.y;
  // the shore: lie on the bed (a hair above it) as far as the lapping water can reach; further inland stay at lake level
  y = max(y, mix(h + 0.012, -1.0, smoothstep(0.8 * LK_WET_TOP, LK_WET_TOP, h)));

  wp.xz += disp.xz;
  wp.y = y;
  vWorld = wp.xyz;
  vComps = disp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
}

export function lakeFragmentShader(ctx, spec, opts) {
  const { level, env, land } = opts;
  const layers = level >= 1 ? 3 : 2;
  const comps = level >= 1 ? spec.comps.length : 3;
  const R = LAKE.ripple;
  return /* glsl */`
${env ? '#define OC_ENV' : ''}
${level >= 1 ? '#define OC_FINE' : ''}
${land ? '#define OC_LAND' : ''}
${ctx.GLSL.common}
${LAKE_FIELDS}
${compsSlopeGLSL(spec, comps)}
${silhouetteGLSL(ctx.world.backdrop)}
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
const vec3 OC_SKY_E = vec3(0.205, 0.240, 0.365);             // sky irradiance on the water

float ocLambda(float a) {
  return a < 1.6 ? (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a) : 0.0;
}
// Glitter: discrete sparkles with the mean of the specular lobe (see shaders.js)
float ocSparkle(vec3 dir, float P) {
  vec2 g = vec2(atan(dir.z, dir.x), dir.y / max(length(dir.xz), 1e-3)) / (uPixAngle * 1.7);
  vec2 id = floor(g), f = fract(g) - 0.5;
  float rnd = blHash12(id);
  float tick = floor(uTime * 9.0 + rnd * 7.0);
  float lit = step(blHash12(id + vec2(17.13, 5.71) * (tick + 1.0)), P);
  float dotShape = max(1.0 - dot(f, f) * 5.0, 0.0);
  return mix(lit * dotShape / (0.2 * max(P, 1e-4)), 1.0, smoothstep(0.35, 1.0, P));
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 xz = vWorld.xz;
  vec2 dpx = dFdx(xz), dpy = dFdy(xz);

  // ---- bed height, exposure, sun shadow -------------------------------------------------------------
  float h; vec4 aux;
  lkFields(xz, h, aux);
  float d = max(-h, 0.0);
  float expo = aux.a, sunVis = aux.r, calm = 1.0 - expo;
  float lap = lkLap(xz, uTime, expo);
  float wd = max(vWorld.y - h - 0.012, (lap - h) * step(-0.3, h));       // water column under this pixel (m)
  if (wd <= 0.0005 && h > 0.0) discard;

  // ---- slopes ---------------------------------------------------------------------------------------
  vec2 slope = vec2(0.0);
  float var2 = 0.0;                                           // slope variance of everything smaller than a pixel
  float waveAtten = mix(LK_SHELTER_AMP, 1.0, expo) * smoothstep(0.05, 1.4, d) * lkGroups(xz, uTime);
  ocCompsSlope(xz, uTime, waveAtten, dpx, dpy, slope, var2);

  // wind ripples. Gusts ruffle the water in travelling patches (cat's paws); between them lie slicks, long
  // bands of smooth water drawn out along the wind, and harbours stay almost glassy.
  float gust = blGust(xz, uTime);
  vec2 warp = vec2(blNoise(xz * 0.043 + uTime * 0.02), blNoise(xz * 0.043 + 37.0 - uTime * 0.02)) - 0.5;
  vec2 wc = vec2(dot(xz, BL_WIND_DIR), dot(xz, vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x)));
  // (the bands meander: currents and old wakes bend them, they never run ruler-straight to the horizon)
  wc.y += 95.0 * (blNoise(wc * vec2(0.0023, 0.0011) + 1.9) - 0.5) + 30.0 * (blNoise(wc * vec2(0.0071, 0.0040) + 8.3) - 0.5);
  float sl = 0.58 * blNoise(wc * vec2(0.0024, 0.0190) + vec2(uTime * 0.004, 3.7))
           + 0.42 * blNoise(wc * vec2(0.0067, 0.0470) + vec2(-uTime * 0.007, 11.3));
  float slick = smoothstep(0.36, 0.56, sl + 0.10 * (gust - 0.5));
  float rip = mix(${glf(R.open[0])} + ${glf(R.open[1])} * gust, ${glf(R.calm[0])} + ${glf(R.calm[1])} * gust * gust * gust, calm);
  rip *= mix(${glf(R.slick)}, 1.0, slick) * (0.80 + 0.45 * (warp.x + 0.5));
  rip *= mix(0.35, 1.0, smoothstep(0.03, 0.5, wd));           // thin water is smooth
  float nearC = 1.0 - smoothstep(18.0, 70.0, dist);
  float chop = 0.0;
  ${rippleGLSL(spec.wind, layers)}
  var2 += 0.00025 + 0.0020 * rip * rip;                       // capillaries no texture resolves

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float sig = sqrt(var2);

  // ---- reflection ------------------------------------------------------------------------------------
  float NoV = max(dot(N, V), 0.0);
  float cosF = min(sqrt(NoV * NoV + 2.2 * var2), 1.0);   // facets we can see lean towards us
  float F = 0.02 + 0.98 * pow(1.0 - cosF, 5.0);
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.0) + 0.9 * sig;
  R = normalize(R);
#ifdef OC_ENV
  vec3 sky = textureCubeLodEXT(uEnv, R, max(uEnvLod + log2(max(sig, 0.004)), 0.0)).rgb;
#else
  vec3 sky = blSkyColor(R);
#endif

#ifdef LK_BACKDROP
  // the mountains across the water (Alps, Salève) and the Jura behind the shore: soft, long reflections
  {
    float rl = max(length(R.xz), 1e-4);
    float az = degrees(atan(R.x, R.z)), el = degrees(atan(R.y, rl));
    float sil = lkSilhouette(az);
    float w = 0.25 + 42.0 * sig;                               // the rougher the water, the longer the smear
    float occ = (1.0 - smoothstep(sil - 0.35 * w, sil + w, el)) * smoothstep(0.0, 1.2, sil);
    vec3 hz = blFogColor(vec3(R.x, 0.0, R.z));
    float front = smoothstep(-8.0, 22.0, az) * (1.0 - smoothstep(168.0, 180.0, az));   // lit by the low sun
    float high = smoothstep(0.35, 1.0, el / max(sil, 0.5));
    vec3 mcol = mix(hz * 0.50, hz * 0.66 + vec3(0.070, 0.040, 0.030) * (0.4 + 0.6 * high), front);
    // the snow of the high summits in the last rose light
    mcol = mix(mcol, vec3(0.44, 0.31, 0.34), front * high * smoothstep(2.9, 4.6, sil) * 0.8);
    sky = mix(sky, mcol, occ * 0.80);
  }
#endif

#ifdef OC_LAND
  // near land in the mirror: march the reflected ray over the terrain height field (banks, bluffs, the far quay)
  float nearLand = max(calm, 1.0 - smoothstep(18.0, 21.9, d));
  if (nearLand > 0.0 && R.y < 0.5) {
    float occ = 0.0, tHit = 1.0, t = 6.0;
    for (int i = 0; i < 6; i++) {
      float hh = texture2D(uHeight, (xz + R.xz * t) * uHfScale + uHfOffset).r;
      float o = smoothstep(0.0, 0.5 + 0.04 * t, hh - (vWorld.y + R.y * t));
      if (o > occ) { occ = o; tHit = t; }
      t *= 2.4;
    }
    // banks that face the low sun (seen from the lake side they do not) glow warm; the rest is a green-grey shade
    float lit = clamp(0.5 - 0.6 * dot(normalize(R.xz + vec2(1e-5)), normalize(BL_SUN_DIR.xz)), 0.0, 1.0);
    vec3 landCol = mix(vec3(0.026, 0.034, 0.030), vec3(0.150, 0.125, 0.060), lit);
    sky = mix(sky, blApplyFog(landCol, vWorld, vWorld + R * tHit), occ * nearLand);
  }
#endif

  // ---- sun glitter (only where the sun over the land can be seen in the water) -----------------------
  vec3 Hv = normalize(V + BL_SUN_DIR);
  vec2 dz = -Hv.xz / max(Hv.y, 0.02) - slope;
  float r2 = dot(dz, dz) / var2;
  float D = exp(-0.11 * r2) / (BL_PI * var2 * (1.0 + r2) * (1.0 + r2));
  float hy2 = Hv.y * Hv.y;
  float Fs = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, Hv), 0.0, 1.0), 5.0);
  float alphaS = 0.04 + 0.15 * rip;
  float cv = max(V.y, 0.004), cl = BL_SUN_DIR.y;
  float G = 1.0 / (1.0 + ocLambda(cv / (alphaS * sqrt(1.0 - cv * cv))) + ocLambda(cl / (alphaS * sqrt(1.0 - cl * cl))));
  float spec = Fs * D * G / (4.0 * hy2 * hy2 * cv) * sunVis;
  spec = min(spec, 2.2);
  vec2 sdir = vec2(atan(V.z, V.x), V.y / max(length(V.xz), 1e-3)) / uPixAngle;
  float rows = blNoise(sdir * vec2(0.07, 0.55) + uTime * vec2(0.9, 2.3));
  spec *= 0.30 + 2.1 * rows * rows;
  spec *= ocSparkle(-V, clamp(spec * BL_SUN_INTENSITY * 0.17, 0.0, 1.0));
  vec3 sun = OC_SUN_E * spec;

  // ---- the water body ------------------------------------------------------------------------------
  float cosT = sqrt(1.0 - (1.0 - NoV * NoV) * 0.5625);       // refracted view ray
  float path = wd / cosT;
  float T = exp(-${glf(LAKE.extinction)} * path);              // how much of the bed still shows
  vec3 Ed = OC_SUN_E * (0.17 * sunVis) + OC_SKY_E;            // light that made it under the surface
  vec3 scatter = mix(${v3(LAKE.deep)}, ${v3(LAKE.shallow)}, exp(-${glf(LAKE.shallowFalloff)} * wd));
  scatter = mix(scatter, ${v3(LAKE.harbour)}, 0.45 * calm);
  vec3 body = scatter * Ed * (1.0 - T);
  // sunlight through the thin top of a wavelet that faces us (looking towards the sun only)
  vec2 vh = normalize(V.xz + vec2(1e-5));
  float through = pow(max(dot(-vh, normalize(BL_SUN_DIR.xz)), 0.0), 3.0);
  float crest = clamp(vComps * 9.0 + chop * 0.22 * rip, 0.0, 1.0);
  float facing = clamp(dot(-slope, vh) * 3.0 + 0.15, 0.0, 1.0);
  body += vec3(0.008, 0.070, 0.062) * OC_SUN_E * (through * crest * facing * sunVis * smoothstep(0.1, 0.6, wd));

  vec3 col = F * sky + sun + (1.0 - F) * body;                // premultiplied
  float alpha = 1.0 - T * (1.0 - F) * (1.0 - 0.45 * aux.b);   // weed darkens the bed

#ifdef OC_FINE
  // caustics on the shallow bed (weak: the sun is low)
  float cz = smoothstep(0.05, 0.4, wd) * (1.0 - smoothstep(1.0, 2.6, wd)) * sunVis;
  if (cz > 0.001 && dist < 140.0) {
    vec2 cu = xz / 3.1;
    float ca = min(texture2D(uFoam, cu + uTime * vec2(0.021, 0.013)).a, texture2D(uFoam, cu * 1.37 - uTime * vec2(0.017, -0.019)).a);
    col += vec3(0.74, 0.66, 0.50) * OC_SUN_E * (ca * cz * T * (1.0 - F) * 0.18);
  }
#endif

  // ---- the lapping line: a little foam where wavelets fold over on the pebbles and slap the quay walls ----
  vec2 fuv = xz + BL_WIND_DIR * (uTime * 0.05) + warp * 1.2;
  vec4 f2 = texture2D(uFoam, fuv / 2.9 + 0.37);               // bubbles, 0.3 m and 0.1 m
  vec4 f1 = texture2D(uFoam, fuv.yx / 6.1);
  float lace = f2.r * (0.6 + 0.4 * f1.g) + 0.2 * f2.g;
  float pulse = 0.5 + 0.5 * sin(6.2831853 * (uTime / ${glf(LAKE.lap.T)} + 2.3 * blNoise(xz * 0.09)) + 0.07 * (xz.x + xz.y));
  float onShore = smoothstep(-0.45, -0.05, h) * (1.0 - smoothstep(0.0, 0.10, wd)) * (0.16 + 0.40 * pulse);
  float atWall = aux.g * smoothstep(0.9, 0.05, wd) * (0.10 + 0.30 * pulse * pulse);
  float cover = clamp(max(onShore, atWall) * mix(0.3, 1.0, expo), 0.0, 1.0);
  float foam = smoothstep(1.06 - 1.12 * cover, 1.30 - 1.12 * cover, 0.70 * lace + 0.38 * f1.b);
  float foamFar = smoothstep(0.25, 1.0, cover) * (0.35 + 0.65 * cover);
  foam = mix(foam, foamFar, smoothstep(0.35, 1.4, max(length(dpx), 0.12 * length(dpy))));
  foam *= smoothstep(0.0, 0.08, cover) * smoothstep(0.0, 0.015, wd) * 0.55;
  float wrap = clamp((dot(N, BL_SUN_DIR) + 0.45) / 1.45, 0.0, 1.0);
  vec3 foamCol = (0.78 * (0.66 + 0.34 * lace)) * (OC_SUN_E * (sunVis * (0.05 + 0.40 * wrap)) + OC_SKY_E * 1.15);
  col = mix(col, foamCol, foam);
  alpha = mix(alpha, 1.0, foam);

  // ---- soft waterline, haze ----------------------------------------------------------------------------
  float edge = smoothstep(0.0, 0.03, wd);
  col *= edge; alpha *= edge;
  float fog = blFogAmount(cameraPosition, vWorld);
  col = mix(col, blFogColor(-V) * alpha, fog);
  // the thin haze of the long distances, the same term as the far ground and the panorama (terrain/leman): the far
  // waterline dissolves into the foot of the Savoy shore instead of drawing a hard edge
  float air = 1.0 - exp(-max(dist - ${glf(LAKE.airHaze.start)}, 0.0) * ${glf(LAKE.airHaze.k)});
  col = mix(col, blFogColor(-V) * alpha, air);

  gl_FragColor = vec4(col / max(alpha, 1e-4), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
}
