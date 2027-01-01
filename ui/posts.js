// Posts on Chatii profiles: writing, a drawing or a picture, with likes and comments. Only the writer's friends can see them
const ctPostOf = (who, id) => CT.posts[who]?.list.find(p => p.id === id) || (CT.onePost?.id === id ? CT.onePost : null), ctPostPicture = p => '/chatii/post/' + p.picture;
function ctPostList(who) {
  const x = CT.posts[who], mine = who === ctMe().id;
  return [h('h3', {}, 'Posts'), !x ? h('p', { className: 'note' }, 'Loading…') : x.list.length ? h('div', { className: 'ct-posts' }, x.list.map(p => ctPostStrip(p)), x.more ? item('p-more', 'Show older posts', () => ctRun('posts', { p: who, before: x.list.at(-1).made }, 'posts+:' + who)) : null) : h('p', { className: 'note' }, mine ? 'Nothing yet. Only your friends can see what you post.' : 'No posts yet.')];
}
function ctPostStrip(p, open) {
  const mine = p.author === ctMe().id, pic = p.picture ? h('button', { className: 'item ct-media', tabIndex: -1, ariaLabel: 'Open picture', data: { f: '', k: 'pp-' + p.id }, onclick: () => ctView({ file_type: 'image/jpeg' }, ctPostPicture(p)) }, h('img', { src: ctPostPicture(p), alt: '', draggable: false, onerror: e => e.target.remove() })) : null;
  return h('div', { className: 'ct-post' }, pic && !p.drawing ? h('div', { className: 'ct-plain' }, h('small', {}, h('b', {}, ctPerson(p.author).name), ' · ', ctTime(p.made)), pic, p.body ? h('p', {}, p.body) : null) : h('div', { className: 'ct-strip' + (p.drawing ? ' drawn' : ''), style: `--hue:${ctHue(p.author)}` }, h('span', { className: 'ct-tab' }, ctPerson(p.author).name), h('div', { className: 'ct-paper' }, p.drawing ? h('img', { className: 'ct-ink', src: 'data:image/png;base64,' + p.drawing, alt: 'Drawing', draggable: false }) : null, p.body ? h('p', {}, p.body) : null), h('small', {}, ctTime(p.made))), p.drawing ? pic : null,
    h('div', { className: 'row' }, item('pl-' + p.id, [p.liked ? '♥' : '♡', ' ', p.likes === 1 ? '1 like' : `${p.likes} likes`], () => ctLike(p), p.liked ? 'on' : ''), open ? null : item('pc-' + p.id, p.comments === 1 ? '1 comment' : p.comments ? `${p.comments} comments` : 'Comment', () => ctPostPage(p.author, p.id)), mine ? item('pd-' + p.id, 'Delete', () => ctAsk('Delete this post?', 'Its likes and comments go too.', 'Delete', () => { if (layers.at(-1)?.post === p.id) back(); ct('unpost', { id: p.id }); })) : null));
}
function ctLike(p) { Sound.play(p.liked ? 'back' : 'fav'); p.liked = !p.liked; p.likes += p.liked ? 1 : -1; ctRun('like_post', { pid: p.id, on_in: p.liked }); const l = layers.at(-1); if (document.activeElement?.tagName === 'INPUT') document.activeElement.blur(); l.focus = 'pl-' + p.id; drawLayer(); }

// ---------- one post with its comments ----------
function ctPostPage(who, id) {
  CT.form.comment = ''; const go = () => { const t = CT.form.comment.trim(); if (!t) return; CT.form.comment = ''; const e = $('#overlay [data-k=f-comment] input'); if (e) e.value = ''; ctRun('add_comment', { cid: crypto.randomUUID(), pid: id, text_in: t }, 'commented:' + id); };
  push(() => { const p = ctPostOf(who, id); return h('section', { className: 'panel ct-card' }, h('div', { className: 'scroll' }, p ? [ctPostStrip(p, true), h('h3', {}, 'Comments'), h('div', { className: 'ct-comments' }, ctComments(p)), ctField('comment', 'Write a comment', { maxLength: 500, spellcheck: true }), h('div', { className: 'row' }, item('go', 'Send', go, 'go'))] : h('p', { className: 'swait' }, CT.postGone === id ? 'This post was deleted.' : 'Loading…'))); }, 'f-comment'); Object.assign(layers.at(-1), { ct: true, post: id, enter: go });
  CT.postGone = ''; ctRun('posts', { p: who, one: id }, 'post:' + id); ctRun('comments', { pid: id }, 'comments:' + id);
}
function ctComments(p) {
  const l = CT.comments[p.id]; if (!l) return [h('p', { className: 'note' }, 'Loading…')]; if (!l.length) return [h('p', { className: 'note' }, 'No comments yet.')];
  return l.map(c => item('co-' + c.id, [ctFace({ id: c.person, name: c.name, picture: c.picture }), h('span', { className: 'who' }, h('small', {}, `${c.name} · ${ctTime(c.made)}`), c.body)], () => ctCommentMenu(p, c), 'friend ct-room ct-comment'));
}
function ctCommentMenu(p, c) {
  const me = c.person === ctMe().id, known = ctPeople().some(x => x.id === c.person); CT.met[c.person] = { id: c.person, name: c.name, username: c.username };
  sheet(c.name, () => [item('o-copy', 'Copy', does(() => ct('copy', { text: c.body }))), me ? null : known ? item('o-see', 'View profile', does(() => ctPersonPage(c.person))) : [item('o-block', 'Block', does(() => ctAskBlock(c.person))), item('o-report', 'Report', does(() => ctReport(c.person)))], me || p.author === ctMe().id ? item('o-del', 'Delete comment', does(() => ctRun('delete_comment', { cid: c.id }, 'commented:' + p.id))) : null].flat().filter(Boolean), 'o-copy');
}

