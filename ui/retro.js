// The Winii Shop Channel: a catalog of consoles' games to browse, and where to get emulators. Nothing here downloads games.
// Each console: [name in Winii, name in the public database]
const RETRO = [
  ['Nintendo', [['NES', 'Nintendo - Nintendo Entertainment System'], ['Super Nintendo', 'Nintendo - Super Nintendo Entertainment System'], ['Nintendo 64', 'Nintendo - Nintendo 64'], ['GameCube', 'Nintendo - GameCube'], ['Wii', 'Nintendo - Wii'], ['Game Boy', 'Nintendo - Game Boy'], ['Game Boy Color', 'Nintendo - Game Boy Color'], ['Game Boy Advance', 'Nintendo - Game Boy Advance'], ['Nintendo DS', 'Nintendo - Nintendo DS'], ['Virtual Boy', 'Nintendo - Virtual Boy'], ['Famicom Disk System', 'Nintendo - Family Computer Disk System'], ['Satellaview', 'Nintendo - Satellaview'], ['SuFami Turbo', 'Nintendo - Sufami Turbo'], ['Pokémon Mini', 'Nintendo - Pokemon Mini'], ['Nintendo 3DS', 'Nintendo - Nintendo 3DS'], ['Wii U', 'Nintendo - Wii U'], ['Nintendo Switch', 'Nintendo - Nintendo Switch'], ['Nintendo Switch 2', 'Nintendo - Nintendo Switch 2']]],
  ['Sega', [['Sega Genesis', 'Sega - Mega Drive - Genesis'], ['Sega Master System', 'Sega - Master System - Mark III'], ['Sega CD', 'Sega - Mega-CD - Sega CD'], ['Sega 32X', 'Sega - 32X'], ['Sega Saturn', 'Sega - Saturn'], ['Dreamcast', 'Sega - Dreamcast'], ['Game Gear', 'Sega - Game Gear'], ['SG-1000', 'Sega - SG-1000']]],
  ['Sony and Microsoft', [['PlayStation', 'Sony - PlayStation'], ['PlayStation 2', 'Sony - PlayStation 2'], ['PlayStation 3', 'Sony - PlayStation 3'], ['PlayStation 4', 'Sony - PlayStation 4'], ['PlayStation 5', 'Sony - PlayStation 5'], ['PSP', 'Sony - PlayStation Portable'], ['PlayStation Vita', 'Sony - PlayStation Vita'], ['Xbox', 'Microsoft - Xbox'], ['Xbox 360', 'Microsoft - Xbox 360'], ['Xbox One', 'Microsoft - Xbox One'], ['Xbox Series X|S', 'Microsoft - Xbox Series']]],
  ['Atari', [['Atari 2600', 'Atari - 2600'], ['Atari 5200', 'Atari - 5200'], ['Atari 7800', 'Atari - 7800'], ['Atari Jaguar', 'Atari - Jaguar'], ['Atari Lynx', 'Atari - Lynx']]],
  ['Arcade and Neo Geo', [['Arcade', 'MAME'], ['Neo Geo', 'SNK - Neo Geo'], ['Neo Geo CD', 'SNK - Neo Geo CD'], ['Neo Geo Pocket', 'SNK - Neo Geo Pocket'], ['Neo Geo Pocket Color', 'SNK - Neo Geo Pocket Color']]],
  ['NEC', [['TurboGrafx-16', 'NEC - PC Engine - TurboGrafx 16'], ['TurboGrafx-CD', 'NEC - PC Engine CD - TurboGrafx-CD'], ['SuperGrafx', 'NEC - PC Engine SuperGrafx'], ['PC-FX', 'NEC - PC-FX']]],
  ['More consoles', [['3DO', 'The 3DO Company - 3DO'], ['Amiga CD32', 'Commodore - CD32'], ['Amiga CDTV', 'Commodore - CDTV'], ['Arcadia 2001', 'Emerson - Arcadia 2001'], ['Channel F', 'Fairchild - Channel F'], ['ColecoVision', 'Coleco - ColecoVision'], ['CreatiVision', 'VTech - CreatiVision'], ['Game Master', 'Hartung - Game Master'], ['Game.com', 'Tiger - Game.com'], ['Intellivision', 'Mattel - Intellivision'], ['Odyssey 2', 'Magnavox - Odyssey2'], ['Philips CD-i', 'Philips - CD-i'], ['PV-1000', 'Casio - PV-1000'], ["Super A'Can", 'Funtech - Super Acan'], ['Super Cassette Vision', 'Epoch - Super Cassette Vision'], ['Supervision', 'Watara - Supervision'], ['V.Smile', 'VTech - V.Smile'], ['Vectrex', 'GCE - Vectrex'], ['Videopac', 'Philips - Videopac+'], ['WonderSwan', 'Bandai - WonderSwan'], ['WonderSwan Color', 'Bandai - WonderSwan Color']]],
];
const NO_EMU = ['Xbox One', 'Xbox Series X|S']; // nothing the public can get runs these yet
const RETRO_PAGE = 60; let EMUS = null, emusLate = true;
const retroArt = (kind, file) => `https://thumbnails.libretro.com/${encodeURIComponent(SH.db)}/${kind}/${encodeURIComponent(file)}.png`;
// The picture site can keep an old "not found" answer for days, so one that fails is asked for once more in a way that skips those
const retroAgain = (img, gone) => { img.onerror = () => { if (img.src.endsWith('?r=1')) gone(); else img.src += '?r=1'; }; return img; };
// Pictures from Wikipedia articles, asked for together
let wikiWant = new Map(), wikiTimer = 0; const wikiHave = new Map();
function wikiPic(title) {
  if (wikiHave.has(title)) return wikiHave.get(title); const p = new Promise(yes => wikiWant.set(title, yes)); wikiHave.set(title, p); wikiTimer ||= setTimeout(async () => {
    const all = [...wikiWant]; wikiWant = new Map(); wikiTimer = 0;
    for (let i = 0; i < all.length; i += 50) { const part = all.slice(i, i + 50), got = {}; try { const q = (await (await fetch('https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=pageimages&piprop=thumbnail&pithumbsize=400&pilimit=50&pilicense=any&titles=' + encodeURIComponent(part.map(p => p[0]).join('|')))).json()).query; for (const p of q.pages || []) got[p.title] = p.thumbnail?.source; for (const n of q.normalized || []) got[n.from] = got[n.to]; } catch { } part.forEach(([t, yes]) => { if (!got[t]) wikiHave.delete(t); yes(got[t] || null); }); }
  }, 120); return p;
}
// Covers load once they're nearly on screen
const picSeen = new IntersectionObserver(l => l.forEach(e => { if (e.isIntersecting) { picSeen.unobserve(e.target); e.target.start(); } }), { rootMargin: '500px' }), picWatch = (el, start) => { el.start = start; picSeen.observe(el); };
function retroPic(g) {
if (g.New) { const s = shopPic('', g.Name, true), l = [...(g.Art || [])], next = async () => { let to = l.shift(); if (to?.startsWith('wiki:')) to = await wikiPic(to.slice(5)); if (!to) return l.length ? next() : s.replaceChildren(g.Name); i.src = to; if (!i.isConnected) s.replaceChildren(i); }, i = h('img', { alt: '', referrerPolicy: 'no-referrer', draggable: false, onerror: () => next() }); picWatch(s, next); return s; }
  const s = shopPic(retroArt('Named_Boxarts', g.File), g.Name, true); retroAgain(s.querySelector('img'), () => s.replaceChildren(g.Name)); return s; }
