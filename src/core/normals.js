// Repairs vertex normals of merged geometry.
// Collapsed edges (pointed caps, zero-width quads, tube ends) leave normals of zero length. In a fragment
// shader normalize(0) is NaN, and the bloom chain spreads one NaN pixel into a large black square.

/** Replace zero / non-finite normals in the flat array `nrm` by the area-weighted normal of the adjacent faces. */
export function repairNormals(pos, nrm, idx) {
  const bad = new Map();
  for (let i = 0; i < nrm.length; i += 3) {
    const l2 = nrm[i] * nrm[i] + nrm[i + 1] * nrm[i + 1] + nrm[i + 2] * nrm[i + 2];
    if (!(l2 > 1e-6 && l2 < Infinity)) bad.set(i / 3, [0, 0, 0]);
  }
  if (!bad.size) return 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (!bad.has(a) && !bad.has(b) && !bad.has(c)) continue;
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { const n = bad.get(v); if (n) { n[0] += nx; n[1] += ny; n[2] += nz; } }
  }
  for (const [v, n] of bad) {
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l > 1e-12) { nrm[v * 3] = n[0] / l; nrm[v * 3 + 1] = n[1] / l; nrm[v * 3 + 2] = n[2] / l; }
    else { nrm[v * 3] = 0; nrm[v * 3 + 1] = 1; nrm[v * 3 + 2] = 0; }
  }
  return bad.size;
}
