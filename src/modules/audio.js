// Audio: the complete procedural soundscape of the ride (Web Audio API, no audio files).
//
//   audio/samples.js      pre-rendered material: noise beds, impulse response, one-shots (load time)
//   audio/dsp.js          the small offline DSP toolbox used by samples.js
//   audio/engine.js       master chain, inside/outside perspective buses, ride-time event timeline
//   audio/environment.js  surf (or lake lapping), wind, foliage, gulls, crickets, chapel bell
//   audio/trainsound.js   hum, HVAC, doors, horn, traction, rolling, rail joints, viaduct, masts, brakes
//   audio/music.js        the quiet generative pad + plucked notes
//   audio/radio.js        optional music from YouTube (Lofi Girl) in its own visible player
//   audio/listener.js     camera + ride state -> what the microphone should hear
//
// Publishes ctx.shared.audio = { resume(), setMuted(bool), setMusic(bool), setRadio(bool), levels, setLevel(kind, 0..1), context, musicOn, muted }.
// The AudioContext is created inside the app's 'gesture' event (first click), never earlier.
// Nothing here may throw: without Web Audio (or in still/debug mode) the module is a silent no-op.
import { renderSamples, toAudioBuffer } from './audio/samples.js';
import { createEngine } from './audio/engine.js';
import { createListener } from './audio/listener.js';
import { createRadio } from './audio/radio.js';

const MIX_STORE = 'bl.mix';
const CONTROL_INTERVAL = 0.022;   // s; parameters are steered at most ~45 times a second

