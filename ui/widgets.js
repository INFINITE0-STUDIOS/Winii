// Widgets live in the grid with the apps: a music player two tiles wide, and pictures or GIFs of any size.
const isWidget = id => !!id?.startsWith('wid:'), widgetOf = id => (S.widgets || []).find(w => w.id === id), widgetUrl = w => '/widget/' + encodeURIComponent(w.file);
const widgetName = w => ({ music: 'Music player', jump: 'Jump back in', album: 'Photo album', weather: 'Weather', event: 'Next event', note: 'Sticky note', pick: 'What should I play?' })[w.kind] || 'Picture', saveWidget = (w, order) => send('widget', { op: 'save', ...(order ? { order } : {}), widget: { id: w.id, tab: w.tab, kind: w.kind, w: w.w, h: w.h, file: w.file, note: w.note, x: w.x, y: w.y, z: w.z, shots: w.shots, every: w.every, page: w.page || 0, name: w.name || '' } });

// ---------- where everything sits ----------
// Fills each page from the top left. A tile that doesn't fit moves on, and smaller ones after it fill the gap
function pack(list, cols = COLS, rows = PER / COLS) {
  const pages = [], at = new Map(), others = Math.ceil(list.reduce((n, g) => n + (g.widget ? 0 : 1), 0) / (cols * rows));
  for (const g of list) {
    const w = Math.max(1, Math.min(g.w || 1, cols)), h_ = Math.max(1, Math.min(g.h || 1, rows)); let put = null;
    for (let p = Math.min(g.page || 0, others); !put; p++) { // a widget stays on the page it was put on
      while (pages.length < p) pages.push({ used: Array(cols * rows).fill(false), left: cols * rows, items: [] });
      const pg = pages[p] ||= { used: Array(cols * rows).fill(false), left: cols * rows, items: [] }; if (pg.left < w * h_) continue;
      for (let y = 0; y + h_ <= rows && !put; y++) for (let x = 0; x + w <= cols && !put; x++) { let free = true; for (let b = 0; b < h_ && free; b++) for (let a = 0; a < w && free; a++) free = !pg.used[(y + b) * cols + x + a]; if (free) put = { g, p, x, y, w, h: h_ }; }
      if (put) { for (let b = 0; b < h_; b++) for (let a = 0; a < w; a++) pg.used[(put.y + b) * cols + put.x + a] = true; pg.left -= w * h_; pg.items.push(put); }
    }
    at.set(g.id, put);
  }
  if (!pages.length) pages.push({ used: Array(cols * rows).fill(false), left: cols * rows, items: [] }); return { pages, at };
}
const sitAt = (el, o) => { el.style.gridArea = `${o.y + 1} / ${o.x + 1} / span ${o.h || 1} / span ${o.w || 1}`; if (el.dataset) { el.dataset.y = o.y; el.dataset.h = o.h || 1; el.dataset.x = o.x; } };

