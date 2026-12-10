// Run: node tests/run.js
const path = require('path');
['boards', 'data', 'cli', 'bbl', 'blackbox', 'tune', 'setup', 'extras'].forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const assert = require('assert');
require(path.join(__dirname, 'firmware-names.js'));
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

assert.strictEqual(get(FPV.computeTune({ ...quad, capacity: 500 }), 'bat_capacity'), 500);
assert(!FPV.computeTune(quad).changes.some((c) => c.name === 'bat_capacity'), 'no capacity => no setting');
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
const stx = FPV.symptomsFromText('My motors get really hot and it has bad propwash, also feels twitchy');
assert(['hot', 'propwash', 'twitchy'].every((x) => stx.includes(x)) && !stx.includes('oscillation'), 'free text -> symptoms: ' + stx);
assert(FPV.symptomsFromText('oscillates at full throttle').includes('oscillation'));
assert.strictEqual(FPV.symptomsFromText('flies great').length, 0);
FPV.PRESETS.forEach((p) => {
  const w = FPV.computeTune({ ...p.fields, symptoms: [] }).warnings.filter((x) => /Check the (cell|weight)|dangerous|underpowered/.test(x));
  assert.strictEqual(w.length, 0, p.id + ' triggers a sanity warning: ' + w.join(' / '));
});
assert(FPV.computeTune({ ...quad, cells: 2 }).warnings.some((x) => /underpowered/.test(x)), '5" on 2S warns');
assert(FPV.computeTune({ ...quad, propSize: 1.6, cells: 4, auw: 30 }).warnings.some((x) => /dangerous/.test(x)), 'whoop on 4S warns');

