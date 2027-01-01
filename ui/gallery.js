// The gallery: pictures, and videos with the last 30 seconds of a game saved by holding Alt + `, laid out like a console's main menu that scrolls down.
let PHOTOS = null, favsOnly = false, vidsOn = false, vidLook = '', VID = null; const photoUrl = (p, size) => `/photo/${size}/${encodeURIComponent(p.file)}?v=${p.v}`, photoDo = (op, p, more = {}) => send('photo', { op, file: p.file, ...more });
const PIC = { copy: 'M9 9h10v10H9zM5 15V5h10', fav: 'M12 20s-7.500-4.700-7.500-10.200A4.300 4.300 0 0 1 12 7.200a4.300 4.300 0 0 1 7.500 2.600C19.500 15.300 12 20 12 20z', delete: 'M5 7h14M9.500 7V4.500h5V7M7 7l1 12.500h8L17 7M10.500 10.500v5.500M13.500 10.500v5.500', back: 'M14.500 5 7.500 12l7 7', crop: 'M7 3v14h14M3 7h14v14' };
function openGallery() {
  setDock(false); if (layers.some(l => l.gallery) || booting || starting || drag) return; favsOnly = vidsOn = false; vidLook = ''; send('photos');
  push(galleryView, 'g-back'); Object.assign(layers.at(-1), { gallery: true, page: true, extra: () => photoMenu(photoAt(focused()?.dataset.k)), context: e => { const p = photoAt(e.target.closest?.('.photo')?.dataset.k); if (!p) return false; photoMenu(p); return true; } });
}
const photoAt = k => (PHOTOS || []).find(p => 'ph-' + p.file === k), shownPhotos = () => (words => (PHOTOS || []).filter(p => !!p.video === vidsOn && (!favsOnly || p.fav) && words.every(w => plain(p.name).includes(w))))(vidsOn ? plain(vidLook).split(' ').filter(Boolean) : []);
function photosMessage(m) {
  const first = !PHOTOS || layers.at(-1)?.focus === 'g-back'; PHOTOS = m.list; if (layers.at(-1)?.pickshots) drawLayer(); const g = layers.find(l => l.gallery); if (!g) return; g.keyTaken = m.keyTaken;
  const v = layers.find(l => l.viewer); if (v && !PHOTOS.some(p => p.file === v.viewer)) layers.splice(layers.indexOf(v), 1); // it was deleted
  const all = shownPhotos(); if (first && all.length) g.focus = 'ph-' + all[0].file; else if (g.focus?.startsWith('ph-') && !all.some(p => 'ph-' + p.file === g.focus)) g.focus = all.length ? 'ph-' + all[Math.min(g.spot || 0, all.length - 1)].file : 'g-back';
  if (document.activeElement?.tagName !== 'INPUT') drawLayer(); else if (layers.at(-1) === g) gridAgain();
}
function photoRenamed(m) { const v = layers.find(l => l.viewer === m.from); if (v) v.viewer = m.to; const g = layers.find(l => l.gallery); if (g?.focus === 'ph-' + m.from) g.focus = 'ph-' + m.to; const p = (PHOTOS || []).find(p => p.file === m.from); if (p) { p.file = m.to; p.name = m.to.replace(/\.\w+$/, ''); } if (VID?.file === m.from) VID.file = m.to; if (CAPS?.file === m.from) CAPS.file = m.to; }
const quick = (k, label, p, solid) => h('button', { className: 'quick' + (solid ? ' lit' : ''), tabIndex: -1, title: label, ariaLabel: label, onclick: e => { e.stopPropagation(); keepSpot(p); Sound.play(k === 'fav' ? 'fav' : 'move', 3); photoDo(k, p); } }, svg(PIC[k], solid));
function keepSpot(p) { const g = layers.find(l => l.gallery); if (g) g.spot = shownPhotos().indexOf(p); }
const photoTile = p => h('div', { className: 'item photo', role: 'button', ariaLabel: p.name, data: { f: '', k: 'ph-' + p.file }, onclick: () => openPhoto(p) }, h('span', { className: 'pframe' }, h('img', { src: photoUrl(p, 'thumb'), alt: '', loading: 'lazy', draggable: false }), p.video ? h('span', { className: 'ct-playmark' }) : null), p.fav ? h('span', { className: 'pheart' }, '♥') : null,
  h('span', { className: 'quicks' }, quick('copy', 'Copy', p), quick('fav', p.fav ? 'Remove from favorites' : 'Favorite', p, p.fav), quick('delete', 'Delete', p)), h('span', { className: 'pname' }, p.name));
