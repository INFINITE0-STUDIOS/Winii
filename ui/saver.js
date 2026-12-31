// The screensaver: banner art from the user's games, one after another. With two displays, one has the art and the other the logo and button.
let SAVER = null, saverDeck = [], idleSince = performance.now(), saverWait = 0; // SAVER: what's showing, or null
const saverSet = () => ({ on: false, after: 300, every: 15, ...(S.settings.saver || {}) }), saveSaver = change => { const s = { ...saverSet(), ...change }; S.settings.saver = s; setting('saver', s); };
const bannerOf = g => g.art.banner || g.art.hero || g.art.header, saverGames = () => plazaGamesAll().filter(bannerOf);
const saverPart = () => ROLE === 'plaza' ? 'info' : ROLE === 'top' ? 'art' : S.screens?.dual ? 'info' : S.screens?.plaza ? 'art' : 'both';
const tellSavers = data => { if (S.screens?.dual) relay('top', data); if (S.screens?.plaza) relay('plaza', data); };

// ---------- when it starts and stops ----------
let awakeSent = 0;
function stirred() { idleSince = performance.now(); if (ROLE !== 'main' && idleSince - awakeSent > 3000) { awakeSent = idleSince; relay('main', { awake: true }); } }
for (const e of ['keydown', 'mousedown', 'wheel', 'touchstart', 'pointermove']) addEventListener(e, x => { if (e !== 'pointermove' || x.movementX || x.movementY) { stirred(); if (SAVER) showPointer(); } }, { capture: true, passive: true });
setInterval(() => {
  if (ROLE !== 'main' || SAVER || !loaded || !saverSet().on) return; if (!active || booting || starting || drag || CALL || siteOn || layers.some(l => l.keeping)) return void (idleSince = performance.now());
  if (performance.now() - idleSince >= Math.max(5, saverSet().after) * 1000) saverStart();
}, 1000);
// While a game is running the screensaver stays on it. Once the game closes, it waits a while before moving on
let PLAYED_ON = null, holdFor = 180000; const holding = () => !!PLAYED_ON && !PLAYED_ON.until;
function saverGameOn(m) { if (!plazaGamesAll().some(g => g.id === m.id) && SAVER?.g.id !== m.id) return; PLAYED_ON = { id: m.id, known: m.known, until: 0, left: !active }; clearTimeout(saverWait); }
function saverGameOver(id) { if (PLAYED_ON?.id !== id || PLAYED_ON.until) return; PLAYED_ON.until = performance.now() + holdFor; if (starting) stopStarting(); if (SAVER) saverQueue(); }
function saverNext() {
  const all = saverGames(); saverDeck = saverDeck.filter(id => all.some(g => g.id === id)); if (!saverDeck.length) { saverDeck = mixed(all.length).map(i => all[i].id); if (saverDeck.length > 1 && saverDeck[0] === SAVER?.g?.id) saverDeck.push(saverDeck.shift()); }
  const id = saverDeck.shift(), g = all.find(g => g.id === id); return g && { id: g.id, name: g.name, art: g.art };
}
function saverStart() { if (PLAYED_ON?.until && performance.now() >= PLAYED_ON.until) PLAYED_ON = null; const kept = PLAYED_ON && saverGames().find(g => g.id === PLAYED_ON.id), g = kept ? { id: kept.id, name: kept.name, art: kept.art } : saverNext(); if (!g) return void (idleSince = performance.now()); setDock(false); saverShow({ g, every: saverSet().every }); tellSavers({ saver: SAVER.data }); saverQueue(); }
function saverQueue() { clearTimeout(saverWait); if (holding() || SAVER?.starting) return; saverWait = setTimeout(() => { if (!SAVER) return; PLAYED_ON = null; const g = saverNext(); if (g) { const data = { g, every: saverSet().every }; saverShow(data); tellSavers({ saver: data }); } saverQueue(); }, Math.max(Math.max(3, saverSet().every) * 1000, PLAYED_ON ? PLAYED_ON.until - performance.now() : 0)); }
// Back to the plaza, or straight out of the way when a game takes over
function saverStop(quiet) {
  if (!SAVER) return; if (ROLE !== 'main') return relay('main', { saverDo: 'close' }); clearTimeout(saverWait); tellSavers({ saver: null }); saverHide(); idleSince = performance.now(); if (quiet) return;
  if (starting) stopStarting(); while (layers.length) { const n = layers.length; back(); if (layers.length >= n) break; } Sound.play('back'); if (!S.screens?.dual && !S.screens?.plaza && view !== 'plaza') { view = 'plaza'; plazaSel = 0; plazaHover = -1; render(); describe(); }
}
function saverPlay() {
  if (!SAVER || SAVER.starting) return; if (ROLE !== 'main') return relay('main', { saverDo: 'play' }); const g = byId(SAVER.g.id); if (!g?.installed) return;
  Sound.play('launch'); Sound.music(false); clearTimeout(saverWait); clearTimeout(starting); starting = setTimeout(stopStarting, 25000); saverStarting(true); tellSavers({ saverStarting: true }); setTimeout(() => { if (starting) send('launch', { id: g.id }); }, 550);
}
const saverStarted = () => { if (SAVER?.starting) { saverStarting(false); if (ROLE === 'main') { tellSavers({ saverStarting: false }); saverQueue(); } } }; // it didn't open after all
function saverRelayed(d) {
  if ('saver' in d) d.saver ? saverShow(d.saver) : saverHide(); if ('saverStarting' in d) saverStarting(d.saverStarting); if (d.awake) idleSince = performance.now();
  if (d.saverDo === 'close') saverStop(); if (d.saverDo === 'play') saverPlay();
}
const saverKey = a => { if (a === 'back') saverStop(); else if (a === 'ok') saverPlay(); };
addEventListener('keydown', e => { if (!SAVER || e.altKey || e.key === 'F11') return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) saverKey({ Escape: 'back', Enter: 'ok', ' ': 'ok' }[e.key]); }, true);

