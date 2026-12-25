// Geometry accumulator + small parametric primitives for the train interior.
//
// Everything in the interior is merged into a handful of big BufferGeometries (one per car and
// material bucket). A Mesher collects transformed primitives together with the per-vertex "surface
// style" the interior shader understands:
//
//   color  (vec3)  linear albedo
//   aSurf  (vec4)  roughness, metalness, emissive strength, surface id (see SURF in materials.js)
//   aAux   (vec2)  baked ambient occlusion 0..1, free parameter (pattern weight, variant, ...)
//   uv     (vec2)  only meaningful for atlas decals / displays / brushed directions
import * as THREE from 'three';
import { repairNormals } from '../../core/normals.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const IDENTITY = new THREE.Matrix4();

/** sRGB hex -> linear [r, g, b] */
export function hex(h) {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
}

/** Compose a transform: translation, XYZ euler rotation (radians), scale. */
export function xf(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ')),
    new THREE.Vector3(sx, sy, sz),
  );
}

export class Mesher {
  constructor() {
    this.p = []; this.n = []; this.uv = []; this.c = []; this.s = []; this.a = []; this.i = [];
    this.count = 0;
  }

  get triangles() { return this.i.length / 3; }

  /**
   * Append a geometry.
   * style: { color:[r,g,b], rough, metal, emit, surf, ao (number | fn(x,y,z)->0..1), aux,
   *          uvRect:[u0,v0,u1,v1] (remap the geometry's 0..1 uv into an atlas rectangle),
   *          tint: fn(x,y,z)->[r,g,b] multiplier (optional) }
   */
  add(geo, matrix, style = {}) {
    const m = matrix || IDENTITY;
    const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
    if (!nor) { geo.computeVertexNormals(); return this.add(geo, matrix, style); }
    const base = this.count;
    const color = style.color || [0.5, 0.5, 0.5];
    const rough = style.rough ?? 0.6, metal = style.metal ?? 0, emit = style.emit ?? 0, surf = style.surf ?? 0;
    const ao = style.ao ?? 1, aux = style.aux ?? 0;
    const r = style.uvRect;
    _nm.getNormalMatrix(m);
    const flip = m.determinant() < 0;
    for (let k = 0; k < pos.count; k++) {
      _v.fromBufferAttribute(pos, k).applyMatrix4(m);
      _n.fromBufferAttribute(nor, k).applyMatrix3(_nm).normalize();
      this.p.push(_v.x, _v.y, _v.z);
      this.n.push(_n.x, _n.y, _n.z);
      let u = uv ? uv.getX(k) : 0, w = uv ? uv.getY(k) : 0;
      if (r) { u = r[0] + (r[2] - r[0]) * u; w = r[1] + (r[3] - r[1]) * w; }
      this.uv.push(u, w);
      if (style.tint) { const t = style.tint(_v.x, _v.y, _v.z); this.c.push(color[0] * t[0], color[1] * t[1], color[2] * t[2]); }
      else this.c.push(color[0], color[1], color[2]);
      this.s.push(rough, metal, emit, surf);
      this.a.push(typeof ao === 'function' ? ao(_v.x, _v.y, _v.z) : ao, aux);
    }
    const idx = geo.index;
    const nTri = (idx ? idx.count : pos.count) / 3;
    for (let t = 0; t < nTri; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3, b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      if (flip) this.i.push(base + a, base + c, base + b); else this.i.push(base + a, base + b, base + c);
    }
    this.count += pos.count;
    return this;
  }

