'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Each window may only use the channels listed here.
const SEND = ['pet:ready', 'pet:move', 'pet:hit', 'pet:hold', 'pet:click', 'pet:menu', 'pet:feed', 'pet:gone', 'pet:bubble-ok', 'pet:battery-low', 'mic:state', 'mic:level', 'panel:ready', 'panel:close', 'panel:typing', 'panel:view'];
const INVOKE = ['chat:ask', 'chat:stop', 'chat:new', 'chat:open', 'chat:delete', 'chat:retry', 'chat:clipboard', 'copy', 'settings:set', 'server:check', 'server:start', 'memory:remove', 'reminder:remove', 'wake:teach', 'wake:teach-stop', 'wake:test', 'open:link'];
const ON = ['pet:order', 'panel:event'];

contextBridge.exposeInMainWorld('momo', {
  send: (ch, data) => { if (SEND.includes(ch)) ipcRenderer.send(ch, data); },
  invoke: (ch, data) => (INVOKE.includes(ch) ? ipcRenderer.invoke(ch, data) : Promise.reject(new Error('unknown channel'))),
  on: (ch, fn) => { if (ON.includes(ch)) ipcRenderer.on(ch, (_e, data) => fn(data)); },
  test: process.argv.includes('--momo-test'),
});
ipcRenderer.on('mic:port', (e) => window.postMessage('momo:mic-port', '*', e.ports));