export async function create(ctx) {
  const { app, CONFIG, TRAIN, world, ride } = ctx;
  let ac = null, engine = null, listener = null, samples = null;
  let radio = null;
  // the Léman route: lake lapping instead of surf, welded rail, the three-note station jingle
  const lake = (ctx.route?.water ?? CONFIG.route?.water) === 'lake';
  // mixer: slider positions 0..1, remembered on this device
  const levels = { effects: CONFIG.audio.effects, music: CONFIG.audio.music };
  try {
    const saved = JSON.parse(localStorage.getItem(MIX_STORE) || '{}');
    for (const k of Object.keys(levels)) if (saved?.[k] >= 0 && saved[k] <= 1) levels[k] = +saved[k];
  } catch { /* storage may be unavailable */ }
  // the built-in music is quiet by nature: its composed level (gain 1) sits at the default slider position
  const syncLevels = () => {
    if (engine) engine.setLevels({ effects: levels.effects, music: levels.music / CONFIG.audio.music });
    if (radio) radio.setVolume(Math.round(levels.music * 100));
  };
  let wanted = false;             // the user has started the experience (a gesture happened)
  let muted = !!app.muted, music = true, broken = false, suspendTimer = 0;

  const api = {
    context: null,
    get muted() { return muted; },
    get musicOn() { return music; },
    /** Start or resume audio. Call from a user gesture (the shell's 'gesture' event does). */
    resume() { wanted = true; wake(); syncRadio(); },
    get radioLabel() { return radio ? radio.label : ''; },
    get radioOn() { return !!radio && radio.on; },
    get levels() { return { ...levels }; },
    /** Mixer: kind 'effects' (train, sea, wind, station) or 'music' (radio and built-in), v 0..1. */
    setLevel(kind, v) {
      if (!(kind in levels) || !Number.isFinite(+v)) return;
      levels[kind] = Math.min(1, Math.max(0, +v));
      syncLevels();
      try { localStorage.setItem(MIX_STORE, JSON.stringify(levels)); } catch { /* ignore */ }
    },
    /** Music source: the YouTube radio (true) or the built-in generative music (false). */
    setRadio(on) { if (radio) { radio.setOn(on); syncRadio(); } },
    setMuted(m) {
      muted = !!m;
      syncRadio();
      if (!muted) wake();
      else if (engine) { engine.setMuted(true); suspendSoon(700); }
    },
    setMusic(on) { music = !!on; syncRadio(); },
  };
  ctx.shared.audio = api;

  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (ctx.debug.still || !AC) return {};

  // the built-in music plays until the radio is really heard, and again if the radio fails
  function syncMusic() { if (engine) engine.setMusic(music && !(radio && radio.on && radio.playing)); }
  function syncRadio() {
    if (radio) radio.update({ active: wanted && music && !document.hidden, muted });
    syncMusic();
  }
  if (CONFIG.music?.youtubeId) radio = createRadio({ ...CONFIG.music, volume: Math.round(levels.music * 100), onChange: syncMusic, say: (text, ms) => ctx.shared.ui?.toast?.(text, ms) });

  // an unavailable audio stack is not an error (info); a failure of our own code is worth a warning
  const fail = (what, err, bug) => { if (!broken) console[bug ? 'warn' : 'info'](`[audio] ${what}; continuing without sound`, err); broken = true; };

  try {
    samples = await renderSamples({
      seed: CONFIG.seed,
      doorTravel: CONFIG.ride.doorsCloseEnd - CONFIG.ride.doorsCloseStart,
      doorOpenTravel: CONFIG.ride.doorsOpenEnd - CONFIG.ride.doorsOpenStart,
      lowTier: ctx.quality.level === 0,
      lake,
    }, () => new Promise((r) => setTimeout(r, 0)));
    // hand the data to AudioBuffers now (possible without a context), so the first click stays light
    try { for (const k of Object.keys(samples)) samples[k] = Array.isArray(samples[k]) ? samples[k].map((x) => toAudioBuffer(x)) : toAudioBuffer(samples[k]); }
    catch { /* old browser: the engine converts them when the context exists */ }
    listener = createListener({ world, TRAIN, ride, shared: ctx.shared });
  } catch (err) { fail('could not prepare the sounds', err, true); return {}; }

  function build() {
    try {
      ac = new AC({ latencyHint: 'interactive' });
      engine = createEngine(ac, samples, {
        TRAIN, world, CONFIG, ride, seed: CONFIG.seed, lowTier: ctx.quality.level === 0, lake,
        masts: ctx.shared.track && ctx.shared.track.masts,
        deferReverb: true,
      });
      syncLevels();
      syncMusic();
      api.context = ac;
      api.engine = engine;      // for the test harness
    } catch (err) { fail('Web Audio is not available', err); ac = engine = null; }
  }

  /** Bring the sound up if the user wants it: build on first use, resume the context, fade in. */
  function wake() {
    if (!wanted || muted || broken || document.hidden) return;
    clearTimeout(suspendTimer);
    if (!engine) build();
    if (!engine) return;
    try {
      if (ac.state !== 'running') { const p = ac.resume(); if (p && p.catch) p.catch(() => {}); }
      if (!engine.start()) engine.setMuted(false);     // first start: quick fade-in; later: un-mute / un-duck
    } catch (err) { fail('could not start', err); }
  }
  /** After a fade-out, park the context so a muted or hidden page costs nothing. */
  function suspendSoon(ms) {
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => {
      if (ac && ac.state === 'running' && (muted || document.hidden)) { const p = ac.suspend(); if (p && p.catch) p.catch(() => {}); }
    }, ms);
  }

  app.on('gesture', () => api.resume());
  app.on('muted', (m) => api.setMuted(m));
  document.addEventListener('visibilitychange', () => {
    syncRadio();
    if (!engine) return;
    if (document.hidden) { engine.duck(true); suspendSoon(300); } else wake();
  });
  // a context interrupted by the system (phone call, audio route change) resumes on the next touch
  window.addEventListener('pointerdown', () => { if (ac && ac.state !== 'running') wake(); }, { passive: true });

  const tick = { time: 0, dt: 0, elapsed: 0, ride: null, camera: null, state: 'title' };
  let acc = 1;
  return {
    update(frame) {
      if (!engine || broken) return;
      acc += frame.dt;
      if (acc < CONTROL_INTERVAL || ac.state !== 'running') return;
      tick.time = frame.time; tick.dt = Math.min(acc, 0.25); tick.elapsed = frame.elapsed;
      tick.ride = frame.ride; tick.camera = frame.camera; tick.state = frame.state;
      acc = 0;
      try { engine.update(listener.compute(tick, ctx.shared.director, app.paused)); }
      catch (err) { fail('update failed', err, true); }
    },
  };
}
