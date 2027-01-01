// The Connections area of Settings: internet, Bluetooth, sound devices and displays.
const line_ = (k, name, extra, go, cls = '') => item(k, name, go, 'conn ' + cls, extra), redraw = l => { if (layers.at(-1) === l && document.activeElement?.tagName !== 'INPUT') drawLayer(); };
const connPanel = (title, body, focus, close) => { push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, title), ...body())), focus); const l = layers.at(-1); l.close = close; return l; };

// ---------- internet ----------
let NET = null, SPEED = null, netPanel = null, joining = '';
function openInternet() { SPEED = null; netPanel = connPanel('Internet', netBody, 'speed', () => { send('net', { op: 'stop' }); netPanel = null; }); send('net', { op: 'state' }); send('net', { op: 'scan' }); }
const mbps = v => v == null ? '–' : v >= 100 ? Math.round(v) : v.toFixed(1);
function netBody() {
  const n = NET, s = SPEED, running = s && !s.done && !s.error; if (!n) return [h('p', {}, 'Checking your connection…')];
  const how = !n.by ? 'Not connected' : n.by === 'wired' ? 'Ethernet' : n.by === 'wifi' ? `Wi-Fi: ${n.on || n.name}` : n.name || 'Connected';
  const meter = (k, label, unit) => h('div', { className: 'meter' + (s?.part === k && running ? ' testing' : '') }, h('span', {}, label), h('b', {}, k === 'ping' ? (s?.ping == null ? '–' : Math.round(s.ping)) : mbps(s?.[k])), h('small', {}, unit));
  return [h('p', { className: 'connstate' }, h('b', {}, how), n.by ? (n.online ? 'Connected to the internet' : 'No internet') : ''), h('h3', {}, 'Speed'), h('div', { className: 'meters' }, meter('down', 'Download', 'Mbps'), meter('up', 'Upload', 'Mbps'), meter('ping', 'Response time', 'ms')),
    h('div', { className: 'row' }, item('speed', running ? 'Testing…' : s ? 'Test again' : 'Test internet speed', () => { if (running) return; SPEED = {}; Sound.play('ok'); send('net', { op: 'speed' }); redraw(netPanel); }, 'go')), h('p', { className: 'note' }, s?.error ? 'The test couldn\'t finish. Check your connection and try again.' : 'Takes about 12 seconds and uses some data, more on fast connections. It runs on Cloudflare\'s speed test.'),
    h('h3', {}, 'Wi-Fi'), n.blocked ? h('p', {}, n.blocked) : !n.hasWifi ? h('p', {}, n.wired ? 'This PC doesn\'t have Wi-Fi. It\'s using Ethernet.' : 'This PC doesn\'t have Wi-Fi.') : null,
    n.hasWifi ? h('div', { className: 'connlist' }, n.near.length ? n.near.map((w, i) => line_('w-' + i, w.name, joining === w.name ? 'Connecting…' : [w.on ? 'Connected' : '', w.locked ? 'Locked' : 'Open', ['No signal', 'Weak', 'Fair', 'Good', 'Strong'][w.bars] || ''].filter(Boolean).join(', '), () => w.on ? wifiMenu(w) : joinWifi(w.name), w.on ? 'on' : '')) : [h('p', {}, 'Looking for networks…')]) : null, n.hasWifi ? h('div', { className: 'row' }, item('rescan-wifi', 'Look again', () => send('net', { op: 'scan' }))) : null].filter(Boolean);
}
function joinWifi(name, password) { joining = name; Sound.play('ok'); send('net', { op: 'join', name, ...(password != null ? { password } : {}) }); redraw(netPanel); }
const wifiMenu = w => sheet(w.name, () => [item('wl-off', 'Disconnect', does(() => send('net', { op: 'leave' }))), item('wl-no', 'Cancel', back)], 'wl-no');
function wifiPassword(name, wrong) {
  let word = '', seen = false; const go = () => { if (!word) return; const w = word; word = ''; back(); joinWifi(name, w); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Connect to ${name}`), wrong ? h('p', {}, 'That password didn\'t work. Try again.') : null, h('label', { className: 'field' }, 'Password', h('span', { className: 'item box', data: { f: '', k: 'pass' } }, h('input', { type: seen ? 'text' : 'password', value: word, autocomplete: 'off', spellcheck: false, oninput: e => word = e.target.value }))), h('p', { className: 'note' }, 'This goes straight to Windows. Winii doesn\'t keep it.'), h('div', { className: 'row' }, item('show', seen ? 'Hide password' : 'Show password', () => { seen = !seen; drawLayer(); }), item('go', 'Connect', go, 'go')))), 'pass'); layers.at(-1).enter = go;
}

// ---------- Bluetooth ----------
let BT = null, btPanel = null, hunting = false, pairing = '', btTimer = 0;
function openBluetooth() { hunting = false; pairing = ''; btPanel = connPanel('Bluetooth', btBody, 'bt-on', () => { send('bt', { op: 'stop' }); clearInterval(btTimer); btPanel = null; }); send('bt', { op: 'state' }); clearInterval(btTimer); btTimer = setInterval(() => { if (layers.at(-1) === btPanel && !pairing) send('bt', { op: 'state' }); }, 6000); }
function btBody() {
  if (!BT) return [h('p', {}, 'Checking Bluetooth…')]; if (!BT.has) return [h('p', {}, 'This PC doesn\'t have Bluetooth, or its adapter is turned off in Windows.')];
  const about = d => [d.on ? 'Connected' : 'Not connected', d.charge != null ? `${d.charge}% battery` : ''].filter(Boolean).join(', ');
  return [h('div', { className: 'row' }, item('bt-on', 'Bluetooth', () => { Sound.play('ok'); send('bt', { op: BT.on ? 'off' : 'on' }); }, '', BT.on ? 'On' : 'Off')), !BT.on ? h('p', {}, 'Turn it on to see your devices.') : null,
    BT.on ? h('h3', {}, 'Your devices') : null, BT.on ? h('div', { className: 'connlist' }, BT.devices.length ? BT.devices.map(d => line_('b-' + d.id, `${d.name}`, `${d.kind}. ${about(d)}`, () => btMenu(d), d.on ? 'on' : '')) : [h('p', {}, 'Nothing is paired yet.')]) : null,
    BT.on ? h('h3', {}, 'Add a device') : null, BT.on ? h('div', { className: 'row' }, item('bt-find', hunting ? 'Stop hunting' : 'Search for devices', () => { hunting = !hunting; Sound.play('ok'); BT.found = []; send('bt', { op: hunting ? 'search' : 'stop' }); redraw(btPanel); }, hunting ? '' : 'go')) : null,
    BT.on && hunting ? h('p', { className: 'note' }, 'Put the device in pairing mode, and it will show up here.') : null, BT.on && hunting ? h('div', { className: 'connlist' }, (BT.found || []).map(d => line_('n-' + d.id, d.name, pairing === d.id ? 'Pairing…' : 'Pair', () => { if (pairing) return; pairing = d.id; Sound.play('ok'); send('bt', { op: 'pair', id: d.id }); redraw(btPanel); }))) : null].filter(Boolean);
}
const btMenu = d => sheet(d.name, () => [item('bm-rm', 'Remove device', does(() => push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Remove “${d.name}”?`), h('p', {}, 'You\'d have to pair it again to use it.'), h('div', { className: 'row' }, item('yes', 'Remove', () => { back(); send('bt', { op: 'remove', id: d.id }); }), item('no', 'Cancel', back, 'go')))), 'no'))), item('bm-no', 'Cancel', back)], 'bm-no');
function btCode(c) {
  let typed = ''; const say = v => { back(); send('bt', { op: 'answer', value: v }); };
  if (c.ask === 'show') return push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Type this on your device'), h('p', { className: 'bigcode' }, c.pin), h('div', { className: 'row' }, item('ok', 'Done', back, 'go')))), 'ok');
  if (c.ask === 'match') return push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Does your device show this code?'), h('p', { className: 'bigcode' }, c.pin), h('div', { className: 'row' }, item('yes', 'Yes, pair it', () => say('yes'), 'go'), item('no', 'No', () => say(null))))), 'yes');
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Type the code your device shows'), h('label', { className: 'field' }, 'Code', h('span', { className: 'item box', data: { f: '', k: 'pin' } }, h('input', { value: typed, maxLength: 16, oninput: e => typed = e.target.value }))), h('div', { className: 'row' }, item('ok', 'Pair', () => say(typed), 'go')))), 'pin'); layers.at(-1).enter = () => say(typed);
}

