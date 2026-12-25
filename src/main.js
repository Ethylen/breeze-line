// Breeze Line - application shell.
// Creates the renderer, the shared context, loads the modules, runs the ride clock and the frame loop.
import * as THREE from 'three';
import { CONFIG, QUALITY, pickQuality, fitFov } from './core/config.js';
import { ROUTE, ROUTE_ID, ROUTES, switchRoute } from './core/route.js';
import { world } from './core/world.js';
import { ride } from './core/ride.js';
import { TRAIN } from './core/trainspec.js';
import { GLSL } from './core/shaderlib.js';
import { installAtmosphere } from './core/atmosphere.js';
import { bakeHeightField } from './core/heightfield.js';
import { initLoader } from './ui/loader.js';

// Order matters: later modules may read what earlier ones published on ctx.shared.
const MODULE_ORDER = ['sky', 'terrain', 'ocean', 'track', 'station', 'train', 'interior', 'vegetation', 'props', 'post', 'audio', 'director', 'ui'];

const params = new URLSearchParams(location.search);
const num = (k, d) => (params.has(k) && !Number.isNaN(parseFloat(params.get(k))) ? parseFloat(params.get(k)) : d);
const vec = (k) => (params.has(k) ? params.get(k).split(',').map(Number) : null);
const DEBUG = {
  still: params.has('t'),                       // freeze at a ride time and render a still
  t: num('t', 0),
  cam: params.get('cam'),                       // camera mode name
  campos: vec('campos'), look: vec('look'), fov: num('fov', 0),
  only: params.get('modules') ? params.get('modules').split(',') : null,
  skip: params.get('skip') ? params.get('skip').split(',') : [],
  autostart: params.has('autostart'),
  startAt: num('start', 0),                     // with autostart: begin the ride clock at this time
  nopost: params.has('nopost'),
  hud: params.has('hud'),
  w: num('w', 0), h: num('h', 0),
};

// ---- tiny event emitter ---------------------------------------------------------------------
function emitter() {
  const map = new Map();
  return {
    on(evt, fn) { if (!map.has(evt)) map.set(evt, new Set()); map.get(evt).add(fn); return () => map.get(evt).delete(fn); },
    emit(evt, ...args) { const s = map.get(evt); if (s) for (const fn of [...s]) { try { fn(...args); } catch (e) { console.error(`[app] listener for "${evt}" failed`, e); } } },
  };
}

