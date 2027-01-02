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
const CT = { signedIn: null, link: false, home: null, log: {}, more: {}, calls: {}, room: '', pad: null, code: '', form: {}, tab: 'signin', busy: false, gifs: null, met: {}, typing: {}, past: false, jump: '', stars: null, posts: {}, comments: {} };
const ct = (op, data = {}) => send('chatii', { op, ...data }), ctRun = (name, args = {}, tag = '') => ct('do', { name, with: args, tag });
const ctHead = (title, ...more) => h('div', { className: 'shead' }, h('span', { className: 'sbag bubble' }), h('h2', {}, title), more);
const ctMe = () => CT.home?.me || {}, ctPeople = () => CT.home?.people || [], ctRooms = () => CT.home?.rooms || [], ctRoom = id => ctRooms().find(r => r.id === id);
const ctPerson = id => id === ctMe().id ? { ...ctMe(), online: true } : ctPeople().find(p => p.id === id) || CT.met[id] || { id, name: id ? 'Someone' : 'Deleted user', username: '' };
const ctOthers = r => (r?.people || []).filter(p => p !== ctMe().id).map(ctPerson), ctFriends = () => ctPeople().filter(p => p.friend === 'yes');
const ctTitle = r => !r ? 'Chat' : r.kind === 'dm' ? ctOthers(r)[0]?.name || 'Deleted user' : r.name;
// Everyone has their own color, made from their account so it's the same for all
const ctHue = id => [...(id || 'x')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 16 * 22.5;
// Invisible belongs to Chatii. Do Not Disturb is the same switch as the one in notifications
const ctMode = () => S.settings.ctInvisible ? 'invisible' : dnd() ? 'dnd' : 'online';
const ctState = p => ctDoing(p) + (p.online && p.words ? ' · ' + p.words : ''), ctDoing = p => !p.online ? 'Offline' : p.playing ? (p.dnd ? 'Do Not Disturb · ' : '') + 'Playing ' + p.playing : p.dnd ? 'Do Not Disturb' : 'Online';
function ctSetMode(k) { Sound.play('ok'); if (!!S.settings.ctInvisible !== (k === 'invisible')) setting('ctInvisible', S.settings.ctInvisible = k === 'invisible'); if (k !== 'invisible' && dnd() !== (k === 'dnd')) setting('dnd', S.settings.dnd = k === 'dnd'); drawLayer(); }
// Pictures that were GIFs are still until someone hovers over them: this layer on top only loads, and shows, then
const ctLive = path => /^[0-9a-f-]{36}\/[0-9a-f]{32}\.jpg$/.test(path || '') ? h('s', { className: 'ct-live', style: `--live:url("/chatii/live/${path}")` }) : null;
const ctFace = (p, cls = '') => h('span', { className: 'ct-face ' + cls, style: `--hue:${ctHue(p.id)}` }, p.picture ? h('img', { src: '/chatii/face/' + p.picture, alt: '', draggable: false }) : h('i', {}, (p.name || '?')[0].toUpperCase()), ctLive(p.picture), p.friend === 'yes' ? h('u', { className: 'dot ' + (!p.online ? 'offline' : p.dnd ? 'dnd' : 'online') }) : null);
const ctRoomFace = (r, cls = '') => r.kind === 'dm' ? ctFace(ctOthers(r)[0] || { name: '?' }, cls) : r.picture ? ctFace({ id: r.id, name: r.name, picture: r.picture }, cls) : h('span', { className: 'ct-stack' }, ctOthers(r).slice(0, 3).map(p => ctFace(p, 'mini')));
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
    h('div', { className: 'row ct-bar' }, item('top', [ctFace(ctMe()), h('span', { className: 'who' }, ctMe().name, h('small', {}, '@' + ctMe().username + (ctMode() === 'online' ? '' : ' · ' + STATUS[ctMode()])))], ctProfile, 'friend'), item('myposts', 'My posts', () => ctPersonPage(ctMe().id)), item('add', 'Add a friend', ctAdd), item('group', 'New group', () => ctPickPeople('New group', [], (ids, name) => ctRun('make_group', { title: name, people: ids }, 'room'), true))),
    CC ? h('div', { className: 'row' }, item('incall', 'Return to call', ctCallPage, 'go', ctTitle(ctRoom(CC.room)))) : null,
    asks.length ? [h('h3', {}, 'Friend requests'), asks.map(p => h('div', { className: 'row ct-ask' }, item('p-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, '@' + p.username))], () => ctPersonPage(p.id), 'friend'), item('y-' + p.id, 'Accept', () => ctRun('answer_friend', { p: p.id, ok: true }), 'go'), item('n-' + p.id, 'Decline', () => ctRun('answer_friend', { p: p.id, ok: false }))))] : null,
    h('h3', {}, 'Chats'), rooms.length ? h('div', { className: 'ct-rooms' }, rooms.map(ctRoomRow)) : h('p', { className: 'note' }, 'No chats yet. Choose a friend to start one.'),
    h('h3', {}, `Friends (${friends.length})`), friends.length ? h('div', { className: 'friends' }, friends.map(p => item('p-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, ctState(p)))], () => ctPersonPage(p.id), 'friend'))) : h('p', { className: 'note' }, 'Add friends by their username.'),
    asked.length ? [h('h3', {}, 'Waiting for an answer'), h('div', { className: 'friends' }, asked.map(p => item('w-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, '@' + p.username))], () => ctAsk(`Take back your request to ${p.name}?`, 'You can always send another one.', 'Take it back', () => ctRun('answer_friend', { p: p.id, ok: false })), 'friend')))] : null));
}
const ctWords = l => !l ? 'Say something' : l.body || (l.drawing ? 'Drawing' : l.once ? 'View-once picture' : l.file?.startsWith('audio') ? 'Voice message' : l.file?.startsWith('video') ? 'Video' : l.file?.startsWith('image') ? 'Picture' : 'File');
function ctRoomRow(r) {
  const who = r.last && r.kind === 'group' ? (r.last.sender === ctMe().id ? 'You: ' : ctPerson(r.last.sender).name + ': ') : '';
  return item('r-' + r.id, [ctRoomFace(r), h('span', { className: 'who' }, ctTitle(r) + (r.muted ? ' · Muted' : ''), h('small', {}, who + ctWords(r.last))), CT.calls[r.id]?.size ? h('em', {}, 'In a call') : null, r.unread ? h('b', { className: 'ct-new' }, r.unread > 99 ? '99+' : r.unread) : null], () => ctOpenRoom(r.id), 'friend ct-room' + (r.unread ? ' unread' : ''));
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
  push(() => { const me = id === ctMe().id, p = ctBlocked(id) ? { ...ctPerson(id), ...ctBlocked(id) } : ctPerson(id), yes = p.friend === 'yes', dm = ctRooms().find(r => r.kind === 'dm' && r.people.includes(id));
    return h('section', { className: 'panel ct-card' }, h('div', { className: 'ct-banner', style: `--hue:${ctHue(id)}` }, p.banner ? h('img', { src: '/chatii/face/' + p.banner, alt: '', draggable: false }) : null, ctLive(p.banner)), h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace(p, 'big'), h('div', {}, h('h2', {}, p.name), h('p', { className: 'note' }, '@' + p.username + (yes ? ' · ' + ctState(p) : '')))),
      me ? h('div', { className: 'row' }, item('chat', 'New post', ctNewPost, 'go')) : h('div', { className: 'row' }, ctBlocked(id) ? item('chat', 'Unblock', () => ctRun('unblock_person', { p: id })) : yes ? [item('chat', 'Chat', () => ctRun('open_dm', { p: id }, 'room'), 'go'), item('call', 'Call', () => ctRun('open_dm', { p: id }, 'call')), item('video', 'Video call', () => ctRun('open_dm', { p: id }, 'video')), item('play', 'Play together', () => ctRun('open_dm', { p: id }, 'play')), dm ? ctMuteItem(dm) : null, item('rm', 'Remove friend', () => ctAsk(`Remove ${p.name}?`, 'You won\'t be able to chat or call until you\'re friends again. Your old messages stay.', 'Remove', () => { back(); ctRun('answer_friend', { p: id, ok: false }); }))]
        : p.friend === 'asks' ? item('yes', 'Accept friend request', () => ctRun('answer_friend', { p: id, ok: true }), 'go') : p.friend === 'asked' ? item('w', 'Request sent', () => { }) : item('add', 'Add friend', () => ctRun('ask_friend', { who: p.username }, 'asked'), 'go')),
      me ? null : h('div', { className: 'row' }, ctBlocked(id) ? null : item('block', 'Block', () => ctAskBlock(id)), item('report', 'Report', () => ctReport(id))), me || yes ? ctPostList(id) : null)); }, 'chat'); layers.at(-1).ct = true; if (id === ctMe().id || ctPerson(id).friend === 'yes') ctRun('posts', { p: id }, 'posts:' + id);
}
const ctMuteItem = r => item('mute', r.muted ? 'Unmute' : 'Mute', () => { ctRun('mute_room', { r: r.id, on_in: !r.muted }); toast(r.muted ? 'Notifications are back on' : 'You won\'t get notifications for its messages. Calls still ring'); });
const ctBlocked = id => (CT.home?.blocked || []).find(p => p.id === id);
const ctAskBlock = id => ctAsk(`Block ${ctPerson(id).name}?`, 'They can\'t send you friend requests, messages or calls, and won\'t be told. You\'ll stop being friends. You can unblock them in your profile.', 'Block', () => ctRun('block_person', { p: id }, 'blocked'));
function ctReport(id) {
  const name = (ctBlocked(id) || ctPerson(id)).name; let why = ''; CT.form.note = ''; const go = () => why ? ctRun('report_person', { p: id, why, more: CT.form.note }, 'report:' + id) : toast('Choose a reason first', true);
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Report ${name}`), h('p', { className: 'note' }, 'The last 10 messages they sent you and their newest posts and comments go with the report, so it can be looked into. They won\'t be told.'), h('div', { className: 'row' }, ['Spam or a bot', 'Harassment', 'Inappropriate content', 'Something else'].map((t, i) => item('why-' + i, t, () => { why = t; Sound.play('ok'); drawLayer(); }, why === t ? 'on' : ''))),
    ctField('note', 'Anything to add?', { maxLength: 500, spellcheck: true }), h('div', { className: 'row' }, item('no', 'Cancel', () => back()), item('send', 'Send report', go, 'go')))), 'why-0'); Object.assign(layers.at(-1), { busy: true, reporting: id });
}
function ctBlockList() {
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Blocked people'), CT.home?.blocked?.length ? CT.home.blocked.map(p => h('div', { className: 'row ct-ask' }, ctFace(p), h('b', {}, p.name), h('small', {}, '@' + p.username), item('u-' + p.id, 'Unblock', () => ctRun('unblock_person', { p: p.id })))) : h('p', { className: 'note' }, 'You haven\'t blocked anyone.'), h('div', { className: 'row' }, item('done', 'Done', () => back(), 'go')))), 'done'); layers.at(-1).ct = true;
}
function ctProfile() {
  CT.form.me = ctMe().name; CT.form.words = ctMe().words || ''; const say = () => { if (CT.form.words.trim() !== (ctMe().words || '')) ctRun('set_words', { words_in: CT.form.words }, 'words'); }, save = () => { if (document.activeElement === $('#overlay [data-k=f-words] input')) return say(); if (CT.form.me.trim() && CT.form.me !== ctMe().name) ct('profile', { name: CT.form.me }); };
  const choose = (k, name) => item('ch-' + k, name, () => { Sound.play('ok'); const now = { seen: ctMe().seen !== false, typing: ctMe().typing !== false }; now[k] = !now[k]; ctRun('set_choices', { seen_in: now.seen, typing_in: now.typing }); }, ctMe()[k] === false ? '' : 'on', ctMe()[k] === false ? 'Off' : 'On');
  push(() => { const me = ctMe();
    return h('section', { className: 'panel ct-card' }, h('div', { className: 'ct-banner', style: `--hue:${ctHue(me.id)}` }, me.banner ? h('img', { src: '/chatii/face/' + me.banner, alt: '', draggable: false }) : null, ctLive(me.banner)), h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace(me, 'big'), h('div', {}, h('h2', {}, me.name), h('p', { className: 'note' }, '@' + me.username))),
      ctField('me', 'Name', { maxLength: 30 }), h('div', { className: 'row' }, item('save', 'Save name', save, 'go')),
      h('h3', {}, 'Your status'), h('div', { className: 'row' }, ['online', 'dnd', 'invisible'].map(k => item('s-' + k, [h('u', { className: 'dot ' + k }), STATUS[k]], () => ctSetMode(k), ctMode() === k ? 'on' : ''))), h('p', { className: 'note' }, { online: 'Friends can see that you\'re online and what you\'re playing.', dnd: 'Notifications don\'t pop up and calls don\'t ring. Friends can see that it\'s on and what you\'re playing.', invisible: 'Friends see you as offline, and can\'t see what you\'re playing.' }[ctMode()]),
      ctField('words', 'Say what you\'re up to', { maxLength: 60, placeholder: 'Looking for someone to play with', spellcheck: true }), h('div', { className: 'row' }, item('saywords', 'Save', say, 'go')), h('p', { className: 'note' }, 'Friends see this while you\'re online.'),
      h('h3', {}, 'In chats'), h('div', { className: 'row' }, choose('seen', 'Seen'), choose('typing', 'Typing')), h('p', { className: 'note' }, 'Turn one off and friends can\'t see it from you, and you can\'t see it from them.'), h('h3', {}, 'Picture and banner'),
      h('div', { className: 'row' }, item('pic', 'Change picture', () => ctFaceFrom('picture')), me.picture ? [item('edpic', 'Edit picture', () => ct('face', { kind: 'picture', edit: true })), item('nopic', 'Remove picture', () => ct('face', { kind: 'picture', clear: true }))] : null),
      h('div', { className: 'row' }, item('ban', 'Change banner', () => ctFaceFrom('banner')), item('plain', 'Plain color banner', () => ctPlain()), me.banner ? [item('edban', 'Edit banner', () => ct('face', { kind: 'banner', edit: true })), item('noban', 'Remove banner', () => ct('face', { kind: 'banner', clear: true }))] : null),
      CT.owner ? h('div', { className: 'row' }, item('gifkey', 'GIF search', ctGifKey, '', CT.gifReady ? 'On' : 'Not set up')) : null,
      h('h3', {}, 'Account'), h('div', { className: 'row' }, item('newpass', 'Reset password', ctPassword), item('others', 'Sign out other devices', () => ctAsk('Sign out your other devices?', 'You stay signed in here. Anywhere else you use Chatii is signed out within about a minute, or when it\'s next opened.', 'Sign them out', () => ct('others')))),
      h('div', { className: 'row' }, item('blocked', 'Blocked people', ctBlockList), item('out', 'Sign out', () => ctAsk('Sign out of Chatii?', 'You\'ll need your username and password to sign in again.', 'Sign out', () => { ctHangUp(); layers.pop(); ct('signout'); })), item('forget', 'Delete account', ctForget)))); }, 'save'); Object.assign(layers.at(-1), { ct: true, enter: save }); ctRun('extras', {}, 'extras');
}
// Pictures can come from this PC or from Winii's own gallery
const ctFrom = (pc, gallery, many, fits) => sheet('Choose from', () => [item('cs-pc', 'This PC', does(pc)), item('cs-gal', 'Winii gallery', does(() => fromGallery(many, gallery, fits)))], 'cs-pc'), ctStill = p => !p.video;
const ctFaceFrom = (kind, room) => ctFrom(() => ct('face', { kind, room }), l => ct('face', { kind, room, file: l[0] }), false, ctStill);
function ctPassword() {
  const f = CT.form; f.key = f.fresh = f.fresh2 = ''; const go = () => { if (CT.busy) return; if (!f.key.trim() || !f.fresh) return toast('Type your recovery code and a new password first', true); if (f.fresh.length < 8) return toast('Passwords need at least 8 characters', true); if (f.fresh !== f.fresh2) return toast('Those two passwords don\'t match', true); CT.busy = true; ct('password', { code: f.key, password: f.fresh }); drawLayer(); };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Reset password'), h('p', { className: 'note' }, 'Use the recovery code you saved. You\'ll get a new one, stay signed in here, and be signed out everywhere else.'), ctField('key', 'Recovery code'), ctField('fresh', 'New password', { type: 'password', placeholder: 'At least 8 characters' }), ctField('fresh2', 'New password again', { type: 'password' }),
    h('div', { className: 'row' }, item('yes', CT.busy ? 'One moment…' : 'Reset password', go, 'go'), item('no', 'Cancel', () => back())))), 'f-key'); Object.assign(layers.at(-1), { busy: true, enter: go, close: () => { f.key = f.fresh = f.fresh2 = ''; } });
}
function ctForget() {
  CT.form.gone = ''; const go = () => { if (CT.busy) return; if (!CT.form.gone) return toast('Type your password first', true); CT.busy = true; ctHangUp(); ct('forget', { password: CT.form.gone }); drawLayer(); };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Delete your account?'), h('p', { className: 'note' }, 'Your profile, friends, posts, likes and comments are deleted for good. Messages you sent stay in those chats as "Deleted user". There\'s no way to undo this.'), ctField('gone', 'Your password', { type: 'password' }), h('div', { className: 'row' }, item('no', 'Cancel', () => back()), item('yes', CT.busy ? 'Deleting…' : 'Delete my account', go)))), 'no'); layers.at(-1).busy = true;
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
    return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace({ id: r.id, name: r.name, picture: r.picture }, 'big'), h('h2', {}, r.name)), ctField('title', 'Group name', { maxLength: 40 }), h('div', { className: 'row' }, item('save', 'Rename', rename, 'go'), item('gpic', 'Change picture', () => ctFaceFrom('group', r.id)), r.picture ? [item('edgpic', 'Edit picture', () => ct('face', { kind: 'group', room: r.id, edit: true })), item('nogpic', 'Remove picture', () => ct('face', { kind: 'group', room: r.id, clear: true }))] : null, ctMuteItem(r), item('add', 'Add people', () => ctPickPeople('Add people', r.people, ids => ctRun('add_people', { r: r.id, people: ids }))), item('leave', 'Leave group', () => ctAsk(`Leave ${r.name}?`, 'You won\'t see its messages anymore unless someone adds you again.', 'Leave', () => { while (layers.length && layers.at(-1).render !== ctMain) layers.pop().close?.(); drawLayer(); ctRun('leave_group', { r: r.id, p: ctMe().id }); }))),
      h('h3', {}, `People (${r.people.length})`), h('div', { className: 'friends' }, r.people.map(ctPerson).map(p => item('m-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name, h('small', {}, p.id === r.owner ? 'Owner' : '@' + p.username))], () => p.id === ctMe().id ? null : sheet(p.name, () => [item('o-see', 'View profile', does(() => ctPersonPage(p.id))), mine ? item('o-out', 'Take out of the group', does(() => ctRun('leave_group', { r: r.id, p: p.id }))) : null].filter(Boolean), 'o-see'), 'friend'))))); }, 'save'); Object.assign(layers.at(-1), { ct: true, enter: rename });
}

// ---------- a chat: strips of paper with writing and drawings, newest at the bottom ----------
function ctOpenRoom(id) {
  const top = layers.findIndex(l => l.ctRoom); if (top >= 0) { if (layers[top].ctRoom === id && top === layers.length - 1) return; while (layers.length > top) layers.pop().close?.(); }
  CT.room = id; CT.past = false; CT.pad = ctPad(id); ct('at', { room: id }); ct('history', { room: id }); ctRun('read_room', { r: id }); const r = ctRoom(id); if (r) r.unread = 0;
  ctOthers(r).filter(p => p.online).forEach(p => ctSignal(p.id, id, { k: 'who' }));
  push(ctRoomView, 'write'); Object.assign(layers.at(-1), { busy: true, page: true, ctRoom: id, enter: ctSay, grab: dir => CT.pad.grab(dir), goBack: () => CT.pad.letGo(), extra: () => ctMsgMenu(focused()?.closest('.ct-strip')?.dataset.id), context: e => { const s = e.target.closest?.('.ct-log .ct-strip'); if (!s) return false; ctMsgMenu(s.dataset.id); return true; }, close: () => { CT.room = ''; CT.pad = null; ct('at', { room: '' }); ct('open'); } }); ctDrawLog(true);
}
function ctRoomView() {
  const r = ctRoom(CT.room), id = CT.room; CT.pad.el.querySelectorAll('[data-k]').forEach(e => e.dataset.f = ''); setTimeout(() => ctDrawLog()); // the pad is kept, with whatever is on it
  return h('section', { className: 'shop ct ct-chat' }, h('div', { className: 'shead' }, h('div', { className: 'ct-title' }, r ? ctRoomFace(r) : null, h('h2', {}, ctTitle(r))),
    h('div', { className: 'ct-acts' }, CC?.room === id ? item('c-back', 'Return to call', ctCallPage, 'go') : CT.calls[id]?.size ? item('c-join', 'Join call', () => ctCall(id, false), 'go') : [item('c-call', 'Call', () => ctCall(id, false)), item('c-video', 'Video', () => ctCall(id, true))], item('c-play', 'Play together', () => ctPlay(id)), ctIcon('c-find', 'Search this chat', 'find', () => ctFind(id)), ctIcon('c-pins', 'Pinned messages', 'pin', () => ctPins(id)), item('c-info', r?.kind === 'dm' ? 'Profile' : 'Group', () => ctRoomMenu(ctRoom(id))))),
    h('div', { className: 'ct-log' }, ctLogItems()), h('div', { className: 'ct-typing' }, ctTypers()), CT.pad.el);
}
const ctTime = s => { const d = new Date(s), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t; };
function ctMedia(m) {
  const pic = m.file_type?.startsWith('image'), size = b => b >= 1e6 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB', note = t => h('p', { className: 'ct-gone' }, t), what = pic ? 'picture' : m.file_type?.startsWith('audio') ? 'voice message' : m.file_type?.startsWith('video') ? 'video' : 'file';
  if (m.sending) return note(`Sending ${m.sending}…`);
  if (what === 'voice message' && m.local === 'here') return ctVoice(m);
  if (what === 'file') { const name = h('b', {}, m.file_name), info = h('small', {}, size(m.file_size)); return h('div', { className: 'ct-file' }, svg(CT_ICON.file), h('span', { className: 'who' }, name, info), m.local === 'file' ? item('m-' + m.id, CT.saving === m.id ? 'Saving…' : 'Save', () => { if (CT.saving) return; CT.saving = m.id; ctDrawLog(); ct('save-file', { id: m.id, room: m.room, file: m.file, name: m.file_name }); }, 'go') : m.local === 'saved' ? item('m-' + m.id, 'Show in folder', () => ct('show-file', { id: m.id })) : m.local === 'away' ? h('small', {}, 'Not on Chatii anymore') : null); }
  switch (m.local) {
    case 'here': if (['image/gif', 'image/webp'].includes(m.file_type)) return ctGifMsg(m); return h('button', { className: 'item ct-media', tabIndex: -1, ariaLabel: `Open ${what}`, data: { f: '', k: 'm-' + m.id }, onclick: () => ctView(m) }, h('img', { src: `/chatii/${m.file_type === 'image/gif' ? 'file' : 'small'}/${m.id}`, alt: '', draggable: false, onload: () => ctStick(), onerror: e => e.target.remove() }), pic ? null : h('span', { className: 'ct-playmark' }));
    case 'removed': return note('Content removed'); case 'coming': return note(`Getting the ${what}…`); case 'away': return note(`This ${what} isn't on this computer`); case 'odd': return note(`This isn\'t really a ${what}`);
    case 'once': return item('m-' + m.id, 'View once', () => { if (!CT.looking) { CT.looking = m.id; ct('look', { id: m.id, file: m.file }); } }, 'go'); case 'sent': return note('View-once picture sent'); case 'seen': return note('View-once picture opened'); case 'opened': return note('You opened this view-once picture');
  }
}
// A GIF someone sent, with the same buttons as the ones in the GIF search
const ctQuick = (label, icon, solid, go) => h('button', { className: 'quick' + (solid ? ' lit' : ''), tabIndex: -1, title: label, ariaLabel: label, onclick: e => { e.stopPropagation(); go(); } }, svg(CT_ICON[icon], solid));
const ctStarred = id => CT.starOf?.[id], ctStarMsg = id => { const s = ctStarred(id); Sound.play('fav'); if (s) ct('unstar', { star: s }); else ct('star', { id }); };
function ctGifMsg(m) {
  if (!(CT.starAsked ||= new Set()).has(m.id)) { CT.starAsked.add(m.id); ct('starred', { id: m.id }); } const star = ctStarred(m.id);
  return h('div', { className: 'item ct-media ct-moves', role: 'button', ariaLabel: 'Open GIF', data: { f: '', k: 'm-' + m.id }, onclick: () => ctView(m) }, h('img', { src: '/chatii/file/' + m.id, alt: '', draggable: false, onload: () => ctStick(), onerror: e => e.target.remove() }), h('span', { className: 'quicks' }, ctQuick(star ? 'Remove the star' : 'Star it for later', 'star', !!star, () => ctStarMsg(m.id)), ctQuick('Save to your gallery', 'save', false, () => ct('keep', { id: m.id }))));
}
// A message with a drawing is a strip of paper. Any other is a face, a name and the words, and ones sent close together share the face
function ctStrip(m, before) {
  const p = ctPerson(m.sender), mine = m.sender === ctMe().id, sent = !m.waiting && !m.sending && !m.failed, own = m.game && S.games.find(g => g.installed && !g.hidden && plain(g.name) === plain(m.game)), time = m.waiting || m.sending ? '' : ctTime(m.sent);
  const count = new Map(); for (const r of m.reactions || []) count.set(r.emoji, [...(count.get(r.emoji) || []), r.person]);
  const quote = m.quote ? h('button', { className: 'ct-quote', tabIndex: -1, onclick: () => ctJump(m.quote.id, m.quote.sent) }, '↩ ', h('b', {}, ctPerson(m.quote.sender).name + ': '), ctWords(m.quote)) : null, pin = m.pinned ? svg(CT_ICON.pin) : null;
  const more = sent ? h('button', { className: 'item ct-more', tabIndex: -1, ariaLabel: 'Message options', title: 'Message options', data: { f: '', k: 's-' + m.id }, onclick: () => ctMsgMenu(m.id) }, svg(CT_ICON.more)) : null;
  const words = [m.body ? h('p', { className: /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,12}$/u.test(m.body) && /\p{Extended_Pictographic}/u.test(m.body) ? 'ct-emo' : '' }, m.body) : null, m.file || m.sending ? ctMedia(m) : null, own ? item('m-' + m.id, 'Open ' + own.name, () => launch(own), 'go') : null];
  const again = m.failed ? item('t-' + m.id, 'Not sent. Try again', () => ctResend(m), 'ct-again') : null, reacts = count.size ? h('div', { className: 'ct-reacts' }, [...count].map(([e, l], i) => h('button', { className: 'item' + (l.includes(ctMe().id) ? ' on' : ''), tabIndex: -1, title: l.map(x => ctPerson(x).name).join(', '), data: { f: '', k: `e${i}-${m.id}` }, onclick: () => ctReact(m.id, e) }, e, h('b', {}, l.length)))) : null;
  const look = (cls, ...inside) => h('div', { className: 'ct-strip ' + cls + (mine ? ' mine' : '') + (m.waiting || m.sending ? ' waiting' : ''), style: `--hue:${ctHue(m.sender)}`, data: { id: m.id } }, ...inside);
  if (m.drawing) return look('drawn', h('span', { className: 'ct-tab' }, p.name), h('div', { className: 'ct-line' }, quote || h('i'), pin, more), h('div', { className: 'ct-paper' + (m.edited ? ' edited' : '') }, h('img', { className: 'ct-ink', src: 'data:image/png;base64,' + m.drawing, alt: 'Drawing', draggable: false }), words), again || h('small', {}, time && (m.edited ? 'Edited · ' : '') + time), reacts);
  const joined = before && !before.drawing && !quote && before.sender === m.sender && new Date(m.sent) - new Date(before.sent) < 420000;
  return look('said' + (joined ? ' joined' : ''), joined ? h('span', { className: 'ct-at' }, time && new Date(m.sent).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : ctFace({ ...p, friend: '' }),
    h('div', { className: 'ct-body' }, quote, joined ? null : h('div', { className: 'ct-by' }, h('b', {}, p.name), h('small', {}, time)), words, m.edited ? h('small', {}, 'Edited') : null, again, reacts), pin, more);
}
let ctDown = true; const ctStick = () => { const b = $('#overlay .ct-log'); if (b && ctDown) b.scrollTop = b.scrollHeight; };
const ctLogItems = () => { const l = CT.log[CT.room]; return l ? l.length ? [CT.more[CT.room] ? item('older', 'Show older messages', () => ct('history', { room: CT.room, before: l[0].sent })) : null, ...l.map((m, i) => ctStrip(m, l[i - 1])), ctSeenLine(l), CT.past ? item('newest', 'Back to the newest messages', () => { CT.past = false; ct('history', { room: CT.room }); }, 'go') : null].filter(Boolean) : [h('p', { className: 'swait' }, 'Nothing here yet. Write or draw something!')] : [h('p', { className: 'swait' }, 'Getting messages…')]; };
function ctDrawLog(jump) {
  const b = $('#overlay .ct-log'); if (!b || !CT.room) return; const f = focused()?.dataset.k; if (jump) ctDown = true; const from = b.scrollHeight - b.scrollTop;
  b.replaceChildren(...ctLogItems()); if (!ctTop('ctRoom')) b.querySelectorAll('[data-f]').forEach(e => e.removeAttribute('data-f'));
  if (ctDown) ctStick(); else b.scrollTop = b.scrollHeight - from; b.onscroll = () => { ctDown = b.scrollHeight - b.scrollTop - b.clientHeight < 50; }; const again = f && [...b.querySelectorAll('[data-k]')].find(e => e.dataset.k === f); if (again) again.classList.add('focus');
  const to = CT.jump && b.querySelector(`[data-id="${CT.jump}"]`); if (to) { CT.jump = ''; ctDown = false; to.scrollIntoView({ block: 'center' }); to.classList.add('found'); }
}
function ctPut(m) {
  const l = CT.log[m.room]; if (!l) return; const i = l.findIndex(x => x.id === m.id); if (i >= 0) l[i] = m; else if (CT.past && m.room === CT.room) return; else l.push(m); l.sort((a, b) => (a.waiting || a.sending || a.failed ? '9' : a.sent).localeCompare(b.waiting || b.sending || b.failed ? '9' : b.sent)); if (m.room === CT.room) ctDrawLog(m.sender === ctMe().id && i < 0);
}
function ctView(m, src = '/chatii/file/' + m.id) {
  const video = m.file_type.startsWith('video') && vlcPlayer({ chatii: m.id });
  push(() => h('section', { className: 'viewer ct-view' }, video ? video.wake() : h('img', { src, alt: '', draggable: false }), h('div', { className: 'scroll vbar' }, h('div', { className: 'row' }, item('v-back', 'Back', () => back())))), 'v-back'); Object.assign(layers.at(-1), { busy: true, sliders: true, close: () => video && video.end() }); wakeViewer();
}
function ctOnce(m) {
  CT.looking = ''; if (m.gone) return toast('That picture isn\'t there anymore', true); const id = m.id;
  push(() => h('section', { className: 'viewer ct-view' }, h('img', { src: '/chatii/once/' + id, alt: '', draggable: false }), h('div', { className: 'scroll vbar' }, h('div', { className: 'row' }, item('v-back', 'Done', () => back())))), 'v-back'); Object.assign(layers.at(-1), { busy: true, close: () => { ct('looked'); setTimeout(ctDrawLog); } });
  for (const l of Object.values(CT.log)) for (const x of l) if (x.id === id) x.local = 'opened';
}

// ---------- the drawing pad ----------
const CT_W = 840, CT_H = 225;
const CT_ICON = { pen: 'M4 20l1-4.500L16.500 4a2 2 0 0 1 3 3L8 18.500zM14.500 6l3 3', rub: 'M8.500 19.500h11M4.500 14.500l8.500-9a1.500 1.500 0 0 1 2.200 0l4 4a1.500 1.500 0 0 1 0 2.200l-7.200 7.300H8.500l-4-3.500z', clear: 'M5 7h14M9.500 7V4.500h5V7M7 7l1 12.500h8L17 7', add: 'M12 5v14M5 12h14', send: 'M4 12l16-7.500-5 15.500-3.500-6z', mic: 'M12 3.500a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3', find: 'M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500 20.500 20.500', pin: 'M9 4h6l-.8 6 3.300 3.500h-11L9.800 10zM12 13.500V20.500', file: 'M6.500 3.500h7.500l4.500 4.500v12.500h-12zM14 3.500V8h4.500', star: 'M12 4l2.500 5.200 5.700.8-4.100 4 1 5.700L12 17l-5.100 2.700 1-5.700-4.100-4 5.700-.8z', more: 'M5.500 12h.01M12 12h.01M18.500 12h.01', fold: 'M6 9.500l6 6 6-6', save: 'M12 4v10.500M7.500 10.500l4.500 4.500 4.500-4.500M5 19.500h14' };
const ctIcon = (k, label, icon, go) => h('button', { className: 'item ct-tool', tabIndex: -1, title: label, ariaLabel: label, data: { f: '', k }, onclick: go }, svg(CT_ICON[icon]));
function ctPad(room, post) {
  const c = h('canvas', { width: CT_W, height: CT_H }), g = c.getContext('2d'), P = { room, c, text: '', ink: '', fat: false, rub: false, drawn: false, folded: !post && S.settings.ctFold === true }; g.lineCap = g.lineJoin = 'round';
  let at = null; const spot = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * CT_W / r.width, (e.clientY - r.top) * CT_H / r.height]; };
  const line = e => { const to = spot(e); g.globalCompositeOperation = P.rub ? 'destination-out' : 'source-over'; g.strokeStyle = P.ink; g.lineWidth = (P.fat ? 13 : 5) * (P.rub ? 2.4 : 1); g.beginPath(); g.moveTo(...at); g.lineTo(to[0] + .01, to[1]); g.stroke(); at = to; P.drawn = true; };
  c.onpointerdown = e => { if (e.button) return; c.setPointerCapture(e.pointerId); at = spot(e); line(e); }; c.onpointermove = e => { if (at) for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) line(x); }; c.onpointerup = c.onpointercancel = () => at = null;
  P.clear = () => { g.clearRect(0, 0, CT_W, CT_H); P.drawn = false; }; P.input = h('input', { maxLength: 2000, placeholder: 'Write here, draw below', ariaLabel: 'Message', oninput: e => { P.text = e.target.value; if (!post && P.text) ctTypes(room); } });
  const tool = (k, label, icon, go, on) => h('button', { className: 'item ct-tool' + (on ? ' on' : ''), tabIndex: -1, title: label, ariaLabel: label, data: { f: '', k }, onclick: () => { Sound.play('ok'); go(); paint(); } }, icon), tools = h('div', { className: 'ct-tools' }), icon = k => svg(CT_ICON[k]);
  // A square with every color: the rainbow across, light to dark down. Drag its dot, or choose it and use the arrows
  const dot = h('i'), put = (x, y) => { P.x = Math.min(1, Math.max(0, x)); P.y = Math.min(1, Math.max(0, y)); dot.style.left = P.x * 100 + '%'; dot.style.top = P.y * 100 + '%'; square.style.setProperty('--ink', P.ink = `hsl(${Math.round(P.x * 360)} 100% ${Math.round((1 - P.y) * 100)}%)`); P.rub = false; tools.querySelector('[data-k=w-pen]')?.classList.add('on'); tools.querySelector('[data-k=w-rub]')?.classList.remove('on'); };
  const square = h('button', { className: 'item ct-square', tabIndex: -1, title: 'Color', ariaLabel: 'Color', data: { f: '', k: 'w-ink' }, onclick: e => { if (!e.detail) hold(!P.held); } }, h('span', {}, dot)), hold = on => { P.held = on; square.classList.toggle('held', on); Sound.play(on ? 'ok' : 'back'); };
  P.grab = dir => { if (!P.held) return false; if (focused() !== square) { hold(false); return false; } put(P.x + (dir === 'right') * .04 - (dir === 'left') * .04, P.y + (dir === 'down') * .04 - (dir === 'up') * .04); return true; }; P.letGo = () => P.held && (hold(false), true);
  { const at = e => { const r = square.firstChild.getBoundingClientRect(); put((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }; let down = false; square.onpointerdown = e => { if (e.button) return; if (P.held) hold(false); down = true; square.setPointerCapture(e.pointerId); at(e); }; square.onpointermove = e => { if (down) at(e); }; square.onpointerup = square.onpointercancel = () => down = false; put(0, 1); }
  // In chats the drawing part folds away, leaving one line to write on. A drawing that's on it stays for when it's opened again
  const shape = () => { P.el.classList.toggle('fold', P.folded); P.input.placeholder = P.folded ? 'Write a message' : 'Write here, draw below'; }, fold = () => { if (P.held) hold(false); P.folded = !P.folded; S.settings.ctFold = P.folded; setting('ctFold', P.folded); shape(); ctStick(); };
  const paint = () => { const f = focused()?.dataset.k; if (P.folded) tools.replaceChildren(tool('w-fold', 'Draw', icon('pen'), fold)); else tools.replaceChildren(tool('w-pen', 'Pen', icon('pen'), () => P.rub = false, !P.rub), tool('w-rub', 'Eraser', icon('rub'), () => P.rub = true, P.rub), tool('w-thin', 'Thin line', h('i', { className: 'ct-thin' }), () => P.fat = false, !P.fat), tool('w-fat', 'Thick line', h('i', { className: 'ct-fat' }), () => P.fat = true, P.fat),
    tool('w-clear', 'Clear the drawing', icon('clear'), P.clear), ...(post ? [] : [tool('w-fold', 'Hide drawing', icon('fold'), fold)]), square); const e = tools.querySelector(`[data-k="${f}"]`); if (e) e.classList.add('focus'); };
  paint(); P.answer = m => { P.reply = m; P.top.hidden = !m; P.top.replaceChildren(...(m ? [h('span', {}, 'Replying to ', h('b', {}, ctPerson(m.sender).name), ': ', ctWords({ ...m, file: m.file_type })), item('unreply', 'Cancel', () => { P.answer(null); focusKey('write'); })] : [])); }; P.top = h('div', { className: 'ct-replying', hidden: true });
  P.el = h('div', { className: 'ct-pad' }, P.top, tools, h('div', { className: 'ct-strip mine', style: `--hue:${ctHue(ctMe().id)}` }, h('span', { className: 'ct-tab' }, ctMe().name), h('div', { className: 'ct-paper' }, c, h('span', { className: 'item box', data: { f: '', k: 'write' } }, P.input))),
    h('div', { className: 'ct-side' + (post ? ' two' : '') }, item('emoji', '😊', () => ctEmoji(e => P.input.value = P.text += e), 'ct-tool'), ctIcon('attach', post ? 'Add a picture' : 'Add a picture, file or GIF', 'add', () => post ? post.add() : ctAttach(room)), post ? null : ctMic(room), item('sendit', post ? 'Post' : 'Send', post ? post.go : ctSay, 'go')));
  shape(); return P;
}
function ctInk(P) {
  if (!P.drawn) return ''; const data = P.c.getContext('2d').getImageData(0, 0, CT_W, CT_H).data; let any = false; for (let i = 3; i < data.length; i += 4) if (data[i]) { any = true; break; } if (!any) return '';
  for (const s of [1, .66, .45]) { let c = P.c; if (s < 1) { c = h('canvas', { width: CT_W * s, height: CT_H * s }); c.getContext('2d').drawImage(P.c, 0, 0, c.width, c.height); } const t = c.toDataURL('image/png').split(',')[1]; if (t.length <= 118000) return t; } return null;
}
function ctSay() {
  const P = CT.pad; if (!P) return; if (ctTop('ctRoom') !== P.room) return; const text = P.text.trim(), drawing = P.folded ? '' : ctInk(P); if (drawing === null) return toast('That drawing has too much in it to send. Try a simpler one', true); if (!text && !drawing) return;
  const m = { id: crypto.randomUUID(), room: P.room, sender: ctMe().id, body: text, drawing: drawing || null, sent: new Date().toISOString(), waiting: true, reply: P.reply?.id || null, quote: P.reply ? { id: P.reply.id, sender: P.reply.sender, body: P.reply.body, drawing: !!P.reply.drawing, file: P.reply.file_type, once: P.reply.once, sent: P.reply.sent } : null }; if (CT.past) { CT.past = false; CT.log[m.room] = []; ct('history', { room: m.room }); } ctPut(m); ctDown = true; ctDrawLog(true); ct('say', { id: m.id, room: m.room, text, drawing, reply: m.reply || '' }); Sound.play('ok'); P.text = P.input.value = ''; if (!P.folded) P.clear(); P.answer(null);
}
function ctResend(m) { m.failed = false; m.waiting = true; ctDrawLog(); ct('say', { id: m.id, room: m.room, text: m.body, drawing: m.drawing || '', reply: m.reply || '', game: m.game || '' }); }
const CT_EMOJI = [...'😀😂🤣😊😍😘😎🤩🥳😜🤔🙄😴😭😢😡😱🥺😅😇🤯🫡🤗😈👋👍👎👏🙌🙏💪👀🔥✨🎉🎮🕹️🎨🎵❤️🧡💛💚💙💜💔💯⭐🌈🌙☀️🍕🍔🍟🍩🍿☕🐶🐱🐸🐧🐙🦊👻🤖💀🏆🚀'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)].map(x => x[0]);
function ctEmoji(use, once) { push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('div', { className: 'ct-emojis' }, CT_EMOJI.map((e, i) => item('e-' + i, e, () => { Sound.play('ok'); if (once) back(); use(e); }))), h('div', { className: 'row' }, item('done', once ? 'Cancel' : 'Done', () => back(), 'go')))), 'e-0'); layers.at(-1).busy = true; }
// What's being answered goes along with whatever is sent next
const ctReplyId = () => { const id = CT.pad?.reply?.id || ''; CT.pad?.answer(null); return id; };
function ctAttach(room) {
  sheet('Add to the chat', () => [item('a-pic', 'Picture or video from this PC', does(() => ct('pick', { room, reply: ctReplyId() }))), item('a-gal', 'Picture or video from your gallery', does(() => fromGallery(true, files => ct('gallery', { room, files, reply: ctReplyId() })))),
    item('a-once', 'View-once picture', does(() => ctFrom(() => ct('pick', { room, once: true, reply: ctReplyId() }), files => ct('gallery', { room, files, once: true, reply: ctReplyId() }), false, ctStill))), item('a-file', 'Any file', does(() => ct('pick', { room, any: true, reply: ctReplyId() }))), item('a-gif', 'GIF', does(() => ctGifs(room))), item('a-game', 'Ask to play a game', does(() => ctAskGame(room)))], 'a-pic');
}
// Searching for GIFs, and the ones starred for later. Starred ones are kept on this PC
function ctGifs(room) {
  let look = '', timer = 0, mine = false; CT.gifs = null; CT.starOf ||= {}; ct('stars'); const go = () => { clearTimeout(timer); mine = false; CT.gifs = null; paint(); ct('gifs', { find: look.trim() }); }, paint = () => { const b = $('#overlay .ct-gifs'); if (!b) return; const f = focused()?.dataset.k; b.replaceChildren(...cards()); const t = $('#overlay [data-k=starred]'); if (t) t.classList.toggle('on', mine); const e = f && b.querySelector(`[data-k="${f}"]`); if (e) e.classList.add('focus'); };
  const starOf = g => mine ? g : CT.starOf[g.full], star = g => { const s = starOf(g); Sound.play('fav'); if (s) { ct('unstar', { star: s }); if (!mine) delete CT.starOf[g.full]; } else ct('star', { url: g.full }); }, keep = g => ct('keep', mine ? { star: g } : { url: g.full }), pick = g => { back(); mine ? ct('send-star', { room, star: g, reply: ctReplyId() }) : ct('gif', { room, url: g.full, reply: ctReplyId() }); };
  const btn = ctQuick, list = () => mine ? CT.stars || [] : CT.gifs?.list || [];
  const card = (g, i) => h('div', { className: 'item ct-gif', role: 'button', ariaLabel: g.name || 'GIF', data: { f: '', k: 'gif-' + i }, onclick: () => pick(g) }, h('img', { src: mine ? '/chatii/star/' + g : g.small, alt: '', referrerPolicy: 'no-referrer', draggable: false }), h('span', { className: 'quicks' }, btn(starOf(g) ? 'Remove the star' : 'Star it for later', 'star', !!starOf(g), () => star(g)), btn('Save to your gallery', 'save', false, () => keep(g))));
  const cards = () => mine ? list().length ? list().map(card) : [h('p', { className: 'swait' }, 'No starred GIFs yet. Press the star on a GIF to keep it here.')] : CT.gifs?.error ? [h('p', { className: 'swait' }, CT.gifs.error)] : !CT.gifs ? [h('p', { className: 'swait' }, 'Searching…')] : list().length ? list().map(card) : [h('p', { className: 'swait' }, 'No GIFs found.')];
  const menu = k => { const g = k?.startsWith('gif-') && list()[+k.slice(4)]; if (!g) return false; sheet('GIF', () => [item('g-send', 'Send', does(() => pick(g))), item('g-star', starOf(g) ? 'Remove the star' : 'Star it for later', does(() => star(g))), item('g-keep', 'Save to your gallery', does(() => keep(g)))], 'g-send'); return true; };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'ct-find' }, h('span', { className: 'item box find', data: { f: '', k: 'find' } }, h('input', { value: look, maxLength: 50, placeholder: 'Search GIFs', ariaLabel: 'Search GIFs', oninput: e => { look = e.target.value; clearTimeout(timer); timer = setTimeout(go, 600); } })), item('starred', 'Starred', () => { Sound.play('page'); mine = !mine; if (!mine && !CT.gifs) return go(); paint(); }, mine ? 'on' : ''), h('small', {}, 'Powered by GIPHY')), h('div', { className: 'scroll ct-gifs' }, cards())), 'find'); Object.assign(layers.at(-1), { busy: true, gifs: paint, enter: go, extra: () => menu(focused()?.dataset.k), context: e => menu(e.target.closest?.('.ct-gif')?.dataset.k), close: () => clearTimeout(timer) }); go();
}

