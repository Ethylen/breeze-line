// Shared toolkit of the props module: a merging geometry builder, the two surface materials
// (solid + cloth, each optionally with rigid "dynamic" matrices) and the additive glow sprites.
//
// Vertex format written by Builder:
//   position, normal, uv (METRES on the surface, so the procedural patterns have real scale),
//   color (linear albedo, or the light colour for emissive parts),
//   aFx   = (emissive gain, roughness, surface id (SURF.*), metalness)
//   aWind = (flutter amplitude m, phase, droop m, 0)            cloth builders only
//   aDyn  = (matrix index, weight 0..1)                          dynamic builders only
import * as THREE from 'three';

export const SURF = { PAINT: 0, STUCCO: 1, PLANKS: 2, TILES: 3, STONE: 4, METAL: 5, GLASS: 6, CLOTH: 7, WINDOW: 8, NET: 9 };
export const DYN_MAX = 16;

const _c = new THREE.Color();
/** sRGB hex -> linear [r, g, b] (optionally scaled). */
export function C(hex, k = 1) { _c.set(hex); return [_c.r * k, _c.g * k, _c.b * k]; }

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
/** Rigid transform: translate (x, y, z) then rotate YXZ. Returns a NEW matrix. */
export function T(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s);
}
/** parent * child (new matrix). */
export function mul(a, b) { return new THREE.Matrix4().multiplyMatrices(a, b); }

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();
const _vx = { amp: 0, droop: 0, w: 1, shade: 1 };

export class Builder {
  constructor({ wind = false, dyn = false } = {}) {
    this.wind = wind; this.dyn = dyn;
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.fx = []; this.wnd = []; this.dy = []; this.idx = [];
    this.count = 0; this.parts = 0;
  }
  get triangles() { return this.idx.length / 3; }

