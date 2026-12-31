// Save backups, the controllers page, and the colors for the menu that opens over a game. Uses the helpers in app.js.

// ---------- save backups ----------
let SAVED = {}; // the game whose backups are showing
const savesFor = g => g && (g.rom || !!progFor(g.id)), saveWhen = ms => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
function openSaveFolder() {
  const at = () => S.settings.saveFolder;
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Save backups'),
    h('p', { className: 'note' }, at() ? `After you play an emulator game or a recompile, Winii copies its saves to ${at()}. Each game keeps its 10 newest.` : 'Winii can copy your emulator and recompile saves somewhere safe after you play. Choose where to keep them, such as a folder on another drive.'),
    at() ? h('p', { className: 'note' }, 'To go back to an older one, open the game\'s page and choose Save backups. Emulator save states aren\'t included.') : null,
    h('div', { className: 'row' }, item('sfolder', at() ? 'Change folder' : 'Choose a folder', () => { Sound.play('ok'); send('saveFolder'); }, 'go'), at() ? item('sopen', 'Open folder', () => { Sound.play('ok'); send('openSaves'); }) : null, at() ? item('sstop', 'Turn off', () => { Sound.play('back'); send('stopSaves'); toast('Winii won\'t back up saves anymore. The ones you have are still there.'); }) : null))), 'sfolder');
}
function openSaves(g) {
  if (!S.settings.saveFolder) return openSaveFolder(); SAVED = { id: g.id, list: null }; send('saves', { id: g.id });
  push(() => h('section', { className: 'panel small savesp' }, h('div', { className: 'scroll' }, h('h2', {}, `Save backups for ${g.name}`),
    !SAVED.list ? h('p', { className: 'note' }, 'Looking…') : SAVED.list.length ? [h('p', { className: 'note' }, 'Pick one to go back to it.'), h('div', { className: 'menulist' }, SAVED.list.map((s, i) => item('sv-' + s.when, saveWhen(s.when), () => restoreSave(g, s), '', s.undo ? 'Before a restore' : i === 0 ? 'Newest' : '')))]
      : h('p', { className: 'note' }, 'None yet. Winii makes one after you save in the game and close it.'))), null);
  layers.at(-1).saves = true;
}
function restoreSave(g, s) {
  Sound.play('ok');
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Go back to this save?'), h('p', { className: 'note' }, `${g.name} goes back to ${saveWhen(s.when)}. The save you have now is backed up first, so you can undo this.`),
    s.shared ? h('p', { className: 'note' }, 'This is a memory card, so any other games on it go back too.') : null,
    h('div', { className: 'row' }, item('yes', 'Restore it', () => { back(); send('restoreSave', { id: g.id, when: s.when }); }), item('no', 'Cancel', back, 'go')))), 'no');
}
function savesMessage(m) { if (m.id !== SAVED.id) return; SAVED.list = m.list; if (layers.at(-1)?.saves) { layers.at(-1).focus ||= m.list[0] ? 'sv-' + m.list[0].when : null; drawLayer(); } }

// ---------- the menu over a running game is drawn by Windows, so it's told the theme's colors ----------
let lookSent = '';
function sendLook() {
  if (ROLE !== 'main') return; const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), css = getComputedStyle(document.body), look = {};
  for (const [k, v] of [['panel', 'panel'], ['ink', 'ink'], ['soft', 'soft'], ['g1', 'g1'], ['g2', 'g2'], ['accent', 'accent'], ['accentInk', 'accent-ink']]) { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css.getPropertyValue('--' + v).trim(); c.fillRect(0, 0, 1, 1); look[k] = '#' + [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join(''); }
  const s = JSON.stringify(look); if (s !== lookSent) { lookSent = s; send('menuLook', { look }); }
}
