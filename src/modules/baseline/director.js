// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) director: a handful of camera modes. To be replaced by the real cinematography.
// Publishes ctx.shared.director = { modes: [{id, label}], mode, setMode(id, {instant}) }.
import * as THREE from 'three';

export async function create(ctx) {
  const { camera, TRAIN, world, ride } = ctx;
  const modes = [
    { id: 'cinematic', label: 'Cinematic' }, { id: 'seat', label: 'Window seat' }, { id: 'cab', label: 'Driver' },
    { id: 'drone', label: 'Drone' }, { id: 'beach', label: 'Beach side' }, { id: 'chase', label: 'Chase' }, { id: 'aisle', label: 'Aisle' },
  ];
  const director = { modes, mode: 'cinematic', setMode(id) { if (modes.some((m) => m.id === id)) director.mode = id; } };
  ctx.shared.director = director;
  const p = new THREE.Vector3(), l = new THREE.Vector3(), f = {};

  function anchor(st, a, fov) {
    ride.carPoint(st, a.car, a.pos, p); ride.carPoint(st, a.car, a.look, l);
    camera.position.copy(p); camera.up.set(0, 1, 0).applyQuaternion(st.cars[a.car].quaternion); camera.lookAt(l);
    camera.near = 0.06; camera.userData.baseFov = fov;
  }
  function world3(st, local, car = 1) { return ride.carPoint(st, car, local, new THREE.Vector3()); }

  return {
    update(frame) {
      const st = frame.ride;
      let mode = director.mode;
      if (mode === 'cinematic') {
        const t = frame.time;
        mode = t < 4 ? 'station' : t < 14 ? 'drone' : t < 24 ? 'seat' : t < 33 ? 'beach' : t < 42 ? 'cab' : t < 52 ? 'drone' : 'chase';
      }
      camera.up.set(0, 1, 0); camera.near = 0.3;
      if (mode === 'seat') anchor(st, TRAIN.cameras.seat, 62);
      else if (mode === 'cab') anchor(st, TRAIN.cameras.cab, 58);
      else if (mode === 'aisle') anchor(st, TRAIN.cameras.aisle, 60);
      else if (mode === 'drone') { camera.position.copy(world3(st, [26, 9, 16])); camera.lookAt(world3(st, [0, 2.2, 2])); camera.userData.baseFov = 42; }
      else if (mode === 'beach') { camera.position.copy(world3(st, [-30, 2.2, 22])); camera.position.y = Math.max(camera.position.y, world.height(camera.position.x, camera.position.z) + 1.6); camera.lookAt(world3(st, [0, 2.4, 0])); camera.userData.baseFov = 40; }
      else if (mode === 'station') { const s0 = world.stations[0]; camera.position.set(s0.trackX - 9, s0.railY + 2.2, s0.stopZ + 14); camera.lookAt(s0.trackX + 2, s0.railY + 2.4, s0.stopZ - 20); camera.userData.baseFov = 46; }
      else { world.track.frameAt(st.s - TRAIN.length - 14, f); camera.position.copy(f.pos).addScaledVector(f.up, 4.6).addScaledVector(f.left, 3.2); camera.lookAt(world3(st, [0, 2.6, 0], 2)); camera.userData.baseFov = 48; }
      if (camera.near !== camera.userData.lastNear) { camera.userData.lastNear = camera.near; camera.updateProjectionMatrix(); }
    },
  };
}
