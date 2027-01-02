// Chatii's voice and video calls, the overlay over games, and playing together. Sound, video and game traffic go straight between the players' computers.
let CC = null, CTRING = null; // CC: the call I'm in. CTRING: the one ringing
const CT_ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] }; // these only tell each computer its own internet address
const ctSignal = (to, room, data) => ct('signal', { to, room, data }), ctAll = (room, data) => ctOthers(ctRoom(room)).forEach(p => ctSignal(p.id, room, data));

// ---------- one direct connection to one person, for a call or for a game ----------
function ctPeer(kind, room, who, on) {
  const pc = new RTCPeerConnection(CT_ICE), P = { pc, who, room, kind, stream: new MediaStream(), wait: [], line: Promise.resolve(), making: false, dead: false }, polite = ctMe().id < who; let ice = [], timer = 0, slow = 0;
  pc.onnegotiationneeded = async () => { try { P.making = true; await pc.setLocalDescription(); if (!P.dead) ctSignal(who, room, { k: 'sdp', kind, d: pc.localDescription.toJSON() }); } catch (e) { console.warn(e); } finally { P.making = false; } };
  pc.onicecandidate = e => { if (!e.candidate) return; ice.push(e.candidate.toJSON()); clearTimeout(timer); timer = setTimeout(() => { if (!P.dead) ctSignal(who, room, { k: 'ice', kind, l: ice }); ice = []; }, 120); };
  pc.ontrack = e => { const s = e.streams[0], shared = s && CC?.looks[who]?.screen === s.id; if (shared) { P.screen = s; s.onremovetrack = () => { if (!s.getVideoTracks().length && P.screen === s) P.screen = null; on.change?.(P); }; } else { P.stream.addTrack(e.track); e.track.onended = () => P.stream.removeTrack(e.track); } on.change?.(P); };
  pc.onconnectionstatechange = () => { P.state = pc.connectionState; clearTimeout(slow); if (P.state === 'connected') on.up?.(P); else if (P.state === 'failed') { if (P.again) on.lost?.(P); else { P.again = true; pc.restartIce(); } } else if (P.state !== 'closed') slow = setTimeout(() => P.state !== 'connected' && !P.dead && on.lost?.(P), 25000); on.change?.(P); };
  slow = setTimeout(() => P.state !== 'connected' && !P.dead && on.lost?.(P), 30000);
  P.take = m => P.line = P.line.then(async () => {
    if (P.dead) return;
    if (m.k === 'sdp') { const clash = m.d.type === 'offer' && (P.making || pc.signalingState !== 'stable'); P.ignore = !polite && clash; if (P.ignore) return; await pc.setRemoteDescription(m.d); for (const c of P.wait.splice(0)) await pc.addIceCandidate(c).catch(() => { }); if (m.d.type === 'offer') { await pc.setLocalDescription(); ctSignal(who, room, { k: 'sdp', kind, d: pc.localDescription.toJSON() }); } }
    else for (const c of m.l) { if (pc.remoteDescription) await pc.addIceCandidate(c).catch(e => { if (!P.ignore) console.warn(e); }); else P.wait.push(c); }
  }).catch(e => console.warn(e));
  P.end = () => { P.dead = true; clearTimeout(timer); clearTimeout(slow); pc.close(); P.audio?.remove(); P.sound?.remove(); }; return P;
}

