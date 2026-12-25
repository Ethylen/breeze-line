// Léman: stones. No sea cliffs here; what lies about is
//   * rock armour (enrochements) along the natural lake shore, dumped in loads with gaps, half in the water
//   * blocks on both banks of the Aubonne under the viaduct and at its mouth
//   * armour at the lake-side toe of the railway embankment where it stands high
//   * a few glacial erratics in the meadows
// Same weathered-block meshes and rock look as the coast (terrain/rocks.js), without the tidal zone and the
// wind-blown sand. Three draw calls (two on the low tier).
import { makeRng, fbm2, smoothstep } from '../../../core/noise.js';
import { makeRockGeometry, createRockMaterial } from '../rocks.js';

function lemanRockMaterial({ THREE, GLSL, groundUniforms }) {
  const material = createRockMaterial({ THREE, GLSL, groundUniforms });
  const base = material.onBeforeCompile;
  material.name = 'terrain-rock-leman';
  material.onBeforeCompile = (shader) => {
    base(shader);
    shader.fragmentShader = shader.fragmentShader
      // a lake: only a narrow wet, green foot instead of a tidal zone; moss instead of blown sand on the tops
      .replace('BlRock rk = blRock(vRPos, rN, rMid.r);', 'BlRock rk = blRock(vRPos + vec3(0.0, 0.95, 0.0), rN, rMid.r);\nrk.albedo *= vec3(0.92, 0.96, 1.02);')
      .replace('vec3(0.42, 0.33, 0.23), rDust * 0.55', 'vec3(0.070, 0.095, 0.040), rDust * 0.5');
  };
  material.customProgramCacheKey = () => 'bl-terrain-rock-leman';
  return material;
}

