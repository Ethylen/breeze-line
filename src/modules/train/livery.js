// Liveries. The coast train ("Breeze Line", red) is the paint shader's built-in text and is not described here.
// A route may dress the same geometry differently through TRAIN.skin.livery (sRGB hex colours taken from the
// route theme): this file turns that descriptor into a GLSL livery block, the lettering strings and the decal
// layout. Geometry never changes.
//
// "Arc lémanique" (Léman route): a Swiss regional unit. White body with a warm grey shade low down, grey roof and
// skirt, red cab fronts with the black windscreen mask and a small white cross, red doors, continuous dark
// glazing band, red line along the cant rail, yellow first-class line above the windows, and the arcs that give
// the train its name: concentric blue bands rising from behind every door, with a large set near each cab.
const lin = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
};
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** Pixel-art pastel -> believable paint albedo: keep the hue, set saturation and linear luminance. */
function paint(hex, lum, sat = 1) {
  const c = lin(hex), l = lumOf(c);
  const s = c.map((v) => Math.max(0.004, l + (v - l) * sat));
  const k = lum / Math.max(lumOf(s), 1e-4);
  return s.map((v) => Math.min(0.9, v * k));
}
const v3 = (c) => `vec3(${c.map((v) => v.toFixed(4)).join(', ')})`;
const toHex = (c) => '#' + c.map((v) => { const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(Math.min(1, Math.max(0, s)) * 255).toString(16).padStart(2, '0'); }).join('');

/** Resolved livery for the current TRAIN.skin, or null for the built-in coast livery. */
export function resolveLivery(TRAIN) {
  const skin = TRAIN.skin, L = skin && skin.livery;
  if (!L) return null;
  const col = {
    body: paint(L.body || '#fffaf2', 0.585, 1.0),             // white paint must not clip in the low sun: <= 0.62
    shade: paint(L.bodyShade || '#dcd8de', 0.47, 0.8),
    red: paint(L.red || '#d3404c', 0.085, 1.24),
    redDark: paint(L.redDark || '#a02c46', 0.040, 1.0),
    roof: paint(L.roof || '#857d90', 0.235, 0.30),
    skirt: paint(L.skirt || '#77718a', 0.115, 0.40),
    band: paint(L.band || '#45344f', 0.0125, 0.35),
    arcLight: paint(L.arcLight || '#aed0ea', 0.40, 1.15),
    arc: paint(L.arc || '#6fa5d8', 0.205, 1.12),
    arcDark: paint(L.arcDark || '#3c66ad', 0.070, 1.05),
    first: paint(L.first || '#f6c84c', 0.47, 1.05),
  };
  const line = L.lineCode || skin.line || 'RE', dest = L.destination || skin.destination || '';
  const unit = skin.unitNumber || '523 042', digits = unit.replace(/\s+/g, ' ');
  return {
    id: skin.id || 'livery',
    col,
    firstClass: skin.firstClass || null,
    text: {
      ledFront: `${line}  ${dest}`, ledSide: `${line} ${dest}`, ledNumber: line,
      led: L.display || '#f9b24e',
      wordmark: L.wordmark || skin.wordmark || L.name,
      unit: digits,
      data: ['A', 'B', 'C'].map((s, i) => `RABe ${digits} ${s}   94 85 0 ${digits}-${(7 + i * 3) % 10}   ${i === 0 ? 'A' : 'B'}   ${skin.voltageLabel || ''}`),
      plate: [(L.name || 'Arc lémanique').toUpperCase(), `${digits}  ·  2026`, '4 × 500 kW   Vmax 160'],
    },
    ink: { word: toHex(col.arcDark.map((v) => v * 0.8)), dark: '#30333c', pale: '#e9e8e2', first: toHex(col.first),
      arcs: [toHex(col.arcLight), toHex(col.arc), toHex(col.arcDark)], red: toHex(col.red) },
    pars: lemanPars(col),
    block: LEMAN_BLOCK,
    // dust reads much darker on white paint than on red: a cleaner train, same grime pattern
    tune: (glsl) => glsl.replace('col = mix(col, dustCol, dirt * 0.80);', 'col = mix(col, dustCol, dirt * 0.50);'),
  };
}

const lemanPars = (c) => /* glsl */`
uniform vec4 uLivery;                 // first class z0, z1 (car-local), enabled, _
const vec3 LM_BODY  = ${v3(c.body)};
const vec3 LM_SHADE = ${v3(c.shade)};
const vec3 LM_RED   = ${v3(c.red)};
const vec3 LM_REDDK = ${v3(c.redDark)};
const vec3 LM_ROOF  = ${v3(c.roof)};
const vec3 LM_SKIRT = ${v3(c.skirt)};
const vec3 LM_BAND  = ${v3(c.band)};
const vec3 LM_ARC_L = ${v3(c.arcLight)};
const vec3 LM_ARC_M = ${v3(c.arc)};
const vec3 LM_ARC_D = ${v3(c.arcDark)};
const vec3 LM_FIRST = ${v3(c.first)};
float lmBand(float v, float a, float b) { return blEdge(v - a) * (1.0 - blEdge(v - b)); }
`;