  /** Append everything from another Mesher under a transform (used to stamp seats, bays, ...). */
  addMesher(other, matrix, aoFn = null) {
    const m = matrix || IDENTITY;
    _nm.getNormalMatrix(m);
    const flip = m.determinant() < 0;
    const base = this.count;
    for (let k = 0; k < other.count; k++) {
      _v.set(other.p[k * 3], other.p[k * 3 + 1], other.p[k * 3 + 2]).applyMatrix4(m);
      _n.set(other.n[k * 3], other.n[k * 3 + 1], other.n[k * 3 + 2]).applyMatrix3(_nm).normalize();
      this.p.push(_v.x, _v.y, _v.z);
      this.n.push(_n.x, _n.y, _n.z);
      this.uv.push(other.uv[k * 2], other.uv[k * 2 + 1]);
      this.c.push(other.c[k * 3], other.c[k * 3 + 1], other.c[k * 3 + 2]);
      this.s.push(other.s[k * 4], other.s[k * 4 + 1], other.s[k * 4 + 2], other.s[k * 4 + 3]);
      this.a.push(other.a[k * 2] * (aoFn ? aoFn(_v.x, _v.y, _v.z) : 1), other.a[k * 2 + 1]);
    }
    for (let t = 0; t < other.i.length; t += 3) {
      if (flip) this.i.push(base + other.i[t], base + other.i[t + 2], base + other.i[t + 1]);
      else this.i.push(base + other.i[t], base + other.i[t + 1], base + other.i[t + 2]);
    }
    this.count += other.count;
    return this;
  }

  build() {
    repairNormals(this.p, this.n, this.i);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.s, 4));
    g.setAttribute('aAux', new THREE.Float32BufferAttribute(this.a, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------------------------------------------------------
// primitives
// ------------------------------------------------------------------------------------------------

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Box with rounded edges (seg 1 = cheap chamfer with smooth normals: 108 triangles). */
export const rbox = (w, h, d, r = 0.01, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2));
export const cyl = (r0, r1, h, seg = 12, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
export const plane = (w, h) => new THREE.PlaneGeometry(w, h);

/** Closed rounded rectangle outline in 2D, counter-clockwise, as [[a, b], ...]. */
export function roundedRectLoop(a0, b0, a1, b1, r, seg = 5) {
  const pts = [];
  const corners = [[a1 - r, b0 + r, -Math.PI / 2], [a1 - r, b1 - r, 0], [a0 + r, b1 - r, Math.PI / 2], [a0 + r, b0 + r, Math.PI]];
  for (const [ca, cb, start] of corners) {
    for (let k = 0; k <= seg; k++) {
      const t = start + (k / seg) * Math.PI / 2;
      pts.push([ca + Math.cos(t) * r, cb + Math.sin(t) * r]);
    }
  }
  return pts;
}

/**
 * Tube along a 3D poly-line with rounded bends (handrails, poles, grab handles).
 * pts: [[x,y,z], ...], bend: fillet radius at interior corners.
 */
export function pipe(pts, radius, { radial = 8, bend = 0.04, closed = false, bendSeg = 4 } = {}) {
  const P = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const path = [];
  const n = P.length;
  for (let i = 0; i < n; i++) {
    const cur = P[i];
    const isEnd = !closed && (i === 0 || i === n - 1);
    if (isEnd || bend <= 0) { path.push(cur.clone()); continue; }
    const prev = P[(i - 1 + n) % n], next = P[(i + 1) % n];
    const d0 = prev.clone().sub(cur), d1 = next.clone().sub(cur);
    const l0 = d0.length(), l1 = d1.length();
    const r = Math.min(bend, l0 * 0.45, l1 * 0.45);
    d0.normalize(); d1.normalize();
    const a = cur.clone().addScaledVector(d0, r), b = cur.clone().addScaledVector(d1, r);
    for (let k = 0; k <= bendSeg; k++) {
      const t = k / bendSeg;
      // quadratic bezier through the corner
      path.push(a.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(cur, 2 * t * (1 - t)).addScaledVector(b, t * t));
    }
  }
  // sweep a circle along the poly-line with parallel-transported frames
  const m = path.length;
  const rings = closed ? m : m;
  const pos = [], nor = [], uv = [], idx = [];
  const tan = new THREE.Vector3(), nrm = new THREE.Vector3(), bin = new THREE.Vector3(), tmp = new THREE.Vector3();
  // initial normal
  tan.copy(path[1]).sub(path[0]).normalize();
  nrm.set(0, 1, 0); if (Math.abs(tan.y) > 0.9) nrm.set(1, 0, 0);
  nrm.addScaledVector(tan, -nrm.dot(tan)).normalize();
  let len = 0;
  for (let i = 0; i < rings; i++) {
    const p = path[i];
    const pa = path[closed ? (i - 1 + m) % m : Math.max(0, i - 1)], pb = path[closed ? (i + 1) % m : Math.min(m - 1, i + 1)];
    tan.copy(pb).sub(pa).normalize();
    nrm.addScaledVector(tan, -nrm.dot(tan)).normalize();
    bin.crossVectors(tan, nrm);
    if (i > 0) len += p.distanceTo(path[i - 1]);
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      tmp.copy(nrm).multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
      pos.push(p.x + tmp.x * radius, p.y + tmp.y * radius, p.z + tmp.z * radius);
      nor.push(tmp.x, tmp.y, tmp.z);
      uv.push(k / radial, len);
    }
  }
  const row = radial + 1;
  const segs = closed ? rings : rings - 1;
  for (let i = 0; i < segs; i++) {
    const i1 = (i + 1) % rings;
    for (let k = 0; k < radial; k++) {
      const a = i * row + k, b = i1 * row + k, c = i1 * row + k + 1, d = i * row + k + 1;
      idx.push(a, d, b, b, d, c);
    }
  }
  if (!closed) {
    // flat end caps
    for (const end of [0, rings - 1]) {
      const c = pos.length / 3;
      const p = path[end];
      tan.copy(path[end === 0 ? 1 : rings - 1]).sub(path[end === 0 ? 0 : rings - 2]).normalize();
      if (end === 0) tan.negate();
      pos.push(p.x, p.y, p.z); nor.push(tan.x, tan.y, tan.z); uv.push(0.5, 0);
      for (let k = 0; k < radial; k++) {
        const a = end * row + k, b = end * row + k + 1;
        const va = pos.length / 3;
        pos.push(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2], pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]);
        nor.push(tan.x, tan.y, tan.z, tan.x, tan.y, tan.z); uv.push(0, 0, 1, 0);
        if (end === 0) idx.push(c, va, va + 1); else idx.push(c, va + 1, va);
      }
    }
  }
  return fromArrays(pos, nor, uv, idx);
}

