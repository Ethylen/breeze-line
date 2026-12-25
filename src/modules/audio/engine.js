// The live Web Audio graph: master chain, perspective buses and the three sound families
// (environment, train, music).  Works on any BaseAudioContext, so the test harness can render the
// whole ride through an OfflineAudioContext with exactly the code that runs in the page.
//
// Signal flow:
//
//   environment layers ─► bus.env ─► window low-pass ─┐
//   train layers ─► bus.intDirect ───────────┐         │
//               ─► bus.intMuffled ─► cabin LP ┴► inside ┤
//               ─► bus.ext ─► air LP ─► pan ─► distance ┼► master ─► compressor ─► soft clip ─► fade ─► out
//   rail joints ─► per-bogie gain + pan ─► bus.extOut ──┤
//   music ─► bus.music ─────────────────────────────────┤
//   sends ─► bus.reverb ─► convolver ───────────────────┘
//
// Continuous sounds are long-lived nodes whose parameters are steered ~30 times a second with
// setTargetAtTime; only short events (rail joints, plucks, gulls, door and chime samples) create a
// buffer source each.
import { makeRng } from '../../core/noise.js';
import { buildEnvironment } from './environment.js';
import { buildTrain } from './trainsound.js';
import { buildMusic } from './music.js';
import { makeImpulseResponse, toAudioBuffer, PLUCK_BASES } from './samples.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function softClipCurve() {
  // transparent below 0.7, then bends over and never exceeds ~0.91: the last line of defence
  const n = 2049, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    c[i] = Math.sign(x) * (a <= 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
  }
  return c;
}

