// Pre-rendered sound material: looping noise beds, control-rate random curves, the reverb impulse
// response and every one-shot (rail joints, doors, horn, air release, chime, bell, gulls, plucks,
// crickets).  All of it is synthesised here once at load, deterministically; nothing is loaded.
//
// renderSamples() returns { name: { sr, ch: [Float32Array, ...] } }.
import { makeRng } from '../../core/noise.js';
import { SR, LR, biquad, addPartial, fillNoise, scale, toPeak, toRms, mixInto, fadeEdges, seamless, smooth } from './dsp.js';

const TAU = Math.PI * 2;
export const PLUCK_BASES = [220, 293.66, 440];   // the plucked string is sampled at these pitches (Hz)
const NOISE_RMS = 0.25;   // every noise bed is normalised to this, so layer gains are predictable

// ---- noise beds -------------------------------------------------------------------------------
function whiteNoise(rng, seconds) {
  return toRms(fillNoise(new Float32Array(Math.floor(SR * seconds)), rng), NOISE_RMS);
}
function pinkNoise(rng, seconds) {
  const fade = SR >> 1, x = new Float32Array(Math.floor(SR * seconds) + fade);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < x.length; i++) { // Paul Kellet's pinking filter
    const w = rng() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
  }
  biquad(x, 'highpass', 25, 0.7);
  return toRms(seamless(x, fade), NOISE_RMS);
}
function brownNoise(rng, seconds) {
  const fade = SR >> 1, x = new Float32Array(Math.floor(SR * seconds) + fade);
  let b = 0;
  for (let i = 0; i < x.length; i++) { b = (b + 0.02 * (rng() * 2 - 1)) / 1.02; x[i] = b; }
  biquad(x, 'highpass', 22, 0.7);
  return toRms(seamless(x, fade), NOISE_RMS);
}

/**
 * Periodic smooth random curve in 0..1 (three octaves of cubic value noise).  Played slowly as a
 * looping buffer it is an organic LFO that costs nothing per frame.
 */
function randomCurve(rng, sr, seconds, baseHz) {
  const n = Math.floor(sr * seconds), out = new Float32Array(n);
  const octave = (hz, amp) => {
    const k = Math.max(2, Math.round(hz * seconds)), pts = new Float32Array(k);
    for (let i = 0; i < k; i++) pts[i] = rng();
    for (let i = 0; i < n; i++) {
      const f = i / n * k, j = Math.floor(f), u = f - j, s = u * u * (3 - 2 * u);
      out[i] += amp * (pts[j % k] * (1 - s) + pts[(j + 1) % k] * s);
    }
  };
  octave(baseHz, 0.58); octave(baseHz * 2.3, 0.28); octave(baseHz * 5.1, 0.14);
  return out;
}

/** Stereo impulse response: sparse early echoes + a diffuse tail whose highs die first ("open air"). */
export function makeImpulseResponse(seed, seconds, sr) {
  const rng = makeRng((seed || 1) ^ 0x1e7), n = Math.floor(sr * seconds);
  const chan = () => {
    const lo = fillNoise(new Float32Array(n), rng), hi = fillNoise(new Float32Array(n), rng);
    biquad(lo, 'lowpass', 1100, 0.6, sr); biquad(hi, 'highpass', 1100, 0.6, sr);
    const pre = Math.floor(sr * 0.018), out = new Float32Array(n);
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr, build = smooth(0, 0.05, t);
      out[i] = build * (lo[i] * 1.6 * Math.exp(-t / (seconds * 0.21)) + hi[i] * Math.exp(-t / (seconds * 0.11)));
    }
    for (let k = 0; k < 6; k++) { // a few discrete early echoes (station wall, cutting, hills)
      const at = Math.floor(sr * (0.03 + rng() * 0.19));
      out[at] += (rng() > 0.5 ? 1 : -1) * (0.9 - k * 0.1);
    }
    return fadeEdges(out, 1, Math.floor(sr * 0.2));
  };
  return { sr, ch: [chan(), chan()] };
}

