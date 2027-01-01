// The taskbar's chat icon: choose Chatii or Discord, the same way the shop chooses a store.
function openTalk() { setDock(false); push(talkView, 'chatii'); }
function talkView() {
  const door = (k, n, t, go) => h('button', { className: 'item door', tabIndex: -1, data: { f: '', k }, onclick: () => { layers.at(-1).focus = k; go(); } }, h('b', {}, n), h('span', {}, t));
  return h('section', { className: 'shop talk' }, ctHead('Chat'),
    h('div', { className: 'scroll' }, h('div', { className: 'doors' }, door('chatii', 'Chatii', 'Chat, draw and call with your Winii friends', openChatii), door('discord', 'Discord', 'Your Discord friends, servers and calls', openDiscord), door('steam', 'Steam Chat', 'Your Steam friends and group chats', openSteamChat))));
}

// Steam's own chat page, in the same kind of frame as its store, so signing in to one is enough
function openSteamChat() {
  Sound.play('ok'); push(() => h('section', { className: 'shop site' }, h('div', { className: 'shead' }, h('span', { className: 'sbag bubble' }), h('h2', {}, 'Steam Chat'), item('sback', 'Back', () => back())), h('div', { className: 'sframe' }, 'Opening Steam Chat…')), 'sback'); layers.at(-1).steamChat = true; syncSite();
}

// ---------- Chatii ----------
const CT = { signedIn: null, link: false, home: null, log: {}, more: {}, calls: {}, room: '', pad: null, code: '', form: {}, tab: 'signin', busy: false, gifs: null };
const ct = (op, data = {}) => send('chatii', { op, ...data }), ctRun = (name, args = {}, tag = '') => ct('do', { name, with: args, tag });
const ctHead = (title, ...more) => h('div', { className: 'shead' }, h('span', { className: 'sbag bubble' }), h('h2', {}, title), more);
const ctMe = () => CT.home?.me || {}, ctPeople = () => CT.home?.people || [], ctRooms = () => CT.home?.rooms || [], ctRoom = id => ctRooms().find(r => r.id === id);
const ctPerson = id => id === ctMe().id ? { ...ctMe(), online: true } : ctPeople().find(p => p.id === id) || { id, name: 'Someone', username: '' };
const ctOthers = r => (r?.people || []).filter(p => p !== ctMe().id).map(ctPerson), ctFriends = () => ctPeople().filter(p => p.friend === 'yes');
const ctTitle = r => !r ? 'Chat' : r.kind === 'dm' ? ctOthers(r)[0]?.name || 'Someone' : r.name;
// Everyone has their own color, made from their account so it's the same for all
const ctHue = id => [...(id || 'x')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 16 * 22.5;
// Invisible belongs to Chatii. Do Not Disturb is the same switch as the one in notifications
const ctMode = () => S.settings.ctInvisible ? 'invisible' : dnd() ? 'dnd' : 'online';
const ctState = p => !p.online ? 'Offline' : p.playing ? (p.dnd ? 'Do Not Disturb · ' : '') + 'Playing ' + p.playing : p.dnd ? 'Do Not Disturb' : 'Online';
function ctSetMode(k) { Sound.play('ok'); if (!!S.settings.ctInvisible !== (k === 'invisible')) setting('ctInvisible', S.settings.ctInvisible = k === 'invisible'); if (k !== 'invisible' && dnd() !== (k === 'dnd')) setting('dnd', S.settings.dnd = k === 'dnd'); drawLayer(); }
const ctFace = (p, cls = '') => h('span', { className: 'ct-face ' + cls, style: `--hue:${ctHue(p.id)}` }, p.picture ? h('img', { src: '/chatii/face/' + p.picture, alt: '', draggable: false }) : h('i', {}, (p.name || '?')[0].toUpperCase()), p.friend === 'yes' ? h('u', { className: 'dot ' + (!p.online ? 'offline' : p.dnd ? 'dnd' : 'online') }) : null);
const ctTop = f => { const l = layers.at(-1); return l && l[f]; }, ctRedraw = () => { if (ctTop('ct') && document.activeElement?.tagName !== 'INPUT') drawLayer(); };
const ctField = (k, label, props = {}) => h('label', { className: 'field' }, label, h('span', { className: 'item box', data: { f: '', k: 'f-' + k } }, h('input', { value: CT.form[k] || '', maxLength: 72, spellcheck: false, autocomplete: 'off', oninput: e => CT.form[k] = e.target.value, ...props })));
function ctAsk(title, note, yes, go) { push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, title), h('p', { className: 'note' }, note), h('div', { className: 'row' }, item('no', 'Cancel', () => back()), item('yes', yes, () => { back(); go(); }, 'go')))), 'no'); }

