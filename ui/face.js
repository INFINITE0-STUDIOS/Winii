// Cropping, rotating and flipping a profile picture or banner, and plain color banners. Both are saved in the shape they're shown in
const CT_SHAPE = { picture: [320, 320], group: [320, 320], banner: [1350, 275] };
function ctEditFace(m) {
  if (m.crop?.color) return ctPlain(m.crop.hsl);
  const img = new Image(); img.onerror = () => toast('That picture can\'t be used. Try another', true); img.onload = async () => ctCropper(m.kind, img, m.crop || {}, m.room, await ctMoving(m.url)); img.src = m.url;
}
// The frames of a GIF or moving WebP, or null for a picture that doesn't move
async function ctMoving(url) {
  try {
    const data = await (await fetch(url)).arrayBuffer(), b = new Uint8Array(data), at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0)), type = at(0, 'GIF8') ? 'image/gif' : at(0, 'RIFF') && at(8, 'WEBP') ? 'image/webp' : ''; if (!type) return null;
    const d = new ImageDecoder({ data, type }); await d.completed; await d.tracks.ready; return d.tracks.selectedTrack?.animated && d.tracks.selectedTrack.frameCount > 1 ? d : null;
  } catch { return null; }
}
// Every frame, cut the same way, put together as one moving WebP. Long or busy ones are made smaller until they fit, and only the very longest lose some frames
async function ctAnimate(frames, kind, paint) {
  const [w, h_] = CT_SHAPE[kind], n = frames.tracks.selectedTrack.frameCount, least = Math.ceil(n / 900), most = 4.5e6, text = s => [...s].map(c => c.charCodeAt(0)), le = (v, k) => Array.from({ length: k }, (_, i) => Math.floor(v / 256 ** i) & 255), chunk = (name, ...parts) => { const size = parts.reduce((a, p) => a + p.length, 0); return [Uint8Array.from([...text(name), ...le(size, 4)]), ...parts.map(p => Uint8Array.from(p)), new Uint8Array(size & 1)]; };
  for (const [scale, quality, skip] of kind === 'banner' ? [[.6, .8, 1], [.45, .7, 1], [.3, .55, 1], [.3, .5, 2], [.25, .4, 4]] : [[.8, .8, 1], [.6, .7, 1], [.4, .55, 1], [.4, .5, 2], [.3, .4, 4]]) {
    const every = least * skip, W = Math.round(w * scale), H = Math.round(h_ * scale), c = h('canvas', { width: W, height: H }), g = c.getContext('2d', { alpha: false }), out = []; g.imageSmoothingQuality = 'high'; let total = 0, wait = 0;
    for (let i = 0; i < n && total < most; i++) {
      const { image } = await frames.decode({ frameIndex: i }); wait += image.duration / 1000 || 100; if (i % every) { out.at(-1).wait += image.duration / 1000 || 100; wait = 0; image.close(); continue; }
      paint(g, image, scale); image.close(); const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/webp', quality))).arrayBuffer()); let pic = null;
      for (let p = 12; p + 8 <= b.length;) { const size = b[p + 4] + b[p + 5] * 256 + b[p + 6] * 65536 + b[p + 7] * 16777216; if (b[p] === 86 && b[p + 1] === 80 && b[p + 2] === 56 && b[p + 3] !== 88) pic = b.slice(p, p + 8 + size + (size & 1)); p += 8 + size + (size & 1); }
      if (!pic) return null; out.push({ pic, wait }); wait = 0; total += pic.length + 24;
    }
    if (total >= most) continue;
    const body = [...chunk('VP8X', [2, 0, 0, 0, ...le(W - 1, 3), ...le(H - 1, 3)]), ...chunk('ANIM', [0, 0, 0, 0, 0, 0]), ...out.flatMap(f => chunk('ANMF', [0, 0, 0, 0, 0, 0, ...le(W - 1, 3), ...le(H - 1, 3), ...le(Math.max(20, Math.round(f.wait)), 3), 2], f.pic))], size = body.reduce((a, p) => a + p.length, 4);
    const url = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(new Blob([Uint8Array.from([...text('RIFF'), ...le(size, 4), ...text('WEBP')]), ...body])); }); return url.split(',')[1];
  }
  return null;
}
function ctFaceLayer(kind, title, note, view, parts, save, first, room) {
  let saving = false; const keep = async () => { if (saving) return; saving = true; Sound.play('ok'); drawLayer(); const l = layers.at(-1); l.facing(true); let out; try { out = await save(); } catch { out = null; } if (!layers.includes(l)) return; if (!out?.[0]) { l.facing(); return toast(out ? 'That GIF is too long to use. Try a shorter one' : 'That picture can\'t be used. Try another', true); } const [data, crop, plain] = out; ct('face', { kind, room, data, crop, plain }); };
  push(() => h('section', { className: 'panel ct-card' }, h('div', { className: 'scroll' }, h('h2', {}, title), h('p', { className: 'note' }, note), view, parts(), h('div', { className: 'row' }, item('save', saving ? 'Saving…' : 'Save', keep, 'go'), item('no', 'Cancel', () => back())))), first);
  Object.assign(layers.at(-1), { facing: still => { if (!still) saving = false; drawLayer(); }, sliders: true, busy: true, enter: keep });
}
const ctSlide = (k, name, max, step, by, value, go) => h('label', { className: 'field slide-row' }, name, h('span', { className: 'item box', data: { f: '', k, step: by } }, h('input', { type: 'range', min: k === 'zoom' ? 1 : 0, max, step, value, ariaLabel: name, oninput: e => go(+e.target.value) })));
const ctJpeg = c => c.toDataURL('image/jpeg', .9).split(',')[1];

