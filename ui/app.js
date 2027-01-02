const $ = s => document.querySelector(s);
const host = window.chrome?.webview;
// The page a save came from. Its answer closes that page, unless the user already left it
let savedFrom = null; const SAVES = new Set(['saveSystem', 'saveGroup', 'saveKey', 'saveRetro', 'saveSteam', 'saveDiscord', 'rename']);
const send = (cmd, data = {}) => { if (SAVES.has(cmd)) savedFrom = layers.at(-1); host?.postMessage({ cmd, ...data }); };
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') e.style.cssText = v; else if (k === 'data') Object.assign(e.dataset, v); else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
}

// Games per page: columns, rows, and how far down the screen the deck starts
const SIZES = { 8: [4, 2, .3], 14: [7, 2, .4], 24: [8, 3, .32], 40: [10, 4, .28] };
let PER = 14, COLS = 7;
let OPEN = [], watching = false; // the windows open right now, and whether their previews are on screen
let touchAt = -9999; // when the screen was last touched
let idle = false, leaving = 0; // idle: the mouse isn't on anything, so nothing is outlined
let S = { games: [], systems: [], groups: [], orders: {}, folders: {}, picks: {}, tabs: [], notes: [], downloads: [], settings: {} };
let view = ROLE === 'plaza' ? 'plaza' : 'home', tab = 'all', page = 0, plazaSel = 0, cur = null, active = true, booting = true, starting = 0, device = 'keys', loaded = false;
let drag = null;                 // the game being moved, if any
const layers = [];               // open panels, topmost last: {render, back, focus}

// ---------- library views ----------
// The user's own order for a group. Games added since then go at the end.
function inOrder(id, games) {
  const o = id === null ? S.tabs : S.orders[id]; if (!o?.length) return games;
  const at = new Map(o.map((k, i) => [k, i])), pos = g => at.get(g.id) ?? Infinity;
  return [...games].sort((a, b) => pos(a) === pos(b) ? 0 : pos(a) - pos(b));
}
// A new order for what is on screen, with anything missing right now (uninstalled, hidden) kept beside its old neighbor.
function keepMissing(old, now) {
  const out = [...now], has = new Set(now);
  (old || []).forEach((k, i) => { if (!has.has(k)) { out.splice(i ? out.indexOf(old[i - 1]) + 1 : 0, 0, k); has.add(k); } });
  return out;
}
// The groups Winii fills by itself. The user can still add things to them or take things out.
const autoGroups = () => [
  { id: 'all', name: 'All', always: true, has: g => g.installed },
  { id: 'games', name: 'Games', always: true, has: g => g.installed && g.group !== 'apps' },
  { id: 'fav', name: 'Favorites', has: g => g.installed && g.fav },
  ...[['steam', 'Steam'], ['epic', 'Epic Games'], ['xbox', 'Xbox'], ['pc', 'PC']].map(([id, name]) => ({ id, name, has: g => g.installed && g.group === id })),
  ...S.systems.map(s => ({ id: 'sys:' + s.id, name: s.name, always: true, has: g => g.group === 'sys:' + s.id })), // shown even while empty
  { id: 'apps', name: 'Apps', always: true, has: g => g.group === 'apps' },
  { id: 'missing', name: 'Not Installed', always: true, has: g => !g.installed },
];
const inGroup = (t, g) => S.picks[t.id]?.[g.id] ?? t.has(g);
function toggleGroup(t, g) {
  if (t.id === 'fav') return send('fav', { id: g.id });
  const want = !inGroup(t, g); send('pick', { group: t.id, game: g.id, value: want === !!t.has(g) ? null : want });
}
const hiddenTabs = () => S.settings.hiddenGroups || [];
function tabs(every) {
  const vis = S.games.filter(g => !g.hidden), out = [];
  for (const t of autoGroups()) { const games = vis.filter(g => inGroup(t, g)); if (games.length || t.always) out.push({ id: t.id, name: t.name, games }); }
  S.groups.forEach(c => out.push({ id: 'grp:' + c.id, name: c.name, games: vis.filter(g => c.games.includes(g.id)) }));
  out.unshift({ id: 'open', name: 'Opened Apps', games: OPEN });
  // cells: what the grid shows, which is folders plus the games that aren't in one
  out.forEach(t => {
    const folders = (S.folders[t.id] || []).map(f => ({ id: f.id, name: f.name, folder: true, games: f.games.map(k => t.games.find(g => g.id === k)).filter(Boolean) })).filter(f => f.games.length);
    const inside = new Set(folders.flatMap(f => f.games.map(g => g.id)));
    t.cells = inOrder(t.id, [...folders, ...t.games.filter(g => !inside.has(g.id)), ...(S.widgets || []).filter(w => w.tab === t.id).map(w => ({ ...w, widget: true, name: widgetName(w) }))]);
  });
  const all = inOrder(null, out); const sorted = S.tabs.includes('open') ? all : [all.find(t => t.id === 'open'), ...all.filter(t => t.id !== 'open')]; // first, unless the user has moved it
  if (every) return sorted; const shown = sorted.filter(t => !hiddenTabs().includes(t.id)); return shown.length ? shown : sorted;
}
const curTab = () => { const l = tabs(); return l.find(t => t.id === tab) || l.find(t => t.id === 'all') || l[0]; };
// Searching covers everything: apps, games and ones that aren't installed. Names that start with the words come first.
let QUERY = '';
function matches() {
  const words = plain(QUERY).split(' ').filter(Boolean), rank = n => n.startsWith(words[0]) ? 0 : n.includes(' ' + words[0]) ? 1 : 2;
  return S.games.filter(g => !g.hidden).map(g => [plain(g.name), g]).filter(([n]) => words.every(w => n.includes(w))).sort((a, b) => rank(a[0]) - rank(b[0]) || !a[1].installed - !b[1].installed).map(([, g]) => g);
}
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’™®©]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function search(text) { const was = QUERY; QUERY = plain(text) ? text : ''; if (QUERY === was) return; page = 0; if (cur !== 'find') cur = null; render(); describe(); }
function clearSearch() { const i = $('#find input'); i.value = ''; i.blur(); if (cur === 'find') cur = null; search(''); render(); }
const entries = () => QUERY ? matches() : [...curTab().cells, ...(['missing', 'fav', 'apps', 'open'].includes(tab) || tab.startsWith('grp:') ? [] : [{ id: '+' }])];
const pages = () => pack(entries()).pages.length;
// The plaza shows whatever is in the Games group, most recently played first
const plazaGames = () => { const t = autoGroups().find(t => t.id === 'games'); return S.games.filter(g => !g.hidden && inGroup(t, g)).sort((a, b) => b.recent - a.recent || b.fav - a.fav).slice(0, 7); };
const byId = id => S.games.find(g => g.id === id);
const count = n => n + (n === 1 ? ' app' : ' apps'), countGames = n => n + (n === 1 ? ' game' : ' games'); // emulators only have games
function when(ms) {
  if (!ms) return '';
  const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(ms).toLocaleDateString();
}
const played = g => { const m = Math.round(g.minutes); return !m ? 'No play time recorded yet' : m < 60 ? `${m} ${m === 1 ? 'minute' : 'minutes'} played` : `${(g.minutes / 60).toFixed(1).replace(/\.0$/, '')} ${g.minutes === 60 ? 'hour' : 'hours'} played`; };
const info = g => g.source + (g.last ? `, last started ${when(g.last)}` : '');

// Which pictures make up a game's icon. Logos stay off icons: they show at the top of the screen and on the game's page.
function artLayers(g) {
  const a = g.art, bg = a.box || a.cover || a.header || a.hero || null, banner = !!bg && bg === a.header;
  return { bg, banner, top: banner ? a.header : bg ? null : a.icon || null, kind: banner ? 'whole' : 'icon' };
}
function face(g) {
  const l = artLayers(g), pic = (src, cls) => h('img', { src, className: cls, alt: '', draggable: false });
  const f = h('span', { className: 'face' + (g.installed ? '' : ' missing') }, l.bg ? pic(l.bg, l.banner ? 'bg soft' : 'bg') : null, l.top ? pic(l.top, l.kind) : null,
    l.bg || l.top ? null : h('span', { className: 'word' }, g.name));
  if (l.bg?.startsWith('https:')) f.firstChild.onerror = e => e.target.replaceWith(h('span', { className: 'word' }, g.name)); // Steam has no picture for it
  return f;
}

// A game that is downloading or updating is gray, with its colors rising from the bottom as it goes
const loadOf = g => (S.downloads || []).find(d => d.id === g.id);
const fillOf = d => Math.max(0, d.percent) + '%';
function fillFace(g) {
  const d = loadOf(g); if (!d) return [face(g)];
  const gray = face({ ...g, installed: false }), color = face({ ...g, installed: true }); color.classList.add('rising'); color.style.setProperty('--fill', fillOf(d)); return [gray, color];
}
function updateFills() {
  const now = new Set((S.downloads || []).map(d => d.id)), shown = [...document.querySelectorAll('#grid .rising, #fgrid .rising')].map(e => e.parentElement);
  const games = [...document.querySelectorAll('#grid .tile, #fgrid .tile')].filter(e => now.has(e.dataset.k));
  if (shown.length !== games.length || games.some(e => !shown.includes(e))) { if (!drag) { render(); if (layers.at(-1)?.folder) drawLayer(); } return; } // one started or finished
  for (const e of shown) { const d = S.downloads.find(x => x.id === e.dataset.k); if (d) e.querySelector('.rising').style.setProperty('--fill', fillOf(d)); }
}
// An open window: its preview, with its icon and title along the bottom
function winTile(w, i) {
  const icon = byId(w.game)?.art.icon || w.icon, b = h('button', { className: 'tile win', tabIndex: -1, ariaLabel: w.name, data: { f: '', k: w.id, i }, onclick: () => { Sound.play('ok'); send('switchTo', { id: w.id.slice(4) }); } },
    h('span', { className: 'face' }, w.shot ? h('img', { src: w.shot, className: 'shot', alt: '', draggable: false }) : icon ? h('img', { src: icon, className: 'icon', alt: '', draggable: false }) : null, h('span', { className: 'wname' }, icon ? h('img', { src: icon, alt: '', draggable: false }) : null, h('span', {}, w.name))), h('span', { className: 'wx', title: 'Close', onclick: e => { e.stopPropagation(); closeWindow(w.id); } }, '✕')); return b;
}
function closeWindow(id) { Sound.play('back'); send('closeWindow', { id: id.slice(4) }); }
function windowsMessage(list) {
  const same = OPEN.length === list.length && list.every((w, i) => w.id === OPEN[i].id && w.name === OPEN[i].name && !w.shot === !OPEN[i].shot && w.game === OPEN[i].game), was = OPEN;
  // They keep their places, and new ones go at the end
  const old = new Map(was.map((w, i) => [w.id, i])); OPEN = [...list].sort((a, b) => (old.get(a.id) ?? 1e6) - (old.get(b.id) ?? 1e6)); if (drag) return;
  if (cur?.startsWith('win:') && !OPEN.some(w => w.id === cur)) cur = OPEN[Math.min(old.get(cur) ?? 0, OPEN.length - 1)]?.id || null; // on to the next one after closing
  if (!same) { if (tab === 'open' || OPEN.length !== was.length) { render(); describe(); } return; }
  if (tab === 'open' && !QUERY) for (const w of OPEN) { const img = document.querySelector(`#grid [data-k="${w.id}"] .shot`); if (img && w.shot && !img.src.endsWith(w.shot)) { const next = new Image(); next.onload = () => { img.src = w.shot; }; next.src = w.shot; } } // swaps once ready, so it never flashes
}
// Previews are only taken while they can be seen
function watchWindows() { if (ROLE !== 'main') return; const on = tab === 'open' && view === 'home' && !QUERY && !layers.length; if (on !== watching) { watching = on; send('previews', { on }); } }
function tile(g, i) {
  if (g.id.startsWith('win:')) return winTile(g, i); if (g.widget) return widgetTile(g, i);
  const b = h('button', { className: 'tile' + (g.id === '+' ? ' add' : '') + (drag?.id === g.id ? ' held' : ''), tabIndex: -1, data: { f: '', k: g.id, i } });
  b.setAttribute('aria-label', g.id === '+' ? 'Add apps' : g.name);
  if (g.id === '+') b.append(h('span', { className: 'face' }, '+'));
  else if (g.folder) b.append(h('span', { className: 'face folder' }, g.games.slice(0, 4).map(x => h('span', { className: 'mini' }, face(x)))));
  else b.append(...fillFace(g), ...(g.update && !loadOf(g) || needsUpdate(progFor(g.id)) ? [h('span', { className: 'updot', title: 'Needs an update' })] : []), ...(g.fav ? [h('span', { className: 'heart' }, '♥')] : []));
  b.onclick = () => g.id === '+' ? openAdd() : g.folder ? openFolder(g.id) : openGame(g.id);
  return b;
}

