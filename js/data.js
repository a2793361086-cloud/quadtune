// Static data: prop sizes, boards, UART devices, safe setting ranges.
(function (root) {
  const FPV = (root.FPV = root.FPV || {});

  FPV.PROP_SIZES = [
    { v: 1.6, label: 'Tiny whoop (31–40 mm)' },
    { v: 2, label: '2"' },
    { v: 2.5, label: '2.5"' },
    { v: 3, label: '3"' },
    { v: 3.5, label: '3.5"' },
    { v: 4, label: '4"' },
    { v: 5, label: '5" (freestyle / race)' },
    { v: 6, label: '6"' },
    { v: 7, label: '7" (long range)' },
  ];

  // uarts = UART numbers physically available. hints = what that UART is usually used for on the board.
  // Always double-check against the board's wiring diagram.
  FPV.BOARDS = [
    { id: 'generic6', name: 'Generic FC – 6 UARTs (F405 / F722 / H7 style)', uarts: [1, 2, 3, 4, 5, 6] },
    { id: 'generic4', name: 'Generic FC – 4 UARTs (F411 / small AIO)', uarts: [1, 2, 3, 4] },
    { id: 'generic8', name: 'Generic FC – 8 UARTs (H743 style)', uarts: [1, 2, 3, 4, 5, 6, 7, 8] },
  ];
  // Real boards, generated from the Betaflight config repo (js/boards.js). Hints = firmware default wiring.
  (FPV.BOARD_DB || []).forEach((b) => {
    const hints = {}, reserved = {};
    Object.entries(b.hints || {}).forEach(([u, h]) => {
      hints[u] = h;
      if (/MSP\/BT/.test(h)) reserved[u] = 'MSP / Bluetooth link (kept enabled)';
    });
    FPV.BOARDS.push({
      id: b.id, name: `${b.name}${b.mf ? ' – ' + b.mf : ''}${b.mcu ? ' (' + b.mcu + ')' : ''}`, uarts: b.uarts, hints, reserved,
      note: Object.keys(hints).length
        ? 'Betaflight default wiring for this board is shown next to each UART. Always confirm against your board\'s pad labels.'
        : 'UART list is from the Betaflight board config. Match UART numbers to your board\'s pad labels (e.g. R6/T6 = UART6).',
    });
  });

  // mask = Betaflight serial function mask. needs = which pads you must wire.
  FPV.DEVICES = [
    { id: 'rx_crsf', label: 'Receiver – ELRS / Crossfire', help: 'CRSF protocol, wire TX + RX', mask: 64, needs: 'TX+RX', rx: true,
      features: ['RX_SERIAL', '-RX_PPM'], sets: [['serialrx_provider', 'CRSF']] },
    { id: 'rx_sbus', label: 'Receiver – SBUS (FrSky / Futaba)', help: 'RX only. Some F4 boards need an SBUS inverter pad', mask: 64, needs: 'RX', rx: true,
      features: ['RX_SERIAL', '-RX_PPM'], sets: [['serialrx_provider', 'SBUS']] },
    { id: 'rx_ghst', label: 'Receiver – Ghost', help: 'TX + RX', mask: 64, needs: 'TX+RX', rx: true,
      features: ['RX_SERIAL', '-RX_PPM'], sets: [['serialrx_provider', 'GHST']] },
    { id: 'rx_ibus', label: 'Receiver – iBUS (FlySky)', help: 'RX only', mask: 64, needs: 'RX', rx: true,
      features: ['RX_SERIAL', '-RX_PPM'], sets: [['serialrx_provider', 'IBUS']] },
    { id: 'rx_spek', label: 'Receiver – Spektrum satellite', help: 'RX only, 3.3V', mask: 64, needs: 'RX', rx: true,
      features: ['RX_SERIAL', '-RX_PPM'], sets: [['serialrx_provider', 'SPEK2048']] },
    { id: 'vtx_hd', label: 'HD video – DJI / HDZero / Walksnail', help: 'MSP DisplayPort OSD, TX + RX', mask: 1, needs: 'TX+RX', video: true,
      features: ['OSD'], sets: [['osd_displayport_device', 'MSP'], ['vcd_video_system', 'HD']] },
    { id: 'vtx_sa', label: 'Analog VTX control – SmartAudio', help: 'TX only (to VTX SmartAudio pad)', mask: 2048, needs: 'TX', video: true, features: ['OSD'] },
    { id: 'vtx_tramp', label: 'Analog VTX control – IRC Tramp', help: 'TX only (to VTX Tramp pad)', mask: 4096, needs: 'TX', video: true, features: ['OSD'] },
    { id: 'gps', label: 'GPS', help: 'TX + RX (GPS TX → FC RX)', mask: 2, needs: 'TX+RX',
      features: ['GPS'], sets: [['gps_provider', 'UBLOX'], ['gps_auto_baud', 'ON'], ['gps_auto_config', 'ON']], gpsBaud: '57600' },
    { id: 'esc_telem', label: 'ESC telemetry (wired, BLHeli_32 / AM32)', help: 'Only the FC RX pad is used', mask: 1024, needs: 'RX', features: ['ESC_SENSOR'] },
    { id: 'bluetooth', label: 'Bluetooth / configurator app (MSP)', help: 'e.g. SpeedyBee app', mask: 1, needs: 'TX+RX' },
    { id: 'smartport', label: 'FrSky SmartPort telemetry', help: 'TX (inverted on some MCUs)', mask: 32, needs: 'TX', features: ['TELEMETRY'] },
  ];

  // Ready-to-fly (BNF/PNP) presets. Keys are form field ids. Specs come from retailer/review pages;
  // anything a listing disagreed on is in `verify` so the user can correct it.
  FPV.PRESETS = [
    {
      id: 'babyape_pro_v3',
      name: 'DarwinFPV Baby Ape Pro V3 (3", 2–3S)',
      fields: { propSize: 3, blades: 3, cells: 3, hv: false, capacity: 500, auw: 125, kv: 4300, poles: 14, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'yes', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '3" 142 mm frame · 3016 3-blade props · 1104 4300KV motors · F411 AIO with 15A ESC · ~74 g without battery, ~125 g on a 3S 450–550 mAh pack',
      verify: [
        'Motors: most listings say 1104 4300KV, one says 1404. Check the sticker on your motor bell.',
        'ESC firmware is not stated. If it runs Bluejay/AM32 you can enable bidirectional DShot: set "Bidirectional DShot" to Yes for a cleaner tune.',
        'Weight is estimated (74 g bare + ~50 g battery). Put your real flying weight in the weight field.',
      ],
      sources: [
        ['GetFPV listing', 'https://www.getfpv.com/darwinfpv-baby-ape-pro-v3-3-quadcopter-w-caddx-ant.html'],
        ['Oscar Liang BabyApe III review', 'https://oscarliang.com/darwinfpv-babyape-v3/'],
      ],
      keepPorts: true, // BNFs ship with receiver/VTX already configured: tune only, don't touch UARTs
    },
    {
      id: 'meteor75_pro',
      name: 'BetaFPV Meteor75 Pro (75 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 3, cells: 1, hv: true, capacity: 550, auw: 45, kv: 22000, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '75 mm whoop · 40 mm 3-blade props · 1102 ~21–22k KV motors · 1S 5A AIO FC · ~31 g bare, ~45 g with a 1S 550 mAh pack',
      verify: [
        'KV differs by release: older units say 22000KV, 2026 listings say 21000KV. Check your box or motor sticker.',
        'HD (Walksnail/HDZero) versions are heavier (~35 g bare). Put your real flying weight in the weight field.',
        'Flight controller changed between releases (F4 5A vs newer G473 Matrix 1S). Motor-pole count (12) is assumed, not confirmed.',
      ],
      sources: [
        ['BetaFPV product page', 'https://betafpv.com/collections/meteor-series/products/meteor75-pro-brushless-whoop-quadcopter'],
        ['Oscar Liang review', 'https://oscarliang.com/betafpv-meteor75-pro-whoop-analog'],
      ],
      keepPorts: true,
    },
    {
      id: 'cinelog25_v2',
      name: 'GEPRC Cinelog25 V2 (2.5" cinewhoop, 4S)',
      fields: { propSize: 2.5, blades: 4, cells: 4, hv: false, capacity: 750, auw: 200, kv: 4500, poles: 12, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'yes', bidir: 'unsure', style: 'cinematic', skill: 'beginner' },
      specs: '114 mm 2.5" ducted frame · HQProp DT63 4-blade props · SpeedX 1404 4500KV motors · 35A AIO FC · 4S 660–850 mAh',
      verify: [
        'Weight varies by source: 148 g (analog, no battery), ~171–175 g (HD O3, no battery). With a 4S pack and camera expect 220–260 g. Enter your real weight.',
        'Motor pole count (12) is assumed. Check against your motor spec.',
        'ESC firmware is not stated. If bidirectional DShot is supported, set it to Yes for a cleaner tune.',
        'Do not confuse with the Cinebot25 V2, which is heavier with different motors.',
      ],
      sources: [
        ['Oscar Liang review', 'https://oscarliang.com/geprc-cinelog25-v2/'],
        ['GetFPV listing', 'https://www.getfpv.com/ready-to-fly-quadcopters/micro-ready-to-fly/geprc-cinelog-25-v2-4s-drone-hd-w-dji-o3.html'],
      ],
      keepPorts: true,
    },
    {
      id: 'evoque_f5',
      name: 'iFlight Nazgul Evoque F5 (5" freestyle, 6S)',
      fields: { propSize: 5, blades: 3, cells: 6, hv: false, capacity: 1480, auw: 736, kv: 1750, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'yes', bidir: 'yes', style: 'freestyle', skill: 'experienced' },
      specs: '223 mm 5" DeadCat/True-X frame · XING2 2207 1750KV motors · 6S 1480–1550 mAh · ~490 g bare, ~736 g with a 1480 mAh pack (V3 O4 HD)',
      verify: [
        'V2 and V3 differ in weight (V2 O4 ~695 g takeoff, V3 O4 ~736 g). Enter your real flying weight.',
        'The 1750KV figure is iFlight\'s listing; real KV can differ slightly.',
        'Bidirectional DShot is assumed on. Turn it off here if your ESC firmware does not support it.',
      ],
      sources: [
        ['Oscar Liang review', 'https://oscarliang.com/iflight-nazgul-evoque-f5'],
        ['iFlight V3 O4 6S HD', 'https://shop.iflight.com/Nazgul-Evoque-F5-V3-O4-6S-HD-Pro2397'],
      ],
      keepPorts: true,
    },
    // ---- 1S brushless whoops (31–40 mm props). Pole count 12 assumed for all 0702/0802/0703 motors. ----
    {
      id: 'air65_ii_freestyle',
      name: 'BetaFPV Air65 II – Freestyle (65 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 3, cells: 1, hv: true, capacity: 300, auw: 26, kv: 25000, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '65 mm · Gemfan 1219 3-blade props · 0702 25000KV motors · Matrix 1S G4 5-in-1 FC with 12A ESC (Bluejay) · 17.8 g bare, ~26 g with a 1S 300 mAh pack',
      verify: [
        'Racing edition is 0702 30000KV and Champion is 36000KV (some users say Champion is nearer 25000KV). Enter your KV if different.',
        'ESC firmware is reported as Bluejay 0.19, so bidirectional DShot should work. Set it to Yes if enabled in your CLI/Configurator.',
        'Battery weight is estimated (~8 g). Put your real flying weight in the weight field.',
      ],
      sources: [['Oscar Liang Air65 II review', 'https://oscarliang.com/betafpv-air65-ii/']],
      keepPorts: true,
    },
    {
      id: 'air65_ii_racing',
      name: 'BetaFPV Air65 II – Racing (65 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 3, cells: 1, hv: true, capacity: 300, auw: 26, kv: 30000, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'race', skill: 'experienced' },
      specs: '65 mm · Gemfan 1207 3-blade props · 0702 30000KV motors · Matrix 1S G4 5-in-1 FC with 12A ESC (Bluejay) · 17.7 g bare, ~26 g with a 1S 300 mAh pack',
      verify: [
        'Very high KV on 1S: keep the first hover short and check motor temperature.',
        'Battery weight is estimated (~8 g). Put your real flying weight in the weight field.',
      ],
      sources: [['Oscar Liang Air65 II review', 'https://oscarliang.com/betafpv-air65-ii/']],
      keepPorts: true,
    },
    {
      id: 'meteor65_pro',
      name: 'BetaFPV Meteor65 Pro (65 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 3, cells: 1, hv: true, capacity: 300, auw: 30, kv: 19500, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '65 mm · 35 mm props · 0802SE 19500KV motors · F4 1S 5A AIO FC with built-in ELRS · ~22 g bare (analog), ~30 g with a 1S 300 mAh pack',
      verify: [
        'The original Meteor65 used 0802 22000KV; the Pro II has a different frame and FC. Check you have the plain Pro.',
        'O4 / HD versions are heavier. Put your real flying weight in the weight field.',
        'Propeller blade count (3) is assumed.',
      ],
      sources: [['GetFPV listing', 'https://www.getfpv.com/betafpv-meteor65-pro-1s-brushless-whoop-quadcopter-elrs-2-4ghz.html']],
      keepPorts: true,
    },
    {
      id: 'air75_ii',
      name: 'BetaFPV Air75 II (75 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 3, cells: 1, hv: true, capacity: 450, auw: 30, kv: 22000, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '75 mm · 40 mm 3-blade props · 0802-class motors · Matrix 1S 5-in-1 II FC · 20–21 g bare (edition dependent), ~30 g with a 1S 450 mAh pack',
      verify: [
        'KV is NOT confirmed here (22000 is an estimate). Editions (Champion / Racing / Freestyle) use different motors; check your motor sticker.',
        'Battery size and weight are estimated. Put your real flying weight in the weight field.',
      ],
      sources: [['Banggood listing (weights)', 'https://www.banggood.com/20_2g-Betafpv-Air75-II-75mm-1S-ELRS-2_4GHz-Brushless-Whoop-RC-FPV-Racing-Drone-BNF-with-Matrix-5IN1-II-FC-400mW-VTX-p-2018216.html']],
      keepPorts: true,
    },
    {
      id: 'beta75_pro',
      name: 'BetaFPV Beta75 Pro (75 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 3, cells: 1, hv: true, capacity: 450, auw: 32, kv: 19000, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '75 mm · 40 mm props · 0703 19000KV motors · 1S brushless AIO FC · ~32 g with a 1S 450 mAh pack (estimated)',
      verify: [
        'Weight and battery size are estimated. Put your real flying weight in the weight field.',
        'Older Beta75 Pro revisions used different motors. Check the sticker on your motor.',
      ],
      sources: [['BetaFPV product page', 'https://betafpv.com/collections/bfcm2025/products/beta75-pro-1s-brushless-bnf-whoop-quadcopter']],
      keepPorts: true,
    },
    {
      id: 'tinyhawk2',
      name: 'EMAX Tinyhawk II (75 mm whoop, 1S)',
      fields: { propSize: 1.6, blades: 4, cells: 1, hv: false, capacity: 450, auw: 40, kv: 16000, poles: 12, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'no', style: 'freestyle', skill: 'beginner' },
      specs: '75 mm · 40 mm props · 0802 16000KV motors · 1S AIO FC (BLHeli_S ESC) · ~40 g with a 1S 450 mAh pack (estimated)',
      verify: [
        'Weight is estimated. Put your real flying weight in the weight field.',
        'Stock BLHeli_S ESC does not support bidirectional DShot; leave it set to No unless you flashed Bluejay.',
        'Prop blade count (4) is assumed.',
      ],
      sources: [['Retailer listing (via search)', 'https://oscarliang.com/best-tiny-whoop/']],
      keepPorts: true,
    },
    // ---- 85 mm 2S whoops (1103 11000KV, ~50 mm props) and a 3.5" cinewhoop ----
    {
      id: 'mobula8',
      name: 'Happymodel Mobula8 (85 mm whoop, 2S)',
      fields: { propSize: 2, blades: 3, cells: 2, hv: false, capacity: 550, auw: 72, kv: 11000, poles: 14, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '85 mm · Gemfan Hurricane 52 mm 3-blade props · EX1103 11000KV motors · 1–2S AIO FC · ~43 g bare (analog), ~72 g with a 2S 550 mAh pack',
      verify: [
        'O4/HD versions weigh ~50 g or more bare, and the DJI O3 build is far heavier (82 g bare). Put your real flying weight in the weight field.',
        'The battery holder is tight: only 2S 450/550/650 mAh packs are listed as fitting.',
        'If you fly it on 1S, change the cells answer to 1.',
        'ESC firmware is not stated. Set bidirectional DShot to Yes only if you know it is enabled.',
      ],
      sources: [['Oscar Liang Mobula8 O3 review', 'https://oscarliang.com/happymodel-mobula-8-dji-o3-whoop'], ['TinyWhoop listing', 'https://www.tinywhoop.com/products/mobula8-analog']],
      keepPorts: true,
    },
    {
      id: 'meteor85_2022',
      name: 'BetaFPV Meteor85 (2022) (85 mm whoop, 2S)',
      fields: { propSize: 2, blades: 2, cells: 2, hv: false, capacity: 450, auw: 71, kv: 11000, poles: 14, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '85 mm · Gemfan 2015 2-blade props · 1103 11000KV motors · 1–2S 12A AIO FC · ~43.9 g bare, ~71 g with a 2S 450 mAh pack',
      verify: [
        'HD versions are heavier (48–53 g bare). Put your real flying weight in the weight field.',
        'Battery weight is estimated (~27 g).',
      ],
      sources: [['BetaFPV product page', 'https://betafpv.com/collections/meteor-series/products/meteor85-brushless-whoop-quadcopter-2022']],
      keepPorts: true,
    },
    {
      id: 'beta85_pro2',
      name: 'BetaFPV Beta85 Pro 2 (85 mm whoop, 2S)',
      fields: { propSize: 2, blades: 4, cells: 2, hv: false, capacity: 300, auw: 60, kv: 11000, poles: 14, frame: 'ok', motors: 'new', props: 'good',
        mount: 'hard', cap: 'no', bidir: 'unsure', style: 'freestyle', skill: 'beginner' },
      specs: '85 mm · Gemfan 2020 4-blade props · 1103 11000KV motors · F4 1S 12A AIO FC · ~42 g bare, ~60 g with a 2S 300 mAh pack',
      verify: [
        'Listings disagree on the FC board (F4 1S vs 1–2S 12A). Check your product page.',
        'Battery weight is estimated (~18 g). Put your real flying weight in the weight field.',
      ],
      sources: [['BetaFPV product page', 'https://betafpv.com/products/beta85-pro2-whoop-quadcopter-2s']],
      keepPorts: true,
    },
    {
      id: 'cinelog35_v2',
      name: 'GEPRC Cinelog35 V2 (3.5" cinewhoop, 6S)',
      fields: { propSize: 3.5, blades: 3, cells: 6, hv: false, capacity: 1100, auw: 430, kv: 2650, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'yes', bidir: 'unsure', style: 'cinematic', skill: 'experienced' },
      specs: '142 mm 3.5" ducted frame · HQProp D90 3-blade props · SPEEDX2 2105.5 motors · 6S 1050–1300 mAh · ~264 g bare (analog) to ~286 g (HD O3), ~430 g with a 6S pack and camera',
      verify: [
        'Motor KV is reported as 2650 on most listings but 2150 in Oscar Liang\'s review. Check your motor sticker.',
        'Weights differ by variant and what is counted (battery, camera). Put your real flying weight in the weight field.',
        'ESC firmware is not stated. Set bidirectional DShot to Yes only if enabled.',
      ],
      sources: [['Oscar Liang review', 'https://oscarliang.com/geprc-cinelog35-v2/'], ['NewBeeDrone listing', 'https://newbeedrone.com/a/p/products/geprc-cinelog35-v2-analog-fpv-drone']],
      keepPorts: true,
    },
    // ---- more cinewhoops and 5" freestyle BNFs ----
    {
      id: 'pavo25',
      name: 'BetaFPV Pavo25 (2.5" cinewhoop, 4S)',
      fields: { propSize: 2.5, blades: 3, cells: 4, hv: false, capacity: 750, auw: 240, kv: 4500, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'no', bidir: 'unsure', style: 'cinematic', skill: 'beginner' },
      specs: '108 mm 2.5" ducted frame · Gemfan D63 3-blade props · 1404 4500KV motors · F405 AIO 20A FC · 140–153 g bare (analog to Caddx HD), ~240 g with a 4S 750 mAh pack',
      verify: [
        'The Pavo25 V2 is a different quad (1506 4200KV motors). Check which one you have.',
        'Weight depends on the video system and battery (4S 650–850 mAh fits). Put your real flying weight in the weight field.',
        'ESC firmware is not stated. Set bidirectional DShot to Yes only if enabled.',
      ],
      sources: [['BetaFPV product page', 'https://betafpv.com/products/pavo25-whoop-quadcopter'], ['Oscar Liang review', 'https://oscarliang.com/betafpv-pavo25-whoop']],
      keepPorts: true,
    },
    {
      id: 'protek25_hd',
      name: 'iFlight ProTek25 HD (2.5" cinewhoop, 4S)',
      fields: { propSize: 2.5, blades: 3, cells: 4, hv: false, capacity: 850, auw: 295, kv: 5500, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'no', bidir: 'unsure', style: 'cinematic', skill: 'beginner' },
      specs: '114 mm 2.5" ducted frame · XING 1404 5500KV motors (HD BNF) · 4S 850 mAh · ~194 g bare (HD), ~295 g with a 4S 850 mAh pack',
      verify: [
        'The analog version is lighter (~174 g bare) and older listings give 4600KV motors. Check your motor sticker and enter your KV.',
        'Prop blade count (3) is assumed.',
        'Battery weight is estimated (~100 g). Put your real flying weight in the weight field.',
      ],
      sources: [['iFlight ProTek25 HD page', 'https://shop.iflight.com/ProTek25-HD-BNF-Pro1846'], ['Nord FPV review', 'https://nordfpv.com/blogs/news/review-iflight-protek25']],
      keepPorts: true,
    },
    {
      id: 'protek35_6s',
      name: 'iFlight ProTek35 V1.4 HD (3.5" cinewhoop, 6S)',
      fields: { propSize: 3.5, blades: 3, cells: 6, hv: false, capacity: 1400, auw: 588, kv: 2300, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'yes', bidir: 'unsure', style: 'cinematic', skill: 'experienced' },
      specs: '151 mm 3.5" ducted frame · XING 2205 2300KV motors · 6S 1300–1400 mAh · ~363 g bare, ~588 g takeoff with a 6S 1400 mAh pack (listed)',
      verify: [
        'The 4S analog ProTek35 is a different quad (2203.5 3600KV, ~305 g bare).',
        'Prop blade count (3) is assumed.',
        'Weight changes with camera and battery. Put your real flying weight in the weight field.',
      ],
      sources: [['iFlight ProTek35 V1.4 6S O3 page', 'https://shop.iflight.com/ProTek35-V1.4-O3-6S-HD-Pro2033'], ['GetFPV listing', 'https://www.getfpv.com/iflight-protek35-v1-4-3-5-6s-cinewhoop-hd-w-dji-o3.html']],
      keepPorts: true,
    },
    {
      id: 'mark5_hd_6s',
      name: 'GEPRC MARK5 HD (5" freestyle, 6S)',
      fields: { propSize: 5, blades: 3, cells: 6, hv: false, capacity: 1300, auw: 595, kv: 1960, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'yes', bidir: 'unsure', style: 'freestyle', skill: 'experienced' },
      specs: '5" 225 mm frame · SPEEDX2 2107.5 1960KV motors (6S version) · 6S 1050–1550 mAh · ~405–410 g bare (O3 / Air Unit), ~595 g with a 6S 1300 mAh pack',
      verify: [
        'The 4S version uses 2450KV motors. Check your sticker.',
        'Battery weight is estimated (~190 g). Put your real flying weight in the weight field.',
        'ESC firmware is not stated. Set bidirectional DShot to Yes only if enabled.',
      ],
      sources: [['Banggood listing', 'https://www.banggood.com/GEPRC-MARK5-Wide-X-O4-Pro-225mm-5-Inch-6S-RC-FPV-Racing-Drone-PNP-BNF-with-2107_5-1960KV-Motor-p-2034078.html'], ['RacedayQuads listing', 'https://www.racedayquads.com/products/geprc-bnf-mark5-hd-6s-5-quad-w-dji-o3-air-unit-elrs-2-4ghz']],
      keepPorts: true,
    },
    {
      id: 'nazgul5_v3_hd',
      name: 'iFlight Nazgul5 V3 HD (5" freestyle, 6S)',
      fields: { propSize: 5, blades: 3, cells: 6, hv: false, capacity: 1400, auw: 700, kv: 1800, poles: 14, frame: 'rigid', motors: 'new', props: 'good',
        mount: 'soft', cap: 'yes', bidir: 'unsure', style: 'freestyle', skill: 'experienced' },
      specs: '5" True-X frame · XING-E Pro 2207 motors · 6S 1400 mAh · listed ~620 g (HD) takeoff weight',
      verify: [
        'Motor KV is NOT confirmed (1800 is an estimate from one retailer). Check your motor sticker and enter your KV.',
        'Listings disagree on weight: 620 g (HD) vs ~660 g (analog with 6S 1400 mAh). 700 g is a guess. Put your real flying weight in the weight field.',
        'ESC firmware is not stated. Set bidirectional DShot to Yes only if enabled.',
      ],
      sources: [['iFlight Nazgul5 V3 6S HD page', 'https://shop.iflight.com/Nazgul5-V3-6S-HD-Pro1891'], ['GetFPV listing', 'https://www.getfpv.com/drone-brands/iflight/iflight-nazgul5-v3-hd-5-fpv-freestyle-bnf-w-dji-o3-air-unit-6s.html']],
      keepPorts: true,
    },
  ];

  const ENUM_FILTER =['PT1', 'BIQUAD', 'PT2', 'PT3'];
  const R = (min, max, extra) => Object.assign({ min, max }, extra || {});

  // Every setting the tuner (or the AI) may touch, with hard limits. Anything else is rejected.
  FPV.RANGES = {
    p_roll: R(10, 200), p_pitch: R(10, 200), p_yaw: R(10, 200),
    i_roll: R(10, 220), i_pitch: R(10, 220), i_yaw: R(10, 220),
    d_roll: R(0, 120), d_pitch: R(0, 120), d_yaw: R(0, 60),
    d_min_roll: R(0, 100), d_min_pitch: R(0, 100),
    f_roll: R(0, 400), f_pitch: R(0, 400), f_yaw: R(0, 400),
    d_max_gain: R(0, 100), d_max_advance: R(0, 100),
    gyro_lpf1_static_hz: R(0, 1000), gyro_lpf1_dyn_min_hz: R(0, 1000), gyro_lpf1_dyn_max_hz: R(0, 1000),
    gyro_lpf2_static_hz: R(0, 1000),
    dterm_lpf1_static_hz: R(0, 500), dterm_lpf1_dyn_min_hz: R(0, 500), dterm_lpf1_dyn_max_hz: R(0, 500),
    dterm_lpf2_static_hz: R(0, 500),
    gyro_lpf1_type: { enum: ENUM_FILTER }, gyro_lpf2_type: { enum: ENUM_FILTER },
    dterm_lpf1_type: { enum: ENUM_FILTER }, dterm_lpf2_type: { enum: ENUM_FILTER },
    dyn_notch_count: R(0, 5), dyn_notch_q: R(50, 600), dyn_notch_min_hz: R(60, 250), dyn_notch_max_hz: R(300, 1000),
    vbat_sag_compensation: R(0, 150),
    bat_capacity: R(0, 20000, { lock: true }),
    // structural – set by the engine only, never by AI
    rpm_filter_harmonics: R(0, 3, { lock: true }), motor_poles: R(4, 36, { lock: true }),
    dshot_bidir: { enum: ['ON', 'OFF'], lock: true },
    simplified_pids_mode: { enum: ['OFF', 'RP', 'RPY'], lock: true },
    simplified_gyro_filter: { enum: ['ON', 'OFF'], lock: true },
    simplified_dterm_filter: { enum: ['ON', 'OFF'], lock: true },
  };

  // Returns a safe value (string/number) or null if the setting is unknown / invalid.
  FPV.clampSetting = function (name, value) {
    const r = FPV.RANGES[name];
    if (!r) return null;
    if (r.enum) {
      const v = String(value).toUpperCase();
      return r.enum.includes(v) ? v : null;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.round(Math.min(r.max, Math.max(r.min, n)));
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