// ---------- speakers and microphones ----------
let AUDIO = null, audioPanel = null, audioTimer = 0;
function openAudio() { audioPanel = connPanel('Speakers and microphones', audioBody, 's-0', () => { clearInterval(audioTimer); audioPanel = null; }); send('audio'); clearInterval(audioTimer); audioTimer = setInterval(() => { if (layers.at(-1) === audioPanel) send('audio'); }, 3000); }
function audioBody() {
  if (!AUDIO) return [h('p', {}, 'Looking for devices…')]; const list = (all, k, none) => h('div', { className: 'connlist' }, all.length ? all.map((d, i) => line_(k + i, d.name, d.on ? 'In use' : '', () => { if (d.on) return; Sound.play('ok'); send('audio', { id: d.id }); }, d.on ? 'on' : '')) : [h('p', {}, none)]);
  return [h('h3', {}, 'Speakers and headphones'), list(AUDIO.speakers, 's-', 'None connected.'), h('h3', {}, 'Microphones'), list(AUDIO.mics, 'm-', 'None connected.'), h('p', { className: 'note' }, 'The one in use is the default on this PC. If you picked a different one for calls in Windows, that stays the same.')];
}

// ---------- displays ----------
let SCREENS = null, dispPanel = null;
function openDisplays() { dispPanel = connPanel('Displays', dispBody, 'd-0', () => { dispPanel = null; }); send('displays', { op: 'list' }); }
const placing = () => ({ menu: null, plaza: null, top: null, dual: false, ...(SCREENS?.screens || {}) }), dispOn = () => (SCREENS?.list || []).filter(d => d.on && !d.copies), menuAt = () => dispOn().find(d => d.id === placing().menu) || dispOn().find(d => d.main) || dispOn()[0];
const place = s => { Sound.play('ok'); send('displays', { op: 'place', screens: s }); }, isTop = d => placing().dual && placing().top === d.id && menuAt()?.id !== d.id;
const shows = d => !d.on ? 'Off' : d.copies ? 'Mirrored' : d.id === menuAt()?.id ? (placing().dual ? 'Dual screen: menu' : 'Main menu') : isTop(d) ? 'Dual screen: top' : d.id === placing().plaza ? 'Plaza' : 'Its own desktop';
function dispBody() {
  if (!SCREENS) return [h('p', {}, 'Looking for displays…')]; const all = SCREENS.list, on = all.filter(d => d.on && !d.copies), box = { l: Math.min(...on.map(d => d.x)), t: Math.min(...on.map(d => d.y)), r: Math.max(...on.map(d => d.x + d.w)), b: Math.max(...on.map(d => d.y + d.h)) }, k = Math.min(44 / (box.r - box.l), 15 / (box.b - box.t)), p = placing();
  const face = (d, i, style) => h('button', { className: 'item disp' + (d.on ? '' : ' offd'), style, tabIndex: -1, data: { f: '', k: 'd-' + i }, onclick: () => dispMenu(d) }, h('b', {}, String(all.indexOf(d) + 1)), h('span', {}, d.name), h('small', {}, shows(d) + (all.some(x => x.copies === d.id) ? ', mirrored' : '')));
  return [h('div', { className: 'dispmap', style: `width:${(box.r - box.l) * k}rem;height:${(box.b - box.t) * k}rem` }, on.map((d, i) => face(d, i, `left:${(d.x - box.l) * k}rem;top:${(d.y - box.t) * k}rem;width:${d.w * k - .4}rem;height:${d.h * k - .4}rem`))), all.length > on.length ? h('div', { className: 'row dispoff' }, all.filter(d => !on.includes(d)).map((d, i) => face(d, on.length + i, 'width:13rem;height:7rem'))) : null,
    h('p', { className: 'note' }, all.length < 2 ? 'Plug in another display to choose what it shows.' : 'Click a display to choose what it shows.'), h('h3', {}, 'Dual screen mode'), h('p', {}, 'One screen has the main menu. The other has the critters, the game\'s name and the time.'),
    h('div', { className: 'row' }, item('dual', 'Dual screen mode', () => { if (on.length < 2) return toast(all.length < 2 ? 'Dual screen mode needs a second display' : 'Set the other display to its own desktop first', true); const other = on.find(d => d.id === p.top && d.id !== menuAt().id) || on.find(d => d.id !== menuAt().id); place({ ...p, dual: !p.dual, menu: menuAt().id, top: other.id, plaza: p.plaza === other.id && !p.dual ? null : p.plaza }); }, '', p.dual ? 'On' : 'Off'),
      p.dual && on.length > 1 ? item('dual-swap', 'Swap the screens', () => { const m = menuAt(), t = on.find(isTop); if (t) place({ ...p, menu: t.id, top: m.id }); }) : null),
    h('h3', {}, 'Wireless displays'), h('p', {}, 'Use a TV or another screen without a cable. Windows shows the ones nearby, and after you connect, it appears above.'), h('div', { className: 'row' }, item('wireless', 'Connect a wireless display', () => { Sound.play('ok'); send('displays', { op: 'wireless' }); }))].filter(Boolean);
}
function dispMenu(d) {
  const p = placing(), m = menuAt(), free = d.on && !d.copies, is = shows(d); if (SCREENS.list.length < 2) return toast('This is your only display, so it shows the main menu'); 
  const need = go => { if (free) return go(); afterExtend = go; send('displays', { op: 'extend' }); }, clear = s => ({ ...s, plaza: s.plaza === d.id ? null : s.plaza, ...(s.top === d.id ? { top: null, dual: false } : {}) });
  sheet(d.name, () => [item('dm-menu', 'Winii main menu', does(() => need(() => { const s = clear(p); place({ ...s, menu: d.id, ...(p.dual && p.top === d.id ? { dual: true, top: m.id } : {}) }); })), is.includes('enu') ? 'on' : ''),
    item('dm-plaza', 'The plaza', does(() => { if (d.id === m?.id) return toast('Put the main menu on another display first', true); need(() => place({ ...clear(p), menu: p.menu || m.id, plaza: d.id })); }), is === 'Plaza' ? 'on' : ''),
    item('dm-ext', 'Its own desktop', does(() => { if (d.id === m?.id && free) return toast('Put the main menu on another display first', true); need(() => place(clear(p))); }), is === 'Its own desktop' ? 'on' : ''),
    item('dm-mir', 'Mirror the main display', does(() => { if (!d.copies) send('displays', { op: 'mirror' }); }), is === 'Mirrored' ? 'on' : '')], 'dm-menu');
}
let afterExtend = null, keepTimer = 0; // what to do once the displays have been extended
function keepDisplays() {
  let left = 15; const go = op => { clearInterval(keepTimer); back(); if (op === 'undo') afterExtend = null; send('displays', { op }); if (op === 'keep' && afterExtend) { const f = afterExtend; afterExtend = null; setTimeout(f, 400); } };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Keep the displays like this?'), h('p', { className: 'countdown' }, `They'll go back in ${left} seconds.`), h('div', { className: 'row' }, item('keep', 'Keep', () => go('keep'), 'go'), item('undo', 'Go back', () => go('undo'))))), 'keep');
  const mine = layers.at(-1); mine.keeping = true; clearInterval(keepTimer); keepTimer = setInterval(() => { left--; const c = $('.countdown'); if (c) c.textContent = `They'll go back in ${Math.max(0, left)} seconds.`; if (!layers.includes(mine) || left <= 0) clearInterval(keepTimer); }, 1000);
}
function connectionsMessage(m) {
  if (m.type === 'net') { NET = m.state; if (NET.on === joining) joining = ''; redraw(netPanel); }
  else if (m.type === 'joined') { joining = ''; if (m.result === 'ok') toast(`Connected to ${m.name}`); else if (m.result === 'password' && !netPanel) toast(`${m.name} needs its password`, true); else if (m.result === 'password') wifiPassword(m.name, m.tried); else toast(m.result, true); }
  else if (m.type === 'speed') { SPEED ||= {}; if (m.part === 'done') SPEED.done = true; else if (m.part === 'error') SPEED.error = true; else { SPEED[m.part] = m.value; SPEED.part = m.part === 'ping' ? 'down' : m.part; } redraw(netPanel); }
  else if (m.type === 'bt') { const found = BT?.found; BT = m.state; if (hunting && !BT.found?.length) BT.found = found; redraw(btPanel); } else if (m.type === 'btfound') { if (BT) BT.found = m.data; redraw(btPanel); } else if (m.type === 'btcode') btCode(m.data); else if (m.type === 'btpaired') { pairing = ''; redraw(btPanel); }
  else if (m.type === 'audio') { const same = JSON.stringify(AUDIO) === JSON.stringify({ speakers: m.speakers, mics: m.mics }); AUDIO = { speakers: m.speakers, mics: m.mics }; if (!same) redraw(audioPanel); }
  else if (m.type === 'wireless') toast(m.wifi ? 'Pick your display in the Windows panel' : 'Wireless displays need Wi-Fi, and this PC doesn\'t seem to have it', !m.wifi);
  else if (m.type === 'displays') { SCREENS = m; redraw(dispPanel); } else if (m.type === 'displaysChanged') keepDisplays(); else if (m.type === 'displaysUndone') { afterExtend = null; if (layers.at(-1)?.keeping) back(); }
}
// The icon at the top: Wi-Fi or Ethernet, crossed out without internet
function linkMessage(m) { const b = $('#net'), how = m.by === 'wired' ? 'Ethernet' : m.by === 'wifi' ? 'Wi-Fi' : m.by ? 'Internet' : 'Not connected'; b.className = (m.by === 'wired' ? 'wired' : '') + (m.online ? '' : ' off'); b.title = m.by && !m.online ? how + ', no internet' : how; b.setAttribute('aria-label', 'Internet: ' + b.title); }
$('#net').onclick = () => { if (booting || starting || layers.includes(netPanel)) return; setDock(false); openInternet(); };
const connRow = () => h('div', { className: 'row' }, item('c-net', 'Internet', openInternet), BAT ? item('c-batt', 'Battery', openBattery, '', BAT.percent + '%') : null, item('c-bt', 'Bluetooth', openBluetooth), item('c-pads', 'Controllers', openGamepads), item('c-audio', 'Speakers and microphones', openAudio), item('c-disp', 'Displays', openDisplays), item('c-light', 'Light', openLight));

