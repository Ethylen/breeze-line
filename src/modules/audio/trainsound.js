// The train: standing hum and air-conditioning, doors, horn, traction, rolling noise, rail joints,
// flange noise, viaduct rumble, passing masts, brakes and the arrival sounds.
// Every layer is created with trainLayer(name, interior path, interior level, exterior level); the
// engine's perspective buses then decide how much of "inside" and "outside" the listener hears.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const JOINT_SPACING = 18;     // m, rail length between fishplated joints
// The inverter starts with a little stepped scale (D major pentatonic, like the famous "singing"
// locomotives), then climbs in glides that drop back each time the pulse pattern changes.
const SCALE = [293.66, 329.63, 369.99, 440, 493.88, 587.33];
const STEP_AT = [0.12, 0.45, 1.0, 1.7, 2.5];   // m/s; spaced so the notes fall about half a second apart
function inverterPitch(v) {
  if (v < 3) { let i = 0; while (i < STEP_AT.length && v >= STEP_AT[i]) i++; return SCALE[i]; }
  if (v < 7.5) return lerp(520, 1150, (v - 3) / 4.5);
  if (v < 13) return lerp(640, 1060, (v - 7.5) / 5.5);
  if (v < 19.5) return lerp(500, 820, (v - 13) / 6.5);
  return lerp(400, 560, clamp((v - 19.5) / 8.3, 0, 1.2));
}

