// The lighthouse on the headland summit: tapered masonry tower (white with a red band), corbelled
// gallery with railings, glazed lantern room with a glowing lens and two slowly rotating beams,
// the keeper's cottage with lit windows, a boundary wall and a flagpole.
import * as THREE from 'three';
import { C, T, SURF } from './kit.js';
import { addHouse, addFlag } from './parts.js';

export const BEAM_PERIOD = 14;       // seconds per revolution (two beams: a flash every 7 s)

export function buildLighthouse(P) {
  const { ctx, glow } = P;
  const { world, GLSL, uniforms } = ctx;
  const { x: X, z: Z } = world.poi.lighthouse;
  const b = P.newSolid('lighthouse');
  const g0 = world.height(X, Z);
  const y0 = g0 + 0.9;                 // top of the stone plinth
  const white = C(0xe9e4d8), red = C(0xa3261c), stone = C(0x8f8676), iron = C(0x1d2224), green = C(0x2f4a3c);

  // --- plinth + tower -------------------------------------------------------------------------------
  b.cyl(4.6, 4.45, 5.2, 28, T(X, y0 - 5.2, Z), { color: stone, surf: SURF.STONE, rough: 0.92 });
  b.cyl(4.45, 4.45, 0.02, 28, T(X, y0 - 0.02, Z), { color: stone, surf: SURF.STONE, rough: 0.92 });
  const H = 21.5, R0 = 3.55, R1 = 2.35;
  const rAt = (t) => R0 + (R1 - R0) * Math.pow(t, 0.85);
  const bands = [[0, 0.07, stone, SURF.STONE], [0.07, 0.38, white, SURF.STUCCO], [0.38, 0.62, red, SURF.STUCCO], [0.62, 1, white, SURF.STUCCO]];
  for (const [t0, t1, col, surf] of bands) {
    const n = Math.max(1, Math.round((t1 - t0) * 8));
    for (let i = 0; i < n; i++) {
      const a = t0 + (t1 - t0) * i / n, c = t0 + (t1 - t0) * (i + 1) / n;
      b.cyl(rAt(a), rAt(c), (c - a) * H, 36, T(X, y0 + a * H, Z), { color: col, surf, rough: 0.86, open: true });
    }
  }
  // slit windows spiralling up, and the door on the landward side
  for (let i = 0; i < 4; i++) {
    const t = 0.2 + i * 0.2, ang = 0.4 + i * 1.9, r = rAt(t);
    const m = T(X + Math.cos(ang) * r, y0 + t * H, Z - Math.sin(ang) * r, ang + Math.PI / 2);
    b.box(0.95, 1.6, 0.3, m, { color: stone, surf: SURF.STONE });
    b.box(0.55, 1.2, 0.36, m, { color: i === 2 ? C(0xffb869) : C(0x0c1014), rough: 0.15, emis: i === 2 ? 2.2 : 0 });
  }
  {
    const m = T(X + R0, y0 + 1.15, Z, Math.PI / 2);
    b.box(1.6, 2.5, 0.5, m, { color: stone, surf: SURF.STONE });
    b.box(1.05, 2.1, 0.58, T(X + R0, y0 + 1.05, Z, Math.PI / 2), { color: green, surf: SURF.PLANKS, uvSwap: true, rough: 0.6 });
    for (let i = 0; i < 3; i++) b.boxAt(X + 4.2 + i * 0.32, y0 - 0.1 - i * 0.18, Z, 0.34, 0.2, 2.2, { color: stone, surf: SURF.STONE });
  }

  // --- corbelled cornice, gallery, railing ------------------------------------------------------------
  const yG = y0 + H;
  b.cyl(R1, R1 + 0.35, 0.45, 36, T(X, yG - 0.9, Z), { color: white, surf: SURF.STUCCO, open: true });
  b.cyl(R1 + 0.35, R1 + 1.0, 0.45, 36, T(X, yG - 0.45, Z), { color: white, surf: SURF.STUCCO, open: true });
  for (let i = 0; i < 18; i++) {      // corbel brackets
    const a = i / 18 * Math.PI * 2;
    b.box(0.2, 0.55, 0.7, T(X + Math.sin(a) * (R1 + 0.5), yG - 0.5, Z + Math.cos(a) * (R1 + 0.5), a), { color: white, surf: SURF.STUCCO });
  }
  const RG = R1 + 1.15;
  b.cyl(RG, RG, 0.16, 36, T(X, yG, Z), { color: C(0x4a4d4c), surf: SURF.METAL, rough: 0.7 });
  for (let i = 0; i < 18; i++) {
    const a = (i + 0.5) / 18 * Math.PI * 2;
    b.cyl(0.028, 0.028, 1.12, 5, T(X + Math.sin(a) * (RG - 0.07), yG + 0.16, Z + Math.cos(a) * (RG - 0.07)), { color: iron, surf: SURF.METAL, rough: 0.5, open: true });
  }
  for (const [h, r] of [[1.28, 0.034], [0.9, 0.02], [0.52, 0.02]]) {
    const ring = new THREE.TorusGeometry(RG - 0.07, r, 4, 36).rotateX(Math.PI / 2);
    b.add(ring, T(X, yG + h, Z), { color: iron, surf: SURF.METAL, rough: 0.45, uvScale: [14, 0.1] });
  }

  // --- lantern room -----------------------------------------------------------------------------------
  const RL = 1.72, yL = yG + 0.16;
  b.cyl(RL + 0.05, RL + 0.05, 1.0, 24, T(X, yL, Z), { color: white, surf: SURF.STUCCO, open: true });
  b.cyl(RL + 0.12, RL + 0.12, 0.1, 24, T(X, yL + 1.0, Z), { color: iron, surf: SURF.METAL, rough: 0.5 });
  const glassH = 2.5;
  for (let i = 0; i < 12; i++) {       // astragals (glazing bars)
    const a = i / 12 * Math.PI * 2;
    b.box(0.06, glassH, 0.08, T(X + Math.sin(a) * RL, yL + 1.1 + glassH / 2, Z + Math.cos(a) * RL, a), { color: iron, surf: SURF.METAL, rough: 0.5 });
  }
  b.add(new THREE.TorusGeometry(RL, 0.035, 4, 24).rotateX(Math.PI / 2), T(X, yL + 1.1 + glassH * 0.5, Z), { color: iron, surf: SURF.METAL, rough: 0.5, uvScale: [10, 0.1] });
  const yR = yL + 1.1 + glassH;
  b.cyl(RL + 0.22, RL + 0.1, 0.22, 24, T(X, yR, Z), { color: iron, surf: SURF.METAL, rough: 0.45 });
  const dome = new THREE.SphereGeometry(RL + 0.08, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.78, 1);
  b.add(dome, T(X, yR + 0.22, Z), { color: C(0x2c3a36), surf: SURF.METAL, rough: 0.42, metal: 0.6, uvScale: [10, 2.5] });
  b.cyl(0.3, 0.22, 0.45, 10, T(X, yR + 0.22 + (RL + 0.08) * 0.78 - 0.06, Z), { color: iron, surf: SURF.METAL, rough: 0.4 });
  b.add(new THREE.SphereGeometry(0.3, 10, 6), T(X, yR + 0.9 + (RL + 0.08) * 0.78 - 0.2, Z), { color: iron, surf: SURF.METAL, rough: 0.35, metal: 0.6, uvScale: [2, 1] });
  b.cyl(0.018, 0.008, 2.0, 4, T(X, yR + 1.0 + (RL + 0.08) * 0.78, Z), { color: iron, surf: SURF.METAL, open: true });

  // the lens: a ribbed Fresnel barrel, bright enough to bloom
  const yLens = yL + 1.1 + glassH * 0.5;
  const lensCol = C(0xfff0c2);
  for (let i = 0; i < 5; i++) {
    const t = (i - 2) / 2, r = 0.62 * Math.sqrt(1 - t * t * 0.55);
    b.cyl(r * 0.92, r * 0.92, 0.3, 14, T(X, yLens - 0.75 + i * 0.3, Z), { color: lensCol, emis: 5.5 - Math.abs(t) * 2.5, rough: 0.2, open: true });
  }
  b.cyl(0.5, 0.5, 0.5, 12, T(X, yL + 0.95, Z), { color: iron, surf: SURF.METAL });
  glow.lens(X, yLens, Z, 5.5, [3.2, 2.5, 1.5]);
  glow.halo(X, yLens, Z, 3.2, [0.5, 0.38, 0.2]);

  // --- lantern glass + beams (own meshes) ---------------------------------------------------------------
  const glassGeo = new THREE.CylinderGeometry(RL - 0.02, RL - 0.02, glassH, 24, 1, true).translate(X, yL + 1.1 + glassH / 2, Z);
  const glass = new THREE.Mesh(glassGeo, new THREE.MeshPhysicalMaterial({
    color: 0x9fb6b8, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.6, side: THREE.DoubleSide,
  }));
  glass.name = 'props-lantern-glass'; glass.renderOrder = 3;
  P.group.add(glass);

  const beamLen = 340, beamR = 13;
  const beamGeo = new THREE.BufferGeometry();
  {
    const parts = [];
    for (const dir of [1, -1]) {
      const c = new THREE.CylinderGeometry(beamR, 0.55, beamLen, 14, 8, true);
      c.translate(0, beamLen / 2, 0).rotateZ(-dir * Math.PI / 2);     // axis along +-X, apex at the lens
      parts.push(c);
    }
    const pos = [], nor = [], idx = []; let base = 0;
    for (const c of parts) {
      pos.push(...c.attributes.position.array); nor.push(...c.attributes.normal.array);
      for (let i = 0; i < c.index.count; i++) idx.push(c.index.getX(i) + base);
      base += c.attributes.position.count;
    }
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    beamGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    beamGeo.setIndex(idx);
  }
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uLen: { value: beamLen } },
    vertexShader: /* glsl */`
      varying vec3 vWorldPos; varying vec3 vN; varying float vAlong;
      uniform float uLen;
      void main() {
        vAlong = abs(position.x) / uLen;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorldPos = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL.common}
      varying vec3 vWorldPos; varying vec3 vN; varying float vAlong;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float facing = abs(dot(normalize(vN), V));
        // a shaft of lit haze: soft towards the silhouette, fading along its length
        float a = pow(facing, 2.2) * exp(-vAlong * 3.2) * (1.0 - smoothstep(0.75, 1.0, vAlong));
        a *= 1.0 - blFogAmount(cameraPosition, vWorldPos);
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * a * 0.03, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.name = 'props-lighthouse-beam'; beam.position.set(X, yLens, Z); beam.frustumCulled = false; beam.renderOrder = 4;
  P.group.add(beam);
  P.updaters.push(() => {
    const a = uniforms.uTime.value * (Math.PI * 2 / BEAM_PERIOD);
    beam.rotation.y = -a;              // beam axis (cos a, 0, sin a), matching the lens flash in the glow shader
    P.beamAngle.value = a;
  });

  // --- keeper's cottage, store, boundary wall, flagpole ---------------------------------------------------
  const cx = X + 15, cz = Z + 9;
  addHouse(P, b, { x: cx, z: cz, w: 10.5, d: 6.2, storeys: 1, yaw: 0.35, wall: white, roof: C(0x9a4f32), lit: 0.75, shutters: green, chimneys: 2, seed: 11 });
  addHouse(P, b, { x: X + 9, z: Z - 9, w: 4.6, d: 3.6, storeys: 1, yaw: -0.5, wall: white, roof: C(0x9a4f32), lit: 0, shutters: green, chimneys: 0, seed: 12, storeyH: 2.3 });
  // dry-stone wall around the compound
  const wallPts = [];
  for (let i = 0; i <= 26; i++) {
    const a = -0.5 + i / 26 * Math.PI * 1.25, r = 21 + 3 * Math.sin(a * 3.0);
    wallPts.push([X + 6 + Math.cos(a) * r, Z + 3 + Math.sin(a) * r * 0.8]);
  }
  for (let i = 0; i < wallPts.length - 1; i++) {
    const [ax, az] = wallPts[i], [bx, bz] = wallPts[i + 1];
    const ay = world.height(ax, az), by = world.height(bx, bz);
    b.beam(ax, ay + 0.25, az, bx, by + 0.25, bz, 0.5, 1.5, { color: C(0x8a8170), surf: SURF.STONE, rough: 0.95 });
  }
  // flagpole with a tricolour-free plain signal flag (red over white) streaming downwind
  const fx = X + 7.5, fz = Z + 13.5, fy = world.height(fx, fz);
  b.cyl(0.075, 0.045, 11, 7, T(fx, fy, fz), { color: white, surf: SURF.PAINT, rough: 0.5, open: true });
  b.add(new THREE.SphereGeometry(0.1, 6, 4), T(fx, fy + 11.05, fz), { color: C(0xb99a3a), rough: 0.3, metal: 0.8, uvScale: [1, 1] });
  addFlag(P, { x: fx, y: fy + 10.8, z: fz, w: 2.4, h: 1.5, colors: [C(0xb22a1e), C(0xe8e2d2)], stripes: 'h', phase: 1.3 });

  return { x: X, z: Z, lensY: yLens, baseY: y0 };
}