// ---------- calls ----------
async function ctCall(room, video, answering) {
  if (CC?.room === room) return ctCallPage(); if (CC) return toast('Hang up the call you\'re in first', true); const r = ctRoom(room); if (!r) return;
  const running = CT.calls[room]?.size, near = ctOthers(r).filter(p => p.online); if (!running && !answering && r.kind === 'dm' && !near.length) return toast(`${ctTitle(r)} is offline`, true); if (!running && !answering && !near.length) return toast('Nobody in this group is online', true);
  ctStopRing(); const c = CC = { room, peers: new Map(), local: new MediaStream(), muted: false, cam: false, tiles: new Map(), looks: {} }; ctCallPage();
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); if (CC !== c) return s.getTracks().forEach(t => t.stop()); s.getAudioTracks().forEach(t => { t.enabled = !c.muted; c.local.addTrack(t); }); }
  catch { if (CC !== c) return; c.noMic = true; toast('Winii can\'t use a microphone, so you can only listen', true); }
  if (video) await ctCamera(true); if (CC !== c) return;
  ctAll(room, { k: running || answering ? 'join' : 'ring', video }); if (!running && !answering) c.timer = setTimeout(() => { if (CC === c && !c.peers.size) { toast('No answer'); ctHangUp(); } }, 45000); ctPaintCall(); ctMenu(); ctOver();
}
async function ctCamera(on) {
  const c = CC; if (!c) return;
  if (on) {
    let s; try { s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } }); } catch { return toast('Winii can\'t use a camera on this PC', true); }
    if (CC !== c) return s.getTracks().forEach(t => t.stop()); const t = s.getVideoTracks()[0]; c.local.addTrack(t); c.cam = true; for (const p of c.peers.values()) { const free = p.pc.getSenders().find(x => x === p.video); if (free) { await free.replaceTrack(t); p.vt.direction = 'sendrecv'; } else ctSendVideo(p, t); }
  } else { c.cam = false; for (const p of c.peers.values()) if (p.video) { await p.video.replaceTrack(null); p.vt.direction = 'recvonly'; } c.local.getVideoTracks().forEach(t => { t.stop(); c.local.removeTrack(t); }); }
  ctLook(); ctPaintCall(); ctMenu(); ctOver();
}
function ctSendVideo(p, t) { p.video = p.pc.addTrack(t, CC.local); p.vt = p.pc.getTransceivers().find(x => x.sender === p.video); }
function ctMute(on) { if (!CC) return; if (CC.noMic) return toast('Winii can\'t use a microphone on this PC', true); CC.muted = on; CC.local.getAudioTracks().forEach(t => t.enabled = !on); ctLook(); ctPaintCall(); ctMenu(); ctOver(); }
const ctLook = to => { if (CC) for (const id of to ? [to] : CC.peers.keys()) ctSignal(id, CC.room, { k: 'look', muted: CC.muted || !!CC.noMic, cam: CC.cam, screen: CC.screen?.id || null }); };
function ctLink(who) {
  const c = CC; c.peers.get(who)?.end(); clearTimeout(c.timer); const p = ctPeer('call', c.room, who, { change: () => { if (CC === c) { ctPaintCall(); ctOver(); } }, up: () => { ctLook(who); ctRates(); }, lost: () => { if (CC === c && c.peers.get(who) === p) { toast(`The call can't reach ${ctPerson(who).name}. One of your networks may be blocking it`, true); ctGone(who); } } });
  c.peers.set(who, p); p.audio = document.body.appendChild(h('audio', { autoplay: true, hidden: true })); p.audio.srcObject = p.stream; return p;
}
// ---------- sharing a screen ----------
// Winii's own sound is left out, or everyone in the call would hear themselves. Where that isn't possible, no sound is shared
async function ctShare() {
  const c = CC; if (!c) return; if (c.screen) return ctUnshare(); let s; const quiet = navigator.mediaDevices.getSupportedConstraints().restrictOwnAudio;
  try { s = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: 30, max: 30 } }, audio: quiet ? { restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false, systemAudio: quiet ? 'include' : 'exclude' }); } catch (e) { if (e.name !== 'NotAllowedError') toast('Winii can\'t share the screen on this PC', true); return; }
  if (CC !== c || c.screen) return s.getTracks().forEach(t => t.stop()); c.screen = s; const v = s.getVideoTracks()[0]; v.contentHint = 'motion'; v.onended = () => { if (c.screen === s) ctUnshare(); }; ctLook(); for (const p of c.peers.values()) ctGiveScreen(p); ctRates(); ctPaintCall(); ctMenu(); ctOver();
}
function ctUnshare() { const c = CC, s = c?.screen; if (!s) return; c.screen = null; s.getTracks().forEach(t => t.stop()); for (const p of c.peers.values()) { for (const x of p.shown || []) { try { p.pc.removeTrack(x); } catch { } } p.shown = null; } c.tiles.delete('mine'); ctLook(); ctPaintCall(); ctMenu(); ctOver(); }
function ctGiveScreen(p) { if (CC.screen && !p.shown) p.shown = CC.screen.getTracks().map(t => p.pc.addTrack(t, CC.screen)); }
function ctRates() { const each = Math.max(8e5, 5e6 / Math.max(1, CC?.peers.size || 1)); for (const p of CC?.peers.values() || []) for (const x of p.shown || []) if (x.track?.kind === 'video') { const q = x.getParameters(); if (q.encodings?.length) { q.encodings[0].maxBitrate = each; x.setParameters(q).catch(() => { }); } } }
function ctGive(p) { ctLook(p.who); ctGiveScreen(p); const a = CC.local.getAudioTracks()[0], v = CC.local.getVideoTracks()[0]; if (a) p.pc.addTrack(a, CC.local); else p.pc.addTransceiver('audio', { direction: 'recvonly' }); if (v) ctSendVideo(p, v); }
function ctGone(who) { if (!CC) return; CC.peers.get(who)?.end(); CC.peers.delete(who); CC.tiles.delete(who); CC.tiles.delete('s' + who); delete CC.looks[who]; if (!CC.peers.size && !CC.leaving && ctRoom(CC.room)?.kind === 'dm') return ctHangUp(); ctPaintCall(); ctMenu(); ctOver(); }
function ctHangUp() {
  if (!CC) return; const c = CC; c.leaving = true; clearTimeout(c.timer); ctAll(c.room, { k: 'bye' }); for (const p of c.peers.values()) p.end(); c.local.getTracks().forEach(t => t.stop()); c.screen?.getTracks().forEach(t => t.stop()); CC = null; Sound.play('back');
  const i = layers.findIndex(l => l.ctCall); if (i >= 0) { layers.splice(i, 1); drawLayer(); } ctRoomBar(); ctMenu(); ctOver(); ctRedraw();
}
function ctRoomBar() { if (ctTop('ctRoom')) { const f = layers.at(-1).focus, t = document.activeElement === CT.pad?.input; drawLayer(); ctDrawLog(); if (t) CT.pad.input.focus(); else layers.at(-1).focus = f; } }

