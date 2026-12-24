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
const vec3 BL_ROCK_HI   = vec3(0.375, 0.325, 0.255);
const vec3 BL_ROCK_LO   = vec3(0.170, 0.150, 0.128);
const vec3 BL_MUD       = vec3(0.100, 0.082, 0.060);
const vec3 BL_GRAVEL    = vec3(0.250, 0.225, 0.200);

struct BlRock { vec3 albedo; vec3 bump; float rough; float cavity; float hgt; };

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
  r.albedo = mix(BL_ROCK_LO, BL_ROCK_HI, clamp(tone * 1.12, 0.0, 1.0));
  r.albedo *= mix(vec3(1.0), vec3(1.10, 0.95, 0.76), smoothstep(0.45, 0.8, tint) * 0.6);   // ochre staining
  r.cavity = smoothstep(0.05, 0.45, hgt);
  r.hgt = hgt;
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
  float useMap = inMap * smoothstep(12.0, 26.0, track);       // the earthworks are sharper in the mesh (its lattice follows the rails)
  vec2 S = mix(-Ng.xz / max(Ng.y, 0.08), wm.rg, useMap);
  float conc = wm.a * inMap;
  float sunVis = mix(1.0, wm.b, inMap);
  vec3 Nm = normalize(vec3(-S.x, 1.0, -S.y));
  float slope = 1.0 - Nm.y;

  // ---- noise at three scales (plus one along-shore lookup) --------------------------------------
  vec4 nMac = texture2D(uNoise, xz * (1.0 / 530.0) + 0.37);
  vec4 nMid = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * xz * (1.0 / 67.0));
  vec4 nFin = texture2D(uNoise, xz * (1.0 / 7.3) + 0.11);
  vec4 nSh = texture2D(uNoise, vec2(P.z / 47.0, P.z / 433.0 + 0.5));
  vec4 nClu = texture2D(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * xz * (1.0 / 23.0) + 0.19);
  float nShore = nSh.r * 0.65 + 0.35 * texture2D(uNoise, vec2(P.z / 11.0 + 0.3, 0.77)).g;   // swash lobes along the shore

  // feature hills: the lighthouse headland and the two capes are bare, weathered rock on their flanks
  vec2 hd1 = (xz - vec2(-178.0, 762.0)) / 84.0, hd2 = (xz - vec2(-150.0, 720.0)) / 60.0;
  vec2 hd3 = (xz - vec2(-70.0, -760.0)) / 250.0, hd4 = (xz - vec2(-40.0, 1900.0)) / 310.0;
  float headW = max(max(exp(-dot(hd1, hd1) * 1.15), exp(-dot(hd2, hd2) * 1.15)), 0.75 * max(exp(-dot(hd3, hd3) * 1.3), exp(-dot(hd4, hd4) * 1.3)));
  headW *= smoothstep(0.6, 2.2, h);

  // ---- detail relief ---------------------------------------------------------------------------
  vec2 W = BL_WIND_DIR, Wp = vec2(-BL_WIND_DIR.y, BL_WIND_DIR.x);
  vec2 wuv = vec2(dot(xz, W), dot(xz, Wp));
  vec4 rp1 = texture2D(uSand, wuv / 1.45);                    // ~13 cm wind ripples
  vec4 rp2 = texture2D(uSand, wuv / 10.5 + 0.31);             // ~1 m bedforms
  vec4 g1 = texture2D(uGround, xz / 3.9);
  // the small tiles repeat visibly on a far hillside (anisotropic filtering keeps them alive): let them go
  float farMix = smoothstep(55.0, 200.0, dist);
  g1.b = mix(g1.b, 0.5, farMix);
  nFin = mix(nFin, nClu.gbar, farMix);
  nClu = mix(nClu, nMid.barg, smoothstep(160.0, 520.0, dist));
  nMid = mix(nMid, nMac.gbar, smoothstep(500.0, 1500.0, dist));
  vec4 g2 = texture2D(uGround, xz.yx / 0.87 + 0.43);

  // ---- land cover weights ---------------------------------------------------------------------
  // sand: the beach face and the dune belt, thinning out inland and with height
  float sandEdge = shore + (nMid.r - 0.5) * 46.0 + (nMac.g - 0.5) * 70.0;
  float sandW = (1.0 - smoothstep(88.0, 150.0, sandEdge)) * (1.0 - smoothstep(8.0, 15.0, h + nMid.g * 4.0));
  sandW *= 1.0 - smoothstep(0.10, 0.45, headW);                // the headland is rock and thin soil, not dune
  // dry grass on the dunes: starts behind the berm, patchy, prefers hollows and lee sides
  float vegStart = smoothstep(38.0, 70.0, shore + (nMid.b - 0.5) * 34.0);
  // (broad, soft patches: the ground only hints at where the marram grass stands, the plants do the rest)
  float patchy = nMid.r * 0.45 + nMid.a * 0.20 + nMac.b * 0.20 + nFin.g * 0.15 + conc * 0.25;
  float duneVeg = vegStart * smoothstep(0.34, 0.70, patchy + 0.25 * smoothstep(60.0, 130.0, shore));
  float hill = smoothstep(12.0, 34.0, h);
  // bedrock: steep faces everywhere, limestone ribs breaking through the scrub on the hills, most of the headland
  // (the edge of an outcrop follows the blocks and cracks of the rock itself, so it is never a soft blot)
  BlRock rk = blRock(P, Nm, nMid.r);
  rk.hgt = mix(rk.hgt, 0.45, smoothstep(60.0, 260.0, dist));   // (its 5.5 m tile would dot a far hillside)
  float rockN = slope + (nFin.b - 0.5) * 0.10 + (nMid.b - 0.5) * 0.09 - conc * 0.05 + (rk.hgt - 0.45) * 0.12;
  float rockEdge = mix(0.14, 0.035, max(headW, hill * 0.5));
  float rockW = smoothstep(0.19 - rockEdge * 0.5, 0.19 + rockEdge * 0.5, rockN + hill * 0.05 * nMac.b + headW * (0.05 + 0.24 * nMid.g));
  rockW *= smoothstep(6.0, 24.0, track);                      // earthworks are soil, not bedrock
  rockW *= 1.0 - smoothstep(0.0, 0.06, inlet);                // the lagoon banks are mud and sand
  // water's edge
  float reach = 0.20 + 0.30 * nShore;                         // how high the last waves ran (m above sea level)
  float film = 1.0 - smoothstep(reach - 0.20, reach + 0.02, h);   // standing film of water: a mirror
  float sheen = 1.0 - smoothstep(reach, reach + 0.20 + 0.22 * nFin.r, h);   // just drained: glossy, not yet a mirror
  float damp = 1.0 - smoothstep(reach + 0.25, reach + 0.60 + 0.35 * nMid.a, h);
  float mudW = smoothstep(0.02, 0.30, inlet) * (1.0 - smoothstep(0.30, 1.05, h + nFin.r * 0.5));
  // salt-marsh fringe and damp earth above the mud of the lagoon and the inlet
  float marsh = smoothstep(0.0, 0.10, inlet) * (1.0 - smoothstep(1.0, 2.6, h + nMid.r * 0.8)) * (1.0 - mudW);
  float under = smoothstep(0.0, -0.6, h);

  // ---- albedo ---------------------------------------------------------------------------------
  // macro variation over hundreds of metres (brightness and hue), so no two stretches look alike
  float macro = nMac.r * 0.6 + nMid.g * 0.4;
  vec3 sand = mix(BL_SAND, BL_SAND_PALE, smoothstep(0.30, 0.75, nMid.g) * 0.55 + 0.35 * vegStart);
  sand *= 0.90 + 0.20 * nFin.a;
  sand *= mix(vec3(1.0), vec3(0.84, 0.78, 0.70), smoothstep(0.45, 0.80, nMac.r) * 0.8);
  sand *= mix(vec3(1.0), vec3(1.06, 0.97, 0.86), smoothstep(0.55, 0.85, nMac.b));        // iron-stained stretches
  sand *= 0.93 + 0.14 * rp2.b;                                 // darker troughs of the bedforms
  sand *= 1.0 - 0.16 * smoothstep(0.1, 0.8, conc) * vegStart;  // damp, shaded dune slacks

  // meadow behind the dunes: straw-coloured dry grass, olive scrub in the hollows, patches of red-brown earth
  float scrub = smoothstep(0.36, 0.68, nMid.r * 0.45 + nMac.b * 0.30 + nFin.g * 0.25 + conc * 0.4);
  vec3 veg = mix(BL_STRAW * (0.80 + 0.45 * nMac.g), BL_OLIVE * (0.85 + 0.5 * nFin.a), scrub);
  veg = mix(veg, BL_EARTH * (0.8 + 0.5 * nMac.r), smoothstep(0.56, 0.80, nFin.r * 0.50 + nMid.b * 0.50) * 0.80);
  // hills: dark maquis (clumps of bushes a few metres across) with straw clearings and bare earth
  float clump = smoothstep(0.26, 0.62, nClu.r * 0.45 + nFin.r * 0.30 + nMid.a * 0.25 + conc * 0.15 - (macro - 0.5) * 0.35);
  vec3 maquis = mix(BL_STRAW * 0.72, BL_OLIVE * mix(0.55, 1.05, nFin.g), clump);
  maquis = mix(maquis, BL_EARTH * 0.9, smoothstep(0.62, 0.84, nMid.b * 0.55 + nMac.g * 0.45) * 0.6);
  veg = mix(veg, maquis, max(hill, headW) * 0.92);
  veg *= 0.78 + 0.40 * g1.b;
  veg *= mix(vec3(0.82, 0.86, 0.90), vec3(1.14, 1.06, 0.92), macro);

  vec3 col = mix(veg, sand, sandW);
  vec3 litter = mix(sand * 0.66, mix(BL_STRAW, BL_OLIVE, 0.2 + 0.4 * nFin.r), 0.45 + 0.3 * nFin.a) * (0.8 + 0.3 * g1.b);
  col = mix(col, litter, sandW * duneVeg * 0.8);

  // wrack line: seaweed crumbs, shells and pebbles left at the high-water mark, and a fainter older one
  // (a string of small dark pieces, not a stain: the band only decides where the debris of the textures shows)
  float wrackH = reach + 0.80 + 0.12 * (nFin.g - 0.5);
  float wrack = exp(-pow((h - wrackH) / 0.045, 2.0)) + 0.6 * exp(-pow((h - wrackH - 0.50) / 0.07, 2.0));
  float crumbs = smoothstep(0.50, 0.66, g2.b * 0.55 + nFin.a * 0.45) * smoothstep(0.30, 0.55, nFin.r) + g1.a + g2.a;
  wrack = clamp(wrack * crumbs, 0.0, 1.0) * sandW * (1.0 - inlet);
  col = mix(col, mix(vec3(0.075, 0.058, 0.040), vec3(0.50, 0.46, 0.40), g2.a * step(0.55, nFin.a)), wrack * 0.9);
  float pebbles = g2.a * sandW * smoothstep(0.55, 0.75, nMid.b * 0.6 + nFin.r * 0.4) * (1.0 - film);
  col = mix(col, mix(vec3(0.30, 0.27, 0.24), vec3(0.62, 0.58, 0.52), nFin.a), pebbles);

  // rock
  // scree and lichen: the rock is not one clean sheet
  rk.albedo *= mix(vec3(1.0), vec3(0.80, 0.82, 0.70), smoothstep(0.5, 0.8, nFin.g) * 0.5);
  // soil and low scrub hold on in the joints and on the ledges of gently sloping rock
  float ledge = (1.0 - smoothstep(0.10, 0.30, slope)) * smoothstep(0.50, 0.30, rk.hgt + (nFin.r - 0.5) * 0.3);
  rk.albedo = mix(rk.albedo, veg * 0.9, ledge * 0.8);
  rk.albedo *= 1.0 - 0.22 * headW;
  col = mix(col, rk.albedo, rockW);

  // railway formation and its shoulders: compacted grey-brown gravel, then bare soil with spilled stones
  float bed = 1.0 - smoothstep(3.2, 4.8, track + (nFin.a - 0.5) * 1.2);
  float bank = (1.0 - smoothstep(4.5, 14.0, track + (nFin.r - 0.5) * 5.0)) * (1.0 - bed);
  vec3 gravel = BL_GRAVEL * (0.65 + 0.7 * g2.b) * mix(vec3(1.0), vec3(1.12, 0.96, 0.80), nFin.g);
  // (the embankment sides: stony fill, dry grass taking hold in patches, rain rills running down the slope)
  vec3 fill = mix(vec3(0.165, 0.118, 0.080), BL_GRAVEL * vec3(1.04, 0.98, 0.88), smoothstep(0.30, 0.70, nFin.g)) * (0.75 + 0.5 * g1.b);
  fill = mix(fill, mix(BL_STRAW * 0.8, BL_OLIVE, 0.25 + 0.35 * nFin.a) * (0.7 + 0.5 * g1.b), smoothstep(0.30, 0.70, nClu.g * 0.6 + nMid.a * 0.4) * 0.8);
  col = mix(col, fill, bank * 0.85);
  col = mix(col, gravel, max(bed, bank * max(g2.a, g1.a) * 0.9));
  // station forecourt: pale compacted gravel
  col = mix(col, vec3(0.36, 0.33, 0.29) * (0.80 + 0.35 * g2.b) * (0.9 + 0.2 * nFin.r), pad);

  // lagoon: salt marsh (dull green and rust-red glasswort on dark damp earth), then mud flats, then the bed
  vec3 marshCol = mix(vec3(0.105, 0.085, 0.060), mix(vec3(0.060, 0.085, 0.035), vec3(0.105, 0.066, 0.042), smoothstep(0.50, 0.75, nClu.b)),
                      smoothstep(0.35, 0.6, nFin.r * 0.6 + g1.b * 0.4));
  col = mix(col, marshCol * (0.8 + 0.4 * g1.b), marsh * 0.8);
  // steep banks are cut into layered sediment: level beds of clay, sand and shell grit, crumbling
  float bankCut = smoothstep(0.0, 0.06, inlet) * smoothstep(0.07, 0.20, slope) * smoothstep(-0.3, 0.3, h);
  float beds = texture2D(uNoise, vec2(0.37 + nMid.r * 0.02, h * 0.23 + (nFin.g - 0.5) * 0.03)).r;
  vec3 sediment = mix(vec3(0.105, 0.082, 0.060), vec3(0.300, 0.235, 0.160), smoothstep(0.25, 0.75, beds)) * (0.55 + 0.6 * rk.hgt);
  col = mix(col, sediment, bankCut * 0.85);
  vec3 mud = BL_MUD * (0.75 + 0.5 * nFin.g) * mix(vec3(1.0), vec3(0.80, 0.92, 0.84), nMid.g);
  // tide lines on the banks: a dark wet foot, an algae band, a pale salt crust where the highest tides dry out
  float hb = h + (nFin.r - 0.5) * 0.16;
  mud = mix(mud, vec3(0.052, 0.066, 0.034), smoothstep(0.10, 0.28, hb) * (1.0 - smoothstep(0.42, 0.60, hb)) * 0.7);
  mud = mix(mud, vec3(0.30, 0.27, 0.22), smoothstep(0.62, 0.80, hb) * 0.55 * smoothstep(0.35, 0.6, nFin.a));
  col = mix(col, mud, mudW);
  float weed = smoothstep(0.52, 0.70, nMid.r * 0.6 + nMac.g * 0.4) * smoothstep(-1.2, -4.0, h);
  col = mix(col, vec3(0.030, 0.045, 0.030), weed * 0.85);

  // wetness darkens and saturates
  float wet = max(max(damp, mudW * 0.8), marsh * 0.5) * (1.0 - rockW);
  col *= mix(vec3(1.0), vec3(0.46, 0.42, 0.38), wet);
  col *= 1.0 - 0.18 * film * (1.0 - rockW);

  // ---- roughness -------------------------------------------------------------------------------
  float rough = mix(0.96, 0.90, sandW);
  rough = mix(rough, rk.rough, rockW);
  rough = mix(rough, 0.66, wet * 0.7);
  rough = mix(rough, 0.26 + 0.22 * nFin.a, sheen * sandW * (1.0 - rockW));
  // tidal channels and puddles on the mud flats hold water; the rest of the mud is only slick
  float mudGloss = mudW * mix(0.45, 1.0, smoothstep(0.45, 0.62, nFin.b * 0.5 + nMid.r * 0.5));
  float gloss = max(film * (1.0 - rockW * 0.6), mudGloss * (1.0 - smoothstep(0.0, 0.75, h)));
  rough = mix(rough, 0.06 + 0.10 * nFin.a, gloss);

  // ---- normal ---------------------------------------------------------------------------------
  float sandN = sandW * (1.0 - rockW) * (1.0 - mudW);
  float flat_ = 1.0 - 0.93 * gloss;                            // the water film levels everything
  float rippleAmt = sandN * (0.35 + 0.65 * vegStart) * (1.0 - 0.6 * duneVeg);
  // micro relief fades with distance: far away it only aliases, and the macro slope carries the light
  float fadeA = 1.0 - smoothstep(9.0, 38.0, dist), fadeB = 1.0 - smoothstep(28.0, 110.0, dist);
  vec2 rs = (rp1.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.sand)} * 0.016 / 1.45) * fadeA + (rp2.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.sand)} * 0.038 / 10.5) * fadeB;
  vec2 dS = (rs.x * W + rs.y * Wp) * rippleAmt;
  float lumpAmt = mix(1.0, 0.55, sandN) * (1.0 - rockW);
  // trodden, pocked stretches come and go (this also hides the 3.9 m repeat of the footprints)
  float trod = mix(0.22, 1.0, smoothstep(0.35, 0.70, nClu.b * 0.6 + nMid.r * 0.4));
  dS += ((g1.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.bump)} * 0.10 / 3.9) * fadeB * trod + (g2.gr * 2.0 - 1.0) * (${f(SLOPE_RANGE.bump)} * 0.030 / 0.87) * fadeA) * lumpAmt;
  dS *= flat_;
  vec3 N = vec3(-(S.x + dS.x), 1.0, -(S.y + dS.y));
  N = normalize(normalize(N) + rk.bump * max(rockW, bankCut * 0.55));

  // ---- occlusion --------------------------------------------------------------------------------
  float ao = 1.0 - 0.30 * smoothstep(0.0, 0.9, conc);
  ao *= mix(1.0, 0.70 + 0.30 * rk.cavity, rockW);
  ao *= mix(1.0, 0.82 + 0.18 * g1.b, lumpAmt * flat_ * trod);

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