// ---- railway one-shots ------------------------------------------------------------------------
/** One wheel striking a rail joint: metallic tick + the thump of the wheelset and bogie frame. */
function railClack(rng, variant) {
  const n = Math.floor(LR * 0.36), out = new Float32Array(n);
  const k = 1 + (variant - 1) * 0.07 + (rng() - 0.5) * 0.04, kl = 1 + (rng() - 0.5) * 0.12;
  const tick = new Float32Array(n);
  for (let i = 0; i < n * 0.3; i++) tick[i] = (rng() * 2 - 1) * (Math.exp(-i / (LR * 0.0035)) + 0.35 * Math.exp(-i / (LR * 0.016)));
  biquad(tick, 'bandpass', 1900 * k, 0.7, LR);
  mixInto(out, tick, 1.5);
  // rail and wheel ring briefly ...
  addPartial(out, 0, 540 * k, 0.2, 0.03, LR); addPartial(out, 0, 1085 * k, 0.24, 0.022, LR);
  addPartial(out, 0, 1890 * k, 0.2, 0.015, LR); addPartial(out, 0, 2770 * k, 0.13, 0.01, LR); addPartial(out, 0, 3950 * k, 0.07, 0.007, LR);
  // ... and the wheelset, bogie frame and sleepers thump underneath
  addPartial(out, 0, 57 * kl, 0.5, 0.07, LR); addPartial(out, 0, 97 * kl, 0.42, 0.05, LR);
  addPartial(out, 0, 143 * kl, 0.34, 0.036, LR); addPartial(out, 0, 228 * kl, 0.24, 0.024, LR); addPartial(out, 0, 335 * kl, 0.14, 0.018, LR);
  return toPeak(fadeEdges(out, 8, 400), 0.95 - 0.15 * variant);   // the variants also differ in weight
}

/** Expansion joint at the end of the viaduct: a heavier clunk with a short steel ring. */
function heavyClunk(rng) {
  const n = Math.floor(LR * 0.8), out = new Float32Array(n);
  const hit = new Float32Array(n);
  for (let i = 0; i < n * 0.1; i++) hit[i] = (rng() * 2 - 1) * Math.exp(-i / (LR * 0.007));
  biquad(hit, 'lowpass', 1300, 0.7, LR);
  mixInto(out, hit, 0.8);
  addPartial(out, 0, 46, 0.7, 0.13, LR); addPartial(out, 0, 79, 0.5, 0.1, LR); addPartial(out, 0, 131, 0.3, 0.07, LR);
  addPartial(out, 0, 412, 0.1, 0.12, LR); addPartial(out, 0, 617, 0.07, 0.09, LR); addPartial(out, 0, 893, 0.045, 0.06, LR);
  return toPeak(fadeEdges(out, 8, 800), 0.8);
}

