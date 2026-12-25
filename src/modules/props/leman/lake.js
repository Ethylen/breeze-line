// Léman props on and along the water: the Belle Époque paddle steamer under way, sailing boats, the Ouchy landing
// stage, Morges harbour, the Mont-Blanc bridge, quay railings and lamp rows.
import * as THREE from 'three';
import { Builder, C, T, mul } from '../kit.js';
import { makeRng } from '../../../core/noise.js';
import { LS, FS } from './material.js';
import { addBuilding } from './buildings.js';

const WHITE = C(0xe9e5d8), CREAM = C(0xd9b45e), BUFF = C(0xe6d3a0), BLACK = C(0x15171a), DECK = C(0x9a7a52), VARNISH = C(0x6e4424);
const STONE = C(0xa9a08a), STONE_D = C(0x7f786a), IRON = C(0x24282c), GREEN_IRON = C(0x24382e);
const LAMP = [1.0, 0.72, 0.38];
let LOW = false;                    // set per build from the quality tier

const paint = (col, rough = 0.45) => ({ color: col, surf: LS.PAINT, rough });
const metal = (col, rough = 0.5, m = 0.6) => ({ color: col, surf: LS.METAL, rough, metal: m });
const planks = (col = DECK) => ({ color: col, surf: LS.PLANKS, rough: 0.8 });
const stone = (col = STONE) => ({ color: col, surf: LS.STONE, rough: 0.93 });

/** Triangle sail with a little belly (same shape as the coast boats'). */
function sailGeometry(w, h, nx = 4, ny = 8) {
  const g = new THREE.PlaneGeometry(w, h, nx, ny);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w + 0.5, v = p.getY(i) / h + 0.5;
    p.setXYZ(i, u * w * (1 - v), v * h, Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 1.2) * Math.PI) * w * 0.13);
  }
  g.computeVertexNormals();
  return g;
}

/** A flag made of a grid of cells (so that crosses keep sharp edges); local +x streams along `yaw`. */
function addFlagGrid(cloth, m, w, h, cols, rows, colorAt, phase, amp = 0.3) {
  let x0 = 0;
  for (let i = 0; i < cols.length; i++) {
    const cw = cols[i] * w;
    let y0 = 0;
    for (let j = 0; j < rows.length; j++) {
      const ch = rows[j] * h;
      const g = new THREE.PlaneGeometry(cw, ch, Math.max(1, Math.round(cw / w * 10)), 1);
      g.translate(x0 + cw / 2, -(y0 + ch / 2), 0);
      cloth.add(g, m, {
        color: colorAt(i, j), surf: 7, rough: 0.8, wind: [amp, phase, 0.3], uvScale: [w, h],
        vert: (p, v) => { const k = Math.min(1, Math.max(0, p.x / w)); v.amp = amp * k; v.droop = 0.3 * k * k; },
      });
      y0 += ch;
    }
    x0 += cw;
  }
}
const SWISS_RED = C(0xc8201c), SWISS_WHITE = C(0xf0ece2);
function swissFlag(cloth, m, size, phase) {
  const c = [6 / 32, 7 / 32, 6 / 32, 7 / 32, 6 / 32];
  addFlagGrid(cloth, m, size, size, c, c, (i, j) => ((i === 2 && j >= 1 && j <= 3) || (j === 2 && i >= 1 && i <= 3)) ? SWISS_WHITE : SWISS_RED, phase);
}
/** Geneva: per pale yellow and red (simplified). Vaud: white over green. */
function biFlag(cloth, m, w, h, a, b, vertical, phase) {
  if (vertical) addFlagGrid(cloth, m, w, h, [0.5, 0.5], [1], (i) => (i ? b : a), phase);
  else addFlagGrid(cloth, m, w, h, [1], [0.5, 0.5], (i, j) => (j ? b : a), phase);
}

// ---------------------------------------------------------------------------------------------------
// The paddle steamer (local frame: +Z = bow, y = 0 the waterline)
// ---------------------------------------------------------------------------------------------------
function hullGeometry(Lh, beam, o) {
  // stations from stern (-Lh/2) to bow (+Lh/2); section: gunwale - waterline - bilge - keel, mirrored
  const N = 28, pos = [], uv = [], shade = [], idx = [];
  const sec = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, z = (t - 0.5) * Lh;
    // half beam: fine entry at the bow, fuller, rounded counter stern
    const fore = Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (t - 0.42) / 0.58), 2.1)), 0.9);
    const aft = Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (0.42 - t) / 0.42), 2.6)), 0.55);
    const hb = Math.max(0.04, beam / 2 * Math.min(fore, aft));
    const sheer = o.freeboard + o.sheerBow * Math.pow(Math.max(0, (t - 0.5) * 2), 2) + o.sheerStern * Math.pow(Math.max(0, (0.5 - t) * 2), 2);
    const cut = t < 0.1 ? (0.1 - t) / 0.1 : 0;                     // the counter rises out of the water
    const keelY = -o.draft * (1 - cut * 0.9);
    const zz = z + (t > 0.9 ? (t - 0.9) * 3.0 * 0 : 0);
    const flare = 1 + 0.06 * Math.max(0, (t - 0.6) * 2.5);
    sec.push([
      [hb * flare, sheer + o.bulwark, 1], [hb * flare, sheer, 1], [hb * 0.985, 0.42, 1], [hb * 0.975, 0.30, 0.16], [hb * 0.97, 0.0, 0.16],
      [hb * 0.8, keelY * 0.75, 0.22], [0, keelY, 0.22],
    ].map((p) => [p[0], Math.max(p[1], keelY), zz, p[2]]));
  }
  const M = sec[0].length, R = 2 * M - 1;
  for (let i = 0; i <= N; i++) for (let j = 0; j < R; j++) {
    const k = j < M ? j : R - 1 - j, sgn = j < M ? 1 : -1, p = sec[i][k];
    pos.push(p[0] * sgn, p[1], p[2]); uv.push(i / N, j / (R - 1)); shade.push(p[3]);
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < R - 1; j++) {
    const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.shade = shade; g.userData.sec = sec;
  return g;
}

