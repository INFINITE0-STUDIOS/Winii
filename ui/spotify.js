// Spotify: the small player that shows while music plays, and the user's playlists, laid out like the shop.
let SP = { view: 'home' }, NOW = null, spAsk = 0; const spWaiting = new Map();
const spotify = (op, data = {}) => new Promise((ok, no) => { if (AWAY && (op === 'play' || op === 'queue')) data = { ...data, device: AWAY.id }; spWaiting.set(++spAsk, { ok, no }); send('spotify', { ...data, op, id: spAsk }); });
function spotifyMessage(m) { const w = spWaiting.get(m.id); spWaiting.delete(m.id); if (w) m.error !== undefined ? w.no(m.error) : w.ok(m.data); }
const spFail = e => { if (e) toast(String(e), true); };

// ---------- the player ----------
let quietTimer = 0, goneTimer = 0, tickTimer = 0;
const PLAY = 'M8 5.500v13l11-6.500z', PAUSE = 'M8 5.500v13M16 5.500v13';
const svg = (d, fill) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (fill) s.classList.add('solid'); p.setAttribute('d', d); s.append(p); return s; };
// Music on this PC comes from Windows. When it's playing on a phone, speaker or anything else, Spotify is asked about it instead
let AWAY = null, LOCAL = null, askAt = 0, asking = false; // AWAY: the other device
function playing(now) { const began = now?.playing && !LOCAL?.playing; LOCAL = now; if (!AWAY) return showNow(now); if (began) askSoon(); }
const askSoon = (ms = 500) => { askAt = performance.now() + ms; };
async function askSpotify() {
  asking = true; let x; try { x = await spotify('state'); } catch { asking = false; askAt = performance.now() + 20000; return; } asking = false;
  const was = AWAY; AWAY = x && !x.device.here ? x.device : null; if (AWAY) showNow({ ...x, away: true }); else if (was) showNow(LOCAL);
  askAt = performance.now() + (AWAY ? (top_() ? 6000 : 12000) : 15000);
}
setInterval(() => {
  if (!S.spotify || !active || asking || ROLE !== 'main') return; const open = layers.some(l => l.music); if (!AWAY && (!open || LOCAL?.playing)) return; // nothing to ask about
  const over = AWAY && NOW?.playing && NOW.length && place_() > NOW.length + .6; if (performance.now() >= askAt || (over && askAt - performance.now() > 1500 && askSoon(0) === undefined)) askSpotify();
}, 500);
// Sends a button press to wherever the music is
function toPlayer(data) {
  if (!NOW?.away) return send('player', data); const d = { ...data }; if (d.what === 'toggle') { d.what = NOW.playing ? 'pause' : 'play'; NOW.at = place_(); NOW.since = performance.now(); NOW.playing = !NOW.playing; paintPlayers(); }
  spotify('remote', d).then(() => askSoon(700), e => { spFail(e); askSoon(0); });
}
function showNow(now) {
  Plaza.song(now);
  // Just after skipping, Spotify can still report the old place for a moment
  if (now && NOW && now.title === NOW.title && performance.now() < skipHold && Math.abs(now.at - place_()) > 2.5) now = { ...now, at: place_() };
  const was = NOW; NOW = now && { ...now, since: performance.now() };
  // Winii's own music steps aside, and comes back a moment after Spotify stops. The pause keeps it quiet between two songs.
  clearTimeout(quietTimer); if (NOW?.playing) Sound.hush(true); else quietTimer = setTimeout(() => Sound.hush(false), 2500);
  // It appears once something plays, and stays a while after pausing so it can be resumed
  const box = $('#player'); clearTimeout(goneTimer);
  if (NOW?.playing) box.hidden = false; else if (!NOW) goneTimer = setTimeout(() => { box.hidden = true; }, 2500); else goneTimer = setTimeout(() => { box.hidden = true; }, 300000);
  paintPlayers();
  showLyrics(); progressBar(); clearInterval(tickTimer); if (NOW?.playing) tickTimer = setInterval(progressBar, 200); markPlaying();
}
// ---------- lyrics ----------
let WORDS = null, wordsFor = ''; // {lines: [{at, text}]}, {plain} or {none}, and the song they belong to
const place_ = () => NOW.at + (NOW.playing ? (performance.now() - NOW.since) / 1000 : 0);
const onLyrics = () => SP.view === 'lyrics' && layers.some(l => l.music);
function showLyrics() {
  const box = $('#lyrics'), on = !!S.settings.lyrics; $('#player [data-p=lyrics]').classList.toggle('on', on); box.hidden = !on || !NOW; if (!NOW) { wordsFor = ''; WORDS = null; if (onLyrics()) drawFull(); return; } if (box.hidden && !onLyrics()) return;
  const song = NOW.title + '\n' + NOW.artist; if (song !== wordsFor && NOW.length) { wordsFor = song; WORDS = null; drawLyrics(); send('lyrics', { title: NOW.title, artist: NOW.artist, album: NOW.album || '', length: NOW.length }); } else followLyrics();
}
function lyricsMessage(m) { if (m.song !== wordsFor) return; WORDS = m.data; drawLyrics(); }
// ---------- all the lyrics, on the Spotify page ----------
let fullAt = -2, handsOff = 0; // the lit line, and until when scrolling is left to the user
function fullWords() {
  const say = t => [h('p', { className: 'swait' }, t)]; if (!NOW) return say('Play a song to see its lyrics.'); if (!WORDS) return say('Finding lyrics…'); if (WORDS.none) return say(WORDS.none);
  if (WORDS.plain) return [h('p', { className: 'untimed' }, 'Nobody has timed these lyrics yet, so they can\'t follow the song or skip to a line.'), h('div', { className: 'plainwords' }, WORDS.plain)];
  return WORDS.lines.map((l, i) => h('button', { className: 'item lline', tabIndex: -1, title: clockTime(l.at), data: { f: '', k: 'l-' + i }, onclick: () => { handsOff = 0; seekTo(l.at); } }, l.text || '♪'));
}
function drawFull() { const box = $('#fullwords'); if (!box) return; fullAt = -2; box.replaceChildren(...fullWords()); followFull(true); }
function followFull(now) {
  const box = $('#fullwords'); if (!box || !WORDS?.lines || !NOW) return; const t = place_() + .15, i = WORDS.lines.findLastIndex(l => l.at <= t); if (i === fullAt) return; fullAt = i;
  [...box.children].forEach((e, n) => { e.classList.toggle('now', n === i); e.classList.toggle('past', n < i); }); const line = box.children[Math.max(0, i)], pane = box.closest('.scroll'), a = line.getBoundingClientRect(), b = pane.getBoundingClientRect(); if (performance.now() < handsOff && !now) return;
  pane.scrollTo({ top: pane.scrollTop + (a.top + a.bottom - b.top - b.bottom) / 2, behavior: now ? 'instant' : 'smooth' });
}
addEventListener('wheel', e => { if (e.target.closest?.('.wordpage')) handsOff = performance.now() + 5000; }, { passive: true });
addEventListener('keydown', e => { if (['ArrowUp', 'ArrowDown'].includes(e.key)) handsOff = performance.now() + 5000; }, true);
// ---------- choosing a device ----------
const KINDS = { Computer: 'Computer', Smartphone: 'Phone', Tablet: 'Tablet', Speaker: 'Speaker', TV: 'TV', STB: 'TV', AVR: 'Speaker', AudioDongle: 'Speaker', CastAudio: 'Speaker', CastVideo: 'TV', GameConsole: 'Game console', Automobile: 'Car' };
function pickDevice() {
  if (!S.spotify) return toast('Connect Spotify first', true); let all = null, wrong = null;
  sheet('Play on…', () => {
    if (!all) return [h('p', {}, wrong || 'Looking for your devices…')]; const list = all.some(d => d.here) ? all : [{ id: 'here', name: 'This PC', here: true, asleep: true }, ...all];
    return [...list.sort((a, b) => b.active - a.active || !!b.here - !!a.here).map(d => item('dv-' + d.id, d.here ? 'This PC' : d.name, () => moveTo(d), d.active ? 'on' : '', d.active ? 'Playing here' : d.asleep ? 'Opens Spotify' : d.here ? '' : KINDS[d.kind] || 'Device')), h('p', { className: 'note' }, 'Missing one? Open Spotify on it, and it shows up here.')];
  }, null);
  const mine = layers.at(-1), look = () => { if (!layers.includes(mine)) return clearInterval(timer); spotify('devices').then(l => { const first = !all; all = l; if (first) mine.focus = 'dv-' + (l.find(d => d.active)?.id || l[0]?.id || 'here'); if (layers.at(-1) === mine) drawLayer(); }, e => { wrong = e; if (layers.at(-1) === mine) drawLayer(); }); }, timer = setInterval(look, 5000); look();
  const moveTo = d => {
    back(); if (d.active) return; const keep = !!NOW?.playing; if (d.asleep) toast('Opening Spotify on this PC…');
    spotify('transfer', { device: d.asleep ? 'here' : d.id, play: keep }).then(() => { toast(`Playing on ${d.here ? 'this PC' : d.name}`); AWAY = d.here ? null : d; if (d.here) { showNow(LOCAL); setTimeout(() => { if (!AWAY) showNow(LOCAL); }, 1500); } else if (NOW) showNow({ ...NOW, at: place_(), away: true }); askSoon(900); }, spFail);
  };
}
function openWords() { if (SP.view === 'lyrics') return back(); spGo({ view: 'lyrics' }, 'x-words'); showLyrics(); }
let sung = -2; // which line is showing
function drawLyrics() {
  drawFull();
  const box = $('#lyrics'); sung = -2; box.classList.toggle('plain', !!WORDS?.plain); box.scrollTop = 0;
  if (WORDS?.lines) { box.replaceChildren(); return followLyrics(); }
  box.replaceChildren(...(WORDS?.plain ? WORDS.plain.split('\n').filter(l => l.trim()).map(l => h('p', {}, l)) : [h('div', { className: 'none' }, WORDS ? WORDS.none : 'Finding lyrics…')]));
}
// Shows only the line being sung
function followLyrics() {
  followFull();
  const box = $('#lyrics'); if (!WORDS?.lines || !NOW || !box.clientWidth) return; const t = place_() + .15, i = WORDS.lines.findLastIndex(l => l.at <= t); if (i === sung) return; sung = i;
  const p = h('p', {}, WORDS.lines[i]?.text || '♪'); box.replaceChildren(p); const fit = box.clientWidth / p.scrollWidth; if (fit < .72) p.className = 'long'; else if (fit < 1) p.style.fontSize = Math.floor(fit * 98) / 100 + 'em';
}
// ---------- where the player sits ----------
// Its place is kept as how far across and down the screen it is, so it fits any window size. Without one it's under the clock
let playerDrag = null, playerDropped = -999; const movedPlayer = () => performance.now() - playerDropped < 200;
function placePlayer() {
  const p = $('#player'), at = S.settings.playerAt; document.body.classList.toggle('noplayer', S.settings.player === false); if (playerDrag?.on) return;
  if (at && p.offsetWidth) { p.style.left = at.x * Math.max(0, innerWidth - p.offsetWidth) + 'px'; p.style.top = at.y * Math.max(0, innerHeight - p.offsetHeight) + 'px'; p.style.right = 'auto'; } else if (!at) p.style.left = p.style.top = p.style.right = '';
  // Notifications come in below it only when it's in their spot
  const r = p.getBoundingClientRect(), rem = parseFloat(getComputedStyle(document.documentElement).fontSize), top = 4.2 * rem, inWay = r.height && r.right > innerWidth - 24.6 * rem && r.top < top + 5.5 * rem && r.bottom > top; document.body.style.setProperty('--slide', inWay ? r.bottom + .7 * rem + 'px' : '4.2rem');
}
function resetPlayer() { S.settings.playerAt = null; setting('playerAt', null); placePlayer(); Sound.play('ok'); toast('The mini player is back under the time'); }
function playerMenu() { sheet('Mini player', () => [item('pm-hide', 'Hide mini player', does(() => { S.settings.player = false; setting('player', false); placePlayer(); toast('Hidden. You can bring it back in Settings'); })), S.settings.playerAt ? item('pm-reset', 'Reset position', does(resetPlayer)) : null], 'pm-hide'); }
$('#player').addEventListener('pointerdown', e => { if (e.button !== 0 || seeking) return; const r = $('#player').getBoundingClientRect(); playerDrag = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, on: false }; });
addEventListener('pointermove', e => {
  const d = playerDrag; if (!d) return; const p = $('#player'); if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return; d.on = true; p.classList.add('moving'); document.body.classList.add('dragging'); Sound.play('ok'); }
  p.style.right = 'auto'; p.style.left = Math.max(0, Math.min(innerWidth - p.offsetWidth, e.clientX - d.dx)) + 'px'; p.style.top = Math.max(0, Math.min(innerHeight - p.offsetHeight, e.clientY - d.dy)) + 'px';
});
function dropPlayer() {
  const d = playerDrag; playerDrag = null; if (!d?.on) return; const p = $('#player'), r = p.getBoundingClientRect(); p.classList.remove('moving'); document.body.classList.remove('dragging'); playerDropped = performance.now();
  S.settings.playerAt = { x: r.left / Math.max(1, innerWidth - r.width), y: r.top / Math.max(1, innerHeight - r.height) }; setting('playerAt', S.settings.playerAt); placePlayer(); Sound.play('ok');
}
addEventListener('pointerup', dropPlayer); addEventListener('pointercancel', dropPlayer); addEventListener('blur', dropPlayer); addEventListener('resize', () => placePlayer());
new ResizeObserver(() => placePlayer()).observe($('#player'));
const SHUFFLE = 'M4 7h3.200c4.800 0 4.800 10 9.600 10H20M4 17h3.200c1.700 0 2.800-1.200 3.700-2.700M13.200 9.700C14.100 8.200 15.100 7 16.800 7H20M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500', LOOP = 'M7 5.500h8.500a4.500 4.500 0 0 1 4.500 4.500v1M17 18.500H8.500A4.500 4.500 0 0 1 4 14v-1M9.300 3 6.800 5.500 9.300 8M14.700 16l2.500 2.500-2.500 2.500', ONE = 'M11 10.500l1.500-1v5'; // the 1 shows when only this song repeats
const LOOPS = { off: ['list', 'Not looping. Loop the playlist'], list: ['song', 'Looping the playlist. Loop just this song'], song: ['off', 'Looping this song. Stop looping'] };
// The small player and the one on the Spotify page show the same thing
function paintPlayers() {
  for (const box of document.querySelectorAll('#player,.spnow,.mwidget')) {
    const page = box.id !== 'player'; if (!NOW && !page) continue; const face = box.querySelector('.pcover'), src = NOW?.cover || ''; if (box.dataset.cover !== src || !face.firstChild) { box.dataset.cover = src; face.replaceChildren(src ? h('img', { src, alt: '', draggable: false }) : svg(NOTE)); }
    box.querySelector('.ptitle').textContent = NOW ? NOW.title : 'Nothing is playing'; box.querySelector('.partist').textContent = NOW ? (NOW.away ? `On ${AWAY?.name || 'another device'} · ` : '') + NOW.artist : 'Pick a song to start';
    for (const b of box.querySelectorAll('[data-p]')) {
      const k = b.dataset.p; if (k === 'lyrics') continue; if (k === 'device') { b.classList.toggle('on', !!AWAY); b.title = b.ariaLabel = AWAY ? `Playing on ${AWAY.name}. Choose a device` : 'Choose a device'; continue; } if (k === 'words') { b.classList.toggle('on', SP.view === 'lyrics'); b.title = b.ariaLabel = SP.view === 'lyrics' ? 'Close lyrics' : 'Lyrics'; continue; } b.disabled = !NOW || (k === 'next' && !NOW.next) || (k === 'previous' && !NOW.previous);
      if (k === 'toggle') { const now = NOW?.playing ? 'Pause' : 'Play'; if (b.ariaLabel !== now || !b.firstChild) { b.replaceChildren(svg(NOW?.playing ? PAUSE : PLAY, !NOW?.playing)); b.ariaLabel = now; } }
      if (k === 'shuffle') { b.classList.toggle('on', !!NOW?.shuffle); b.title = b.ariaLabel = NOW?.shuffle ? 'Shuffling. Switch to playing in order' : 'Playing in order. Switch to shuffle'; }
      if (k === 'loop') { const l = LOOPS[NOW?.loop] ? NOW.loop : 'off'; b.classList.toggle('on', l !== 'off'); b.title = b.ariaLabel = LOOPS[l][1]; if (b.dataset.l !== l) { b.dataset.l = l; b.replaceChildren(svg(LOOP + (l === 'song' ? ONE : ''))); } }
    }
  }
}
function pressPlayer(k) {
  if (!NOW && k === 'toggle') return openSpotify();
  if (k === 'words') { Sound.play('move', 4); return openWords(); } if (k === 'device') { Sound.play('ok'); return pickDevice(); }
  if (movedPlayer()) return;
  Sound.play('move', 4); if (k === 'lyrics') { S.settings.lyrics = !S.settings.lyrics; setting('lyrics', S.settings.lyrics); return showLyrics(); }
  if (k === 'shuffle' && NOW) { NOW.shuffle = !NOW.shuffle; paintPlayers(); return toPlayer({ what: k, to: NOW.shuffle ? 'on' : 'off' }); }
  if (k === 'loop' && NOW) { NOW.loop = (LOOPS[NOW.loop] || LOOPS.off)[0]; paintPlayers(); return toPlayer({ what: k, to: NOW.loop }); } toPlayer({ what: k });
}
const spNow = () => h('div', { className: 'spnow' }, h('span', { className: 'pcover' }), h('span', { className: 'pwords' }, h('b', { className: 'ptitle' }), h('small', { className: 'partist' })), ...[['shuffle', SHUFFLE], ['previous', 'M18 6v12L9 12zM7 6v12', 1], ['toggle', PLAY, 1], ['next', 'M6 6v12l9-6zM17 6v12', 1], ['loop', LOOP], ['words', 'M4.500 5h15v11h-9l-4 3.500V16h-2zM8.500 9h7M8.500 12h4.500'], ['device', 'M3.500 5.500h12v8h-12zM7 17h5M9.500 13.500V17M16.500 9.500h4v10h-5.500v-3M17.750 16.500h.01']].map(([k, d, solid]) => h('button', { className: 'item ctl', tabIndex: -1, ariaLabel: { previous: 'Previous song', next: 'Next song' }[k] || '', data: { p: k, f: '', k: 'x-' + k }, onclick: () => pressPlayer(k) }, svg(d, solid))), h('span', { className: 'item pseek', role: 'slider', ariaLabel: 'Place in the song', data: { f: '', k: 'x-seek' } }, h('span', { className: 'pt' }), h('span', { className: 'pbar' }, h('i')), h('span', { className: 'pt' })));
function progressBar() {
  if (!seeking) followLyrics(); const at = seeking ? seeking.at : NOW ? Math.min(NOW.length || 0, place_()) : 0, w = NOW?.length ? Math.min(100, at / NOW.length * 100) + '%' : '0';
  document.querySelectorAll('.pseek').forEach(b => { b.querySelector('.pbar i').style.width = w; b.firstChild.textContent = NOW ? clockTime(at) : ''; b.lastChild.textContent = NOW?.length ? clockTime(NOW.length) : ''; });
}
// ---------- skipping around in the song ----------
let seeking = null, skipHold = 0; const clockTime = s => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60); return (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m) + ':' + String(s % 60).padStart(2, '0'); };
function seekTo(at) { if (!NOW?.length) return; at = Math.max(0, Math.min(NOW.length - 1, at)); NOW.at = at; NOW.since = performance.now(); skipHold = performance.now() + 2000; toPlayer({ what: 'seek', at }); progressBar(); }
const seekBy = s => { if (NOW) { Sound.play('move', s > 0 ? 6 : 1); seekTo(place_() + s); } };
const seekPlace = e => { const r = seeking.bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * NOW.length; };
addEventListener('pointerdown', e => { const s = e.button === 0 && e.target.closest?.('.pseek'); if (!s || !NOW?.length) return; e.stopPropagation(); seeking = { bar: s.querySelector('.pbar'), at: 0 }; seeking.at = seekPlace(e); document.body.classList.add('seeking'); progressBar(); }, true);
addEventListener('pointermove', e => { if (seeking && NOW) { seeking.at = seekPlace(e); progressBar(); } });
let seekEnd = -999; function endSeek(go) { const s = seeking; if (!s) return; seeking = null; seekEnd = performance.now(); document.body.classList.remove('seeking'); if (go && NOW) { handsOff = 0; seekTo(s.at); } else progressBar(); }
addEventListener('pointerup', () => endSeek(true)); addEventListener('pointercancel', () => endSeek(false)); addEventListener('blur', () => endSeek(false));
const NOTE = 'M9 17.500V5.500l10-2v12M9 17.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 15.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z';
for (const b of document.querySelectorAll('#player [data-p]')) b.onclick = () => pressPlayer(b.dataset.p);
$('#player .pinfo').onclick = () => { if (!movedPlayer()) openSpotify(); };