// ---------- how it looks ----------
const pictureOf = url => new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = no; i.src = url; });
// The color there's most of, leaving out grays, dark enough for white to stand out on it
function mainColor(img) {
  try {
    const c = h('canvas', { width: 64, height: 32 }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 64, 32); const d = x.getImageData(0, 0, 64, 32).data, bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
    for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = hi ? (hi - lo) / hi : 0; if (hi < 45 || s < .22) continue; const hue = (hi === r ? (g - b) / (hi - lo) + 6 : hi === g ? (b - r) / (hi - lo) + 2 : (r - g) / (hi - lo) + 4) % 6, w = s * s * hi / 255, n = bins[Math.floor(hue * 4) % 24]; n[0] += r * w; n[1] += g * w; n[2] += b * w; n[3] += w; }
    const best = bins.reduce((a, b) => b[3] > a[3] ? b : a); if (best[3] < 8) return '#4d5b6b'; let rgb = best.slice(0, 3).map(v => v / best[3]); const lum = l => l.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
    const top = Math.max(...rgb); if (top < 150) rgb = rgb.map(v => v * 150 / top); while (1.05 / (lum(rgb) + .05) < 3.4) rgb = rgb.map(v => v * .94); return `rgb(${rgb.map(Math.round).join()})`;
  } catch { return '#4d5b6b'; }
}
async function saverShow(data) {
  const mine = SAVER = { data, g: data.g, starting: false }; let box = $('#saver'); if (!box) { box = h('div', { id: 'saver' }, h('div', { className: 'sart' }), h('div', { className: 'sinfo' }), h('div', { className: 'sclock' }, h('b'), h('span'))); saverClock(box); document.body.append(box); void box.offsetWidth; } box.classList.remove('gone'); box.dataset.part = saverPart(); Plaza.run(false); showPointer();
  const g = data.g, [img, logo] = await Promise.all([pictureOf(bannerOf(g)).catch(() => null), g.art.logo ? pictureOf(g.art.logo).catch(() => null) : null]); if (SAVER !== mine) return; requestAnimationFrame(() => box.classList.add('on'));
  const swap_ = (into, next) => { for (const old of into.children) { old.classList.remove('in'); setTimeout(() => old.remove(), 1900); } into.append(next); void next.offsetWidth; next.classList.add('in'); };
  if (img) { const pic = cls => { const i = img.cloneNode(); i.className = cls; i.alt = ''; i.draggable = false; return i; }; swap_(box.querySelector('.sart'), h('div', { className: 'sslide', style: `animation-duration:${data.every + 4}s` }, pic('sfull'), ...[1, 2, 3, 4, 5].map(n => pic('sblur sb' + n)))); }
  if (logo) { logo.alt = g.name; logo.draggable = false; }
  swap_(box.querySelector('.sinfo'), h('div', { className: 'sside' }, logo ? logo : h('h1', {}, g.name), h('button', { className: 'splay', tabIndex: -1, style: `--c:${img ? mainColor(img) : '#4d5b6b'}`, onclick: saverPlay }, h('span', { className: 'sicon' }, svg(PLAY, true)), h('span', { className: 'sword' }, 'Play'))));
}
function saverStarting(on_) { if (!SAVER) return; SAVER.starting = on_; const b = [...document.querySelectorAll('#saver .splay')].at(-1); if (!b) return; b.classList.toggle('busy', on_); b.querySelector('.sword').textContent = on_ ? 'Starting' : 'Play'; b.querySelector('.sicon').replaceChildren(on_ ? h('i', { className: 'sspin' }) : svg(PLAY, true)); }
function saverHide() { SAVER = null; const box = $('#saver'); document.body.classList.remove('nopointer'); Plaza.run(ROLE !== 'main' || active); if (!box) return; box.classList.remove('on'); box.classList.add('gone'); setTimeout(() => { if (!SAVER) box.remove(); }, 700); }
function saverClock(box = $('#saver')) { const c = box?.querySelector('.sclock'); if (c) { c.firstChild.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); c.lastChild.textContent = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); } }
setInterval(saverClock, 1000, undefined);
let pointerTimer = 0; function showPointer() { document.body.classList.remove('nopointer'); clearTimeout(pointerTimer); pointerTimer = setTimeout(() => { if (SAVER) document.body.classList.add('nopointer'); }, 3000); }

