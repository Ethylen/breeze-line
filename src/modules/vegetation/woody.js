// Solid plant parts: palm trunks, pine trunks and limbs, agave rosettes. Everything is merged into ONE
// mesh (one draw call) with a small procedural bark shader that switches pattern on a per-vertex "kind":
//   0 coconut-style palm (smooth grey stem ringed with leaf scars)   1 date-style palm (diamond leaf bases)
//   2 stone pine (reddish plated bark)                                3 agave leaf (glaucous, pale margin)
// Wind: every vertex carries the root of its plant and a bend weight (metres of deflection per unit sway).
import * as THREE from 'three';
import { vertPars, vertEnd, fragPars, fragEnd, depthFragmentSolid } from './shading.js';

/** Growable vertex store for the merged mesh. */
export function createWoodBuilder() {
  const b = { pos: [], nrm: [], uv: [], wind: [], mat: [], idxCast: [], idxRest: [], count: 0 };   // indices: shadow casters / the rest

  /**
   * A tube along `pts` ([x,y,z] centres) with `radii`, `radial` sides. `wind(i)` returns the bend weight of
   * ring i. uv: u around (0..1), v metres along the tube.
   */
  b.tube = (pts, radii, radial, { kind, rnd, root, phase, wind, cap = false, v0 = 0, caster = false }) => {
    const n = pts.length, base = b.count, idx = caster ? b.idxCast : b.idxRest;
    // parallel-transported frame
    let nx = 1, ny = 0, nz = 0, v = v0;
    const t = [0, 1, 0];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)];
      let tx = c[0] - a[0], ty = c[1] - a[1], tz = c[2] - a[2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // remove the tangent component from the previous normal
      const d = nx * tx + ny * ty + nz * tz;
      nx -= d * tx; ny -= d * ty; nz -= d * tz;
      let l = Math.hypot(nx, ny, nz);
      if (l < 1e-4) { nx = t[1] * tz - t[2] * ty; ny = t[2] * tx - t[0] * tz; nz = t[0] * ty - t[1] * tx; l = Math.hypot(nx, ny, nz) || 1; }
      nx /= l; ny /= l; nz /= l;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      if (i > 0) v += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      const w = wind(i), r = radii[i];
      // slope of the radius for the normal (swollen bases, tapering limbs)
      const dr = i < n - 1 ? (radii[i + 1] - r) : (r - radii[i - 1]);
      const seg = i < n - 1 ? Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]) : 1;
      const sl = -dr / Math.max(seg, 1e-3);
      for (let k = 0; k <= radial; k++) {
        const ang = (k / radial) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        const ox = nx * ca + bx * sa, oy = ny * ca + by * sa, oz = nz * ca + bz * sa;
        b.pos.push(pts[i][0] + ox * r, pts[i][1] + oy * r, pts[i][2] + oz * r);
        const ql = Math.hypot(1, sl);
        b.nrm.push((ox + tx * sl) / ql, (oy + ty * sl) / ql, (oz + tz * sl) / ql);
        b.uv.push(k / radial, v);
        b.wind.push(root[0], root[1], phase, w);
        b.mat.push(kind, rnd);
      }
    }
    const row = radial + 1;
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < radial; k++) {
      const a = base + i * row + k, c = a + row;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    b.count += n * row;
    if (cap) {
      // close the top with a fan (a cut limb or the hidden top of a trunk)
      const top = pts[n - 1], ci = b.count;
      b.pos.push(top[0], top[1] + radii[n - 1] * 0.4, top[2]); b.nrm.push(0, 1, 0); b.uv.push(0.5, v); b.wind.push(root[0], root[1], phase, wind(n - 1)); b.mat.push(kind, rnd);
      b.count++;
      const last = base + (n - 1) * row;
      for (let k = 0; k < radial; k++) idx.push(last + k, ci, last + k + 1);
    }
  };

  /** A thick tapering agave leaf: `rows` of 3 vertices (edge, keel, edge). pts: [{p:[x,y,z], side:[x,y,z], up:[x,y,z], w}] */
  b.leaf = (rowsData, { rnd, root, phase }) => {
    const base = b.count, n = rowsData.length;
    for (let i = 0; i < n; i++) {
      const r = rowsData[i], t = i / (n - 1);
      for (let k = -1; k <= 1; k++) {
        const keel = k === 0 ? -0.32 * r.w : 0;       // V-shaped (channelled) cross-section
        b.pos.push(r.p[0] + r.side[0] * r.w * k + r.up[0] * keel, r.p[1] + r.side[1] * r.w * k + r.up[1] * keel, r.p[2] + r.side[2] * r.w * k + r.up[2] * keel);
        const nx = r.up[0] - r.side[0] * k * 0.5, ny = r.up[1] - r.side[1] * k * 0.5, nz = r.up[2] - r.side[2] * k * 0.5, l = Math.hypot(nx, ny, nz) || 1;
        b.nrm.push(nx / l, ny / l, nz / l);
        b.uv.push(k * 0.5 + 0.5, t);
        b.wind.push(root[0], root[1], phase, 0.012 * t * t);
        b.mat.push(3, rnd);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < 2; k++) {
      const a = base + i * 3 + k, c = a + 3;
      b.idxRest.push(a, a + 1, c, a + 1, c + 1, c);
    }
    b.count += n * 3;
  };

  return b;
}