/** Lathe around the Y axis from a profile [[r, y], ...] (bottom to top for outward normals). */
export function lathe(profile, seg = 16) {
  const g = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), seg);
  return g;
}

/**
 * Extrude a closed 2D profile [[a, b], ...] along a third axis between c0 and c1, with optionally
 * rounded ("pillowed") ends. map(a, b, c) -> [x, y, z] places the result.
 * edge: rounding radius of the two ends, edgeSeg: steps per rounded end,
 * crease: profile corners sharper than this angle (degrees) become hard edges.
 */
export function sweep(profile, c0, c1, map, { edge = 0, edgeSeg = 3, caps = true, crease = 38 } = {}) {
  const n = profile.length;
  let ca = 0, cb = 0;
  for (const p of profile) { ca += p[0]; cb += p[1]; }
  ca /= n; cb /= n;
  // inward offset direction per profile vertex (for the pillow rounding) + sharp corner flags
  const inward = [], sharp = [];
  const cosCrease = Math.cos(crease * Math.PI / 180);
  for (let i = 0; i < n; i++) {
    const a = profile[(i - 1 + n) % n], p = profile[i], b = profile[(i + 1) % n];
    let nx = (b[1] - a[1]), ny = -(b[0] - a[0]);
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    if ((ca - p[0]) * nx + (cb - p[1]) * ny < 0) { nx = -nx; ny = -ny; }
    inward.push([nx, ny]);
    const ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1];
    const d = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) || 1) * (Math.hypot(vx, vy) || 1));
    sharp.push(d < cosCrease);
  }
  // ring layout: segment i runs from slot segStart[i] to slot segEnd[i]; sharp corners get two slots
  const slotVertex = [], segStart = [], segEnd = [];
  for (let i = 0; i < n; i++) { segStart.push(slotVertex.length); slotVertex.push(i); if (sharp[(i + 1) % n]) { slotVertex.push((i + 1) % n); segEnd.push(slotVertex.length - 1); } else segEnd.push(-1); }
  for (let i = 0; i < n; i++) if (segEnd[i] < 0) segEnd[i] = segStart[(i + 1) % n];
  const row = slotVertex.length;

  const stations = [];
  if (edge > 0) {
    // quarter-circle fillet: at the end face the section is inset by `edge`, after `edge` metres it is full size
    for (let k = 0; k <= edgeSeg; k++) {
      const t = (k / edgeSeg) * Math.PI / 2;
      stations.push([c0 + edge * (1 - Math.cos(t)), edge * (1 - Math.sin(t))]);
    }
    const tail = stations.map((s) => [c1 - (s[0] - c0), s[1]]).reverse();
    stations.push(...tail);
  } else stations.push([c0, 0], [c1, 0]);

  const pos = [], uv = [], idx = [];
  const plen = [0];
  for (let i = 1; i < n; i++) plen.push(plen[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  for (const [c, inset] of stations) {
    for (let k = 0; k < row; k++) {
      const i = slotVertex[k], p = profile[i], d = inward[i];
      const q = map(p[0] + d[0] * inset, p[1] + d[1] * inset, c);
      pos.push(q[0], q[1], q[2]);
      uv.push(plen[i], c);
    }
  }
  for (let s = 0; s < stations.length - 1; s++) {
    for (let i = 0; i < n; i++) {
      const a = s * row + segStart[i], b = s * row + segEnd[i], c = (s + 1) * row + segEnd[i], d = (s + 1) * row + segStart[i];
      idx.push(a, b, c, a, c, d);
    }
  }
  if (caps) {
    for (const end of [0, stations.length - 1]) {
      const [c, inset] = stations[end];
      const centre = pos.length / 3;
      const q = map(ca, cb, c); pos.push(q[0], q[1], q[2]); uv.push(0, 0);
      const start = pos.length / 3;
      for (let i = 0; i < n; i++) {
        const p = profile[i], d = inward[i];
        const r = map(p[0] + d[0] * inset, p[1] + d[1] * inset, c);
        pos.push(r[0], r[1], r[2]); uv.push(0, 0);
      }
      for (let i = 0; i < n; i++) {
        const a = start + i, b = start + (i + 1) % n;
        if (end === 0) idx.push(centre, b, a); else idx.push(centre, a, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return orientOutward(g, map(ca, cb, (c0 + c1) / 2));
}

// vertices 0 and n of each ring coincide (uv seam): average their normals
function fixSeamNormals(g, row, rings) {
  const nor = g.attributes.normal;
  for (let s = 0; s < rings; s++) {
    const a = s * row, b = s * row + row - 1;
    const x = nor.getX(a) + nor.getX(b), y = nor.getY(a) + nor.getY(b), z = nor.getZ(a) + nor.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nor.setXYZ(a, x / l, y / l, z / l); nor.setXYZ(b, x / l, y / l, z / l);
  }
}

// make sure the triangle winding / normals of a closed convex-ish solid face away from `centre`
function orientOutward(g, centre) {
  const pos = g.attributes.position, nor = g.attributes.normal;
  let s = 0;
  const step = Math.max(1, Math.floor(pos.count / 64));
  for (let k = 0; k < pos.count; k += step) {
    s += (pos.getX(k) - centre[0]) * nor.getX(k) + (pos.getY(k) - centre[1]) * nor.getY(k) + (pos.getZ(k) - centre[2]) * nor.getZ(k);
  }
  if (s < 0) {
    const idx = g.index.array;
    for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
    for (let k = 0; k < nor.count; k++) nor.setXYZ(k, -nor.getX(k), -nor.getY(k), -nor.getZ(k));
  }
  return g;
}

/**
 * Loft through horizontal cross-sections ("rings"), bottom to top. Each ring is a rounded rectangle
 * in the x/z plane: { y, zc (centre z), xc (centre x), hw (half width in x), hd (half depth in z),
 * r (corner radius), bulge (push of the middle of the +z face; negative = dished) }.
 * The outline starts in the middle of the -x side and runs over the FRONT (+z) face to the middle of
 * the +x side, then over the back. part: 'all' | 'front' | 'back' builds the whole tube or one half
 * (a fabric skin and a plastic shell of a seat back, for instance). uv: u = arc length around (0..1), v = ring.
 * cs / fs / ss: segments per corner / per front or back face / per half side.
 */
export function loft(rings, { cs = 3, fs = 4, ss = 1, part = 'all', capTop = true, capBottom = true } = {}) {
  const outline = (R) => {
    const hw = Math.max(1e-4, R.hw), hd = Math.max(1e-4, R.hd), r = Math.min(R.r ?? 0.03, hw, hd);
    const pts = [];
    const side = (x, za, zb) => { for (let k = 0; k < ss; k++) pts.push([x, za + (zb - za) * (k / ss), 0]); };
    const corner = (cx, cz, a0) => { for (let k = 0; k < cs; k++) { const a = a0 - (k / cs) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r, cz > 0 ? 1 : 0]); } };
    const face = (z, xa, xb) => { for (let k = 0; k < fs; k++) pts.push([xa + (xb - xa) * (k / fs), z, z > 0 ? 1 : 0]); };
    side(-hw, 0, hd - r); corner(-hw + r, hd - r, Math.PI); face(hd, -hw + r, hw - r); corner(hw - r, hd - r, Math.PI / 2);
    side(hw, hd - r, 0); side(hw, 0, -(hd - r)); corner(hw - r, -(hd - r), 0); face(-hd, hw - r, -hw + r); corner(-hw + r, -(hd - r), -Math.PI / 2);
    side(-hw, -(hd - r), 0);
    const bulge = R.bulge || 0;
    return pts.map(([x, z, front]) => [(R.xc || 0) + x, (R.zc || 0) + z + (front ? bulge * (1 - Math.pow(x / hw, 2)) : 0)]);
  };
  const N = 4 * cs + 2 * fs + 4 * ss;
  const half = 2 * ss + 2 * cs + fs;            // index of the middle of the +x side
  const first = part === 'back' ? half : 0;
  const count = part === 'all' ? N : (part === 'front' ? half : N - half);   // number of segments around
  const row = count + 1;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j < rings.length; j++) {
    const o = outline(rings[j]);
    // u follows the arc length around the section, so prints do not stretch with the segment layout
    const arc = [0];
    for (let k = 1; k <= count; k++) { const a = o[(first + k - 1) % N], b = o[(first + k) % N]; arc.push(arc[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    for (let k = 0; k <= count; k++) {
      const q = o[(first + k) % N];
      pos.push(q[0], rings[j].y, q[1]);
      uv.push(arc[k] / (arc[count] || 1), j / (rings.length - 1));
    }
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let k = 0; k < count; k++) {
      const a = j * row + k, b = j * row + k + 1, c = (j + 1) * row + k + 1, d = (j + 1) * row + k;
      idx.push(a, b, c, a, c, d);
    }
  }
  const cap = (j, top) => {
    const R = rings[j];
    const c = pos.length / 3;
    pos.push(R.xc || 0, R.y, R.zc || 0); uv.push(0.5, top ? 1 : 0);
    for (let k = 0; k < count; k++) {
      const a = j * row + k, b = j * row + k + 1;
      if (top) idx.push(c, b, a); else idx.push(c, a, b);
    }
  };
  if (part === 'all' && capTop) cap(rings.length - 1, true);
  if (part === 'all' && capBottom) cap(0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (part === 'all') fixSeamNormals(g, row, rings.length);
  // outward = away from the middle ring's centre (for a half shell: away along its own side)
  const mid = rings[Math.floor(rings.length / 2)];
  const off = part === 'front' ? -mid.hd * 0.5 : part === 'back' ? mid.hd * 0.5 : 0;
  return orientOutward(g, [mid.xc || 0, mid.y, (mid.zc || 0) + off]);
}

/** Strip that follows an open 2D profile [[a, b], ...] extruded along c (liners, coves, consoles). */
export function ribbon(profile, c0, c1, map, { flip = false } = {}) {
  const pos = [], uv = [], idx = [];
  let len = 0;
  for (let i = 0; i < profile.length; i++) {
    if (i > 0) len += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]);
    const a = map(profile[i][0], profile[i][1], c0), b = map(profile[i][0], profile[i][1], c1);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    uv.push(len, c0, len, c1);
  }
  for (let i = 0; i < profile.length - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 3, d = i * 2 + 2;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Quad from four corners (counter-clockwise seen from the front), uv 0..1. */
export function quad(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

export function fromArrays(pos, nor, uv, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (!nor) g.computeVertexNormals();
  return g;
}
