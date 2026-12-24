// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) post-processing: HDR render -> bloom -> tone mapping/output.
// Publishes ctx.shared.post = { render(frame), setSize(w, h, dpr), composer }.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export async function create(ctx) {
  const { renderer, scene, camera, quality } = ctx;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality.level >= 2 ? 4 : 2 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.7, 1.0);
  if (quality.bloom) composer.addPass(bloom);
  composer.addPass(new OutputPass());
  ctx.shared.post = {
    composer, bloom,
    render() { composer.render(); },
    setSize(w, h, dpr) { composer.setPixelRatio(dpr); composer.setSize(w, h); },
  };
  return {};
}