const WIND = /* glsl */`
attribute vec4 aWind;        // root x, root z, phase, bend weight (m)
vec3 woodWind(vec3 p) {
  p.xz += blSway(aWind.xy, uTime, aWind.z) * aWind.w;
  return p;
}`;

const VERT = (GLSL) => /* glsl */`
${vertPars(GLSL)}
${WIND}
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec2 aMat;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vMat;
void main() {
  vec3 wp = woodWind(position);
  vN = aNormal; vUv = aUv; vMat = aMat;
  ${vertEnd}
}`;

const FRAG = (GLSL, extraKinds = '') => /* glsl */`
${fragPars(GLSL)}
varying vec3 vN;
varying vec2 vUv;
varying vec2 vMat;
void main() {
  vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float kind = vMat.x, rnd = vMat.y;
  float u = vUv.x, v = vUv.y;
  vec3 alb; float ao = 1.0, tiltY = 0.0, gloss = 0.0;
  if (kind < 0.5) {
    // coconut: leaf-scar rings every ~10 cm, fine vertical fibres, lichen blotches
    float ring = fract(v * 9.5 + 0.22 * blNoise(vec2(u * 7.0, v * 2.0)) + rnd);
    float ringVis = 1.0 - smoothstep(0.25, 0.7, fwidth(v * 9.5));          // rings melt into a flat tone far away
    float land = mix(0.8, smoothstep(0.0, 0.1, ring) * smoothstep(1.0, 0.9, ring), ringVis);
    float fib = blNoise(vec2(u * 46.0, v * 3.0 + rnd * 9.0));
    alb = mix(vec3(0.15, 0.125, 0.10), vec3(0.285, 0.245, 0.195), land) * (0.78 + 0.44 * fib);
    alb = mix(alb, vec3(0.33, 0.31, 0.25), 0.4 * smoothstep(0.58, 0.8, blNoise(vec2(u * 5.0 + rnd * 7.0, v * 0.9))));
    ao = 0.72 + 0.28 * land;
    tiltY = (smoothstep(0.1, 0.0, ring) - smoothstep(0.9, 1.0, ring)) * 0.5 * ringVis;
  } else if (kind < 1.5) {
    // date palm: staggered diamond leaf bases ("boots"), each a small upward-pointing scale
    vec2 q = vec2(u * 12.0, v * 5.2);
    q.x += 0.5 * floor(q.y);
    vec2 f = fract(q);
    float scale = smoothstep(0.0, 0.2, f.y) * smoothstep(0.52, 0.34, abs(f.x - 0.5) + f.y * 0.22);
    float h = blHash12(floor(q) + rnd * 17.0);
    alb = mix(vec3(0.045, 0.036, 0.03), mix(vec3(0.21, 0.165, 0.115), vec3(0.30, 0.25, 0.185), h), scale * (0.45 + 0.55 * f.y));
    alb *= 0.8 + 0.4 * blNoise(vec2(u * 60.0, v * 9.0));
    ao = 0.5 + 0.5 * scale;
    tiltY = (0.5 - f.y) * scale * 1.1;
  } else if (kind < 2.5) {
    // stone pine: thick orange-brown plates split by deep dark fissures, grey weathered faces
    vec2 q = vec2(u * 7.0, v * 1.5 + rnd * 5.0);
    float n1 = blNoise(q), n2 = blNoise(q * 2.3 + 7.7);
    float cell = abs(n1 - 0.5) * 2.0 * 0.65 + abs(n2 - 0.5) * 2.0 * 0.35;
    float fiss = 1.0 - smoothstep(0.02, 0.09, cell);
    float flake = blNoise(vec2(u * 31.0, v * 8.0));
    alb = mix(vec3(0.225, 0.118, 0.07), vec3(0.20, 0.165, 0.14), smoothstep(0.35, 0.75, flake));
    alb *= 0.75 + 0.5 * blNoise(vec2(u * 12.0 + 3.0, v * 14.0));
    alb = mix(alb, vec3(0.05, 0.034, 0.028), fiss);
    ao = 1.0 - 0.45 * fiss;
  }${extraKinds} else {
    // agave: glaucous blue-green with a waxy bloom, paler towards the tip, creamy spined margin
    float edge = abs(u - 0.5) * 2.0;
    alb = mix(vec3(0.095, 0.15, 0.115), vec3(0.19, 0.25, 0.195), smoothstep(0.0, 1.0, v) * 0.7 + 0.3 * rnd);
    alb *= 0.85 + 0.3 * blNoise(vec2(u * 3.0 + rnd * 20.0, v * 22.0));
    alb = mix(alb, vec3(0.34, 0.32, 0.17), smoothstep(0.80, 0.93, edge) * 0.8);
    ao = mix(0.35, 1.0, smoothstep(0.0, 0.45, v));
    gloss = 0.25;
  }
  N = normalize(N + vec3(0.0, tiltY, 0.0));
  float ndl = dot(N, BL_SUN_DIR);
  float shadow = getShadowMask();
  vec3 col = alb * ao * (vegAmbient(N) + uSunColor * RECIPROCAL_PI * max(ndl, 0.0) * shadow);
  vec3 Hv = normalize(BL_SUN_DIR + V);
  col += uSunColor * shadow * gloss * 0.08 * pow(max(dot(N, Hv), 0.0), 18.0) * step(0.0, ndl);
  gl_FragColor = vec4(col, 1.0);
  ${fragEnd}
}`;

