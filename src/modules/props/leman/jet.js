// Léman props: the Jet d'Eau of Geneva (a 140 m plume at the end of its jetty), the Pâquis jetty and its lighthouse.
//
// The plume is one quad that turns about the vertical axis to face the camera. The fragment shader draws the water
// in that plane: the rising column (fast, dense, widening), the head where it breaks up, and the veil of spray that
// falls back, carried downwind (the wind is projected on the quad, so the lean is right from every side).
import * as THREE from 'three';
import { C, T } from '../kit.js';
import { LS } from './material.js';

const STONE = C(0xa9a08a), STONE_D = C(0x7f786a);

export function buildJet(L) {
  const { ctx } = L;
  const { world, CONFIG, GLSL, uniforms } = ctx;
  const jp = world.poi.jet;
  if (!jp) return null;
  const b = L.solid('lake');
  const H = jp.height || 140;
  const st = { color: STONE, surf: LS.STONE, rough: 0.93 }, stD = { color: STONE_D, surf: LS.STONE, rough: 0.95 };

  // ---- the jetty from the far bank to the nozzle ----------------------------------------------------------
  const jj = world.poi.jetJetty || { x0: jp.x + 60, x1: jp.x, z: jp.z };
  {
    const xa = Math.min(jj.x0, jj.x1) - 4, xb = Math.max(jj.x0, jj.x1) + 6, len = xb - xa, z = jj.z;
    b.box(len, 6.0, 5.0, T((xa + xb) / 2, -1.6, z), stD);
    b.box(len, 0.25, 5.4, T((xa + xb) / 2, 1.5, z), st);
    b.cyl(5.2, 5.6, 6.0, 14, T(jp.x, -4.4, jp.z), stD);
    b.cyl(5.4, 5.4, 0.25, 14, T(jp.x, 1.5, jp.z), st);
    b.cyl(0.55, 0.7, 1.1, 10, T(jp.x, 1.6, jp.z), { color: C(0x3a3d40), surf: LS.METAL, rough: 0.5, metal: 0.7 });
    for (let x = xa + 12; x < xb - 4; x += 16) {
      b.cyl(0.07, 0.05, 3.4, 5, T(x, 1.6, z + 2.3), { color: C(0x24382e), surf: LS.METAL, rough: 0.55, metal: 0.5, open: true });
      b.cyl(0.11, 0.16, 0.3, 6, T(x, 5.0, z + 2.3), { color: C(0xffd9a0), surf: LS.WINDOW, emis: 3.0, rough: 0.3, open: true });
      L.glow.halo(x, 5.1, z + 2.3, 1.2, [0.5, 0.38, 0.2]);
    }
  }
  // ---- the Pâquis jetty on the near bank, with its small white lighthouse ------------------------------------
  {
    const z = jp.z - 46, xa = world.shoreX(z) - 3, len = 92, xb = xa + len;
    b.box(len, 6.0, 4.4, T((xa + xb) / 2, -1.7, z), stD);
    b.box(len, 0.25, 4.8, T((xa + xb) / 2, 1.4, z), st);
    b.cyl(4.0, 4.4, 6.0, 12, T(xb, -4.5, z), stD);
    b.cyl(4.2, 4.2, 0.25, 12, T(xb, 1.4, z), st);
    const white = { color: C(0xe6e2d6), surf: LS.PAINT, rough: 0.5 };
    b.cyl(1.45, 1.05, 9.5, 8, T(xb, 1.6, z), { ...white, open: true });
    b.cyl(1.7, 1.7, 0.2, 8, T(xb, 11.1, z), { color: C(0x2a2d30), surf: LS.METAL, rough: 0.5, metal: 0.6 });
    b.cyl(0.8, 0.8, 1.5, 8, T(xb, 11.3, z), { color: C(0xfff0c0), surf: LS.WINDOW, emis: 3.0, rough: 0.3, open: true });
    b.cyl(1.0, 0.05, 1.1, 8, T(xb, 12.8, z), { color: C(0x35604c), surf: LS.SLATE, rough: 0.5, open: true });
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; b.box(0.05, 1.0, 0.05, T(xb + Math.sin(a) * 1.6, 11.7, z + Math.cos(a) * 1.6), { color: C(0x2a2d30), surf: LS.METAL, rough: 0.5, metal: 0.6 }); }
    L.glow.halo(xb, 12.0, z, 2.6, [0.75, 0.6, 0.32]);
    for (let x = xa + 10; x < xb - 6; x += 15) {
      b.cyl(0.07, 0.05, 3.4, 5, T(x, 1.5, z - 2.0), { color: C(0x24382e), surf: LS.METAL, rough: 0.55, metal: 0.5, open: true });
      b.cyl(0.11, 0.16, 0.3, 6, T(x, 4.9, z - 2.0), { color: C(0xffd9a0), surf: LS.WINDOW, emis: 3.0, rough: 0.3, open: true });
      L.glow.halo(x, 5.0, z - 2.0, 1.2, [0.5, 0.38, 0.2]);
    }
  }

  // ---- the plume ----------------------------------------------------------------------------------------------
  const HALF = 78;                                    // half width of the quad (m): room for the downwind veil
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(jp.x, H / 2, jp.z), H);
  const wd = CONFIG.wind.dir;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uBase: { value: new THREE.Vector3(jp.x, 1.9, jp.z) },
      uSize: { value: new THREE.Vector2(HALF, H * 1.1) },
      uH: { value: H },
      uWind: { value: new THREE.Vector2(wd.x, wd.y) },
      uDrift: { value: 6.5 * (CONFIG.wind.speed ?? 5) },      // how far the spray is carried before it reaches the lake
    },
    vertexShader: /* glsl */`
      uniform vec3 uBase; uniform vec2 uSize; uniform vec2 uWind;
      varying vec2 vP; varying vec3 vWorldPos; varying float vLean; varying float vSunSide;
      ${GLSL.common}
      void main() {
        vec2 toCam = cameraPosition.xz - uBase.xz;
        float d = max(length(toCam), 1.0);
        toCam /= d;
        vec3 right = vec3(toCam.y, 0.0, -toCam.x);
        vLean = dot(uWind, right.xz);
        vSunSide = dot(normalize(BL_SUN_DIR.xz), right.xz);
        vP = vec2(position.x * uSize.x, position.y * uSize.y - 2.5);
        vec3 wp = uBase + right * vP.x + vec3(0.0, vP.y, 0.0);
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${GLSL.common}
      uniform float uTime, uH, uDrift;
      varying vec2 vP; varying vec3 vWorldPos; varying float vLean; varying float vSunSide;
      void main() {
        float x = vP.x, h = vP.y, t = uTime;
        float hn = clamp(h / uH, 0.0, 1.2);
        float gust = 0.75 + 0.5 * blNoise(vec2(t * 0.11, 3.7));                    // the wind comes and goes
        float lean = vLean * gust;
        // --- rising column: bends slightly downwind, spreads as it climbs
        float xc = lean * 7.5 * hn * hn + 0.5 * (blNoise(vec2(h * 0.03 - t * 0.9, 1.3)) - 0.5) * hn;
        float w = 0.7 + 5.4 * pow(hn, 1.25);
        float u = (x - xc) / w;
        float streak = blNoise(vec2(u * 2.3 + 17.0, h * 0.09 - t * 4.2)) * 0.6 + blNoise(vec2(u * 6.0, h * 0.3 - t * 9.0)) * 0.4;
        float top = 1.0 + 0.045 * (blNoise(vec2(t * 0.7, 9.1)) - 0.5);            // the crest breathes
        float core = exp(-u * u * 1.6) * smoothstep(top * 1.02, top * 0.9, hn) * smoothstep(-1.0, 0.5, h);
        float column = core * mix(1.0, 0.45 + 0.75 * streak, smoothstep(0.05, 0.6, hn));
        // --- the head: where the water stalls and tumbles
        vec2 hd = vec2((x - xc - lean * 3.0) / 11.0, (h - uH * 0.955 * top) / 10.0);
        float head = exp(-dot(hd, hd) * 1.3) * (0.5 + 0.7 * blNoise(vec2(x * 0.22 + t * 0.6, h * 0.22 - t * 1.4)));
        // --- the veil: spray falling back, carried downwind; finer (farther) spray is thinner
        float fall = 1.0 - hn;                                                      // 0 at the top .. 1 at the lake
        float reach = lean * (9.0 + uDrift * pow(max(fall, 0.0), 0.85));
        float s = (x - xc) / (abs(reach) > 0.5 ? reach : 0.5 * (reach < 0.0 ? -1.0 : 1.0));
        float spread = 1.0 / (1.0 + abs(reach) * 0.06);
        float veilShape = smoothstep(-0.12, 0.1, s) * (1.0 - smoothstep(0.5, 1.0, s)) * mix(1.0, 0.5, clamp(s, 0.0, 1.0));
        float vs = blNoise(vec2(x * 0.22 + 5.0, h * 0.022 + t * 0.5)) * 0.55 + blNoise(vec2(x * 0.7, h * 0.07 + t * 1.2)) * 0.45;
        float veil = veilShape * (0.25 + 1.2 * vs * vs) * smoothstep(1.0, 0.86, hn) * (0.55 + 0.45 * spread) * smoothstep(-2.0, 4.0, h);
        // a symmetric fringe of heavier drops falling close to the column
        float fringe = exp(-pow((x - xc) / (w * 1.9 + 1.5), 2.0)) * 0.3 * smoothstep(0.98, 0.5, hn) * (0.5 + 0.8 * vs);
        // --- mist where everything meets the lake
        vec2 md = vec2((x - reach * 0.35) / (16.0 + abs(reach) * 0.5), (h - 1.0) / 7.0);
        float mist = exp(-dot(md, md)) * (0.45 + 0.5 * blNoise(vec2(x * 0.09 - t * 0.25, h * 0.2 + t * 0.1))) * smoothstep(-2.6, -0.5, h);
        float dens = column * 1.6 + head * 1.0 + veil * 2.4 + fringe + mist * 0.6;
        float a = 1.0 - exp(-dens * 1.9);
        if (a < 0.004) discard;
        // --- light: white water in low sun. The sunward flank of the column is brighter; looking towards the sun,
        //     the spray glows (forward scattering); the dense core self-shadows a little.
        vec3 V = normalize(vWorldPos - cameraPosition);
        float fwd = pow(max(dot(V, BL_SUN_DIR), 0.0), 6.0);
        float side = clamp(0.5 + 0.5 * vSunSide * clamp(u, -1.5, 1.5) / 1.5, 0.0, 1.0);
        float thin = 1.0 - smoothstep(0.2, 1.6, dens);
        float direct = mix(0.5 + 0.5 * side, 0.85, thin * 0.6) + 1.6 * fwd * (0.3 + 0.7 * thin);
        vec3 sun = BL_SUN_COLOR * BL_SUN_INTENSITY * 0.30 * direct;
        vec3 amb = (blSkyColor(vec3(0.0, 1.0, 0.0)) * 0.6 + blSkyColor(normalize(vec3(-V.x, 0.25, -V.z))) * 0.4) * 0.75;
        vec3 col = vec3(0.93, 0.95, 0.97) * (sun + amb);
        // --- aerial perspective: the scene fog, then the terrain's haze term (start 1400 m, k 7e-5, see
        //     terrain/leman/material.js AIR_HAZE), both towards the fog colour of this view direction. Seen through a
        //     kilometre of evening air the plume is also thinner: fine spray scatters little light towards a far viewer,
        //     so from Morges and Nyon it is a faint pale stroke, and it only becomes a white column on the Rade.
        float dCam = distance(cameraPosition, vWorldPos), dXZ = distance(cameraPosition.xz, vWorldPos.xz);
        vec3 hazeCol = blFogColor(vWorldPos - cameraPosition);
        col = blApplyFog(col, cameraPosition, vWorldPos);
        col = mix(col, hazeCol, 1.0 - exp(-max(dCam - 1400.0, 0.0) * 0.00007));
        float nearK = 1.0 - smoothstep(520.0, 1250.0, dXZ);
        col = mix(col, hazeCol, 0.5 * (1.0 - nearK));
        float farFade = 1.0 - smoothstep(1000.0, 1500.0, dXZ);     // Geneva is far from Lausanne
        gl_FragColor = vec4(col, a * 0.97 * farFade * mix(0.28, 1.0, nearK));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'props-jet'; mesh.renderOrder = 4;
  L.group.add(mesh);
  return { mesh, x: jp.x, z: jp.z, height: H };
}