// ---------- the tiles ----------
function widgetTile(w, i) {
  const b = h('div', { className: 'tile widget ' + (LIVE[w.kind] ? 'w-' : '') + w.kind + (drag?.id === w.id ? ' held' : ''), role: 'button', ariaLabel: widgetName(w), data: { f: '', k: w.id, i } });
  if (w.kind === 'music') {
    const ctl = (k, d, solid) => h('button', { className: 'mctl', tabIndex: -1, ariaLabel: { previous: 'Previous song', next: 'Next song' }[k] || '', data: { p: k }, onclick: e => { e.stopPropagation(); pressPlayer(k); } }, svg(d, solid));
    const shape = w.w === 1 && w.h === 1 ? 'mini' : w.w / w.h >= 1.5 ? 'wide' : w.w === 1 ? 'thin' : 'tall'; // laid out to suit its shape
    b.append(h('span', { className: 'face mface' }, h('span', { className: 'mwidget ' + shape }, h('span', { className: 'pcover' }), h('span', { className: 'mside' }, h('span', { className: 'pwords' }, h('b', { className: 'ptitle' }), h('small', { className: 'partist' })), h('span', { className: 'mbtns' }, ctl('shuffle', SHUFFLE), ctl('previous', 'M18 6v12L9 12zM7 6v12', 1), ctl('toggle', PLAY, 1), ctl('next', 'M6 6v12l9-6zM17 6v12', 1), ctl('loop', LOOP)), h('span', { className: 'pseek' }, h('span', { className: 'pt' }), h('span', { className: 'pbar' }, h('i')), h('span', { className: 'pt' }))))));
    b.onclick = e => { if (!e.target.closest?.('.pseek,.mbtns') && performance.now() - seekEnd > 350) openSpotify(); }; // only the cover and the song's name open it
  } else if (w.kind === 'jump') {
    const g = lastPlayed(), a = g?.art || {}, src = a.banner || a.hero || a.header || a.cover || a.box; b.append(h('span', { className: 'face jump' }, src ? h('img', { src, alt: '', draggable: false }) : null, h('span', { className: 'jwords' }, h('small', {}, g ? 'Continue playing?' : 'Nothing played yet'), g ? h('b', {}, g.name) : null)));
    b.onclick = () => g ? launch(g) : toast('Play a game first, and it will show up here');
  } else if (LIVE[w.kind]) { b.append(liveFace(w)); b.onclick = e => LIVE[w.kind].open(widgetOf(w.id) || w, e);
  } else if (w.kind === 'album') { const s = albumNow(w); b.append(h('span', { className: 'face wpic' }, s ? shotImg(s) : null)); b.onclick = () => openAlbum_(w.id);
  } else { const img = h('img', { src: widgetUrl(w), alt: '', draggable: false, onload: () => cropTo(img, w) }); b.append(h('span', { className: 'face wpic' }, img)); b.onclick = () => openPicture(w.id); }
  return b;
}
// The game played most recently, counting ones started from Steam itself
const lastPlayed = () => plazaGames().find(g => g.recent && g.installed);
// Shows the chosen part: x and y are the point in the middle (0 to 1), z is how far it's zoomed in
function cropSize(img, z) { const f = img.parentElement, a = f.clientWidth / Math.max(1, f.clientHeight), i = img.naturalWidth / Math.max(1, img.naturalHeight); return i > a ? [i / a * z, z] : [z, a / i * z]; }
function cropTo(img, d) { if (!img.naturalWidth || !img.parentElement?.clientHeight) return; const [w, h_] = cropSize(img, d.z || 1), side = (n, c) => Math.max(1 - n, Math.min(0, .5 - c * n)) * 100 + '%'; img.style.cssText = `position:absolute;max-width:none;width:${w * 100}%;height:${h_ * 100}%;left:${side(w, d.x ?? .5)};top:${side(h_, d.y ?? .5)}`; }
// ---------- albums ----------
// Every picture is shown once, in a shuffled order, before any comes up again
const ALBUMS = new Map(); const mixed = n => { const l = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
function albumNow(w) { let a = ALBUMS.get(w.id); const n = w.shots?.length || 0; if (!n) return null; if (!a || a.n !== n) ALBUMS.set(w.id, a = { n, order: mixed(n), i: 0, since: performance.now() }); return w.shots[a.order[a.i]]; }
function albumNext(w) { const a = ALBUMS.get(w.id), last = a.order[a.i]; if (++a.i >= a.n) { a.order = mixed(a.n); a.i = 0; if (a.n > 1 && a.order[0] === last) a.order.push(a.order.shift()); } a.since = performance.now(); return w.shots[a.order[a.i]]; }
const shotImg = s => { const img = h('img', { src: widgetUrl(s), alt: '', draggable: false, onload: () => cropTo(img, s) }); return img; };
setInterval(() => {
  if (!active || document.hidden || drag) return;
  for (const el of document.querySelectorAll('#grid .widget.album')) {
    const w = widgetOf(el.dataset.k), a = ALBUMS.get(w?.id); if (!w || !a || a.busy || (w.shots?.length || 0) < 2 || performance.now() - a.since < Math.max(2, w.every || 10) * 1000) continue;
    // The next one fades in over the last once it's ready
    const s = albumNext(w), face = el.querySelector('.face'), old = [...face.children], img = shotImg(s); img.classList.add('soon'); a.busy = true; const go = () => { a.busy = false; a.since = performance.now(); cropTo(img, s); void img.offsetWidth; img.classList.add('shown'); setTimeout(() => { old.forEach(o => o.remove()); img.classList.remove('soon', 'shown'); }, 1500); };
    face.append(img); img.decode().then(go, go);
  }
}, 250);
function dressWidgets() { document.querySelectorAll('#grid .album img').forEach(img => { const w = widgetOf(img.closest('.tile').dataset.k), s = w && albumNow(w); if (s && img.complete) cropTo(img, s); }); document.querySelectorAll('#grid .picture img').forEach(img => { const w = widgetOf(img.closest('.tile').dataset.k); if (w && img.complete) cropTo(img, w); }); if ($('#grid .mwidget')) { paintPlayers(); progressBar(); } }
addEventListener('resize', dressWidgets);

// ---------- adding and removing ----------
function putWidget(w) {
  const seen = tabs().filter(t => t.id !== 'open'), to = tab !== 'open' && !QUERY ? tab : (seen.find(t => t.id === 'all') || seen[0])?.id; if (!to) return toast('Show another group first. Widgets can\'t go in Opened Apps', true); if (to !== tab) goTab(to); w = { id: 'wid:' + Math.random().toString(36).slice(2, 11), tab: to, w: 2, h: 1, x: .5, y: .5, z: 1, page: tab === to ? page : 0, ...w };
  // It goes first on the page being looked at
  const ids = curTab().cells.map(g => g.id), first = pack(entries()).pages[page]?.items[0]?.g.id, at = first && first !== '+' ? ids.indexOf(first) : ids.length; ids.splice(Math.max(0, at), 0, w.id);
  S.widgets = [...(S.widgets || []), w]; S.orders[to] = keepMissing(S.orders[to], ids); saveWidget(w, S.orders[to]); while (layers.length) back(); cur = w.id; page = pack(entries()).at.get(w.id).p; render(); describe(); toast('Widget added');
}
function deleteWidget(id) { if (!widgetOf(id)) return; S.widgets = S.widgets.filter(w => w.id !== id); if (cur === id) cur = null; Sound.play('back'); send('widget', { op: 'delete', id }); render(); describe(); toast('Widget deleted'); }
function widgetMenu(id) { const w = widgetOf(id); if (!w) return; sheet(widgetName(w), () => [...(w.kind === 'jump' ? [item('wo-open', 'Play', does(() => { const g = lastPlayed(); if (g) launch(g); })), item('wo-page', 'Open game page', does(() => { const g = lastPlayed(); if (g) openGame(g.id); })), item('wo-size', 'Change size', does(() => sizeWidget(widgetOf(id))))] : LIVE[w.kind] ? [item('wo-open', LIVE[w.kind].menu, does(() => LIVE[w.kind].open(w))), w.kind === 'note' && noteTicks(w).length ? item('wo-tick', 'Check things off', does(() => tickSheet(w))) : null, w.kind === 'note' ? item('wo-note', 'Choose another note', does(() => pickNote(f => { w.note = f; saveWidget(w); render(); }))) : null, item('wo-size', 'Change size', does(() => sizeWidget(widgetOf(id))))].filter(Boolean) : w.kind === 'music' ? [item('wo-open', 'Open Spotify', does(() => openSpotify())), item('wo-size', 'Change size', does(() => sizeWidget(widgetOf(id))))] : [item('wo-open', 'View and edit', does(() => w.kind === 'album' ? openAlbum_(id) : openPicture(id)))]), item('wo-del', 'Delete widget', does(() => deleteWidget(id)))], 'wo-open'); }
// Pictures come from this PC or from Winii's own gallery. Either way the widget gets its own copy
let gotShots = null, picking = null; // what to do with the chosen files, and what's ticked in the gallery
function chooseShots(many, then) {
  sheet(many ? 'Choose pictures from' : 'Choose a picture from', () => [item('cs-pc', 'This PC', does(() => { gotShots = then; send('widget', { op: 'pick', many }); })), item('cs-gal', 'Winii gallery', does(() => { gotShots = then; fromGallery(many, null, p => !p.video); }))], 'cs-pc');
}
function widgetPicked(m) { const go = gotShots; gotShots = null; if (go && m.files?.length) go(m.files); }
function fromGallery(many, then, fits = () => true) {
  picking = new Set(); send('photos'); const use = l => { back(); then ? then(l) : send('widget', { op: 'gallery', files: l }); }, shots = () => (PHOTOS || []).filter(fits);
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, many ? 'Choose pictures' : 'Choose a picture'), !PHOTOS ? h('p', {}, 'Loading your gallery…') : !shots().length ? h('p', {}, 'Your gallery is empty. Press Alt + ` anywhere to take a screenshot.') : null,
    many && shots().length ? h('div', { className: 'row pickbar' }, item('pk-done', picking.size ? `Use ${picking.size} ${picking.size === 1 ? 'picture' : 'pictures'}` : 'Pick some pictures', () => picking.size ? use([...picking]) : toast('Pick at least one picture', true), 'go'), item('pk-all', 'Select all', () => { shots().forEach(p => picking.add(p.file)); Sound.play('ok'); drawLayer(); })) : null,
    h('div', { className: 'pickgrid' }, shots().map(p => h('button', { className: 'item pickshot' + (picking.has(p.file) ? ' on' : ''), tabIndex: -1, ariaLabel: p.name, data: { f: '', k: 'pk-' + p.file }, onclick: () => { if (!many) return use([p.file]); picking.has(p.file) ? picking.delete(p.file) : picking.add(p.file); Sound.play('move', 4); layers.at(-1).focus = 'pk-' + p.file; drawLayer(); } }, h('img', { src: photoUrl(p, 'thumb'), alt: '', loading: 'lazy', draggable: false }), picking.has(p.file) ? h('i', {}, h('span', { className: 'tick' })) : null))))), null); layers.at(-1).pickshots = true;
}
const choosePicture = who => chooseShots(false, files => { if (who === 'new') return setUpPicture(files[0]); const w = widgetOf(who); if (!w) return; Object.assign(w, { file: files[0], x: .5, y: .5, z: 1 }); saveWidget(w); render(); drawLayer(); });

