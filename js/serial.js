// Talk to a Betaflight FC over USB with the Web Serial API (Chrome / Edge desktop).
// Flow: connect -> '#' enters CLI -> `diff all` -> (optional) send patch lines -> `save` (reboots).
(function (root) {
  const FPV = (root.FPV = root.FPV || {});
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let port = null, writer = null, reader = null, buf = '', lastRx = 0;

  FPV.serial = {
    supported: () => typeof navigator !== 'undefined' && 'serial' in navigator,
    connected: () => !!port,

    async connect() {
      if (port) return;
      const p = await navigator.serial.requestPort(); // user picks the FC in the browser popup
      try { await p.open({ baudRate: 115200 }); }
      catch (e) { throw new Error('Could not open the port. Close Betaflight Configurator (and any other app using the FC) and try again.'); }
      port = p; buf = ''; lastRx = Date.now();
      writer = p.writable.getWriter();
      reader = p.readable.getReader();
      const dec = new TextDecoder();
      (async () => {
        try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); lastRx = Date.now(); } }
        catch (e) { /* port closed / unplugged */ }
        port = null;
      })();
    },

    // Resolve once nothing has arrived for `quiet` ms (or `max` ms passed).
    async idle(quiet, max) {
      const t0 = Date.now();
      while (Date.now() - t0 < max) { await sleep(40); if (Date.now() - lastRx > quiet) return; }
    },
    async send(s) { if (!writer) throw new Error('Not connected'); await writer.write(new TextEncoder().encode(s)); },

    async enterCli() {
      buf = ''; await this.send('#'); await this.idle(500, 4000);
      if (!/#\s*$/.test(buf)) { await this.send('\r\n'); await this.idle(500, 3000); }
      if (!/#\s*$/.test(buf)) throw new Error('The FC did not enter CLI mode. Is this a Betaflight board, and is the right port selected?');
    },

    // Returns the clean `diff all` text.
    async readDiff() {
      await this.enterCli();
      buf = ''; await this.send('diff all\r\n'); await this.idle(900, 30000);
      let t = buf.replace(/\r/g, '');
      const i = t.search(/^# Betaflight/m);
      t = i >= 0 ? t.slice(i) : t.slice(t.indexOf('\n') + 1);
      t = t.replace(/\n#\s*$/, '').trimEnd() + '\n';
      if (t.length < 50) throw new Error('Got no settings back from the FC.');
      return t;
    },

    // Send CLI lines one by one. Returns [{line, error}] for lines the FC rejected. Does NOT save.
    async sendLines(lines, onProgress) {
      const errors = [];
      let n = 0;
      for (const line of lines) {
        buf = ''; await this.send(line + '\r\n'); await this.idle(120, 4000);
        const reply = buf.replace(/\r/g, '').split('\n').filter((l) => l.trim() && !l.includes(line) && !/^#\s*$/.test(l)).join(' ').trim();
        if (/invalid|error|unknown|not found|out of range/i.test(reply)) errors.push({ line, error: reply });
        if (onProgress) onProgress(++n, lines.length);
      }
      return errors;
    },

    async save() { await this.send('save\r\n'); await sleep(300); await this.close(); },

    async close() {
      try { if (reader) await reader.cancel(); } catch (e) { /* ignore */ }
      try { if (reader) reader.releaseLock(); } catch (e) { /* ignore */ }
      try { if (writer) writer.releaseLock(); } catch (e) { /* ignore */ }
      try { if (port) await port.close(); } catch (e) { /* ignore */ }
      port = writer = reader = null;
    },

    // `exit` leaves CLI and reboots the FC WITHOUT saving, so nothing half-applied stays active.
    async disconnect() { try { if (writer) await this.send('exit\r\n'); } catch (e) { /* ignore */ } await sleep(200); await this.close(); },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