function buildSteamer(L, shared) {
  const { ctx } = L;
  const { world, CONFIG } = ctx;
  const sp = world.poi.steamer;
  if (!sp) return;
  const b = new Builder(), cloth = new Builder({ wind: true });
  const I = new THREE.Matrix4();
  const Lh = 76, beam = 8.6, fb = 2.3, bul = 0.95;
  const hull = hullGeometry(Lh, beam, { freeboard: fb, sheerBow: 1.3, sheerStern: 0.6, draft: 1.5, bulwark: bul });
  const shade = hull.userData.shade; let vi = 0;
  b.add(hull, I, { color: WHITE, surf: LS.PAINT, rough: 0.35, uvScale: [Lh, 9], vert: (p, v) => { v.shade = shade[vi++]; } });
  // inner face of the bulwarks + main deck (follows the sheer)
  const sec = hull.userData.sec, N = sec.length - 1;
  {
    const pos = [], idx = [], uv = [];
    for (let i = 0; i <= N; i++) { const s = sec[i][1]; pos.push(-s[0] + 0.05, s[1], s[2], s[0] - 0.05, s[1], s[2]); uv.push(0, s[2], 2 * s[0], s[2]); }
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals();
    b.add(g, I, { ...planks(), uvScale: [1, 1], uvSwap: true });
  }
  const deckY = fb + 0.02;
  // gold cove line and a dark rubbing strake along the hull, bow scroll
  const strake = (y, h, col, mat) => {
    for (let i = 2; i < N - 1; i++) for (const sd of [-1, 1]) {
      const p = sec[i][1], q = sec[i + 1][1];
      const sy = (k) => sec[k][1][1] - fb;
      b.beam(sd * (p[0] + 0.02), y + sy(i), p[2], sd * (q[0] + 0.02), y + sy(i + 1), q[2], 0.06, h, mat ?? paint(col));
    }
  };
  // red boot-topping at the waterline
  for (let i = 1; i < N - 0; i++) for (const sd of [-1, 1]) {
    const p = sec[i][3], q = sec[Math.min(N, i + 1)][3];
    if (i + 1 > N) break;
    b.beam(sd * (p[0] + 0.015), 0.2, p[2], sd * (q[0] + 0.015), 0.2, q[2], 0.05, 0.42, paint(C(0x8e2a2c), 0.5));
  }
  strake(fb - 0.05, 0.16, BLACK); strake(fb + bul, 0.12, VARNISH, planks(VARNISH));
  strake(fb - 0.5, 0.05, C(0xb8923a), metal(C(0xb8923a), 0.35, 0.9));

  // sponsons (the deck widens round the paddle boxes) and the paddle boxes
  const pz = 2.5, pr = 4.3, pw = 3.3, px = beam / 2 + pw / 2 - 0.25;
  for (const sd of [-1, 1]) {
    b.box(pw + 0.3, 0.35, 21, T(sd * px, fb - 0.17, pz), paint(WHITE));
    b.box(pw + 0.3, 0.02, 21, T(sd * px, fb + 0.03, pz), planks());
    // sponson knees: taper fore and aft
    for (const e of [-1, 1]) b.box(pw + 0.3, 0.35, 7, T(sd * (px - 1.2), fb - 0.17, pz + e * 12.5, sd * e * -0.45), paint(WHITE));
    const g = new THREE.CylinderGeometry(pr, pr, pw, 22, 1, false, -Math.PI / 2, Math.PI);
    g.rotateZ(Math.PI / 2);                                                // axis along x; the half above y = 0
    b.add(g, T(sd * px, 1.0, pz, 0, sd > 0 ? 0 : Math.PI), { ...paint(WHITE, 0.4), uvScale: [10, 3] });
    // the fan of louvres and the gilded rim on the outer face
    const xo = sd * (px + pw / 2 + 0.03);
    for (let k = 0; k < 9; k++) {
      const a = (k + 1) / 10 * Math.PI, r0 = 1.3, r1 = pr - 0.75;
      b.beam(xo, 1.0 + Math.sin(a) * r0, pz + Math.cos(a) * r0, xo, 1.0 + Math.sin(a) * r1, pz + Math.cos(a) * r1, 0.05, 0.17, paint(C(0x2a2d30), 0.6));
    }
    for (let k = 0; k < 14; k++) {
      const a0 = k / 14 * Math.PI, a1 = (k + 1) / 14 * Math.PI, r = pr - 0.3;
      b.beam(xo, 1.0 + Math.sin(a0) * r, pz + Math.cos(a0) * r, xo, 1.0 + Math.sin(a1) * r, pz + Math.cos(a1) * r, 0.06, 0.14, metal(C(0xb8923a), 0.35, 0.9));
    }
    const hub = new THREE.CylinderGeometry(1.1, 1.1, 0.08, 14, 1, false, 0, Math.PI * 2); hub.rotateZ(Math.PI / 2);
    b.add(hub, T(xo, 1.0, pz), metal(C(0xb8923a), 0.35, 0.9));
    b.box(0.08, 0.2, pr * 2 - 0.4, T(xo, 1.08, pz), paint(WHITE));
  }

  // main-deck saloons (rows of large windows, lit) under the promenade deck
  const y2 = deckY + 2.55;                               // promenade deck level
  const saloon = (z, w, d, y, h, seed, lit = 0.85) => addBuilding(b, {
    x: 0, z, w, d, yaw: 0, yBase: y, yBot: y, storeys: 1, storeyH: h - 0.15, bay: 1.55, wall: WHITE, style: FS.SHIP, seed, lit, roof: 'none',
  });
  saloon(17.5, 6.6, 19, deckY, 2.55, 81); saloon(-17, 7.0, 23, deckY, 2.55, 83);
  b.box(5.2, 2.5, 9.5, T(0, deckY + 1.25, 2.5), paint(WHITE));                   // engine casing between the boxes
  // promenade deck: slab, wider amidships over the paddle boxes
  b.box(8.3, 0.16, 60, T(0, y2, -2), paint(WHITE));
  b.box(8.1, 0.02, 59.6, T(0, y2 + 0.09, -2), planks());
  b.box(beam + 2 * pw - 0.6, 0.16, 12, T(0, y2 + 0.01, pz), paint(WHITE));          // the bridge wings
  b.box(beam + 2 * pw - 0.8, 0.02, 11.8, T(0, y2 + 0.1, pz), planks());
  for (let k = 0; k < 13; k++) for (const sd of [-1, 1]) b.cyl(0.05, 0.05, 2.55, 5, T(sd * 4.05, deckY, -30 + k * 4.75), { ...paint(WHITE), open: true });
  // railings of the promenade deck
  const rail = (x0, z0, x1, z1, y) => {
    for (const h of [0.5, 1.0]) b.beam(x0, y + h, z0, x1, y + h, z1, 0.04, 0.04, paint(WHITE));
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.4));
    for (let i = 0; i <= n; i++) { const t = i / n; b.box(0.04, 1.0, 0.04, T(x0 + (x1 - x0) * t, y + 0.5, z0 + (z1 - z0) * t), paint(WHITE)); }
    b.beam(x0, y + 0.5, z0, x1, y + 0.5, z1, 0.02, 0.9, { color: C(0xd9d2bf), surf: LS.PAINT, rough: 0.9 });      // canvas dodger
  };
  const wing = (beam + 2 * pw - 0.6) / 2;
  for (const sd of [-1, 1]) {
    rail(sd * 4.1, -32, sd * 4.1, pz - 6, y2 + 0.08); rail(sd * 4.1, pz + 6, sd * 4.1, 28, y2 + 0.08);
    rail(sd * wing, pz - 6, sd * wing, pz + 6, y2 + 0.08);
    rail(sd * 4.1, pz - 6, sd * wing, pz - 6, y2 + 0.08); rail(sd * 4.1, pz + 6, sd * wing, pz + 6, y2 + 0.08);
  }
  rail(-4.1, -32, 4.1, -32, y2 + 0.08); rail(-4.1, 28, 4.1, 28, y2 + 0.08);
  // first-class deck saloon aft, wheelhouse forward of the funnel
  saloon(-16, 5.0, 15, y2 + 0.08, 2.45, 85, 0.9);
  b.box(5.5, 0.12, 16, T(0, y2 + 2.56, -16), paint(C(0xd9d4c6)));
  saloon(9.6, 3.6, 3.2, y2 + 0.08, 2.5, 87, 0.2);
  b.box(4.4, 0.12, 4.0, T(0, y2 + 2.62, 9.6), paint(C(0xd9d4c6)));
  b.box(3.7, 0.5, 3.3, T(0, y2 + 0.4, 9.6), planks(VARNISH));
  // awnings over the open decks (taut cream canvas on stanchions)
  const awn = (z0, z1, w) => {
    const y = y2 + 2.45;
    b.box(w, 0.05, z1 - z0, T(0, y, (z0 + z1) / 2), { color: C(0xe3d8bd), surf: LS.CLOTH, rough: 0.9 });
    for (const sd of [-1, 1]) {
      b.box(0.03, 0.32, z1 - z0, T(sd * w / 2, y - 0.16, (z0 + z1) / 2), { color: C(0xdcd0b2), surf: LS.CLOTH, rough: 0.9 });
      const n = Math.round((z1 - z0) / 3);
      for (let i = 0; i <= n; i++) b.cyl(0.035, 0.035, 2.4, 5, T(sd * (w / 2 - 0.1), y2 + 0.08, z0 + (z1 - z0) * i / n), { ...paint(WHITE), open: true });
    }
  };
  awn(13, 27.5, 8.0); awn(-31.5, -24, 8.0);
  // benches under the awnings
  for (const z of [16, 19, 22, 25, -27, -30]) for (const sd of [-1, 1]) b.box(2.6, 0.45, 0.5, T(sd * 2.1, y2 + 0.33, z), planks(VARNISH));
  // the tall raked funnel: cream with a black top; steam pipe, whistle
  const rake = -0.14, fz = 3.4;
  const fm = T(0, y2 + 0.05, fz, 0, rake);
  b.cyl(1.32, 1.32, 1.0, 18, fm, { ...paint(BLACK, 0.5), open: true });
  b.cyl(1.22, 1.2, 7.4, 18, mul(fm, T(0, 1.0, 0)), { ...paint(CREAM, 0.42), open: true });
  b.cyl(1.24, 1.22, 2.9, 18, mul(fm, T(0, 8.4, 0)), { ...paint(BLACK, 0.5), open: true });
  b.cyl(1.27, 1.27, 0.16, 18, mul(fm, T(0, 8.3, 0)), { ...paint(BLACK, 0.5), open: true });
  b.cyl(1.0, 1.0, 0.05, 14, mul(fm, T(0, 11.1, 0)), paint(C(0x050505), 0.9));
  b.cyl(0.11, 0.11, 10.2, 6, mul(fm, T(0, 0.4, 1.45)), { ...metal(C(0xb08a48), 0.35, 0.9), open: true });
  // ventilator cowls
  for (const [vx, vz] of [[-1.9, 6.6], [1.9, 6.6], [-1.9, -1.2], [1.9, -1.2]]) {
    b.cyl(0.26, 0.26, 2.3, 8, T(vx, y2 + 0.08, vz), { ...paint(BUFF), open: true });
    b.add(new THREE.SphereGeometry(0.42, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), T(vx, y2 + 2.3, vz + 0.1, 0, 1.2), { ...paint(BUFF), uvScale: [1, 1] });
  }
  // two raked pole masts
  const mast = (z, h) => { const m = T(0, deckY, z, 0, -0.1); b.cyl(0.16, 0.08, h, 7, m, { ...planks(C(0xb98a4e)), open: true }); return new THREE.Vector3(0, h, 0).applyMatrix4(m); };
  const m1 = mast(29.5, 17), m2 = mast(-31, 15);
  b.box(3.0, 0.07, 0.07, T(0, m1.y - 3.5, m1.z + 0.35), planks(C(0xb98a4e)));
  // lifeboats on davits
  for (const sd of [-1, 1]) for (const z of [-6.5, -22]) {
    const m = T(sd * 3.55, y2 + 1.75, z);
    b.add(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m, { ...paint(WHITE), s: [0.85, 0.75, 2.7], uvScale: [3, 2] });
    b.box(1.6, 0.05, 5.2, mul(m, T(0, 0.02, 0)), { color: C(0x8c8676), surf: LS.CLOTH, rough: 0.9 });
    for (const e of [-1.9, 1.9]) b.cyl(0.05, 0.05, 2.5, 5, T(sd * 4.0, y2 + 0.08, z + e), { ...paint(WHITE), open: true });
  }
  // capstan, anchor davit, stern staff, jack staff
  b.cyl(0.35, 0.3, 0.8, 8, T(0, sec[N - 2][1][1], 33), metal(IRON));
  const sternY = sec[1][1][1] + bul, bowY = sec[N][1][1] + bul;
  b.cyl(0.05, 0.035, 4.6, 5, T(0, sternY - 0.3, -37.2, 0, -0.25), { ...paint(WHITE), open: true });
  b.cyl(0.04, 0.03, 2.6, 5, T(0, bowY - 0.2, 37.6), { ...paint(WHITE), open: true });

  // flags: the relative wind of a ship under way
  const wd = CONFIG.wind.dir, ws = CONFIG.wind.speed ?? 5;
  const rx = wd.x * ws, rz = wd.y * ws - sp.speed * (sp.heading ?? 1);
  const fyaw = Math.atan2(-rz, rx);
  swissFlag(cloth, T(0, sternY + 4.05, -38.3, fyaw), 2.9, 0.4);
  biFlag(cloth, T(0, bowY + 2.35, 37.6, fyaw), 1.5, 1.0, C(0xf0ece2), C(0x1f7a3a), false, 1.7);       // Vaud: white over green
  biFlag(cloth, T(m1.x, m1.y - 0.1, m1.z, fyaw), 2.0, 0.5, C(0xc8201c), C(0xf0ece2), false, 2.9);     // house pennant
  swissFlag(cloth, T(m2.x, m2.y - 0.1, m2.z, fyaw), 1.3, 4.1);

  const group = new THREE.Group(); group.name = 'props-steamer';
  const mesh = new THREE.Mesh(b.build(), L.mat); mesh.name = 'props-steamer-hull';
  const flags = new THREE.Mesh(cloth.build(), L.clothMat); flags.name = 'props-steamer-flags';
  group.add(mesh, flags);

  // wake: paddle wash and the stern wake, a transparent sheet just above the water
  const wake = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    uniforms: { uTime: ctx.uniforms.uTime },
    vertexShader: /* glsl */`
      varying vec2 vP; varying vec3 vWorldPos;
      void main() {
        vec3 p = vec3(position.x * 90.0, 0.0, -position.y * 460.0 - 190.0);    // x across, z from +40 (bow) to -420
        vP = p.xz;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${ctx.GLSL.common}
      uniform float uTime;
      varying vec2 vP; varying vec3 vWorldPos;
      void main() {
        float x = abs(vP.x), z = vP.y;
        float aft = max(0.0, 2.5 - z);                                   // metres behind the paddle shaft
        // paddle wash: two churned bands that spread and merge into the stern wake
        float cx = mix(6.0, 2.5, smoothstep(0.0, 60.0, aft));
        float wdt = 2.6 + aft * 0.05;
        float band = exp(-pow((x - cx) / wdt, 2.0)) * smoothstep(-1.0, 4.0, aft);
        float fade = (0.25 + 0.75 * exp(-aft / 90.0)) * smoothstep(400.0, 250.0, aft) * (1.0 + 1.5 * exp(-aft / 9.0));
        // bow wave: a thin V from the stem
        float bz = 38.0 - z;
        float vx = 0.9 + bz * 0.30;
        float bowV = exp(-pow((x - vx) / (0.6 + bz * 0.02), 2.0)) * smoothstep(0.0, 2.0, bz) * exp(-bz / 75.0) * step(4.6, x + step(40.0, bz) * 10.0);
        // the flattened, lighter water of the track astern, between the diverging waves
        float slick = smoothstep(vx, vx * 0.6, x) * smoothstep(30.0, 60.0, aft) * smoothstep(410.0, 200.0, aft) * 0.22;
        vec2 q = vec2(vP.x, z + uTime * 2.2);
        float n = blFbm(q * 0.35) * 0.65 + blNoise(q * 1.7) * 0.35;
        float foam = band * fade * smoothstep(0.25, 0.75, n + band * fade * 0.5) + bowV * 0.7 * smoothstep(0.2, 0.7, n);
        foam *= smoothstep(44.0, 36.0, x);
        float a = clamp(foam * 1.7 + slick * (0.6 + 0.4 * n), 0.0, 1.0) * 0.94;
        if (a < 0.01) discard;
        vec3 col = vec3(0.80, 0.84, 0.86) * (BL_SUN_COLOR * BL_SUN_INTENSITY * 0.22 + blSkyColor(vec3(0.0, 1.0, 0.0)) * 1.05);
        col = blApplyFog(col, cameraPosition, vWorldPos);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  wake.name = 'props-steamer-wake'; wake.renderOrder = 3; wake.frustumCulled = false;
  wake.position.y = 0.16;
  const wakeGroup = new THREE.Group(); wakeGroup.add(wake);
  L.group.add(group, wakeGroup);

  // funnel smoke carried by the relative wind: a sheet in the vertical plane of that wind
  {
    const rl = Math.hypot(rx, rz) || 1, top = new THREE.Vector3(0, 11.3, 0).applyMatrix4(fm);
    const smoke = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      uniforms: { uTime: ctx.uniforms.uTime, uDir: { value: new THREE.Vector2(rx / rl, rz / rl) }, uTop: { value: top } },
      vertexShader: /* glsl */`
        uniform vec2 uDir; uniform vec3 uTop;
        varying vec2 vP; varying vec3 vWorldPos;
        void main() {
          vP = vec2((position.x + 0.5) * 90.0, (position.y + 0.25) * 36.0);        // along the wind, up
          vec3 p = uTop + vec3(uDir.x * vP.x, vP.y, uDir.y * vP.x);
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${ctx.GLSL.common}
        uniform float uTime;
        varying vec2 vP; varying vec3 vWorldPos;
        void main() {
          float x = vP.x, y = vP.y;
          float rise = 7.5 * (1.0 - exp(-x / 14.0)) + x * 0.07;
          float w = 0.9 + x * 0.11;
          float n = blFbm3(vec2(x * 0.12 - uTime * 0.55, y * 0.2 + uTime * 0.07));
          float d = (y - rise - (n - 0.5) * (1.0 + x * 0.08)) / w;
          float a = exp(-d * d) * smoothstep(0.0, 1.5, x) * exp(-x / 34.0) * (0.35 + 0.9 * n) * smoothstep(90.0, 60.0, x);
          a *= 0.55;
          if (a < 0.01) discard;
          vec3 col = vec3(0.78, 0.76, 0.74) * (BL_SUN_COLOR * BL_SUN_INTENSITY * 0.2 + blSkyColor(vec3(0.0, 1.0, 0.0)) * 0.6);
          col = blApplyFog(col, cameraPosition, vWorldPos);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    smoke.name = 'props-steamer-smoke'; smoke.renderOrder = 4; smoke.frustumCulled = false;
    group.add(smoke);
  }

  const heading = sp.heading ?? 1;
  group.rotation.order = 'YXZ';
  const state = { x: sp.x, z: sp.z0, speed: sp.speed, group };
  const ocean = () => ctx.shared.ocean;
  const place = (t, el) => {
    const z = sp.z0 + sp.speed * heading * Math.max(0, t);
    const oc = ocean(), wh = oc && oc.waveHeightAt;
    let y = 0, pitch = 0, roll = 0;
    if (wh) {
      const hb = wh(sp.x, z + 26, el), hs = wh(sp.x, z - 26, el), hp = wh(sp.x - 5, z, el), hq = wh(sp.x + 5, z, el);
      y = 0.25 * (hb + hs + hp + hq) * 0.5; pitch = (hs - hb) / 52 * 0.5; roll = (hq - hp) / 10 * 0.12;
    }
    roll += 0.006 * Math.sin(el * 0.7);
    group.position.set(sp.x, y, z);
    group.rotation.set(pitch, heading > 0 ? 0 : Math.PI, roll);
    wakeGroup.position.set(sp.x, 0, z); wakeGroup.rotation.y = heading > 0 ? 0 : Math.PI;
    state.z = z;
  };
  place(0, 0);
  L.updaters.push((frame) => place(frame.time, frame.elapsed));
  shared.steamer = state;
}

