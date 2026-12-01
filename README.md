# QuadTune

Easy Betaflight setup and tuning for FPV beginners. Describe your quad, pick your flight controller and UARTs, and get a safe PID + filter tune plus port setup you can paste into the Betaflight CLI – or send straight to the FC over USB.

No build step, no backend: plain HTML/JS that runs in the browser.

## Run

```bash
python3 -m http.server 8765
```

Open <http://localhost:8765> in desktop **Chrome or Edge** (needed for USB).

## Features

- **Tune engine** – PIDs, feedforward, gyro/D-term filters, dynamic notch and RPM filter from prop size, cells, weight, KV, build quality, flying style and symptoms (hot motors, propwash…).
- **BNF presets** – DarwinFPV Baby Ape Pro V3 so far (`FPV.PRESETS` in `js/data.js`). Presets tune only; they don't touch ports.
- **UART wizard** – 630+ boards generated from the [Betaflight config repo](https://github.com/betaflight/config) with firmware default wiring hints. Detects UART conflicts.
- **CLI patcher** – paste `diff all` and values are edited in place, with a before → after table.
- **USB** – read `diff all` from the FC and send the patch with error checking (Web Serial). Nothing is saved until you confirm.
- **Optional AI review** – Claude double-checks the tune. Only the build description and proposed values are sent, and suggestions are clamped to safe ranges.

## Blackbox analysis

In step 3, load a CSV exported from Betaflight Blackbox Explorer (or made with `blackbox_decode`). QuadTune measures gyro noise, oscillation, propwash after throttle chops, bounceback after flips and motor load, then feeds the results into the tune. Raw `.bbl` files are not read directly yet. Thresholds are heuristics.

## Desktop apps (macOS DMG, Windows installer)

`desktop/` wraps the same web app in Electron with USB support. Builds run on GitHub Actions: push a tag like `v0.2.0` (or run the workflow manually) and the DMG and `.exe` are attached to the release. Builds are unsigned, so macOS needs right-click → Open the first time and Windows shows a SmartScreen "More info → Run anyway" prompt. Local build: `cd desktop && npm install && npm run dist:mac` (or `dist:win`).

## Tests

`tests/run.js` covers the engine, CLI patcher and setup (`node tests/run.js`).

## Safety

Always test with **props off**, then hover low and check motor temperature. Presets use specs from retailer/review pages – verify them. Targets Betaflight 4.3+. Use at your own risk.

## Regenerating the board list

`js/boards.js` is generated from the Betaflight config repo's `config.h` files; don't edit it by hand.