/** A warning beep: a slightly nasal piezo tone. */
function addBeep(out, at, dur, freq, amp, sr) {
  const i0 = Math.floor(at * sr), n = Math.floor(dur * sr), edge = sr * 0.006;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const ph = TAU * freq * i / sr;
    const env = Math.min(1, i / edge, (n - i) / (edge * 1.6));
    out[i0 + i] += amp * env * (Math.sin(ph) + 0.28 * Math.sin(2 * ph + 0.4) + 0.1 * Math.sin(3 * ph));
  }
}
/** Door leaves sliding: motor whirr and rollers. */
function doorSlide(rng, seconds, sr) {
  const n = Math.floor(seconds * sr), a = fillNoise(new Float32Array(n), rng), b = fillNoise(new Float32Array(n), rng);
  biquad(a, 'bandpass', 560, 2.2, sr); biquad(b, 'bandpass', 1450, 3, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr, env = smooth(0, 0.18, t) * (1 - smooth(seconds - 0.22, seconds, t));
    a[i] = env * (a[i] * 0.9 + b[i] * 0.35 + 0.02 * Math.sin(TAU * 236 * t + 2.2 * Math.sin(TAU * 0.9 * t)));
  }
  return a;
}
/** Doors meeting / reaching the end stop. */
function addThump(out, at, sr, rng, weight) {
  const i0 = Math.floor(at * sr);
  addPartial(out, i0, 54, 0.7 * weight, 0.085, sr); addPartial(out, i0, 83, 0.5 * weight, 0.06, sr);
  addPartial(out, i0, 127, 0.3 * weight, 0.04, sr); addPartial(out, i0, 310, 0.1 * weight, 0.02, sr);
  const hit = new Float32Array(Math.floor(sr * 0.25));
  for (let i = 0; i < hit.length; i++) hit[i] = (rng() * 2 - 1) * (Math.exp(-i / (sr * 0.012)) + 0.12 * Math.exp(-i / (sr * 0.06)));
  biquad(hit, 'lowpass', 1500, 0.7, sr);
  mixInto(out, hit, 0.5 * weight, i0);
  addPartial(out, i0 + Math.floor(sr * 0.085), 2150, 0.07 * weight, 0.006, sr);   // latch
  addPartial(out, i0 + Math.floor(sr * 0.085), 1180, 0.08 * weight, 0.012, sr);
}
/** Door-closing sequence. Sample time 0 = CONFIG.ride.doorsCloseStart; the doors meet after `travel` s. */
function doorClose(rng, travel) {
  const out = new Float32Array(Math.floor(LR * (travel + 0.6)));
  for (let t = 0; t < travel - 0.32; t += 0.2) addBeep(out, t, 0.105, 1905, 0.2, LR);
  mixInto(out, doorSlide(rng, travel - 0.08, LR), 0.32, Math.floor(LR * 0.06));
  addThump(out, travel, LR, rng, 0.42);
  return fadeEdges(out, 4, 600);
}
/** Door-opening sequence. Sample time 0 = doorsOpenStart; three slower, softer beeps. */
function doorOpen(rng, travel) {
  const out = new Float32Array(Math.floor(LR * (travel + 0.5)));
  for (let k = 0; k < 3; k++) addBeep(out, 0.02 + k * 0.3, 0.15, 1480, 0.17, LR);
  mixInto(out, doorSlide(rng, travel - 0.1, LR), 0.3, Math.floor(LR * 0.1));
  addThump(out, travel, LR, rng, 0.2);
  return fadeEdges(out, 4, 600);
}

/** Two-tone electric-train horn (F#4 + A4, a minor third inside the music's key) with hillside echoes. */
function horn() {
  const dur = 0.56, n = Math.floor(LR * 1.5), dry = new Float32Array(n);
  const tone = (f0, start, amp) => {
    const i0 = Math.floor(start * LR), m = Math.floor((dur - start) * LR);
    const H = 11, w = new Float32Array(H + 1);
    for (let k = 1; k <= H; k++) { // brassy diaphragm spectrum with a formant near 1.9 kHz
      const f = k * f0, d = (f - 1900) / 950;
      w[k] = (1 + 2.4 * Math.exp(-d * d)) / Math.pow(k, 0.75) * (k % 2 ? 1 : 0.8);
    }
    let ph = 0;
    for (let i = 0; i < m; i++) {
      const t = i / LR;
      ph += TAU * f0 * (1 - 0.04 * Math.exp(-t / 0.028)) / LR;     // the note scoops up as the air builds
      const env = smooth(0, 0.035, t) * Math.exp(-Math.max(0, t - (dur - start - 0.13)) / 0.04) * (1 + 0.07 * Math.sin(TAU * 43 * t));
      let s = 0;
      for (let k = 1; k <= H; k++) s += w[k] * Math.sin(k * ph + k * 0.7);
      dry[i0 + i] += amp * env * s;
    }
  };
  tone(369.99, 0, 1); tone(440, 0.022, 0.85);
  toPeak(dry, 0.8);
  const out = new Float32Array(n), echo = dry.slice();
  biquad(echo, 'lowpass', 1500, 0.6, LR);
  mixInto(out, dry, 1); mixInto(out, echo, 0.17, Math.floor(LR * 0.34)); mixInto(out, echo, 0.07, Math.floor(LR * 0.63));
  return fadeEdges(out, 4, 1200);
}