// --- raw .bbl decoder: round-trip a synthetic log through an independent byte-level encoder
function makeBbl(opts) {
  opts = opts || {};
  let seed = 99; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
  const uvb = (v) => { const o = []; while (v >= 128) { o.push((v % 128) | 128); v = Math.floor(v / 128); } o.push(v); return o; };
  const svb = (v) => uvb(v >= 0 ? v * 2 : -v * 2 - 1);
  const tag88 = (vs) => { let tag = 0; const o = []; vs.forEach((v, i) => { if (v !== 0) { tag |= 1 << i; o.push(...svb(v)); } }); return [tag, ...o]; };
  const le = (v, n) => { const o = []; for (let i = 0; i < n; i++) o.push((v >> (8 * i)) & 255); return o; };
  const tag23 = (v) => {
    const fit = (lo, hi) => v.every((x) => x >= lo && x <= hi);
    if (fit(-2, 1)) return [((v[0] & 3) << 4) | ((v[1] & 3) << 2) | (v[2] & 3)];
    if (fit(-8, 7)) return [(1 << 6) | (v[0] & 15), ((v[1] & 15) << 4) | (v[2] & 15)];
    if (fit(-32, 31)) return [(2 << 6) | (v[0] & 63), v[1] & 63, v[2] & 63];
    const sel = v.map((x) => (x >= -128 && x <= 127 ? 0 : x >= -32768 && x <= 32767 ? 1 : x >= -8388608 && x <= 8388607 ? 2 : 3));
    const o = [(3 << 6) | sel[0] | (sel[1] << 2) | (sel[2] << 4)];
    v.forEach((x, i) => o.push(...le(x, sel[i] + 1)));
    return o;
  };
  const tag416 = (v) => {
    const sel = v.map((x) => (x === 0 ? 0 : x >= -8 && x <= 7 ? 1 : x >= -128 && x <= 127 ? 2 : 3));
    const nibs = [];
    v.forEach((x, i) => { if (sel[i] === 1) nibs.push(x & 15); else if (sel[i] === 2) nibs.push((x >> 4) & 15, x & 15); else if (sel[i] === 3) nibs.push((x >> 12) & 15, (x >> 8) & 15, (x >> 4) & 15, x & 15); });
    if (nibs.length % 2) nibs.push(0);
    const o = [sel[0] | (sel[1] << 2) | (sel[2] << 4) | (sel[3] << 6)];
    for (let i = 0; i < nibs.length; i += 2) o.push((nibs[i] << 4) | nibs[i + 1]);
    return o;
  };
  const names = ['loopIteration', 'time', 'gyroADC[0]', 'gyroADC[1]', 'gyroADC[2]', 'rcCommand[0]', 'rcCommand[1]', 'rcCommand[2]', 'rcCommand[3]', 'setpoint[0]', 'setpoint[1]', 'setpoint[2]', 'setpoint[3]', 'motor[0]', 'motor[1]', 'motor[2]', 'motor[3]'];
  const head = [
    'H Product:Blackbox flight data recorder by Nicholas Sherlock', 'H Data version:2', 'H I interval:32', 'H P interval:1/1', 'H minthrottle:1070', ...(opts.pred11 ? ['H motorOutput:48,2047'] : []),
    'H Field I name:' + names.join(','), 'H Field I predictor:0,0,0,0,0,0,0,0,0,0,0,0,0,' + (opts.pred11 ? '11' : '4') + ',5,5,5', 'H Field I encoding:1,1,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0',
    'H Field P name:' + names.join(','), 'H Field P predictor:6,2,3,3,3,1,1,1,1,1,1,1,1,1,5,5,5', 'H Field P encoding:9,0,7,7,7,8,8,8,8,6,6,6,6,0,6,6,6',
  ].join('\n') + '\n';
  const bytes = Array.from(head, (c) => c.charCodeAt(0));
  const truth = { time: [], g0: [], m0: [], m1: [], marks: [] };
  const N = opts.frames || 6000, rate = 2000, sigma = opts.sigma === undefined ? 1 : opts.sigma;
  let prev = null, prev2 = null;
  for (let i = 0; i < N; i++) {
    const g = [Math.round(sigma * gauss()), Math.round(sigma * gauss()), Math.round(sigma * gauss())];
    const rc = [Math.round(20 * gauss()), 0, 0, 1300 + (i % 400)];
    const sp = [Math.round(60 * gauss()), 0, 3, 0];
    if (opts.spikes !== false) { if (i % 97 === 5) g[0] += 700; if (i % 61 === 7) g[1] -= 20; if (i % 53 === 3) rc[1] = 2000; if (i % 41 === 9) rc[0] += 90; }
    const m = 1200 + Math.round(40 * Math.sin(i / 50));
    const mm = [m, m + Math.round(5 * gauss()), m - 7, m + 3];
    const cur = [i, 1000000 + Math.round(i * 1e6 / rate), ...g, ...rc, ...sp, ...mm];
    if (i % 32 === 0) {
      bytes.push(73, ...uvb(cur[0]), ...uvb(cur[1]));
      for (let k = 2; k < 13; k++) bytes.push(...svb(cur[k]));
      bytes.push(...uvb(cur[13] - (opts.pred11 ? 48 : 1070)), ...svb(cur[14] - cur[13]), ...svb(cur[15] - cur[13]), ...svb(cur[16] - cur[13]));
      prev = cur.slice(); prev2 = cur.slice();
    } else {
      bytes.push(80, ...svb(cur[1] - (2 * prev[1] - prev2[1])));
      bytes.push(...tag23([2, 3, 4].map((k) => cur[k] - Math.trunc((prev[k] + prev2[k]) / 2))));
      bytes.push(...tag416([5, 6, 7, 8].map((k) => cur[k] - prev[k])));
      bytes.push(...tag88([9, 10, 11, 12].map((k) => cur[k] - prev[k])));
      bytes.push(...svb(cur[13] - prev[13]));
      bytes.push(...tag88([14, 15, 16].map((k) => cur[k] - cur[13])));
      prev2 = prev; prev = cur;
    }
    if (i === 100) bytes.push(69, 0, ...uvb(cur[1]));
    truth.marks.push(bytes.length - head.length);
    truth.time.push(cur[1]); truth.g0.push(cur[2]); truth.m0.push(cur[13]); truth.m1.push(cur[14]);
  }
  bytes.push(69, 255, ...Array.from('End of log\0', (c) => c.charCodeAt(0)));
  return { bytes: Uint8Array.from(bytes), truth };
}
const bb1 = makeBbl({ frames: 6000 });
assert(FPV.bbl.isBbl(bb1.bytes), 'bbl magic detected');
const dec = FPV.bbl.decode(bb1.bytes);
assert(dec.ok, 'bbl decodes: ' + dec.error);
assert.strictEqual(dec.cols['time(us)'].length, 6000, 'all frames decoded');
assert(dec.cols['time(us)'].every((v, i) => v === bb1.truth.time[i]), 'time round-trips');
assert(dec.cols['gyroadc[0]'].every((v, i) => v === bb1.truth.g0[i]), 'gyro round-trips (2-3S32 + avg2 predictor)');
assert(dec.cols['motor[0]'].every((v, i) => v === bb1.truth.m0[i]) && dec.cols['motor[1]'].every((v, i) => v === bb1.truth.m1[i]), 'motors round-trip (minthrottle/motor0 predictors)');
const bb11 = makeBbl({ frames: 3000, pred11: true });
const dec11 = FPV.bbl.decode(bb11.bytes);
assert(dec11.ok && dec11.cols['motor[0]'].every((v, i) => v === bb11.truth.m0[i]) && dec11.cols['motor[1]'].every((v, i) => v === bb11.truth.m1[i]), 'MINMOTOR predictor (11) + motorOutput header decodes: ' + dec11.error);
const unknownPred = bb1.bytes.slice();
const hdr = Array.from(unknownPred.slice(0, 900), (c) => String.fromCharCode(c)).join('').replace('predictor:0,0,0,0,0,0,0,0,0,0,0,0,0,4,5,5,5', 'predictor:0,0,0,0,0,0,0,0,0,0,0,0,0,4,5,5,99');
const upBytes = Uint8Array.from([...Array.from(hdr, (c) => c.charCodeAt(0)), ...unknownPred.slice(900)]);
const decUp = FPV.bbl.decode(upBytes);
assert(!decUp.ok && /predictor/.test(decUp.error), 'unknown predictor refused: ' + (decUp.error || 'decoded'));
const bbRes = FPV.blackbox.analyzeBytes(makeBbl({ frames: 20000, sigma: 8, spikes: false }).bytes);
assert(bbRes.ok && bbRes.stats.source === 'bbl' && bbRes.noiseT > 1.2, 'analysis runs on a .bbl: ' + bbRes.error);
const damaged = Uint8Array.from(bb1.bytes);
for (let i = 3000; i < 3040; i++) damaged[i * 3] = (damaged[i * 3] + 77) & 255;
const decDmg = FPV.bbl.decode(damaged);
assert(decDmg.ok === true || /damaged|trusted|little/.test(decDmg.error), 'corrupted log is decoded with skips or refused cleanly');
assert(!FPV.bbl.decode(Uint8Array.from(Array.from('H Product:Blackbox\nH Data version:2\nxxxx', (c) => c.charCodeAt(0)))).ok, 'garbage .bbl refused');
assert(!FPV.blackbox.analyzeBytes(Uint8Array.from([1, 2, 3, 4])).ok, 'tiny binary refused');

