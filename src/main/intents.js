'use strict';
/**
 * Things Momo can do by himself, without asking the model. Small local models
 * are unreliable at calling tools, so these are matched from what the user
 * typed, and only ever from that. Model output can never trigger an action.
 */

const UNIT = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 };
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, 'forty five': 45, 'forty-five': 45, sixty: 60, 'half an': 0.5, 'half a': 0.5 };
const NUM = '(\\d+(?:[.,]\\d+)?|half an?|forty[ -]five|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|sixty)';
const UNITS = '(seconds?|secs?|minutes?|mins?|hours?|hrs?|[smh])';
const SPAN = `${NUM}\\s*${UNITS}(?:\\s*(?:and\\s*)?(\\d+)\\s*(minutes?|mins?|m|seconds?|secs?|s))?`;
const CLOCK = '(tomorrow\\s+)?at\\s+(\\d{1,2})(?:[:.h](\\d{2}))?\\s*([ap]\\.?m\\.?)?(\\s+tomorrow)?';
const num = (t) => { const k = t.toLowerCase(); return WORDS[k] ?? Number(k.replace(',', '.')); };

const SITES = {
  youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com', github: 'https://github.com',
  facebook: 'https://www.facebook.com', instagram: 'https://www.instagram.com', twitter: 'https://x.com', x: 'https://x.com', tiktok: 'https://www.tiktok.com',
  whatsapp: 'https://web.whatsapp.com', netflix: 'https://www.netflix.com', reddit: 'https://www.reddit.com', linkedin: 'https://www.linkedin.com',
  wikipedia: 'https://www.wikipedia.org', chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', maps: 'https://maps.google.com', 'google maps': 'https://maps.google.com',
  drive: 'https://drive.google.com', 'google drive': 'https://drive.google.com', translate: 'https://translate.google.com', 'google translate': 'https://translate.google.com',
  figma: 'https://www.figma.com', canva: 'https://www.canva.com', twitch: 'https://www.twitch.tv', amazon: 'https://www.amazon.com', spotify: 'https://open.spotify.com',
};
const APPS = ['calculator', 'notepad', 'paint', 'explorer', 'settings', 'task manager', 'camera', 'snipping tool', 'terminal'];
const APP_ALIASES = { calc: 'calculator', files: 'explorer', 'file explorer': 'explorer', folders: 'explorer', 'windows settings': 'settings', screenshot: 'snipping tool', 'command prompt': 'terminal', notes: 'notepad' };
const TRICKS = { dance: 'dance', spin: 'spin', flip: 'spin', 'do a flip': 'spin', 'do a trick': 'spin', fly: 'fly', 'fly around': 'fly', jump: 'jump', wave: 'wave', sleep: 'sleep', 'go to sleep': 'sleep', nap: 'sleep', 'take a nap': 'sleep', 'wake up': 'wake', smile: 'smile' };
const COLORS = { blue: 'sky', sky: 'sky', purple: 'lilac', lilac: 'lilac', violet: 'lilac', orange: 'peach', peach: 'peach', red: 'peach', green: 'mint', mint: 'mint', black: 'ink', ink: 'ink', dark: 'ink', white: 'snow', snow: 'snow' };

function spanSeconds(n1, u1, n2, u2) {
  let total = num(n1) * UNIT[u1.toLowerCase()];
  if (n2) total += Number(n2) * UNIT[u2.toLowerCase()];
  return total;
}

function clockTime(now, m) {
  const [, tom1, h, min, ampm, tom2] = m;
  let hour = Number(h); const minute = Number(min || 0);
  if (hour > 23 || minute > 59) return null;
  if (ampm) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (/^p/i.test(ampm) ? 12 : 0);
  }
  const d = new Date(now); d.setHours(hour, minute, 0, 0);
  if (tom1 || tom2) d.setDate(d.getDate() + 1);
  else if (d <= now) {
    // "at 5" said at 2pm means 5pm; otherwise it means tomorrow.
    if (!ampm && hour >= 1 && hour < 12) { const pm = new Date(d); pm.setHours(hour + 12); if (pm > now) return pm; }
    d.setDate(d.getDate() + 1);
  }
  return d;
}

const tidy = (t) => t.trim().replace(/^(?:to|that|about|for)\s+/i, '').replace(/[.!\s]+$/, '').trim();

/**
 * @param {string} input what the user typed
 * @param {{name?: string, now?: Date}} ctx
 * @returns {null | {type: string, [k: string]: any}}
 */
