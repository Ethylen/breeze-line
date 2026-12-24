// Geometry builder for the train. Everything on a car is accumulated into a handful of big
// BufferGeometries (one per material), so the builder keeps a "current style" that is stamped on
// every vertex it emits:
//
//   color  (vec3)  albedo (detail mesh) / paint code in .r (paint mesh) / pane data (glass mesh)
//   aSurf  (vec4)  roughness, metalness, emissive strength, lamp channel
//   aRig   (vec2)  rigid part index, weight  (doors, steps, bellows, pantograph, wheels: see materials.js)
//   uv     (vec2)  atlas coordinates (defaults to the white texel)
import * as THREE from 'three';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _nm = new THREE.Matrix3();

export const WHITE_UV = [0.004, 0.992];   // centre of the white block in the atlas (see atlas.js)

export class Builder {
  constructor() {
    this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.surf = []; this.rig = []; this.idx = [];
    this.count = 0;
    this.s = { color: [1, 1, 1], rough: 0.6, metal: 0, emis: 0, lamp: 0, part: 0, weight: 0, uv: WHITE_UV };
    this.stack = [];
    this.mat = null;
  }

  get triangles() { return this.idx.length / 3; }

  /** Set style fields for the vertices that follow. */
  style(o) { Object.assign(this.s, o); return this; }
  /** Run fn with a temporary style, then restore. */
  with(o, fn) { const prev = { ...this.s }; Object.assign(this.s, o); fn(this); this.s = prev; return this; }
  /** Run fn with an extra transform (Matrix4) applied to everything it emits. */
  xf(m, fn) {
    const prev = this.mat;
    this.mat = prev ? prev.clone().multiply(m) : m.clone();
    fn(this);
    this.mat = prev;
    return this;
  }