// --- aux modes: never duplicate an existing mode, reuse free slots, treat 900-900 as empty
const armOp = { t: 'aux', mode: 0, channel: 0, slot: 0, lo: 1700, hi: 2100, label: 'aux ARM', why: 'x' };
const angOp = { t: 'aux', mode: 1, channel: 1, slot: 1, lo: 1700, hi: 2100, label: 'aux ANGLE', why: 'x' };
const auxBase = '# Betaflight / STM32F405 (S405) 4.5.1\nset motor_pwm_protocol = DSHOT300\naux 3 0 4 1700 2100 0 0\naux 1 13 3 1700 2100 0 0\nsave\n';
const a1 = FPV.cli.applyOps(auxBase, [armOp, angOp], { profile: 0 });
assert(!/aux 0 0 0/.test(a1.text) && (a1.text.match(/^aux \d+ 0 /gm) || []).length === 1, 'existing ARM (slot 3, AUX5) is not duplicated');
assert(a1.notes.some((n) => /already set on AUX5/.test(n)), 'tells the user ARM was left alone');
assert(/^aux 0 1 1 1700 2100 0 0$/m.test(a1.text) && /^aux 1 13 3 /m.test(a1.text), 'ANGLE takes free slot 0; BEEPER in slot 1 untouched');
const dumpAux = 'set motor_pwm_protocol = DSHOT300\naux 0 0 0 900 900 0 0\naux 1 0 0 900 900 0 0\nsave\n';
const a2 = FPV.cli.applyOps(dumpAux, [armOp], { profile: 0 });
assert(/^aux 0 0 0 1700 2100 0 0$/m.test(a2.text) && (a2.text.match(/^aux /gm) || []).length === 2, 'empty 900-900 placeholder is reused, not counted as ARM');
assert(/aux 2 35 2 1700 2100 0 0/.test(FPV.buildSetup({ board: { uarts: [1] }, assignments: [], turtle: true }).ops.map((o) => `aux ${o.slot} ${o.mode} ${o.channel} ${o.lo} ${o.hi} 0 0`).join('\n')), 'turtle mode id 35 on AUX3');

