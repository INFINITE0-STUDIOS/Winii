// Cropping pictures, and cutting and cropping videos. What's made is saved as a new file, so the original stays.
const CUTS = [['free', 'Free', 0], ['whole', 'Whole picture', 0], ['sq', 'Square', 1], ['wide', '16:9', 16 / 9], ['tall', '9:16', 9 / 16], ['old', '4:3', 4 / 3]], editTime = s => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };
let ED = null;
const canEdit = p => p.video || !/\.gif$/i.test(p.file); // cropping would stop a GIF from moving
function openEdit(p) {
  const E = ED = { p, x: 0, y: 0, w: 1, h: 1, shape: 'free', ar: 0, from: 0, to: 0, long: 0, busy: false, percent: 0 }, src = photoUrl(p, 'full'); VID?.el.pause();
  const m = E.media = p.video ? h('video', { src, preload: 'auto', draggable: false }) : h('img', { src, alt: '', draggable: false }), size = () => p.video ? [m.videoWidth, m.videoHeight] : [m.naturalWidth, m.naturalHeight];
  const box = h('div', { className: 'edbox' }, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(d => h('i', { className: 'edh ' + d, data: { d } }))), stage = h('div', { className: 'edstage' }, m, box);
  const put = (k, v) => { const e = $(`#overlay [data-k="${k}"] input`); if (e) e.value = v; }, say = (k, t) => { const e = $(`#overlay [data-say="${k}"]`); if (e) e.textContent = t; };
  const most = () => { const [W, H] = size(), a = (E.ar || (E.w * W) / (E.h * H)) * H / W; return a > 1 ? [1, 1 / a] : [a, 1]; }, least = () => { const [W, H] = size(), n = p.video ? 160 : 16; return [Math.min(1, n / W), Math.min(1, n / H)]; };
  const keep = () => { E.w = Math.min(1, E.w); E.h = Math.min(1, E.h); E.x = Math.max(0, Math.min(1 - E.w, E.x)); E.y = Math.max(0, Math.min(1 - E.h, E.y)); };
  const paint = () => {
    const [W, H] = size(), a = stage.clientWidth, b = stage.clientHeight; if (!W || !a) return; keep(); const k = Math.min(a / W, b / H), w = W * k, h_ = H * k, l = (a - w) / 2, t = (b - h_) / 2; E.shown = [w, h_];
    Object.assign(m.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h_ + 'px' }); Object.assign(box.style, { left: l + E.x * w + 'px', top: t + E.y * h_ + 'px', width: E.w * w + 'px', height: E.h * h_ + 'px' }); box.classList.toggle('held', !!E.ar);
    put('ez', E.w / most()[0] * 100); put('ex', E.w > .999 ? 50 : E.x / (1 - E.w) * 100); put('ey', E.h > .999 ? 50 : E.y / (1 - E.h) * 100); say('size', `${Math.round(E.w * W)} × ${Math.round(E.h * H)}`);
    if (p.video) { put('es', E.from); put('ee', E.to); say('es', editTime(E.from)); say('ee', editTime(E.to)); say('long', `${editTime(E.to - E.from)} long`); }
  };
  const resize = (cx, cy, w, h_) => { E.w = w; E.h = h_; E.x = cx - w / 2; E.y = cy - h_ / 2; paint(); }, scale = v => { const [a, b] = most(), [lw, lh] = least(), s = Math.min(1, Math.max(v / 100, lw / a, lh / b)); resize(E.x + E.w / 2, E.y + E.h / 2, a * s, b * s); };
  const shape = ([k, , ar]) => { if (!size()[0]) return; Sound.play('ok'); E.shape = k === 'whole' ? 'free' : k; E.ar = ar; if (k === 'whole') resize(.5, .5, 1, 1); else if (ar) { const [a, b] = most(); resize(E.x + E.w / 2, E.y + E.h / 2, a, b); } layers.at(-1).focus = 'sh-' + k; drawLayer(); };
  // Dragging inside moves it, and dragging an edge or a corner changes its size
  let g = null;
  box.addEventListener('pointerdown', e => { if (e.button || E.busy) return; e.stopPropagation(); e.preventDefault(); g = { d: e.target.dataset.d || '', px: e.clientX, py: e.clientY, x: E.x, y: E.y, w: E.w, h: E.h }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    if (!g) return; const dx = (e.clientX - g.px) / E.shown[0], dy = (e.clientY - g.py) / E.shown[1], [lw, lh] = least(); if (!g.d) { E.x = g.x + dx; E.y = g.y + dy; return paint(); }
    const L = g.d.includes('w'), T = g.d.includes('n'), side = L || g.d.includes('e'), up = T || g.d.includes('s'), r = g.x + g.w, b = g.y + g.h, wide = L ? r : 1 - g.x, high = T ? b : 1 - g.y; let w = side ? Math.max(lw, Math.min(wide, g.w + (L ? -dx : dx))) : g.w, h_ = up ? Math.max(lh, Math.min(high, g.h + (T ? -dy : dy))) : g.h;
    if (E.ar) { const [a, c] = most(), k = a / c; w = Math.max(w, h_ * k); w = Math.min(Math.max(w, lw, lh * k), wide, high * k); h_ = w / k; }
    E.w = w; E.h = h_; E.x = L ? r - w : g.x; E.y = T ? b - h_ : g.y; paint();
  });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => g = null);
  const slide = (k, name, max, by, go, tell) => h('label', { className: 'field slide-row' }, h('span', { className: 'edname' }, name, tell ? h('b', { data: { say: k } }) : null), h('span', { className: 'item box', data: { f: '', k, step: by } }, h('input', { type: 'range', min: 0, max, step: k === 'es' || k === 'ee' ? .1 : .5, value: 0, ariaLabel: name, oninput: e => { if (!E.busy) go(+e.target.value); paint(); } })));
  const seek = t => { m.pause(); m.currentTime = t; }, gap = () => Math.min(.5, E.long);
  const play = () => { Sound.play('ok'); if (!m.paused) return m.pause(); if (m.currentTime < E.from || m.currentTime >= E.to - .05) m.currentTime = E.from; m.play(); }, watch = () => { if (ED !== E) return; if (!m.paused && m.currentTime >= E.to) { m.pause(); m.currentTime = E.to; } const b = $('#overlay [data-k=eplay]'); if (b) b.textContent = m.paused ? 'Play' : 'Pause'; const now = $('#overlay [data-say=now]'); if (now) now.textContent = editTime(m.currentTime); requestAnimationFrame(watch); };
  const changed = () => E.w < .999 || E.h < .999 || (p.video && (E.from > .05 || E.to < E.long - .05));
  const save = () => {
    if (E.busy || !size()[0]) return; if (!changed()) return toast(p.video ? 'Cut or crop it first' : 'Crop it first', true); Sound.play('ok'); E.busy = true; m.pause?.(); const [W, H] = size();
    if (p.video) photoDo('edit', p, { start: E.from, end: E.to, x: E.x, y: E.y, w: E.w, h: E.h, vw: W, vh: H });
    else { const w = Math.max(1, Math.round(E.w * W)), h_ = Math.max(1, Math.round(E.h * H)), png = !/\.jpe?g$/i.test(p.file), c = h('canvas', { width: w, height: h_ }); c.getContext('2d').drawImage(m, Math.round(E.x * W), Math.round(E.y * H), w, h_, 0, 0, w, h_); photoDo('crop', p, { png, data: c.toDataURL(png ? 'image/png' : 'image/jpeg', .95).split(',')[1] }); }
    drawLayer();
  };
  push(() => { setTimeout(paint); return h('section', { className: 'editor' }, stage, h('div', { className: 'scroll edtools' },
    p.video ? h('div', { className: 'edrow' }, item('eplay', 'Play', play), slide('es', 'Start ', E.long, .1, v => { E.from = Math.max(0, Math.min(v, E.to - gap())); seek(E.from); }, true), slide('ee', 'End ', E.long, .1, v => { E.to = Math.min(E.long, Math.max(v, E.from + gap())); seek(Math.max(0, E.to - .05)); }, true), h('span', { className: 'edsay' }, h('b', { data: { say: 'now' } }), h('span', { data: { say: 'long' } }))) : null,
    h('div', { className: 'edrow' }, CUTS.map(s => item('sh-' + s[0], s[0] === 'whole' && p.video ? 'Whole video' : s[1], () => shape(s), s[0] === E.shape ? 'on' : '')), h('span', { className: 'edsay' }, h('b', { data: { say: 'size' } }))),
    h('div', { className: 'edrow' }, slide('ez', 'Size', 100, 2, scale), slide('ex', 'Left and right', 100, 2, v => E.x = v / 100 * (1 - E.w)), slide('ey', 'Up and down', 100, 2, v => E.y = v / 100 * (1 - E.h)), item('esave', E.busy ? p.video ? `Saving… ${E.percent}%` : 'Saving…' : 'Save as new', save, 'go'), item('eno', 'Cancel', () => back())))); }, 'sh-free');
  Object.assign(layers.at(-1), { page: true, editor: true, sliders: true, busy: true, close: () => { removeEventListener('resize', paint); if (E.busy && p.video) send('editStop'); m.pause?.(); if (p.video) { m.removeAttribute('src'); m.load(); } ED = null; } });
  const ready = () => { if (p.video) { E.long = E.to = m.duration; if (!isFinite(m.duration)) { m.ondurationchange = () => { if (isFinite(m.duration)) { m.ondurationchange = null; m.currentTime = 0; ready(); } }; m.currentTime = 1e7; return; } requestAnimationFrame(watch); drawLayer(); } paint(); }, fail = () => { if (ED === E) { toast(p.video ? 'Winii can\'t open this video' : 'Winii can\'t open this picture', true); back(); } };
  m[p.video ? 'onloadedmetadata' : 'onload'] = ready; m.onerror = fail; addEventListener('resize', paint); if (!p.video && m.complete && m.naturalWidth) ready();
}
function editMessage(m) {
  if (m.type === 'editing') { if (ED?.busy) { ED.percent = m.percent; const b = $('#overlay [data-k=esave]'); if (b) b.textContent = `Saving… ${m.percent}%`; } return; }
  if (m.error) { toast(m.error, true); if (ED) { ED.busy = false; drawLayer(); } return; } if (!m.file) return; const video = /\.(mp4|webm|mov)$/i.test(m.file);
  if (ED) { ED.busy = false; const l = layers.find(l => l.editor), v = layers.find(l => l.viewer); layers.splice(layers.indexOf(l), 1); l.close(); const g = layers.find(l => l.gallery); if (g) g.focus = 'ph-' + m.file; if (v) v.viewer = m.file; drawLayer(); }
  Sound.play('note'); toast(video ? 'Saved as a new video' : 'Saved as a new picture');
}
// The picture a video is showing, or one from near its start
async function videoFrame(p) {
  const v = VID?.file === p.file && VID.el.readyState > 1 ? VID.el : await new Promise((yes, no) => { const e = h('video', { src: photoUrl(p, 'full'), muted: true, preload: 'auto' }); e.onerror = no; e.onloadeddata = () => { e.onseeked = () => yes(e); e.currentTime = Math.min(1, (e.duration || 0) / 2); }; });
  const c = h('canvas', { width: v.videoWidth, height: v.videoHeight }); c.getContext('2d').drawImage(v, 0, 0); return c.toDataURL('image/jpeg', .93).split(',')[1];
}

