// The sea surface mesh: a polar grid centred under the camera that reaches the horizon.
//
//   - rings: spacing grows with the distance (fine under the camera, tens of metres near the horizon)
//   - spokes: denser in front of the camera than behind it; the mesh is turned with the camera's heading
//
// The grid slides and turns with the camera, so the vertex shader band-limits every wave by the local
// grid spacing (attribute aCell): a wave the grid cannot carry is left to the per-pixel normals, and
// nothing "swims".
//
// Local frame: the camera looks along -Z; position = (x, 0, z); aCell = (spacing across, spacing along the spoke).

const RADIUS = 13200;   // m, just inside the far plane (14000); the last stretch is hidden by the haze

export function buildOceanGrid(THREE, segments) {
  const spokes = Math.max(48, Math.min(320, Math.round(segments)));
  const rings = Math.max(48, Math.min(300, Math.round(segments * 1.02)));

  // ring radii: spacing(r) = base * (0.22 + 0.021 r (1 + r / 900)); `base` is solved so the last ring lands on RADIUS
  const spacing = (r, base) => base * (0.22 + 0.021 * r * (1 + r / 900));
  const reach = (base) => { let r = 0; for (let i = 1; i < rings; i++) r += spacing(r, base); return r; };
  let lo = 0.2, hi = 40;
  for (let it = 0; it < 40; it++) { const mid = 0.5 * (lo + hi); if (reach(mid) < RADIUS) lo = mid; else hi = mid; }
  const base = 0.5 * (lo + hi);
  const radius = new Float32Array(rings), step = new Float32Array(rings);
  for (let i = 1; i < rings; i++) { step[i - 1] = spacing(radius[i - 1], base); radius[i] = radius[i - 1] + step[i - 1]; }
  step[rings - 1] = step[rings - 2];

  // spoke angles: phi(u) = PI (0.4 u + 0.6 u^3), u in -1..1  ->  ~55 % of the spokes in the front 120 degrees
  const W = 0.6;
  const phi = new Float32Array(spokes), dphi = new Float32Array(spokes);
  for (let j = 0; j < spokes; j++) {
    const u = (j / spokes) * 2 - 1;
    phi[j] = Math.PI * ((1 - W) * u + W * u * u * u);
    dphi[j] = Math.PI * ((1 - W) + 3 * W * u * u) * (2 / spokes);
  }

  const n = rings * spokes;
  const pos = new Float32Array(n * 3), cell = new Float32Array(n * 2);
  for (let i = 0, o = 0; i < rings; i++) {
    for (let j = 0; j < spokes; j++, o++) {
      const r = radius[i];
      pos[o * 3] = Math.sin(phi[j]) * r;
      pos[o * 3 + 2] = -Math.cos(phi[j]) * r;
      cell[o * 2] = Math.max(r * dphi[j], step[0]);
      cell[o * 2 + 1] = step[i];
    }
  }
  // ring 0 is a single point: a fan of `spokes` triangles, then quads
  const index = new Uint32Array((spokes + (rings - 2) * spokes * 2) * 3);
  let k = 0;
  for (let j = 0; j < spokes; j++) {
    const j1 = (j + 1) % spokes;
    index[k++] = 0; index[k++] = spokes + j1; index[k++] = spokes + j;
  }
  for (let i = 1; i < rings - 1; i++) {
    for (let j = 0; j < spokes; j++) {
      const j1 = (j + 1) % spokes;
      const a = i * spokes + j, b = i * spokes + j1, c = (i + 1) * spokes + j, d = (i + 1) * spokes + j1;
      index[k++] = a; index[k++] = b; index[k++] = c;
      index[k++] = b; index[k++] = d; index[k++] = c;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCell', new THREE.BufferAttribute(cell, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), RADIUS + 50);
  return { geometry: geo, triangles: index.length / 3, spokes, rings, radius: RADIUS };
}
