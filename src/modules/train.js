// Exterior of the train: a three-car regional EMU ("Breeze Line" unit 4201).
//
// Per car there are three meshes (paint / detail / glass, see train/materials.js); all moving parts
// (door leaves, steps, bellows, pantograph) are driven by a few "rig" matrices in the vertex shader.
// Bogie frames and wheelsets are two InstancedMeshes for the whole train, lamp halos one more mesh.
//
// Publishes ctx.shared.train = {
//   cars: [Group x3]                 groups whose matrix is frame.ride.cars[i].bodyMatrix
//   headlightPosition(target)        world position between the headlights of the leading cab
//   taillightPosition(target)        same for the rear cab
//   setFakeInterior(v)               0..1 strength of the faked lit saloon behind the glass (the interior
//                                    module may switch it off; it is switched off automatically when
//                                    ctx.shared.interior exists)
//   interiorLight                    0..1 light level used for the window glow
//   meshes, uniforms                 internals
// }
import * as THREE from 'three';
import { makeRng } from '../core/noise.js';
import { Builder } from './train/geo.js';
import { makeAtlas } from './train/atlas.js';
import { PART, LAMP, NDECAL, makePaintMaterial, makeDetailMaterial, makeGlassMaterial, makeRigDepthMaterial, makeGlowMaterial } from './train/materials.js';
import { buildShell } from './train/shell.js';
import { buildFittings, PANTO, noseLamps } from './train/fittings.js';
import { buildBogieGeometry, buildWheelsetGeometry } from './train/bogie.js';
import { resolveLivery, liveryDecals } from './train/livery.js';

const HEAD_Y = 1.235;                        // lamp cluster height on the cab front (see fittings.js)

