// Léman: the ground material. Same construction as the coast's (terrain/material.js: one MeshStandardMaterial
// whose albedo / roughness / normal / occlusion come from a procedural fragment function), another landscape:
// lush early-summer meadows in a patchwork of fields, vineyard parcels (rows at world.cover()'s direction and
// spacing, soil or grass between them, melting into a soft texture with distance), dry-stone terrace risers,
// forest floor, the ground of towns, station forecourts (Lausanne setts, Genève slabs), ballast and yards, a
// narrow pebble shore, reed mud at the river mouth, quay stone. No sand, no tide.
import { SLOPE_RANGE } from '../maps.js';
import { terrainShaderCommon } from '../material.js';
import { PARCEL } from './params.js';
import { urbanShader, trackXTexture } from './urban.js';

export const AIR_HAZE = { start: 1400, k: 0.00007 };
export const GROUND_AMBIENT_LIFT = 2.3;
const f = (n) => { const s = Number(n).toFixed(6); return s.includes('.') ? s : s + '.0'; };

export function createLemanGroundMaterial({ THREE, GLSL, uniforms, worldMap, hf, detail, quality, world, parcels }) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  material.name = 'terrain-ground-leman';
  const lean = quality.level === 0;

  const parcelTex = new THREE.DataTexture(parcels, PARCEL.GRID, PARCEL.GRID, THREE.RGBAFormat, THREE.FloatType);
  parcelTex.colorSpace = THREE.NoColorSpace;
  parcelTex.magFilter = parcelTex.minFilter = THREE.NearestFilter;
  parcelTex.wrapS = parcelTex.wrapT = THREE.RepeatWrapping;
  parcelTex.generateMipmaps = false;
  parcelTex.needsUpdate = true;

  const rowSpacing = world.cover(-120, 600, {}).rowSpacing || 2.0;
  const U = {
    uWorldMap: { value: worldMap.texture },
    uWorldMapXf: { value: new THREE.Vector4(hf.uvScale.x, hf.uvScale.y, hf.uvOffset.x, hf.uvOffset.y) },
    uNoise: { value: detail.noise },
    uSand: { value: detail.sand },
    uGround: { value: detail.ground },
    uRock: { value: detail.rock },
    uParcel: { value: parcelTex },
    uTrackX: { value: trackXTexture(THREE, world) },
    uTime: uniforms.uTime,
  };
  material.userData.uniforms = U;
  material.userData.parcelTexture = parcelTex;

  const pars = /* glsl */`
${terrainShaderCommon(GLSL)}
uniform sampler2D uParcel;       // per vineyard parcel: R planted, GB row direction (x, z), A random
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec4 vTMask;
varying vec4 vTCover;

// linear albedos (a summer evening: saturated but dark greens, pale stony soil, warm stone)
const vec3 LM_GRASS       = vec3(0.046, 0.104, 0.022);
const vec3 LM_GRASS_LIGHT = vec3(0.110, 0.168, 0.040);
const vec3 LM_HAY         = vec3(0.200, 0.195, 0.070);
const vec3 LM_CROP        = vec3(0.330, 0.255, 0.105);
const vec3 LM_SOIL        = vec3(0.205, 0.150, 0.100);
const vec3 LM_STONE       = vec3(0.420, 0.355, 0.270);
const vec3 LM_ASPHALT     = vec3(0.082, 0.080, 0.080);
const vec3 LM_PAVING      = vec3(0.215, 0.200, 0.180);

${urbanShader(world)}
struct BlGround { vec3 albedo; float rough; vec3 N; float ao; float sun; vec3 amb; };

BlGround blGround(vec3 P, vec3 Ng, vec4 mask, vec4 cov) {
  float h = P.y, shore = mask.x, track = mask.y, inlet = mask.z, pad = mask.w;
  float urban = cov.x, vineEnv = cov.y, forest = cov.z, quay = cov.w;
  vec2 xz = P.xz;
  float dist = distance(cameraPosition, P);

  // ---- baked world map: per-pixel slope, terrain shadow, concavity ---------------------------
  vec2 muv = xz * uWorldMapXf.xy + uWorldMapXf.zw;
  vec4 wm = texture2D(uWorldMap, muv);
  vec2 mEdge = min(muv, 1.0 - muv);
  float inMap = smoothstep(0.0, 0.012, min(mEdge.x, mEdge.y));
  float useMap = inMap * smoothstep(12.0, 26.0, track);
  vec2 S = mix(-Ng.xz / max(Ng.y, 0.08), wm.rg, useMap);
  float conc = wm.a * inMap;
  float sunVis = mix(1.0, wm.b, inMap);
  vec3 Nm = normalize(vec3(-S.x, 1.0, -S.y));
  float slopeM = length(S);

  // ---- noise ------------------------------------------------------------------------------------
  vec4 nMac = texture2D(uNoise, xz * (1.0 / 530.0) + 0.37);
  vec4 nMid = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * xz * (1.0 / 67.0));
  vec4 nFin = texture2D(uNoise, xz * (1.0 / 7.3) + 0.11);
  vec4 nClu = texture2D(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * xz * (1.0 / 23.0) + 0.19);
  vec4 g1 = texture2D(uGround, xz / 3.9);
  vec4 g2 = texture2D(uGround, xz.yx / 0.87 + 0.43);
  float farMix = smoothstep(55.0, 200.0, dist);
  g1.b = mix(g1.b, 0.5, farMix);
  g2 = mix(g2, vec4(0.5, 0.5, 0.5, 0.12), smoothstep(25.0, 90.0, dist));
  nFin = mix(nFin, nClu.gbar, farMix);
  nClu = mix(nClu, nMid.barg, smoothstep(160.0, 520.0, dist));
  nMid = mix(nMid, nMac.gbar, smoothstep(500.0, 1500.0, dist));
  float macro = nMac.r * 0.6 + nMid.g * 0.4;

  // ---- the parcel grid of world.cover() ---------------------------------------------------------
  float pcz = floor(P.z / ${f(PARCEL.Z)});
  float psx = P.x + ${f(PARCEL.SHIFT)} * mod(pcz, 2.0);
  float pcx = floor(psx / ${f(PARCEL.X)});
  vec2 pl = vec2(psx - pcx * ${f(PARCEL.X)}, P.z - pcz * ${f(PARCEL.Z)});
  float edge = min(min(pl.x, ${f(PARCEL.X)} - pl.x), min(pl.y, ${f(PARCEL.Z)} - pl.y));
  vec4 pc = texture2D(uParcel, (vec2(pcx, pcz) + vec2(${f(PARCEL.OX + 0.5)}, ${f(PARCEL.OZ + 0.5)})) / ${f(PARCEL.GRID)});
  float rowV = dot(xz, vec2(-pc.b, pc.g)) / ${f(rowSpacing)};       // vine rows stand on the integer lines of rowV
  float rowFw = fwidth(rowV);

  // ---- meadow: a patchwork of pasture, hay meadows (some just mown) and the odd ripening cereal field ----
  vec3 grass = mix(LM_GRASS, LM_GRASS_LIGHT, smoothstep(0.25, 0.75, nMid.r * 0.5 + nClu.g * 0.25 + nFin.a * 0.25));
  grass = mix(grass, LM_GRASS * vec3(0.80, 0.86, 0.9), smoothstep(0.55, 0.8, nClu.b * 0.6 + conc * 0.6) * 0.6);   // rank, damp hollows
  float fieldEdge = smoothstep(0.6, 2.4, edge + (nFin.r - 0.5) * 1.4);
  float gentle = (1.0 - smoothstep(0.10, 0.17, slopeM)) * fieldEdge;
  float hayW = smoothstep(0.50, 0.53, pc.a) * (1.0 - smoothstep(0.80, 0.83, pc.a)) * gentle;
  float cropW = smoothstep(0.88, 0.91, pc.a) * gentle * (1.0 - smoothstep(0.02, 0.2, vineEnv));
  float swath = 0.5 + 0.5 * sin(rowV * 1.9) ;                                    // mowing lines
  swath = mix(swath, 0.5, smoothstep(0.25, 0.9, rowFw * 0.6));
  grass = mix(grass, LM_HAY * (0.86 + 0.28 * swath) * (0.9 + 0.2 * fract(pc.a * 9.7)), hayW * 0.85);
  grass = mix(grass, LM_CROP * (0.85 + 0.3 * nFin.a) * (0.93 + 0.14 * swath), cropW * 0.92);
  grass *= 0.80 + 0.40 * g1.b;
  grass *= 0.90 + 0.20 * g2.b;                                                   // the sward's fine grain
  grass *= mix(vec3(0.84, 0.92, 0.96), vec3(1.08, 1.06, 0.90), macro);
  vec3 col = grass;

  // ---- woods: leaf litter under the trees, a closed canopy from afar ------------------------------
  vec3 litter = mix(vec3(0.062, 0.046, 0.026), vec3(0.030, 0.046, 0.018), smoothstep(0.3, 0.7, nClu.r * 0.6 + nFin.g * 0.4)) * (0.7 + 0.6 * g1.b);
  vec3 canopy = mix(vec3(0.016, 0.036, 0.014), vec3(0.040, 0.066, 0.020), nClu.g) * (0.65 + 0.7 * nMid.b);
  col = mix(col, mix(litter, canopy, smoothstep(140.0, 480.0, dist)), forest);

  // ---- steep banks: dry-stone terrace walls in the vines, bluffs, cuttings -------------------------
  BlRock rk = blRock(vec3(P.x, P.y + 1.0, P.z), Nm, nMid.r);   // (+1 m: a lake has no tidal zone, only a wet foot)
  rk.hgt = mix(rk.hgt, 0.45, smoothstep(60.0, 260.0, dist));
  float stoneW = smoothstep(0.185, 0.25, slopeM + (nFin.b - 0.5) * 0.04 + (rk.hgt - 0.45) * 0.03);
  float steepW = stoneW * smoothstep(0.5, 1.4, h) * inMap;
  // dressed stone only where people built it: the vineyard terraces, and retaining walls in the towns
  stoneW *= smoothstep(9.0, 22.0, track) * smoothstep(0.5, 1.4, h) * (1.0 - 0.85 * forest) * inMap * max(smoothstep(0.05, 0.4, vineEnv), urban * 0.85);
  // every other steep bank (the river gully, cuttings, bluffs): rank grass, brambles and scrub
  vec3 scrub = mix(LM_GRASS * vec3(0.75, 0.70, 0.8), vec3(0.030, 0.050, 0.016), smoothstep(0.35, 0.65, nClu.r * 0.5 + nFin.g * 0.5)) * (0.7 + 0.6 * g1.b);
  col = mix(col, scrub, steepW * (1.0 - stoneW) * (1.0 - forest) * 0.85);
  float course = texture2D(uNoise, vec2(dot(xz, vec2(0.21, 0.17)), P.y * 1.7)).a;
  vec3 stone = LM_STONE * (0.50 + 0.62 * rk.hgt) * (0.86 + 0.28 * course);
  stone *= mix(vec3(1.0), vec3(0.78, 0.86, 0.70), smoothstep(0.5, 0.8, nFin.g) * 0.55);          // moss and lichen
  stone = mix(stone, grass * 0.9, smoothstep(0.55, 0.75, nClu.r * 0.6 + nFin.r * 0.4) * 0.45);    // ivy, tufts in the joints

  // ---- vineyards ---------------------------------------------------------------------------------
  float planted = vineEnv * step(0.5, pc.r) * (1.0 - stoneW);
  float vine = planted * smoothstep(1.2, 3.0, edge);
  // farm tracks between the parcels: two wheel ruts of pale stony earth, grass in the middle
  float path = planted * (1.0 - smoothstep(1.3, 2.1, edge + (nFin.r - 0.5) * 0.5));
  float fr = abs(fract(rowV) - 0.5) * 2.0;                            // 1 on a row, 0 half way between two rows
  float row = smoothstep(0.50 - rowFw * 1.5, 0.50 + rowFw * 1.5, fr + (nFin.a - 0.5) * 0.16);
  row = mix(row, 0.55, smoothstep(0.28, 0.80, rowFw));                // far away: a soft, even texture
  vec3 soil = LM_SOIL * (0.72 + 0.56 * g2.b) * mix(vec3(0.92, 0.96, 1.0), vec3(1.12, 1.0, 0.84), nFin.g);
  soil = mix(soil, vec3(0.43, 0.39, 0.33), g2.a * 0.65);              // stones of the moraine
  float grassed = step(0.42, fract(pc.a * 7.31));                     // most growers keep grass between the rows
  vec3 inter = mix(soil, grass * vec3(0.95, 0.92, 0.78), grassed * (0.55 + 0.4 * nClu.r));
  vec3 leaf = mix(vec3(0.022, 0.095, 0.010), vec3(0.066, 0.165, 0.018), fract(pc.a * 3.7)) * (0.78 + 0.44 * nFin.a);
  leaf *= mix(vec3(0.90, 0.96, 1.0), vec3(1.12, 1.05, 0.88), nMid.r);
  col = mix(col, mix(inter, leaf, row), vine);
  col = mix(col, soil * 1.15, path * (0.55 + 0.45 * smoothstep(0.35, 0.6, nFin.g)));
  // between the rows the ground lies in the vines' long shadow, the more so the more the rows cross the light
  float across = abs(pc.g * BL_SUN_DIR.z - pc.b * BL_SUN_DIR.x) / length(BL_SUN_DIR.xz);
  float rowShade = vine * (1.0 - row) * smoothstep(0.08, 0.45, across);
  col = mix(col, stone, stoneW);

  // ---- towns: a street plan tied to world position (urban.js); the buildings stand on this ----------
  float fwU = clamp(max(length(dFdx(xz)), length(dFdy(xz))), 0.03, 60.0);
  float urbanW = smoothstep(0.10, 0.40, urban);
  float lawn = 0.0;
  if (urbanW > 0.001) {
    LmUrban ub = lmUrban(xz, fwU);
    float fineU = 1.0 - smoothstep(0.10, 0.45, fwU);                                    // close enough to see grain
    vec3 asphalt = LM_ASPHALT * (0.84 + 0.36 * g2.b) * (0.90 + 0.22 * nClu.g);
    asphalt = mix(asphalt, asphalt * 1.55, smoothstep(0.60, 0.72, nFin.b) * 0.35);       // patches, worn lanes
    vec2 slab = xz / vec2(0.9, 0.6);
    vec2 slabF = abs(fract(slab) - 0.5);
    float joint = smoothstep(0.42, 0.48, max(slabF.x, slabF.y)) * (1.0 - smoothstep(0.15, 0.5, fwU / 0.6));
    vec3 paving = LM_PAVING * (0.86 + 0.24 * nFin.a) * (1.0 - 0.35 * joint) * mix(vec3(0.96), vec3(1.06, 0.99, 0.90), nClu.b);
    vec2 sS = xz / vec2(0.22, 0.14); sS.x += 0.5 * floor(sS.y);
    vec2 fS = abs(fract(sS) - 0.5);
    float aaS = 1.0 - smoothstep(0.12, 0.45, fwU / 0.14);
    vec3 setts = vec3(0.205, 0.180, 0.150) * (0.80 + 0.36 * mix(0.5, blHash12(floor(sS)), aaS)) * (0.90 + 0.2 * nFin.r);
    setts *= 1.0 - 0.40 * smoothstep(0.36, 0.47, max(fS.x, fS.y)) * aaS;
    vec3 hoggin = vec3(0.330, 0.285, 0.215) * (0.78 + 0.40 * g2.b) * (0.92 + 0.16 * nFin.g);
    hoggin = mix(hoggin, vec3(0.42, 0.39, 0.33), g2.a * 0.4 * fineU);
    vec3 turf = mix(LM_GRASS, LM_GRASS_LIGHT, 0.42 + 0.36 * ub.tone) * vec3(1.0, 1.04, 0.92);
    turf *= (0.86 + 0.28 * g1.b) * (0.92 + 0.16 * g2.b) * (0.93 + 0.14 * nFin.a);
    turf *= 1.0 + 0.07 * sin(dot(xz, vec2(5.2, 2.3))) * (1.0 - smoothstep(0.15, 0.6, fwU)); // mowing stripes
    vec3 bedSoil = vec3(0.105, 0.075, 0.050) * (0.75 + 0.5 * g2.b);
    vec3 hedgeC = mix(vec3(0.020, 0.052, 0.018), vec3(0.036, 0.078, 0.024), nFin.g) * (0.75 + 0.5 * g2.b);
    vec3 kerb = vec3(0.330, 0.320, 0.300) * (0.85 + 0.3 * nFin.a);
    vec3 ucol = asphalt * (1.0 - ub.dark);
    ucol = mix(ucol, paving, ub.pave);
    ucol = mix(ucol, setts * (1.0 - ub.dark), ub.setts);
    ucol = mix(ucol, hoggin, ub.gravel);
    ucol = mix(ucol, turf, ub.lawn);
    ucol = mix(ucol, bedSoil, ub.soil);
    ucol = mix(ucol, hedgeC, ub.hedge);
    ucol = mix(ucol, kerb, ub.stone);
    ucol = mix(ucol, vec3(0.46, 0.45, 0.42), ub.paint);
    lawn = max(ub.lawn * (1.0 - ub.soil), ub.hedge);
    // railway land: within about 12 m of the line no paving at all, a rough verge and a gravel service path
    float railD = track + (nFin.r - 0.5) * 1.2;
    float railW = 1.0 - smoothstep(11.6, 12.6, railD);
    vec3 roughG = mix(LM_GRASS, LM_GRASS_LIGHT, smoothstep(0.25, 0.75, nMid.r * 0.4 + nClu.g * 0.3 + nFin.a * 0.3)) * vec3(1.06, 1.0, 0.82);
    roughG *= (0.78 + 0.44 * g1.b) * (0.90 + 0.2 * g2.b);
    float pathW = smoothstep(9.2, 9.7, railD) * (1.0 - smoothstep(11.3, 11.8, railD));
    float scuff = smoothstep(0.50, 0.72, nClu.r * 0.55 + nFin.g * 0.45) * 0.55;
    vec3 vergeU = mix(roughG, hoggin * 0.92, max(pathW * 0.9, scuff * (1.0 - pathW)));
    ucol = mix(ucol, vergeU, railW);
    ucol = mix(ucol, kerb * 0.9, smoothstep(11.9, 12.1, railD) * (1.0 - smoothstep(12.25, 12.45, railD)) * (1.0 - smoothstep(0.1, 0.5, fwU)) * 0.8);
    lawn = mix(lawn, (1.0 - pathW) * (1.0 - scuff), railW);
    ucol *= 0.93 + 0.14 * nMid.r;
    col = mix(col, ucol, urbanW * (1.0 - stoneW * 0.7));
  }
  lawn *= urbanW;
  urban = urbanW;

  // ---- railway: ballast bed and yards, then grassy shoulders with spilled stone -------------------
  float bed = 1.0 - smoothstep(2.9, 3.9, track + (nFin.a - 0.5) * 0.8);
  float bank = (1.0 - smoothstep(3.9, 11.0, track + (nFin.r - 0.5) * 4.0)) * (1.0 - bed);
  vec3 gravel = BL_GRAVEL * (0.62 + 0.7 * g2.b) * mix(vec3(0.94, 0.97, 1.02), vec3(1.14, 0.97, 0.80), nFin.g);
  vec3 verge = mix(grass * vec3(1.05, 0.98, 0.80), BL_GRAVEL * vec3(1.0, 0.95, 0.86) * (0.7 + 0.5 * g1.b), smoothstep(0.45, 0.75, nClu.g * 0.6 + nFin.r * 0.4) * 0.7 * (1.0 - smoothstep(4.6, 7.4, track)));
  col = mix(col, verge, bank * 0.8 * (1.0 - urban * 0.5));
  col = mix(col, gravel, max(bed, bank * max(g2.a, g1.a) * 0.8));

  // ---- station forecourts: Lausanne warm setts, Genève a checker of pale slabs ----------------------
  float isB = step(${f(world.stationSplitZ ?? 675)}, P.z);
  vec2 sA = xz / vec2(0.24, 0.15); sA.x += 0.5 * floor(sA.y);
  vec2 fA = abs(fract(sA) - 0.5);
  float aaA = 1.0 - smoothstep(0.12, 0.45, fwidth(sA.y));
  vec3 padA = vec3(0.345, 0.262, 0.185) * (0.80 + 0.36 * mix(0.5, blHash12(floor(sA)), aaA));
  padA *= 1.0 - 0.42 * smoothstep(0.36, 0.47, max(fA.x, fA.y)) * aaA;
  vec2 sB = xz / 1.2;
  vec2 fB = abs(fract(sB) - 0.5);
  float aaB = 1.0 - smoothstep(0.12, 0.45, fwidth(sB.y));
  float chk = mix(0.5, mod(floor(sB.x) + floor(sB.y), 2.0), aaB);
  vec3 padB = mix(vec3(0.325, 0.335, 0.300), vec3(0.395, 0.392, 0.345), chk);
  padB *= 1.0 - 0.38 * smoothstep(0.465, 0.492, max(fB.x, fB.y)) * aaB;
  vec3 padCol = mix(padA, padB, isB) * (0.84 + 0.30 * nFin.r) * (0.90 + 0.2 * nClu.g);
  col = mix(col, padCol, pad);

  // ---- quays: limestone slabs along the water, a pale coping stone on the edge ---------------------
  float quayW = smoothstep(0.42, 0.62, quay) * smoothstep(1.2, 1.7, h) * (1.0 - bed);
  vec2 sQ = xz / vec2(1.4, 0.7); sQ.y += 0.5 * floor(sQ.x);
  vec2 fQ = abs(fract(sQ) - 0.5);
  float aaQ = 1.0 - smoothstep(0.12, 0.45, fwidth(sQ.x));
  vec3 quayCol = vec3(0.385, 0.360, 0.315) * (0.82 + 0.3 * mix(0.5, blHash12(floor(sQ) + 7.0), aaQ)) * (0.88 + 0.24 * nFin.g);
  quayCol *= 1.0 - 0.40 * smoothstep(0.44, 0.49, max(fQ.x, fQ.y)) * aaQ;
  quayCol = mix(quayCol, vec3(0.50, 0.48, 0.43) * (0.85 + 0.3 * nFin.a), (1.0 - smoothstep(0.5, 0.9, shore)) * 0.8);
  col = mix(col, quayCol, quayW);
  // the wall itself (above and below the water): big dressed blocks, dark and green at the waterline
  float wallW = smoothstep(0.3, 0.5, quay) * (1.0 - smoothstep(1.3, 1.75, h)) * smoothstep(-5.0, -2.5, h);
  vec3 wall = vec3(0.34, 0.31, 0.26) * (0.55 + 0.6 * rk.hgt) * (0.85 + 0.3 * course);
  wall = mix(wall, vec3(0.045, 0.060, 0.035), (1.0 - smoothstep(0.05, 0.45, h + (nFin.r - 0.5) * 0.2)) * 0.85);
  col = mix(col, wall, wallW);

  // ---- natural shore: a narrow strip of rounded pebbles; reed mud at the river mouth and its pond ----
  float nat = 1.0 - smoothstep(0.25, 0.5, quay);
  float pebW = (1.0 - smoothstep(0.55, 1.05, h + (nFin.r - 0.5) * 0.35)) * nat * (1.0 - smoothstep(0.02, 0.3, inlet)) * (1.0 - bed);
  vec3 peb = mix(vec3(0.19, 0.18, 0.165), vec3(0.43, 0.41, 0.37), nFin.a) * (0.68 + 0.55 * g2.b);
  peb = mix(peb, vec3(0.52, 0.50, 0.46), g2.a * 0.55);
  peb = mix(peb, grass * 0.9, smoothstep(0.75, 1.0, h + nClu.r * 0.25) * 0.6);                    // the turf edge
  col = mix(col, peb, pebW);
  float mudW = smoothstep(0.02, 0.30, inlet) * (1.0 - smoothstep(0.30, 0.95, h + nFin.r * 0.4)) * (1.0 - bed);
  vec3 mud = vec3(0.078, 0.068, 0.046) * (0.75 + 0.5 * nFin.g);
  mud = mix(mud, vec3(0.045, 0.068, 0.028), smoothstep(0.42, 0.62, nClu.b) * 0.75);              // reed stubble, sedge
  col = mix(col, mud, mudW);
  float marsh = smoothstep(0.0, 0.10, inlet) * (1.0 - smoothstep(0.9, 2.2, h + nMid.r * 0.6)) * (1.0 - mudW) * (1.0 - bed);
  col = mix(col, mix(LM_GRASS * 0.8, vec3(0.085, 0.105, 0.030), nClu.g) * (0.8 + 0.4 * g1.b), marsh * 0.8);
  // the lake bed: pebbles, then pale silt (the shallows read turquoise through the water), dark in the deep
  float under = smoothstep(0.02, -0.45, h) * (1.0 - wallW);
  vec3 bedCol = mix(peb, vec3(0.30, 0.29, 0.22) * (0.78 + 0.34 * nMid.r), smoothstep(-0.3, -2.2, h));
  bedCol = mix(bedCol, vec3(0.030, 0.052, 0.034), smoothstep(0.50, 0.68, nMid.r * 0.6 + nMac.g * 0.4) * smoothstep(-1.0, -3.5, h) * 0.8);   // weed beds
  bedCol = mix(bedCol, vec3(0.022, 0.040, 0.042), smoothstep(-5.0, -15.0, h));
  col = mix(col, mix(bedCol, mud * 0.8, mudW), under);
  float wet = (1.0 - smoothstep(0.03, 0.20 + 0.10 * nFin.r, h)) * (1.0 - wallW);
  col *= mix(vec3(1.0), vec3(0.50, 0.48, 0.46), wet);

  // ---- roughness ---------------------------------------------------------------------------------
  float hard = max(max(pad, quayW), urban * 0.8 * (1.0 - lawn));
  float rough = mix(0.94, 0.84, hard);
  rough = mix(rough, rk.rough, max(stoneW, wallW));
  rough = mix(rough, 0.42, wet * 0.8);
  rough = mix(rough, 0.30, mudW * (1.0 - smoothstep(0.0, 0.5, h)) * 0.7);

  // ---- normal ------------------------------------------------------------------------------------
  float fadeA = 1.0 - smoothstep(9.0, 38.0, dist), fadeB = 1.0 - smoothstep(28.0, 110.0, dist);
  float lumpAmt = (1.0 - 0.8 * hard) * (1.0 - stoneW);
  vec2 dS = ((g1.rg * 2.0 - 1.0) * (${f(SLOPE_RANGE.bump)} * 0.045 / 3.9) * fadeB + (g2.gr * 2.0 - 1.0) * (${f(SLOPE_RANGE.bump)} * 0.030 / 0.87) * fadeA) * lumpAmt;
  vec3 N = vec3(-(S.x + dS.x), 1.0, -(S.y + dS.y));
  N = normalize(normalize(N) + rk.bump * max(stoneW, wallW) * 0.9);
  // grass, vines and tree crowns stand up into the low sun: they catch far more of it than the flat ground would
  float vegW = (1.0 - max(max(bed, pad), max(quayW, urban * 0.75 * (1.0 - lawn)))) * (1.0 - stoneW) * (1.0 - pebW) * (1.0 - mudW) * (1.0 - wallW) * smoothstep(0.2, 0.6, h);
  N = normalize(N + normalize(vec3(BL_SUN_DIR.x, 0.0, BL_SUN_DIR.z)) * ${lean ? '0.45' : '0.80'} * vegW * (1.0 - 0.6 * rowShade));   // (low tier: no shadow map, so nothing ever lies in the train's shadow: less)

  // ---- occlusion / sun -----------------------------------------------------------------------------
  float ao = 1.0 - 0.30 * smoothstep(0.0, 0.9, conc);
  ao *= mix(1.0, 0.70 + 0.30 * rk.cavity, max(stoneW, wallW));
  ao *= mix(1.0, 0.82 + 0.18 * g1.b, lumpAmt);
  ao *= 1.0 - 0.35 * rowShade;
  ao *= 1.0 - 0.30 * forest * (1.0 - smoothstep(140.0, 480.0, dist));

  BlGround g;
  g.albedo = col; g.rough = rough; g.N = N; g.ao = ao;
  g.sun = sunVis * (1.0 - 0.78 * rowShade);
  // standing plants gather sky light from all round (a flat Lambert ground under-counts it): shaded meadow,
  // vines and woods stay a readable cool green instead of sinking to black
  g.amb = mix(vec3(1.0), vec3(${f(GROUND_AMBIENT_LIFT * 0.86)}, ${f(GROUND_AMBIENT_LIFT)}, ${f(GROUND_AMBIENT_LIFT * 1.22)}), vegW);
  return g;
}
`;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aMask;
attribute vec4 aCover;
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec4 vTMask;
varying vec4 vTCover;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vTPos = (modelMatrix * vec4(position, 1.0)).xyz;
vTNrm = normal;
vTMask = aMask;
vTCover = aCover;`);

    const lights = THREE.ShaderChunk.lights_fragment_begin
      .split('RE_Direct( directLight, geometryPosition').join('directLight.color *= blG.sun;\n\t\tRE_Direct( directLight, geometryPosition');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define BL_ROUTE_LEMAN\n${lean ? '#define BL_TERRAIN_LEAN\n' : ''}${pars}`)
      .replace('#include <map_fragment>', `BlGround blG = blGround(vTPos, normalize(vTNrm), vTMask, vTCover);
diffuseColor.rgb = blG.albedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = blG.rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * blG.N);')
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= blG.ao * blG.amb;
reflectedLight.indirectSpecular *= mix(blG.ao, 1.0, 0.5);`)
      // the long distances across the lake: a thin uniform haze on top of the shared height fog (the panorama
      // mesh, which continues this ground, applies the same term: terrain/leman/panorama.js)
      .replace('#include <tonemapping_fragment>', `{
  float lmAir = 1.0 - exp(-max(distance(cameraPosition, vTPos) - ${f(AIR_HAZE.start)}, 0.0) * ${f(AIR_HAZE.k)});
  gl_FragColor.rgb = mix(gl_FragColor.rgb, blFogColor(vTPos - cameraPosition), lmAir);
}
#include <tonemapping_fragment>`);
  };
  material.customProgramCacheKey = () => `bl-terrain-ground-leman-${lean ? 'lean' : 'full'}`;
  return material;
}
