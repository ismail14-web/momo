/**
 * Small Markdown renderer for model answers. It builds DOM nodes directly and
 * never uses innerHTML, so nothing a model writes can become live HTML.
 */
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const INLINE = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^\s*](?:[^*]*[^\s*])?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,!?:;])/;
function inline(text) {
  const out = []; let rest = text;
  while (rest) {
    const m = INLINE.exec(rest); if (!m) { out.push(rest); break; }
    if (m.index) out.push(rest.slice(0, m.index));
    if (m[1]) out.push(el('code', { textContent: m[2] }));
    else if (m[3] || m[4]) out.push(el('strong', {}, ...inline(m[3] || m[4])));
    else if (m[5]) out.push(el('em', {}, ...inline(m[5])));
    else { const a = el('a', { href: '#', title: m[7] || m[8], textContent: m[6] || m[8] }); a.dataset.url = m[7] || m[8]; out.push(a); }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const ITEM = /^(\s*)(?:([-*+\u2022])|(\d{1,3})[.)])\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function render(src) {
  const root = document.createDocumentFragment(); const lines = src.replace(/\r/g, '').split('\n'); let i = 0;
  while (i < lines.length) {
    const line = lines[i]; let m;
    if (!line.trim()) { i++; continue; }
    if ((m = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(line))) {
      const body = []; i++; while (i < lines.length && !lines[i].trim().startsWith(m[1])) body.push(lines[i++]); i++;
      const text = body.join('\n'); const btn = el('button', { type: 'button', className: 'copy-code', textContent: 'Copy' }); btn.dataset.copy = text;
      root.append(el('div', { className: 'code', dir: 'ltr' }, el('div', { className: 'code-bar' }, el('span', { textContent: m[2] || 'text' }), btn), el('pre', {}, el('code', { textContent: text })))); continue;
    }
    if ((m = /^#{1,6}\s+(.*?)\s*#*$/.exec(line))) { root.append(el('p', { className: 'head', dir: 'auto' }, ...inline(m[1]))); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { root.append(el('hr')); i++; continue; }
    if (line.includes('|') && TABLE_RULE.test(lines[i + 1] || '') && lines[i + 1].includes('-')) {
      const head = el('tr', {}, ...cells(line).map((c) => el('th', { dir: 'auto' }, ...inline(c)))); i += 2; const rows = [];
      while (i < lines.length && lines[i].includes('|')) rows.push(el('tr', {}, ...cells(lines[i++]).map((c) => el('td', { dir: 'auto' }, ...inline(c)))));
      root.append(el('div', { className: 'table' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows)))); continue;
    }
    if (ITEM.test(line)) {
      const stack = [];
      while (i < lines.length) {
        m = ITEM.exec(lines[i]);
        if (!m) { if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && stack.length) { stack.at(-1).list.lastChild.append(' ', ...inline(lines[i].trim())); i++; continue; }
          if (!lines[i].trim() && ITEM.test(lines[i + 1] || '')) { i++; continue; } break; }
        const depth = m[1].replace(/\t/g, '  ').length;
        while (stack.length && depth < stack.at(-1).depth) stack.pop();
        if (!stack.length || depth > stack.at(-1).depth + 1) {
          const list = el(m[3] ? 'ol' : 'ul', { dir: 'auto' }); if (m[3]) list.start = Number(m[3]);
          (stack.at(-1)?.list.lastChild || root).append(list); stack.push({ list, depth });
        }
        stack.at(-1).list.append(el('li', { dir: 'auto' }, ...inline(m[4]))); i++;
      }
      continue;
    }
    if (/^\s*>/.test(line)) { const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, '')); root.append(el('blockquote', { dir: 'auto' }, render(q.join('\n')))); continue; }
    const para = []; while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|>|#{1,6}\s)/.test(lines[i]) && !(para.length && ITEM.test(lines[i]))) para.push(lines[i++]);
    const p = el('p', { dir: 'auto' }); para.forEach((t, k) => { if (k) p.append(el('br')); p.append(...inline(t.trim())); }); root.append(p);
  }
  return root;
}