function ctCallPage() { if (ctTop('ctCall')) return; push(ctCallView, 'k-mute'); Object.assign(layers.at(-1), { busy: true, page: true, ctCall: true, close: () => setTimeout(ctRoomBar) }); }
function ctTile(id) {
  const c = CC, me = id === ctMe().id, p = ctPerson(id), look = me ? { cam: c.cam, muted: c.muted || c.noMic } : c.looks[id] || {}, peer = c.peers.get(id); let v = c.tiles.get(id);
  if (look.cam) { if (!v) c.tiles.set(id, v = h('video', { autoplay: true, muted: true, playsInline: true, className: me ? 'mirror' : '' })); const s = me ? c.local : peer?.stream; if (v.srcObject !== s) v.srcObject = s; setTimeout(() => v.play().catch(() => { })); }
  return h('div', { className: 'ct-tile', style: `--hue:${ctHue(id)}` }, look.cam ? v : ctFace({ ...p, friend: '' }, 'big'), h('span', { className: 'ct-tab' }, me ? 'You' : p.name, look.muted ? h('small', {}, ' · Muted') : null, !me && peer?.state !== 'connected' ? h('small', {}, ' · Connecting…') : null));
}
function ctScreens() {
  const c = CC, l = c.screen ? [['mine', c.screen, 'Your screen']] : []; for (const [who, p] of c.peers) if (c.looks[who]?.screen && p.screen) l.push(['s' + who, p.screen, `${ctPerson(who).name}'s screen`]);
  return l.map(([k, s, name]) => { let v = c.tiles.get(k); if (!v) c.tiles.set(k, v = h('video', { autoplay: true, muted: true, playsInline: true })); if (v.srcObject !== s) v.srcObject = s; setTimeout(() => v.play().catch(() => { })); return h('div', { className: 'ct-tile ct-screen', style: `--hue:${ctHue(k === 'mine' ? ctMe().id : k.slice(1))}` }, v, h('span', { className: 'ct-tab' }, name)); });
}
function ctCallView() {
  if (!CC) return isGone(); const ids = [ctMe().id, ...CC.peers.keys()], alone = ids.length === 1, screens = ctScreens();
  return h('section', { className: 'shop ct ct-call' }, ctHead(ctTitle(ctRoom(CC.room))), alone ? h('p', { className: 'note' }, CC.timer ? 'Calling…' : 'Waiting for others…') : null, screens.length ? h('div', { className: 'ct-screens' }, screens) : null, h('div', { className: 'ct-tiles' + (screens.length ? ' low' : ''), style: `--n:${ids.length < 2 ? 1 : ids.length < 5 ? 2 : 3}` }, ids.map(ctTile)),
    h('div', { className: 'row ct-mid' }, item('k-mute', 'Microphone', () => ctMute(!CC.muted), CC.muted ? '' : 'on', CC.noMic ? 'None' : CC.muted ? 'Muted' : 'On'), item('k-cam', 'Camera', () => ctCamera(!CC.cam), CC.cam ? 'on' : '', CC.cam ? 'On' : 'Off'), item('k-screen', 'Screen', () => ctShare(), CC.screen ? 'on' : '', CC.screen ? 'Sharing' : 'Off'), item('k-play', 'Play together', () => ctPlay(CC.room)), item('k-hang', 'Hang up', () => ctHangUp(), 'go')));
}
// A shared screen can bring the game's sound, in its own element so both play
function ctSounds() { for (const p of CC?.peers.values() || []) { const s = p.screen?.getAudioTracks().length ? p.screen : null; if (s && !p.sound) { p.sound = document.body.appendChild(h('audio', { autoplay: true, hidden: true })); } if (p.sound && p.sound.srcObject !== s) p.sound.srcObject = s; } }
const ctPaintCall = () => { ctSounds(); if (ctTop('ctCall')) drawLayer(); };