  v(x, y, z, nx, ny, nz, u, vv) {
    if (this.mat) {
      _v.set(x, y, z).applyMatrix4(this.mat); x = _v.x; y = _v.y; z = _v.z;
      _n.set(nx, ny, nz).applyMatrix3(_nm.getNormalMatrix(this.mat)).normalize(); nx = _n.x; ny = _n.y; nz = _n.z;
    }
    const s = this.s;
    this.pos.push(x, y, z); this.nrm.push(nx, ny, nz);
    this.uv.push(u === undefined ? s.uv[0] : u, vv === undefined ? s.uv[1] : vv);
    this.col.push(s.color[0], s.color[1], s.color[2]);
    this.surf.push(s.rough, s.metal, s.emis, s.lamp);
    this.rig.push(s.part, s.weight);
    return this.count++;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quadI(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  /** Flat quad from four points [x,y,z] (counter-clockwise seen from the front). uvs optional [[u,v] x4]. */
  quad(p0, p1, p2, p3, uvs) {
    _a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    _b.set(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]);
    _c.crossVectors(_a, _b);
    if (_c.lengthSq() < 1e-14) { _a.set(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]); _b.set(p3[0] - p1[0], p3[1] - p1[1], p3[2] - p1[2]); _c.crossVectors(_a, _b); }
    _c.normalize();
    const nx = _c.x, ny = _c.y, nz = _c.z;
    const P = [p0, p1, p2, p3], I = [];
    for (let k = 0; k < 4; k++) I.push(uvs ? this.v(P[k][0], P[k][1], P[k][2], nx, ny, nz, uvs[k][0], uvs[k][1]) : this.v(P[k][0], P[k][1], P[k][2], nx, ny, nz));
    this.quadI(I[0], I[1], I[2], I[3]);
    return this;
  }
  /** Flat triangle. */
  tri3(p0, p1, p2) {
    _a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]); _b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    _c.crossVectors(_a, _b).normalize();
    const a = this.v(p0[0], p0[1], p0[2], _c.x, _c.y, _c.z), b = this.v(p1[0], p1[1], p1[2], _c.x, _c.y, _c.z), c = this.v(p2[0], p2[1], p2[2], _c.x, _c.y, _c.z);
    this.tri(a, b, c);
    return this;
  }
  /** Quad in a plane facing an axis, mapped to an atlas rect [u0,v0,u1,v1]. axis: '+x','-x','+z','-z','+y'. */
  label(axis, cx, cy, cz, w, h, rect) {
    const [u0, v0, u1, v1] = rect || [this.s.uv[0], this.s.uv[1], this.s.uv[0], this.s.uv[1]];
    const hw = w / 2, hh = h / 2;
    const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    if (axis === '+x') this.quad([cx, cy - hh, cz + hw], [cx, cy - hh, cz - hw], [cx, cy + hh, cz - hw], [cx, cy + hh, cz + hw], uv);
    else if (axis === '-x') this.quad([cx, cy - hh, cz - hw], [cx, cy - hh, cz + hw], [cx, cy + hh, cz + hw], [cx, cy + hh, cz - hw], uv);
    else if (axis === '+z') this.quad([cx - hw, cy - hh, cz], [cx + hw, cy - hh, cz], [cx + hw, cy + hh, cz], [cx - hw, cy + hh, cz], uv);
    else if (axis === '-z') this.quad([cx + hw, cy - hh, cz], [cx - hw, cy - hh, cz], [cx - hw, cy + hh, cz], [cx + hw, cy + hh, cz], uv);
    else this.quad([cx - hw, cy, cz + hh], [cx + hw, cy, cz + hh], [cx + hw, cy, cz - hh], [cx - hw, cy, cz - hh], uv);
    return this;
  }

  /**
   * Axis-aligned box centred at (cx,cy,cz) with sizes (sx,sy,sz).
   * bevel > 0 chamfers all edges (normals blend across the chamfer so it reads as a rounded edge and
   * catches a highlight). skip: string of faces to omit, e.g. 'y-' (bottom) or 'x+z-'.
   */
  box(cx, cy, cz, sx, sy, sz, bevel = 0, skip = '') {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const b = Math.min(bevel, hx * 0.49, hy * 0.49, hz * 0.49);
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const h = [hx, hy, hz], c = [cx, cy, cz];
    const names = ['x', 'y', 'z'];
    // face vertex ids so chamfers can reuse the face normals: faceV[axis][sign][corner]
    const corner = (ax, sg, s1, s2) => {
      // position of the face corner (inset by the bevel along the two in-plane axes)
      const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
      const p = [0, 0, 0];
      p[ax] = c[ax] + sg * h[ax];
      p[a1] = c[a1] + s1 * (h[a1] - b);
      p[a2] = c[a2] + s2 * (h[a2] - b);
      return p;
    };
    for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
      if (skip.includes(names[ax] + (sg > 0 ? '+' : '-'))) continue;
      const n = axes[ax].map((q) => q * sg);
      const q = [corner(ax, sg, -1, -1), corner(ax, sg, 1, -1), corner(ax, sg, 1, 1), corner(ax, sg, -1, 1)];
      const I = q.map((p) => this.v(p[0], p[1], p[2], n[0], n[1], n[2]));
      if (sg > 0) this.quadI(I[0], I[1], I[2], I[3]); else this.quadI(I[0], I[3], I[2], I[1]);
    }
    if (b <= 0) return this;
    // edge chamfers: for each pair of adjacent faces
    for (let ax = 0; ax < 3; ax++) {            // edge direction
      const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        if (skip.includes(names[a1] + (s1 > 0 ? '+' : '-')) || skip.includes(names[a2] + (s2 > 0 ? '+' : '-'))) continue;
        const n1 = [0, 0, 0], n2 = [0, 0, 0]; n1[a1] = s1; n2[a2] = s2;
        const pt = (onFace1, e) => {
          const p = [0, 0, 0];
          p[ax] = c[ax] + e * (h[ax] - b);
          p[a1] = c[a1] + s1 * (onFace1 ? h[a1] : h[a1] - b);
          p[a2] = c[a2] + s2 * (onFace1 ? h[a2] - b : h[a2]);
          return p;
        };
        const A0 = pt(true, -1), A1 = pt(true, 1), B0 = pt(false, -1), B1 = pt(false, 1);
        const i0 = this.v(A0[0], A0[1], A0[2], n1[0], n1[1], n1[2]), i1 = this.v(A1[0], A1[1], A1[2], n1[0], n1[1], n1[2]);
        const i2 = this.v(B1[0], B1[1], B1[2], n2[0], n2[1], n2[2]), i3 = this.v(B0[0], B0[1], B0[2], n2[0], n2[1], n2[2]);
        if (s1 * s2 < 0) this.quadI(i0, i1, i2, i3); else this.quadI(i0, i3, i2, i1);
      }
    }
    // corner triangles
    for (const sxn of [-1, 1]) for (const syn of [-1, 1]) for (const szn of [-1, 1]) {
      if (skip.includes('x' + (sxn > 0 ? '+' : '-')) || skip.includes('y' + (syn > 0 ? '+' : '-')) || skip.includes('z' + (szn > 0 ? '+' : '-'))) continue;
      const px = [cx + sxn * hx, cy + syn * (hy - b), cz + szn * (hz - b)];
      const py = [cx + sxn * (hx - b), cy + syn * hy, cz + szn * (hz - b)];
      const pz = [cx + sxn * (hx - b), cy + syn * (hy - b), cz + szn * hz];
      const i0 = this.v(px[0], px[1], px[2], sxn, 0, 0), i1 = this.v(py[0], py[1], py[2], 0, syn, 0), i2 = this.v(pz[0], pz[1], pz[2], 0, 0, szn);
      if (sxn * syn * szn > 0) this.tri(i0, i1, i2); else this.tri(i0, i2, i1);
    }
    return this;
  }

  /** Cylinder / cone frustum from point a to point b. opts: { r2, capA, capB, arc0, arc1 } */
  cyl(a, b, r, seg = 10, opts = {}) {
    const r2 = opts.r2 === undefined ? r : opts.r2;
    const capA = opts.capA !== false, capB = opts.capB !== false;
    const ax = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = ax.length(); ax.normalize();
    const u = new THREE.Vector3(), w = new THREE.Vector3();
    if (Math.abs(ax.y) < 0.9) u.set(0, 1, 0); else u.set(1, 0, 0);
    w.crossVectors(ax, u).normalize(); u.crossVectors(w, ax).normalize();
    const slope = (r - r2) / Math.max(len, 1e-6);
    const ringA = [], ringB = [];
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
      const dx = u.x * cs + w.x * sn, dy = u.y * cs + w.y * sn, dz = u.z * cs + w.z * sn;
      _n.set(dx + ax.x * slope, dy + ax.y * slope, dz + ax.z * slope).normalize();
      ringA.push(this.v(a[0] + dx * r, a[1] + dy * r, a[2] + dz * r, _n.x, _n.y, _n.z));
      ringB.push(this.v(b[0] + dx * r2, b[1] + dy * r2, b[2] + dz * r2, _n.x, _n.y, _n.z));
    }
    for (let i = 0; i < seg; i++) this.quadI(ringA[i], ringA[i + 1], ringB[i + 1], ringB[i]);
    const cap = (p, rad, dir) => {
      if (rad <= 1e-5) return;
      const cI = this.v(p[0], p[1], p[2], ax.x * dir, ax.y * dir, ax.z * dir);
      const ring = [];
      for (let i = 0; i <= seg; i++) {
        const t = (i / seg) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
        ring.push(this.v(p[0] + (u.x * cs + w.x * sn) * rad, p[1] + (u.y * cs + w.y * sn) * rad, p[2] + (u.z * cs + w.z * sn) * rad, ax.x * dir, ax.y * dir, ax.z * dir));
      }
      for (let i = 0; i < seg; i++) { if (dir > 0) this.tri(cI, ring[i], ring[i + 1]); else this.tri(cI, ring[i + 1], ring[i]); }
    };
    if (capA) cap(a, r, -1);
    if (capB) cap(b, r2, 1);
    return this;
  }

  /** Round tube along a polyline of points [[x,y,z],...] (bent handrails, cables, pipes). */
  tube(pts, r, seg = 6, caps = true) {
    const P = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const n = P.length;
    const tangents = P.map((p, i) => new THREE.Vector3().subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]).normalize());
    const u = new THREE.Vector3(), w = new THREE.Vector3();
    if (Math.abs(tangents[0].y) < 0.9) u.set(0, 1, 0); else u.set(1, 0, 0);
    w.crossVectors(tangents[0], u).normalize(); u.crossVectors(w, tangents[0]).normalize();
    let prev = null;
    for (let k = 0; k < n; k++) {
      const t = tangents[k];
      // parallel transport of u
      u.addScaledVector(t, -u.dot(t)).normalize(); w.crossVectors(t, u).normalize();
      const ring = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
        const dx = u.x * cs + w.x * sn, dy = u.y * cs + w.y * sn, dz = u.z * cs + w.z * sn;
        ring.push(this.v(P[k].x + dx * r, P[k].y + dy * r, P[k].z + dz * r, dx, dy, dz));
      }
      if (prev) for (let i = 0; i < seg; i++) this.quadI(prev[i], prev[i + 1], ring[i + 1], ring[i]);
      prev = ring;
    }
    if (caps) {
      for (const [k, dir] of [[0, -1], [n - 1, 1]]) {
        const t = tangents[k], p = P[k];
        u.addScaledVector(t, -u.dot(t)).normalize(); w.crossVectors(t, u).normalize();
        const cI = this.v(p.x, p.y, p.z, t.x * dir, t.y * dir, t.z * dir);
        const ring = [];
        for (let i = 0; i <= seg; i++) {
          const a = (i / seg) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
          ring.push(this.v(p.x + (u.x * cs + w.x * sn) * r, p.y + (u.y * cs + w.y * sn) * r, p.z + (u.z * cs + w.z * sn) * r, t.x * dir, t.y * dir, t.z * dir));
        }
        for (let i = 0; i < seg; i++) { if (dir > 0) this.tri(cI, ring[i], ring[i + 1]); else this.tri(cI, ring[i + 1], ring[i]); }
      }
    }
    return this;
  }

  /**
   * Surface of revolution. profile: [[radius, t], ...] with t measured along the axis from `origin`.
   * axis: unit [x,y,z]. Hard edges where consecutive profile points are flagged {hard:true} are not
   * needed: every segment gets its own normals when smooth=false.
   */
  lathe(profile, origin, axis, seg = 16, smooth = false) {
    const ax = new THREE.Vector3(axis[0], axis[1], axis[2]).normalize();
    const u = new THREE.Vector3(), w = new THREE.Vector3();
    if (Math.abs(ax.y) < 0.9) u.set(0, 1, 0); else u.set(0, 0, 1);
    w.crossVectors(ax, u).normalize(); u.crossVectors(w, ax).normalize();
    const m = profile.length;
    // per-point normals (in the profile plane: (nr, nt))
    const segN = [];
    for (let k = 0; k < m - 1; k++) {
      const dr = profile[k + 1][0] - profile[k][0], dt = profile[k + 1][1] - profile[k][1];
      const l = Math.hypot(dr, dt) || 1;
      segN.push([dt / l, -dr / l]);
    }
    const ringAt = (k, nr, nt) => {
      const ring = [];
      const [r, t] = profile[k];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
        const dx = u.x * cs + w.x * sn, dy = u.y * cs + w.y * sn, dz = u.z * cs + w.z * sn;
        ring.push(this.v(origin[0] + dx * r + ax.x * t, origin[1] + dy * r + ax.y * t, origin[2] + dz * r + ax.z * t,
          dx * nr + ax.x * nt, dy * nr + ax.y * nt, dz * nr + ax.z * nt));
      }
      return ring;
    };
    for (let k = 0; k < m - 1; k++) {
      let nA = segN[k], nB = segN[k];
      if (smooth) {
        if (k > 0) { nA = [segN[k][0] + segN[k - 1][0], segN[k][1] + segN[k - 1][1]]; const l = Math.hypot(nA[0], nA[1]) || 1; nA = [nA[0] / l, nA[1] / l]; }
        if (k < m - 2) { nB = [segN[k][0] + segN[k + 1][0], segN[k][1] + segN[k + 1][1]]; const l = Math.hypot(nB[0], nB[1]) || 1; nB = [nB[0] / l, nB[1] / l]; }
      }
      const A = ringAt(k, nA[0], nA[1]), B = ringAt(k + 1, nB[0], nB[1]);
      // orientation: for t increasing with an outward normal this winding faces outwards
      for (let i = 0; i < seg; i++) this.quadI(A[i], A[i + 1], B[i + 1], B[i]);
    }
    return this;
  }

  /**
   * Grid surface from a 2D array of points P[r][c] = {x,y,z,nx,ny,nz}. `hole(r, c)` returns true for
   * cells to omit. flip reverses the winding and the normals (inner faces). offset moves along -normal.
   */
  grid(P, opts = {}) {
    const { hole = null, flip = false, r0 = 0, r1 = P.length - 1, c0 = 0, c1 = P[0].length - 1, uv = null } = opts;
    const ids = new Map();
    const C = P[0].length;
    const vid = (r, c) => {
      const k = r * C + c;
      let id = ids.get(k);
      if (id === undefined) {
        const p = P[r][c], s = flip ? -1 : 1;
        const t = uv ? uv(r, c, p) : null;
        id = t ? this.v(p.x, p.y, p.z, p.nx * s, p.ny * s, p.nz * s, t[0], t[1]) : this.v(p.x, p.y, p.z, p.nx * s, p.ny * s, p.nz * s);
        ids.set(k, id);
      }
      return id;
    };
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      if (hole && hole(r, c)) continue;
      const a = P[r][c], b = P[r][c + 1], d = P[r + 1][c], e = P[r + 1][c + 1];
      // skip fully degenerate cells
      _a.set(b.x - a.x, b.y - a.y, b.z - a.z); _b.set(d.x - a.x, d.y - a.y, d.z - a.z); _c.crossVectors(_a, _b);
      _a.set(e.x - b.x, e.y - b.y, e.z - b.z); _b.set(e.x - d.x, e.y - d.y, e.z - d.z); _n.crossVectors(_b, _a);
      const area = _c.length() + _n.length();
      if (area < 1e-10) continue;
      // orient against the stored normals
      _c.add(_n);
      const facing = _c.x * (a.nx + e.nx) + _c.y * (a.ny + e.ny) + _c.z * (a.nz + e.nz);
      const ia = vid(r, c), ib = vid(r, c + 1), id = vid(r + 1, c), ie = vid(r + 1, c + 1);
      if ((facing >= 0) !== flip) { this.tri(ia, ib, ie); this.tri(ia, ie, id); } else { this.tri(ia, ie, ib); this.tri(ia, id, ie); }
    }
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.surf, 4));
    g.setAttribute('aRig', new THREE.Float32BufferAttribute(this.rig, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Offset a grid of points along -normal by `t` (the inner face of a shell). */
export function offsetGrid(P, t) {
  return P.map((row) => row.map((p) => ({ x: p.x - p.nx * t, y: p.y - p.ny * t, z: p.z - p.nz * t, nx: p.nx, ny: p.ny, nz: p.nz })));
}

/** Recompute smooth normals of a grid from its positions (central differences), oriented like `hint(p)`. */
export function gridNormals(P, hint) {
  const R = P.length, C = P[0].length;
  const du = new THREE.Vector3(), dv = new THREE.Vector3(), n = new THREE.Vector3();
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    // widen the stencil over degenerate neighbours
    let ra = Math.max(0, r - 1), rb = Math.min(R - 1, r + 1), ca = Math.max(0, c - 1), cb = Math.min(C - 1, c + 1);
    du.set(P[r][cb].x - P[r][ca].x, P[r][cb].y - P[r][ca].y, P[r][cb].z - P[r][ca].z);
    dv.set(P[rb][c].x - P[ra][c].x, P[rb][c].y - P[ra][c].y, P[rb][c].z - P[ra][c].z);
    n.crossVectors(du, dv);
    const p = P[r][c];
    if (n.lengthSq() < 1e-12) {
      // degenerate (collapsed row): borrow from the neighbouring row
      const q = P[Math.max(0, r - 1)][c];
      du.set(P[Math.max(0, r - 1)][cb].x - P[Math.max(0, r - 1)][ca].x, P[Math.max(0, r - 1)][cb].y - P[Math.max(0, r - 1)][ca].y, P[Math.max(0, r - 1)][cb].z - P[Math.max(0, r - 1)][ca].z);
      dv.set(p.x - q.x, p.y - q.y, p.z - q.z);
      n.crossVectors(du, dv);
      if (n.lengthSq() < 1e-12) n.set(0, 1, 0);
    }
    n.normalize();
    const h = hint(p);
    if (n.x * h[0] + n.y * h[1] + n.z * h[2] < 0) n.negate();
    p.nx = n.x; p.ny = n.y; p.nz = n.z;
  }
  return P;
}
