// UI module: title card with the destination picker, ride HUD, station and place captions, end card, settings.
// Pure DOM inside #ui (styles: css/style.css). Nothing here touches the 3D scene.
// Every text that depends on the ride comes from ctx.route (src/core/route.js) and src/ui/texts.js.
//
// Reads (all optional): ctx.shared.director { modes: [{id, label}], mode }, ctx.shared.audio { setMusic(on), setRadio(on), levels, setLevel(kind, v) }.
// Publishes ctx.shared.ui (see the end of create()).

import { routeText, kmLabel } from '../ui/texts.js';

const HIDE_AFTER = 3600;        // ms without interaction before the ride HUD fades out
const FIRST_HIDE_AFTER = 7500;  // the first reveal lasts longer so the controls can be discovered
const MIN_FRAMES = 30;          // ...and never fewer rendered frames than this (slow devices, stalls)
const TIERS = ['auto', 'low', 'medium', 'high', 'ultra'];

// ---- icons (24 x 24, stroked with currentColor) ----------------------------------------------
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
const SPEAKER = '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/>';
const NOTE = '<path d="M9.5 17.5V6.2l9-1.9v11.2"/><ellipse cx="7.2" cy="17.6" rx="2.4" ry="1.9"/><ellipse cx="16.2" cy="15.6" rx="2.4" ry="1.9"/>';
const ICON = {
  arrow: svg('<path d="M4 12h15M13.5 6.5 19 12l-5.500 5.5"/>'),
  play: svg('<path d="M8 5.5v13l11-6.5z"/>'),
  pause: svg('<path d="M8.5 5.5v13M15.500 5.5v13"/>'),
  sound: svg(`${SPEAKER}<path d="M15.500 9.2a4 4 0 0 1 0 5.600M18 6.700a7.500 7.500 0 0 1 0 10.600"/>`),
  mute: svg(`${SPEAKER}<path d="m16 9.800 4.400 4.400M20.400 9.800 16 14.200"/>`),
  music: svg(NOTE),
  musicOff: svg(`${NOTE}<path d="M4 4l16.500 16.500"/>`),
  fsEnter: svg('<path d="M4.500 9.500v-5h5M14.500 4.500h5v5M19.500 14.500v5h-5M9.500 19.500h-5v-5"/>'),
  fsExit: svg('<path d="M9.500 4.500v5h-5M19.500 9.500h-5v-5M14.500 19.500v-5h5M4.500 14.500h5v5"/>'),
  settings: svg('<path d="M4 7.500h9M17.500 7.500H20M4 16.500h2.500M11 16.500h9"/><circle cx="15.200" cy="7.500" r="2.200"/><circle cx="8.800" cy="16.500" r="2.200"/>'),
  replay: svg('<path d="M5.200 12a6.800 6.800 0 1 0 2.200-5"/><path d="M4.800 4.500v4.200H9"/>'),
  rotate: svg('<rect x="8.500" y="3.500" width="7.500" height="13" rx="1.600" transform="rotate(-38 12.200 10)"/><path d="M4 15.500a8.500 8.500 0 0 0 8.500 5.500M12.500 21l-2.300-2.400M12.500 21l-2.900 1.500"/>'),
};

