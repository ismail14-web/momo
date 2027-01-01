'use strict';
/**
 * Listens for his name in its own process, fully offline. Audio arrives as
 * 16 kHz chunks over a private port, is checked and thrown away. Nothing is
 * recorded, saved or sent anywhere.
 */
const fs = require('fs');
const path = require('path');
const { buildKeywords, buildTeachKeywords, parseVocab } = require('../shared/wakewords.js');

let engine = null; let vocab = null; let dir = null; let config = null;
let spotter = null; let stream = null; let teaching = false; let lastWake = 0;

const LEAD_IN = new Float32Array(3200);

const post = (msg) => process.parentPort.postMessage(msg);

function load(modelDir) {
  if (engine) return;
  dir = modelDir;
  engine = require('sherpa-onnx');
  vocab = parseVocab(fs.readFileSync(path.join(dir, 'tokens.txt'), 'utf8'));
}

function makeSpotter(keywords) {
  if (stream) { stream.free(); stream = null; }
  if (spotter) { spotter.free(); spotter = null; }
  if (!keywords) return;
  const file = (part) => path.join(dir, `${part}.int8.onnx`);
  spotter = engine.createKws({
    featConfig: { samplingRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: file('encoder'), decoder: file('decoder'), joiner: file('joiner') },
      tokens: path.join(dir, 'tokens.txt'), provider: 'cpu', numThreads: 1, debug: 0,
    },
    maxActivePaths: 4, numTrailingBlanks: 1, keywordsScore: 1, keywordsThreshold: 0.25, keywords,
  });
  stream = spotter.createStream();
}

function hear(samples) {
  if (!spotter) return;
  // A new sound after a pause: forget the last one, or its tail blurs into this one.
  if (samples === 'fresh') { stream.free(); stream = spotter.createStream(); stream.acceptWaveform(16000, LEAD_IN); return; }
  stream.acceptWaveform(16000, samples);
  while (spotter.isReady(stream)) {
    spotter.decode(stream);
    const word = spotter.getResult(stream).keyword;
    if (!word) continue;
    spotter.reset(stream);
    if (teaching) { post({ type: 'taught', pieces: word.replace(/_/g, ' ') }); continue; }
    if (Date.now() - lastWake > 1500) { lastWake = Date.now(); post({ type: 'wake' }); }
  }
}

process.parentPort.on('message', (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      load(msg.modelDir); config = msg.config; teaching = false;
      makeSpotter(buildKeywords(config.name, vocab, config));
      post({ type: 'ready' });
    } else if (msg.type === 'teach') {
      teaching = true; makeSpotter(buildTeachKeywords(config.name, vocab));
      post({ type: 'teach-ready' });
    } else if (msg.type === 'audio-port') {
      const port = e.ports[0];
      port.on('message', (a) => { try { hear(a.data); } catch (err) { post({ type: 'error', message: String(err.message || err) }); } });
      port.start();
    }
  } catch (err) { post({ type: 'error', message: String(err.message || err) }); }
});