// ---------- drawing the home screen ----------
// Groups that don't fit are scrolled to with the wheel, or by moving onto them
let shownTab = null;
function tabEdges() { const t = $('#tabs'), most = t.scrollWidth - t.clientWidth; t.classList.toggle('more-l', t.scrollLeft > 1); t.classList.toggle('more-r', t.scrollLeft < most - 1); return most > 1; }
// Opened Apps shows fewer, wider tiles so the previews are big enough to see
function sizeGrid() {
  const wide = tab === 'open' && !QUERY, base = SIZES[S.settings.perPage] ? S.settings.perPage : 14, [c, rows] = wide ? [4, 2] : SIZES[base]; PER = wide ? 8 : base; COLS = c;
  const st = document.body.style; st.setProperty('--cols', c); st.setProperty('--rows', rows); document.body.classList.toggle('wide', wide); watchWindows();
}
function render(slide) {
  document.body.dataset.view = view; placeClock();
  const list = tabs(); if (!list.some(t => t.id === tab)) { tab = list.some(t => t.id === 'all') ? 'all' : list[0].id; page = 0; }
  sizeGrid(); page = Math.max(0, Math.min(page, pages() - 1));
  const tabsAt = $('#tabs').scrollLeft;
  $('#tabs').replaceChildren(...list.map(t => h('button', { className: 'tab' + (t.id === tab && !QUERY ? ' on' : '') + (drag?.id === 'tab:' + t.id ? ' held' : ''), tabIndex: -1, data: { f: '', k: 'tab:' + t.id }, onclick: () => goTab(t.id) }, t.name, h('small', {}, t.games.length))));
  $('#tabs').scrollLeft = tabsAt;
  if (shownTab !== tab) { shownTab = tab; $('#tabs .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  tabEdges();
  const grid = $('#grid'), all = pack(entries()), sheet_ = all.pages[page], here = sheet_.items;
  const cells = here.map((o, i) => { const b = tile(o.g, i); sitAt(b, o); return b; });
  if (loaded) sheet_.used.forEach((full, i) => { if (!full) { const e = h('span', { className: 'slot' }); sitAt(e, { x: i % COLS, y: Math.floor(i / COLS) }); cells.push(e); } });
  if (loaded && !here.length) cells.splice(0, cells.length, h('p', { className: 'empty' }, QUERY ? `Nothing here matches “${QUERY.trim()}”.` : tab === 'open' ? 'Nothing else is open right now.' : tab !== 'missing' ? 'No apps in this group yet. Open one and choose Groups to add it.' : S.steamKey ? 'Everything you own is installed.' : 'Connect your Steam library in Settings to see the games you own.'));
  grid.replaceChildren(...cells); dressWidgets();
  grid.className = ''; if (slide) { void grid.offsetWidth; grid.className = slide; }
  $('#prev').classList.toggle('off', page === 0); $('#next').classList.toggle('off', page >= all.pages.length - 1 && !(isWidget(drag?.id) && here.some(o => o.g.id !== drag.id && o.g.id !== '+')));
  $('#dots').replaceChildren(...(all.pages.length > 1 ? Array.from({ length: all.pages.length }, (_, i) => h('i', { className: i === page ? 'on' : '' })) : []));
  if (!layers.length) focusKey(cur);
  hints();
}
function describe() {
  if (ROLE === 'top') { Plaza.set(SEL ? [SEL] : [], 0, false); $('#gname').textContent = SEL?.name || ''; $('#ginfo').textContent = SEL ? info(SEL) : ''; return; }
  if (CHOOSE) { Plaza.set([CHOOSE], 0, false); tellTop(CHOOSE); $('#gname').textContent = ''; $('#ginfo').textContent = ''; return; }
  let g;
  const none = idle && !layers.length;
  if (view === 'plaza') { const l = plazaGames(); plazaSel = Math.min(plazaSel, Math.max(0, l.length - 1)); Plaza.set(l, none ? -1 : plazaSel, true); g = none ? null : l[plazaSel]; tellTop(g); }
  else { const w = !none && OPEN.find(w => w.id === cur), of = w && byId(w.game); const mine = !none && widgetOf(cur), fold = !none && cur?.startsWith('fld:') ? folderOf(cur) : null, sign = (id, label) => ({ id, name: '', label, art: {} }); // a folder's or picture's name stands where a logo would
    g = none ? null : mine ? (mine.kind === 'jump' ? lastPlayed() || null : mine.name ? sign(mine.id, mine.name) : null) : fold ? sign(fold.id, fold.name) : w ? { id: w.id, name: w.name, source: w.source, art: of?.art || { icon: w.icon }, fav: false, count: 0, last: 0 } : byId(cur); Plaza.set(g && !document.body.classList.contains('dual') ? [g] : [], 0, false); tellTop(g); }
  const f = !none && view === 'home' && cur?.startsWith('fld:') ? folderOf(cur) : null; if (f) g = null;
  syncHints();
  const wid = !none && view === 'home' && widgetOf(cur);
  $('#gname').textContent = wid ? (wid.kind === 'jump' && g ? g.name : wid.name || widgetName(wid)) : f ? f.name : g ? g.name : !none && cur === '+' ? 'Add apps' : '';
  $('#ginfo').textContent = wid ? (wid.kind === 'jump' && g ? info(g) : wid.name ? widgetName(wid) : 'Widget') : f ? count(f.games.length) : g ? info(g) : !none && cur === '+' ? 'Bring in a PC app or an emulator' : '';
}

// ---------- focus ----------
const root = () => layers.length ? $('#overlay .select:has(.menu)') || $('#overlay') : $('#deck');
const tiles = () => [...$('#grid').querySelectorAll('[data-f]')];
const items = () => layers.length ? [...(document.fullscreenElement || root()).querySelectorAll('[data-f]')].filter(e => e.offsetParent) : [...tiles(), ...document.querySelectorAll('#tabs .tab'), $('#find')];
const focused = () => root().querySelector('.focus');
function setFocus(el, quiet) {
  if (!el) return;
  stopLeaving(); const was = idle; idle = false;
  const old = focused(); if (old !== el) { old?.classList.remove('focus'); el.classList.add('focus'); if (!quiet) Sound.play('move', (+el.dataset.i || 0) % COLS); }
  if (layers.length) { layers.at(-1).focus = el.dataset.k; el.scrollIntoView({ block: 'nearest' }); const inp = el.querySelector('input'); if (inp && device !== 'touch' && (quiet || !document.body.classList.contains('mouse'))) inp.focus(); else if (el.isContentEditable) { if (quiet || !document.body.classList.contains('mouse')) el.focus(); } else if (!inp && !(document.body.classList.contains('mouse') && !quiet && document.activeElement?.closest?.('.find,.writing'))) document.activeElement?.blur?.(); } // the mouse passing over results doesn't interrupt a search
  else {
    cur = el.dataset.k; describe();
    if (el.classList.contains('tab') && !document.body.classList.contains('mouse')) el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    if (el.id === 'find') { if (quiet || !document.body.classList.contains('mouse')) el.querySelector('input').focus(); }
    else if (!document.body.classList.contains('mouse')) $('#find input').blur(); // hovering a game doesn't interrupt typing
  }
  if (was) hints();
}
// The mouse left everything. A short wait keeps the scene steady while crossing the gap between two games.
function stopLeaving() { clearTimeout(leaving); leaving = 0; }
function leave() {
  if (drag || idle || leaving || document.activeElement?.tagName === 'INPUT') return;
  leaving = setTimeout(() => { leaving = 0; idle = true; plazaHover = -1; focused()?.classList.remove('focus'); describe(); hints(); }, 120);
}
// A key or controller press brings the outline back. Returns true if that was all the press should do.
function wake(a) {
  stopLeaving(); if (!idle || booting || starting) return false;
  idle = false; focusKey(layers.length ? layers.at(-1).focus : cur); if (view === 'plaza') describe(); hints();
  return ['left', 'right', 'up', 'down', 'ok', 'fav'].includes(a);
}
function focusKey(k) { if (idle) { if (!layers.length) describe(); return; } const all = items(); setFocus(all.find(e => e.dataset.k === k) || all[0], true); if (!all.length && !layers.length) describe(); }
function nearest(dir) {
  const from = focused(); if (!from) return items()[0];
  const a = from.getBoundingClientRect(), horiz = dir === 'left' || dir === 'right', sign = dir === 'right' || dir === 'down' ? 1 : -1;
  let best, score = Infinity;
  for (const e of items()) {
    if (e === from) continue;
    const b = e.getBoundingClientRect();
    const main = horiz ? (b.left + b.width / 2 - a.left - a.width / 2) * sign : (b.top + b.height / 2 - a.top - a.height / 2) * sign;
    const gap = horiz ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    if (main < 6 || (horiz && gap > 0)) continue;
    const off = horiz ? Math.abs(b.top - a.top) : Math.abs(b.left - a.left);
    const sc = main + gap * 3 + off * .3; if (sc < score) { score = sc; best = e; }
  }
  return best;
}
function goPage(d, col) {
  const p = page + d; if (p < 0 || p >= pages()) return;
  const row = col ?? 0; page = p; cur = null; Sound.play('page'); render(d > 0 ? 'slide-r' : 'slide-l');
  if (idle) return;
  // The same row, at the side it came in from
  const all = tiles(), level = all.filter(e => +e.dataset.y <= row && +e.dataset.y + +e.dataset.h > row), near = (level.length ? level : all).sort((a, b) => (a.dataset.x - b.dataset.x) * d); setFocus(near[0], true);
}
// ---------- hiding groups ----------
function hideGroup(id, hide = true) {
  const all = tabs(true), t = all.find(t => t.id === id), l = hiddenTabs().filter(k => k !== id && all.some(t => t.id === k)); if (!t) return; if (hide && l.length >= all.length - 1) return toast('Keep at least one group showing', true);
  if (hide) l.push(id); S.settings.hiddenGroups = l; setting('hiddenGroups', l); if (cur === 'tab:' + id) cur = null; if (tab === id && hide) page = 0; Sound.play('ok'); render(); describe(); return true;
}
function tabMenu(id) { const t = tabs(true).find(t => t.id === id), own = id.startsWith('grp:') && S.groups.find(g => 'grp:' + g.id === id); if (!t) return; sheet(t.name, () => [item('tm-open', 'Open', does(() => goTab(id))), item('tm-hide', 'Hide group', does(() => { if (hideGroup(id)) toast(`${t.name} is hidden. Bring it back in Settings, under Library`); })), own ? item('tm-edit', 'Edit group', does(() => editGroup(own))) : null], 'tm-open'); }
function openGroupList() { push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Show or hide groups'), h('p', { className: 'note' }, 'Hiding a group only takes it off the main menu. Everything in it stays, and you can still find it in All and by searching.'), h('div', { className: 'connlist' }, tabs(true).map(t => item('hg-' + t.id, t.name, () => { hideGroup(t.id, !hiddenTabs().includes(t.id)); drawLayer(); }, 'conn', hiddenTabs().includes(t.id) ? 'Hidden' : 'Showing'))))), null); }
function goTab(id) { if (QUERY) { $('#find input').value = ''; $('#find input').blur(); QUERY = ''; if (id === tab) { page = 0; Sound.play('page'); return render(); } } if (id === tab) return; const l = tabs(), d = l.findIndex(t => t.id === id) - l.findIndex(t => t.id === tab); tab = id; page = 0; cur = cur?.startsWith('tab:') ? 'tab:' + id : null; Sound.play('page'); render(d > 0 ? 'slide-r' : 'slide-l'); }

// ---------- input: every device ends up here ----------
function act(a) {
  if (SAVER) return saverKey(a);
  if (booting) { endBoot(); return; }
  if (drag) return dragAct(a);
  if (starting) { if (a === 'back') stopStarting(); return; }
  if (a === 'dockUp') return docked && !iconRow ? null : setDock(true, true);
  if (a === 'dockDown') return docked ? setDock(false) : null;
  if (docked && a !== 'quit') { if (a === 'ok') dockItems()[dockAt]?.click(); else if (a === 'left' || a === 'right') pickDock(dockAt + (a === 'right' ? 1 : -1)); else if (a !== 'up') setDock(false); return; }
  if (['left', 'right', 'up', 'down'].includes(a)) return move(a);
  if (a === 'quit') return askQuit();
  if (a === 'menu') return layers.length ? back() : openSettings();
  if (a === 'back') return layers.length ? back() : view === 'plaza' ? swap() : null;
  if (idle && (a === 'ok' || a === 'fav')) return;
  if (a === 'ok') { if (!layers.length && view === 'plaza') { const g = plazaGames()[plazaSel]; if (g) openGame(g.id); return; } focused()?.click(); return; }
  if (a === 'fav' && layers.at(-1)?.extra) return layers.at(-1).extra();
  if (layers.length) return;
  if (a === 'swap') return swap();
  if (a === 'fav' && view === 'home' && cur?.startsWith('win:')) return closeWindow(cur);
  if (a === 'fav' && view === 'home' && isWidget(cur)) return deleteWidget(cur);
  if (a === 'fav' && view === 'home' && cur?.startsWith('tab:')) return tabMenu(cur.slice(4));
  if (a === 'fav') { const id = view === 'plaza' ? plazaGames()[plazaSel]?.id : cur; if (byId(id)) { Sound.play('fav'); send('fav', { id }); } return; }
  if (view === 'plaza') return;
  if (a === 'tabL' || a === 'tabR') { const l = tabs(), i = l.findIndex(t => t.id === tab); goTab(l[(i + (a === 'tabR' ? 1 : -1) + l.length) % l.length].id); }
  if (a === 'pageL') goPage(-1); if (a === 'pageR') goPage(1);
}
function move(dir) {
  if (dir === 'up' && !layers.length && (view === 'plaza' || focused()?.matches('.tab'))) return device === 'pad' ? setIcons() : setDock(true, true); // controllers open the taskbar with the right stick, and this goes to the icons beside the clock
  if (layers.length && pickInView(dir)) return;
  if (!layers.length && view === 'plaza') { const n = plazaGames().length, to = plazaSel + (dir === 'left' ? -1 : dir === 'right' ? 1 : 0); if (to !== plazaSel && to >= 0 && to < n) { plazaSel = to; Sound.play('move', to); describe(); } return; }
  if (layers.at(-1)?.grab?.(dir)) return;
  if ((layers.at(-1)?.maker || layers.at(-1)?.widget || layers.at(-1)?.sliders) && nudge(dir)) return;
  if (focused()?.matches('.bgseek') && (dir === 'left' || dir === 'right')) { Sound.seek(Sound.place() + (dir === 'right' ? 5 : -5)); return paintSongs(); }
  if (focused()?.matches('.pseek') && (dir === 'left' || dir === 'right')) return seekBy(dir === 'right' ? 5 : -5);
  const next = nearest(dir); if (next) return setFocus(next); if (dir === 'up' && !layers.length && device === 'pad') return setIcons();
  if (!layers.length && focused()?.matches('.tile') && (dir === 'left' || dir === 'right')) goPage(dir === 'right' ? 1 : -1, +focused()?.dataset.y || 0);
}
function swap() { if (ROLE !== 'main') return; view = view === 'home' ? 'plaza' : 'home'; plazaSel = 0; plazaHover = -1; Sound.play('swap'); render(); describe(); }

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'ok', ' ': 'ok', Escape: 'back', Backspace: 'back', f: 'fav', p: 'swap', Tab: 'swap', s: 'menu', q: 'tabL', e: 'tabR', PageUp: 'pageL', PageDown: 'pageR' };
addEventListener('keydown', e => {
  if (e.key === 'F11') { e.preventDefault(); return send('setting', { key: 'fullscreen', value: !S.settings.fullscreen }); }
  if (!layers.length && !booting && !starting && !drag && document.activeElement === $('#find input')) {
    if (e.key === 'Escape') { e.preventDefault(); return clearSearch(); }
    if (e.key === 'Enter' && QUERY) { e.preventDefault(); useDevice('keys'); document.body.classList.remove('mouse'); idle = false; return setFocus(tiles()[0]); } // on to the matches
  }
  if (e.key === 'Escape' && QUERY && !layers.length && !drag && !docked) { e.preventDefault(); return clearSearch(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'q') { e.preventDefault(); if (!e.repeat) { padSave(); act('quit'); } return; }
  // Writing something longer: every key belongs to the text, except Esc
  if (document.activeElement?.tagName === 'TEXTAREA' || document.activeElement?.isContentEditable) { if (e.key === 'Escape') { e.preventDefault(); if (document.activeElement.isContentEditable) act('back'); else document.activeElement.blur(); } return; }
  const typing = document.activeElement?.tagName === 'INPUT';
  if (typing && !['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'].includes(e.key)) return;
  if (e.ctrlKey || e.altKey) return;
  if (typing && e.key === 'Enter' && layers.at(-1)?.enter) { e.preventDefault(); if (!e.repeat) layers.at(-1).enter(); return; }
  // On an open window the X key closes it, and F has nothing to do
  if (!typing && !layers.length && view === 'home' && (cur?.startsWith('win:') || isWidget(cur)) && ['x', 'f'].includes(e.key.toLowerCase())) { e.preventDefault(); if (e.key.toLowerCase() === 'x' && !e.repeat && !idle && !docked && !drag) { useDevice('keys'); isWidget(cur) ? deleteWidget(cur) : closeWindow(cur); } return; }
  const a = typing && (e.key === 'Tab' || e.key === 'Enter') ? 'down' : KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (!a) return;
  e.preventDefault(); useDevice('keys'); document.body.classList.remove('mouse');
  if (!e.repeat && wake(a)) return;
  if (e.key === 'Escape' && !drag && !docked && !layers.length && !booting && !starting) return e.repeat ? null : act('swap');
  if (e.repeat && !['left', 'right', 'up', 'down'].includes(a)) return;
  act(a);
});
addEventListener('mousemove', e => {
  if (e.isTrusted && performance.now() - touchAt < 900) return; // made up by the browser after a tap
  if (!e.movementX && !e.movementY) return; // ignore moves caused by the page shifting under a still mouse
  useDevice('keys'); document.body.style.cursor = ''; document.body.classList.add('mouse');
  if (booting || starting) return;
  if (Plaza.holding() || dockDrag?.on || iconDrag?.on || playerDrag?.on || seeking) return; // carrying a critter, a taskbar icon or the player
  if (!drag) dockMouse(e.clientY);
  if (drag) { if (drag.mouse) dragMouse(e.clientX, e.clientY); return; }
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) { startDrag(press); return; }
  const t = e.target.closest?.('[data-f]'); if (t && root().contains(t)) { stopLeaving(); if (t !== focused()) setFocus(t); return; }
  if (!layers.length && e.target.id === 'sea' && Plaza.touch(e.clientX, e.clientY)) return stopLeaving(); // a critter in front keeps the game as it is
  const i = view === 'plaza' && !layers.length && e.target.id === 'sea' ? Plaza.hit(e.clientX, e.clientY) : -1;
  if (i >= 0) hoverPlaza(i); else leave();
});
addEventListener('mousedown', e => { if (e.isTrusted && performance.now() - touchAt < 900 && !booting) return; if (booting) endBoot(); else if (e.button === 0) pressTile(e); else if (e.button === 2 && !layers.length && e.target.closest('#player')) playerMenu(); else if (e.button === 2 && !layers.length && e.target.closest('#tabs .tab')) tabMenu(e.target.closest('.tab').dataset.k.slice(4)); else if (e.button === 2 && !layers.length && e.target.closest('.widget')) widgetMenu(e.target.closest('.widget').dataset.k); else if (e.button === 2 && !layers.length && iconAt(e.target)) askHide(iconAt(e.target)); else if (e.button === 2 && layers.at(-1)?.context?.(e)) return; else if (e.button === 2 || e.button === 3) act('back'); });
let plazaHover = -1;
document.documentElement.addEventListener('mouseleave', e => { leave(); if (e.clientY <= 2) dockMouse(0); });
function hoverPlaza(i) {
  stopLeaving(); if (i === plazaHover) return;
  plazaHover = i; const was = idle; idle = false;
  Sound.play('move', i);
  if (i === plazaSel && !was) Plaza.jiggle(i); else { plazaSel = i; describe(); }
  if (was) hints();
}
let wheelAt = 0;
addEventListener('wheel', e => { if (drag || layers.length || booting || view === 'plaza') return; if (e.target.closest?.('#tabs') && tabEdges()) { $('#tabs').scrollLeft += e.deltaY || e.deltaX; return; } if (performance.now() - wheelAt < 220) return; wheelAt = performance.now(); goPage(e.deltaY > 0 ? 1 : -1); });
$('#prev').onclick = () => goPage(-1); $('#next').onclick = () => goPage(1);
$('#sea').onclick = e => { if (Plaza.took()) return; const i = view === 'plaza' ? Plaza.hit(e.clientX, e.clientY) : -1; if (i < 0) return; if (e.pointerType === 'touch') { idle = false; plazaSel = i; describe(); openGame(plazaGames()[i].id); } else if (i === plazaSel) act('ok'); else { plazaSel = i; Sound.play('move', i); describe(); } };

const PAD = ['ok', 'back', 'fav', 'swap', 'tabL', 'tabR', 'pageL', 'pageR', 'quit', 'menu', , , 'up', 'down', 'left', 'right'];
let okDown = 0; // when A went down on a game: a tap opens it, a hold picks it up
let held = {}, padName = null;
function pollPads() {
  if (ROLE !== 'main') return;
  const pads = [...navigator.getGamepads()].filter(Boolean), now = performance.now(), down = {}; if (layers.at(-1)?.padtest) return padTest(pads, now);
  for (const p of pads) {
    p.buttons.forEach((b, i) => { if (b.pressed && PAD[i]) down[PAD[i]] = 1; });
    const [x, y] = p.axes; if (Math.hypot(x, y) > .55) down[Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up')] = 1;
  }
  for (const p of pads) if (p.mapping === 'standard' && Math.abs(p.axes[2]) > .55 && Math.abs(p.axes[2]) > Math.abs(p.axes[3])) down[p.axes[2] > 0 ? 'pageR' : 'pageL'] = 1; // right stick turns pages
  const stuck = layers.length ? stickScroll(pads, now) : (stickAt = 0); // in a menu the right stick scrolls
  for (const p of pads) if (!stuck && !layers.length && p.mapping === 'standard' && Math.abs(p.axes[3]) > .55 && Math.abs(p.axes[3]) > Math.abs(p.axes[2])) down[p.axes[3] < 0 ? 'dockUp' : 'dockDown'] = 1; // and opens the top menu
  for (const a in down) {
    const dir = ['left', 'right', 'up', 'down'].includes(a);
    if (!held[a]) { held[a] = now + 360; if (active) { useDevice('pad'); document.body.classList.remove('mouse'); padPress(a, now); } }
    else if (dir && now > held[a]) { held[a] = now + 105; if (active) act(a); }
  }
  if (okDown && down.ok && now - okDown > 400) startDrag({ id: cur });
  if (!down.ok) { if (drag && !drag.mouse) drop(); else if (okDown && active) act('ok'); okDown = 0; }
  for (const a in held) if (!down[a]) delete held[a];
  const name = pads.map(p => p.index + p.id).join('|'); if (name !== padName && !early) { padName = name; showPads(); send('gamepads'); }
}
setInterval(pollPads, 16);
// The part of the open menu that scrolls: the one around what's picked, or else the first
let stickAt = 0, stickMoved = false;
function scroller() {
  const top = $('#overlay').lastElementChild, can = e => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY); if (!top || $('#overlay').hidden) return null;
  for (let e = focused(); e && e !== $('#overlay'); e = e.parentElement) if (can(e)) return e; return [top, ...top.querySelectorAll('.scroll,.menu,textarea,[contenteditable],div')].find(can) || null;
}
function stickScroll(pads, now) {
  let y = 0; for (const p of pads) if (p.mapping === 'standard' && Math.abs(p.axes[3]) > .2 && Math.abs(p.axes[3]) > Math.abs(p.axes[2]) && Math.abs(p.axes[3]) > Math.abs(y)) y = p.axes[3];
  const dt = Math.min(.05, (now - stickAt) / 1000); stickAt = now; if (!y || !active) return false; const s = scroller(); if (!s) return false;
  s.stick = (Math.abs((s.stick ?? -9) - s.scrollTop) < 2 ? s.stick : s.scrollTop) + Math.sign(y) * ((Math.abs(y) - .2) / .8) ** 1.6 * innerHeight * 2.4 * dt; s.stick = Math.max(0, Math.min(s.scrollHeight - s.clientHeight, s.stick)); s.scrollTop = s.stick;
  stickMoved = true; stirred(); useDevice('pad'); document.body.classList.remove('mouse'); return true;
}
// After scrolling away from what was picked, moving picks something that's on screen
function pickInView(dir) {
  if (!stickMoved) return false; stickMoved = false; const s = scroller(), f = focused(); if (!s) return false; const b = s.getBoundingClientRect(), seen = e => { const r = e.getBoundingClientRect(); return r.bottom > b.top + 8 && r.top < b.bottom - 8; }; if (f && (!s.contains(f) || seen(f))) return false;
  const l = [...s.querySelectorAll('[data-f]')].filter(e => { const r = e.getBoundingClientRect(); return e.offsetParent && r.top >= b.top - 2 && r.bottom <= b.bottom + 2; }); if (!l.length) return false; setFocus(dir === 'up' ? l.at(-1) : l[0]); return true;
}
function padPress(a, now) {
  stirred(); if (SAVER) return saverKey(a);
  if (wake(a)) return;
  if (a === 'ok' && !drag && !layers.length && view === 'home' && !booting && !starting && !idle && canMove(cur)) { okDown = now; return; }
  if (okDown && ['left', 'right', 'up', 'down'].includes(a)) startDrag({ id: cur });
  act(a);
}

// ---------- press and hold to move games, folders and groups ----------
let press = null, dropped = 0; // press: mouse button is down on something, not yet picked up
const canMove = k => !!k && k !== '+' && k !== 'find' && !(QUERY && !k.startsWith('tab:')) && (!layers.length || (!!layers.at(-1).folder && !!byId(k)));
const layout = () => JSON.stringify([S.orders[tab] || null, S.folders[tab] || [], S.tabs]);
function pressTile(e) {
  const el = e.target.closest('.wx,[data-p],.pseek') ? null : e.target.closest('.tile,.tab'); if (!el || drag || starting || !root().contains(el) || !canMove(el.dataset.k)) return;
  const p = press = { id: el.dataset.k, x: e.clientX, y: e.clientY, mouse: true };
  p.timer = setTimeout(() => { if (press === p) startDrag(p); }, 350);
}
function startDrag(p) {
  clearTimeout(p.timer); press = null; okDown = 0; stopLeaving();
  const el = items().find(e => e.dataset.k === p.id); if (!el) return;
  setFocus(el, true); Sound.play('ok');
  const isTab = p.id.startsWith('tab:'), fld = layers.at(-1)?.folder || null;
  drag = { id: p.id, mouse: !!p.mouse, isTab, fld, before: layout(), was: widgetOf(p.id)?.page || 0, ids: isTab ? tabs().map(t => 'tab:' + t.id) : (fld ? folderOf(fld).games : curTab().cells).map(g => g.id) };
  if (isWidget(p.id)) $('#next').classList.remove('off');
  el.classList.add('held'); document.body.classList.add(p.mouse ? 'dragging' : 'lifting');
  if (p.mouse) {
    const r = el.getBoundingClientRect(), w = el.offsetWidth, g = drag.ghost = el.cloneNode(true);
    g.className = (isTab ? el.className.replace(/held|focus/g, '') : el.classList.contains('win') ? 'tile win' : isWidget(p.id) ? el.className.replace(/held|focus/g, '') : 'tile') + ' focus ghost'; g.removeAttribute('data-f');
    g.style.cssText = `--t:${isWidget(p.id) ? $('#grid').offsetHeight / (PER / COLS) * .9 : w}px;width:${w}px;height:${el.offsetHeight}px`;
    drag.dx = p.x - (r.left + r.width / 2); drag.dy = p.y - (r.top + r.height / 2);
    document.body.append(g); dragMouse(p.x, p.y);
  }
  hints();
}
// The grid being rearranged: the open folder's, or the page of the group behind it
const board = () => drag.fld ? { el: $('#fgrid'), cols: FCOLS, rows: Math.ceil(drag.ids.length / FCOLS), first: 0 } : { el: $('#grid'), cols: COLS, rows: PER / COLS, first: Math.max(0, drag.ids.indexOf(pack(entries()).pages[page]?.items[0]?.g.id)) };
function dragMouse(x, y) {
  drag.ghost.style.left = x - drag.dx + 'px'; drag.ghost.style.top = y - drag.dy + 'px';
  if (drag.isTab) {
    const left = $('#deck').getBoundingClientRect().left - $('#tabs').scrollLeft;
    return moveTab([...document.querySelectorAll('#tabs .tab:not(.held)')].filter(e => left + e.offsetLeft + e.offsetWidth / 2 < x).length);
  }
  if (drag.fld) { const r = $('#overlay .panel').getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) pullOut(); }
  // Resting on a page arrow turns the page
  const arrow = !drag.fld && document.elementFromPoint(x, y)?.closest('.pager'), dir = arrow ? (arrow.id === 'next' ? 1 : -1) : 0;
  if (dir !== (drag.dir || 0)) { clearInterval(drag.turn); drag.dir = dir; if (dir) drag.turn = setInterval(() => dragPage(dir), 600); }
  const b = board(), g = b.el.getBoundingClientRect();
  if (x < g.left || x >= g.right || y < g.top || y >= g.bottom) return aim(null);
  const cx = (x - g.left) / g.width * b.cols, cy = (y - g.top) / g.height * b.rows, fx = cx % 1, fy = cy % 1;
  let at = b.first + Math.floor(cy) * b.cols + Math.floor(cx), fits = true;
  if (!drag.fld) { const X = Math.floor(cx), Y = Math.floor(cy), over = pack(entries()).pages[page].items.find(o => X >= o.x && X < o.x + o.w && Y >= o.y && Y < o.y + o.h); at = over ? drag.ids.indexOf(over.g.id) : -1; fits = !isWidget(over?.g.id); if (at < 0) at = drag.ids.length; } // tiles can be bigger than one space
  const i = Math.min(at, drag.ids.length - 1);
  // The middle of another game makes a folder; its edges move it aside
  const middle = !drag.fld && fits && byId(drag.id) && at === i && fx > .24 && fx < .76 && fy > .2 && fy < .8;
  aim(drag.ids[i] === drag.id ? null : i, middle);
}
function aim(i, middle) {
  const zone = i === null ? null : drag.ids[i] + (middle ? ' in' : ' by'); if (zone === drag.zone) return;
  clearTimeout(drag.wait); drag.zone = zone; drag.goal = i; drag.into = null;
  $('.tile.merge')?.classList.remove('merge'); drag.ghost.classList.remove('small');
  if (i === null) return;
  drag.wait = setTimeout(() => {
    if (!middle) { drag.goal = null; moveTo(i); return; }
    drag.into = drag.ids[i]; $(`#grid .tile[data-k="${CSS.escape(drag.into)}"]`)?.classList.add('merge'); drag.ghost.classList.add('small'); Sound.play('fav');
  }, middle ? 420 : 170);
}
// Puts elements in a new order, each sliding from where it was
function slide(box, sel, keys) {
  const els = new Map([...box.querySelectorAll(sel)].map(e => [e.dataset.k, e])), was = new Map([...els].map(([k, e]) => [k, [e.offsetLeft, e.offsetTop]]));
  [...keys].reverse().forEach(k => els.get(k) && box.prepend(els.get(k)));
  [...box.querySelectorAll(sel)].forEach((e, n) => {
    e.dataset.i = n; const [x, y] = was.get(e.dataset.k), dx = x - e.offsetLeft, dy = y - e.offsetTop;
    if (dx || dy) e.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' });
  });
}
// The same for the grid, where bigger tiles can push others anywhere, even onto another page
function slideGrid() {
  const now = pack(entries()).pages[page], els = new Map(tiles().map(e => [e.dataset.k, e])); if (now.items.length !== els.size || now.items.some(o => !els.has(o.g.id))) return render();
  const was = new Map([...els].map(([k, e]) => [k, [e.offsetLeft, e.offsetTop]])); now.items.forEach((o, n) => { const e = els.get(o.g.id); sitAt(e, o); e.dataset.i = n; }); const slots = [...$('#grid').querySelectorAll('.slot')]; now.used.forEach((full, i) => { if (!full && slots.length) sitAt(slots.shift(), { x: i % COLS, y: Math.floor(i / COLS) }); });
  els.forEach((e, k) => { const [x, y] = was.get(k), dx = x - e.offsetLeft, dy = y - e.offsetTop; if (dx || dy) e.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' }); });
}
function reorder(i) { const ids = drag.ids, from = ids.indexOf(drag.id); i = Math.max(0, Math.min(ids.length - 1, i)); if (i === from) return -1; ids.splice(from, 1); ids.splice(i, 0, drag.id); return i; }
function moveTab(i) {
  i = reorder(i); if (i < 0) return;
  S.tabs = keepMissing(S.tabs, drag.ids.map(k => k.slice(4))); Sound.play('move', i % 7); slide($('#tabs'), '.tab', drag.ids);
  $('#tabs .held')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
function moveTo(i) {
  const w = widgetOf(drag.id); if (w) w.page = page; i = reorder(i); if (i < 0) return; Sound.play('move', i % COLS);
  if (drag.fld) { const f = rawFolder(drag.fld); f.games = keepMissing(f.games, drag.ids); return slide($('#fgrid'), '.tile', drag.ids); }
  S.orders[tab] = keepMissing(S.orders[tab], drag.ids);
  const p = pack(entries()).at.get(drag.id).p; if (p !== page) { const d = p > page; page = p; cur = drag.id; render(d ? 'slide-r' : 'slide-l'); return; }
  slideGrid();
}
// Dragging a game off the open folder takes it out and carries on in the group behind
function pullOut() {
  const id = drag.fld, f = rawFolder(id), cells = curTab().cells.map(g => g.id), at = cells.indexOf(id);
  f.games = f.games.filter(k => k !== drag.id); cells.splice(at + 1, 0, drag.id);
  if (!folderOf(id)) { cells.splice(at, 1); if (!f.games.length) S.folders[tab] = S.folders[tab].filter(x => x !== f); }
  aim(null); drag.fld = null; drag.ids = cells; S.orders[tab] = keepMissing(S.orders[tab], cells);
  cur = drag.id; page = pack(entries()).at.get(drag.id)?.p || 0; layers.length = 0; render(); drawLayer();
}
function putInFolder(id, into) {
  const all = S.folders[tab] ||= []; let f = all.find(x => x.id === into);
  if (f) f.games.push(id); else { all.push(f = { id: 'fld:' + Math.random().toString(36).slice(2, 10), name: 'Folder', games: [into, id] }); drag.ids[drag.ids.indexOf(into)] = f.id; }
  drag.ids = drag.ids.filter(k => k !== id); S.orders[tab] = keepMissing(S.orders[tab], drag.ids).filter(k => k !== id && (k !== into || k === f.id));
  return f.id;
}
function dragPage(d) {
  if (drag.isTab || drag.fld) return; const all = pack(entries()).pages, l = all[page + d]?.items.filter(o => o.g.id !== '+' && o.g.id !== drag.id), w = widgetOf(drag.id);
  if (!w) { if (l?.length) moveTo(drag.ids.indexOf(l.at(d > 0 ? 0 : -1).g.id)); return; }
  // A widget can go to any page, or start a new one after the last
  const to = page + d; if (to < 0 || (!all[to] && !all[page].items.some(o => o.g.id !== drag.id && o.g.id !== '+'))) return; w.page = to; const i = l?.length ? drag.ids.indexOf(l[0].g.id) : drag.ids.length - 1; reorder(i); S.orders[tab] = keepMissing(S.orders[tab], drag.ids); Sound.play('page');
  page = pack(entries()).at.get(drag.id).p; cur = drag.id; render(d > 0 ? 'slide-r' : 'slide-l');
}
function dragAct(a) {
  if (a === 'back') return drop(true);
  if (a === 'pageL' || a === 'pageR') return dragPage(a === 'pageR' ? 1 : -1);
  if (drag.mouse) return;
  const i = drag.ids.indexOf(drag.id);
  if (drag.isTab) { if (a === 'left') moveTab(i - 1); if (a === 'right') moveTab(i + 1); return; }
  const { cols, rows, first } = board(), row = Math.floor((i - first) / cols), end = Math.min(drag.ids.length, first + cols * rows) - 1;
  if (a === 'left') moveTo(i - 1); if (a === 'right') moveTo(i + 1);
  if (a === 'up' && row > 0) moveTo(i - cols);
  if (a === 'down' && row < Math.floor((end - first) / cols)) moveTo(Math.min(i + cols, end));
}
function drop(cancel) {
  const d = drag; if (!d) return;
  clearTimeout(d.wait); clearInterval(d.turn);
  let at = d.id;
  if (!cancel && d.into) at = putInFolder(d.id, d.into); else if (!cancel && d.goal != null) moveTo(d.goal);
  drag = null; dropped = performance.now();
  d.ghost?.remove(); document.body.classList.remove('dragging', 'lifting');
  const wid = widgetOf(d.id); if (wid && cancel) wid.page = d.was; else if (wid && (wid.page || 0) !== d.was) saveWidget(wid, S.orders[tab]);
  if (cancel) { const [o, f, t] = JSON.parse(d.before); if (o) S.orders[tab] = o; else delete S.orders[tab]; S.folders[tab] = f; S.tabs = t; Sound.play('back'); }
  else if (tab === 'open' && !d.isTab) { // windows come and go, so their order lives here instead of being saved
    const at = new Map((S.orders.open || []).map((k, i) => [k, i])); if (at.size) { OPEN = [...OPEN].sort((a, b) => (at.get(a.id) ?? 1e6) - (at.get(b.id) ?? 1e6)); Sound.play('ok'); } delete S.orders.open;
  }
  else if (layout() !== d.before) { Sound.play('ok'); send('layout', { group: tab, order: S.orders[tab] || [], folders: S.folders[tab] || [], tabs: S.tabs }); }
  if (d.fld) { render(); layers.at(-1).focus = at; return drawLayer(); }
  cur = at; const on = pack(entries()).at.get(at); if (on) page = on.p;
  render();
}

// ---------- folders ----------
const FCOLS = 5;
const rawFolder = id => (S.folders[tab] || []).find(f => f.id === id);
const folderOf = id => curTab().cells.find(c => c.folder && c.id === id);
function openFolder(id) {
  let name = null; // what is being typed, until it is saved
  const save = () => { const f = rawFolder(id), n = name?.trim(); name = null; if (f && n && n !== f.name) { f.name = n; send('layout', { group: tab, order: S.orders[tab] || [], folders: S.folders[tab], tabs: S.tabs }); render(); } };
  push(() => {
    const f = folderOf(id); if (!f) return isGone();
    return h('section', { className: 'panel folderp' }, h('div', { className: 'scroll' },
      h('span', { className: 'item box title', data: { f: '', k: 'name' } }, h('input', { value: name ?? f.name, maxLength: 30, spellcheck: false, ariaLabel: 'Folder name', oninput: e => name = e.target.value, onchange: save })),
      h('div', { id: 'fgrid' }, f.games.map((g, i) => tile(g, i)))));
  }, folderOf(id).games[0].id);
  Object.assign(layers.at(-1), { folder: id, close: save });
}
addEventListener('mouseup', e => { if (e.button) return; if (press) { clearTimeout(press.timer); press = null; } if (drag?.mouse) drop(); });
addEventListener('click', e => { if (performance.now() - dropped < 80) { e.stopPropagation(); e.preventDefault(); } }, true); // letting go isn't a click
addEventListener('click', e => { if (layers.at(-1)?.menu && !e.target.closest('.select')) { e.stopPropagation(); back(); } }, true); // clicking elsewhere closes a dropdown
addEventListener('dragstart', e => e.preventDefault());

function useDevice(d) { if (d === device) return; device = d; if (d === 'pad') document.body.style.cursor = 'none'; hints(); }

// Buttons that act on the outlined game are off when there isn't one
const noTarget = a => a === 'ok' ? idle : a === 'fav' && !layers.at(-1)?.extra && (idle || (view === 'home' && !byId(cur) && !cur?.startsWith('win:') && !isWidget(cur) && !cur?.startsWith('tab:')));
const syncHints = () => {
  document.querySelectorAll('#hints button').forEach(b => b.disabled = noTarget(b.dataset.a)); if (layers.length || view !== 'home' || tab === 'open' || drag) return;
  const b = $('#hints [data-a=fav]'), on = idle ? '' : isWidget(cur) ? 'Delete' : cur?.startsWith('tab:') ? 'Options' : ''; if (b && (b.dataset.w || '') !== on) { b.dataset.w = on; b.lastChild.textContent = on || 'Favorite'; if (device === 'keys' && b.firstChild !== b.lastChild) b.firstChild.textContent = on === 'Delete' ? 'X' : 'F'; }
};
function hints() {
  const pad = device === 'pad', H = (k, p, text, a) => h('button', { tabIndex: -1, onclick: () => act(a), data: { a }, disabled: noTarget(a) }, device === 'touch' ? null : h('span', { className: 'key' }, pad ? p : k), text);
  const l = drag ? (drag.mouse ? [H('Esc', 'B', 'Cancel move', 'back')] : [H('', 'A', 'Let go to drop', 'none'), H('Esc', 'B', 'Cancel move', 'back')]) : layers.length ? [H('Enter', 'A', 'Choose', 'ok'), ...(layers.at(-1).extra ? [H('F', 'X', 'Options', 'fav')] : []), H('Esc', 'B', 'Back', 'back')]
    : view === 'plaza' ? [H('Enter', 'A', 'Open', 'ok'), H('F', 'X', 'Favorite', 'fav'), H('Esc', 'Y', 'Back to apps', 'swap')]
    : [H('Enter', 'A', 'Open', 'ok'), tab === 'open' && !QUERY ? H('X', 'X', 'Close', 'fav') : H('F', 'X', 'Favorite', 'fav'), H('Esc', 'Y', 'Plaza', 'swap'), H('E', 'RB', 'Next group', 'tabR')];
  $('#hints').replaceChildren(...l);
  syncHints();
}

// ---------- panels ----------
function push(renderPanel, focus) { layers.push({ render: renderPanel, focus }); Sound.play('ok'); drawLayer(); }
// For a page whose game, folder or event doesn't exist anymore: it closes itself, once
function isGone() { const l = layers.at(-1); setTimeout(() => { if (layers.at(-1) === l) back(); }); return h('div'); }
function drawLayer() {
  const o = $('#overlay'), top = layers.at(-1); o.hidden = !top;
  if (o.shown) o.shown.at = o.lastElementChild?.querySelector('.scroll')?.scrollTop || 0;
  if (top) {
    // Spotify's menus open over its page, which stays visible but can't be used until they close
    const below = top.page ? null : layers.findLast(l => l.page), page = below?.render(); if (page) { page.inert = true; page.classList.add('under'); page.querySelectorAll('[data-f]').forEach(e => e.removeAttribute('data-f')); }
    o.replaceChildren(...[page, top.render()].filter(Boolean)); const was = page?.querySelector('.scroll'); if (was) was.scrollTop = below.at || 0;
    const s = o.lastElementChild.querySelector('.scroll'); if (top.drawn) { if (s) s.scrollTop = top.at || 0; o.lastElementChild.style.animation = 'none'; } top.drawn = true; o.shown = top; focusKey(top.focus);
  }
  else { o.shown = null; o.replaceChildren(); focusKey(cur); }
  syncSite(); hints(); watchWindows();
}
function closeMenu() { const l = layers.at(-1); l.menu = false; delete l.enter; l.focus = 'preset'; drawLayer(); }
function back() { if (!layers.length) return; if (document.fullscreenElement) { Sound.play('back'); return document.exitFullscreen(); } if (layers.at(-1).menu) { Sound.play('back'); return closeMenu(); } if (layers.at(-1).goBack?.()) return; layers.pop().close?.(); if (layers.length && !layers.at(-1).page) layers.at(-1).drawn = false; Sound.play('back'); drawLayer(); }
const item = (k, label, onclick, cls = '', extra) => h('button', { className: 'item ' + cls, tabIndex: -1, onclick, data: { f: '', k } }, label, extra ? h('em', {}, extra) : null);

// ---------- achievements ----------
const ACH = {}; // by game: {list} or {error}
function progress(id) {
  const x = ACH[id]; if (x?.error) return h('p', {}, x.error); if (!x?.list?.length) return null;
  const all = x.list.length, got = x.list.filter(a => a.earned).length, pct = got === all ? 100 : Math.min(99, Math.round(got / all * 100));
  const bar = h('div', { className: 'bar', role: 'progressbar', ariaValueNow: pct, ariaValueMin: 0, ariaValueMax: 100, ariaLabel: 'Achievements earned' }, h('i', { style: `width:${got / all * 100}%` }));
  return h('div', { className: 'prog' }, h('span', {}, `${got} of ${all} achievements`), bar, h('b', {}, pct + '%'));
}
// ---------- the internet ----------
let browserThen = false; // whether picking one should open it too, which it does from the taskbar
function openBrowser() { setDock(false); browserThen = true; send('browser'); } // opens the chosen one, or asks which to use
function pickBrowser() { browserThen = false; send('browsers'); }
function browsersMessage(list) {
  if (!list.length) return toast('Winii couldn\'t find a web browser on this PC', true); if (layers.at(-1)?.browsers) return; const now = S.settings.browser?.id, then = browserThen;
  push(() => h('section', { className: 'panel small sheet' }, h('div', { className: 'scroll' }, h('h2', {}, 'Choose your browser'), h('p', { className: 'note' }, 'The internet icon opens this one from now on. You can change it in Settings.'),
    h('div', { className: 'menulist' }, list.map((b, i) => item('br-' + i, [h('img', { src: b.icon, alt: '', draggable: false }), h('span', {}, b.name)], () => { S.settings.browser = { id: b.id, name: b.name }; setting('browser', S.settings.browser); back(); if (then) send('browser'); }, 'browser' + (b.id === now ? ' on' : '')))))), 'br-' + Math.max(0, list.findIndex(b => b.id === now)));
  layers.at(-1).browsers = true;
}
// ---------- quitting ----------
function openPower() {
  setDock(false); const does = what => () => { back(); send('power', { what }); };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Power'),
    h('div', { className: 'row' }, item('p-quit', 'Quit Winii', () => send('quit')), item('p-logout', 'Log out', does('logout')), item('p-sleep', 'Sleep', does('sleep')), item('p-shutdown', 'Shut down', does('shutdown')), item('p-restart', 'Restart', does('restart'))),
    h('div', { className: 'row' }, item('p-no', 'Cancel', back, 'go')))), 'p-no');
}
function askQuit() {
  if (drag || layers.at(-1)?.quit) return;
  setDock(false);
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Are you sure you would like to quit to desktop?'),
    h('div', { className: 'row' }, item('yes', 'Yes', () => send('quit')), item('no', 'Not yet', back, 'go')))), 'no');
  layers.at(-1).quit = true;
}