/** Tiny element helper: el('button.bl-tool', { 'aria-label': 'Pause' }, html?) */
function el(spec, attrs, html) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  if (attrs) for (const k in attrs) node.setAttribute(k, attrs[k]);
  if (html !== undefined) node.innerHTML = html;
  return node;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function create(ctx) {
  const root = document.getElementById('ui');
  if (!root || ctx.debug?.still) return {};
  const { app, world, CONFIG } = ctx;
  const director = () => ctx.shared.director;       // looked up lazily: both may be missing
  const audio = () => ctx.shared.audio;

  const stationA = world?.stations?.[0]?.name || 'Baie des Pins';
  const stationB = world?.stations?.[1]?.name || 'Cap Soleil';
  const arriveAt = CONFIG?.ride?.arriveAt ?? 60;

  // ---- the ride that is loaded, and the others on offer -------------------------------------------
  const route = ctx.route || app.route || null;
  const routeId = ctx.routeId || route?.id || 'coast';
  const text = routeText(routeId);
  const tagline = route?.tagline || 'A one-minute ride along the coast at sunset';
  const routeList = Object.values(app.routes || {}).filter((r) => r && r.id && r.from && r.to);
  try { document.title = text.documentTitle; } catch { /* ignore */ }
  /** The destination picker: one option per ride, the loaded one marked. Empty when there is only one ride. */
  const destHtml = (label, compact) => (routeList.length < 2 ? '' : `
    <div class="bl-dest${compact ? ' bl-dest--compact' : ''}" role="group" aria-label="${label}">${routeList.map((r) => `
      <button type="button" class="bl-dest-opt" data-dest="${esc(r.id)}" aria-pressed="${r.id === routeId}"${r.id === routeId ? ' aria-current="true"' : ''}>
        <span class="bl-dest-label">${esc(r.label || r.id)}</span>
        <span class="bl-dest-line">${esc(r.from)}<i aria-hidden="true">→</i><span class="bl-vh"> to </span>${esc(r.to)}</span>${!compact && r.blurb ? `
        <span class="bl-dest-blurb">${esc(r.blurb)}</span>` : ''}
      </button>`).join('')}
    </div>`);
  const modes = (director()?.modes || []).filter((m) => m && m.id).slice(0, 9);
  const finePointer = !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

  root.textContent = '';
  root.dataset.state = app.state;

  // ---- letterbox + scrims ------------------------------------------------------------------
  root.append(el('div.bl-bar.bl-bar--top', { 'aria-hidden': 'true' }), el('div.bl-bar.bl-bar--bottom', { 'aria-hidden': 'true' }),
    el('div.bl-scrim.bl-scrim--top', { 'aria-hidden': 'true' }), el('div.bl-scrim.bl-scrim--bottom', { 'aria-hidden': 'true' }));

  // ---- title screen --------------------------------------------------------------------------
  const title = el('section.bl-title.bl-layer', { 'aria-label': 'Breeze Line' }, `
    <div class="bl-stage">
      <div class="bl-stage-head">
        <p class="bl-kicker">${esc(stationA)} <span class="bl-kicker-rule" aria-hidden="true"></span> ${esc(stationB)}</p>
        <h1 class="bl-wordmark">Breeze Line</h1>
        <p class="bl-sub">${esc(tagline)}</p>
      </div>
      <div class="bl-stage-foot">${destHtml('Destination', false)}
        <button type="button" class="bl-cta" data-act="begin"><span>Begin the ride</span>${ICON.arrow}</button>
        <p class="bl-hint">Best with sound<i aria-hidden="true">·</i>Switch cameras at any time<span class="bl-keys"><i aria-hidden="true">·</i>Space to begin</span></p>
        <p class="bl-rotate">${ICON.rotate}<span>Turn your phone sideways for a wider view</span></p>
      </div>
    </div>`);

  // ---- top bar -------------------------------------------------------------------------------
  const top = el('header.bl-top');
  const tools = el('div.bl-tools', { role: 'toolbar', 'aria-label': 'Playback and display' });
  const tool = (cls, act) => { const b = el(`button.bl-tool.${cls}`, { type: 'button', 'data-act': act }); tools.append(b); return b; };
  const pauseBtn = tool('bl-tool--pause', 'pause');
  const soundBtn = tool('bl-tool--sound', 'sound');
  const musicBtn = tool('bl-tool--music', 'music');
  const fsBtn = tool('bl-tool--fs', 'fullscreen');
  const settingsBtn = tool('bl-tool--settings', 'settings');
  settingsBtn.innerHTML = ICON.settings;
  settingsBtn.setAttribute('aria-label', 'Settings');
  settingsBtn.setAttribute('aria-haspopup', 'dialog');
  settingsBtn.setAttribute('aria-expanded', 'false');
  top.append(el('div.bl-mark', { 'aria-hidden': 'true' }, 'Breeze Line'), tools);

  // ---- ride HUD ------------------------------------------------------------------------------
  // (the row scrolls sideways on narrow screens: the wrapper carries a small chevron at each edge that has more)
  const camsHtml = (label) => `<div class="bl-cams-wrap"><nav class="bl-cams" aria-label="${label}">${modes.map((m, i) =>
    `<button type="button" class="bl-cam" data-cam="${esc(m.id)}" aria-pressed="false"><span class="bl-cam-key" aria-hidden="true">${i + 1}</span>${esc(m.label || m.id)}</button>`).join('')}</nav><i class="bl-cams-more bl-cams-more--l" aria-hidden="true"></i><i class="bl-cams-more bl-cams-more--r" aria-hidden="true"></i></div>`;
  const hud = el('footer.bl-hud', null, `
    ${modes.length ? camsHtml('Camera') : ''}
    <div class="bl-route" role="group" aria-label="Journey">
      <div class="bl-speed bl-num" aria-label="Speed"><span data-speed>0</span><small>km/h</small></div>
      <div class="bl-from bl-stop">${esc(stationA)}</div>
      <div class="bl-line" data-line aria-hidden="true">
        <i class="bl-line-track"></i><i class="bl-line-fill" data-fill></i>
        <i class="bl-line-end bl-line-end--a"></i><i class="bl-line-end bl-line-end--b"></i>
        <div class="bl-line-runner" data-runner><i class="bl-line-train"></i></div>
      </div>
      <div class="bl-to bl-stop">${esc(stationB)}</div>
      <div class="bl-time bl-num" aria-label="Time to arrival"><span data-time>0:57</span></div>
    </div>`);

  // ---- station captions ----------------------------------------------------------------------
  const caption = el('div.bl-caption.bl-layer', { 'aria-live': 'polite' }, '<div class="bl-caption-kicker"></div><div class="bl-caption-name"></div>');
  const captionKicker = caption.firstChild, captionName = caption.lastChild;

  // ---- paused --------------------------------------------------------------------------------
  const paused = el('div.bl-paused.bl-layer', null,
    `<button type="button" class="bl-resume" data-act="pause" aria-label="Resume the ride"><span>${ICON.play}</span><span>Paused</span></button>`);

  // ---- end card ------------------------------------------------------------------------------
  const end = el('section.bl-end.bl-layer', { 'aria-label': `Arrived at ${stationB}` }, `
    <div class="bl-stage">
      <div class="bl-stage-head">
        <p class="bl-kicker"><span class="bl-kicker-rule" aria-hidden="true"></span>${esc(text.endKicker)}<span class="bl-kicker-rule" aria-hidden="true"></span></p>
        <h2 class="bl-end-name">${esc(stationB)}</h2>
        <p class="bl-sub">${esc(text.endLine)}</p>
      </div>
      <div class="bl-stage-foot">
        <button type="button" class="bl-cta" data-act="replay">${ICON.replay}<span>Ride again</span></button>
        ${routeList.length > 1 ? `<p class="bl-end-views bl-end-dest">Or take another line</p>${destHtml('Destination for the next ride', true)}` : ''}
        ${modes.length ? `<p class="bl-end-views">Choose your view</p>${camsHtml('Camera for the next ride')}` : ''}
      </div>
    </div>`);

  // ---- settings panel ------------------------------------------------------------------------
  const slider = (kind, label) => `<label class="bl-row bl-slider" data-mix="${kind}" hidden><span>${label}</span><input type="range" min="0" max="100" step="1"><output class="bl-num"></output></label>`;
  const panel = el('div.bl-panel.bl-layer', { role: 'dialog', 'aria-label': 'Settings' }, `
    <p class="bl-panel-label" id="bl-q-label">Picture quality</p>
    <div class="bl-seg" role="group" aria-labelledby="bl-q-label">${TIERS.map((t) => `<button type="button" data-q="${t}" aria-pressed="false">${t}</button>`).join('')}</div>
    <div class="bl-panel-note"><span data-qnote></span><button type="button" class="bl-reload" data-act="reload" hidden>Reload</button></div>
    ${slider('effects', 'Sounds')}
    <button type="button" class="bl-row" data-act="music" aria-pressed="true" hidden><span>Music</span><i class="bl-switch" aria-hidden="true"></i></button>
    ${slider('music', 'Music volume')}
    <button type="button" class="bl-row" data-act="radio" aria-pressed="true" hidden><span data-radiolabel></span><i class="bl-switch" aria-hidden="true"></i></button>
    <button type="button" class="bl-row" data-act="bars" aria-pressed="false"><span>Cinema bars</span><i class="bl-switch" aria-hidden="true"></i></button>
    <p class="bl-shortcuts"><b>Space</b> begin / pause &nbsp; <b>1–${Math.max(1, modes.length)}</b> cameras &nbsp; <b>M</b> mute<br><b>F</b> fullscreen &nbsp; <b>L</b> cinema bars &nbsp; <b>Esc</b> close</p>`);

  const toast = el('div.bl-toast.bl-layer', { role: 'status', 'aria-live': 'polite' });

  root.append(title, caption, hud, paused, end, top, panel, toast);

  const q = (sel, scope = root) => scope.querySelector(sel);
  const speedEl = q('[data-speed]'), timeEl = q('[data-time]'), fillEl = q('[data-fill]'), runnerEl = q('[data-runner]'), lineEl = q('[data-line]');
  const camButtons = [...root.querySelectorAll('[data-cam]')];
  const camRows = [...root.querySelectorAll('.bl-cams')];
  const qButtons = [...root.querySelectorAll('[data-q]')];
  const qNote = q('[data-qnote]'), reloadBtn = q('[data-act="reload"]');
  const barsRow = q('[data-act="bars"]'), musicRow = q('.bl-row[data-act="music"]'), radioRow = q('[data-act="radio"]'), mixRows = [...root.querySelectorAll('[data-mix]')];

  // ============================================================================================
  // State
  // ============================================================================================
  let gestured = false;       // app 'gesture' is emitted once, inside the first begin/replay activation
  let panelOpen = false;
  let idle = false;
  let idleTimer = 0;
  let toastTimer = 0;
  let musicOn = true;
  let shownCam = null;
  let rotateHintShown = false;

  const on = (node, cls, yes) => node.classList.toggle(cls, !!yes);
  const show = (node, yes) => on(node, 'is-on', yes);

  function say(html, ms = 4200) {
    toast.innerHTML = html;
    show(toast, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show(toast, false), ms);
  }

  // ---- begin / replay --------------------------------------------------------------------------
  function gesture() { if (!gestured) { gestured = true; app.emit('gesture'); } }
  function begin() { gesture(); app.start(); }
  function replay() { gesture(); if (app.paused) app.setPaused(false); app.replay(); }

  // ---- cameras ---------------------------------------------------------------------------------
  function syncCamera(id) {
    if (id === shownCam) return;
    shownCam = id;
    for (const b of camButtons) {
      const active = b.dataset.cam === id;
      b.setAttribute('aria-pressed', String(active));
      // keep the active tab in view when the row scrolls (portrait phones)
      if (active && b.parentNode.scrollWidth > b.parentNode.clientWidth + 2) {
        const row = b.parentNode;
        row.scrollTo?.({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: reduceMotion() ? 'auto' : 'smooth' });
      }
    }
  }
  function setCamera(id) { app.setCamera(id); syncCamera(director()?.mode ?? id); }
  // which edges of a camera row hide more views (the row scrolls on portrait phones)
  function syncCamRow(row) {
    // (a label is cut or out of sight on that side; the row's own side padding does not count)
    const wrap = row.parentNode, r = row.getBoundingClientRect(), a = row.firstElementChild, b = row.lastElementChild;
    const PAD = 12, cut = !!a && r.width > 0;
    on(wrap, 'can-left', cut && a.getBoundingClientRect().left + PAD < r.left + 4);
    on(wrap, 'can-right', cut && b.getBoundingClientRect().right - PAD > r.right - 4);
  }
  const syncCamRows = () => { for (const row of camRows) syncCamRow(row); };
  for (const row of camRows) row.addEventListener('scroll', () => syncCamRow(row), { passive: true });
  window.addEventListener('resize', syncCamRows, { passive: true });
  try { const ro = new ResizeObserver(syncCamRows); for (const row of camRows) ro.observe(row); } catch { /* older browsers: resize only */ }
  const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // ---- sound / music ---------------------------------------------------------------------------
  function syncSound() {
    const m = !!app.muted;
    soundBtn.innerHTML = m ? ICON.mute : ICON.sound;
    soundBtn.setAttribute('aria-label', m ? 'Turn sound on' : 'Turn sound off');
    soundBtn.setAttribute('aria-pressed', String(!m));
    on(soundBtn, 'is-off', m);
  }
  function syncMusic() {
    const has = typeof audio()?.setMusic === 'function';
    musicBtn.hidden = !has; musicRow.hidden = !has;
    musicBtn.innerHTML = musicOn ? ICON.music : ICON.musicOff;
    musicBtn.setAttribute('aria-label', musicOn ? 'Turn music off' : 'Turn music on');
    musicBtn.setAttribute('aria-pressed', String(musicOn));
    musicRow.setAttribute('aria-pressed', String(musicOn));
    on(musicBtn, 'is-off', !musicOn);
    for (const row of mixRows) row.hidden = !audio()?.levels || (row.dataset.mix === 'music' && !musicOn);
    const label = has && audio().radioLabel;
    radioRow.hidden = !label || !musicOn;
    q('[data-radiolabel]').textContent = `${label || ''} radio (YouTube)`;
    radioRow.setAttribute('aria-pressed', String(!!audio()?.radioOn));
  }
  function showLevel(row, v) {
    const input = row.querySelector('input');
    input.value = v;
    input.style.setProperty('--v', `${v}%`);
    row.querySelector('output').textContent = v;
  }
  for (const row of mixRows) {
    showLevel(row, Math.round((audio()?.levels?.[row.dataset.mix] ?? 0) * 100));
    row.addEventListener('input', (e) => { const v = Number(e.target.value); showLevel(row, v); audio()?.setLevel?.(row.dataset.mix, v / 100); });
  }
  function toggleMusic() {
    const a = audio();
    if (typeof a?.setMusic !== 'function') return;
    musicOn = !musicOn;
    try { a.setMusic(musicOn); } catch (err) { console.warn('[ui] audio.setMusic failed', err); }
    syncMusic();
  }
  { const a = audio(); const known = a?.musicEnabled ?? a?.musicOn ?? a?.music; if (typeof known === 'boolean') musicOn = known; }

  // ---- pause -----------------------------------------------------------------------------------
  function syncPaused() {
    const p = !!app.paused;
    pauseBtn.innerHTML = p ? ICON.play : ICON.pause;
    pauseBtn.setAttribute('aria-label', p ? 'Resume the ride' : 'Pause the ride');
    show(paused, p && app.state === 'riding');
    if (p) setIdle(false);
  }
  function togglePause() { if (app.state === 'riding') app.setPaused(!app.paused); }

  // ---- fullscreen (may be refused inside embedded frames) -----------------------------------------
  const fsEnabled = !!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled);
  const fsElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
  function syncFullscreen() {
    const active = !!fsElement();
    fsBtn.hidden = !fsEnabled;
    fsBtn.innerHTML = active ? ICON.fsExit : ICON.fsEnter;
    fsBtn.setAttribute('aria-label', active ? 'Leave fullscreen' : 'Fullscreen');
    fsBtn.setAttribute('aria-pressed', String(active));
  }
  function refuseFullscreen() { say('Fullscreen is not available here'); }
  function toggleFullscreen() {
    if (!fsEnabled) return;
    try {
      if (fsElement()) {
        const r = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen?.();
        r?.catch?.(() => {});
      } else {
        const target = ctx.container || document.documentElement;
        const r = target.requestFullscreen ? target.requestFullscreen() : target.webkitRequestFullscreen?.();
        r?.catch?.(refuseFullscreen);
      }
    } catch { refuseFullscreen(); }
  }
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('webkitfullscreenchange', syncFullscreen);

  // ---- quality ---------------------------------------------------------------------------------
  const running = ctx.quality?.tier || 'medium';
  let storedTier = null;
  try { storedTier = localStorage.getItem('bl.quality'); } catch { /* storage may be unavailable */ }
  const initialChoice = TIERS.includes(storedTier) && storedTier !== 'auto' ? storedTier : 'auto';
  let choice = initialChoice;
  function syncQuality() {
    for (const b of qButtons) b.setAttribute('aria-pressed', String(b.dataset.q === choice));
    const changed = choice !== initialChoice;
    reloadBtn.hidden = !changed;
    qNote.textContent = changed
      ? `${choice === 'auto' ? 'Automatic' : choice[0].toUpperCase() + choice.slice(1)} quality applies after a reload.`
      : `Now running at ${running} quality${initialChoice === 'auto' ? ' (automatic)' : ''}.`;
  }
  function chooseQuality(tier) {
    if (!TIERS.includes(tier)) return;
    choice = tier;
    app.setQuality(tier === 'auto' ? null : tier);
    syncQuality();
  }
  function reload() {
    try {
      // a ?q= in the address would override the stored choice: drop it
      if (ctx.params?.has?.('q')) { const u = new URL(location.href); u.searchParams.delete('q'); location.replace(u.href); }
      else location.reload();
    } catch { say('Please reload the page to apply the new quality'); }
  }

  // ---- destination --------------------------------------------------------------------------------
  // The page is built for one ride: choosing the other one stores the choice and reloads (app.setRoute).
  let leaving = false;
  function chooseRoute(id) {
    if (leaving || id === routeId || !routeList.some((r) => r.id === id)) return;
    leaving = true;
    for (const b of root.querySelectorAll('[data-dest]')) b.setAttribute('aria-pressed', String(b.dataset.dest === id));
    const r = routeList.find((x) => x.id === id);
    say(`${esc(r.from)} <i aria-hidden="true">→</i> ${esc(r.to)}`, 8000);
    try {
      if (typeof app.setRoute === 'function') app.setRoute(id);
      else { localStorage.setItem('bl.route', id); const u = new URL(location.href); u.searchParams.delete('route'); location.assign(u.href); }
    } catch { leaving = false; say('Please reload the page to change destination'); }
    // if the page is still here after a while (navigation refused), let the visitor try again
    setTimeout(() => { leaving = false; }, 4000);
  }

  // ---- letterbox -------------------------------------------------------------------------------
  let bars = false;
  function setBars(yes) { bars = !!yes; on(root, 'has-bars', bars); barsRow.setAttribute('aria-pressed', String(bars)); }

  // ---- settings panel --------------------------------------------------------------------------
  function setPanel(open, restoreFocus) {
    panelOpen = !!open;
    show(panel, panelOpen);
    settingsBtn.setAttribute('aria-expanded', String(panelOpen));
    if (panelOpen) { setIdle(false); syncQuality(); }
    else { if (restoreFocus) settingsBtn.focus?.(); wake(); }
  }

  // ---- auto-hide ---------------------------------------------------------------------------------
  function setIdle(yes) { if (idle !== yes) { idle = yes; on(root, 'is-idle', idle); } }
  function busy() {
    if (app.paused || panelOpen) return true;
    try {
      if (root.querySelector(':focus-visible')) return true;                             // keyboard user inside the controls
      if (finePointer && root.querySelector('.bl-tools:hover, .bl-hud:hover')) return true; // mouse resting on the controls
    } catch { /* selector not supported: ignore */ }
    return false;
  }
  // The delay is wall time, but the controls must also have been ON SCREEN: when the picture stalls or runs at a
  // few frames a second, the HUD stays until MIN_FRAMES frames have been drawn since it was revealed.
  let frames = 0, framesAtWake = 0;
  function wake(ms = HIDE_AFTER) {
    setIdle(false);
    framesAtWake = frames;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function tick() {
      if (app.state !== 'riding') return;
      if (busy()) { idleTimer = setTimeout(tick, 1200); return; }
      if (frames - framesAtWake < MIN_FRAMES) { idleTimer = setTimeout(tick, 400); return; }
      setIdle(true);
    }, ms);
  }

  // ---- portrait hint during the ride (once) ----------------------------------------------------------
  function maybeRotateHint() {
    if (rotateHintShown || finePointer) return;
    if (!window.matchMedia?.('(orientation: portrait) and (max-width: 640px)').matches) return;
    rotateHintShown = true;
    say(`${ICON.rotate}<span>Turn sideways for a wider view</span>`, 5200);
  }

  // ---- app state ---------------------------------------------------------------------------------
  function syncState(s) {
    root.dataset.state = s;
    show(title, s === 'title');
    show(end, s === 'ended');
    show(paused, s === 'riding' && app.paused);
    if (s !== 'riding') { setIdle(false); clearTimeout(idleTimer); showCaption(null); }
    if (s === 'riding') { lastSpeed = lastSecs = lastP = -1; wake(FIRST_HIDE_AFTER); setTimeout(maybeRotateHint, 6500); }
    if (s === 'ended' && app.paused) app.setPaused(false);
    if (s !== 'riding' && s !== 'title') setPanel(false);
    syncCamRows();
  }

  // ============================================================================================
  // Events
  // ============================================================================================
  root.addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.cam) { setCamera(b.dataset.cam); wake(); return; }
    if (b.dataset.q) { chooseQuality(b.dataset.q); return; }
    if (b.dataset.dest) { chooseRoute(b.dataset.dest); return; }
    switch (b.dataset.act) {
      case 'begin': begin(); break;
      case 'replay': replay(); break;
      case 'pause': togglePause(); break;
      case 'sound': app.setMuted(!app.muted); break;
      case 'music': toggleMusic(); break;
      case 'radio': audio()?.setRadio?.(!audio().radioOn); syncMusic(); break;
      case 'fullscreen': toggleFullscreen(); break;
      case 'settings': setPanel(!panelOpen); break;
      case 'bars': setBars(!bars); break;
      case 'reload': reload(); break;
      default: break;
    }
    if (app.state === 'riding') wake();
  });

  // Reveal on any interaction; a clean tap on the picture while the HUD is showing hides it again.
  let down = null;
  window.addEventListener('pointerdown', (e) => {
    const onPicture = e.target === ctx.canvas;
    if (panelOpen && !panel.contains(e.target) && !settingsBtn.contains(e.target)) setPanel(false);
    down = { x: e.clientX, y: e.clientY, t: performance.now(), wasIdle: idle, onPicture };
    if (app.state === 'riding') wake();
  }, { passive: true });
  window.addEventListener('pointerup', (e) => {
    const d = down; down = null;
    if (!d || !d.onPicture || d.wasIdle || app.state !== 'riding' || app.paused || panelOpen) return;
    if (e.pointerType === 'mouse') return; // with a mouse the HUD follows movement instead
    if (performance.now() - d.t < 350 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10) { clearTimeout(idleTimer); setIdle(true); }
  }, { passive: true });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && idle && app.state === 'riding') wake();
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (app.state === 'riding') wake();
    const k = e.key;
    if (k === 'Escape') { if (panelOpen) { setPanel(false, true); e.preventDefault(); } return; }
    if (k === ' ' || k === 'Spacebar') {
      if (e.target?.closest?.('button, a, input, select, textarea')) return; // let the focused control handle it
      e.preventDefault();
      if (e.repeat) return;
      if (app.state === 'title') begin(); else if (app.state === 'riding') togglePause(); else if (app.state === 'ended') replay();
      return;
    }
    if (e.repeat) return;
    if (k >= '1' && k <= '9') { const m = modes[Number(k) - 1]; if (m) setCamera(m.id); return; }
    const c = k.length === 1 ? k.toLowerCase() : '';
    if (c === 'm') app.setMuted(!app.muted);
    else if (c === 'f') toggleFullscreen();
    else if (c === 'l') setBars(!bars);
    else if (c === 'n') toggleMusic();
  });

  app.on('state', syncState);
  app.on('camera', (id) => syncCamera(director()?.mode ?? id));
  app.on('muted', syncSound);
  app.on('paused', syncPaused);
  app.on('quality', (tier) => { choice = TIERS.includes(tier) ? tier : 'auto'; syncQuality(); });

  // ---- captions ----------------------------------------------------------------------------------
  // Places along the line (world.chapters, Léman only): a small location title as the train enters each stretch,
  // "km 11,5 / Morges". The first and last chapters are the two stations, which have their own captions.
  const places = [];
  try {
    const chapters = world?.chapters || [], track = world?.track, ride = ctx.ride;
    if (chapters.length > 2 && track?.sAtZ && ride?.stateAt) {
      const probe = {}, departAt = CONFIG?.ride?.departAt ?? 3;
      const cutTimes = (director()?.cuts || []).map((k) => k && k[0]).filter(Number.isFinite);
      const timeAtZ = (z) => {
        const sT = track.sAtZ(z);
        let a = departAt, b = arriveAt;
        for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (ride.stateAt(m, probe).s < sT) a = m; else b = m; }
        return (a + b) / 2;
      };
      for (let i = 1; i < chapters.length - 1; i++) {
        const c = chapters[i];
        if (!c || !c.name || !Number.isFinite(c.z0)) continue;
        // a title never straddles a cut of the edit: it comes up just after the nearest one and is gone before the next
        let t0 = timeAtZ(c.z0) + 0.25;
        for (const k of cutTimes) if (Math.abs(k - t0) < 1.5) t0 = k + 0.35;
        let t1 = t0 + 3.8;
        for (const k of cutTimes) if (k > t0 + 1 && k > t1 - 1.0 && k < t1 + 0.4) t1 = k - 0.3;
        places.push({ key: `place${i}`, t0, t1, name: c.name, kicker: Number.isFinite(c.km) ? kmLabel(c.km) : '' });
      }
      for (let i = 0; i < places.length; i++) {
        const p = places[i], next = places[i + 1];
        if (next) p.t1 = Math.min(p.t1, next.t0 - 1.1);            // let one title fade before the next
      }
      for (let i = places.length - 1; i >= 0; i--) { const p = places[i]; if (p.t0 < 8 || p.t1 > 52.4 || p.t1 - p.t0 < 1.6) places.splice(i, 1); }
    }
  } catch (err) { console.warn('[ui] place captions unavailable', err); places.length = 0; }

  let captionKey = null;
  function showCaption(key) {
    if (key === captionKey) return;
    captionKey = key;
    if (key === 'depart') { captionKicker.textContent = 'Departing'; captionName.textContent = stationA; }
    else if (key === 'arrive') { captionKicker.textContent = 'Arriving at'; captionName.textContent = stationB; }
    else if (key) { const p = places.find((x) => x.key === key); if (p) { captionKicker.textContent = p.kicker; captionName.textContent = p.name; } }
    if (key) on(caption, 'bl-caption--place', key !== 'depart' && key !== 'arrive');   // (kept while fading out)
    show(caption, !!key);
  }

  // ---- initial sync ----------------------------------------------------------------------------------
  syncSound(); syncMusic(); syncPaused(); syncFullscreen(); syncQuality(); setBars(false);
  syncCamera(director()?.mode ?? modes[0]?.id ?? null);
  syncState(app.state);

  ctx.shared.ui = {
    root,
    /** Reveal the ride HUD (it hides again by itself). */
    wake: () => { if (app.state === 'riding') wake(); },
    /** Show a short, non-blocking message. */
    toast: (text, ms) => say(esc(text), ms),
    setLetterbox: setBars,
    get letterbox() { return bars; },
    /** Place captions of this ride: [{ key, t0, t1, name, kicker }] (empty on the coast). */
    places,
  };

  // ============================================================================================
  // Per-frame: only touches the DOM when a displayed value actually changes.
  // ============================================================================================
  let lastSpeed = -1, lastSecs = -1, lastP = -1;
  return {
    update(frame) {
      if (frame.state !== 'riding') return;
      frames++;
      const r = frame.ride;
      const t = frame.time;

      const kmh = Math.round(r.speed * 3.6);
      if (kmh !== lastSpeed) { lastSpeed = kmh; speedEl.textContent = kmh; }

      const secs = Math.max(0, Math.ceil(arriveAt - Math.max(0, t)));
      if (secs !== lastSecs) {
        lastSecs = secs;
        timeEl.textContent = secs > 0 ? `${(secs / 60) | 0}:${secs % 60 < 10 ? '0' : ''}${secs % 60}` : 'Arrived';
        on(lineEl, 'is-arrived', secs === 0);
      }

      const p = Math.round(Math.min(1, Math.max(0, r.progress)) * 2000) / 2000;
      if (p !== lastP) {
        lastP = p;
        fillEl.style.transform = `scaleX(${p})`;
        runnerEl.style.transform = `translateX(${p * 100}%)`;
      }

      let cap = t > 0.8 && t < 7 ? 'depart' : t > 53.5 && t < 62.5 ? 'arrive' : null;
      if (!cap) for (let i = 0; i < places.length; i++) { const pl = places[i]; if (t >= pl.t0 && t < pl.t1) { cap = pl.key; break; } }
      showCaption(cap);

      const mode = ctx.shared.director?.mode;
      if (mode && mode !== shownCam) syncCamera(mode);
    },
  };
}