const DEPTH_VERT = (GLSL) => /* glsl */`
${GLSL.common}
uniform float uTime;
${WIND}
void main() { gl_Position = projectionMatrix * viewMatrix * vec4(woodWind(position), 1.0); }`;

/**
 * Build the merged mesh. Shadow casting is restricted to the tubes added with `caster: true`.
 * extraKinds: optional GLSL ` else if (kind > 3.5 ...) { ... }` branches for more bark kinds (the Léman route).
 */
export function createWoodMesh(ctx, shading, b, extraKinds = '') {
  const { GLSL, quality } = ctx;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('aNormal', new THREE.Float32BufferAttribute(b.nrm, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(b.wind, 4));
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(b.mat, 2));
  const casterIndexCount = b.idxCast.length, idx = b.idxCast.concat(b.idxRest);
  g.setIndex(b.count > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  const material = new THREE.ShaderMaterial({
    name: 'veg-wood', uniforms: shading.litUniforms(), lights: true, fog: false, side: THREE.DoubleSide,
    vertexShader: VERT(GLSL), fragmentShader: FRAG(GLSL, extraKinds),
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'vegetation-wood';
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = !!quality.shadows && casterIndexCount > 0;
  if (mesh.castShadow) {
    mesh.customDepthMaterial = new THREE.ShaderMaterial({
      name: 'veg-wood-depth', uniforms: { uTime: shading.uniforms.uTime }, side: THREE.DoubleSide,
      vertexShader: DEPTH_VERT(GLSL), fragmentShader: depthFragmentSolid,
    });
    limitShadowRange(mesh, casterIndexCount);
  }
  return { mesh, triangles: idx.length / 3 };
}

/** Only the first `indexCount` indices of a merged mesh (the plants near the railway) are drawn into the shadow map. */
export function limitShadowRange(mesh, indexCount) {
  const range = mesh.geometry.drawRange;
  let start = 0, count = Infinity;
  mesh.onBeforeShadow = () => { start = range.start; count = range.count; range.start = 0; range.count = indexCount; };
  mesh.onAfterShadow = () => { range.start = start; range.count = count; };
}