function ctRing(room, who, video) {
  if (CTRING?.room === room) return; if (CTRING || CC || dnd()) return ct('missed', { room, name: ctPerson(who).name }); saverStop?.(true); const r = ctRoom(room), name = r?.kind === 'group' ? `${ctPerson(who).name} is calling ${r.name}` : `${ctPerson(who).name} is ${video ? 'video ' : ''}calling`;
  CTRING = { room, who, name, timer: setInterval(() => { if (Date.now() > CTRING.until) { ct('missed', { room, name: ctPerson(who).name }); ctStopRing(); } else Sound.play('ring'); }, 2400), until: Date.now() + 45000 }; Sound.play('ring'); if (booting) endBoot(); setDock(false); if (drag) drop(true);
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace(ctPerson(who), 'big'), h('h2', {}, name)), h('div', { className: 'row' }, item('ans', 'Answer', () => ctAnswer(), 'go'), item('nah', 'Not now', () => ctStopRing())))), 'ans'); Object.assign(layers.at(-1), { ctRing: true, busy: true, close: () => ctStopRing(true) }); ctMenu(); ctOver();
}
function ctAnswer() { if (!CTRING) return; const { room } = CTRING; ctStopRing(); ctCall(room, false, true); }
function ctStopRing(closing) { if (!CTRING) return; clearInterval(CTRING.timer); CTRING = null; if (!closing) { const i = layers.findIndex(l => l.ctRing); if (i >= 0) { layers.splice(i, 1); drawLayer(); if (ctTop('ctRoom')) ctDrawLog(); } } else setTimeout(() => { if (ctTop('ctRoom')) ctDrawLog(); }); ctMenu(); ctOver(); }

