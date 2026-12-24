// The ground material: ONE MeshStandardMaterial whose albedo / roughness / normal / occlusion are computed
// procedurally in the fragment shader (three's lighting, sun shadow map, hemisphere light, IBL and the
// shared aerial perspective all keep working because only the material inputs are replaced).
//
// Inputs per fragment: world position, the mesh normal, a per-vertex mask (shore distance, track distance,
// inlet, station pad), the baked world map (per-pixel macro slope, terrain sun visibility, concavity) and
// four small tileable detail textures. All noise comes from mip-mapped textures, so nothing shimmers in
// the distance and the cost is a bounded number of texture fetches (no procedural octave loops).
import { SLOPE_RANGE } from './maps.js';

const f = (n) => { const s = Number(n).toFixed(5); return s.includes('.') ? s : s + '.0'; };

/** GLSL shared by the ground and the rocks: uniforms, palette and the rock look. */
export function terrainShaderCommon(GLSL) {
  return /* glsl */`
${GLSL.common}
uniform sampler2D uWorldMap;     // RG terrain slope, B sun visibility, A concavity
uniform vec4 uWorldMapXf;        // uv = xz * xy + zw
uniform sampler2D uNoise;        // R, G fbm  B ridged  A grain   (tileable)
uniform sampler2D uSand;         // RG ripple slope  B height  A grain
uniform sampler2D uGround;       // RG lumpy ground slope  B height  A pebbles
uniform sampler2D uRock;         // RG rock slope  B height  A tint

// linear albedo palette (nothing brighter than ~0.6)
const vec3 BL_SAND      = vec3(0.560, 0.430, 0.285);
const vec3 BL_SAND_PALE = vec3(0.640, 0.530, 0.385);
const vec3 BL_STRAW     = vec3(0.330, 0.255, 0.120);
const vec3 BL_OLIVE     = vec3(0.075, 0.095, 0.032);
const vec3 BL_EARTH     = vec3(0.200, 0.110, 0.058);
const vec3 BL_ROCK_HI   = vec3(0.430, 0.385, 0.320);
const vec3 BL_ROCK_LO   = vec3(0.170, 0.150, 0.128);
const vec3 BL_MUD       = vec3(0.100, 0.082, 0.060);
const vec3 BL_GRAVEL    = vec3(0.250, 0.225, 0.200);

struct BlRock { vec3 albedo; vec3 bump; float rough; float cavity; };

// Weathered limestone, projected along the two horizontal axes on steep faces and from above on flat ones.
// Returns a world-space normal offset (to be added to the unit normal before normalising).
BlRock blRock(vec3 P, vec3 N, float macro) {
  const float TILE = 5.5, RELIEF = 0.40;
  float k = ${f(SLOPE_RANGE.rock)} * RELIEF / TILE;
  vec4 rx = texture2D(uRock, P.zy / TILE);
  vec4 rz = texture2D(uRock, P.xy / TILE + 0.37);
  vec4 ry = texture2D(uRock, P.xz / TILE + 0.71);
  vec3 w = abs(N); w.y *= 1.6; w = pow(w, vec3(3.0)); w /= (w.x + w.y + w.z);
  vec3 sx = vec3(0.0, rx.g, rx.r) * 2.0 - vec3(0.0, 1.0, 1.0);
  vec3 sz = vec3(rz.r, rz.g, 0.0) * 2.0 - vec3(1.0, 1.0, 0.0);
  vec3 sy = vec3(ry.r, 0.0, ry.g) * 2.0 - vec3(1.0, 0.0, 1.0);
  BlRock r;
  r.bump = -(sx * w.x + sy * w.y + sz * w.z) * k;
  float hgt = rx.b * w.x + ry.b * w.y + rz.b * w.z;
  float tint = rx.a * w.x + ry.a * w.y + rz.a * w.z;
  // bedding: bands of harder / softer stone, a function of height with a slow warp
  float bed = texture2D(uNoise, vec2(0.13 + macro * 0.03, P.y * 0.052 + macro * 0.21)).g;
  float bed2 = texture2D(uNoise, vec2(0.61, P.y * 0.31 + tint * 0.12)).r;
  float tone = 0.18 + 0.50 * hgt + 0.30 * (bed - 0.5) + 0.16 * (bed2 - 0.5) + 0.25 * (tint - 0.5);
  r.albedo = mix(BL_ROCK_LO, BL_ROCK_HI, clamp(tone * 1.25, 0.0, 1.0));
  r.albedo *= mix(vec3(1.0), vec3(1.10, 0.95, 0.76), smoothstep(0.45, 0.8, tint) * 0.6);   // ochre staining
  r.cavity = smoothstep(0.05, 0.45, hgt);
  r.albedo *= 0.62 + 0.38 * r.cavity;                                                       // dirt in the cracks
  // tidal zone: dark, wet, algae-stained below ~1 m
  float tide = 1.0 - smoothstep(0.25, 1.25, P.y + (tint - 0.5) * 0.6);
  r.albedo = mix(r.albedo, r.albedo * vec3(0.30, 0.31, 0.27), tide);
  r.rough = mix(0.86, 0.30, tide * 0.8);
  return r;
}
`;
}

