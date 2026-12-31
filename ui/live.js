// Widgets that keep themselves up to date: weather, the next event, a sticky note, and the one that picks a game.
// Also brings the weather outside into the plaza and onto the apps area.

// ---------- the weather right now ----------
let WXN = {}, skyAt = 0, SNOWY = 0;
const skyKey = () => { const w = wxSaved(), all = wxPlaces(), p = all[Math.min(w.at, all.length - 1)]; return p ? { p, w, key: JSON.stringify([p.here ? 'here' : [p.lat, p.lon], w.metric]) } : null; };
function skyAsk() {
  const now = skyKey(); if (!now) { if (WXN.key || !skyAt) { WXN = {}; Plaza.weather(null); SNOWY = 0; freshen('weather'); } skyAt = 1; return; }
  if (now.key !== WXN.key) { WXN = { key: now.key, place: now.p }; skyAt = 0; freshen('weather'); } if (performance.now() - skyAt < 900000 && skyAt > 1) return;
  skyAt = performance.now(); send('weather', { op: 'now', key: now.key, here: !!now.p.here, lat: now.p.lat || 0, lon: now.p.lon || 0, metric: now.w.metric });
}
function skyCame(m) {
  if (m.key !== WXN.key) return; if (!m.data) { WXN.error = m.error; skyAt = performance.now() - 780000; return freshen('weather'); } // tries again in two minutes
  WXN.data = m.data; WXN.error = null; const c = m.data.current, code = c.weather_code, AMOUNT = { 51: .25, 53: .4, 55: .6, 56: .3, 57: .6, 61: .4, 63: .7, 65: 1, 66: .4, 67: 1, 71: .4, 73: .7, 75: 1, 77: .4, 80: .4, 81: .7, 82: 1, 85: .5, 86: 1, 95: .8, 96: 1, 99: 1 };
  const kind = code >= 95 ? 'storm' : (code >= 71 && code <= 77) || code >= 85 ? 'snow' : code >= 51 ? 'rain' : code === 45 || code === 48 ? 'fog' : ''; setSky({ kind, amount: AMOUNT[code] || 0, night: !c.is_day, south: m.data.latitude < 0, stars: code <= 1 ? 1 : code === 2 ? .7 : .35 }); freshen('weather');
}
function setSky(s) { Plaza.weather(s); if (s.kind === 'snow' && !SNOWY && !setSky.known) pile = .55; setSky.known = true; SNOWY = s.kind === 'snow' ? s.amount : 0; }
setInterval(() => { if (loaded) skyAsk(); }, 60000);
// Snow builds up along the top of the apps area while it falls, then melts away
let pile = 0, pileDrawn = '';
setInterval(() => { pile = SNOWY ? Math.min(1, pile + SNOWY / 150) : Math.max(0, pile - 1 / 45); if (!document.hidden && ROLE === 'main') drawPile(); }, 1000);
function drawPile() {
  let c = $('#snow'); const deck = $('#deck'), key = [Math.round(pile * 200), deck.clientWidth].join(); if (key === pileDrawn) return; pileDrawn = key; if (!pile) return c?.remove(); if (!c) deck.append(c = h('canvas', { id: 'snow' }));
  const d = Math.min(devicePixelRatio || 1, 2), rem = parseFloat(getComputedStyle(document.documentElement).fontSize), W = deck.offsetWidth, up = 2.2 * rem, tall = 5 * rem, r = 2.6 * rem; c.width = W * d; c.height = tall * d; c.style.cssText = `width:${W}px;height:${tall}px;top:${-up}px`; const x2 = c.getContext('2d'); x2.scale(d, d);
  const edge = x => { const a = Math.min(x, W - x); return a >= r ? 0 : r - Math.sqrt(Math.max(0, r * r - (r - a) ** 2)); }, thin = x => { const a = Math.min(x, W - x) / r; return Math.max(0, Math.min(1, (a - .22) / .9)) ** .7; }, lump = x => .74 + .16 * Math.sin(x / rem * .21 + 1) + .1 * Math.sin(x / rem * .57 + 4) + .05 * Math.sin(x / rem * 1.3), low = x => .55 + .3 * Math.sin(x / rem * .8 + 2) + .2 * Math.sin(x / rem * .37);
  x2.beginPath(); for (let x = r * .2; x <= W - r * .2; x += 4) x2.lineTo(x, up + edge(x) - pile * 1.65 * rem * lump(x) * thin(x)); for (let x = W - r * .2; x >= r * .2; x -= 4) x2.lineTo(x, up + edge(x) + pile * .5 * rem * low(x) * thin(x) + 1.5); x2.closePath();
  const g = x2.createLinearGradient(0, up - 1.6 * rem, 0, up + .8 * rem); g.addColorStop(0, '#fff'); g.addColorStop(.6, '#f3faff'); g.addColorStop(1, '#c4def0'); x2.shadowColor = '#0b2c4a55'; x2.shadowBlur = .3 * rem * d; x2.shadowOffsetY = .12 * rem * d; x2.fillStyle = g; x2.fill();
}
addEventListener('resize', () => { pileDrawn = ''; if (ROLE === 'main') drawPile(); });