// ---------- pages ----------
function openSpotify() {
  setDock(false); if (layers.some(l => l.music) || booting || starting || drag) return;
  SP = { view: 'home', trail: [], lists: SP.lists, artists: SP.artists, liked: SP.liked, sel: new Set() };
  push(spotifyView, 'sfind'); Object.assign(layers.at(-1), { music: true, page: true, goBack: spBack, extra: spExtra, context: spContext, enter: spEnter, close: () => { stopCarry(true); } });
  if (S.spotify) { loadHome(); askSoon(0); }
}
const top_ = () => layers.at(-1)?.music;
function spDraw(focus, fresh) { const l = layers.find(l => l.music); if (!l) return; if (focus) l.focus = focus; if (fresh) l.drawn = false; if (l === layers.at(-1)) drawLayer(); }
async function loadHome() {
  const s = SP;
  try { const [p, a] = await Promise.all([spotify('playlists'), spotify('artists').catch(() => [])]); Object.assign(SP, { lists: p.lists, liked: p.liked, artists: a, error: null }); } catch (e) { SP.error = e; }
  if (top_() && SP.view === 'home' && (document.activeElement?.tagName !== 'INPUT' || !SP.text)) { const at = document.activeElement?.closest?.('.find'); spDraw(at ? 'sfind' : null); }
}
// Going deeper remembers where the last page was, so Back returns to the same spot
function spGo(next, focus) {
  const { lists, liked, artists, trail, ...page } = SP; trail.push({ ...page, scroll: $('.spotify .scroll')?.scrollTop || 0, focus: layers.at(-1).focus });
  SP = { lists, liked, artists, trail, sel: new Set(), ...next }; Sound.play('ok'); spDraw(focus, true);
}
function spBack() {
  if (SP.carry) { stopCarry(true); return true; }
  if (SP.sel?.size) { SP.sel.clear(); Sound.play('back'); spMarks(); return true; }
  if (SP.view === 'home' && SP.text) { SP.text = ''; SP.found = null; Sound.play('back'); spDraw('sfind'); return true; }
  const was = SP.trail?.pop(); if (!was) return false;
  const { lists, liked, artists, trail } = SP; SP = { lists, liked, artists, trail, ...was, sel: new Set() }; Sound.play('back'); spDraw(was.focus, true); $('.spotify .scroll').scrollTop = was.scroll; return true;
}
let songKey = 0; const keyed = list => list.filter(Boolean).map(s => ({ ...s, k: 'w-' + ++songKey }));
async function openList(p) {
  const id = p.id, load = {}, mine = () => SP.load === load ? SP : SP.trail?.find(x => x.load === load); spGo({ view: 'list', list: p, load, songs: [], total: null, sort: 'custom', up: true, look: '' }, 'play');
  try {
    for (let at = 0; ;) {
      // It keeps loading while a page is open on top of it, and stops once it's closed
      const page = await spotify('songs', { list: id, offset: at }), to = mine(); if (!to) return;
      to.songs.push(...keyed(page.songs)); to.total = page.total; at += page.step; const more = at < page.total; to.whole = !more; if (to === SP) at <= page.step ? spDraw() : spSongs(); if (!more) break;
    }
  } catch (e) { const to = mine(); if (to) { to.error = e; to.total ??= 0; if (to === SP) spDraw(); } }
}
async function openArtist(a) {
  spGo({ view: 'artist', artist: a, albums: null }, 'more'); await moreAlbums();
}
async function moreAlbums() { const a = SP.artist; try { const x = await spotify('albums', { artist: a.id, offset: SP.albums?.length || 0 }); if (SP.artist?.id !== a.id) return; const first = !SP.albums; SP.albums = [...(SP.albums || []), ...x.albums]; SP.more = x.more; if (first) layers.at(-1).focus = 'b-' + SP.albums[0]?.id; } catch (e) { SP.error = e; SP.albums ||= []; } spDraw(); }
async function openAlbum(b) { spGo({ view: 'album', album: b, songs: [], total: null, look: '', sort: 'custom', up: true }, 'play'); try { const x = await spotify('album', { album: b.id }); if (SP.album?.id !== b.id) return; SP.album = x.album; SP.songs = keyed(x.songs); SP.total = SP.songs.length; SP.whole = true; } catch (e) { SP.error = e; SP.total = 0; } spDraw(); }
// Searching all of Spotify while the user types. Results change with every letter: one search at a time, always moving on to the newest words
const FOUND = new Map(); let searching = false;
function spSearch(text) {
  SP.text = text; const t = text.trim(); if (!t) { if (SP.found || SP.finding) { SP.found = SP.finding = null; SP.sel.clear(); spBody(); } return; }
  if (FOUND.has(t)) return showFound(t, FOUND.get(t)); if (!searching) searchOn();
}
function showFound(t, x) { SP.finding = t; SP.sel.clear(); SP.found = { ...x, songs: [...x.songs] }; spBody(); }
async function searchOn() {
  searching = true;
  try {
    for (;;) {
      const t = SP.text?.trim(), page = SP; if (!t || SP.view !== 'home' || SP.finding === t || !top_()) return; const began = performance.now(); let x;
      try { x = await spotify('search', { text: t }); x.songs = keyed(x.songs); if (FOUND.size > 60) FOUND.clear(); FOUND.set(t, x); } catch (e) { x = { error: e, songs: [], albums: [], artists: [] }; }
      const now = SP.text?.trim(); if (SP !== page || !now || SP.view !== 'home') { if (!now) return; continue; }
      if (x.error && now !== t) { await new Promise(r => setTimeout(r, 700)); continue; } // a hiccup halfway through typing isn't worth showing
      if (!FOUND.has(now) || now === t) showFound(t, x); await new Promise(r => setTimeout(r, Math.max(0, 220 - performance.now() + began)));
    }
  } finally { searching = false; }
}
async function moreFound() { const f = SP.found; try { const x = await spotify('search', { text: SP.finding, offset: f.songs.length }); if (SP.found !== f) return; f.songs.push(...keyed(x.songs)); f.more = x.more; spBody(); } catch (e) { spFail(e); } }
function spEnter() { const el = document.activeElement?.closest('[data-k]')?.dataset.k; if (el === 'sfind') { const first = document.querySelector('#spbody :is(.song,.card,.artistwho)'); if (first) { document.activeElement.blur(); setFocus(first); } } else act('down'); }

