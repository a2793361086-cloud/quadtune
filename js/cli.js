// Betaflight CLI parser + patcher. Edits a pasted `diff all` / `dump` in place, or builds a patch script.
// Handles three firmware "blocks": PID profile, rate profile and (Betaflight 2025.12+) battery profile.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});

  // Settings that live inside a PID profile block (everything else is global "master").
  const PROFILE_KEY = /^(?:[pidf]_(?:roll|pitch|yaw)|d_min_\w+|d_max_\w+|dterm_\w+|feedforward_\w+|anti_gravity_\w+|iterm_\w+|simplified_(?!gyro)\w+|tpa_\w+|vbat_sag_compensation|dyn_idle_\w+|throttle_boost\w*|motor_output_limit|thrust_linear|abs_control_gain|use_integrated_yaw|crash_recovery\w*|auto_profile_cell_count|profile_name)$/;
  // Stick-rate settings live in a "rateprofile" block.
  const RATE_KEY = /^(?:rates_type|(?:roll|pitch|yaw)_(?:rc_rate|expo|srate|rate_limit)|thr_mid|thr_expo|throttle_limit_\w+|rate_profile_name)$/;
  // Betaflight 2025.12+ moved these into a "battery_profile" block (older firmware keeps them global).
  const BATTERY_KEY = /^(?:bat_capacity|vbat_(?:max|full|min|warning)_cell_voltage|cbat_alert_percent|force_battery_cell_count|battery_profile_name)$/;
  const HEADER = { profile: 'profile', rateprofile: 'rateprofile', batteryprofile: 'battery_profile' };
  let batteryBlock = false;

  // Three firmware generations (checked against the release tags' settings tables):
  //   'old' = 4.3 – 4.5: d_min_*, global battery settings
  //   'mid' = 2025.12.x: D renamed (d_* base, d_max_* max), battery settings still global
  //   'new' = 2026.6 and later: D renamed, battery settings live in a battery_profile block
  FPV.setFirmware = (scheme) => { batteryBlock = scheme === 'new'; };
  FPV.firmwareScheme = (version) => {
    if (!version) return null;
    const [maj, min] = String(version).split('.').map(Number);
    if (maj > 2026 || (maj === 2026 && min >= 6)) return 'new';
    return maj >= 2025 ? 'mid' : 'old';
  };

  FPV.scopeOf = (name) => (RATE_KEY.test(name) ? 'rateprofile' : batteryBlock && BATTERY_KEY.test(name) ? 'batteryprofile' : PROFILE_KEY.test(name) ? 'profile' : 'master');

  // Firmware 2025.12+ renamed the D settings: the old "D max" (d_roll) is now d_max_roll, the old "D min" (d_min_roll) is d_roll.
  FPV.adaptOps = function (ops, scheme) {
    if (scheme !== 'mid' && scheme !== 'new') return ops;
    const map = { d_roll: 'd_max_roll', d_pitch: 'd_max_pitch', d_min_roll: 'd_roll', d_min_pitch: 'd_pitch' };
    return ops.map((o) => (o.t === 'set' && map[o.name.toLowerCase()] ? Object.assign({}, o, { name: map[o.name.toLowerCase()] }) : o));
  };

  function parse(text) {
    const rows = String(text || '').replace(/\r/g, '').split('\n');
    let scope = 'master', version = null, board = null, m;
    const lines = rows.map((raw) => {
      const t = raw.trim();
      const o = { raw, kind: 'other', scope };
      if ((m = t.match(/^#\s*Betaflight\s*\/.*?(\d+\.\d+\.\d+)/i))) version = m[1];
      if ((m = t.match(/^board_name\s+(\S+)/i))) board = m[1];
      if ((m = t.match(/^profile\s+(\d+)$/i))) { scope = 'profile:' + m[1]; Object.assign(o, { kind: 'profile', scope, n: +m[1] }); }
      else if ((m = t.match(/^rateprofile\s+(\d+)$/i))) { scope = 'rateprofile:' + m[1]; Object.assign(o, { kind: 'rateprofile', scope, n: +m[1] }); }
      else if ((m = t.match(/^battery_profile\s+(\d+)$/i))) { scope = 'batteryprofile:' + m[1]; Object.assign(o, { kind: 'batteryprofile', scope, n: +m[1] }); }
      else if ((m = t.match(/^set\s+(\w+)\s*=\s*(.*)$/i))) Object.assign(o, { kind: 'set', name: m[1].toLowerCase(), value: m[2].trim() });
      else if ((m = t.match(/^feature\s+(-?)(\w+)/i))) Object.assign(o, { kind: 'feature', name: m[2].toUpperCase(), on: !m[1] });
      else if ((m = t.match(/^serial\s+(\d+)\s+/i))) Object.assign(o, { kind: 'serial', id: +m[1] });
      else if (/^save\s*$/i.test(t)) o.kind = 'save';
      else if (/^batch\s+end/i.test(t)) o.kind = 'batchend';
      return o;
    });
    return { lines, version, board };
  }

  const isCommentOrBlank = (s) => s.trim() === '' || s.trim().startsWith('#');
  const BLOCKS = ['profile', 'rateprofile', 'batteryprofile'];

  function applyOps(text, ops, opt) {
    opt = opt || {};
    const P = opt.profile || 0, RP = opt.rateProfile || 0, BP = opt.batteryProfile || 0;
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const changes = [], notes = [];

    const trimmedEnd = () => { let e = lines.length; while (e > 0 && lines[e - 1].trim() === '') e--; return e; };
    const backOver = (i) => { while (i > 0 && isCommentOrBlank(lines[i - 1])) i--; return i; };
    const endIndex = (p) => {
      let i = p.lines.findIndex((l) => l.kind === 'batchend');
      if (i < 0) i = p.lines.findIndex((l) => l.kind === 'save');
      return i < 0 ? trimmedEnd() : backOver(i);
    };
    const masterInsert = (p) => {
      const i = p.lines.findIndex((l) => BLOCKS.includes(l.kind));
      return i < 0 ? endIndex(p) : backOver(i);
    };

    for (const op of ops) {
      const p = parse(lines.join('\n'));
      if (op.t === 'set') {
        const name = op.name.toLowerCase();
        const val = String(op.value);
        const sc = FPV.scopeOf(name);
        const inBlock = sc !== 'master';
        const kind = sc;
        const idx = sc === 'rateprofile' ? RP : sc === 'batteryprofile' ? BP : op.profile !== undefined ? op.profile : P;
        const label = sc === 'profile' && idx !== P ? `${name} [profile ${idx + 1}]` : name;
        const wanted = inBlock ? kind + ':' + idx : 'master';
        const i = p.lines.findIndex((l) => l.kind === 'set' && l.name === name && l.scope === wanted);
        const line = `set ${name} = ${val}`;
        if (i >= 0) {
          if (p.lines[i].value.toLowerCase() !== val.toLowerCase()) {
            changes.push({ name: label, before: p.lines[i].value, after: val, why: op.why, ai: op.ai });
            lines[i] = line;
          }
        } else {
          changes.push({ name: label, before: null, after: val, why: op.why, ai: op.ai });
          if (!inBlock) lines.splice(masterInsert(p), 0, line);
          else {
            const h = p.lines.findIndex((l) => l.kind === kind && l.scope === kind + ':' + idx);
            if (h < 0) lines.splice(endIndex(p), 0, `${HEADER[kind]} ${idx}`, line);
            else {
              let e = p.lines.findIndex((l, k) => k > h && [...BLOCKS, 'save', 'batchend'].includes(l.kind));
              e = e < 0 ? trimmedEnd() : backOver(e);
              lines.splice(e, 0, line);
            }
          }
        }
      } else if (op.t === 'feature') {
        const line = `feature ${op.on ? '' : '-'}${op.name}`;
        const i = p.lines.findIndex((l) => l.kind === 'feature' && l.name === op.name);
        if (i >= 0) {
          if (p.lines[i].on !== op.on) { changes.push({ name: 'feature ' + op.name, before: p.lines[i].on ? 'ON' : 'OFF', after: op.on ? 'ON' : 'OFF', why: op.why }); lines[i] = line; }
        } else {
          changes.push({ name: 'feature ' + op.name, before: null, after: op.on ? 'ON' : 'OFF', why: op.why });
          lines.splice(masterInsert(p), 0, line);
        }
      } else if (op.t === 'serial') {
        const i = p.lines.findIndex((l) => l.kind === 'serial' && l.id === op.id);
        const norm = (s) => s.trim().replace(/\s+/g, ' ');
        if (i >= 0) {
          if (norm(p.lines[i].raw) !== norm(op.line)) { changes.push({ name: 'serial ' + op.id, before: norm(p.lines[i].raw), after: op.line, why: op.why }); lines[i] = op.line; }
        } else {
          changes.push({ name: 'serial ' + op.id, before: null, after: op.line, why: op.why });
          lines.splice(masterInsert(p), 0, op.line);
        }
      } else if (op.t === 'aux') {
        // Betaflight ORs every range given to one mode, so never add a second ARM/ANGLE/... line.
        const rows = [];
        p.lines.forEach((l, i) => {
          const m = l.raw.trim().match(/^aux\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/i);
          if (m) rows.push({ i, slot: +m[1], mode: +m[2], ch: +m[3], lo: +m[4], hi: +m[5] });
        });
        const active = rows.filter((r) => r.hi > r.lo); // a zero-width range is an unused slot in a `dump`
        const have = active.find((r) => r.mode === op.mode);
        if (have) notes.push(`${op.label} is already set on AUX${have.ch + 1} in your CLI, so it was left alone.`);
        else {
          const used = new Set(active.map((r) => r.slot));
          let slot = 0;
          while (used.has(slot) && slot < 20) slot++;
          if (slot >= 20) notes.push(`No free mode slot for ${op.label}.`);
          else {
            const line = `aux ${slot} ${op.mode} ${op.channel} ${op.lo} ${op.hi} 0 0`;
            const placeholder = rows.find((r) => r.slot === slot);
            changes.push({ name: op.label, before: null, after: line, why: op.why });
            if (placeholder) lines[placeholder.i] = line; else lines.splice(masterInsert(p), 0, line);
          }
        }
      } else if (op.t === 'raw') {
        const i = p.lines.findIndex((l) => l.raw.startsWith(op.prefix));
        if (i >= 0) {
          if (lines[i].trim() !== op.line) { changes.push({ name: op.label || op.prefix.trim(), before: lines[i].trim(), after: op.line, why: op.why }); lines[i] = op.line; }
        } else {
          changes.push({ name: op.label || op.prefix.trim(), before: null, after: op.line, why: op.why });
          lines.splice(masterInsert(p), 0, op.line);
        }
      }
    }

    // Whatever profile is selected when `save` runs is what the quad boots into. A real `diff all` ends with
    // "restore original profile selection" lines, so point those at the profile we tuned (or add them).
    const touches = (sc) => ops.some((o) => o.t === 'set' && FPV.scopeOf(o.name.toLowerCase()) === sc);
    const finalSelect = (kind, idx) => {
      const p = parse(lines.join('\n'));
      let last = -1;
      p.lines.forEach((l, i) => { if (l.kind === kind) last = i; });
      const saveAt = () => { const s = p.lines.findIndex((l) => l.kind === 'save' || l.kind === 'batchend'); return s < 0 ? trimmedEnd() : backOver(s); };
      if (last < 0) { lines.splice(saveAt(), 0, `${HEADER[kind]} ${idx}`); return; }
      if (p.lines[last].n === idx) return;
      const setsAfter = p.lines.some((l, i) => i > last && l.kind === 'set' && l.scope.startsWith(kind + ':'));
      if (setsAfter) lines.splice(saveAt(), 0, `${HEADER[kind]} ${idx}`);
      else lines[last] = `${HEADER[kind]} ${idx}`;
    };
    if (touches('profile')) finalSelect('profile', opt.activeProfile !== undefined ? opt.activeProfile : P);
    if (touches('rateprofile')) finalSelect('rateprofile', RP);
    if (touches('batteryprofile')) finalSelect('batteryprofile', BP);
    if (!lines.some((l) => /^save\s*$/i.test(l.trim()))) lines.push('', 'save');
    return { text: lines.join('\n'), changes, notes };
  }

  // A standalone script with only our changes – safest thing for a beginner to paste.
  function buildPatch(ops, opt) {
    const P = (opt && opt.profile) || 0, RP = (opt && opt.rateProfile) || 0, BP = (opt && opt.batteryProfile) || 0;
    const out = ['# QuadTune patch – paste into Betaflight Configurator > CLI tab', ''];
    const by = (t) => ops.filter((o) => o.t === t);
    by('feature').forEach((o) => out.push(`feature ${o.on ? '' : '-'}${o.name}`));
    by('serial').forEach((o) => out.push(o.line));
    by('aux').forEach((o) => out.push(`aux ${o.slot} ${o.mode} ${o.channel} ${o.lo} ${o.hi} 0 0`));
    by('raw').forEach((o) => out.push(o.line));
    const sets = by('set');
    sets.filter((o) => FPV.scopeOf(o.name) === 'master').forEach((o) => out.push(`set ${o.name} = ${o.value}`));
    const prof = sets.filter((o) => FPV.scopeOf(o.name) === 'profile');
    const idxs = [...new Set(prof.map((o) => (o.profile !== undefined ? o.profile : P)))].sort((a, b) => a - b);
    idxs.forEach((n) => { out.push('', `profile ${n}`); prof.filter((o) => (o.profile !== undefined ? o.profile : P) === n).forEach((o) => out.push(`set ${o.name} = ${o.value}`)); });
    // the last profile selected before `save` is the one the quad boots into
    const active = opt && opt.activeProfile !== undefined ? opt.activeProfile : P;
    if (idxs.length && idxs[idxs.length - 1] !== active) out.push('', `profile ${active}`);
    const rate = sets.filter((o) => FPV.scopeOf(o.name) === 'rateprofile');
    if (rate.length) { out.push('', `rateprofile ${RP}`); rate.forEach((o) => out.push(`set ${o.name} = ${o.value}`)); }
    const bat = sets.filter((o) => FPV.scopeOf(o.name) === 'batteryprofile');
    if (bat.length) { out.push('', `battery_profile ${BP}`); bat.forEach((o) => out.push(`set ${o.name} = ${o.value}`)); }
    out.push('', 'save');
    return out.join('\n');
  }

  FPV.cli = { parse, applyOps, buildPatch };
})(typeof globalThis !== 'undefined' ? globalThis : this);