// ---------- one message: answer, react, copy, pin, edit or delete it ----------
const ctMsg = id => (CT.log[CT.room] || []).find(m => m.id === id), ctReact = (id, e) => { const m = ctMsg(id); if (!m) return; Sound.play('ok'); ctRun('react', { mid: id, emoji_in: e, on_in: !(m.reactions || []).some(r => r.person === ctMe().id && r.emoji === e) }); };
function ctMsgMenu(id) {
  const m = ctMsg(id); if (!m || m.waiting || m.sending || m.failed) return; const mine = m.sender === ctMe().id, pic = m.local === 'here' && m.file_type?.startsWith('image'), gif = m.local === 'here' && ['image/gif', 'image/webp'].includes(m.file_type);
  sheet(ctPerson(m.sender).name, () => [h('div', { className: 'ct-quick' }, ['👍', '❤️', '😂', '😮', '😢', '🎉'].map((e, i) => item('q-' + i, e, does(() => ctReact(id, e)))), item('q-more', '+', does(() => ctEmoji(e => ctReact(id, e), true)))),
    item('o-reply', 'Reply', does(() => { CT.pad.answer(m); focusKey('write'); })), m.body ? item('o-copy', 'Copy', does(() => ct('copy', { text: m.body }))) : null, pic || m.drawing ? item('o-copypic', m.drawing ? 'Copy drawing' : 'Copy picture', does(() => ct('copypic', { id, data: m.drawing || '' }))) : null,
    m.once ? null : item('o-pin', m.pinned ? 'Unpin' : 'Pin', does(() => { ctRun('pin_message', { mid: id, on_in: !m.pinned }, m.pinned ? 'unpinned' : 'pinned'); })), gif ? item('o-star', ctStarred(id) ? 'Remove the star' : 'Star GIF for later', does(() => ctStarMsg(id))) : null, m.local === 'here' && !m.file_type?.startsWith('audio') ? item('o-keep', 'Save to your gallery', does(() => ct('keep', { id }))) : null,
    mine && !m.game && !m.file ? item('o-edit', 'Edit', does(() => ctEditMsg(m))) : null, mine ? item('o-del', 'Delete', does(() => ctAsk('Delete this message?', 'It disappears for everyone in the chat. Pictures and files people already saved stay with them.', 'Delete', () => ct('unsay', { id })))) : null].filter(Boolean), 'o-reply'); layers.at(-1).busy = true;
}
function ctEditMsg(m) {
  CT.form.edit = m.body; const save = () => { const t = CT.form.edit.trim(); if (!t && !m.drawing) return toast('Write something first', true); back(); if (t !== m.body) ctRun('edit_message', { mid: m.id, text_in: t }, 'edit'); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Edit message'), ctField('edit', 'Message', { maxLength: 2000, spellcheck: true }), h('div', { className: 'row' }, item('no', 'Cancel', () => back()), item('save', 'Save', save, 'go')))), 'f-edit'); Object.assign(layers.at(-1), { busy: true, enter: save });
}
function ctJump(id, sent) { CT.jump = id; if (ctMsg(id)) return ctDrawLog(); CT.past = true; ct('history', { room: CT.room, upto: sent }); }
const ctLines = (l, none) => l.length ? l.map(m => item('l-' + m.id, [ctFace({ ...ctPerson(m.sender), friend: '' }), h('span', { className: 'who' }, ctWords({ ...m, file: m.file_type }), h('small', {}, `${ctPerson(m.sender).name} · ${ctTime(m.sent)}`))], () => { back(); ctJump(m.id, m.sent); }, 'friend ct-room')) : [h('p', { className: 'swait' }, none)];
function ctFind(room) {
  let look = '', timer = 0; CT.found = null; const go = () => { clearTimeout(timer); if (look.trim()) ctRun('find_messages', { r: room, words: look.trim() }, 'find:' + look.trim()); else { CT.found = null; paint(); } }, rows = () => CT.found ? ctLines(CT.found, 'No messages with that.') : [h('p', { className: 'swait' }, 'Type a word from the message you\'re looking for.')], paint = () => $('#overlay .ct-found')?.replaceChildren(...rows());
  push(() => h('section', { className: 'panel' }, h('div', { className: 'ct-find' }, h('span', { className: 'item box find', data: { f: '', k: 'find' } }, h('input', { value: look, maxLength: 100, placeholder: 'Search this chat', ariaLabel: 'Search this chat', oninput: e => { look = e.target.value; clearTimeout(timer); timer = setTimeout(go, 400); } }))), h('div', { className: 'scroll' }, h('div', { className: 'ct-rooms ct-found' }, rows()))), 'find'); Object.assign(layers.at(-1), { busy: true, finding: m => { if (m === look.trim()) paint(); }, enter: go, close: () => clearTimeout(timer) });
}
function ctPins(room) { CT.pins = null; ct('history', { room, pins: true }); push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Pinned messages'), h('div', { className: 'ct-rooms' }, CT.pins ? ctLines(CT.pins, 'Nothing pinned yet. Open a message\'s options to pin it.') : h('p', { className: 'swait' }, 'Loading…')))), 'l-'); Object.assign(layers.at(-1), { busy: true, pins: room }); }