// ---------- settings ----------
function timeRow(k, label, ui, least) {
  const read = saverSet()[k]; ui[k] ??= read % 60 === 0 ? { n: String(read / 60), u: 60 } : { n: String(read), u: 1 }; const now = ui[k], keep = () => saveSaver({ [k]: Math.max(least, Math.min(86400, Math.round((+now.n || 0) * now.u))) });
  return [h('h3', {}, label), h('div', { className: 'row every' }, h('span', { className: 'item box', data: { f: '', k: 'sv-' + k } }, h('input', { type: 'number', min: 1, max: 999, value: now.n, ariaLabel: label, oninput: e => { now.n = e.target.value; clearTimeout(ui.wait); ui.wait = setTimeout(keep, 400); }, onchange: () => { clearTimeout(ui.wait); keep(); } })), ...[['seconds', 1], ['minutes', 60]].map(([name, u]) => item(`sv-${k}-${u}`, name, () => { now.u = u; Sound.play('ok'); keep(); drawLayer(); }, now.u === u ? 'on' : '')))];
}
function openSaver() {
  const ui = {}; push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Screensaver'), h('p', {}, 'Shows the banner art of your installed games. Press Esc, or B on a controller, to go back to the plaza.'),
    h('div', { className: 'row' }, item('sv-on', 'Screensaver', () => { Sound.play('ok'); saveSaver({ on: !saverSet().on }); drawLayer(); }, '', saverSet().on ? 'On' : 'Off')), ...timeRow('after', 'Start after', ui, 5), ...timeRow('every', 'Show each game for', ui, 3),
    saverGames().length ? null : h('p', { className: 'note' }, 'None of your installed games have banner art yet, so there\'s nothing to show.'), h('div', { className: 'row' }, item('sv-done', 'Done', back, 'go')))), 'sv-on');
}
const saverText = () => saverSet().on ? 'On' : 'Off';

