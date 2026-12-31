// The emulators and fan-made PC versions the user has: which need an update, and Settings' Manage Emulators. Uses the helpers in app.js.
const progList = () => S.programs || [], myEmus = () => progList().filter(p => p.kind === 'emulator');
const progFor = id => progList().find(p => p.kind === 'port' && p.app === id), emuFor = name => myEmus().find(p => p.name === name);
const needsUpdate = p => !!p?.update || p?.percent >= 0;
function updateProgram(p) {
  Sound.play('ok'); if (p.percent >= 0) return toast(`${p.name} is updating`);
  if (p.auto) toast(`Updating ${p.name}…`); send('updateProgram', { id: p.id });
}
const progUpdate = (p, k) => item(k, p.percent >= 0 ? `Updating ${p.percent}%` : 'Update', () => updateProgram(p), 'go');
const grayItem = (k, label, why) => { const b = item(k, label, () => { Sound.play('back'); toast(why); }, 'grayed'); b.setAttribute('aria-disabled', 'true'); return b; };

/// Which game in the library this shop game is. One on the same console comes first, then the PC version, then anything with the same name.
function ownedGame(g, console_, repo) {
  const bare = t => plain(t.replace(/\(.*|\[.*/g, '')).replace(/\bthe\b| /g, ''), want = bare(g.Name), sys = S.systems.filter(s => plain(s.name) === plain(console_)).map(s => 'sys:' + s.id);
  const same = x => bare(x.original || x.name) === want || bare(x.name) === want, year = t => t.match(/\((\d{4})\)/)?.[1];
  return S.games.find(x => sys.includes(x.group) && same(x)) || (repo && byId(progList().find(p => p.kind === 'port' && p.repo === repo)?.app))
    || (want && S.games.find(x => x.group !== 'apps' && same(x) && (!year(g.Name) || year(x.name) === year(g.Name)))) || null;
}
const ownedText = g => h('p', { className: 'have' }, `You already own this game. It's in your library under ${g.source}.`);

let progLook = '';
function progNote(p) {
  if (p.percent >= 0) return 'Updating now';
  if (p.ended) return 'Its makers have stopped updating it';
  if (p.update) return p.latest && /^\d/.test(p.latest) ? `Version ${p.latest} is out` : 'An update is out';
  if (p.app?.startsWith('steam:')) return 'Updated by Steam';
  if (!p.checked) return p.page === null ? 'Winii can\'t check this one for updates' : 'Couldn\'t check for updates yet';
  return p.version || !p.installer ? 'Up to date' : `Newest version is ${p.latest}`;
}
function progRows() {
  const words = plain(progLook).split(' ').filter(Boolean), l = myEmus().filter(p => words.every(w => plain([p.name, ...p.systems].join(' ')).includes(w)));
  if (!l.length) return [h('p', { className: 'note' }, myEmus().length ? 'No emulator matches that.' : 'You don\'t have any emulators yet.')];
  return l.map(p => h('div', { className: 'emu progrow' }, h('button', { className: 'item emuname', tabIndex: -1, title: `About ${p.name}`, data: { f: '', k: 'pi-' + p.id }, onclick: () => openInfo({ name: p.name, repo: p.repo, consoles: p.systems }) }, h('b', {}, p.name), h('p', {}, [p.systems.join(', '), p.version ? 'Version ' + p.version : ''].filter(Boolean).join(' · '))), h('small', {}, progNote(p)),
    needsUpdate(p) ? progUpdate(p, 'pu-' + p.id) : grayItem('pu-' + p.id, 'Update', p.ended ? `${p.name} doesn't get updates anymore` : p.checked ? `There's no newer ${p.name} to get` : `Winii couldn't check ${p.name} for updates`), item('px-' + p.id, 'Uninstall', () => removeProgram(p)),
    h('div', { className: 'progmore' }, item('po-' + p.id, 'Open', () => { Sound.play('ok'); send('openProgram', { id: p.id }); }),
      p.folder ? item('pf-' + p.id, 'Show in File Explorer', () => { Sound.play('ok'); send('showProgram', { id: p.id }); }) : grayItem('pf-' + p.id, 'Show in File Explorer', `Winii can't tell which folder ${p.name} is in`),
      romButton(p, 'pr-', 'Open ROM folder', 'openRoms'), romSystems(p).length ? romButton(p, 'pc-', 'Change ROM folder', 'changeRoms') : p.folder ? item('pc-' + p.id, 'Choose ROM folder', () => { const e = p.exe || p.id; romStep(p.name, e); }) : romButton(p, 'pc-', 'Change ROM folder', 'changeRoms'),
      romSystems(p).length ? item('ps-' + p.id, 'Rescan ROMs', () => { Sound.play('ok'); send('rescanRoms', { id: p.id }); }) : grayItem('ps-' + p.id, 'Rescan ROMs', `${p.name} has no ROM folder yet`))));
}
// An emulator can be set up for several consoles, each with its own ROM folder, so then it asks which one
const romSystems = p => S.systems.filter(s => s.exe.toLowerCase() === p.id);
function romButton(p, k, label, cmd) {
  const l = romSystems(p), go = s => { Sound.play('ok'); send(cmd, { id: s.id }); };
  if (!l.length) return grayItem(k + p.id, label, `${p.name} has no ROM folder yet. Choose one first`);
  return item(k + p.id, label, () => l.length === 1 ? go(l[0]) : (Sound.play('ok'), sheet(`${label} for…`, () => l.map(s => item('rs-' + s.id, s.name, () => { back(); go(s); })), 'rs-' + l[0].id)));
}
function openManage() {
  setDock(false); progLook = ''; send('checkPrograms');
  push(() => h('section', { className: 'panel manage' }, h('div', { className: 'scroll' }, h('h2', {}, 'Manage Emulators'),
    h('div', { className: 'row' }, item('padd', 'Add an emulator', () => { Sound.play('ok'); addEmu(); }, 'go')), h('span', { className: 'item box find', data: { f: '', k: 'pfind' } }, h('input', { value: progLook, placeholder: 'Search your emulators', ariaLabel: 'Search your emulators', spellcheck: false, oninput: e => { progLook = e.target.value; $('#proglist').replaceChildren(...progRows()); } })),
    h('div', { id: 'proglist', className: 'emus' }, progRows()))), 'pfind');
}
function removeProgram(p) {
  if (p.percent >= 0) return toast(`${p.name} is updating`, true);
  const steam = p.app?.startsWith('steam:');
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, p.installer ? `Uninstall ${p.name}?` : `Move ${p.name} to the Recycle Bin?`),
    h('p', { className: 'note' }, steam ? 'Steam will ask you to confirm.' : p.installer ? 'This runs its own uninstaller. Some ask you again first, but some start removing it right away.' : `This moves its whole folder, including any saves and settings kept inside it: ${p.folder}`),
    p.installer ? null : h('p', { className: 'note' }, (p.systems.length ? `${p.systems.join(' and ')} will be taken out of Winii too. ` : '') + 'Your game files aren\'t touched, and you can restore the folder from the Recycle Bin.'),
    h('div', { className: 'row' }, item('yes', p.installer ? 'Uninstall' : 'Move it', () => { back(); send('removeProgram', { id: p.id }); }), item('no', 'Keep it', back, 'go')))), 'no');
}
function programsMessage(list) {
  const was = JSON.stringify(S.programs); S.programs = list; if (!loaded || JSON.stringify(list) === was) return;
  if (!drag) { render(); describe(); }
  const box = $('#proglist'), l = layers.at(-1); if (box) { const k = document.querySelector('#overlay .focus')?.dataset.k; box.replaceChildren(...progRows()); if (k && k !== 'pfind') focusKey(k); return; }
  if (l?.shop && SH.view === 'remus') { const b = $('#shopres'), k = document.querySelector('#overlay .focus')?.dataset.k; if (b) { b.replaceChildren(...emuCards()); if (k && k !== 'rfind') focusKey(k); } return; }
  if (l?.info || (l?.shop && SH.view === 'rgame')) { l.focus = document.querySelector('#overlay .focus')?.dataset.k || l.focus; const s = $('#overlay .scroll'), at = s?.scrollTop || 0; drawLayer(); if (at) $('#overlay .scroll').scrollTop = at; return; }
  if (progFor(l?.game)) drawLayer();
}