async function boot() {
  document.documentElement.dataset.route = ROUTE_ID;
  const container = document.getElementById('app');
  const canvas = document.getElementById('view');
  let storedQ = null;
  try { storedQ = localStorage.getItem('bl.quality'); } catch { /* storage may be unavailable */ }
  const quality = pickQuality(params.get('q') || storedQ);

  installAtmosphere();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !!quality.antialias || !quality.post,
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
    preserveDrawingBuffer: DEBUG.still,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = { ACES: THREE.ACESFilmicToneMapping, AgX: THREE.AgXToneMapping, Neutral: THREE.NeutralToneMapping }[CONFIG.post.toneMapping] || THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = CONFIG.post.exposure;
  renderer.shadowMap.enabled = !!quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, 1e-4); // switches on the shared aerial perspective (see core/atmosphere.js)
  scene.background = new THREE.Color(0x0a1020);

  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 14000);
  camera.position.set(-40, 14, -30);
  camera.userData.baseFov = 50; // directors set this (designed for 16:9); the shell adapts it to the screen
  scene.add(camera);

  const events = emitter();
  const app = {
    state: 'loading',         // 'loading' | 'title' | 'riding' | 'ended'
    muted: false,
    on: events.on, emit: events.emit,
    /** Begin the ride (call from a user gesture so audio can start). */
    start() { if (app.state === 'riding') return; rideClock = firstStart ? DEBUG.startAt : 0; firstStart = false; setState('riding'); },
    replay() { rideClock = 0; setState('riding'); },
    seek(t) { rideClock = Math.max(TITLE_TIME, Math.min(CONFIG.ride.endAt, +t || 0)); },
    /** Back to the title/attract state. */
    reset() { rideClock = TITLE_TIME; setState('title'); },
    setMuted(m) { app.muted = !!m; events.emit('muted', app.muted); },
    paused: false,
    setPaused(p) { app.paused = !!p; events.emit('paused', app.paused); },
    /** Remember a quality tier ('low'|'medium'|'high'|'ultra'|null = auto) for the next load. */
    setQuality(tier) { try { if (tier) localStorage.setItem('bl.quality', tier); else localStorage.removeItem('bl.quality'); } catch { /* ignore */ } events.emit('quality', tier); },
    setCamera(mode) { ctx.shared.director?.setMode?.(mode); events.emit('camera', mode); },
    get rideTime() { return rideClock; },
    get duration() { return CONFIG.ride.endAt; },
    setLoading(progress, label) { events.emit('loading', progress, label); },
    /** The ride that is loaded, and the others on offer. setRoute stores the choice and reloads the page on it. */
    route: ROUTE, routes: ROUTES,
    setRoute(id) { switchRoute(id); },
    quality,
  };
  const TITLE_TIME = -1; // ride time shown while waiting on the title screen (train at the platform, doors open)
  let rideClock = TITLE_TIME;
  let firstStart = true;
  function setState(s) { if (app.state === s) return; app.state = s; events.emit('state', s); }

  const uniforms = {
    uTime: { value: 0 },          // seconds, continuous (waves, wind, clouds)
    uRideTime: { value: 0 },
    uTrainSpeed: { value: 0 },    // m/s
    uResolution: { value: new THREE.Vector2(1, 1) },
  };

  const ctx = {
    THREE, renderer, scene, camera, canvas, container,
    world, ride, TRAIN, CONFIG, QUALITY, quality, GLSL,
    route: ROUTE, routeId: ROUTE_ID,
    uniforms, shared: {}, app, params, debug: DEBUG,
    rideState: ride.stateAt(TITLE_TIME, {}),
    modules: {},
  };

  // ---- sizing ----------------------------------------------------------------------------
  let renderScale = quality.renderScale;
  const size = new THREE.Vector2();
  function resize() {
    const w = DEBUG.w || container.clientWidth || window.innerWidth;
    const h = DEBUG.h || container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio) * renderScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = fitFov(camera.userData.baseFov, camera.aspect);
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(size);
    uniforms.uResolution.value.copy(size);
    ctx.shared.post?.setSize?.(w, h, dpr);
    events.emit('resize', w, h, dpr);
  }
  ctx.resize = resize;
  window.addEventListener('resize', resize);
  resize();

  initLoader(app, ROUTE);
  app.setLoading(0, 'terrain data');
  await new Promise((r) => setTimeout(r, 0));
  ctx.shared.heightField = await bakeHeightField(quality, (p) => app.setLoading(p * 0.12, 'terrain data'));

  // ---- modules ---------------------------------------------------------------------------
  const wanted = MODULE_ORDER.filter((n) => (!DEBUG.only || DEBUG.only.includes(n)) && !DEBUG.skip.includes(n) && !(n === 'post' && (DEBUG.nopost || !quality.post)));
  const active = [];
  const failed = [];
  for (let i = 0; i < wanted.length; i++) {
    const name = wanted[i];
    app.setLoading(0.12 + 0.88 * (i / wanted.length), name);
    try {
      const mod = await import(`./modules/${name}.js`);
      const inst = (await mod.create(ctx)) || {};
      ctx.modules[name] = inst;
      active.push({ name, inst });
    } catch (err) {
      failed.push(name);
      console.error(`[module:${name}] failed to load`, err);
    }
    // yield so the loading screen can paint
    await new Promise((r) => setTimeout(r, 0));
  }
  app.setLoading(1, 'ready');

  // Fallbacks so a partial build is still viewable
  if (!ctx.modules.sky) {
    scene.add(new THREE.HemisphereLight(CONFIG.ambient.sky, CONFIG.ambient.ground, CONFIG.ambient.intensity * 2));
    const sun = new THREE.DirectionalLight(CONFIG.sun.color, CONFIG.sun.intensity);
    sun.position.copy(CONFIG.sun.dir).multiplyScalar(100);
    scene.add(sun);
    scene.background = new THREE.Color(0.5, 0.42, 0.45);
  }

  resize();

  // ---- frame ---------------------------------------------------------------------------------
  const frame = { time: TITLE_TIME, dt: 1 / 60, elapsed: 0, ride: ctx.rideState, camera, state: app.state, index: 0 };
  let lastNow = performance.now();
  let elapsed = 0;
  const _look = new THREE.Vector3();

  function step(dt) {
    elapsed += dt;
    if (app.state === 'riding' && !app.paused) {
      rideClock += dt;
      if (rideClock >= CONFIG.ride.endAt) { rideClock = CONFIG.ride.endAt; setState('ended'); }
    }
    ride.stateAt(rideClock, ctx.rideState);
    frame.time = rideClock; frame.dt = dt; frame.elapsed = elapsed; frame.state = app.state; frame.index++;
    uniforms.uTime.value = elapsed;
    uniforms.uRideTime.value = rideClock;
    uniforms.uTrainSpeed.value = ctx.rideState.speed;

    for (let i = 0; i < active.length; i++) {
      const m = active[i];
      if (m.inst.update) {
        try { m.inst.update(frame); } catch (err) {
          if (!m.errored) { m.errored = true; console.error(`[module:${m.name}] update failed`, err); }
        }
      }
    }
    // debug camera override
    if (DEBUG.campos) {
      camera.position.fromArray(DEBUG.campos);
      if (DEBUG.look) camera.lookAt(_look.fromArray(DEBUG.look));
      if (DEBUG.fov) camera.userData.baseFov = DEBUG.fov;
    }
    const fov = fitFov(camera.userData.baseFov, camera.aspect);
    if (Math.abs(fov - camera.fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }

  function render() {
    renderer.info.reset();
    const post = ctx.shared.post;
    if (post && post.render && !post.disabled) post.render(frame);
    else renderer.render(scene, camera);
  }

  // ---- adaptive resolution -----------------------------------------------------------------
  let acc = 0, frames = 0, slowFor = 0, fastFor = 0;
  function adapt(dt) {
    acc += dt; frames++;
    if (acc < 1) return;
    const fps = frames / acc; acc = 0; frames = 0;
    ctx.fps = fps;
    if (fps < 38) { slowFor++; fastFor = 0; } else if (fps > 56) { fastFor++; slowFor = 0; } else { slowFor = 0; fastFor = 0; }
    if (slowFor >= 2 && renderScale > 0.55) { renderScale = Math.max(0.55, renderScale - 0.12); slowFor = 0; resize(); }
    else if (fastFor >= 5 && renderScale < quality.renderScale) { renderScale = Math.min(quality.renderScale, renderScale + 0.08); fastFor = 0; resize(); }
  }

  function loop() {
    requestAnimationFrame(loop);
    const now = performance.now();
    const dt = Math.min((now - lastNow) / 1000, 0.1);
    lastNow = now;
    step(dt);
    render();
    adapt(dt);
  }

  // ---- debug / test harness ------------------------------------------------------------------
  window.__bl = {
    ctx, failed,
    /** Deterministically render ride time t. Returns renderer stats. */
    renderAt(t, opts = {}) {
      if (opts.cam) ctx.shared.director?.setMode?.(opts.cam, { instant: true });
      if (opts.campos) { DEBUG.campos = opts.campos; DEBUG.look = opts.look || null; DEBUG.fov = opts.fov || 0; }
      rideClock = t;
      elapsed = 40 + t - 1 / 30;
      if (t >= 0 && app.state !== 'riding') setState(t >= CONFIG.ride.endAt ? 'ended' : 'riding');
      // two settle steps with the clock pinned at t
      for (let i = 0; i < 2; i++) { rideClock = app.state === 'riding' && !app.paused ? t - 1 / 60 : t; step(1 / 60); }
      render();
      const info = renderer.info;
      return { t, calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0, failed };
    },
    info() { const i = renderer.info; return { calls: i.render.calls, triangles: i.render.triangles, fps: ctx.fps, renderScale, quality: quality.tier, failed }; },
  };

  if (DEBUG.still) {
    document.documentElement.classList.add('bl-still');
    if (DEBUG.cam) ctx.shared.director?.setMode?.(DEBUG.cam, { instant: true });
    window.__bl.renderAt(DEBUG.t);
    window.__bl.ready = true;
    return;
  }

  setState('title');
  if (DEBUG.cam) ctx.shared.director?.setMode?.(DEBUG.cam, { instant: true });
  if (DEBUG.autostart) app.start();
  window.__bl.ready = true;
  loop();
}

boot().catch((err) => {
  console.error('[boot] fatal', err);
  const el = document.getElementById('fatal');
  if (el) { el.hidden = false; el.textContent = 'Could not start the 3D scene: ' + (err && err.message ? err.message : err); }
});
