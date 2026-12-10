// Betaflight CLI parser + patcher. Edits a pasted `diff all` / `dump` in place, or builds a patch script.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});

  // Settings that live inside a PID profile block (everything else is global "master").
  const PROFILE_KEY = /^(?:[pidf]_(?:roll|pitch|yaw)|d_min_\w+|d_max_\w+|dterm_\w+|feedforward_\w+|anti_gravity_\w+|iterm_\w+|simplified_(?!gyro)\w+|tpa_\w+|vbat_sag_compensation|dyn_idle_\w+|throttle_boost\w*|motor_output_limit|thrust_linear|abs_control_gain|use_integrated_yaw|crash_recovery\w*|auto_profile_cell_count|profile_name)$/;
  // Stick-rate settings live in a "rateprofile" block.
  const RATE_KEY = /^(?:rates_type|(?:roll|pitch|yaw)_(?:rc_rate|expo|srate|rate_limit)|thr_mid|thr_expo|throttle_limit_\w+|rate_profile_name)$/;
  FPV.scopeOf = (name) => (RATE_KEY.test(name) ? 'rateprofile' : PROFILE_KEY.test(name) ? 'profile' : 'master');

  function parse(text) {
    const rows = String(text || '').replace(/\r/g, '').split('\n');
    let scope = 'master', version = null, board = null, m;
    const lines = rows.map((raw) => {
      const t = raw.trim();
      const o = { raw, kind: 'other', scope };
      if ((m = t.match(/^#\s*Betaflight\s*\/.*?(\d+\.\d+\.\d+)/i))) version = m[1];
      if ((m = t.match(/^board_name\s+(\S+)/i))) board = m[1];
      if ((m = t.match(/^profile\s+(\d+)$/i))) { scope = 'profile:' + m[1]; Object.assign(o, { kind: 'profile', scope, n: +m[1] }); }
      else if ((m = t.match(/^rateprofile\s+(\d+)$/i))) { scope = 'rateprofile:' + m[1]; Object.assign(o, { kind: 'rateprofile', scope }); }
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

  function applyOps(text, ops, opt) {
    opt = opt || {};
    const P = opt.profile || 0, RP = opt.rateProfile || 0;
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const changes = [];

    const trimmedEnd = () => { let e = lines.length; while (e > 0 && lines[e - 1].trim() === '') e--; return e; };
    const backOver = (i) => { while (i > 0 && isCommentOrBlank(lines[i - 1])) i--; return i; };
    const endIndex = (p) => {
      let i = p.lines.findIndex((l) => l.kind === 'batchend');
      if (i < 0) i = p.lines.findIndex((l) => l.kind === 'save');
      return i < 0 ? trimmedEnd() : backOver(i);
    };
    const masterInsert = (p) => {
      const i = p.lines.findIndex((l) => l.kind === 'profile' || l.kind === 'rateprofile');
      return i < 0 ? endIndex(p) : backOver(i);
    };

    for (const op of ops) {
      const p = parse(lines.join('\n'));
      if (op.t === 'set') {
        const name = op.name.toLowerCase();
        const val = String(op.value);
        const sc = FPV.scopeOf(name);
        const inBlock = sc !== 'master';
        const kind = sc === 'rateprofile' ? 'rateprofile' : 'profile';
        const idx = sc === 'rateprofile' ? RP : P;
        const wanted = inBlock ? kind + ':' + idx : 'master';
        const i = p.lines.findIndex((l) => l.kind === 'set' && l.name === name && l.scope === wanted);
        const line = `set ${name} = ${val}`;
        if (i >= 0) {
          if (p.lines[i].value.toLowerCase() !== val.toLowerCase()) {
            changes.push({ name, before: p.lines[i].value, after: val, why: op.why, ai: op.ai });
            lines[i] = line;
          }
        } else {
          changes.push({ name, before: null, after: val, why: op.why, ai: op.ai });
          if (!inBlock) lines.splice(masterInsert(p), 0, line);
          else {
            const h = p.lines.findIndex((l) => l.kind === kind && l.scope === kind + ':' + idx);
            if (h < 0) lines.splice(endIndex(p), 0, `${kind} ${idx}`, line);
            else {
              let e = p.lines.findIndex((l, k) => k > h && ['profile', 'rateprofile', 'save', 'batchend'].includes(l.kind));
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
    if (!lines.some((l) => /^save\s*$/i.test(l.trim()))) lines.push('', 'save');
    return { text: lines.join('\n'), changes };
  }

  // A standalone script with only our changes – safest thing for a beginner to paste.
  function buildPatch(ops, opt) {
    const P = (opt && opt.profile) || 0, RP = (opt && opt.rateProfile) || 0;
    const out = ['# QuadTune patch – paste into Betaflight Configurator > CLI tab', ''];
    const by = (t) => ops.filter((o) => o.t === t);
    by('feature').forEach((o) => out.push(`feature ${o.on ? '' : '-'}${o.name}`));
    by('serial').forEach((o) => out.push(o.line));
    by('raw').forEach((o) => out.push(o.line));
    const sets = by('set');
    sets.filter((o) => FPV.scopeOf(o.name) === 'master').forEach((o) => out.push(`set ${o.name} = ${o.value}`));
    const prof = sets.filter((o) => FPV.scopeOf(o.name) === 'profile');
    if (prof.length) { out.push('', `profile ${P}`); prof.forEach((o) => out.push(`set ${o.name} = ${o.value}`)); }
    const rate = sets.filter((o) => FPV.scopeOf(o.name) === 'rateprofile');
    if (rate.length) { out.push('', `rateprofile ${RP}`); rate.forEach((o) => out.push(`set ${o.name} = ${o.value}`)); }
    out.push('', 'save');
    return out.join('\n');
  }

  FPV.cli = { parse, applyOps, buildPatch };
})(typeof globalThis !== 'undefined' ? globalThis : this);