function ctHeard(from, room, d) {
  const r = ctRoom(room); if (!r || !r.people.includes(from)) return; const calls = CT.calls[room] ||= new Set(), had = calls.size;
  if (['ring', 'join', 'here'].includes(d.k)) calls.add(from); if (d.k === 'bye') calls.delete(from);
  if (d.k === 'ring') { if (CC?.room === room) { if (ctMe().id < from) ctGive(ctLink(from)); else ctSignal(from, room, { k: 'join' }); } else ctRing(room, from, d.video); }
  if (d.k === 'join' && CC?.room === room) ctGive(ctLink(from)); // whoever is already in the call reaches out to the new person
  if (d.k === 'who' && CC?.room === room) ctSignal(from, room, { k: 'here' });
  if (d.k === 'bye') { if (CC?.room === room && CC.peers.has(from)) ctGone(from); if (CTRING?.room === room && !calls.size) { ct('missed', { room, name: ctPerson(from).name }); ctStopRing(); } }
  if (d.k === 'look' && CC?.room === room) { CC.looks[from] = { cam: d.cam, muted: d.muted, screen: d.screen }; const p = CC.peers.get(from); if (p?.screen && p.screen.id !== d.screen) { p.screen = null; CC.tiles.delete('s' + from); } ctPaintCall(); ctOver(); }
  if (d.k === 'sdp' || d.k === 'ice') {
    if (d.kind === 'play') return ctPlayPeer(from, room, d); if (CC?.room !== room) return; let p = CC.peers.get(from); if (!p) { if (d.k !== 'sdp' || d.d.type !== 'offer') return; p = ctLink(from); ctGive(p); } p.take(d);
  }
  if (d.k[0] === 'p') ctPlayHeard(from, room, d); if (!had !== !calls.size) { if (CT.room === room) ctRoomBar(); ctRedraw(); }
}