// ---------- the hidden dock at the top ----------
let signedIn = false; // to Spotify
let docked = false, dockTimer = 0; // docked: picked with keys or a controller
function setDock(show, picked) {
  if (ROLE !== 'main') return;
  if (show && (layers.length || drag || booting || starting)) return;
  clearTimeout(dockTimer); dockTimer = 0;
  const d = $('#dock'), was = d.classList.contains('show') || iconRow; if (iconRow) { docked = false; document.body.classList.remove('docked'); pickDock(-1); iconRow = false; } docked = !!(show && picked);
  d.classList.toggle('show', !!show); pickDock(docked ? 0 : -1); document.body.classList.toggle('docked', docked);
  if (show && !was) Sound.play('swap'); else if (!show && was && !layers.length) Sound.play('back');
}
function dockMouse(y) {
  const d = $('#dock'), open = d.classList.contains('show');
  if (y <= 5) { if (!open) setDock(true); clearTimeout(dockTimer); dockTimer = 0; }
  else if (open && y > d.getBoundingClientRect().bottom + 30) { if (!dockTimer) dockTimer = setTimeout(() => setDock(false), 250); }
  else { clearTimeout(dockTimer); dockTimer = 0; }
}
const DOCK = { gallery: () => openGallery(), shop: () => openShop(), emulators: () => openManage(), music: () => openSpotify(), discord: () => openTalk(), internet: () => openBrowser(), calendar: () => openCalendar(), weather: () => openWeather(), notes: () => openPads(), files: () => { setDock(false); send('openApp', { name: 'files' }); }, power: () => openPower() };
let dockDrag = null, dockDropped = -999; const dockButtons = () => [...$('#dock').children];
for (const b of dockButtons()) b.onclick = () => { if (performance.now() - dockDropped > 200) DOCK[b.dataset.d](); };
function orderDock() { const l = S.settings.dock; if (dockDrag || !Array.isArray(l)) return; const all = dockButtons(), at = b => { const i = l.indexOf(b.dataset.d); return i >= 0 ? i : b.dataset.d === 'gallery' ? l.indexOf('music') + .5 : b.dataset.d === 'files' ? l.indexOf('power') - .5 : b.dataset.d === 'emulators' ? l.indexOf('shop') + .5 : { notes: 1, calendar: 1, weather: 1 }[b.dataset.d] ? (l.includes('gallery') ? l.indexOf('gallery') : l.indexOf('music') + .5) + { notes: .1, calendar: .2, weather: .3 }[b.dataset.d] : 99; }, now = [...all].sort((a, b) => at(a) - at(b)); if (now.some((b, i) => b !== all[i])) $('#dock').append(...now); }
// Dragging an icon along the taskbar moves it; the others slide out of the way
$('#dock').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b && e.button === 0) dockDrag = { b, x: e.clientX, grab: e.clientX - b.getBoundingClientRect().left, on: false }; });
addEventListener('pointermove', e => {
  const d = dockDrag; if (!d) return; if (!d.on) { if (Math.abs(e.clientX - d.x) < 7) return; d.on = true; d.b.classList.add('moving'); Sound.play('ok'); }
  const dock = $('#dock'), left = dock.getBoundingClientRect().left, all = dockButtons().filter(b => !b.classList.contains('gone')), rest = all.filter(b => b !== d.b), middle = e.clientX - d.grab + d.b.offsetWidth / 2 - left, to = rest.filter(b => b.offsetLeft + b.offsetWidth / 2 < middle).length;
  if (to !== all.indexOf(d.b)) { const was = new Map(rest.map(b => [b, b.offsetLeft])); dock.insertBefore(d.b, rest[to] || null); Sound.play('move', to); rest.forEach(b => { const dx = was.get(b) - b.offsetLeft; if (dx) b.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' }); }); }
  d.b.style.translate = `${e.clientX - d.grab - left - d.b.offsetLeft}px 0`;
});
function dropDock() { const d = dockDrag; dockDrag = null; if (!d?.on) return; d.b.classList.remove('moving'); d.b.style.translate = ''; dockDropped = performance.now(); S.settings.dock = dockButtons().map(b => b.dataset.d); setting('dock', S.settings.dock); Sound.play('ok'); }
addEventListener('pointerup', dropDock); addEventListener('pointercancel', dropDock); addEventListener('blur', dropDock);
// With the keyboard, the dock's icons and the ones beside the clock are one row. With a controller they're apart
let dockAt = 0, iconRow = false; // iconRow: on the icons beside the clock
function setIcons() { if (docked || drag || booting || starting) return; docked = iconRow = true; document.body.classList.add('docked'); dockAt = -1; pickDock(dockItems().findIndex(b => b.id === 'gear')); }
const dockItems = () => (iconRow ? [...document.querySelectorAll('#status button')].filter(b => !b.hidden && b.offsetParent) : [...document.querySelectorAll('#dock button'), ...document.querySelectorAll(device === 'pad' ? '#none' : '#status button'), ...document.querySelectorAll('#player:not([hidden]) [data-p]')].filter(b => !b.hidden && (b.closest('#dock') || b.offsetParent))).filter(b => !b.classList.contains('gone'));
function pickDock(i) {
  const all = dockItems(); if (i >= all.length || (docked && i < 0)) return;
  all.forEach((b, n) => b.classList.toggle('focus', n === i)); if (docked && i !== dockAt) Sound.play('move', i); dockAt = Math.max(0, i);
}

// ---------- Discord ----------
let DC = {}, dcTimer = 0; // what the panel shows
const dc = (op, id = '') => send('discord', { op, id });
const discordButton = () => S.apps.includes('discord') ? item('dcapp', 'Open Discord', () => { Sound.play('ok'); send('openApp', { name: 'discord' }); }) : null;
function openDiscord() {
  setDock(false);
  if (!S.discordApp) return openDiscordSetup();
  DC = { loading: true }; dc('open');
  FR = { ...FR, loading: !FR.connected }; fr('open');
  push(() => {
    const c = DC.call, body = [], ask = (text, ...kids) => body.push(h('p', { className: 'swait' }, text), h('div', { className: 'row ct-mid' }, kids));
    if (dcTab === 'friends') body.push(...friendsView());
    else if (DC.loading) body.push(h('p', { className: 'swait' }, 'Connecting to Discord…'));
    else if (!DC.connected) ask(DC.error || 'Open the Discord app on this PC and sign in. Winii connects through it.', item('retry', 'Try again', () => { DC = { loading: true }; drawLayer(); dc('open'); }), item('setup', 'Discord settings', openDiscordSetup));
    else if (!DC.approved) ask(DC.error || (DC.hasSecret ? 'Your status is working. To see your servers and calls, let Discord approve Winii.' : 'Your status is working. To see your servers and calls, add your application\'s secret.'),
      DC.hasSecret ? item('approve', 'Connect servers and calls', () => { toast('Look for the approval window in Discord'); dc('approve'); }, 'go') : item('setup', 'Add the secret', openDiscordSetup, 'go'));
    else {
      if (DC.error) body.push(h('p', { className: 'note' }, DC.error));
      body.push(h('h3', {}, c ? `In call: ${c.name}` : 'Not in a call'));
      if (c) body.push(h('div', { className: 'ct-tiles low dc-people' }, c.people.map(p => dcTile(p.name, p.picture, p.name, p.muted ? ' · Muted' : ''))),
        h('div', { className: 'row' }, item('mute', 'Microphone', () => dc('mute', DC.mute ? 'off' : 'on'), DC.mute ? '' : 'on', DC.mute ? 'Muted' : 'On'), item('deaf', 'Sound', () => dc('deaf', DC.deaf ? 'off' : 'on'), DC.deaf ? '' : 'on', DC.deaf ? 'Off' : 'On'), item('leave', 'Leave call', () => dc('leave'), 'go')));
      const g = DC.guilds?.find(x => x.id === DC.guild);
      if (g) {
        const rooms = (DC.channels || []).filter(x => x.type === 2);
        body.push(h('h3', {}, `Voice channels in ${g.name}`), h('div', { className: 'row' }, item('servers', 'All servers', () => { DC.guild = null; drawLayer(); })), h('div', { className: 'friends' }, rooms.map(r => item('c-' + r.id, [dcFace(r.id, null, '♪'), h('span', { className: 'who' }, r.name, h('small', {}, c?.id === r.id ? 'You\'re in this call' : 'Voice channel'))], () => { toast(`Joining ${r.name}`); dc('join', r.id); }, 'friend' + (c?.id === r.id ? ' on' : '')))),
          DC.channels && !rooms.length ? h('p', { className: 'note' }, 'This server has no voice channels you can see.') : null);
      } else body.push(h('h3', {}, 'Your servers'), h('div', { className: 'friends' }, (DC.guilds || []).map(x => item('g-' + x.id, [dcFace(x.id, x.icon_url, x.name), h('span', { className: 'who' }, x.name)], () => { DC.guild = x.id; DC.channels = null; dc('channels', x.id); drawLayer(); }, 'friend'))));
    }
    return h('section', { className: 'shop ct' }, ctHead('Discord'), h('div', { className: 'scroll' },
      h('div', { className: 'row' }, [['friends', 'Friends'], ['servers', 'Servers and calls']].map(([k, n]) => item('tab-' + k, n, () => { dcTab = k; Sound.play('page'); drawLayer(); }, dcTab === k ? 'on' : '')), discordButton()), body));
  }, 'tab-' + dcTab);
  Object.assign(layers.at(-1), { discord: true, page: true, close: () => { clearInterval(dcTimer); dcTimer = 0; } });
  clearInterval(dcTimer); dcTimer = setInterval(() => { if (active && layers.at(-1)?.discord) { dc(DC.guilds || !DC.approved ? 'look' : 'open'); if (!FR.loading) fr('look'); } }, 2500);
}
// Friends, status and texting
let FR = {}, CHAT = {}, dcTab = 'friends';
const fr = (op, id = '', text = '') => send('friends', { op, id, text });
const STATUS = { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', invisible: 'Invisible', offline: 'Offline' };
// The same faces and call tiles as Chatii's
const dcFace = (id, src, name, status, cls = '') => h('span', { className: 'ct-face ' + cls, style: `--hue:${ctHue(id)}` }, src ? h('img', { src, alt: '', referrerPolicy: 'no-referrer', draggable: false }) : h('i', {}, (name || '?')[0].toUpperCase()), status ? h('u', { className: 'dot ' + status }) : null);
const dcTile = (id, src, name, more) => h('div', { className: 'ct-tile', style: `--hue:${ctHue(id)}` }, dcFace(id, src, name, '', 'big'), h('span', { className: 'ct-tab' }, name, more ? h('small', {}, more) : null));
function friendsView() {
  if (FR.loading) return [h('p', { className: 'swait' }, 'Connecting to Discord…')];
  if (!FR.connected) return [h('p', { className: 'swait' }, FR.error || 'See your friends, text them and change your status here.'),
    h('p', { className: 'note dc-mid' }, FR.approved ? '' : 'First add http://127.0.0.1/callback as a redirect on your app\'s OAuth2 page. Then connect, and approve Winii in Discord or your browser.'),
    h('div', { className: 'row ct-mid' }, FR.approved ? item('again', 'Try again', () => { FR.loading = true; drawLayer(); fr('open'); }, 'go') : item('friends', 'Connect friends', () => { toast('Look for the approval window'); fr('approve'); }, 'go'))];
  const list = FR.list || [], on = list.filter(f => f.status !== 'offline'), off = list.filter(f => f.status === 'offline');
  const row = f => item('f-' + f.id, [dcFace(f.id, f.picture, f.name, f.status), h('span', { className: 'who' }, f.name, h('small', {}, f.unread ? `${f.unread} new ${f.unread === 1 ? 'message' : 'messages'}` : f.here || f.playing ? 'On Winii' + (f.playing ? `: ${f.playing}` : '') : STATUS[f.status] || 'Online')), f.unread ? h('b', { className: 'ct-new' }, f.unread > 99 ? '99+' : f.unread) : null], () => openChat(f), 'friend' + (f.unread ? ' unread' : ''));
  return [FR.error ? h('p', { className: 'note' }, FR.error) : null, CALL ? h('div', { className: 'row' }, item('incall', 'Return to call', () => openCall(), 'go', CALL.name)) : null,
    h('h3', {}, 'Your status'), h('div', { className: 'row' }, ['online', 'idle', 'dnd', 'invisible'].map(k => item('s-' + k, [h('u', { className: 'dot ' + k }), STATUS[k]], () => { Sound.play('ok'); FR.status = k; drawLayer(); fr('status', k); }, FR.status === k ? 'on' : ''))),
    h('h3', {}, `Online (${on.length})`), h('div', { className: 'friends' }, on.map(row)),
    off.length ? h('h3', {}, `Offline (${off.length})`) : null, h('div', { className: 'friends' }, off.map(row))];
}
function openChat(f) {
  CHAT = { id: f.id, name: f.name, lines: null, text: '' }; fr('chat', f.id);
  const say = () => { const t = CHAT.text.trim(); if (!t || CHAT.sending) return; CHAT.sending = true; fr('say', f.id, t); };
  CHAT.face = f.picture; push(() => { setTimeout(drawChat); return h('section', { className: 'shop ct ct-chat' }, h('div', { className: 'shead' }, h('div', { className: 'ct-title' }, dcFace(f.id, f.picture, f.name), h('h2', {}, f.name)), h('div', { className: 'ct-acts' }, CALL ? item('call', 'Return to call', () => openCall(), 'go') : item('call', 'Call', () => fr('call', f.id)))),
    h('div', { className: 'ct-log dc-log' }), h('div', { className: 'ct-typing' }), h('div', { className: 'ct-pad fold dc-pad' }, h('div', { className: 'ct-strip' }, h('div', { className: 'ct-paper' }, h('span', { className: 'item box', data: { f: '', k: 'text' } }, h('input', { value: CHAT.text, maxLength: 2000, placeholder: `Message ${f.name}`, ariaLabel: `Message ${f.name}`, oninput: e => CHAT.text = e.target.value })))), item('send', 'Send', say, 'go'))); }, 'text');
  Object.assign(layers.at(-1), { chat: true, page: true, enter: say, close: () => { CHAT = {}; fr('close'); } });
  drawChat();
}
// Voice calls with friends who use Winii. Closing the panel keeps the call going.
let CALL = null, RING = null; // RING: {id, name, timer, until} while a friend is calling
function openCall() {
  if (layers.at(-1)?.call) return;
  push(() => CALL ? h('section', { className: 'shop ct ct-call' }, ctHead({ ringing: `Calling ${CALL.name}…`, joining: `Joining ${CALL.name}…`, connected: `In a call with ${CALL.name}` }[CALL.state]),
    h('p', { className: 'note' }, CALL.state === 'ringing' ? 'They need Winii open to answer.' : 'Go back to keep talking while you use Winii or play a game.'),
    h('div', { className: 'ct-tiles', style: '--n:2' }, dcTile('me', null, 'You', CALL.muted ? ' · Muted' : ''), dcTile(CALL.id, FR.list?.find(f => f.id === CALL.id)?.picture, CALL.name, CALL.state === 'connected' ? '' : CALL.state === 'ringing' ? ' · Calling…' : ' · Connecting…')),
    h('div', { className: 'row ct-mid' }, item('cmute', 'Microphone', () => fr('mute', CALL.muted ? 'off' : 'on'), CALL.muted ? '' : 'on', CALL.muted ? 'Muted' : 'On'), item('chang', 'Hang up', () => fr('hangup'), 'go'))) : h('div'), 'cmute');
  Object.assign(layers.at(-1), { call: true, page: true });
}
function stopRing() { if (!RING) return; clearInterval(RING.timer); RING = null; const i = layers.findIndex(l => l.ring); if (i < 0) return; layers.splice(i, 1); drawLayer(); }
function ring(id, name) {
  if (CALL || dnd() || (RING && RING.id !== id)) return send('missed', { id, name });
  if (RING) return;
  RING = { id, name, until: Date.now() + 45000, timer: setInterval(() => Date.now() > RING.until ? (send('missed', { id, name }), stopRing()) : Sound.play('ring'), 2400) }; Sound.play('ring');
  if (booting) endBoot(); setDock(false); if (drag) drop(true);
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `${name} is calling`),
    h('div', { className: 'row' }, item('ans', 'Answer', () => { stopRing(); fr('answer', id); }, 'go'), item('nah', 'Not now', () => stopRing())))), 'ans');
  Object.assign(layers.at(-1), { ring: true, close: () => { if (RING) { clearInterval(RING.timer); RING = null; } } });
}
function drawChat() {
  const box = $('#overlay .dc-log'); if (!box) return;
  const L = CHAT.lines || [], stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60 || !box.children.length;
  box.replaceChildren(...(L.length ? L.map((m, i) => {
    if (m.notice) return h('p', { className: 'note dc-mid' }, m.text); const b = L[i - 1], joined = b && !b.notice && b.mine === m.mine && m.when - b.when < 420000, who = m.mine ? 'You' : CHAT.name, id = m.mine ? 'me' : CHAT.id;
    return h('div', { className: 'ct-strip said' + (joined ? ' joined' : '') + (m.mine ? ' mine' : ''), style: `--hue:${ctHue(id)}` }, joined ? h('span', { className: 'ct-at' }, new Date(m.when).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : dcFace(id, m.mine ? null : CHAT.face, who),
      h('div', { className: 'ct-body' }, joined ? null : h('div', { className: 'ct-by' }, h('b', {}, who), h('small', {}, ctTime(m.when))), m.text ? h('p', {}, m.text) : null, m.more ? h('p', { className: 'ct-gone' }, 'There\'s a picture or attachment. Open Discord to see it.') : null));
  }) : [h('p', { className: 'swait' }, CHAT.error || (CHAT.lines ? 'No recent messages here. Discord only shares the last 3 days with Winii.' : 'Getting messages…'))]));
  if (stick) box.scrollTop = box.scrollHeight;
}
function openDiscordSetup() {
  let app = S.discordApp || '', secret = '';
  const field = (k, label, type, value, set) => h('label', { className: 'field' }, label, h('span', { className: 'item box', data: { f: '', k } }, h('input', { type, autocomplete: 'off', value, spellcheck: false, oninput: e => set(e.target.value) })));
  push(() => h('section', { className: 'panel ct-door' }, h('div', { className: 'scroll' }, h('h2', {}, 'Discord settings'),
    h('p', { className: 'note' }, 'On Discord\'s developer site, make a new application named Winii. Discord shows that name in your status. Copy its application ID here.'),
    field('app', 'Application ID', 'text', app, v => app = v),
    h('p', { className: 'note' }, 'For servers, open the app\'s OAuth2 page, add http://localhost as a redirect, then copy the client secret here. Using a friend\'s application? Leave the secret blank.'),
    field('secret', 'Client secret', 'password', secret, v => secret = v),
    h('div', { className: 'row' }, item('save', 'Save', () => send('saveDiscord', { app, secret }), 'go'), item('site', 'Open developer site', () => send('openDiscordSite')), discordButton(),
      S.discordApp ? item('rm', 'Disconnect', () => { send('removeDiscord'); back(); toast('Discord disconnected'); }) : null))), 'app');
}
function openAchievements(id) {
  push(() => {
    const g = byId(id), list = ACH[id]?.list || [], got = list.filter(a => a.earned).sort((a, b) => b.when - a.when), left = list.filter(a => !a.earned && !a.secret), secret = list.length - got.length - left.length;
    const row = (a, i) => h('div', { className: 'item ach' + (a.earned ? '' : ' locked'), data: { f: '', k: 'ach-' + i }, onclick: () => { if (a.earned && CT.home) ctShareAch(a.name, g?.name); } }, a.icon ? h('img', { src: a.icon, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', draggable: false }) : h('i'),
      h('div', {}, h('b', {}, a.name), a.text ? h('p', {}, a.text) : null, a.when ? h('small', {}, 'Earned ' + new Date(a.when).toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' })) : null));
    return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Achievements in ${g?.name}`), progress(id),
      h('div', { className: 'achs' }, [...got, ...left].map(row)),
      secret ? h('p', { className: 'note' }, `Plus ${secret} secret ${secret === 1 ? 'achievement' : 'achievements'} you haven't earned yet.`) : null));
  }, 'ach-0');
  layers.at(-1).achs = id;
}
function openRetro() {
  let user = S.retroUser || '', key = '';
  const field = (k, label, type, value, set) => h('label', { className: 'field' }, label, h('span', { className: 'item box', data: { f: '', k } }, h('input', { type, autocomplete: 'off', value, spellcheck: false, oninput: e => set(e.target.value) })));
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'RetroAchievements'),
    h('p', { className: 'note' }, S.retroUser ? `Connected as ${S.retroUser}. Paste a new key to replace the one you have.` : 'Sign in on their site, find Keys on the settings page, then copy your web API key and paste it here.'),
    h('p', { className: 'note' }, 'You earn these inside emulators that support RetroAchievements, so sign in there too. 3DS games aren\'t supported.'),
    field('user', 'Username', 'text', user, v => user = v), field('key', 'Web API key', 'password', key, v => key = v),
    h('div', { className: 'row' }, item('save', 'Save', () => send('saveRetro', { user, key }), 'go'), item('site', 'Open RetroAchievements', () => send('openRetro')),
      S.retroUser ? item('rm', 'Disconnect', () => { send('removeRetro'); for (const k in ACH) if (k.startsWith('rom:')) delete ACH[k]; back(); toast('RetroAchievements disconnected'); }) : null))), 'user');
}

// Takes the place of Start while a game needs an update. Steam does the updating; Winii shows how far along it is.
function updateButton(g) {
  const d = (S.downloads || []).find(x => x.id === g.id), busy = d && (d.state === 'downloading' || d.state === 'installing');
  return item('go', busy ? `Updating ${d.percent}%` : 'Update', () => { Sound.play('ok'); if (busy) return openDownloads(); toast(`Press the update button next to ${g.name} in Steam`); send('openDownloads'); }, 'go');
}
function openGame(id) {
  send('achievements', { id });
  push(() => {
    const g = byId(id); if (!g) return isGone();
    const a = g.art, wide = a.banner || a.hero, pic = (src, cls) => h('img', { src, className: cls, alt: '' });
    const hero = h('div', { className: 'hero' },
      wide ? pic(wide, 'bg') : a.box ? pic(a.box, 'bg blur') : a.cover || a.header ? pic(a.cover || a.header, 'bg blur') : null,
      a.logo ? pic(a.logo, 'logo') : a.box || a.cover || a.header ? (wide ? null : pic(a.box || a.cover || a.header, 'cover')) : a.icon ? pic(a.icon, 'logo') : h('h2', {}, g.name));
    return h('section', { className: 'panel' }, hero, h('div', { className: 'body' },
      h('h2', {}, g.name), h('p', {}, info(g) + (g.count ? `. Started ${g.count} ${g.count === 1 ? 'time' : 'times'} from here.` : '')), g.group === 'apps' ? null : h('p', { className: 'played' }, played(g)), progress(id),
      h('div', { className: 'row' },
        g.installed ? (g.update ? updateButton(g) : item('go', g.group === 'apps' ? 'Open' : 'Start', () => launch(g), 'go')) : loadOf(g) ? item('go', loadOf(g).percent < 0 ? 'Installing' : `Installing ${loadOf(g).percent}%`, () => { Sound.play('ok'); openDownloads(); }, 'go') : item('go', 'Install', () => { Sound.play('ok'); toast(g.group === 'steam' ? 'Steam will ask where to install it' : `Find ${g.name} in your Epic library, then choose Install`); send('install', { id }); }, 'go'),
        needsUpdate(progFor(id)) ? progUpdate(progFor(id), 'portup') : null,
        ACH[id]?.list?.length ? item('ach', 'Achievements', () => openAchievements(id)) : null,
        item('fav', g.fav ? '♥ Favorite' : '♡ Add to favorites', () => { Sound.play('fav'); send('fav', { id }); }),
        savesFor(g) ? item('saves', 'Save backups', () => { Sound.play('ok'); openSaves(byId(id)); }) : null,
        item('groups', 'Groups', () => openGroups(id)),
        item('rename', 'Rename', () => openRename(id)),
        item('art', 'Upload box art', () => send('setArt', { id })),
        item('logo', 'Upload logo', () => send('setLogo', { id })),
        item('banner', 'Upload banner', () => send('setBanner', { id })),
        item('online', 'Find art online', () => openArt(id, 'box')),
        a.box || a.ownlogo || a.toplogo || a.banner ? item('reset', 'Restore original art', () => { Sound.play('ok'); send('resetArt', { id }); }) : null,
        item('hide', g.hidden ? 'Unhide' : 'Hide', () => { back(); send('hide', { id }); toast(g.hidden ? `${g.name} is back` : `${g.name} is hidden. Find it in Settings, under Library.`); }),
        g.installed && (['steam', 'epic', 'xbox'].includes(g.group) || g.rom || g.remove) ? item('uninst', 'Uninstall', () => uninstall(g)) : null,
        g.custom ? item('del', 'Remove', () => { back(); send('removeGame', { id }); toast(`${g.name} removed from Winii. The app itself is untouched.`); }) : null)));
  }, 'go');
  layers.at(-1).game = id;
}
function openGroups(id) {
  push(() => !byId(id) ? isGone() : h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Groups for ${byId(id)?.name}`),
    h('p', { className: 'note' }, 'Pick a group to add this to it or take it out.'),
    h('div', { className: 'row' }, autoGroups().map(t => { const inIt = inGroup(t, byId(id)); return item('a-' + t.id, [inIt ? h('span', { className: 'tick' }) : null, t.name], () => { Sound.play('ok'); toggleGroup(t, byId(id)); }, inIt ? 'on' : ''); })),
    h('h3', {}, 'Your groups'),
    h('div', { className: 'row' }, S.groups.map(c => { const inIt = c.games.includes(id); return item('g-' + c.id, [inIt ? h('span', { className: 'tick' }) : null, c.name], () => { Sound.play('ok'); send('groupGame', { id: c.id, game: id }); }, inIt ? 'on' : ''); }),
      item('new', 'New group', () => editGroup(null, id))))), 'a-all');
}
// Makes a group (adding a game to it straight away, if given), or renames or deletes one.
function editGroup(c, game = '') {
  let name = c?.name || '';
  const save = () => send('saveGroup', { id: c?.id || '', name, game });
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, c ? c.name : 'New group'),
    h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'name' } }, h('input', { value: name, maxLength: 30, spellcheck: false, oninput: e => name = e.target.value }))),
    h('div', { className: 'row' }, item('save', 'Save', save, 'go'), c ? item('rm', 'Delete group', () => { send('removeGroup', { id: c.id }); back(); toast(`${c.name} deleted. Its apps are untouched.`); }) : null))), 'name');
}
function openRename(id) {
  const g = byId(id); let name = g.name;
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Rename ${g.name}`),
    h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'name' } }, h('input', { value: name, maxLength: 80, spellcheck: false, oninput: e => name = e.target.value }))),
    g.original ? h('p', { className: 'note' }, `Leave it blank to go back to ${g.original}.`) : null,
    h('div', { className: 'row' }, item('save', 'Save', () => send('rename', { id, name: name.trim() === g.original ? '' : name }), 'go')))), 'name');
}