// ---------- drawing ----------
const spListed = k => !!S.settings[k];
const spSwitch = k => item('view', spListed(k) === (k === 'spList') ? 'Gallery view' : 'List view', () => { Sound.play('page'); S.settings[k] = !spListed(k); setting(k, S.settings[k]); spDraw('view'); });
const long = ms => { const s = Math.round(ms / 1000), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const names = a => (a || []).map(x => x.name).join(', '), songs = n => `${n} ${n === 1 ? 'song' : 'songs'}`;
const spArt = (src, name) => { const s = shopPic(src, ''); if (!src) s.replaceChildren(svg(NOTE)); return s; };
const LIKED = () => ({ id: 'liked', name: 'Liked Songs', count: SP.liked, fixed: true });
function ordered() { const all = [LIKED(), ...(SP.lists || [])], at = new Map(S.spotifyOrder.map((k, i) => [k, i])); return S.spotifyOrder.length ? all.map((p, i) => [p, at.get(p.id) ?? (p.fixed ? -2 : -1), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]) : all; }
const heart = () => h('span', { className: 'spic heart' }, svg('M12 20s-7.500-4.700-7.500-10.200A4.300 4.300 0 0 1 12 7.200a4.300 4.300 0 0 1 7.500 2.600C19.500 15.300 12 20 12 20z', true));
const listCard = p => h('button', { className: 'item card sq', tabIndex: -1, data: { f: '', k: 'p-' + p.id }, onclick: () => { if (!carried()) openList(p); } }, p.fixed ? heart() : spArt(p.cover, p.name), h('span', { className: 'cname' }, p.name), h('span', { className: 'cfoot' }, h('small', {}, [p.count == null ? null : songs(p.count), p.fixed || p.mine ? null : 'by ' + (p.owner || 'someone else')].filter(Boolean).join(', '))));
const albumCard = b => h('button', { className: 'item card sq', tabIndex: -1, data: { f: '', k: 'b-' + b.id }, onclick: () => openAlbum(b) }, spArt(b.cover, b.name), h('span', { className: 'cname' }, b.name), h('span', { className: 'cfoot' }, h('small', {}, [b.kind === 'single' ? 'Single' : b.kind === 'compilation' ? 'Compilation' : 'Album', b.year].filter(Boolean).join(', '))));
const artistCard = a => h('button', { className: 'item artistwho', tabIndex: -1, data: { f: '', k: 'a-' + a.id }, onclick: () => openArtist(a) }, spArt(a.cover, a.name), h('span', { className: 'cname' }, a.name));

// The songs in the order and with the words the user asked for
const SORTS = [['custom', 'Custom order'], ['name', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['added', 'Date added'], ['ms', 'Length']];
function shown() {
  if (SP.view === 'home') return SP.found?.songs || []; const words = plain(SP.look || '').split(' ').filter(Boolean), by = SP.sort;
  let l = SP.songs || []; if (words.length) l = l.filter(s => { const n = plain(`${s.name} ${names(s.artists)} ${s.album}`); return words.every(w => n.includes(w)); });
  if (by && by !== 'custom') { const v = s => by === 'artist' ? names(s.artists) : s[by] ?? ''; l = [...l].sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { sensitivity: 'base', numeric: true })) * (SP.up ? 1 : -1); }); }
  return l;
}
const editable = () => SP.view === 'list' && SP.list.id !== 'liked' && (SP.list.mine || SP.list.shared);
const movable = () => editable() && SP.whole && SP.sort === 'custom' && !SP.look?.trim();
const day = d => d && !d.startsWith('1970') ? new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';
function songRow(s, i) {
  const wide = !spListed('spSongCards'), row = h('button', { className: 'item song' + (wide ? '' : ' card sq') + (s.off ? ' off' : '') + (SP.sel.has(s.k) ? ' picked' : ''), tabIndex: -1, data: { f: '', k: s.k } },
    wide ? h('span', { className: 'num' }, String(i + 1)) : null, spArt(wide ? s.cover : s.big || s.cover, s.name),
    h('span', { className: 'sname' }, h('span', { className: 'cname' }, s.name), h('small', {}, (s.dirty ? 'Explicit · ' : '') + names(s.artists))),
    wide ? h('small', { className: 'salb' }, s.album) : null, wide && SP.view === 'list' ? h('small', { className: 'sday' }, day(s.added)) : null, wide ? h('small', { className: 'slen' }, s.ms ? long(s.ms) : '') : null);
  row.onclick = e => { if (carried()) return; if (e.detail === 0 || (e.pointerType === 'touch' && !SP.sel.size)) return playSong(s); choose(s, e.pointerType === 'touch' ? { ctrlKey: true, detail: 1 } : e); }; // keys and controllers play, a click picks
  row.ondblclick = () => { if (device !== 'touch') playSong(s); }; return row;
}
const songBox = () => { const l = shown(); return h('div', { id: 'songs', className: spListed('spSongCards') ? 'cards sqs' : 'songs' }, l.map(songRow)); };
function spSongs() { if (!top_()) return; const box = $('#songs'); if (!box) return; const f = focused()?.dataset.k, l = shown(); box.replaceWith(songBox()); const e = $('#spnone'); if (e) e.textContent = noSongs(l); const c = $('#spcount'); if (c) c.textContent = countText(); if (f && !document.activeElement?.matches?.('input')) focusKey(f); spMarks(); }
const noSongs = l => l.length ? '' : SP.error || (SP.total === null ? 'Loading…' : SP.look?.trim() ? 'No songs here match that.' : SP.view === 'list' ? 'No songs here yet.' : '');
function spMarks() { if (!top_()) return; document.querySelectorAll('.song').forEach(e => e.classList.toggle('picked', SP.sel.has(e.dataset.k))); const b = $('#spbar'); if (b) b.replaceWith(pickBar()); markPlaying(); }
function markPlaying() { if (!top_()) return; const l = new Map(shown().map(s => [s.k, s])); document.querySelectorAll('.song').forEach(e => { const s = l.get(e.dataset.k); e.classList.toggle('now', !!NOW && s?.name === NOW.title && names(s.artists).includes(NOW.artist.split(/[,;]/)[0].trim())); }); }
function pickBar() {
  const n = SP.sel?.size || 0; return h('div', { id: 'spbar', className: 'row', hidden: !n }, h('b', {}, `${n} selected`), item('badd', 'Add to playlist', () => pickList(chosen(), false)), editable() ? item('bmove', 'Move to playlist', () => pickList(chosen(), true)) : null, editable() ? item('bcut', 'Remove', () => cut(chosen())) : null, item('bnone', 'Clear', () => { SP.sel.clear(); spMarks(); }));
}
const countText = () => { const p = SP.list || SP.album, t = (SP.songs || []).reduce((a, s) => a + (s.ms || 0), 0); return [SP.list ? (p.id === 'liked' ? 'Your saved songs' : [p.open ? 'Public' : 'Private', 'playlist by', p.owner || 'you'].join(' ')) : [names(p.artists), p.year].filter(Boolean).join(', '), SP.total == null ? null : songs(SP.total), SP.whole && t ? long(t) : null].filter(Boolean).join(' · '); };
function spBody() { if (!top_()) return; const b = $('#spbody'); if (!b) return; b.replaceChildren(...homeBody()); spMarks(); const strip = $('.artists'); if (strip) strip.hidden = !!(SP.found || !SP.artists?.length); }
function homeBody() {
  const f = SP.found;
  if (f) return f.error || !(f.songs.length + f.albums.length + f.artists.length) ? [h('p', { className: 'swait' }, f.error || 'Nothing found.')] : [pickBar(), f.songs.length ? h('h3', {}, 'Songs') : null, f.songs.length ? songBox() : null, f.more ? h('div', { className: 'row' }, item('more', 'More songs', moreFound)) : null,
    f.artists.length ? h('h3', {}, 'Artists') : null, f.artists.length ? h('div', { className: 'whos' }, f.artists.map(artistCard)) : null, f.albums.length ? h('h3', {}, 'Albums') : null, f.albums.length ? h('div', { className: 'cards sqs' }, f.albums.map(albumCard)) : null].filter(Boolean);
  if (!SP.lists) return [h('p', { className: 'swait' }, SP.error || 'Loading your playlists…')];
  return [h('div', { id: 'lists', className: 'cards sqs' + (spListed('spList') ? ' list' : '') }, ordered().map(listCard))];
}
function spotifyView() {
  const v = SP.view, body = []; let title = 'Spotify', strip = null, client = S.spotifyApp || '';
  if (!S.spotify) {
    const field = h('input', { value: SP.client ?? client, maxLength: 40, spellcheck: false, autocomplete: 'off', oninput: e => SP.client = e.target.value });
    body.push(h('div', { className: 'spsetup' }, h('h3', {}, 'Connect your Spotify'), h('ol', {}, h('li', {}, 'Open Spotify\'s developer site, sign in with your Premium account, and choose Create app.'), h('li', {}, 'Name it Winii. Under Redirect URIs, add this address: ', h('b', {}, 'http://127.0.0.1:8888/callback')), h('li', {}, 'Check the box for Web API, save, and copy the Client ID.'), h('li', {}, 'Paste the Client ID here and connect. Spotify asks for your permission in your web browser.')),
      h('label', { className: 'field' }, 'Client ID', h('span', { className: 'item box', data: { f: '', k: 'client' } }, field)),
      h('div', { className: 'row' }, item('connect', 'Connect', () => { send('spotifyApp', { app: SP.client ?? client }); toast('Finish signing in with your web browser'); }, 'go'), item('site', 'Open developer site', () => send('spotifySite')), item('addr', 'Copy the address', () => send('copyText', { text: 'http://127.0.0.1:8888/callback' })))));
  } else if (v === 'home') {
    body.push(h('div', { className: 'row sbar' }, h('span', { className: 'item box find', data: { f: '', k: 'sfind' } }, h('input', { value: SP.text || '', maxLength: 80, placeholder: 'Search all of Spotify', ariaLabel: 'Search all of Spotify', spellcheck: false, oninput: e => spSearch(e.target.value) })), item('new', 'New playlist', () => newList([])), spSwitch('spList')), h('div', { id: 'spbody' }, homeBody()));
    if (SP.artists?.length) strip = h('div', { className: 'artists', hidden: !!SP.found, onwheel: e => { e.currentTarget.lastChild.scrollLeft += e.deltaY || e.deltaX; } }, h('h3', {}, 'Artists you follow'), h('div', { className: 'strip' }, SP.artists.map(artistCard)));
  } else if (v === 'lyrics') {
    title = 'Lyrics'; fullAt = -2; body.push(h('div', { id: 'fullwords' }, fullWords())); setTimeout(() => followFull(true));
  } else if (v === 'artist') {
    title = SP.artist.name; body.push(!SP.albums ? h('p', { className: 'swait' }, 'Loading…') : SP.albums.length ? h('div', { className: 'cards sqs' }, SP.albums.map(albumCard)) : h('p', { className: 'swait' }, SP.error || 'No albums found.'), SP.more ? h('div', { className: 'row' }, item('more', 'More albums', moreAlbums)) : '');
  } else {
    const p = SP.list || SP.album, liked = p.id === 'liked', sort = SORTS.find(x => x[0] === SP.sort)[1]; title = SP.list ? 'Playlist' : 'Album';
    body.push(h('div', { className: 'sphead' }, liked ? heart() : spArt(p.cover, p.name), h('div', {}, h('h3', {}, p.name), p.text ? h('p', {}, p.text) : null, h('p', { id: 'spcount' }, countText()),
      h('div', { className: 'row' }, item('play', 'Play', () => playAll(false), 'go'), item('shuffle', 'Shuffle', () => playAll(true)), liked ? null : item('opts', 'Options', () => listMenu(p))))),
      h('div', { className: 'row sbar' }, h('span', { className: 'item box find', data: { f: '', k: 'look' } }, h('input', { value: SP.look || '', maxLength: 60, placeholder: SP.list ? 'Search in this playlist' : 'Search in this album', ariaLabel: 'Search these songs', spellcheck: false, oninput: e => { SP.look = e.target.value; SP.sel.clear(); spSongs(); } })),
        SP.list ? item('sort', 'Sort', sortMenu, '', SP.sort === 'custom' ? sort : sort + (SP.up ? ' ↑' : ' ↓')) : null, spSwitch('spSongCards')), pickBar(), songBox(), h('p', { id: 'spnone', className: 'swait' }, noSongs(shown())));
  }
  setTimeout(() => { markPlaying(); paintPlayers(); progressBar(); });
  return h('section', { className: 'shop spotify' + (strip ? ' stripped' : '') + (v === 'lyrics' ? ' wordpage' : '') }, h('div', { className: 'shead' }, h('span', { className: 'sbag note' }), h('h2', {}, title), item('sback', 'Back', () => { SP.sel?.clear(); back(); }), S.spotify || NOW ? spNow() : null), h('div', { className: 'scroll' }, body), strip);
}

