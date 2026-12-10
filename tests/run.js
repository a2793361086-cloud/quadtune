// Run: node tests/run.js
const path = require('path');
['boards', 'data', 'cli', 'blackbox', 'tune', 'setup', 'extras'].forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const assert = require('assert');
const FPV = globalThis.FPV;

const quad = { propSize: 5, blades: 3, cells: 6, hv: false, auw: 600, kv: 1750, poles: 14, frame: 'rigid', motors: 'new', props: 'good', mount: 'soft', cap: 'yes', bidir: 'yes', style: 'freestyle', skill: 'experienced', symptoms: [] };

// --- tune engine
const t = FPV.computeTune(quad);
const get = (r, n) => r.changes.find((c) => c.name === n).value;
assert(get(t, 'p_roll') >= 40 && get(t, 'p_roll') <= 55, 'p_roll sane for 5"');
assert(get(t, 'd_roll') >= get(t, 'd_min_roll'), 'D max >= D min');
assert(get(t, 'gyro_lpf1_dyn_max_hz') > get(t, 'gyro_lpf1_dyn_min_hz'));
assert.strictEqual(get(t, 'dshot_bidir'), 'ON');
t.changes.forEach((c) => assert.notStrictEqual(FPV.clampSetting(c.name, c.value), null, 'in range/known: ' + c.name));

const noisy = FPV.computeTune({ ...quad, frame: 'flexy', motors: 'bad', props: 'bad', bidir: 'no', mount: 'hard' });
assert(get(noisy, 'gyro_lpf1_dyn_min_hz') < get(t, 'gyro_lpf1_dyn_min_hz'), 'noisy => lower gyro filter freq');
assert(get(noisy, 'd_min_roll') < get(t, 'd_min_roll'), 'noisy => less D');
assert(noisy.warnings.length >= 3);
const whoop = FPV.computeTune({ ...quad, propSize: 1.6, cells: 1, auw: 35, kv: 25000 });
assert(get(whoop, 'gyro_lpf1_dyn_min_hz') > get(t, 'gyro_lpf1_dyn_min_hz'), 'small props => higher filter freq');
assert(get(FPV.computeTune({ ...quad, symptoms: ['hot'] }), 'd_min_roll') < get(t, 'd_min_roll'), 'hot motors => less D');

assert.strictEqual(get(FPV.computeTune({ ...quad, capacity: 500 }), 'battery_capacity'), 500);
assert(!FPV.computeTune(quad).changes.some((c) => c.name === 'battery_capacity'), 'no capacity => no setting');
// --- AI guard rails
assert.strictEqual(FPV.clampSetting('p_roll', 9999), 200);
assert.strictEqual(FPV.clampSetting('rm_rf', 1), null);
assert.strictEqual(FPV.clampSetting('gyro_lpf1_type', 'bogus'), null);

// --- CLI patcher
const dump = `# Betaflight / STM32F405 (S405) 4.5.1 Jun 12 2024 / 10:00:00 (abc) MSP API: 1.46
board_name SPEEDYBEEF405V3
# feature
feature -RX_PARALLEL_PWM
feature RX_SERIAL
# serial
serial 0 1 115200 57600 0 115200
serial 5 64 115200 57600 0 115200
# master
set gyro_lpf1_dyn_min_hz = 200
set motor_poles = 14

profile 0

# profile 0
set p_roll = 40
set d_min_pitch = 30

# rateprofile 0
rateprofile 0
set roll_rc_rate = 100
`;
const p = FPV.cli.parse(dump);
assert.strictEqual(p.version, '4.5.1');
assert.strictEqual(p.board, 'SPEEDYBEEF405V3');
const ops = t.changes.map((c) => ({ t: 'set', name: c.name, value: c.value, why: c.why }));
const r = FPV.cli.applyOps(dump, ops, { profile: 0 });
const lines = r.text.split('\n');
const idx = (s) => lines.findIndex((l) => l === s);
assert(idx(`set gyro_lpf1_dyn_min_hz = ${get(t, 'gyro_lpf1_dyn_min_hz')}`) > 0, 'master set updated in place');
assert(idx(`set p_roll = ${get(t, 'p_roll')}`) > idx('profile 0'), 'profile set updated inside profile');
assert(idx('set i_roll = ' + get(t, 'i_roll')) > idx('profile 0') && idx('set i_roll = ' + get(t, 'i_roll')) < idx('rateprofile 0'), 'new profile key inserted before rateprofile');
assert(idx('set dyn_notch_q = ' + get(t, 'dyn_notch_q')) < idx('profile 0'), 'new master key inserted before profile block');
assert(lines.filter((l) => l.startsWith('set p_roll')).length === 1, 'no duplicate');
assert(lines[lines.length - 1] === 'save');
assert(r.changes.find((c) => c.name === 'p_roll').before === '40');

