// Loading screen shown while the modules build the world (before src/modules/ui.js exists).
// main.js calls initLoader(app, route) first thing; it listens to app 'loading' and 'state' events.
// The phrases follow the ride that is loading (src/ui/texts.js).
// The markup lives in index.html (#loader); it shares the "stage" layout with the title screen, so when
// loading ends the backdrop dissolves and the name stays exactly where it was. The route-dependent lines of that
// markup are chosen before the first paint by src/ui/route-boot.js + css (html[data-route]).
import { routeText } from './texts.js';

const FADE_MS = 1400; // keep in sync with the #loader transition in css/style.css

export function initLoader(app, route) {
  const el = document.getElementById('loader');
  if (!el) return;
  const LABELS = routeText(route || app?.route).loading;
  const bar = el.querySelector('[data-bar]');
  const track = el.querySelector('[data-track]');
  const label = el.querySelector('[data-label]');
  let shown = 0;

  app.on('loading', (p, name) => {
    // never run backwards, always show a sliver so the line reads as a progress bar from the start
    shown = Math.max(shown, Math.min(1, Number.isFinite(p) ? p : 0));
    if (bar) bar.style.transform = `scaleX(${Math.max(0.02, shown).toFixed(3)})`;
    if (track) track.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
    if (label) label.textContent = LABELS[name] || 'Preparing the line';
  });

  app.on('state', (s) => {
    if (s === 'loading' || el.hidden) return;
    el.classList.add('is-done');
    setTimeout(() => { el.hidden = true; }, FADE_MS + 100);
  });
}
