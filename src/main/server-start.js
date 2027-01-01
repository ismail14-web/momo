'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Finds the command line tool that ships with LM Studio. */
function findLms() {
  const exe = process.platform === 'win32' ? 'lms.exe' : 'lms';
  const spots = [path.join(os.homedir(), '.lmstudio', 'bin', exe), path.join(os.homedir(), '.cache', 'lm-studio', 'bin', exe)];
  return spots.find((p) => fs.existsSync(p)) || null;
}

/** Starts LM Studio's local server. Resolves to {ok, reason?}. */
function startLmStudio() {
  const lms = findLms();
  if (!lms) return Promise.resolve({ ok: false, reason: 'not-found' });
  return new Promise((resolve) => {
    const child = spawn(lms, ['server', 'start'], { windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => resolve({ ok: true }), 20_000);
    child.on('error', () => { clearTimeout(timer); resolve({ ok: false, reason: 'failed' }); });
    child.on('exit', (code) => { clearTimeout(timer); resolve(code === 0 ? { ok: true } : { ok: false, reason: 'failed' }); });
  });
}

module.exports = { startLmStudio, findLms };