// --- setup
const board = FPV.BOARDS.find((b) => b.id === 'SPBE_SPEEDYBEEF405V3');
const s = FPV.buildSetup({ board, assignments: [{ device: 'rx_crsf', uart: 2 }, { device: 'gps', uart: 3 }], clearUnassigned: true, hv: false, arm: true, angle: true });
assert(s.ops.some((o) => o.t === 'serial' && o.id === 1 && o.line.startsWith('serial 1 64 ')), 'CRSF on UART2 => serial 1 mask 64');
assert(s.ops.some((o) => o.t === 'serial' && o.id === 3 && / 1 115200/.test(o.line)), 'Bluetooth UART4 kept as MSP');
assert(s.ops.some((o) => o.t === 'set' && o.name === 'serialrx_provider' && o.value === 'CRSF'));
const bad = FPV.checkAssignments(board, [{ device: 'rx_crsf', uart: 2 }, { device: 'gps', uart: 2 }]);
assert(FPV.BOARDS.length > 500, 'board db loaded');
assert(bad.some((w) => /both/.test(w)), 'conflict detected');
const patch = FPV.cli.buildPatch(ops.concat(s.ops), { profile: 0 });
assert(/profile 0\n/.test(patch) && patch.trim().endsWith('save'));
// --- blackbox analysis (synthetic CSV logs)
function synthLog({ sigma, sine, satur, chops }) {
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
  const rate = 2000, n = rate * 20;
  const rows = ['loopIteration, time (us), gyroADC[0], gyroADC[1], gyroADC[2], rcCommand[0], rcCommand[1], rcCommand[3], setpoint[0], setpoint[1], motor[0], motor[1], motor[2], motor[3]'];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const g0 = sigma * gauss() + (sine ? sine * Math.sin(2 * Math.PI * 45 * t) : 0);
    const g1 = sigma * gauss();
    let thr = 1300; if (chops) thr = (Math.floor(t * 2) % 2 === 0) ? 1700 : 1200;
    const m = satur ? 2047 : 1200 + Math.round(20 * Math.sin(t));
    rows.push([i, Math.round(t * 1e6), g0.toFixed(2), g1.toFixed(2), 0, 0, 0, thr, 0, 0, m, m, m, m].join(', '));
  }
  return rows.join('\n');
}
const bbClean = FPV.blackbox.analyze(synthLog({ sigma: 0.5 }));
assert(bbClean.ok, 'clean log parses: ' + bbClean.error);
assert(Math.abs(bbClean.stats.rate - 2000) < 5, 'sample rate detected');
assert(bbClean.noiseT < 0.7, 'clean log => low noise level, got ' + bbClean.noiseT);
const bbNoisy = FPV.blackbox.analyze(synthLog({ sigma: 8 }));
assert(bbNoisy.noiseT > 1.3, 'noisy log => high noise level, got ' + bbNoisy.noiseT);
assert(!bbClean.symptoms.includes('oscillation'), 'no false oscillation on clean log');
const bbOsc = FPV.blackbox.analyze(synthLog({ sigma: 0.5, sine: 30 }));
assert(bbOsc.symptoms.includes('oscillation'), '45 Hz sine => oscillation');
const bbSat = FPV.blackbox.analyze(synthLog({ sigma: 0.5, satur: true }));
assert(bbSat.findings.some((f) => /full power/.test(f.text)), 'motor saturation flagged');
assert(!FPV.blackbox.analyze('H Product:Blackbox flight data recorder by Nicholas Sherlock\n' + 'x'.repeat(300)).ok, 'raw bbl rejected');
assert(!FPV.blackbox.analyze('a,b,c\n1,2,3\n' + 'x'.repeat(300)).ok, 'bad csv rejected');
const tn = FPV.computeTune({ ...quad, noiseT: 2 });
assert(get(tn, 'gyro_lpf1_dyn_min_hz') < get(t, 'gyro_lpf1_dyn_min_hz'), 'measured high noise => lower gyro filter');
assert(tn.notes.some((x) => /Blackbox/.test(x)));

