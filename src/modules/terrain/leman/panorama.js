// Léman: the far panorama, from world.backdrop.
//
// A ring of real relief around the detailed world, starting just inside the edge of the terrain mesh (whose
// far-field height function it continues) and ending inside the camera's far plane:
//   lake side (+X)  the hinterland of the Savoy shore, the pre-Alps (Voirons, Môle, Dent d'Oche), then the high
//                   Alps with Mont Blanc and the Dents du Midi: front-lit by the low sun, snow in alpenglow,
//                   blue shadows where the nearer ranges stand in the light
//   ahead-left      le Salève: a long whaleback with its limestone cliff band, behind Geneva
//   Jura side (-X)  the long dark ridge under the sun, with la Dôle; its crest stays below the sun
//   behind          the head of the lake, closed by the same ranges
// Heights are given the way the backdrop gives them: as the elevation angle of the crest seen from the line.
// One mesh, one draw call, its own ShaderMaterial (fog: false): the shared height fog plus a thin uniform haze
// over the long distances, so the feet of the ranges sink into the evening haze and the summits stay readable.
import { ridged2, noise2, fbm2, smoothstep, clamp, makeRng } from '../../../core/noise.js';
import { EXTENT } from '../geometry.js';
import { AIR_HAZE } from './material.js';

const DEG = Math.PI / 180;
const SEED = 9173;
const ROUT = 12400;            // outer radius of the ring (the far plane is 14000)