/** Pneumatic release: a sharp "pff" that thins out into a hiss. */
function airHiss(rng) {
  const n = Math.floor(SR * 1.5), x = fillNoise(new Float32Array(n), rng), body = fillNoise(new Float32Array(n), rng);
  biquad(x, 'highpass', 1700, 0.7); biquad(x, 'peaking', 3600, 1.1, SR, 6);
  biquad(body, 'bandpass', 620, 0.9);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = smooth(0, 0.012, t) * (0.55 * Math.exp(-t / 0.09) + 0.45 * Math.exp(-Math.max(0, t - 0.22) / 0.3));
    x[i] = x[i] * env + body[i] * 0.8 * smooth(0, 0.008, t) * Math.exp(-t / 0.05);
  }
  return toPeak(fadeEdges(x, 16, 4000), 0.7);
}

/** Passenger-information chime: three soft bar tones falling A5 - F#5 - D5 (resolves on the tonic). */
function chime() {
  const out = new Float32Array(Math.floor(LR * 3.2));
  [[880, 0], [739.99, 0.3], [587.33, 0.6]].forEach(([f, at], k) => {
    const i0 = Math.floor(at * LR), a = 0.5 - k * 0.03;
    addPartial(out, i0, f, a, 0.75 + k * 0.12, LR); addPartial(out, i0, f * 1.003, a * 0.4, 0.6, LR, 1);
    addPartial(out, i0, f * 2, a * 0.2, 0.34, LR); addPartial(out, i0, f * 3.01, a * 0.1, 0.16, LR);
    addPartial(out, i0, f * 4.2, a * 0.06, 0.06, LR);
  });
  biquad(out, 'highpass', 320, 0.7, LR);   // it comes out of small ceiling loudspeakers
  return toPeak(fadeEdges(out, 12, 2400), 0.6);
}

/**
 * The Léman route's jingle, after the Swiss station chime that spells the railway's initials: C - F - F.
 * Played on a vibraphone with soft mallets: a pure fundamental, the bar's second mode two octaves up, a touch
 * of the third, a breath of motor tremolo, and the last F sustained over its lower octave.
 */
function chimeCff() {
  const out = new Float32Array(Math.floor(LR * 4.2));
  // `since`: when the same bar was struck before (s). The new stroke is added in phase with what still rings,
  // otherwise the two would partly cancel and the repeated note would come out weaker than the first.
  const note = (f, at, a, tau, since = at) => {
    const i0 = Math.floor(at * LR), lag = (i0 - Math.floor(since * LR)) / LR;
    const part = (freq, amp, t, ph = 0) => addPartial(out, i0, freq, amp, t, LR, ph + TAU * freq * lag);
    part(f, a, tau); part(f * 1.0022, a * 0.35, tau * 0.9, 1.1);                          // slow beat = shimmer
    part(f * 4.0, a * 0.16, tau * 0.22, 0.4); part(f * 9.9, a * 0.035, tau * 0.05);     // the bar's upper modes
    part(f * 2.0, a * 0.05, tau * 0.5, 2.0);
  };
  note(523.25, 0, 0.50, 0.62);                                              // C5
  note(698.46, 0.34, 0.46, 0.70);                                           // F5
  note(698.46, 0.68, 0.21, 1.05, 0.34); note(349.23, 0.68, 0.20, 1.25);     // F5 again (+ F4 underneath)
  // soft felt mallets: no click, the note blooms in a few milliseconds
  const n = out.length, soft = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / LR; soft[i] = out[i] * (1 + 0.07 * Math.sin(TAU * 5.3 * t)); }
  biquad(soft, 'lowpass', 5200, 0.6, LR);
  biquad(soft, 'highpass', 240, 0.7, LR);   // ceiling loudspeakers
  return toPeak(fadeEdges(soft, 12, 3000), 0.6);
}

/**
 * A small chapel bell, struck once.  Prime on B4 so that its minor-third "tierce" (D5), quint (F#5)
 * and nominal (B5) all sit inside the D major pentatonic of the music.  Each mode is a slowly
 * beating doublet, as in a real cast bell.
 */
