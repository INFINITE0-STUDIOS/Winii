// The notes app: a gallery of notes, and a page to write one that looks finished while it's typed. Each note is a Markdown file.
let PADS = null, padFavs = false, PEN = null;
const PAD_ICON = { ...PIC, plus: 'M12 5v14M5 12h14' }, padDo = (op, p, more = {}) => send('pad', { op, file: p.file, ...more }), padAt = k => (PADS || []).find(p => 'pn-' + p.file === k), shownPads = () => (PADS || []).filter(p => !padFavs || p.fav);

// ---------- Markdown to page and back ----------
const MD_IN = /(`[^`\n]+`|https?:\/\/[^\s)]+)|\\([\\*_~#\-+.>])|\*\*(?=\S)(.+?)\*\*(?!\*)|~~(?=\S)(.+?)~~|\*(?=[^\s*])([^*\n]+)\*|(?<![\p{L}\p{N}_])_(?=[^\s_])([^_\n]+)_(?![\p{L}\p{N}_])/gu;
function mdInline(text) {
  const out = []; let at = 0; const put = t => t.split('\n').forEach((l, i) => { if (i) out.push(h('br')); if (l) out.push(l); });
  for (const m of text.matchAll(MD_IN)) { if (m.index > at) put(text.slice(at, m.index)); at = m.index + m[0].length; if (m[1]) out.push(m[1]); else if (m[2]) out.push(m[2]); else if (m[3]) out.push(h('b', {}, mdInline(m[3]))); else if (m[4]) out.push(h('s', {}, mdInline(m[4]))); else out.push(h('i', {}, mdInline(m[5] || m[6]))); }
  if (at < text.length) put(text.slice(at)); return out;
}
function mdPage(text) {
  const out = [], lines = text.split('\n'); let para = [], list = null, blanks = 0;
  const end = () => { if (para.length) { out.push(h('p', {}, mdInline(para.join('\n')))); para = []; } }, block = e => { end(); list = null; out.push(e); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; let m; if (!l.trim()) { end(); blanks++; continue; }
    if (blanks > 2 && out.length) for (let n = Math.floor((blanks - 1) / 2); n > 0; n--) block(h('p', {}, h('br'))); if (blanks) list = null; blanks = 0;
    if (/^```/.test(l)) { const code = [l]; while (++i < lines.length) { code.push(lines[i]); if (/^```\s*$/.test(lines[i])) break; } block(h('pre', {}, code.join('\n'))); continue; }
    if (m = l.match(/^(#{1,6}) (.*)$/)) { block(h('h' + m[1].length, {}, mdInline(m[2]))); continue; }
    if (m = l.match(/^(\s*)(?:[-*+]|(\d+)[.)]) (?:\[([ xX])\] )?(.*)$/)) {
      end(); const kind = m[2] ? 'ol' : m[3] ? 'todo' : 'ul'; if (list?.kind !== kind) { const e = h(m[2] ? 'ol' : 'ul', { className: m[3] ? 'todo' : '' }); if (m[2] && m[2] !== '1') e.start = +m[2]; out.push(e); list = { kind, e }; }
      const li = h('li', {}, mdInline(m[4])); li.dataset.line = i; if (!m[4]) li.append(h('br')); if (m[1]) li.dataset.in = Math.min(6, Math.ceil(m[1].replace(/\t/g, '  ').length / 2)); if (m[3] && m[3] !== ' ') li.dataset.done = '1'; list.e.append(li); continue;
    }
    list = null; para.push(l);
  }
  end(); return out;
}
// Symbols that were typed as plain characters get a backslash, so they come back the same
const mdSafe = t => t.replace(/\u00a0/g, ' ').split(/(`[^`\n]+`|https?:\/\/[^\s)]+)/).map((s, i) => i % 2 ? s : s.replace(/\\(?=[\\*_~#\-+.>])|~~|(?<!\s)\*|\*(?!\s)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, x => x === '~~' ? '\\~\\~' : '\\' + x)).join('');
function mdRuns(node, marks = '') {
  if (node.nodeType === 3) return node.data ? [{ t: mdSafe(node.data.replace(/\n/g, ' ')), m: marks }] : []; if (node.nodeType !== 1) return []; if (node.tagName === 'BR') return [{ t: '\n', m: '' }];
  const add = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', S: 's', STRIKE: 's', DEL: 's' }[node.tagName] || '', m = marks.includes(add) ? marks : marks + add; return [...node.childNodes].flatMap(n => mdRuns(n, m));
}
function mdMarks(runs, left = ['s', 'b', 'i']) {
  if (!left.length) return runs.map(r => r.t).join(''); const [mark, ...rest] = left, sign = { s: '~~', b: '**', i: '*' }[mark]; let out = '';
  for (let i = 0; i < runs.length;) { const has = runs[i].m.includes(mark); let j = i; while (j < runs.length && runs[j].m.includes(mark) === has) j++; const t = mdMarks(runs.slice(i, j), rest); if (has && t.trim()) { const [, a, b, c] = t.match(/^(\s*)([\s\S]*?)(\s*)$/); out += a + sign + b + sign + c; } else out += t; i = j; }
  return out;
}
const mdLine = e => mdMarks([...e.childNodes].flatMap(n => mdRuns(n))).replace(/\n$/, '');
const mdStart = t => t.split('\n').map(l => l.replace(/^(\s*)(#{1,6} |[-+] )/, '$1\\$2').replace(/^(\s*\d+)([.)] )/, '$1\\$2').replace(/^(\s*)\* /, '$1\\* ')).join('\n');
function mdText(root) {
  const out = []; let loose = [];
  const flush = () => { if (loose.length) { const p = h('p'); loose.forEach(n => p.append(n.cloneNode(true))); const t = mdLine(p); if (t.trim()) out.push(mdStart(t)); loose = []; } };
  const listOf = (list, deep) => { let n = list.start || 1; const lines = []; for (const li of list.children) { if (/^[UO]L$/.test(li.tagName)) { lines.push(...listOf(li, deep + 1)); continue; } const inner = [...li.children].filter(c => /^[UO]L$/.test(c.tagName)), own = li.cloneNode(true); own.querySelectorAll('ul,ol').forEach(x => x.remove()); lines.push('  '.repeat(deep + (+li.dataset.in || 0)) + (list.tagName === 'OL' ? n++ + '. ' : list.classList.contains('todo') ? (li.dataset.done ? '- [x] ' : '- [ ] ') : '- ') + mdLine(own).replace(/\n/g, ' ')); inner.forEach(x => lines.push(...listOf(x, deep + 1))); } return lines; };
  for (const n of root.childNodes) {
    if (n.nodeType !== 1 || !/^(P|DIV|H[1-6]|UL|OL|PRE|BLOCKQUOTE)$/.test(n.tagName)) { loose.push(n); continue; } flush();
    if (/^H/.test(n.tagName)) { const t = mdLine(n).replace(/\n/g, ' '); out.push(t.trim() ? '#'.repeat(+n.tagName[1]) + ' ' + t : ''); } else if (/^[UO]L$/.test(n.tagName)) out.push(listOf(n, 0).join('\n')); else if (n.tagName === 'PRE') out.push(n.innerText.replace(/\n$/, ''));
    else if (n.querySelector('p,div,ul,ol,h1,h2,h3')) out.push(mdText(n).replace(/\n$/, '')); else out.push(mdStart(mdLine(n)));
  }
  flush(); while (out.length && !out.at(-1).trim()) out.pop(); return out.length ? out.join('\n\n') + '\n' : '';
}

// ---------- the gallery of notes ----------
function openPads() {
  setDock(false); if (booting || starting || drag || layers.some(l => l.pads)) return; padFavs = false; send('pad', { op: 'list' });
  push(padsView, 'pn+'); Object.assign(layers.at(-1), { pads: true, page: true, extra: () => padMenu(padAt(focused()?.dataset.k)), context: e => { const p = padAt(e.target.closest?.('.photo')?.dataset.k); if (!p) return false; padMenu(p); return true; } });
}
function padsMessage(m) { PADS = m.list; freshen('note'); const g = layers.find(l => l.pads); if (!g) { if (PEN?.file && layers.at(-1)?.padPage) padBar(); else if (layers.at(-1)?.padPick) drawLayer(); return; } if (g.focus?.startsWith('pn-') && !padAt(g.focus)) g.focus = 'pn+'; if (layers.at(-1) === g || !layers.at(-1).busy && layers.at(-1).padSheet) drawLayer(); if (PEN?.file && layers.at(-1)?.padPage) padBar(); }
const padQuick = (op, label, p, solid) => h('button', { className: 'quick' + (solid ? ' lit' : ''), tabIndex: -1, title: label, ariaLabel: label, onclick: e => { e.stopPropagation(); Sound.play(op === 'fav' ? 'fav' : 'move', 3); padDo(op, p); } }, svg(PAD_ICON[op], solid));
const padTile = p => h('div', { className: 'item photo padt', role: 'button', ariaLabel: p.name, data: { f: '', k: 'pn-' + p.file }, onclick: () => openPad(p) }, h('span', { className: 'pframe' }, h('b', {}, p.name), h('span', { className: 'paper' }, mdPage(p.text).slice(0, 9)), h('small', {}, ago(p.when))), p.fav ? h('span', { className: 'pheart' }, '♥') : null,
  h('span', { className: 'quicks' }, padQuick('copy', 'Copy', p), padQuick('fav', p.fav ? 'Remove from favorites' : 'Favorite', p, p.fav), padQuick('delete', 'Delete', p)));
function padsView() {
  const all = shownPads(), now = new Date(), fill = Math.max(0, all.length + 1 < 12 ? 11 - all.length : (4 - (all.length + 1) % 4) % 4), round = (k, label, go, icon, cls = '') => h('button', { className: 'item round ' + cls, tabIndex: -1, title: label, ariaLabel: label, data: { f: '', k }, onclick: go }, svg(PAD_ICON[icon], cls === 'on'));
  return h('section', { className: 'gallery' }, h('div', { className: 'scroll' }, h('div', { className: 'photos' }, h('button', { className: 'item photo padnew', tabIndex: -1, data: { f: '', k: 'pn+' }, onclick: () => openPad(null) }, h('span', { className: 'pframe' }, svg(PAD_ICON.plus), h('b', {}, 'New note'))), all.map(padTile), Array.from({ length: fill }, () => h('span', { className: 'pslot' }))), padFavs && PADS && !all.length ? h('p', { className: 'pempty' }, 'No favorites yet. Hover over a note and click its heart.') : null),
    h('div', { className: 'gbar' }, barShape(), round('g-back', 'Back', () => back(), 'back'), h('div', { className: 'gclock' }, h('b', {}, now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), h('span', {}, now.toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }))), round('g-fav', padFavs ? 'Show all notes' : 'Show favorites', () => { padFavs = !padFavs; Sound.play('page'); layers.at(-1).drawn = false; layers.at(-1).focus = 'g-fav'; drawLayer(); }, 'fav', padFavs ? 'on' : '')));
}
function padMenu(p) {
  if (!p) return; sheet(p.name, () => [item('q-open', 'Open', does(() => openPad(p))), item('q-copy', 'Copy', does(() => padDo('copy', p))), item('q-fav', p.fav ? 'Remove from favorites' : 'Favorite', does(() => padDo('fav', p))), item('q-name', 'Rename', does(() => renamePad(p))), item('q-save', 'Export…', does(() => padDo('export', p))), item('q-del', 'Delete', does(() => padDo('delete', p)))], 'q-open');
}
function renamePad(p) {
  let name = p.name; const save = () => { if (!name.trim()) return toast('Give the note a name first', true); back(); if (name.trim() !== p.name) padDo('rename', p, { to: name }); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Rename note'), h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'name' } }, h('input', { value: name, maxLength: 80, spellcheck: false, oninput: e => name = e.target.value }))), h('div', { className: 'row' }, item('save', 'Save', save, 'go')))), 'name'); layers.at(-1).enter = save;
}

// ---------- writing one ----------
const PAD_TOOLS = [['bold', 'Bold', 'B'], ['italic', 'Italic', 'I'], ['strikeThrough', 'Strikethrough', 'S'], ['h1', 'Heading', 'Heading'], ['h2', 'Small heading', 'Small heading'], ['ul', 'List', 'List'], ['ol', 'Numbered list', 'Numbers'], ['todo', 'Checkboxes', 'Checkboxes']];
function openPad(p) {
  PEN = { file: p?.file || '', v: '', name: p?.name || '', key: String(performance.now()), asked: p?.name || '', dirty: false, saving: false, ready: !p, after: [] };
  const paper = h('div', { className: 'item paper edit', contentEditable: 'true', spellcheck: true, role: 'textbox', ariaLabel: 'Note', data: { f: '', k: 'pad-text', hint: 'Start writing…' }, onclick: e => { const li = e.target.closest?.('.todo li'); if (li && e.clientX < li.getBoundingClientRect().left + parseFloat(getComputedStyle(li).fontSize) * .3) { li.dataset.done ? delete li.dataset.done : li.dataset.done = '1'; Sound.play('move', 4); padChanged(); } else paper.focus(); }, oninput: e => { if (e.inputType === 'insertParagraph') { const li = padAround('LI'); if (li?.dataset.done && !li.textContent) delete li.dataset.done; } padChanged(); }, onpaste: e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); } });
  const title = h('input', { value: PEN.name, maxLength: 80, placeholder: 'Name this note', ariaLabel: 'Name', spellcheck: false, oninput: e => { PEN.name = e.target.value; padChanged(); } });
  PEN.paper = paper; PEN.page = h('section', { className: 'shop apppage padpage writing' }, h('div', { className: 'shead' }, h('span', { className: 'sbag pad' }), h('span', { className: 'item box find padname', data: { f: '', k: 'pad-name' } }, title), h('span', { className: 'padstate' })),
    h('div', { className: 'row padbar' }), h('div', { className: 'scroll' }, paper)); padBar(); paper.replaceChildren(...(p ? [] : [h('p', {}, h('br'))])); padHint();
  push(() => PEN.page, p ? 'pad-text' : 'pad-name'); Object.assign(layers.at(-1), { padPage: true, page: true, busy: true, enter: () => { focusKey('pad-text'); paper.focus(); }, close: () => { padSave(); document.activeElement?.blur?.(); } }); if (p) send('pad', { op: 'read', file: p.file });
}
function padTextMessage(m) { if (!PEN || PEN.file !== m.file || PEN.ready) return; PEN.v = m.v; PEN.ready = true; const l = mdPage(m.text); PEN.paper.replaceChildren(...(l.length ? l : [h('p', {}, h('br'))])); padHint(); if (layers.at(-1)?.padPage && !PEN.dirty) PEN.paper.focus(); }
const padHint = () => PEN.paper.classList.toggle('empty', !PEN.paper.textContent && !PEN.paper.querySelector('ul,ol'));
function padAround(tag) { let n = getSelection()?.anchorNode; while (n && n !== PEN?.paper) { if (n.nodeType === 1 && tag.split(',').includes(n.tagName)) return n; n = n.parentNode; } return null; }
function padTool(k) {
  const paper = PEN.paper; if (document.activeElement !== paper) paper.focus(); document.execCommand('defaultParagraphSeparator', false, 'p');
  if (k === 'h1' || k === 'h2') document.execCommand('formatBlock', false, padAround(k.toUpperCase()) ? 'p' : k);
  else if (k === 'ul' || k === 'todo') { const list = padAround('UL,OL'), todo = list?.classList.contains('todo'); if (list?.tagName === 'UL' && todo !== (k === 'todo')) { list.classList.toggle('todo'); if (k === 'ul') list.querySelectorAll('li').forEach(l => delete l.dataset.done); } else { document.execCommand('insertUnorderedList'); if (k === 'todo') padAround('UL')?.classList.add('todo'); } }
  else document.execCommand(k === 'ol' ? 'insertOrderedList' : k); Sound.play('move', 2); padChanged(); padLit();
}
function padBar() {
  const p = PADS?.find(x => x.file === PEN.file), need = f => () => { if (!PEN.file && !PEN.dirty) return toast('Write something first', true); padSaved(() => f({ file: PEN.file, name: PEN.name })); };
  PEN.page.querySelector('.padbar').replaceChildren(...PAD_TOOLS.map(([k, label, face]) => { const b = item('pt-' + k, face, () => padTool(k), 'tool ' + k); b.title = b.ariaLabel = label; b.onmousedown = e => e.preventDefault(); return b; }), h('span', { className: 'grow' }),
    item('pd-copy', 'Copy', need(x => padDo('copy', x))), item('pd-fav', p?.fav ? '♥' : '♡', need(x => { Sound.play('fav'); padDo('fav', x); }), p?.fav ? 'on' : ''), item('pd-save', 'Export…', need(x => padDo('export', x))), item('pd-del', 'Delete', need(x => { PEN.dirty = false; back(); padDo('delete', x); }))); const at = layers.at(-1)?.focus; if (layers.at(-1)?.padPage && at?.startsWith('p')) { const e = PEN.page.querySelector(`[data-k="${at}"]`); if (e && !e.classList.contains('focus') && !idle) { focused()?.classList.remove('focus'); e.classList.add('focus'); } } padLit();
}
function padLit() { if (!PEN?.page?.isConnected || document.activeElement !== PEN.paper) return; const on_ = { bold: document.queryCommandState('bold') && !padAround('H1,H2'), italic: document.queryCommandState('italic'), strikeThrough: document.queryCommandState('strikeThrough'), h1: !!padAround('H1'), h2: !!padAround('H2'), ol: padAround('UL,OL')?.tagName === 'OL', todo: !!padAround('UL')?.classList.contains('todo') }; on_.ul = !!padAround('UL') && !on_.todo; for (const k in on_) PEN.page.querySelector('.tool.' + k)?.classList.toggle('on', !!on_[k]); }
document.addEventListener('selectionchange', padLit);
let padTimer = 0;
function padChanged() { if (!PEN.ready) return; PEN.dirty = true; padHint(); padSay('Saving…'); clearTimeout(padTimer); padTimer = setTimeout(() => padSave(), 600); }
const padSay = t => { const e = PEN?.page.querySelector('.padstate'); if (e) e.textContent = t; };
// A new note takes its name from the box, or from its first words
function padSave() {
  clearTimeout(padTimer); const n = PEN; if (!n?.dirty || n.saving) return; const text = mdText(n.paper), name = n.name.trim() || (n.paper.innerText.trim().split('\n')[0] || '').slice(0, 40).trim(); if (!n.file && !text && !name) { n.dirty = false; padSay(''); return; }
  n.dirty = false; n.saving = true; PAD_WAIT[n.key] = n; n.sent = n.name.trim(); if (!n.file) n.asked = n.sent; send('pad', { op: 'write', key: n.key, file: n.file, v: n.v, name, text });
}
const PAD_WAIT = {}, PAD_NAME = {}; // notes being saved, and ones being renamed
// It couldn't be saved, so it's tried again until it can
function padFailed(m) { const n = PAD_WAIT[m.key]; if (!n) return; delete PAD_WAIT[m.key]; n.saving = false; n.dirty = true; if (n === PEN) padSay('Not saved yet'); setTimeout(() => { if (n.dirty && !n.saving) padDone(n); }, 10000); }
function padSavedMessage(m) {
  const n = PAD_WAIT[m.key]; if (!n) return; delete PAD_WAIT[m.key]; n.saving = false; n.file = m.file; n.v = m.v; if (m.copied) toast('Another program changed this note, so yours was saved as a copy');
  const is = m.file.replace(/\.md$/i, ''); if (n.sent && n.sent !== is && n.sent !== n.asked && !m.copied) { n.asked = n.sent; PAD_NAME[n.file] = n; send('pad', { op: 'rename', file: n.file, to: n.sent }); return; } padDone(n);
}
function padDone(n) { if (n.dirty) { const now = PEN; PEN = n; padSave(); PEN = now; return; } if (n === PEN) padSay('Saved'); n.after.splice(0).forEach(f => f()); }
function padRenamed(m) { const g = layers.find(l => l.pads); if (g?.focus === 'pn-' + m.from) g.focus = 'pn-' + m.to; const n = PAD_NAME[m.from] || (PEN?.file === m.from ? PEN : null); delete PAD_NAME[m.from]; if (n) { n.file = m.to; padDone(n); } }
function padSaved(then) { if (!PEN.dirty && !PEN.saving) return then(); PEN.after.push(then); padSave(); }
