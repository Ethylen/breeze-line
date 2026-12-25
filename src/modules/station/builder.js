// Geometry accumulator for the station module.
//
// Everything in the stations is authored with a handful of primitives (boxes, quads, tubes, lathes,
// extrusions) that are appended to a few "buckets". Each bucket becomes ONE mesh, so the whole station
// costs a handful of draw calls no matter how many benches and lamp posts it contains.
//
// Vertex format (all buckets): position, normal, uv, color (linear tint), aMat (vec4).
//   aMat for the opaque buckets  = (texture layer | -1 = sign atlas, roughness multiplier, metalness, emissive gain)
//   aMat for the 'soft' bucket   = wind parameters (flexibility, phase, mode, extra)   - see materials.js
//   aMat for the 'glow' bucket   = (sprite size, kind, 0, 0)
import * as THREE from 'three';
import { repairNormals } from '../../core/normals.js';

/** Texture-array layers of the tiling surface library (see textures.js) and their real-world tile size (m). */
export const L = {
  ATLAS: -1, STUCCO: 0, STONE: 1, ASPHALT: 2, PAVERS: 3, CONCRETE: 4, ROOF: 5,
  WOOD: 6, METAL: 7, ZINC: 8, TACTILE: 9, GRAVEL: 10, SETTS: 11,
};
export const TILE = [3.0, 2.0, 4.0, 2.0, 2.0, 1.0, 1.0, 1.0, 2.0, 0.4, 2.0, 1.0];

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

/** Make a surface style. tint is linear RGB. */
export function S(layer, tint = [1, 1, 1], o = {}) {
  return { b: 'main', layer, tint, rough: 1, metal: 0, emis: 0, ...o };
}

export class Builder {
  constructor(rng) {
    this.rng = rng;
    this.buckets = new Map();
    this.m = new THREE.Matrix4();
    this.nm = new THREE.Matrix3();
    this.stack = [];
    this.lamps = [];       // { x, y, z, r, g, b, range, down }  baked into vertex light + glow sprites
    this.flip = false;     // true while the current matrix mirrors (negative determinant)
    this.occluders = [];   // roofs that block the sky light for what stands below them (baked AO)
  }

  /** Register a roof rectangle (current frame, axis aligned) at height y: baked sky occlusion below it. */
  occluder(x0, z0, x1, z1, y, k = 0.55) {
    const a = this.world(x0, y, z0), c = this.world(x1, y, z1);
    this.occluders.push({ x0: Math.min(a.x, c.x), x1: Math.max(a.x, c.x), z0: Math.min(a.z, c.z), z1: Math.max(a.z, c.z), y: a.y, k });
  }

  /** Fraction of the sky light reaching a world position (1 = open sky). */
  skyVisibility(px, py, pz) {
    let v = 1;
    for (const o of this.occluders) {
      const dy = o.y - py;
      if (dy < 0.3) continue;
      const m = Math.min(px - o.x0, o.x1 - px, pz - o.z0, o.z1 - pz);      // > 0 inside the footprint
      const reach = Math.min(2.6, 0.35 + dy * 0.55);
      if (m < -reach) continue;
      let t = Math.min(1, Math.max(0, (m + reach) / (2 * reach)));
      t = t * t * (3 - 2 * t);
      v *= 1 - o.k * t;
    }
    return v;
  }

  bucket(name) {
    if (this.fine && !this.low && name === 'main') name = 'fine';     // inside noCast() (Léman layouts; the low tier has no shadows)
    let b = this.buckets.get(name);
    if (!b) { b = { pos: [], nrm: [], uv: [], col: [], mat: [], idx: [], n: 0 }; this.buckets.set(name, b); }
    return b;
  }

  /**
   * Run fn with everything opaque going to the 'fine' bucket instead of 'main': drawn with the same material, but
   * the mesh casts no shadow (small or intricate things; their shadows come from stand-in boxes in the 'caster'
   * bucket, see station/city.js). Only the Léman layouts use it.
   */
  noCast(fn) {
    this.fine = (this.fine || 0) + 1;
    try { return fn(this); } finally { this.fine--; }
  }