export async function create(ctx) {
  const { scene, TRAIN, quality, CONFIG } = ctx;
  const level = quality.level;
  const livery = resolveLivery(TRAIN);           // null on the coast: the built-in red livery
  const atlas = makeAtlas(quality, livery);
  const rects = atlas.rects;
  const cars = [], meshes = [], carUniforms = [];
  const state = { fakeInterior: 1, fakeAuto: true, interiorLight: 1 };

  for (let i = 0; i < TRAIN.carCount; i++) {
    const rng = makeRng(CONFIG.seed + 4201 + i * 97);
    const uniforms = {
      uPart: { value: Array.from({ length: PART.COUNT }, () => new THREE.Matrix4()) },
      uCar: { value: new THREE.Vector4(i, TRAIN.hasCab(i, 1) ? 1 : 0, TRAIN.hasCab(i, -1) ? 1 : 0, rng() * 10) },
      uLamp: { value: new Float32Array(LAMP.COUNT).fill(1) },
      uDecalA: { value: Array.from({ length: NDECAL }, () => new THREE.Vector4()) },
      uDecalB: { value: Array.from({ length: NDECAL }, () => new THREE.Vector4()) },
      uDecalUV: { value: Array.from({ length: NDECAL }, () => new THREE.Vector4()) },
      uFrontDecal: { value: new THREE.Vector4(1.52, 0.17, 0.06, i === 1 ? 0 : 1) },
      uFrontDecalUV: { value: new THREE.Vector4(...rects.cabNumber) },
      uGlass: { value: new THREE.Vector4(1, 1, 0, 0) },
    };
    if (livery) {
      const fc = livery.firstClass;
      uniforms.uLivery = { value: new THREE.Vector4(fc ? fc.z0 : 0, fc ? fc.z1 : 0, fc && fc.car === i ? 1 : 0, 0) };
    }
    setDecals(uniforms, i, rects, TRAIN, livery);
    carUniforms.push(uniforms);

    const B = { paint: new Builder(), detail: new Builder(), glass: new Builder() };
    const opts = { level, rng, rects, quality };
    const info = buildShell(B, i, opts);
    buildFittings(B, i, info, opts);

    const g = new THREE.Group();
    g.name = `train-car-${i}`;
    g.matrixAutoUpdate = false;
    const car = { uniforms };
    const depth = makeRigDepthMaterial(uniforms);
    const paint = new THREE.Mesh(B.paint.build(), makePaintMaterial(ctx, atlas, car, livery));
    const detail = new THREE.Mesh(B.detail.build(), makeDetailMaterial(ctx, atlas, uniforms));
    const glass = new THREE.Mesh(B.glass.build(), makeGlassMaterial(ctx, car));
    for (const m of [paint, detail]) { m.castShadow = m.receiveShadow = true; m.customDepthMaterial = depth; }
    glass.renderOrder = 6;                 // after the ocean (2) and after the interior's own transparents
    paint.name = 'paint'; detail.name = 'detail'; glass.name = 'glass';
    // moving parts (open doors, raised pantograph) leave the static bounds: pad the spheres
    for (const m of [paint, detail, glass]) { m.geometry.boundingSphere.radius += 2.5; g.add(m); meshes.push(m); }
    scene.add(g); cars.push(g);
  }

  // ---- running gear: 6 bogies, 12 wheelsets -------------------------------------------------------
  const gearUniforms = {
    uPart: { value: Array.from({ length: PART.COUNT }, () => new THREE.Matrix4()) },
    uCar: { value: new THREE.Vector4(0, 0, 0, 3.7) },
    uLamp: { value: new Float32Array(LAMP.COUNT).fill(1) },
  };
  const gearMat = makeDetailMaterial(ctx, atlas, gearUniforms, { bogie: true });
  const nBogies = TRAIN.carCount * 2;
  const bogies = new THREE.InstancedMesh(buildBogieGeometry(level), gearMat, nBogies);
  const wheels = new THREE.InstancedMesh(buildWheelsetGeometry(level), gearMat, nBogies * 2);
  for (const m of [bogies, wheels]) {
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m); meshes.push(m);
  }
  bogies.name = 'train-bogies'; wheels.name = 'train-wheelsets';

  // ---- lamp halos ------------------------------------------------------------------------------------
  const glow = buildGlow(ctx, TRAIN);
  scene.add(glow); meshes.push(glow);

  // ---- per-frame --------------------------------------------------------------------------------------
  const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _rot = new THREE.Matrix4(), _axle = new THREE.Matrix4();
  const _v = new THREE.Vector3();
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function update(frame) {
    const ride = frame.ride;
    if (state.fakeAuto) state.fakeInterior = ctx.shared.interior ? 0 : 1;
    const open = ride.doorsOpen;
    const plug = smooth(0.0, 0.22, open), slide = smooth(0.16, 1.0, open);
    const stopped = ride.speed < 0.05;
    const warn = (open > 0.001 && open < 0.999) ? (Math.sin(frame.elapsed * 14) > 0 ? 1 : 0.08) : 0;

    for (let i = 0; i < cars.length; i++) {
      const rc = ride.cars[i], g = cars[i], u = carUniforms[i];
      g.matrix.copy(rc.bodyMatrix); g.matrixWorldNeedsUpdate = true;
      const P = u.uPart.value;
      // plug doors: out of the portal first, then apart along the body side
      P[PART.DOOR_A].makeTranslation(0.058 * plug, 0, 0.635 * slide);
      P[PART.DOOR_B].makeTranslation(0.058 * plug, 0, -0.635 * slide);
      P[PART.STEP].makeTranslation(0.165 * smooth(0.0, 0.3, open), 0, 0);
      // gangway: the far end of the bellows rides on the next car
      _inv.copy(rc.bodyMatrix).invert();
      if (i + 1 < cars.length) {
        P[PART.NEXT].multiplyMatrices(_inv, ride.cars[i + 1].bodyMatrix);
        // express it relative to the rest pose (next car exactly one pitch behind)
        P[PART.NEXT].multiply(_m.makeTranslation(0, 0, TRAIN.carPitch));
      }
      // pantograph: the head follows the contact wire (fixed to the track, not to the swaying body)
      if (i === TRAIN.pantograph.car) {
        _v.set(0, TRAIN.contactWireY, TRAIN.pantograph.z).applyMatrix4(rc.matrix).applyMatrix4(_inv);
        PANTO.solve(_v.y, _v.x, P);
      }
      const L = u.uLamp.value;
      L[LAMP.ALWAYS] = 1;
      L[LAMP.HEAD] = i === 0 ? 1 : 0;
      L[LAMP.TAIL] = i === cars.length - 1 ? 1 : 0;
      L[LAMP.BUTTON] = stopped ? 1 : 0.06;
      L[LAMP.INTERIOR] = state.interiorLight;
      L[LAMP.DOORWARN] = warn;
      u.uGlass.value.set(state.fakeInterior, state.interiorLight, 0, 0);
    }

    // bogies and wheelsets ride on the rails (rigid track frames)
    let b = 0, w = 0;
    _rot.makeRotationX(ride.wheelAngle);
    for (let i = 0; i < cars.length; i++) for (let j = 0; j < 2; j++) {
      const bm = ride.cars[i].bogies[j].matrix;
      bogies.setMatrixAt(b++, bm);
      for (let k = 0; k < 2; k++) {
        const dz = (k === 0 ? 0.5 : -0.5) * TRAIN.wheelbase;
        _axle.makeTranslation(0, TRAIN.wheelRadius, dz).multiply(_rot);
        _m.multiplyMatrices(bm, _axle);
        wheels.setMatrixAt(w++, _m);
      }
    }
    bogies.instanceMatrix.needsUpdate = true; wheels.instanceMatrix.needsUpdate = true;

    const gm = glow.material.uniforms.uCarMat.value;
    gm[0].copy(ride.cars[0].bodyMatrix); gm[1].copy(ride.cars[cars.length - 1].bodyMatrix);
  }

  const api = {
    cars, meshes, uniforms: carUniforms, bogies, wheels, glow, atlas,
    get interiorLight() { return state.interiorLight; },
    set interiorLight(v) { state.interiorLight = v; },
    setFakeInterior(v) { state.fakeAuto = false; state.fakeInterior = v; },
    headlightPosition(target = new THREE.Vector3()) {
      return target.set(0, HEAD_Y, TRAIN.carLength / 2 - 0.02).applyMatrix4(cars[0].matrix);
    },
    taillightPosition(target = new THREE.Vector3()) {
      return target.set(0, HEAD_Y, -TRAIN.carLength / 2 + 0.02).applyMatrix4(cars[cars.length - 1].matrix);
    },
    update,
  };
  ctx.shared.train = api;
  update({ ride: ctx.rideState?.cars ? ctx.rideState : ctx.ride.stateAt(-1), elapsed: 0 });
  return { update };
}

