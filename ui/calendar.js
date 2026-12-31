// The calendar: a month, the picked day's events beside it, and the panel for adding one.
const EV_COLORS = ['#3f8cff', '#ff5d8f', '#ff9a1f', '#f2c21a', '#2fc46f', '#15b8c4', '#9a6bff', '#8a97a5'], REPEATS = [['', 'Never'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year']];
let CAL = {};
const calIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, calDay = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); }, calMove = (iso, n) => { const d = calDay(iso); d.setDate(d.getDate() + n); return calIso(d); };
const calTime = t => { const [h_, m] = t.split(':').map(Number); return `${h_ % 12 || 12}:${String(m).padStart(2, '0')} ${h_ < 12 ? 'AM' : 'PM'}`; };
// Whether an event falls on a day. Monthly ones on the 31st use the last day of shorter months
function evOn(e, iso) {
  if (iso < e.date) return false; const a = calDay(e.date), b = calDay(iso), last = m => Math.min(a.getDate(), new Date(b.getFullYear(), m + 1, 0).getDate());
  return e.repeat === 'daily' ? true : e.repeat === 'weekly' ? Math.round((b - a) / 864e5) % 7 === 0 : e.repeat === 'monthly' ? b.getDate() === last(b.getMonth()) : e.repeat === 'yearly' ? b.getMonth() === a.getMonth() && b.getDate() === last(a.getMonth()) : iso === e.date;
}
const evsOn = iso => specialsOn(iso).concat((S.events || []).filter(e => evOn(e, iso)).sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name)));
const appHead = (icon, title, ...more) => h('div', { className: 'shead' }, h('span', { className: 'sbag ' + icon }), h('h2', {}, title), more);
function openCalendar(iso) {
  setDock(false); if (booting || starting || drag || layers.some(l => l.calendar)) return; const now = iso || calIso(new Date()); CAL = { day: now, month: now.slice(0, 7) };
  push(calendarView, 'cd-' + now); Object.assign(layers.at(-1), { calendar: true, page: true });
}
function calTurn(n) { const d = calDay(CAL.month + '-01'); d.setMonth(d.getMonth() + n); CAL.month = calIso(d).slice(0, 7); CAL.day = CAL.month === calIso(new Date()).slice(0, 7) ? calIso(new Date()) : CAL.month + '-01'; Sound.play('page'); drawLayer(); }
function calendarView() {
  const today = calIso(new Date()), first = calDay(CAL.month + '-01'), start = calMove(CAL.month + '-01', -first.getDay()), days = Array.from({ length: 42 }, (_, i) => calMove(start, i)), list = evsOn(CAL.day);
  const cell = iso => { const evs = evsOn(iso); return h('button', { className: 'item cday' + (iso.slice(0, 7) !== CAL.month ? ' other' : '') + (iso === today ? ' today' : '') + (iso === CAL.day ? ' on' : ''), tabIndex: -1, ariaLabel: calDay(iso).toDateString(), data: { f: '', k: 'cd-' + iso }, onclick: () => { Sound.play('ok'); CAL.day = iso; CAL.month = iso.slice(0, 7); layers.at(-1).focus = 'cd-' + iso; drawLayer(); } },
    h('b', {}, calDay(iso).getDate()), evs.slice(0, 2).map(e => h('span', { className: 'cev', style: `--c:${EV_COLORS[e.color] || EV_COLORS[0]}` }, e.name)), evs.length > 2 ? h('small', {}, `${evs.length - 2} more`) : null); };
  return h('section', { className: 'shop apppage' }, appHead('cal', first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })), h('div', { className: 'scroll' }, h('div', { className: 'calwrap' },
    h('div', {}, h('div', { className: 'cweek' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => h('span', {}, d))), h('div', { className: 'cmonth' }, days.map(cell))),
    h('div', { className: 'cside' }, h('div', { className: 'row' }, item('c-prev', '‹', () => calTurn(-1), 'cturn'), item('c-today', 'Today', () => { CAL = { day: today, month: today.slice(0, 7) }; Sound.play('page'); drawLayer(); }), item('c-next', '›', () => calTurn(1), 'cturn')),
      h('h3', {}, calDay(CAL.day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })),
      list.length ? h('div', { className: 'cevs' }, list.map(e => h('button', { className: 'item cevent', tabIndex: -1, style: `--c:${EV_COLORS[e.color] || EV_COLORS[0]}`, data: { f: '', k: 'ce-' + e.id }, onclick: () => openEvent(e.id) }, h('b', {}, e.name), h('small', {}, [e.time ? calTime(e.time) : 'All day', e.repeat ? REPEATS.find(r => r[0] === e.repeat)?.[1] : ''].filter(Boolean).join(' · '))))) : h('p', { className: 'note' }, 'Nothing planned.'),
      item('c-add', 'Add event', () => editEvent(null), 'go')))));
}
const evRemind = e => e.remind < 0 ? 'No reminder' : e.remind === 0 ? 'Reminder when it starts' : (([n, u]) => `Reminder ${n} ${n === 1 ? u.slice(0, -1) : u} before`)(evUnits(e.remind));
const evUnits = m => m && m % 1440 === 0 ? [m / 1440, 'days'] : m && m % 60 === 0 ? [m / 60, 'hours'] : [m, 'minutes'];
function openEvent(id) {
  push(() => {
    const e = findEvent(id); if (!e) { setTimeout(back); return h('div'); } const app = e.app && byId(e.app);
    return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', { className: 'evname', style: `--c:${EV_COLORS[e.color] || EV_COLORS[0]}` }, e.name),
      h('p', { className: 'evwhen' }, [calDay(e.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), e.time ? calTime(e.time) : 'All day', e.repeat ? REPEATS.find(r => r[0] === e.repeat)?.[1] : ''].filter(Boolean).join(' · ')), h('p', { className: 'note' }, e.special ? 'Winii tells you that morning' : evRemind(e)), e.notes ? h('p', { className: 'evnotes' }, e.notes) : null,
      e.special ? h('div', { className: 'row' }, e.birthday ? item('ev-birth', 'Change birthday', () => { back(); openBirthday(); }) : null, item('ev-ok', 'Done', back, 'go')) : h('div', { className: 'row' }, app ? item('ev-app', `Open ${app.name}`, () => { back(); openGame(app.id); }, 'go') : null, item('ev-edit', 'Edit', () => { back(); editEvent(e); }, app ? '' : 'go'), item('ev-del', 'Delete', () => sheet(e.repeat ? 'Delete this event and all its repeats?' : 'Delete this event?', () => [item('ed-yes', 'Delete', () => { back(); back(); send('event', { op: 'delete', id: e.id }); toast('Event deleted'); }), item('ed-no', 'Keep it', back)], 'ed-no')))));
  }, null);
}
function editEvent(was) {
  const e = was ? { ...was } : { id: '', name: '', date: CAL.day || calIso(new Date()), time: '12:00', remind: 10, repeat: '', color: 0, notes: '', app: '' }; let [many, unit] = evUnits(Math.max(e.remind, 0) || 10), mode = e.remind < 0 ? 'none' : e.remind === 0 ? 'at' : 'before', lastTime = e.time || '12:00'; const times = { minutes: 1, hours: 60, days: 1440 };
  const save = () => {
    if (!e.name.trim()) { toast('Give the event a name first', true); return focusKey('evn'); } if (!/^\d{4}-\d\d-\d\d$/.test(e.date)) return toast('Pick a date first', true);
    e.name = e.name.trim(); e.remind = mode === 'none' ? -1 : mode === 'at' ? 0 : Math.max(1, Math.min(525600, Math.round((+many || 1) * times[unit]))); back(); if (CAL.day) { CAL.day = e.date; CAL.month = e.date.slice(0, 7); } send('event', { op: 'save', event: e }); toast(was ? 'Event saved' : 'Event added');
  };
  const again = k => { Sound.play('move', 2); layers.at(-1).focus = k; drawLayer(); }, chip = (k, label, on_, go) => item(k, label, () => { go(); again(k); }, on_ ? 'on' : ''), box = (k, props) => h('span', { className: 'item box', data: { f: '', k } }, h('input', { spellcheck: false, autocomplete: 'off', ...props }));
  const step = (k, n) => { if (k === 'd') e.date = calMove(e.date || calIso(new Date()), n); else { const [a, b] = (e.time || lastTime).split(':').map(Number), t = (a * 60 + b + n * 15 + 1440) % 1440; e.time = lastTime = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; } };
  push(() => h('section', { className: 'panel evedit writing' }, h('div', { className: 'scroll' }, h('h2', {}, was ? 'Edit event' : 'New event'),
    h('label', { className: 'field' }, 'Name', box('evn', { value: e.name, maxLength: 80, oninput: x => e.name = x.target.value })),
    h('div', { className: 'evrow' }, h('span', {}, 'Date'), item('d-', '−', () => { step('d', -1); again('d-'); }, 'cturn'), box('evd', { type: 'date', value: e.date, min: '1900-01-01', max: '2200-12-31', onchange: x => { if (x.target.value) e.date = x.target.value; } }), item('d+', '+', () => { step('d', 1); again('d+'); }, 'cturn'), h('small', {}, calDay(e.date).toLocaleDateString('en-US', { weekday: 'long' }))),
    h('div', { className: 'evrow' }, h('span', {}, 'Time'), e.time ? [item('t-', '−', () => { step('t', -1); again('t-'); }, 'cturn'), box('evt', { type: 'time', value: e.time, onchange: x => { if (x.target.value) e.time = lastTime = x.target.value; } }), item('t+', '+', () => { step('t', 1); again('t+'); }, 'cturn')] : null, chip('allday', 'All day', !e.time, () => { e.time = e.time ? '' : lastTime; })),
    h('div', { className: 'evrow' }, h('span', {}, 'Remind me'), chip('r-none', 'Never', mode === 'none', () => mode = 'none'), chip('r-at', 'When it starts', mode === 'at', () => mode = 'at'), chip('r-bef', 'Before', mode === 'before', () => mode = 'before')),
    mode === 'before' ? h('div', { className: 'evrow' }, h('span', {}, ''), box('evm', { type: 'number', min: 1, value: many, oninput: x => many = x.target.value }), Object.keys(times).map(u => chip('u-' + u, u, unit === u, () => unit = u))) : null, mode !== 'none' && !e.time ? h('p', { className: 'note' }, 'All-day events count from 9:00 AM.') : null,
    h('div', { className: 'evrow' }, h('span', {}, 'Repeat'), REPEATS.map(([k, n]) => chip('rp-' + k, n, e.repeat === k, () => e.repeat = k))),
    h('div', { className: 'evrow' }, h('span', {}, 'Color'), EV_COLORS.map((c, i) => h('button', { className: 'item evcolor' + (e.color === i ? ' on' : ''), tabIndex: -1, ariaLabel: `Color ${i + 1}`, style: `--c:${c}`, data: { f: '', k: 'co-' + i }, onclick: () => { e.color = i; again('co-' + i); } }))),
    h('div', { className: 'evrow' }, h('span', {}, 'Open with it'), item('evapp', e.app ? byId(e.app)?.name || 'An app that\'s gone' : 'Pick a game or app', () => pickAny('Open with this event', g => { e.app = g.id; drawLayer(); })), e.app ? item('evnoapp', 'Remove', () => { e.app = ''; again('evapp'); }) : null),
    h('label', { className: 'field' }, 'Notes', h('span', { className: 'item box', data: { f: '', k: 'evnotes' }, onclick: x => x.currentTarget.firstChild.focus() }, h('textarea', { value: e.notes, rows: 3, maxLength: 2000, oninput: x => e.notes = x.target.value }))),
    h('div', { className: 'row' }, item('evsave', 'Save', save, 'go'), item('evno', 'Cancel', back)))), 'evn');
  Object.assign(layers.at(-1), { enter: save, busy: true });
}
// Choosing any game or app from a list that narrows while typing
function pickAny(title, use) {
  let look = ''; const found = () => { const words = plain(look).split(' ').filter(Boolean); return S.games.filter(g => !g.hidden && g.installed && words.every(w => plain(g.name).includes(w))).sort((a, b) => (a.group === 'apps') - (b.group === 'apps') || a.name.localeCompare(b.name)); }, pick = g => { back(); use(g); };
  const rows = () => { const l = found(); return l.length ? l.map((g, i) => item('pa-' + i, g.name, () => pick(g), '', g.group === 'apps' ? 'App' : g.source)) : [h('p', {}, 'Nothing matches that.')]; };
  push(() => h('section', { className: 'panel small sheet pickgame' }, h('div', { className: 'pgtop' }, h('h2', {}, title), h('span', { className: 'item box find', data: { f: '', k: 'pafind' } }, h('input', { value: look, placeholder: 'Search your apps', ariaLabel: 'Search your apps', spellcheck: false, oninput: e => { look = e.target.value; $('.pickgame .menulist').replaceChildren(...rows()); $('.pickgame .scroll').scrollTop = 0; } }))), h('div', { className: 'scroll' }, h('div', { className: 'menulist' }, rows()))), 'pafind');
  layers.at(-1).enter = () => { const g = found()[0]; if (g && look.trim()) pick(g); };
}
