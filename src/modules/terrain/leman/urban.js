// Léman: the ground of the built-up areas. Instead of noise patches, a street plan tied to world position:
//   cities (Lausanne, Genève)  the perimeter-block lattice of props/leman/towns.js, bend and all: asphalt carriageways
//                              with granite kerbs, slab pavements and parking bays between the blocks; every block is a
//                              public garden (lawns, gravel paths, clipped borders), a sett-paved square or a gravel court
//                              (under a built block only its courtyard shows)
//   old town (Nyon)            sett lanes with a central gutter between the house rows, garden plots behind low walls
//   villages, suburbs, slopes  hedged garden plots with lawns, kitchen gardens and gravel yards, narrow lanes
// Along the railway (about 12 m either side) the town gives way to a rough grass verge with a gravel service path.
// All edges are box-filtered with the pixel footprint, so the plan melts into its mean colour with distance.
const f = (n) => { const s = Number(n).toFixed(6); return s.includes('.') ? s : s + '.0'; };

const TRACK_Z0 = -880, TRACK_Z1 = 1880, TRACK_STEP = 4;      // the z clamp of towns.js
const TRACK_N = Math.round((TRACK_Z1 - TRACK_Z0) / TRACK_STEP) + 1;

/** track x by z as a 1-row float texture (the block lattice straightens within 55 m of the line). */
export function trackXTexture(THREE, world) {
  const data = new Float32Array(TRACK_N);
  for (let i = 0; i < TRACK_N; i++) data[i] = world.track.xAtZ(TRACK_Z0 + i * TRACK_STEP);
  const tex = new THREE.DataTexture(data, TRACK_N, 1, THREE.RedFormat, THREE.FloatType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function urbanShader(world) {
  const town = (id) => world.towns.find((t) => t.id === id) || { x: 1e6, z: 1e6, rx: 1, rz: 1 };
  const idx = (id) => Math.max(0, world.towns.findIndex((t) => t.id === id));
  const L = town('lausanne'), G = town('geneve'), N = town('nyon');
  const split = (L.z + L.rz + G.z - G.rz) / 2;
  return /* glsl */`
uniform sampler2D uTrackX;

float lmTrackX(float z) {
  float u = clamp((z - ${f(TRACK_Z0)}) / ${f(TRACK_STEP)}, 0.0, ${f(TRACK_N - 1.001)});
  float i = floor(u);
  float a = textureLod(uTrackX, vec2((i + 0.5) / ${f(TRACK_N)}, 0.5), 0.0).r;
  float b = textureLod(uTrackX, vec2((i + 1.5) / ${f(TRACK_N)}, 0.5), 0.0).r;
  return mix(a, b, u - i);
}
// box-filtered step / band / periodic line (fw = pixel footprint in metres)
float lmE(float x, float fw) { return clamp(x / fw + 0.5, 0.0, 1.0); }
float lmBand(float x, float lo, float hi, float fw) { return lmE(x - lo, fw) - lmE(x - hi, fw); }
float lmLines(float c, float period, float w, float fw) {
  float d = abs(fract(c / period - 0.5) - 0.5) * period;
  return mix(1.0 - lmE(d - 0.5 * w, fw), w / period, smoothstep(0.3, 0.7, fw / period));
}
vec2 lmWarp(vec2 l, float ph) {
  return vec2(24.0 * sin(l.y / 118.0 + ph) + 9.0 * sin(l.y / 47.0 + l.x / 160.0 + 2.0 * ph),
              15.0 * sin(l.x / 97.0 + 1.3 + ph) + 6.0 * sin(l.x / 39.0 + l.y / 140.0 + ph));
}

// what lies on the ground at one point of a town (weights 0..1, composed in this order over asphalt)
struct LmUrban { float pave; float setts; float gravel; float soil; float lawn; float hedge; float stone; float paint; float dark; float tone; };

// ---- city: the block lattice of towns.js (block 34 x 56 m, 11 m streets, odd columns shifted) ----------------
void lmCity(vec2 xz, vec2 c0, float ph, float txHere, float fw, inout LmUrban u) {
  vec2 g = xz - c0;
  float wk0 = clamp((abs(xz.x - txHere) - 55.0) / 150.0, 0.0, 1.0);
  vec2 q = g - wk0 * lmWarp(g, ph);
  q = g - wk0 * lmWarp(q, ph);
  float ia = floor((q.x - 23.0) / 45.0 + 0.5);
  float jl = mod(ia, 2.0) * 20.1;
  float il = floor((q.y - jl) / 67.0 + 0.5);
  vec2 gc = vec2(ia * 45.0 + 23.0, il * 67.0 + jl);
  float wk = clamp((abs(c0.x + gc.x - lmTrackX(c0.y + gc.y)) - 55.0) / 150.0, 0.0, 1.0);
  vec2 d = g - gc - wk * lmWarp(gc, ph);
  float dw = lmWarp(gc + vec2(0.0, 6.0), ph).x - lmWarp(gc - vec2(0.0, 6.0), ph).x;
  float yaw = wk * atan(dw / 12.0) * 0.9;
  float cy = cos(yaw), sy = sin(yaw);
  vec2 p = vec2(d.x * cy - d.y * sy, d.x * sy + d.y * cy);        // block-local: x across, y along the block
  float rnd = blHash12(vec2(ia, il) + 31.7 + ph);
  vec2 a = abs(p) - vec2(17.0, 28.0);
  float sd = max(a.x, a.y);                                       // > 0: the street
  u.tone = rnd;
  // the street: pavement, kerb, gutter, carriageway with parking bays along the long sides
  float street = lmE(sd, fw);
  u.pave = lmBand(sd, 0.0, 2.1, fw);
  u.stone = lmBand(sd, 2.1, 2.3, fw);
  u.dark = lmBand(sd, 2.3, 2.65, fw) * 0.45;
  float longSide = step(a.y, a.x);
  u.paint = lmBand(sd, 2.45, 4.3, fw) * lmLines(p.y, 5.6, 0.12, fw) * longSide * step(0.0, p.x) * 0.8;
  u.paint = max(u.paint, lmBand(sd, 4.3, 4.42, fw) * longSide * step(0.0, p.x) * 0.6);
  // the block
  float inside = 1.0 - street, dep = -sd;
  if (rnd < 0.56) {                                               // a public garden
    float path = max(1.0 - lmE(abs(p.x) - 1.1, fw), 1.0 - lmE(abs(p.y) - 1.1, fw));
    path = max(path, 1.0 - lmE(length(p) - 3.4, fw));             // a round point where the paths cross
    u.gravel = inside * max(lmBand(dep, 0.0, 1.5, fw), path * lmE(dep - 1.5, fw));
    u.hedge = inside * lmBand(dep, 1.5, 2.2, fw) * (1.0 - path);
    u.lawn = inside * lmE(dep - 2.2, fw) * (1.0 - path);
  } else if (rnd < 0.80) {                                        // a paved square: setts between bands of pale stone
    u.setts = inside;
    u.dark = max(u.dark, inside * 0.16 * mod(floor(p.x / 6.8 + 0.5) + floor((p.y - 3.5) / 7.0 + 0.5), 2.0) * (1.0 - smoothstep(1.5, 5.0, fw)));
    u.stone = max(u.stone, inside * max(max(lmLines(p.x, 6.8, 0.5, fw), lmLines(p.y - 3.5, 7.0, 0.5, fw)), 1.0 - lmE(dep - 0.5, fw)) * 0.85);
  } else {                                                        // a gravel court framed by a strip of lawn
    u.gravel = inside;
    u.lawn = inside * lmBand(dep, 0.4, 3.0, fw) * (1.0 - lmLines(p.y, 14.0, 3.0, fw));
    u.stone = max(u.stone, inside * (lmBand(dep, 0.0, 0.4, fw) + lmBand(dep, 3.0, 3.25, fw)) * 0.8);
  }
}

// ---- old town: house rows 24 m apart, 34 m long, odd rows shifted by half (towns.js) --------------------------
void lmOldTown(vec2 xz, vec2 c0, float fw, inout LmUrban u) {
  vec2 g = xz - c0;
  vec2 l = vec2(g.x * ${f(Math.cos(0.12))} - g.y * ${f(Math.sin(0.12))}, g.x * ${f(Math.sin(0.12))} + g.y * ${f(Math.cos(0.12))});
  float ia = floor(l.x / 24.0 + 0.5);
  float off = mod(ia, 2.0) * 17.0;
  float il = floor((l.y - off) / 34.0 + 0.5);
  vec2 p = vec2(l.x - ia * 24.0, l.y - off - il * 34.0);
  float ax = abs(p.x);
  float lane = max(lmE(ax - 9.7, fw), lmE(p.y - 13.4, fw));       // between the rows, and across at the row's end
  float laneD = min(12.0 - ax, 100.0);
  u.setts = 1.0;
  u.dark = lane * 0.22;
  u.stone = lane * lmE(ax - 9.7, fw) * (1.0 - lmE(abs(laneD) - 0.22, fw)) * 0.7;      // the gutter down the middle
  u.stone = max(u.stone, (1.0 - lane) * lmBand(ax, 9.45, 9.7, fw) * 0.6);
  // behind the forecourt: plots 8.5 m wide, gardens for the most part
  float pl = floor(p.y / 8.5);
  float rnd = blHash12(vec2(ia * 7.0 + pl, il) + 91.3);
  float plot = (1.0 - lane) * (1.0 - lmE(ax - 5.9, fw));
  float wall = max(lmLines(p.y, 8.5, 0.36, fw), lmBand(ax, 5.55, 5.9, fw));
  u.tone = rnd;
  u.lawn = plot * step(rnd, 0.62) * (1.0 - wall);
  u.soil = u.lawn * step(rnd, 0.16) * lmLines(p.x, 1.1, 0.5, fw);
  u.gravel = plot * step(0.62, rnd) * step(rnd, 0.84) * (1.0 - wall);
  u.stone = max(u.stone, plot * wall * 0.75);
}

// ---- villages, suburbs and the garden slopes: hedged plots, narrow lanes -------------------------------------
void lmVillage(vec2 xz, float yaw, float cell, float fw, inout LmUrban u) {
  float cy = cos(yaw), sy = sin(yaw);
  vec2 l = vec2(xz.x * cy - xz.y * sy, xz.x * sy + xz.y * cy);
  vec2 ci = floor(l / cell);
  vec2 p = l - (ci + 0.5) * cell;
  float h = 0.5 * cell;
  // a lane on the low edge of every third column and every second row of plots
  float lx = step(mod(ci.x, 3.0), 0.5), lz = step(mod(ci.y, 2.0), 0.5);
  float dl = min(mix(1e3, p.x + h, lx), mix(1e3, p.y + h, lz));   // metres into the plot from the lane's far edge
  float lane = 1.0 - lmE(dl - 4.4, fw);
  u.gravel = lane * (1.0 - lmBand(dl, 0.55, 3.85, fw));           // asphalt between two gravel shoulders
  float rnd = blHash12(ci + 17.3 + yaw * 40.0);
  vec2 lo = vec2(mix(-h, -h + 4.4, lx), mix(-h, -h + 4.4, lz));
  float edge = min(min(p.x - lo.x, h - p.x), min(p.y - lo.y, h - p.y));
  float plot = 1.0 - lane;
  float hedge = plot * (1.0 - lmE(edge - 0.75, fw));
  u.tone = rnd;
  u.hedge = hedge * step(rnd, 0.7);
  u.stone = hedge * step(0.7, rnd) * 0.7 * (1.0 - lmE(edge - 0.3, fw));
  float inP = plot * (1.0 - hedge);
  if (rnd < 0.60) { u.lawn = inP; }
  else if (rnd < 0.74) { u.lawn = inP; u.soil = inP * lmLines(p.x, 1.25, 0.6, fw) * lmE(edge - 2.2, fw); }   // a kitchen garden
  else if (rnd < 0.90) { u.gravel = max(u.gravel, inP); u.lawn = inP * (1.0 - lmE(edge - 2.6, fw)); }          // a yard
  else { u.pave = inP; }
}

LmUrban lmUrban(vec2 xz, float fw) {
  LmUrban u = LmUrban(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.5);
  float tx = lmTrackX(xz.y);
  bool south = xz.y > ${f(split)};
  vec2 cc = south ? vec2(${f(G.x)}, ${f(G.z)}) : vec2(${f(L.x)}, ${f(L.z)});
  vec2 cr = south ? vec2(${f(G.rx * 1.08)}, ${f(G.rz * 1.08)}) : vec2(${f(L.rx * 1.08)}, ${f(L.rz * 1.08)});
  float eC = length((xz - cc) / cr);
  float eN = length((xz - vec2(${f(N.x)}, ${f(N.z)})) / vec2(${f(N.rx * 1.06)}, ${f(N.rz * 1.06)}));
  if (eC < 1.0 && (south || xz.x < tx - 4.0)) lmCity(xz, cc, south ? ${f(idx('geneve') * 1.9)} : ${f(idx('lausanne') * 1.9)}, tx, fw, u);
  else if (eN < 1.0) lmOldTown(xz, vec2(${f(N.x)}, ${f(N.z)}), fw, u);
  else if (eC < 1.0) lmVillage(xz, 0.0, 26.0, fw, u);             // the garden slope below Lausanne
  else lmVillage(xz, 0.25, 20.0, fw, u);
  return u;
}
`;
}
