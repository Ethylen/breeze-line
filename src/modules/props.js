// Props: the things that give the coast life and scale - lighthouse, villages, pier, boats,
// beach parasols and gulls.  Publishes ctx.shared.props = { group, lighthouse }.
import * as THREE from 'three';
import { makeRng } from '../core/noise.js';
import { Builder, GlowBuilder, makeSurfaceMaterial, makeGlowMaterial, C, T, SURF } from './props/kit.js';
import { buildLighthouse } from './props/lighthouse.js';
import { addHouse, addFlag } from './props/parts.js';

// tapered sheet (a sail): width w at the foot shrinking to 0 at height h; lies in the local xy plane
function sailGeometry(w, h, nx = 4, ny = 8) {
  const p = [], n = [], u = [], idx = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const v = j / ny, uu = i / nx;
    p.push(uu * w * (1 - v * 0.96), v * h, Math.sin(uu * Math.PI) * 0.12 * w * (1 - v)); n.push(0, 0, 1); u.push(uu, v);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export async function create(ctx) {
  // The Léman route has its own built world (src/modules/props/leman/); everything below is the coast, unchanged.
  if (ctx.world.id === 'leman') return (await import('./props/leman/index.js')).createLeman(ctx);
  const { scene, world, CONFIG, GLSL, uniforms, quality } = ctx;
  const group = new THREE.Group(); group.name = 'props';
  scene.add(group);
  const solids = [];
  const P = {
    ctx, group, updaters: [], beamAngle: { value: 0 }, glow: new GlowBuilder(), cloth: new Builder({ wind: true }),
    newSolid(name) { const b = new Builder(); b.name = name; solids.push(b); return b; },
  };
  const rng = makeRng(CONFIG.seed + 77);
  const wd = CONFIG.wind.dir, windYaw = Math.atan2(-wd.y, wd.x);
  const part = (name, fn) => { try { fn(); } catch (err) { console.error(`[props] ${name} failed`, err); } };

  let lighthouse = null;
  part('lighthouse', () => { lighthouse = buildLighthouse(P); });

  // ---- villages --------------------------------------------------------------------------------
  part('villages', () => {
    const b = P.newSolid('villages');
    const walls = [C(0xe6dfd0), C(0xd9c49a), C(0xe2cfae), C(0xcfae86), C(0xead9c2)], roofs = [C(0x9a4f32), C(0xa65a38), C(0x8a4a30)];
    const shut = [C(0x2f4a3c), C(0x35506b), C(0x6b3a2a), C(0x4d6a58)];
    const cl = {};
    const place = (site, count, seed0) => {
      let made = 0;
      for (let k = 0; k < count * 12 && made < count; k++) {
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * site.r;
        const x = site.x + Math.cos(a) * r, z = site.z + Math.sin(a) * r * 1.25;
        world.classify(x, z, cl);
        if (cl.trackDist < 34 || cl.station > 0 || cl.water || cl.slope > 0.2 || cl.h < 5 || cl.inlet > 0) continue;
        const w = 6.5 + rng() * 5, d = 5 + rng() * 2.5;
        addHouse(P, b, { x, z, w, d, storeys: rng() < 0.55 ? 2 : 1, yaw: (rng() - 0.5) * 1.2, wall: walls[(rng() * walls.length) | 0], roof: roofs[(rng() * roofs.length) | 0], lit: 0.55, shutters: shut[(rng() * shut.length) | 0], chimneys: 1, seed: seed0 + k });
        if (rng() < 0.5) { P.glow.halo(x + 3, world.height(x + 3, z + 4) + 3.6, z + 4, 1.5, [1.5, 0.95, 0.45]); }
        made++;
      }
    };
    place(world.poi.villageA, quality.level === 0 ? 5 : 8, 100);
    place(world.poi.villageB, quality.level === 0 ? 10 : 18, 300);
    // the church of Cap Soleil
    const cx = world.poi.villageB.x + 22, cz = world.poi.villageB.z - 18, cy = world.height(cx, cz);
    addHouse(P, b, { x: cx, z: cz, w: 8, d: 16, storeys: 2, yaw: 0.2, wall: C(0xe9e2d2), roof: C(0x9a4f32), lit: 0.3, chimneys: 0, seed: 901, storeyH: 3.4 });
    b.box(4, 15, 4, T(cx + 5, cy + 7, cz - 9, 0.2), { color: C(0xe9e2d2), surf: SURF.STUCCO, rough: 0.9 });
    b.cyl(3.1, 0.1, 4.2, 4, T(cx + 5, cy + 14.5, cz - 9, 0.2 + Math.PI / 4), { color: C(0x9a4f32), surf: SURF.TILES, rough: 0.85 });
    b.box(1.1, 1.8, 4.1, T(cx + 5, cy + 12.4, cz - 9, 0.2), { color: C(0xffb061), surf: SURF.WINDOW, emis: 1.6, rough: 0.3 });
  });

  // ---- pier with lamps and moored boats ------------------------------------------------------------
  part('pier', () => {
    const b = P.newSolid('pier');
    const { x0, z, length, dir } = world.poi.pier;
    const wood = C(0x6f5a44), dark = C(0x3d3128), deckY = 2.3, x1 = x0 + dir * length, half = 1.7;
    const landY = world.height(x0 + 6, z);
    b.beam(x0 + 8, Math.max(deckY, landY) , z, x0, deckY, z, half * 2, 0.16, { color: wood, surf: SURF.PLANKS, rough: 0.85 });
    b.beam(x0, deckY, z, x1, deckY, z, half * 2, 0.16, { color: wood, surf: SURF.PLANKS, rough: 0.85 });
    b.box(9, 0.16, 9, T(x1 - dir * 1.5, deckY, z), { color: wood, surf: SURF.PLANKS, rough: 0.85 });
    for (let d = 2; d <= length; d += 5.5) {
      const px = x0 + dir * d, bed = Math.min(world.height(px, z), 0) - 1.2;
      for (const s of [-1, 1]) {
        b.bar(px, bed, z + s * (half - 0.15), px, deckY + (d % 11 < 5.5 ? 1.05 : 0), z + s * (half - 0.15), 0.14, { color: dark, surf: SURF.PLANKS, rough: 0.9 }, 6);
      }
      b.beam(px, deckY - 0.25, z - half, px, deckY - 0.25, z + half, 0.18, 0.22, { color: dark, surf: SURF.PLANKS, rough: 0.9 });
    }
    for (const s of [-1, 1]) {
      b.beam(x0, deckY + 1.05, z + s * (half - 0.15), x1 + dir * -6, deckY + 1.05, z + s * (half - 0.15), 0.07, 0.09, { color: wood, surf: SURF.PLANKS, rough: 0.8 });
      b.beam(x0, deckY + 0.55, z + s * (half - 0.15), x1 + dir * -6, deckY + 0.55, z + s * (half - 0.15), 0.05, 0.05, { color: wood, surf: SURF.PLANKS, rough: 0.8 });
    }
    for (let d = 10; d <= length; d += 20) {
      const px = x0 + dir * d, pz = z + (half - 0.15);
      b.bar(px, deckY, pz, px, deckY + 4.1, pz, 0.05, { color: C(0x1d2224), surf: SURF.METAL, rough: 0.5, metal: 0.6 });
      b.add(new THREE.SphereGeometry(0.2, 10, 8), T(px, deckY + 4.2, pz), { color: C(0xffd9a0), emis: 7, rough: 0.3, uvScale: [1, 1] });
      P.glow.halo(px, deckY + 4.2, pz, 1.1, [0.9, 0.6, 0.28]);
      P.glow.pool(px, deckY + 0.1, pz - 1.4, 3.6, [0.30, 0.19, 0.08]);
    }
    // two small boats moored near the end, one hauled up on the sand
    const boat = (bx, by, bz, yaw, hull, roll = 0) => {
      const m = T(bx, by, bz, yaw, 0, roll);
      b.add(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m, { color: hull, surf: SURF.PAINT, rough: 0.45, s: [0.95, 0.75, 2.6], uvScale: [3, 2] });
      b.box(1.5, 0.06, 0.3, new THREE.Matrix4().multiplyMatrices(m, T(0, -0.12, 0.2)), { color: wood, surf: SURF.PLANKS });
      b.box(1.2, 0.06, 0.3, new THREE.Matrix4().multiplyMatrices(m, T(0, -0.12, -1.1)), { color: wood, surf: SURF.PLANKS });
    };
    boat(x1 + 7, 0.28, z + 6, 0.5, C(0x2c5a7a)); boat(x1 + 13, 0.28, z - 6.5, -0.9, C(0xd8d2c4));
    const sx = world.shoreX(z - 30) + 13; boat(sx, world.height(sx, z - 30) + 0.42, z - 30, 1.2, C(0xa33a2a), 0.22);
    const lb = world.poi.lagoonBoat; boat(lb.x, 0.26, lb.z, 0.8, C(0x3f6a52));
  });

  // ---- sailing boats out at sea, a ship on the horizon ---------------------------------------------------
  part('boats', () => {
    const b = P.newSolid('boats');
    const white = C(0xe9e6dc);
    world.poi.boatsAtSea.forEach((s, i) => {
      const L = 9 + (i % 3) * 2.5, heel = 0.2 + 0.05 * i, yaw = windYaw + Math.PI / 2 + (i % 2 ? 0.25 : -0.35);
      const m = T(s.x, 0.25, s.z, yaw, 0, heel);
      const sub = (lm) => new THREE.Matrix4().multiplyMatrices(m, lm);
      b.add(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m, { color: white, surf: SURF.PAINT, rough: 0.35, s: [L * 0.16, L * 0.12, L * 0.5], uvScale: [3, 2] });
      b.box(L * 0.2, 0.5, L * 0.3, sub(T(0, 0.2, -L * 0.05)), { color: white, surf: SURF.PAINT, rough: 0.4 });
      b.bar(...new THREE.Vector3(0, 0, L * 0.08).applyMatrix4(m).toArray(), ...new THREE.Vector3(0, L * 1.25, L * 0.08).applyMatrix4(m).toArray(), 0.07, { color: C(0xc9c4b8), surf: SURF.METAL, rough: 0.4, metal: 0.7 });
      // main sail aft of the mast, jib forward; translucent against the sun (cloth material)
      P.cloth.add(sailGeometry(L * 0.46, L * 1.12), sub(T(0, 0.9, L * 0.06, Math.PI / 2 + 0.22)), { color: C(0xf1ece0), surf: SURF.CLOTH, rough: 0.8, wind: [0.05, i, 0] });
      P.cloth.add(sailGeometry(L * 0.36, L * 0.98), sub(T(0, 0.8, L * 0.46, Math.PI / 2 + 0.3)), { color: C(0xefe7d6), surf: SURF.CLOTH, rough: 0.8, wind: [0.06, i + 2, 0], s: [1, 1, 1] });
    });
    // distant coaster hull-down near the horizon
    const hx = -3600, hz = 2300;
    b.box(22, 9, 150, T(hx, 3, hz, 0.5), { color: C(0x20262c), surf: SURF.PAINT, rough: 0.6 });
    b.box(18, 14, 22, T(hx + 26, 12, hz - 44, 0.5), { color: C(0xcfcabd), surf: SURF.PAINT, rough: 0.6 });
    P.glow.halo(hx + 26, 20, hz - 44, 14, [0.9, 0.7, 0.4]);
  });

  // ---- beach club: parasols, loungers, lifeguard chair with a flag ------------------------------------------
  part('beach', () => {
    const b = P.newSolid('beach');
    const { x: bx, z: bz } = world.poi.beachClub;
    const cols = [[C(0xc23b2e), C(0xeee6d6)], [C(0x2c6f9a), C(0xeee6d6)], [C(0xe0a83a), C(0xeee6d6)]];
    let k = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++, k++) {
      const x = bx - 3 - j * 5.2 + (rng() - 0.5), z = bz - 12 + i * 7 + (rng() - 0.5) * 1.5, y = world.height(x, z);
      const tilt = T(x, y, z, windYaw + (rng() - 0.5) * 0.5, 0, -0.1);
      b.cyl(0.03, 0.03, 2.3, 6, tilt, { color: C(0xd8d4cc), surf: SURF.METAL, rough: 0.4, metal: 0.6, open: true });
      const [c0, c1] = cols[k % 3];
      for (let g = 0; g < 8; g++) {
        const geo = new THREE.CylinderGeometry(0.06, 1.45, 0.55, 2, 1, true, g * Math.PI / 4, Math.PI / 4);
        geo.translate(0, 2.3, 0);
        P.cloth.add(geo, tilt, { color: g % 2 ? c0 : c1, surf: SURF.CLOTH, rough: 0.85, wind: [0.035, k, 0], uvScale: [1, 1] });
      }
      for (const sd of [-1, 1]) {
        const lx = x + sd * 0.9, lz = z + 0.4, ly = world.height(lx, lz);
        b.box(0.62, 0.07, 1.9, T(lx, ly + 0.3, lz, 0.1 * sd), { color: C(0xe8e2d4), surf: SURF.PLANKS, rough: 0.8 });
        b.box(0.62, 0.07, 0.75, T(lx, ly + 0.52, lz - 1.15, 0.1 * sd, -0.7), { color: C(0xe8e2d4), surf: SURF.PLANKS, rough: 0.8 });
      }
    }
    // lifeguard chair + red/yellow flag
    const gx = bx - 22, gz = bz + 4, gy = world.height(gx, gz);
    for (const [ox, oz] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]) b.bar(gx + ox * 1.3, gy, gz + oz * 1.3, gx + ox, gy + 2.6, gz + oz, 0.05, { color: C(0xe8e2d4), surf: SURF.PLANKS });
    b.box(1.6, 0.08, 1.6, T(gx, gy + 2.6, gz), { color: C(0xe8e2d4), surf: SURF.PLANKS });
    b.box(1.6, 1.0, 0.08, T(gx + 0.76, gy + 3.1, gz, Math.PI / 2), { color: C(0xc23b2e), surf: SURF.PLANKS });
    b.bar(gx - 0.7, gy + 2.6, gz - 0.7, gx - 0.7, gy + 6.2, gz - 0.7, 0.03, { color: C(0xd8d4cc), surf: SURF.METAL });
    addFlag(P, { x: gx - 0.7, y: gy + 6.2, z: gz - 0.7, w: 1.5, h: 1.0, colors: [C(0xc8281e), C(0xe8b820)], phase: 2.1 });
  });

  // ---- meshes ------------------------------------------------------------------------------------------
  const solidMat = makeSurfaceMaterial(ctx);
  for (const b of solids) {
    if (!b.count) continue;
    const mesh = new THREE.Mesh(b.build(), solidMat);
    mesh.name = 'props-' + b.name; mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (P.cloth.count) {
    const mesh = new THREE.Mesh(P.cloth.build(), makeSurfaceMaterial(ctx, { cloth: true }));
    mesh.name = 'props-cloth';
    group.add(mesh);
  }
  if (P.glow.count) {
    const mesh = new THREE.Mesh(P.glow.build(), makeGlowMaterial(ctx, P.beamAngle));
    mesh.name = 'props-glow'; mesh.frustumCulled = false; mesh.renderOrder = 5;
    group.add(mesh);
  }

  // ---- gulls: instanced, wheeling on the wind, flapping in the vertex shader ---------------------------------
  part('gulls', () => {
    const count = quality.level === 0 ? 28 : 60;
    const g = new THREE.InstancedBufferGeometry();
    // body + two wings (x = span, z = forward)
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.32, 0, 0, -0.3, 0.07, 0.03, 0, 0, 0, 0.32, -0.07, 0.03, 0, 0, 0, -0.3,
      0.05, 0.02, 0.14, 0.75, 0, 0.02, 0.05, 0.02, -0.12, -0.05, 0.02, 0.14, -0.05, 0.02, -0.12, -0.75, 0, 0.02], 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1], 1));
    const cen = new Float32Array(count * 4), par = new Float32Array(count * 4);
    const sites = [world.poi.beachClub, { x: world.poi.pier.x0 - 50, z: world.poi.pier.z }, world.poi.lighthouse, { x: world.shoreX(60) - 20, z: 60 }, { x: -110, z: 548 }];
    for (let i = 0; i < count; i++) {
      const s = sites[i % sites.length];
      cen.set([s.x + (rng() - 0.5) * 60, 9 + rng() * 26 + (s === world.poi.lighthouse ? 30 : 0), s.z + (rng() - 0.5) * 90, 14 + rng() * 34], i * 4);
      par.set([rng() * 6.283, (rng() < 0.5 ? -1 : 1) * (5.5 + rng() * 3.5), rng(), 0.8 + rng() * 0.5], i * 4);
    }
    g.setAttribute('aCen', new THREE.InstancedBufferAttribute(cen, 4));
    g.setAttribute('aPar', new THREE.InstancedBufferAttribute(par, 4));
    g.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, fog: false, uniforms: { uTime: uniforms.uTime },
      vertexShader: /* glsl */`
        ${GLSL.common}
        attribute float aWing; attribute vec4 aCen, aPar;
        uniform float uTime;
        varying vec3 vWorldPos; varying float vShade;
        void main() {
          float R = aCen.w, sp = aPar.y;                           // circle radius, air speed (signed = direction)
          float a = aPar.x + uTime * sp / R;
          vec3 c = aCen.xyz + vec3(BL_WIND_DIR.x, 0.0, BL_WIND_DIR.y) * sin(uTime * 0.05 + aPar.x) * 12.0;
          vec3 pos = c + vec3(cos(a) * R, sin(a * 0.7 + aPar.x) * 2.5, sin(a) * R * 0.7);
          vec3 fwd = normalize(vec3(-sin(a) * R, 0.0, cos(a) * R * 0.7)) * sign(sp);
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
          float glide = smoothstep(0.2, 0.7, sin(uTime * 0.31 + aPar.z * 40.0));      // glide part of the time
          float flap = sin(uTime * (7.0 + aPar.z * 3.0) + aPar.x * 9.0) * mix(0.55, 0.08, glide) + 0.12;
          vec3 p = position * aPar.w * 1.5;
          p.y += aWing * abs(p.x) * flap;
          float bank = 0.45 * sign(sp);
          vec3 up = normalize(vec3(0.0, 1.0, 0.0) + side * -bank);
          vec3 w = pos + side * p.x + up * p.y + fwd * p.z;
          vWorldPos = w; vShade = 0.6 + 0.4 * aWing;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */`
        ${GLSL.common}
        varying vec3 vWorldPos; varying float vShade;
        void main() {
          vec3 col = vec3(0.62, 0.56, 0.52) * vShade + BL_SUN_COLOR * 0.35;
          col = blApplyFog(col, cameraPosition, vWorldPos);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'props-gulls'; mesh.frustumCulled = false;
    group.add(mesh);
  });

  ctx.shared.props = { group, lighthouse };
  return { update(frame) { for (let i = 0; i < P.updaters.length; i++) P.updaters[i](frame); } };
}