// --- stick rates + rateprofile patching + checklist
const rops = FPV.ratesOps('freestyle');
assert(rops.some((o) => o.name === 'roll_srate' && o.value === 70) && rops.some((o) => o.name === 'rates_type' && o.value === 'ACTUAL'));
assert.strictEqual(FPV.scopeOf('roll_srate'), 'rateprofile');
assert.strictEqual(FPV.scopeOf('p_roll'), 'profile');
assert.strictEqual(FPV.scopeOf('motor_pwm_protocol'), 'master');
const rpatch = FPV.cli.buildPatch(rops, { profile: 0, rateProfile: 0 });
assert(/rateprofile 0\nset rates_type = ACTUAL\nset roll_rc_rate = 10/.test(rpatch), 'rate block in patch');
const rdump = '# Betaflight / STM32F405 (S405) 4.5.1\nset motor_pwm_protocol = DSHOT300\nprofile 0\nset p_roll = 45\nrateprofile 0\nset roll_srate = 50\nset roll_expo = 0\nsave\n';
const rr = FPV.cli.applyOps(rdump, rops, { profile: 0, rateProfile: 0 });
assert(/set roll_srate = 70/.test(rr.text) && !/set roll_srate = 50/.test(rr.text), 'existing rate edited in place');
assert(/rateprofile 0[\s\S]*set pitch_srate = 70[\s\S]*save/.test(rr.text), 'new rate lines go inside rateprofile block');
assert(rr.text.indexOf('set pitch_srate') > rr.text.indexOf('rateprofile 0'), 'rate line after its header');
assert(!/profile 0[\s\S]*set roll_rc_rate[\s\S]*rateprofile 0/.test(rr.text.replace(/rateprofile 0[\s\S]*/, '')), 'no rate lines in PID profile block');
assert.strictEqual(FPV.suggestRates({ propSize: 1.6, style: 'freestyle', skill: 'beginner' }), 'whoop');
assert.strictEqual(FPV.suggestRates({ propSize: 5, style: 'race', skill: 'experienced' }), 'race');
const cl = FPV.buildChecklist({ quad: { cells: 3, bidir: 'unsure', cap: 'no' }, capacity: 500, setup: true, angle: true });
assert(cl.length === 3 && cl[0].items.some((i) => /Remove the propellers/.test(i)) && cl[0].items.some((i) => /500 mAh/.test(i)));

// --- every BNF preset is complete and produces a clamped, valid tune
const seenIds = new Set();
FPV.PRESETS.forEach((p) => {
  assert(!seenIds.has(p.id), 'unique preset id ' + p.id); seenIds.add(p.id);
  ['propSize', 'blades', 'cells', 'capacity', 'auw', 'kv', 'poles', 'frame', 'motors', 'props', 'mount', 'cap', 'bidir', 'style', 'skill'].forEach((k) => assert(p.fields[k] !== undefined, p.id + ' has ' + k));
  assert(FPV.PROP_SIZES.some((s) => s.v === p.fields.propSize), p.id + ' prop size is a known option');
  assert(p.specs && p.verify.length && p.sources.length && p.keepPorts === true, p.id + ' has specs/verify/sources');
  const tp = FPV.computeTune({ ...p.fields, symptoms: [] });
  tp.changes.forEach((c) => assert.notStrictEqual(FPV.clampSetting(c.name, c.value), null, p.id + ' ' + c.name));
  assert(get(tp, 'd_roll') >= get(tp, 'd_min_roll'), p.id + ' D max >= D min');
});
assert(FPV.PRESETS.length >= 14, 'preset count');
FPV.PRESETS.forEach((p) => {
  const w = FPV.computeTune({ ...p.fields, symptoms: [] }).warnings.filter((x) => /Check the (cell|weight)|dangerous|underpowered/.test(x));
  assert.strictEqual(w.length, 0, p.id + ' triggers a sanity warning: ' + w.join(' / '));
});
assert(FPV.computeTune({ ...quad, cells: 2 }).warnings.some((x) => /underpowered/.test(x)), '5" on 2S warns');
assert(FPV.computeTune({ ...quad, propSize: 1.6, cells: 4, auw: 30 }).warnings.some((x) => /dangerous/.test(x)), 'whoop on 4S warns');

console.log('All tests passed.');
