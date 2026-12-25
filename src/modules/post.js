// Post-processing: HDR scene -> bloom -> lens/film finish (light shafts, grade, vignette, grain,
// tone mapping, sRGB).  Publishes ctx.shared.post = { render(frame), setSize(w, h, dpr), setFade(v), composer }.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const FinishShader = {
  name: 'BreezeFinish',
  uniforms: {
    tDiffuse: { value: null },
    tGlare: { value: null },            // blurred bright pass (from the bloom chain)
    uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
    uSunAmount: { value: 0 },           // 0 when the sun is behind the camera
    uShafts: { value: 0.5 },
    uAspect: { value: 16 / 9 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uExposure: { value: 1 },
    uGrain: { value: 0.035 },
    uVignette: { value: 0.32 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse, tGlare;
    uniform vec2 uSunUv;
    uniform float uSunAmount, uShafts, uAspect, uTime, uFade, uExposure, uGrain, uVignette;
    varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    // (three injects colorspace_pars_fragment into every ShaderMaterial itself)

    float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      // very slight lateral chromatic aberration towards the corners
      float r2 = dot(c, c);
      vec2 ca = c * r2 * 0.006;
      vec3 col = vec3(texture2D(tDiffuse, uv + ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - ca).b);

      // light shafts: march the glare buffer towards the sun
      #ifdef SHAFTS
      if (uSunAmount > 0.001) {
        vec2 d = (uSunUv - uv);
        float dist = length(d * vec2(uAspect, 1.0));
        vec2 stepv = d / float(SHAFT_STEPS) * 0.85;
        float jitter = hash(gl_FragCoord.xy + fract(uTime) * 17.0);
        vec2 p = uv + stepv * jitter;
        vec3 acc = vec3(0.0);
        float w = 1.0, wsum = 0.0;
        for (int i = 0; i < SHAFT_STEPS; i++) {
          // only glare close to the sun itself may throw shafts (not lamps or ceiling lights)
          float nearSun = 1.0 - smoothstep(0.10, 0.34, length((p - uSunUv) * vec2(uAspect, 1.0)));
          acc += texture2D(tGlare, clamp(p, 0.001, 0.999)).rgb * w * nearSun;
          wsum += w; w *= 0.93; p += stepv;
        }
        acc /= wsum;
        col += acc * uShafts * uSunAmount * exp(-dist * 1.1);
      }
      #endif

      col *= uExposure;
      // vignette (in linear light, before the curve)
      col *= 1.0 - uVignette * smoothstep(0.18, 0.95, r2 * 2.2);

      col = ACESFilmicToneMapping(col);
      // grade: a little contrast and saturation back after the filmic curve, warm highlights, cool shadows
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.14);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);
      col *= mix(vec3(0.97, 0.99, 1.05), vec3(1.035, 1.0, 0.955), smoothstep(0.05, 0.8, luma));
      col = clamp(col, 0.0, 1.0);
      gl_FragColor = sRGBTransferOETF(vec4(col, 1.0));
      // film grain, weaker in the highlights
      float g = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5;
      gl_FragColor.rgb += g * uGrain * (1.0 - 0.6 * luma);
      gl_FragColor.rgb *= 1.0 - uFade;
    }`,
};

export async function create(ctx) {
  const { renderer, scene, camera, quality, CONFIG, uniforms } = ctx;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const samples = quality.level >= 2 ? 4 : (quality.mobile ? 0 : 2);
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  // only genuinely hot pixels bloom (sun, glitter, lamps): the sky must keep its colour
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.2, 0.62, 2.4);
  composer.addPass(bloom);

  const finish = new ShaderPass(FinishShader);
  const shafts = quality.level >= 1;
  finish.material.defines = { ACES_FILMIC_TONE_MAPPING: '', SHAFT_STEPS: quality.level >= 2 ? 20 : 12 };
  if (shafts) finish.material.defines.SHAFTS = '';
  finish.material.toneMapped = false;
  finish.uniforms.tGlare.value = bloom.renderTargetsVertical[Math.min(1, bloom.renderTargetsVertical.length - 1)].texture;
  finish.uniforms.uExposure.value = CONFIG.post.exposure;
  finish.uniforms.uShafts.value = 0.55;
  if (ctx.debug.still) finish.uniforms.uGrain.value = 0.02;
  composer.addPass(finish);

  const sunNdc = new THREE.Vector3(), fwd = new THREE.Vector3();
  let fade = 0;
  ctx.shared.post = {
    composer, bloom, finish,
    setFade(v) { fade = v; },
    render(frame) {
      // where is the sun on screen?
      camera.getWorldDirection(fwd);
      const facing = fwd.dot(CONFIG.sun.dir);
      sunNdc.copy(camera.position).addScaledVector(CONFIG.sun.dir, 5000).project(camera);
      finish.uniforms.uSunUv.value.set(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5);
      const off = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y));
      finish.uniforms.uSunAmount.value = facing > 0 ? THREE.MathUtils.smoothstep(facing, 0.3, 0.8) * (1 - THREE.MathUtils.smoothstep(off, 1.0, 1.5)) : 0;
      finish.uniforms.uAspect.value = camera.aspect;
      finish.uniforms.uTime.value = uniforms.uTime.value;
      finish.uniforms.uFade.value = fade;
      // inside the train the ceiling lights fill the frame: keep their bloom from fogging the picture
      const targetBloom = ctx.shared.director?.interior ? 0.06 : 0.2;
      bloom.strength += (targetBloom - bloom.strength) * (ctx.debug.still ? 1 : 0.2);
      composer.render();
    },
    setSize(w, h, dpr) { composer.setPixelRatio(dpr); composer.setSize(w, h); },
  };
  return {};
}