// Replaces the "livery" section of the paint shader. Must define: kNose, bandLo, bandHi, skirtTop, col, blGloss,
// blRough, roofM, band, skirt (the seams, waviness and grime that follow are shared with the coast livery).
const LEMAN_BLOCK = /* glsl */`
  // ---- livery: Arc lémanique --------------------------------------------------------------------
  float kNose = smoothstep(2.9, 1.0, dn);
  float bandLo = mix(1.745, 1.49, kNose);
  float bandHi = mix(3.03, 3.56, smoothstep(1.75, 1.2, dn));
  float skirtTop = mix(0.985, 0.74, smoothstep(2.6, 1.3, dn));
  float lmCab = uCar.y > 0.5 ? 1.0 : (uCar.z > 0.5 ? -1.0 : 0.0);
  float lmW = (lmCab < 0.0 ? -1.0 : 1.0) * P.z;                    // along the car, the cab (if any) at +9.3

  // white, a touch warmer and greyer towards the solebar
  vec3 col = mix(LM_BODY, LM_SHADE, 0.62 * smoothstep(1.62, 0.98, P.y));
  float blGloss = 1.0, blRough = 0.40;

  // the arcs, under the windows only
  float lmStrip = (1.0 - blEdge(P.y - bandLo)) * step(1.2, abs(P.x));
  if (lmStrip > 0.0) {
    // a set of concentric bands rising from behind every door
    float r = length(vec2(abs(P.z) - 5.6, P.y + 0.60));
    vec3 a = col;
    a = mix(a, LM_ARC_L, lmBand(r, 2.180, 2.300));
    a = mix(a, LM_ARC_M, lmBand(r, 1.930, 2.110));
    a = mix(a, LM_ARC_D, lmBand(r, 1.620, 1.860));
    // the large arcs of a cab car: same centre line as the cab-end door, sweeping back under the saloon windows
    if (lmCab != 0.0) {
      float R = length(vec2(lmW - 5.6, P.y + 3.0));
      a = mix(a, LM_ARC_L, lmBand(R, 6.120, 6.400));
      a = mix(a, LM_ARC_M, lmBand(R, 5.580, 5.960));
      a = mix(a, LM_ARC_D, lmBand(R, 5.100, 5.440));
    }
    col = mix(col, a, lmStrip);
  }

  // red cab front: raked edge, parallel blue pinstripes that follow the nose up to the roof line
  float lmE = dn - (1.10 + 0.40 * (P.y - 1.0));
  col = mix(col, LM_ARC_M, lmBand(lmE, 0.215, 0.265));
  col = mix(col, LM_ARC_L, lmBand(lmE, 0.060, 0.165));
  float lmRed = 1.0 - blEdge(lmE);
  col = mix(col, LM_RED, lmRed);
  // small white cross on the front, between the lamp clusters and the windscreen
  if (dn < 0.4) {
    vec2 cq = abs(vec2(P.x, P.y - 1.378));
    float cross = max((1.0 - blEdge(cq.x - 0.075)) * (1.0 - blEdge(cq.y - 0.024)), (1.0 - blEdge(cq.x - 0.024)) * (1.0 - blEdge(cq.y - 0.075)));
    col = mix(col, LM_BODY, cross);
  }

  // red line along the cant rail; yellow line under it over the first-class saloon
  float lmFirst = uLivery.z * blEdge(P.z - uLivery.x) * (1.0 - blEdge(P.z - uLivery.y));
  col = mix(col, LM_FIRST, lmBand(P.y, 3.030, 3.100) * lmFirst * (1.0 - lmRed));
  col = mix(col, LM_RED, blEdge(P.y - 3.100));

  float roofM = blEdge(P.y - 3.178);
  col = mix(col, LM_ROOF, roofM);
  float band = blEdge(P.y - bandLo) * (1.0 - blEdge(P.y - bandHi));
  col = mix(col, LM_BAND, band);
  float skirt = 1.0 - blEdge(P.y - skirtTop);
  col = mix(col, LM_SKIRT, skirt);
  blGloss = mix(blGloss, 0.55, max(skirt, roofM * (1.0 - band)));
  blRough = mix(blRough, 0.58, max(skirt, roofM * (1.0 - band)));
  blRough = mix(blRough, 0.22, band);
  if (blCode > 0.5 && blCode < 1.5) {            // door leaf: red, darker kick strip at the bottom
    col = mix(LM_REDDK, LM_RED, blEdge(P.y - 1.085));
    blGloss = 1.0; blRough = 0.40; band = 0.0; skirt = 0.0; roofM = 0.0;
  } else if (blCode > 1.5 && blCode < 2.5) { col = LM_SKIRT; blGloss = 0.5; blRough = 0.6; band = 0.0; skirt = 1.0; }
  else if (blCode > 2.5) { col = LM_ROOF; blGloss = 0.55; blRough = 0.58; band = 0.0; roofM = 1.0; }

`;

/** Lettering on the body sides for a livery: [atlas tile, z on +X side, z on -X side, y centre, height]. */
export function liveryDecals(livery, car, TRAIN, add) {
  const cab = TRAIN.hasCab(car, 1) ? 1 : TRAIN.hasCab(car, -1) ? -1 : 0;
  const fc = livery.firstClass;
  const cls = (z) => (fc && fc.car === car && z > fc.z0 - 0.2 && z < fc.z1 + 0.2 ? 'one' : 'two');
  // class numerals on the glazing band, on the pillar between the saloon windows and each door;
  // pictograms on the narrow pillar on the other side of the doors
  add(cls(4.3), 4.655, 4.655, 2.33, 0.21); add(cls(-4.3), -4.655, -4.655, 2.33, 0.21);
  if (cab === 0) {
    add('wordmark', 0, 0, 1.365, 0.37);
    add('bike', 6.435, 6.435, 2.36, 0.16);
    add('data' + car, 0, 0, 1.05, 0.05);
  } else {
    add('wordmark', -cab * 1.55, -cab * 1.55, 1.365, 0.37);
    add('unit', cab * 7.47, cab * 7.47, 1.40, 0.125);
    add('wheelchair', -cab * 6.435, -cab * 6.435, 2.36, 0.16);
    add('data' + car, -cab * 1.55, -cab * 1.55, 1.05, 0.05);
  }
}
