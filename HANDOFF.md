# QuadTune – hand-off notes (to continue on another computer)

Give this file to Claude Code on the new machine (open this folder, say "read HANDOFF.md and continue").

## What this is
Browser app that tunes FPV drones for Betaflight (4.3+) and sets up UARTs for beginners. Plain HTML/JS, no build, no backend. Run: `python3 -m http.server 8765` then open http://localhost:8765 in desktop Chrome/Edge.

## Layout
- `index.html`, `style.css` – 4-step wizard (quad → FC/UARTs → CLI → result)
- `js/tune.js` – tune engine (size anchors, noise score → filters, PID multipliers, symptoms)
- `js/cli.js` – parse/patch Betaflight CLI (`diff all`), builds patch script
- `js/setup.js` – UART/device assignment → serial/feature/set ops, conflict checks
- `js/data.js` – prop sizes, devices, safe setting ranges (`RANGES`), BNF presets (`PRESETS`)
- `js/boards.js` – GENERATED from github.com/betaflight/config (633 boards, UARTs + default wiring hints)
- `js/ai.js` – optional Claude review; output validated against `RANGES` (AI cannot touch `lock` settings)
- `js/serial.js` – Web Serial: read `diff all`, send patch lines, save/reboot
- `presets/babyape_pro_v3.txt` – saved patch for the DarwinFPV Baby Ape Pro V3
- `js/blackbox.js` – CSV blackbox analysis (noise, oscillation, propwash, bounceback, motor load); raw .bbl decoded by experimental `js/bbl.js` (synthetic-log tests only)
- `js/extras.js` – stick-rate presets, pre-flight checklist
- `desktop/` – Electron wrapper; `.github/workflows/release.yml` builds Windows + Mac (Mac job is cancelled by GitHub with no runner, so build the DMG locally and `gh release upload`; v0.3.1 has both installers)
- `sw.js`, `manifest.webmanifest` – offline/PWA
- `tests/run.js` – engine/CLI/setup/blackbox/preset tests (`node tests/run.js`, or `tests/jsc.js` without Node)

## Decisions & state
- Explicit PIDs require `simplified_*` modes OFF; engine sets them OFF.
- BNF presets tune only (`keepPorts`) – never touch ports/receiver.
- Baby Ape Pro V3 spec (3", 3016 props, 1104 4300KV, F411 AIO, 3S 500 mAh, ~125 g) came from retailer pages; motor size (1104 vs 1404) and ESC firmware (bidir DShot?) are unverified.
- Earlier hand-written SpeedyBee wiring hints were wrong and were replaced by generated data.
- USB code is tested only against a simulated FC, not real hardware. `exit` on disconnect reboots without saving.
- Tune values (baseline PIDs) are estimates; nothing has been flown.
- Git: one local commit (`main`) authored as the GitHub noreply address; NOT pushed (no gh / credentials were available). No license added yet.

## Next ideas
Push to GitHub (public repo `quadtune`), more BNF presets, license, test USB on real hardware, blackbox-based tuning.