// ---------- the menu over a running game, and the overlay ----------
let ctMenuWas = ''; const ctSendable = () => ctRooms().filter(r => r.kind === 'group' || ctOthers(r)[0]?.friend === 'yes').sort((a, b) => (b.last?.sent || '').localeCompare(a.last?.sent || '')).slice(0, 7), ctWho = (game, title, note, id, l = ctSendable()) => ct('menu-ask', { game, title, note, items: l.map(r => ({ name: ctTitle(r), id: id + ':' + r.id })) });
function ctMenu() {
  if (!CT.signedIn) return; const near = ctRooms().filter(r => ctOthers(r).some(p => p.online)).sort((a, b) => (b.last?.sent || '').localeCompare(a.last?.sent || '')).slice(0, 5);
  const items = CTRING ? [['Answer ' + ctPerson(CTRING.who).name, 'answer'], ['Not now', 'nah']] : CC ? [[CC.muted ? 'Unmute' : 'Mute', 'mute'], [CC.cam ? 'Turn camera off' : 'Turn camera on', 'cam'], ['Hang up', 'hang']] : near.length ? [['Call a friend', 'calls']] : []; if (!CTRING && ctSendable().length) items.push(['Ask friends to play', 'ask'], ['Send a screenshot', 'shot'], ['Send an achievement', 'ach']); const s = JSON.stringify(items); if (s === ctMenuWas) return; ctMenuWas = s; ct('menu', { items: items.map(([name, id]) => ({ name, id })) });
}
function ctPicked(id, game) {
  if (id === 'answer') ctAnswer(); if (id === 'nah') ctStopRing(); if (id === 'mute') ctMute(!CC?.muted); if (id === 'cam') ctCamera(!CC?.cam); if (id === 'hang') ctHangUp(); if (id.startsWith('call:')) ctCall(id.slice(5), false);
  const near = () => ctRooms().filter(r => ctOthers(r).some(p => p.online)).slice(0, 7), at = id.indexOf(':'), to = id.slice(at + 1), name = byId(game)?.name; if (id === 'calls') ctWho(game, 'Call', 'Your game keeps running.', 'call', near());
  if (id === 'ask') ctWho(game, 'Ask to play', name || '', 'asked'); if (id.startsWith('asked:') && name) ctInvite(to, name); if (id === 'shot') ctWho(game, 'Send a screenshot to', 'Winii takes it when this menu closes.', 'shot'); if (id.startsWith('shot:')) ct('shot', { room: to });
  if (id === 'ach') ct('ach-list', { game }); if (id.startsWith('ach:')) { CT.ach = CT.achs[+to]; if (CT.ach) ctWho(game, 'Send to', CT.ach, 'achto'); } if (id.startsWith('achto:')) ctTell(to, ctAchText(CT.ach, name));
  if (id === 'play') { if (CC) return ctOpenUp(game, CC.room); const near = ctRooms().filter(r => ctOthers(r).some(p => p.online)).slice(0, 6); if (!near.length) return ct('say-over', { text: 'None of your friends are online' }); ct('menu-ask', { game, title: 'Play with', note: CP?.game === game ? 'They\'ll get an invitation.' : 'The game starts over so friends can join. Save first if you need to.', items: near.map(r => ({ name: ctTitle(r), id: 'open:' + r.id })) }); }
  if (id.startsWith('open:')) ctOpenUp(game, id.slice(5));
}
let ctPop = null, ctPopSig = '';
// Shown while something else is in front: who's talking, with video for those who have it on
function ctOver() {
  const show = !active && (CC || CTRING); if (!show) { ctPopSig = ''; if (ctPop && !CC && !CTRING) { ctPop.close(); ctPop = null; } return ct('over', { on: false }); }
  if (!ctPop || ctPop.closed) { ctPop = window.open('/over.html', 'ctover'); if (!ctPop) return; ctPop.addEventListener?.('load', () => setTimeout(ctDrawOver)); setTimeout(ctDrawOver, 700); return; } ctDrawOver();
}
function ctDrawOver() {
  const d = ctPop?.document, box = d?.querySelector('#over'); if (!box || active || !(CC || CTRING)) return; const rows = [], el = (t, c, x) => { const e = d.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };
  const all = CC ? [...CC.peers.keys(), ctMe().id].map(id => { const me = id === ctMe().id; return { id, p: ctPerson(id), me, look: me ? { cam: CC.cam, muted: CC.muted || CC.noMic } : CC.looks[id] || {}, s: me ? CC.local : CC.peers.get(id).stream }; }) : [], sig = JSON.stringify([CTRING?.name, PLAYED_ON?.id, document.body.dataset.theme, all.map(a => [a.id, a.look, a.p.name, a.p.picture, a.s.getVideoTracks().length])]); if (sig === ctPopSig) return; ctPopSig = sig;
  let tall = 14; d.body.dataset.theme = document.body.dataset.theme; d.body.style.cssText = document.body.style.cssText; const mine = d.querySelector('#mytheme'); if (mine) mine.textContent = $('#mytheme').textContent;
  if (CTRING) { rows.push(el('p', '', CTRING.name)); rows.push(el('small', '', S.games.length && ctGameOn ? 'Press Ctrl + ` to answer' : 'Open Winii to answer')); tall += 72; }
  for (const a of all) {
    const row = el('div', 'ct-orow' + (a.look.cam && a.s.getVideoTracks().length ? ' seen' : '')); row.style.setProperty('--hue', ctHue(a.id));
    if (a.look.cam && a.s.getVideoTracks().length) { const v = el('video', a.me ? 'mirror' : ''); v.autoplay = v.muted = v.playsInline = true; v.srcObject = a.s; v.play().catch(() => { }); row.append(v); tall += 172; }
    else { const f = el('span', 'ct-face'); f.style.setProperty('--hue', ctHue(a.id)); if (a.p.picture) { const i = el('img'); i.src = '/chatii/face/' + a.p.picture; f.append(i, ...[ctLive(a.p.picture)].filter(Boolean)); } else f.append(el('i', '', (a.p.name || '?')[0].toUpperCase())); row.append(f); tall += 48; }
    row.append(el('b', '', a.me ? 'You' : a.p.name)); if (a.look.muted) row.append(el('small', '', 'Muted')); rows.push(row);
  }
  box.replaceChildren(...rows); ct('over', { on: true, w: 220, h: tall });
}
let ctGameOn = false;

