// EXPERIMENTAL decoder for raw Betaflight blackbox logs (.bbl / .bfl), written from the public
// blackbox log format. It has only been tested on synthetic logs. Every result is sanity-checked and
// the decoder refuses (returns a reason) rather than guess; the app then asks for a CSV export instead.
// Output has the same shape as FPV.blackbox.parseCsv so the same analysis runs on it.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});
  const E = { SVB: 0, UVB: 1, NEG14: 3, T8_8SVB: 6, T2_3S32: 7, T8_4S16: 8, NULL: 9 };
  const MAGIC = 'H Product:Blackbox';
  const WANT = { time: 'time(us)', 'gyroadc[0]': 'gyroadc[0]', 'gyroadc[1]': 'gyroadc[1]', 'gyroadc[2]': 'gyroadc[2]', 'rccommand[0]': 'rccommand[0]', 'rccommand[1]': 'rccommand[1]', 'rccommand[3]': 'rccommand[3]', 'setpoint[0]': 'setpoint[0]', 'setpoint[1]': 'setpoint[1]', 'motor[0]': 'motor[0]', 'motor[1]': 'motor[1]', 'motor[2]': 'motor[2]', 'motor[3]': 'motor[3]' };

  const sx = (v, bits) => (v & (1 << (bits - 1)) ? v - (1 << bits) : v);

  class Reader {
    constructor(b, p, end) { this.b = b; this.p = p; this.end = end; }
    byte() { if (this.p >= this.end) throw new Error('EOF'); return this.b[this.p++]; }
    uvb() {
      let v = 0, mul = 1;
      for (let i = 0; i < 5; i++) { const c = this.byte(); v += (c & 0x7f) * mul; if (!(c & 0x80)) return v; mul *= 128; }
      throw new Error('bad varint');
    }
    svb() { const u = this.uvb(); return u % 2 === 0 ? u / 2 : -(u + 1) / 2; }
  }

  function readTag2_3S32(r, out) {
    const lead = r.byte();
    switch (lead >> 6) {
      case 0: out[0] = sx((lead >> 4) & 3, 2); out[1] = sx((lead >> 2) & 3, 2); out[2] = sx(lead & 3, 2); break;
      case 1: { out[0] = sx(lead & 15, 4); const b = r.byte(); out[1] = sx(b >> 4, 4); out[2] = sx(b & 15, 4); break; }
      case 2: { out[0] = sx(lead & 63, 6); out[1] = sx(r.byte() & 63, 6); out[2] = sx(r.byte() & 63, 6); break; }
      default: {
        for (let i = 0; i < 3; i++) {
          const sel = (lead >> (i * 2)) & 3;
          if (sel === 0) out[i] = sx(r.byte(), 8);
          else if (sel === 1) { const a = r.byte(); out[i] = sx(a | (r.byte() << 8), 16); }
          else if (sel === 2) { const a = r.byte(), b = r.byte(); out[i] = sx(a | (b << 8) | (r.byte() << 16), 24); }
          else { const a = r.byte(), b = r.byte(), c = r.byte(); out[i] = (a | (b << 8) | (c << 16) | (r.byte() << 24)) | 0; }
        }
      }
    }
  }

  function readTag8_4S16_v2(r, out) {
    const sel = r.byte();
    let nib = 0, buf = 0;
    for (let i = 0; i < 4; i++) {
      switch ((sel >> (i * 2)) & 3) {
        case 0: out[i] = 0; break;
        case 1:
          if (nib === 0) { buf = r.byte(); out[i] = sx(buf >> 4, 4); nib = 1; } else { out[i] = sx(buf & 15, 4); nib = 0; }
          break;
        case 2:
          if (nib === 0) out[i] = sx(r.byte(), 8);
          else { let c1 = (buf << 4) & 0xf0; buf = r.byte(); c1 |= buf >> 4; out[i] = sx(c1, 8); }
          break;
        default:
          if (nib === 0) { const c1 = r.byte(), c2 = r.byte(); out[i] = sx((c1 << 8) | c2, 16); }
          else {
            let c1 = (buf << 4) & 0xf0; buf = r.byte(); c1 |= buf >> 4;
            let c2 = (buf << 4) & 0xf0; buf = r.byte(); c2 |= buf >> 4;
            out[i] = sx((c1 << 8) | c2, 16);
          }
      }
    }
  }

  // Raw (pre-predictor) values for one frame, following the header's encodings.
  function readRaw(r, def) {
    const n = def.enc.length, raw = new Array(n).fill(0), tmp = [0, 0, 0, 0];
    for (let i = 0; i < n; ) {
      const enc = def.enc[i];
      if (enc === E.SVB) raw[i++] = r.svb();
      else if (enc === E.UVB) raw[i++] = r.uvb();
      else if (enc === E.NEG14) { const u = r.uvb() & 0x3fff; raw[i++] = -sx(u, 14); }
      else if (enc === E.NULL) raw[i++] = 0;
      else if (enc === E.T8_8SVB) {
        let cnt = 1;
        while (cnt < 8 && i + cnt < n && def.enc[i + cnt] === E.T8_8SVB) cnt++;
        if (cnt === 1) raw[i++] = r.svb();
        else { const tag = r.byte(); for (let j = 0; j < cnt; j++) raw[i + j] = tag & (1 << j) ? r.svb() : 0; i += cnt; }
      } else if (enc === E.T2_3S32) { readTag2_3S32(r, tmp); for (let j = 0; j < 3 && i + j < n; j++) raw[i + j] = tmp[j]; i += 3; }
      else if (enc === E.T8_4S16) { readTag8_4S16_v2(r, tmp); for (let j = 0; j < 4 && i + j < n; j++) raw[i + j] = tmp[j]; i += 4; }
      else throw new Error('unsupported encoding ' + enc);
    }
    return raw;
  }

  function skipEvent(r) {
    const t = r.byte();
    switch (t) {
      case 0: r.uvb(); return false;
      case 13: { const f = r.byte(); if (f & 128) for (let i = 0; i < 4; i++) r.byte(); else r.svb(); return false; }
      case 14: r.uvb(); r.uvb(); return false;
      case 15: for (let i = 0; i < 4; i++) r.byte(); return false;
      case 30: r.uvb(); r.uvb(); return false;
      case 255: for (let i = 0; i < 11; i++) r.byte(); return true; // "End of log\0"
      default: throw new Error('unknown event ' + t);
    }
  }

  function parseHeaders(b, start, end) {
    const h = {};
    let p = start;
    while (p + 1 < end && b[p] === 0x48 && b[p + 1] === 0x20) {
      let q = p;
      while (q < end && b[q] !== 0x0a) q++;
      if (q >= end) break;
      let line = '';
      for (let i = p + 2; i < q; i++) line += String.fromCharCode(b[i]);
      const c = line.indexOf(':');
      if (c > 0) h[line.slice(0, c)] = line.slice(c + 1).replace(/\r$/, '');
      p = q + 1;
    }
    return { h, pos: p };
  }

  const ints = (s) => (s || '').split(',').map((x) => parseInt(x, 10));

  function decodeOne(b, start, end) {
    const { h, pos: bodyStart } = parseHeaders(b, start, end);
    if (parseInt(h['Data version'] || '2', 10) < 2) return { error: 'This log uses an old blackbox data format (version 1).' };
    const defs = {};
    for (const ft of 'IPSGH') {
      if (!h['Field ' + ft + ' name']) continue;
      defs[ft] = { names: h['Field ' + ft + ' name'].split(','), pred: ints(h['Field ' + ft + ' predictor']), enc: ints(h['Field ' + ft + ' encoding']) };
    }
    if (!defs.I || !defs.P) return { error: 'The log header has no loop-frame definitions.' };
    const names = defs.I.names.map((x) => x.trim().toLowerCase());
    if (defs.P.enc.length !== names.length || defs.I.enc.length !== names.length) return { error: 'The log header is inconsistent.' };
    const idx = (n) => names.indexOf(n);
    const iTime = idx('time'), iGyro = idx('gyroadc[0]'), iM0 = idx('motor[0]');
    if (iTime < 0 || iGyro < 0) return { error: 'The log has no time/gyro fields.' };
    const minThrottle = parseInt(h.minthrottle || '1000', 10), vbatref = parseInt(h.vbatref || '0', 10);
    const minMotor = parseInt((h.motorOutput || '').split(',')[0], 10);
    // Refuse logs that use a predictor or encoding we do not implement, instead of guessing.
    const KNOWN_PRED = [0, 1, 2, 3, 4, 5, 6, 8, 9, 11], KNOWN_ENC = [0, 1, 3, 6, 7, 8, 9];
    for (const ft of 'IP') {
      if (defs[ft].pred.length !== names.length) return { error: 'The log header is inconsistent.' };
      for (let i = 0; i < names.length; i++) {
        if (!KNOWN_PRED.includes(defs[ft].pred[i])) return { error: `This log uses a field predictor (${defs[ft].pred[i]}) this reader does not know. Export a CSV from Blackbox Explorer instead.` };
        if (!KNOWN_ENC.includes(defs[ft].enc[i])) return { error: `This log uses a field encoding (${defs[ft].enc[i]}) this reader does not know. Export a CSV from Blackbox Explorer instead.` };
      }
    }
    if (defs.I.pred.includes(11) && !Number.isFinite(minMotor)) return { error: 'The log header has no motorOutput range.' };
    const cols = {}, take = [];
    names.forEach((n, i) => { if (WANT[n]) { cols[WANT[n]] = []; take.push([i, WANT[n]]); } });

    const predict = (def, raw, prev, prev2, cur) => {
      for (let i = 0; i < raw.length; i++) {
        const v = raw[i];
        switch (def.pred[i]) {
          case 1: cur[i] = v + (prev ? prev[i] : 0); break;
          case 2: cur[i] = v + (prev ? 2 * prev[i] - prev2[i] : 0); break;
          case 3: cur[i] = v + (prev ? Math.trunc((prev[i] + prev2[i]) / 2) : 0); break;
          case 4: cur[i] = v + minThrottle; break;
          case 5: cur[i] = v + cur[iM0]; break;
          case 6: cur[i] = v + (prev ? prev[i] + 1 : 0); break;
          case 8: cur[i] = v + 1500; break;
          case 9: cur[i] = v + vbatref; break;
          case 11: cur[i] = v + minMotor; break; // MINMOTOR: lowest motor output from the header
          default: cur[i] = v; // predictor 0 (raw); unknown ids were refused above
        }
      }
    };

    const r = new Reader(b, bodyStart, end);
    const errs = [];
    let prev = null, prev2 = null, valid = false, good = 0, bad = 0, lastT = null, offset = 0, ended = false, inJunk = false;
    const push = (cur, t) => {
      offset = t - cur[iTime]; lastT = t;
      for (const [i, key] of take) cols[key].push(key === 'time(us)' ? t : cur[i]);
      good++;
    };

    while (r.p < end && !ended) {
      const fs = r.p, m = b[r.p];
      try {
        if (m === 73 || m === 80) { // I or P
          r.p++;
          const cur = new Array(names.length);
          if (m === 73) {
            predict(defs.I, readRaw(r, defs.I), null, null, cur);
            let t = cur[iTime] + offset;
            if (lastT !== null) {
              if (t < lastT - 2147483648) t += 4294967296; // 32-bit microsecond counter wrapped
              if (!(t > lastT && t - lastT < 6e8)) throw new Error('implausible I frame');
            }
            prev = cur.slice(); prev2 = cur.slice(); valid = true; inJunk = false;
            push(cur, t);
          } else {
            const raw = readRaw(r, defs.P);
            if (!valid) { bad++; r.p = fs + 1; continue; }
            predict(defs.P, raw, prev, prev2, cur);
            const dt = cur[iTime] - prev[iTime];
            if (!(dt > 0 && dt < 1e6) || Math.abs(cur[iGyro]) > 20000) throw new Error('implausible P frame');
            prev2 = prev; prev = cur; inJunk = false;
            push(cur, cur[iTime] + offset);
          }
        } else if (m === 69) { r.p++; ended = skipEvent(r); inJunk = false; }
        else if (m === 83 || m === 71 || m === 72) { // S, G, H: decode only to stay in sync
          const def = defs[String.fromCharCode(m)];
          r.p++;
          if (!def) throw new Error('no def');
          readRaw(r, def); inJunk = false;
        } else throw new Error('junk');
      } catch (e) {
        if (e.message === 'EOF') break;
        if (errs.length < 5) errs.push(e.message + '@' + (fs - bodyStart) + ' m=' + m);
        if (!inJunk) bad++;
        inJunk = true; valid = false;
        r.p = fs + 1;
      }
    }
    return { cols, good, bad, ended, header: h, errs };
  }

  FPV.bbl = {
    isBbl(bytes) {
      let s = '';
      for (let i = 0; i < Math.min(bytes.length, MAGIC.length); i++) s += String.fromCharCode(bytes[i]);
      return s === MAGIC;
    },

    // Returns {ok:true, cols, info} or {ok:false, error}
    decode(bytes) {
      const marker = Array.from(MAGIC).map((c) => c.charCodeAt(0));
      const starts = [];
      for (let i = 0; i + marker.length <= bytes.length; i++) {
        if (bytes[i] !== 0x48) continue;
        let ok = true;
        for (let j = 1; j < marker.length; j++) if (bytes[i + j] !== marker[j]) { ok = false; break; }
        if (ok) starts.push(i);
      }
      if (!starts.length) return { ok: false, error: 'This does not look like a Betaflight blackbox log.' };
      let best = null, lastErr = '';
      starts.forEach((s, k) => {
        let res;
        try { res = decodeOne(bytes, s, k + 1 < starts.length ? starts[k + 1] : bytes.length); } catch (e) { res = { error: 'Could not read this log: ' + e.message }; }
        if (res.error) { lastErr = res.error; return; }
        if (!best || res.good > best.good) best = res;
      });
      if (!best) return { ok: false, error: lastErr || 'Could not read this log.' };
      const total = best.good + best.bad;
      const t = best.cols['time(us)'] || [];
      const gyro = best.cols['gyroadc[0]'] || [];
      const gMax = gyro.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
      if (best.good < 2000) return { ok: false, error: 'Too little flight data could be read from this .bbl (' + best.good + ' frames' + (best.errs && best.errs.length ? '; first problems: ' + best.errs.join(', ') : '') + '). Export a CSV from Blackbox Explorer instead.' };
      if (best.bad / Math.max(1, total) > 0.1) return { ok: false, error: 'Too many damaged frames in this .bbl (' + best.bad + ' of ' + total + (best.errs && best.errs.length ? '; first: ' + best.errs.join(', ') : '') + '). Export a CSV from Blackbox Explorer instead.' };
      if (gMax > 10000 || t[t.length - 1] <= t[0]) return { ok: false, error: 'The decoded values look wrong, so this .bbl was not trusted. Export a CSV from Blackbox Explorer instead.' };
      return { ok: true, cols: best.cols, info: { frames: best.good, damaged: best.bad, logs: starts.length } };
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