// ---------------------------------------------------------------------------------------------------
// Boats
// ---------------------------------------------------------------------------------------------------
const HULLS = [0xe9e6dc, 0xe9e6dc, 0x22334a, 0xe9e6dc, 0x7a1f1c, 0xdcd6c4, 0x1f4a3c, 0xe9e6dc].map((h) => C(h));
const HALF_SPHERE = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);

/**
 * A floating thing that bobs: returns a builder view (and a cloth view) whose parts follow one of the rigid
 * matrices of L.dyn, driven by ctx.shared.ocean.waveHeightAt in the lake updater. Falls back to the static
 * builders when the matrices are used up.
 */
function floater(L, b, x, z, len, yaw, amp = 1) {
  const idx = L.floaters.length;
  if (!L.boats || idx >= L.dynMax) return { b, cloth: L.cloth };
  L.floaters.push({ x, z, len, c: Math.cos(yaw), s: Math.sin(yaw), amp, ph: idx * 1.7 });
  const view = (target) => {
    const v = Object.create(target);
    v.add = (g, m, o = {}) => { Builder.prototype.add.call(target, g, m, { ...o, dyn: idx }); return v; };
    return v;
  };
  return { b: view(L.boats), cloth: view(L.boatCloth) };
}

/** A keel boat. sails: 0 = moored (furled on the boom), 1 = under sail. */
function sailingBoat(L, b, x, y, z, yaw, len, hull, sails, heel, k, cloth = L.cloth) {
  const m = T(x, y, z, yaw, 0, heel);
  b.add(HALF_SPHERE, m, { ...paint(hull, 0.35), s: [len * 0.155, len * 0.11, len * 0.5], uvScale: [3, 2] });
  b.box(len * 0.27, 0.04, len * 0.86, mul(m, T(0, 0.0, 0)), { color: C(0xcfc6ae), surf: LS.PAINT, rough: 0.8 });
  b.box(len * 0.17, 0.42, len * 0.3, mul(m, T(0, 0.2, len * 0.02)), paint(WHITE, 0.4));
  const mh = len * 1.28, mz = len * 0.1;
  b.cyl(0.07, 0.045, mh, 5, mul(m, T(0, 0, mz)), { ...metal(C(0xcfcac0), 0.4, 0.7), open: true });
  const boomY = 1.05, boomL = len * 0.46;
  b.cyl(0.045, 0.045, boomL, 5, mul(m, T(0, boomY, mz - boomL, 0, Math.PI / 2)), { ...metal(C(0xcfcac0), 0.4, 0.7), open: true });
  if (sails) {
    cloth.add(sailGeometry(boomL * 0.98, mh - boomY - 0.4), mul(m, T(0, boomY + 0.1, mz - 0.08, Math.PI / 2 + 0.2)), { color: C(0xf1ece0), surf: 7, rough: 0.8, wind: [0.05, k, 0] });
    cloth.add(sailGeometry(len * 0.36, mh * 0.78), mul(m, T(0, 0.75, len * 0.47, Math.PI / 2 + 0.28)), { color: C(0xefe7d6), surf: 7, rough: 0.8, wind: [0.06, k + 2, 0] });
  } else {
    b.cyl(0.13, 0.11, boomL * 0.95, 6, mul(m, T(0, boomY + 0.14, mz - boomL * 0.98, 0, Math.PI / 2)), { color: k % 3 === 0 ? C(0x23365a) : C(0xd9d2c0), surf: LS.CLOTH, rough: 0.9, open: true });
  }
}
function dinghy(b, x, y, z, yaw, hull, roll = 0) {
  const m = T(x, y, z, yaw, 0, roll);
  b.add(HALF_SPHERE, m, { ...paint(hull, 0.45), s: [0.9, 0.62, 2.5], uvScale: [3, 2] });
  b.box(1.4, 0.05, 0.28, mul(m, T(0, -0.1, 0.2)), planks(VARNISH));
  b.box(1.1, 0.05, 0.28, mul(m, T(0, -0.1, -1.1)), planks(VARNISH));
}