// ---------- Seen and typing ----------
function ctSeenLine(l) {
  const r = ctRoom(CT.room), m = l.findLast(x => x.sender === ctMe().id && !x.waiting && !x.sending && !x.failed); if (!r?.seen || !m || CT.past) return null; const who = r.people.filter(p => p !== ctMe().id && r.seen[p] && new Date(r.seen[p]) >= new Date(m.sent)); if (!who.length) return null;
  return h('p', { className: 'ct-seen' }, r.kind === 'dm' ? 'Seen' : who.length === r.people.length - 1 ? 'Seen by everyone' : 'Seen by ' + who.map(p => ctPerson(p).name).join(', '));
}
const ctTypers = () => { const l = Object.entries(CT.typing[CT.room] || {}).filter(([, t]) => t > Date.now()).map(([p]) => ctPerson(p).name); return !l.length ? '' : l.length === 1 ? `${l[0]} is typing…` : l.length === 2 ? `${l[0]} and ${l[1]} are typing…` : 'A few people are typing…'; };
const ctPaintTyping = () => { const e = $('#overlay .ct-typing'); if (e) e.textContent = ctTypers(); }; setInterval(() => { if (CT.room) ctPaintTyping(); }, 1000);
let ctTyped = 0; function ctTypes(room) { if (ctMe().typing === false || ctMode() === 'invisible' || Date.now() - ctTyped < 4000) return; ctTyped = Date.now(); ctRun('typing', { r: room }); }

