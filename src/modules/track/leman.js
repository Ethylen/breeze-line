// The railway of the LÉMAN route (Lausanne - Genève): a double-track CFF main line.
//
//   permanentway.js + secondary.js   our track, the second main track (world.secondTrack), the station tracks
//   overhead-leman.js                masts with twin-track booms on the Jura side, yard gantries, wires over every track
//   viaduct-leman.js                 the double-track masonry viaduct over the Aubonne (world.bridge)
//   lineside-leman.js                CFF signals, dwarf signals, buffer stops, hectometre plates, speed boards, cabinets
//
// Everything route-specific is gathered in the `route` parameter object below; the coast keeps its own literals in
// track.js. Publishes ctx.shared.track = { masts, signals, secondTrack, stationTracks, gantries, viaduct }.
import { makeBallastTextures, makeConcreteTexture, makeMasonryTextures } from './textures.js';
import { makeLemanSignAtlas } from './textures-leman.js';
import { buildPermanentWay } from './permanentway.js';
import { makeSecondary, sixFoot, inRange } from './secondary.js';
import { buildLemanOverhead } from './overhead-leman.js';
import { buildLemanViaduct, lemanViaductLayout } from './viaduct-leman.js';
import { buildLemanLineside } from './lineside-leman.js';

/** Kilometre of the real line (Lausanne = 0) that a point of the condensed line stands for. */
function kmAt(world, z) {
  const st = world.stations, ch = world.chapters || [];
  const pts = ch.map((c, i) => [i === 0 ? st[0].stopZ : i === ch.length - 1 ? st[st.length - 1].stopZ : (c.z0 + c.z1) / 2, c.km]);
  if (pts.length < 2) return 0;
  let i = 0;
  while (i < pts.length - 2 && z > pts[i + 1][0]) i++;
  const t = (z - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
  return Math.max(0, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t);
}

export async function createLeman(ctx) {
  const { scene, world, quality } = ctx;
  const track = world.track, L = track.length;
  const off = world.secondTrack ? world.secondTrack.offset : -4.3;
  const texSize = Math.min(1024, quality.textureSize);
  const tex = {
    ballast: makeBallastTextures(texSize),
    concrete: makeConcreteTexture(Math.min(512, texSize / 2)),
  };
  const viaduct = lemanViaductLayout(world);
  const EDGE = world.PLATFORM_EDGE_OFFSET;

  // ---- stations: platforms, yards, the tracks that are not ours -------------------------------------------
  const zones = {
    bridge: { a: viaduct.a, b: viaduct.b },
    platforms: world.stations.map((st) => ({ s0: track.sAtZ(st.platform.z0 - 1), s1: track.sAtZ(st.platform.z1 + 1) })),
    stands: world.stations.map((st) => ({ s0: st.stopS - ctx.TRAIN.length - 2, s1: st.stopS + 2 })),
  };
  const near = (a, b) => Math.abs(a - b) < 0.12;
  const yards = world.stations.map((st, si) => {
    const xs = st.tracks || [st.trackX];
    const z0 = st.yard ? st.yard.z0 + 3 : st.platform.z0, z1 = st.yard ? st.yard.z1 - 3 : st.platform.z1;
    const sidings = xs.filter((x) => !near(x, st.trackX) && !near(x, st.trackX + off)).map((x) => {
      const six = (d) => xs.some((o) => near(o, x + d * Math.abs(off)));
      const plat = (d) => (st.island && near(x + d * EDGE, d < 0 ? st.platform.x1 : st.platform.x0));
      const kind = (d) => (six(d) ? 'six' : plat(d) ? 'plat' : 'open');
      return { station: si, x, y: st.railY, z0, z1, neg: kind(-1), pos: kind(1), half: Math.abs(off) / 2, dwarfSide: six(1) ? 1 : -1, platZ: [st.platform.z0, st.platform.z1] };
    });
    const ls = xs.map((x) => x - st.trackX).sort((a, b) => a - b);
    // gantry legs: a portal where the lake side of the yard is free, else one mast in the widest gap between tracks
    let legs;
    // (the town-side leg stands on platform 1: behind its safety line, 1.83 m from the edge)
    if (st.buildingSide < 0 && ls[ls.length - 1] > 1) legs = [off - 3.45, ls[ls.length - 1] + 2.48];
    else {
      let g = 0;
      for (let i = 1; i < ls.length - 1; i++) if (ls[i + 1] - ls[i] > ls[g + 1] - ls[g]) g = i;
      legs = ls.length > 2 && ls[g + 1] - ls[g] > 6 ? [(ls[g] + ls[g + 1]) / 2] : [off - 3.0];
    }
    return {
      station: si, st, sidings, tracks: ls, legs, railY: st.railY,
      s0: track.sAtZ(z0), s1: track.sAtZ(z1),
      // a platform on the far side of the second track (Lausanne's platform 1, the edge of the station square)
      plat2: st.buildingSide < 0 && st.pad && near(st.pad.x1, st.trackX + off - EDGE) ? [track.sAtZ(st.pad.z0), track.sAtZ(st.pad.z1)] : null,
      // a station track right beside the second main track: the ballast runs through
      six2: xs.some((x) => near(x, st.trackX + 2 * off)),
    };
  });
  const allSidings = yards.flatMap((y) => y.sidings);
  // main signals stand a little beyond the departure end of each platform, on the left of our track
  const signalS = world.stations.map((st) => st.stopS + 19);
  const rideS0 = world.rideZ ? track.sAtZ(world.rideZ.z0) : 0, rideS1 = world.rideZ ? track.sAtZ(world.rideZ.z1) : L;

  // ---- the route parameter object of the permanent way -------------------------------------------------------
  const SIX = sixFoot(Math.abs(off) / 2);
  const breaks = [];
  for (const y of yards) {
    breaks.push(y.s0 - 3, y.s0, y.s1, y.s1 + 3);
    if (y.plat2) breaks.push(y.plat2[0] - 1.5, y.plat2[0], y.plat2[1], y.plat2[1] + 1.5);
  }
  const route = {
    id: 'leman',
    sand: false,                                              // a lake shore: no wind-blown beach sand on the bed
    lowTrim: [Math.max(0, rideS0 - 110), Math.max(0, L - rideS1 - 110)],
    lowLean: true, lowTol: 0.008,                             // phones: see permanentway.js
    sleeperRange: [Math.max(0, rideS0 - 300), Math.min(L, rideS1 + 250)],
    breaks,
    leftOpen: SIX, leftDeck: SIX,                             // the six-foot towards the second main track
    extra: (env) => makeSecondary(env, {
      offset: off,
      range: [Math.max(0, rideS0 - 300), Math.min(L, rideS1 + 250)],
      lowRange: [Math.max(0, rideS0 - 110), Math.min(L, rideS1 + 110)],
      leftAt: (s) => {
        let plat = 0, six = 0;
        for (const y of yards) {
          if (y.plat2) plat = Math.max(plat, inRange(s, y.plat2[0], y.plat2[1], 1.5));
          if (y.six2) six = Math.max(six, inRange(s, y.s0, y.s1, 3));
        }
        return { plat, six };
      },
      sidings: allSidings,
    }),
  };

  // ---- lettering -----------------------------------------------------------------------------------------------
  const kmPosts = [];
  for (let s = world.stations[0].stopS + 64; s < world.stations[world.stations.length - 1].stopS - 30 && kmPosts.length < 14; s += 118) {
    if (s > viaduct.a - 6 && s < viaduct.b + 6) continue;
    kmPosts.push(s);
  }
  const kmLabels = kmPosts.map((s) => {
    const km = kmAt(world, track.pointAt(s).z), h = Math.round(km * 10);
    return [Math.floor(h / 10), h % 10];
  });
  const atlas = makeLemanSignAtlas({
    km: kmLabels, sigA: 'LS  C2', sigB: 'GE  P7', sigD: 'GE *A7', mast: ['31', '18'], cabinet: 'LS-GE 31.2', gantry: 'G',
    speeds: { start: '14', announce: '6', execute: '6' },
  });

  const updaters = [];
  const shared = { masts: [], signals: [], secondTrack: { offset: off }, stationTracks: allSidings.map((s) => ({ station: s.station, x: s.x, y: s.y, z0: s.z0, z1: s.z1 })), gantries: [], viaduct };
  ctx.shared.track = shared;

  const pway = buildPermanentWay(ctx, tex, zones, route);
  scene.add(pway.group);
  updaters.push(pway.update);

  const part = (name, fn) => { try { fn(); } catch (e) { console.error(`[track] ${name} failed`, e); } };

  part('overhead line', () => {
    const ohl = buildLemanOverhead(ctx, atlas, {
      offset: off, range: quality.level === 0 ? [Math.max(0, rideS0 - 120), Math.min(L, rideS1 + 120)] : [Math.max(0, rideS0 - 430), Math.min(L, rideS1 + 340)], bridge: zones.bridge, pierS: viaduct.piers[1], pierMastL: viaduct.mastL,
      yards: yards.filter((y) => y.sidings.length > 0).map((y) => ({ s0: y.s0, s1: y.s1, station: y.station, railY: y.railY, tracks: y.tracks, legs: y.legs })),
    });
    scene.add(ohl.group);
    shared.masts = ohl.masts;
    shared.gantries = ohl.gantries;
  });

  part('structures', () => {
    tex.masonry = makeMasonryTextures(Math.min(1024, texSize));
    const st = buildLemanViaduct(ctx, tex, { pierS: viaduct.piers[1], mastBaseY: -0.622 });
    scene.add(st.group);
  });

  part('lineside', () => {
    const plat = zones.platforms, last = plat[plat.length - 1];
    const ls = buildLemanLineside(ctx, atlas, {
      signalS, signalL: 2.6,
      clearAt: 1.5,
      distant: { s: last.s0 - 430, l: 2.6 },
      sidings: allSidings,
      noTrough: [[viaduct.a - 2, viaduct.b + 2], ...plat.map((p) => [p.s0 - 6, p.s1 + 6]), ...yards.map((y) => [y.s0 - 8, y.s1 + 8])],
      troughRange: [Math.max(6, rideS0 - 300), Math.min(L - 6, rideS1 + 250)],
      kmPosts, kmL: 3.45,
      boards: [
        { s: signalS[0] + 34, l: 2.55, rect: 'speedStart', w: 0.42, h: 0.56, y: 1.75 },
        { s: last.s0 - 330, l: 2.55, rect: 'speedAnnounce', w: 0.42, h: 0.56, y: 1.75 },
        { s: last.s0 - 70, l: 2.55, rect: 'speedExecute', w: 0.42, h: 0.56, y: 1.75 },
      ],
      cabinets: [
        { s: signalS[0] + 48, l: off - 4.1 }, { s: signalS[signalS.length - 1] + 62, l: off - 4.1 },
        { s: viaduct.a - 34, l: off - 4.1 }, { s: last.s0 - 424, l: off - 4.1 },
      ],
    });
    scene.add(ls.group);
    shared.signals = ls.signals;
    updaters.push(ls.update);
  });

  if (ctx.debug?.hud) {      // per-mesh triangle counts (add ?hud to the URL)
    scene.traverse((o) => { if (o.isMesh && /ballast|rails|sleepers|masts|gantries|wires|viaduct|lineside|lamps/.test(o.name)) console.info(`[track] ${o.name}: ${Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1))} tris`); });
  }
  return {
    update(frame) { for (let i = 0; i < updaters.length; i++) updaters[i](frame); },
  };
}
