'use strict';
const fs = require('fs');
const path = require('path');

/** One JSON file, written atomically so a crash can't leave half a file. */
class JsonFile {
  constructor(file, defaults) {
    this.file = file; this.timer = null;
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) {
      if (err.code !== 'ENOENT') {
        // Keep the unreadable file so nothing is silently lost.
        try { fs.renameSync(file, `${file}.broken`); } catch { /* nothing more to do */ }
      }
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    this.data = { ...structuredClone(defaults), ...saved };
  }
  save() { if (!this.timer) this.timer = setTimeout(() => this.flush(), 250); }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

const DEFAULT_SETTINGS = {
  firstRun: true,
  name: 'Momo',
  userName: '',
  palette: 'sky',
  size: 'medium',              // small | medium | large
  energy: 'normal',            // calm | normal | playful
  presence: 'visit',           // visit (comes when called, leaves later) | stay
  visitMinutes: 15,
  wakeEnabled: true,
  wakeSensitivity: 0.5,
  wakeBareName: true,
  wakeLearned: [],             // spellings found by "teach me your voice"
  wakeLearnedFor: '',
  micId: '',
  sounds: true,
  volume: 0.5,
  breakMinutes: 60,            // 0 = off
  shortcut: 'CommandOrControl+Shift+Space',
  launchAtLogin: false,
  provider: 'auto',            // auto | lmstudio | ollama | custom
  customUrl: '',
  model: '',                   // empty = pick for me
  contextTokens: 4096,
  maxTokens: 700,
  temperature: 0.7,
  autoStartServer: false,
  style: 'friendly',           // friendly | short | teacher | cheeky
};

const CHOICES = {
  palette: ['sky', 'lilac', 'peach', 'mint', 'ink', 'snow'],
  size: ['small', 'medium', 'large'],
  energy: ['calm', 'normal', 'playful'],
  presence: ['visit', 'stay'],
  provider: ['auto', 'lmstudio', 'ollama', 'custom'],
  style: ['friendly', 'short', 'teacher', 'cheeky'],
};
const RANGES = {
  visitMinutes: [1, 240], wakeSensitivity: [0, 1], volume: [0, 1], breakMinutes: [0, 240],
  contextTokens: [1024, 131072], maxTokens: [64, 8192], temperature: [0, 2],
};

/** Keeps only known keys with sane values, whatever the window sent us. */
function cleanSettings(patch) {
  const out = {};
  for (const [key, value] of Object.entries(patch || {})) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    const def = DEFAULT_SETTINGS[key];
    if (CHOICES[key]) { if (CHOICES[key].includes(value)) out[key] = value; continue; }
    if (RANGES[key]) {
      const n = Number(value);
      if (Number.isFinite(n)) out[key] = Math.min(RANGES[key][1], Math.max(RANGES[key][0], n));
      continue;
    }
    if (Array.isArray(def)) { if (Array.isArray(value)) out[key] = value.filter((v) => typeof v === 'string').slice(0, 24); continue; }
    if (typeof value === typeof def) out[key] = typeof value === 'string' ? value.trim().slice(0, 300) : value;
  }
  return out;
}

module.exports = { JsonFile, DEFAULT_SETTINGS, cleanSettings };