  // ---- transform stack ------------------------------------------------------------------------
  push() { this.stack.push(this.m.clone()); return this; }
  pop() { this.m.copy(this.stack.pop()); this._upd(); return this; }
  _upd() { this.nm.getNormalMatrix(this.m); this.flip = this.m.determinant() < 0; }
  translate(x, y, z) { this.m.multiply(new THREE.Matrix4().makeTranslation(x, y, z)); this._upd(); return this; }
  rotateY(a) { this.m.multiply(new THREE.Matrix4().makeRotationY(a)); this._upd(); return this; }
  rotateX(a) { this.m.multiply(new THREE.Matrix4().makeRotationX(a)); this._upd(); return this; }
  rotateZ(a) { this.m.multiply(new THREE.Matrix4().makeRotationZ(a)); this._upd(); return this; }
  scale(x, y, z) { this.m.multiply(new THREE.Matrix4().makeScale(x, y, z)); this._upd(); return this; }
  /** Run fn with a local frame at (x, y, z) rotated by rotY about the vertical axis. */
  at(x, y, z, rotY, fn) {
    this.push().translate(x, y, z);
    if (rotY) this.rotateY(rotY);
    fn(this);
    return this.pop();
  }
  /** Current-frame point -> world. */
  world(x, y, z, target = new THREE.Vector3()) { return target.set(x, y, z).applyMatrix4(this.m); }

  // ---- low level ------------------------------------------------------------------------------
  /** Append a vertex; returns its index in the bucket. tintMul scales the style tint (baked AO / grime). */
  vert(b, st, x, y, z, nx, ny, nz, u, v, tintMul = 1) {
    // Léman atlas: plain-coloured atlas-layer solids (bulbs, lamp panes) must sample the blank texel, not the signs
    if (this._plain && st.layer < 0) { u = this.atlasBlank[0]; v = this.atlasBlank[1]; }
    _v.set(x, y, z).applyMatrix4(this.m);
    _n.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    b.pos.push(_v.x, _v.y, _v.z);
    b.nrm.push(_n.x, _n.y, _n.z);
    b.uv.push(u, v);
    const t = st.tint;
    b.col.push(t[0] * tintMul, t[1] * tintMul, t[2] * tintMul);
    if (st.wind) b.mat.push(st.wind[0], st.wind[1], st.wind[2], st.wind[3]);
    else b.mat.push(st.layer, st.rough, st.metal, st.emis);
    return b.n++;
  }
  _tri(b, i0, i1, i2) { if (this.flip) b.idx.push(i0, i2, i1); else b.idx.push(i0, i1, i2); }

  /** Per-primitive random UV offset so that repeated elements do not show the same piece of texture. */
  _uvOff(st) { return st.layer < 0 || st.uv0 ? (st.uv0 || [0, 0]) : [this.rng(), this.rng()]; }

