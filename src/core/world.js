// The shared world definition of the route that is loaded (see src/core/route.js): track geometry, shoreline,
// terrain height, stations, points of interest. Every module derives its placement from here so that everything
// lines up. The definitions themselves live in src/core/routes/<id>.js; only the selected one is evaluated.
import { ROUTE_ID } from './route.js';

const mod = ROUTE_ID === 'leman' ? await import('./routes/leman.js') : await import('./routes/coast.js');

export const world = mod.world;
export const { track, stations, bridge, inlet, poi, bounds, height, normal, classify, shoreX, shoreDist, inletMask, gustAt } = world;
export const { FORMATION_DEPTH, FORMATION_HALF_WIDTH, GAUGE, PLATFORM_HEIGHT, PLATFORM_EDGE_OFFSET } = world;
export default world;
