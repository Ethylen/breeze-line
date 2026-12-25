// The vineyards of La Côte: trained vine rows (stocks, a trimmed wall of leaves on wires, posts) as instanced
// row segments. Rows follow world.cover(): direction (rowX, rowZ), spacing rowSpacing, one row wherever
//     (-rowZ * x + rowX * z) / rowSpacing   is an integer            (ROW_PHASE = 0)
// which is the convention the terrain's row pattern has to share.
//
// Three levels of detail, chosen once by distance from the railway (no popping): near = 4 m segments with two
// leaf walls, a top, cross sprays and a post; mid = 8 m segments, walls + top; far = 16 m "tents". 3 draw calls.
import * as THREE from 'three';
import { makeRng } from '../../../core/noise.js';
import { vertPars, vertEnd, fragPars, fragEnd } from '../shading.js';

export const ROW_PHASE = 0;
const UNIT = 4;                 // metres: the atlas tile stands for 4 m of row
const VINE_H = 1.85;            // top of the foliage wall above the ground
const POST_H = 1.9;

const VERT = (GLSL) => /* glsl */`
#define VEG_SHADOW_PUSH 0.25
${vertPars(GLSL)}
attribute vec3 aN;           // local volume normal (x along the row, y up, z across)
attribute vec3 aUvPart;      // u, v in the tile, part (0 leaves, 1 post)
attribute vec4 aRow;         // centre x, y, z, row angle
attribute vec4 aRow2;        // length (m), rise from start to end (m), random, vigour
varying vec3 vN;
varying vec2 vUv;
varying vec4 vInfo;          // part, random, height 0..1, vigour
void main() {
  float len = aRow2.x, rnd = aRow2.z, vig = aRow2.w;
  vec2 dir = vec2(cos(aRow.w), sin(aRow.w)), perp = vec2(-dir.y, dir.x);
  float part = aUvPart.z;
  float H = ${VINE_H.toFixed(2)} * (0.86 + 0.2 * vig);
  vec3 lp = position;
  vec3 wp;
  if (part > 0.5) {
    // the post at the start of the segment: absolute size
    wp = vec3(aRow.x, aRow.y - 0.5 * aRow2.y, aRow.z) + vec3(dir.x, 0.0, dir.y) * (-0.5 * len + lp.x) + vec3(perp.x, 0.0, perp.y) * lp.z;
    wp.y += lp.y * ${POST_H.toFixed(2)} - 0.1;
  } else {
    wp = vec3(aRow.x, aRow.y + lp.x * aRow2.y, aRow.z) + vec3(dir.x, 0.0, dir.y) * (lp.x * len) + vec3(perp.x, 0.0, perp.y) * lp.z;
    wp.y += lp.y * H - 0.04;
    // shoots and leaves stir in the breeze (the wires hold the row itself)
    float ph = dot(wp.xz, vec2(0.9, 1.3)) + rnd * 20.0;
    float g = blGust(aRow.xz, uTime);
    wp.xz += BL_WIND_DIR * (sin(uTime * 3.1 + ph) + 0.5 * sin(uTime * 6.7 + ph * 1.7)) * 0.022 * (0.3 + g) * lp.y * lp.y;
  }
  vN = normalize(vec3(dir.x, 0.0, dir.y) * aN.x + vec3(0.0, aN.y, 0.0) + vec3(perp.x, 0.0, perp.y) * aN.z);
  float tile = 10.0 + step(0.5, rnd);
  float u = fract(rnd * 7.0) < 0.5 ? aUvPart.x : 1.0 - aUvPart.x;
  vUv = vec2((mod(tile, 4.0) + 0.015 + 0.97 * u) * 0.25, (floor(tile * 0.25) + 0.015 + 0.97 * aUvPart.y) * 0.25);
  vInfo = vec4(part, rnd, lp.y, vig);
  ${vertEnd}
}`;

