// Optional AI review. Sends ONLY the build description + proposed tune values (never the pasted CLI).
// Every suggestion is validated against FPV.RANGES, so the AI can only nudge known-safe settings.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});
  const MODEL = 'claude-sonnet-5-5';

  FPV.askAI = async function ({ apiKey, quad, changes, warnings, userNote }) {
    const allowed = Object.keys(FPV.RANGES).filter((k) => !FPV.RANGES[k].lock);
    const system =
      'You are an expert Betaflight 4.3-4.5 FPV tuner reviewing a rules-based tune for a beginner. ' +
      'Reply with ONLY JSON: {"summary": string, "adjustments": [{"name": string, "value": number|string, "reason": string}]}. ' +
      'Allowed setting names: ' + allowed.join(', ') + '. ' +
      'Be conservative: at most 8 adjustments, each within about 15% of the proposed value, never raise D on a noisy build, ' +
      'keep d_roll >= d_min_roll and gyro_lpf1_dyn_max_hz >= gyro_lpf1_dyn_min_hz. If the tune looks right, return an empty list.';
    const user = JSON.stringify({ build: quad, proposed: Object.fromEntries(changes.map((c) => [c.name, c.value])), warnings, pilotNotes: userNote || '' });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: MODEL, max_tokens: 1500, system, messages: [{ role: 'user', content: user }] }),
    });
    if (!res.ok) throw new Error(`API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const text = (data.content || []).map((b) => b.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('AI did not return JSON');
    const parsed = JSON.parse(m[0]);
    const accepted = [], rejected = [];
    (parsed.adjustments || []).slice(0, 8).forEach((a) => {
      const v = FPV.clampSetting(a.name, a.value);
      if (v === null || FPV.RANGES[a.name].lock) rejected.push(a.name);
      else accepted.push({ t: 'set', name: a.name, value: v, why: 'AI: ' + (a.reason || 'refinement'), ai: true });
    });
    return { summary: parsed.summary || '', accepted, rejected };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