function parseIntent(input, ctx = {}) {
  const now = ctx.now || new Date();
  const esc = (ctx.name || 'Momo').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const text = input.trim()
    .replace(new RegExp(`^(?:hey|hi|ok|okay)?[\\s,]*${esc}[\\s,!.:]+`, 'i'), '')
    .replace(/^(?:can|could|would) you (?:please )?|^please /i, '')
    .replace(/[\s,]+please[.!?]*$/i, '').trim();
  if (!text || text.length > 300 || text.includes('\n')) return null;
  const bare = text.toLowerCase().replace(/[.!?]+$/, '').trim();
  let m;

  // Reminders and timers
  if ((m = new RegExp(`^(?:set|start)?\\s*(?:a|an)?\\s*timer\\s+(?:for\\s+|of\\s+)?${SPAN}$`, 'i').exec(bare))
    || (m = new RegExp(`^(?:set|start)\\s+(?:a\\s+|an\\s+)?${SPAN}\\s+timer$`, 'i').exec(bare))) {
    const sec = spanSeconds(m[1], m[2], m[3], m[4]);
    if (sec > 0) return { type: 'remind', kind: 'timer', at: now.getTime() + sec * 1000, text: 'Time is up!' };
  }
  if (/^remind me\b/i.test(text) || /^(?:in|at|tomorrow at)\b.+\bremind me\b/i.test(text)) {
    const body = text.replace(/\bremind me\b/i, ' ').replace(/\s+/g, ' ').trim();
    if ((m = new RegExp(`\\bin\\s+${SPAN}(?![a-z])`, 'i').exec(body))) {
      const sec = spanSeconds(m[1], m[2], m[3], m[4]);
      const what = tidy((body.slice(0, m.index) + ' ' + body.slice(m.index + m[0].length)).replace(/\s+/g, ' ').replace(/^[\s,]+/, ''));
      if (sec > 0) return { type: 'remind', kind: 'reminder', at: now.getTime() + sec * 1000, text: what || 'You asked me to remind you.' };
    }
    if ((m = new RegExp(`\\b${CLOCK}(?![\\w:])`, 'i').exec(body))) {
      const at = clockTime(now, m);
      const what = tidy((body.slice(0, m.index) + ' ' + body.slice(m.index + m[0].length)).replace(/\s+/g, ' ').replace(/^[\s,]+/, ''));
      if (at) return { type: 'remind', kind: 'reminder', at: at.getTime(), text: what || 'You asked me to remind you.' };
    }
    return { type: 'remind-help' };
  }
  if (/^(?:show|list|what are)?\s*(?:me\s+)?(?:my|all|the)?\s*(?:reminders|timers)$/.test(bare)) return { type: 'remind-list' };
  if (/^(?:cancel|delete|clear|stop|remove)\s+(?:all\s+)?(?:my\s+|the\s+)?(?:reminders?|timers?)$/.test(bare)) return { type: 'remind-clear' };

  // Long-term memory
  if ((m = /^(?:please )?remember (?:that )?(.{3,200})$/i.exec(text)) && !/\?$/.test(text) && !/^(?:when|how|the time|me\b)/i.test(m[1])) return { type: 'remember', text: m[1].replace(/[.\s]+$/, '') };
  if (/^what do you (?:remember|know) about me$/.test(bare) || /^what do you remember$/.test(bare)) return { type: 'memory-list' };
  if (/^forget (?:everything|all)(?: about me| you know about me)?$/.test(bare)) return { type: 'memory-clear' };

  // Time
  if (/^(?:what(?:'s| is)? (?:the )?time(?: is it)?(?: now)?|what time is it(?: now)?|time)$/.test(bare)) return { type: 'time' };
  if (/^(?:what(?:'s| is)? (?:the |today'?s )?date(?: today)?|what day is it(?: today)?|what(?:'s| is) today)$/.test(bare)) return { type: 'date' };

  // Web and apps
  if ((m = /^(?:search|google|look up)\s+(?:(google|youtube)\s+)?(?:for\s+)?(.+?)(?:\s+on\s+(google|youtube))?$/i.exec(text))) {
    const where = (m[1] || m[3] || 'google').toLowerCase(); const q = encodeURIComponent(m[2].replace(/[?.!]+$/, ''));
    return { type: 'open', label: `${where === 'youtube' ? 'YouTube' : 'Google'} results for "${m[2]}"`, url: where === 'youtube' ? `https://www.youtube.com/results?search_query=${q}` : `https://www.google.com/search?q=${q}` };
  }
  if ((m = /^(?:open|launch|start|go to)\s+(?:the\s+|my\s+)?(.+?)(?:\s+app)?$/i.exec(bare))) {
    const what = m[1].trim(); const app = APP_ALIASES[what] || what;
    if (APPS.includes(app)) return { type: 'app', app };
    if (Object.hasOwn(SITES, what)) return { type: 'open', label: what[0].toUpperCase() + what.slice(1), url: SITES[what] };
    if (/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/.test(what)) {
      const raw = text.replace(/^\S+(?:\s+to)?\s+(?:the\s+|my\s+)?/i, '').replace(/[.!?]+$/, '');
      return { type: 'open', label: what, url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` };
    }
  }

  // Himself
  if (Object.hasOwn(TRICKS, bare)) return { type: 'trick', trick: TRICKS[bare] };
  if (/^(?:bye|bye bye|goodbye|go away|see you|see you later|hide|leave|good night|goodnight)$/.test(bare)) return { type: 'leave', night: /night/.test(bare) };
  if (/^(?:come here|come|come back)$/.test(bare)) return { type: 'trick', trick: 'come' };
  if ((m = /^(?:change (?:your )?colou?r to|turn|be|become)\s+([a-z]+)$/.exec(bare)) && Object.hasOwn(COLORS, m[1])) return { type: 'color', palette: COLORS[m[1]], word: m[1] };
  if ((m = /^(?:your (?:new )?name is(?: now)?|(?:i(?:'ll| will|'m going to|want to)? )?call you|change your name to|rename yourself to)\s+([\p{L}' ]{2,20})$/iu.exec(text.replace(/[.!]+$/, '')))) return { type: 'rename', name: m[1].trim() };
  if ((m = /^(?:my name is|call me)\s+([\p{L}' -]{2,30})$/iu.exec(text.replace(/[.!]+$/, '')))) return { type: 'username', name: m[1].trim() };
  return null;
}

module.exports = { parseIntent };
