// Director: the cinematic shot sequence, the manual camera modes and drag-to-look.
// Publishes ctx.shared.director = { modes, mode, shot, interior, setMode(id, {instant}) }.
import * as THREE from 'three';
import { noise2, smoothstep, clamp } from '../core/noise.js';
import { buildLeman, LEMAN_LABELS } from './director/leman.js';

const MODES = [
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'seat', label: 'Window seat' },
  { id: 'cab', label: 'Driver' },
  { id: 'drone', label: 'Drone' },
  { id: 'beach', label: 'Beach side' },
  { id: 'chase', label: 'Chase' },
  { id: 'aisle', label: 'Aisle' },
  { id: 'aerial', label: 'Aerial' },
  { id: 'station', label: 'Station' },
];

// The edit: [start time, shot]. Times are ride seconds.
const CUTS = [
  [-Infinity, 'stationA'],
  [3.4, 'depart'],
  [9.2, 'beach'],
  [16.8, 'seat'],
  [26.6, 'drone'],
  [31.2, 'bridge'],
  [36.4, 'cab'],
  [43.2, 'aerial'],
  [50.0, 'aisle'],
  [54.2, 'arrive'],
];

export async function create(ctx) {
  const { camera, TRAIN, world, ride, canvas, app } = ctx;

  const leman = ctx.routeId === 'leman';
  // same ids on every route (tools and shortcuts rely on them); only the labels follow the landscape
  const modes = leman ? MODES.map((m) => (LEMAN_LABELS[m.id] ? { ...m, label: LEMAN_LABELS[m.id] } : m)) : MODES;
  let cuts = CUTS;
  const director = {
    modes, mode: 'cinematic', shot: 'stationA', interior: false,
    setMode(id) { if (MODES.some((m) => m.id === id)) { director.mode = id; look.yaw = look.pitch = 0; } },
  };
  ctx.shared.director = director;

  // ---- tree clearance grid (so elevated tracking cameras never end up inside a crown) --------
  const CELL = 6, tops = new Map();
  const key = (cx, cz) => cx * 4099 + cz;
  function stamp(x, z, r, top) {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        const k = key(cx, cz);
        if (!(tops.get(k) > top)) tops.set(k, top);
      }
    }
  }
  const veg = ctx.shared.vegetation;
  if (veg) {
    for (const p of veg.pines || []) stamp(p.x, p.z, 9 * (p.scale || 1), p.y + 15 * (p.scale || 1));
    for (const p of veg.palms || []) stamp(p.x, p.z, 5, p.y + (p.height || 12) + 3);
    for (const p of veg.shrubs || []) stamp(p.x, p.z, 2, p.y + 2.5);
  }
  function clearY(x, z, y, margin = 1.6) {
    const g = world.height(x, z);
    let m = Math.max(g, 0) + margin;
    const t = tops.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (t !== undefined && y < t + 1.5) m = Math.max(m, t + 1.5);
    return Math.max(y, m);
  }

  // ---- drag to look ------------------------------------------------------------------------
  const look = { yaw: 0, pitch: 0, dragging: false, lastX: 0, lastY: 0, idle: 99 };
  if (canvas && !ctx.debug.still) {
    canvas.addEventListener('pointerdown', (e) => { look.dragging = true; look.lastX = e.clientX; look.lastY = e.clientY; look.idle = 0; try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
    canvas.addEventListener('pointermove', (e) => {
      if (!look.dragging) return;
      const k = 0.0042 * (camera.fov / 60);
      look.yaw = clamp(look.yaw - (e.clientX - look.lastX) * k, -2.2, 2.2);
      look.pitch = clamp(look.pitch - (e.clientY - look.lastY) * k, -0.7, 0.7);
      look.lastX = e.clientX; look.lastY = e.clientY; look.idle = 0;
    });
    const end = () => { look.dragging = false; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); canvas.addEventListener('pointerleave', end);
  }

  // ---- helpers -------------------------------------------------------------------------------
  const P = new THREE.Vector3(), L = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const f = {}, qYaw = new THREE.Quaternion(), qPitch = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);
  const carPt = (st, car, x, y, z, out) => out.set(x, y, z).applyMatrix4(st.cars[car].bodyMatrix);
  const sA = world.stations[0], sB = world.stations[1];
  const bridgeMid = world.track.pointAt(world.bridge.midS, new THREE.Vector3());
  let fov = 50, near = 0.3, interior = false, upCar = -1, shake = 1;

  function anchor(st, a, lookOverride) {
    const lk = lookOverride || a.look;
    carPt(st, a.car, a.pos[0], a.pos[1], a.pos[2], P); carPt(st, a.car, lk[0], lk[1], lk[2], L);
    interior = true; upCar = a.car; near = 0.05; shake = 0;
  }

  const shots = {
    stationA(st, t, e) {
      // low on the sea side of the track, the train three-quarter on, the station behind it
      const d = Math.sin(e * 0.07) * 1.6;
      P.set(sA.trackX - 9.2 - d * 0.5, sA.railY + 1.9 + 0.25 * Math.sin(e * 0.05), sA.stopZ + 13.5 + d);
      L.set(sA.trackX + 2.2, sA.railY + 2.45, sA.stopZ - 16);
      fov = 44;
    },
    depart(st, t) {
      // locked-off, low beside the rails ahead of the train; it pulls out towards and past us
      world.track.frameAt(ride.startS + 31, f);
      P.copy(f.pos).addScaledVector(f.left, 4.3).addScaledVector(f.up, 0.5);
      P.y = Math.max(P.y, world.height(P.x, P.z) + 0.6);
      world.track.frameAt(st.s - 3, f);
      L.copy(f.pos).addScaledVector(f.up, 1.9);
      fov = 33;
    },
    beach(st, t, e) {
      // tracking on the sea side, sun behind the camera: the train front-lit, land behind
      const k = smoothstep(9, 17, t);
      carPt(st, 0, -17 - 5 * k, 2.3 + 1.2 * k, 12 - 9 * k, P);
      P.y = clearY(P.x, P.z, P.y, 1.3);
      carPt(st, 0, 0, 2.3, -5, L);
      fov = 41;
    },
    seat(st, t) {
      // window seat: the head turns slowly from looking ahead to looking out at the sea
      const k = smoothstep(17, 25.5, t);
      const a = TRAIN.cameras.seat;
      anchor(st, a, [a.look[0] + Math.sign(a.pos[0]) * 3.0 * k, 1.55 - 0.1 * k, a.look[2] - 2.2 * k]);
      fov = 60;
    },
    drone(st, t, e) {
      // elevated tracking from the land side: the train against the glittering sea and the sun
      const k = smoothstep(26, 32, t);
      carPt(st, 1, 30 - 3 * k, 19 + 2 * k, 20 - 6 * k, P);
      P.y = clearY(P.x, P.z, P.y, 12);
      carPt(st, 1, 0, 2.2, 3, L);
      fov = 43;
    },
    bridge(st, t, e) {
      // locked-off by the inlet: the viaduct against the sun, the train crossing
      P.set(bridgeMid.x + 46, 0, bridgeMid.z - 30);
      P.y = Math.max(world.height(P.x, P.z), 0) + 1.7;
      carPt(st, 0, 0, 1.2, -8, tmp);
      L.set(bridgeMid.x, bridgeMid.y - 1.2, bridgeMid.z).lerp(tmp, 0.28);
      fov = 40;
    },
    cab(st) { anchor(st, TRAIN.cameras.cab); fov = 62; },
    aerial(st, t, e) {
      // high and wide from the land side: the train small against the sea, the headland and the sunset
      const k = smoothstep(43, 50, t);
      carPt(st, 1, 0, 0, 0, tmp);
      P.set(tmp.x + 74 - 8 * k, tmp.y + 34 - 5 * k, tmp.z - 64 + 6 * k);
      P.y = clearY(P.x, P.z, P.y, 10);
      L.set(tmp.x - 46, tmp.y + 1, tmp.z + 40);
      fov = 40;
    },
    aisle(st) { anchor(st, TRAIN.cameras.aisle); fov = 58; },
    arrive(st, t, e) {
      // locked-off beyond the platform end of station B, slow push-in as the train stops
      const k = smoothstep(54, 66, t);
      P.set(sB.trackX - 8.6 + 1.2 * k, sB.railY + 1.75, sB.stopZ + 15.5 - 3.5 * k);
      L.set(sB.trackX + 1.6, sB.railY + 2.4, sB.stopZ - 14);
      fov = 42 - 3 * k;
    },
    chase(st) {
      world.track.frameAt(st.s - TRAIN.length - 15, f);
      P.copy(f.pos).addScaledVector(f.up, 5.2).addScaledVector(f.left, 3.4);
      carPt(st, 2, 0, 2.6, 4, L);
      fov = 50;
    },
    station(st, t, e) {
      // whichever station the train is at / heading to
      if (st.progress < 0.5) shots.stationA(st, t, e); else shots.arrive(st, 66, e);
    },
  };

  // The Léman route has its own edit and camera placement (lake on +X, second track and masts on -X).
  if (leman) {
    try {
      const lm = buildLeman({ ctx, P, L, f, carPt, anchor, setFov: (v) => { fov = v; }, shots: { ...shots } });
      Object.assign(shots, lm.shots);
      cuts = lm.cuts;
      director.cuts = cuts;
    } catch (err) { console.warn('[director] Léman shot list failed, falling back to the generic shots', err); }
  }

  function cinematicShot(t) {
    let name = cuts[0][1], start = -Infinity, next = Infinity;
    for (let i = 0; i < cuts.length; i++) {
      if (t >= cuts[i][0]) { name = cuts[i][1]; start = cuts[i][0]; next = i + 1 < cuts.length ? cuts[i + 1][0] : Infinity; }
    }
    return { name, start, next };
  }

  let lastShot = '';
  return {
    update(frame) {
      const st = frame.ride, t = frame.time, e = frame.elapsed;
      fov = 50; near = 0.3; interior = false; upCar = -1; shake = 1;
      let name = director.mode, fade = 0;
      if (name === 'cinematic') {
        const c = cinematicShot(frame.state === 'title' ? -1 : t);
        name = c.name;
        // quick dip at each cut
        const D = 0.16;
        if (frame.state === 'riding') fade = Math.max(1 - smoothstep(0, D, t - c.start), smoothstep(-D, 0, t - c.next));
      }
      (shots[name] || shots.chase)(st, t, e);
      director.shot = name; director.interior = interior;
      if (name !== lastShot) { lastShot = name; look.yaw = look.pitch = 0; app.emit('shot', name); }
      ctx.shared.post?.setFade?.(fade);

      camera.position.copy(P);
      if (upCar >= 0) camera.up.set(0, 1, 0).applyQuaternion(st.cars[upCar].quaternion); else camera.up.set(0, 1, 0);
      camera.lookAt(L);

      // user look-around (eases back to the designed framing in cinematic mode)
      look.idle += frame.dt;
      if (director.mode === 'cinematic' && !look.dragging && look.idle > 2.5) {
        const k = Math.exp(-frame.dt * 1.8); look.yaw *= k; look.pitch *= k;
      }
      if (look.yaw !== 0 || look.pitch !== 0) {
        qYaw.setFromAxisAngle(tmp.copy(camera.up), look.yaw);
        camera.quaternion.premultiply(qYaw);
        qPitch.setFromAxisAngle(X, look.pitch);
        camera.quaternion.multiply(qPitch);
      }
      // a breath of handheld life on exterior shots
      if (shake > 0 && !ctx.debug.still) {
        const a = 0.0022 * shake;
        qPitch.setFromAxisAngle(X, noise2(e * 0.31, 1.7, 3) * a); camera.quaternion.multiply(qPitch);
        qYaw.setFromAxisAngle(UP, noise2(e * 0.27, 5.2, 4) * a); camera.quaternion.multiply(qYaw);
      }
      camera.userData.baseFov = fov;
      if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
    },
  };
}
