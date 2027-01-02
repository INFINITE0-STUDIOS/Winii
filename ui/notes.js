// The icons beside the clock, notifications, downloads, hidden games and the Steam library key. Uses the helpers in app.js.
const dnd = () => !!S.settings.dnd;
function drawTop() {
  const q = S.downloads || [], dl = $('#dl'); dl.hidden = !q.length;
  $('#dlcount').textContent = q.length > 1 ? q.length : ''; dl.classList.toggle('moving', q.some(d => d.state === 'downloading' || d.state === 'installing'));
  dl.setAttribute('aria-label', `Downloads: ${q.length}`);
  const unseen = (S.notes || []).filter(n => !n.seen).length, bell = $('#bell');
  bell.classList.toggle('new', !!unseen); bell.classList.toggle('off', dnd()); bell.setAttribute('aria-label', unseen ? `Notifications: ${unseen} new` : 'Notifications');
}
$('#bell').onclick = () => openNotes(); $('#dl').onclick = () => openDownloads(); $('#gear').onclick = () => { setDock(false); openSettings(); };

const NOTE_ICON = { achievement: '★', download: '↓', message: '✉', chatii: '✉', missed: '☎', event: '◷', update: '↑' };
function ago(ms) { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} hr ago` : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }); }
const noteFace = n => [h('i', { className: 'nicon ' + n.kind }, n.kind === 'battery' ? batteryIcon('battery', 1) : NOTE_ICON[n.kind] || '!'), h('span', { className: 'who' }, n.title, h('small', {}, n.text))];
function openNotes() {
  setDock(false); send('notesSeen');
  push(() => h('section', { className: 'panel notes' }, h('div', { className: 'scroll' }, h('h2', {}, 'Notifications'),
    h('div', { className: 'row' }, item('dnd', 'Do not disturb', () => { Sound.play('ok'); setting('dnd', !dnd()); }, dnd() ? 'on' : '', dnd() ? 'On' : 'Off')),
    dnd() ? h('p', { className: 'note' }, 'New notifications wait here without popping up or making a sound. Calls won\'t ring.') : null,
    (S.notes || []).length ? h('div', { className: 'notelist' }, S.notes.flatMap(n => [
      h('div', { className: 'noterow' }, item('n-' + n.id, [...noteFace(n), h('small', { className: 'when' }, ago(n.when))], () => openNote(n), 'notecard'),
        h('button', { className: 'item x', tabIndex: -1, ariaLabel: 'Dismiss', data: { f: '', k: 'x-' + n.id }, onclick: () => { Sound.play('back'); send('dismiss', { id: n.id }); } }, '✕'))])) : h('p', { className: 'note' }, 'Nothing here right now.'))), 'dnd');
  layers.at(-1).notes = true;
}
function openNote(n) {
  if (n.kind === 'event') return findEvent(n.target) ? openEvent(n.target) : toast('That event was deleted');
  if (n.kind === 'battery') return openGamepads();
  if (n.kind === 'update' && n.target === 'winii') { openSettings(); if (S.me.latest) { layers.at(-1).focus = 'wupdate'; drawLayer(); } return; }
  if (n.kind === 'update' && n.target === 'programs') return openManage();
  if (n.kind === 'chatii') { if (n.target.startsWith('post:') && CT.home) return ctPostPage(ctMe().id, n.target.slice(5)); if (n.target === 'friends' || !ctRoom(n.target)) return openChatii(); return ctOpenRoom(n.target); }
  if (n.kind === 'message' || n.kind === 'missed') { const name = n.kind === 'message' ? n.title : n.text; return openChat((FR.list || []).find(f => f.id === n.target) || { id: n.target, name, picture: '' }); }
  if (!byId(n.target)) return toast('That app isn\'t in Winii anymore');
  openGame(n.target); if (n.kind === 'achievement') openAchievements(n.target);
}
// A new one slides in under the icons, waits a moment and slides away. Ones that arrive during a game wait until the user is back.
const waiting = []; let sliding = false;
function slideNote(n) { if (ROLE !== 'main') return; if (n) waiting.push(n); if (!active && !booting) { if (waiting.length && !dnd()) { waiting.forEach(x => send('noteOver', { id: x.id })); Sound.play('note'); } waiting.length = 0; return; } if (sliding || !waiting.length || booting) return; // another app is in front: shown over it instead
  if (dnd()) { waiting.length = 0; return; }
  if (layers.at(-1)?.notes) { waiting.length = 0; send('notesSeen'); return; }
  const next = waiting.shift(), el = $('#slide'); sliding = true;
  el.replaceChildren(...noteFace(next)); el.onclick = () => { el.classList.remove('show'); openNote(next); send('notesSeen'); };
  const app = next.kind === 'event' && byId((S.events || []).find(e => e.id === next.target)?.app); if (app) el.append(h('button', { className: 'item go slidego', tabIndex: -1, onclick: e => { e.stopPropagation(); el.classList.remove('show'); send('notesSeen'); openGame(app.id); } }, 'Open'));
  el.classList.add('show'); Sound.play('note');
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => { sliding = false; slideNote(); }, 450); }, next.kind === 'event' ? 8000 : 2200);
}
function openDownloads() {
  setDock(false);
  const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.round(b / 1e6) + ' MB', word = { downloading: 'Downloading', installing: 'Installing', paused: 'Paused', waiting: 'Waiting' };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Downloads'),
    (S.downloads || []).length ? h('div', { className: 'dls' }, S.downloads.map((d, i) => h('div', { className: 'item dlrow', data: { f: '', k: 'd-' + d.id }, onclick: () => byId(d.id) && openGame(d.id) },
      h('b', { className: 'num' }, i + 1), h('span', { className: 'who' }, d.name, h('small', {}, word[d.state] + (d.percent < 0 ? ' in Epic' : d.total ? `: ${size(d.done)} of ${size(d.total)}` : ''))),
      d.percent < 0 ? null : h('div', { className: 'bar' }, h('i', { style: `width:${d.percent}%` })), d.percent < 0 ? null : h('b', {}, d.percent + '%')))) : h('p', { className: 'note' }, 'Nothing is downloading.'),
    h('div', { className: 'row' }, item('steamdl', 'Manage in Steam', () => send('openDownloads'))))), null);
  layers.at(-1).downloads = true;
}
function openHidden() {
  let look = ''; const all = () => S.games.filter(x => x.hidden), found = () => { const words = plain(look).split(' ').filter(Boolean); return all().filter(g => words.every(w => plain(g.name).includes(w))); };
  const rows = () => { const l = found(); return l.length ? l.map((x, i) => tile(x, i)) : [h('p', { className: 'note' }, 'Nothing matches that.')]; };
  push(() => h('section', { className: 'panel folderp hiddenp' }, h('div', { className: 'scroll' }, h('h2', {}, 'Hidden'), all().length ? [h('span', { className: 'item box find', data: { f: '', k: 'hfind' } }, h('input', { value: look, placeholder: 'Search hidden apps', ariaLabel: 'Search hidden apps', spellcheck: false, oninput: e => { look = e.target.value; $('.hiddenp .tilegrid').replaceChildren(...rows()); } })), h('div', { className: 'tilegrid' }, rows())] : h('p', { className: 'note' }, 'You haven\'t hidden any apps.'))), null);
  layers.at(-1).enter = () => { const g = found()[0]; if (g && look.trim()) openGame(g.id); };
}
function openSteamKey() {
  let key = '';
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Your Steam library'),
    h('p', { className: 'note' }, S.steamKey ? 'Connected. Games you own but haven\'t installed are in the Not Installed group.' : 'Open Steam\'s key page and sign in. For the domain name, type localhost. Then paste your key here.'),
    h('label', { className: 'field' }, 'Steam key', h('span', { className: 'item box', data: { f: '', k: 'key' } }, h('input', { type: 'password', autocomplete: 'off', value: key, spellcheck: false, oninput: e => key = e.target.value }))),
    h('div', { className: 'row' }, item('save', 'Save', () => send('saveSteam', { key }), 'go'), item('site', 'Open Steam\'s key page', () => send('openSteamKey')),
      S.steamKey ? item('rm', 'Remove key', () => { send('removeSteam'); back(); toast('Steam key removed'); }) : null))), 'key');
}
function uninstall(g) {
  if (g.group === 'steam') { toast('Steam will ask you to confirm'); return send('uninstall', { id: g.id }); }
  if (g.group === 'epic') { toast(`Find ${g.name} in your Epic library, then choose Uninstall`); return send('uninstall', { id: g.id }); }
  if (g.group === 'apps' && g.remove !== 'store') {
    if (g.remove === 'settings') { toast(`Find ${g.name} in this list to uninstall it`); return send('uninstall', { id: g.id }); }
    // Some apps are only a piece of a bigger program, and uninstalling means the whole thing
    const words = s => s.toLowerCase().match(/[a-z]{3,}/g) || [], part = !words(g.name).some(w => words(g.remover).includes(w));
    push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, part ? `Uninstall all of ${g.remover}?` : `Uninstall ${g.name}?`), h('p', { className: 'note' }, part ? `${g.name} is part of ${g.remover}, so this removes that whole program. It may start right away.` : `This runs the uninstaller for ${g.remover}. Some ask you again first, but some start removing it right away.`),
      h('div', { className: 'row' }, item('yes', 'Uninstall', () => { back(); back(); send('uninstall', { id: g.id }); }), item('no', 'Keep it', back, 'go')))), 'no');
    return;
  }
  if (g.group === 'xbox' || g.group === 'apps') {
    push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Uninstall ${g.name}?`), h('p', { className: 'note' }, g.group === 'apps' ? 'This removes the app and its data from your PC. You can install it again from the Microsoft Store.' : 'This removes the game from your PC. Saves that aren\'t backed up online may be deleted too. You can install it again from the Xbox app or Microsoft Store.'),
      h('div', { className: 'row' }, item('yes', 'Uninstall', () => { back(); back(); send('uninstall', { id: g.id }); }), item('no', 'Keep it', back, 'go')))), 'no');
    return;
  }
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Move ${g.name} to the Recycle Bin?`), h('p', { className: 'note' }, 'You can restore it from there. Your saves and the emulator aren\'t touched.'),
    h('div', { className: 'row' }, item('yes', 'Move it', () => { back(); back(); send('uninstall', { id: g.id }); }), item('no', 'Keep it', back, 'go')))), 'no');
}
