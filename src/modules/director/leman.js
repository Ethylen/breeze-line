// Director, Léman route (Lausanne -> Genève): the shot list, the cut times and the camera placement.
// The coast route never loads this code path (director.js keeps its own table and shots untouched).
//
// Geometry of the route, as far as cameras are concerned: the lake and the Alps are on +X, the sun is low on the
// -X side ahead-right of the train, the second main track (-4.3 m) and the catenary masts are on -X. So an
// exterior camera on -X sees the sunlit flank of the train with the water and the mountains behind it.
//
// Cut times are derived from where the train is (world.chapters, world.poi, world.bridge, the stations), never
// from fixed seconds: move a landmark in the world definition and the edit follows.
import * as THREE from 'three';
import { smoothstep, clamp } from '../../core/noise.js';

export const LEMAN_LABELS = { beach: 'Lake side', station: 'Stations' };

/**
 * h = helpers from director.js: { ctx, P, L, f, carPt, anchor, setFov, shots } (P / L are the camera position and
 * target the director reads after each shot; shots = the coast shots, reused where they hold).
 * Returns { cuts: [[time, shot]], shots: {...} }.
 */
export function buildLeman(h) {
  const { ctx, P, L, f, carPt, anchor, setFov, shots: base } = h;
  const { world, ride, TRAIN } = ctx;
  const track = world.track, sA = world.stations[0], sB = world.stations[1];
  const R = ride.timeline;
  const tmp = new THREE.Vector3(), tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
  const cov = {};

  // ---------------------------------------------------------------------------------------------------------
  // What a camera must stay out of: tree crowns, landmarks, houses, station structures, catenary.
  // tops = absolute height of the tallest known thing per 6 m cell.
  // ---------------------------------------------------------------------------------------------------------
  // solid = the same without the thin things (masts, shrubs): what actually hides the train from a high camera.
  const CELL = 6, tops = new Map(), solid = new Map();
  const key = (cx, cz) => cx * 4099 + cz;
  function stamp(x, z, r, top, thin = false) {
    if (!(top > -1e6) || !(r >= 0)) return;
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        const k = key(cx, cz);
        if (!(tops.get(k) > top)) tops.set(k, top);
        if (!thin && !(solid.get(k) > top)) solid.set(k, top);
      }
    }
  }
  const veg = ctx.shared.vegetation;
  if (veg) {
    for (const p of veg.trees || []) stamp(p.x, p.z, (p.r ?? p.R ?? 4) + 1, p.topY ?? (p.y + (p.top ?? p.H ?? 14)));
    for (const p of veg.pines || []) stamp(p.x, p.z, 9 * (p.scale || 1), p.y + 15 * (p.scale || 1));
    for (const p of veg.shrubs || []) stamp(p.x, p.z, 2, p.y + (p.h || 2.5), true);
    for (const p of veg.farTrees || []) { if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) stamp(p.x, p.z, 2 + (p.size || 4) * 0.5, p.y + (p.size || 4) * 3.2); }
  }
  // props publishes buildings as { x, z, r, top } with top = absolute height of the roof; tolerate a relative one
  function buildingTop(b) {
    if (Number.isFinite(b.topY)) return b.topY;
    const g = Math.max(world.height(b.x, b.z), 0), t = b.top ?? b.h ?? 14;
    return t > g + 2.5 ? t : g + t;
  }
  const stampLandmark = (m) => { if (m && Number.isFinite(m.x) && Number.isFinite(m.z)) stamp(m.x, m.z, (m.r || 8) + 3, Math.max(world.height(m.x, m.z), 0) + (m.top || 20)); };
  for (const m of world.landmarks || []) stampLandmark(m);
  { const pl = ctx.shared.props?.landmarks; if (Array.isArray(pl)) for (const m of pl) stampLandmark(m); }
  const haveBuildings = (ctx.shared.props?.buildings || []).length > 0;
  for (const b of ctx.shared.props?.buildings || []) { if (b && Number.isFinite(b.x) && Number.isFinite(b.z)) stamp(b.x, b.z, (b.r || 8) + 2, buildingTop(b)); }
  for (const m of ctx.shared.track?.masts || []) { if (m && Number.isFinite(m.x)) stamp(m.x, m.z, 1.5, m.y + 9.5, true); }

  // Houses are not published one by one: inside a built-up area assume roofs at this height above the ground.
  const ROOF = { city: 24, town: 17, village: 14, hamlet: 12 };
  function builtTop(x, z) {
    let top = 0;
    if (haveBuildings) return 0;                         // every house is in the grid already
    for (const t of world.towns || []) {
      const dx = (x - t.x) / (t.rx + 12), dz = (z - t.z) / (t.rz + 12);
      if (dx * dx + dz * dz < 1) top = Math.max(top, ROOF[t.kind] || 14);
    }
    return top;
  }
  // Station structures: roofs over the platforms, the station building, catenary gantries over the yard.
  function stationTop(x, z) {
    let top = -Infinity;
    for (const s of world.stations) {
      const y = s.yard, p = s.pad, pf = s.platform;
      const x0 = Math.min(y ? y.x0 : pf.x0, p ? p.x0 : pf.x0, pf.x0) - 5, x1 = Math.max(y ? y.x1 : pf.x1, p ? p.x1 : pf.x1, pf.x1) + 5;
      const z0 = Math.min(y ? y.z0 : pf.z0, p ? p.z0 : pf.z0, pf.z0) - 8, z1 = Math.max(y ? y.z1 : pf.z1, p ? p.z1 : pf.z1, pf.z1) + 8;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      top = Math.max(top, s.railY + 10.5);
      const b = s.building;
      if (b && Math.abs(x - b.x) < b.w / 2 + 6 && Math.abs(z - b.z) < b.l / 2 + 6) top = Math.max(top, s.railY + 24);
    }
    return top;
  }
  /** Lowest safe camera height at (x, z): above the ground / water and above everything known to stand there. */
  function floorAt(x, z, margin) {
    const g = Math.max(world.height(x, z), 0);
    let m = g + margin;
    const t = tops.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (t !== undefined) m = Math.max(m, t + 1.5);
    if (world.shoreDist ? world.shoreDist(x, z) > 0 : true) {
      const bt = builtTop(x, z);
      if (bt > 0) { world.cover?.(x, z, cov); if (!world.cover || cov.urban > 0.3) m = Math.max(m, g + bt + 2); }
    }
    if (world.cover && g > 0.2) { world.cover(x, z, cov); if (cov.forest > 0.4) m = Math.max(m, g + 25); }
    const st = stationTop(x, z);
    if (st > m) m = st;
    return m;
  }

  // A tracking camera rides beside the train at a lateral offset: its floor is precomputed along the line and
  // smoothed, so the camera rises and sinks gently instead of jumping whenever it crosses a tree or a roof.
  const STEP = 6, N = Math.ceil(track.length / STEP) + 1;
  function floorProfile(off, halfWidth, margin, dilate = 7) {
    const raw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      track.frameAt(Math.min(i * STEP, track.length), f);
      let m = -Infinity;
      for (let d = -halfWidth; d <= halfWidth + 0.01; d += 4) {
        m = Math.max(m, floorAt(f.pos.x + f.left.x * (off + d), f.pos.z + f.left.z * (off + d), margin));
      }
      raw[i] = m - f.pos.y;                             // stored relative to the rail so that gradients cancel
    }
    return smoothProfile(raw, dilate);
  }
  function smoothProfile(raw, dilate) {
    const a = new Float32Array(N), b = new Float32Array(N);
    const W = dilate;                                   // the camera is already up before it gets there
    for (let i = 0; i < N; i++) { let m = -Infinity; for (let j = Math.max(0, i - W); j <= Math.min(N - 1, i + W); j++) m = Math.max(m, raw[j]); a[i] = m; }
    for (let pass = 0; pass < 2; pass++) {
      const src = pass ? b : a, dst = pass ? a : b;
      for (let i = 0; i < N; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - W); j <= Math.min(N - 1, i + W); j++) { s += src[j]; n++; } dst[i] = s / n; }
    }
    // the two blur passes can undercut a narrow peak: never go below the dilated envelope of the raw samples
    for (let i = 0; i < N; i++) { let m = -Infinity; for (let j = Math.max(0, i - 2); j <= Math.min(N - 1, i + 2); j++) m = Math.max(m, raw[j]); a[i] = Math.max(a[i], m); }
    return a;
  }
  function sample(profile, s) {
    const x = clamp(s / STEP, 0, N - 1.001), i = Math.floor(x);
    return profile[i] + (profile[i + 1] - profile[i]) * (x - i);
  }
  /** Car-local point on the -X side, kept above the smoothed floor of its lane. */
  function trackingPoint(st, car, x, y, z, profile, out) {
    carPt(st, car, x, y, z, out);
    track.frameAt(clamp(st.cars[car].sCenter + z, 0, track.length), f);
    const fl = f.pos.y + sample(profile, st.cars[car].sCenter + z);
    if (out.y < fl) out.y = fl;
    return out;
  }
  /** Top of whatever stands at (x, z) as far as a sight line is concerned (roofs, crowns, woods, the ground). */
  function obstacleTop(x, z) {
    const g = Math.max(world.height(x, z), 0);
    let top = g;
    const t = solid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (t !== undefined && t > top) top = t;
    const bt = builtTop(x, z);
    if (bt > 0 && (!world.shoreDist || world.shoreDist(x, z) > 0)) top = Math.max(top, g + bt);
    if (world.cover && g > 0.2) { world.cover(x, z, cov); if (cov.forest > 0.4) top = Math.max(top, g + 20); }
    return top;
  }
  // A high camera that follows the train from a lateral lane must also SEE it: in the towns the blocks between the
  // lane and the line are taller than the lane's own floor asks for. Height above the rail (indexed by the track
  // distance of the middle car): the lowest of a few heights from which at most `allow` of 7 points along the train
  // are hidden (a lone tree may cover a door, a row of houses may not cover the train); dilated and smoothed like
  // the floors.
  function sightProfile(lane, zOff, base, cap, allow = 2) {
    const raw = new Float32Array(N), half = TRAIN.length / 2 - 3;
    const c = new THREE.Vector3(), q = new THREE.Vector3();
    const PTS = 7, HS = 6, need = new Float32Array(PTS);
    for (let i = 0; i < N; i++) {
      const s = Math.min(i * STEP, track.length);
      track.frameAt(clamp(s + zOff, 0, track.length), f);
      c.copy(f.pos).addScaledVector(f.left, lane);
      const rail = f.pos.y;
      // per train point: the height (above the rail at the camera) its sight line needs to clear everything
      for (let d = 0; d < PTS; d++) {
        track.pointAt(clamp(s + (d / (PTS - 1) * 2 - 1) * half, 0, track.length), q);
        const qy = q.y + 2.2, dist = Math.hypot(c.x - q.x, c.z - q.z), n = Math.max(4, Math.ceil(dist / 3));
        let m = 0;
        for (let j = 2; j <= n; j++) {
          const u = j / n, top = obstacleTop(q.x + (c.x - q.x) * u, q.z + (c.z - q.z) * u) + 0.5;
          if (top > qy) m = Math.max(m, qy + (top - qy) / u - rail);
        }
        need[d] = m;
      }
      let h = cap;
      for (let k = 0; k < HS; k++) {
        const hk = base + (cap - base) * k / (HS - 1);
        let hidden = 0;
        for (let d = 0; d < PTS; d++) if (need[d] > hk) hidden++;
        if (hidden <= allow) { h = hk; break; }
      }
      raw[i] = h;
    }
    return smoothProfile(raw, 8);
  }
  const LANE_SIDE = -23, LANE_DRONE = -17, LANE_AERIAL = -74, LANE_JET = -50, LANE_NYON = -22;
  const sideFloor = floorProfile(LANE_SIDE, 4, 2.2, 3);
  const droneFloor = floorProfile(LANE_DRONE, 6, 9);
  const aerialFloor = floorProfile(LANE_AERIAL, 12, 10);
  const jetFloor = floorProfile(LANE_JET, 8, 8, 4);
  const nyonFloor = floorProfile(LANE_NYON, 3, 3, 2);
  const AERIAL_BACK = -54;
  const JET_BACK = -68;
  const jetSight = sightProfile(LANE_JET + 6, JET_BACK, 33, 54);
  const aerialSight = sightProfile(LANE_AERIAL + 3, AERIAL_BACK, 29, 58);

  // Portrait screens keep only part of the designed horizontal field: 0 in landscape, 1 on an upright phone.
  // Station shots pan towards the nose of the train and open up by this much.
  const portrait = () => clamp((1.25 - ctx.camera.aspect) / 0.6, 0, 1);
  /** World point beside the line: lateral offset `lat` (m, -X side negative) from the track at distance s. */
  function beside(s, lat, out) {
    track.frameAt(clamp(s, 0, track.length), f);
    return out.copy(f.pos).addScaledVector(f.left, lat);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Time <-> place
  // ---------------------------------------------------------------------------------------------------------
  const probe = {};
  /** Ride time at which the nose of the train reaches track distance s. */
  function timeAtS(s) {
    let a = R.departAt, b = R.arriveAt;
    for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (ride.stateAt(m, probe).s < s) a = m; else b = m; }
    return (a + b) / 2;
  }
  const timeAtZ = (z) => timeAtS(track.sAtZ(clamp(z, sA.stopZ, sB.stopZ)));
  const chapter = (name) => (world.chapters || []).find((c) => c.name === name);
  const poi = world.poi || {};

  // ---------------------------------------------------------------------------------------------------------
  // Fixed viewpoints
  // ---------------------------------------------------------------------------------------------------------
  const stCam = (i) => {
    const c = ctx.shared.station?.cameras?.[i];
    return c && Array.isArray(c.pos) && Array.isArray(c.look) && c.pos.every(Number.isFinite) && c.look.every(Number.isFinite) ? c : null;
  };

  /** How much of the sight line from a to b runs through things in the clearance grid (metres). */
  function blocked(ax, ay, az, bx, by, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(d / 3));
    let sum = 0;
    for (let i = 1; i < n; i++) {
      const u = i / n, x = ax + (bx - ax) * u, z = az + (bz - az) * u, y = ay + (by - ay) * u;
      const t = tops.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if ((t !== undefined && t > y) || world.height(x, z) > y - 0.3) sum += d / n;
    }
    return sum;
  }

  // The viaduct over the mouth of the Aubonne, seen from just above the reed pond behind it (the -X side): the
  // sunlit arches, the train on the deck, the lake showing through the openings.
  const bridgeMid = track.pointAt(world.bridge.midS, new THREE.Vector3());
  const viaductCam = new THREE.Vector3();
  {
    const pond = world.inlet?.lagoonCenter || { x: bridgeMid.x - 62, z: bridgeMid.z - 8 };
    let best = Infinity;
    for (let dx = -14; dx <= 14; dx += 4) {
      for (let dz = -16; dz <= 12; dz += 4) {
        const x = pond.x + dx, z = pond.z + dz;
        if (world.height(x, z) > -0.15) continue;             // over the water
        const cell = tops.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
        const y = 2.3;
        const score = (cell !== undefined ? 30 : 0) + blocked(x, y, z, bridgeMid.x, bridgeMid.y + 2, bridgeMid.z) * 1.5
          + Math.abs(dx - 2) * 0.3 + Math.abs(dz + 6) * 0.3;
        if (score < best) { best = score; viaductCam.set(x, y, z); }
      }
    }
    if (best === Infinity) { viaductCam.set(bridgeMid.x - 58, 0, bridgeMid.z - 8); viaductCam.y = Math.max(world.height(viaductCam.x, viaductCam.z), 0) + 2.3; }
  }

  // Nyon castle stands between the line and the lake: locked-off on the meadow on the -X side, the train passes
  // in front of the town and the white castle on its bluff.
  const castle = poi.nyonCastle || { x: track.xAtZ(884) + 100, z: 884 };
  const castleTrackX = track.xAtZ(castle.z);
  const castleRailY = track.pointAt(track.sAtZ(castle.z), tmp).y;
  const castleGround = Math.max(world.height(castle.x, castle.z), 0);
  const castleTop = new THREE.Vector3(castle.x, castleGround + 12, castle.z);

  const jet = poi.jet || { x: sB.trackX + 438, z: sB.stopZ + 312, height: 140 };

  // ---------------------------------------------------------------------------------------------------------
  // The edit
  // ---------------------------------------------------------------------------------------------------------
  const DEPART_AHEAD = 30;                                           // the departure camera stands this far ahead of the nose
  const cLausanne = chapter('Lausanne'), cGeneve = chapter('Genève');
  const T = {};
  T.depart = R.departAt + 0.4;
  T.cab = timeAtS(ride.startS + DEPART_AHEAD - 7);                    // just before the nose fills the frame
  // The edge of Lausanne, where the line drops towards the lake: a long lens beside the track, the train comes
  // at us and sweeps past; we then sit down at the window just as the vines and the lake open up.
  const passZ = (cLausanne ? cLausanne.z1 : sA.stopZ + 210) + 32;
  T.seat = timeAtZ(passZ) + 0.15;
  T.pass = T.seat - 4.0;
  T.aerial = timeAtZ((poi.harbour ? poi.harbour.z : sA.stopZ + 410) - 56);       // Morges: the harbour, the open lake
  T.viaduct = timeAtS(world.bridge.s0 - 16);                                      // the nose is about to run onto the deck
  T.cote = timeAtS(world.bridge.s1 + TRAIN.length + 8);                           // the tail has just left the viaduct
  T.nyon = timeAtZ(castle.z - 24);
  T.aisle = timeAtZ(castle.z + TRAIN.length + 44);
  T.jet = timeAtZ((cGeneve ? cGeneve.z0 : sB.stopZ - 180) - 28);
  T.geneva = timeAtZ(sB.stopZ - 80);
  T.arrive = timeAtZ(sB.stopZ - 15.5);
  const order = ['depart', 'cab', 'pass', 'seat', 'aerial', 'viaduct', 'cote', 'nyon', 'aisle', 'jet', 'geneva', 'arrive'];
  for (let i = 1; i < order.length; i++) T[order[i]] = Math.max(T[order[i]], T[order[i - 1]] + 2.4);   // never a flash cut
  const cuts = [[-Infinity, 'stationA']];
  for (const n of order) cuts.push([Math.round(T[n] * 10) / 10, n]);

  const seatSign = Math.sign(TRAIN.cameras.seat.pos[0]) || 1;

  // The pass-by camera: low beside the second main track, clear of the catenary masts.
  const passCam = new THREE.Vector3();
  {
    let s = track.sAtZ(passZ);
    for (const m of ctx.shared.track?.masts || []) { if (m && Math.abs(m.s - s) < 7) s = m.s + 9; }
    beside(s, (world.secondTrack ? world.secondTrack.offset : -4.3) - 3.7, passCam);
    passCam.y = Math.max(world.height(passCam.x, passCam.z), 0) + 1.3;
  }

  // La Côte: a camera on a crane in the vines, 45 m up the slope from the line. It pans with the train, which
  // runs against the open lake and the Alps. The spot is the one with the clearest sight lines along the stretch.
  const coteCam = new THREE.Vector3();
  const sCote0 = ride.stateAt(T.cote, probe).s, sCote1 = ride.stateAt(T.nyon, probe).s;
  {
    let best = Infinity;
    const sMid = (sCote0 + sCote1) / 2 - 18;
    for (let ds = -14; ds <= 14; ds += 7) {
      for (let lat = -39; lat >= -51; lat -= 6) {
        beside(sMid + ds, lat, tmp);
        const x = tmp.x, z = tmp.z, rail = f.pos.y;
        const y = Math.max(rail + 9, floorAt(x, z, 3));
        let score = (y - rail - 9) * 4 + Math.abs(ds) * 0.15 + Math.abs(lat + 45) * 0.3;
        for (let u = 0.1; u <= 0.91; u += 0.1) {
          track.pointAt(sCote0 - TRAIN.length * 0.4 + (sCote1 - sCote0) * u, tmp);
          score += blocked(x, y, z, tmp.x, tmp.y + 2.5, tmp.z);
        }
        if (score < best) { best = score; coteCam.set(x, y, z); }
      }
    }
  }
  const coteDir = track.tangentAt(clamp((sCote0 + sCote1) / 2, 0, track.length), new THREE.Vector3());

  const shots = {
    // Lausanne: the station module's own viewpoint if it publishes one; otherwise standing on platform 1 across
    // the second main track, the train three-quarter on and sunlit, the lake and the Alps behind it.
    stationA(st, t, e) {
      const c = stCam(0), d = Math.sin(e * 0.07);
      if (c) {
        const pk = portrait();
        P.set(c.pos[0] + 0.4 * d, c.pos[1] + 0.12 * Math.sin(e * 0.05), c.pos[2] + 0.8 * d);
        L.set(c.look[0], c.look[1], c.look[2] + (sA.stopZ - 5.5 - c.look[2]) * pk);
        setFov((c.fov || 42) * (1 + 0.16 * pk));
        return;
      }
      P.set(sA.trackX - 8.6 - 0.3 * d, sA.platformTopY + 1.62 + 0.1 * Math.sin(e * 0.05), sA.stopZ + 15 + 0.9 * d);
      L.set(sA.trackX + 3.2, sA.railY + 2.5, sA.stopZ - 17);
      setFov(44);
    },
    // Locked-off at the end of platform 1: the train pulls out past us on the far track.
    depart(st) {
      track.frameAt(ride.startS + DEPART_AHEAD, f);
      P.copy(f.pos).addScaledVector(f.left, -7.4);
      P.y = Math.max(world.height(P.x, P.z), sA.platformTopY - 0.1) + 1.05;
      track.frameAt(st.s - 4, f);
      L.copy(f.pos).addScaledVector(f.up, 2.0);
      setFov(36);
    },
    // Window seat on the lake side: the head turns from the line ahead to the water and the Alps.
    seat(st, t) {
      // (in the edit this shot is short: it opens looking well ahead along the shore, where the water already shows)
      const k = smoothstep(T.seat + 0.3, T.seat + 6.5, t);
      const a = TRAIN.cameras.seat;
      anchor(st, a, [a.look[0] + seatSign * 1.6 * k, 1.9 - 0.2 * k, a.look[2] + 1.3 - 3.6 * k]);
      setFov(60);
    },
    // Long lens low beside the line at the edge of Lausanne: the train comes down towards us and sweeps past.
    pass(st) {
      P.copy(passCam);
      track.frameAt(Math.max(st.s - 2, 0), f);
      L.copy(f.pos).addScaledVector(f.up, 2.3);
      const d = Math.max(P.distanceTo(L), 4);
      setFov(clamp(2 * Math.atan(4.6 / d) * 57.2958, 15, 36));
    },
    // La Côte from the vines: the train against the lake and the Alps, a slow drift along the rows while panning.
    cote(st, t) {
      const k = clamp((t - T.cote) / Math.max(T.nyon - T.cote, 0.1), 0, 1);
      P.copy(coteCam).addScaledVector(coteDir, -5 + 10 * k);
      carPt(st, 0, 0, 4.0, -6, L);
      carPt(st, 1, 0, 4.0, 0, tmp);
      L.lerp(tmp, smoothstep(0.55, 1, k));
      setFov(31);
    },
    cab(st) { base.cab(st); },
    // Tracking beside the train from the vineyard side, sun behind the camera: the train against the lake and the Alps.
    lakeside(st, t) {
      const k = smoothstep(T.cote, T.nyon, t);
      trackingPoint(st, 1, LANE_SIDE, 6.2 + 0.8 * k, 17 - 10 * k, sideFloor, P);
      carPt(st, 1, 6, 4.3, 0, L);
      setFov(44);
    },
    beach(st, t) { shots.lakeside(st, t); },
    // Locked-off above the mouth of the Aubonne: the train crosses the viaduct.
    viaduct(st) {
      P.copy(viaductCam);
      carPt(st, 1, 0, 1.5, 0, tmp);
      L.set(bridgeMid.x, bridgeMid.y + 1.2, bridgeMid.z + 2).lerp(tmp, 0.5);
      L.y = bridgeMid.y + 1.2;
      setFov(37);
    },
    bridge(st, t, e) { shots.viaduct(st, t, e); },
    // High over the vines above Morges: the line, the harbour, the lake, the Alps.
    aerial(st, t) {
      const k = smoothstep(T.aerial, T.viaduct, t);
      trackingPoint(st, 1, LANE_AERIAL + 6 * k, 33 - 4 * k, -58 + 8 * k, aerialFloor, P);
      // ...and high enough to look over the blocks and the woods that stand between this lane and the train
      track.frameAt(clamp(st.cars[1].sCenter + AERIAL_BACK, 0, track.length), f);
      P.y = Math.max(P.y, f.pos.y + sample(aerialSight, st.cars[1].sCenter));
      carPt(st, 1, 0, 0, 0, tmp);
      track.frameAt(clamp(st.cars[1].sCenter + 60, 0, track.length), f);
      L.copy(f.pos).addScaledVector(f.left, 30); L.y = tmp.y + 7;
      // Where the camera had to climb, keep the far shore and the Alps in frame: never tilt down further than
      // the horizon allows, and open the lens just enough to hold the nearest car at the bottom.
      carPt(st, 2, 0, 2, 0, tmpL);
      const dep = Math.atan2(P.y - tmpL.y, Math.hypot(tmpL.x - P.x, tmpL.z - P.z)) * 57.2958;
      const fovA = clamp(dep + 11, 40, 50);
      L.y = Math.max(L.y, P.y - Math.tan((fovA / 2 - 4.5) / 57.2958) * Math.hypot(L.x - P.x, L.z - P.z));
      setFov(fovA);
      // Manual mode at Genève: this lane ends up behind the station roofs, so ease into the high view over
      // the tracks towards the Rade and the Jet d'Eau (the cinematic edit never uses this shot there).
      const g = smoothstep(sB.stopS - 330, sB.stopS - 150, st.s);
      if (g > 0) {
        tmpP.copy(P); tmpL.copy(L);
        shots.jet(st, T.geneva);
        // (manual mode only: over the roofs and the trees of the approach, and the train held well inside the frame)
        track.frameAt(clamp(st.cars[1].sCenter + JET_BACK, 0, track.length), f);
        P.y = Math.max(P.y, f.pos.y + sample(jetSight, st.cars[1].sCenter));
        carPt(st, 1, 0, 2, 0, tmp);
        L.set(jet.x, 30, jet.z).lerp(tmp, 0.8);
        P.lerpVectors(tmpP, P, g); L.lerpVectors(tmpL, L, g);
        setFov(fovA + (48 - fovA) * g);
      }
    },
    // Nyon: drifting south beside the line, ahead of the train. It comes round the curve below the town and the
    // white castle, catches us up and sweeps past; houses, castle and lake slide against each other.
    nyon(st, t) {
      const k = clamp((t - T.nyon) / Math.max(T.aisle - T.nyon, 0.1), 0, 1);
      const s = track.sAtZ(castle.z + 36 + 52 * k);
      beside(s, LANE_NYON, P);
      P.y = f.pos.y + Math.max(6, sample(nyonFloor, s));
      carPt(st, 0, 0, 2.5, 0, L);
      L.lerp(castleTop, 0.3);
      setFov(40);
    },
    aisle(st) { base.aisle(st); },
    // High behind the train on the Jura side as it runs into Geneva: the station roofs, the Rade, the far bank
    // with Saint-Pierre, and the Jet d'Eau standing over the water.
    jet(st, t) {
      const k = smoothstep(T.jet, T.geneva, t);
      trackingPoint(st, 1, LANE_JET + 6 * k, 38 - 5 * k, -78 + 10 * k, jetFloor, P);
      carPt(st, 0, 0, 2, 0, tmp);
      L.set(jet.x, 30, jet.z).lerp(tmp, 0.42);
      setFov(45);
    },
    // Rear three-quarter from above the tracks (the manual drone view on this route).
    drone(st, t) {
      const k = smoothstep(T.geneva, T.arrive, t);
      trackingPoint(st, 2, LANE_DRONE + 2 * k, 15.5 - 2.5 * k, -30 + 6 * k, droneFloor, P);
      carPt(st, 0, 0, 2, 0, tmp);
      L.set(tmp.x + 15, tmp.y + 6, tmp.z + 44);
      setFov(46);
    },
    // Back in the window seat as the train runs in under the glass roof of Genève.
    geneva(st, t) {
      const k = smoothstep(T.geneva, T.arrive, t);
      const a = TRAIN.cameras.seat;
      anchor(st, a, [a.look[0], 1.82, a.look[2] - 1.4 * k]);
      setFov(58);
    },
    // Genève: the station module's viewpoint, else standing between the tracks beyond the stop, slow push-in.
    arrive(st, t) {
      const k = smoothstep(T.arrive, R.endAt, t);
      const c = stCam(1);
      if (c) {
        tmp.set(c.look[0] - c.pos[0], 0, c.look[2] - c.pos[2]).normalize();
        const pk = portrait();
        P.set(c.pos[0] + tmp.x * 2.6 * k * (1 - pk), c.pos[1], c.pos[2] + tmp.z * 2.6 * k * (1 - pk));
        L.set(c.look[0], c.look[1], c.look[2] + (sB.stopZ - 1.5 - c.look[2]) * pk);
        setFov(((c.fov || 42) - 2.5 * k) * (1 + 0.16 * pk));
        return;
      }
      P.set(sB.trackX - 13.4 + 1.2 * k, sB.railY + 2.35, sB.stopZ + 17 - 3.5 * k);
      L.set(sB.trackX + 1.8, sB.railY + 2.5, sB.stopZ - 14);
      setFov(42 - 3 * k);
    },
    // Low between the two main tracks behind the train, under the contact wires.
    chase(st) {
      track.frameAt(st.s - TRAIN.length - 15, f);
      const off = (world.secondTrack ? world.secondTrack.offset : -4.3) / 2;
      P.copy(f.pos).addScaledVector(f.up, 3.9).addScaledVector(f.left, off);
      carPt(st, 2, 0, 2.5, 4, L);
      setFov(50);
    },
    station(st, t, e) {
      if (st.progress < 0.5) shots.stationA(st, t, e); else shots.arrive(st, R.endAt, e);
    },
  };

  return { cuts, shots, times: T };
}