// ---------- voice messages: hold the button and talk, or press it once and finish in the panel ----------
let CTREC = null, CTV = null; const ctClock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function ctMic(room) { const b = ctIcon('mic', 'Voice message: hold and talk', 'mic', e => { if (!CTREC && !e.detail) ctRecord(room); }); b.addEventListener('pointerdown', e => { if (e.button) return; const at = performance.now(); ctRecord(room); addEventListener('pointerup', () => { if (performance.now() - at > 500) ctRecEnd(true); }, { once: true }); }); return b; }
async function ctRecord(room) {
  if (CTREC) return; const R = CTREC = { room, bits: [], at: 0 }; let s; CTV?.audio.pause();
  try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { if (CTREC === R) CTREC = null; return toast('Winii can\'t use a microphone on this PC', true); }
  if (CTREC !== R) return s.getTracks().forEach(t => t.stop()); R.s = s; R.m = new MediaRecorder(s, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32000 }); R.m.ondataavailable = e => R.bits.push(e.data); R.m.start(); R.at = performance.now();
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Recording'), h('p', { className: 'ct-rec' }, h('i'), h('b', {}, ctClock((performance.now() - R.at) / 1000))), h('div', { className: 'row' }, item('no', 'Cancel', () => back()), item('send', 'Send', () => ctRecEnd(true), 'go')))), 'send'); Object.assign(layers.at(-1), { busy: true, recording: true, close: () => ctRecEnd(false) });
  R.timer = setInterval(() => { const t = (performance.now() - R.at) / 1000, e = $('.ct-rec b'); if (e) e.textContent = ctClock(t); if (t >= 300) ctRecEnd(true); }, 250);
}
function ctRecEnd(send) {
  const R = CTREC; if (!R) return; CTREC = null; clearInterval(R.timer); if (!R.m) return; const seconds = (performance.now() - R.at) / 1000;
  R.m.onstop = () => { R.s.getTracks().forEach(t => t.stop()); if (!send) return; if (seconds < .6) return toast('That was too short to send', true); const f = new FileReader(); f.onload = () => ct('voice', { room: R.room, seconds: Math.round(seconds), data: f.result.split(',')[1], reply: ctReplyId() }); f.readAsDataURL(new Blob(R.bits)); }; R.m.stop();
  const i = layers.findIndex(l => l.recording); if (i >= 0) { layers.splice(i, 1); drawLayer(); }
}
function ctVoice(m) { const on = CTV?.id === m.id, long = +/^voice-(\d+)/.exec(m.file_name || '')?.[1] || 0; return h('div', { className: 'ct-voice', data: { voice: m.id, long } }, h('button', { className: 'item go', tabIndex: -1, ariaLabel: 'Play voice message', data: { f: '', k: 'm-' + m.id }, onclick: () => ctPlayVoice(m.id) }, svg(on && !CTV.audio.paused ? 'M8.500 6v12M15.500 6v12' : 'M8 5.500v13l10.500-6.500z', true)), h('span', { className: 'bar' }, h('i')), h('small', {}, ctClock(long))); }
function ctPlayVoice(id) {
  if (CTV?.id === id) { if (CTV.audio.paused) CTV.audio.play(); else CTV.audio.pause(); return; } CTV?.audio.pause(); const a = new Audio('/chatii/file/' + id), v = CTV = { id, audio: a }; a.onplay = a.onpause = () => ctDrawLog(); a.onended = () => { if (CTV === v) CTV = null; ctDrawLog(); }; a.ontimeupdate = () => { const e = $(`[data-voice="${id}"]`); if (!e || CTV !== v) return; e.querySelector('.bar i').style.width = Math.min(100, a.currentTime / (+e.dataset.long || 1) * 100) + '%'; e.querySelector('small').textContent = ctClock(a.currentTime); }; a.onerror = () => toast('That voice message can\'t be played', true); a.play();
}

