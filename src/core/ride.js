// Ride kinematics: ride time t (s) -> distance along the track, speed, acceleration, door state,
// and the pose of every car.  Deterministic and stateless (stateAt(t) can be called for any t).
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { TRAIN } from './trainspec.js';
import { world } from './world.js';
import { noise2, smoothstep, clamp } from './noise.js';

const R = CONFIG.ride;
const DT = 1 / 120;

// trapezoidal acceleration pulse (jerk limited), unit area => integrates to a velocity change of 1
function pulse(x, total, rampIn, rampOut) {
  if (x <= 0 || x >= total) return 0;
  const hold = total - rampIn - rampOut;
  const peak = 1 / (hold + 0.5 * (rampIn + rampOut));
  if (x < rampIn) return peak * smoothstep(0, rampIn, x);
  if (x > total - rampOut) return peak * (1 - smoothstep(total - rampOut, total, x));
  return peak;
}

function buildTable() {
  const s0 = world.stations[0].stopS, s1 = world.stations[1].stopS;
  const D = s1 - s0;
  const n = Math.ceil((R.arriveAt - R.departAt) / DT) + 1;
  const vs = new Float32Array(n), ss = new Float32Array(n), as = new Float32Array(n);
  let v = 0, s = 0;
  const brakeStart = R.arriveAt - R.departAt - R.brakeTime;
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    const a = pulse(t, R.accelTime, 3.5, 5.0) - pulse(t - brakeStart, R.brakeTime, 4.0, 4.5);
    as[i] = a; vs[i] = Math.max(0, v); ss[i] = s;
    v += a * DT; s += Math.max(0, v) * DT;
  }
  const k = D / s; // distance is linear in the velocity scale
  for (let i = 0; i < n; i++) { vs[i] *= k; ss[i] *= k; as[i] *= k; }
  ss[n - 1] = D; vs[n - 1] = 0;
  return { s0, D, n, vs, ss, as, vmax: k };
}
const TBL = buildTable();

const _fa = {}, _fb = {};
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _o = new THREE.Vector3();
const _m = new THREE.Matrix4(), _sway = new THREE.Matrix4(), _e = new THREE.Euler();

function makeCar(i) {
  return {
    index: i, sCenter: 0,
    matrix: new THREE.Matrix4(),      // rigid pose from the track (use for bogies / anything on the rails)
    bodyMatrix: new THREE.Matrix4(),  // pose incl. suspension sway (use for the body, interior, cameras)
    position: new THREE.Vector3(), quaternion: new THREE.Quaternion(),
    bogies: [ { s: 0, matrix: new THREE.Matrix4() }, { s: 0, matrix: new THREE.Matrix4() } ], // [front, rear]
  };
}

function frameToMatrix(f, m) {
  return m.makeBasis(f.left, f.up, f.tan).setPosition(f.pos);
}

export const ride = {
  distance: TBL.D,
  vmax: TBL.vmax,
  startS: TBL.s0,
  timeline: R,

  /** Fill and return a state object for ride time t (seconds; t<0 = waiting at the station). */
  stateAt(t, out = {}) {
    const tm = clamp(t - R.departAt, 0, R.arriveAt - R.departAt);
    const f = tm / DT, i = Math.min(TBL.n - 2, Math.floor(f)), u = f - i;
    const sRel = TBL.ss[i] + (TBL.ss[i + 1] - TBL.ss[i]) * u;
    out.t = t;
    out.s = TBL.s0 + sRel;                     // track distance of the FRONT (nose tip) of the train
    out.distance = sRel;                        // metres travelled
    out.speed = TBL.vs[i] + (TBL.vs[i + 1] - TBL.vs[i]) * u;   // m/s
    out.accel = (t < R.departAt || t > R.arriveAt) ? 0 : TBL.as[i] + (TBL.as[i + 1] - TBL.as[i]) * u; // m/s^2
    out.progress = sRel / TBL.D;               // 0..1
    out.phase = t < R.departAt ? 'boarding' : t >= R.arriveAt ? 'arrived'
      : tm < R.accelTime ? 'accelerating' : tm > (R.arriveAt - R.departAt - R.brakeTime) ? 'braking' : 'cruising';
    // doors: 1 = fully open, 0 = closed (platform side = +X)
    out.doorsOpen = t < R.doorsCloseEnd ? 1 - smoothstep(R.doorsCloseStart, R.doorsCloseEnd, t)
      : smoothstep(R.doorsOpenStart, R.doorsOpenEnd, t);
    out.wheelAngle = sRel / TRAIN.wheelRadius; // radians rolled since departure
    // cars
    const cars = out.cars || (out.cars = Array.from({ length: TRAIN.carCount }, (_, k) => makeCar(k)));
    const sp = out.speed / TBL.vmax;
    for (let k = 0; k < cars.length; k++) {
      const car = cars[k];
      const sc = out.s - TRAIN.carLength / 2 - k * TRAIN.carPitch;
      car.sCenter = sc;
      const fa = world.track.frameAt(sc + TRAIN.bogieOffset, _fa);
      const fb = world.track.frameAt(sc - TRAIN.bogieOffset, _fb);
      car.bogies[0].s = sc + TRAIN.bogieOffset; frameToMatrix(fa, car.bogies[0].matrix);
      car.bogies[1].s = sc - TRAIN.bogieOffset; frameToMatrix(fb, car.bogies[1].matrix);
      _o.addVectors(fa.pos, fb.pos).multiplyScalar(0.5);
      _z.subVectors(fa.pos, fb.pos).normalize();
      _y.addVectors(fa.up, fb.up).normalize();
      _x.crossVectors(_y, _z).normalize();
      _y.crossVectors(_z, _x).normalize();
      car.matrix.makeBasis(_x, _y, _z).setPosition(_o);
      // suspension sway: tiny roll / yaw / bounce driven by distance, scaled by speed
      const q = sc * 0.085 + k * 3.7;
      const roll = (noise2(q, 1.3, 7) * 0.0065 + noise2(q * 3.1, 4.4, 8) * 0.002) * sp;
      const yaw = noise2(q * 1.7, 9.1, 9) * 0.0016 * sp;
      const bounce = (noise2(q * 2.3, 2.2, 10) * 0.012 + noise2(q * 7.0, 6.0, 11) * 0.004) * sp;
      const lat = noise2(q * 1.3, 5.5, 12) * 0.014 * sp;
      // brake/accel pitch (nose dips when braking)
      const pitch = -out.accel * 0.0022;
      _sway.makeRotationFromEuler(_e.set(pitch, yaw, roll, 'YXZ')).setPosition(lat, bounce, 0);
      car.bodyMatrix.multiplyMatrices(car.matrix, _sway);
      car.bodyMatrix.decompose(car.position, car.quaternion, _x);
    }
    return out;
  },

  /** World position of a car-local point (uses bodyMatrix). */
  carPoint(state, carIndex, local, target = new THREE.Vector3()) {
    return target.set(local[0], local[1], local[2]).applyMatrix4(state.cars[carIndex].bodyMatrix);
  },
};
export default ride;
