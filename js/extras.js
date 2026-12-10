// Beginner extras: stick-rate presets and a personalised pre-flight checklist.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});

  // "Actual" rates: rc_rate = centre sensitivity (deg/s) / 10, srate = max rate (deg/s) / 10, expo in percent.
  FPV.RATE_PRESETS = [
    { id: 'beginner', name: 'Beginner – gentle (centre 70°/s, max 400°/s)', center: 70, max: 400, expo: 20 },
    { id: 'whoop', name: 'Tiny whoop – indoor (centre 100°/s, max 600°/s)', center: 100, max: 600, expo: 10 },
    { id: 'cinematic', name: 'Cinematic – smooth (centre 50°/s, max 300°/s)', center: 50, max: 300, expo: 30 },
    { id: 'freestyle', name: 'Freestyle (centre 100°/s, max 700°/s)', center: 100, max: 700, expo: 10 },
    { id: 'race', name: 'Racing – fast (centre 150°/s, max 800°/s)', center: 150, max: 800, expo: 0 },
  ];

  FPV.ratesOps = function (id) {
    const r = FPV.RATE_PRESETS.find((x) => x.id === id);
    if (!r) return [];
    const why = (axis) => `${r.name.split(' (')[0]} stick feel (${axis})`;
    const ops = [{ t: 'set', name: 'rates_type', value: 'ACTUAL', why: 'Rates shown in real degrees per second' }];
    ['roll', 'pitch', 'yaw'].forEach((a) => {
      ops.push({ t: 'set', name: `${a}_rc_rate`, value: Math.round(r.center / 10), why: why(a) });
      ops.push({ t: 'set', name: `${a}_srate`, value: Math.round(r.max / 10), why: why(a) });
      ops.push({ t: 'set', name: `${a}_expo`, value: r.expo, why: why(a) });
    });
    return ops;
  };

  // Plain-language problem descriptions -> the symptom flags the tune engine understands.
  FPV.symptomsFromText = function (text) {
    const t = String(text || '').toLowerCase(), out = new Set();
    const has = (re) => re.test(t);
    if (has(/\b(hot|overheat\w*|burn\w*|too warm|melt\w*)\b.*\b(motor|esc)|\b(motor|esc)s?\b.*\b(hot|overheat\w*|burn\w*|warm)\b/)) out.add('hot');
    if (has(/prop ?wash|descent wobble|wobbl\w* (on|when|during) (descen|throttle|punch)|jello on desc/)) out.add('propwash');
    if (has(/bounce ?back|bounces? back|overshoot|rebound/)) out.add('bounceback');
    if (has(/oscillat|vibrat|shak(e|ing)|buzz\w*|jitter\w*|wobbl\w*|resonan\w*/) && !out.has('propwash')) out.add('oscillation');
    if (has(/sluggish|slow to respond|laggy|mushy|soft(ly)? (feel|stick)|doesn'?t (respond|snap)/)) out.add('sluggish');
    if (has(/twitch\w*|jerky|too sensitive|nervous|darty/)) out.add('twitchy');
    return Array.from(out);
  };

  // Smooth / Sharp variants for the other two PID profiles (only profile-scoped settings differ; filters are global).
  FPV.profileVariants = function (q, mainIdx) {
    const others = [0, 1, 2].filter((i) => i !== mainIdx);
    const ops = [{ t: 'set', name: 'profile_name', value: 'BALANCED', why: 'Names your main tune so you can tell the profiles apart' }];
    [
      { idx: others[0], name: 'SMOOTH', inp: Object.assign({}, q, { style: 'cinematic', skill: 'beginner' }), why: 'Smooth profile (gentler P/D/feedforward)' },
      { idx: others[1], name: 'SHARP', inp: Object.assign({}, q, { style: 'race', skill: 'experienced' }), why: 'Sharp profile (crisper, more feedforward)' },
    ].forEach((v) => {
      FPV.computeTune(v.inp).changes.filter((c) => FPV.scopeOf(c.name) === 'profile')
        .forEach((c) => ops.push({ t: 'set', name: c.name, value: c.value, why: v.why, profile: v.idx }));
      ops.push({ t: 'set', name: 'profile_name', value: v.name, why: 'Profile name', profile: v.idx });
    });
    return ops;
  };

  // Betaflight "Actual" rates (same maths as the firmware's applyActualRates). x = stick 0..1, result = deg/s.
  FPV.actualRate = function (x, center, max, expo) {
    const e = expo / 100, a = Math.abs(x);
    const curve = a * (Math.pow(x, 5) * e + x * (1 - e));
    return x * center + Math.max(0, max - center) * curve;
  };
  FPV.rateCurveSvg = function (r) {
    const W = 260, H = 130, top = Math.max(r.max, 100);
    const pts = [];
    for (let i = 0; i <= 40; i++) { const x = i / 40; pts.push(`${(x * W).toFixed(1)},${(H - (FPV.actualRate(x, r.center, r.max, r.expo) / top) * (H - 12)).toFixed(1)}`); }
    const lin = `0,${H} ${W},${(H - ((r.max / top) * (H - 12))).toFixed(1)}`;
    return `<svg viewBox="0 0 ${W} ${H + 18}" width="100%" style="max-width:340px" role="img" aria-label="Stick rate curve">` +
      `<rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="currentColor" opacity=".25"/>` +
      `<polyline points="${lin}" fill="none" stroke="currentColor" opacity=".25" stroke-dasharray="4 4"/>` +
      `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--acc)" stroke-width="2.5"/>` +
      `<text x="2" y="${H + 13}" font-size="10" fill="currentColor" opacity=".7">stick centre</text>` +
      `<text x="${W - 2}" y="${H + 13}" font-size="10" text-anchor="end" fill="currentColor" opacity=".7">full stick: ${r.max}°/s</text></svg>`;
  };

  // Which rate preset suits a quad (used to pre-select the dropdown).
  FPV.suggestRates = function (q) {
    if (q.skill === 'beginner' && q.propSize > 2) return 'beginner';
    if (q.propSize <= 1.6) return 'whoop';
    return { race: 'race', cinematic: 'cinematic', longrange: 'cinematic' }[q.style] || 'freestyle';
  };

  // Checklist items: {text, why?} grouped by phase. Built from the user's own answers.
  FPV.buildChecklist = function (o) {
    const q = o.quad || {}, L = { bench: [], first: [], after: [] };
    L.bench.push('Remove the propellers. Keep them off until every item in this section is done.');
    if (o.setup) L.bench.push('Plug in by USB, open Betaflight Configurator, and check the Ports tab matches what you wired (receiver UART set to Serial RX).');
    L.bench.push('Receiver tab: move each stick and confirm the bars move the right way (Roll right = right, Pitch up = up, Yaw right = right, Throttle up = up).');
    L.bench.push('Modes tab: flip your arm switch and check the ARM bar lights up. If you used our setup it is AUX1 high.');
    if (o.angle) L.bench.push('Flip AUX2 and check ANGLE (self-level) lights up. Fly your first packs in Angle.');
    L.bench.push('Motors tab (props OFF, slider at lowest): spin each motor and check it turns the way the arrows in the diagram show. If one is backwards, reverse it in the ESC configurator (Bluejay/BLHeli) or swap two of its three wires.');
    L.bench.push('Set failsafe: turn off your radio with the quad on the bench and props off. The motors must stop. Test this every time you change receiver settings.');
    L.bench.push(`Check battery voltage reads correctly in the OSD/Configurator for ${q.cells || '?'}S${o.capacity ? ' and capacity set to ' + o.capacity + ' mAh' : ''}.`);
    if (q.bidir === 'unsure') L.bench.push('Not sure about bidirectional DShot? Check your ESC firmware (Bluejay / AM32 / BLHeli_32 support it, BLHeli_S stock does not). Then set the "Bidirectional DShot" answer here and regenerate for a cleaner tune.');
    if (q.cap === 'no' && (q.cells || 0) >= 4) L.bench.push('No capacitor on the battery lead? Add a low-ESR capacitor to the ESC power pads to protect the ESC from voltage spikes.');
    L.first.push('Take the quad outside to an open area, put props on the right motors (check the prop direction diagram).');
    L.first.push('Arm in Angle mode, hover at knee height for 10–20 seconds, then land and check every motor and the ESC by touch. Warm is fine, too hot to hold means stop.');
    L.first.push('Listen for buzzing or see jitter: if it twitches or vibrates, land immediately. Come back, tick "Fast oscillations" and regenerate.');
    L.first.push('Test the failsafe outdoors once at low height over grass: switch the radio off and confirm the quad disarms.');
    L.after.push('Fly a full pack in Angle mode, then try Acro in a big open field.');
    L.after.push('Enable blackbox, fly 30+ seconds, export the CSV from Blackbox Explorer and load it into QuadTune to refine the tune.');
    L.after.push('Save a backup: Betaflight CLI > `diff all` > copy to a file.');
    return [
      { title: 'On the bench (props OFF)', items: L.bench },
      { title: 'First flight', items: L.first },
      { title: 'After you fly', items: L.after },
    ];
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