function buildBoats(L) {
  const { world, CONFIG } = L.ctx;
  const b = L.solid('lake');
  const wd = CONFIG.wind.dir, windYaw = Math.atan2(-wd.y, wd.x);
  (world.poi.boatsOnLake || []).forEach((s, i) => {
    const len = 8.5 + (i % 3) * 2.2, heel = (i % 2 ? 1 : -1) * (0.12 + 0.03 * (i % 3));
    const yaw = windYaw + Math.PI / 2 + (i % 2 ? 0.3 : -0.3) + (i % 2 ? Math.PI : 0);
    const f = floater(L, b, s.x, s.z, len, yaw, 1.6);
    sailingBoat(L, f.b, s.x, 0.22, s.z, yaw, len, HULLS[i % HULLS.length], 1, heel, i, f.cloth);
  });
}

// ---------------------------------------------------------------------------------------------------
// Piers, harbour, quays, bridge
// ---------------------------------------------------------------------------------------------------
/** A lamp standard (cast-iron post, lantern) with its glow. */
function lamp(L, b, x, y, z, h = 4.6, glow = 1) {
  b.cyl(0.11, 0.07, h, 6, T(x, y, z), { ...metal(GREEN_IRON, 0.55, 0.5), open: true });
  if (!LOW) b.cyl(0.19, 0.11, 0.5, 6, T(x, y, z), { ...metal(GREEN_IRON, 0.55, 0.5), open: true });
  b.cyl(0.13, 0.2, 0.42, 6, T(x, y + h, z), { color: C(0xffd9a0), surf: LS.WINDOW, emis: 3.2, rough: 0.3, open: true });
  b.cyl(0.24, 0.02, 0.2, 6, T(x, y + h + 0.42, z), { ...metal(GREEN_IRON, 0.55, 0.5), open: true });
  if (glow) L.glow.halo(x, y + h + 0.2, z, 1.5 * glow, [LAMP[0] * 0.4, LAMP[1] * 0.4, LAMP[2] * 0.4]);
}

