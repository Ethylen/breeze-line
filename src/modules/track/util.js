// Small helpers shared by the track sub-modules: geometry building in track coordinates and
// GLSL injection into the built-in three.js materials.
import * as THREE from 'three';

/**
 * Inject GLSL into a built-in (Standard/Physical) material at well-known anchor points.
 *   vPars   - vertex declarations            vBegin - after <begin_vertex> (`transformed` exists)
 *   vEnd    - end of the vertex main()       fPars  - fragment declarations
 *   fColor  - after the albedo is known (`diffuseColor`)
 *   fPbr    - after `roughnessFactor` / `metalnessFactor` are known
 *   fNormal - after the shading `normal` is known (view space)
 *   fLight  - after the direct lights were accumulated (reflectedLight.direct* = sun only)
 */
export function patchMaterial(material, key, h) {
  material.onBeforeCompile = (shader) => {
    if (h.uniforms) Object.assign(shader.uniforms, h.uniforms);
    let vs = shader.vertexShader, fs = shader.fragmentShader;
    const after = (src, anchor, code) => (code ? src.replace(anchor, `${anchor}\n${code}`) : src);
    vs = after(vs, '#include <common>', h.vPars);
    vs = after(vs, '#include <begin_vertex>', h.vBegin);
    vs = after(vs, '#include <fog_vertex>', h.vEnd);
    fs = after(fs, '#include <common>', h.fPars);
    fs = after(fs, '#include <color_fragment>', h.fColor);
    fs = after(fs, '#include <metalnessmap_fragment>', h.fPbr);
    fs = after(fs, '#include <normal_fragment_maps>', h.fNormal);
    fs = after(fs, '#include <lights_fragment_begin>', h.fLight);
    fs = after(fs, '#include <emissivemap_fragment>', h.fEmissive);
    shader.vertexShader = vs; shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** GLSL: world position of the current vertex (works with and without instancing). Needs `transformed`. */
export const WORLD_POS_GLSL = /* glsl */`
  vec4 blW4 = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    blW4 = instanceMatrix * blW4;
  #endif
  blW4 = modelMatrix * blW4;
`;

/** Growable vertex/index store. attrs = { name: itemSize, ... } ('position' is required). */
export class MeshBuilder {
  constructor(attrs) {
    this.spec = attrs;
    this.data = {};
    for (const k of Object.keys(attrs)) this.data[k] = [];
    this.index = [];
    this.count = 0;
  }
  /** Add one vertex: v = { position: [x,y,z], ... }. Missing attributes are zero-filled. */
  vertex(v) {
    for (const k in this.spec) {
      const n = this.spec[k], src = v[k], dst = this.data[k];
      if (src === undefined) for (let i = 0; i < n; i++) dst.push(0);
      else if (typeof src === 'number') dst.push(src);
      else for (let i = 0; i < n; i++) dst.push(src[i]);
    }
    return this.count++;
  }
  tri(a, b, c) { this.index.push(a, b, c); }
  /** Quad a-b-c-d (counter-clockwise when seen from the front). */
  quad(a, b, c, d) { this.index.push(a, b, c, a, c, d); }
  get triangles() { return this.index.length / 3; }
  build({ normals = false } = {}) {
    const g = new THREE.BufferGeometry();
    for (const k in this.spec) g.setAttribute(k, new THREE.Float32BufferAttribute(this.data[k], this.spec[k]));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    if (normals) g.computeVertexNormals();
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
/** Flat-shaded quad with its own four vertices. pts: 4 x [x,y,z] counter-clockwise; extra: shared attribute values. */
export function flatQuad(mb, p0, p1, p2, p3, extra = {}, uvs = null) {
  _a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  _b.set(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]);
  _n.crossVectors(_a, _b);
  if (_n.lengthSq() < 1e-14) { // degenerate first corner: use the opposite one
    _a.set(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]); _b.set(p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]);
    _n.crossVectors(_a, _b);
  }
  _n.normalize();
  const n = [_n.x, _n.y, _n.z];
  const P = [p0, p1, p2, p3];
  const id = [];
  for (let i = 0; i < 4; i++) id.push(mb.vertex({ ...extra, position: P[i], normal: n, ...(uvs ? { uv: uvs[i] } : {}) }));
  mb.quad(id[0], id[1], id[2], id[3]);
  return id;
}
export function flatTri(mb, p0, p1, p2, extra = {}, uvs = null) {
  _a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  _b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
  _n.crossVectors(_a, _b).normalize();
  const n = [_n.x, _n.y, _n.z];
  const P = [p0, p1, p2];
  const id = [];
  for (let i = 0; i < 3; i++) id.push(mb.vertex({ ...extra, position: P[i], normal: n, ...(uvs ? { uv: uvs[i] } : {}) }));
  mb.tri(id[0], id[1], id[2]);
  return id;
}

/** Axis-aligned box as flat quads. faces: string of the faces to emit out of 'xXyYzZ' (lower case = min side). */
export function flatBox(mb, x0, y0, z0, x1, y1, z1, extra = {}, faces = 'xXyYzZ') {
  const q = (a, b, c, d) => flatQuad(mb, a, b, c, d, extra);
  if (faces.includes('X')) q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
  if (faces.includes('x')) q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  if (faces.includes('Y')) q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
  if (faces.includes('y')) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  if (faces.includes('Z')) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  if (faces.includes('z')) q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
}

/**
 * Tube along a polyline (local coordinates) with `sides` flat-ish faces and smooth normals.
 * pts: [[x,y,z], ...]   radius: number or per-point array.  Returns nothing; appends to mb.
 */
export function tube(mb, pts, radius, sides, extra = {}, { caps = false, phase = 0 } = {}) {
  const n = pts.length;
  const T = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3(), P = new THREE.Vector3();
  const rings = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    // stable frame: prefer world up as reference unless the tube is vertical
    U.set(0, 1, 0); if (Math.abs(T.y) > 0.92) U.set(1, 0, 0);
    V.crossVectors(T, U).normalize(); U.crossVectors(V, T).normalize();
    const r = typeof radius === 'number' ? radius : radius[i];
    const ring = [];
    for (let k = 0; k < sides; k++) {
      const ang = phase + (k / sides) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
      P.set(pts[i][0] + (U.x * c + V.x * s) * r, pts[i][1] + (U.y * c + V.y * s) * r, pts[i][2] + (U.z * c + V.z * s) * r);
      ring.push(mb.vertex({ ...extra, position: [P.x, P.y, P.z], normal: [U.x * c + V.x * s, U.y * c + V.y * s, U.z * c + V.z * s] }));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const k2 = (k + 1) % sides;
    mb.quad(rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]);
  }
  if (caps) {
    for (const [ri, sign] of [[0, -1], [n - 1, 1]]) {
      const a = pts[Math.max(0, ri - 1)], b = pts[Math.min(n - 1, ri + 1)];
      T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize().multiplyScalar(sign);
      const c = mb.vertex({ ...extra, position: pts[ri], normal: [T.x, T.y, T.z] });
      const ids = rings[ri].map((id) => mb.vertex({ ...extra, position: [mb.data.position[id * 3], mb.data.position[id * 3 + 1], mb.data.position[id * 3 + 2]], normal: [T.x, T.y, T.z] }));
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        if (sign > 0) mb.tri(c, ids[k], ids[k2]); else mb.tri(c, ids[k2], ids[k]);
      }
    }
  }
}