const FRAG = (GLSL) => /* glsl */`
${fragPars(GLSL)}
uniform sampler2D uAtlas;
varying vec3 vN;
varying vec2 vUv;
varying vec4 vInfo;
void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vN);
  float shadow = mix(0.22, 1.0, getShadowMask());
  vec3 col; float a = 1.0;
  if (vInfo.x > 0.5) {
    // weathered chestnut post
    float grain = blNoise(vec2(vWorldPos.x * 37.0 + vWorldPos.z * 29.0, vWorldPos.y * 5.0));
    vec3 alb = mix(vec3(0.060, 0.052, 0.045), vec3(0.120, 0.110, 0.095), grain);
    col = alb * (vegAmbient(N) + uSunColor * RECIPROCAL_PI * max(dot(N, BL_SUN_DIR), 0.0) * shadow);
  } else {
    vec4 tx = texture2D(uAtlas, vUv);
    a = vegCoverage(tx.a);
    if (a < 0.12) discard;
    // summer foliage: deep green in the wall, fresh yellow-green young shoots on top; parcels and patches differ
    // (variety, vigour, a touch of chlorosis), single leaves catch the light
    float k = vInfo.w;
    float vary = blNoise(vWorldPos.xz * 0.11 + 3.0), fine = blNoise(vWorldPos.xz * vec2(2.3, 2.9) + vWorldPos.y * 3.1);
    vec3 leafC = mix(vec3(0.038, 0.078, 0.020), vec3(0.078, 0.122, 0.026), clamp(k * 0.75 + vary * 0.5 - 0.1, 0.0, 1.0));
    leafC = mix(leafC, vec3(0.120, 0.158, 0.036), smoothstep(0.74, 1.0, vInfo.z) * 0.65);
    leafC *= 0.8 + 0.4 * fine;
    vec3 alb = mix(leafC, vec3(0.085, 0.060, 0.045), tx.g) * (0.34 + 1.0 * tx.r);
    float ao = mix(0.30, 1.0, tx.b) * mix(0.36, 1.0, smoothstep(0.1, 0.8, vInfo.z));
    col = alb * (vegAmbient(N) * ao * 1.9 + vegSun(N, V, 0.62 * (1.0 - tx.g) * mix(0.55, 1.0, tx.b), 0.45) * shadow * mix(0.42, 1.0, ao));
  }
  gl_FragColor = vec4(col, a);
  ${fragEnd}
}`;

// ---- unit geometries --------------------------------------------------------------------------------------
function builder() {
  const g = { pos: [], n: [], uv: [], idx: [], count: 0 };
  /** quad from 4 corners [x,y,z] (a, b bottom; c, d top), uv rect, normal, part */
  g.quad = (a, b, c, d, u0, u1, v0, v1, n, part = 0) => {
    const base = g.count;
    for (const [p, u, v] of [[a, u0, v0], [b, u1, v0], [c, u0, v1], [d, u1, v1]]) {
      g.pos.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]); g.uv.push(u, v, part);
    }
    g.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    g.count += 4;
  };
  return g;
}