/** Railing along a poly-line of [x, y, z] points (posts at the points). */
function railing(b, pts, h = 1.05, col = GREEN_IRON) {
  const mat = metal(col, 0.55, 0.5);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    b.box(0.07, h, 0.07, T(p[0], p[1] + h / 2, p[2]), mat);
    if (i === pts.length - 1) break;
    const q = pts[i + 1];
    b.beam(p[0], p[1] + h, p[2], q[0], q[1] + h, q[2], 0.06, 0.05, mat);
    if (LOW) continue;
    b.beam(p[0], p[1] + h * 0.5, p[2], q[0], q[1] + h * 0.5, q[2], 0.035, 0.035, mat);
    b.beam(p[0], p[1] + h * 0.14, p[2], q[0], q[1] + h * 0.14, q[2], 0.035, 0.035, mat);
  }
}

function buildOuchy(L) {
  const { world } = L.ctx;
  const b = L.solid('lake');
  const p = world.poi.ouchy && world.poi.ouchy.pier;
  if (!p) return;
  const dir = p.dir || 1, x0 = p.x0, x1 = p.x0 + dir * p.length, z = p.z, yDeck = Math.max(1.95, world.height(x0 - dir * 3, z) + 0.06), w = 5.2;
  // landing stage: timber deck on piles, a wider head for the steamers
  b.box(p.length + 4, 0.2, w, T((x0 + x1) / 2 - dir * 2, yDeck - 0.1, z), planks());
  b.box(11, 0.2, 13, T(x1 - dir * 3.5, yDeck - 0.1, z), planks());
  for (let i = 0; i <= 8; i++) {
    const x = x0 + dir * (2 + i * (p.length - 4) / 8);
    for (const sd of [-1, 1]) {
      const pzz = z + sd * (w / 2 - 0.3), bed = Math.min(world.height(x, pzz), 0) - 1.0;
      b.cyl(0.17, 0.17, yDeck - 0.2 - bed, 6, T(x, bed, pzz), { ...planks(C(0x4a3a2a)), open: true });
    }
    b.box(0.2, 0.24, w, T(x, yDeck - 0.32, z), planks(C(0x5a4630)));
  }
  for (const [ox, oz] of [[-8, -6], [-8, 6], [1.3, -6], [1.3, 6]]) {
    const x = x1 + dir * ox, pzz = z + oz, bed = Math.min(world.height(x, pzz), 0) - 1.0;
    b.cyl(0.2, 0.2, yDeck + 1.6 - bed, 6, T(x, bed, pzz), { ...planks(C(0x4a3a2a)), open: true });
  }
  const side = (sd) => {
    const pts = [];
    for (let i = 0; i <= 14; i++) pts.push([x0 + dir * (i / 14) * (p.length - 9.5), yDeck, z + sd * (w / 2 - 0.12)]);
    pts.push([x1 - dir * 9, yDeck, z + sd * 6.3], [x1 - dir * 4, yDeck, z + sd * 6.3]);
    railing(b, pts, 1.05, C(0xd9d6cc));
  };
  side(-1); side(1);
  for (let i = 0; i < 4; i++) lamp(L, b, x0 + dir * (4 + i * 11.5), yDeck, z - w / 2 + 0.35, 3.6, 0.8);
  // the waiting shelter on the pier head: posts and a hipped zinc roof, a sign board
  const sx = x1 - dir * 5.5;
  for (const [ox, oz] of [[-2, -3], [2, -3], [2, 3], [-2, 3]]) b.cyl(0.08, 0.08, 2.7, 6, T(sx + ox, yDeck, z + oz), { ...metal(GREEN_IRON), open: true });
  b.cyl(4.6, 0.6, 1.1, 4, T(sx, yDeck + 2.7, z, Math.PI / 4), { color: C(0x5d6268), surf: LS.SLATE, rough: 0.5 });
  b.box(0.08, 0.5, 2.6, T(sx - dir * 2.0, yDeck + 2.35, z), paint(C(0x1b2f5a), 0.5));
  // flagpoles on the quay by the root of the pier
  const fy = world.height(x0 - dir * 5, z - 7);
  [[-7, 'ch'], [7, 'vd'], [0, 'ls']].forEach(([oz, id], i) => {
    const fx = x0 - dir * 5, fz = z + oz + (id === 'ls' ? 14 : 0);
    b.cyl(0.07, 0.04, 9, 6, T(fx, fy, fz), { ...paint(WHITE), open: true });
    const wdv = L.ctx.CONFIG.wind.dir, yaw = Math.atan2(-wdv.y, wdv.x), m = T(fx, fy + 9, fz, yaw);
    if (id === 'ch') swissFlag(L.cloth, m, 2.2, i); else if (id === 'vd') biFlag(L.cloth, m, 2.4, 1.6, C(0xf0ece2), C(0x1f7a3a), false, i * 1.3);
    else biFlag(L.cloth, m, 2.4, 1.6, C(0xc8201c), C(0xf0ece2), false, i * 1.3);
  });
}