function openChatii() {
  ct('open'); push(ctMain, 'top'); Object.assign(layers.at(-1), { ct: true, page: true, enter: () => { if (!CT.signedIn) ctEnter(); } });
}
function ctEnter() {
  if (CT.busy) return; const f = CT.form, t = CT.tab;
  if (!f.username?.trim() || !f.password) return toast('Type your username and password first', true); if (t !== 'signin' && f.password !== f.again) return toast('Those two passwords don\'t match', true);
  CT.busy = true; ct(t, { username: f.username, password: f.password, code: f.code || '', name: f.name || '' }); drawLayer();
}
function ctMain() {
  if (CT.code) return ctCodeView();
  if (CT.signedIn === null) return h('section', { className: 'shop ct' }, ctHead('Chatii'), h('div', { className: 'scroll' }, h('p', { className: 'swait' }, 'Connecting…')));
  if (!CT.signedIn) return ctDoor();
  if (!CT.home) return h('section', { className: 'shop ct' }, ctHead('Chatii'), h('div', { className: 'scroll' }, h('p', { className: 'swait' }, 'Connecting…'), h('div', { className: 'row ct-mid' }, item('top', 'Try again', () => ct('open')), item('out', 'Sign out', () => ct('signout')))));
  const asks = ctPeople().filter(p => p.friend === 'asks'), asked = ctPeople().filter(p => p.friend === 'asked'), friends = ctFriends().sort((a, b) => b.online - a.online), rooms = [...ctRooms()].filter(r => r.last || r.kind === 'group').sort((a, b) => (b.last?.sent || '').localeCompare(a.last?.sent || ''));
  return h('section', { className: 'shop ct' }, ctHead('Chatii', CT.link ? null : h('span', { className: 'ct-off' }, 'Reconnecting…')), h('div', { className: 'scroll' },
    h('div', { className: 'row ct-bar' }, item('top', [ctFace(ctMe()), h('span', { className: 'who' }, ctMe().name, h('small', {}, '@' + ctMe().username + (ctMode() === 'online' ? '' : ' · ' + STATUS[ctMode()])))], ctProfile, 'friend'), item('add', 'Add a friend', ctAdd), item('group', 'New group', () => ctPickPeople('New group', [], (ids, name) => ctRun('make_group', { title: name, people: ids }, 'room'), true))),
    CC ? h('div', { className: 'row' }, item('incall', 'Return to call', ctCallPage, 'go', ctTitle(ctRoom(CC.room)))) : null,
    asks.length ? [h('h3', {}, 'Friend requests'), asks.map(p => h('div', { className: 'row ct-ask' }, item('p-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, '@' + p.username))], () => ctPersonPage(p.id), 'friend'), item('y-' + p.id, 'Accept', () => ctRun('answer_friend', { p: p.id, ok: true }), 'go'), item('n-' + p.id, 'Decline', () => ctRun('answer_friend', { p: p.id, ok: false }))))] : null,
    h('h3', {}, 'Chats'), rooms.length ? h('div', { className: 'ct-rooms' }, rooms.map(ctRoomRow)) : h('p', { className: 'note' }, 'No chats yet. Choose a friend to start one.'),
    h('h3', {}, `Friends (${friends.length})`), friends.length ? h('div', { className: 'friends' }, friends.map(p => item('p-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, ctState(p)))], () => ctPersonPage(p.id), 'friend'))) : h('p', { className: 'note' }, 'Add friends by their username.'),
    asked.length ? [h('h3', {}, 'Waiting for an answer'), h('div', { className: 'friends' }, asked.map(p => item('w-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, '@' + p.username))], () => ctAsk(`Take back your request to ${p.name}?`, 'You can always send another one.', 'Take it back', () => ctRun('answer_friend', { p: p.id, ok: false })), 'friend')))] : null));
}
const ctWords = l => !l ? 'Say something' : l.body || (l.drawing ? 'Drawing' : l.once ? 'View-once picture' : l.file?.startsWith('video') ? 'Video' : 'Picture');
function ctRoomRow(r) {
  const o = ctOthers(r), who = r.last && r.kind === 'group' ? (r.last.sender === ctMe().id ? 'You: ' : ctPerson(r.last.sender).name + ': ') : '';
  return item('r-' + r.id, [r.kind === 'dm' ? ctFace(o[0] || {}) : h('span', { className: 'ct-stack' }, o.slice(0, 3).map(p => ctFace(p, 'mini'))), h('span', { className: 'who' }, ctTitle(r), h('small', {}, who + ctWords(r.last))), CT.calls[r.id]?.size ? h('em', {}, 'In a call') : null, r.unread ? h('b', { className: 'ct-new' }, r.unread > 99 ? '99+' : r.unread) : null], () => ctOpenRoom(r.id), 'friend ct-room' + (r.unread ? ' unread' : ''));
}

// ---------- signing in, joining and getting back in ----------
function ctDoor() {
  const t = CT.tab, tabs = [['signin', 'Sign in'], ['join', 'Join Chatii'], ['recover', 'Forgot password']];
  return h('section', { className: 'panel ct-door' }, h('div', { className: 'scroll' }, h('h2', {}, 'Chatii'), h('div', { className: 'row' }, tabs.map(([k, n]) => item('t-' + k, n, () => { CT.tab = k; Sound.play('page'); drawLayer(); }, t === k ? 'on' : ''))),
    h('p', { className: 'note' }, t === 'signin' ? 'Chat, draw, call and play with friends who use Winii.' : t === 'join' ? 'Pick a username and password. There\'s no email needed.' : 'Use the recovery code you got when you joined. You\'ll get a new one, and be signed out everywhere else.'),
    t === 'recover' ? ctField('code', 'Recovery code') : null, ctField('username', 'Username', { maxLength: 21, placeholder: t === 'join' ? 'Letters, numbers and _' : '' }), t === 'join' ? ctField('name', 'Your name', { maxLength: 30, placeholder: 'What friends see' }) : null,
    ctField('password', t === 'recover' ? 'New password' : 'Password', { type: 'password', placeholder: t === 'signin' ? '' : 'At least 8 characters' }), t === 'signin' ? null : ctField('again', 'Password again', { type: 'password' }),
    h('div', { className: 'row' }, item('go', CT.busy ? 'One moment…' : t === 'signin' ? 'Sign in' : t === 'join' ? 'Join' : 'Set new password', ctEnter, 'go'))));
}
function ctCodeView() {
  return h('section', { className: 'panel small ct-door' }, h('div', { className: 'scroll' }, h('h2', {}, 'Save your recovery code'), h('p', { className: 'note' }, 'This is the only way back in if you forget your password. Write it down or keep it somewhere safe. It won\'t be shown again.'), h('p', { className: 'ct-code' }, CT.code),
    h('div', { className: 'row' }, item('copy', 'Copy', () => ct('copy', { text: CT.code })), item('saved', 'I saved it', () => { CT.code = ''; CT.form = {}; layers.at(-1).focus = 'top'; drawLayer(); }, 'go'))));
}

// ---------- friends, groups and profiles ----------
function ctAdd() {
  CT.form.friend = ''; const go = () => { if (CT.form.friend?.trim()) ctRun('ask_friend', { who: CT.form.friend }, 'asked'); };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Add a friend'), h('p', { className: 'note' }, `Type their exact username. Yours is @${ctMe().username}.`), ctField('friend', 'Username', { maxLength: 21 }), h('div', { className: 'row' }, item('go', 'Send request', go, 'go')))), 'f-friend'); Object.assign(layers.at(-1), { busy: true, adding: true, enter: go });
}
function ctPersonPage(id) {
  push(() => { const p = ctBlocked(id) ? { ...ctPerson(id), ...ctBlocked(id) } : ctPerson(id), yes = p.friend === 'yes';
    return h('section', { className: 'panel ct-card' }, h('div', { className: 'ct-banner', style: `--hue:${ctHue(id)}` }, p.banner ? h('img', { src: '/chatii/face/' + p.banner, alt: '', draggable: false }) : null), h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace(p, 'big'), h('div', {}, h('h2', {}, p.name), h('p', { className: 'note' }, '@' + p.username + (yes ? ' · ' + ctState(p) : '')))),
      h('div', { className: 'row' }, ctBlocked(id) ? item('chat', 'Unblock', () => ctRun('unblock_person', { p: id })) : yes ? [item('chat', 'Chat', () => ctRun('open_dm', { p: id }, 'room'), 'go'), item('call', 'Call', () => ctRun('open_dm', { p: id }, 'call')), item('video', 'Video call', () => ctRun('open_dm', { p: id }, 'video')), item('play', 'Play together', () => ctRun('open_dm', { p: id }, 'play')), item('rm', 'Remove friend', () => ctAsk(`Remove ${p.name}?`, 'You won\'t be able to chat or call until you\'re friends again. Your old messages stay.', 'Remove', () => { back(); ctRun('answer_friend', { p: id, ok: false }); }))]
        : p.friend === 'asks' ? item('yes', 'Accept friend request', () => ctRun('answer_friend', { p: id, ok: true }), 'go') : p.friend === 'asked' ? item('w', 'Request sent', () => { }) : item('add', 'Add friend', () => ctRun('ask_friend', { who: p.username }, 'asked'), 'go')),
      h('div', { className: 'row' }, ctBlocked(id) ? null : item('block', 'Block', () => ctAskBlock(id)), item('report', 'Report', () => ctReport(id))))); }, 'chat'); layers.at(-1).ct = true;
}
const ctBlocked = id => (CT.home?.blocked || []).find(p => p.id === id);
const ctAskBlock = id => ctAsk(`Block ${ctPerson(id).name}?`, 'They can\'t send you friend requests, messages or calls, and won\'t be told. You\'ll stop being friends. You can unblock them in your profile.', 'Block', () => ctRun('block_person', { p: id }, 'blocked'));
function ctReport(id) {
  const name = (ctBlocked(id) || ctPerson(id)).name; let why = ''; CT.form.note = ''; const go = () => why ? ctRun('report_person', { p: id, why, more: CT.form.note }, 'report:' + id) : toast('Choose a reason first', true);
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Report ${name}`), h('p', { className: 'note' }, 'The last 10 messages they sent you go with the report, so it can be looked into. They won\'t be told.'), h('div', { className: 'row' }, ['Spam or a bot', 'Harassment', 'Inappropriate content', 'Something else'].map((t, i) => item('why-' + i, t, () => { why = t; Sound.play('ok'); drawLayer(); }, why === t ? 'on' : ''))),
    ctField('note', 'Anything to add?', { maxLength: 500, spellcheck: true }), h('div', { className: 'row' }, item('no', 'Cancel', () => back()), item('send', 'Send report', go, 'go')))), 'why-0'); Object.assign(layers.at(-1), { busy: true, reporting: id });
}
function ctBlockList() {
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Blocked people'), CT.home?.blocked?.length ? CT.home.blocked.map(p => h('div', { className: 'row ct-ask' }, ctFace(p), h('b', {}, p.name), h('small', {}, '@' + p.username), item('u-' + p.id, 'Unblock', () => ctRun('unblock_person', { p: p.id })))) : h('p', { className: 'note' }, 'You haven\'t blocked anyone.'), h('div', { className: 'row' }, item('done', 'Done', () => back(), 'go')))), 'done'); layers.at(-1).ct = true;
}
function ctProfile() {
  CT.form.me = ctMe().name; const save = () => { if (CT.form.me.trim() && CT.form.me !== ctMe().name) ct('profile', { name: CT.form.me }); };
  push(() => { const me = ctMe();
    return h('section', { className: 'panel ct-card' }, h('div', { className: 'ct-banner', style: `--hue:${ctHue(me.id)}` }, me.banner ? h('img', { src: '/chatii/face/' + me.banner, alt: '', draggable: false }) : null), h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace(me, 'big'), h('div', {}, h('h2', {}, me.name), h('p', { className: 'note' }, '@' + me.username))),
      ctField('me', 'Name', { maxLength: 30 }), h('div', { className: 'row' }, item('save', 'Save name', save, 'go')),
      h('h3', {}, 'Your status'), h('div', { className: 'row' }, ['online', 'dnd', 'invisible'].map(k => item('s-' + k, [h('u', { className: 'dot ' + k }), STATUS[k]], () => ctSetMode(k), ctMode() === k ? 'on' : ''))), h('p', { className: 'note' }, { online: 'Friends can see that you\'re online and what you\'re playing.', dnd: 'Notifications don\'t pop up and calls don\'t ring. Friends can see that it\'s on and what you\'re playing.', invisible: 'Friends see you as offline, and can\'t see what you\'re playing.' }[ctMode()]),
      h('div', { className: 'row' }, item('pic', 'Change picture', () => ct('face', { kind: 'picture' })), me.picture ? [item('edpic', 'Edit picture', () => ct('face', { kind: 'picture', edit: true })), item('nopic', 'Remove picture', () => ct('face', { kind: 'picture', clear: true }))] : null),
      h('div', { className: 'row' }, item('ban', 'Change banner', () => ct('face', { kind: 'banner' })), item('plain', 'Plain color banner', () => ctPlain()), me.banner ? [item('edban', 'Edit banner', () => ct('face', { kind: 'banner', edit: true })), item('noban', 'Remove banner', () => ct('face', { kind: 'banner', clear: true }))] : null),
      CT.owner ? h('div', { className: 'row' }, item('gifkey', 'GIF search', ctGifKey, '', CT.gifReady ? 'On' : 'Not set up')) : null,
      h('div', { className: 'row' }, item('blocked', 'Blocked people', ctBlockList), item('out', 'Sign out', () => ctAsk('Sign out of Chatii?', 'You\'ll need your username and password to sign in again.', 'Sign out', () => { ctHangUp(); layers.pop(); ct('signout'); }))))); }, 'save'); Object.assign(layers.at(-1), { ct: true, enter: save }); ctRun('extras', {}, 'extras');
}
function ctGifKey() {
  CT.form.gif = ''; const save = () => { ctRun('set_gif_key', { k: CT.form.gif.trim() }, 'gifkey'); };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'GIF search'), h('p', { className: 'note' }, 'GIF search uses GIPHY. Make a free API key at developers.giphy.com and paste it here. Everyone on your Chatii will use it, and what they search for goes to GIPHY.'), ctField('gif', 'API key', { type: 'password', maxLength: 100 }), h('div', { className: 'row' }, item('save', 'Save', save, 'go')))), 'f-gif'); Object.assign(layers.at(-1), { busy: true, gifkey: true, enter: save });
}
function ctPickPeople(title, skip, go, named) {
  const on = new Set(), all = () => ctFriends().filter(p => !skip.includes(p.id)); CT.form.group = '';
  const done = () => { if (!on.size) return toast('Choose at least one friend', true); if (named && !CT.form.group.trim()) return toast('Give the group a name first', true); back(); go([...on], CT.form.group.trim()); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, title), named ? ctField('group', 'Group name', { maxLength: 40 }) : null, all().length ? h('div', { className: 'friends' }, all().map(p => item('g-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, on.has(p.id) ? 'Added' : ctState(p)))], () => { on.has(p.id) ? on.delete(p.id) : on.add(p.id); Sound.play('ok'); drawLayer(); }, 'friend' + (on.has(p.id) ? ' on' : '')))) : h('p', { className: 'note' }, 'Add some friends first.'), h('div', { className: 'row' }, item('done', 'Done', done, 'go')))), named ? 'f-group' : 'done'); layers.at(-1).busy = true;
}
function ctRoomMenu(r) {
  if (r.kind === 'dm') return ctPersonPage(ctOthers(r)[0]?.id); CT.form.title = r.name; const rename = () => { if (CT.form.title.trim() && CT.form.title !== r.name) { ctRun('rename_group', { r: r.id, title: CT.form.title }); toast('Group renamed'); } };
  push(() => { r = ctRoom(r.id) || r; const mine = r.owner === ctMe().id;
    return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, r.name), ctField('title', 'Name', { maxLength: 40 }), h('div', { className: 'row' }, item('save', 'Rename', rename, 'go'), item('add', 'Add people', () => ctPickPeople('Add people', r.people, ids => ctRun('add_people', { r: r.id, people: ids }))), item('leave', 'Leave group', () => ctAsk(`Leave ${r.name}?`, 'You won\'t see its messages anymore unless someone adds you again.', 'Leave', () => { while (layers.length && layers.at(-1).render !== ctMain) layers.pop().close?.(); drawLayer(); ctRun('leave_group', { r: r.id, p: ctMe().id }); }))),
      h('h3', {}, `People (${r.people.length})`), h('div', { className: 'friends' }, r.people.map(ctPerson).map(p => item('m-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, p.id === r.owner ? 'Owner' : '@' + p.username))], () => p.id === ctMe().id ? null : sheet(p.name, () => [item('o-see', 'View profile', does(() => ctPersonPage(p.id))), mine ? item('o-out', 'Take out of the group', does(() => ctRun('leave_group', { r: r.id, p: p.id }))) : null].filter(Boolean), 'o-see'), 'friend'))))); }, 'save'); Object.assign(layers.at(-1), { ct: true, enter: rename });
}

// ---------- a chat: strips of paper with writing and drawings, newest at the bottom ----------
function ctOpenRoom(id) {
  const top = layers.findIndex(l => l.ctRoom); if (top >= 0) { if (layers[top].ctRoom === id && top === layers.length - 1) return; while (layers.length > top) layers.pop().close?.(); }
  CT.room = id; CT.pad = ctPad(id); ct('at', { room: id }); ct('history', { room: id }); ctRun('read_room', { r: id }); const r = ctRoom(id); if (r) r.unread = 0;
  ctOthers(r).filter(p => p.online).forEach(p => ctSignal(p.id, id, { k: 'who' }));
  push(ctRoomView, 'write'); Object.assign(layers.at(-1), { busy: true, page: true, ctRoom: id, enter: ctSay, close: () => { CT.room = ''; CT.pad = null; ct('at', { room: '' }); ct('open'); } }); ctDrawLog(true);
}
function ctRoomView() {
  const r = ctRoom(CT.room), id = CT.room; CT.pad.el.querySelectorAll('[data-k]').forEach(e => e.dataset.f = ''); setTimeout(() => ctDrawLog()); // the pad is kept, with whatever is on it
  return h('section', { className: 'shop ct ct-chat' }, h('div', { className: 'shead' }, h('div', { className: 'ct-title' }, r?.kind === 'dm' ? ctFace(ctOthers(r)[0] || {}) : h('span', { className: 'sbag bubble' }), h('h2', {}, ctTitle(r))),
    h('div', { className: 'ct-acts' }, CC?.room === id ? item('c-back', 'Return to call', ctCallPage, 'go') : CT.calls[id]?.size ? item('c-join', 'Join call', () => ctCall(id, false), 'go') : [item('c-call', 'Call', () => ctCall(id, false)), item('c-video', 'Video', () => ctCall(id, true))], item('c-play', 'Play together', () => ctPlay(id)), item('c-info', r?.kind === 'dm' ? 'Profile' : 'Group', () => ctRoomMenu(ctRoom(id))))),
    h('div', { className: 'ct-log' }, ctLogItems()), CT.pad.el);
}
const ctTime = s => { const d = new Date(s), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t; };
function ctMedia(m) {
  const pic = m.file_type?.startsWith('image'), note = t => h('p', { className: 'ct-gone' }, t), what = pic ? 'picture' : 'video';
  if (m.sending) return note(`Sending ${m.sending}…`);
  switch (m.local) {
    case 'here': return h('button', { className: 'item ct-media', tabIndex: -1, ariaLabel: `Open ${what}`, data: { f: '', k: 'm-' + m.id }, onclick: () => ctView(m) }, h('img', { src: `/chatii/${m.file_type === 'image/gif' ? 'file' : 'small'}/${m.id}`, alt: '', draggable: false, onload: () => ctStick(), onerror: e => e.target.remove() }), pic ? null : h('span', { className: 'ct-playmark' }));
    case 'removed': return note('Content removed'); case 'coming': return note(`Getting the ${what}…`); case 'away': return note(`This ${what} isn't on this computer`); case 'odd': return note('This file isn\'t a picture or video');
    case 'once': return item('m-' + m.id, 'View once', () => { if (!CT.looking) { CT.looking = m.id; ct('look', { id: m.id, file: m.file }); } }, 'go'); case 'sent': return note('View-once picture sent'); case 'seen': return note('View-once picture opened'); case 'opened': return note('You opened this view-once picture');
  }
}
function ctStrip(m) {
  const p = ctPerson(m.sender), mine = m.sender === ctMe().id;
  return h('div', { className: 'ct-strip' + (mine ? ' mine' : '') + (m.waiting || m.sending ? ' waiting' : '') + (m.drawing ? ' drawn' : ''), style: `--hue:${ctHue(m.sender)}`, data: { id: m.id } }, h('span', { className: 'ct-tab' }, p.name), h('div', { className: 'ct-paper' }, m.drawing ? h('img', { className: 'ct-ink', src: 'data:image/png;base64,' + m.drawing, alt: 'Drawing', draggable: false }) : null, m.body ? h('p', { className: /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,12}$/u.test(m.body) && /\p{Extended_Pictographic}/u.test(m.body) ? 'ct-emo' : '' }, m.body) : null, m.file || m.sending ? ctMedia(m) : null),
    m.failed ? item('t-' + m.id, 'Not sent. Try again', () => ctResend(m), 'ct-again') : h('small', {}, m.waiting || m.sending ? '' : ctTime(m.sent)));
}
let ctDown = true; const ctStick = () => { const b = $('#overlay .ct-log'); if (b && ctDown) b.scrollTop = b.scrollHeight; };
const ctLogItems = () => { const l = CT.log[CT.room]; return l ? l.length ? [CT.more[CT.room] ? item('older', 'Show older messages', () => ct('history', { room: CT.room, before: l[0].sent })) : null, ...l.map(ctStrip)].filter(Boolean) : [h('p', { className: 'swait' }, 'Nothing here yet. Write or draw something!')] : [h('p', { className: 'swait' }, 'Getting messages…')]; };
function ctDrawLog(jump) {
  const b = $('#overlay .ct-log'); if (!b || !CT.room) return; const f = focused()?.dataset.k; if (jump) ctDown = true; const from = b.scrollHeight - b.scrollTop;
  b.replaceChildren(...ctLogItems()); if (!ctTop('ctRoom')) b.querySelectorAll('[data-f]').forEach(e => e.removeAttribute('data-f'));
  if (ctDown) ctStick(); else b.scrollTop = b.scrollHeight - from; b.onscroll = () => { ctDown = b.scrollHeight - b.scrollTop - b.clientHeight < 50; }; const again = f && [...b.querySelectorAll('[data-k]')].find(e => e.dataset.k === f); if (again) again.classList.add('focus');
}
function ctPut(m) {
  const l = CT.log[m.room]; if (!l) return; const i = l.findIndex(x => x.id === m.id); if (i >= 0) l[i] = m; else l.push(m); l.sort((a, b) => (a.waiting || a.sending || a.failed ? '9' : a.sent).localeCompare(b.waiting || b.sending || b.failed ? '9' : b.sent)); if (m.room === CT.room) ctDrawLog(m.sender === ctMe().id && i < 0);
}
function ctView(m) {
  const src = '/chatii/file/' + m.id;
  push(() => h('section', { className: 'viewer ct-view' }, m.file_type.startsWith('video') ? h('video', { src, controls: true, autoplay: true }) : h('img', { src, alt: '', draggable: false }), h('div', { className: 'scroll vbar' }, h('div', { className: 'row' }, item('v-back', 'Back', () => back())))), 'v-back'); layers.at(-1).busy = true;
}
function ctOnce(m) {
  CT.looking = ''; if (m.gone) return toast('That picture isn\'t there anymore', true); const id = m.id;
  push(() => h('section', { className: 'viewer ct-view' }, h('img', { src: '/chatii/once/' + id, alt: '', draggable: false }), h('div', { className: 'scroll vbar' }, h('div', { className: 'row' }, item('v-back', 'Done', () => back())))), 'v-back'); Object.assign(layers.at(-1), { busy: true, close: () => { ct('looked'); setTimeout(ctDrawLog); } });
  for (const l of Object.values(CT.log)) for (const x of l) if (x.id === id) x.local = 'opened';
}

// ---------- the drawing pad ----------
const CT_INKS = ['#16202b', '#e0303c', '#f08a1c', '#2f9e44', '#1c7ed6', '#9c36b5'], CT_W = 840, CT_H = 225;
const CT_ICON = { pen: 'M4 20l1-4.500L16.500 4a2 2 0 0 1 3 3L8 18.500zM14.500 6l3 3', rub: 'M8.500 19.500h11M4.500 14.500l8.500-9a1.500 1.500 0 0 1 2.200 0l4 4a1.500 1.500 0 0 1 0 2.200l-7.200 7.300H8.500l-4-3.500z', clear: 'M5 7h14M9.500 7V4.500h5V7M7 7l1 12.500h8L17 7', add: 'M12 5v14M5 12h14', send: 'M4 12l16-7.500-5 15.500-3.500-6z' };
function ctPad(room) {
  const c = h('canvas', { width: CT_W, height: CT_H }), g = c.getContext('2d'), P = { room, c, text: '', ink: CT_INKS[0], fat: false, rub: false, drawn: false }; g.lineCap = g.lineJoin = 'round';
  let at = null; const spot = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * CT_W / r.width, (e.clientY - r.top) * CT_H / r.height]; };
  const line = e => { const to = spot(e); g.globalCompositeOperation = P.rub ? 'destination-out' : 'source-over'; g.strokeStyle = P.ink; g.lineWidth = (P.fat ? 13 : 5) * (P.rub ? 2.4 : 1); g.beginPath(); g.moveTo(...at); g.lineTo(to[0] + .01, to[1]); g.stroke(); at = to; P.drawn = true; };
  c.onpointerdown = e => { if (e.button) return; c.setPointerCapture(e.pointerId); at = spot(e); line(e); }; c.onpointermove = e => { if (at) for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) line(x); }; c.onpointerup = c.onpointercancel = () => at = null;
  P.clear = () => { g.clearRect(0, 0, CT_W, CT_H); P.drawn = false; }; P.input = h('input', { maxLength: 2000, placeholder: 'Write here, draw below', ariaLabel: 'Message', oninput: e => P.text = e.target.value });
  const tool = (k, label, icon, go, on) => h('button', { className: 'item ct-tool' + (on ? ' on' : ''), tabIndex: -1, title: label, ariaLabel: label, data: { f: '', k }, onclick: () => { Sound.play('ok'); go(); paint(); } }, icon), tools = h('div', { className: 'ct-tools' }), icon = k => svg(CT_ICON[k]);
  const paint = () => { const f = focused()?.dataset.k; tools.replaceChildren(tool('w-pen', 'Pen', icon('pen'), () => P.rub = false, !P.rub), tool('w-rub', 'Eraser', icon('rub'), () => P.rub = true, P.rub), tool('w-thin', 'Thin line', h('i', { className: 'ct-thin' }), () => P.fat = false, !P.fat), tool('w-fat', 'Thick line', h('i', { className: 'ct-fat' }), () => P.fat = true, P.fat),
    ...CT_INKS.map((k, i) => tool('w-ink' + i, ['Black', 'Red', 'Orange', 'Green', 'Blue', 'Purple'][i], h('i', { className: 'ct-dot', style: `background:${k}` }), () => { P.ink = k; P.rub = false; }, P.ink === k && !P.rub)), tool('w-clear', 'Clear the drawing', icon('clear'), P.clear)); const e = tools.querySelector(`[data-k="${f}"]`); if (e) e.classList.add('focus'); };
  paint(); P.el = h('div', { className: 'ct-pad' }, tools, h('div', { className: 'ct-strip mine', style: `--hue:${ctHue(ctMe().id)}` }, h('span', { className: 'ct-tab' }, ctMe().name), h('div', { className: 'ct-paper' }, c, h('span', { className: 'item box', data: { f: '', k: 'write' } }, P.input))),
    h('div', { className: 'ct-side' }, item('emoji', '😊', ctEmoji, 'ct-tool'), h('button', { className: 'item ct-tool', tabIndex: -1, title: 'Add a picture, video or GIF', ariaLabel: 'Add a picture, video or GIF', data: { f: '', k: 'attach' }, onclick: () => ctAttach(room) }, icon('add')), item('sendit', 'Send', ctSay, 'go')));
  return P;
}
function ctInk(P) {
  if (!P.drawn) return ''; const data = P.c.getContext('2d').getImageData(0, 0, CT_W, CT_H).data; let any = false; for (let i = 3; i < data.length; i += 4) if (data[i]) { any = true; break; } if (!any) return '';
  for (const s of [1, .66, .45]) { let c = P.c; if (s < 1) { c = h('canvas', { width: CT_W * s, height: CT_H * s }); c.getContext('2d').drawImage(P.c, 0, 0, c.width, c.height); } const t = c.toDataURL('image/png').split(',')[1]; if (t.length <= 118000) return t; } return null;
}
function ctSay() {
  const P = CT.pad; if (!P) return; const text = P.text.trim(), drawing = ctInk(P); if (drawing === null) return toast('That drawing has too much in it to send. Try a simpler one', true); if (!text && !drawing) return;
  const m = { id: crypto.randomUUID(), room: P.room, sender: ctMe().id, body: text, drawing: drawing || null, sent: new Date().toISOString(), waiting: true }; ctPut(m); ctDown = true; ctDrawLog(true); ct('say', { id: m.id, room: m.room, text, drawing }); Sound.play('ok'); P.text = P.input.value = ''; P.clear();
}
function ctResend(m) { m.failed = false; m.waiting = true; ctDrawLog(); ct('say', { id: m.id, room: m.room, text: m.body, drawing: m.drawing || '' }); }
const CT_EMOJI = [...'😀😂🤣😊😍😘😎🤩🥳😜🤔🙄😴😭😢😡😱🥺😅😇🤯🫡🤗😈👋👍👎👏🙌🙏💪👀🔥✨🎉🎮🕹️🎨🎵❤️🧡💛💚💙💜💔💯⭐🌈🌙☀️🍕🍔🍟🍩🍿☕🐶🐱🐸🐧🐙🦊👻🤖💀🏆🚀'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)].map(x => x[0]);
function ctEmoji() { const P = CT.pad; push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('div', { className: 'ct-emojis' }, CT_EMOJI.map((e, i) => item('e-' + i, e, () => { P.input.value = P.text += e; Sound.play('ok'); }))), h('div', { className: 'row' }, item('done', 'Done', () => back(), 'go')))), 'e-0'); layers.at(-1).busy = true; }
function ctAttach(room) { sheet('Add to the chat', () => [item('a-pic', 'Picture or video', does(() => ct('pick', { room }))), item('a-once', 'View-once picture', does(() => ct('pick', { room, once: true }))), item('a-gif', 'Search GIFs', does(() => ctGifs(room)))], 'a-pic'); }
function ctGifs(room) {
  let look = '', timer = 0; CT.gifs = null; const go = () => { clearTimeout(timer); CT.gifs = null; paint(); ct('gifs', { find: look.trim() }); }, paint = () => { const b = $('#overlay .ct-gifs'); if (b) b.replaceChildren(...cards()); };
  const cards = () => CT.gifs?.error ? [h('p', { className: 'swait' }, CT.gifs.error)] : !CT.gifs ? [h('p', { className: 'swait' }, 'Searching…')] : CT.gifs.list.length ? CT.gifs.list.map((g, i) => h('button', { className: 'item ct-gif', tabIndex: -1, ariaLabel: g.name || 'GIF', data: { f: '', k: 'gif-' + i }, onclick: () => { back(); ct('gif', { room, url: g.full }); } }, h('img', { src: g.small, alt: '', referrerPolicy: 'no-referrer', draggable: false }))) : [h('p', { className: 'swait' }, 'No GIFs found.')];
  push(() => h('section', { className: 'panel' }, h('div', { className: 'ct-find' }, h('span', { className: 'item box find', data: { f: '', k: 'find' } }, h('input', { value: look, maxLength: 50, placeholder: 'Search GIFs', ariaLabel: 'Search GIFs', oninput: e => { look = e.target.value; clearTimeout(timer); timer = setTimeout(go, 600); } })), h('small', {}, 'Powered by GIPHY')), h('div', { className: 'scroll ct-gifs' }, cards())), 'find'); Object.assign(layers.at(-1), { busy: true, gifs: paint, enter: go, close: () => clearTimeout(timer) }); go();
}

// ---------- what the server and Winii send ----------
function ctHear(m) {
  if (m.type === 'chatii') {
    const was = CT.signedIn; CT.busy = false; CT.signedIn = m.signedIn; if (m.home || !m.signedIn) CT.home = m.home || null; if (m.link != null) CT.link = m.link; if (!m.signedIn) { CT.log = {}; if (was) { ctHangUp(); ctStopRing(); } } else if (!was) CT.form = {};
    if (!m.signedIn && was) { const i = layers.findIndex(l => l.render === ctMain); if (i >= 0) { while (layers.length > i + 1) layers.pop().close?.(); drawLayer(); } } if (CT.room && m.home && !ctRoom(CT.room) && ctTop('ctRoom')) back(); ctRedraw(); if (CC) ctPaintCall(); ctMenu();
  }
  if (m.type === 'ctCode') { CT.code = m.code; CT.form = {}; if (ctTop('ct')) { layers.at(-1).focus = 'copy'; document.activeElement?.blur?.(); drawLayer(); } }
  if (m.type === 'ctLink') { CT.link = m.on; if (m.on && CT.room) ct('history', { room: CT.room }); ctRedraw(); }
  if (m.type === 'ctFailed') {
    CT.busy = false; const l = Object.values(CT.log).flat().find(x => x.id === m.id && x.waiting); if (l) { l.waiting = false; l.failed = true; ctDrawLog(); } if (m.op === 'look') CT.looking = ''; if (m.op === 'face') ctTop('facing')?.();
    if (m.op === 'gifs') { CT.gifs = { error: m.text }; ctTop('gifs')?.(); return; } if (m.op === 'party-host' || m.op === 'party-join') ctPlayEnd(m.op === 'party-join'); if (!['signal', 'open', 'history', 'pipe', 'looked'].includes(m.op) && !(m.op === 'do' && ['extras', ''].includes(m.tag) && m.text.startsWith('Winii can\'t reach'))) toast(m.text, true); if (m.op === 'open' && !CT.home) { CT.link = false; CT.signedIn ??= true; } ctRedraw();
  }
  if (m.type === 'ctEdit' && !ctTop('facing')) ctEditFace(m);
  if (m.type === 'ctDid') {
    if (m.tag === 'blocked') toast('Blocked'); if (m.tag === 'face' && ctTop('facing')) { back(); toast('Saved'); }
    if (m.tag?.startsWith('report:')) { const id = m.tag.slice(7); if (ctTop('reporting') === id) back(); toast('Report sent. Thank you'); if (!ctBlocked(id)) ctAskBlock(id); }
    if (m.tag === 'asked') { toast(m.result === 'friends' ? 'You\'re friends now!' : m.result === 'already' ? 'You\'re already friends' : 'Friend request sent'); if (ctTop('adding')) back(); } if (m.tag === 'extras') { CT.owner = m.result?.owner; CT.gifReady = !!m.result?.gifs; ctRedraw(); } if (m.tag === 'gifkey') { CT.gifReady = true; if (ctTop('gifkey')) back(); toast('GIF search is on'); }
    if (['room', 'call', 'video', 'play'].includes(m.tag)) CT.then = [m.tag, m.result];
  }
  if (CT.then && ctRoom(CT.then[1])) { const [what, id] = CT.then; CT.then = null; if (what === 'room') { if (layers.at(-1)?.ct && layers.at(-1).render !== ctMain) layers.pop(); ctOpenRoom(id); } else if (what === 'play') ctPlay(id); else ctCall(id, what === 'video'); }
  if (m.type === 'ctHistory') {
    const old = CT.log[m.room] || [], ids = new Set(m.list.map(x => x.id)); CT.more[m.room] = m.more; CT.log[m.room] = m.before ? [...m.list, ...old.filter(x => !ids.has(x.id))] : [...m.list, ...old.filter(x => !ids.has(x.id) && (x.waiting || x.failed || x.sending || x.sent > (m.list.at(-1)?.sent || '')))]; if (m.room === CT.room) ctDrawLog(!m.before);
  }
  if (m.type === 'ctMessage') {
    const r = ctRoom(m.m.room), known = CT.log[m.m.room]?.some(x => x.id === m.m.id && !x.waiting && !x.sending); ctPut(m.m); if (r && (!r.last || r.last.sent <= m.m.sent)) { r.last = { body: m.m.body, drawing: !!m.m.drawing, file: m.m.file_type, once: m.m.once, sender: m.m.sender, sent: m.m.sent }; if (m.m.room !== CT.room && m.m.sender !== ctMe().id && !known) r.unread++; }
    if (m.m.room === CT.room && m.m.sender !== ctMe().id && !known) { ctRun('read_room', { r: CT.room }); if (active) Sound.play('note'); } ctRedraw();
  }
  if (m.type === 'ctSending') ctPut({ id: m.id, room: m.room, sender: ctMe().id, sent: new Date().toISOString(), sending: m.name });
  if (m.type === 'ctUnsent') for (const k in CT.log) { CT.log[k] = CT.log[k].filter(x => x.id !== m.id); if (k === CT.room) ctDrawLog(); }
  if (m.type === 'ctOnce') ctOnce(m);
  if (m.type === 'ctGifs') { CT.gifs = { list: m.list }; ctTop('gifs')?.(); }
  if (m.type === 'photos' && CT.room && ctTop('ctRoom')) ct('history', { room: CT.room });
  ctCallHear(m);
}