/** walls: `tiles` mirrored tiles along the segment, on both faces; splay: wall offset at the foot / at the top */
function walls(g, tiles, foot, top, yTop = 1) {
  for (const side of [-1, 1]) {
    for (let i = 0; i < tiles; i++) {
      const x0 = -0.5 + i / tiles, x1 = x0 + 1 / tiles, m = i % 2;
      g.quad([x0, 0, side * foot], [x1, 0, side * foot], [x0, yTop, side * top], [x1, yTop, side * top], m ? 1 : 0, m ? 0 : 1, 0, 1, [0, 0.35, side]);
    }
  }
}
function unitGeometry(level, detail) {
  const g = builder();
  if (level === 0) {
    walls(g, 1, 0.27, 0.20);
    g.quad([-0.5, 0.93, -0.25], [0.5, 0.93, -0.25], [-0.5, 0.93, 0.25], [0.5, 0.93, 0.25], 0, 1, 0.5, 0.84, [0, 1, 0]);
    // cross sprays: looking along the alleys the row must read as a solid hedge, not two sheets
    const nc = detail ? 4 : 2;
    for (let i = 0; i < nc; i++) {
      const x = -0.5 + (i + 0.5) / nc, u0 = 0.06 + 0.22 * i;
      g.quad([x, 0.26, -0.33], [x, 0.26, 0.33], [x + 0.02, 1.0, -0.3], [x + 0.02, 1.0, 0.3], u0, u0 + 0.17, 0.26, 1.0, [i % 2 ? 0.5 : -0.5, 0.8, 0]);
    }
    // post: a square stake
    const r = 0.028;
    const c = [[-r, -r], [r, -r], [r, r], [-r, r]];
    for (let i = 0; i < 4; i++) {
      const a = c[i], b = c[(i + 1) % 4], nx = (a[0] + b[0]) / (2 * r), nz = (a[1] + b[1]) / (2 * r);
      g.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [a[0], 1, a[1]], [b[0], 1, b[1]], 0, 1, 0, 1, [nx, 0.15, nz], 1);
    }
  } else if (level === 1) {
    walls(g, 2, 0.27, 0.20);
    g.quad([-0.5, 0.93, -0.25], [0.5, 0.93, -0.25], [-0.5, 0.93, 0.25], [0.5, 0.93, 0.25], 0, 1, 0.5, 0.84, [0, 1, 0]);
    if (detail) for (let i = 0; i < 2; i++) {
      const x = -0.25 + 0.5 * i;
      g.quad([x, 0.26, -0.33], [x, 0.26, 0.33], [x, 1.0, -0.3], [x, 1.0, 0.3], 0.1 + 0.4 * i, 0.3 + 0.4 * i, 0.26, 1.0, [i ? 0.5 : -0.5, 0.8, 0]);
    }
  } else {
    // a tent: two leaning walls that meet at the top
    walls(g, 1, 0.34, 0.03, 0.97);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('aN', new THREE.Float32BufferAttribute(g.n, 3));
  geo.setAttribute('aUvPart', new THREE.Float32BufferAttribute(g.uv, 3));
  geo.setIndex(g.idx);
  return { geo, tris: g.idx.length / 3 };
}

/**
 * Trace the rows and build the meshes.
 * `placement` gives trackX / site; returns { meshes, triangles, drawCalls, samples } - samples is a coarse list
 * of points in the vines (one per 16 m of row) for audio / director.
 */