/** Lettering on the body sides: [atlas tile, z centre on +X side, z centre on -X side, y centre, height]. */
function setDecals(uniforms, car, rects, TRAIN, livery) {
  const list = [];
  const aspect = (r) => ((r[2] - r[0]) * 2048) / ((r[3] - r[1]) * 1024);
  const add = (name, zL, zR, y, h) => list.push({ r: rects[name], zL, zR, y, hh: h / 2, hw: h * aspect(rects[name]) / 2 });
  const cabSign = TRAIN.hasCab(car, 1) ? 1 : TRAIN.hasCab(car, -1) ? -1 : 0;
  if (livery) liveryDecals(livery, car, TRAIN, add);
  else if (cabSign === 0) {
    add('wordmark', 0, 0, 1.34, 0.36);
    add('two', 4.42, -4.42, 1.36, 0.22); add('two', -4.42, 4.42, 1.36, 0.22);
    add('bike', 6.72, 6.72, 1.52, 0.17);
  } else {
    // roundel + unit number towards the cab, class numerals by the doors
    add('roundel', cabSign * 2.7, cabSign * 2.7, 1.34, 0.44);
    add('unit', cabSign * 1.35, cabSign * 3.95, 1.34, 0.30);
    add('two', 4.42, -4.42, 1.36, 0.22); add('two', -4.42, 4.42, 1.36, 0.22);
    add('wheelchair', -cabSign * 6.72, -cabSign * 6.72, 1.52, 0.17);
  }
  if (!livery) add('data' + car, -2.6, 2.6, 1.045, 0.05);
  list.slice(0, NDECAL).forEach((d, k) => {
    uniforms.uDecalA.value[k].set(d.zL, d.zR, d.y, 1);
    uniforms.uDecalB.value[k].set(d.hw, d.hh, 0, 0);
    uniforms.uDecalUV.value[k].set(d.r[0], d.r[1], d.r[2], d.r[3]);
  });
}

/** Camera-facing halos for the head / marker / tail lamps (one additive mesh). */
function buildGlow(ctx, TRAIN) {
  const lamps = [];
  // front of car 0 (matrix 0): headlights, markers and the top light; rear of the last car (matrix 1): red tails
  for (const l of noseLamps(1)) {
    if (l.kind === 'head') lamps.push({ p: l.p, d: [l.n[0] * 0.5, -0.02, 1], size: 0.95, tight: 10, c: [1.0, 0.86, 0.66], gain: 1.0, m: 0 });
    else if (l.kind === 'marker') lamps.push({ p: l.p, d: l.n, size: 0.45, tight: 3, c: [1.0, 0.9, 0.78], gain: 0.3, m: 0 });
    else if (l.kind === 'top') lamps.push({ p: l.p, d: [0, 0, 1], size: 0.8, tight: 8, c: [1.0, 0.86, 0.66], gain: 0.5, m: 0 });
  }
  for (const l of noseLamps(-1)) {
    if (l.kind === 'tail') lamps.push({ p: l.p, d: l.n, size: 0.7, tight: 3, c: [1.0, 0.05, 0.02], gain: 0.7, m: 1 });
  }
  const pos = [], glowA = [], dir = [], col = [], idx = [];
  lamps.forEach((l, k) => {
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(...l.p); glowA.push(cx, cy, l.size, l.m); dir.push(l.d[0], l.d[1], l.d[2], l.tight);
      col.push(l.c[0] * l.gain, l.c[1] * l.gain, l.c[2] * l.gain);
    }
    idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glowA, 4));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, makeGlowMaterial(ctx));
  mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.name = 'train-lamp-glow';
  return mesh;
}