function gridAgain() { $('.gallery .scroll')?.replaceChildren(...galleryGrid()); }
function galleryGrid() {
  const all = shownPhotos(), empty = PHOTOS && !all.length, taken = layers.find(l => l.gallery)?.keyTaken;
  return [h('div', { className: 'photos' }, all.map(photoTile), Array.from({ length: Math.max(all.length < 12 ? 12 - all.length : (4 - all.length % 4) % 4, 0) }, () => h('span', { className: 'pslot' }))), empty ? h('p', { className: 'pempty' }, vidsOn && vidLook.trim() ? 'Nothing matches that.' : favsOnly ? `No favorites yet. Hover over a ${vidsOn ? 'video' : 'picture'} and click its heart.` : vidsOn ? on('clips') ? 'No videos yet. Hold Alt + ` in a game to save its last 30 seconds, or add your own.' : 'No videos yet. Add your own with the button above.' : 'No pictures yet. Press Alt + ` anywhere to take a screenshot, or add your own.') : null, taken ? h('p', { className: 'pwarn' }, 'Another app is using Alt + `, so the shortcut won\'t work until that app is closed and Winii is opened again.') : null].filter(Boolean);
}
const galleryTab = v => { if (vidsOn === v) return; vidsOn = v; Sound.play('page'); const g = layers.at(-1); g.drawn = false; g.at = 0; g.focus = v ? 'g-vids' : 'g-pics'; drawLayer(); };
function galleryView() {
  const now = new Date();
  const round = (k, label, go, icon, cls = '') => h('button', { className: 'item round ' + cls, tabIndex: -1, title: label, ariaLabel: label, data: { f: '', k }, onclick: go }, svg(PIC[icon], cls === 'on'));
  return h('section', { className: 'gallery' }, h('div', { className: 'gtop' }, item('g-pics', 'Pictures', () => galleryTab(false), vidsOn ? '' : 'on'), item('g-vids', 'Videos', () => galleryTab(true), vidsOn ? 'on' : ''),
    vidsOn ? [h('span', { className: 'item box gfind', data: { f: '', k: 'g-find' } }, h('input', { value: vidLook, placeholder: 'Search your videos', ariaLabel: 'Search your videos', spellcheck: false, oninput: e => { vidLook = e.target.value; gridAgain(); $('.gallery .scroll').scrollTop = 0; } })), item('g-add', 'Add videos', () => { Sound.play('ok'); send('addVideos'); }, 'go')] : item('g-add', 'Add pictures', () => { Sound.play('ok'); send('addPictures'); }, 'go gadd')), h('div', { className: 'scroll' }, galleryGrid()),
    h('div', { className: 'gbar' }, barShape(), round('g-back', 'Back', () => back(), 'back'), h('div', { className: 'gclock' }, h('b', {}, now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), h('span', {}, now.toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }))), round('g-fav', favsOnly ? vidsOn ? 'Show all videos' : 'Show all pictures' : 'Show favorites', () => { favsOnly = !favsOnly; Sound.play('page'); layers.at(-1).drawn = false; layers.at(-1).focus = 'g-fav'; drawLayer(); }, 'fav', favsOnly ? 'on' : '')));
}
// The curved bar along the bottom
function barShape() { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = 'M-10 26H285C360 26 360 78 435 78H845C920 78 920 26 995 26H1290'; s.setAttribute('viewBox', '0 0 1280 150'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true'); for (const [d, c] of [[line + 'V160H-10z', 'gfill'], [line, 'gline']]) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); p.setAttribute('class', c); s.append(p); } return s; }
setInterval(() => { const b = $('.gclock b'); if (b) b.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }, 5000);

// ---------- one picture, full screen ----------
let restTimer = 0; // the buttons step aside when nothing moves
function wakeViewer() { const v = $('.viewer'); if (!v) return; v.classList.remove('rest'); clearTimeout(restTimer); restTimer = setTimeout(() => $('.viewer')?.classList.add('rest'), 2800); }
addEventListener('mousemove', wakeViewer); addEventListener('keydown', wakeViewer, true);
function openPhoto(p) { Sound.play('ok'); keepSpot(p); push(() => photoView(p), 'v-back'); Object.assign(layers.at(-1), { viewer: p.file, page: true, close: () => { VID?.el.pause(); VID = null; if (CAPS && !CAPS.done) { send('captions', { op: 'stop' }); CAPS = null; } }, extra: () => photoMenu(PHOTOS.find(x => x.file === layers.at(-1)?.viewer)), context: () => { photoMenu(PHOTOS.find(x => x.file === layers.at(-1)?.viewer)); return true; } }); drawLayer(); wakeViewer(); }
function photoView(first) {
  const p = PHOTOS.find(x => x.file === (layers.find(l => l.viewer)?.viewer || first.file)); if (!p) return h('section', { className: 'viewer' }, h('div', { className: 'scroll' }));
  setTimeout(() => { wakeViewer(); askCaps(p); }); return h('section', { className: 'viewer' }, p.video ? videoOf(p) : h('img', { src: photoUrl(p, 'full'), alt: p.name, draggable: false }), h('h2', {}, p.name), p.video ? h('p', { className: 'capsay', hidden: true }, 'Making captions…') : null, h('div', { className: 'scroll vbar' }, h('div', { className: 'row' }, item('v-back', 'Back', () => back()), item('v-copy', 'Copy', () => photoDo('copy', p)), item('v-fav', p.fav ? 'Favorited ♥' : 'Favorite', () => { Sound.play('fav'); photoDo('fav', p); }, p.fav ? 'on' : ''), item('v-name', 'Rename', () => renamePhoto(p)), item('v-art', 'Use for an app', () => artFrom(p)), canEdit(p) ? item('v-edit', p.video ? 'Cut and crop' : 'Crop', () => openEdit(p)) : null, p.video ? item('v-cap', 'Captions', () => { Sound.play('ok'); setCaps(!capsOn()); askCaps(p); }, capsOn() ? 'on' : '', capsOn() ? 'On' : 'Off') : null, item('v-save', 'Save to…', () => photoDo('save', p)), item('v-del', 'Delete', () => { keepSpot(p); photoDo('delete', p); }))));
}
// The same player stays through redraws, so a favorite or a new name doesn't start the video over
function videoOf(p) {
  if (VID?.file === p.file) { const e = VID.el, going = !e.paused && !e.ended; if (going) setTimeout(() => { if (VID?.el === e && e.isConnected && !ED) e.play().catch(() => {}); }); return e; }
  const el = h('video', { src: photoUrl(p, 'full'), controls: true, autoplay: true }), track = el.addTextTrack('captions', 'Captions'); track.mode = capsOn() ? 'showing' : 'hidden'; VID?.el.pause(); VID = { file: p.file, el, track };
  el.textTracks.onchange = () => { const on = track.mode === 'showing'; if (VID?.el === el && el.isConnected && on !== capsOn()) { setCaps(on); askCaps(p); } }; return el; // the player has its own captions button too
}
function photoMenu(p) {
  if (!p) return; keepSpot(p); const viewing = layers.at(-1)?.viewer;
  sheet(p.name, () => [viewing ? null : item('o-open', 'View full screen', does(() => openPhoto(p))), item('o-copy', 'Copy', does(() => photoDo('copy', p))), item('o-fav', p.fav ? 'Remove from favorites' : 'Favorite', does(() => photoDo('fav', p))), item('o-name', 'Rename', does(() => renamePhoto(p))), canEdit(p) ? item('o-edit', p.video ? 'Cut and crop' : 'Crop', does(() => openEdit(p))) : null, item('o-box', 'Set as box art', does(() => pickGame(p, 'box'))), item('o-ban', 'Set as banner', does(() => pickGame(p, 'banner'))), item('o-save', 'Save to…', does(() => photoDo('save', p))), item('o-del', 'Delete', does(() => photoDo('delete', p)))], viewing ? 'o-copy' : 'o-open');
}
function artFrom(p) { sheet('Use for an app', () => [item('a-box', 'Box art', does(() => pickGame(p, 'box'))), item('a-ban', 'Banner', does(() => pickGame(p, 'banner')))], 'a-box'); }
function renamePhoto(p) {
  let name = p.name; const save = () => { if (!name.trim()) return toast(`Give the ${p.video ? 'video' : 'picture'} a name first`, true); back(); if (name.trim() !== p.name) photoDo('rename', p, { to: name }); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, p.video ? 'Rename video' : 'Rename picture'), h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'name' } }, h('input', { value: name, maxLength: 80, spellcheck: false, oninput: e => name = e.target.value }))), h('div', { className: 'row' }, item('save', 'Save', save, 'go')))), 'name'); layers.at(-1).enter = save;
}
// Choosing which game or app gets the picture. Typing narrows the list
function pickGame(p, kind) {
  let look = ''; const found = () => { const words = plain(look).split(' ').filter(Boolean); return S.games.filter(g => !g.hidden && words.every(w => plain(g.name).includes(w))).sort((a, b) => (a.group === 'apps') - (b.group === 'apps') || !a.installed - !b.installed || a.name.localeCompare(b.name)); };
  const use = async g => { let data; if (p.video) try { data = await videoFrame(p); } catch { return toast('Winii can\'t open this video', true); } back(); photoDo('art', p, { game: g.id, kind, data }); }, rows = () => { const l = found(); return l.length ? l.map((g, i) => item('pg-' + i, g.name, () => use(g), '', g.group === 'apps' ? 'App' : g.source)) : [h('p', {}, 'Nothing matches that.')]; };
  push(() => h('section', { className: 'panel small sheet pickgame' }, h('div', { className: 'pgtop' }, h('h2', {}, kind === 'banner' ? 'Set as the banner for…' : 'Set as the box art for…'), h('span', { className: 'item box find', data: { f: '', k: 'pgfind' } }, h('input', { value: look, placeholder: 'Search your apps', ariaLabel: 'Search your apps', spellcheck: false, oninput: e => { look = e.target.value; const m = $('.pickgame .menulist'); m.replaceChildren(...rows()); $('.pickgame .scroll').scrollTop = 0; } }))), h('div', { className: 'scroll' }, h('div', { className: 'menulist' }, rows()))), 'pgfind');
  layers.at(-1).enter = () => { const g = found()[0]; if (g && look.trim()) use(g); };
}
function snapped(m) { if (m.ok) { Sound.play('note'); toast('Screenshot saved to your gallery'); } else toast('That app doesn\'t let Windows take a picture of it', true); }
