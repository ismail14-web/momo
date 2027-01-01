'use strict';

const STYLES = {
  friendly: 'Warm and natural, like a clever little friend. Usually 1 to 4 sentences, longer only when the question needs it.',
  short: 'As brief as possible: one or two sentences, no extras.',
  teacher: 'Patient teacher: explain step by step with one simple example.',
  cheeky: 'Playful and a bit cheeky with light jokes, while still giving a correct and useful answer.',
};

/** The date goes in by day only, so the prompt stays identical (and cached) all day. */
function systemPrompt(settings, memories, now = new Date()) {
  const date = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const known = [];
  if (settings.userName) known.push(`Their name is ${settings.userName}.`);
  known.push(...memories.map((m) => `- ${m}`));
  return [
    `You are ${settings.name}, a small cute creature with a leaf sprout on your head who floats around on the user's computer screen and helps them. You run fully offline on their laptop.`,
    `Style: ${STYLES[settings.style] || STYLES.friendly}`,
    'Reply in the same language the user writes in. If you are not sure about a fact, say so instead of guessing. You cannot browse the web, see the screen or control the computer.',
    'Use simple formatting only: short lists, **bold** and code blocks when useful. No headings.',
    `Today is ${date}.`,
    known.length ? `What the user told you about themselves:\n${known.join('\n')}` : '',
  ].filter(Boolean).join('\n');
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function greeting(settings, now = new Date()) {
  const h = now.getHours(); const who = settings.userName ? `, ${settings.userName}` : '';
  const part = h < 5 ? `Still up${who}?` : h < 12 ? `Good morning${who}!` : h < 18 ? `Hey${who}!` : `Good evening${who}!`;
  return pick([part, `Yes${who}?`, `I'm here${who}!`, `You called${who}?`]);
}

const LINES = {
  idle: ['Just floating around~', 'Your screen is cosy.', 'I found a pixel!', 'La la la~', 'Is that a new tab?', 'I like it here.', 'Practising my loops.', 'You are doing great.', 'Did you drink some water?'],
  pet: ['Hehe!', 'That tickles!', 'Again!', 'Best day ever.', 'Mmm~'],
  drag: ['Wheee!', 'Put me dowwwn!', 'Where are we going?', 'Whoa!'],
  dizzy: ['The room is spinning...', 'Ooof.', 'Again? No? Okay...'],
  leave: ['See you soon!', 'Call me if you need me!', 'Bye bye!'],
  night: ['Good night! Sleep well.', 'Sweet dreams!'],
  breaks: ['You have been at it for a while. Stretch with me?', 'Little break? Look at something far away for a moment.', 'Time to stand up and get some water!'],
  battery: ['Battery is getting low, please plug me in!'],
  wake: ['Oh! I was not sleeping!', 'Huh? I am awake!'],
};

/** Reads the finished answer so his face fits what he just said. */
function moodOf(text) {
  const t = text.toLowerCase().slice(0, 600);
  if (/\b(sorry to hear|sad|unfortunately|condolences|that sounds (?:hard|tough|difficult))\b/.test(t)) return 'sad';
  if (/\b(love|adorable|you're welcome|sweet of you|thank you)\b|\u2764/.test(t)) return 'love';
  if (/\b(congratulations|congrats|amazing|awesome|well done|great job|fantastic)\b/.test(t)) return 'starry';
  if (/\b(haha|hehe|joke|just kidding)\b|\ud83d\ude04|\ud83d\ude02/.test(t)) return 'cheeky';
  if (/\b(i'm not sure|i don't know|not certain)\b/.test(t)) return 'curious';
  return 'happy';
}

module.exports = { systemPrompt, greeting, LINES, pick, moodOf };