// ---------- asking someone to play, and showing off achievements ----------
function ctAskGame(room) {
  let look = ''; const found = () => { const words = plain(look).split(' ').filter(Boolean); return S.games.filter(g => !g.hidden && g.group !== 'apps' && words.every(w => plain(g.name).includes(w))).sort((a, b) => !a.installed - !b.installed || a.name.localeCompare(b.name)).slice(0, 60); }, use = g => { back(); ctInvite(room, g.name); }, rows = () => { const l = found(); return l.length ? l.map((g, i) => item('pg-' + i, g.name, () => use(g), '', g.source)) : [h('p', {}, 'Nothing matches that.')]; };
  push(() => h('section', { className: 'panel small sheet pickgame' }, h('div', { className: 'pgtop' }, h('h2', {}, 'Ask to play…'), h('span', { className: 'item box find', data: { f: '', k: 'pgfind' } }, h('input', { value: look, placeholder: 'Search your games', ariaLabel: 'Search your games', spellcheck: false, oninput: e => { look = e.target.value; $('.pickgame .menulist').replaceChildren(...rows()); } }))), h('div', { className: 'scroll' }, h('div', { className: 'menulist' }, rows()))), 'pgfind'); Object.assign(layers.at(-1), { busy: true, enter: () => { const g = found()[0]; if (g && look.trim()) use(g); } });
}
const ctTell = (room, text, game = '') => ct('say', { id: crypto.randomUUID(), room, text, drawing: '', reply: '', game }), ctInvite = (room, name) => ctTell(room, `Want to play ${name}?`, name.slice(0, 120)), ctAchText = (name, game) => `🏆 I earned "${name}"${game ? ` in ${game}` : ''}!`;
function ctShareAch(name, game) {
  const groups = ctRooms().filter(r => r.kind === 'group'), friends = ctFriends(), go = room => { ctTell(room, ctAchText(name, game)); toast('Sent'); }; if (!groups.length && !friends.length) return toast('Add a friend on Chatii first', true);
  sheet('Send on Chatii to…', () => [...groups.map(r => item('to-' + r.id, [ctRoomFace(r), h('span', { className: 'who' }, r.name)], does(() => go(r.id)), 'friend')), ...friends.map(p => item('to-' + p.id, [ctFace(p), h('span', { className: 'who' }, p.name)], does(() => { CT.share = go; ctRun('open_dm', { p: p.id }, 'share'); }), 'friend'))], null); layers.at(-1).busy = true;
}