// ---------- captions, made on this PC ----------
let CAPS = null, SPEECH = null; const capsOn = () => S.settings.captions === true;
function setCaps(on) { S.settings.captions = on; setting('captions', on); if (!on) { send('captions', { op: 'stop' }); if (CAPS && !CAPS.done) CAPS = null; } paintCaps(); }
function askCaps(p) { if (!p?.video || !capsOn() || CAPS?.file === p.file) return paintCaps(); CAPS = { file: p.file, v: p.v, cues: [] }; send('captions', { op: 'make', file: p.file }); paintCaps(); }
function paintCaps() {
  const on = capsOn(), b = $('.viewer [data-k=v-cap]'), note = $('.viewer .capsay'); if (b) { b.classList.toggle('on', on); b.querySelector('em').textContent = on ? 'On' : 'Off'; } if (note) note.hidden = !(on && CAPS && CAPS.file === VID?.file && !CAPS.done && !CAPS.need);
  const t = VID?.track; if (!t) return; if ((t.mode === 'showing') !== on) t.mode = on ? 'showing' : 'hidden'; const cues = CAPS?.file === VID.file ? CAPS.cues : []; if (VID.cues === cues.length + CAPS?.file) return; VID.cues = cues.length + CAPS?.file;
  if (t.mode === 'disabled') t.mode = 'hidden'; for (const c of [...t.cues || []]) t.removeCue(c); for (const c of cues) { const q = new VTTCue(c.s, c.e, c.t.replace(/&/g, '&amp;').replace(/</g, '&lt;')); q.snapToLines = false; q.line = 74; t.addCue(q); }
}
function captionsMessage(m) {
  if (CAPS?.file !== m.file) return; if (m.need) { CAPS.need = true; paintCaps(); return offerSpeech(); } if (m.error) { CAPS.done = true; paintCaps(); return toast(m.error, true); }
  CAPS.cues = m.cues; CAPS.done = !!m.done; paintCaps(); if (m.done && !m.cues.length) toast('Nobody talks in this video, so there are no captions');
}
function offerSpeech() {
  SPEECH = { percent: -1 }; let fine = false;
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Get captions'), h('p', {}, 'Winii makes captions with Whisper, a free speech program. It needs to download a 190 MB file once. After that it works on this PC, and your videos are never sent anywhere.'),
    h('div', { className: 'row' }, item('sp-get', SPEECH.percent >= 0 ? `Downloading… ${SPEECH.percent}%` : 'Download', () => { if (SPEECH.percent >= 0) return; Sound.play('ok'); SPEECH.percent = 0; send('captions', { op: 'get' }); drawLayer(); }, 'go'), item('sp-no', SPEECH.percent >= 0 ? 'Cancel' : 'Not now', () => back())))), 'sp-get');
  Object.assign(layers.at(-1), { speech: true, done: () => { fine = true; }, close: () => { SPEECH = null; if (!fine) { send('captions', { op: 'stopGet' }); CAPS = null; setCaps(false); } } });
}
function speechMessage(m) {
  const l = layers.at(-1)?.speech && layers.at(-1); if (m.percent >= 0) { if (SPEECH) { SPEECH.percent = m.percent; const b = $('#overlay [data-k=sp-get]'); if (b) b.textContent = `Downloading… ${m.percent}%`; } return; }
  if (m.error) { toast(m.error, true); if (SPEECH) { SPEECH.percent = -1; if (l) drawLayer(); } return; }
  if (m.ready && l) { l.done(); CAPS = null; back(); toast('Captions are ready to use'); askCaps((PHOTOS || []).find(p => p.file === layers.at(-1)?.viewer)); }
}
function clipped(m) { if (m.ok) { Sound.play('note'); toast('Clip saved to your gallery'); } else toast(m.text, true); }
function filesAdded(m) { const what = m.videos ? 'video' : 'picture'; toast(m.n === 1 ? `${m.videos ? 'Video' : 'Picture'} added` : `${m.n} ${what}s added`); const g = layers.find(l => l.gallery); if (g && m.file) { g.focus = 'ph-' + m.file; vidLook = ''; favsOnly = false; if (layers.at(-1) === g) { g.drawn = false; drawLayer(); } } }
