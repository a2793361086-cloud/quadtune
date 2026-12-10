# Changelog

## 0.5.1
- **Firmware versions checked against the real release tags** (4.3.2, 4.4.3, 4.5.5, 2025.12.5, 2026.6.2, 2026.12.2). Three generations are supported: 4.3–4.5 (`d_min_*`), 2025.12.x (D renamed: `d_*` base, `d_max_*` max) and 2026.6+ (battery settings move into a `battery_profile` block). The earlier 0.4.1 treated "2025.12+" as one generation, which was wrong for battery settings on 2025.12.x.
- GPS Rescue return height uses `gps_rescue_initial_alt` on 4.3 and `gps_rescue_return_alt` on 4.4+.
- **macOS app is now ad-hoc signed.** Earlier DMGs had a broken bundle signature, which makes macOS report the app as "damaged". If you installed an earlier DMG and it won't open, use this one.
- Tests check every emitted setting name against all six firmware generations.

## 0.5.0
- **CLI health check:** paste `diff all` and get warnings for common traps (no ARM switch, ARM assigned twice, RPM filter without bidirectional DShot, analog motor protocol, debug mode left on, low battery cut-off, wrong motor pole count, one UART given two functions).
- **GPS Rescue (opt-in):** if a GPS is assigned, optionally sets the GPS-RESCUE failsafe, minimum satellites, return height and speed.
- **Estimated flight time** in the result (rough, needs weight and battery size).
- 5 more presets: Pavo25, ProTek25 HD, ProTek35 V1.4 HD, MARK5 HD, Nazgul5 V3 HD (19 total).
- Every control now has an accessible name; `simplified_pids_mode` allowed values corrected (OFF/RP/RPY).

## 0.4.1
- **Bug fix:** the battery capacity setting was written as `battery_capacity`, which is not a Betaflight setting in any version (it is `bat_capacity`), so the FC rejected that line. Fixed.
- **Betaflight 2025.12+ support:** newer firmware renamed the D settings (`d_roll` is the base D, `d_max_roll` the maximum, no more `d_min_roll`) and moved battery settings into a `battery_profile` block. QuadTune now detects the version from your CLI (or you pick it in step 3) and writes the right names and blocks.
- **Regression guard:** tests check every setting the app can emit against the real firmware's settings table for 4.5.1 and the newest firmware (`tests/firmware-names.js`).
- Intel Mac DMG added to releases.

## 0.4.0
- Mode switches are matched by Betaflight mode id: an existing ARM/ANGLE/etc. in your CLI is left alone instead of duplicated; free slots are reused. Added Turtle (35) and Beeper (13) options.
- The PID/rate profile selected at `save` is now the one you tuned, in both the Patch and Full CLI outputs (`diff all` ends with "restore original profile selection" lines, which are rewritten).
- Optional Smooth and Sharp PID profile variants (profiles are named BALANCED / SMOOTH / SHARP).
- Stick-rate curve chart (same formula as Betaflight's Actual rates).
- Print / save as PDF sheet and recent setups (localStorage).

## 0.3.1
- Raw `.bbl`/`.bfl` blackbox reader (experimental): MINMOTOR predictor, refuses unknown predictors/encodings.
- Desktop app packages icon, manifest and service worker; build fails if `index.html` references a file that was not packaged.
- Share links copied from the desktop app use the public Pages URL.

## 0.3.0
- Visual polish, free-text symptom detection, board-mismatch warning.

## 0.2.x
- Blackbox CSV analysis, Electron desktop wrapper, stick-rate presets, pre-flight checklist, share links, offline mode, more BNF presets, sanity warnings, CI tests.
