// Run: node tests/run.js
const path = require('path');
['boards', 'data', 'cli', 'tune', 'setup'].forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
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
console.log('All tests passed.');
