'use strict';
const { randomUUID } = require('crypto');

/** Timers and reminders. They live on disk, so a restart doesn't lose them. */
class Reminders {
  constructor(data, onDue) { this.data = data; this.onDue = onDue; this.timer = null; }
  get list() { return this.data.data.reminders; }
  add({ at, text, kind }) { const r = { id: randomUUID(), at, text, kind }; this.list.push(r); this.list.sort((a, b) => a.at - b.at); this.data.save(); this.schedule(); return r; }
  remove(id) { this.data.data.reminders = this.list.filter((r) => r.id !== id); this.data.save(); this.schedule(); }
  clear() { const n = this.list.length; this.data.data.reminders = []; this.data.save(); this.schedule(); return n; }
  schedule() {
    clearTimeout(this.timer); if (!this.list.length) return;
    // Wake at least once a minute: long timers drift when a laptop sleeps.
    this.timer = setTimeout(() => this.check(), Math.min(60_000, Math.max(0, this.list[0].at - Date.now())));
  }
  check() {
    const now = Date.now(); const due = this.list.filter((r) => r.at <= now);
    if (due.length) { this.data.data.reminders = this.list.filter((r) => r.at > now); this.data.save(); due.forEach((r) => this.onDue(r, now - r.at > 90_000)); }
    this.schedule();
  }
}
function when(at, now = Date.now()) {
  const d = new Date(at); const mins = Math.round((at - now) / 60_000);
  if (at - now < 60_000) return `in ${Math.max(1, Math.round((at - now) / 1000))} seconds`;
  if (mins < 60) return `in ${mins} minute${mins === 1 ? '' : 's'}`;
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); const today = new Date(now); const tom = new Date(now); tom.setDate(tom.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return `at ${time}`;
  return d.toDateString() === tom.toDateString() ? `tomorrow at ${time}` : `on ${d.toLocaleDateString()} at ${time}`;
}
module.exports = { Reminders, when };
