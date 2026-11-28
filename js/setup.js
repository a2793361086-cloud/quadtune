// Beginner setup: UART/device assignments -> Betaflight CLI ops (serial, features, receiver, battery, arming).
(function (root) {
  const FPV = (root.FPV = root.FPV || {});
  const DEV = () => Object.fromEntries(FPV.DEVICES.map((d) => [d.id, d]));
  const serialLine = (uart, mask, gpsBaud) => `serial ${uart - 1} ${mask} 115200 ${gpsBaud || '57600'} 0 115200`;

  // assignments: [{device:'rx_crsf', uart:6}, ...]
  function checkAssignments(board, assignments) {
    const dev = DEV(), warnings = [], used = {};
    (assignments || []).forEach((a) => {
      const d = dev[a.device];
      if (!d || !a.uart) return;
      if (!board.uarts.includes(a.uart)) warnings.push(`${d.label}: UART${a.uart} does not exist on this board.`);
      if (used[a.uart]) warnings.push(`UART${a.uart} is used for both "${used[a.uart].label}" and "${d.label}". One UART can only run one device – move one of them.`);
      else used[a.uart] = d;
      if (board.reserved && board.reserved[a.uart] && d.id !== 'bluetooth') warnings.push(`UART${a.uart} is normally wired to the board's ${board.hints && board.hints[a.uart] ? board.hints[a.uart] : 'built-in device'}. Using it for "${d.label}" may disable that.`);
    });
    const rx = (assignments || []).filter((a) => dev[a.device] && dev[a.device].rx && a.uart);
    if (rx.length === 0) warnings.push('No serial receiver selected. Pick your receiver type and the UART it is wired to (or ignore if your receiver is built into the FC).');
    if (rx.length > 1) warnings.push('More than one receiver is selected – only one can be active.');
    return warnings;
  }

  function buildSetup(o) {
    const dev = DEV(), board = o.board, ops = [], seen = {};
    const warnings = checkAssignments(board, o.assignments);
    const assigned = {};
    (o.assignments || []).forEach((a) => {
      const d = dev[a.device];
      if (!d || !a.uart || assigned[a.uart] || !board.uarts.includes(a.uart)) return; // first one wins
      assigned[a.uart] = d;
      ops.push({ t: 'serial', id: a.uart - 1, line: serialLine(a.uart, d.mask, d.gpsBaud), why: `UART${a.uart} → ${d.label}` });
      (d.sets || []).forEach(([k, v]) => ops.push({ t: 'set', name: k, value: v, why: d.label }));
      (d.features || []).forEach((f) => {
        const on = !f.startsWith('-'), name = f.replace('-', '');
        const key = name + on;
        if (!seen[key]) { seen[key] = 1; ops.push({ t: 'feature', name, on, why: d.label }); }
      });
    });
    // Unassigned UARTs: keep board-reserved ones (e.g. Bluetooth), clear the rest if requested.
    board.uarts.forEach((u) => {
      if (assigned[u]) return;
      if (board.reserved && board.reserved[u]) ops.push({ t: 'serial', id: u - 1, line: serialLine(u, 1), why: `UART${u}: ${board.reserved[u]}` });
      else if (o.clearUnassigned) ops.push({ t: 'serial', id: u - 1, line: serialLine(u, 0), why: `UART${u} unused – cleared to avoid conflicts` });
    });
    // Basics
    ops.push({ t: 'set', name: 'motor_pwm_protocol', value: 'DSHOT300', why: 'Reliable digital motor protocol for all modern ESCs' });
    ops.push({ t: 'set', name: 'vbat_max_cell_voltage', value: o.hv ? 435 : 420, why: o.hv ? 'LiHV battery' : 'Standard LiPo' });
    ops.push({ t: 'set', name: 'vbat_min_cell_voltage', value: 330, why: 'Battery empty threshold' });
    ops.push({ t: 'set', name: 'vbat_warning_cell_voltage', value: 350, why: 'Low-battery warning – land soon' });
    if (o.arm) ops.push({ t: 'raw', prefix: 'aux 0 ', label: 'aux ARM', line: 'aux 0 0 0 1700 2100 0 0', why: 'Arm with AUX1 switch HIGH' });
    if (o.angle) ops.push({ t: 'raw', prefix: 'aux 1 ', label: 'aux ANGLE', line: 'aux 1 1 1 1700 2100 0 0', why: 'Self-level (Angle) mode with AUX2 switch HIGH – ideal for learning' });
    return { ops, warnings };
  }

  FPV.checkAssignments = checkAssignments;
  FPV.buildSetup = buildSetup;
})(typeof globalThis !== 'undefined' ? globalThis : this);