// --- the profile selected at `save` is the one we tuned (diff all ends with "restore original profile selection")
const diffAll = ['# Betaflight / STM32F405 (S405) 4.5.1', 'set motor_pwm_protocol = DSHOT300', '', '# profile', 'profile 0', 'set p_roll = 45', '', 'profile 1', 'set p_roll = 40', '', '# restore original profile selection', 'profile 0', '', '# rateprofile', 'rateprofile 0', 'set roll_srate = 50', '', '# restore original rateprofile selection', 'rateprofile 0', '', '# save configuration', 'save'].join('\n');
const lastSel = (txt, kind) => { const m = txt.split('\n').filter((l) => new RegExp('^' + kind + ' \\d+$').test(l.trim())); return m[m.length - 1]; };
const pt = FPV.cli.applyOps(diffAll, [{ t: 'set', name: 'p_roll', value: '52', why: 'x' }], { profile: 1 });
assert(/profile 1\nset p_roll = 52/.test(pt.text), 'edit lands in the profile 1 block');
assert.strictEqual(lastSel(pt.text, 'profile'), 'profile 1', 'restore line now points at the tuned profile 1');
assert.strictEqual(lastSel(FPV.cli.applyOps(diffAll, [{ t: 'set', name: 'p_roll', value: '52', why: 'x' }], { profile: 0 }).text, 'profile'), 'profile 0', 'tuning profile 0 keeps profile 0');
const patch1 = FPV.cli.buildPatch([{ t: 'set', name: 'p_roll', value: '52', why: 'x' }], { profile: 1 });
assert.strictEqual(lastSel(patch1, 'profile'), 'profile 1', 'patch also ends on the tuned profile');
const multi = [{ t: 'set', name: 'p_roll', value: '50', why: 'x' }, { t: 'set', name: 'p_roll', value: '44', why: 'x', profile: 1 }, { t: 'set', name: 'p_roll', value: '58', why: 'x', profile: 2 }];
const mp = FPV.cli.buildPatch(multi, { profile: 0, activeProfile: 0 });
assert(/profile 1\nset p_roll = 44/.test(mp) && /profile 2\nset p_roll = 58/.test(mp), 'multi-profile patch writes profiles 2 and 3');
assert.strictEqual(lastSel(mp, 'profile'), 'profile 0', 'multi-profile patch ends on the main profile, not the last one written');
const mf = FPV.cli.applyOps(diffAll, multi, { profile: 0, activeProfile: 0 });
assert(/profile 2\nset p_roll = 58/.test(mf.text) && lastSel(mf.text, 'profile') === 'profile 0', 'multi-profile full CLI ends on the main profile');
assert(mf.changes.some((c) => c.name === 'p_roll [profile 3]'), 'changes table names the extra profiles');