export function createPanorama({ ctx, heights, detail }) {
  const { THREE, world, quality, GLSL, CONFIG } = ctx;
  const bd = world.backdrop;
  if (!bd || !bd.ranges) return null;
  const rz = world.rideZ || { z0: -200, z1: 1450 };
  const zc = (rz.z0 + rz.z1) / 2;
  const C = { x: world.track.xAtZ(zc), z: zc };
  const range = (id, def) => bd.ranges.find((r) => r.id === id) || def;
  const ALPS = range('alps', { az0: 18, az1: 172, elev: 2.6, rugged: 1, snowAbove: 2.2 });
  const PRE = range('prealps', { az0: 30, az1: 165, elev: 1.9, rugged: 0.6 });
  const SAL = range('saleve', { az0: 2, az1: 34, elev: 4.6, rugged: 0.25 });
  const JUR = range('jura', { az0: -176, az1: -6, elev: 4.4, rugged: 0.22 });
  const owner = { montblanc: 'alps', dentsdumidi: 'alps', dentdoche: 'prealps', mole: 'prealps', dole: 'jura' };
  const peaksOf = (id) => (bd.peaks || []).filter((p) => (owner[p.id] || (p.az < 0 ? 'jura' : p.snow ? 'alps' : 'prealps')) === id);
  const pkAlps = peaksOf('alps'), pkPre = peaksOf('prealps'), pkJura = peaksOf('jura');

  const sd = CONFIG.sun.dir;
  const sunAz = Math.atan2(sd.x, sd.z) / DEG, sunElev = Math.asin(sd.y) / DEG;
  const sunH = Math.hypot(sd.x, sd.z), tanSun = sd.y / sunH, sunX = sd.x / sunH, sunZ = sd.z / sunH;

  /** Distance from C to the edge of the terrain mesh in the direction az (degrees from +Z towards +X). */
  function rEdge(az) {
    const sx = Math.sin(az * DEG), sz = Math.cos(az * DEG);
    const tx = sx > 1e-6 ? (EXTENT.x1 - C.x) / sx : sx < -1e-6 ? (EXTENT.x0 - C.x) / sx : 1e9;
    const tz = sz > 1e-6 ? (EXTENT.z1 - C.z) / sz : sz < -1e-6 ? (EXTENT.z0 - C.z) / sz : 1e9;
    return Math.min(tx, tz);
  }
  const wrapL = (az) => (az < -90 ? az + 360 : az);      // lake-side ranges live on -90 .. 270
  const wrapJ = (az) => (az > 90 ? az - 360 : az);       // the Jura on -270 .. 90
  const peakLift = (elev, az, peaks, jag) => {
    for (const p of peaks) {
      const t = 2 * (az - p.az) / p.width;
      const g = Math.exp(-t * t);
      if (g > 0.002) elev += (p.elev * jag - elev) * g;
    }
    return elev;
  };

  // ---- crest lines: elevation angle (degrees) and radius of each range by azimuth ---------------------
  const alpsElev = (a) => {
    const rid = ridged2(a / 7.5, 0.37, 4, SEED + 1), fine = ridged2(a / 1.7, 1.9, 3, SEED + 2);
    let e = ALPS.elev * (0.50 + 0.62 * rid * ALPS.rugged + 0.14 * (fine - 0.5));
    e = peakLift(e, a, pkAlps, 0.90 + 0.13 * fine + 0.05 * (rid - 0.5));
    return e * smoothstep(ALPS.az0 - 4, ALPS.az0 + 10, a) * (1 - smoothstep(ALPS.az1 + 3, ALPS.az1 + 15, a));
  };
  const alpsR = (a) => 11250 + 260 * noise2(a / 17, 4.4, SEED + 3);
  const preElev = (a) => {
    const rid = ridged2(a / 11, 2.71, 4, SEED + 4), fine = ridged2(a / 2.6, 5.3, 2, SEED + 5);
    let e = PRE.elev * (0.60 + 0.52 * rid + 0.10 * (fine - 0.5));
    e = peakLift(e, a, pkPre, 0.93 + 0.10 * fine);
    return e * smoothstep(PRE.az0 - 8, PRE.az0 + 6, a) * (1 - smoothstep(PRE.az1 + 10, PRE.az1 + 22, a));
  };
  const preR = (a, re) => Math.max(8000 + 350 * noise2(a / 23, 8.8, SEED + 6), re + 1500);
  const salElev = (a) => {
    const rid = ridged2(a / 9, 6.1, 3, SEED + 7);
    let e = SAL.elev * (0.86 + 0.14 * rid);
    e *= 1 - 0.20 * Math.exp(-Math.pow((a - (SAL.az0 + 0.30 * (SAL.az1 - SAL.az0))) / 0.9, 2));      // the gap of Monnetier
    return e * smoothstep(SAL.az0 - 2.5, SAL.az0 + 4.5, a) * (1 - smoothstep(SAL.az1 - 6, SAL.az1 + 2.5, a));
  };
  const salR = (a, re) => Math.max(8300, re + 1750);
  const juraElev = (a) => {
    const rid = ridged2(a / 16, 3.3, 3, SEED + 8), fine = noise2(a / 3.1, 7.9, SEED + 9);
    const ends = smoothstep(JUR.az0 - 2, JUR.az0 + 50, a) * (1 - smoothstep(JUR.az1 - 50, JUR.az1 + 2, a));
    let e = JUR.elev * (0.80 + 0.17 * rid * (JUR.rugged / 0.22) + 0.035 * fine) * (0.70 + 0.30 * ends);
    e = peakLift(e, a, pkJura, 0.97 + 0.03 * fine);
    // the sun must clear the ridge: a shallow saddle under it
    const lim = sunElev - 1.55;
    const near = Math.exp(-Math.pow((a - sunAz) / 9, 2));
    e = Math.min(e, lim + (1 - near) * 3);
    return e * smoothstep(JUR.az0 - 14, JUR.az0 - 2, a) * (1 - smoothstep(JUR.az1 - 6, JUR.az1 + 5, a));
  };
  const juraR = (a, re) => Math.max(Math.min(7200 / Math.max(0.05, Math.abs(Math.sin(a * DEG))), 11200), re + 2300);

  // cross-sections: u < 0 in front of the crest, > 0 behind
  const sharp = (u) => (u <= -1 || u >= 1 ? 0 : u < 0 ? Math.pow(1 + u, 1.45) : (1 - u) * (1 - u));
  const whale = (u) => (u <= -1 || u >= 1 ? 0 : u < 0 ? Math.pow(1 + u, 1.25) * (1 - 0.18 * u * u * 4 * (1 + u)) : 1 - u * u * (3 - 2 * u));
  // le Salève: scree and woods at the foot, the cliff band, a rounded top
  const cliffy = (u) => {
    if (u <= -1 || u >= 1) return 0;
    if (u > 0) return 1 - u * u * (3 - 2 * u);
    const foot = 0.36 * smoothstep(-1, -0.42, u), wall = 0.47 * smoothstep(-0.44, -0.26, u), top = 0.17 * (1 - (u / 0.26) * (u / 0.26)) * (u > -0.26 ? 1 : 0);
    return foot + wall + top;
  };
  const flank = (S) => Math.pow(Math.max(0, 4 * S * (1 - S)), 0.7);

  const out = { h: 0, alps: 0, sal: 0, jura: 0 };
  /** The mountains on their own: absolute height at (az, r), and which range it is. */
  function mountains(az, r, x, z, re) {
    const aL = wrapL(az), aJ = wrapJ(az);
    // floor: land, except where the head of the lake runs on behind the terrain mesh
    const rp = preR(aL, re);
    const lake = smoothstep(143, 147, aL) * (1 - smoothstep(175.5, 178, aL));
    const land = Math.max(1 - lake, smoothstep(rp - 1750, rp - 1350, r));
    const juraSide = aJ < 0 ? smoothstep(0, 30, -aJ) * smoothstep(0, 30, aJ + 180) : 0;      // the foot of the Jura is already high
    let h = -30 + (75 + 30 * fbm2(x / 900, z / 900, 3, SEED + 11) + 110 * juraSide) * land;
    let alps = 0, sal = 0, jura = 0, best = h;
    // pre-Alps
    let e = preElev(aL);
    if (e > 0.05) {
      const S = sharp((r - rp) / (r < rp ? 1550 : 1300));
      if (S > 0) {
        const hh = rp * Math.tan(e * DEG) * S * (1 + 0.85 * PRE.rugged * (ridged2(x / 1150 + 3.1, z / 1150 - 7.7, 4, SEED + 12) - 0.5) * flank(S));
        if (hh > h) h = hh;
      }
    }
    // Alps
    e = alpsElev(aL);
    if (e > 0.05) {
      const ra = alpsR(aL);
      const S = sharp((r - ra) / (r < ra ? 2700 : 1000));
      if (S > 0) {
        const hh = ra * Math.tan(e * DEG) * S * (1 + 0.75 * ALPS.rugged * (ridged2(x / 1500 - 1.3, z / 1500 + 2.9, 5, SEED + 13) - 0.5) * flank(S));
        alps = smoothstep(-20, 50, hh - h);
        if (hh > h) h = hh;
      }
    }
    // Salève
    e = salElev(aL);
    if (e > 0.05) {
      const rs = salR(aL, re);
      const uS = (r - rs) / (r < rs ? 1650 : 1500);
      const S = cliffy(uS);
      if (S > 0) {
        const hh = rs * Math.tan(e * DEG) * S * (1 + 0.5 * SAL.rugged * (ridged2(x / 700 + 9.1, z / 700 + 0.7, 3, SEED + 14) - 0.5) * flank(S));
        // (0.3 on the wooded foot and top, up to 1 on the cliff band: the shader paints the limestone there)
        sal = smoothstep(-15, 40, hh - h) * (0.3 + 0.7 * smoothstep(-0.52, -0.42, uS) * (1 - smoothstep(-0.22, -0.10, uS)));
        if (hh > h) { h = hh; alps *= 1 - sal; }
      }
    }
    // Jura
    e = juraElev(aJ);
    if (e > 0.05) {
      const rj = juraR(aJ, re);
      const wf = Math.min(4300, rj - re - 250);
      const S = whale((r - rj) / (r < rj ? wf : 1500));
      if (S > 0) {
        const hh = rj * Math.tan(e * DEG) * S * (1 + 0.9 * JUR.rugged * (ridged2(x / 1900 + 5.5, z / 1900 - 3.3, 4, SEED + 15) - 0.5) * flank(S));
        jura = smoothstep(-15, 40, hh - h);
        if (hh > h) { h = hh; alps *= 1 - jura; sal *= 1 - jura; }
      }
    }
    out.h = h; out.alps = alps; out.sal = sal; out.jura = jura;
    return out;
  }

  // ---- the polar grid --------------------------------------------------------------------------------
  const lo = quality.level === 0;
  const stepL = lo ? 0.66 : quality.level === 1 ? 0.42 : 0.33, stepJ = lo ? 1.5 : 1.0;
  const nL = Math.round(180 / stepL), nJ = Math.round(180 / stepJ), NA = nL + nJ;
  const NR = lo ? 22 : quality.level === 1 ? 30 : 36;
  const azAt = (i) => (i < nJ ? -180 + (i * 180) / nJ : ((i - nJ) * 180) / nL);
  const rIn = new Float32Array(NA), rEd = new Float32Array(NA);
  for (let i = 0; i < NA; i++) { rEd[i] = rEdge(azAt(i)); rIn[i] = rEd[i] - 260; }

  const nv = NA * (NR + 1);
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), pan = new Float32Array(nv * 4);
  const H = new Float32Array(nv);
  for (let i = 0; i < NA; i++) {
    const az = azAt(i), sx = Math.sin(az * DEG), sz = Math.cos(az * DEG), re = rEd[i];
    for (let j = 0; j <= NR; j++) {
      const r = rIn[i] + (ROUT - rIn[i]) * (j / NR);
      const x = C.x + sx * r, z = C.z + sz * r, v = i * (NR + 1) + j;
      const w = smoothstep(re + 80, re + 1000, r);
      let h = 0;
      if (w > 0) { mountains(az, r, x, z, re); h = out.h * w; pan[v * 4 + 1] = out.alps * w; pan[v * 4 + 2] = out.sal * w; pan[v * 4 + 3] = out.jura * w; }
      if (w < 1) h += (heights.farHeight(x, z) - 14 * (1 - smoothstep(re - 60, re + 320, r))) * (1 - w);
      pos[v * 3] = x; pos[v * 3 + 1] = h; pos[v * 3 + 2] = z;
      H[v] = h;
    }
  }
  // normals from the grid
  for (let i = 0; i < NA; i++) {
    const ip = (i + 1) % NA, im = (i + NA - 1) % NA;
    for (let j = 0; j <= NR; j++) {
      const v = i * (NR + 1) + j, a = ip * (NR + 1) + j, b = im * (NR + 1) + j;
      const c = i * (NR + 1) + Math.min(NR, j + 1), d = i * (NR + 1) + Math.max(0, j - 1);
      const ax = pos[a * 3] - pos[b * 3], ay = pos[a * 3 + 1] - pos[b * 3 + 1], az = pos[a * 3 + 2] - pos[b * 3 + 2];   // along azimuth
      const rx = pos[c * 3] - pos[d * 3], ry = pos[c * 3 + 1] - pos[d * 3 + 1], rz2 = pos[c * 3 + 2] - pos[d * 3 + 2]; // outwards
      let nx = ry * az - rz2 * ay, ny = rz2 * ax - rx * az, nz = rx * ay - ry * ax;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const l = 1 / (Math.hypot(nx, ny, nz) || 1);
      nrm[v * 3] = nx * l; nrm[v * 3 + 1] = ny * l; nrm[v * 3 + 2] = nz * l;
    }
  }
  // sun visibility: march towards the sun over the grid (the nearer ranges shade the feet of the farther ones)
  function gridHeight(x, z) {
    const dx = x - C.x, dz = z - C.z, r = Math.hypot(dx, dz);
    if (r >= ROUT) return -1e9;
    const az = Math.atan2(dx, dz) / DEG;
    const fi = az < 0 ? (az + 180) / (180 / nJ) : nJ + az / (180 / nL);
    const i0 = Math.min(NA - 1, Math.floor(fi)), i1 = (i0 + 1) % NA, ti = fi - Math.floor(fi);
    const ri = rIn[i0] + (rIn[i1] - rIn[i0]) * ti;
    const fj = ((r - ri) / (ROUT - ri)) * NR;
    if (fj <= 0) return -1e9;                         // inside the terrain mesh: low ground and water
    const j0 = Math.min(NR - 1, Math.floor(fj)), tj = Math.min(1, fj - j0);
    const a = H[i0 * (NR + 1) + j0], b = H[i0 * (NR + 1) + j0 + 1], c = H[i1 * (NR + 1) + j0], d = H[i1 * (NR + 1) + j0 + 1];
    return (a + (b - a) * tj) * (1 - ti) + (c + (d - c) * tj) * ti;
  }
  const STEP = 240, STEPS = lo ? 22 : 30;
  for (let v = 0; v < nv; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let vis = 1;
    for (let k = 1; k <= STEPS && vis > 0.02; k++) {
      const d = STEP * k * (1 + 0.035 * k);
      const over = gridHeight(x + sunX * d, z + sunZ * d) - (y + d * tanSun);
      if (over > -25) vis = Math.min(vis, 1 - smoothstep(-25, 45, over));
    }
    pan[v * 4] = vis;
  }

  const index = new Uint32Array(NA * NR * 6);
  let ni = 0;
  for (let i = 0; i < NA; i++) {
    const i1 = (i + 1) % NA;
    for (let j = 0; j < NR; j++) {
      const a = i * (NR + 1) + j, b = i1 * (NR + 1) + j, c = a + 1, d = b + 1;
      // az grows clockwise seen from above (from +Z towards +X): (a, c, b) faces up
      index[ni++] = a; index[ni++] = c; index[ni++] = b;
      index[ni++] = b; index[ni++] = c; index[ni++] = d;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geometry.setAttribute('aPan', new THREE.BufferAttribute(pan, 4));
  geometry.setIndex(new THREE.BufferAttribute(nv > 65535 ? index : new Uint16Array(index), 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  const snowLine = alpsR(ALPS.az0 + 50) * Math.tan((ALPS.snowAbove ?? 2.2) * DEG);
  const material = new THREE.ShaderMaterial({
    name: 'terrain-panorama',
    fog: false,
    uniforms: { uNoise: { value: detail.noise } },
    vertexShader: /* glsl */`
      attribute vec4 aPan;
      varying vec3 vWorldPos;
      varying vec3 vNrm;
      varying vec4 vPan;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz; vNrm = normal; vPan = aPan;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      ${GLSL.common}
      uniform sampler2D uNoise;        // R, G fbm  B ridged  A grain (tileable)
      varying vec3 vWorldPos;
      varying vec3 vNrm;
      varying vec4 vPan;               // sun visibility, Alps, Salève, Jura
      const float SNOW_LINE = ${snowLine.toFixed(1)};
      const float SAL_TOP = ${(8300 * Math.tan(SAL.elev * DEG)).toFixed(1)};

      float relief(vec2 xz) {          // metres: gullies and ribs smaller than the mesh
        return (texture2D(uNoise, xz / 1250.0 + 0.31).b - 0.5) * 95.0 + (texture2D(uNoise, xz / 330.0 + 0.57).b - 0.5) * 26.0;
      }
      void main() {
        vec3 P = vWorldPos;
        vec2 xz = P.xz;
        float sunVis = vPan.x, alps = vPan.y, sal = vPan.z, jura = vPan.w;
        vec4 n1 = texture2D(uNoise, xz / 3100.0);
        vec4 n2 = texture2D(uNoise, xz / 760.0 + 0.31);
        vec4 n3 = texture2D(uNoise, xz / 190.0 + 0.57);

        // ---- normal: the mesh carries the ranges, this adds the ribs and gullies ------------------
        vec3 Ng = normalize(vNrm);
        float rough = mix(0.55, 1.0, alps) * (1.0 - 0.55 * jura);
        float h0 = relief(xz);
        vec2 gr = vec2(relief(xz + vec2(34.0, 0.0)) - h0, relief(xz + vec2(0.0, 34.0)) - h0) / 34.0;
        vec3 N = normalize(vec3(Ng.x / max(Ng.y, 0.15) - gr.x * rough, 1.0, Ng.z / max(Ng.y, 0.15) - gr.y * rough));
        float slope = 1.0 - N.y, slopeG = 1.0 - Ng.y;

        // ---- cover ------------------------------------------------------------------------------
        float alt = P.y + (n2.r - 0.5) * 70.0 + (n3.g - 0.5) * 26.0;
        vec3 forest = mix(vec3(0.017, 0.032, 0.019), vec3(0.034, 0.056, 0.022), n3.r);
        vec3 pasture = mix(vec3(0.062, 0.098, 0.032), vec3(0.120, 0.128, 0.050), n2.g);
        vec3 rock = mix(vec3(0.100, 0.096, 0.100), vec3(0.225, 0.210, 0.195), n3.b * 0.6 + n2.a * 0.4);
        float treeTop = mix(mix(0.56, 0.74, n1.g) * SNOW_LINE, 4000.0, max(jura, smoothstep(0.0, 0.25, sal)));
        float wood = (1.0 - smoothstep(treeTop - 40.0, treeTop + 40.0, alt)) * (0.25 + 0.75 * smoothstep(0.30, 0.52, n2.r * 0.6 + n1.b * 0.4 + slopeG * 0.8));
        wood = max(wood, jura * (0.75 + 0.25 * smoothstep(0.3, 0.5, n2.g)));
        float salAny = smoothstep(0.0, 0.25, sal);
        wood = max(wood, salAny * (0.70 + 0.30 * smoothstep(0.3, 0.5, n2.g)));
        vec3 col = mix(pasture, forest, wood);
        float rockW = smoothstep(0.10, 0.24, slope + (n3.b - 0.5) * 0.08 + alps * smoothstep(0.55, 1.0, alt / SNOW_LINE) * 0.10) * (1.0 - 0.7 * jura) * (1.0 - 0.85 * salAny);
        col = mix(col, rock, rockW);
        // le Salève: the pale, bedded limestone of its cliff band
        float bedding = texture2D(uNoise, vec2(dot(xz, vec2(0.0009, 0.0006)), P.y * 0.011)).g;
        vec3 lime = mix(vec3(0.270, 0.245, 0.200), vec3(0.500, 0.455, 0.370), bedding) * (0.8 + 0.4 * n3.b);
        // (by height: the mesh is too coarse for the wall itself) scree and woods below, woods on the top,
        // and wooded gullies cutting the band into buttresses
        float salT = P.y / SAL_TOP + (n2.b - 0.5) * 0.10 + (n3.g - 0.5) * 0.05;
        float band = smoothstep(0.40, 0.47, salT) * (1.0 - smoothstep(0.76, 0.86, salT));
        float gAlong = dot(xz, vec2(0.0021, -0.0016));
        float gully = smoothstep(0.50, 0.66, texture2D(uNoise, vec2(gAlong * 0.43, 0.37)).r * 0.6 + texture2D(uNoise, vec2(gAlong * 1.31, 0.71)).g * 0.4);
        col = mix(col, lime, salAny * band * (1.0 - 0.75 * gully));
        // snow: firn fields above the line, tongues in the gullies below it, bare on the steepest faces
        float snow = smoothstep(SNOW_LINE - 50.0, SNOW_LINE + 80.0, alt + (n3.b - 0.5) * 70.0) * (1.0 - 0.75 * smoothstep(0.34, 0.56, slope));
        snow = max(snow, smoothstep(SNOW_LINE - 170.0, SNOW_LINE - 30.0, alt) * smoothstep(0.60, 0.78, n3.b) * 0.85);
        snow *= alps;
        col = mix(col, vec3(0.80, 0.83, 0.88), snow);

        // ---- light: the low sun from over the Jura (alpenglow), the blue sky in the shadows --------
        float ndl = max(dot(N, BL_SUN_DIR), 0.0);
        ndl = mix(ndl, ndl * 0.70 + 0.30 * max(dot(Ng, BL_SUN_DIR), 0.0) + 0.09, snow);         // snow scatters
        vec3 sun = BL_SUN_COLOR * mix(vec3(1.0, 1.04, 1.30), vec3(1.0, 0.93, 1.42), snow) * BL_SUN_INTENSITY * sunVis;             // rose rather than orange
        vec3 amb = mix(vec3(0.052, 0.052, 0.064), vec3(0.086, 0.120, 0.225), N.y * 0.5 + 0.5);
        amb *= 0.75 + 0.25 * sunVis;
        vec3 lit = col * (sun * ndl * RECIPROCAL_PI + amb);

        // ---- aerial perspective --------------------------------------------------------------------
        vec3 ray = P - cameraPosition;
        float d = length(ray);
        float fLow = blFogAmount(cameraPosition, P);                    // the haze layer over the lake
        float fAir = 1.0 - exp(-max(d - ${AIR_HAZE.start.toFixed(1)}, 0.0) * ${AIR_HAZE.k.toFixed(6)});
        fAir *= 1.0 - 0.38 * alps * smoothstep(SNOW_LINE - 250.0, SNOW_LINE + 350.0, P.y);   // the summits stand above the haze, in the last light
        float fog = 1.0 - (1.0 - fLow) * (1.0 - fAir);
        // into the sun the haze glows: keep the Jura a dark ridge under it rather than a bright bank of fog
        vec3 fogCol = blFogColor(ray);
        fogCol = mix(fogCol, vec3(dot(fogCol, vec3(0.3, 0.5, 0.2))) * vec3(0.62, 0.52, 0.62), 0.5 * jura);
        fog *= 1.0 - 0.45 * jura - 0.30 * salAny;
        gl_FragColor = vec4(mix(lit, fogCol, fog), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'terrain-panorama';
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.castShadow = false; mesh.receiveShadow = false;

  // ---- the lights of the Savoy shore: a few early lamps along the far waterline (one draw call) ------------
  let lightCount = 0;
  try {
    const rng = makeRng(SEED + 77);
    const b = world.bounds, pts = [];
    const nWant = lo ? 34 : 56;
    for (let tries = 0; pts.length < nWant * 4 && tries < 4000; tries++) {
      // villages: clusters along the shore (Évian, Thonon, Yvoire ...), sparse in between
      const z = -5200 + 6200 * rng();
      const cluster = smoothstep(0.05, 0.45, noise2(z / 520, 1.7, SEED + 78));
      if (rng() > 0.12 + 0.88 * cluster) continue;
      const fx = heights.farShoreX(z);
      if (fx < b.x1 + 900) continue;
      const a = 15 + 520 * rng() * rng();
      const x = fx + a;
      if (x > EXTENT.x1 - 60 || z < EXTENT.z0 + 60) continue;
      pts.push(x, heights.farHeight(x, z) + 5 + 7 * rng(), z, 0.55 + 0.9 * rng() * rng());
    }
    lightCount = pts.length / 4;
    if (lightCount > 0) {
      const lg = new THREE.BufferGeometry();
      const lp = new Float32Array(lightCount * 3), la = new Float32Array(lightCount);
      for (let i = 0; i < lightCount; i++) { lp[i * 3] = pts[i * 4]; lp[i * 3 + 1] = pts[i * 4 + 1]; lp[i * 3 + 2] = pts[i * 4 + 2]; la[i] = pts[i * 4 + 3]; }
      lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
      lg.setAttribute('aGain', new THREE.BufferAttribute(la, 1));
      lg.computeBoundingSphere();
      const lm = new THREE.ShaderMaterial({
        name: 'terrain-shore-lights', fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uResolution: ctx.uniforms.uResolution, uTime: ctx.uniforms.uTime },
        vertexShader: /* glsl */`
          attribute float aGain;
          uniform vec2 uResolution;
          uniform float uTime;
          varying float vGain;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            float d = distance(cameraPosition, wp.xyz);
            // air shimmer over the water, and the haze in between
            float tw = 0.82 + 0.18 * sin(uTime * (2.1 + 3.0 * fract(aGain * 7.3)) + aGain * 61.0);
            vGain = aGain * tw * exp(-max(d - ${AIR_HAZE.start.toFixed(1)}, 0.0) * ${(AIR_HAZE.k * 1.6).toFixed(6)});
            gl_Position = projectionMatrix * viewMatrix * wp;
            gl_PointSize = max(1.5, uResolution.y / 540.0 * 1.7);
          }`,
        fragmentShader: /* glsl */`
          varying float vGain;
          void main() {
            vec2 q = gl_PointCoord * 2.0 - 1.0;
            float a = exp(-dot(q, q) * 3.2);
            gl_FragColor = vec4(vec3(1.0, 0.60, 0.28) * 2.0 * vGain * a, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const points = new THREE.Points(lg, lm);
      points.name = 'terrain-shore-lights';
      points.matrixAutoUpdate = false;
      points.renderOrder = 3;                 // over the lake
      mesh.add(points);
    }
  } catch (e) {
    console.info('[terrain] shore lights not available:', e.message);
  }

  /** Apparent elevation (degrees) of the skyline at a bearing, seen from the line near lake level. */
  function skylineElevation(azDeg) {
    const aL = wrapL(azDeg), aJ = wrapJ(azDeg);
    return Math.max(alpsElev(aL), preElev(aL), salElev(aL), juraElev(aJ), 0.4);
  }
  return { mesh, material, triangles: ni / 3, drawCalls: 1 + (lightCount > 0 ? 1 : 0), center: C, radius: ROUT, skylineElevation, snowLine };
}