function bell() {
  const out = new Float32Array(Math.floor(LR * 5.5)), f = 493.88;
  const modes = [[0.5, 0.55, 4.2], [1, 1, 2.4], [1.183, 0.75, 1.7], [1.506, 0.3, 1.1], [2, 0.85, 0.95],
    [2.662, 0.33, 0.5], [3.01, 0.27, 0.4], [4.07, 0.2, 0.24], [5.33, 0.12, 0.15], [6.8, 0.07, 0.09]];
  modes.forEach(([ratio, amp, tau], k) => {
    addPartial(out, 0, f * ratio, amp * 0.6, tau, LR, k);
    addPartial(out, 0, f * ratio + 0.35 + k * 0.23, amp * 0.4, tau * 0.93, LR, k * 2.1);
  });
  return toPeak(fadeEdges(out, 24, 4000), 0.7);
}

/** A soft plucked string (nylon / harp-like), additive so it stays warm. */
function pluck(rng, f0) {
  const out = new Float32Array(Math.floor(LR * 3));
  for (let k = 1; k <= 9; k++) {
    const amp = Math.abs(Math.sin(k * Math.PI * 0.23)) / Math.pow(k, 1.3);
    const tau = 1.5 * Math.pow(220 / f0, 0.3) / (1 + 0.1 * k * k);
    addPartial(out, 0, k * f0 * (1 + 0.0004 * k * k), amp, tau, LR, k % 2 ? 0 : 0.3);
  }
  const finger = new Float32Array(Math.floor(LR * 0.03));
  for (let i = 0; i < finger.length; i++) finger[i] = (rng() * 2 - 1) * Math.exp(-i / (LR * 0.005));
  biquad(finger, 'lowpass', 1800, 0.7, LR);
  mixInto(out, finger, 0.25);
  return toPeak(fadeEdges(out, 40, 3000), 0.7);
}

// ---- wildlife -----------------------------------------------------------------------------------
/** One gull note: a harsh, formant-heavy voice whose pitch flicks up and then droops. */
function gullNote(out, at, dur, fPeak, amp, rng, slow = false) {
  const i0 = Math.floor(at * LR), n = Math.floor(dur * LR);
  let ph = 0, jit = 0;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const u = i / n;
    jit += (rng() - 0.5) * 0.004 - jit * 0.02;
    const contour = slow
      ? 0.74 + 0.26 * smooth(0, 0.32, u) - 0.3 * smooth(0.4, 1, u)
      : (0.7 + 0.3 * smooth(0, 0.16, u)) * (1 - 0.3 * smooth(0.32, 1, u));
    const f0 = fPeak * contour * (1 + jit);
    ph += TAU * f0 / LR;
    let s = 0;
    for (let k = 1; k <= 6; k++) { const d = (k * f0 - 2500) / 1300; s += (Math.exp(-d * d) + 0.22 / k) * Math.sin(k * ph); }
    const env = smooth(0, 0.14, u) * Math.pow(1 - smooth(0.55, 1, u), 1.3);
    out[i0 + i] += amp * env * s * (1 + 0.3 * Math.sin(ph * 0.5 + 1));   // period-doubling roughness
  }
}
function gullCalls(rng) {
  const long = new Float32Array(Math.floor(LR * 3.6));
  gullNote(long, 0, 0.17, 660, 0.3, rng); gullNote(long, 0.27, 0.18, 690, 0.36, rng);
  let at = 0.62;
  for (let k = 0; k < 7; k++) {
    const u = k / 6;
    gullNote(long, at, 0.22 + 0.12 * u, 1190 - 230 * u, 1 - 0.45 * u, rng);
    at += 0.3 + 0.13 * u;
  }
  const mew = new Float32Array(Math.floor(LR * 1.1));
  gullNote(mew, 0, 0.9, 900, 1, rng, true);
  const kyow = new Float32Array(Math.floor(LR * 1.4));
  gullNote(kyow, 0, 0.27, 1060, 1, rng); gullNote(kyow, 0.43, 0.26, 1020, 0.85, rng); gullNote(kyow, 0.93, 0.3, 970, 0.7, rng);
  return [long, mew, kyow].map((b) => toPeak(b, 0.7));
}