// --- rate curve matches Betaflight's Actual rates maths
[0, 10, 30, 100].forEach((e) => { assert(Math.abs(FPV.actualRate(1, 100, 700, e) - 700) < 1e-9, 'full stick = max rate at expo ' + e); });
assert.strictEqual(FPV.actualRate(0, 100, 700, 30), 0, 'centre stick = 0');
assert(Math.abs(FPV.actualRate(-1, 100, 700, 30) + 700) < 1e-9, 'symmetric for negative stick');
assert(Math.abs(FPV.actualRate(0.5, 150, 100, 20) - 75) < 1e-9, 'centre > max: linear, no stick-movement term');
assert(FPV.actualRate(0.5, 100, 700, 0) < FPV.actualRate(0.5, 100, 700, 0) + 1 && FPV.actualRate(0.5, 100, 700, 50) < FPV.actualRate(0.5, 100, 700, 0), 'more expo = softer mid-stick');
assert(/<svg/.test(FPV.rateCurveSvg(FPV.RATE_PRESETS[0])), 'rate curve renders');
// --- smooth/sharp profile variants
const variants = FPV.profileVariants({ ...quad, symptoms: [] }, 0);
const vs = (n, idx) => Number(variants.find((o) => o.name === n && o.profile === idx).value);
assert(variants.some((o) => o.name === 'profile_name' && o.profile === undefined && o.value === 'BALANCED'), 'main profile is named');
assert(vs('p_roll', 1) < vs('p_roll', 2), 'smooth profile has lower P than sharp');
assert(variants.every((o) => o.profile === undefined || [1, 2].includes(o.profile)), 'only the other two profiles are written');
assert(variants.every((o) => FPV.scopeOf(o.name) === 'profile'), 'variants only touch profile-scoped settings');
assert(FPV.profileVariants({ ...quad, symptoms: [] }, 2).some((o) => o.profile === 0) && FPV.profileVariants({ ...quad, symptoms: [] }, 2).some((o) => o.profile === 1), 'variants avoid the chosen profile');

// --- Betaflight 2025.12+ naming and battery_profile block (checked against the firmware's settings table)
assert.strictEqual(FPV.firmwareScheme('2025.12.1'), 'mid'); assert.strictEqual(FPV.firmwareScheme('2026.6.2'), 'new'); assert.strictEqual(FPV.firmwareScheme('2026.12.2'), 'new'); assert.strictEqual(FPV.firmwareScheme('4.5.1'), 'old'); assert.strictEqual(FPV.firmwareScheme('4.3.2'), 'old'); assert.strictEqual(FPV.firmwareScheme(null), null);
assert.strictEqual(FPV.scopeOf('vbat_max_cell_voltage'), 'master', '4.x keeps vbat settings global');
FPV.setFirmware('new');
assert.strictEqual(FPV.scopeOf('bat_capacity'), 'batteryprofile'); assert.strictEqual(FPV.scopeOf('vbat_max_cell_voltage'), 'batteryprofile');
assert.strictEqual(FPV.scopeOf('d_max_roll'), 'profile'); assert.strictEqual(FPV.scopeOf('d_roll'), 'profile');
const newOps = FPV.adaptOps(FPV.computeTune({ ...quad, capacity: 500, symptoms: [] }).changes.map((c) => ({ t: 'set', name: c.name, value: c.value })).concat([{ t: 'set', name: 'bat_capacity', value: 500 }]), 'new');
const nv = (n) => Number(newOps.find((o) => o.name === n).value);
assert(!newOps.some((o) => ['d_min_roll', 'd_min_pitch', 'battery_capacity'].includes(o.name)), 'old names are gone');
assert(nv('d_max_roll') >= nv('d_roll') && nv('d_max_pitch') >= nv('d_pitch'), 'D max (d_max_*) is at least the base D (d_*)');
assert.strictEqual(newOps.filter((o) => o.name === 'd_roll').length, 1, 'no duplicate d_roll after renaming');
assert.strictEqual(FPV.adaptOps([{ t: 'set', name: 'd_roll', value: '40' }], 'old')[0].name, 'd_roll', 'old firmware untouched');
const newDump = ['# Betaflight / STM32G473 (S473) 2026.6.2', 'set motor_pwm_protocol = DSHOT300', '', 'profile 0', 'set d_roll = 30', 'set d_max_roll = 40', '', '# restore original profile selection', 'profile 0', '', 'battery_profile 0', 'set bat_capacity = 450', 'set vbat_max_cell_voltage = 420', '', '# restore original battery_profile selection', 'battery_profile 0', '', 'save'].join('\n');
const nb = FPV.cli.applyOps(newDump, [{ t: 'set', name: 'bat_capacity', value: '500', why: 'x' }, { t: 'set', name: 'vbat_max_cell_voltage', value: '435', why: 'x' }], { profile: 0 });
assert(/set bat_capacity = 500/.test(nb.text) && (nb.text.match(/set bat_capacity/g) || []).length === 1, 'bat_capacity edited inside its battery_profile block');
assert(/set vbat_max_cell_voltage = 435/.test(nb.text) && (nb.text.match(/set vbat_max_cell_voltage/g) || []).length === 1, 'vbat edited in place, not duplicated as a global');
assert(/battery_profile 0\nset bat_capacity = 500/.test(FPV.cli.buildPatch([{ t: 'set', name: 'bat_capacity', value: '500' }], {})), 'patch writes a battery_profile block');
FPV.setFirmware('mid');
assert.strictEqual(FPV.scopeOf('bat_capacity'), 'master', '2025.12 still keeps battery settings global');
assert.strictEqual(FPV.adaptOps([{ t: 'set', name: 'd_min_roll', value: '30' }, { t: 'set', name: 'd_roll', value: '40' }], 'mid').map((o) => o.name).join(), 'd_roll,d_max_roll', 'mid renames D settings');
FPV.setFirmware('old');
assert.strictEqual(FPV.scopeOf('vbat_max_cell_voltage'), 'master');