// ---------- picking songs ----------
const chosen = () => shown().filter(s => SP.sel.has(s.k));
function choose(s, e) {
  const l = shown().map(x => x.k), at = l.indexOf(SP.anchor);
  if (e.shiftKey && at >= 0) { const i = l.indexOf(s.k); if (!e.ctrlKey) SP.sel.clear(); l.slice(Math.min(at, i), Math.max(at, i) + 1).forEach(k => SP.sel.add(k)); }
  else if (e.ctrlKey) { SP.sel.has(s.k) ? SP.sel.delete(s.k) : SP.sel.add(s.k); SP.anchor = s.k; }
  else { const only = SP.sel.size === 1 && SP.sel.has(s.k); SP.sel.clear(); if (!only || e.detail > 1) SP.sel.add(s.k); SP.anchor = s.k; }
  Sound.play('move', 3); spMarks();
}
const good = l => l.filter(s => s.uri && !s.off);
async function playSong(s) {
  if (!s.uri || s.off) return toast('Spotify doesn\'t have that song right now', true); Sound.play('ok');
  const p = SP.list || SP.album, natural = p && SP.sort === 'custom' && !SP.look?.trim() && p.id !== 'liked';
  try { await spotify('play', natural ? { context: p.uri, position: SP.songs.indexOf(s) } : { uris: (l => good(l.slice(l.indexOf(s))).map(x => x.uri))(shown()) }); return true; } catch (e) { spFail(e); }
}
async function playAll(shuffle) {
  const p = SP.list || SP.album, l = good(shown()); if (!l.length) return toast('There\'s nothing here to play yet', true); Sound.play('ok');
  const plainOrder = p.id !== 'liked' && !SP.look?.trim() && (SP.sort === 'custom' || shuffle), mixed = shuffle ? [...l].sort(() => Math.random() - .5) : l;
  try { await spotify('play', plainOrder ? { context: p.uri, shuffle, ...(shuffle ? { position: SP.songs.indexOf(pickOne(l)) } : { position: 0 }) } : { uris: mixed.map(s => s.uri), shuffle: false }); } catch (e) { spFail(e); }
}
const pickOne = l => l[Math.floor(Math.random() * l.length)];