// ---------- art from SteamGridDB ----------
let art = null; // what the art picker is showing
function openArt(id, kind) {
  if (!S.artKey) return openKey();
  const load = k => { art = { id, kind: k, items: null }; send('findArt', { id, kind: k }); };
  load(kind);
  push(() => {
    const show = k => () => { if (art.kind === k) return; Sound.play('ok'); load(k); drawLayer(); };
    const g = byId(id), body = art.error ? art.error : !art.items ? 'Looking on SteamGridDB…' : !art.items.length ? `Nothing found for ${g?.name}.` : null;
    return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Art for ${g?.name}`),
      h('div', { className: 'row' }, item('k-box', 'Box art', show('box'), art.kind === 'box' ? 'on' : ''), item('k-logo', 'Logos', show('logo'), art.kind === 'logo' ? 'on' : ''), item('k-banner', 'Banners', show('banner'), art.kind === 'banner' ? 'on' : '')),
      h('p', { className: 'note' }, body || `${art.items.length} found for ${art.match} on SteamGridDB`),
      body ? null : h('div', { className: 'picks ' + art.kind }, art.items.map((x, i) => h('button', { className: 'item pick', tabIndex: -1, ariaLabel: `Picture ${i + 1}`, data: { f: '', k: 'a-' + i }, onclick: () => { Sound.play('ok'); toast('Downloading…'); send('useArt', { id, kind: art.kind, url: x.url }); } },
        h('img', { src: x.thumb, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', draggable: false }))))));
  }, 'k-' + kind);
  layers.at(-1).art = true;
}
function openKey() {
  let key = '';
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'SteamGridDB'),
    h('p', { className: 'note' }, S.artKey ? 'Connected. Paste a new key to replace the one you have.' : 'Make a free account on their site, create an API key on the preferences page, then paste it here.'),
    h('p', { className: 'note' }, 'To find art, Winii sends them the names or Steam IDs of your apps.'),
    h('label', { className: 'field' }, 'API key', h('span', { className: 'item box', data: { f: '', k: 'key' } }, h('input', { type: 'password', autocomplete: 'off', value: key, spellcheck: false, oninput: e => key = e.target.value }))),
    h('div', { className: 'row' }, item('save', 'Save', () => send('saveKey', { key }), 'go'), item('site', 'Open SteamGridDB', () => send('openSite')),
      S.artKey ? item('rm', 'Remove key', () => { send('removeKey'); back(); toast('Key removed. Art you already have stays.'); }) : null))), 'key');
}
function openAdd() {
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Add apps'),
    h('p', { className: 'note' }, 'Steam, Epic and GOG games show up by themselves.'),
    h('div', { className: 'row' }, item('pc', 'PC app', () => send('addGame'), '', 'Pick a program or shortcut'), item('emu', 'Emulator', () => openSystem(), '', 'Pick an emulator and a folder of games')),
    h('h3', {}, 'Widgets'), h('div', { className: 'row' }, item('wmusic', 'Music player', () => putWidget({ kind: 'music', w: 2, h: 1 }), '', 'Any size'), item('wpic', 'Picture or GIF', () => choosePicture('new'), '', 'Any size'), item('walbum', 'Photo album', () => chooseShots(true, setUpAlbum), '', 'Shuffles your pictures'), item('wjump', 'Jump back in', () => sizeWidget(), '', 'Any size'), item('wweather', 'Weather', () => sizeWidget(null, { kind: 'weather', w: 2, h: 1 }), '', 'Any size'), item('wevent', 'Next event', () => sizeWidget(null, { kind: 'event', w: 2, h: 1 }), '', 'Any size'), item('wnote', 'Sticky note', () => pickNote(f => sizeWidget(null, { kind: 'note', note: f, w: 2, h: Math.min(2, PER / COLS) })), '', 'Any size'), item('wpick', 'What should I play?', () => sizeWidget(null, { kind: 'pick', w: 2, h: 1 }), '', 'Any size')))), 'pc');
}
let SCAN = null; // progress of a full art scan
const scanText = () => !SCAN ? 'Box art, banners and logos' : SCAN.total ? `${SCAN.at} of ${SCAN.total}` : 'Starting…';
const THEMES = [['lagoon', 'Lagoon', '#37b0c9'], ['midnight', 'Midnight', '#1c5a7d'], ['grape', 'Grape', '#7a50c7'], ['tangerine', 'Tangerine', '#f0782a']];
const setting = (key, value) => send('setting', { key, value });
const on = k => S.settings[k] !== false;
function openSettings() {
  const toggle = (k, label, val) => item(k, label, () => { Sound.play('ok'); setting(k, !val); }, '', val ? 'On' : 'Off');
  // The name saves shortly after typing stops, and when the panel closes
  let who = null, timer = 0; const keep = () => { clearTimeout(timer); if (who !== null && who.trim() !== (S.settings.name || '')) setting('name', who.trim()); };
  push(() => h('section', { className: 'panel settings' }, h('div', { className: 'scroll' }, h('h2', {}, 'Settings'),
    h('h3', {}, 'General'),
    h('label', { className: 'field' }, 'Your name', h('span', { className: 'item box', data: { f: '', k: 'who' } }, h('input', { value: who ?? S.settings.name ?? '', maxLength: 20, spellcheck: false, autocomplete: 'off', oninput: e => { who = e.target.value; clearTimeout(timer); timer = setTimeout(keep, 700); }, onchange: keep }))),
    h('div', { className: 'row' }, item('birth', 'Birthday', openBirthday, '', birthText()), item('browser', 'Default browser', pickBrowser, '', S.settings.browser?.name || 'Not chosen'), item('startup', 'Launch on startup', () => { Sound.play('ok'); send('startup', { on: !S.startup }); }, '', S.startup ? 'On' : 'Off'), toggle('boot', 'Startup animation', on('boot')), toggle('fullscreen', 'Fullscreen', !!S.settings.fullscreen)),
    h('h3', {}, 'Clips'), h('div', { className: 'row' }, toggle('clips', 'Save clips', on('clips')), toggle('clipMic', 'Microphone in clips', S.settings.clipMic === true)), h('p', { className: 'note' }, on('clips') ? 'Hold Alt + ` in a game to save its last 30 seconds. While you play, Winii keeps only those 30 seconds, and only of the game.' : 'Turn this on to save the last 30 seconds of a game by holding Alt + `.'),
    h('h3', {}, 'Look and Sound'), themeRow(),
    h('div', { className: 'row' }, h('span', { className: 'rowname' }, 'Apps per page'), Object.keys(SIZES).map(n => item('per-' + n, n, () => { Sound.play('ok'); setting('perPage', +n); }, +n === (S.settings.perPage || 14) ? 'on' : ''))),
    h('div', { className: 'row' }, toggle('sound', 'Sound effects', on('sound')), toggle('music', 'Music', on('music')), item('songs', 'Your music', openSongs, '', bgSongs().length ? `${bgSongs().length} added` : 'None added'), item('saver', 'Screensaver', openSaver, '', saverText()), toggle('critters', 'Critters', on('critters')), toggle('bars', 'Winii volume and light bars', on('bars')), item('icons', 'Show or hide icons', openIcons, '', iconsOff().length ? `${iconsOff().length} hidden` : ''), toggle('player', 'Show mini player', on('player')), item('playreset', 'Reset mini player', resetPlayer)),
    h('h3', {}, 'Library'), h('div', { className: 'row' }, item('add', 'Add apps', openAdd), item('rescan', 'Look for new apps', () => send('rescan')), item('transfer', 'Transfer data', openTransfer), item('hidden', 'Hidden', openHidden, '', String(S.games.filter(g => g.hidden).length)), item('saves', 'Save backups', openSaveFolder, '', S.settings.saveFolder ? 'On' : 'Not set up'), item('scan', 'Scan all apps for art', () => { if (!S.artKey) return openKey(); if (SCAN) return; Sound.play('ok'); SCAN = { at: 0, total: 0 }; send('scanArt'); drawLayer(); }, '', scanText())),
    h('div', { className: 'row' }, h('span', { className: 'rowname' }, 'Groups'), S.groups.map(c => item('grp-' + c.id, c.name, () => editGroup(c), '', count(c.games.filter(byId).length))), item('newgrp', 'New group', () => editGroup(null)), item('showgrp', 'Show or hide groups', openGroupList, '', hiddenTabs().length ? `${hiddenTabs().length} hidden` : '')),
    h('h3', {}, 'Emulators'), h('div', { className: 'row' }, item('manage', 'Manage emulators', openManage, '', myEmus().some(needsUpdate) ? `${myEmus().filter(needsUpdate).length} to update` : String(myEmus().length)), S.systems.map(s => item('sys-' + s.id, s.name, () => openSystem(s), '', countGames(S.games.filter(g => g.group === "sys:" + s.id).length)))),
    h('h3', {}, 'Accounts'), h('div', { className: 'row' }, item('steamlib', 'Steam library', openSteamKey, '', S.steamKey ? 'Connected' : 'Not connected'), item('sgdb', 'SteamGridDB', openKey, '', S.artKey ? 'Connected' : 'Not connected'), item('discord', 'Discord settings', openDiscordSetup, '', S.discordApp ? 'Set up' : 'Not set up'), S.spotify ? item('spout', 'Disconnect Spotify', () => { send('spotifyOut'); toast('Spotify disconnected'); }, '', 'Connected') : item('spin', 'Connect Spotify', () => { while (layers.length) back(); openSpotify(); }, '', 'Not connected'), item('retro', 'RetroAchievements', openRetro, '', S.retroUser ? `Connected as ${S.retroUser}` : 'Not connected')),
    h('h3', {}, 'Updates'), updateRow(),
    h('h3', {}, 'PC'), connRow(),
    h('div', { className: 'row' }, item('winset', 'Windows settings', () => { Sound.play('ok'); send('windowsSettings'); }), item('taskman', 'Task Manager', () => { Sound.play('ok'); send('taskManager'); }), [['nvidia', 'NVIDIA Control Panel'], ['amd', 'AMD Software']].filter(([k]) => S.apps.includes(k)).map(([k, n]) => item('gpu-' + k, n, () => { Sound.play('ok'); send('openApp', { name: k }); })), rgbButton(), item('quit', 'Quit to Windows', () => send('quit'))))), 't-' + (S.settings.theme || 'lagoon'));
  layers.at(-1).close = keep; layers.at(-1).settings = true;
}
// SignalRGB opens if it's on this PC. If not, the same button gets it, then starts its setup
let RGB = { percent: -1 };
function rgbButton() {
  const go = op => { if (RGB.percent >= 0) return; Sound.play('ok'); send('rgb', { op }); };
  if (S.apps.includes('signalrgb')) return item('rgb', 'SignalRGB', () => go('open'));
  return RGB.percent >= 0 ? item('rgb', 'Downloading SignalRGB…', () => { }, '', RGB.percent + '%') : RGB.ready ? item('rgb', 'Install SignalRGB', () => go('install'), 'go') : item('rgb', 'Download SignalRGB', () => go('get'), '', 'Latest version');
}
function updateRow() {
  const m = S.me, busy = m.percent >= 0;
  return h('div', { className: 'row' }, h('span', { className: 'rowname' }, `Version ${m.version}`), m.latest ? item('wupdate', busy ? `Updating… ${m.percent}%` : `Update to ${m.latest}`, () => { if (S.me.percent >= 0) return; Sound.play('ok'); send('updateWinii'); }, 'go') : null,
    busy ? null : item('wcheck', m.asking ? 'Checking…' : 'Check for updates', () => { Sound.play('ok'); send('checkWinii'); }, '', m.asking ? '' : m.latest ? 'New version ready' : ''));
}
// The month first, then the day
const birthText = () => { const [m, d] = (S.settings.birthday || '').split('-').map(Number); return d ? new Date(2024, m - 1, d).toLocaleDateString([], { month: 'long', day: 'numeric' }) : 'Not set'; };
function openBirthday() {
  let month = 0; const [m0, d0] = (S.settings.birthday || '').split('-').map(Number), name = m => new Date(2024, m - 1, 1).toLocaleDateString([], { month: 'long' }), many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)), show = f => { layers.at(-1).focus = f; drawLayer(); };
  Sound.play('ok'); push(() => h('section', { className: 'panel small birth' }, h('div', { className: 'scroll' }, h('h2', {}, month ? `${name(month)} what?` : 'When is your birthday?'),
    h('div', { className: month ? 'bdays' : 'bmonths' }, month ? many(new Date(2024, month, 0).getDate(), d => item('bd-' + d, String(d), () => { Sound.play('ok'); setting('birthday', `${month}-${d}`); toast(`Your birthday is ${name(month)} ${d}`); back(); }, month === m0 && d === d0 ? 'on' : '')) : many(12, m => item('bm-' + m, name(m), () => { Sound.play('ok'); month = m; show('bd-' + (m === m0 ? d0 : 1)); }, m === m0 ? 'on' : ''))),
    h('div', { className: 'row' }, month ? item('bback', 'Change month', () => { Sound.play('ok'); const m = month; month = 0; show('bm-' + m); }) : null, d0 ? item('boff', 'Remove birthday', () => { Sound.play('ok'); setting('birthday', ''); back(); }) : null, item('bno', 'Cancel', back)))), 'bm-' + (m0 || 1));
}
let draft;
function openSystem(sys) {
  draft = sys ? { ...sys } : { id: '', name: '', exe: '', folder: '', exts: '', args: '{rom}' };
  let preset = 0, look = '';
  const presetName = i => PRESETS[i][3];
  const choose = i => {
    if (!draft.name || draft.name === presetName(preset)) draft.name = presetName(i); // keep a name the user typed
    preset = i; draft.exts = PRESETS[i][1]; draft.args = PRESETS[i][2]; Sound.play('ok'); closeMenu();
  };
  // The open dropdown is a search box: every word typed has to be in the emulator's or console's names
  const found = () => { const words = plain(look).split(' ').filter(Boolean); return PRESETS.map((p, i) => [plain(p[4]) + ' ', i]).filter(([n]) => words.every(w => n.includes(w))).sort((a, b) => whole(b[0], words) - whole(a[0], words)).map(x => x[1]); };
  const whole = (n, words) => words.filter(w => (' ' + n).includes(` ${w} `)).length; // "ps1" and "wii" put exact names first
  const choices = () => { const l = found(); return l.length ? l.map(i => item('type-' + i, PRESETS[i][0], () => choose(i), i === preset ? 'on' : '')) : [h('p', {}, 'No emulator matches that. "Other" works with any of them.'), item('type-0', 'Other', () => choose(0))]; };
  const openTypes = () => { const l = layers.at(-1); look = ''; l.menu = true; l.focus = 'look'; l.enter = () => choose(look.trim() ? found()[0] ?? 0 : preset); Sound.play('ok'); drawLayer(); };
  const text = (k, label) => h('label', { className: 'field' }, label, h('span', { className: 'item box', data: { f: '', k } }, h('input', { value: draft[k], spellcheck: false, oninput: e => draft[k] = e.target.value })));
  const pick = (k, label, cmd) => h('div', { className: 'field' }, label, item(k, h('div', { className: 'path' }, draft[k] || 'Choose…'), () => send(cmd, { field: k })));
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, sys ? sys.name : 'Add an emulator'),
    sys ? null : h('div', { className: 'field' }, 'Type', h('div', { className: 'select' },
      layers.at(-1).menu ? h('span', { className: 'item box', data: { f: '', k: 'look' } }, h('input', { value: look, placeholder: 'Type an emulator or console', ariaLabel: 'Search emulators', spellcheck: false, oninput: e => { look = e.target.value; const m = $('#overlay .menu'); m.replaceChildren(...choices()); m.scrollTop = 0; } }))
        : item('preset', PRESETS[preset][0], openTypes, 'arrow'),
      layers.at(-1).menu ? h('div', { className: 'menu' }, choices()) : null)),
    text('name', 'Name'), pick('exe', 'Emulator', 'pickExe'), pick('folder', 'Games folder', 'pickFolder'), text('exts', 'File types'), text('args', 'Launch options'),
    h('p', { className: 'note' }, '{rom} becomes the game file, {name} its name, and {folder} its folder. For cover art, put a picture with the same name as the game beside it or in a "covers" folder.'),
    h('div', { className: 'row' }, item('save', 'Save', () => send('saveSystem', { system: draft }), 'go'), sys ? item('rm', 'Remove', () => { send('removeSystem', { id: sys.id }); back(); toast(`${sys.name} removed. Your games and emulator are untouched.`); }) : null))), sys ? 'name' : 'preset');
}

// ---------- launching, messages, startup ----------
function launch(g) {
  Sound.play('launch'); Sound.music(false);
  const o = $('#starting'); o.querySelector('p').textContent = `Starting ${g.name}`; o.hidden = false;
  clearTimeout(starting); starting = setTimeout(stopStarting, 25000);
  setTimeout(() => send('launch', { id: g.id }), 550);
}
function stopStarting() { clearTimeout(starting); starting = 0; $('#starting').hidden = true; saverStarted(); if (active) Sound.music(true); }
let toastTimer;
function toast(text, error) { if (ROLE === 'main' && !active && !booting && !dnd()) send('noteOver', { text, error: !!error }); const t = $('#toast'); t.textContent = text; t.className = 'show' + (error ? ' err' : ''); if (error) Sound.play('err'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = error ? 'err' : '', error ? 6000 : 3200); }
function setActive(v) { if (ROLE !== 'main') { active = true; Plaza.calmly(!v); return Plaza.run(true); } active = v; if (!v) { okDown = 0; press = null; drop(true); } Plaza.run(v && !SAVER); if (!v && SAVER && !SAVER.starting && !PLAYED_ON) saverStop(true); if (PLAYED_ON && !PLAYED_ON.known && !PLAYED_ON.until) v ? PLAYED_ON.left && saverGameOver(PLAYED_ON.id) : PLAYED_ON.left = true; idleSince = performance.now(); if (!booting) Sound.music(v && !starting); }

function onMessage(m) {
  if (m.type === 'state') {
    const mine = drag && [S.orders[tab], S.folders[tab], S.tabs]; S = m; if (mine) { if (mine[0]) S.orders[tab] = mine[0]; S.folders[tab] = mine[1]; S.tabs = mine[2]; }
    applyTheme(); sendLook();
    const size = SIZES[S.settings.perPage] ? S.settings.perPage : 14;
    const st = document.body.style;  const tall = ROLE === 'top' ? .95 : ROLE === 'main' && S.screens?.dual ? .105 : SIZES[size][2]; st.setProperty('--top', tall * 100 + 'vh'); document.body.dataset.per = size; Plaza.deck(tall); Seasons.birthday(S.settings.birthday); Seasons.place(S.inUS !== false); Plaza.critters(on('critters')); Plaza.hello(S.settings.name);
    Sound.set({ sound: on('sound'), music: on('music') && ROLE === 'main' });
    drawTop(); loadSongs();
    if (S.spotify && !signedIn && layers.at(-1)?.music) setTimeout(() => { layers.at(-1).focus = 'sfind'; loadHome(); });
    screensChanged(); orderDock(); orderIcons(); placePlayer(); if (NOW) showLyrics();
    signedIn = S.spotify; const first = !loaded; loaded = true; render(); if (layers.length && !layers.at(-1).chat && !layers.at(-1).busy && document.activeElement?.tagName !== 'INPUT') drawLayer(); describe();
    skyAsk(); if (first && S.widgets?.some(w => w.kind === 'note')) send('pad', { op: 'list' });
    if (first) boot();
  }
  if (m.type === 'active') { setActive(m.on); if (m.on) setTimeout(slideNote, 900); if (m.on && layers.at(-1)?.game) send('achievements', { id: layers.at(-1).game }); }
  if (m.type === 'spotify') spotifyMessage(m);
  if (m.type === 'playing') playing(m.now);
  if (m.type === 'widgetPicked') widgetPicked(m);
  if (m.type === 'relay') relayed(m.data);
  if (['net', 'joined', 'speed', 'bt', 'btfound', 'btcode', 'btpaired', 'audio', 'displays', 'displaysChanged', 'displaysUndone', 'wireless'].includes(m.type)) connectionsMessage(m);
  if (m.type === 'photos') photosMessage(m);
  if (m.type === 'photoRenamed') photoRenamed(m);
  if (m.type === 'snapped') snapped(m);
  if (m.type === 'clipped') clipped(m);
  if (m.type === 'vlcFailed') VLC_ON.get(m.id)?.failed(m.text);
  if (m.type === 'captions') captionsMessage(m);
  if (m.type === 'speech') speechMessage(m);
  if (m.type === 'editing' || m.type === 'edited') editMessage(m);
  if (m.type === 'filesAdded') filesAdded(m);
  if (m.type === 'link') linkMessage(m);
  if (m.type === 'battery') batteryMessage(m);
  if (m.type === 'light') lightMessage(m);
  if (m.type === 'browsers') browsersMessage(m.list);
  if (m.type === 'windows') windowsMessage(m.list);
  if (m.type === 'lyrics') lyricsMessage(m);
  if (m.type === 'beat') Plaza.heard(m.bpm, m.ago);
  if (m.type === 'toast') toast(m.text, m.error);
  if (m.type === 'retro') retroMessage(m);
  if (m.type === 'weather') weatherMessage(m);
  if (m.type === 'pads') padsMessage(m); if (m.type === 'padText') padTextMessage(m); if (m.type === 'padSaved') padSavedMessage(m); if (m.type === 'padFailed') padFailed(m); if (m.type === 'padRenamed') padRenamed(m);
  if (m.type === 'gameClosed') stopStarting(); if (m.type === 'gameBegan') saverGameOn(m); if (m.type === 'gameEnded') saverGameOver(m.id);
  if (m.type === 'picked') { draft[m.field] = m.path; if (m.field === 'exe' && !draft.name) draft.name = m.path.split('\\').pop().replace(/\.exe$/i, ''); drawLayer(); }
  if (m.type === 'systemSaved' || m.type === 'groupSaved' || m.type === 'keySaved' || m.type === 'renamed') { if (savedFrom && layers.at(-1) === savedFrom) back(); savedFrom = null; }
  if (m.type === 'artFound' && art?.id === m.id && art.kind === m.kind) { Object.assign(art, m); if (layers.at(-1)?.art) drawLayer(); }
  if (m.type === 'achievements') { ACH[m.id] = m; if (layers.at(-1)?.game === m.id || layers.at(-1)?.achs === m.id) drawLayer(); }
  if (m.type === 'scan') { SCAN = m.total ? m : null; const e = $('#overlay [data-k=scan] em'); if (e) e.textContent = scanText(); }
  if (m.type === 'themeFile') importTheme(m.text);
  if (m.type === 'rgb') { RGB = m; if (S) { S.apps = [...S.apps.filter(a => a !== 'signalrgb'), ...(m.here ? ['signalrgb'] : [])]; if (layers.at(-1)?.settings && document.activeElement?.tagName !== 'INPUT') drawLayer(); } } if (m.type === 'programs') programsMessage(m.list); if (m.type === 'installs') installsMessage(m.list); if (m.type === 'transfer') transferMessage(m); if (m.type === 'winii' && S) { S.me = m.me; if (layers.at(-1)?.settings && document.activeElement?.tagName !== 'INPUT') drawLayer(); } if (m.type === 'installed') installedMessage(m); if (m.type === 'github') githubMessage(m); if (m.type === 'shopAdded') shopAddedMessage(m); if (m.type === 'saves') savesMessage(m); if (m.type === 'gamepads') gamepadsMessage(m); if (m.type === 'wii') wiiMessage(m);
  if (m.type === 'note') slideNote(m.note);
  if (m.type === 'noteOpen') { openNote(m.note); send('notesSeen'); }
  if (m.type === 'downloads') { S.downloads = m.list; drawTop(); updateFills(); if (layers.at(-1)?.downloads || byId(layers.at(-1)?.game)?.update || layers.at(-1)?.game && !byId(layers.at(-1).game)?.installed) drawLayer(); }
  if (m.type === 'shop') shopMessage(m);
  if (m.type === 'siteClosed') back();
  if (m.type === 'ringing') saverStop(true); if (m.type === 'ringing') ring(m.id, m.name);
  if (m.type === 'call') {
    const had = CALL; CALL = m.call; const i = layers.findIndex(l => l.call);
    if (CALL && !had) openCall(); else if (!CALL && i >= 0) { layers.splice(i, 1); drawLayer(); drawChat(); } else if (layers.at(-1)?.call || ((layers.at(-1)?.discord || layers.at(-1)?.chat) && !had !== !CALL)) drawLayer();
  }
  if (m.type === 'friends') { const same = JSON.stringify(FR); FR = { ...m, loading: false }; if (layers.at(-1)?.discord && dcTab === 'friends' && JSON.stringify(FR) !== same) drawLayer(); }
  if (m.type === 'chat' && m.id === CHAT.id) { CHAT.lines = m.lines; CHAT.error = m.error; drawChat(); }
  if (m.type === 'said' && m.id === CHAT.id) { CHAT.sending = false; if (m.ok) { CHAT.text = ''; const i = $('#overlay .dc-pad input'); if (i) i.value = ''; } }
  if (m.type === 'discord') {
    const same = JSON.stringify(DC); DC = { ...DC, ...Object.fromEntries(Object.entries(m).filter(([k, v]) => !(v === null && ['guilds', 'channels', 'guild'].includes(k)))), loading: false };
    if (layers.at(-1)?.discord && dcTab === 'servers' && JSON.stringify(DC) !== same) drawLayer();
  }
  if (m.type === 'artSaved') { if (layers.at(-1)?.art) back(); toast('Art saved'); }
}
function boot() { if (!on('boot') || ROLE !== 'main') return endBoot(); $('#boot').classList.add('go'); Sound.play('boot'); setTimeout(endBoot, 2900); }
function endBoot() { if (!booting || !loaded) return; booting = false; const wish = Seasons.wish(); if (wish) setTimeout(() => Plaza.chorus(wish, 5), 900); $('#boot').classList.add('done'); Sound.music(active); setTimeout(slideNote, 900); }
const dateNow = () => new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
function clock() { $('#clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); $('#date').textContent = dateNow(); placeClock(); }
// How far the clock travels to the middle, and how much room it leaves for the icons
function placeClock() { const c = $('#clock'), s = $('#status').style; s.setProperty('--cx', innerWidth / 2 - c.offsetLeft - c.offsetWidth / 2 + 'px'); s.setProperty('--cw', c.offsetWidth + parseFloat(getComputedStyle(c).marginLeft) + parseFloat(getComputedStyle($('#status')).columnGap) + 'px'); }
Sound.onTrackError(f => toast(`Winii couldn't play ${f}`, true));
clock(); setInterval(clock, 1000);
let early = []; // anything that arrives before every script is in waits
host?.addEventListener('message', e => { if (early) early.push(e.data); else onMessage(e.data); });
addEventListener('load', () => { Plaza.run(true); render(); const was = early; early = null; was.forEach(onMessage); send('ready'); }); // once every script is in

$('#find input').addEventListener('input', e => { idle = false; cur = 'find'; search(e.target.value); });
$('#tabs').addEventListener('scroll', tabEdges); addEventListener('resize', () => { tabEdges(); placeClock(); });
