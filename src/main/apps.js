'use strict';
const { shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

const sys = (f) => path.join(process.env.SystemRoot || 'C:\\Windows', f);
/** The only programs Momo can open. Fixed list, nothing typed ever reaches a shell. */
const WINDOWS = {
  calculator: { uri: 'calculator:' }, settings: { uri: 'ms-settings:' }, camera: { uri: 'microsoft.windows.camera:' }, 'snipping tool': { uri: 'ms-screenclip:' },
  notepad: { exe: sys('System32\\notepad.exe') }, explorer: { exe: sys('explorer.exe') }, 'task manager': { exe: sys('System32\\Taskmgr.exe') },
  paint: { uri: 'ms-paint:' }, terminal: { exe: sys('System32\\cmd.exe'), window: true },
};

async function openApp(name) {
  const app = process.platform === 'win32' ? WINDOWS[name] : null;
  if (!app) return false;
  try {
    if (app.uri) { await shell.openExternal(app.uri); return true; }
    if (/Taskmgr/.test(app.exe)) return (await shell.openPath(app.exe)) === ''; // needs the shell to ask for elevation
    return await new Promise((resolve) => {
      const child = spawn(app.exe, [], { detached: true, stdio: 'ignore', windowsHide: !app.window });
      child.on('error', () => resolve(false)); child.on('spawn', () => { child.unref(); resolve(true); });
    });
  } catch { return false; }
}
async function openWeb(url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (process.env.MOMO_TEST) return true;
  await shell.openExternal(u.toString()); return true;
}
module.exports = { openApp, openWeb };