// --- every setting the app can emit exists in the real firmware (old and new naming)
const emitted = (scheme, fwVersion) => {
  FPV.setFirmware(scheme);
  const ops = [];
  FPV.PRESETS.forEach((p) => { FPV.computeTune({ ...p.fields, symptoms: ['hot', 'propwash', 'bounceback', 'oscillation', 'sluggish', 'twitchy'] }).changes.forEach((c) => ops.push({ t: 'set', name: c.name })); });
  FPV.computeTune({ ...quad, capacity: 500, symptoms: [] }).changes.forEach((c) => ops.push({ t: 'set', name: c.name }));
  FPV.RATE_PRESETS.forEach((r) => FPV.ratesOps(r.id).forEach((o) => ops.push(o)));
  FPV.profileVariants({ ...quad, symptoms: [] }, 0).forEach((o) => ops.push(o));
  FPV.DEVICES.forEach((d) => FPV.buildSetup({ board: { uarts: [1, 2, 3, 4, 5, 6] }, assignments: [{ device: d.id, uart: 1 }], clearUnassigned: true, hv: true, arm: true, angle: true, turtle: true, beeper: true, gpsRescue: true, propSize: 5, fwVersion }).ops.forEach((o) => ops.push(o)));
  const names = new Set(FPV.adaptOps(ops, scheme).filter((o) => o.t === 'set').map((o) => o.name));
  FPV.setFirmware('old');
  return names;
};
[['old', ['4.3', '4.4', '4.5']], ['mid', ['2025.12']], ['new', ['2026.6', '2026.12']]].forEach(([scheme, keys]) => {
  keys.forEach((key) => {
    const names = [...emitted(scheme, key === '4.3' ? '4.3.2' : undefined)]; // 4.3 names the GPS rescue height differently
    const valid = new Set(globalThis.FW_NAMES[key]);
    const bad = names.filter((n) => !valid.has(n));
    assert.strictEqual(bad.length, 0, `names not in Betaflight ${key}: ${bad.join(', ')}`);
  });
});
// the AI whitelist only allows real settings too (old naming)
Object.keys(FPV.RANGES).forEach((n) => assert(globalThis.FW_NAMES['4.5'].includes(n), 'RANGES name exists in 4.5: ' + n));