export function buildTrain(E) {
  const { ac, g, set, buf, bus, src, layer, trainLayer, wobble, play, rng, deps } = E;
  const { TRAIN, world, CONFIG } = deps;
  const R = CONFIG.ride;
  // The Léman route is a main line: continuously welded rail (only an insulated joint or a thermit weld now and
  // then, and the points of the two station throats), and the passenger chime is the Swiss three-note jingle.
  const welded = !!deps.lake;

  // ---- standing sounds ----------------------------------------------------------------------------
  // transformer / auxiliary converter hum (100 Hz and harmonics) and the roof-mounted HVAC
  const humGain = g.gain(0.05);
  wobble(humGain.gain, src.lfoSlow2, 0.02);
  g.chain(g.osc(g.wave([1, 0.55, 0.3, 0.2, 0.07, 0.1, 0.03, 0.04]), 100), humGain, trainLayer('hum', 'muffled', 0.5, 1));
  const hvac = trainLayer('hvac', 'direct', 1, 0.3);
  const hvacAir = g.gain(0.29);
  wobble(hvacAir.gain, src.lfoSlow, 0.05);
  // two decorrelated streams left and right, so the saloon has some width
  g.chain(src.pinkB, g.filter('highpass', 140, 0.6), g.filter('lowpass', 3000, 0.5), g.pan(-0.6), hvacAir);
  g.chain(src.pinkA, g.filter('highpass', 160, 0.6), g.filter('lowpass', 2700, 0.5), g.pan(0.6), hvacAir);
  hvacAir.connect(hvac);
  g.chain(g.osc(g.wave([1, 0.35, 0.5, 0.12, 0.1]), 171), g.gain(0.006), hvac);      // blower blade tone

  // ---- one-shots on the ride timeline ---------------------------------------------------------------
  const doors = trainLayer('doors', 'direct', 0.85, 0.7);
  const horn = trainLayer('horn', 'muffled', 0.6, 1.5);
  const air = trainLayer('air', 'direct', 0.45, 1);
  const chime = trainLayer('chime', 'direct', 1, 0.1);
  let doppler = 1;
  E.timeline.push(
    { t: R.doorsCloseStart, fn: (when) => play(buf.doorClose, doors, { when, gain: 0.8 }) },
    { t: R.departAt - 0.46, fn: (when) => play(buf.horn, horn, { when, gain: 0.7, rate: doppler, reverb: 0.3 }) },
    { t: R.departAt - 0.2, fn: (when) => play(buf.hiss, air, { when, gain: 0.3, rate: 1.3 }) },        // brakes release
    { t: R.arriveAt + 0.02, fn: (when) => play(buf.clunk, doors, { when, gain: 0.3, rate: 0.8 }) },    // the stop settles
    { t: R.arriveAt + 0.2, fn: (when) => play(buf.hiss, air, { when, gain: 0.55 }) },
    { t: R.arriveAt + 0.36, fn: (when) => play(buf.chime, chime, { when, gain: 0.5 }) },
    { t: R.doorsOpenStart + 0.04, fn: (when) => play(buf.doorOpen, doors, { when, gain: 0.8 }) },
  );

  // ---- traction ---------------------------------------------------------------------------------------
  const traction = trainLayer('traction', 'muffled', 0.9, 2.2);
  const invBP = g.filter('bandpass', 800, 0.7), invGain = g.gain(0), invRipple = g.gain(0.8);
  const inv1 = g.osc(g.wave([1, 0.62, 0.33, 0.2, 0.12, 0.08, 0.05]), SCALE[0]);
  const ripple = g.osc('sine', 20);                         // torque ripple roughens the whine
  g.chain(ripple, g.gain(0.2), invRipple.gain);
  inv1.connect(invBP);
  g.chain(invBP, invRipple, invGain, traction);
  const gear = g.osc(g.wave([1, 0.4, 0.22, 0.1]), 40), gearGain = g.gain(0);
  g.chain(gear, gearGain, traction);

  // ---- rolling ------------------------------------------------------------------------------------------
  const roll = trainLayer('rolling', 'muffled', 0.3, 1);          // wheel-rail roar as heard from outside
  const rollBP = g.filter('bandpass', 500, 0.5), rollGain = g.gain(0), sizzle = g.gain(0);
  g.chain(src.pinkA, g.filter('highpass', 170, 0.6), rollBP, rollGain, roll);
  g.chain(src.whiteB, g.filter('bandpass', 3300, 0.8), sizzle, roll);
  const rumble = trainLayer('rumble', 'direct', 1, 0);            // structure-borne rumble + air rush in the saloon
  const rumbleLP = g.filter('lowpass', 150, 0.7), rumbleGain = g.gain(0), rumbleRough = g.gain(1);
  wobble(rumbleRough.gain, src.lfoFast, 0.3);
  const rumbleSide = g.filter('lowpass', 210, 0.7);                // a second, decorrelated stream for width
  g.chain(src.brownA, g.pan(-0.5), rumbleLP);
  g.chain(src.brownB, rumbleSide, g.gain(0.7), g.pan(0.6), rumbleRough);
  g.chain(rumbleLP, g.filter('peaking', 72, 1.4, 3), rumbleRough, rumbleGain, rumble);
  const aero = g.gain(0);
  // slight wheel flats: a once-per-revolution throb on the roar and the rumble
  const wheel = g.osc('sine', 1), throbRoll = g.gain(0), throbRumble = g.gain(0);
  g.chain(wheel, throbRoll, rollGain.gain);
  g.chain(wheel, throbRumble, rumbleGain.gain);
  g.chain(src.pinkB, g.filter('bandpass', 430, 0.5), g.filter('lowpass', 1500, 0.5), aero, rumble);

  // ---- rail joints --------------------------------------------------------------------------------------
  // One gain + panner per bogie (long-lived); each wheel crossing a joint is a tiny buffer source.
  const clackInt = layer('clack', bus.intMuffled), clackExt = layer('clack', bus.extOut);
  const bogies = [];
  const axles = [];                                               // distance of every axle behind the nose
  for (let k = 0; k < TRAIN.carCount; k++) {
    for (let b = 0; b < 2; b++) {
      const input = g.gain(1), gInt = g.gain(0), gExt = g.gain(0), pan = g.pan(0);
      g.chain(input, gInt, clackInt);
      g.chain(input, gExt, pan, clackExt);
      bogies.push({ input, gInt, gExt, pan });
      const pivot = TRAIN.carLength / 2 + k * TRAIN.carPitch + (b ? TRAIN.bogieOffset : -TRAIN.bogieOffset);
      for (const half of [-0.5, 0.5]) axles.push({ offset: pivot + half * TRAIN.wheelbase, bogie: k * 2 + b, done: 0 });
    }
  }
  const specialJoints = world.bridge ? [world.bridge.s0, world.bridge.s1] : [];       // expansion joints at the viaduct ends
  // welded rail: which of the 18 m positions still has something to hit, and how hard (0 = nothing)
  const throat0 = world.stations[0].stopS, throat1 = world.stations[1].stopS - TRAIN.length;
  function weldedJoint(n, h) {
    const s = n * JOINT_SPACING;
    const points = Math.max(smooth(throat0 + 20, throat0 + 45, s) * (1 - smooth(throat0 + 120, throat0 + 170, s)),
      smooth(throat1 - 190, throat1 - 140, s) * (1 - smooth(throat1 - 40, throat1 - 15, s)));
    const k = Math.abs(Math.sin(n * 78.233) * 12543.531) % 1;
    if (points > 0.5) return k < 0.6 ? 0.75 : 0;                   // crossing noses and switch blades of the station throat
    return k < 0.13 ? 0.34 + 0.2 * h : 0;                          // an insulated joint, a weld that has dipped
  }
  function scheduleJoints(L, now, look) {
    const v = L.speed;
    for (let i = 0; i < axles.length; i++) {
      const a = axles[i], p = L.s - a.offset, ahead = p + v * look;
      if (!(a.done >= p - 1 && a.done <= p + 40)) a.done = p;       // first frame or a seek
      if (v > 0.4) {
        const dest = bogies[a.bogie].input;
        for (let n = Math.floor(a.done / JOINT_SPACING) + 1; n * JOINT_SPACING <= ahead; n++) {
          const h = Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;          // every joint has its own voice
          if (welded) {
            const hard = weldedJoint(n, h);
            if (hard > 0) play(buf.clack[Math.floor(h * 31 + i) % buf.clack.length], dest, { when: now + Math.max(0, n * JOINT_SPACING - p) / v, rate: 0.84 + 0.16 * h + 0.03 * (i % 3), gain: hard });
            continue;
          }
          play(buf.clack[Math.floor(h * 31 + i) % buf.clack.length], dest, { when: now + Math.max(0, n * JOINT_SPACING - p) / v, rate: 0.9 + 0.2 * h + 0.03 * (i % 3) });
        }
        for (let j = 0; j < specialJoints.length; j++) {
          const sj = specialJoints[j];
          if (sj > a.done && sj <= ahead) play(buf.clunk, dest, { when: now + Math.max(0, sj - p) / v, rate: 0.95 + 0.04 * (i % 4), gain: 0.8 });
        }
      }
      a.done = Math.max(a.done, ahead);
    }
  }

  // ---- curves, viaduct, masts, brakes ---------------------------------------------------------------------
  const flange = trainLayer('flange', 'direct', 0.3, 1);
  const flangeHiss = g.gain(0), flangeSing = g.gain(0), singBP = g.filter('bandpass', 2950, 34);
  g.chain(src.whiteB, g.filter('bandpass', 4700, 1.4), flangeHiss, flange);
  g.chain(src.whiteA, singBP, flangeSing, flange);

  const bridge = trainLayer('bridge', 'direct', 1, 1.5);
  const bridgeGain = g.gain(0);
  [[52, 5, 1], [87, 6, 0.75], [139, 7, 0.5], [211, 6, 0.3]].forEach(([f, q, a]) => g.chain(src.brownB, g.filter('bandpass', f, q), g.gain(a), bridgeGain));
  bridgeGain.connect(bridge);

  const mastBP = g.filter('bandpass', 560, 1.1), mastGain = g.gain(0), mastPan = g.pan(0);
  g.chain(src.pinkA, mastBP, g.filter('lowpass', 1500, 0.6), mastGain, mastPan, trainLayer('masts', 'direct', 1, 0));
  let masts = Array.isArray(deps.masts) && deps.masts.length > 3 ? deps.masts.map((m) => m.s).filter(Number.isFinite).sort((a, b) => a - b) : null;
  if (!masts) { masts = []; for (let s = 20; s < world.track.length; s += 50) masts.push(s); }
  let mastDone = -1e9;
  function scheduleMasts(L, now) {
    const p = L.listenerS, v = L.speed, ahead = p + v * 0.6;
    if (!(mastDone >= p - 2 && mastDone <= p + 60)) mastDone = p;
    if (L.inside && v > 4) {
      for (let i = 0; i < masts.length; i++) {
        const s = masts[i];
        if (s <= mastDone) continue;
        if (s > ahead) break;
        const tc = now + (s - p) / v, w = clamp(3.2 / v, 0.09, 0.45), t0 = Math.max(now, tc - w);
        const dir = L.tangentPan >= 0 ? 1 : -1;
        mastGain.gain.setTargetAtTime(2.1 * Math.pow(L.speedN, 1.4), t0, w / 3);
        mastGain.gain.setTargetAtTime(0, tc + 0.1 * w, w / 2.5);
        mastBP.frequency.setTargetAtTime(760, t0, 0.01);
        mastBP.frequency.setTargetAtTime(420, tc - 0.3 * w, w / 2);
        mastPan.pan.setTargetAtTime(-0.6 * dir, t0, 0.005);
        mastPan.pan.setTargetAtTime(0.6 * dir, tc - 0.5 * w, w / 2.5);
      }
    }
    mastDone = Math.max(mastDone, ahead);
  }

  const brake = trainLayer('brake', 'direct', 0.35, 1);
  const squealA = g.filter('bandpass', 2140, 80), squealB = g.filter('bandpass', 3310, 70), squealGain = g.gain(0);
  g.chain(src.whiteA, squealA, squealGain);
  g.chain(src.whiteB, squealB, g.gain(0.5), squealGain);
  squealGain.connect(brake);

  let load = 0;
  // Léman: buf.chime is the C - F - F jingle, and it also announces the departure, just before the doors beep.
  // (Not a timeline event: the sound engine may wake up a few frames after the ride clock has left zero.)
  let jingleArmed = true, jingleT = -1;
  return {
    seek() { for (const a of axles) a.done = NaN; mastDone = NaN; },

    update(L, now) {
      const v = L.speed, sn = L.speedN, inside = L.inside;
      if (welded) {
        if (L.t < jingleT - 1e-3) jingleArmed = true;                 // the clock went back: a replay
        jingleT = L.t;
        if (jingleArmed && L.t >= 0 && L.state === 'riding') {
          if (L.t < 0.7) play(buf.chime, chime, { when: now + 0.02, gain: 0.4 });
          jingleArmed = false;
        }
      }
      doppler = inside ? 1 : L.doppler;

      // standing sounds are masked once the train is rolling
      set(humGain.gain, 0.05 * (1 - 0.5 * sn) - 0.01, 0.3);

      // traction: loudest under full current, a trace of gear whine with speed
      const target = clamp(Math.abs(L.accel) / 1.5, 0, 1) * (L.accel < 0 ? 0.7 : 1);
      load += (target - load) * Math.min(1, L.dt * 6);
      const f = inverterPitch(v) * doppler;
      set(inv1.frequency, f, 0.016);
      set(invBP.frequency, clamp(f * 1.5, 350, 2200), 0.05);
      set(ripple.frequency, 18 + 25 * v, 0.05);
      set(invGain.gain, 0.2 * Math.sqrt(load) * (0.55 + 0.45 * (1 - sn)), 0.1);   // current is high from the first metre
      set(gear.frequency, Math.max(30, 38 * v) * doppler, 0.04);
      set(gearGain.gain, 0.06 * Math.pow(sn, 1.3) * (0.4 + 0.6 * load), 0.1);

      // rolling noise: louder and brighter with speed; the open deck of the viaduct adds to it
      const onDeck = 1 + 0.5 * L.bridge;
      set(rollBP.frequency, 420 + 1300 * sn, 0.1);
      const rollLevel = 2.0 * Math.pow(sn, 1.6) * onDeck, rumbleLevel = 0.42 * Math.pow(sn, 1.25);
      set(rollGain.gain, rollLevel, 0.1);
      set(wheel.frequency, Math.max(0.5, v / (2 * Math.PI * TRAIN.wheelRadius)), 0.1);
      set(throbRoll.gain, 0.14 * rollLevel, 0.1);
      set(throbRumble.gain, 0.18 * rumbleLevel, 0.1);
      set(sizzle.gain, 0.35 * sn * sn, 0.1);
      set(rumbleLP.frequency, 120 + 180 * sn, 0.1);
      set(rumbleGain.gain, rumbleLevel, 0.1);
      set(aero.gain, 0.28 * sn * sn, 0.1);

      // rail joints
      const hit = (0.3 + 0.7 * Math.pow(sn, 0.8)) * onDeck;
      for (let i = 0; i < bogies.length; i++) {
        const b = bogies[i];
        set(b.gInt.gain, 1.25 * hit / (1 + (L.bogieAlong[i] / 7) ** 2), 0.05);
        set(b.gExt.gain, 2.0 * hit / Math.sqrt(1 + (L.bogieDist[i] / 6) ** 2), 0.05);
        set(b.pan.pan, L.bogiePan[i], 0.05);
      }
      scheduleJoints(L, now, clamp(L.dt * 3, 0.1, 0.35));

      // flange contact in the curves
      const fl = L.curve * sn;
      set(flangeHiss.gain, 1.0 * fl, 0.2);
      set(flangeSing.gain, 3 * fl * L.curve, 0.3);
      set(singBP.frequency, 2950 * (1 + 0.05 * (L.gust - 0.5)), 0.5);

      // hollow rumble of the viaduct (inside: strongest while the listener's own car is on it)
      set(bridgeGain.gain, 1.6 * L.bridge * (inside ? 0.45 + 0.55 * L.onBridge : 1) * (0.25 + 0.75 * sn), 0.12);

      scheduleMasts(L, now);

      // light squeal of the last metres
      const sq = L.accel < -0.02 ? smooth(2.0, 1.0, v) * smooth(0.02, 0.22, v) : 0;
      set(squealGain.gain, 5 * sq, 0.08);
      set(squealA.frequency, 2140 * (1 + 0.035 * (1 - v / 2)), 0.1);
      set(squealB.frequency, 3310 * (1 + 0.03 * (1 - v / 2)), 0.1);
    },
  };
}
