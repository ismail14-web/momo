'use strict';
const { BrowserWindow, screen, protocol, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const PET = { w: 320, h: 340, cx: 160, cy: 176 }; // must match W/H/CX/CY in renderer/pet.js
const PANEL = { w: 404, h: 600 };
const ROOT = path.join(__dirname, '..', 'renderer');
const TEST = !!process.env.MOMO_TEST;

/** Pages are served from momo://app/, which can only reach files in renderer/. */
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'momo', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}
function serveRenderer() {
  protocol.handle('momo', (req) => {
    const url = new URL(req.url); const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
    if (url.host !== 'app' || !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

const prefs = () => ({
  preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
  spellcheck: false, // Chromium would download dictionaries from Google
  backgroundThrottling: false, additionalArguments: TEST ? ['--momo-test'] : [],
});
function lockDown(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function createPet() {
  const win = new BrowserWindow({
    width: PET.w, height: PET.h, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true,
    title: 'Momo', webPreferences: prefs(),
  });
  win.setAlwaysOnTop(true, 'screen-saver'); win.setIgnoreMouseEvents(true); lockDown(win);
  win.loadURL('momo://app/pet.html');
  return win;
}

function createPanel(area, side) {
  const win = new BrowserWindow({
    ...panelBounds(area, side), show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
    title: 'Momo chat', webPreferences: prefs(),
  });
  win.setAlwaysOnTop(true, 'floating'); lockDown(win);
  win.loadURL('momo://app/panel.html');
  return win;
}

/** Bottom corner of the screen, leaving head room for Momo on the top edge. */
function panelBounds(area, side) {
  const height = Math.min(PANEL.h, area.height - 150);
  return { width: PANEL.w, height, x: side === 'left' ? area.x + 12 : area.x + area.width - PANEL.w - 12, y: area.y + area.height - height - 8 };
}
const perchSpot = (b) => ({ x: b.x + 74, y: b.y + 14 });

const workAreaAt = (point) => screen.getDisplayNearestPoint(point).workArea;

module.exports = { PET, registerScheme, serveRenderer, createPet, createPanel, panelBounds, perchSpot, workAreaAt };