// ---------- what each widget shows ----------
const shapeOf = w => w.w === 1 && w.h === 1 ? 'mini' : w.w === 1 ? 'thin' : w.h === 1 ? 'wide' : 'tall', PICK_ICON = 'M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5';
const liveFace = w => h('span', { className: 'face mface' }, h('span', { className: 'live s-' + shapeOf(w) }, LIVE[w.kind].show(w))); // the inner part is what scales with the tile
function freshen(kind) { document.querySelectorAll('#grid .w-' + kind).forEach(el => { const w = widgetOf(el.dataset.k); if (!w || drag?.id === w.id) return; const at = el.querySelector('.spaper')?.scrollTop; el.querySelector('.face').replaceWith(liveFace(w)); if (at) el.querySelector('.spaper').scrollTop = at; }); }
const LIVE = {
  weather: { menu: 'Open weather', about: 'Shows the weather for the place you picked in the weather app.', open: () => openWeather(), show(w) {
    const d = WXN.data; if (!d) return h('span', { className: 'lw empty' }, wxIcon(2), h('b', {}, WXN.error ? 'No weather right now' : WXN.key ? 'Getting the weather…' : 'Choose a place')); const c = d.current, D = d.daily, more = w.h > 1 || w.w > 3;
    return [h('span', { className: 'lw' }, wxIcon(c.weather_code, c.is_day), h('span', {}, h('b', {}, wxDeg(c.temperature_2m)), h('span', {}, WX_WORDS[c.weather_code] || ''), h('small', {}, `${WXN.place.name} · ${wxDeg(D.temperature_2m_max[0])} / ${wxDeg(D.temperature_2m_min[0])}`))),
      more && w.w > 1 ? h('span', { className: 'lhours' }, [1, 3, 5, 7].map(i => h('span', {}, h('small', {}, wxHour(d.hourly.time[i])), wxIcon(d.hourly.weather_code[i], d.hourly.is_day[i]), h('b', {}, wxDeg(d.hourly.temperature_2m[i]))))) : null]; } },
  event: { menu: 'Open', about: 'Shows what\'s next on your calendar. Bigger sizes show more events.', open: (w, e) => { const id = e?.target.closest?.('[data-ev]')?.dataset.ev || comingUp()[0]?.e.id; id ? openEvent(id) : openCalendar(); }, show(w) {
    const l = comingUp().slice(0, w.h > 1 ? w.h * 2 : 1); if (!l.length) return h('span', { className: 'le none' }, h('b', {}, 'Nothing coming up'), h('small', {}, 'Open the calendar to add something'));
    return h('span', { className: 'levs n' + l.length }, l.map(({ e, iso }) => h('span', { className: 'le', style: `--c:${EV_COLORS[e.color] || EV_COLORS[0]}`, data: { ev: e.id } }, h('small', {}, [evDay(iso), e.time ? calTime(e.time) : 'All day'].join(' · ')), h('b', {}, e.name)))); } },
  note: { menu: 'Open note', about: 'Shows one of your notes. Click a checkbox to tick it.', open: (w, e) => { const li = e?.target.closest?.('.todo li'); if (li) return tickNote(w.note, +li.dataset.line, !li.dataset.done); const p = PADS?.find(p => p.file === w.note); p ? openPad(p) : pickNote(f => { w.note = f; saveWidget(w); render(); }); }, show(w) {
    const p = PADS?.find(p => p.file === w.note); if (!p) return h('span', { className: 'le none' }, h('b', {}, PADS ? 'That note is gone' : ''), PADS ? h('small', {}, 'Click to choose another') : null);
    const paper = h('span', { className: 'paper spaper' }, mdPage(p.text)); paper.addEventListener('wheel', e => { if (paper.scrollHeight > paper.clientHeight + 2) e.stopPropagation(); }); return h('span', { className: 'lnote' }, h('b', {}, p.name), paper); } },
  pick: { menu: 'Pick a game', about: 'Picks one of your installed games, with some help from the critters.', open: () => pickForMe(), show: w => { const a = artsOf(w); return [h('span', { className: 'parts', style: `grid-template:repeat(${w.h},1fr)/repeat(${w.w},1fr)` }, a.now.map(g => h('span', { className: 'part' }, face(g)))), h('span', { className: 'pspin' }, svg(PICK_ICON))]; } },
};
setInterval(() => { if (active && !document.hidden) freshen('event'); }, 30000);
// Box art for the one that picks a game: one for each tile it covers, changing one at a time. Every game comes up before any repeats
const ARTS = new Map();
function nextArt(a) { const all = plazaGamesAll(); a.left = a.left.filter(id => all.some(g => g.id === id)); if (!a.left.length) a.left = mixed(all.length).map(i => all[i].id); const at = Math.max(0, a.left.findIndex(id => !a.now.some(g => g.id === id))); const [id] = a.left.splice(at, 1); return all.find(g => g.id === id); }
function artsOf(w) {
  let a = ARTS.get(w.id); if (!a) ARTS.set(w.id, a = { now: [], left: [], at: 0 }); const all = plazaGamesAll(), n = Math.min(w.w * w.h, 60); a.now = a.now.map(g => all.find(x => x.id === g.id)).filter(Boolean).slice(0, n);
  while (all.length && a.now.length < n) a.now.push(nextArt(a)); return a;
}
setInterval(() => {
  if (!active || document.hidden || drag) return;
  document.querySelectorAll('#grid .w-pick').forEach(el => {
    const a = ARTS.get(el.dataset.k), cells = el.querySelectorAll('.part'); if (!a || !cells.length || plazaGamesAll().length <= cells.length) return; a.at = (a.at + 1 + (cells.length > 2 ? Math.floor(Math.random() * (cells.length - 1)) : 0)) % cells.length;
    const cell = cells[a.at], g = nextArt(a), old = [...cell.children], f = face(g), img = f.querySelector('img'); a.now[a.at] = g; f.classList.add('soon'); cell.append(f); const go = () => { void f.offsetWidth; f.classList.add('shown'); setTimeout(() => { old.forEach(o => o.remove()); f.classList.remove('soon', 'shown'); }, 700); }; img ? img.decode().then(go, go) : go();
  });
}, 1800);