// ---------- background music ----------
let SONGSET = null; // mode, the one that loops, the unchecked ones and the user's names. This window is the only one that changes it
const songsDo = (op, more = {}) => send('songs', { op, ...more }), SONG_MODES = [['one', 'Loop one song'], ['order', 'All in order'], ['shuffle', 'All shuffled']];
const songSet = () => SONGSET ||= { mode: S.settings.songMode || 'one', one: S.settings.songOne || null, off: [], names: {}, ...(S.settings.songSet || {}) }, loadSongs = () => { if (ROLE === 'main') { const s = songSet(); Sound.songs(S.songs || [], s.mode, s.one, s.off); } };
function saveSongs(change) { SONGSET = { ...songSet(), ...change }; setting('songSet', SONGSET); loadSongs(); }
const songFirst = s => s.file === Sound.OWN ? 'Winii Main Menu Theme' : s.file.replace(/\.[^.]+$/, ''), songName = s => songSet().names[s.file] || songFirst(s), songOn = s => !songSet().off.includes(s.file), bgSongs = () => (S.songs || []).filter(s => s.file !== Sound.OWN);
const songMove = (from, to) => { const l = S.songs; if (to < 0 || to >= l.length || from === to) return false; l.splice(to, 0, l.splice(from, 1)[0]); return true; }, keepSongs = () => { songsDo('order', { files: S.songs.map(s => s.file) }); loadSongs(); };
const musicOn = () => { if (!on('music')) { S.settings.music = true; Sound.set({ music: true }); setting('music', true); } }, without = (l, f) => l.filter(x => x !== f);
function playTrack(s) { const set = songSet(); musicOn(); saveSongs({ off: without(set.off, s.file), one: set.mode === 'one' ? s.file : set.one }); Sound.jump(s.file); }
function dropSong(s) { const names = { ...songSet().names }; delete names[s.file]; S.songs = S.songs.filter(x => x !== s); saveSongs({ names, off: without(songSet().off, s.file) }); songsDo('remove', { file: s.file }); }
function renameSong(s) {
  let name = songName(s); const save = () => { const names = { ...songSet().names }, to = name.trim(); if (!to || to === songFirst(s)) delete names[s.file]; else names[s.file] = to; back(); saveSongs({ names }); drawLayer(); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Rename ${songName(s)}`), h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'name' } }, h('input', { value: name, maxLength: 80, spellcheck: false, oninput: e => name = e.target.value }))), songSet().names[s.file] ? h('p', { className: 'note' }, `Leave it blank to go back to ${songFirst(s)}.`) : null, h('div', { className: 'row' }, item('save', 'Save', save, 'go')))), 'name'); layers.at(-1).enter = save;
}
function musicRow(s, i) {
  const shift = d => { if (!songMove(i, i + d)) return; Sound.play('move', 4); keepSongs(); layers.at(-1).focus = (d < 0 ? 'su-' : 'sd-') + s.file; drawLayer(); }, check = item('sc-' + s.file, songOn(s) ? h('span', { className: 'tick' }) : '', () => { Sound.play('ok'); saveSongs({ off: songOn(s) ? [...songSet().off, s.file] : without(songSet().off, s.file) }); drawLayer(); }, 'songcheck');
  check.setAttribute('role', 'checkbox'); check.setAttribute('aria-checked', songOn(s)); check.ariaLabel = songName(s);
  const grip = h('span', { className: 'grip', title: 'Drag to reorder' }, svg('M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01')), row = h('div', { className: 'songrow' + (songOn(s) ? '' : ' songoff'), data: { file: s.file } }, grip, check,
    item('sg-' + s.file, songName(s), () => { playTrack(s); drawLayer(); }, 'songname' + (Sound.now() === s.file ? ' on' : '')), item('sn-' + s.file, svg('M5 19l1-4L16.500 4.500l3 3L9 18zM14 7l3 3'), () => { Sound.play('ok'); renameSong(s); }, 'cturn songpen'), item('su-' + s.file, '↑', () => shift(-1), 'cturn'), item('sd-' + s.file, '↓', () => shift(1), 'cturn'),
    s.file === Sound.OWN ? h('span', { className: 'songgap' }) : item('sx-' + s.file, '✕', () => sheet(`Remove ${songName(s)}?`, () => [item('sr-yes', 'Remove', does(() => { dropSong(s); drawLayer(); })), item('sr-no', 'Keep it', back)], 'sr-no'), 'cturn')); row.querySelector('.songpen').ariaLabel = `Rename ${songName(s)}`;
  grip.onpointerdown = e => {
    if (e.button) return; e.preventDefault(); e.stopPropagation(); const hold = new AbortController(), listen = (n, f) => addEventListener(n, f, { signal: hold.signal }); row.classList.add('lift'); layers.at(-1).busy = true;
    listen('pointermove', v => { const over = [...row.parentElement.children].find(r => { const b = r.getBoundingClientRect(); return r !== row && v.clientY > b.top && v.clientY < b.bottom; }); if (!over) return; const b = over.getBoundingClientRect(), below = row.compareDocumentPosition(over) & 4; if (below ? v.clientY > b.top + b.height / 2 : v.clientY < b.top + b.height / 2) { below ? over.after(row) : over.before(row); Sound.play('move', 4); } });
    const done = () => { hold.abort(); const l = [...row.parentElement.children].map(r => r.dataset.file); S.songs.sort((a, b) => l.indexOf(a.file) - l.indexOf(b.file)); layers.at(-1).busy = false; keepSongs(); drawLayer(); }; listen('pointerup', done); listen('pointercancel', done);
  }; return row;
}
// The controls, like Spotify's: back, play or pause, skip, and a bar to move around in the song
let songDrag = null;
function songSkip(d) { musicOn(); Sound.skip(d); if (songSet().mode === 'one' && Sound.now() && Sound.now() !== songSet().one) saveSongs({ one: Sound.now() }); drawLayer(); }
function songToggle() { const go = Sound.paused(); if (!Sound.now()) return toast('Check a track first', true); if (go) musicOn(); Sound.pause(!go); paintSongs(); if (go && Sound.hushed()) toast('It\'ll play once Spotify stops'); }
function songPlayer() {
  const b = (k, d, label, f) => h('button', { className: 'item bgbtn', tabIndex: -1, ariaLabel: label, data: { f: '', k }, onclick: f }, svg(d, true)), seek = h('span', { className: 'item bgseek', role: 'slider', ariaLabel: 'Place in the song', data: { f: '', k: 'bg-seek' } }, h('span', { className: 'pt' }), h('span', { className: 'pbar' }, h('i')), h('span', { className: 'pt' }));
  seek.onpointerdown = e => {
    if (e.button || !Sound.long()) return; e.preventDefault(); e.stopPropagation(); const bar = seek.querySelector('.pbar'), at = v => { const r = bar.getBoundingClientRect(); songDrag = Math.max(0, Math.min(1, (v.clientX - r.left) / r.width)) * Sound.long(); paintSongs(); }, hold = new AbortController(), listen = (n, f) => addEventListener(n, f, { signal: hold.signal }); layers.at(-1).busy = true; at(e);
    const mine = layers.at(-1), done = go => { hold.abort(); mine.busy = false; if (go) Sound.seek(songDrag); songDrag = null; paintSongs(); }; listen('pointermove', at); listen('pointerup', () => done(true)); listen('pointercancel', () => done(false));
  };
  return h('div', { className: 'bgplayer' }, h('b', { className: 'bgname' }), h('div', { className: 'bgbtns' }, b('bg-back', 'M18 6v12L9 12zM7 6v12', 'Back', () => songSkip(-1)), b('bg-toggle', PLAY, 'Play or pause', songToggle), b('bg-next', 'M6 6v12l9-6zM17 6v12', 'Next', () => songSkip(1))), seek);
}
function paintSongs() {
  const p = $('#overlay .bgplayer'); if (!p) return; const s = S.songs.find(s => s.file === Sound.now()), long = Sound.long(), at = songDrag ?? Sound.place(), go = Sound.paused() || !s, t = p.querySelector('[data-k=bg-toggle]'), name = s ? songName(s) : 'No tracks are checked';
  if (p.firstChild.textContent !== name) p.firstChild.textContent = name; if (t.dataset.is !== String(go)) { t.dataset.is = go; t.replaceChildren(svg(go ? PLAY : PAUSE, go)); } const [a, , z] = p.querySelector('.bgseek').children; a.textContent = s ? clockTime(at) : ''; z.textContent = s && long ? clockTime(long) : ''; p.querySelector('.pbar i').style.width = long ? Math.min(100, at / long * 100) + '%' : '0';
}
setInterval(() => { if (layers.at(-1)?.songs) paintSongs(); }, 250);
function openSongs() {
  Sound.ready(); push(() => { const mode = songSet().mode; setTimeout(paintSongs); return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Background music'), songPlayer(),
    h('div', { className: 'row' }, item('so-add', 'Add music', () => { Sound.play('ok'); songsDo('add'); }, 'go'), item('so-on', 'Music', () => { Sound.play('ok'); const v = !on('music'); S.settings.music = v; setting('music', v); }, '', on('music') ? 'On' : 'Off')),
    h('h3', {}, 'How it plays'), h('div', { className: 'row' }, SONG_MODES.map(([k, n]) => item('sm-' + k, n, () => { Sound.play('ok'); saveSongs({ mode: k, one: k === 'one' ? Sound.now() || songSet().one : songSet().one }); drawLayer(); }, mode === k ? 'on' : ''))),
    h('h3', {}, 'Tracks'), h('p', { className: 'note' }, (mode === 'one' ? 'Pick the track to loop.' : 'Only checked tracks play. Pick one to skip to it.') + ' Drag the dots or use the arrows to change the order.'), h('div', { className: 'songlist' }, S.songs.map(musicRow)))); }, 'bg-toggle'); layers.at(-1).songs = true;
}
Sound.onSong(() => { if (layers.at(-1)?.songs && !layers.at(-1).busy) drawLayer(); });
