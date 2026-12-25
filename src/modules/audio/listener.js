// The "ears": turns the camera pose and the ride state into the handful of numbers the mix needs
// (inside or outside, distance and bearing of the train and of each bogie, how close the sea is,
// the gust at the microphone, shelter of a station, foliage nearby, viaduct, curve ...).
// Allocation-free; a few dozen arithmetic operations per frame.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const INTERIOR_MODES = { seat: 1, cab: 1, aisle: 1 };
const VEG_CELL = 14;

export function createListener({ world, TRAIN, ride, shared }) {
  const halfL = TRAIN.carLength / 2;
  const waterSide = world.waterSide === 1 ? 1 : -1;
  const route = { s0: world.stations[0].stopS - TRAIN.length, s1: world.stations[1].stopS };

  // strongest curvature of the route, to normalise the flange noise
  let kMax = 1e-6;
  for (let s = route.s0; s <= route.s1; s += 4) kMax = Math.max(kMax, Math.abs(world.track.curvatureAt(s)));

  // foliage density grid from the vegetation module (falls back to the terrain classes)
  let veg = null;
  const v = shared && shared.vegetation;
  if (v && (v.palms || v.pines || v.shrubs || v.trees || v.vines)) {
    const b = world.bounds, nx = Math.ceil((b.x1 - b.x0) / VEG_CELL), nz = Math.ceil((b.z1 - b.z0) / VEG_CELL);
    const grid = new Float32Array(nx * nz);
    const stamp = (list, weight) => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p) continue;
        const cx = Math.floor((p.x - b.x0) / VEG_CELL), cz = Math.floor((p.z - b.z0) / VEG_CELL);
        if (cx >= 0 && cz >= 0 && cx < nx && cz < nz) grid[cz * nx + cx] += weight;
      }
    };
    stamp(v.palms, 3); stamp(v.pines, 2); stamp(v.shrubs, 0.6); stamp(v.agaves, 0.3);
    // optional lists of the Léman route: broadleaf / poplar / fir trees, and vines (many, each one whispers)
    stamp(v.trees, 2.2); stamp(v.vines, Array.isArray(v.vines) && v.vines.length > 4000 ? 0.04 : 0.12);
    veg = { grid, nx, nz, x0: b.x0, z0: b.z0 };
  }
  const cls = {};
  let vegValue = 0.4, vegClock = 1e9;
  function foliageAt(x, z) {
    if (veg) {
      const cx = Math.floor((x - veg.x0) / VEG_CELL), cz = Math.floor((z - veg.z0) / VEG_CELL);
      let sum = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ix = cx + dx, iz = cz + dz;
          if (ix >= 0 && iz >= 0 && ix < veg.nx && iz < veg.nz) sum += veg.grid[iz * veg.nx + ix] * (dx || dz ? 0.6 : 1);
        }
      }
      return clamp(0.18 + sum / 9, 0, 1);
    }
    world.classify(x, z, cls);
    return cls.water ? 0 : clamp(0.15 + 0.6 * (cls.dune || 0) + 0.7 * (cls.meadow || 0) + 0.5 * (cls.hill || 0) + 0.45 * (cls.vine || 0) + 0.85 * (cls.forest || 0), 0, 1);
  }

  const L = {
    t: -1, dt: 1 / 60, speed: 0, speedN: 0, accel: 0, s: 0, moving: 0,
    inside: 0, car: 1, localZ: 0, listenerS: 0, doors: 0,
    trainDist: 0, trainPan: 0, doppler: 1,
    bogieDist: new Float32Array(6), bogiePan: new Float32Array(6), bogieAlong: new Float32Array(6),
    shore: 50, seaPan: 0, gust: 0.5, calm: 0, foliage: 0.4, height: 2,
    bridge: 0, onBridge: 0, curve: 0, tangentPan: 0,
    vmax: ride.vmax, state: 'title',
  };
  let prevDist = -1;

  /**
   * frame: the shell's frame object ({ time, dt, elapsed, ride, camera, state }).
   * director: ctx.shared.director (optional).  paused: freeze the train (ride clock stopped).
   */
  function compute(frame, director, paused) {
    const st = frame.ride, cam = frame.camera, cp = cam.position, m = cam.matrixWorld.elements;
    const rx = m[0], ry = m[1], rz = m[2];                       // camera right vector
    const dt = Math.max(1e-3, frame.dt || 1 / 60);
    L.t = frame.time; L.dt = dt; L.state = frame.state;
    L.speed = paused ? 0 : st.speed; L.accel = paused ? 0 : st.accel; L.s = st.s;
    L.speedN = clamp(L.speed / ride.vmax, 0, 1);
    L.doors = st.doorsOpen || 0;

    // ---- where is the microphone relative to the train? -------------------------------------
    let best = 1e9, inside = 0, bestCar = 1, bestZ = 0, px = 0, py = 0, pz = 0;
    for (let k = 0; k < st.cars.length; k++) {
      const e = st.cars[k].bodyMatrix.elements;
      const dx = cp.x - e[12], dy = cp.y - e[13], dz = cp.z - e[14];
      const lx = dx * e[0] + dy * e[1] + dz * e[2], ly = dx * e[4] + dy * e[5] + dz * e[6], lz = dx * e[8] + dy * e[9] + dz * e[10];
      const ox = lx - clamp(lx, -TRAIN.halfWidth, TRAIN.halfWidth), oy = ly - clamp(ly, TRAIN.skirtY, TRAIN.roofY), oz = lz - clamp(lz, -halfL, halfL);
      const d = Math.sqrt(ox * ox + oy * oy + oz * oz);
      if (d < best) {
        best = d; bestCar = k; bestZ = clamp(lz, -halfL, halfL);
        // vector from the microphone to the nearest point of the body, in world space
        px = -(ox * e[0] + oy * e[4] + oz * e[8]); py = -(ox * e[1] + oy * e[5] + oz * e[9]); pz = -(ox * e[2] + oy * e[6] + oz * e[10]);
        inside = d < 1e-4 && ly > TRAIN.floorY - 0.3 ? 1 : 0;
      }
    }
    if (director && (director.interior === true || (director.interior === undefined && INTERIOR_MODES[director.mode]))) inside = 1;
    L.inside = inside; L.car = bestCar; L.localZ = bestZ;
    L.listenerS = st.cars[bestCar].sCenter + bestZ;
    L.trainDist = best;
    L.trainPan = best > 0.5 ? clamp((px * rx + py * ry + pz * rz) / best, -1, 1) * 0.8 : 0;

    // radial speed for a gentle Doppler shift; a camera cut shows up as an impossible speed and is ignored
    if (prevDist >= 0 && !inside) {
      const vr = (best - prevDist) / dt;
      if (Math.abs(vr) < 48) L.doppler = clamp(343 / (343 + vr), 0.9, 1.1);
    } else L.doppler = 1;
    prevDist = best;

    // bogies: outside -> true distance and bearing; inside -> distance along the train
    const along = -bestCar * TRAIN.carPitch + bestZ;
    for (let k = 0; k < st.cars.length; k++) {
      for (let b = 0; b < 2; b++) {
        const e = st.cars[k].bogies[b].matrix.elements, i = k * 2 + b;
        const dx = e[12] - cp.x, dy = e[13] + 0.5 - cp.y, dz = e[14] - cp.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        L.bogieDist[i] = d;
        L.bogiePan[i] = d > 0.5 ? clamp((dx * rx + dy * ry + dz * rz) / d, -1, 1) * 0.85 : 0;
        L.bogieAlong[i] = Math.abs(-k * TRAIN.carPitch + (b ? -TRAIN.bogieOffset : TRAIN.bogieOffset) - along);
      }
    }
    // which way does the landscape stream past? (+1: towards the right ear)
    const e1 = st.cars[bestCar].matrix.elements;
    L.tangentPan = -(e1[8] * rx + e1[9] * ry + e1[10] * rz);

    // ---- the place ------------------------------------------------------------------------------
    L.shore = world.shoreDist(cp.x, cp.z);
    L.seaPan = clamp(waterSide * rx, -1, 1);                    // towards the water: the sea on -X, the lake on +X
    L.gust = world.gustAt(cp.x, cp.z, frame.elapsed);
    let calm = 0;
    for (let i = 0; i < world.stations.length; i++) {
      const sn = world.stations[i], p = sn.platform;
      const dx = cp.x - (p.x0 + p.x1) / 2, dz = cp.z - clamp(cp.z, p.z0, p.z1);
      calm = Math.max(calm, 1 - smooth(45, 170, Math.sqrt(dx * dx + dz * dz)));
    }
    L.calm = calm;
    vegClock += dt;
    if (vegClock > 0.12) { vegClock = 0; vegValue = foliageAt(cp.x, cp.z); L.height = cp.y - Math.max(0, world.height(cp.x, cp.z)); }
    L.foliage = vegValue;

    // ---- the line under the train -----------------------------------------------------------------
    const br = world.bridge, tail = st.s - TRAIN.length;
    if (br && br.s1 - br.s0 > 0.5) {
      L.bridge = clamp((Math.min(st.s, br.s1) - Math.max(tail, br.s0)) / Math.min(TRAIN.length, br.s1 - br.s0), 0, 1);
      L.onBridge = smooth(br.s0 - 6, br.s0 + 4, L.listenerS) * (1 - smooth(br.s1 - 4, br.s1 + 6, L.listenerS));
    } else L.bridge = L.onBridge = 0;
    L.curve = clamp(Math.abs(world.track.curvatureAt(st.s - TRAIN.length / 2)) / kMax, 0, 1);
    return L;
  }

  return { L, compute, route, kMax };
}