export function createVineyard(ctx, shading, placement, atlas) {
  const { world, quality, GLSL } = ctx;
  const rng = makeRng(ctx.CONFIG.seed ^ 0x71ce5);
  const hf = ctx.shared.heightField;
  const heightFast = hf ? hf.sample : world.height;
  const level = quality.level;
  // distance bands from the railway (m): near | mid | far | nothing
  const D_NEAR = level >= 2 ? 62 : level === 1 ? 46 : 0, D_MID = level >= 2 ? 190 : level === 1 ? 150 : 80, D_FAR = level >= 2 ? 470 : level === 1 ? 400 : 250;
  const lists = [[], [], []];
  const samples = [];
  const c = {}, s = {};
  const PX = 62, PZ = 88;                     // the parcel grid of the core (cover() jitters row angles per cell)
  const Z0 = 180, Z1 = 1080;
  const landmarks = (world.landmarks || []).filter((l) => !l.onWater);
  const clearOf = (x, z) => { for (const l of landmarks) if (Math.hypot(x - l.x, z - l.z) < l.r + 3) return false; return true; };

  const valid = new Uint8Array(4), ux = new Float32Array(4), uz = new Float32Array(4);
  for (let cz = Math.floor(Z0 / PZ); cz <= Math.floor(Z1 / PZ); cz++) {
    const zc = (cz + 0.5) * PZ, tx = placement.trackX(zc);
    const cxA = Math.floor((tx - D_FAR - 40 + 31 * (cz & 1)) / PX), cxB = Math.floor((world.shoreX(zc) + 31 * (cz & 1)) / PX);
    for (let cx = cxA; cx <= cxB; cx++) {
      const x0 = cx * PX - 31 * (cz & 1), z0 = cz * PZ;
      world.cover(x0 + PX / 2, z0 + PZ / 2, c);
      if (!c.parcel) continue;
      const dx = c.rowX, dz = c.rowZ, sp = c.rowSpacing || 2, ang = Math.atan2(dz, dx);
      const parcelRnd = ((c.parcel >>> 8) & 1023) / 1023;
      // rows: -dz * x + dx * z = k * sp ; along: t = dx * x + dz * z
      let kMin = 1e9, kMax = -1e9, tMin = 1e9, tMax = -1e9;
      for (const [qx, qz] of [[x0, z0], [x0 + PX, z0], [x0, z0 + PZ], [x0 + PX, z0 + PZ]]) {
        const k = (-dz * qx + dx * qz) / sp, t = dx * qx + dz * qz;
        kMin = Math.min(kMin, k); kMax = Math.max(kMax, k); tMin = Math.min(tMin, t); tMax = Math.max(tMax, t);
      }
      const tA = Math.floor(tMin / 16) * 16, tB = Math.ceil(tMax / 16) * 16;
      for (let k = Math.ceil(kMin - ROW_PHASE); k <= Math.floor(kMax - ROW_PHASE); k++) {
        const off = (k + ROW_PHASE) * sp, ox = -dz * off, oz = dx * off;
        const rowRnd = rng();
        for (let tb = tA; tb < tB; tb += 16) {
          // one 16 m block = 4 units; the block has one level of detail
          let any = 0;
          for (let q = 0; q < 4; q++) {
            const t = tb + (q + 0.5) * UNIT, x = ox + dx * t, z = oz + dz * t;
            ux[q] = x; uz[q] = z; valid[q] = 0;
            if (x < x0 || x >= x0 + PX || z < z0 || z >= z0 + PZ) continue;          // the neighbouring parcel plants its own
            world.cover(x, z, c);
            if (c.vine < 0.5) continue;
            valid[q] = 1; any = 1;
          }
          if (!any) continue;
          const mx = ox + dx * (tb + 8), mz = oz + dz * (tb + 8);
          placement.site(mx, mz, s);
          if (s.trackDist > D_FAR || s.station < 8 || !clearOf(mx, mz)) continue;
          const lod = s.trackDist < D_NEAR ? 0 : s.trackDist < D_MID ? 1 : 2;
          const group = lod === 0 ? 1 : lod === 1 ? 2 : 4;
          const exact = s.trackDist < 70;
          const hAt = (x, z) => (exact ? world.height(x, z) : heightFast(x, z));
          for (let q0 = 0; q0 < 4; q0 += group) {
            // contiguous valid run inside the group
            let a = -1;
            for (let q = q0; q <= q0 + group; q++) {
              const ok = q < q0 + group && valid[q];
              if (ok && a < 0) a = q;
              if (!ok && a >= 0) {
                const n = q - a, tC = tb + (a + n / 2) * UNIT, len = n * UNIT;
                const x = ox + dx * tC, z = oz + dz * tC;
                const yA = hAt(x - dx * len / 2, z - dz * len / 2), yB = hAt(x + dx * len / 2, z + dz * len / 2);
                if (Math.min(yA, yB) > 0.6) {
                  const vig = Math.min(1, Math.max(0, 0.5 + (parcelRnd - 0.5) * 0.8 + (rowRnd - 0.5) * 0.25 + (rng() - 0.5) * 0.3));
                  lists[lod].push(x, (yA + yB) / 2, z, ang, len, yB - yA, rng(), vig);
                }
                a = -1;
              }
            }
          }
          samples.push({ x: mx, y: s.h, z: mz });
        }
      }
    }
  }

  const meshes = [];
  let triangles = 0;
  const atlasU = { uAtlas: { value: atlas } };
  const material = new THREE.ShaderMaterial({
    name: 'veg-vines', uniforms: shading.litUniforms(atlasU), lights: true, fog: false, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: VERT(GLSL), fragmentShader: FRAG(GLSL),
  });
  lists.forEach((list, lod) => {
    const n = list.length / 8;
    if (!n) return;
    const { geo, tris } = unitGeometry(lod, level >= 1);
    const a1 = new Float32Array(n * 4), a2 = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { a1[i * 4 + k] = list[i * 8 + k]; a2[i * 4 + k] = list[i * 8 + 4 + k]; }
    geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(a1, 4));
    geo.setAttribute('aRow2', new THREE.InstancedBufferAttribute(a2, 4));
    geo.instanceCount = n;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 600), 1e5);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'vegetation-vines-' + ['near', 'mid', 'far'][lod];
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    meshes.push(mesh);
    triangles += n * tris;
  });
  samples.rowSpacing = 2; samples.height = VINE_H; samples.rowPhase = ROW_PHASE;
  samples.segments = lists.map((l) => l.length / 8);
  return { meshes, triangles, drawCalls: meshes.length, samples };
}
