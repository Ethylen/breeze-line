// Shared dimensions of the train so that the exterior, the interior, the cameras, the station
// (platform gap, door positions) and the audio all agree.  Units: metres.
//
// CAR-LOCAL FRAME (used by ride.cars[i].matrix / bodyMatrix):
//   origin = car centre, on the track centre line, at TOP-OF-RAIL level
//   +Z = direction of travel (front), +Y = up, +X = LEFT of travel = inland / platform side
//   so the SEA and the SUNSET are on the car's -X side.
//
// Car 0 is the leading car (driver's cab at its +Z end), car 2 the trailing car (cab at its -Z end).

import { ROUTE, ROUTE_ID } from './route.js';

// The window seat is on the water side: -X on the coast, +X (the lake) on the Léman route.
const SEAT_SIDE = ROUTE.waterSide;

const SILL_Y = 1.86, HEAD_Y = 2.94;           // saloon window opening (above top of rail)
const DOOR_HALF = 0.65, DOOR_Z = 5.6;         // door opening half width, |z| of door centres
const DOOR_TOP_Y = 3.02;

export const TRAIN = {
  carCount: 3,
  carLength: 18.6,            // body length, end to end
  carGap: 0.7,                // gap between bodies (covered by the gangway bellows)
  carPitch: 19.3,             // centre-to-centre
  length: 3 * 18.6 + 2 * 0.7, // 57.2
  bogieOffset: 6.4,           // bogie pivot distance from the car centre (+/- z)
  wheelbase: 2.3,             // axle spacing within one bogie
  wheelRadius: 0.42,
  gauge: 1.435,

  // body cross-section (outer surface)
  halfWidth: 1.43,            // body side at window level
  wallThickness: 0.09,
  skirtY: 0.42,               // bottom edge of the body side / underframe valance
  floorY: 1.0,                // passenger floor (top surface)
  cantRailY: 3.18,            // where the side wall turns into the roof curve
  roofY: 3.74,                // roof crown (without roof equipment)
  ceilingY: 3.16,             // interior ceiling at the aisle
  noseLength: 1.9,            // tapered/raked cab front length (inside carLength)
  // Cab front profile on the centre line, as [z from the car END (0 = very front), y above rail].
  // (For car 0 the end is at local z = +9.3 and the profile runs towards -z; mirror it for car 2.)
  // Lower nose is near-vertical, the windscreen is raked, then a short roof cap meets the roof line.
  noseProfile: [[0.10, 0.42], [0.0, 0.75], [0.0, 1.45], [0.10, 1.62], [0.95, 3.02], [1.25, 3.50], [1.9, 3.74]],
  windscreen: { z0: 0.10, y0: 1.62, z1: 0.95, y1: 3.02, halfWidth: 1.12 }, // glass plane between these two profile points
  noseCornerRadius: 0.55,     // plan-view rounding of the front corners
  cabLength: 2.6,             // driver's cab length measured from the car end (bulkhead position)

  sillY: SILL_Y,
  headY: HEAD_Y,
  doorTopY: DOOR_TOP_Y,

  // overhead line
  contactWireY: 5.3,          // contact wire height above top of rail
  pantograph: { car: 1, z: -4.2 },

  /** Saloon + cab side window openings of a car (same on both sides). z0<z1 in car-local coords. */
  windows(car) {
    const w = [];
    for (const c of [-3.6, -1.8, 0, 1.8, 3.6]) w.push({ z0: c - 0.76, z1: c + 0.76, y0: SILL_Y, y1: HEAD_Y, kind: 'saloon' });
    // end bays (between a door and the car end)
    const endBay = (sign) => ({ z0: sign > 0 ? 6.62 : -8.3, z1: sign > 0 ? 8.3 : -6.62, y0: SILL_Y, y1: HEAD_Y, kind: 'saloon' });
    const cabSide = (sign) => ({ z0: sign > 0 ? 7.15 : -8.05, z1: sign > 0 ? 8.05 : -7.15, y0: SILL_Y + 0.1, y1: HEAD_Y - 0.06, kind: 'cab' });
    w.push(car === 0 ? cabSide(1) : endBay(1));
    w.push(car === 2 ? cabSide(-1) : endBay(-1));
    return w.sort((a, b) => a.z0 - b.z0);
  },
  /** Door openings of a car (two per side, sliding plug doors with a window in each leaf). */
  doors() {
    return [-DOOR_Z, DOOR_Z].map((c) => ({ z0: c - DOOR_HALF, z1: c + DOOR_HALF, y0: 1.0, y1: DOOR_TOP_Y, zc: c }));
  },
  /** true if this car end has a driver's cab. sign = +1 front end, -1 rear end. */
  hasCab(car, sign) { return (car === 0 && sign > 0) || (car === 2 && sign < 0); },

  // Seating reference (2+2, facing bays aligned with the saloon windows, aisle in the middle)
  seat: { aisleHalf: 0.29, cushionY: 1.46, backTopY: 2.28, bayPitch: 1.8 },

  seatSide: SEAT_SIDE,        // which side the hero window seat is on (-1 = -X, +1 = +X)

  // What the train is dressed as (livery, displays, printed matter). Geometry never depends on it.
  skin: ROUTE_ID === 'leman'
    ? { id: 'cff', operator: 'CFF', wordmark: 'Arc lémanique', unitNumber: '523 042', line: 'RE', destination: 'Genève', origin: 'Lausanne',
        lineStops: ROUTE.stops.map((s) => s.name), departureTime: '19:42', firstClass: { car: 0, z0: -4.6, z1: 4.6 }, voltageLabel: '15 kV 16,7 Hz',
        livery: ROUTE.theme.livery, interior: ROUTE.theme.interior }
    : { id: 'breeze', operator: 'Breeze Line', destination: 'Cap Soleil', origin: 'Baie des Pins', firstClass: null, livery: null, interior: null },

  // Camera anchor points in car-local coordinates (the director uses these; the interior must be
  // built so that these viewpoints are unobstructed and look good).
  cameras: {
    // window seat on the SEA side (-X), middle car, facing forward, in the bay around the z=0 window
    seat: { car: 1, pos: [0.93 * SEAT_SIDE, 2.22, -0.46], look: [6.0 * SEAT_SIDE, 1.9, 4.2] },
    // standing in the aisle looking forward down the saloon
    aisle: { car: 1, pos: [0.0, 2.62, -4.2], look: [0.0, 2.2, 8.0] },
    // driver's eye
    cab: { car: 0, pos: [0.0, 2.52, 7.55], look: [0.0, 2.0, 40.0] },
  },
};
export default TRAIN;
