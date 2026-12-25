// Environment: surf (lake lapping on the Léman route), wind, foliage, gulls, crickets and the chapel bell.
// Everything here feeds bus.env, which the engine muffles when the microphone is inside the train.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function buildEnvironment(E) {
  const { ac, g, set, buf, bus, src, layer, wobble, play, rng, deps } = E;
  // A lake instead of the sea (the Léman route): no surf. Small wind waves lap against the pebbles and the quay
  // walls, the wind is a light breeze and the leaves are soft vine and poplar leaves, not dry palm fronds.
  const lake = !!deps.lake;

  // ---- surf -------------------------------------------------------------------------------------
  // A steady far roar plus individual breakers.  Each breaker is a pair of long-lived noise voices
  // (the dull crash and the bright wash that hisses back down the sand) played by envelopes that
  // are scheduled a moment ahead; periods are slow and irregular and the voices overlap freely.
  const surfLP = g.filter('lowpass', 9000, 0.5), surfBalance = g.pan(0), surfGain = g.gain(0.5);
  g.chain(surfLP, surfBalance, surfGain, layer('surf', bus.env));
  const bedSwell = g.gain(0.85);
  wobble(bedSwell.gain, src.lfoSlow, 0.6);
  bedSwell.connect(surfLP);
  g.chain(src.pinkA, g.filter('highpass', 80, 0.6), g.filter('lowpass', 700, 0.5), g.gain(lake ? 0.05 : 0.24), g.pan(-0.55), bedSwell);
  g.chain(src.pinkB, g.filter('bandpass', lake ? 1250 : 1700, 0.45), g.gain(lake ? 0.085 : 0.3), g.pan(0.55), bedSwell);

  const breakers = [];
  const nBreakers = deps.lowTier ? 2 : 3;
  for (let i = 0; i < nBreakers; i++) {
    const lp = g.filter('lowpass', 200, 0.6), crash = g.gain(0);
    const bp = g.filter('bandpass', 2400, 0.55), wash = g.gain(0);
    const pan = g.pan(nBreakers > 1 ? (i / (nBreakers - 1) - 0.5) * 1.3 : 0);
    g.chain(i % 2 ? src.pinkB : src.pinkA, g.filter('highpass', 90, 0.6), lp, crash, pan);
    g.chain(i % 2 ? src.whiteA : src.whiteB, g.filter('highpass', 900, 0.5), bp, wash, pan);
    pan.connect(surfLP);
    breakers.push({ lp, crash, bp, wash, main: i === 0, next: 0.4 + i * 3.1 + rng() * 2 });
  }
  function breakWave(b, t0) {
    // voice 0 carries the main set; the others are smaller waves further along the beach
    const size = b.main ? 0.6 + 0.4 * rng() : 0.3 + 0.4 * rng();
    const rise = 0.5 + 0.8 * rng(), back = 1.4 + 1.6 * rng() * size;
    b.crash.gain.setTargetAtTime(0.8 * size, t0, rise * 0.4);
    b.crash.gain.setTargetAtTime(0, t0 + rise * 1.3, 0.6 + 0.5 * size);
    b.lp.frequency.setTargetAtTime(500 + 700 * size, t0, rise * 0.5);
    b.lp.frequency.setTargetAtTime(250, t0 + rise * 1.5, 1.1);
    b.wash.gain.setTargetAtTime(1.7 * size, t0 + rise * 0.6, rise * 0.5);
    b.wash.gain.setTargetAtTime(0, t0 + rise * 1.9, back);
    b.bp.frequency.setTargetAtTime(2300, t0, rise * 0.6);
    b.bp.frequency.setTargetAtTime(5600, t0 + rise * 1.5, back * 1.2);     // the foam thins out: the hiss rises
    b.next = t0 + (b.main ? 7 + 4.5 * rng() : 9 + 8 * rng());
  }
  // The lake: no breaker, just a wavelet running along the stones every second or two - a short wet "slap"
  // (the low voice, barely there) and a brief trickle between the pebbles (the bright voice).
  function lapWave(b, t0) {
    const size = (b.main ? 0.55 : 0.35) + 0.45 * rng();
    const rise = 0.10 + 0.14 * rng(), back = 0.28 + 0.45 * rng();
    b.crash.gain.setTargetAtTime(0.16 * size, t0, rise * 0.5);
    b.crash.gain.setTargetAtTime(0, t0 + rise * 1.4, 0.16 + 0.1 * size);
    b.lp.frequency.setTargetAtTime(380 + 260 * size, t0, rise * 0.5);
    b.lp.frequency.setTargetAtTime(240, t0 + rise * 1.6, 0.3);
    b.wash.gain.setTargetAtTime(0.42 * size, t0 + rise * 0.5, rise * 0.6);
    b.wash.gain.setTargetAtTime(0, t0 + rise * 2.0, back);
    b.bp.frequency.setTargetAtTime(1500 + 900 * rng(), t0, rise * 0.5);
    b.bp.frequency.setTargetAtTime(3400 + 1400 * rng(), t0 + rise * 1.5, back * 1.3);     // the trickle thins out
    b.next = t0 + (b.main ? 1.5 + 1.5 * rng() : 2.2 + 3.2 * rng());
  }
  const wave = lake ? lapWave : breakWave;

  // ---- wind ---------------------------------------------------------------------------------------
  // Low buffeting + a broad "whoosh" band whose colour follows the gust + two faint whistles
  // (very narrow bands of noise, like air across wires and gutters) that only speak in the gusts.
  const windFlutter = g.gain(0.9), windBalance = g.pan(0);
  wobble(windFlutter.gain, src.lfoFast, 0.4);
  g.chain(windFlutter, windBalance, layer('wind', bus.env));
  const windLowLP = g.filter('lowpass', 240, 0.6), windLow = g.gain(0);
  g.chain(src.brownB, windLowLP, windLow, windFlutter);
  const windMidA = g.filter('bandpass', 500, 0.7), windMidB = g.filter('bandpass', 560, 0.75), windMid = g.gain(0);
  g.chain(src.pinkA, windMidA, g.pan(-0.6), windMid);
  g.chain(src.pinkB, windMidB, g.pan(0.6), windMid);
  windMid.connect(windFlutter);
  const windAir = g.gain(0);
  g.chain(src.whiteB, g.filter('highpass', 3200, 0.5), windAir, windFlutter);
  const whistleA = g.filter('bandpass', 900, 30), whistleB = g.filter('bandpass', 1400, 36), whistleGain = g.gain(0);
  const whistleWobble = g.gain(0.7);
  wobble(whistleWobble.gain, src.lfoSlow2, 1.0);
  g.chain(src.whiteA, whistleA, g.pan(-0.3), whistleGain);
  g.chain(src.whiteB, whistleB, g.gain(0.6), g.pan(0.4), whistleGain);
  g.chain(whistleGain, whistleWobble, windFlutter);

  // ---- foliage ------------------------------------------------------------------------------------
  // Dry palm fronds and dune grass: bright noise chopped by a fast random curve, driven by the gust.
  const rustleChop = g.gain(0.55), rustleGain = g.gain(0);
  wobble(rustleChop.gain, src.lfoFast, 0.9);
  // (Léman: vine, poplar and plane leaves are soft and broad: a darker, rounder rustle)
  g.chain(src.whiteA, g.filter('highpass', lake ? 1300 : 2300, 0.6), g.filter('bandpass', lake ? 3100 : 5000, lake ? 0.55 : 0.7), rustleChop, rustleGain);
  const grassGain = g.gain(0.5);
  wobble(grassGain.gain, src.lfoSlow2, 0.5);
  g.chain(src.pinkB, g.filter('bandpass', lake ? 1700 : 2600, 0.9), grassGain, rustleGain);
  g.chain(rustleGain, g.pan(0.25), layer('rustle', bus.env));

  // ---- dusk: crickets, gulls, bell --------------------------------------------------------------
  const cricketGain = g.gain(0);
  g.chain(g.loop(buf.crickets, 1, 0), cricketGain, layer('crickets', bus.env));

  const gullOut = layer('gulls', bus.env);
  const gullNear = g.filter('lowpass', 5200, 0.5), gullFar = g.filter('lowpass', 2500, 0.5);
  gullNear.connect(gullOut); gullFar.connect(gullOut);
  let nextGull = 3.5 + rng() * 4;
  function gullCry(now, near) {
    const far = rng();                                        // 0 = overhead, 1 = far down the beach
    play(buf.gull[Math.floor(rng() * buf.gull.length) % buf.gull.length], far > 0.5 ? gullFar : gullNear, {
      when: now + 0.05, gain: (0.65 - 0.45 * far) * (0.45 + 0.55 * near), rate: 0.93 + rng() * 0.16,
      pan: (rng() * 2 - 1) * 0.8, reverb: 0.25 + 0.5 * far,
    });
  }

  const bellLP = g.filter('lowpass', 2100, 0.5);
  bellLP.connect(layer('bell', bus.env));
  const bell = (when, gain = 1) => play(buf.bell, bellLP, { when, gain: 0.3 * gain, rate: 1, pan: 0.3, reverb: 0.5 });
  // two strokes as the doors open at the far station; in the idle states it tolls now and then
  const R = deps.CONFIG.ride;
  E.timeline.push({ t: R.doorsOpenEnd - 0.2, fn: (when) => bell(when, 1) }, { t: R.doorsOpenEnd + 2.1, fn: (when) => bell(when, 0.8) });
  let nextIdleBell = -1;
  // a light evening breeze on the lake (CONFIG.wind.strength 0.6) against the sea wind of the coast
  const windLevel = lake ? 0.6 : 1, whistleLevel = lake ? 0.45 : 1, rustleLevel = lake ? 0.5 : 0.55;

  return {
    bell,
    update(L, now) {
      // 1 on the beach, 0.6 at 100 m, 0.34 at 270 m; lapping does not carry: 1 at the water's edge, 0.5 at 50 m, 0.25 at the line
      const near = lake ? 1 / (1 + Math.max(0, L.shore - 4) / 45) : 1 / (1 + Math.max(0, L.shore - 15) / 130);
      const aloft = 1 / (1 + Math.max(0, L.height - 12) / 70);        // a high drone hears less detail
      const gust = L.gust, shelter = 1 - 0.35 * L.calm;

      // surf
      if (lake) {
        set(surfGain.gain, 0.8 * clamp(near, 0.04, 1) * aloft * (0.75 + 0.5 * gust), 0.12);
        set(surfLP.frequency, 1800 + 6200 * near * aloft, 0.12);
      } else {
        set(surfGain.gain, 1.25 * clamp(near, 0.1, 1) * (0.5 + 0.5 * aloft), 0.12);
        set(surfLP.frequency, 2200 + 9800 * near * aloft, 0.12);
      }
      set(surfBalance.pan, L.seaPan * 0.45 * (0.3 + 0.7 * near), 0.1);
      for (let i = 0; i < breakers.length; i++) {
        const b = breakers[i];
        if (now > b.next - 0.3) wave(b, Math.max(now + 0.05, b.next));
      }

      // wind
      const w = (0.3 + 0.8 * Math.pow(gust, 1.4)) * shelter * windLevel;
      set(windLow.gain, 0.36 * w, 0.15);
      set(windLowLP.frequency, 170 + 230 * gust, 0.15);
      set(windMid.gain, 0.4 * w, 0.15);
      set(windMidA.frequency, 320 + 600 * gust, 0.2);
      set(windMidB.frequency, 380 + 680 * gust, 0.2);
      set(windAir.gain, 0.1 * gust * gust * shelter * windLevel, 0.15);
      const wh = smooth(0.38, 0.9, gust) * shelter * whistleLevel;
      set(whistleGain.gain, 2.4 * wh, 0.25);
      set(whistleA.frequency, 780 + 420 * gust, 0.3);
      set(whistleB.frequency, 1210 + 660 * gust, 0.3);
      set(windBalance.pan, L.seaPan * 0.2, 0.1);

      // foliage
      set(rustleGain.gain, rustleLevel * L.foliage * (0.12 + 0.88 * Math.pow(gust, 1.6)), 0.15);

      // crickets: around the stations and inland, shy of the surf
      const inland = smooth(50, 220, L.shore);
      set(cricketGain.gain, 0.2 * Math.max(L.calm, 0.5 * inland) * (1 - 0.4 * gust), 0.3);

      // gulls: irregular, more of them near the water
      if (now > nextGull) {
        const water = lake ? 1 / (1 + Math.max(0, L.shore - 15) / 130) : near;      // gulls carry as they do at the sea
        gullCry(now, clamp(water + 0.2, 0, 1) * (lake ? 0.75 : 1));
        nextGull = now + (5 + 12 * rng()) * (1.6 - 0.6 * water) * (lake ? 1.35 : 1);
      }

      // the bell tolls occasionally while the train waits (title / end card after a replay)
      if (L.state === 'riding') nextIdleBell = -1;
      else if (nextIdleBell < 0) nextIdleBell = now + 9 + 6 * rng();
      else if (now > nextIdleBell) { bell(now + 0.05, 0.8); bell(now + 2.35, 0.65); nextIdleBell = now + 24 + 14 * rng(); }
    },
  };
}
