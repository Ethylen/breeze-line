// Sun + sky fill lights and the shadow rig.
//
// The sun is only 6.5 degrees above the horizon, so shadows are ~9x longer than the things that cast
// them.  Seen from the light, the ground is almost edge-on: a square frustum would waste most of its
// texels.  The shadow camera is therefore WIDE (across the light, horizontally) and SHORT (light-space
// "up", which maps to ~9x that distance along the ground), and deep along the light so that a caster
// far towards the sun (the lighthouse headland, a palm on the dune) still reaches the train.
import * as THREE from 'three';

export function createSunRig(ctx) {
  const { CONFIG, quality, scene } = ctx;
  const sunDir = CONFIG.sun.dir;

  const hemi = new THREE.HemisphereLight(CONFIG.ambient.sky, CONFIG.ambient.ground, CONFIG.ambient.intensity);
  hemi.name = 'sky-fill';
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(CONFIG.sun.color, CONFIG.sun.intensity);
  sun.name = 'sun';
  sun.castShadow = !!quality.shadows;

  // frustum: half extents in metres
  const level = quality.level;
  const halfW = level >= 2 ? 84 : 72;               // across the light
  const upper = level >= 2 ? 56 : 50;               // light-space up (objects above / ground away from the sun)
  const lower = level >= 2 ? 34 : 30;               // light-space down (ground towards the sun)
  const DIST = 520, NEAR = 2, FAR = 1040;           // camera sits DIST towards the sun from the focus
  const size = quality.shadowMapSize;
  const cam = sun.shadow.camera;
  cam.left = -halfW; cam.right = halfW; cam.top = upper; cam.bottom = -lower; cam.near = NEAR; cam.far = FAR;
  cam.updateProjectionMatrix();
  sun.shadow.mapSize.set(size, size);
  const texelX = (2 * halfW) / size, texelY = (upper + lower) / size;
  // Bias: a constant ~3 cm along the light plus a normal offset of about a texel and a half.  (three
  // renders BACK faces into the shadow map, so the open ground never shadows itself; the normal offset
  // is for closed, curved shapes and stays small enough not to detach the train from its shadow.)
  sun.shadow.bias = -0.03 / (FAR - NEAR);
  sun.shadow.normalBias = Math.max(texelX, texelY) * 1.5;
  sun.shadow.radius = level >= 2 ? 2.6 : 2.0;       // soft, penumbra-like edges (texels)
  scene.add(sun, sun.target);

  // constant light-space axes (same construction as Object3D.lookAt): used to snap the focus to whole
  // shadow texels so that the shadow edges do not crawl while the train moves
  const lz = sunDir.clone().normalize();
  const lx = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), lz).normalize();
  const ly = new THREE.Vector3().crossVectors(lz, lx).normalize();

  const manual = new THREE.Vector3();
  let hasManual = false;
  const focus = new THREE.Vector3(), aim = new THREE.Vector3(), fwd = new THREE.Vector3(), snapped = new THREE.Vector3();

  function place(p) {
    const fx = Math.round(p.dot(lx) / texelX) * texelX;
    const fy = Math.round(p.dot(ly) / texelY) * texelY;
    const fz = Math.round(p.dot(lz));
    snapped.set(0, 0, 0).addScaledVector(lx, fx).addScaledVector(ly, fy).addScaledVector(lz, fz);
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(lz, DIST);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  }

  /** Fix the centre of the shadowed area (world position), or pass null to return to the automatic focus. */
  function setShadowFocus(v) {
    if (v) { manual.copy(v); hasManual = true; } else hasManual = false;
  }

  function update(frame) {
    if (hasManual) { place(manual); return; }
    // automatic: the middle car, leaning towards what the camera looks at when the camera is far away
    const train = frame.ride.cars[1].position;
    const camera = frame.camera;
    focus.copy(train);
    const d = camera.position.distanceTo(train);
    const w = THREE.MathUtils.smoothstep(d, 0.45 * halfW, 1.15 * halfW);
    if (w > 0) {
      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1); else fwd.normalize();
      // a point on the view axis: next to the train if we are looking at it, otherwise mid-frustum
      const along = THREE.MathUtils.clamp(aim.subVectors(train, camera.position).dot(fwd), 0.35 * halfW, 0.9 * halfW);
      aim.copy(camera.position).addScaledVector(fwd, along);
      aim.y = Math.min(camera.position.y, train.y + 2);
      focus.lerp(aim, w);
    }
    place(focus);
  }

  place(focus.copy(ctx.rideState.cars[1].position));
  return { sun, hemi, setShadowFocus, update, shadowArea: { halfWidth: halfW, up: upper, down: lower, texelX, texelY } };
}