function ctCropper(kind, img, was, room, frames) {
  const [w, h_] = CT_SHAPE[kind], less = Math.min(1, 3000 / Math.max(img.naturalWidth, img.naturalHeight)), pic = h('canvas', { width: Math.max(1, Math.round(img.naturalWidth * less)), height: Math.max(1, Math.round(img.naturalHeight * less)) }); pic.getContext('2d').drawImage(img, 0, 0, pic.width, pic.height);
  const d = { x: .5, y: .5, z: 1, turn: 0, flip: false, ...was }, view = h('canvas', { className: 'cropbox ct-crop ' + (kind === 'group' ? 'picture' : kind), width: w, height: h_ }), g = view.getContext('2d'); g.imageSmoothingQuality = 'high';
  const size = () => { const [a, b] = d.turn % 2 ? [pic.height, pic.width] : [pic.width, pic.height], s = Math.max(w / a, h_ / b) * d.z; return [a * s, b * s, s]; };
  const edge = (full, shown) => Math.min(.5, shown / full / 2), hold = (v, e) => Math.max(e, Math.min(1 - e, v)), part = (v, e) => e > .4999 ? 50 : (v - e) / (1 - 2 * e) * 100;
  const put = (g, from, k) => { const [a, b, s] = size(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h_); g.scale(k, k); g.translate(w / 2 - (d.x - .5) * a, h_ / 2 - (d.y - .5) * b); if (d.flip) g.scale(-1, 1); g.rotate(d.turn * Math.PI / 2); g.scale(s, s); g.drawImage(from, -pic.width / 2, -pic.height / 2, pic.width, pic.height); };
  const paint = () => {
    const [a, b] = size(), ex = edge(a, w), ey = edge(b, h_); d.x = hold(d.x, ex); d.y = hold(d.y, ey);
    put(g, pic, 1);
    for (const [k, v] of [['zoom', d.z], ['side', part(d.x, ex)], ['up', part(d.y, ey)]]) { const e = $(`#overlay [data-k="${k}"] input`); if (e) e.value = v; }
  };
  const slide = (i, full, shown) => v => { const e = edge(size()[full], shown); d[i] = e + v / 100 * (1 - 2 * e); paint(); };
  let from = null; const done = () => from = null;
  view.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, y: e.clientY, cx: d.x, cy: d.y }; view.setPointerCapture(e.pointerId); e.stopPropagation(); });
  view.addEventListener('pointermove', e => { if (!from) return; const [a, b] = size(), k = w / view.clientWidth; d.x = from.cx - (e.clientX - from.x) * k / a; d.y = from.cy - (e.clientY - from.y) * k / b; paint(); });
  view.addEventListener('pointerup', done); view.addEventListener('pointercancel', done);
  ctFaceLayer(kind, kind === 'banner' ? 'Edit banner' : 'Edit picture', 'Drag the picture to move it, or use the sliders.' + (frames ? ' It plays when someone hovers over it.' : ''), view, () => [
    ctSlide('zoom', 'Zoom', 4, .02, .1, d.z, v => { d.z = v; paint(); }), ctSlide('side', 'Left and right', 100, .5, 4, 50, slide('x', 0, w)), ctSlide('up', 'Up and down', 100, .5, 4, 50, slide('y', 1, h_)),
    h('div', { className: 'row' }, item('turn', 'Rotate', () => { Sound.play('ok'); [d.x, d.y] = [1 - d.y, d.x]; d.turn = (d.turn + (d.flip ? 3 : 1)) % 4; paint(); }), item('flip', 'Flip', () => { Sound.play('ok'); d.x = 1 - d.x; d.flip = !d.flip; paint(); }))], async () => [frames ? await ctAnimate(frames, kind, put) : ctJpeg(view), { ...d }], 'zoom', room); paint();
  const l = layers.at(-1), again = l.facing; l.facing = still => { again(still); paint(); };
}

function ctPlain(hsl) {
  hsl = [...(hsl || [ctHue(ctMe().id), 62, 42])]; const view = h('div', { className: 'cropbox ct-crop banner plain' });
  const paint = () => { const [a, b, c] = hsl, at = (x, y, z) => `hsl(${x} ${y}% ${z}%)`; view.style.background = fromHsl(hsl); [`linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map(x => at(x, 90, 55)).join()})`, `linear-gradient(90deg,${at(a, 0, c)},${at(a, 100, c)})`, `linear-gradient(90deg,#000,${at(a, b, 50)},#fff)`].forEach((t, i) => { const e = $(`#overlay [data-k="h${i}"] input`); if (e) e.style.background = t; }); };
  const slide = (i, name, max, by) => ctSlide('h' + i, name, max, 1, by, hsl[i], v => { hsl[i] = v; paint(); });
  ctFaceLayer('banner', 'Plain color banner', 'Use the sliders to pick a color.', view, () => [slide(0, 'Color', 359, 6), slide(1, 'Strength', 100, 4), slide(2, 'Brightness', 100, 4)], () => { const c = h('canvas', { width: 1350, height: 275 }), g = c.getContext('2d'); g.fillStyle = fromHsl(hsl); g.fillRect(0, 0, 1350, 275); return [ctJpeg(c), { color: fromHsl(hsl), hsl }, true]; }, 'h0'); paint();
  const l = layers.at(-1), again = l.facing; l.facing = still => { again(still); paint(); };
}
