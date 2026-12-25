// Words that change with the ride (src/core/route.js holds the names, the tagline and the blurb; this file holds
// what only the interface says). The coast entries are the original texts.

export const ROUTE_TEXT = {
  coast: {
    documentTitle: 'Breeze Line — a one-minute coastal train ride at sunset',
    endKicker: 'Terminus',
    endLine: 'One minute, one sunset. The breeze carries on.',
    // what the visitor reads while each module builds (keys are module names from main.js)
    loading: {
      'terrain data': 'Surveying the coast',
      sky: 'Lighting the sunset',
      terrain: 'Shaping dunes and hills',
      ocean: 'Filling the sea',
      track: 'Laying the rails',
      station: 'Building the stations',
      train: 'Rolling out the train',
      interior: 'Fitting the window seats',
      vegetation: 'Planting pines and palms',
      props: 'Dressing the shore',
      post: 'Loading the film',
      audio: 'Tuning the breeze',
      director: 'Briefing the camera crew',
      ui: 'Opening the doors',
      ready: 'All aboard',
    },
  },
  leman: {
    documentTitle: 'Breeze Line — Lausanne to Genève in one minute, along the lake at golden hour',
    endKicker: 'Terminus',
    endLine: 'One minute, fifty-seven kilometres. The lake keeps the light.',
    loading: {
      'terrain data': 'Surveying La Côte',
      sky: 'Lighting the golden hour',
      terrain: 'Raising the Alps',
      ocean: 'Filling the lake',
      track: 'Laying the double track',
      station: 'Building Lausanne and Genève',
      train: 'Rolling out the Arc lémanique',
      interior: 'Fitting the window seats',
      vegetation: 'Planting the vines',
      props: 'Raising castles and the Jet d’Eau',
      post: 'Loading the film',
      audio: 'Tuning the lake breeze',
      director: 'Briefing the camera crew',
      ui: 'Opening the doors',
      ready: 'En voiture',
    },
  },
};

/** Texts of a route (by id or route object); unknown routes read as the coast. */
export function routeText(route) {
  const id = typeof route === 'string' ? route : route?.id;
  return ROUTE_TEXT[id] || ROUTE_TEXT.coast;
}

/** 11.5 -> "km 11,5" (the line is in French-speaking Switzerland: decimal comma). */
export function kmLabel(km) {
  return `km ${String(Math.round(km * 10) / 10).replace('.', ',')}`;
}
