// Copies the web app (one folder up) into ./app so electron-builder can package it.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'app');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const item of ['index.html', 'style.css', 'print.css', 'icon.svg', 'manifest.webmanifest', 'sw.js', 'js', 'presets', 'LICENSE']) {
  const src = path.join(root, item);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(out, item), { recursive: true });
}
console.log('Copied web app to', out);

// Fail the build if index.html references a local file that was not copied.
const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
const missing = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]).filter((f) => !fs.existsSync(path.join(out, f)));
if (missing.length) { console.error('Missing from the desktop package:', missing.join(', ')); process.exit(1); }
console.log('All', 'files referenced by index.html are packaged.');
