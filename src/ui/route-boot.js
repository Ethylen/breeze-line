// Runs before the first paint (classic script in <head>, no imports): tells the page which ride is about to load
// so that the loading screen shows the right names from its very first frame. Same rule as src/core/route.js:
// ?route= wins, then the stored choice ('bl.route'), then the coast.
(function () {
  var TITLES = {
    coast: 'Breeze Line \u2014 a one-minute coastal train ride at sunset',
    leman: 'Breeze Line \u2014 Lausanne to Gen\u00e8ve in one minute, along the lake at golden hour',
  };
  var id = null;
  try { id = new URLSearchParams(location.search).get('route'); } catch (e) { /* very old browser: coast */ }
  if (!id) { try { id = localStorage.getItem('bl.route'); } catch (e) { /* storage may be unavailable */ } }
  if (!TITLES[id]) id = 'coast';
  document.documentElement.setAttribute('data-route', id);
  document.title = TITLES[id];
})();
