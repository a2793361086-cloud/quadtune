// Tuning engine: build description -> PID + filter settings (Betaflight 4.3+ names).
(function (root) {
  const FPV = (root.FPV = root.FPV || {});

  // Baselines per prop size (5" ≈ Betaflight 4.4 defaults). Values are linearly interpolated between anchors.
  const ANCH = [
    { s: 1.6, dminR: 32, dminP: 36, pR: 55, pP: 58, iR: 95, iP: 100, fR: 130, fP: 135, auw: 35, fs: 1.5, nMin: 200, nMax: 1000 },
    { s: 2, dminR: 34, dminP: 38, pR: 56, pP: 60, iR: 96, iP: 101, fR: 130, fP: 135, auw: 110, fs: 1.4, nMin: 150, nMax: 900 },
    { s: 3, dminR: 33, dminP: 37, pR: 52, pP: 56, iR: 92, iP: 97, fR: 128, fP: 133, auw: 250, fs: 1.2, nMin: 130, nMax: 800 },
    { s: 4, dminR: 31, dminP: 35, pR: 49, pP: 53, iR: 88, iP: 93, fR: 124, fP: 129, auw: 380, fs: 1.1, nMin: 110, nMax: 700 },
    { s: 5, dminR: 30, dminP: 34, pR: 47, pP: 50, iR: 85, iP: 90, fR: 120, fP: 125, auw: 600, fs: 1.0, nMin: 100, nMax: 600 },
    { s: 7, dminR: 28, dminP: 32, pR: 42, pP: 45, iR: 78, iP: 82, fR: 100, fP: 105, auw: 950, fs: 0.8, nMin: 70, nMax: 450 },
  ];
  const interp = (size, key) => {
    if (size <= ANCH[0].s) return ANCH[0][key];
    const last = ANCH[ANCH.length - 1];
    if (size >= last.s) return last[key];
    for (let i = 0; i < ANCH.length - 1; i++) {
      const a = ANCH[i], b = ANCH[i + 1];
      if (size >= a.s && size <= b.s) return a[key] + ((b[key] - a[key]) * (size - a.s)) / (b.s - a.s);
    }
    return last[key];
  };

  // Filter presets at 5": [clean, average, noisy]
  const PRE = {
    g1min: [350, 250, 150], g1max: [700, 500, 350], g2: [700, 500, 350],
    d1min: [100, 75, 60], d1max: [180, 150, 110], d2: [200, 150, 110],
    q: [350, 300, 250],
    cntRpm: [2, 3, 3], cntNoRpm: [3, 4, 5],
  };
  const lerp3 = (a, t) => (t <= 1 ? a[0] + (a[1] - a[0]) * t : a[1] + (a[2] - a[1]) * (t - 1));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rnd = Math.round;

  const STYLE = {
    freestyle: { p: 1.0, i: 1.0, d: 1.0, f: 1.0, gain: 37, adv: 20, label: 'Freestyle' },
    race: { p: 1.05, i: 1.05, d: 0.95, f: 1.15, gain: 30, adv: 10, label: 'Racing' },
    cinematic: { p: 0.9, i: 0.95, d: 1.0, f: 0.7, gain: 30, adv: 20, label: 'Cinematic' },
    longrange: { p: 0.85, i: 0.95, d: 0.9, f: 0.6, gain: 25, adv: 20, label: 'Long range' },
  };

  function computeTune(inp) {
    const size = inp.propSize || 5;
    const cells = inp.cells || 6;
    const st = STYLE[inp.style] || STYLE.freestyle;
    const sym = new Set(inp.symptoms || []);
    const rpmOn = inp.bidir === 'yes';
    const warnings = [], notes = [], out = [];
    const add = (name, value, why) => out.push({ name, value, why });

    // ---- 1. How noisy is this build? (0 = clean, 2 = very noisy)
    const frameS = { rigid: 0, ok: 1, flexy: 2.5 }[inp.frame] ?? 1;
    const motorS = { new: 0, used: 1, bad: 3 }[inp.motors] ?? 0;
    const propS = { good: 0, nicked: 1, bad: 2.5 }[inp.props] ?? 0;
    const mountS = inp.mount === 'soft' ? 0 : 1;
    const capS = inp.cap === 'no' && cells >= 4 ? 1 : 0;
    let score = frameS + motorS + propS + mountS + capS;
    if (sym.has('hot')) score += 1.2;
    if (!rpmOn) score += 2;
    let t = clamp(score / 3, 0, 2);
    // A measured noise level from a blackbox log is blended in (50/50) so one odd log can't swing the filters.
    if (typeof inp.noiseT === 'number' && Number.isFinite(inp.noiseT)) {
      const est = t; t = clamp((t + inp.noiseT) / 2, 0, 2);
      notes.push(`Blackbox log measured noise level ${inp.noiseT.toFixed(1)} (build estimate was ${est.toFixed(1)}); filters use the average.`);
    }
    const noiseLabel = t < 0.7 ? 'Clean' : t < 1.4 ? 'Average' : 'Noisy';

    // ---- 2. PID multipliers
    const volt = clamp(1.12 - 0.02 * cells, 0.95, 1.1);
    const typAuw = interp(size, 'auw');
    const wf = inp.auw > 0 ? clamp(1 + 0.35 * (inp.auw / typAuw - 1), 0.9, 1.12) : 1;
    const bf = { 2: 0.95, 3: 1.0, 4: 1.05 }[inp.blades] ?? 1;
    const mul = { p: 1, i: 1, d: 1, f: 1 };
    const reasons = [];
    if (inp.skill === 'beginner') { mul.d *= 0.95; mul.p *= 0.97; reasons.push('beginner-safe (slightly softer P/D)'); }
    if (sym.has('hot')) { mul.d *= 0.92; reasons.push('hot motors → less D'); }
    if (sym.has('propwash')) { mul.d *= t < 1.5 ? 1.08 : 1.0; reasons.push(t < 1.5 ? 'propwash → more D' : 'propwash, but build is noisy so D not raised'); }
    if (sym.has('bounceback')) { mul.d *= 1.06; mul.i *= 0.92; reasons.push('bounceback → more D, less I'); }
    if (sym.has('oscillation')) { mul.p *= 0.92; mul.d *= 0.92; reasons.push('oscillations → less P/D'); }
    if (sym.has('sluggish')) { mul.f *= 1.15; mul.p *= 1.04; reasons.push('sluggish → more feedforward'); }
    if (sym.has('twitchy')) { mul.f *= 0.85; reasons.push('twitchy → less feedforward'); }

    const noiseD = t > 1 ? 1 - 0.12 * (t - 1) : 1;
    const base = `${size}" ${cells}S ${st.label.toLowerCase()}` + (reasons.length ? ' · ' + reasons.join(', ') : '');
    const P = (k) => rnd(interp(size, k) * volt * wf * bf * st.p * mul.p);
    const I = (k) => rnd(interp(size, k) * wf * st.i * mul.i);
    const Dmin = (k) => rnd(interp(size, k) * volt * wf * bf * st.d * mul.d * noiseD);
    const F = (k) => rnd(interp(size, k) * st.f * mul.f);

    const pR = P('pR'), pP = P('pP'), iR = I('iR'), iP = I('iP');
    const dminR = Dmin('dminR'), dminP = Dmin('dminP');
    const dmaxMul = t > 1.5 ? 1.15 : 1.3;
    // Explicit values require the simplified sliders to be off, otherwise Betaflight overwrites them.
    add('simplified_pids_mode', 'OFF', 'Use the exact PID numbers below instead of the sliders');
    add('simplified_gyro_filter', 'OFF', 'Use the exact gyro filter numbers below');
    add('simplified_dterm_filter', 'OFF', 'Use the exact D-term filter numbers below');
    add('p_roll', pR, base); add('p_pitch', pP, base);
    add('i_roll', iR, 'Holds attitude; scaled with weight'); add('i_pitch', iP, 'Holds attitude; scaled with weight');
    add('d_min_roll', dminR, 'Base damping (D at rest)'); add('d_min_pitch', dminP, 'Base damping (D at rest)');
    add('d_roll', rnd(dminR * dmaxMul), 'D boost during fast stick moves / propwash (D Max)');
    add('d_pitch', rnd(dminP * dmaxMul), 'D boost during fast stick moves / propwash (D Max)');
    add('p_yaw', rnd(pR * 0.95), 'Yaw is usually a touch lower than roll'); add('i_yaw', iR, 'Yaw hold');
    add('d_yaw', 0, 'Yaw rarely needs D'); add('f_yaw', F('fR'), 'Yaw feedforward');
    add('f_roll', F('fR'), 'Feedforward = snappier stick response'); add('f_pitch', F('fP'), 'Feedforward = snappier stick response');
    add('d_max_gain', rnd(st.gain * (t > 1 ? 0.8 : 1)), 'How eagerly D Max kicks in');
    add('d_max_advance', st.adv, 'D Max stick-movement anticipation');
    if (inp.capacity > 0) add('battery_capacity', Math.round(inp.capacity), 'Lets the OSD show mAh used and a battery gauge');
    add('vbat_sag_compensation', 100, 'Keeps the quad feeling the same as the battery drains');

    // ---- 3. Filters
    const fs = interp(size, 'fs');
    const s = (a) => lerp3(a, t) * fs;
    const g1min = rnd(s(PRE.g1min)), g1max = Math.max(rnd(s(PRE.g1max)), g1min + 50);
    const d1min = rnd(s(PRE.d1min)), d1max = Math.max(rnd(s(PRE.d1max)), d1min + 20);
    add('gyro_lpf1_static_hz', 0, 'Dynamic gyro filter is used instead');
    add('gyro_lpf1_dyn_min_hz', g1min, `Gyro filter for a ${noiseLabel.toLowerCase()} build (lower = smoother, more delay)`);
    add('gyro_lpf1_dyn_max_hz', g1max, 'Gyro filter at full throttle');
    add('gyro_lpf1_type', 'PT1', 'Lowest-delay filter type');
    add('gyro_lpf2_static_hz', rnd(s(PRE.g2)), 'Second gyro filter, catches leftover high-frequency noise');
    add('gyro_lpf2_type', 'PT1', 'Lowest-delay filter type');
    add('dterm_lpf1_static_hz', d1min, 'Matches dynamic minimum');
    add('dterm_lpf1_dyn_min_hz', d1min, 'D-term is noise sensitive – filtered harder than gyro');
    add('dterm_lpf1_dyn_max_hz', d1max, 'D-term filter at full throttle');
    add('dterm_lpf1_type', t > 1.5 ? 'PT2' : 'PT1', t > 1.5 ? 'Steeper filter for very noisy builds' : 'Lowest-delay filter type');
    add('dterm_lpf2_static_hz', rnd(s(PRE.d2)), 'Second D-term filter');
    add('dterm_lpf2_type', 'PT1', 'Lowest-delay filter type');

    // Dynamic notch range from motor KV × voltage (fundamental motor frequency at full throttle)
    let nMax = interp(size, 'nMax');
    if (inp.kv > 0) {
      const fund = (inp.kv * cells * (inp.hv ? 3.85 : 3.7)) / 60;
      nMax = clamp(rnd((fund * 0.85) / 50) * 50, 300, 1000);
    }
    const nMin = rnd(interp(size, 'nMin'));
    nMax = Math.max(nMax, nMin + 150);
    add('dyn_notch_count', rnd(lerp3(rpmOn ? PRE.cntRpm : PRE.cntNoRpm, t)), rpmOn ? 'RPM filter does most work; dynamic notch cleans the rest' : 'No RPM filter, so more notches are needed');
    add('dyn_notch_q', rnd(lerp3(PRE.q, t)), 'Notch width (lower = wider, more phase delay)');
    add('dyn_notch_min_hz', nMin, `Lowest noise frequency expected for ${size}" props`);
    add('dyn_notch_max_hz', nMax, inp.kv > 0 ? `From ${inp.kv}KV × ${cells}S motor frequency` : 'Typical for this prop size');
    if (rpmOn) {
      add('dshot_bidir', 'ON', 'Bidirectional DShot gives real motor RPM to the RPM filter');
      add('rpm_filter_harmonics', 3, 'Filters motor noise and its first 2 harmonics');
      add('motor_poles', inp.poles || 14, 'Must match motor magnet count (14 for most 5" motors)');
    } else {
      add('dshot_bidir', 'OFF', 'Not supported / unknown ESC firmware');
      add('rpm_filter_harmonics', 0, 'RPM filter needs bidirectional DShot');
    }

    // ---- 4. Warnings & notes
    notes.push(`Noise estimate: ${noiseLabel} (score ${score.toFixed(1)}). Filters were set for that.`);
    if (!rpmOn) warnings.push('RPM filter is OFF. Flashing Bluejay / AM32 / BLHeli_32 ESC firmware that supports bidirectional DShot is the single biggest tune upgrade (cleaner motors, less D lag).');
    if (inp.motors === 'bad') warnings.push('Bent/gritty/hot motors cause vibration no filter fully hides. Replace them first.');
    if (inp.props === 'bad') warnings.push('Damaged or unbalanced props add heavy noise. Fit new props before flying this tune.');
    if (inp.frame === 'flexy') warnings.push('A flexy frame resonates and can cause oscillations. Check screws and arm play; consider a stiffer frame.');
    if (t > 1.5) warnings.push('Build is very noisy; D gain was reduced. Do a short, low hover first and feel the motors for heat.');
    if (inp.kv > 0 && inp.kv * cells * (inp.hv ? 3.85 : 3.7) * size > 270000) warnings.push('KV × voltage is very high for this prop size: expect hot motors and aggressive throttle response.');
    // Combinations that are usually a wrong answer on the form
    if (size >= 5 && cells <= 2) warnings.push(`A ${size}" quad on ${cells}S is badly underpowered. Check the battery cell count (most 5" quads use 4S–6S).`);
    if (size >= 6 && cells <= 3) warnings.push(`${size}" props normally need 4S or more. Check the cell count.`);
    if (size <= 1.6 && cells >= 3) warnings.push(`Tiny whoops run on 1S (some 2S). ${cells}S would be dangerous for these motors and ESC. Check the cell count.`);
    if (size > 1.6 && size <= 2.5 && cells >= 5) warnings.push(`${cells}S is very high for ${size}" props. Check the cell count.`);
    if (inp.auw > 0 && size <= 1.6 && inp.auw > 80) warnings.push(`${inp.auw} g is heavy for a tiny whoop. Check the weight (it is in grams).`);
    if (inp.auw > 0 && size >= 5 && inp.auw < 150) warnings.push(`${inp.auw} g is very light for a ${size}" quad. Check the weight (it is in grams).`);
    if (inp.skill === 'beginner') notes.push('Beginner mode: P/D were reduced ~3–5% for forgiveness. Do a low hover test, land, and check motor temperature before real flying.');
    notes.push('First flight check: hover 20 s, land, touch the motors. If you cannot hold them, tick "Hot motors" and regenerate. Make sure props are OFF while testing on the bench.');
    return { changes: out, warnings, notes, summary: { t, score, noiseLabel, rpmOn } };
  }

  FPV.computeTune = computeTune;
})(typeof globalThis !== 'undefined' ? globalThis : this);
