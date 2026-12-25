// Small offline DSP toolbox used to pre-render the one-shot sounds and noise beds (plain JS, runs
// once at load).  Everything works in place on Float32Arrays.

export const SR = 48000;   // rate of the noise beds and the bright one-shots
export const LR = 24000;   // rate of the band-limited tonal one-shots (half the work, resampled on playback)

const TAU = Math.PI * 2;

/** RBJ biquad, in place. type: lowpass | highpass | bandpass (0 dB peak) | peaking | highshelf | lowshelf */
export function biquad(x, type, freq, q = 0.707, sr = SR, gainDb = 0) {
  const w = TAU * Math.min(freq, sr * 0.45) / sr, cw = Math.cos(w), sw = Math.sin(w);
  const alpha = sw / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
  else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
  else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
  else if (type === 'peaking') { b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; }
  else { // shelves
    const s = 2 * Math.sqrt(A) * alpha, hi = type === 'highshelf' ? 1 : -1;
    b0 = A * ((A + 1) + hi * (A - 1) * cw + s); b1 = -hi * 2 * A * ((A - 1) + hi * (A + 1) * cw); b2 = A * ((A + 1) + hi * (A - 1) * cw - s);
    a0 = (A + 1) - hi * (A - 1) * cw + s; a1 = hi * 2 * ((A - 1) - hi * (A + 1) * cw); a2 = (A + 1) - hi * (A - 1) * cw - s;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i], y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}

/**
 * Add an exponentially decaying sine (a struck mode) to `out`, starting at sample i0.
 * Uses a rotating phasor, so it costs two multiplies per sample instead of a Math.sin.
 */
export function addPartial(out, i0, freq, amp, tau, sr = SR, phase = 0) {
  const w = TAU * freq / sr, r = Math.exp(-1 / (tau * sr));
  const cr = Math.cos(w) * r, si = Math.sin(w) * r;
  let re = Math.cos(phase) * amp, im = Math.sin(phase) * amp;
  const n = Math.min(out.length, i0 + Math.ceil(tau * sr * 9));
  for (let i = Math.max(0, i0); i < n; i++) {
    out[i] += im;
    const t = re * cr - im * si; im = re * si + im * cr; re = t;
  }
}

export function fillNoise(x, rng, amp = 1) {
  for (let i = 0; i < x.length; i++) x[i] = (rng() * 2 - 1) * amp;
  return x;
}

export function rms(x) {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}
export function peak(x) {
  let p = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; }
  return p;
}
export function scale(x, g) { for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
export function toPeak(x, target) { const p = peak(x); return p > 0 ? scale(x, target / p) : x; }
export function toRms(x, target) { const r = rms(x); return r > 0 ? scale(x, target / r) : x; }
export function mixInto(out, x, gain = 1, at = 0) {
  const n = Math.min(x.length, out.length - at);
  for (let i = 0; i < n; i++) out[at + i] += x[i] * gain;
  return out;
}

/** Short raised-cosine fades at both ends (kills clicks on one-shots). */
export function fadeEdges(x, nIn, nOut) {
  for (let i = 0; i < nIn && i < x.length; i++) x[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / nIn);
  for (let i = 0; i < nOut && i < x.length; i++) x[x.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / nOut);
  return x;
}

/** Make a noise-like signal loop seamlessly: equal-power crossfade of its tail into its head. */
export function seamless(x, fade) {
  const n = x.length - fade, out = new Float32Array(n);
  out.set(x.subarray(0, n));
  for (let i = 0; i < fade; i++) {
    const u = i / fade, a = Math.sin(u * Math.PI / 2), b = Math.cos(u * Math.PI / 2);
    out[i] = x[i] * a + x[n + i] * b;
  }
  return out;
}

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