// ---------- menus ----------
const sheet = (title, rows, focus) => push(() => h('section', { className: 'panel small sheet' }, h('div', { className: 'scroll' }, h('h2', {}, title), h('div', { className: 'menulist' }, rows()))), focus);
const does = f => () => { back(); f(); };
function spExtra() { const k = focused()?.dataset.k; menuFor(k); }
function spContext(e) { const el = e.target.closest?.('.song,.card,.who'); if (!el || SP.carry) return false; menuFor(el.dataset.k); return true; }
function menuFor(k = '') {
  const s = shown().find(x => x.k === k); if (s) { if (!SP.sel.has(k)) { SP.sel.clear(); SP.sel.add(k); SP.anchor = k; spMarks(); } return songMenu(chosen()); }
  if (k.startsWith('p-')) { const p = ordered().find(p => 'p-' + p.id === k); if (p && !p.fixed) listMenu(p); } else if (k.startsWith('b-')) { const b = [...(SP.albums || []), ...(SP.found?.albums || [])].find(b => 'b-' + b.id === k); if (b) listMenu(b); }
}
function songMenu(l) {
  const one = l.length === 1 ? l[0] : null, real = good(l).filter(s => !s.local), uris = real.map(s => s.uri), mine = editable(); let liked = null;
  sheet(one ? one.name : songs(l.length), () => [one ? item('m-play', 'Play', does(() => playSong(one))) : null, device === 'touch' && one ? item('m-more', 'Select more songs', does(() => { SP.sel.add(one.k); spMarks(); })) : null, one ? item('m-loop', 'Play on loop', does(async () => { if (await playSong(one)) setTimeout(() => toPlayer({ what: 'loop', to: 'song' }), 900); })) : null, real.length ? item('m-queue', 'Add to queue', does(() => spotify('queue', { uris }).then(() => toast('Added to the queue'), spFail))) : null,
    item('m-add', 'Add to playlist', does(() => pickList(l, false))), mine ? item('m-move', 'Move to playlist', does(() => pickList(l, true))) : null, mine ? item('m-cut', 'Remove from this playlist', does(() => cut(l))) : null,
    real.length ? item('m-like', liked === null ? 'Liked Songs…' : liked ? 'Remove from Liked Songs' : 'Save to Liked Songs', () => { if (liked === null) return; const on = !liked; back(); spotify('like', { uris, on }).then(() => { toast(on ? 'Saved to Liked Songs' : 'Removed from Liked Songs'); SP.liked += on ? uris.length : -uris.length; if (SP.list?.id === 'liked' && !on) { SP.songs = SP.songs.filter(s => !l.includes(s)); SP.total -= l.length; SP.sel.clear(); spSongs(); } }, spFail); }) : null,
    one?.artists[0]?.id ? item('m-artist', 'Go to artist', does(() => openArtist({ id: one.artists[0].id, name: one.artists[0].name }))) : null, one?.albumId && SP.album?.id !== one.albumId ? item('m-album', 'Go to album', does(() => openAlbum({ id: one.albumId, name: one.album, cover: one.big, artists: one.artists }))) : null,
    one?.id && !one.local ? item('m-link', 'Copy song link', does(() => send('copyText', { text: link(one.uri) }))) : null], one ? 'm-play' : 'm-add');
  const mineLayer = layers.at(-1); if (uris.length) spotify('liked', { uris: uris.slice(0, 40) }).then(x => { liked = x.every(Boolean); if (layers.at(-1) === mineLayer) drawLayer(); }, () => { });
}
const link = uri => { const [, kind, id] = uri.split(':'); return `https://open.spotify.com/${kind}/${id}`; };
function listMenu(p) {
  const list = !p.artists; sheet(p.name, () => [item('m-play', 'Play', does(() => spotify('play', { context: p.uri }).catch(spFail))), list && p.mine ? item('m-edit', 'Edit details', does(() => editList(p))) : null,
    list && p.mine ? item('m-pic', 'Change picture', does(() => spotify('picture', { list: p.id }).then(x => { if (x) { toast('Picture changed. Spotify can take a minute to show it'); setTimeout(loadHome, 4000); } }, spFail))) : null,
    list && p.mine ? item('m-open', p.open ? 'Make private' : 'Make public', does(() => saveList(p, { ...p, open: !p.open }))) : null, item('m-link', 'Copy link', does(() => send('copyText', { text: link(p.uri) }))),
    list ? item('m-del', p.mine ? 'Delete playlist' : 'Remove from your library', does(() => removeList(p))) : null], 'm-play');
}
function removeList(p) {
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, p.mine ? `Delete “${p.name}”?` : `Remove “${p.name}” from your library?`), h('div', { className: 'row' }, item('yes', p.mine ? 'Delete' : 'Remove', () => { back(); spotify('delete', { list: p.id }).then(() => { SP.lists = SP.lists.filter(x => x.id !== p.id); toast(p.mine ? 'Playlist deleted' : 'Removed from your library'); if (SP.list?.id === p.id) { SP.sel.clear(); spBack(); } else spDraw(); }, spFail); }), item('no', 'Cancel', back, 'go')))), 'no');
}
function sortMenu() { sheet('Sort by', () => SORTS.map(([k, n]) => item('o-' + k, n + (k !== 'custom' && k === SP.sort ? (SP.up ? ' ↑' : ' ↓') : ''), () => { SP.up = k === SP.sort ? !SP.up : k !== 'added'; if (k === 'custom') SP.up = true; SP.sort = k; Sound.play('ok'); layers.pop(); layers.at(-1).drawn = false; spDraw('sort'); }, k === SP.sort ? 'on' : '')), 'o-' + SP.sort); }
function listForm(title, p, save) {
  let d = { name: p.name || '', text: p.text || '', open: !!p.open }; const field = (k, label, max) => h('label', { className: 'field' }, label, h('span', { className: 'item box', data: { f: '', k } }, h('input', { value: d[k], maxLength: max, spellcheck: false, oninput: e => d[k] = e.target.value })));
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, title), field('name', 'Name', 100), field('text', 'Description', 300), h('div', { className: 'row' }, item('open', 'Public', () => { d.open = !d.open; Sound.play('ok'); drawLayer(); }, '', d.open ? 'On' : 'Off'), item('save', 'Save', () => { if (!d.name.trim()) return toast('Give the playlist a name first', true); back(); save(d); }, 'go')))), 'name');
}
const editList = p => listForm('Edit details', p, d => saveList(p, d));
function saveList(p, d) { spotify('edit', { list: p.id, name: d.name, text: d.text || '', open: d.open }).then(() => { const now = { ...p, name: d.name.trim(), text: d.text?.trim() || p.text, open: d.open }; SP.lists = SP.lists.map(x => x.id === p.id ? now : x); if (SP.list?.id === p.id) SP.list = now; toast('Playlist updated'); spDraw(); }, spFail); }
function newList(l, moving) {
  const from = SP.list; listForm('New playlist', {}, d => spotify('create', { name: d.name, text: d.text, open: d.open, uris: uris(l) }).then(async p => {
    p.count = uris(l).length; SP.lists = [p, ...(SP.lists || [])]; if (S.spotifyOrder.length) { S.spotifyOrder = keepMissing(S.spotifyOrder, ordered().map(x => x.id)); send('spotifyOrder', { order: S.spotifyOrder }); }
    toast(l.length ? `${songs(p.count)} ${moving ? 'moved' : 'added'} to ${p.name}` : `${p.name} is ready`); if (moving) await cut(l, from, true); SP.sel.clear(); spDraw();
  }, spFail));
}
const uris = l => l.filter(s => s.uri && !s.local).map(s => s.uri);
function pickList(l, moving) {
  const from = SP.list, to = (SP.lists || []).filter(p => (p.mine || p.shared) && p.id !== from?.id); if (!uris(l).length) return toast('Those songs can\'t go in a playlist', true); if (moving) l = l.filter(s => uris([s]).length);
  sheet(`${moving ? 'Move' : 'Add'} ${l.length === 1 ? `“${l[0].name}”` : songs(l.length)} to…`, () => [item('new', 'New playlist', does(() => newList(l, moving))), ...to.map(p => item('t-' + p.id, p.name, does(async () => {
    try { await spotify('add', { list: p.id, uris: uris(l) }); } catch (e) { return spFail(e); }
    p.count = (p.count || 0) + uris(l).length; toast(`${songs(uris(l).length)} ${moving ? 'moved' : 'added'} to ${p.name}`); if (moving) await cut(l, from, true); SP.sel.clear(); spMarks();
  }), '', p.count == null ? '' : songs(p.count)))], 'new');
}
async function cut(l, from = SP.list, quiet) {
  if (!SP.whole) return toast('Still loading this playlist. Try again in a moment', true); if (!from || !l.length) return;
  const gone = new Set(l.map(s => s.k)), rest = SP.songs.filter(s => !gone.has(s.k)), cutting = new Set(l.map(s => s.uri)), keep = rest.map((s, at) => ({ uri: s.uri, at })).filter(x => cutting.has(x.uri));
  if (l.some(s => !s.uri || s.local)) { spFail('Songs from your own files have to be removed in Spotify'); if (l.length === 1) return; l = l.filter(s => s.uri && !s.local); return cut(l, from, quiet); }
  try { await spotify('cut', { list: from.id, uris: [...cutting], keep }); } catch (e) { return spFail(e); }
  if (SP.list?.id === from.id) { SP.songs = rest; SP.total = rest.length; } const p = SP.lists?.find(p => p.id === from.id); if (p) p.count = rest.length; SP.sel.clear(); if (!quiet) toast(`${songs(l.length)} removed`); if (top_()) spSongs();
}

