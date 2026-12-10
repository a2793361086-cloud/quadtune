# Changelog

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