  /**
   * Append a geometry transformed by matrix m.
   * o: { color:[r,g,b], emis, rough, surf, metal, s:[sx,sy,sz] (pre-scale), uvScale:[su,sv] (use the
   *      geometry's own uv times this; default = box-projected metric uv), uvSwap, wind:[amp, phase, droop],
   *      dyn (matrix index), vert(localPos, out{amp,droop,w,shade}) per-vertex tweak }
   */
  add(geom, m, o = {}) {
    const P = geom.attributes.position, N = geom.attributes.normal, U = geom.attributes.uv, I = geom.index;
    const col = o.color || [0.5, 0.5, 0.5];
    const emis = o.emis || 0, rough = o.rough ?? 0.8, surf = o.surf || 0, metal = o.metal || 0;
    const sx = o.s ? o.s[0] : 1, sy = o.s ? o.s[1] : 1, sz = o.s ? o.s[2] : 1;
    const base = this.count;
    const off = (this.parts++ * 0.618034) % 1 * 5.0;
    _nm.getNormalMatrix(m);
    const flip = m.determinant() * sx * sy * sz < 0;
    const wind = o.wind || [0, 0, 0];
    for (let i = 0; i < P.count; i++) {
      const lx = P.getX(i) * sx, ly = P.getY(i) * sy, lz = P.getZ(i) * sz;
      let nx = N.getX(i) / sx, ny = N.getY(i) / sy, nz = N.getZ(i) / sz;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      // surface coordinates in metres
      let u, v;
      if (o.uvScale) { u = U.getX(i) * o.uvScale[0]; v = U.getY(i) * o.uvScale[1]; }
      else {
        const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        if (ay > 0.7) { u = lx; v = lz; } else if (ax > az) { u = lz; v = ly; } else { u = lx; v = ly; }
        u += off; v += off * 0.37;
      }
      if (o.uvSwap) { const t = u; u = v; v = t; }
      _vx.amp = wind[0]; _vx.droop = wind[2]; _vx.w = 1; _vx.shade = 1;
      if (o.vert) o.vert(_v.set(lx, ly, lz), _vx);
      _v.set(lx, ly, lz).applyMatrix4(m);
      _n.set(nx, ny, nz).applyMatrix3(_nm).normalize();
      this.pos.push(_v.x, _v.y, _v.z); this.nor.push(_n.x, _n.y, _n.z); this.uv.push(u, v);
      this.col.push(col[0] * _vx.shade, col[1] * _vx.shade, col[2] * _vx.shade);
      this.fx.push(emis, rough, surf, metal);
      if (this.wind) this.wnd.push(_vx.amp, wind[1], _vx.droop, 0);
      if (this.dyn) this.dy.push(o.dyn ?? 0, o.dyn === undefined ? 0 : _vx.w);
    }
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i += 3) {
      const a = base + (I ? I.getX(i) : i), b = base + (I ? I.getX(i + 1) : i + 1), c = base + (I ? I.getX(i + 2) : i + 2);
      if (flip) this.idx.push(a, c, b); else this.idx.push(a, b, c);
    }
    this.count += P.count;
    return this;
  }

  /** Centred box of size (w, h, d) placed by m. */
  box(w, h, d, m, o = {}) { return this.add(UNIT_BOX, m, { ...o, s: [w, h, d] }); }
  /** Box centred at (x, y, z) with optional yaw. */
  boxAt(x, y, z, w, h, d, o = {}, ry = 0) { return this.box(w, h, d, T(x, y, z, ry), o); }
  /** Upright (in m's frame) cylinder / cone with its BASE at the origin of m. */
  cyl(rBot, rTop, h, seg, m, o = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, !!o.open);
    g.translate(0, h / 2, 0);
    return this.add(g, m, { uvScale: [Math.PI * (rBot + rTop), h], ...o });
  }
  /** Round bar between two points. */
  bar(ax, ay, az, bx, by, bz, r, o = {}, seg = 5) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    _q.setFromUnitVectors(_p.set(0, 1, 0), _v.set(dx / len, dy / len, dz / len));
    const m = new THREE.Matrix4().compose(_p.set(ax, ay, az), _q, _s);
    return this.cyl(r, o.r2 ?? r, len, seg, m, { open: true, ...o });
  }
  /** Square-section beam between two points (width w across, height h). */
  beam(ax, ay, az, bx, by, bz, w, h, o = {}) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(dx, dz), pitch = -Math.asin(dy / len);
    return this.box(w, h, len, T((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, yaw, pitch), o);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aFx', new THREE.Float32BufferAttribute(this.fx, 4));
    if (this.wind) g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.wnd, 4));
    if (this.dyn) g.setAttribute('aDyn', new THREE.Float32BufferAttribute(this.dy, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------------------------------------------
// Surface material (MeshStandardMaterial + procedural weathering / patterns / wind / rigid matrices)
// ---------------------------------------------------------------------------------------------------
const SURFACE_GLSL = /* glsl */`
// Procedural surface detail. uv is in metres. Returns albedo, roughness offset, bump height (m),
// emissive mask. "lod" (0 near .. 1 far) blends patterns towards their mean so nothing aliases.
void prSurface(float id, vec2 uv, float lod, inout vec3 alb, out float dRough, out float hgt, out float emisMask, out float cut) {
  float n1 = blNoise(uv * 1.3 + 7.1);
  float n2 = blNoise(uv * 9.0);
  float n3 = blNoise(uv * 47.0);
  dRough = 0.0; hgt = 0.0; emisMask = 1.0; cut = 0.0;
  float near = 1.0 - lod;
  if (id < 0.5) {                                   // paint
    alb *= 0.88 + 0.16 * n1 + 0.06 * n2 * near;
    dRough = (n2 - 0.5) * 0.14;
  } else if (id < 1.5) {                            // lime-washed render
    float streak = blNoise(vec2(uv.x * 2.4, uv.y * 0.2) + 3.0);
    alb *= 0.80 + 0.14 * n1 + 0.10 * streak + 0.05 * n3 * near;
    alb = mix(alb, alb * vec3(0.78, 0.70, 0.60), smoothstep(0.52, 0.85, streak * 0.6 + n1 * 0.5) * 0.45);
    hgt = (n3 * 0.003 + n2 * 0.005) * near;
  } else if (id < 2.5) {                            // timber planks running along u, 0.145 m wide
    float row = uv.y / 0.145, ri = floor(row), rf = fract(row);
    float rnd = blHash11(ri * 7.13 + 1.7);
    float gap = smoothstep(0.0, 0.07, rf) * smoothstep(1.0, 0.93, rf);
    float grain = blNoise(vec2(uv.x * 3.0 + rnd * 31.0, uv.y * 95.0));
    float pat = (0.74 + 0.38 * rnd) * (0.84 + 0.24 * grain) * mix(0.3, 1.0, gap);
    alb *= mix(pat, 0.9, lod) * (0.9 + 0.16 * n1);
    alb = mix(alb, vec3(dot(alb, vec3(0.3333))) * vec3(1.03, 1.0, 0.95), 0.3 + 0.3 * n1);   // sun-silvered
    hgt = (gap * 0.006 + grain * 0.0015) * near;
    dRough = 0.06 * grain;
  } else if (id < 3.5) {                            // terracotta barrel tiles: columns down the slope (v)
    float cu = uv.x / 0.21, ci = floor(cu), cf = fract(cu);
    float cv = uv.y / 0.36, vi = floor(cv), vf = fract(cv);
    float barrel = sin(cf * 3.14159);
    float rnd = blHash12(vec2(ci, vi) + 0.5);
    float lip = smoothstep(0.0, 0.14, vf);
    float pat = (0.66 + 0.6 * rnd) * (0.5 + 0.5 * barrel) * mix(0.5, 1.0, lip);
    alb *= mix(pat, 0.72, lod) * (0.85 + 0.3 * n1);
    alb = mix(alb, alb * vec3(0.60, 0.64, 0.52), smoothstep(0.55, 0.95, blNoise(uv * 0.55 + 2.0)) * 0.55);  // lichen, soot
    hgt = (barrel * 0.03 + (1.0 - vf) * 0.012) * near;
    dRough = 0.08 * rnd;
  } else if (id < 4.5) {                            // coursed stone blocks
    float rowf = uv.y / 0.31, ri = floor(rowf);
    float colf = uv.x / 0.62 + 0.5 * mod(ri, 2.0);
    vec2 f = vec2(fract(colf), fract(rowf));
    float rnd = blHash12(vec2(floor(colf), ri) + 0.5);
    float mortar = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.1, f.y) * smoothstep(1.0, 0.9, f.y);
    float pat = (0.78 + 0.32 * rnd) * mix(0.58, 1.0, mortar);
    alb *= mix(pat, 0.9, lod) * (0.86 + 0.2 * n1) * (0.94 + 0.1 * n2 * near);
    hgt = (mortar * 0.012 + n3 * 0.003) * near;
  } else if (id < 5.5) {                            // painted metal with rust runs
    alb *= 0.9 + 0.12 * n1;
    float rust = smoothstep(0.62, 0.86, blNoise(vec2(uv.x * 3.0, uv.y * 0.7) + 1.0) * 0.7 + n2 * 0.4);
    alb = mix(alb, vec3(0.16, 0.07, 0.03), rust * 0.6);
    dRough = rust * 0.5;
  } else if (id < 6.5) {                            // unlit window: dark glass behind painted glazing bars (uv 0..1)
    float bars = step(0.035, abs(uv.x - 0.5)) * step(0.025, abs(uv.y - 0.5)) * step(0.06, uv.x) * step(uv.x, 0.94) * step(0.05, uv.y) * step(uv.y, 0.95);
    alb = mix(vec3(0.55, 0.52, 0.47), alb, bars);
    dRough = (1.0 - bars) * 0.6;
  } else if (id < 7.5) {                            // woven cloth
    alb *= 0.9 + 0.1 * n2 + 0.05 * n1;
  } else if (id < 8.5) {                            // lit window (uv 0..1): glazing bars, curtain, warm falloff
    float bars = step(0.035, abs(uv.x - 0.5)) * step(0.025, abs(uv.y - 0.5)) * step(0.06, uv.x) * step(uv.x, 0.94) * step(0.05, uv.y) * step(uv.y, 0.95);
    float curtain = 0.55 + 0.45 * smoothstep(0.12, 0.3, abs(uv.x - 0.5) + 0.1 * sin(uv.y * 23.0));
    emisMask = bars * mix(1.0, 0.45, curtain) * (0.75 + 0.35 * uv.y);
    alb = mix(vec3(0.5, 0.47, 0.42), vec3(0.03), bars);
  } else {                                          // net: square mesh, 10 cm
    vec2 g = abs(fract(uv / 0.1) - 0.5);
    float thread = 1.0 - smoothstep(0.34, 0.44, max(g.x, g.y));
    cut = mix(thread, 0.72, lod) ;
  }
}
`;

/**
 * The props surface material. Variants: cloth (double sided, back-lit, wind flutter) and dyn
 * (vertices follow one of DYN_MAX rigid matrices supplied in dynUniform.value).
 */
export function makeSurfaceMaterial(ctx, { cloth = false, dyn = false, dynUniform = null } = {}) {
  const { GLSL, uniforms } = ctx;
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0,
    side: cloth ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    if (dyn) shader.uniforms.uDyn = dynUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        attribute vec4 aFx;
        varying vec4 vFx;
        varying vec2 vPUv;
        uniform float uTime;
        ${cloth ? 'attribute vec4 aWind;' : ''}
        ${dyn ? `attribute vec2 aDyn; uniform mat4 uDyn[${DYN_MAX}];` : ''}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`#include <beginnormal_vertex>
        vec3 prPos = position;
        vFx = aFx; vPUv = uv;
        ${cloth ? /* glsl */`
        {
          // travelling ripples: the wave coordinate runs downwind, the cloth moves along its normal
          vec3 wp = position;
          ${dyn ? 'wp = (uDyn[int(aDyn.x + 0.5)] * vec4(position, 1.0)).xyz;' : ''}
          float g = blGust(wp.xz, uTime);
          float k = 3.4;
          float ph = dot(position.xz, BL_WIND_DIR) * k + position.y * 1.3 - uTime * 9.5 + aWind.y;
          float A = aWind.x * (0.45 + 0.9 * g);
          float d = sin(ph) * A + sin(ph * 2.3 + 1.7) * A * 0.35;
          float slope = (cos(ph) + cos(ph * 2.3 + 1.7) * 0.8) * k * A;
          vec3 tw = vec3(BL_WIND_DIR.x, 0.0, BL_WIND_DIR.y);
          tw -= objectNormal * dot(tw, objectNormal);
          prPos += objectNormal * d;
          prPos.y -= aWind.z * (1.0 - g);
          objectNormal = normalize(objectNormal - tw * slope);
        }` : ''}
        ${dyn ? /* glsl */`
        {
          mat4 dm = uDyn[int(aDyn.x + 0.5)];
          prPos = mix(prPos, (dm * vec4(prPos, 1.0)).xyz, aDyn.y);
          objectNormal = normalize(mix(objectNormal, mat3(dm) * objectNormal, step(0.999, aDyn.y)));
        }` : ''}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = prPos;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${GLSL.common}
        varying vec4 vFx;
        varying vec2 vPUv;
        ${SURFACE_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        float prRough, prHgt, prEmis, prCut;
        {
          float fw = length(fwidth(vPUv));
          float lod = smoothstep(0.04, 0.2, fw);
          prSurface(vFx.z, vPUv, lod, diffuseColor.rgb, prRough, prHgt, prEmis, prCut);
        }
        ${cloth ? 'if (vFx.z > 8.5 && prCut < 0.5) discard;' : ''}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vFx.y + prRough, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFx.w;')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          // bump from the procedural height (metres), scale-correct
          vec3 sp = -vViewPosition;
          vec3 sx = dFdx(sp), sy = dFdy(sp);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(prHgt) * r1 + dFdy(prHgt) * r2);
          vec3 bumped = abs(det) * normal - grad;                // det is 0 when the surface is smaller than a pixel
          float bumpLen2 = dot(bumped, bumped);
          if (bumpLen2 > 1e-30) normal = bumped * inversesqrt(bumpLen2);
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * vFx.x * prEmis;
        ${cloth ? /* glsl */`
        {
          // back-lit cloth: sunlight that reaches the far side shines through
          vec3 sunV = normalize((viewMatrix * vec4(BL_SUN_DIR, 0.0)).xyz);
          float through = max(dot(-normal, sunV), 0.0);
          totalEmissiveRadiance += diffuseColor.rgb * BL_SUN_COLOR * (BL_SUN_INTENSITY * 0.3183 * 0.62 * through);
        }` : ''}`);
  };
  mat.customProgramCacheKey = () => `props-surface-${cloth ? 1 : 0}-${dyn ? 1 : 0}`;
  return mat;
}

