// Blackbox log analysis. Input: CSV exported from Betaflight Blackbox Explorer ("Export CSV")
// or produced by blackbox_decode. Output: findings + symptoms + a measured noise level that
// feeds the tune engine. All thresholds are heuristics, not lab values.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});

  // ---------- helpers
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  const median = (a) => { if (!a.length) return 0; const s = Array.from(a).sort((x, y) => x - y); return s[s.length >> 1]; };
  const rms = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, a.length)); };
  function highpass(x, win) { // subtract a moving average
    const out = new Float64Array(x.length);
    let sum = 0;
    for (let i = 0; i < x.length; i++) {
      sum += x[i];
      if (i >= win) sum -= x[i - win];
      const n = Math.min(i + 1, win);
      out[i] = x[i] - sum / n;
    }
    return out;
  }

  // ---------- CSV parsing
  const norm = (s) => s.replace(/["\s]/g, '').toLowerCase();
  const WANT = ['time(us)', 'gyroadc[0]', 'gyroadc[1]', 'gyroadc[2]', 'rccommand[0]', 'rccommand[1]', 'rccommand[3]',
    'setpoint[0]', 'setpoint[1]', 'motor[0]', 'motor[1]', 'motor[2]', 'motor[3]'];

  function parseCsv(text) {
    const lines = text.split(/\r?\n/);
    let h = -1;
    for (let i = 0; i < Math.min(lines.length, 200); i++) {
      const l = lines[i].toLowerCase();
      if (l.includes('time') && l.includes('gyro') && l.split(',').length > 5) { h = i; break; }
    }
    if (h < 0) return null;
    const names = lines[h].split(',').map(norm);
    const idx = {};
    WANT.forEach((w) => { const i = names.indexOf(w); if (i >= 0) idx[w] = i; });
    const keys = Object.keys(idx);
    const cols = {};
    keys.forEach((k) => (cols[k] = []));
    for (let i = h + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line || line.length < 10) continue;
      const parts = line.split(',');
      if (parts.length < names.length - 2) continue;
      const first = parseFloat(parts[idx['time(us)']]);
      if (!Number.isFinite(first)) continue;
      for (let k = 0; k < keys.length; k++) cols[keys[k]].push(parseFloat(parts[idx[keys[k]]]));
    }
    return cols;
  }

  // ---------- spectrum of one or more gyro axes (low-stick windows preferred)
  function spectrum(axes, rc, rate) {
    const len = axes[0].length;
    let N = 1024;
    while (N > 128 && N * 4 > len) N >>= 1;
    const hop = N >> 1;
    const w = new Float64Array(N);
    let sw2 = 0;
    for (let i = 0; i < N; i++) { w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)); sw2 += w[i] * w[i]; }
    const build = (quietOnly) => {
      const acc = new Float64Array(N / 2 + 1);
      let count = 0;
      for (let s = 0; s + N <= len; s += hop) {
        if (quietOnly) {
          let loud = false;
          for (let i = s; i < s + N; i += 4) if (Math.abs(rc[0][i]) > 150 || Math.abs(rc[1][i]) > 150) { loud = true; break; }
          if (loud) continue;
        }
        for (const x of axes) {
          let mean = 0;
          for (let i = 0; i < N; i++) mean += x[s + i];
          mean /= N;
          const re = new Float64Array(N), im = new Float64Array(N);
          for (let i = 0; i < N; i++) re[i] = (x[s + i] - mean) * w[i];
          fft(re, im);
          for (let k = 0; k <= N / 2; k++) acc[k] += (re[k] * re[k] + im[k] * im[k]) / (N * sw2);
        }
        count++;
      }
      return { acc, count: count * axes.length };
    };
    let r = rc ? build(true) : null;
    let quiet = !!rc;
    if (!r || r.count < 8) { r = build(false); quiet = false; }
    const psd = Array.from(r.acc, (v) => (v / Math.max(1, r.count)) * 2); // single-sided variance per bin
    return { psd, df: rate / N, N, quiet, windows: r.count / axes.length };
  }
  const bandRms = (sp, f0, f1) => {
    let s = 0;
    for (let k = Math.ceil(f0 / sp.df); k <= Math.min(sp.psd.length - 1, Math.floor(f1 / sp.df)); k++) s += sp.psd[k];
    return Math.sqrt(s);
  };

  // measured high-frequency gyro noise (dps RMS above 150 Hz) -> 0..2 noise level
  function noiseLevel(hf) {
    const pts = [[0, 0.2], [1, 0.4], [2.5, 0.8], [5, 1.2], [10, 1.8], [20, 2]];
    for (let i = 1; i < pts.length; i++) if (hf <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((hf - x0) / (x1 - x0)) * (y1 - y0); }
    return 2;
  }

  FPV.blackbox = {
    parseCsv, noiseLevel,

    analyze(text) {
      const fail = (m) => ({ ok: false, error: m, findings: [], symptoms: [], noiseT: null, stats: {} });
      if (!text || text.length < 200) return fail('The file looks empty.');
      if (text.slice(0, 40).includes('Product:Blackbox')) return fail('This is a raw .bbl/.bfl file. Load it as a file so it can be decoded, or export a CSV from Betaflight Blackbox Explorer.');
      return this.analyzeCols(parseCsv(text));
    },

    // Accepts the raw bytes of a .bbl/.bfl log or a CSV file.
    analyzeBytes(bytes) {
      if (FPV.bbl && FPV.bbl.isBbl(bytes)) {
        const d = FPV.bbl.decode(bytes);
        if (!d.ok) return { ok: false, error: d.error, findings: [], symptoms: [], noiseT: null, stats: {} };
        const r = this.analyzeCols(d.cols);
        if (r.ok) { r.stats.source = 'bbl'; r.findings.unshift({ level: 'info', text: `Read ${d.info.frames.toLocaleString ? d.info.frames.toLocaleString() : d.info.frames} frames straight from the .bbl (experimental decoder${d.info.damaged ? ', ' + d.info.damaged + ' damaged frames skipped' : ''}).` }); }
        return r;
      }
      return this.analyze(typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8').decode(bytes) : Array.from(bytes, (c) => String.fromCharCode(c)).join(''));
    },

    analyzeCols(c) {
      const res = { ok: false, error: '', findings: [], symptoms: [], noiseT: null, stats: {} };
      const fail = (m) => { res.error = m; return res; };
      if (!c || !c['time(us)'] || !c['gyroadc[0]'] || !c['gyroadc[1]']) return fail('Could not find the columns we need (time and gyroADC). Use a CSV exported from Blackbox Explorer or blackbox_decode.');
      const n = c['time(us)'].length;
      if (n < 2000) return fail('The log is too short (need at least a few seconds of flight).');

      const dts = [];
      for (let i = 1; i < Math.min(n, 5000); i++) { const d = c['time(us)'][i] - c['time(us)'][i - 1]; if (d > 0) dts.push(d); }
      const rate = 1e6 / median(dts);
      const dur = (c['time(us)'][n - 1] - c['time(us)'][0]) / 1e6;
      res.stats = { rate: Math.round(rate), seconds: +dur.toFixed(1), samples: n };
      if (rate < 900) return fail(`The log rate is only ${Math.round(rate)} Hz. Use at least 1 kHz (ideally 2 kHz+) blackbox rate so noise can be measured.`);
      if (dur < 5) res.findings.push({ level: 'warn', text: `Only ${dur.toFixed(1)} s of data; results are rough. Fly at least 30 s with some hovering and moves.` });
      if (rate < 1900) res.findings.push({ level: 'info', text: `Log rate ${Math.round(rate)} Hz limits analysis to below ${Math.round(rate / 2)} Hz. A 2 kHz+ log is better.` });

      const gyro = [Float64Array.from(c['gyroadc[0]']), Float64Array.from(c['gyroadc[1]'])];
      const rc = c['rccommand[0]'] && c['rccommand[1]'] ? [c['rccommand[0]'], c['rccommand[1]']] : null;
      const thr = c['rccommand[3]'];

      // 1. noise level
      const sp = spectrum(gyro, rc, rate);
      const hfTop = Math.min(rate / 2 - 1, 1000);
      const hf = bandRms(sp, 150, hfTop);
      res.noiseT = +noiseLevel(hf).toFixed(2);
      res.stats.hfNoise = +hf.toFixed(2);
      const label = res.noiseT < 0.7 ? 'low' : res.noiseT < 1.4 ? 'moderate' : 'high';
      res.findings.push({ level: res.noiseT >= 1.4 ? 'warn' : 'info', text: `Gyro noise above 150 Hz is ${label} (${hf.toFixed(1)} °/s RMS${sp.quiet ? ', measured while sticks were centred' : ''}). ${res.noiseT >= 1.4 ? 'Filters will be set harder.' : res.noiseT < 0.7 ? 'Filters can stay light for less delay.' : 'Filters stay at a balanced level.'}` });

      // top noise peaks above 80 Hz (informational)
      const k0 = Math.ceil(80 / sp.df), peaks = [];
      for (let k = k0 + 2; k < sp.psd.length - 2; k++) {
        const v = sp.psd[k];
        if (v < sp.psd[k - 1] || v < sp.psd[k + 1]) continue;
        const nb = median(sp.psd.slice(Math.max(0, k - 12), k + 13));
        if (v > nb * 4 && v > 0.02) peaks.push({ f: Math.round(k * sp.df), v });
      }
      peaks.sort((a, b) => b.v - a.v);
      if (peaks.length) res.findings.push({ level: 'info', text: `Strongest noise peaks near ${peaks.slice(0, 3).map((p) => p.f + ' Hz').join(', ')}. If these follow throttle, turn on RPM filtering (bidirectional DShot) for a cleaner tune.` });

      // 2. low-frequency oscillation (15–100 Hz narrow peak)
      let best = { ratio: 0, f: 0 };
      const a = Math.ceil(15 / sp.df), b = Math.floor(100 / sp.df);
      for (let k = a; k <= b; k++) {
        const nb = median(sp.psd.slice(Math.max(0, k - 15), k + 16));
        const ratio = sp.psd[k] / Math.max(nb, 1e-9);
        if (ratio > best.ratio && sp.psd[k] > 0.5) best = { ratio, f: Math.round(k * sp.df) };
      }
      if (best.ratio > 8) { res.symptoms.push('oscillation'); res.findings.push({ level: 'warn', text: `A strong narrow vibration near ${best.f} Hz (${best.ratio.toFixed(0)}× its surroundings) suggests P or D is too high, or a loose part. P and D will be lowered.` }); }

      // 3. motor noise / saturation
      const mk = ['motor[0]', 'motor[1]', 'motor[2]', 'motor[3]'].filter((k) => c[k]);
      if (mk.length >= 2) {
        let mx = 0;
        mk.forEach((k) => c[k].forEach((v) => { if (v > mx) mx = v; }));
        const top = mx > 2005 ? 2047 : 2000, range = top - (top === 2047 ? 48 : 1000);
        let sat = 0;
        for (let i = 0; i < n; i++) { let hit = false; for (const k of mk) if (c[k][i] >= top * 0.98) { hit = true; break; } if (hit) sat++; }
        const satPct = (100 * sat) / n;
        res.stats.motorSaturationPct = +satPct.toFixed(1);
        if (satPct > 4) res.findings.push({ level: 'warn', text: `Motors hit full power ${satPct.toFixed(0)}% of the time. The quad is out of thrust headroom (weight, battery sag or props), so tuning can't fix handling at full throttle.` });
        let hp = 0;
        mk.forEach((k) => { hp += rms(highpass(Float64Array.from(c[k]), 6)); });
        const pct = ((hp / mk.length) / range) * 100;
        res.stats.motorNoisePct = +pct.toFixed(1);
        if (pct > 2.5) { res.symptoms.push('hot'); res.findings.push({ level: 'warn', text: `Motor output is very busy (${pct.toFixed(1)}% of range of fast jitter). That heats motors and ESCs. D and filters will be pulled back.` }); }
      }

      // 4. propwash: gyro shakiness after throttle chops
      if (thr && thr.length === n) {
        const hpA = highpass(gyro[0], Math.round(rate * 0.02)), hpB = highpass(gyro[1], Math.round(rate * 0.02));
        const base = (rms(hpA) + rms(hpB)) / 2;
        const lag = Math.round(rate * 0.2), win = Math.round(rate * 0.5);
        let events = 0, acc = 0;
        for (let i = 0; i + lag + win < n; ) {
          if (thr[i] - thr[i + lag] > 350) {
            const sl = (x) => rms(x.subarray(i + lag, i + lag + win));
            acc += (sl(hpA) + sl(hpB)) / 2; events++; i += win + lag;
          } else i += Math.max(1, Math.round(rate * 0.02));
        }
        if (events >= 3 && base > 0) {
          const ratio = acc / events / base;
          res.stats.propwashRatio = +ratio.toFixed(2);
          if (ratio > 1.8) { res.symptoms.push('propwash'); res.findings.push({ level: 'warn', text: `Gyro is ${ratio.toFixed(1)}× shakier than normal right after throttle chops (${events} chops). That is propwash. D will be raised a little if the build is quiet enough.` }); }
          else res.findings.push({ level: 'info', text: `Propwash looks fine (${ratio.toFixed(1)}× baseline over ${events} throttle chops).` });
        }
      }

      // 5. bounceback after stopping a roll/flip
      if (c['setpoint[0]'] && c['setpoint[1]']) {
        const look = Math.round(rate * 0.06), after = Math.round(rate * 0.15);
        let ev = 0, ratioSum = 0;
        [[c['setpoint[0]'], gyro[0]], [c['setpoint[1]'], gyro[1]]].forEach(([sp2, gy]) => {
          for (let i = look; i + after < n; i++) {
            const prev = sp2[i - look];
            if (Math.abs(prev) > 300 && Math.abs(sp2[i]) < 50) {
              let rev = 0;
              for (let j = i; j < i + after; j++) { const g = -gy[j] * Math.sign(prev); if (g > rev) rev = g; }
              ratioSum += rev / Math.abs(prev); ev++; i += after;
            }
          }
        });
        if (ev >= 4) {
          const avg = ratioSum / ev;
          res.stats.bounceback = +avg.toFixed(2);
          if (avg > 0.18) { res.symptoms.push('bounceback'); res.findings.push({ level: 'warn', text: `After stopping fast rolls/flips the gyro swings back ${(avg * 100).toFixed(0)}% of the move (${ev} stops). That is bounceback; D goes up slightly and I down.` }); }
          else res.findings.push({ level: 'info', text: `Stops after flips are clean (${(avg * 100).toFixed(0)}% overshoot over ${ev} stops).` });
        }
      } else res.findings.push({ level: 'info', text: 'No setpoint columns in this CSV, so bounceback was not checked.' });

      res.ok = true;
      return res;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
