// Tileable textures rendered once on the GPU at load:
//
//   ripple texture (RGBA16F, mip-mapped):  RG = slope of a wind-sea snapshot (unit RMS, +u = downwind)
//                                          B  = its height (roughly -1..1)
//                                          A  = |slope|^2  -> lets the shader recover the slope variance that
//                                               mip-mapping averages away (LEAN mapping): the sun glitter
//                                               widens with distance instead of vanishing
//   foam texture (RGBA8, mip-mapped):      R, G = two cellular "lace" patterns (1 on cell walls, 0 in the holes)
//                                          B = soft clumpy noise,  A = caustic network
import { makeRng } from '../../core/noise.js';
import { glf } from './waves.js';

function renderToTexture(THREE, renderer, size, fragmentShader, type) {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    type, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace,
    depthBuffer: false, stencilBuffer: false,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true,
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader,
  });
  const quad = new THREE.Mesh(geo, mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  renderer.autoClear = true;
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = prevAutoClear;
  geo.dispose(); mat.dispose();
  return rt.texture;
}

/** A frozen wind-sea: a few dozen directional waves with integer wave vectors (so it tiles). */
export function bakeRippleTexture(ctx, size, anisotropy) {
  const { THREE, renderer, CONFIG } = ctx;
  const rng = makeRng((CONFIG.seed % 100000) + 911);
  const N = 56, K0 = 3, K1 = 64;
  let lines = '', varSum = 0, hSum = 0;
  const HARM = 0.24; // second harmonic: sharper crests, flatter troughs
  for (let i = 0; i < N; i++) {
    const kmag = K0 * Math.pow(K1 / K0, (i + rng()) / N);
    const spread = 0.30 + 0.55 * (i / N);                       // short waves are less directional
    const ang = (rng() + rng() + rng() - 1.5) * 1.6 * spread;
    let kx = Math.round(kmag * Math.cos(ang)), kz = Math.round(kmag * Math.sin(ang));
    if (kx === 0 && kz === 0) kx = 1;
    const k = Math.hypot(kx, kz);
    const a = Math.pow(k, -0.2) * (0.55 + 0.9 * rng()) / k;      // roughly equal slope per octave
    const ph = rng() * 6.283185;
    varSum += 0.5 * (a * 6.283185 * k) ** 2 * (1 + 4 * HARM * HARM);
    hSum += 0.5 * a * a;
    lines += `  th = dot(uv, vec2(${glf(kx)}, ${glf(kz)})) * 6.283185 + ${glf(ph)}; s = sin(th); c = cos(th);\n`
      + `  h += ${glf(a)} * (c + ${glf(HARM)} * (2.0 * c * c - 1.0));\n`
      + `  g -= ${glf(a * 6.283185)} * vec2(${glf(kx)}, ${glf(kz)}) * (s + ${glf(4 * HARM)} * s * c);\n`;
  }
  const slopeNorm = 1 / Math.sqrt(varSum), heightNorm = 1 / (2.2 * Math.sqrt(hSum));
  const frag = /* glsl */`
    precision highp float;
    varying vec2 vUv;
    void main() {
      vec2 uv = vUv;
      float h = 0.0, th, s, c;
      vec2 g = vec2(0.0);
${lines}
      g *= ${glf(slopeNorm)};
      gl_FragColor = vec4(g, h * ${glf(heightNorm)}, dot(g, g));
    }`;
  const tex = renderToTexture(THREE, renderer, size, frag, THREE.HalfFloatType);
  tex.anisotropy = anisotropy;
  return tex;
}

export function bakeFoamTexture(ctx, size, anisotropy) {
  const { THREE, renderer } = ctx;
  const frag = /* glsl */`
    precision highp float;
    varying vec2 vUv;
    vec2 hash2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
    float hash1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    // tileable value noise / fbm (period = cells)
    float vnoise(vec2 p, float cells, float seed) {
      vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      float a = hash1(mod(i, cells) + seed), b = hash1(mod(i + vec2(1.0, 0.0), cells) + seed);
      float c = hash1(mod(i + vec2(0.0, 1.0), cells) + seed), d = hash1(mod(i + vec2(1.0, 1.0), cells) + seed);
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }
    float fbm(vec2 uv, float cells, float seed) {
      float a = 0.5, s = 0.0;
      for (int i = 0; i < 4; i++) { s += a * vnoise(uv * cells, cells, seed); cells *= 2.0; a *= 0.5; seed += 17.0; }
      return s / 0.9375;
    }
    // tileable Worley: distance to the nearest cell wall, 0 on the wall .. ~1 in the middle of a cell
    float cellWall(vec2 uv, float cells, float seed) {
      vec2 p = uv * cells, ip = floor(p), fp = fract(p);
      float f1 = 9.0, f2 = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 r = o + hash2(mod(ip + o, cells) + seed) - fp;
        float d = dot(r, r);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
      }
      return clamp((sqrt(f2) - sqrt(f1)) * 1.25, 0.0, 1.0);
    }
    // lace: walls of two cell sizes; coarse cells carry the structure, small bubbles fill it in
    float lace(vec2 uv, float cells, float seed) {
      vec2 w = vec2(fbm(uv + 0.37, 6.0, seed + 3.0), fbm(uv + 0.71, 6.0, seed + 9.0)) - 0.5;
      vec2 q = uv + w * 0.055;
      float a = cellWall(q, cells, seed), b = cellWall(q + 0.5, cells * 2.7, seed + 31.0);   // 2.7x: must stay an integer cell count
      float v = 1.0 - min(a, mix(1.0, b, 0.55) );
      return clamp(v - 0.18 * (1.0 - fbm(uv, 12.0, seed + 5.0)) * (1.0 - v) * 2.0, 0.0, 1.0);
    }
    // caustic network (tileable): after the classic "water turbulence" iteration
    float caustic(vec2 uv) {
      const float TAU = 6.28318530718;
      vec2 p = mod(uv * TAU * 3.0, TAU * 3.0) - 250.0;
      vec2 i = p; float c = 1.0; const float inten = 0.005;
      for (int n = 0; n < 5; n++) {
        float t = 1.7 * (1.0 - 3.5 / float(n + 1));
        i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
        c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
      }
      c /= 5.0; c = 1.17 - pow(c, 1.4);
      return clamp(pow(abs(c), 8.0), 0.0, 1.0);
    }
    void main() {
      float r = lace(vUv, 10.0, 1.0);
      float g = lace(vUv.yx + 0.31, 10.0, 57.0);
      float b = fbm(vUv, 5.0, 23.0);
      gl_FragColor = vec4(r, g, b, caustic(vUv));
    }`;
  const tex = renderToTexture(THREE, renderer, size, frag, THREE.UnsignedByteType);
  tex.anisotropy = anisotropy;
  return tex;
}