/** deps: { TRAIN, world, CONFIG, ride, masts, lowTier, seed, deferReverb } */
export function createEngine(ac, samples, deps) {
  const rng = makeRng((deps.seed || 1) ^ 0xa0d10);
  deps = { ...deps, pluckBases: PLUCK_BASES };
  const stats = { nodes: 0, oneShots: 0 };

  // ---- node helpers ---------------------------------------------------------------------------
  const count = (n) => { stats.nodes++; return n; };
  const g = {
    gain(v = 1) { const n = count(ac.createGain()); n.gain.value = v; return n; },
    filter(type, freq, q = 0.707, gainDb = 0) {
      const n = count(ac.createBiquadFilter());
      n.type = type; n.frequency.value = freq; n.Q.value = q; n.gain.value = gainDb;
      return n;
    },
    pan(p = 0) { const n = count(ac.createStereoPanner()); n.pan.value = p; return n; },
    osc(type, freq) {
      const n = count(ac.createOscillator());
      if (typeof type === 'string') n.type = type; else n.setPeriodicWave(type);
      n.frequency.value = freq; n.start();
      return n;
    },
    /** imag[k] = amplitude of harmonic k (k >= 1) */
    wave(harmonics) {
      const im = new Float32Array(harmonics.length + 1), re = new Float32Array(harmonics.length + 1);
      harmonics.forEach((a, i) => { im[i + 1] = a; });
      return ac.createPeriodicWave(re, im);
    },
    loop(buffer, rate = 1, offset = 0) {
      const n = count(ac.createBufferSource());
      n.buffer = buffer; n.loop = true; n.playbackRate.value = rate; n.start(0, offset % buffer.duration);
      return n;
    },
    /** connect a -> b -> c ..., returns the last node */
    chain(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; },
  };

  // Steer a parameter towards a value (click-free); skips the call when nothing changed.
  const lastSet = new Map();
  function set(param, value, tau = 0.08) {
    if (!Number.isFinite(value)) return;
    const prev = lastSet.get(param);
    if (prev !== undefined && Math.abs(value - prev) <= 1e-5 + Math.abs(prev) * 0.004) return;
    lastSet.set(param, value);
    param.setTargetAtTime(value, ac.currentTime, tau);
  }

  // ---- buffers --------------------------------------------------------------------------------
  const buf = {};
  for (const k of Object.keys(samples)) buf[k] = Array.isArray(samples[k]) ? samples[k].map((s) => toAudioBuffer(s, ac)) : toAudioBuffer(samples[k], ac);

  // ---- master ---------------------------------------------------------------------------------
  const master = g.gain(1);
  const comp = count(ac.createDynamicsCompressor());
  // a limiter more than a compressor: it leaves the rail joints their punch and only catches the loud moments
  comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = 0.004; comp.release.value = 0.18;
  const makeup = g.gain(0.8);
  const clip = count(ac.createWaveShaper());
  clip.curve = softClipCurve();
  const fade = g.gain(0);
  g.chain(master, comp, makeup, clip, fade, ac.destination);

  // everything except the music passes through here: the "Sounds" slider
  const effects = g.gain(1);
  effects.connect(master);

  // ---- perspective buses ------------------------------------------------------------------------
  const bus = {
    env: g.gain(1), intDirect: g.gain(1), intMuffled: g.gain(1), ext: g.gain(1), extOut: g.gain(1),
    music: g.gain(1), reverb: g.gain(1), musicReverb: g.gain(1),
  };
  const envLP = g.filter('lowpass', 18000, 0.5), envOut = g.gain(1);
  g.chain(bus.env, envLP, envOut, effects);
  const cabinLP = g.filter('lowpass', 1400, 0.6), intOut = g.gain(0);
  g.chain(bus.intMuffled, cabinLP, intOut, effects);
  bus.intDirect.connect(intOut);
  const airLP = g.filter('lowpass', 16000, 0.5), extPan = g.pan(0), extDist = g.gain(0);
  g.chain(bus.ext, airLP, extPan, extDist, bus.extOut, effects);
  bus.music.connect(master);
  if (!deps.lowTier) {
    try {
      // A convolver only accepts an impulse response at the context's own sample rate, which is not
      // known before the context exists: it is rendered here (live: a moment after the click).
      const conv = count(ac.createConvolver());
      const load = () => { try { conv.buffer = toAudioBuffer(makeImpulseResponse(deps.seed, 2.3, ac.sampleRate), ac); } catch { /* stays dry */ } };
      if (deps.deferReverb) setTimeout(load, 60); else load();
      g.chain(bus.reverb, conv, g.gain(0.55), master);          // the sends carry the slider levels
      bus.musicReverb.connect(conv);
    } catch { /* no reverb then */ }
  }

  // ---- layers: every sound family ends in a "trim" node the tests can solo / mute ---------------
  const layers = {};
  function layer(name, dest) {
    const n = g.gain(1);
    (layers[name] || (layers[name] = [])).push(n);
    if (dest) n.connect(dest);
    return n;
  }
  /** Train layer with a fixed inside / outside balance. intPath: 'direct' | 'muffled' */
  function trainLayer(name, intPath, intLevel, extLevel) {
    const n = layer(name);
    if (intLevel > 0) g.chain(n, g.gain(intLevel), intPath === 'direct' ? bus.intDirect : bus.intMuffled);
    if (extLevel > 0) g.chain(n, g.gain(extLevel), bus.ext);
    return n;
  }

  // shared noise beds and random control curves (looped, started at different offsets)
  const src = {
    whiteA: g.loop(buf.white, 1, 0), whiteB: g.loop(buf.white, 1, 1.63),
    pinkA: g.loop(buf.pink, 1, 0), pinkB: g.loop(buf.pink, 1, 3.37),
    brownA: g.loop(buf.brown, 1, 0), brownB: g.loop(buf.brown, 1, 2.91),
    lfoSlow: g.loop(buf.lfo, 0.055, 0), lfoSlow2: g.loop(buf.lfo, 0.09, 6.1), lfoFast: g.loop(buf.lfo, 2.6, 3.3),
  };
  /** Wobble an AudioParam with one of the random curves: value = base + depth * (curve - 0.5). */
  function wobble(param, lfo, depth) { g.chain(lfo, g.gain(depth), param); param.value -= depth * 0.5; }

  /** Fire a one-shot sample. opts: { when, gain, rate, pan, reverb } */
  function play(buffer, dest, opts = {}) {
    const s = ac.createBufferSource();
    s.buffer = buffer;
    if (opts.rate) s.playbackRate.value = opts.rate;
    let out = s;
    if (opts.gain !== undefined && opts.gain !== 1) { const n = ac.createGain(); n.gain.value = opts.gain; out.connect(n); out = n; }
    if (opts.pan) { const n = ac.createStereoPanner(); n.pan.value = opts.pan; out.connect(n); out = n; }
    out.connect(dest);
    if (opts.reverb) { const n = ac.createGain(); n.gain.value = opts.reverb; out.connect(n); n.connect(bus.reverb); }
    s.start(Math.max(ac.currentTime, opts.when || 0));
    stats.oneShots++;
    return s;
  }

  const E = { ac, g, set, buf, bus, src, layer, trainLayer, wobble, play, rng, deps, stats, timeline: [] };
  const env = buildEnvironment(E);
  const train = buildTrain(E);
  const music = buildMusic(E);
  E.timeline.sort((a, b) => a.t - b.t);

  // ---- ride-time events ---------------------------------------------------------------------------
  let lastT = null, cursor = 0;
  function runTimeline(L, now) {
    const t = L.t;
    if (lastT === null || t < lastT - 1e-3 || t - lastT > 1.5) {   // first frame, replay or a seek
      cursor = 0;
      while (cursor < E.timeline.length && E.timeline[cursor].t < t) cursor++;
      music.seek(t, now); train.seek(L);
    }
    while (cursor < E.timeline.length && E.timeline[cursor].t <= t) E.timeline[cursor++].fn(now + 0.01, L);
    lastT = t;
  }

  let muted = false, started = false;

  return {
    ac, layers, stats, master, output: fade, buses: bus,

    /** L: listener state (see listener.js). Call every frame; cheap. */
    update(L) {
      const now = ac.currentTime, inside = L.inside;
      // inside, the world is heard through glass - unless the doors stand open at the platform
      const open = L.doors || 0;
      set(envLP.frequency, inside ? 780 + 2600 * open : 18000, 0.07);
      set(envOut.gain, inside ? 0.42 + 0.38 * open : 1, 0.07);
      set(intOut.gain, inside ? 1 : 0, 0.07);
      set(bus.extOut.gain, inside ? 0 : 1, 0.07);
      set(extDist.gain, 1.15 / Math.sqrt(1 + (L.trainDist / 7) ** 2), 0.09);
      set(airLP.frequency, 17000 / (1 + L.trainDist / 70), 0.1);
      set(extPan.pan, clamp(L.trainPan, -1, 1), 0.09);
      runTimeline(L, now);
      env.update(L, now);
      train.update(L, now);
      music.update(L, now);
    },

    /** Fade the whole mix in (first start: quick, so the door beeps are not swallowed). */
    start() {
      if (started) return false;
      started = true;
      if (!muted) fade.gain.setTargetAtTime(1, ac.currentTime, 0.12);
      return true;
    },
    setMuted(m) {
      muted = !!m;
      if (!started) return;
      fade.gain.cancelScheduledValues(ac.currentTime);
      fade.gain.setTargetAtTime(muted ? 0 : 1, ac.currentTime, muted ? 0.09 : 0.3);
    },
    /** Duck to silence (tab hidden) or come back, independent of the mute switch. */
    duck(on) {
      if (!started) return;
      fade.gain.cancelScheduledValues(ac.currentTime);
      fade.gain.setTargetAtTime(on || muted ? 0 : 1, ac.currentTime, on ? 0.06 : 0.3);
    },
    setMusic(on) { music.setEnabled(on); },
    /** Mixer: gain of the soundscape and of the built-in music (1 = as composed). */
    setLevels({ effects: fx, music: mu }) {
      for (const [node, v] of [[effects, fx], [bus.reverb, fx], [bus.music, mu], [bus.musicReverb, mu]]) node.gain.setTargetAtTime(v, ac.currentTime, 0.05);
    },
    get musicOn() { return music.enabled; },
  };
}
