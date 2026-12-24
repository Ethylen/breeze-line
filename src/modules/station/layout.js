// The two stations. Everything is authored in the STATION FRAME (see platform.js):
// x = metres inland from the track centre, y = metres above the platform top, z = world z.
//   A "Baie des Pins": rural halt - ochre two-storey building with wings, lean-to marquise, concrete fence.
//   B "Cap Soleil":    resort station - white pavilion with a clock gable, long butterfly canopy, promenade.
import { L, S } from './builder.js';
import { chimney } from './parts.js';
import { G, platform, patchedFloor, concreteFence, wallAndRailing } from './platform.js';
import { onSide, facade, gable, gableRoof, gableRoofX } from './buildings.js';
import { marquise, butterflyCanopy, shelter } from './canopy.js';
import {
  picture, lanternPost, globePost, bench, bin, pot, planterBox, hangingBasket, flag, bunting, bicycle, bikeRack,
  fountain, posterCase, ticketMachine, clock, pendant, lantern, scooter, letterBox, parasol, bistroSet, luggageTrolley, climber,
} from './furniture.js';

const mul = (st, k) => ({ ...st, tint: st.tint.map((c) => c * k) });

/** Enamel sign on two posts, facing -x (and readable from behind too). Origin at the foot, centre of the sign. */
function postSign(b, atlas, name, w, h, yc, post, o = {}) {
  for (const z of [-w / 2 + 0.08, w / 2 - 0.08]) b.box(0.012, 0, z - 0.03, 0.072, yc + h / 2 + 0.06, z + 0.03, { ...post, bot: 0.7 }, 'xXYzZ');
  b.box(0, yc - h / 2 - 0.015, -w / 2 - 0.015, 0.012, yc + h / 2 + 0.015, w / 2 + 0.015, post, 'XyYzZ');
  picture(b, atlas, name, -0.003, yc, 0, w, h, { rough: 0.34, emis: o.emis ?? 0.0 });
}

/** Sign hanging from two rods below y = top, parallel to the track, readable from both sides. */
function hangingSign(b, atlas, name, x, top, z, w, h, drop, metal) {
  for (const dz of [-w * 0.38, w * 0.38]) b.cyl(x, top - drop, top, z + dz, 0.01, 0.01, 4, metal);
  b.box(x - 0.012, top - drop - h, z - w / 2, x + 0.012, top - drop, z + w / 2, metal, 'yYzZ');
  picture(b, atlas, name, x - 0.014, top - drop - h / 2, z, w, h, { rough: 0.34, back: 0.028 });
}

/** Double-sided panel perpendicular to the track (departure board), hanging below y = top. */
function crossPanel(b, atlas, name, x, top, z, w, h, drop, metal, emis) {
  for (const dx of [-w * 0.36, w * 0.36]) b.cyl(x + dx, top - drop, top, z, 0.012, 0.012, 4, metal);
  b.box(x - w / 2 - 0.04, top - drop - h - 0.04, z - 0.05, x + w / 2 + 0.04, top - drop + 0.04, z + 0.05, metal, 'xXyYzZ');
  b.at(x, top - drop - h / 2, z + 0.052, Math.PI / 2, () => picture(b, atlas, name, 0, 0, 0, w, h, { emis, rough: 0.25 }));
  b.at(x, top - drop - h / 2, z - 0.052, -Math.PI / 2, () => picture(b, atlas, name, 0, 0, 0, w, h, { emis, rough: 0.25 }));
  b.lamp(x, top - drop - h, z + 0.6, [0.5, 0.3, 0.08], 2.5, {});
  b.lamp(x, top - drop - h, z - 0.6, [0.5, 0.3, 0.08], 2.5, {});
}

function flagPole(b, atlas, x, z, H, metal, wind, o = {}) {
  b.lathe(x, z, [[0.09, 0], [0.09, 0.3], [0.055, 0.34], [0.03, H]], 8, { ...metal, bot: 0.7 });
  b.lathe(x, z, [[0.03, H], [0.055, H + 0.04], [0.001, H + 0.1]], 6, S(L.METAL, [0.8, 0.62, 0.25], { metal: 1, rough: 0.4 }));
  flag(b, atlas, x + wind[0] * 0.04, H - 0.06, z + wind[1] * 0.04, o.w ?? 1.5, o.h ?? 0.95, wind, o);
}

