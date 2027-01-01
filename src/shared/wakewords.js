'use strict';
/**
 * Turns any name ("Momo", "Zizou", "Pixel") into keyword lines for the
 * sherpa-onnx keyword spotter.
 *
 * The model listens for sequences of sub-word pieces. It was trained on real
 * English words, so an invented name can come out as several different piece
 * sequences depending on the voice. We therefore register a handful of
 * plausible spellings and splits instead of just one.
 */

const MAX_SPLITS = 5;

function normaliseName(name) {
  return String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z' ]/g, '').replace(/\s+/g, ' ').trim();
}

/** null when the name can be used for voice wake, otherwise a readable reason. */
function wakeNameProblem(name) {
  const n = normaliseName(name);
  if (!n) return 'Use Latin letters (A-Z) so I can recognise my name by ear.';
  if (n.replace(/[^A-Z]/g, '').length < 3) return 'Pick a name with at least 3 letters, short ones trigger by accident.';
  if (n.length > 20) return 'That name is a bit long, keep it under 20 letters.';
  return null;
}

// How a vowel sound may be written by a model that only knows English words.
const VOWEL_SPELLINGS = {
  O: ['O', 'OW', 'OE', 'OH', 'A', 'AU'],
  U: ['U', 'OO', 'EW', 'UE', 'OU'],
  OU: ['OO', 'U', 'EW', 'OU'],
  OO: ['OO', 'U', 'EW'],
  I: ['I', 'EE', 'Y', 'EA'],
  EE: ['EE', 'I', 'EA', 'Y'],
  Y: ['Y', 'IE', 'EE'],
  E: ['E', 'EH', 'AY'],
  A: ['A', 'AH', 'AR'],
};

/**
 * Spellings of one word, most faithful first. Each is a string that may hold
 * spaces: the model often hears "Nubo" as the two words "NEW BO".
 */
function spellings(word, limit) {
  const parts = word.match(/OU|OO|EE|[AEIOUY]|[^AEIOUY]+/g) || [word];
  let combos = [{ text: '', cost: 0 }];
  parts.forEach((part, i) => {
    const opts = VOWEL_SPELLINGS[part] || [part];
    const next = [];
    for (const c of combos) {
      opts.forEach((o, k) => {
        next.push({ text: c.text + o, cost: c.cost + k });
        // syllable break after a vowel, before "consonant + vowel"
        if (VOWEL_SPELLINGS[part] && i < parts.length - 2) next.push({ text: c.text + o + ' ', cost: c.cost + k + 0.5 });
      });
    }
    combos = next.sort((a, b) => a.cost - b.cost).slice(0, 200);
  });
  const out = [word];
  for (const c of combos) if (!out.includes(c.text)) out.push(c.text);
  return out.slice(0, limit);
}

/** Every way to cut a word into known pieces, fewest/most common pieces first. */
function splits(word, vocab, limit = MAX_SPLITS) {
  const target = '\u2581' + word.replace(/ /g, '\u2581');
  const found = [];
  (function walk(pos, pieces, cost) {
    if (found.length > 4000) return;
    if (pos === target.length) { found.push({ pieces, cost }); return; }
    for (let end = Math.min(target.length, pos + 8); end > pos; end--) {
      const piece = target.slice(pos, end);
      const rank = vocab.get(piece);
      if (rank !== undefined) walk(end, [...pieces, piece], cost + 1 + rank / 500);
    }
  })(0, [], 0);
  return found.sort((a, b) => a.cost - b.cost).slice(0, limit).map((f) => f.pieces);
}

function parseVocab(tokensTxt) {
  const vocab = new Map();
  for (const line of tokensTxt.split('\n')) {
    const [piece, id] = line.trim().split(/\s+/);
    if (piece && id !== undefined && !/^<|^#/.test(piece)) vocab.set(piece, Number(id));
  }
  return vocab;
}

const HEY = ['\u2581HE', 'Y'];
const PIECES_OK = /^[A-Z'\u2581 ]+$/;

/** Candidate piece sequences for a name, most faithful first. */
function candidates(name, vocab, spellingLimit, splitLimit) {
  const words = normaliseName(name).split(' ').filter(Boolean);
  let variants = [''];
  for (const word of words) {
    const alts = [];
    for (const sp of spellings(word, words.length > 1 ? 4 : spellingLimit)) {
      for (const pieces of splits(sp, vocab, splitLimit)) alts.push(pieces.join(' '));
    }
    variants = variants.flatMap((v) => alts.map((a) => (v ? `${v} ${a}` : a)));
  }
  return [...new Set(variants)].filter(Boolean);
}

/**
 * The keyword list used for everyday listening.
 * @param {string} name
 * @param {Map<string, number>} vocab
 * @param {{sensitivity?: number, allowBareName?: boolean, learned?: string[]}} opts
 *   sensitivity 0..1; learned = piece sequences collected by "teach me your voice"
 */
function buildKeywords(name, vocab, opts = {}) {
  const s = Math.min(1, Math.max(0, opts.sensitivity ?? 0.5));
  const learned = (opts.learned || []).filter((l) => PIECES_OK.test(l) && l.split(' ').every((p) => vocab.has(p)));
  const variants = [...new Set([...learned, ...candidates(name, vocab, 12, 2)])].slice(0, 30);
  const lines = [];
  const put = (pieces, boost, threshold) => lines.push(`${pieces} :${boost.toFixed(2)} #${threshold.toFixed(3)} @WAKE`);
  for (const v of variants) put(`${HEY.join(' ')} ${v}`, 1 + s, 0.25 - 0.2 * s);
  // The bare name is shorter, so it needs more certainty than "hey ...",
  // and only the most faithful spellings take part.
  if (opts.allowBareName !== false) {
    for (const v of variants.slice(0, Math.max(10, learned.length))) put(v, 1 + s, 0.3 - 0.2 * s);
  }
  return lines.join('\n');
}

/** A very wide net, used only for the few seconds of "teach me your voice". */
function buildTeachKeywords(name, vocab) {
  return candidates(name, vocab, 120, 2).slice(0, 200)
    .flatMap((v) => [`${HEY.join(' ')} ${v}`, v].map((k) => `${k} :1.50 #0.060 @${v.replace(/ /g, '_')}`))
    .join('\n');
}

module.exports = { spellings, buildKeywords, buildTeachKeywords, parseVocab, normaliseName, wakeNameProblem, splits };
