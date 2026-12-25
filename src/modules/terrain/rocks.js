// Boulders and rock outcrops: a few weathered meshes, instanced.
//
//  * outcrops and boulders on the lighthouse headland and at its foot, some standing in the water
//  * both banks of the inlet mouth and the fishermen's rocks
//  * occasional clusters on the beach
//  * rock armour (rip-rap) along the seaward toe of the railway embankment on the beach run
//
// Three meshes by size class (320 / 180 / 80 triangles) plus one shadow-casting mesh for the stones next to
// the line = 4 draw calls (two meshes of 80 triangles on the low tier). The material shares the ground's rock look (same triplanar texture, same tidal
// staining, same baked terrain shadow), so boulders read as pieces of the cliffs they lie under.
import { makeRng, fbm2, smoothstep } from '../../core/noise.js';
import { terrainShaderCommon } from './material.js';

/**
 * A weathered block: an icosphere cut by random planes (fracture faces), stretched, then chipped.
 * Triangles that lie entirely in one fracture plane get that plane's normal (flat faces with hard edges);
 * the rest keeps smooth normals, accumulated per position because the icosphere duplicates its vertices.
 * `angular` 0..1: how much of the surface is fracture faces (boulders on a beach are rounder than crags).
 */
export function makeRockGeometry(THREE, detail, seed, angular = 0.6) {
  const rng = makeRng(seed);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position;
  const planes = [];
  const nPlanes = Math.round(8 + 7 * angular + rng() * 3);
  for (let i = 0; i < nPlanes; i++) {
    // mostly steep faces and a few near-horizontal ones (bedding planes): blocks, not gems
    const flatTop = rng() < 0.3;
    const n = new THREE.Vector3(rng() * 2 - 1, flatTop ? 2.5 + rng() : (rng() * 2 - 1) * 0.45, rng() * 2 - 1).normalize();
    if (flatTop && rng() < 0.35) n.y = -n.y;
    planes.push({ n, d: (0.78 - 0.30 * angular) + (0.22 + 0.10 * angular) * rng() });
  }
  const sx = 0.85 + 0.5 * rng(), sy = 0.60 + 0.30 * rng(), sz = 0.8 + 0.45 * rng();
  const cutBy = new Int16Array(pos.count).fill(-1);
  const v = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    v.copy(dir).multiplyScalar(1 + 0.20 * fbm2(dir.x * 1.3 + seed, dir.y * 1.3 + dir.z * 1.7, 3, seed));
    for (let k = 0; k < planes.length; k++) {
      const over = v.dot(planes[k].n) - planes[k].d;
      if (over > 0) { v.addScaledVector(planes[k].n, -over); cutBy[i] = k; }
    }
    if (cutBy[i] < 0) v.multiplyScalar(1 + 0.06 * fbm2(dir.x * 4.1 - seed, dir.z * 4.1 + dir.y * 3.3, 2, seed + 7));
    pos.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  // Normals with a crease angle: a corner averages the faces around its position whose normals lie within
  // ~38 degrees of its own face. Fracture planes meet in hard edges, the weathered parts stay rounded.
  const faces = new Map(); // quantised position -> list of (unnormalised, area-weighted) face normals
  const key = (i) => `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const nFaces = pos.count / 3, faceN = [];
  for (let f = 0; f < nFaces; f++) {
    a.fromBufferAttribute(pos, f * 3); b.fromBufferAttribute(pos, f * 3 + 1); c.fromBufferAttribute(pos, f * 3 + 2);
    const fn = new THREE.Vector3().subVectors(b, a).cross(c.sub(a));
    faceN.push(fn);
    for (let k = 0; k < 3; k++) {
      const q = key(f * 3 + k);
      let list = faces.get(q);
      if (!list) faces.set(q, (list = []));
      list.push(fn);
    }
  }
  const nrm = geo.attributes.normal;
  const COS_CREASE = Math.cos(38 * Math.PI / 180);
  for (let i = 0; i < pos.count; i++) {
    const own = faceN[(i / 3) | 0], ownLen = own.length() || 1;
    v.set(0, 0, 0);
    for (const fn of faces.get(key(i))) if (fn.dot(own) >= COS_CREASE * ownLen * (fn.length() || 1)) v.add(fn);
    v.normalize();
    nrm.setXYZ(i, v.x, v.y, v.z);
  }
  geo.deleteAttribute('uv');
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

export function createRockMaterial({ THREE, GLSL, groundUniforms }) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  material.name = 'terrain-rock';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, groundUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vRPos;
varying vec4 vRLocal;   // xyz local position (unit rock), w = base y of the instance`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec4 rW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vRLocal = vec4(position, (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y);
#else
  vec4 rW = modelMatrix * vec4(transformed, 1.0);
  vRLocal = vec4(position, rW.y);
#endif
vRPos = rW.xyz;`);
    const lights = THREE.ShaderChunk.lights_fragment_begin
      .split('RE_Direct( directLight, geometryPosition').join('directLight.color *= rSun;\n\t\tRE_Direct( directLight, geometryPosition');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${terrainShaderCommon(GLSL)}
varying vec3 vRPos;
varying vec4 vRLocal;`)
      .replace('#include <map_fragment>', `
vec3 rN = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
vec4 rMid = texture2D(uNoise, vRPos.xz * (1.0 / 67.0));
vec4 rFin = texture2D(uNoise, vRPos.xz * (1.0 / 3.1) + vRPos.y * 0.21);
BlRock rk = blRock(vRPos, rN, rMid.r);
// contact with the ground: buried, dirty and shaded at the base; sand and dust settle on the upward faces
float rBase = smoothstep(-0.55, 0.15, vRLocal.y);
float rDust = smoothstep(0.55, 0.9, rN.y) * smoothstep(0.35, 0.65, rFin.r) * step(1.3, vRPos.y);
rk.albedo = mix(rk.albedo, vec3(0.42, 0.33, 0.23), rDust * 0.55);
rk.albedo *= mix(vec3(1.0), vec3(0.80, 0.84, 0.70), smoothstep(0.5, 0.8, rFin.g) * 0.5);   // lichen
rk.albedo *= 0.55 + 0.45 * rBase;
// baked terrain shadow (the headland's own shadow falls on the boulders behind it)
vec2 rUv = vRPos.xz * uWorldMapXf.xy + uWorldMapXf.zw;
vec2 rEdge = min(rUv, 1.0 - rUv);
float rSun = mix(1.0, texture2D(uWorldMap, rUv).b, step(0.0, min(rEdge.x, rEdge.y)) * (1.0 - smoothstep(0.6, 2.2, vRPos.y - vRLocal.w)));
diffuseColor.rgb = rk.albedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rk.rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * normalize(rN + rk.bump * 0.8));')
      .replace('#include <lights_fragment_begin>', lights)
      .replace('#include <aomap_fragment>', `float rAo = (0.50 + 0.50 * rBase) * (0.72 + 0.28 * rk.cavity);
reflectedLight.indirectDiffuse *= rAo;
reflectedLight.indirectSpecular *= rAo;`);
  };
  material.customProgramCacheKey = () => 'bl-terrain-rock';
  return material;
}

export function createRocks({ ctx, heights, groundUniforms }) {
  const { THREE, world, quality, GLSL } = ctx;
  const rng = makeRng(424242);
  const density = quality.density;
  const hf = ctx.shared.heightField;
  const H = (x, z) => hf.sample(x, z);
  const near = {};

  // instance lists per size class: [x, y, z, sx, sy, sz, yaw, tiltX, tiltZ]
  const big = [], mid = [], small = [], smallNear = [];
  const instances = []; // published: { x, y, z, r } for other modules (avoid planting grass inside boulders)

  /** Put a rock of radius r at (x, z), sunk into the ground by `sink` * r. */
  function put(x, z, r, { sink = 0.35, cls = null, flat = 1, exact = false, tilt = 1, yaw = null, wide = 1 } = {}) {
    const y0 = exact ? world.height(x, z) : H(x, z);
    const s = [r * wide * (0.8 + 0.4 * rng()), r * flat * (0.75 + 0.45 * rng()), r * (0.8 + 0.4 * rng())];
    const rec = [x, y0 + s[1] * 0.55 * (1 - 2 * sink), z, s[0], s[1], s[2], yaw === null ? rng() * Math.PI * 2 : yaw, (rng() - 0.5) * 0.5 * tilt, (rng() - 0.5) * 0.5 * tilt];
    const list = cls || (r > 2.3 ? big : r > 1.05 ? mid : small);
    list.push(rec);
    instances.push({ x, y: rec[1], z, r });
  }
  const trackDist = (x, z) => { world.track.nearest(x, z, near); return near.found ? near.dist : 1000; };
  const stationDist = (x, z) => {
    let d = 1e9;
    for (const st of world.stations) d = Math.min(d, Math.hypot(Math.max(st.pad.x0 - 8 - x, 0, x - st.pad.x1), Math.max(st.pad.z0 - z, 0, z - st.pad.z1)));
    return d;
  };

  // ---- 1. headland: outcrops on the flanks, a jumble of fallen blocks at the foot, stacks in the water ----
  const lh = world.poi.lighthouse;
  const nHead = Math.round(300 * density);
  for (let i = 0, tries = 0; i < nHead && tries < nHead * 12; tries++) {
    const ang = rng() * Math.PI * 2, rad = 118 * Math.sqrt(rng());
    const x = -172 + Math.cos(ang) * rad * 0.95, z = 752 + Math.sin(ang) * rad * 1.05;
    const h = H(x, z);
    if (h < -1.6 || h > 30) continue;
    if (Math.hypot(x - lh.x, z - lh.z) < 15) continue;      // the lighthouse stands on the summit
    if (trackDist(x, z) < 14) continue;
    const u = world.shoreDist(x, z);
    const foot = 1 - smoothstep(1.5, 7, h);                  // close to the water: most of the blocks
    const flank = smoothstep(0.03, 0.09, 1 - world.normal(x, z, 3).y);
    const landward = smoothstep(40, 130, u);
    const p = Math.max(foot * 0.95, flank * 0.5) * (1 - 0.8 * landward) + 0.05;
    if (rng() > p) continue;
    const r = h < 0 ? 0.7 + 2.4 * rng() * rng() : foot > 0.5 ? 0.5 + 2.6 * rng() * rng() : 0.5 + 3.4 * Math.pow(rng(), 2.2);
    put(x, z, r, { sink: h < 0 ? 0.15 : 0.3 + 0.25 * rng(), flat: r > 2 ? 0.8 : 1 });
    i++;
  }

  // crags: big blocks of the same strata. world.height makes the headland a smooth 19 degree mound, so its
  // cliffs are built from these: a broken band of overlapping blocks along the seaward foot (found by
  // sweeping round the headland for the +1..2 m contour), a second, sparser tier higher up, and outcrops.
  const hc = { x: -176, z: 758 };
  function cragBand(level, radiusScale, chance, sizeLo, sizeHi, maxShore = 46) {
    for (let ang = 0; ang < Math.PI * 2;) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const target = level * (0.6 + 0.8 * rng());
      let rad = -1;
      for (let r = 150; r > 24; r -= 2) if (H(hc.x + ca * r, hc.z + sa * r) > target) { rad = r; break; }
      if (rad < 0 || rad > 148) { ang += 0.05; continue; }
      const x = hc.x + ca * rad, z = hc.z + sa * rad;
      const r = (sizeLo + (sizeHi - sizeLo) * rng() * rng()) * radiusScale;
      ang += r * (1.25 + 0.5 * rng()) / rad;
      if (world.shoreDist(x, z) > maxShore || trackDist(x, z) < 24 || Math.hypot(x - lh.x, z - lh.z) < 20) continue;
      if (rng() > chance) continue;
      // long axis along the contour, strata level: only a slight lean
      put(x, z, r, { sink: 0.30 + 0.10 * rng(), flat: 1.0 + 0.9 * rng(), cls: big, tilt: 0.25, yaw: -ang + (rng() - 0.5) * 0.5, wide: 1.0 + 0.5 * rng() });
    }
  }
  const cragDensity = Math.min(1, 0.4 + 0.6 * density);
  cragBand(1.4, 1, 0.92 * cragDensity, 2.4, 5.4);
  cragBand(6.5, 0.8, 0.50 * cragDensity, 2.0, 4.4);
  cragBand(13, 0.7, 0.30 * cragDensity, 1.8, 3.6, 150);

  // ---- 2. inlet mouth and fishermen's rocks ----------------------------------------------------------
  // (the mouth on the beach, and upstream along both banks past the viaduct)
  const nInlet = Math.round(200 * density);
  for (let i = 0, tries = 0; i < nInlet && tries < nInlet * 30; tries++) {
    const x = -185 + 250 * rng() * rng(), z = 478 + 150 * rng();
    const m = world.inletMask(x, z), h = H(x, z);
    if (m < 0.02 || m > 0.55 || h < -1.0 || h > 2.2) continue;
    if (trackDist(x, z) < 9) continue;
    put(x, z, 0.35 + 1.5 * rng() * rng(), { sink: 0.3 });
    i++;
  }
  const fr = world.poi.fishermenRocks;
  for (let i = 0; i < Math.round(46 * density); i++) {
    const ang = rng() * Math.PI * 2, rad = 15 * Math.pow(rng(), 0.7);
    const x = fr.x - 4 + Math.cos(ang) * rad * 0.8, z = fr.z + Math.sin(ang) * rad * 1.5;
    if (H(x, z) < -1.3) continue;
    put(x, z, 0.5 + 2.1 * rng() * rng(), { sink: 0.25, flat: 0.85 });
  }

  // ---- 3. occasional clusters on the beach -------------------------------------------------------------
  const nClusters = Math.round(16 * Math.sqrt(density));
  for (let c = 0; c < nClusters; c++) {
    const zc = -280 + 1420 * (c + rng() * 0.8) / nClusters;
    if (Math.abs(zc - 548) < 70 || Math.abs(zc - world.poi.beachClub.z) < 45 || Math.abs(zc - world.poi.pier.z) < 30) continue;
    const xc = world.shoreX(zc) + 1 + 24 * rng() * rng();
    const n = 2 + Math.floor(rng() * 7 * Math.sqrt(density));
    const spread = 2.5 + 4 * rng();
    for (let i = 0; i < n; i++) {
      const x = xc + (rng() - 0.5) * spread * 2, z = zc + (rng() - 0.5) * spread * 3;
      if (trackDist(x, z) < 9 || stationDist(x, z) < 6) continue;
      put(x, z, i === 0 ? 0.7 + 0.9 * rng() : 0.22 + 0.6 * rng() * rng(), { sink: 0.38 + 0.2 * rng(), flat: 0.8 });
    }
  }

  // ---- 4. rock armour along the seaward toe of the embankment (beach run) -----------------------------
  // Where the line runs within ~55 m of the waterline, the sea side of the embankment is protected by
  // dumped stone: two to three irregular rows at the toe, thinning out up the slope.
  const s0 = world.track.sAtZ(262), s1 = world.track.sAtZ(506);
  const frame = {};
  const nArmour = Math.round(390 * (quality.level === 0 ? 0.22 : density));
  for (let i = 0, tries = 0; i < nArmour && tries < nArmour * 12; tries++) {
    const s = s0 + (s1 - s0) * rng();
    // dumped in loads: dense stretches and gaps (noise along the line)
    const load = smoothstep(-0.12, 0.22, fbm2(s / 23, 7.7, 2, 606));
    world.track.frameAt(s, frame);
    const u = world.shoreDist(frame.pos.x, frame.pos.z);
    const fade = smoothstep(s0, s0 + 26, s) * (1 - smoothstep(s1 - 22, s1, s)) * (1 - smoothstep(48, 62, u));
    if (rng() > fade * (0.08 + 0.92 * load)) continue;
    const fy = frame.pos.y - world.FORMATION_DEPTH;
    const hBeach = world.height(frame.pos.x - frame.left.x * 14, frame.pos.z - frame.left.z * 14);
    const drop = fy - hBeach;
    if (drop < 0.6) continue;                               // no embankment here
    // lateral offset on the sea side (-left): piled against the toe, thinning out up the slope and onto the sand
    const toe = world.FORMATION_HALF_WIDTH + Math.max(4.5, drop * 1.9);
    const t = rng();
    const off = toe - 2.6 * t * t + 1.6 * (rng() - 0.3) * rng();
    const x = frame.pos.x - frame.left.x * off, z = frame.pos.z - frame.left.z * off;
    const r = 0.26 + 0.62 * Math.pow(rng(), 1.8) * (1 - 0.4 * t);
    put(x, z, r, { sink: 0.18 + 0.2 * rng(), cls: smallNear, exact: true, flat: 1.05 });
    i++;
  }
  // a few strays that rolled onto the sand
  for (let i = 0; i < Math.round(40 * density); i++) {
    const s = s0 + (s1 - s0) * rng();
    world.track.frameAt(s, frame);
    const off = 10 + 7 * rng() * rng();
    const x = frame.pos.x - frame.left.x * off, z = frame.pos.z - frame.left.z * off;
    if (world.shoreDist(x, z) < 14) continue;
    put(x, z, 0.2 + 0.35 * rng(), { sink: 0.4, cls: smallNear });
  }

  // ---- meshes -----------------------------------------------------------------------------------
  const material = createRockMaterial({ THREE, GLSL, groundUniforms });
  const lo = quality.level === 0;
  const geoBig = makeRockGeometry(THREE, lo ? 1 : 3, 11, 0.85);
  const geoMid = makeRockGeometry(THREE, lo ? 1 : 2, 23, 0.6);
  const geoSmall = lo ? null : makeRockGeometry(THREE, 1, 37, 0.45);
  const geoArmour = makeRockGeometry(THREE, 1, 53, 0.8);

  const dummy = new THREE.Object3D();
  const meshes = [];
  let triangles = 0;
  function build(name, geo, list, castShadow) {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    mesh.name = `terrain-rocks-${name}`;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      dummy.position.set(r[0], r[1], r[2]);
      dummy.rotation.set(r[7], r[6], r[8], 'YXZ');
      dummy.scale.set(r[3], r[4], r[5]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
    meshes.push(mesh);
    triangles += list.length * (geo.attributes.position.count / 3);
  }
  if (lo) {
    // phones: two draw calls (no shadow map on this tier, so nothing needs to be kept apart for casting)
    build('large', geoBig, big.concat(mid), false);
    build('small', geoArmour, smallNear.concat(small), false);
  } else {
    build('big', geoBig, big, false);
    build('mid', geoMid, mid, false);
    build('small', geoSmall, small, false);
    build('armour', geoArmour, smallNear, true);
  }

  return { meshes, material, triangles, instances, counts: { big: big.length, mid: mid.length, small: small.length, armour: smallNear.length } };
}