// =================================================================================================
// Station A - "Baie des Pins"
// =================================================================================================
export function buildStationA(b, k) {
  const { atlas, hi, wind } = k;
  const { z0, z1 } = k.st.platform;
  const xb = k.st.platform.x1 - k.st.trackX;

  const stucco = S(L.STUCCO, [0.86, 0.66, 0.45]);
  const stone = S(L.STONE, [1.08, 1.03, 0.94]);
  const joinery = S(L.WOOD, [0.92, 0.9, 0.82], { ts: 0.7 });
  const green = S(L.WOOD, [0.34, 0.52, 0.47], { ts: 0.8 });
  const iron = S(L.METAL, [0.09, 0.18, 0.14], { metal: 0.25, rough: 1.1 });
  const zinc = S(L.ZINC, [1, 1, 1], { metal: 0.85 });
  const boards = S(L.WOOD, [0.86, 0.82, 0.70]);
  const concrete = S(L.CONCRETE, [1.0, 0.98, 0.93]);
  const fenceSt = S(L.CONCRETE, [1.25, 1.22, 1.14]);

  // ---- platform + forecourt -------------------------------------------------------------------
  platform(b, {
    z0, z1, xb,
    surface: G(L.ASPHALT, [1.9, 1.82, 1.7]),
    coping: G(L.CONCRETE, [1.0, 0.97, 0.9]),
    tactile: G(L.TACTILE, [1.0, 0.93, 0.66]),
    line: G(L.STUCCO, [0.9, 0.66, 0.14], { ts: 1.2 }),
    face: G(L.STONE, [0.9, 0.86, 0.8]),
    railing: iron,
  });
  // the forecourt between the platform and the building, and the gravel yard around the building
  patchedFloor(b, xb, 12.4, -35, 3, 0, G(L.PAVERS, [1.08, 1.0, 0.92], { rot: true }), { bay: 9, cell: 1.0, vary: 0.08 });
  patchedFloor(b, 12.4, 27, -35, 3, -0.005, G(L.GRAVEL, [1.25, 1.2, 1.1]), { bay: 12, cell: 2.4, vary: 0.06 });
  b.box(xb, -0.1, -35.14, 27.14, 0.0, -35, concrete, 'zZY'); b.box(xb, -0.1, 3, 27.14, 0.0, 3.14, concrete, 'zZY');
  b.box(27, -0.1, -35, 27.14, 0.0, 3, { ...concrete, rot: true }, 'xXY');

  concreteFence(b, xb + 0.3, z0, -35.2, fenceSt);
  concreteFence(b, xb + 0.3, 3.2, z1, fenceSt);

  // ---- building -------------------------------------------------------------------------------
  const M = { x0: 11.2, x1: 19.8, z0: -21.5, z1: -10.5 }, eM = 6.9, slope = 0.4;
  const WS = { x0: 11.8, x1: 19.2, z0: -29, z1: -21.5 }, WN = { x0: 11.8, x1: 19.2, z0: -10.5, z1: -3 }, eW = 3.7;
  const fk = { stucco, stone, wood: joinery, shutter: green, atlas, plinth: 0.55 };
  const door = (x, w, y1, o = {}) => ({ kind: 'door', x, w, y0: 0.03, y1, fan: 0.5, pic: 'win2', wood: green, glazed: 0.52, ...o });
  const win = (x, y0, y1, pic, sh, o = {}) => ({ kind: 'win', x, w: 1.05, y0, y1, pic, shutters: sh, ...o });

  onSide(b, M, 'W', (len) => facade(b, len, 0, eM, [
    door(2.0, 1.25, 2.75), door(5.5, 1.5, 2.85, { fan: 0.55 }), door(9.0, 1.25, 2.75, { pic: 'win0' }),
    win(2.0, 4.55, 6.15, 'win0', 'open'), win(5.5, 4.55, 6.15, 'winDark', 'closed'), win(9.0, 4.55, 6.15, 'win1', 'open'),
  ], { ...fk, band: [4.2], quoin: hi ? 'both' : null }));
  onSide(b, M, 'E', (len) => facade(b, len, 0, eM, [
    win(2.0, 1.0, 2.65, 'win3', 'open'), door(5.5, 1.4, 2.8), win(9.0, 1.0, 2.65, 'winDark', 'closed'),
    win(2.0, 4.55, 6.15, 'winDark', 'ajar'), win(5.5, 4.55, 6.15, 'win3', 'open'), win(9.0, 4.55, 6.15, 'winDark', 'closed'),
  ], { ...fk, band: [4.2], quoin: hi ? 'both' : null }));
  for (const side of ['S', 'N']) onSide(b, M, side, (len) => {
    facade(b, len, 0, eM, [], { ...fk, plinth: 0, quoin: hi ? 'both' : null });
    gable(b, len, eM, slope, stucco);
    // enamel name board on the gable, above the wing roof
    b.box(len / 2 - 1.5, 5.62, 0, len / 2 + 1.5, 6.26, 0.03, iron, 'xXyYZ');
    b.at(len / 2, 5.94, 0.034, Math.PI / 2, () => picture(b, atlas, 'nameA', 0, 0, 0, 2.9, 0.544, { rough: 0.34 }));
  });
  gableRoof(b, M, eM, slope, { detail: hi });
  b.at(14.0, 7.85, -19.6, 0, () => chimney(b, 0.9, 0.55, 1.75, stucco));
  b.at(17.0, 7.85, -12.4, 0, () => chimney(b, 0.9, 0.55, 1.75, stucco, { pots: 3 }));

  // wings
  onSide(b, WS, 'W', (len) => facade(b, len, 0, eW, [win(2.1, 1.0, 2.7, 'win2', 'open', { w: 1.15 }), win(5.4, 1.0, 2.7, 'win0', 'open', { w: 1.15 })], fk));
  onSide(b, WS, 'S', (len) => { facade(b, len, 0, eW, [win(len / 2, 1.0, 2.6, 'winDark', 'closed')], { ...fk, quoin: hi ? 'both' : null }); gable(b, len, eW, slope, stucco); });
  onSide(b, WS, 'E', (len) => facade(b, len, 0, eW, [win(2.0, 1.0, 2.6, 'win3', 'ajar'), door(5.3, 1.1, 2.5, { fan: 0, glazed: 0 })], fk));
  gableRoof(b, WS, eW, slope, { og1: 0, detail: hi });
  onSide(b, WN, 'W', (len) => facade(b, len, 0, eW, [door(1.6, 1.05, 2.45, { fan: 0, glazed: 0, wood: mul(green, 0.9) }), win(5.5, 1.05, 2.65, 'winDark', 'ajar', { w: 1.0 })], fk));
  onSide(b, WN, 'N', (len) => { facade(b, len, 0, eW, [win(len / 2, 1.0, 2.6, 'win1', 'open')], { ...fk, quoin: hi ? 'both' : null }); gable(b, len, eW, slope, stucco); });
  onSide(b, WN, 'E', (len) => facade(b, len, 0, eW, [win(2.2, 1.0, 2.6, 'winDark', 'closed'), win(5.3, 1.0, 2.6, 'winDark', 'open')], fk));
  gableRoof(b, WN, eW, slope, { og0: 0, detail: hi });

  // ---- marquise over the three doors -----------------------------------------------------------
  const yo = 3.22, yw = 3.86, xo = 7.45;
  marquise(b, M.x0, xo, M.z0 - 0.5, M.z1 + 0.5, { iron, zinc, boards, valance: mul(green, 1.05), yw, yo, cols: 4 });
  hangingSign(b, atlas, 'nameA', xo + 0.02, yo - 0.16, -16, 2.6, 0.49, 0.34, iron);
  crossPanel(b, atlas, 'ledA', 9.3, 3.46, -18.6, 1.3, 0.45, 0.3, S(L.METAL, [0.07, 0.07, 0.07], { rough: 0.9 }), 3.2);
  b.cyl(8.7, 2.95, 3.36, -11.2, 0.014, 0.014, 4, iron);
  clock(b, atlas, 'clockA', 8.7, 2.62, -11.2, 0.33, iron, { emis: 0.55 });
  // under the marquise: benches, ticket machine, sign plates above the doors, pots
  b.at(10.72, 0, -17.75, 0, () => bench(b, mul(green, 0.95), iron));
  b.at(10.72, 0, -14.25, 0, () => bench(b, mul(green, 0.95), iron));
  b.at(10.85, 0, -11.1, 0, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.79, 0.74], { rough: 0.9 })));
  picture(b, atlas, 'attente', M.x0 - 0.02, 3.2, -19.5, 1.5, 0.32, { rough: 0.34 });
  picture(b, atlas, 'billets', M.x0 - 0.02, 3.3, -16, 1.2, 0.33, { rough: 0.34 });
  picture(b, atlas, 'sortieR', M.x0 - 0.02, 3.2, -12.5, 1.2, 0.33, { rough: 0.34 });
  for (const z of [-20.6, -18.4, -13.6, -9.95]) b.at(10.8, 0, z, 0, () => pot(b, atlas, { r: 0.24, h: 0.42, plant: 'geranium' }));
  if (hi) for (const z of [-20.2, -12.0]) hangingBasket(b, atlas, 7.85, yo - 0.3, z, iron);
  b.at(9.9, 0, -21.6, 0, () => bin(b, iron));

  // wall-mounted cases and plates on the wings
  b.at(WN.x0, 0, -7.6, 0, () => posterCase(b, atlas, 'poster3', 1.65, 0.75, 1.07, mul(green, 0.8)));
  b.at(WN.x0, 0, -6.5, 0, () => posterCase(b, atlas, 'poster0', 1.65, 0.75, 1.07, mul(green, 0.8)));
  b.at(WS.x0, 0, -25.3, 0, () => posterCase(b, atlas, 'poster2', 1.75, 0.7, 1.0, mul(green, 0.8)));
  b.at(WS.x0 - 0.5, 0, -22.3, 0, () => bench(b, mul(green, 0.95), iron, 1.5));
  b.at(9.4, 0, -1.2, 0, () => fountain(b, iron));
  b.at(10.6, 0, -8.6, 0.12, () => luggageTrolley(b, boards, iron));
  onSide(b, WS, 'S', (len) => b.at(len - 1.3, 0, 0, 0, () => climber(b, atlas, 'bougain', 3.2, 3.3, hi ? 26 : 12, { lean: -0.25 })));
  onSide(b, WN, 'N', (len) => b.at(1.2, 0, 0, 0, () => climber(b, atlas, 'leaves', 2.6, 3.4, hi ? 22 : 10, { lean: 0.2 })));
  onSide(b, WN, 'W', () => b.at(3.5, 0, 0, 0, () => climber(b, atlas, 'bougain', 1.6, 3.2, hi ? 14 : 7)));
  b.at(WN.x0 - 0.45, 0, -4.1, 0, () => pot(b, atlas, { r: 0.34, h: 0.55, plant: 'bougain', plantH: 0.9 }));
  b.at(WS.x0 - 0.45, 0, -28.2, 0, () => pot(b, atlas, { r: 0.34, h: 0.55, plant: 'lavender', plantH: 0.8 }));
  // lantern on the building corner brackets (wings)
  for (const z of [-26.9, -3.9]) {
    b.tube([[WS.x0, 3.05, z], [WS.x0 - 0.5, 3.12, z], [WS.x0 - 0.55, 2.95, z]], 0.014, 4, iron);
    lantern(b, WS.x0 - 0.55, 2.95, z, iron, { size: 0.9, power: 2.4, range: 7 });
  }

  // ---- platform furniture ----------------------------------------------------------------------
  const lampX = xb - 0.32;
  for (const z of [-68, -54, -40, 8.5, 21.6]) b.at(lampX, 0, z, 0, () => lanternPost(b, iron, { seg: hi ? 8 : 6 }));
  // north end (in view of the opening shot): name board, planters, bench, bin, bicycle, flag
  b.at(xb - 0.5, 0, 13.5, 0, () => postSign(b, atlas, 'nameA', 2.75, 0.516, 2.05, fenceSt));
  b.at(xb - 0.08, 0, 13.5, 0, () => planterBox(b, atlas, 2.3, S(L.STONE, [0.95, 0.9, 0.82]), { cope: concrete, plants: ['lavender', 'geranium', 'lavender'] }));
  b.at(xb - 0.45, 0, 17.3, 0, () => bench(b, mul(green, 0.95), iron));
  b.at(xb - 0.4, 0, 19.4, 0, () => bin(b, iron));
  b.at(xb + 0.08, 0, 27.0, 0.06, () => bicycle(b, atlas, S(L.METAL, [0.55, 0.12, 0.09], { metal: 0.2, rough: 0.7 }), { lean: 0.16, basket: true }));
  b.at(5.16, 0, 29.6, 0, () => picture(b, atlas, 'warn', -0.02, 0.62, 0, 1.2, 0.43, { rough: 0.3, back: 0.02 }));
  flagPole(b, atlas, 9.8, 16.4, 7.0, S(L.METAL, [0.82, 0.8, 0.74], { rough: 0.8 }), wind);
  b.at(xb - 0.45, 0, 4.6, 0, () => postSign(b, atlas, 'voie1', 0.42, 0.42, 2.4, iron));
  // middle and south: shelter, second name board, benches
  b.at(xb - 0.12, 0, -47, 0, () => shelter(b, atlas, 4.6, 1.55, { frame: mul(green, 0.9), boards, zinc, iron, poster: 'poster1' }));
  b.at(xb - 0.5, 0, -60.5, 0, () => postSign(b, atlas, 'nameA', 2.75, 0.516, 2.05, fenceSt));
  b.at(xb - 0.45, 0, -37.2, 0, () => bench(b, mul(green, 0.95), iron));
  b.at(xb - 0.45, 0, -64.8, 0, () => bench(b, mul(green, 0.95), iron));
  b.at(xb - 0.4, 0, -51, 0, () => bin(b, iron));
  b.at(xb - 0.08, 0, -57.2, 0, () => planterBox(b, atlas, 2.0, S(L.STONE, [0.95, 0.9, 0.82]), { cope: concrete, plants: ['geranium', 'lavender'] }));
  // bicycles at the south side of the building
  b.at(10.3, 0, -32.2, Math.PI / 2, () => {
    bikeRack(b, S(L.METAL, [0.6, 0.6, 0.6], { metal: 1, rough: 0.6 }), 4);
    b.at(0.02, 0, -1.03, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.1, 0.25, 0.5], { metal: 0.2, rough: 0.7 }), { lean: 0.1 }));
    b.at(-0.04, 0, 0.47, -Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.62, 0.6, 0.52], { metal: 0.2, rough: 0.7 }), { lean: 0.12, basket: true }));
  });
  b.at(11.6, 0, -34.2, 0, () => postSign(b, atlas, 'pVelo', 0.4, 0.4, 2.1, iron));

  // ---- station yard on the land side: dry-stone boundary wall with an opening, lanterns, letter box, scooter
  const yardWall = S(L.STONE, [0.98, 0.93, 0.84]);
  const lowWall = (x0, z0w, x1, z1w) => {
    b.box(x0, -0.1, z0w, x1, 0.62, z1w, { ...yardWall, bot: 0.7 }, 'xXzZ');
    b.box(x0 - 0.03, 0.62, z0w - 0.03, x1 + 0.03, 0.7, z1w + 0.03, { ...concrete, rot: x1 - x0 < 1 }, 'xXyYzZ');
  };
  lowWall(12.6, -35.4, 27.4, -35.0); lowWall(12.6, 3.0, 27.4, 3.4);
  lowWall(27.0, -35.0, 27.4, -21.5); lowWall(27.0, -10.5, 27.4, 3.0);
  for (const z of [-21.9, -10.1]) {                    // gate piers with lanterns
    b.box(26.9, -0.1, z - 0.3, 27.5, 1.5, z + 0.3, { ...yardWall, bot: 0.7 }, 'xXzZ');
    b.box(26.85, 1.5, z - 0.35, 27.55, 1.6, z + 0.35, concrete, 'xXyYzZ');
    b.cyl(27.2, 1.6, 2.05, z, 0.03, 0.03, 6, iron);
    lantern(b, 27.2, 2.55, z, iron, { size: 0.95, power: 2.6, range: 8 });
  }
  b.at(21.6, 0, -24.5, Math.PI, () => lanternPost(b, iron, { seg: hi ? 8 : 6 }));
  b.at(21.6, 0, -7.5, Math.PI, () => lanternPost(b, iron, { seg: hi ? 8 : 6 }));
  b.at(M.x1 + 0.3, 0, -13.2, Math.PI, () => letterBox(b));
  b.at(M.x1 + 0.55, 0, -18.4, Math.PI, () => bench(b, mul(green, 0.95), iron));
  b.at(M.x1 + 0.45, 0, -11.3, 0, () => pot(b, atlas, { r: 0.3, h: 0.5, plant: 'geranium' }));
  b.at(M.x1 + 0.45, 0, -20.7, 0, () => pot(b, atlas, { r: 0.3, h: 0.5, plant: 'lavender', plantH: 0.7 }));
  b.at(WS.x1 + 1.3, 0, -26.0, 0.5, () => scooter(b, S(L.METAL, [0.5, 0.74, 0.68], { rough: 0.55, metal: 0.1 })));
  b.at(M.x1, 0, -16, Math.PI, () => picture(b, atlas, 'nameA', -0.03, 3.35, 0, 2.6, 0.49, { rough: 0.34 }));
}