export function createLemanRocks({ ctx, heights, groundUniforms }) {
  const { THREE, world, quality, GLSL } = ctx;
  const rng = makeRng(515151);
  const density = quality.density, lo = quality.level === 0;
  const hf = ctx.shared.heightField;
  const H = (x, z) => hf.sample(x, z);
  const near = {}, cv = {}, frame = {};
  const rz = world.rideZ || { z0: -200, z1: 1450 };

  const mid = [], small = [], armour = [];
  const instances = [];
  function put(x, z, r, { sink = 0.35, cls = null, flat = 1, exact = false, tilt = 1 } = {}) {
    const y0 = exact ? world.height(x, z) : H(x, z);
    const s = [r * (0.8 + 0.4 * rng()), r * flat * (0.75 + 0.45 * rng()), r * (0.8 + 0.4 * rng())];
    const rec = [x, y0 + s[1] * 0.55 * (1 - 2 * sink), z, s[0], s[1], s[2], rng() * Math.PI * 2, (rng() - 0.5) * 0.5 * tilt, (rng() - 0.5) * 0.5 * tilt];
    (cls || (r > 1.05 ? mid : small)).push(rec);
    instances.push({ x, y: rec[1], z, r });
  }
  const trackLat = (x, z) => { world.track.nearest(x, z, near); return near.found ? near.side * near.dist : 1000; };
  const blocked = (x, z, pad = 0) => {
    for (const l of world.landmarks || []) if (Math.hypot(x - l.x, z - l.z) < l.r + 3 + pad) return true;
    for (const st of world.stations) {
      for (const r of [st.pad, st.yard]) if (r && x > r.x0 - 6 && x < r.x1 + 6 && z > r.z0 - 6 && z < r.z1 + 6) return true;
    }
    const hb = world.poi && world.poi.harbour;
    if (hb && Math.hypot(x - hb.x, z - hb.z) < hb.r + 14) return true;
    const lat = trackLat(x, z);
    return lat < 7.5 && lat > -12;                         // both tracks, the masts and the cess
  };

  // ---- 1. rock armour along the natural shore ---------------------------------------------------------
  const zA = rz.z0 - 120, zB = rz.z1 + 150;
  const nShore = Math.round(430 * (lo ? 0.3 : density));
  for (let i = 0, tries = 0; i < nShore && tries < nShore * 14; tries++) {
    const z = zA + (zB - zA) * rng();
    const sx = world.shoreX(z);
    world.cover(sx - 2, z, cv);
    if (cv.quay > 0.12 || world.inletMask(sx - 2, z) > 0.03) continue;
    // loads: stretches of dumped stone and stretches of bare pebble shore; more of it off the towns
    const load = smoothstep(0.02, 0.26, fbm2(z / 37, 3.3, 2, 717)) * (0.35 + 0.65 * cv.urban + 0.3 * smoothstep(110, 60, sx - world.track.xAtZ(z)));
    if (rng() > Math.min(1, load)) continue;
    const t = rng();
    const x = sx + 1.3 - 3.4 * t + 0.8 * (rng() - 0.5);     // from the turf edge to about 2 m out in the water
    if (blocked(x, z)) continue;
    const r = 0.38 + 0.85 * Math.pow(rng(), 1.7);
    put(x, z, r, { sink: 0.12 + 0.2 * rng(), exact: true, flat: 0.95 });
    i++;
  }
  // a few big blocks standing off the shore, and strays on the pebbles
  for (let i = 0; i < Math.round(36 * Math.sqrt(density)); i++) {
    const z = zA + (zB - zA) * rng();
    const sx = world.shoreX(z);
    world.cover(sx - 2, z, cv);
    if (cv.quay > 0.1 || world.inletMask(sx, z) > 0.03) continue;
    const x = sx + (rng() < 0.6 ? 1.5 + 9 * rng() * rng() : -1 - 3 * rng());
    if (blocked(x, z) || H(x, z) < -1.6) continue;
    put(x, z, 0.8 + 1.3 * rng() * rng(), { sink: 0.2 + 0.15 * rng(), flat: 0.8 });
  }

  // ---- 2. the Aubonne: both banks under the viaduct and down to the mouth --------------------------------
  const rm = (world.poi && world.poi.riverMouth) || { x: world.track.xAtZ(600), z: 600 };
  const nRiver = Math.round(130 * (lo ? 0.35 : density));
  for (let i = 0, tries = 0; i < nRiver && tries < nRiver * 30; tries++) {
    const x = rm.x - 70 + 190 * rng(), z = rm.z - 75 + 150 * rng();
    const m = world.inletMask(x, z), h = H(x, z);
    if (m < 0.03 || m > 0.6 || h < -0.9 || h > 2.4) continue;
    // mostly near the viaduct (scour protection of the piers and abutments) and at the mouth
    const w = Math.max(Math.exp(-Math.pow((x - rm.x) / 20, 2)), 0.6 * smoothstep(40, 90, x - rm.x), 0.12);
    if (rng() > w) continue;
    put(x, z, 0.32 + 1.1 * rng() * rng(), { sink: 0.28, exact: Math.abs(x - rm.x) < 14 });
    i++;
  }

  // ---- 3. armour at the lake-side toe of the embankment where it stands high ---------------------------
  const s0 = world.track.sAtZ(rz.z0), s1 = world.track.sAtZ(rz.z1);
  const nArm = Math.round(150 * (lo ? 0.25 : density));
  for (let i = 0, tries = 0; i < nArm && tries < nArm * 14; tries++) {
    const s = s0 + (s1 - s0) * rng();
    if (s > world.bridge.s0 - 6 && s < world.bridge.s1 + 6) continue;
    const load = smoothstep(-0.05, 0.25, fbm2(s / 29, 5.5, 2, 818));
    if (rng() > 0.1 + 0.9 * load) continue;
    world.track.frameAt(s, frame);
    const fy = frame.pos.y - world.FORMATION_DEPTH;
    const drop = fy - world.height(frame.pos.x + frame.left.x * 15, frame.pos.z + frame.left.z * 15);
    if (drop < 1.3) continue;
    const toe = world.FORMATION_HALF_WIDTH + Math.max(4.5, drop * 1.9);
    const t = rng();
    const off = toe - 2.4 * t * t + 1.5 * (rng() - 0.3) * rng();
    const x = frame.pos.x + frame.left.x * off, z = frame.pos.z + frame.left.z * off;
    world.cover(x, z, cv);
    if (cv.urban > 0.35 || blocked(x, z)) continue;
    put(x, z, 0.26 + 0.6 * Math.pow(rng(), 1.8) * (1 - 0.4 * t), { sink: 0.2 + 0.2 * rng(), cls: armour, exact: true, flat: 1.05 });
    i++;
  }

  // ---- 4. erratics in the meadows --------------------------------------------------------------------------
  for (let i = 0, tries = 0; i < Math.round(14 * Math.sqrt(density)) && tries < 400; tries++) {
    const z = rz.z0 + (rz.z1 - rz.z0) * rng(), x = world.track.xAtZ(z) + (rng() < 0.5 ? -1 : 1) * (22 + 150 * rng());
    world.cover(x, z, cv);
    if (cv.meadow < 0.9 || world.shoreDist(x, z) < 12 || blocked(x, z, 4)) continue;
    const r = 0.7 + 1.5 * rng() * rng();
    put(x, z, r, { sink: 0.4 + 0.15 * rng(), flat: 0.75 });
    if (rng() < 0.5) put(x + (rng() - 0.5) * 3 * r, z + (rng() - 0.5) * 3 * r, 0.3 + 0.4 * rng(), { sink: 0.4 });
    i++;
  }

  // ---- meshes ----------------------------------------------------------------------------------------------
  const material = lemanRockMaterial({ THREE, GLSL, groundUniforms });
  const geoMid = makeRockGeometry(THREE, lo ? 1 : 2, 23, 0.6);
  const geoSmall = makeRockGeometry(THREE, 1, 53, 0.8);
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
    build('large', geoMid, mid, false);
    build('small', geoSmall, small.concat(armour), false);
  } else {
    build('mid', geoMid, mid, false);
    build('small', geoSmall, small, false);
    build('armour', geoSmall, armour, true);
  }
  return { meshes, material, triangles, instances, counts: { big: 0, mid: mid.length, small: small.length, armour: armour.length } };
}