// ---------- writing one ----------
function ctNewPost() {
  const P = { id: crypto.randomUUID(), pic: null, busy: false }, go = () => {
    if (P.busy) return; const text = P.pad.text.trim(), drawing = ctInk(P.pad); if (drawing === null) return toast('That drawing has too much in it to post. Try a simpler one', true); if (!text && !drawing && !P.pic) return toast('Write, draw or add a picture first', true);
    P.busy = true; Sound.play('ok'); ct('post', { id: P.id, text, drawing, data: P.pic ? P.pic.split(',')[1] : '' }); drawLayer();
  };
  P.pad = ctPad('', { go, add: () => ctFrom(() => ct('post-pick'), l => ctPostPic('/photo/full/' + encodeURIComponent(l[0])), false, ctStill) });
  push(() => { P.pad.el.querySelectorAll('[data-k]').forEach(e => e.dataset.f = ''); return h('section', { className: 'shop ct ct-chat' }, h('div', { className: 'shead' }, h('div', { className: 'ct-title' }, ctFace({ ...ctMe(), friend: '' }), h('h2', {}, 'New post')), h('div', { className: 'ct-acts' }, item('no', 'Cancel', () => back()))),
    h('div', { className: 'ct-log ct-new-post' }, P.busy ? h('p', { className: 'swait' }, 'Posting…') : P.pic ? [h('img', { src: P.pic, alt: 'Your picture', draggable: false }), item('unpic', 'Remove picture', () => { P.pic = null; layers.at(-1).focus = 'write'; drawLayer(); })] : h('p', { className: 'swait' }, 'Only your friends can see this.')), P.pad.el); }, 'write');
  Object.assign(layers.at(-1), { busy: true, page: true, enter: go, grab: P.pad.grab, goBack: P.pad.letGo, posting: () => { P.busy = false; drawLayer(); }, picture: d => { P.pic = d; drawLayer(); } });
}
// Made smaller before it's sent, which also leaves out hidden details like where it was taken
function ctPostPic(url) {
  const l = layers.findLast(x => x.picture); if (!l) return; const i = new Image(); i.onerror = () => toast('That picture can\'t be used. Try another', true);
  i.onload = () => { let most = 1600, d = ''; do { const s = Math.min(1, most / Math.max(i.naturalWidth, i.naturalHeight)), c = h('canvas', { width: Math.max(1, Math.round(i.naturalWidth * s)), height: Math.max(1, Math.round(i.naturalHeight * s)) }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); d = c.toDataURL('image/jpeg', .82); most *= .75; } while (d.length > 900000 && most > 500); l.picture(d); }; i.src = url;
}

// ---------- answers from the server ----------
function ctPostDid(m) {
  const t = m.tag || '', id = t.slice(t.indexOf(':') + 1), list = m.result || [], shown = ctTop('post') === id;
  if (t.startsWith('posts:')) { CT.posts[id] = { list, more: list.length === 20 }; ctRedraw(); }
  if (t.startsWith('posts+:')) { const x = CT.posts[id]; if (x) { const have = new Set(x.list.map(p => p.id)); x.list.push(...list.filter(p => !have.has(p.id))); x.more = list.length === 20; ctRedraw(); } }
  if (t.startsWith('post:')) { const p = list[0]; if (p) { CT.onePost = p; const x = CT.posts[p.author]?.list, i = x ? x.findIndex(y => y.id === id) : -1; if (i >= 0) x[i] = p; } else CT.postGone = id; ctRedraw(); }
  if (t.startsWith('comments:')) { CT.comments[id] = list; const b = shown && $('#overlay .ct-comments'), p = Object.values(CT.posts).flatMap(x => x.list).find(x => x.id === id) || CT.onePost; if (p?.id === id) p.comments = list.length; if (b && p) { const f = focused()?.dataset.k; b.replaceChildren(...ctComments(p)); const e = f && [...b.querySelectorAll('[data-k]')].find(x => x.dataset.k === f); if (e) e.classList.add('focus'); } }
  if (t.startsWith('commented:')) ctRun('comments', { pid: id }, 'comments:' + id);
  if (t === 'posted') { const i = layers.findIndex(l => l.posting); if (i >= 0) { layers.splice(i, 1); drawLayer(); } toast('Posted'); } if (t === 'posted' || t === 'unposted') ctRun('posts', { p: ctMe().id }, 'posts:' + ctMe().id);
}
function ctPostHeard(b) { ctRun('posts', { p: ctMe().id, one: b.id }, 'post:' + b.id); if (ctTop('post') === b.id) ctRun('comments', { pid: b.id }, 'comments:' + b.id); }