// ---------- what the server and Winii send ----------
function ctHear(m) {
  if (m.type === 'chatii') {
    const was = CT.signedIn; CT.busy = false; CT.signedIn = m.signedIn; if (m.home || !m.signedIn) CT.home = m.home || null; if (m.link != null) CT.link = m.link; if (!m.signedIn) { CT.log = {}; if (was) { ctHangUp(); ctStopRing(); } } else if (!was) CT.form = {};
    if (!m.signedIn && was) { const i = layers.findIndex(l => l.render === ctMain); if (i >= 0) { while (layers.length > i + 1) layers.pop().close?.(); drawLayer(); } } if (CT.room && m.home && !ctRoom(CT.room) && ctTop('ctRoom')) back(); ctRedraw(); if (CC) ctPaintCall(); ctMenu();
  }
  if (m.type === 'ctCode') { CT.code = m.code; CT.form = {}; if (m.reset) { CT.busy = false; const main = l => l.ct && l.page; if (layers.some(main)) while (!main(layers.at(-1))) layers.pop().close?.(); layers.at(-1) && (layers.at(-1).drawn = false); toast('Password reset'); } if (ctTop('ct')) { layers.at(-1).focus = 'copy'; document.activeElement?.blur?.(); drawLayer(); } }
  if (m.type === 'ctLink') { CT.link = m.on; if (m.on && CT.room) ct('history', { room: CT.room }); ctRedraw(); }
  if (m.type === 'ctFailed') {
    CT.busy = false; const l = Object.values(CT.log).flat().find(x => x.id === m.id && x.waiting); if (l) { l.waiting = false; l.failed = true; ctDrawLog(); } if (m.op === 'look') CT.looking = ''; if (m.op === 'save-file') { CT.saving = ''; ctDrawLog(); } if (m.op === 'post') ctTop('posting')?.(); if (m.op === 'forget') drawLayer(); if (m.op === 'history') CT.jump = ''; if (m.op === 'face') ctTop('facing')?.();
    if (m.op === 'gifs') { CT.gifs = { error: m.text }; ctTop('gifs')?.(); return; } if (m.op === 'party-host' || m.op === 'party-join') ctPlayEnd(m.op === 'party-join'); if (!['signal', 'open', 'history', 'pipe', 'looked'].includes(m.op) && !(m.op === 'do' && ['extras', ''].includes(m.tag) && m.text.startsWith('Winii can\'t reach'))) toast(m.text, true); if (m.op === 'open' && !CT.home) { CT.link = false; CT.signedIn ??= true; } ctRedraw();
  }
  if (m.type === 'ctEdit' && !ctTop('facing')) ctEditFace(m);
  if (m.type === 'ctDid') {
    if (m.tag === 'others') return toast('Your other devices are signed out');
    if (m.tag === 'blocked') toast('Blocked'); if (m.tag === 'face' && ctTop('facing')) { back(); toast('Saved'); }
    if (m.tag?.startsWith('report:')) { const id = m.tag.slice(7); if (ctTop('reporting') === id) back(); toast('Report sent. Thank you'); if (!ctBlocked(id)) ctAskBlock(id); }
    ctPostDid(m); if (m.tag === 'pinned') toast('Pinned'); if (m.tag === 'unpinned') toast('Unpinned'); if (m.tag === 'words') toast('Saved'); if (m.tag === 'share') { CT.share?.(m.result); CT.share = null; } if (m.tag?.startsWith('find:')) { CT.found = m.result || []; ctTop('finding')?.(m.tag.slice(5)); }
    if (m.tag === 'asked') { toast(m.result === 'friends' ? 'You\'re friends now!' : m.result === 'already' ? 'You\'re already friends' : 'Friend request sent'); if (ctTop('adding')) back(); } if (m.tag === 'extras') { CT.owner = m.result?.owner; CT.gifReady = !!m.result?.gifs; ctRedraw(); } if (m.tag === 'gifkey') { CT.gifReady = true; if (ctTop('gifkey')) back(); toast('GIF search is on'); }
    if (['room', 'call', 'video', 'play'].includes(m.tag)) CT.then = [m.tag, m.result];
  }
  if (CT.then && ctRoom(CT.then[1])) { const [what, id] = CT.then; CT.then = null; if (what === 'room') { if (layers.at(-1)?.ct && layers.at(-1).render !== ctMain) layers.pop(); ctOpenRoom(id); } else if (what === 'play') ctPlay(id); else ctCall(id, what === 'video'); }
  if (m.type === 'ctPins') { CT.pins = m.list; if (ctTop('pins') === m.room) { layers.at(-1).focus = 'l-' + m.list[0]?.id; drawLayer(); } }
  if (m.type === 'ctHistory' && m.upto) { if (m.room === CT.room) { CT.past = true; CT.more[m.room] = m.more; CT.log[m.room] = m.list; ctDown = false; ctDrawLog(); } return; }
  if (m.type === 'ctHistory') {
    if (!m.before && m.room === CT.room) CT.past = false;
    const old = CT.log[m.room] || [], ids = new Set(m.list.map(x => x.id)); CT.more[m.room] = m.more; CT.log[m.room] = m.before ? [...m.list, ...old.filter(x => !ids.has(x.id))] : [...m.list, ...old.filter(x => !ids.has(x.id) && (x.waiting || x.failed || x.sending || x.sent > (m.list.at(-1)?.sent || '')))]; if (m.room === CT.room) ctDrawLog(!m.before);
  }
  if (m.type === 'ctMessage') {
    if (CT.typing[m.m.room]) { delete CT.typing[m.m.room][m.m.sender]; ctPaintTyping(); }
    const r = ctRoom(m.m.room), known = CT.log[m.m.room]?.some(x => x.id === m.m.id && !x.waiting && !x.sending); ctPut(m.m); if (r && (!r.last || r.last.sent <= m.m.sent)) { r.last = { body: m.m.body, drawing: !!m.m.drawing, file: m.m.file_type, once: m.m.once, sender: m.m.sender, sent: m.m.sent }; if (m.m.room !== CT.room && m.m.sender !== ctMe().id && !known) r.unread++; }
    if (m.m.room === CT.room && m.m.sender !== ctMe().id && !known) { ctRun('read_room', { r: CT.room }); if (active) Sound.play('note'); } ctRedraw();
  }
  if (m.type === 'ctEvent') {
    const b = m.b, r = ctRoom(b.room), x = (CT.log[b.room] || []).find(y => y.id === b.id);
    if (m.what === 'edited' && x) Object.assign(x, { body: b.body, edited: b.edited }); if (m.what === 'pinned' && x) x.pinned = b.pinned; if (m.what === 'react' && x) { x.reactions = (x.reactions || []).filter(y => y.person !== b.person || y.emoji !== b.emoji); if (b.on) x.reactions.push({ person: b.person, emoji: b.emoji }); }
    if (m.what === 'unsaid' && CT.log[b.room]) { CT.log[b.room] = CT.log[b.room].filter(y => y.id !== b.id); for (const y of CT.log[b.room]) if (y.quote?.id === b.id) y.quote = y.reply = null; if (CT.pad?.reply?.id === b.id) CT.pad.answer(null); if (CTV?.id === b.id) { CTV.audio.pause(); CTV = null; } }
    if (m.what === 'edited') for (const y of CT.log[b.room] || []) if (y.quote?.id === b.id) y.quote.body = b.body;
    if (m.what === 'seen' && r) (r.seen ||= {})[b.person] = b.at; if (m.what === 'typing') { (CT.typing[b.room] ||= {})[b.person] = Date.now() + 6000; ctPaintTyping(); } else if (b.room === CT.room) ctDrawLog();
    if (m.what === 'post') ctPostHeard(b);
  }
  if (m.type === 'ctSaved') { CT.saving = ''; const x = (CT.log[m.room] || []).find(y => y.id === m.id); if (x) x.local = 'saved'; if (m.room === CT.room) ctDrawLog(); }
  if (m.type === 'ctStars') { CT.stars = m.list; CT.starOf ||= {}; if (m.from) CT.starOf[m.from] = m.star; for (const k in CT.starOf) if (!m.list.includes(CT.starOf[k])) delete CT.starOf[k]; ctTop('gifs')?.(); ctDrawLog(); }
  if (m.type === 'ctPostPic') ctPostPic(m.url);
  if (m.type === 'ctSending') ctPut({ id: m.id, room: m.room, sender: ctMe().id, sent: new Date().toISOString(), sending: m.name });
  if (m.type === 'ctUnsent') for (const k in CT.log) { CT.log[k] = CT.log[k].filter(x => x.id !== m.id); if (k === CT.room) ctDrawLog(); }
  if (m.type === 'ctOnce') ctOnce(m);
  if (m.type === 'ctGifs') { CT.gifs = { list: m.list }; ctTop('gifs')?.(); }
  if (m.type === 'photos' && CT.room && ctTop('ctRoom')) ct('history', { room: CT.room });
  ctCallHear(m);
}