// ---------- dragging playlists and songs into a new order ----------
let grabbed = null, carriedAt = -999; const carried = () => performance.now() - carriedAt < 250;
addEventListener('mousedown', e => {
  if (!top_() || e.button !== 0 || SP.carry) return; const el = e.target.closest('#lists .card, #songs .song'); if (!el) return;
  grabbed = { el, x: e.clientX, y: e.clientY, k: el.dataset.k, songs: el.classList.contains('song') };
});
addEventListener('mousemove', e => {
  if (SP.carry) return carry(e.clientX, e.clientY); if (!grabbed || Math.hypot(e.clientX - grabbed.x, e.clientY - grabbed.y) < 7) return;
  const l = grabbed; grabbed = null; if (l.songs && !movable()) { carriedAt = performance.now(); if (editable()) toast(SP.whole ? 'To move songs, sort by custom order and clear the search' : 'Still loading this playlist. Try again in a moment', true); return; }
  if (l.songs && !SP.sel.has(l.k)) { SP.sel.clear(); SP.sel.add(l.k); SP.anchor = l.k; spMarks(); }
  const keys = l.songs ? new Set(SP.sel) : new Set([l.k]), name = keys.size > 1 ? songs(keys.size) : l.el.querySelector('.cname').textContent;
  SP.carry = { ...l, keys, box: l.songs ? '#songs' : '#lists', ghost: h('div', { className: 'carry' }, name), line: h('div', { className: 'dropline' }) }; layers.at(-1).busy = true; document.body.append(SP.carry.ghost, SP.carry.line); document.body.classList.add('dragging');
  document.querySelectorAll(SP.carry.box + ' .item').forEach(x => x.classList.toggle('lifted', keys.has(x.dataset.k))); Sound.play('ok'); carry(e.clientX, e.clientY); SP.carry.roll = setInterval(rollEdges, 16);
}, true);
function carry(x, y) {
  const c = SP.carry; c.x = x; c.y = y; c.ghost.style.translate = `${x + 14}px ${y + 10}px`;
  const all = [...document.querySelectorAll(c.box + ' .item')], view = $('.spotify .scroll').getBoundingClientRect(); if (!all.length) return; const rows = c.box === '#songs' ? !spListed('spSongCards') : spListed('spList');
  // The closest gap between two items
  let best = null; all.forEach((el, i) => { const r = el.getBoundingClientRect(); if (r.bottom < view.top || r.top > view.bottom) return; const dx = rows ? 0 : Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), d = Math.hypot(dx, dy * (rows ? 1 : 2)); if (!best || d < best.d) best = { d, i, r }; });
  if (!best) return; const after = rows ? y > best.r.top + best.r.height / 2 : x > best.r.left + best.r.width / 2, r = best.r; c.to = best.i + after;
  c.line.style.cssText = rows ? `left:${r.left}px;width:${r.width}px;height:.3rem;top:${(after ? r.bottom : r.top) - 2 + (after ? 1 : -1) * 3}px` : `top:${r.top}px;height:${r.height}px;width:.3rem;left:${(after ? r.right : r.left) - 2 + (after ? 1 : -1) * 9}px`;
}
function rollEdges() { const c = SP.carry, s = $('.spotify .scroll'); if (!c || !s) return; const r = s.getBoundingClientRect(), d = c.y < r.top + 60 ? c.y - r.top - 60 : c.y > r.bottom - 60 ? c.y - r.bottom + 60 : 0; if (d) { s.scrollTop += Math.max(-22, Math.min(22, d / 3)); carry(c.x, c.y); } }
addEventListener('mouseup', () => { grabbed = null; if (SP.carry) stopCarry(false); }, true);
addEventListener('blur', () => { grabbed = null; if (SP.carry) stopCarry(true); });
function stopCarry(cancel) {
  const c = SP.carry; if (!c) return; SP.carry = null; clearInterval(c.roll); c.ghost.remove(); c.line.remove(); document.body.classList.remove('dragging'); document.querySelectorAll('.lifted').forEach(x => x.classList.remove('lifted')); const l = layers.find(l => l.music); if (l) l.busy = false; carriedAt = performance.now();
  if (cancel || c.to == null) { if (cancel) Sound.play('back'); return; }
  const arrange = (all, key) => { const moving = all.filter(x => c.keys.has(key(x))), before = all.slice(0, c.to).filter(x => !c.keys.has(key(x))); return [...before, ...moving, ...all.slice(c.to).filter(x => !c.keys.has(key(x)))]; };
  if (!c.songs) { const was = ordered(), now = arrange(was, p => 'p-' + p.id); if (now.every((p, i) => p === was[i])) return; S.spotifyOrder = now.map(p => p.id); send('spotifyOrder', { order: S.spotifyOrder }); Sound.play('ok'); return spDraw(c.k); }
  const was = SP.songs, now = arrange(was, s => s.k); if (now.every((s, i) => s === was[i])) return; const from = was.map((s, i) => c.keys.has(s.k) ? i : -1).filter(i => i >= 0), list = SP.list.id;
  SP.songs = now; Sound.play('ok'); spSongs();
  // One change at a time, so quick moves in a row can't cross each other
  moves = moves.then(() => spotify('move', { list, from, to: c.to, total: was.length })).catch(e => { spFail(e); if (SP.list?.id === list) { SP.songs = was; spSongs(); } });
}
let moves = Promise.resolve();