// =================================================================================================
// Station B - "Cap Soleil"
// =================================================================================================
export function buildStationB(b, k) {
  const { atlas, hi, wind } = k;
  const { z0, z1 } = k.st.platform;
  const xb = k.st.platform.x1 - k.st.trackX;

  const stucco = S(L.STUCCO, [0.84, 0.8, 0.71]);
  const stone = S(L.STONE, [1.12, 1.08, 1.0]);
  const joinery = S(L.WOOD, [0.92, 0.92, 0.88], { ts: 0.7 });
  const blue = S(L.WOOD, [0.27, 0.42, 0.66], { ts: 0.8 });
  const iron = S(L.METAL, [0.82, 0.81, 0.74], { metal: 0.2, rough: 1.0 });
  const darkIron = S(L.METAL, [0.07, 0.17, 0.2], { metal: 0.25, rough: 1.1 });
  const zinc = S(L.ZINC, [1, 1, 1], { metal: 0.85 });
  const boards = S(L.WOOD, [0.88, 0.87, 0.8]);
  const concrete = S(L.CONCRETE, [1.05, 1.03, 0.98]);

  // ---- platform + promenade --------------------------------------------------------------------
  platform(b, {
    z0, z1, xb,
    surface: G(L.PAVERS, [1.0, 0.98, 0.95]),
    coping: G(L.CONCRETE, [1.12, 1.1, 1.05]),
    tactile: G(L.TACTILE, [0.95, 0.95, 0.92]),
    line: G(L.STUCCO, [0.74, 0.74, 0.7], { ts: 1.2 }),
    face: G(L.CONCRETE, [0.82, 0.8, 0.76]),
    railing: darkIron,
  });
  const pz0 = 928, pz1 = 1006, px1 = 11.3;
  b.floor(xb, pz0, xb + 0.4, pz1, 0, G(L.SETTS, [1, 1, 1], { rot: true }), 1.0);
  patchedFloor(b, xb + 0.4, px1, pz0, pz1, 0, G(L.PAVERS, [1.2, 0.98, 0.84], { rot: true }), { bay: 10, cell: 1.0, vary: 0.07 });
  patchedFloor(b, px1, 27, 951, 985, -0.005, G(L.ASPHALT, [1.5, 1.45, 1.38]), { bay: 12, cell: 2.4, vary: 0.08, trench: 0.3 });

  // promenade wall with railing; the gaps are the building and the platform ends
  const wallSt = stucco, railSt = S(L.METAL, [0.3, 0.46, 0.66], { metal: 0.2, rough: 1.0 });
  wallAndRailing(b, px1, pz0, 955.3, wallSt, concrete, railSt);
  wallAndRailing(b, px1, 980.7, pz1, wallSt, concrete, railSt);
  wallAndRailing(b, xb + 0.2, z0, pz0, wallSt, concrete, railSt);
  wallAndRailing(b, xb + 0.2, pz1, z1, wallSt, concrete, railSt);
  b.push().rotateY(Math.PI / 2);     // returns across the promenade ends (frame: local z -> +x, local x -> -z)
  wallAndRailing(b, -pz0, xb + 0.35, px1 - 0.15, wallSt, concrete, railSt);
  wallAndRailing(b, -pz1, xb + 0.35, px1 - 0.15, wallSt, concrete, railSt);
  b.pop();

  // ---- building --------------------------------------------------------------------------------
  const P = { x0: 11.6, x1: 19.4, z0: 955.5, z1: 980.5 }, eP = 4.3, sP = 0.38;
  const T = { x0: 10.8, x1: 20.2, z0: 964.2, z1: 971.8 }, eT = 6.3, sT = 0.42;
  const PS = { ...P, z1: T.z0 }, PN = { ...P, z0: T.z1 };
  const fk = { stucco, stone, wood: joinery, shutter: blue, atlas, plinth: 0.5 };
  const arch = (x, kind, pic, o = {}) => ({ kind, x, w: 1.3, y0: kind === 'door' ? 0.03 : 0.95, y1: 3.2, arch: true, fan: 0.65, pic, wood: blue, glazed: 0.6, bars: 3, ...o });

  // tower: arched portal, clock and name board on the gable
  onSide(b, T, 'W', (len) => {
    facade(b, len, 0, eT, [
      { kind: 'door', x: len / 2, w: 2.4, y0: 0.03, y1: 3.5, arch: true, fan: 1.2, pic: 'win2', wood: blue, glazed: 0.62, open: false },
      { kind: 'win', x: 0.95, w: 0.7, y0: 1.1, y1: 3.0, pic: 'win3', bars: 3 }, { kind: 'win', x: len - 0.95, w: 0.7, y0: 1.1, y1: 3.0, pic: 'win3', bars: 3 },
    ], { ...fk, band: [3.95], quoin: hi ? 'both' : null });
    gable(b, len, eT, sT, stucco);
    b.box(len / 2 - 1.9, 4.2, 0, len / 2 + 1.9, 4.95, 0.03, darkIron, 'xXyYZ');
    b.at(len / 2, 4.575, 0.034, Math.PI / 2, () => picture(b, atlas, 'nameB', 0, 0, 0, 3.7, 0.69, { rough: 0.34 }));
    b.at(len / 2, 6.25, 0.02, 0, () => clock(b, atlas, 'clockB', 0, 0, 0, 0.56, stone, { single: true, d: 0.06, emis: 0.45 }));
  });
  onSide(b, T, 'E', (len) => {
    facade(b, len, 0, eT, [{ kind: 'door', x: len / 2, w: 2.4, y0: 0.03, y1: 3.5, arch: true, fan: 1.2, pic: 'win2', wood: blue, glazed: 0.62 }], { ...fk, band: [3.95], quoin: hi ? 'both' : null });
    gable(b, len, eT, sT, stucco);
    b.at(len / 2, 4.6, 0.034, Math.PI / 2, () => picture(b, atlas, 'nameB', 0, 0, 0, 3.4, 0.64, { rough: 0.34 }));
  });
  for (const side of ['S', 'N']) onSide(b, T, side, (len) => facade(b, len, 0, eT, [], { ...fk, plinth: 0, quoin: hi ? 'both' : null }));
  gableRoofX(b, T, eT, sT, { detail: hi });

  // pavilion wings
  onSide(b, PS, 'W', () => facade(b, PS.z1 - PS.z0, 0, eP, [arch(1.6, 'win', 'win0'), arch(4.35, 'door', 'win2'), arch(7.1, 'win', 'win1')], fk));
  onSide(b, PN, 'W', () => facade(b, PN.z1 - PN.z0, 0, eP, [arch(1.6, 'win', 'win2'), arch(4.35, 'door', 'win0'), arch(7.1, 'win', 'win2')], fk));
  const rwin = (x, pic, sh) => ({ kind: 'win', x, w: 1.1, y0: 1.0, y1: 2.8, pic, shutters: sh });
  onSide(b, PS, 'E', () => facade(b, PS.z1 - PS.z0, 0, eP, [rwin(1.8, 'winDark', 'closed'), rwin(4.5, 'win3', 'open'), rwin(7.1, 'winDark', 'open')], fk));
  onSide(b, PN, 'E', () => facade(b, PN.z1 - PN.z0, 0, eP, [rwin(1.6, 'win0', 'open'), rwin(4.3, 'winDark', 'ajar'), rwin(7.0, 'winDark', 'closed')], fk));
  for (const side of ['S', 'N']) onSide(b, P, side, (len) => {
    facade(b, len, 0, eP, [rwin(len / 2, side === 'S' ? 'win1' : 'winDark', 'open')], { ...fk, quoin: hi ? 'both' : null });
    gable(b, len, eP, sP, stucco);
  });
  gableRoof(b, P, eP, sP, { detail: hi });
  b.at(17.4, 5.0, 959.5, 0, () => chimney(b, 0.8, 0.5, 1.5, stucco));

  // ---- canopy ----------------------------------------------------------------------------------
  const xc = 4.9, hw = 2.5, ye = 3.95, yc = 3.5;
  const cols = butterflyCanopy(b, { xc, hw, ye, yc, za: 940, zb: 998, bay: 6, iron, zinc, boards, fascia: mul(blue, 1.0), valance: mul(blue, 1.05) });
  const soffit = (dx) => yc + (ye - yc) * Math.abs(dx) / hw - 0.13;
  const signBays = [1, 5, 8];
  for (let i = 0; i < cols.length - 1; i++) {
    const zm = (cols[i] + cols[i + 1]) / 2;
    if (signBays.includes(i)) hangingSign(b, atlas, 'nameB', xc - 1.55, soffit(1.55), zm, 2.4, 0.45, 0.42, iron);
    const side = i % 2 ? 1 : -1, dx = signBays.includes(i) ? 1.3 : side * 1.3;
    if (i === 4) crossPanel(b, atlas, 'ledB', xc + 1.3, soffit(1.3), zm, 1.3, 0.45, 0.35, S(L.METAL, [0.07, 0.07, 0.07], { rough: 0.9 }), 3.2);
    else pendant(b, xc + dx, soffit(dx), zm, 0.5, darkIron, { power: 2.6 });
    if (i === 6) { b.cyl(xc - 1.3, soffit(1.3) - 0.3, soffit(1.3), zm, 0.014, 0.014, 4, iron); clock(b, atlas, 'clockB', xc - 1.3, soffit(1.3) - 0.66, zm, 0.34, darkIron, { emis: 0.55 }); }
    if (hi && i % 3 === 0) hangingBasket(b, atlas, xc + hw - 0.25, soffit(hw - 0.25) - 0.02, zm + 1.5, darkIron);
  }
  // benches back to back along the column line, bins
  for (let i = 1; i < cols.length - 1; i += 2) {
    b.at(xc + 0.55, 0, cols[i] + 3, Math.PI, () => bench(b, mul(blue, 1.0), darkIron, 2.0));
    if (i % 4 === 1) b.at(xc, 0, cols[i] + 1.0, 0, () => bin(b, darkIron));
  }

  // ---- promenade -------------------------------------------------------------------------------
  const gx = xb + 0.75, posts = [];
  for (let z = 922; z <= 1006; z += 12) { posts.push(z); b.at(gx, 0, z, 0, () => globePost(b, darkIron, { gseg: hi ? 10 : 8, rings: hi ? 6 : 4 })); }
  if (hi) {
    const cols3 = [[0.75, 0.1, 0.08], [0.85, 0.8, 0.7], [0.1, 0.25, 0.6], [0.9, 0.6, 0.08]];
    for (let i = 1; i < posts.length - 2; i++) bunting(b, atlas, [gx, 4.25, posts[i]], [gx, 4.25, posts[i + 1]], cols3, { sag: 0.55 });
  }
  const wx = px1 - 0.48;
  const planter = (z, len) => b.at(wx, 0, z, 0, () => planterBox(b, atlas, len, stucco, { cope: concrete, plants: ['bougain', 'lavender', 'geranium'] }));
  const seat = (z) => b.at(wx - 0.1, 0, z, 0, () => bench(b, mul(blue, 1.0), darkIron, 2.0));
  planter(936.5, 3); seat(940.6); planter(945, 3); seat(949.4); planter(953, 2.2);
  seat(995.6); planter(1000, 3);
  // terrace of the station buffet: bistro tables under striped parasols
  const terrace = [[9.7, 983.6, 0.4], [10.0, 987.3, 1.9], [9.6, 991.0, 1.1]];
  terrace.forEach(([x, z, a], i) => b.at(x, 0, z, a, () => {
    bistroSet(b, darkIron, { chairs: i === 1 ? [0.2, 2.2, 4.3] : [0.4, 3.4] });
    if (i !== 1 || hi) b.at(0.05, 0, 0.02, 0, () => parasol(b, atlas, { colors: i === 1 ? [[0.82, 0.78, 0.66], [0.16, 0.3, 0.55]] : undefined }));
  }));
  onSide(b, P, 'N', (len) => b.at(1.4, 0, 0, 0, () => climber(b, atlas, 'bougain', 3.4, 3.9, hi ? 30 : 14, { lean: 0.25 })));
  onSide(b, PS, 'W', () => b.at(2.95, 0, 0, 0, () => climber(b, atlas, 'bougain', 1.5, 3.9, hi ? 16 : 8)));
  onSide(b, PN, 'W', () => b.at(5.75, 0, 0, 0, () => climber(b, atlas, 'leaves', 1.5, 3.9, hi ? 16 : 8)));
  b.at(10.3, 0, 931.4, 0, () => {
    bikeRack(b, S(L.METAL, [0.6, 0.6, 0.6], { metal: 1, rough: 0.6 }), 4);
    b.at(0.02, 0, -1.03, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.1, 0.4, 0.42], { metal: 0.2, rough: 0.7 }), { lean: 0.1, basket: true }));
    b.at(0.0, 0, 0.47, Math.PI / 2, () => bicycle(b, atlas, S(L.METAL, [0.7, 0.45, 0.08], { metal: 0.2, rough: 0.7 }), { lean: -0.1 }));
  });
  b.at(wx + 0.2, 0, 934, 0, () => postSign(b, atlas, 'pVelo', 0.4, 0.4, 2.1, darkIron));
  b.at(wx - 0.1, 0, 1003.6, 0, () => fountain(b, darkIron));
  for (const z of [T.z0 + 0.75, T.z1 - 0.75]) b.at(T.x0 - 0.55, 0, z, 0, () => pot(b, atlas, { r: 0.42, h: 0.62, plant: 'bougain', plantH: 1.15, cards: 3 }));
  flagPole(b, atlas, 10.6, 955.9, 6.6, iron, wind);
  flagPole(b, atlas, 10.6, 980.1, 6.6, iron, wind);
  b.at(P.x0 - 0.24, 0, 963.2, 0, () => ticketMachine(b, atlas, S(L.METAL, [0.8, 0.79, 0.74], { rough: 0.9 })));
  b.at(P.x0, 0, 958.5, 0, () => posterCase(b, atlas, 'poster1', 1.75, 0.75, 1.07, mul(blue, 0.8)));
  b.at(P.x0, 0, 974.75, 0, () => posterCase(b, atlas, 'poster3', 1.75, 0.75, 1.07, mul(blue, 0.8)));
  b.at(P.x0, 0, 977.55, 0, () => posterCase(b, atlas, 'poster2', 1.75, 0.75, 1.07, mul(blue, 0.8)));
  picture(b, atlas, 'buffet', P.x0 - 0.02, 3.55, 976.15, 2.0, 0.43, { rough: 0.34 });
  picture(b, atlas, 'sortieL', T.x0 - 0.02, 3.3, T.z0 + 0.95, 1.05, 0.29, { rough: 0.34 });
  // ---- forecourt on the land side: kerbed asphalt with parking bays, globe lamps, taxi sign, scooter
  const fz0 = 951, fz1 = 985, fx1 = 27;
  b.box(px1, -0.1, fz0 - 0.15, fx1 + 0.15, 0.03, fz0, { ...concrete, rot: true }, 'zZY'); b.box(px1, -0.1, fz1, fx1 + 0.15, 0.03, fz1 + 0.15, { ...concrete, rot: true }, 'zZY');
  b.box(fx1, -0.1, fz0, fx1 + 0.15, 0.03, 962, concrete, 'xXYzZ'); b.box(fx1, -0.1, 974, fx1 + 0.15, 0.03, fz1, concrete, 'xXYzZ');
  const paint = G(L.STUCCO, [0.82, 0.8, 0.74], { ts: 1.5 });
  for (let i = 0; i <= 3; i++) {                        // bay lines either side of the entrance
    for (const zb of [fz0 + 0.6 + i * 2.5, fz1 - 0.6 - i * 2.5]) b.floor(22.2, zb - 0.05, 26.6, zb + 0.05, 0.012, paint, 2.2);
  }
  b.floor(P.x1 + 0.3, T.z0 - 0.4, 22.0, T.z1 + 0.4, 0.008, G(L.PAVERS, [1.2, 0.98, 0.84], { rot: true }), 1.2);   // paved apron at the portal
  for (const z of [956.5, 979.5]) b.at(21.3, 0, z, 0, () => globePost(b, darkIron, { gseg: hi ? 10 : 8, rings: hi ? 6 : 4 }));
  for (const z of [T.z0 + 0.75, T.z1 - 0.75]) b.at(T.x1 + 0.55, 0, z, 0, () => pot(b, atlas, { r: 0.42, h: 0.62, plant: 'geranium', plantH: 0.9 }));
  b.at(P.x1 + 0.5, 0, 976.4, Math.PI, () => bench(b, mul(blue, 1.0), darkIron, 2.0));
  b.at(P.x1 + 0.3, 0, 961.6, Math.PI, () => letterBox(b));
  b.at(21.3, 0, 972.4, Math.PI, () => { b.cyl(0, 0, 2.3, 0, 0.03, 0.03, 6, darkIron); picture(b, atlas, 'taxi', -0.035, 2.5, 0, 0.9, 0.34, { rough: 0.25, back: 0.07 }); });
  b.at(P.x1 + 1.2, 0, 958.3, -0.4, () => scooter(b, S(L.METAL, [0.72, 0.2, 0.14], { rough: 0.5, metal: 0.1 })));
  if (hi) b.at(P.x1 + 1.1, 0, 959.7, -0.25, () => scooter(b, S(L.METAL, [0.85, 0.8, 0.66], { rough: 0.5, metal: 0.1 })));

  // platform ends: name boards and the warning plate
  b.at(xb - 0.3, 0, 925, 0, () => postSign(b, atlas, 'nameB', 2.75, 0.516, 2.05, iron));
  b.at(xb - 0.3, 0, 1002.5, 0, () => postSign(b, atlas, 'nameB', 2.75, 0.516, 2.05, iron));
  b.at(5.16, 0, z1 + 1.6, 0, () => picture(b, atlas, 'warn', -0.02, 0.62, 0, 1.2, 0.43, { rough: 0.3, back: 0.02 }));
}
