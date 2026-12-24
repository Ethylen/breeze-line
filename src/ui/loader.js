// Loading screen shown while the modules build the world (before src/modules/ui.js exists).
// main.js calls initLoader(app) first thing; it listens to app 'loading' and 'state' events.
export function initLoader(app) {
  const el = document.getElementById('loader');
  if (!el) return;
  const bar = el.querySelector('[data-bar]');
  const label = el.querySelector('[data-label]');
  app.on('loading', (p, name) => {
    if (bar) bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, p))})`;
    if (label) label.textContent = name === 'ready' ? 'Ready' : `Building ${name}…`;
  });
  app.on('state', (s) => { if (s !== 'loading') { el.classList.add('is-done'); setTimeout(() => { el.hidden = true; }, 900); } });
}