// ---------- size and crop ----------
function sizePick(d, changed) {
  const cols = COLS, rows = PER / COLS;
  const cells = []; for (let y = 1; y <= rows; y++) for (let x = 1; x <= cols; x++) cells.push(h('button', { className: 'item cell' + (x <= d.w && y <= d.h ? ' in' : ''), tabIndex: -1, title: `${x} × ${y}`, ariaLabel: `${x} by ${y}`, data: { f: '', k: `z-${x}-${y}` }, onclick: () => { d.w = x; d.h = y; Sound.play('move', x); changed(); layers.at(-1).focus = `z-${x}-${y}`; drawLayer(); } }));
  return [h('h3', {}, `Size: ${d.w} × ${d.h}`), h('p', { className: 'note' }, 'Pick how many tiles wide and tall it is. This is your page.'), h('div', { className: 'cellpick', style: `grid-template-columns:repeat(${cols},2.6rem)` }, cells)];
}
// Given a widget that's already there, changes it right away. Otherwise it's a new one
function sizeWidget(w, fresh) {
  const music = w?.kind === 'music', live = LIVE[(w || fresh)?.kind], d = w || fresh || { kind: 'jump', w: Math.min(3, COLS), h: Math.min(2, PER / COLS) };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, live ? widgetName(d) : music ? 'Music player' : 'Jump back in'), h('p', {}, live ? live.about : music ? 'The cover and buttons fit themselves to the size you pick.' : 'Shows the game you played last. Click it to keep playing.'), ...sizePick(d, () => { if (w) { Object.assign(widgetOf(w.id) || {}, { w: d.w, h: d.h }); saveWidget(d); render(); } }), h('div', { className: 'row' }, w ? item('done', 'Done', back, 'go') : item('add', 'Add widget', () => putWidget(d), 'go'), w ? null : item('no', 'Cancel', back)))), `z-${d.w}-${d.h}`);
}
// size: the widget, for the frame's shape. d: the picture and its crop
function cropPart(d, size, changed) {
  const cols = COLS, rows = PER / COLS, grid = $('#grid'), gap = parseFloat(getComputedStyle(grid).columnGap) || 14, t = (grid.clientWidth - (cols - 1) * gap) / cols, wide = size.w * t + (size.w - 1) * gap, high = size.h * t + (size.h - 1) * gap, rem = parseFloat(getComputedStyle(document.documentElement).fontSize), k = Math.min(34 * rem / wide, 17 * rem / high);
  const img = h('img', { src: widgetUrl(d), alt: '', draggable: false, onload: () => cropTo(img, d) }), frame = h('div', { className: 'cropbox', style: `width:${wide * k / rem}rem;height:${high * k / rem}rem;border-radius:${t * .19 * k / rem}rem` }, img); if (img.complete) requestAnimationFrame(() => cropTo(img, d));
  let from = null; frame.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, y: e.clientY, cx: d.x, cy: d.y }; frame.setPointerCapture(e.pointerId); layers.at(-1).busy = true; e.stopPropagation(); });
  frame.addEventListener('pointermove', e => { if (!from) return; const [w, h_] = cropSize(img, d.z), hold = (v, n) => n <= 1.0001 ? .5 : Math.max(.5 / n, Math.min(1 - .5 / n, v)); d.x = hold(from.cx - (e.clientX - from.x) / (frame.clientWidth * w), w); d.y = hold(from.cy - (e.clientY - from.y) / (frame.clientHeight * h_), h_); cropTo(img, d); });
  const done = () => { if (!from) return; from = null; layers.at(-1).busy = false; changed(); }; frame.addEventListener('pointerup', done); frame.addEventListener('pointercancel', done);
  return [h('h3', {}, 'Crop'), h('p', { className: 'note' }, 'Drag the picture to move it, and use the slider to zoom.'), frame,
    h('label', { className: 'field slide-row' }, 'Zoom', h('span', { className: 'item box', data: { f: '', k: 'zoom', step: .1 } }, h('input', { type: 'range', min: 1, max: 4, step: .02, value: d.z, ariaLabel: 'Zoom', oninput: e => { d.z = +e.target.value; cropTo(img, d); }, onchange: changed })))];
}
const sizeAndCrop = (d, changed) => [...namePart(d, changed), ...sizePick(d, changed), ...cropPart(d, d, changed)];
// ---------- the album's own page ----------
const UNITS = [['seconds', 1], ['minutes', 60], ['hours', 3600]];
function albumEditor(d, ui, changed) {
  const n = d.shots.length; ui.at = Math.max(0, Math.min(ui.at, n - 1)); const s = d.shots[ui.at]; ui.unit ??= d.every % 3600 === 0 ? 2 : d.every % 60 === 0 ? 1 : 0; const tell = () => { d.every = Math.max(2, Math.round((+ui.num || 0) * UNITS[ui.unit][1])); changed(); }; ui.num ??= String(d.every / UNITS[ui.unit][1]);
  return [...namePart(d, changed), h('h3', {}, 'Change picture every'), h('div', { className: 'row every' }, h('span', { className: 'item box', data: { f: '', k: 'every' } }, h('input', { type: 'number', min: 1, max: 999, value: ui.num, ariaLabel: 'How long each picture stays', oninput: e => { ui.num = e.target.value; tell(); } })), ...UNITS.map(([name], i) => item('u-' + i, name, () => { ui.unit = i; Sound.play('ok'); tell(); drawLayer(); }, i === ui.unit ? 'on' : ''))),
    ...sizePick(d, changed), h('h3', {}, `Pictures: ${n}`), h('p', { className: 'note' }, 'They play in a shuffled order. Pick one to crop it or take it out.'),
    h('div', { className: 'shotstrip' }, d.shots.map((x, i) => h('button', { className: 'item pickshot' + (i === ui.at ? ' on' : ''), tabIndex: -1, ariaLabel: `Picture ${i + 1}`, data: { f: '', k: 'sh-' + i }, onclick: () => { ui.at = i; Sound.play('move', 4); layers.at(-1).focus = 'sh-' + i; drawLayer(); } }, h('img', { src: widgetUrl(x), alt: '', loading: 'lazy', draggable: false })))),
    h('div', { className: 'row' }, item('sh-add', 'Add pictures', () => chooseShots(true, files => { d.shots.push(...files.map(newShot)); changed(); drawLayer(); })), n > 1 ? item('sh-rm', 'Remove this picture', () => { const [gone] = d.shots.splice(ui.at, 1); changed(); if (!widgetOf(d.id)) send('widget', { op: 'discard', files: [gone.file] }); drawLayer(); }) : null), ...(s ? cropPart(s, d, changed) : [])];
}
// Its name shows up top while it's pointed at
function namePart(d, changed) { let wait = 0; return [h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'wname' } }, h('input', { value: d.name || '', maxLength: 40, placeholder: 'Shows up top when you point at it', spellcheck: false, autocomplete: 'off', oninput: e => { d.name = e.target.value; clearTimeout(wait); wait = setTimeout(changed, 500); }, onchange: () => { clearTimeout(wait); changed(); } })))]; }
const newShot = file => ({ file, x: .5, y: .5, z: 1 });
function setUpAlbum(files) {
  const d = { kind: 'album', w: Math.min(3, COLS), h: Math.min(2, PER / COLS), shots: files.map(newShot), every: 10 }, ui = { at: 0 }; let added = false;
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Photo album'), ...albumEditor(d, ui, () => { }), h('div', { className: 'row' }, item('add', 'Add widget', () => { added = true; putWidget(d); }, 'go'), item('no', 'Cancel', back)))), 'every');
  Object.assign(layers.at(-1), { widget: true, close: () => { if (!added) send('widget', { op: 'discard', files: d.shots.map(s => s.file) }); } });
}
function openAlbum_(id) {
  const w0 = widgetOf(id); if (!w0) return; Sound.play('ok'); const ui = { at: Math.max(0, w0.shots.indexOf(albumNow(w0))) };
  push(() => { const w = widgetOf(id) || w0; return h('section', { className: 'panel picpanel' }, h('div', { className: 'scroll' }, h('div', { className: 'item picfull', data: { f: '', k: 'pic' } }, h('img', { src: widgetUrl(w.shots[Math.min(ui.at, w.shots.length - 1)]), alt: '', draggable: false })), h('p', { className: 'note more' }, 'Scroll down to change it'), ...albumEditor(w, ui, () => { saveWidget(w); render(); describe(); }), h('div', { className: 'row' }, item('del', 'Delete widget', () => { back(); deleteWidget(id); }), item('done', 'Done', back, 'go')))); }, 'pic'); layers.at(-1).widget = true;
}
function setUpPicture(file) {
  const d = { kind: 'picture', file, w: 2, h: 2, x: .5, y: .5, z: 1 }; d.h = Math.min(2, PER / COLS); let added = false;
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Picture widget'), ...sizeAndCrop(d, () => { }), h('div', { className: 'row' }, item('add', 'Add widget', () => { added = true; putWidget(d); }, 'go'), item('other', 'Choose another picture', () => { back(); choosePicture('new'); }), item('no', 'Cancel', back)))), `z-${d.w}-${d.h}`);
  Object.assign(layers.at(-1), { widget: true, close: () => { if (!added) send('widget', { op: 'discard', files: [file] }); } });
}
function openPicture(id) {
  const d = widgetOf(id); if (!d) return; Sound.play('ok');
  push(() => { const w = widgetOf(id) || d; return h('section', { className: 'panel picpanel' }, h('div', { className: 'scroll' }, h('div', { className: 'item picfull', data: { f: '', k: 'pic' } }, h('img', { src: widgetUrl(w), alt: '', draggable: false })), h('p', { className: 'note more' }, 'Scroll down to change it'), ...sizeAndCrop(w, () => { saveWidget(w); render(); describe(); }), h('div', { className: 'row' }, item('swap', 'Replace picture', () => choosePicture(id)), item('del', 'Delete widget', () => { back(); deleteWidget(id); }), item('done', 'Done', back, 'go')))); }, 'pic'); layers.at(-1).widget = true;
}
