// electron-builder afterPack hook: ad-hoc sign the macOS app bundle.
// Without it the bundle keeps Electron's original linker signature, which no longer matches the renamed,
// modified bundle ("code has no resources but signature indicates they must be present"), and macOS then
// reports the downloaded app as "damaged". An ad-hoc signature is not a developer identity, so Gatekeeper
// still shows the normal "unidentified developer" prompt (right-click > Open).
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '-v', app], { stdio: 'inherit' });
};