function buildHarbour(L) {
  const { world } = L.ctx;
  const b = L.solid('lake');
  const h = world.poi.harbour;
  if (!h) return;
  const rng = makeRng(L.seed + 901);
  const cz = h.z, R = h.r;
  const sx = (z) => world.shoreX(z);
  // two rubble breakwater arms from the shore, curving round the basin to an entrance on the lake side
  const arm = (sgn) => {
    const pts = [], n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = t * 1.32;                                 // 0 at the shore .. towards the entrance
      const z = cz + sgn * R * Math.cos(a) * 0.98, x = sx(cz + sgn * R) - 1 + (R + 6) * Math.sin(a) * 1.05;
      pts.push([x, z]);
    }
    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az) + 0.6, yaw = Math.atan2(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const bed = Math.min(world.height(mx, mz), -0.5) - 0.6;
      // rock core (battered), capped by a walkway of dressed stone
      const g = new THREE.CylinderGeometry(1.5 * Math.SQRT2, 3.4 * Math.SQRT2, 1.25 - bed, 4, 1, true); g.rotateY(Math.PI / 4);
      b.add(g, T(mx, (1.25 + bed) / 2, mz, yaw), { ...stone(STONE_D), s: [1, 1, len * 1.25 / 6.8], uvScale: [14, 4] });
      b.box(3.0, 0.3, len, T(mx, 1.3, mz, yaw), stone(STONE));
    }
    const tip = pts[n];
    // the harbour light on the tip of the arm: a small tower, green / red lantern
    b.cyl(1.9, 1.9, 0.5, 10, T(tip[0], 1.4, tip[1]), stone(STONE));
    b.cyl(0.55, 0.42, 4.2, 10, T(tip[0], 1.9, tip[1]), { ...paint(sgn > 0 ? C(0x1f6a3c) : C(0xb3261e), 0.5), open: true });
    b.cyl(0.36, 0.36, 0.7, 8, T(tip[0], 6.1, tip[1]), { color: sgn > 0 ? C(0x60ff90) : C(0xff5040), surf: LS.WINDOW, emis: 2.4, rough: 0.3, open: true });
    b.cyl(0.5, 0.02, 0.5, 8, T(tip[0], 6.8, tip[1]), { ...metal(IRON), open: true });
    L.glow.halo(tip[0], 6.4, tip[1], 1.6, sgn > 0 ? [0.1, 0.6, 0.25] : [0.7, 0.12, 0.08]);
    return pts;
  };
  arm(1); arm(-1);
  // pontoons from the quay with boats moored on both sides
  const nP = 4;
  let k = 0;
  for (let i = 0; i < nP; i++) {
    const z = cz - R * 0.6 + i * (R * 1.2) / (nP - 1);
    const x0 = sx(z) - 0.5, len = 27 + (i === 0 || i === nP - 1 ? -9 : 0);
    b.box(len, 0.22, 1.7, T(x0 + len / 2, 0.42, z), planks(C(0x8f7a5c)));
    for (let j = 0; j < 4; j++) {
      const x = x0 + 3 + j * (len - 4) / 3;
      b.cyl(0.13, 0.13, 3.2, 6, T(x, -1.6, z + 0.95), { ...metal(IRON), open: true });
    }
    for (let j = 0; j < Math.floor((len - 5) / 4.3); j++) for (const sd of [-1, 1]) {
      if (rng() < (LOW ? 0.5 : 0.16)) { rng(); rng(); rng(); continue; }
      const len2 = 6.5 + rng() * 3.5, x = x0 + 4.5 + j * 4.3 + (rng() - 0.5) * 0.5;
      const big = rng() < 0.8;
      const byaw = (sd > 0 ? Math.PI : 0) + (rng() - 0.5) * (big ? 0.08 : 0.3), bz = z + sd * (big ? len2 * 0.5 + 1.25 : 3.0);
      const f = (k % 2 === 0 && L.floaters.length < 10) ? floater(L, b, x, bz, big ? len2 : 4.5, byaw, 1.2) : { b, cloth: L.cloth };   // every other boat rocks at its mooring
      if (big) sailingBoat(L, f.b, x, 0.2, bz, byaw, len2, HULLS[k % HULLS.length], 0, (rng() - 0.5) * 0.04, k, f.cloth);
      else dinghy(f.b, x, 0.24, bz, byaw, HULLS[(k + 3) % HULLS.length]);
      k++;
    }
  }
  // the quay: railing, lamps, a harbour master's hut, boats hauled out
  const pts = [];
  for (let z = cz - R + 3; z <= cz + R - 3; z += 4.2) { const x = sx(z) - 0.7; pts.push([x, world.height(x - 0.5, z), z]); }
  railing(b, pts, 1.0);
  for (let z = cz - R + 8; z <= cz + R - 6; z += 19) { const x = sx(z) - 2.4; lamp(L, b, x, world.height(x, z), z, 4.4, 0.9); }
  for (let i = 0; i < 3; i++) { const z = cz - 28 + i * 9, x = sx(z) - 7 - i * 0.6; dinghy(b, x, world.height(x, z) + 0.5, z, 1.3 + i * 0.3, HULLS[(i + 2) % HULLS.length], 0.2); }
}