/** Surface of revolution around a local axis from `a` to `b`; profile = [[t 0..1 along the axis, radius], ...]. */
export function lathe(mb, a, b, profile, sides, extra = {}) {
  const T = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = T.length(); T.normalize();
  const U = new THREE.Vector3(0, 1, 0); if (Math.abs(T.y) > 0.92) U.set(1, 0, 0);
  const V = new THREE.Vector3().crossVectors(T, U).normalize(); U.crossVectors(V, T).normalize();
  const rings = [];
  for (let i = 0; i < profile.length; i++) {
    const [t, r] = profile[i];
    const p0 = profile[Math.max(0, i - 1)], p1 = profile[Math.min(profile.length - 1, i + 1)];
    // profile normal (outwards, tilted by the slope)
    let dn = (p1[0] - p0[0]) * len, dr = p1[1] - p0[1];
    const l = Math.hypot(dn, dr) || 1; dn /= l; dr /= l;
    const ring = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
      const rx = U.x * c + V.x * s, ry = U.y * c + V.y * s, rz = U.z * c + V.z * s;
      ring.push(mb.vertex({ ...extra,
        position: [a[0] + T.x * len * t + rx * r, a[1] + T.y * len * t + ry * r, a[2] + T.z * len * t + rz * r],
        normal: [rx * dn - T.x * dr, ry * dn - T.y * dr, rz * dn - T.z * dr] }));
    }
    rings.push(ring);
  }
  for (let i = 0; i < profile.length - 1; i++) for (let k = 0; k < sides; k++) {
    const k2 = (k + 1) % sides;
    mb.quad(rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]);
  }
}

/** linear -> sRGB 8 bit */
export function toSRGB8(v) {
  v = v <= 0 ? 0 : v >= 1 ? 1 : v;
  return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
}

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
