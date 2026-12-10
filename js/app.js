// UI wiring: 4-step wizard -> ops -> patch / edited CLI / change table.
(function () {
  const g = (id) => document.getElementById(id);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = { assign: {}, baseOps: [], aiOps: [], warnings: [], notes: [], summary: null, quad: null };

  g('propSize').innerHTML = FPV.PROP_SIZES.map((p) => `<option value="${p.v}"${p.v === 5 ? ' selected' : ''}>${p.label}</option>`).join('');
  g('boardList').innerHTML = FPV.BOARDS.map((b) => `<option value="${esc(b.name)}"></option>`).join('');
  g('board').value = FPV.BOARDS[0].name;

  const pill = document.querySelector('.pills li');
  if (pill) pill.textContent = `${FPV.PRESETS.length} ready-to-fly presets`;
  // ---------- BNF presets
  g('preset').insertAdjacentHTML('beforeend', FPV.PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join(''));
  g('preset').onchange = () => {
    const p = FPV.PRESETS.find((x) => x.id === g('preset').value);
    g('presetInfo').hidden = !p;
    if (!p) { g('doSetup').checked = true; return; }
    Object.entries(p.fields).forEach(([id, v]) => { if (g(id).type === 'checkbox') g(id).checked = v; else g(id).value = v; });
    if (p.keepPorts) g('doSetup').checked = false;
    g('presetInfo').innerHTML = `<b>${esc(p.name)}</b><br>${esc(p.specs)}<br><b>Please double-check:</b><ul>${p.verify.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>` +
      `<span class="hint">Your quad already has its receiver and ports set up, so "Configure ports" is turned off – we only tune. Paste your current <code>diff all</code> in step 3 so your settings are kept. Specs from: ${p.sources.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(n)}</a>`).join(', ')}.</span>`;
  };

  // ---------- stick rates
  g('rates').insertAdjacentHTML('beforeend', FPV.RATE_PRESETS.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join(''));
  g('preset').addEventListener('change', () => { if (g('preset').value) g('rates').value = ''; }); // BNFs ship with rates

  const drawRates = () => {
    const r = FPV.RATE_PRESETS.find((x) => x.id === g('rates').value);
    g('ratesChart').innerHTML = r ? FPV.rateCurveSvg(r) + `<br>Full stick = one flip/roll in about ${(360 / r.max).toFixed(1)} s. Centre feel ${r.center}°/s, expo ${r.expo}%.` : '';
  };
  g('rates').addEventListener('change', drawRates);

  // ---------- navigation
  function go(n) {
    if (n === 2) {
      const sug = FPV.RATE_PRESETS.find((r) => r.id === FPV.suggestRates({ propSize: +g('propSize').value, style: g('style').value, skill: g('skill').value }));
      g('ratesHint').textContent = sug ? `suggested: ${sug.name.split(' (')[0]}` : '';
    }
    [1, 2, 3, 4].forEach((i) => (g('step' + i).hidden = i !== n));
    $$('#steps button').forEach((b) => { b.classList.toggle('on', +b.dataset.go === n); b.classList.toggle('done', +b.dataset.go < n); });
    window.scrollTo(0, 0);
  }
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => go(+b.dataset.go)));
  go(1);

  // ---------- step 2: devices
  const board = () => {
    const q = g('board').value.trim().toLowerCase();
    return FPV.BOARDS.find((b) => b.name.toLowerCase() === q) || FPV.BOARDS.find((b) => b.id.toLowerCase().endsWith('_' + q) || b.name.toLowerCase().startsWith(q + ' ')) || FPV.BOARDS[0];
  };
  const assignments = () => Object.entries(S.assign).filter(([, v]) => v && v.uart).map(([device, v]) => ({ device, uart: v.uart }));

  function renderDevices() {
    const b = board();
    g('boardNote').textContent = b.note || '';
    Object.keys(S.assign).forEach((k) => { if (S.assign[k] && !b.uarts.includes(S.assign[k].uart)) delete S.assign[k]; });
    g('devices').innerHTML = FPV.DEVICES.map((d) => {
      const cur = S.assign[d.id] && S.assign[d.id].uart;
      const opts = ['<option value="">— not used —</option>']
        .concat(b.uarts.map((u) => `<option value="${u}"${cur === u ? ' selected' : ''}>UART${u}${b.hints && b.hints[u] ? ' (' + esc(b.hints[u]) + ')' : ''}</option>`))
        .join('');
      return `<div class="dev"><div><b>${esc(d.label)}</b><small>${esc(d.help)}</small></div><select data-dev="${d.id}" aria-label="${esc(d.label)}: which UART is it wired to">${opts}</select></div>`;
    }).join('');
    $$('#devices select').forEach((sel) => (sel.onchange = () => { S.assign[sel.dataset.dev] = { uart: sel.value ? +sel.value : null }; validatePorts(); }));
    validatePorts();
  }
  function validatePorts() {
    const w = FPV.checkAssignments(board(), assignments()).filter((x) => !(/No serial receiver/.test(x) && !assignments().length));
    g('portWarn').hidden = !w.length;
    g('portWarn').innerHTML = w.length ? '<ul>' + w.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
  }
  g('board').addEventListener('change', renderDevices);
  g('board').addEventListener('input', () => { const q = g('board').value.trim().toLowerCase(); if (FPV.BOARDS.some((b) => b.name.toLowerCase() === q)) renderDevices(); });
  renderDevices();

  // ---------- step 3: CLI
  function cliInfo() {
    const text = g('cli').value;
    if (!text.trim()) { g('cliInfo').textContent = 'No CLI pasted – you will get a patch to paste.'; g('cliDoctor').innerHTML = ''; return; }
    const p = FPV.cli.parse(text);
    const lowVer = p.version && parseFloat(p.version) < 4.3;
    g('cliInfo').textContent = `Detected: Betaflight ${p.version || '?'}${p.board ? ' · ' + p.board : ''}${lowVer ? ' – WARNING: tuning names need 4.3+; update firmware first' : ''}`;
    const found = FPV.doctor(text, { poles: +g('poles').value });
    g('cliDoctor').innerHTML = found.length
      ? `<div class="warn${found.some((f) => f.level === 'warn') ? '' : ' info'}"><b>CLI health check</b><ul>${found.map((f) => `<li>${f.level === 'warn' ? '⚠ ' : 'ℹ '}${esc(f.text)}</li>`).join('')}</ul></div>`
      : '<p class="hint">CLI health check: nothing worrying found.</p>';
  }
  g('cli').addEventListener('input', cliInfo);
  g('cliFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { g('cli').value = await f.text(); cliInfo(); } });
  cliInfo();

  // ---------- blackbox
  let BB = null;
  g('bbFile').addEventListener('change', async (e) => {
    BB = null;
    const f = e.target.files[0];
    if (!f) { g('bbOut').innerHTML = ''; return; }
    g('bbOut').innerHTML = '<p class="hint">Analysing…</p>';
    await new Promise((r) => setTimeout(r, 30));
    try { BB = FPV.blackbox.analyzeBytes(new Uint8Array(await f.arrayBuffer())); }
    catch (err) { BB = { ok: false, error: 'Could not analyse this file: ' + err.message }; }
    if (!BB.ok) { g('bbOut').innerHTML = `<div class="warn">${esc(BB.error)}</div>`; BB = null; return; }
    const s = BB.stats;
    g('bbOut').innerHTML = `<div class="kpis"><div class="kpi"><small>Log</small><b>${s.seconds} s @ ${s.rate} Hz</b></div><div class="kpi"><small>HF gyro noise</small><b>${s.hfNoise} °/s</b></div></div>` +
      `<ul class="hint">${BB.findings.map((x) => `<li>${x.level === 'warn' ? '⚠ ' : ''}${esc(x.text)}</li>`).join('')}</ul>`;
  });

  // Which setting names/blocks to write: 4.3-4.5 or 2025.12+ (picked by the user, or read from the pasted CLI).
  const fwScheme = () => {
    const v = g('fwScheme').value;
    if (v === 'new' || v === 'mid' || v === 'old') return v;
    const p = g('cli').value.trim() ? FPV.cli.parse(g('cli').value) : null;
    return FPV.firmwareScheme(p && p.version) || 'old';
  };

  // ---------- generate
  function readQuad() {
    const v = (id) => g(id).value;
    return {
      propSize: +v('propSize'), blades: +v('blades'), cells: +v('cells'), hv: g('hv').checked, capacity: +v('capacity') || 0,
      auw: +v('auw') || 0, kv: +v('kv') || 0, poles: +v('poles') || 14,
      frame: v('frame'), motors: v('motors'), props: v('props'), mount: v('mount'), cap: v('cap'), bidir: v('bidir'),
      style: v('style'), skill: v('skill'), symptoms: $$('[name=sym]:checked').map((x) => x.value),
    };
  }

  g('generate').onclick = () => {
    const q = (S.quad = readQuad());
    FPV.setFirmware(fwScheme());
    q.symptoms = Array.from(new Set(q.symptoms.concat(FPV.symptomsFromText(g('userNote').value))));
    if (BB && g('bbUse').checked) {
      q.symptoms = Array.from(new Set(q.symptoms.concat(BB.symptoms)));
      q.noiseT = BB.noiseT;
    }
    S.baseOps = []; S.aiOps = []; S.warnings = []; S.notes = []; S.summary = null;
    if (g('doTune').checked) {
      const r = FPV.computeTune(q);
      S.baseOps.push(...r.changes.map((c) => ({ t: 'set', name: c.name, value: c.value, why: c.why })));
      S.warnings.push(...r.warnings); S.notes.push(...r.notes); S.summary = r.summary;
    }
    if (g('doSetup').checked) {
      const s = FPV.buildSetup({ board: board(), assignments: assignments(), clearUnassigned: g('clearUnassigned').checked, hv: q.hv, arm: g('armSw').checked, angle: g('angleSw').checked, turtle: g('turtleSw').checked, beeper: g('beeperSw').checked, gpsRescue: g('gpsRescue').checked, propSize: q.propSize, fwVersion: g('cli').value.trim() ? FPV.cli.parse(g('cli').value).version : null });
      s.ops.forEach((o) => { if (!(o.t === 'set' && S.baseOps.some((b) => b.t === 'set' && b.name === o.name))) S.baseOps.push(o); });
      S.warnings.push(...s.warnings);
    }
    if (g('rates').value) S.baseOps.push(...FPV.ratesOps(g('rates').value));
    if (g('multiProfile').checked && g('doTune').checked) S.baseOps.push(...FPV.profileVariants(q, +g('profile').value));
    saveHist(q);
    S.setupOn = g('doSetup').checked; S.angleOn = g('angleSw').checked;
    if (q.capacity > 0 && !S.baseOps.some((o) => o.name === 'bat_capacity'))
      S.baseOps.push({ t: 'set', name: 'bat_capacity', value: Math.round(q.capacity), why: 'Lets the OSD show mAh used and a battery gauge' });
    if (g('cli').value.trim()) {
      const p = FPV.cli.parse(g('cli').value);
      const sb = board();
      if (p.board && !/^generic/.test(sb.id) && !(sb.id.toLowerCase() === p.board.toLowerCase() || sb.id.toLowerCase().endsWith('_' + p.board.toLowerCase())))
        S.warnings.unshift(`The CLI you pasted is from a "${p.board}" board but you selected "${sb.name}". If the board is wrong, the UART setup will be wrong too. Pick the right board in step 2 (or untick "Configure ports").`);
      if (p.version && parseFloat(p.version) < 4.3) S.warnings.unshift(`Your firmware is Betaflight ${p.version}. These settings need 4.3 or newer – update firmware first, or some lines will error.`);
    }
    render();
    go(4);
  };

  // ---------- render results
  const allOps = () => {
    const ai = new Map(S.aiOps.map((o) => [o.name, o]));
    const merged = S.baseOps.map((o) => (o.t === 'set' && ai.has(o.name) ? ai.get(o.name) : o));
    S.aiOps.forEach((o) => { if (!S.baseOps.some((b) => b.t === 'set' && b.name === o.name)) merged.push(o); });
    return merged;
  };

  function render() {
    const scheme = fwScheme();
    FPV.setFirmware(scheme);
    const ops = FPV.adaptOps(allOps(), scheme);
    const profile = +g('profile').value;
    const hasCli = !!g('cli').value.trim();
    let changes, full = '';
    const patch = FPV.cli.buildPatch(ops, { profile, rateProfile: 0 });
    let cliNotes = [];
    if (hasCli) { const r = FPV.cli.applyOps(g('cli').value, ops, { profile, rateProfile: 0 }); changes = r.changes; full = r.text; cliNotes = r.notes || []; }
    else changes = ops.map((o) => describe(o));
    g('patchOut').value = patch;
    g('fullOut').value = full;
    g('fullTab').hidden = !hasCli;

    const k = [];
    if (S.summary) k.push(`<div class="kpi"><small>Build noise</small><b>${S.summary.noiseLabel}</b></div><div class="kpi"><small>RPM filter</small><b>${S.summary.rpmOn ? 'ON' : 'OFF'}</b></div>`);
    k.push(`<div class="kpi"><small>Settings ${hasCli ? 'changed' : 'to apply'}</small><b>${changes.length}</b></div>`);
    const ft = FPV.flightTime(S.quad);
    if (ft) k.push(`<div class="kpi" title="Very rough: hover efficiency by prop size, scaled by flying style, 80% of the battery used."><small>Est. flight time</small><b>~${ft < 2 ? ft.toFixed(1) : Math.round(ft)} min</b></div>`);
    const warn = S.warnings.length ? `<div class="warn"><b>Check these</b><ul>${S.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '';
    const extra = cliNotes.slice();
    if (!hasCli && ops.some((o) => o.t === 'aux')) extra.push('No CLI pasted: if your flight controller already has an arm or angle switch, this patch adds a second one. Paste `diff all` (or read it over USB) first to avoid that.');
    if (ops.some((o) => o.t === 'set' && FPV.scopeOf(o.name) === 'profile')) extra.push(`After saving, the quad starts on PID profile ${profile + 1}${ops.some((o) => o.profile !== undefined) ? ' (Balanced). The Smooth and Sharp variants are in the other two profiles.' : '.'}`);
    const detected = hasCli ? FPV.cli.parse(g('cli').value).version : null;
    if (g('fwScheme').value === 'auto' && !detected) extra.push('Using Betaflight 4.3 – 4.5 setting names. If your firmware is 2025.12 or newer, choose its version under "Betaflight version" in step 3 and generate again.');
    if (scheme !== 'old') extra.push('Using Betaflight 2025.12+ names: D gain is d_roll/d_pitch (base) with d_max_* as the maximum.' + (scheme === 'new' ? ' Battery settings go in the battery_profile block (2026.6+).' : ''));
    const allNotes = S.notes.concat(extra);
    const notes = allNotes.length ? `<ul class="hint">${allNotes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
    g('summary').innerHTML = `<div class="kpis">${k.join('')}</div>${warn}${notes}`;

    renderChecklist();
    g('tab-changes').innerHTML = changes.length
      ? `<table><tr><th>Setting</th><th>Before → After</th><th>Why</th></tr>${changes.map((c) =>
          `<tr><td class="n">${esc(c.name)}${c.ai ? '<span class="badge">AI</span>' : ''}</td><td class="arrow">${c.before == null ? '<span class="hint">new</span>' : esc(c.before)} → <b>${esc(c.after)}</b></td><td>${esc(c.why || '')}</td></tr>`).join('')}</table>`
      : '<p>Nothing to change – your CLI already matches this tune. 🎉</p>';
  }
  function renderChecklist() {
    const q = S.quad || {};
    const list = FPV.buildChecklist({ quad: q, capacity: q.capacity, setup: S.setupOn, angle: S.angleOn });
    g('tab-check').innerHTML = list.map((sec) => `<h4>${esc(sec.title)}</h4><ul class="check-list">${sec.items.map((i) => `<li><label><input type="checkbox"> ${esc(i)}</label></li>`).join('')}</ul>`).join('');
  }
  function describe(o) {
    if (o.t === 'set') return { name: o.name, before: null, after: o.value, why: o.why, ai: o.ai };
    if (o.t === 'feature') return { name: 'feature ' + o.name, before: null, after: o.on ? 'ON' : 'OFF', why: o.why };
    return { name: o.label || 'serial ' + o.id, before: null, after: o.line, why: o.why };
  }

  // ---------- tabs, copy, download
  $$('.tabs button').forEach((b) => (b.onclick = () => {
    $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    ['changes', 'patch', 'full', 'check', 'how'].forEach((t) => (g('tab-' + t).hidden = t !== b.dataset.tab));
  }));
  $$('[data-copy]').forEach((b) => (b.onclick = async () => {
    const t = g(b.dataset.copy); t.select();
    try { await navigator.clipboard.writeText(t.value); b.textContent = 'Copied ✓'; } catch { document.execCommand('copy'); b.textContent = 'Copied ✓'; }
    setTimeout(() => (b.textContent = 'Copy'), 1500);
  }));
  $$('[data-dl]').forEach((b) => (b.onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([g(b.dataset.dl).value], { type: 'text/plain' }));
    a.download = b.dataset.name; a.click();
  }));

  // ---------- share / restore setup via link (quad inputs only, never your CLI)
  const SHARE_IDS = ['propSize', 'blades', 'cells', 'capacity', 'hv', 'auw', 'kv', 'poles', 'style', 'skill', 'frame', 'motors', 'props', 'mount', 'cap', 'bidir', 'rates'];
  const collectShare = () => {
    const o = {};
    SHARE_IDS.forEach((id) => { o[id] = g(id).type === 'checkbox' ? g(id).checked : g(id).value; });
    o.sym = $$('[name=sym]:checked').map((x) => x.value);
    return o;
  };
  const applyShare = (o) => {
    SHARE_IDS.forEach((id) => { if (id in o && g(id)) { if (g(id).type === 'checkbox') g(id).checked = !!o[id]; else g(id).value = o[id]; } });
    $$('[name=sym]').forEach((x) => (x.checked = (o.sym || []).includes(x.value)));
  };
  g('shareLink').onclick = async () => {
    const base = location.protocol === 'file:' ? 'https://a2793361086-cloud.github.io/quadtune/' : location.href.split('#')[0]; // desktop app runs from a local file
    const url = base + '#q=' + encodeURIComponent(btoa(JSON.stringify(collectShare())));
    try { await navigator.clipboard.writeText(url); g('shareInfo').textContent = 'Link copied. Anyone opening it gets these quad answers (no CLI, no key).'; }
    catch (e) { g('shareInfo').textContent = url; }
  };
  try {
    const m = location.hash.match(/^#q=(.+)$/);
    if (m) applyShare(JSON.parse(atob(decodeURIComponent(m[1]))));
  } catch (e) { /* bad link: ignore */ }

  // ---------- print sheet + recent setups (localStorage is optional: every call is guarded)
  g('printSheet').onclick = () => window.print();
  let wasTab = null;
  window.addEventListener('beforeprint', () => {
    wasTab = $$('.tabs button.on')[0];
    ['changes', 'patch', 'full', 'check'].forEach((t) => (g('tab-' + t).hidden = t === 'full' && g('fullTab').hidden));
    g('patchOut').rows = Math.min(60, g('patchOut').value.split('\n').length + 1);
  });
  window.addEventListener('afterprint', () => { if (wasTab) wasTab.click(); });
  const HKEY = 'quadtune.history.v1';
  const readHist = () => { try { return JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch (e) { return []; } };
  const drawHist = () => {
    const h = readHist();
    g('histWrap').hidden = !h.length;
    g('history').innerHTML = '<option value="">Pick one to fill the form…</option>' + h.map((x, i) => `<option value="${i}">${esc(x.label)} · ${esc(new Date(x.t).toLocaleDateString())}</option>`).join('');
  };
  function saveHist(q) {
    try {
      const p = FPV.PRESETS.find((x) => x.id === g('preset').value);
      const label = p ? p.name : `${q.propSize}" ${q.cells}S${q.auw ? ' ' + q.auw + ' g' : ''} ${q.style}`;
      const h = readHist().filter((x) => x.label !== label);
      h.unshift({ t: Date.now(), label, state: collectShare() });
      localStorage.setItem(HKEY, JSON.stringify(h.slice(0, 8)));
    } catch (e) { /* storage unavailable: skip */ }
    drawHist();
  }
  g('history').onchange = () => { const x = readHist()[+g('history').value]; if (x) { applyShare(x.state); drawRates(); } };
  drawHist();

  // ---------- offline / installable
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});

  // ---------- USB (Web Serial)
  const usb = FPV.serial;
  const usbUi = () => { g('usbWrite').hidden = !usb.connected(); };
  if (!usb.supported()) { g('usbRead').disabled = true; g('usbInfo').textContent = 'USB needs desktop Chrome or Edge. Paste your CLI instead.'; }
  g('usbRead').onclick = async () => {
    g('usbRead').disabled = true;
    try {
      g('usbInfo').textContent = 'Pick your flight controller in the popup…';
      await usb.connect();
      g('usbInfo').textContent = 'Reading settings…';
      const text = await usb.readDiff();
      g('cli').value = text; cliInfo();
      const p = FPV.cli.parse(text);
      const q = (p.board || '').toLowerCase();
      const hit = q && FPV.BOARDS.find((b) => b.name.toLowerCase().startsWith(q + ' ') || b.id.toLowerCase().endsWith('_' + q));
      if (hit) { g('board').value = hit.name; renderDevices(); }
      g('usbInfo').textContent = `✓ Read ${text.split('\n').length} lines from your FC${hit ? ' – board detected: ' + hit.name : ''}.`;
    } catch (e) {
      g('usbInfo').textContent = 'USB: ' + (e && e.message ? e.message : e);
      await usb.disconnect();
    }
    g('usbRead').disabled = false; usbUi();
  };
  g('usbSend').onclick = async () => {
    const lines = g('patchOut').value.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && l !== 'save');
    if (!confirm(`Send ${lines.length} settings to the flight controller?\n\nMake sure the PROPS ARE OFF. Nothing is saved until you press "Save & reboot".`)) return;
    g('usbSend').disabled = true; g('usbSave').disabled = true;
    try {
      const errs = await usb.sendLines(lines, (n, t) => (g('usbLog').textContent = `Sending… ${n}/${t}`));
      g('usbLog').innerHTML = errs.length
        ? `<div class="warn bad"><b>${errs.length} line(s) rejected</b> (usually a firmware older than 4.3):<ul>${errs.map((e) => `<li><code>${esc(e.line)}</code> → ${esc(e.error)}</li>`).join('')}</ul>Fix or skip these before saving.</div>`
        : `✓ All ${lines.length} settings accepted. Press "Save &amp; reboot" to keep them.`;
      g('usbSave').disabled = false;
    } catch (e) { g('usbLog').textContent = 'USB error: ' + e.message; }
    g('usbSend').disabled = false; usbUi();
  };
  g('usbSave').onclick = async () => {
    try { await usb.save(); g('usbLog').textContent = '✓ Saved. The FC is rebooting – you can now open Betaflight Configurator. Check the Receiver and Motors tabs before flying.'; }
    catch (e) { g('usbLog').textContent = 'USB error: ' + e.message; }
    g('usbSave').disabled = true; usbUi();
  };
  g('usbDisc').onclick = async () => { await usb.disconnect(); g('usbLog').textContent = 'Disconnected. Unsaved changes were discarded.'; g('usbInfo').textContent = ''; usbUi(); };
  if (usb.supported()) navigator.serial.addEventListener('disconnect', () => { usb.close(); usbUi(); });

  // ---------- AI review
  try { g('apiKey').value = sessionStorage.getItem('qt_key') || ''; } catch (e) { /* ignore */ }
  g('askAI').onclick = async () => {
    const key = g('apiKey').value.trim();
    if (!key) { g('aiOut').textContent = 'Paste an Anthropic API key first.'; return; }
    try { sessionStorage.setItem('qt_key', key); } catch (e) { /* ignore */ }
    g('askAI').disabled = true; g('aiOut').textContent = 'Claude is reviewing…';
    try {
      const sets = S.baseOps.filter((o) => o.t === 'set' && FPV.RANGES[o.name]);
      const r = await FPV.askAI({ apiKey: key, quad: S.quad, changes: sets, warnings: S.warnings, userNote: g('userNote').value });
      S.aiOps = r.accepted;
      g('undoAI').hidden = !r.accepted.length;
      g('aiOut').textContent = (r.summary || 'Review done.') + (r.accepted.length ? ` Applied ${r.accepted.length} tweak(s) (marked AI).` : ' No changes suggested.') + (r.rejected.length ? ` Ignored unsafe/unknown: ${r.rejected.join(', ')}.` : '');
      render();
    } catch (e) { g('aiOut').textContent = 'AI review failed: ' + e.message; }
    g('askAI').disabled = false;
  };
  g('undoAI').onclick = () => { S.aiOps = []; g('undoAI').hidden = true; g('aiOut').textContent = 'AI changes removed.'; render(); };
})();
