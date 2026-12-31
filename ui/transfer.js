// Moving everything Winii has saved to another computer, in one file. Uses the helpers in app.js.
const bigness = b => b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
let TRANS = { step: '' };
function transferPanel(rows, focus) { push(() => h('section', { className: 'panel small transfer' }, h('div', { className: 'scroll' }, rows())), focus); layers.at(-1).transfer = true; }
const passField = (k, label, get, put) => h('label', { className: 'field' }, label, h('span', { className: 'item box', data: { f: '', k } }, h('input', { type: 'password', value: get(), maxLength: 200, autocomplete: 'off', spellcheck: false, oninput: e => put(e.target.value) })));
function openTransfer() {
  if (TRANS.step === 'busy') return transferPanel(transferBusy, null); Sound.play('ok');
  transferPanel(() => [h('h2', {}, 'Transfer data'), h('p', { className: 'note' }, 'Put everything you\'ve saved in Winii into one file, then import that file in Winii on another computer.'),
    h('div', { className: 'row' }, item('tr-out', 'Make a transfer file', () => { back(); transferOut(); }, 'go'), item('tr-in', 'Import a transfer file', () => { Sound.play('ok'); send('transferPick'); }), item('tr-no', 'Cancel', back))], 'tr-out');
}
function transferOut() {
  let one = '', two = ''; const go = () => { if (one && one.length < 8) return toast('Make the password at least 8 characters', true); if (one !== two) return toast('The two passwords don\'t match', true); Sound.play('ok'); send('transferOut', { password: one }); one = two = ''; };
  transferPanel(() => [h('h2', {}, 'Make a transfer file'), h('p', {}, 'It holds your settings, themes, groups, folders, widgets, art, calendar, favorites and play time, plus your screenshots, notes, music and save backups. Games and emulators themselves aren\'t in it.'),
    h('p', { className: 'note' }, 'To bring your connected accounts too, choose a password. You\'ll need it on the other computer, and Winii can\'t recover it. Leave it empty to leave your accounts out.'),
    passField('tr-p1', 'Password', () => one, v => one = v), passField('tr-p2', 'Password again', () => two, v => two = v), h('div', { className: 'row' }, item('tr-go', 'Choose where to save it', go, 'go'), item('tr-no', 'Cancel', back))], 'tr-p1');
  Object.assign(layers.at(-1), { enter: go, busy: true });
}
const transferBusy = () => [h('h2', {}, TRANS.what === 'in' ? 'Importing…' : 'Making the file…'), h('div', { className: 'trbar' }, h('i', { style: `width:${TRANS.at || 0}%` })), h('p', { className: 'note' }, 'Keep Winii open until this is done.')];
function transferAsk(i) {
  let pass = ''; const many = (n, one, more) => n ? `${n.toLocaleString()} ${n === 1 ? one : more}` : null, go = accounts => { if (accounts && !pass) return toast('Type the file\'s password first', true); Sound.play('ok'); TRANS.what = 'in'; send('transferIn', { password: accounts ? pass : null }); };
  transferPanel(() => [h('h2', {}, 'Import this file?'), h('p', {}, `${i.name}, ${bigness(i.size)}, made ${new Date(i.made).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`),
    h('p', { className: 'note' }, ['Your settings and layout', many(i.art, 'picture for your games', 'pictures for your games'), many(i.shots, 'screenshot', 'screenshots'), many(i.notes, 'note', 'notes'), many(i.songs, 'song', 'songs'), many(i.saves, 'save backup', 'save backups')].filter(Boolean).join(', ') + '.'),
    h('p', { className: 'note' }, 'It\'s added to what\'s already here. If both have the same setting, the file\'s is used. Winii restarts at the end. Only import files you made yourself.'),
    i.locked ? passField('tr-pass', 'Password for the accounts in it', () => pass, v => pass = v) : null,
    h('div', { className: 'row' }, item('tr-yes', 'Import', () => go(i.locked), 'go'), i.locked ? item('tr-skip', 'Import without accounts', () => go(false)) : null, item('tr-no', 'Cancel', back))], i.locked ? 'tr-pass' : 'tr-yes');
  Object.assign(layers.at(-1), { enter: () => go(i.locked), busy: true });
}
function transferMessage(m) {
  const mine = layers.at(-1)?.transfer, shut = () => { while (layers.at(-1)?.transfer) back(); };
  if (m.info) { shut(); TRANS = { step: '' }; return transferAsk(m.info); }
  if (m.at != null) { const first = TRANS.step !== 'busy'; Object.assign(TRANS, { step: 'busy', at: m.at }); if (first) { shut(); transferPanel(transferBusy, null); } const bar = $('.trbar i'); if (bar) bar.style.width = m.at + '%'; return; }
  if (m.failed) { const asked = TRANS.what === 'in' && TRANS.step !== 'busy'; TRANS = { step: '' }; if (!asked && mine) shut(); return; } // a wrong password can be typed again
  TRANS = { step: '' }; if (mine) shut(); toast(m.done ? 'Everything is imported. Starting Winii again…' : `${m.made} is ready, ${bigness(m.size)}${m.locked ? '' : ', without your accounts'}`);
}