// ---------- the next event ----------
const evDay = iso => { const n = Math.round((calDay(iso) - calDay(calIso(new Date()))) / 864e5); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : calDay(iso).toLocaleDateString('en-US', n < 7 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' }); };
function comingUp() {
  const now = new Date(), today = calIso(now), time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, over = (e, d) => d === today && e.time && e.time < time;
  const next = e => { if (!e.repeat) return e.date >= today && !over(e, e.date) ? e.date : null; for (let d = e.date > today ? e.date : today, i = 0; i < 368; i++, d = calMove(d, 1)) if (evOn(e, d) && !over(e, d)) return d; return null; };
  const y = now.getFullYear(), soon = [...holidaysIn(y), ...holidaysIn(y + 1)].filter(e => e.date >= today).map(e => ({ e, iso: e.date }));
  return (S.events || []).map(e => ({ e, iso: next(e) })).filter(x => x.iso).concat(soon).sort((a, b) => a.iso.localeCompare(b.iso) || a.e.time.localeCompare(b.e.time));
}

// ---------- sticky notes ----------
function pickNote(use) {
  PADS = null; send('pad', { op: 'list' });
  push(() => h('section', { className: 'panel small sheet' }, h('div', { className: 'scroll' }, h('h2', {}, 'Choose a note'), h('div', { className: 'menulist' }, !PADS ? h('p', {}, 'Loading your notes…') : PADS.length ? PADS.map((p, i) => item('sn-' + i, p.name, () => { back(); use(p.file); })) : [h('p', {}, 'You don\'t have any notes yet.'), item('sn-open', 'Open notes', does(() => openPads()), 'go')]))), null); layers.at(-1).padPick = true;
}
const lineOf = (file, i) => PADS?.find(p => p.file === file)?.text.split('\n')[i];
function tickNote(file, line, on_) { const was = lineOf(file, line); if (was == null) return; Sound.play('move', on_ ? 6 : 2); send('pad', { op: 'tick', file, line, was, on: on_ }); }
const noteTicks = w => (PADS?.find(p => p.file === w.note)?.text.split('\n') || []).map((l, i) => { const m = l.match(/^\s*(?:[-*+]|\d+[.)]) \[([ xX])\] (.*)$/); return m && { i, done: m[1] !== ' ', words: m[2] }; }).filter(Boolean);
function tickSheet(w) { sheet('Check things off', () => noteTicks(w).map(x => item('tk-' + x.i, [x.done ? h('span', { className: 'tick' }) : null, h('span', {}, mdInline(x.words))], () => tickNote(w.note, x.i, !x.done), x.done ? 'on' : '')), null); layers.at(-1).padPick = true; }

// ---------- picking a game ----------
let CHOOSE = null, lastPick = null; // CHOOSE: the game standing in the plaza while they decide
function pickForMe() {
  const all = plazaGamesAll(); if (!all.length) return toast('Install a game first, and the critters can pick it', true); let done = false, timer = 0, n = 0; const steps = all.length > 1 ? 15 : 1;
  const others = (now, last) => { const l = all.filter(x => x !== now), fresh = last ? l.filter(x => x.id !== lastPick) : l, from = fresh.length ? fresh : l.length ? l : all; return from[Math.floor(Math.random() * from.length)]; }, turn = () => {
    n++; const last = n >= steps; CHOOSE = others(CHOOSE, last); describe();
    if (last) { done = true; lastPick = CHOOSE.id; Plaza.choose(true); Sound.play('fav'); layers.at(-1).focus = 'pk-play'; return drawLayer(); } Sound.play('move', n); Plaza.choose(false); timer = setTimeout(turn, 90 + (n / steps) ** 3 * 420);
  }, go = () => { done = false; n = 0; drawLayer(); turn(); };
  push(() => h('section', { className: 'panel small choice' }, h('div', { className: 'scroll' }, done && CHOOSE ? [h('h2', {}, CHOOSE.name), h('p', { className: 'note' }, info(CHOOSE)), h('div', { className: 'row' }, item('pk-play', 'Play', () => { const g = CHOOSE; back(); launch(g); }, 'go'), item('pk-again', 'Pick again', go), item('pk-no', 'Never mind', back))] : [h('h2', {}, 'The critters are deciding…'), h('div', { className: 'row' }, item('pk-no', 'Never mind', back))])), 'pk-no');
  layers.at(-1).close = () => { clearTimeout(timer); CHOOSE = null; setTimeout(describe); }; go();
}
const plazaGamesAll = () => { const t = autoGroups().find(t => t.id === 'games'); return S.games.filter(g => g.installed && !g.hidden && inGroup(t, g)); };