function buildQuays(L) {
  const { world, quality } = L.ctx;
  const b = L.solid('lake');
  const low = quality.level === 0;
  const stretch = (z0, z1, far, o = {}) => {
    const sgn = far ? 1 : -1, shore = far ? world.farShoreX : world.shoreX;
    if (!shore) return;
    const step = (o.rail ?? 4.5) * (low ? 2 : 1);
    if (!o.noRail && !(low && far)) {
      let pts = [];
      for (let z = z0; z <= z1 + 0.01; z += step) {
        const x = shore(z) + sgn * 0.7, y = world.height(x + sgn * 0.6, z);
        if (y < 1.0) { if (pts.length > 1) railing(b, pts, 1.05); pts = []; continue; }
        pts.push([x, y, z]);
      }
      if (pts.length > 1) railing(b, pts, 1.05);
    }
    const ls = o.lamps ?? 21;
    for (let z = z0 + ls * 0.4; z <= z1; z += ls) {
      const x = shore(z) + sgn * 2.6, y = world.height(x, z);
      if (y < 1.0) continue;
      lamp(L, b, x, y, z, 4.8, o.glow ?? 1);
      // a bench between the lamps
      if (!far && !low) { const bz = z + ls / 2, bx = shore(bz) - 2.2, by = world.height(bx, bz); if (by > 1) { b.box(0.5, 0.06, 1.8, T(bx, by + 0.45, bz), planks(C(0x2f4a36))); b.box(0.06, 0.5, 1.8, T(bx - 0.25, by + 0.7, bz), planks(C(0x2f4a36))); } }
    }
  };
  stretch(-30, 100, false); stretch(124, 235, false);                           // Ouchy (the pier root is left open)
  stretch(846, 942, false, { lamps: 24 });                                      // Nyon
  const b1 = world.poi.montBlancBridge ? world.poi.montBlancBridge.z : 1808;
  stretch(1165, b1 - 12, false, { lamps: 20, rail: 5 });                        // Geneva, right bank (quai du Mont-Blanc)
  stretch(1560, b1 - 12, true, { lamps: 22, rail: 6 });                         // left bank (quai Gustave-Ador)
  // the garland of lights along the Rade (strings of bulbs between the lamp standards)
  if (!low) for (const far of [false, true]) {
    const shore = far ? world.farShoreX : world.shoreX, sgn = far ? 1 : -1;
    for (let z = far ? 1570 : 1300; z < b1 - 14; z += 5) { const x = shore(z) + sgn * 2.6; L.glow.halo(x, world.height(x, z) + 4.3 - 0.5 * Math.sin(((z % 20) / 20) * Math.PI), z, 0.5, [0.8, 0.6, 0.3]); }
  }
}

function buildBridge(L) {
  const { world } = L.ctx;
  const mb = world.poi.montBlancBridge;
  if (!mb) return;
  const b = L.solid('lake');
  const z = mb.z, x0 = mb.x0 - 6, x1 = mb.x1 + 6, len = x1 - x0, W = 19, yDeck = 4.6;
  const n = Math.max(6, Math.round(len / 15.5)), span = len / n;
  const st = stone(C(0xb5ad9a)), stD = stone(STONE_D);
  // deck: roadway, pavements, parapet fascia
  b.box(len + 24, 0.5, W, T((x0 + x1) / 2, yDeck - 0.25, z), { color: C(0x4c4a47), surf: LS.ASPHALT, rough: 0.95 });
  for (const sd of [-1, 1]) {
    b.box(len + 24, 0.16, 3.2, T((x0 + x1) / 2, yDeck + 0.08, z + sd * (W / 2 - 1.6)), { color: C(0x8f8b82), surf: LS.ASPHALT, rough: 0.95 });
    b.box(len + 24, 0.55, 0.5, T((x0 + x1) / 2, yDeck - 0.5, z + sd * (W / 2 + 0.05)), st);
    // spandrel faces with a segmental arch cut out of each span
    for (let i = 0; i < n; i++) {
      const cx = x0 + (i + 0.5) * span, hw = span / 2 - 1.3, rise = 2.5, ySpring = 1.0, yTop = yDeck - 0.75;
      const sh = new THREE.Shape();
      sh.moveTo(-span / 2, ySpring - 3); sh.lineTo(-span / 2, yTop); sh.lineTo(span / 2, yTop); sh.lineTo(span / 2, ySpring - 3); sh.lineTo(hw, ySpring - 3); sh.lineTo(hw, ySpring);
      for (let k = 1; k <= 9; k++) { const a = k / 10 * Math.PI; sh.lineTo(Math.cos(a) * hw, ySpring + Math.sin(a) * rise); }
      sh.lineTo(-hw, ySpring); sh.lineTo(-hw, ySpring - 3);
      const g = new THREE.ShapeGeometry(sh);
      b.add(g, T(cx, 0, z + sd * (W / 2 - 0.05), sd > 0 ? 0 : Math.PI), { ...st, uvScale: [1, 1] });
    }
    // iron balustrade and the lamp standards over the piers
    const pts = [];
    for (let x = x0 - 10; x <= x1 + 10.01; x += LOW ? 10 : 5) pts.push([x, yDeck + 0.16, z + sd * (W / 2 - 0.1)]);
    railing(b, pts, 1.05, GREEN_IRON);
    for (let i = 0; i <= n; i++) lamp(L, b, x0 + i * span, yDeck + 0.16, z + sd * (W / 2 - 0.6), 5.2, 1.0);
  }
  // piers with cutwaters, arch soffits
  for (let i = 0; i <= n; i++) {
    const x = x0 + i * span;
    b.box(2.6, 6.5, W + 0.4, T(x, -1.6, z), stD);
    for (const sd of [-1, 1]) b.cyl(1.3, 1.3, 5.3, 6, T(x, -2.9, z + sd * (W / 2 + 0.2)), { ...stD, open: true });
    if (i === n) break;
    const hw = span / 2 - 1.3, cx = x + span / 2;
    for (let k = 0; k < 8; k++) {
      const a0 = k / 8 * Math.PI, a1 = (k + 1) / 8 * Math.PI;
      b.beam(cx + Math.cos(a0) * hw, 1.0 + Math.sin(a0) * 2.5, z, cx + Math.cos(a1) * hw, 1.0 + Math.sin(a1) * 2.5, z, W - 0.2, 0.3, { color: C(0x5a564e), surf: LS.STONE, rough: 0.95 });
    }
  }
  // approach ramps down to the quays
  for (const [xa, sgn] of [[x0, -1], [x1, 1]]) b.box(26, 4.2, W + 2, T(xa + sgn * 22, yDeck - 2.35, z, 0, 0, sgn * -0.1), stD);
  // the row of flags on the lake-side parapet (Swiss and Geneva, alternately)
  const wd = L.ctx.CONFIG.wind.dir, yaw = Math.atan2(-wd.y, wd.x);
  for (let i = 1; i < n; i++) {
    const x = x0 + (i + 0.0) * span - span / 2, fz = z - (W / 2 - 0.35);
    b.cyl(0.06, 0.04, 7.5, 5, T(x, yDeck + 0.16, fz), { ...paint(WHITE), open: true });
    const m = T(x, yDeck + 7.6, fz, yaw);
    if (i % 2) swissFlag(L.cloth, m, 2.0, i * 1.1); else biFlag(L.cloth, m, 2.0, 2.0, C(0xe7bd1c), C(0xc8201c), true, i * 1.1);
  }
}