  /**
   * Quad a-b-c-d, counter-clockwise seen from the front. uvs: explicit [[u,v] x4], or an atlas rect
   * [u0, v0, u1, v1] (a = bottom-left, b = bottom-right, c = top-right, d = top-left), or omitted:
   * planar mapping in metres / tile size along the dominant axis of the face.
   * tints: optional per-corner tint multipliers [ta, tb, tc, td].
   */
  quad(a, b_, c, d, st, uvs, tints) {
    const b = this.bucket(st.b || 'main');
    const ux = b_[0] - a[0], uy = b_[1] - a[1], uz = b_[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    let uv;
    if (uvs && uvs.length === 4 && typeof uvs[0] === 'number') {
      const [u0, v0, u1, v1] = uvs; uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    } else if (uvs) uv = uvs;
    else uv = this._planar([a, b_, c, d], nx, ny, nz, st);
    const t = tints || [1, 1, 1, 1];
    const i0 = this.vert(b, st, a[0], a[1], a[2], nx, ny, nz, uv[0][0], uv[0][1], t[0]);
    const i1 = this.vert(b, st, b_[0], b_[1], b_[2], nx, ny, nz, uv[1][0], uv[1][1], t[1]);
    const i2 = this.vert(b, st, c[0], c[1], c[2], nx, ny, nz, uv[2][0], uv[2][1], t[2]);
    const i3 = this.vert(b, st, d[0], d[1], d[2], nx, ny, nz, uv[3][0], uv[3][1], t[3]);
    this._tri(b, i0, i1, i2); this._tri(b, i0, i2, i3);
    if (st.double) { this._tri(b, i0, i2, i1); this._tri(b, i0, i3, i2); }
  }

  tri(a, b_, c, st, uvs, tints) {
    const b = this.bucket(st.b || 'main');
    const ux = b_[0] - a[0], uy = b_[1] - a[1], uz = b_[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const uv = uvs || this._planar([a, b_, c], nx, ny, nz, st);
    const t = tints || [1, 1, 1];
    const i0 = this.vert(b, st, a[0], a[1], a[2], nx, ny, nz, uv[0][0], uv[0][1], t[0]);
    const i1 = this.vert(b, st, b_[0], b_[1], b_[2], nx, ny, nz, uv[1][0], uv[1][1], t[1]);
    const i2 = this.vert(b, st, c[0], c[1], c[2], nx, ny, nz, uv[2][0], uv[2][1], t[2]);
    this._tri(b, i0, i1, i2);
    if (st.double) this._tri(b, i0, i2, i1);
  }

  /** Planar UVs (metres / tile size) for a polygon with the given face normal, in the local frame. */
  _planar(pts, nx, ny, nz, st) {
    if (this.atlasBlank && st.layer < 0) return pts.map(() => this.atlasBlank);
    const ts = st.ts || TILE[st.layer] || 1;
    const o = this._uvOff(st);
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const out = [];
    for (const p of pts) {
      let u, v;
      if (ay >= ax && ay >= az) { u = p[0]; v = p[2]; }
      else if (ax >= az) { u = p[2]; v = p[1]; }
      else { u = p[0]; v = p[1]; }
      if (st.rot) { const t = u; u = v; v = t; }
      out.push([u / ts + o[0], v / ts + o[1]]);
    }
    return out;
  }

  /**
   * Bilinear patch a-b-c-d subdivided nu x nv (tessellated so that the baked lamp light and the
   * vertex grime have something to interpolate over).
   */
  patch(a, b_, c, d, nu, nv, st) {
    const b = this.bucket(st.b || 'main');
    const ux = b_[0] - a[0], uy = b_[1] - a[1], uz = b_[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const corners = this._planar([a, b_, c, d], nx, ny, nz, st);
    const base = b.n;
    for (let j = 0; j <= nv; j++) {
      const t = j / nv;
      for (let i = 0; i <= nu; i++) {
        const s = i / nu;
        const w0 = (1 - s) * (1 - t), w1 = s * (1 - t), w2 = s * t, w3 = (1 - s) * t;
        this.vert(b, st,
          a[0] * w0 + b_[0] * w1 + c[0] * w2 + d[0] * w3,
          a[1] * w0 + b_[1] * w1 + c[1] * w2 + d[1] * w3,
          a[2] * w0 + b_[2] * w1 + c[2] * w2 + d[2] * w3,
          nx, ny, nz,
          corners[0][0] * w0 + corners[1][0] * w1 + corners[2][0] * w2 + corners[3][0] * w3,
          corners[0][1] * w0 + corners[1][1] * w1 + corners[2][1] * w2 + corners[3][1] * w3);
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const p = base + j * (nu + 1) + i;
      this._tri(b, p, p + 1, p + nu + 2); this._tri(b, p, p + nu + 2, p + nu + 1);
    }
  }

  /** Horizontal rectangle facing up, tessellated to roughly `cell` metres. */
  floor(x0, z0, x1, z1, y, st, cell = 1.25) {
    if (this.floorScale) cell *= this.floorScale;          // coarser floors (set by the Léman layouts on the low tier)
    const nu = Math.max(1, Math.round(Math.abs(x1 - x0) / cell)), nv = Math.max(1, Math.round(Math.abs(z1 - z0) / cell));
    this.patch([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], nu, nv, st);
  }

  /**
   * Axis-aligned box in the local frame. faces: string with any of x X y Y z Z (lower case = the
   * negative side); st.bot = tint multiplier for the bottom vertices of the side faces (contact grime).
   */
  box(x0, y0, z0, x1, y1, z1, st, faces = 'xXyYzZ') {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    if (z0 > z1) { const t = z0; z0 = z1; z1 = t; }
    const bt = st.bot ?? 1, tt = [bt, bt, 1, 1];
    if (faces.includes('X')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], st, null, tt);
    if (faces.includes('x')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], st, null, tt);
    if (faces.includes('Y')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], st);
    if (faces.includes('y')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], st, null, [bt, bt, bt, bt]);
    if (faces.includes('Z')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], st, null, tt);
    if (faces.includes('z')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], st, null, tt);
  }
  /** Box given by centre and size. */
  boxc(cx, cy, cz, sx, sy, sz, st, faces) {
    this.box(cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, st, faces);
  }

  /**
   * Surface of revolution about the local Y axis at (cx, cz). profile: [[radius, y], ...] bottom to top
   * (or any order: normals point away from the axis for a profile running upwards).
   * opts.smooth = false gives hard edges between profile segments.
   */
  lathe(cx, cz, profile, seg, st, opts = {}) {
    if (this.atlasBlank && !this._plain) { this._plain = true; try { this.lathe(cx, cz, profile, seg, st, opts); } finally { this._plain = false; } return; }
    const b = this.bucket(st.b || 'main');
    const ts = st.ts || TILE[st.layer] || 1;
    const o = this._uvOff(st);
    const smooth = opts.smooth !== false;
    const arc = opts.arc ?? Math.PI * 2, a0 = opts.a0 ?? 0;
    // per-segment normals in the (r, y) plane
    const segN = [];
    for (let k = 0; k < profile.length - 1; k++) {
      const dr = profile[k + 1][0] - profile[k][0], dy = profile[k + 1][1] - profile[k][1];
      const l = Math.hypot(dr, dy) || 1;
      segN.push([dy / l, -dr / l]);
    }
    let run = 0;
    const emitRing = (k, nr, ny, vv) => {
      const start = b.n;
      const [r, y] = profile[k];
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * arc, c = Math.cos(a), s = Math.sin(a);
        this.vert(b, st, cx + c * r, y, cz + s * r, c * nr, ny, s * nr, o[0] + (i / seg) * Math.max(1, Math.round(arc * Math.max(r, 0.05) / ts)), o[1] + vv / ts, (opts.tints && opts.tints[k]) ?? 1);
      }
      return start;
    };
    if (smooth) {
      const rings = [];
      for (let k = 0; k < profile.length; k++) {
        const n0 = segN[Math.max(0, k - 1)], n1 = segN[Math.min(segN.length - 1, k)];
        let nr = n0[0] + n1[0], ny = n0[1] + n1[1]; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
        if (k > 0) run += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]);
        rings.push(emitRing(k, nr, ny, run));
      }
      for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) {
        const p = rings[k] + i, q = rings[k + 1] + i;
        this._tri(b, p, q, q + 1); this._tri(b, p, q + 1, p + 1);
      }
    } else {
      for (let k = 0; k < profile.length - 1; k++) {
        const len = Math.hypot(profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1]);
        const r0 = emitRing(k, segN[k][0], segN[k][1], run);
        const r1 = emitRing(k + 1, segN[k][0], segN[k][1], run + len);
        run += len;
        for (let i = 0; i < seg; i++) {
          const p = r0 + i, q = r1 + i;
          this._tri(b, p, q, q + 1); this._tri(b, p, q + 1, p + 1);
        }
      }
    }
  }

  /** Vertical cylinder / cone frustum, optionally capped. */
  cyl(cx, y0, y1, cz, r0, r1, seg, st, caps = '') {
    this.lathe(cx, cz, [[r0, y0], [r1, y1]], seg, st);
    if (caps.includes('Y')) this.disc(cx, y1, cz, r1, seg, st, 1);
    if (caps.includes('y')) this.disc(cx, y0, cz, r0, seg, st, -1);
  }

  /** Horizontal disc (dir = +1 facing up, -1 facing down). uvRect maps an atlas rect onto it. */
  disc(cx, y, cz, r, seg, st, dir = 1, uvRect = null) {
    if (this.atlasBlank && !uvRect && !this._plain) { this._plain = true; try { this.disc(cx, y, cz, r, seg, st, dir, uvRect); } finally { this._plain = false; } return; }
    const b = this.bucket(st.b || 'main');
    const ts = st.ts || TILE[st.layer] || 1;
    const o = this._uvOff(st);
    const uvOf = (dx, dz) => uvRect
      ? [uvRect[0] + (dx / r * 0.5 + 0.5) * (uvRect[2] - uvRect[0]), uvRect[1] + (dz / r * 0.5 + 0.5) * (uvRect[3] - uvRect[1])]
      : [o[0] + dx / ts, o[1] + dz / ts];
    const c = uvOf(0, 0);
    const ic = this.vert(b, st, cx, y, cz, 0, dir, 0, c[0], c[1]);
    const first = b.n;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, dx = Math.cos(a) * r, dz = Math.sin(a) * r;
      const uv = uvOf(dx, dz);
      this.vert(b, st, cx + dx, y, cz + dz, 0, dir, 0, uv[0], uv[1]);
    }
    for (let i = 0; i < seg; i++) {
      if (dir > 0) this._tri(b, ic, first + i + 1, first + i); else this._tri(b, ic, first + i, first + i + 1);
    }
  }

  /**
   * Sweep a circle of the given radius along a polyline (local frame). Used for pipes, handrails,
   * lamp arms, bicycle frames. radius may be an array (one per path point).
   */
  tube(path, radius, seg, st, caps = false) {
    if (this.atlasBlank && !this._plain) { this._plain = true; try { this.tube(path, radius, seg, st, caps); } finally { this._plain = false; } return; }
    const b = this.bucket(st.b || 'main');
    const ts = st.ts || TILE[st.layer] || 1;
    const o = this._uvOff(st);
    const n = path.length;
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3(), prevT = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const rings = [];
    let run = 0;
    for (let k = 0; k < n; k++) {
      const p0 = path[Math.max(0, k - 1)], p1 = path[Math.min(n - 1, k + 1)];
      T.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize();
      if (k === 0) {
        N.set(0, 1, 0); if (Math.abs(T.y) > 0.9) N.set(1, 0, 0);
        N.addScaledVector(T, -N.dot(T)).normalize();
      } else {
        q.setFromUnitVectors(prevT, T); N.applyQuaternion(q);
        N.addScaledVector(T, -N.dot(T)).normalize();
        run += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1], path[k][2] - path[k - 1][2]);
      }
      prevT.copy(T);
      B.crossVectors(T, N);
      const r = Array.isArray(radius) ? radius[k] : radius;
      rings.push(b.n);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        P.set(N.x * c + B.x * s, N.y * c + B.y * s, N.z * c + B.z * s);
        this.vert(b, st, path[k][0] + P.x * r, path[k][1] + P.y * r, path[k][2] + P.z * r, P.x, P.y, P.z, o[0] + i / seg, o[1] + run / ts);
      }
      if (caps && (k === 0 || k === n - 1)) {
        const sgn = k === 0 ? -1 : 1;
        const ic = this.vert(b, st, path[k][0], path[k][1], path[k][2], T.x * sgn, T.y * sgn, T.z * sgn, o[0], o[1]);
        const ring = rings[k];
        for (let i = 0; i < seg; i++) { if (sgn > 0) this._tri(b, ic, ring + i, ring + i + 1); else this._tri(b, ic, ring + i + 1, ring + i); }
      }
    }
    for (let k = 0; k < n - 1; k++) for (let i = 0; i < seg; i++) {
      const p = rings[k] + i, r2 = rings[k + 1] + i;
      this._tri(b, p, p + 1, r2 + 1); this._tri(b, p, r2 + 1, r2);
    }
  }

  /**
   * Extrude a 2D profile [[x, y], ...] (local XY plane, counter-clockwise seen from +Z for outward
   * normals) from z0 to z1. opts: closed (default true), caps ('zZ'), smooth (averaged normals).
   */
  extrude(profile, z0, z1, st, opts = {}) {
    if (this.atlasBlank && !this._plain) { this._plain = true; try { this.extrude(profile, z0, z1, st, opts); } finally { this._plain = false; } return; }
    const b = this.bucket(st.b || 'main');
    const ts = st.ts || TILE[st.layer] || 1;
    const o = this._uvOff(st);
    const closed = opts.closed !== false, caps = opts.caps ?? 'zZ', smooth = !!opts.smooth;
    const n = profile.length, m = closed ? n : n - 1;
    const nrm = [];
    for (let k = 0; k < m; k++) {
      const p = profile[k], q = profile[(k + 1) % n];
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
      nrm.push([dy / l, -dx / l]);
    }
    let run = 0;
    for (let k = 0; k < m; k++) {
      const p = profile[k], q = profile[(k + 1) % n];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      let n0 = nrm[k], n1 = nrm[k];
      if (smooth) {
        const a = nrm[(k - 1 + m) % m], c = nrm[(k + 1) % m];
        if (closed || k > 0) { n0 = [a[0] + nrm[k][0], a[1] + nrm[k][1]]; const l = Math.hypot(n0[0], n0[1]) || 1; n0 = [n0[0] / l, n0[1] / l]; }
        if (closed || k < m - 1) { n1 = [c[0] + nrm[k][0], c[1] + nrm[k][1]]; const l = Math.hypot(n1[0], n1[1]) || 1; n1 = [n1[0] / l, n1[1] / l]; }
      }
      const u0 = o[0] + run / ts, u1 = o[0] + (run + len) / ts, v0 = o[1] + z0 / ts, v1 = o[1] + z1 / ts;
      const tp = opts.tints ? opts.tints[k] : 1, tq = opts.tints ? opts.tints[(k + 1) % n] : 1;
      const uvA = st.rot ? [v0, u0] : [u0, v0], uvB = st.rot ? [v1, u0] : [u0, v1], uvC = st.rot ? [v1, u1] : [u1, v1], uvD = st.rot ? [v0, u1] : [u1, v0];
      const i0 = this.vert(b, st, p[0], p[1], z0, n0[0], n0[1], 0, uvA[0], uvA[1], tp);
      const i1 = this.vert(b, st, p[0], p[1], z1, n0[0], n0[1], 0, uvB[0], uvB[1], tp);
      const i2 = this.vert(b, st, q[0], q[1], z1, n1[0], n1[1], 0, uvC[0], uvC[1], tq);
      const i3 = this.vert(b, st, q[0], q[1], z0, n1[0], n1[1], 0, uvD[0], uvD[1], tq);
      this._tri(b, i0, i2, i1); this._tri(b, i0, i3, i2);
      run += len;
    }
    // caps: triangle fan (profiles used here are convex or star-shaped around their first vertex)
    if (closed && caps) {
      for (const side of caps) {
        const z = side === 'Z' ? z1 : z0, nz = side === 'Z' ? 1 : -1;
        const first = b.n;
        for (let k = 0; k < n; k++) this.vert(b, st, profile[k][0], profile[k][1], z, 0, 0, nz, o[0] + profile[k][0] / ts, o[1] + profile[k][1] / ts, opts.tints ? opts.tints[k] : 1);
        for (let k = 1; k < n - 1; k++) { if (nz > 0) this._tri(b, first, first + k, first + k + 1); else this._tri(b, first, first + k + 1, first + k); }
      }
    }
  }

  /** Register a fake light source (current frame -> world). down = 1: shaded lamp that only lights downwards. */
  lamp(x, y, z, color, range, o = {}) {
    const p = this.world(x, y, z);
    this.lamps.push({ x: p.x, y: p.y, z: p.z, r: color[0], g: color[1], b: color[2], range, down: o.down ?? 0, glow: o.glow ?? 0.5, glowGain: o.glowGain ?? 1 });
  }

  /** Camera-facing additive glow sprite (bucket 'glow'). */
  sprite(x, y, z, size, color) {
    const b = this.bucket('glow');
    const p = this.world(x, y, z);
    const base = b.n;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const c of corners) {
      b.pos.push(p.x, p.y, p.z); b.nrm.push(0, 1, 0); b.uv.push(c[0], c[1]);
      b.col.push(color[0], color[1], color[2]); b.mat.push(size, 0, 0, 0); b.n++;
    }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // ---- output ---------------------------------------------------------------------------------
  /** Bake the registered lamps into a per-vertex light colour for a bucket (no occlusion; n.l + falloff). */
  bakeLight(b) {
    const light = new Float32Array(b.n * 3);
    const lamps = this.lamps;
    for (let i = 0; i < b.n; i++) {
      const px = b.pos[i * 3], py = b.pos[i * 3 + 1], pz = b.pos[i * 3 + 2];
      const nx = b.nrm[i * 3], ny = b.nrm[i * 3 + 1], nz = b.nrm[i * 3 + 2];
      let r = 0, g = 0, bl = 0;
      for (let k = 0; k < lamps.length; k++) {
        const l = lamps[k];
        const dx = l.x - px, dy = l.y - py, dz = l.z - pz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > l.range * l.range) continue;
        const d = Math.sqrt(d2) + 1e-4;
        let ndl = (nx * dx + ny * dy + nz * dz) / d;
        ndl = Math.max(0, ndl * 0.85 + 0.15);              // slightly wrapped: stands in for bounce light
        const win = 1 - d2 / (l.range * l.range);            // smooth window to zero at the range
        let att = win * win / (1 + d2 * 0.55);
        if (l.down > 0) { const c = dy / d; att *= Math.min(1, Math.max(0, (c + 0.15) / 0.5)) * l.down + (1 - l.down); }
        const w = ndl * att;
        r += l.r * w; g += l.g * w; bl += l.b * w;
      }
      light[i * 3] = r; light[i * 3 + 1] = g; light[i * 3 + 2] = bl;
    }
    return light;
  }

  /** Build a BufferGeometry from a bucket (null if empty). */
  geometry(name, { light = false } = {}) {
    const b = this.buckets.get(name);
    if (!b || !b.n) return null;
    repairNormals(b.pos, b.nrm, b.idx);
    const g = new THREE.BufferGeometry();
    const lamp = light ? this.bakeLight(b) : null;
    if (light && this.occluders.length) {
      // sky occlusion darkens the albedo tint; the lamp light is compensated so that it is not dimmed too
      for (let i = 0; i < b.n; i++) {
        const v = this.skyVisibility(b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]);
        if (v > 0.999) continue;
        for (let c = 0; c < 3; c++) { b.col[i * 3 + c] *= v; lamp[i * 3 + c] /= v; }
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(b.mat, 4));
    if (light) g.setAttribute('aLamp', new THREE.BufferAttribute(lamp, 3));
    g.setIndex(b.n > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