export function createGroundMaterial({ THREE, GLSL, uniforms, worldMap, hf, detail, quality }) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  material.name = 'terrain-ground';
  const lean = quality.level === 0;

  const U = {
    uWorldMap: { value: worldMap.texture },
    uWorldMapXf: { value: new THREE.Vector4(hf.uvScale.x, hf.uvScale.y, hf.uvOffset.x, hf.uvOffset.y) },
    uNoise: { value: detail.noise },
    uSand: { value: detail.sand },
    uGround: { value: detail.ground },
    uRock: { value: detail.rock },
    uTime: uniforms.uTime,
  };
  material.userData.uniforms = U;

  const pars = /* glsl */`
${terrainShaderCommon(GLSL)}
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec4 vTMask;

struct BlGround { vec3 albedo; float rough; vec3 N; float ao; float sun; };

BlGround blGround(vec3 P, vec3 Ng, vec4 mask) {
  float h = P.y, shore = mask.x, track = mask.y, inlet = mask.z, pad = mask.w;
  vec2 xz = P.xz;
  float dist = distance(cameraPosition, P);

  // ---- baked world map: per-pixel slope, terrain shadow, concavity ---------------------------
  vec2 muv = xz * uWorldMapXf.xy + uWorldMapXf.zw;
  vec4 wm = texture2D(uWorldMap, muv);
  vec2 mEdge = min(muv, 1.0 - muv);
  float inMap = smoothstep(0.0, 0.012, min(mEdge.x, mEdge.y));
  float useMap = inMap * smoothstep(5.0, 13.0, track);        // next to the rails the mesh normals are sharper
  vec2 S = mix(-Ng.xz / max(Ng.y, 0.08), wm.rg, useMap);
  float conc = wm.a * inMap;
  float sunVis = mix(1.0, wm.b, inMap);
  vec3 Nm = normalize(vec3(-S.x, 1.0, -S.y));
  float slope = 1.0 - Nm.y;

  // ---- noise at three scales (plus one along-shore lookup) --------------------------------------
  vec4 nMac = texture2D(uNoise, xz * (1.0 / 530.0) + 0.37);
  vec4 nMid = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * xz * (1.0 / 67.0));
  vec4 nFin = texture2D(uNoise, xz * (1.0 / 7.3) + 0.11);
  float nShore = texture2D(uNoise, vec2(P.z / 41.0, P.z / 433.0 + 0.5)).r;

  // ---- detail relief ---------------------------------------------------------------------------
  vec2 W = BL_WIND_DIR, Wp = vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x);
  vec2 wuv = vec2(dot(xz, W), dot(xz, Wp));
  vec4 rp1 = texture2D(uSand, wuv / 1.45);                    // ~13 cm wind ripples
  vec4 rp2 = texture2D(uSand, wuv / 10.5 + 0.31);             // ~1 m bedforms
  vec4 g1 = texture2D(uGround, xz / 3.9);
  vec4 g2 = texture2D(uGround, xz.yx / 0.87 + 0.43);

  // ---- land cover weights ---------------------------------------------------------------------
  // sand: the beach face and the dune belt, thinning out inland and with height
  float sandEdge = shore + (nMid.r - 0.5) * 46.0 + (nMac.g - 0.5) * 70.0;
  float sandW = (1.0 - smoothstep(88.0, 150.0, sandEdge)) * (1.0 - smoothstep(8.0, 15.0, h + nMid.g * 4.0));
  // dry grass on the dunes: starts behind the berm, patchy, prefers hollows and lee sides
  float vegStart = smoothstep(38.0, 70.0, shore + (nMid.b - 0.5) * 34.0);
  float patchy = nFin.g * 0.45 + nMid.r * 0.35 + nMac.b * 0.2 + conc * 0.25;
  float duneVeg = vegStart * smoothstep(0.40, 0.62, patchy + 0.25 * smoothstep(60.0, 130.0, shore));
  float hill = smoothstep(12.0, 34.0, h);
  float rockW = smoothstep(0.12, 0.26, slope + (nFin.b - 0.5) * 0.10 + (nMid.b - 0.5) * 0.07 - conc * 0.05);
  rockW *= smoothstep(6.0, 24.0, track);                      // earthworks are soil, not bedrock
  // water's edge
  float reach = 0.30 + 0.22 * nShore;                         // how high the last waves ran (m above sea level)
  float film = 1.0 - smoothstep(reach - 0.24, reach, h);      // standing film of water: a mirror
  float damp = 1.0 - smoothstep(reach + 0.08, reach + 0.40 + 0.25 * nFin.r, h);
  float mudW = smoothstep(0.02, 0.30, inlet) * (1.0 - smoothstep(0.35, 1.25, h + nFin.r * 0.5));
  float under = smoothstep(0.0, -0.6, h);

  // ---- albedo ---------------------------------------------------------------------------------
  vec3 sand = mix(BL_SAND, BL_SAND_PALE, smoothstep(0.30, 0.75, nMid.g) * 0.55 + 0.35 * vegStart);
  sand *= 0.90 + 0.20 * nFin.a;
  sand *= mix(vec3(1.0), vec3(0.86, 0.80, 0.73), smoothstep(0.50, 0.80, nMac.r) * 0.7);
  sand *= 0.93 + 0.14 * rp2.b;                                 // darker troughs of the bedforms

  vec3 veg = mix(BL_STRAW, BL_OLIVE, smoothstep(0.34, 0.72, nMid.r * 0.5 + nMac.b * 0.3 + nFin.g * 0.2 + conc * 0.4));
  veg = mix(veg, BL_EARTH, smoothstep(0.56, 0.80, nFin.r * 0.55 + nMid.b * 0.45) * 0.75);
  vec3 maquis = mix(BL_STRAW * 0.85, BL_OLIVE * 0.75, smoothstep(0.30, 0.62, nMid.g * 0.5 + nMac.r * 0.5 + conc * 0.5));
  veg = mix(veg, maquis, hill * 0.75);
  veg *= 0.80 + 0.40 * g1.b;

  vec3 col = mix(veg, sand, sandW);
  col = mix(col, mix(BL_STRAW, BL_OLIVE, 0.25 + 0.4 * nFin.r) * (0.75 + 0.4 * g1.b), sandW * duneVeg * 0.82);

  // wrack line: seaweed crumbs, shells and pebbles left at the high-water mark, and a fainter older one
  float wrackH = reach + 0.50 + 0.10 * (nFin.g - 0.5);
  float wrack = exp(-pow((h - wrackH) / 0.055, 2.0)) + 0.5 * exp(-pow((h - wrackH - 0.52) / 0.07, 2.0));
  wrack *= smoothstep(0.35, 0.60, g2.b * 0.5 + nFin.a * 0.5) * sandW * (1.0 - inlet);
  col = mix(col, vec3(0.085, 0.065, 0.045), clamp(wrack, 0.0, 1.0) * 0.85);
  float pebbles = g2.a * sandW * smoothstep(0.55, 0.75, nMid.b * 0.6 + nFin.r * 0.4) * (1.0 - film);
  col = mix(col, mix(vec3(0.30, 0.27, 0.24), vec3(0.62, 0.58, 0.52), nFin.a), pebbles);

  // rock
  BlRock rk = blRock(P, Nm, nMid.r);
  col = mix(col, rk.albedo, rockW);

  // railway formation and its shoulders: compacted grey-brown gravel, then bare soil with spilled stones
  float bed = 1.0 - smoothstep(3.2, 4.8, track + (nFin.a - 0.5) * 1.2);
  float bank = (1.0 - smoothstep(4.5, 14.0, track + (nFin.r - 0.5) * 5.0)) * (1.0 - bed);
  vec3 gravel = BL_GRAVEL * (0.65 + 0.7 * g2.b) * mix(vec3(1.0), vec3(1.12, 0.96, 0.80), nFin.g);
  col = mix(col, mix(BL_EARTH * 1.25, veg, 0.45) * (0.8 + 0.4 * g1.b), bank * 0.75 * (1.0 - sandW * 0.6));
  col = mix(col, gravel, max(bed, bank * g2.a * 0.9));
  // station forecourt: pale compacted gravel
  col = mix(col, vec3(0.36, 0.33, 0.29) * (0.80 + 0.35 * g2.b) * (0.9 + 0.2 * nFin.r), pad);

  // lagoon mud and sea bed
  col = mix(col, BL_MUD * (0.8 + 0.5 * nFin.g), mudW);
  float weed = smoothstep(0.52, 0.70, nMid.r * 0.6 + nMac.g * 0.4) * smoothstep(-1.2, -4.0, h);
  col = mix(col, vec3(0.030, 0.045, 0.030), weed * 0.85);

  // wetness darkens and saturates
  float wet = max(max(damp, mudW * 0.8), 0.0) * (1.0 - rockW);
  col *= mix(vec3(1.0), vec3(0.50, 0.46, 0.42), wet);

  // ---- roughness -------------------------------------------------------------------------------
  float rough = mix(0.96, 0.90, sandW);
  rough = mix(rough, rk.rough, rockW);
  rough = mix(rough, 0.62, wet * 0.7);
  float gloss = max(film * (1.0 - rockW * 0.6), mudW * (1.0 - smoothstep(0.0, 0.55, h)));
  rough = mix(rough, 0.07 + 0.10 * nFin.a, gloss);

  // ---- normal ---------------------------------------------------------------------------------
  float sandN = sandW * (1.0 - rockW) * (1.0 - mudW);
  float flat_ = 1.0 - 0.93 * gloss;                            // the water film levels everything
  float rippleAmt = sandN * (0.35 + 0.65 * vegStart) * (1.0 - 0.6 * duneVeg);
  vec2 rs = (rp1.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.sand)} * 0.016 / 1.45) + (rp2.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.sand)} * 0.075 / 10.5);
  vec2 dS = (rs.x * W + rs.y * Wp) * rippleAmt;
  float lumpAmt = mix(1.0, 0.55, sandN) * (1.0 - rockW);
  dS += ((g1.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.bump)} * 0.10 / 3.9) + (g2.gr * 2.0 - 1.0) * (${f(SLOPE_RANGE.bump)} * 0.030 / 0.87)) * lumpAmt;
  dS *= flat_;
  vec3 N = vec3(-(S.x + dS.x), 1.0, -(S.y + dS.y));
  N = normalize(normalize(N) + rk.bump * rockW);

  // ---- occlusion --------------------------------------------------------------------------------
  float ao = 1.0 - 0.30 * smoothstep(0.0, 0.9, conc);
  ao *= mix(1.0, 0.70 + 0.30 * rk.cavity, rockW);
  ao *= mix(1.0, 0.82 + 0.18 * g1.b, lumpAmt * flat_);

  BlGround g;
  g.albedo = col; g.rough = rough; g.N = N; g.ao = ao; g.sun = sunVis;
  return g;
}
`;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aMask;
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec4 vTMask;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vTPos = (modelMatrix * vec4(position, 1.0)).xyz;
vTNrm = normal;
vTMask = aMask;`);

    const lights = THREE.ShaderChunk.lights_fragment_begin
      .split('RE_Direct( directLight, geometryPosition').join('directLight.color *= blG.sun;\n\t\tRE_Direct( directLight, geometryPosition');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${lean ? '#define BL_TERRAIN_LEAN\n' : ''}${pars}`)
      .replace('#include <map_fragment>', `BlGround blG = blGround(vTPos, normalize(vTNrm), vTMask);
diffuseColor.rgb = blG.albedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = blG.rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * blG.N);')
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= blG.ao;
reflectedLight.indirectSpecular *= mix(blG.ao, 1.0, 0.5);`);
  };
  material.customProgramCacheKey = () => `bl-terrain-ground-${lean ? 'lean' : 'full'}`;
  return material;
}
