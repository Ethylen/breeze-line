// Which ride is loaded. A route is a world definition (src/core/routes/<id>.js) plus the names, colours and
// settings that go with it. The route is fixed for the lifetime of the page: the title screen switches route by
// storing the choice and reloading (modules build their scene once, for one world).
//
//   ?route=coast|leman   wins, then the stored choice ('bl.route'), then the default (coast).
//   In node (tools/map.mjs): the BL_ROUTE environment variable.
//
// The Léman route data comes from the "train-study" project (Study with me en train): the stops and distances of
// the RE Lausanne – Genève (src/data/network.json), the landmarks seen from that line (src/data/places.json), the
// look of the two stations (src/data/stations.json) and the "Arc lémanique" train skin (src/data/palette.json).

export const ROUTES = {
  coast: {
    id: 'coast',
    label: 'The coast',                       // name of the ride in the destination picker
    from: 'Baie des Pins', to: 'Cap Soleil',
    tagline: 'A one-minute ride along the coast at sunset',
    blurb: 'A red electric unit, a beach, a tidal inlet and a lighthouse headland.',
    water: 'sea',
    waterSide: -1,                            // the sea is on the -X side (right of travel)
    lang: 'en',
    stops: [{ name: 'Baie des Pins', km: 0 }, { name: 'Cap Soleil', km: 1.0 }],
    theme: null,                              // the original look: modules use their own defaults
  },

  leman: {
    id: 'leman',
    label: 'Lac Léman',
    from: 'Lausanne', to: 'Genève',
    tagline: 'Lausanne to Geneva in one minute, along the lake at golden hour',
    blurb: 'An Arc lémanique regional train, the vineyards of La Côte, Nyon castle, the Alps across the water and the Jet d’Eau.',
    water: 'lake',
    waterSide: 1,                             // the lake is on the +X side (LEFT of travel, as on the real line)
    lang: 'fr',
    // RE Lausanne – Genève, real distances along the line (train-study network.json). The 60 s ride condenses
    // them: world.chapters maps stretches of the 3D line to these places.
    stops: [
      { name: 'Lausanne', km: 0 }, { name: 'Renens VD', km: 4.4 }, { name: 'Morges', km: 11.5 },
      { name: 'Allaman', km: 19.6 }, { name: 'Rolle', km: 24.7 }, { name: 'Gland', km: 31.7 },
      { name: 'Nyon', km: 36.4 }, { name: 'Coppet', km: 44.7 }, { name: 'Genève', km: 57.1 },
    ],
    theme: {
      // ---- Train: the "Arc lémanique" skin of train-study (a Swiss regional unit: white body, red cab front
      // and doors, dark window band, blue arcs under the windows, yellow first-class stripe). sRGB hex.
      livery: {
        name: 'Arc lémanique',
        body: '#fffaf2', bodyShade: '#dcd8de',
        red: '#d3404c', redLight: '#ee8078', redDark: '#a02c46',      // cab front, doors, roof-line stripe
        roof: '#857d90', roofLight: '#b5aebb', skirt: '#77718a',
        band: '#45344f', bandLight: '#7d6f8c',                        // window band / black cab mask
        arcLight: '#aed0ea', arc: '#6fa5d8', arcDark: '#3c66ad',      // concentric arcs
        first: '#f6c84c',                                             // 1st class stripe above the windows
        display: '#f9b24e',                                           // destination display text (amber LED)
        wordmark: 'Arc lémanique',
        destination: 'Genève', lineCode: 'RE',
        cross: true,                                                  // white Swiss cross on the red cab front
      },
      // ---- Interior: a CFF regional unit. 2nd class in the saloon the cameras use.
      interior: {
        seatFabric: '#2f4f8a', seatFabricAlt: '#27406f', seatPattern: '#5d86c9',   // blue moquette, lighter flecks
        headrest: '#b9263a',                                                       // red headrest cover
        firstFabric: '#3a3a44', firstHeadrest: '#f6c84c',
        wall: '#e9e6e0', ceiling: '#f3f1ec', floor: '#4b4e57', floorFleck: '#7a7d86',
        handrail: '#f2c230',                                                       // yellow grab rails and door buttons
        tableTop: '#d9d4c8', trim: '#8a8d96',
        screenText: ['Prochain arrêt', 'Genève'],
      },
      // ---- Stations (train-study stations.json + the matching "gares" palettes)
      stations: {
        Lausanne: {
          style: { colors: 'ville', facade: 'maison', canopy: 'auvent', ground: 'paves', hanging: 'lampions', planter: 'fleurs', skyline: 'lausanne' },
          palette: { building: '#fbe3bb', buildingShade: '#ecc9a2', buildingLight: '#fff3d6', roof: '#b9505a', roofLight: '#d9777a', steel: '#6b4a60', steelLight: '#a98a9f', awning: '#c4676a', sign: '#5f7f8a', ground: '#efcfab', groundLine: '#d9ac94', safety: '#eda866' },
        },
        'Genève': {
          style: { colors: 'verriere', facade: 'verriere', canopy: 'verriere', ground: 'damier', hanging: 'globes', planter: 'fleurs', skyline: 'jet' },
          palette: { building: '#cfdcd8', buildingShade: '#a9bfc0', buildingLight: '#fff6e0', roof: '#4f7f86', roofLight: '#7fa9a8', awning: '#4f9a94', awningDark: '#356c70', sign: '#a83e58', door: '#4f7f86', ground: '#dfe3d6', groundLight: '#f3f1e2', groundLine: '#b3beb6', safety: '#f3c98a', steel: '#4b5a72', steelLight: '#8fa3ad' },
        },
      },
      // ---- Landscape colours of train-study's "lac" / "rade" regions (pastel pixel-art values: use them as
      // hue references, the 3D scene stays physically plausible)
      land: { vine: '#a3c088', vineDark: '#7fa27a', vineGold: '#ecc877', wall: '#e6cfb4', wallShade: '#c4a493', meadow: '#b7d29f', forest: '#7ba597', forestDark: '#628c85', juraFar: '#c3c6d6', lake: '#b3d0dc', lakeDeep: '#9abfd0', snow: '#fff9ea', peakLit: '#c9a9b8', roofs: ['#b9505a', '#c4817f', '#93606a'], houses: ['#fff3d6', '#fbe3c4', '#f8d998'] },
    },
  },
};

export const DEFAULT_ROUTE = 'coast';
const STORE = 'bl.route';

function pick() {
  let id = null;
  if (typeof location !== 'undefined' && location.search) id = new URLSearchParams(location.search).get('route');
  if (!id) { try { if (typeof localStorage !== 'undefined') id = localStorage.getItem(STORE); } catch { /* storage may be unavailable */ } }
  if (!id && typeof process !== 'undefined' && process.env) id = process.env.BL_ROUTE;
  return id && ROUTES[id] ? id : DEFAULT_ROUTE;
}

export const ROUTE_ID = pick();
export const ROUTE = ROUTES[ROUTE_ID];

/** Remember a route for the next load and reload the page on it (keeps the other URL parameters). */
export function switchRoute(id) {
  if (!ROUTES[id] || typeof location === 'undefined') return;
  try { localStorage.setItem(STORE, id); } catch { /* ignore */ }
  const u = new URL(location.href);
  u.searchParams.delete('route');
  if (id === ROUTE_ID && !new URLSearchParams(location.search).has('route')) return;
  location.assign(u.toString());
}