function retroGo(view, more, focus) { SH = { ...SH, store: 'retro', view, ...more }; document.activeElement?.blur?.(); const l = layers.at(-1); l.drawn = false; l.focus = focus; Sound.play('ok'); drawLayer(); }
function retroConsole(name, db) { retroGo('rlist', { console: name, db, all: null, error: null, typed: '', kind: '', many: RETRO_PAGE }, 'rk-'); send('retro', { op: 'games', console: db }); }
function retroEmus(look = '', from = SH.view) { EMUS ||= []; retroGo('remus', { look, from }, 'rfind'); send('retro', { op: 'emulators' }); }
function retroBack() {
  const v = SH.view, to = v === 'rlist' ? ['retro', 'rc-' + SH.console] : v === 'rgame' ? ['rlist', 'rg-' + SH.game.File] : v === 'remus' ? (SH.from === 'rgame' ? ['rgame', 'remu'] : ['retro', 'emus']) : null; if (!to) return false;
  SH = { ...SH, view: to[0] }; const l = layers.at(-1); l.drawn = false; l.focus = to[1]; Sound.play('back'); drawLayer(); return true;
}
function retroMessage(m) {
  if (m.op === 'emulators') { EMUS = m.all; emusLate = !m.done; if (layers.at(-1)?.shop && SH.view === 'remus') { const box = $('#shopres'); if (box) { box.replaceChildren(...emuCards()); if (cur && !document.activeElement?.closest?.('.find')) focusKey(layers.at(-1).focus); } } return; }
  if (!layers.at(-1)?.shop) return;
  if (m.op === 'games' && SH.db === m.console && SH.view === 'rlist') { SH.all = m.error ? null : m.games; if (SH.all?.some(g => g.Art)) SH.all.forEach(g => g.New = true); SH.error = m.error; layers.at(-1).drawn = false; drawLayer(); }
  if (m.op === 'about' && SH.view === 'rgame' && SH.game.File === m.file) { SH.about = m.text || ''; drawLayer(); }
}
const retroFound = () => { const words = plain(SH.typed || '').split(' ').filter(Boolean); return (SH.all || []).filter(g => (!SH.kind || g.Kind === SH.kind) && words.every(w => plain(g.Name).includes(w))); };
function retroResults() {
  if (!SH.all) return [h('p', { className: 'swait' }, SH.error || 'Getting the list…')]; const l = retroFound(); if (!l.length) return [h('p', { className: 'swait' }, 'No games found.')];
  return [h('div', { className: 'cards' + (listed() ? ' list' : '') }, l.slice(0, SH.many).map(g => h('button', { className: 'item card', tabIndex: -1, data: { f: '', k: 'rg-' + g.File }, onclick: () => { retroGo('rgame', { game: g, about: null }, 'remu'); send('retro', { op: 'about', file: g.File, name: g.Name, console: SH.console, year: g.Year || '' }); } }, retroPic(g), h('span', { className: 'cname' }, g.Name), h('span', { className: 'cfoot' }, h('small', {}, [g.Year, g.Kind?.replace('Role-playing (RPG)', 'RPG')].filter(Boolean).join(' · ')))))),
    l.length > SH.many ? h('div', { className: 'row rmore' }, item('rmore', 'Show more', () => { const next = l[SH.many]; SH.many += RETRO_PAGE; Sound.play('page'); layers.at(-1).focus = 'rg-' + next.File; drawLayer(); }, '', `${(l.length - SH.many).toLocaleString()} left`)) : null].filter(Boolean);
}
const emuConsoles = name => [...new Set(PRESETS.filter(p => p[0].startsWith(name + ':')).map(p => p[3]))];
function emuCards() {
  const words = plain(SH.look || '').split(' ').filter(Boolean), l = (EMUS || []).map(e => [e, emuConsoles(e.name)]).filter(([e, c]) => [e.name, ...c].some(n => words.every(w => w.length < 3 ? (' ' + plain(n)).includes(' ' + w) : plain(n).includes(w)))); if (!l.length) return [h('p', { className: 'swait' }, EMUS?.length ? 'No emulator matches that.' : 'Getting the list…')];
  return l.map(([e, c]) => { const have = emuFor(e.name); return h('div', { className: 'emu' }, h('button', { className: 'item emuname', tabIndex: -1, title: `About ${e.name}`, data: { f: '', k: 'ei-' + e.name }, onclick: () => openInfo({ name: e.name, repo: e.repo, consoles: c }) }, h('b', {}, e.name), h('p', {}, c.length > 7 ? `${c.slice(0, 6).join(', ')} and ${c.length - 6} more` : c.join(', ')), have ? h('p', { className: 'have' }, needsUpdate(have) ? 'You already have this emulator, and an update is out.' : 'You already have this emulator.') : null), h('small', {}, e.version ? 'Version ' + e.version : emusLate ? 'Checking…' : 'Newest version'), needsUpdate(have) ? progUpdate(have, 'dl-' + e.name) : have ? grayItem('dl-' + e.name, 'Install', `You already have ${e.name}`) : installButton('dl-' + e.name, e.name, e.repo)); });
}
const retroFind = (k, value, hint, typed) => h('span', { className: 'item box find', data: { f: '', k } }, h('input', { value, maxLength: 60, placeholder: hint, ariaLabel: hint, spellcheck: false, oninput: e => { typed(e.target.value); const s = $('.shop .scroll'); $('#shopres').replaceChildren(...(SH.view === 'remus' ? emuCards() : retroResults())); if (s) s.scrollTop = 0; } }));
function retroView() {
  const v = SH.view;
  if (v === 'retro') return [h('div', { className: 'row' }, item('emus', 'Emulators', () => retroEmus(''), 'go')), RETRO.map(([maker, list]) => h('div', {}, h('h3', {}, maker), h('div', { className: 'consoles' }, list.map(([n, db]) => item('rc-' + n, n, () => retroConsole(n, db))))))].flat();
  if (v === 'remus') return [h('div', { className: 'row sbar' }, retroFind('rfind', SH.look, 'Search emulators or consoles', t => SH.look = t), item('emuadd', 'Add from GitHub', openShopLink)), h('p', { className: 'note' }, 'Pick an emulator\'s name to read about it. Install gets it from its own makers and asks where to put it.'), h('div', { id: 'shopres', className: 'emus' }, emuCards())];
  if (v === 'rlist') {
    const n = {}; (SH.all || []).forEach(g => { if (g.Kind) n[g.Kind] = (n[g.Kind] || 0) + 1; }); const kinds = Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, 4);
    return [h('div', { className: 'row sbar' }, ['', ...kinds].map(k => item('rk-' + k, k.replace('Role-playing (RPG)', 'RPG') || 'All', () => { Sound.play('page'); SH.kind = k; SH.many = RETRO_PAGE; layers.at(-1).focus = 'rk-' + k; drawLayer(); }, SH.kind === k ? 'on' : '')), retroFind('rfind', SH.typed, `Search ${SH.console}`, t => { SH.typed = t; SH.many = RETRO_PAGE; }), viewSwitch()), h('div', { id: 'shopres' }, retroResults())];
  }
  const g = SH.game, port = PORTS[SH.db]?.[g.Name], have = port && progList().find(p => p.kind === 'port' && p.repo === port[1]), mine = ownedGame(g, SH.console, port?.[1]), year = g.Year || SH.about?.match(/\b(19[789]|20[012])\d\b/)?.[0];
  const shot = kind => { const i = h('img', { src: retroArt(kind, g.File), alt: '', referrerPolicy: 'no-referrer', draggable: false }); return retroAgain(i, () => i.remove()); };
  return [h('div', { className: 'sgame' }, h('div', { className: 'sleft' }, retroPic(g), g.New && !g.Art?.some(a => a.includes('libretro')) ? null : h('div', { className: 'shots' }, shot('Named_Titles'), shot('Named_Snaps'))),
    h('div', { className: 'sright' }, h('h3', {}, g.Name), h('p', {}, [g.By, year].filter(Boolean).join(' · ')), h('p', {}, [SH.console, g.Kind].filter(Boolean).join(' · ')), SH.about === null ? h('p', { className: 'stext' }, 'Looking it up…') : SH.about ? [h('p', { className: 'stext' }, SH.about), h('p', { className: 'src' }, 'Description from Wikipedia')] : null, mine ? ownedText(mine) : null,
      h('div', { className: 'row' }, mine ? item('rplay', 'Open in Winii', () => openGame(mine.id), 'go') : null, NO_EMU.includes(SH.console) ? h('p', { className: 'note' }, `There's no emulator for ${SH.console} games yet.`) : item('remu', 'Emulators for it', () => retroEmus(SH.console), mine ? '' : 'go'), port ? (have ? grayItem('rport', 'Install the PC version', `You already have ${port[0]}`) : installButton('rport', port[0], port[1], g.Name, 'Install the PC version')) : null, port ? item('rabout', `About ${port[0]}`, () => openInfo({ name: port[0], repo: port[1], game: g.Name, early: port[2] })) : null),
      port ? h('p', { className: 'note' }, `Fans made a PC version called ${port[0]}. It needs your own copy of the game.${port[2] ? " It's an early version, so it may not run well yet." : ''}`) : null))];
}