// ---------- Winii on more than one display ----------
// The plaza and the top screen are Winii too, in windows of their own. They pass notes to each other through the program
const relay = (to, data) => send('relay', { to, data }); let topShown = '', guests = 0, pointerIn = false, SEL = null;
function screensChanged() {
  const s = S.screens || {}, dual = ROLE === 'main' && !!s.dual; if (document.body.classList.contains('dual') !== dual) { document.body.classList.toggle('dual', dual); topShown = ''; placeClock(); }
  if (ROLE === 'main') { if (!on('critters')) guests = 0; if (!s.plaza && !dual) { guests = 0; Plaza.crowd(30); } else if (dual) Plaza.crowd(0); else if (!guests) Plaza.crowd(30, true); }
}
function tellTop(g) { if (!S.screens?.dual) return; const sel = g ? { id: g.id, name: g.name, source: g.source, art: g.art, label: g.label, count: g.count, last: g.last, fav: g.fav } : null, key = JSON.stringify(sel); if (key !== topShown) { topShown = key; relay('top', { sel }); } }
function relayed(d) {
  saverRelayed(d);
  if ('sel' in d) { SEL = d.sel; describe(); } if (d.hello) { topShown = ''; describe(); }
  if (d.visit && ROLE === 'main') guests += Plaza.sendOff(edge(S.screens?.plaza), 5); // the ones following the pointer walk over after it
  if (d.home && ROLE === 'plaza') Plaza.sendOff(edge(other[S.screens?.plaza]), 99);
  if (d.come) { if (ROLE === 'main') guests = Math.max(0, guests - 1); Plaza.arrive(d.come, ROLE === 'main' ? edge(S.screens?.plaza) : edge(other[S.screens?.plaza])); }
}
const other = { left: 'right', right: 'left', up: 'down', down: 'up' }, edge = side => side === 'left' || side === 'up' ? -1 : 1;
Plaza.onGone = p => relay(ROLE === 'main' ? 'plaza' : 'main', { come: p });
if (ROLE === 'plaza') { document.documentElement.addEventListener('mouseenter', () => relay('main', { visit: true })); addEventListener('mousemove', () => { if (!pointerIn) { pointerIn = true; } }); }
if (ROLE === 'main') { let asked = 0; addEventListener('mousemove', () => { if (guests && performance.now() - asked > 1500) { asked = performance.now(); relay('plaza', { home: true }); } }); }
if (ROLE === 'top') addEventListener('load', () => setTimeout(() => relay('main', { hello: true }), 800));