/** A few field crickets at dusk (stereo loop): ~4.6 kHz chirps of three or four syllables. */
function crickets(rng, seconds) {
  const n = Math.floor(LR * seconds), L = new Float32Array(n), R = new Float32Array(n);
  for (let c = 0; c < 6; c++) {
    const fc = 4150 + rng() * 800, rate = 1.7 + rng() * 1.1, amp = 0.25 + rng() * 0.75, pan = rng();
    const syll = 3 + (rng() > 0.5 ? 1 : 0), sp = 0.028 + rng() * 0.008;
    let t = rng() / rate;
    while (t < seconds - 0.25) {
      if (rng() > 0.12) { // now and then a cricket skips a beat
        for (let s = 0; s < syll; s++) {
          const i0 = Math.floor((t + s * sp) * LR), m = Math.floor(sp * 0.62 * LR), a = amp * (0.7 + 0.3 * s / syll);
          for (let i = 0; i < m; i++) {
            const v = a * Math.sin(Math.PI * i / m) ** 2 * Math.sin(TAU * fc * i / LR);
            L[i0 + i] += v * Math.cos(pan * Math.PI / 2); R[i0 + i] += v * Math.sin(pan * Math.PI / 2);
          }
        }
      }
      t += (1 + (rng() - 0.5) * 0.08) / rate;
    }
  }
  const g = 0.5 / Math.max(1e-6, Math.max(...[L, R].map((x) => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0))));
  return [scale(L, g), scale(R, g)];
}

/**
 * Render everything. `yieldFn` is awaited between groups so the loading screen keeps painting.
 * opts: { seed, doorTravel (s), lowTier, lake (the Léman route: the C - F - F jingle instead of the coast chime) }
 */
export async function renderSamples(opts = {}, yieldFn = null) {
  const rng = makeRng((opts.seed || 1) ^ 0x5eed);
  const pause = async () => { if (yieldFn) await yieldFn(); };
  const mono = (x, sr = SR) => ({ sr, ch: [x] });
  const S = {};
  S.white = mono(whiteNoise(rng, 3.3));
  S.pink = mono(pinkNoise(rng, 7.1));
  S.brown = mono(brownNoise(rng, 6.3));
  S.lfo = mono(randomCurve(rng, 8000, 16, 2), 8000);
  await pause();
  S.clack = [1, 2, 3].map((v) => mono(railClack(rng, v), LR));
  S.clunk = mono(heavyClunk(rng), LR);
  S.doorClose = mono(doorClose(rng, opts.doorTravel || 1.9), LR);
  S.doorOpen = mono(doorOpen(rng, opts.doorOpenTravel || 2), LR);
  await pause();
  S.horn = mono(horn(), LR);
  S.hiss = mono(airHiss(rng));
  S.chime = mono(opts.lake ? chimeCff() : chime(), LR);
  S.bell = mono(bell(), LR);
  await pause();
  S.pluck = PLUCK_BASES.map((f) => mono(pluck(rng, f), LR));
  S.gull = gullCalls(rng).map((x) => mono(x, LR));
  S.crickets = { sr: LR, ch: crickets(rng, 9) };
  return S;
}

/** Wrap one rendered sample ({ sr, ch }) in an AudioBuffer. Works without a context where supported. */
export function toAudioBuffer(s, ac = null) {
  if (typeof AudioBuffer !== 'undefined' && s instanceof AudioBuffer) return s;
  let b;
  try { b = new AudioBuffer({ length: s.ch[0].length, numberOfChannels: s.ch.length, sampleRate: s.sr }); }
  catch (err) { if (!ac) throw err; b = ac.createBuffer(s.ch.length, s.ch[0].length, s.sr); }
  s.ch.forEach((c, i) => b.copyToChannel(c, i));
  return b;
}
