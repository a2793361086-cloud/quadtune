// Electron shell: loads the QuadTune web app and enables Web Serial (USB) with a port picker.
const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 900, title: 'QuadTune',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const ses = win.webContents.session;
  ses.setPermissionCheckHandler((wc, permission) => permission === 'serial');
  ses.setDevicePermissionHandler((details) => details.deviceType === 'serial');
  ses.on('select-serial-port', async (event, portList, wc, callback) => {
    event.preventDefault();
    if (!portList.length) { callback(''); return; }
    // Betaflight FCs usually show up as an STM32 virtual COM port (vendor 0x0483).
    const sorted = [...portList].sort((a, b) => (b.vendorId === '1155') - (a.vendorId === '1155'));
    const label = (p) => `${p.displayName || p.portName} (${p.portName}${p.vendorId ? ', USB ' + Number(p.vendorId).toString(16) + ':' + Number(p.productId).toString(16) : ''})`;
    const shown = sorted.slice(0, 6);
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', title: 'Choose your flight controller',
      message: 'Which port is your flight controller?', detail: 'Plug it in by USB and close Betaflight Configurator first.',
      buttons: [...shown.map(label), 'Cancel'], cancelId: shown.length, defaultId: 0,
    });
    callback(response < shown.length ? shown[response].portId : '');
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
