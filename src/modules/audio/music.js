// A quiet generative bed in D major pentatonic: a warm, slowly breathing pad and a few soft plucked
// notes.  It follows the ride: a small swell as the train pulls out, open harmonies along the coast,
// and a return to the tonic as the train comes to rest.  Non-diegetic, so it bypasses the
// inside/outside perspective.
import { makeRng } from '../../core/noise.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// four-voice pad chords (Hz), all inside D E F# A B
const CHORDS = {
  Dadd9: [146.83, 220.0, 329.63, 369.99],
  Bm7: [123.47, 185.0, 220.0, 293.66],
  A6sus: [110.0, 164.81, 246.94, 369.99],
  D: [146.83, 220.0, 293.66, 369.99],
};
// [ride time, chord]
const PROGRESSION = [[-1e9, 'D'], [2.2, 'Dadd9'], [14, 'Bm7'], [25.5, 'A6sus'], [37, 'Bm7'], [47.5, 'A6sus'], [56.5, 'D']];
// melody notes: D4 E4 F#4 A4 B4 D5 E5 F#5 A5
const SCALE = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.26, 739.99, 880.0];

export function buildMusic(E) {
  const { ac, g, set, buf, bus, src, layer, wobble, play, deps } = E;
  const rng = makeRng((deps.seed || 1) ^ 0x70ad);
  const out = layer('music', bus.music);
  const toggle = g.gain(1);
  toggle.connect(out);
  g.chain(out, g.gain(0.5 / Math.max(E.effectsLevel, 0.05)), bus.reverb);   // the reverb is shared: undo the effects level for the music

  // ---- pad --------------------------------------------------------------------------------------
  const padLP = g.filter('lowpass', 780, 0.4), padGain = g.gain(0);
  g.chain(src.lfoSlow2, g.gain(420), padLP.frequency);              // the filter breathes
  g.chain(padLP, padGain, toggle);
  const voices = CHORDS.D.map((f, i) => {
    const vg = g.gain(0.25), pan = g.pan((i % 2 ? 1 : -1) * (0.25 + 0.1 * i));
    const a = g.osc('triangle', f), b = g.osc('sine', f);
    b.detune.value = 3 + i;                                         // slow, shallow beating = warmth
    g.chain(a, g.gain(0.75), vg); g.chain(b, g.gain(0.3), vg);
    const oscs = [a, b];
    if (!deps.lowTier) {
      const c = g.osc('sawtooth', f);
      c.detune.value = -5 - i;
      g.chain(c, g.gain(0.09), vg);
      oscs.push(c);
    }
    const breathe = g.gain(1);
    wobble(breathe.gain, i % 2 ? src.lfoSlow : src.lfoSlow2, 0.5);
    g.chain(vg, breathe, pan, padLP);
    return { vg, oscs };
  });
  let chord = 'D';
  /** Voices dip, retune and bloom again one after another, so the harmony dissolves into the next one. */
  function setChord(name, when, quick) {
    if (name === chord) return;
    chord = name;
    voices.forEach((v, i) => {
      const t0 = when + (quick ? 0 : i * 0.55), dip = quick ? 0.15 : 1.5;
      v.vg.gain.setTargetAtTime(0.02, t0, dip / 4);
      for (const o of v.oscs) o.frequency.setValueAtTime(CHORDS[name][i], t0 + dip);
      v.vg.gain.setTargetAtTime(0.25, t0 + dip, quick ? 0.2 : 0.8);
    });
  }
  for (let i = 1; i < PROGRESSION.length; i++) {
    const [t, name] = PROGRESSION[i];
    E.timeline.push({ t, fn: (when) => setChord(name, when, false) });
  }

  // ---- plucks -----------------------------------------------------------------------------------
  const pluckBus = g.gain(1);
  pluckBus.connect(toggle);
  function pluck(freq, when, vel, pan) {
    let best = buf.pluck[0], bestF = deps.pluckBases[0];
    for (let i = 1; i < buf.pluck.length; i++) {
      if (Math.abs(Math.log(freq / deps.pluckBases[i])) < Math.abs(Math.log(freq / bestF))) { best = buf.pluck[i]; bestF = deps.pluckBases[i]; }
    }
    play(best, pluckBus, { when, gain: 0.11 * vel, rate: freq / bestF, pan });
  }
  // The score: a seeded random walk over the scale on a half-second grid, in loose four-second
  // phrases with rests, thinning out before the arrival; then a short cadence down to the tonic.
  const score = [];
  let idx = 3;
  for (let bar = 4.5; bar < 53; bar += 4) {
    if (rng() < 0.22) continue;
    const notes = 2 + Math.floor(rng() * 3), used = new Set();
    for (let k = 0; k < notes; k++) {
      let slot = Math.floor(rng() * 7);
      while (used.has(slot)) slot = (slot + 1) % 7;
      used.add(slot);
      idx = clamp(idx + Math.floor(rng() * 5) - 2, 0, SCALE.length - 1);
      score.push({ t: bar + slot * 0.5 + (rng() - 0.5) * 0.03, f: SCALE[idx], vel: (slot % 2 ? 0.5 : 0.75) * (0.7 + 0.3 * rng()) });
    }
  }
  score.push({ t: 4.0, f: 220, vel: 0.9 }, { t: 4.02, f: 440, vel: 0.6 });                       // departure
  score.push({ t: 55.0, f: 440, vel: 0.6 }, { t: 56.5, f: 369.99, vel: 0.6 }, { t: 58.0, f: 329.63, vel: 0.55 },
    { t: 59.3, f: 293.66, vel: 0.7 }, { t: 59.32, f: 146.83, vel: 0.7 });                        // home
  score.forEach((n, i) => E.timeline.push({ t: n.t, fn: (when) => pluck(n.f, when, n.vel, (i % 2 ? 0.3 : -0.3)) }));

  let enabled = true, idleNext = -1;
  return {
    get enabled() { return enabled; },
    setEnabled(on) {
      enabled = !!on;
      toggle.gain.cancelScheduledValues(ac.currentTime);
      toggle.gain.setTargetAtTime(enabled ? 1 : 0, ac.currentTime, enabled ? 0.5 : 0.25);
    },
    /** Jump to the harmony that belongs to ride time t (start, replay, seek). */
    seek(t, now) {
      let name = 'D';
      for (const [at, n] of PROGRESSION) if (t >= at) name = n;
      setChord(name, now, true);
    },
    update(L, now) {
      // pad level: present on the platform, a swell at departure, a little under while cruising
      const t = L.t;
      const swell = smooth(2.5, 6, t) * (1 - smooth(8, 15, t));
      const home = smooth(55, 60, t);
      set(padGain.gain, 0.29 * (0.75 + 0.45 * swell + 0.15 * home), 0.6);
      // while the train waits (title / end card) a sparse note of the tonic chord now and then
      if (L.state === 'riding') idleNext = -1;
      else if (idleNext < 0) idleNext = now + 2.5 + 2 * rng();
      else if (now > idleNext) {
        pluck([293.66, 369.99, 440, 587.33][Math.floor(rng() * 4) % 4], now + 0.05, 0.5, rng() - 0.5);
        idleNext = now + 2.8 + 4 * rng();
      }
    },
  };
}