// ---------------------------------------------------------------------------------------------------
// Swans: small groups on the sheltered water by the shore (the river mouth under the viaduct, Ouchy, Morges, Geneva)
// ---------------------------------------------------------------------------------------------------
const SWAN_BODY = new THREE.SphereGeometry(1, 7, 4);
function swan(b, x, z, yaw, k) {
  const white = { color: C(0xe9e7e0), surf: LS.PAINT, rough: 0.85 };
  const S = 1.65;                                                         // a mute swan is a metre and a half long
  const m = T(x, 0.1 * S, z, yaw);
  b.add(SWAN_BODY, m, { ...white, s: [0.2 * S, 0.15 * S, 0.4 * S], uvScale: [1, 1] });
  b.add(SWAN_BODY, mul(m, T(0, 0.1 * S, -0.27 * S, 0, -0.5)), { ...white, s: [0.13 * S, 0.07 * S, 0.22 * S], uvScale: [1, 1] });   // raised wings / tail
  if (k % 4 === 3) return;                                                // head under water, feeding
  // the S of the neck: three short bars and the head
  const nk = [[0, 0.08, 0.3], [0, 0.3, 0.42], [0, 0.52, 0.36], [0, 0.62, 0.42]];
  for (let i = 0; i < 3; i++) {
    const a = new THREE.Vector3(...nk[i]).multiplyScalar(S).applyMatrix4(m), c = new THREE.Vector3(...nk[i + 1]).multiplyScalar(S).applyMatrix4(m);
    b.bar(a.x, a.y, a.z, c.x, c.y, c.z, 0.045 * S, { ...white, r2: 0.036 * S }, 5);
  }
  b.box(0.07 * S, 0.07 * S, 0.15 * S, mul(m, T(0, 0.61 * S, 0.47 * S, 0, 0.35)), white);
  b.box(0.04 * S, 0.035 * S, 0.09 * S, mul(m, T(0, 0.585 * S, 0.57 * S, 0, 0.35)), { color: C(0xd9601c), surf: LS.PAINT, rough: 0.6 });
}
function buildSwans(L) {
  const { world } = L.ctx;
  const b = L.solid('lake');
  const rng = makeRng(L.seed + 977);
  const p = world.poi;
  const spots = [
    [p.riverMouth.x + 27, p.riverMouth.z + 7.5, 5], [p.riverMouth.x + 52, p.riverMouth.z + 5, 4], [p.riverMouth.x + 78, p.riverMouth.z - 4, 3],
    [world.shoreX(170) + 14, 170, 4], [world.shoreX(96) + 10, 96, 3], [p.harbour.x + 16, p.harbour.z + 8, 3],
    [world.shoreX(1250) + 12, 1250, 4], [world.shoreX(1400) + 16, 1400, 4],
  ];
  for (const [cx, cz, n] of spots) {
    if (!(world.height(cx, cz) < -0.25)) continue;                        // open water only
    const f = floater(L, b, cx, cz, 6, 0, 0.6);                           // the group rides the ripples together
    if (LOW && cx > world.poi.riverMouth.x + 60 && Math.abs(cz - world.poi.riverMouth.z) > 30) continue;   // low tier: only the swans under the viaduct
    for (let i = 0; i < (LOW ? Math.min(n, 2) : n); i++) {
      const a = rng() * 6.28, r = 1.2 + rng() * 4.5, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r, yaw = rng() * 6.28, k = (rng() * 8) | 0;
      if (world.height(x, z) < -0.2) swan(f.b, x, z, yaw, k);
    }
  }
}

/** Per frame: the rigid matrices of everything that floats (boats, swans). No allocation. */
function floatUpdater(L) {
  const fl = L.floaters, mats = L.dyn.value;
  const ocean = () => L.ctx.shared.ocean;
  return (frame) => {
    const oc = ocean(), wh = oc && oc.waveHeightAt, el = frame.elapsed;
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i], hl = f.len * 0.4, hb = Math.max(0.6, f.len * 0.14);
      let y = 0, pitch = 0, roll = 0;
      if (wh) {
        const a = wh(f.x + f.s * hl, f.z + f.c * hl, el), c = wh(f.x - f.s * hl, f.z - f.c * hl, el);
        const p = wh(f.x - f.c * hb, f.z + f.s * hb, el), q = wh(f.x + f.c * hb, f.z - f.s * hb, el);
        y = 0.25 * (a + c + p + q); pitch = (c - a) / (2 * hl); roll = (q - p) / (2 * hb);
      }
      // the slow roll and nod of a hull at rest, on top of what the ripples do
      roll = roll * 0.6 + 0.022 * f.amp * Math.sin(el * 1.05 + f.ph) + 0.01 * f.amp * Math.sin(el * 1.9 + f.ph * 2.3);
      pitch = pitch * 0.6 + 0.012 * f.amp * Math.sin(el * 0.8 + f.ph * 1.3);
      y = y * 0.8 + 0.035 * f.amp * Math.sin(el * 0.9 + f.ph * 0.7);
      // M = T(pivot + heave) * R(boat axes) * T(-pivot), written out (rotation small: first order is exact enough)
      const cs = f.c, sn = f.s;
      // boat axes in world: fwd = (sn, 0, cs), right = (cs, 0, -sn). Small rotation vector w = right * pitch + fwd * roll
      const wx = cs * pitch + sn * roll, wz = -sn * pitch + cs * roll;
      const e = mats[i].elements;
      // R = I + [w]x  with w = (wx, 0, wz)
      e[0] = 1; e[1] = wz; e[2] = 0; e[3] = 0;
      e[4] = -wz; e[5] = 1; e[6] = wx; e[7] = 0;
      e[8] = 0; e[9] = -wx; e[10] = 1; e[11] = 0;
      // translation = pivot + heave - R * pivot, pivot = (f.x, 0, f.z)
      e[12] = 0; e[13] = y - (wz * f.x - wx * f.z); e[14] = 0; e[15] = 1;
    }
  };
}

export function buildLake(L) {
  const shared = {};
  LOW = L.ctx.quality.level === 0;
  const part = (name, fn) => { try { fn(); } catch (err) { console.error(`[props] lake/${name} failed`, err); } };
  part('steamer', () => buildSteamer(L, shared));
  part('boats', () => buildBoats(L));
  part('ouchy', () => buildOuchy(L));
  part('harbour', () => buildHarbour(L));
  part('quays', () => buildQuays(L));
  part('bridge', () => buildBridge(L));
  part('swans', () => buildSwans(L));
  if (L.floaters && L.floaters.length) L.updaters.push(floatUpdater(L));
  return shared;
}
