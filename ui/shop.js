// The shop, in the current theme's colors. Everything in it comes from the stores' own public lists.
const SHELVES = {
  steam: [['specials', 'Deals'], ['top_sellers', 'Top sellers'], ['new_releases', 'New releases'], ['coming_soon', 'Coming soon']],
  gog: [['discounted', 'Deals'], ['bestselling', 'Top sellers'], ['new', 'New releases'], ['upcoming', 'Coming soon']],
  microsoft: [['TopFree', 'Top free'], ['TopPaid', 'Top paid'], ['TopTrending', 'Trending'], ['Deal', 'Deals'], ['NewAndRising', 'New']],
  xbox: [['Deal', 'Deals'], ['gamepass', 'Game Pass'], ['TopPaid', 'Top paid'], ['TopFree', 'Top free'], ['NewAndRising', 'New']],
};
const STORES = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', microsoft: 'Microsoft Store', xbox: 'Xbox' };
const wantKey = (store, view, arg) => [store, view, arg].join(':');
let SH = {}, siteOn = '', typing = 0;
function openShop() { setDock(false); SH = { view: 'front' }; push(shopView, 'steam'); Object.assign(layers.at(-1), { shop: true, goBack: shopBack, enter: () => { if (SH.view !== 'shelf') return; clearTimeout(typing); const t = SH.typed?.trim(); if (t) load('search', t); } }); }
function shopBack() {
  if (SH.view === 'front') return false; if (retroBack()) return true;
  const to = SH.view === 'game' ? { view: 'shelf', store: SH.store, shelf: SH.shelf, items: SH.items, typed: SH.typed } : SH.view === 'site' ? { ...SH, view: SH.store !== 'epic' ? 'game' : SH.site ? 'free' : 'epic' } : SH.view === 'free' ? { ...SH, view: 'epic' } : { view: 'front' };
  const focus = SH.view === 'game' ? 'c-' + SH.id : SH.view === 'site' ? (SH.site ? 'buy' : 'all') : SH.view === 'free' ? 'c-' + SH.at : SH.store || 'steam';
  SH = to; layers.at(-1).drawn = false; layers.at(-1).focus = focus; Sound.play('back'); drawLayer(); return true;
}
function load(view, arg, store = SH.store) {
  SH.store = store;
  SH = view === 'game' ? { ...SH, view, id: arg, game: null, error: null } : { ...SH, view: view === 'epic' ? 'epic' : 'shelf', shelf: arg, items: null, error: null };
  SH.want = wantKey(store, view, arg); document.activeElement?.blur?.(); layers.at(-1).drawn = false; layers.at(-1).focus = view === 'game' ? 'buy' : view === 'epic' ? 'all' : 's-' + arg; drawLayer(); send('shop', { store, view, arg });
}
// Searching while the user types: only the results change, so the text box keeps its place
function typed(text) {
  SH.typed = text; clearTimeout(typing); const t = text.trim();
  typing = setTimeout(() => {
    if (!layers.at(-1)?.shop || SH.view !== 'shelf' || (t && t.length < 2)) return;
    const view = t ? 'search' : 'shelf', arg = t || SHELVES[SH.store][0][0]; if (SH.want === wantKey(SH.store, view, arg)) return;
    SH.shelf = arg; SH.want = wantKey(SH.store, view, arg); SH.live = true; document.querySelectorAll('.sbar .on').forEach(e => e.classList.remove('on')); send('shop', { store: SH.store, view, arg });
  }, 300);
}
// The store's own app opens it; its website is only for when that app isn't installed
function showStore(store, id, page = id) { if (!S.apps.includes(store)) return showSite(store, page); Sound.play('ok'); toast(`Opening ${{ steam: 'Steam', epic: 'the Epic Games Launcher', gog: 'GOG Galaxy', microsoft: 'Microsoft Store', xbox: 'the Xbox app' }[store]}…`); send('openShop', { store, id }); }
function showSite(store, id) { SH.view = 'site'; SH.store = store; SH.site = id; Sound.play('ok'); layers.at(-1).drawn = false; layers.at(-1).focus = 'sback'; drawLayer(); }
function shopMessage(m) {
  if (wantKey(m.store, m.view, m.arg) !== SH.want || !layers.at(-1)?.shop) return;
  if (m.view === 'game') SH.game = m.data; else SH.items = m.data || [];
  SH.error = m.error;
  if (SH.live) { SH.live = false; const box = $('#shopres'); if (box && document.activeElement?.closest?.('.find')) return box.replaceChildren(results()); }
  if (m.view === 'search' && SH.items.length) layers.at(-1).focus = 'c-' + SH.items[0].id; drawLayer();
}
const price = x => h('span', { className: 'price' }, x.off && x.was ? h('b', {}, `-${x.off}%`) : null, x.was ? h('s', {}, x.was) : null, x.price);
const shopPic = (src, name, whole) => { const s = h('span', { className: 'spic' + (whole ? ' whole' : '') }); if (src) { const i = h('img', { src, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', draggable: false, onerror: () => s.replaceChildren(name) }); s.append(i); } else s.append(name); return s; };
const card = (x, go) => h('button', { className: 'item card', tabIndex: -1, data: { f: '', k: 'c-' + x.id }, onclick: go }, shopPic(x.picture, x.name, SH.store === 'microsoft'), h('span', { className: 'cname' }, x.name), h('span', { className: 'cfoot' }, x.note ? h('small', {}, x.note) : null, price(x)));
// Results as a gallery of pictures or a compact list
const listed = () => !!S.settings.shopList;
const viewSwitch = () => item('view', listed() ? 'Gallery view' : 'List view', () => { Sound.play('page'); S.settings.shopList = !listed(); setting('shopList', S.settings.shopList); drawLayer(); });
function results() {
  if (!SH.items) return h('p', { className: 'swait' }, SH.error || 'Connecting…');
  if (!SH.items.length) return h('p', { className: 'swait' }, SH.error || (SH.view === 'epic' ? 'No free games right now.' : SH.store === 'microsoft' ? 'Nothing found.' : 'No games found.'));
  return h('div', { className: 'cards' + (listed() ? ' list' : '') }, SH.items.map((x, i) => SH.view === 'epic' ? card({ ...x, id: x.id || i }, () => { SH.view = 'free'; SH.free = x; SH.at = x.id || i; Sound.play('ok'); layers.at(-1).drawn = false; layers.at(-1).focus = 'buy'; drawLayer(); }) : card(x, () => { Sound.play('ok'); load('game', x.id); })));
}
function shopView() {
  const v = SH.view, body = [], wait = () => h('p', { className: 'swait' }, SH.error || 'Connecting…');
  if (v === 'front') body.push(h('div', { className: 'doors' }, [['retro', 'Winii Shop Channel', 'Browse games for every console, and get emulators', () => { SH = { view: 'retro', store: 'retro' }; layers.at(-1).drawn = false; layers.at(-1).focus = 'emus'; drawLayer(); }], ['steam', 'Steam', 'Deals, top sellers, new games and search', () => load('shelf', 'specials', 'steam')], ['epic', 'Epic Games', 'This week\'s free games and the full store', () => load('epic', '', 'epic')],
    ['gog', 'GOG', 'Deals, classics, new games and search', () => load('shelf', 'discounted', 'gog')], ['microsoft', 'Microsoft Store', 'Apps for your PC, deals and search', () => load('shelf', 'TopFree', 'microsoft')], ['xbox', 'Xbox', 'PC games, deals and PC Game Pass', () => load('shelf', 'Deal', 'xbox')]].map(([k, n, t, go]) => h('button', { className: 'item door', tabIndex: -1, data: { f: '', k }, onclick: () => { Sound.play('ok'); go(); } }, h('b', {}, n), h('span', {}, t)))));
  if (v === 'shelf') body.push(h('div', { className: 'row sbar' }, SHELVES[SH.store].map(([k, n]) => item('s-' + k, n, () => { Sound.play('page'); SH.typed = ''; load('shelf', k); }, SH.shelf === k ? 'on' : '')),
    h('span', { className: 'item box find', data: { f: '', k: 'find' } }, h('input', { value: SH.typed || '', maxLength: 60, placeholder: `Search ${STORES[SH.store]}`, ariaLabel: `Search ${STORES[SH.store]}`, spellcheck: false, oninput: e => typed(e.target.value) })), viewSwitch()),
    h('div', { id: 'shopres' }, results()));
  if (v === 'epic') body.push(h('div', { className: 'row sbar' }, item('all', 'Browse all of Epic\'s store', () => showStore('epic', '')), viewSwitch()), results());
  if (v === 'game') {
    const g = SH.game, at = STORES[SH.store], ms = SH.store === 'microsoft' || SH.store === 'xbox';
    // Store apps are recognized by their package name
    const mine = g && (ms ? S.games.find(x => (g.families || []).some(f => x.id === 'xbox:' + f || x.id.startsWith('app:' + f.toLowerCase() + '!'))) : byId(SH.store + ':' + g.id));
    body.push(!g ? wait() : h('div', { className: 'sgame' }, h('div', { className: 'sleft' }, shopPic(g.picture, g.name, g.icon), h('div', { className: 'shots' }, g.shots.map(s => h('img', { src: s, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', draggable: false })))),
      h('div', { className: 'sright' }, h('h3', {}, g.name), h('p', {}, [g.by, g.date].filter(Boolean).join(' · ')), h('p', {}, g.kinds.join(', ') + (g.controller ? '. Works with a controller' : '')), h('p', { className: 'stext' }, g.text), price(g), g.note ? h('p', {}, g.note) : null, mine ? ownedText(mine) : null,
        h('div', { className: 'row' }, mine ? item('buy', ms ? 'You have this' : 'You own this', () => openGame(mine.id), 'go') : item('buy', ['Coming soon', 'With Game Pass', 'Paid', 'See price'].includes(g.price) ? `See it on ${at}` : g.price === 'Free' ? `Get it on ${at}` : `Buy on ${at}`, () => showStore(SH.store, g.id, g.slug), 'go')))));
  }
  if (v === 'free') {
    const g = SH.free, mine = S.games.find(x => x.group === 'epic' && x.name === g.name);
    body.push(h('div', { className: 'sgame' }, h('div', { className: 'sleft' }, shopPic(g.picture, g.name)), h('div', { className: 'sright' }, h('h3', {}, g.name), g.by ? h('p', {}, g.by) : null, h('p', {}, g.note), h('p', { className: 'stext' }, g.text || ''), price(g), mine ? ownedText(mine) : null,
      h('div', { className: 'row' }, mine ? item('buy', 'You own this', () => openGame(mine.id), 'go') : g.id ? item('buy', g.price === 'Free' ? 'Get it on Epic' : 'See it on Epic', () => showStore('epic', g.id), 'go') : null))));
  }
  const retro = SH.store === 'retro' && v !== 'front'; if (retro) body.push(...retroView());
  const title = retro ? { retro: 'Winii Shop Channel', rlist: SH.console, rgame: 'Game details', remus: 'Emulators' }[v] : v === 'game' || v === 'free' ? (SH.store === 'microsoft' ? 'Details' : 'Game details') : v === 'shelf' ? STORES[SH.store] : v === 'epic' ? 'Epic Games: free games' : v === 'site' ? { steam: 'Steam Store', epic: 'Epic Games Store', gog: 'GOG Store', microsoft: 'Microsoft Store', xbox: 'Xbox Store' }[SH.store] : 'Welcome to the Winii Shop';
  return h('section', { className: 'shop ' + v }, h('div', { className: 'shead' }, h('span', { className: 'sbag' }), h('h2', {}, title), v === 'site' ? item('sback', 'Back', () => back()) : null), v === 'site' ? h('div', { className: 'sframe' }, 'Opening the store…') : h('div', { className: 'scroll' }, body));
}
// The stores' websites are a separate window layer, so one only shows while its frame is the top panel
function syncSite() {
  const want = layers.at(-1)?.shop && SH.view === 'site' ? SH.store + ':' + SH.site : layers.at(-1)?.steamChat ? 'steamchat:' : ''; if (want === siteOn) return;
  siteOn = want; send('site', want === 'steamchat:' ? { store: 'steamchat', id: '' } : want ? { store: SH.store, id: SH.site } : { store: '', id: '' });
}
