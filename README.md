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
- **BNF presets** – 19 ready-to-fly quads: Baby Ape Pro V3, Meteor75 Pro, Meteor65 Pro, Air65 II (Freestyle/Racing), Air75 II, Beta75 Pro, Beta85 Pro 2, Meteor85, Tinyhawk II, Mobula8, Pavo25, ProTek25 HD, ProTek35 V1.4 HD, Cinelog25 V2, Cinelog35 V2, Nazgul Evoque F5, Nazgul5 V3 HD, MARK5 HD (`FPV.PRESETS` in `js/data.js`). Presets tune only; they don't touch ports. Specs come from retailer/review pages and each preset lists what to double-check.
- **Stick rates** – pick a rates preset (beginner, whoop, cinematic, freestyle, racing); written into the `rateprofile` block, in place in your CLI.
- **Switches** – ARM, ANGLE, optional Turtle mode and Beeper. Existing modes in your CLI are never duplicated (Betaflight ORs duplicate ranges), and empty `dump` placeholders are reused.
- **Smooth / Sharp profiles** – optionally fill the other two PID profiles with gentler and crisper variants of your tune. The profile you tuned is the one selected at `save`.
- **Rate curve** – live chart of the chosen stick rates, using the firmware's Actual-rates maths.
- **Print / save as PDF** and **recent setups** (kept in this browser only).
- **Pre-flight checklist** – personalised bench / first-flight / after-flight checklist in the result.
- **Share links** – copy a link that restores your quad answers (never your CLI or API key).
- **Offline / installable** – PWA with a service worker when served over http(s).
- **UART wizard** – 630+ boards generated from the [Betaflight config repo](https://github.com/betaflight/config) with firmware default wiring hints. Detects UART conflicts.
- **CLI patcher** – paste `diff all` and values are edited in place, with a before → after table.
- **USB** – read `diff all` from the FC and send the patch with error checking (Web Serial). Nothing is saved until you confirm.
- **Optional AI review** – Claude double-checks the tune. Only the build description and proposed values are sent, and suggestions are clamped to safe ranges.

## Blackbox analysis

In step 3, load a `.bbl` log or a CSV exported from Betaflight Blackbox Explorer (or made with `blackbox_decode`). QuadTune measures gyro noise, oscillation, propwash after throttle chops, bounceback after flips and motor load, then feeds the results into the tune. Raw `.bbl` / `.bfl` files are decoded directly by an **experimental** reader (`js/bbl.js`, tested only on synthetic logs; it refuses a log it can't trust and asks for a CSV instead). Thresholds are heuristics.

## Download (macOS DMG, Windows installer)

Get the latest from the [Releases page](https://github.com/a2793361086-cloud/quadtune/releases/latest): `QuadTune.Setup.<version>.exe` for Windows and `QuadTune-<version>-arm64.dmg` for Apple Silicon Macs (M1 and newer) or `QuadTune-<version>.dmg` for Intel Macs. Builds are unsigned, so macOS needs right-click → Open the first time and Windows shows a SmartScreen "More info → Run anyway" prompt.

`desktop/` wraps the same web app in Electron with USB support. The Windows installer is built by GitHub Actions when a `v*` tag is pushed. GitHub currently cancels the macOS job before it gets a runner (an account/billing restriction, not a workflow bug), so the Mac DMG is built locally and attached to the release: `cd desktop && npm install && npm run dist:mac` (arm64 + x64), then `gh release upload <tag> dist/*.dmg`.

## Tests

`tests/run.js` covers the engine, CLI patcher, setup, blackbox analysis, rates and every preset (`node tests/run.js`; CI runs it on every push). Without Node on macOS: `QT_DIR=$PWD osascript -l JavaScript tests/jsc.js`.

## Safety

Always test with **props off**, then hover low and check motor temperature. Presets use specs from retailer/review pages – verify them. Targets Betaflight 4.3+. Use at your own risk.

## Regenerating the board list

`js/boards.js` is generated from the Betaflight config repo's `config.h` files; don't edit it by hand.