// --- CLI health check
const badCli = ['# Betaflight / STM32F405 (S405) 4.5.1', 'set motor_pwm_protocol = DSHOT300', 'set dshot_bidir = OFF', 'set rpm_filter_harmonics = 3', 'set debug_mode = GYRO_SCALED', 'set vbat_min_cell_voltage = 280', 'set vbat_warning_cell_voltage = 270', 'set motor_poles = 12', 'serial 0 66 115200 57600 0 115200', '', 'save'].join('\n');
const dr = FPV.doctor(badCli, { poles: 14 }).map((f) => f.text).join('\n');
['No ARM switch', 'RPM filter does nothing|rpm_filter_harmonics is set but', 'debug_mode is GYRO_SCALED', 'vbat_min_cell_voltage is 2.8', 'not above the minimum', 'motor_poles = 12', 'UART1 is set to GPS and serial receiver'].forEach((re) => assert(new RegExp(re).test(dr), 'doctor finds: ' + re));
const goodCli = ['# Betaflight / STM32F405 (S405) 4.5.1', 'set motor_pwm_protocol = DSHOT300', 'set dshot_bidir = ON', 'set rpm_filter_harmonics = 3', 'set motor_poles = 14', 'aux 0 0 0 1700 2100 0 0', 'serial 1 64 115200 57600 0 115200', 'save'].join('\n');
assert.strictEqual(FPV.doctor(goodCli, { poles: 14 }).filter((f) => f.level === 'warn').length, 0, 'clean CLI has no warnings');
assert(!FPV.doctor('set p_roll = 45\nset motor_pwm_protocol = DSHOT300\n', null).some((f) => /ARM/.test(f.text)), 'partial paste does not claim ARM is missing');
assert(FPV.doctor(goodCli + '\naux 5 0 3 1700 2100 0 0', null).some((f) => /more than once/.test(f.text)), 'duplicate ARM flagged');
assert.strictEqual(FPV.doctor('', null).length, 0);

// --- flight-time estimate stays in a believable range for every preset and needs weight + capacity
assert.strictEqual(FPV.flightTime({ ...quad, auw: 0, capacity: 500 }), null); assert.strictEqual(FPV.flightTime({ ...quad, auw: 600, capacity: 0 }), null);
FPV.PRESETS.forEach((p) => { const m = FPV.flightTime(p.fields); assert(m > 1.5 && m < 15, `${p.id} flight time ${m && m.toFixed(1)} min is plausible`); });
assert(FPV.flightTime({ ...quad, capacity: 1500 }) > FPV.flightTime({ ...quad, capacity: 1000 }), 'bigger battery flies longer');
assert(FPV.flightTime({ ...quad, capacity: 1300, style: 'race' }) < FPV.flightTime({ ...quad, capacity: 1300, style: 'cinematic' }), 'racing drains faster than cinematic');

// --- GPS rescue only applies when a GPS is assigned
const gpsOn = FPV.buildSetup({ board: { uarts: [1, 2, 3, 4] }, assignments: [{ device: 'gps', uart: 3 }], gpsRescue: true, propSize: 5 });
assert(gpsOn.ops.some((o) => o.name === 'failsafe_procedure' && o.value === 'GPS-RESCUE') && gpsOn.warnings.some((w) => /GPS Rescue is on/.test(w)), 'GPS rescue set up');
assert(!FPV.buildSetup({ board: { uarts: [1, 2, 3, 4] }, assignments: [], gpsRescue: true }).ops.some((o) => o.name === 'failsafe_procedure'), 'no GPS => no rescue');
const gps43 = FPV.buildSetup({ board: { uarts: [1, 2, 3, 4] }, assignments: [{ device: 'gps', uart: 3 }], gpsRescue: true, fwVersion: '4.3.2' }).ops.map((o) => o.name);
assert(gps43.includes('gps_rescue_initial_alt') && !gps43.includes('gps_rescue_return_alt'), '4.3 uses gps_rescue_initial_alt');
assert(gpsOn.ops.some((o) => o.name === 'gps_rescue_return_alt'), '4.4+ uses gps_rescue_return_alt');
assert(!FPV.buildSetup({ board: { uarts: [1, 2, 3, 4] }, assignments: [{ device: 'gps', uart: 3 }] }).ops.some((o) => o.name === 'failsafe_procedure'), 'rescue is opt-in');

console.log('All tests passed.');