// ---------------------------------------------------------------------------------------------------
// Glow sprites: additive halos around lamps, fake light pools on the ground, the lighthouse lens flash
// ---------------------------------------------------------------------------------------------------
export class GlowBuilder {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.par = []; this.idx = []; this.count = 0; }
  _quad(x, y, z, size, color, kind, extra = 0) {
    const b = this.count;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.pos.push(x, y, z); this.uv.push(u, v); this.col.push(color[0], color[1], color[2]); this.par.push(size, kind, extra, 0);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.count += 4;
  }
  /** Camera-facing halo of radius `size` metres. */
  halo(x, y, z, size, color) { this._quad(x, y, z, size, color, 0); }
  /** Horizontal light pool (radius metres) lying on a surface at height y. */
  pool(x, y, z, size, color) { this._quad(x, y, z, size, color, 1); }
  /** Lighthouse lens: flashes when the rotating beam points at the camera. */
  lens(x, y, z, size, color) { this._quad(x, y, z, size, color, 2); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPar', new THREE.Float32BufferAttribute(this.par, 4));
    g.setIndex(this.idx);
    return g;
  }
}

export function makeGlowMaterial(ctx, beamAngle) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uBeam: beamAngle },
    vertexShader: /* glsl */`
      attribute vec4 aPar;
      attribute vec3 color;
      uniform float uBeam;
      varying vec2 vUv;
      varying vec3 vCol;
      varying vec3 vWorldPos;
      varying float vKind;
      void main() {
        vUv = uv; vCol = color; vKind = aPar.y;
        vWorldPos = position;
        float size = aPar.x;
        if (aPar.y > 1.5) {
          // lens: two opposite beams; brightness peaks when one of them points at the camera
          vec3 toCam = normalize(cameraPosition - position);
          vec2 bd = vec2(cos(uBeam), sin(uBeam));
          float align = abs(dot(normalize(toCam.xz), bd)) * (1.0 - 0.6 * abs(toCam.y));
          float flash = pow(align, 220.0) + 0.12 * pow(align, 14.0);
          vCol *= 0.05 + flash * 3.0;
          size *= 0.5 + 1.4 * pow(align, 60.0);
        }
        if (aPar.y > 0.5 && aPar.y < 1.5) {
          vec4 wp = vec4(position + vec3(uv.x, 0.0, uv.y) * size, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        } else {
          vec4 mv = viewMatrix * vec4(position, 1.0);
          mv.xy += uv * size;
          mv.z += 0.25;                    // towards the camera so the lamp itself does not cut the halo
          gl_Position = projectionMatrix * mv;
        }
      }`,
    fragmentShader: /* glsl */`
      ${ctx.GLSL.common}
      varying vec2 vUv;
      varying vec3 vCol;
      varying vec3 vWorldPos;
      varying float vKind;
      void main() {
        float d = length(vUv);
        float a = exp(-d * d * 9.0) * 0.55 + pow(max(1.0 - d, 0.0), 3.0) * 0.45;
        if (vKind > 0.5 && vKind < 1.5) a = pow(max(1.0 - d, 0.0), 2.0);
        a *= 1.0 - blFogAmount(cameraPosition, vWorldPos);
        gl_FragColor = vec4(vCol * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
