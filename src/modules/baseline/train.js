// BASELINE (stable reference copy; load with ?base=NAME or --base NAME) train: three boxes on the rails. To be replaced by the real rolling stock.
import * as THREE from 'three';

export async function create(ctx) {
  const { scene, TRAIN } = ctx;
  const cars = [];
  const red = new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: 0.35, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1c20, roughness: 0.4, metalness: 0.5 });
  for (let i = 0; i < TRAIN.carCount; i++) {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    const body = new THREE.Mesh(new THREE.BoxGeometry(TRAIN.halfWidth * 2, TRAIN.roofY - TRAIN.skirtY, TRAIN.carLength), red);
    body.position.y = (TRAIN.roofY + TRAIN.skirtY) / 2; body.castShadow = body.receiveShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(TRAIN.halfWidth * 2 + 0.02, TRAIN.headY - TRAIN.sillY, TRAIN.carLength - 1.2), dark);
    band.position.y = (TRAIN.headY + TRAIN.sillY) / 2;
    g.add(body, band);
    scene.add(g); cars.push(g);
  }
  ctx.shared.train = { cars };
  return { update(frame) { for (let i = 0; i < cars.length; i++) { cars[i].matrix.copy(frame.ride.cars[i].bodyMatrix); cars[i].matrixWorldNeedsUpdate = true; } } };
}