// ---------- playing together ----------
let CP = null, CPASK = null; // CP: the game open to friends, or the one I joined
function ctPlay(room) {
  CT.playRoom = room; ct('party-games'); CT.playList = null;
  push(() => { const l = (CT.playList || []).map(byId).filter(Boolean);
    return h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, `Play with ${ctTitle(ctRoom(room))}`), h('p', { className: 'note' }, 'Everyone needs RetroArch and their own copy of the same game. Classic 2D consoles work best.'),
      !CT.playList ? h('p', { className: 'note' }, 'Looking…') : l.length ? h('div', { className: 'friends' }, l.map(g => item('pl-' + g.id, h('span', { className: 'who' }, g.name, h('small', {}, g.source)), () => { back(); ctOpenUp(g.id, room); }, 'friend'))) : h('p', { className: 'note' }, 'None of your games can be played together yet. Add a console like the NES, SNES or Genesis in Emulators and choose RetroArch for it.'))); }, null); Object.assign(layers.at(-1), { busy: true, playing: true });
}
function ctOpenUp(game, room) {
  if (CP?.role === 'host' && CP.game === game && CP.up) { CP.rooms.add(room); return ctInviteTo(room); } if (CP) ctPlayEnd(); CP = { role: 'host', game, rooms: new Set([room]), peers: new Map(), up: false }; toast(`Opening ${byId(game)?.name || 'the game'} to friends…`); ct('party-host', { game });
}
const ctInviteTo = room => ctAll(room, { k: 'play', name: CP.name, core: CP.core, sum: CP.sum, system: CP.system });
function ctPlayEnd(tell = true) {
  if (!CP) return; const p = CP; CP = null; if (tell) { if (p.role === 'host') p.rooms.forEach(r => ctAll(r, { k: 'pend' })); else ctSignal(p.host, p.room, { k: 'pleft' }); ct('party-end'); } p.peers.forEach(x => x.end());
}
function ctChannel(ch, who) {
  ch.binaryType = 'arraybuffer'; const p = CP; ch.onmessage = e => { if (CP !== p) return; const peer = p.role === 'host' ? who : 'host'; if (e.data === 'open' || e.data === 'close') return ct('pipe', { peer, what: e.data }); const b = new Uint8Array(e.data); let s = ''; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096)); ct('pipe', { peer, what: 'data', data: btoa(s) }); };
}
function ctPlayLink(who, room) {
  const p = CP; p.peers.get(who)?.end(); const x = ctPeer('play', room, who, { lost: () => { if (CP === p) { toast(`The game can't reach ${ctPerson(who).name}. One of your networks may be blocking it`, true); if (p.role === 'guest') ctPlayEnd(); else { x.end(); p.peers.delete(who); ct('pipe', { peer: who, what: 'close' }); } } } }); p.peers.set(who, x); return x;
}
function ctPlayPeer(from, room, d) {
  if (!CP) return; let p = CP.peers.get(from); if (!p) { if (CP.role !== 'guest' || CP.host !== from) return; p = ctPlayLink(from, room); p.pc.ondatachannel = e => { p.ch = e.channel; ctChannel(p.ch, from); const go = () => ct('party-join', { game: CP.game }); if (p.ch.readyState === 'open') go(); else p.ch.onopen = go; }; } p.take(d);
}
function ctPlayHeard(from, room, d) {
  if (d.k === 'play') { if (dnd() || CPASK || CP) return; const who = ctPerson(from).name; CPASK = { from, room, ...d }; Sound.play('note'); if (!active) ct('say-over', { text: `${who} wants to play ${d.name}` });
    push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('div', { className: 'ct-id' }, ctFace(ctPerson(from), 'big'), h('div', {}, h('h2', {}, `Play ${d.name}?`), h('p', { className: 'note' }, `${who} opened it to friends${d.system ? ' · ' + d.system : ''}`))), h('div', { className: 'row' }, item('yes', 'Join', () => { const a = CPASK; back(); CP = { role: 'guest', host: from, room, name: d.name, peers: new Map() }; toast('Looking for your copy…'); ct('party-find', { sum: a.sum, core: a.core }); }, 'go'), item('nah', 'Not now', () => back())))), 'yes'); Object.assign(layers.at(-1), { busy: true, asking: true, close: () => { CPASK = null; } }); }
  if (d.k === 'pin' && CP?.role === 'host' && CP.rooms.has(room)) { const p = ctPlayLink(from, room); p.ch = p.pc.createDataChannel('play'); ctChannel(p.ch, from); toast(`${ctPerson(from).name} is joining`); }
  if (d.k === 'pleft' && CP?.role === 'host') { CP.peers.get(from)?.end(); CP.peers.delete(from); ct('pipe', { peer: from, what: 'close' }); }
  if (d.k === 'pend') { if (CPASK?.from === from) { const i = layers.findIndex(l => l.asking); CPASK = null; if (i >= 0) { layers.splice(i, 1); drawLayer(); } } if (CP?.role === 'guest' && CP.host === from) { toast(`${ctPerson(from).name} closed the game`); ctPlayEnd(false); ct('party-end'); } }
}
function ctCallHear(m) {
  if (m.type === 'ctSignal' && m.data?.k) ctHeard(m.from, m.room, m.data);
  if (m.type === 'ctPick') ctPicked(m.id, m.game);
  if (m.type === 'ctAch') { CT.achs = m.list; if (!m.list.length) ct('say-over', { text: `You haven't earned any achievements in ${m.name} yet` }); else ct('menu-ask', { game: m.game, title: 'Send an achievement', note: 'The ones you earned last.', items: m.list.map((name, i) => ({ name, id: 'ach:' + i })) }); }
  if (m.type === 'active') setTimeout(ctOver);
  if (m.type === 'gameBegan') ctGameOn = true; if (m.type === 'gameEnded') { ctGameOn = false; if (CP?.game === m.id && CP.up) ctPlayEnd(); }
  if (m.type === 'ctPipe' && CP) { const p = CP.role === 'host' ? CP.peers.get(m.peer) : CP.peers.get(CP.host); if (p?.ch?.readyState !== 'open') return; if (m.what !== 'data') p.ch.send(m.what); else p.ch.send(Uint8Array.from(atob(m.data), c => c.charCodeAt(0))); }
  if (m.type === 'ctParty') {
    if (m.what === 'games') { CT.playList = m.list; if (ctTop('playing')) { layers.at(-1).focus = 'pl-' + m.list[0]; drawLayer(); } }
    if (m.what === 'up' && CP?.role === 'host' && CP.game === m.game) { Object.assign(CP, { up: true, name: m.name, core: m.core, sum: m.sum, system: m.system }); CP.rooms.forEach(ctInviteTo); toast('Your friends can join now'); }
    if (m.what === 'joined' && CP?.game === m.game) { CP.up = true; toast(`Playing ${CP.name} with ${ctPerson(CP.host).name}`); }
    if (m.what === 'have' && CP?.role === 'guest') { if (!m.game) { toast(`You need the same copy of ${CP.name}, set to open in RetroArch`, true); CP = null; } else { CP.game = m.game; ctSignal(CP.host, CP.room, { k: 'pin' }); } }
  }
}
addEventListener('beforeunload', () => { if (CC) ctHangUp(); });
if (ROLE === 'main') { host?.addEventListener('message', e => ctHear(e.data)); addEventListener('load', () => ct('open')); } // so calls ring without opening Chatii first
