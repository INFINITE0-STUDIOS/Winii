// Cropping, rotating and flipping a profile picture or banner, and plain color banners. Both are saved in the shape they're shown in
const CT_SHAPE = { picture: [320, 320], group: [320, 320], banner: [1350, 275] };
function ctEditFace(m) {
  if (m.crop?.color) return ctPlain(m.crop.hsl);
  const img = new Image(); img.onerror = () => toast('That picture can\'t be used. Try another', true); img.onload = () => ctCropper(m.kind, img, m.crop || {}, m.room); img.src = m.url;
}
function ctFaceLayer(kind, title, note, view, parts, save, first, room) {
  let saving = false; const keep = () => { if (saving) return; saving = true; Sound.play('ok'); const [data, crop, plain] = save(); ct('face', { kind, room, data, crop, plain }); drawLayer(); };
  push(() => h('section', { className: 'panel ct-card' }, h('div', { className: 'scroll' }, h('h2', {}, title), h('p', { className: 'note' }, note), view, parts(), h('div', { className: 'row' }, item('save', saving ? 'Saving…' : 'Save', keep, 'go'), item('no', 'Cancel', () => back())))), first);
  Object.assign(layers.at(-1), { facing: () => { saving = false; drawLayer(); }, sliders: true, busy: true, enter: keep });
}
const ctSlide = (k, name, max, step, by, value, go) => h('label', { className: 'field slide-row' }, name, h('span', { className: 'item box', data: { f: '', k, step: by } }, h('input', { type: 'range', min: k === 'zoom' ? 1 : 0, max, step, value, ariaLabel: name, oninput: e => go(+e.target.value) })));
const ctJpeg = c => c.toDataURL('image/jpeg', .9).split(',')[1];

function ctCropper(kind, img, was, room) {
  const [w, h_] = CT_SHAPE[kind], less = Math.min(1, 3000 / Math.max(img.naturalWidth, img.naturalHeight)), pic = h('canvas', { width: Math.max(1, Math.round(img.naturalWidth * less)), height: Math.max(1, Math.round(img.naturalHeight * less)) }); pic.getContext('2d').drawImage(img, 0, 0, pic.width, pic.height);
  const d = { x: .5, y: .5, z: 1, turn: 0, flip: false, ...was }, view = h('canvas', { className: 'cropbox ct-crop ' + (kind === 'group' ? 'picture' : kind), width: w, height: h_ }), g = view.getContext('2d'); g.imageSmoothingQuality = 'high';
  const size = () => { const [a, b] = d.turn % 2 ? [pic.height, pic.width] : [pic.width, pic.height], s = Math.max(w / a, h_ / b) * d.z; return [a * s, b * s, s]; };
  const edge = (full, shown) => Math.min(.5, shown / full / 2), hold = (v, e) => Math.max(e, Math.min(1 - e, v)), part = (v, e) => e > .4999 ? 50 : (v - e) / (1 - 2 * e) * 100;
  const paint = () => {
    const [a, b, s] = size(), ex = edge(a, w), ey = edge(b, h_); d.x = hold(d.x, ex); d.y = hold(d.y, ey);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h_); g.translate(w / 2 - (d.x - .5) * a, h_ / 2 - (d.y - .5) * b); if (d.flip) g.scale(-1, 1); g.rotate(d.turn * Math.PI / 2); g.scale(s, s); g.drawImage(pic, -pic.width / 2, -pic.height / 2);
    for (const [k, v] of [['zoom', d.z], ['side', part(d.x, ex)], ['up', part(d.y, ey)]]) { const e = $(`#overlay [data-k="${k}"] input`); if (e) e.value = v; }
  };
  const slide = (i, full, shown) => v => { const e = edge(size()[full], shown); d[i] = e + v / 100 * (1 - 2 * e); paint(); };
  let from = null; const done = () => from = null;
  view.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, y: e.clientY, cx: d.x, cy: d.y }; view.setPointerCapture(e.pointerId); e.stopPropagation(); });
  view.addEventListener('pointermove', e => { if (!from) return; const [a, b] = size(), k = w / view.clientWidth; d.x = from.cx - (e.clientX - from.x) * k / a; d.y = from.cy - (e.clientY - from.y) * k / b; paint(); });
  view.addEventListener('pointerup', done); view.addEventListener('pointercancel', done);
  ctFaceLayer(kind, kind === 'banner' ? 'Edit banner' : 'Edit picture', 'Drag the picture to move it, or use the sliders.', view, () => [
    ctSlide('zoom', 'Zoom', 4, .02, .1, d.z, v => { d.z = v; paint(); }), ctSlide('side', 'Left and right', 100, .5, 4, 50, slide('x', 0, w)), ctSlide('up', 'Up and down', 100, .5, 4, 50, slide('y', 1, h_)),
    h('div', { className: 'row' }, item('turn', 'Rotate', () => { Sound.play('ok'); [d.x, d.y] = [1 - d.y, d.x]; d.turn = (d.turn + (d.flip ? 3 : 1)) % 4; paint(); }), item('flip', 'Flip', () => { Sound.play('ok'); d.x = 1 - d.x; d.flip = !d.flip; paint(); }))], () => [ctJpeg(view), { ...d }], 'zoom', room); paint();
  const l = layers.at(-1), again = l.facing; l.facing = () => { again(); paint(); };
}

function ctPlain(hsl) {
  hsl = [...(hsl || [ctHue(ctMe().id), 62, 42])]; const view = h('div', { className: 'cropbox ct-crop banner plain' });
  const paint = () => { const [a, b, c] = hsl, at = (x, y, z) => `hsl(${x} ${y}% ${z}%)`; view.style.background = fromHsl(hsl); [`linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map(x => at(x, 90, 55)).join()})`, `linear-gradient(90deg,${at(a, 0, c)},${at(a, 100, c)})`, `linear-gradient(90deg,#000,${at(a, b, 50)},#fff)`].forEach((t, i) => { const e = $(`#overlay [data-k="h${i}"] input`); if (e) e.style.background = t; }); };
  const slide = (i, name, max, by) => ctSlide('h' + i, name, max, 1, by, hsl[i], v => { hsl[i] = v; paint(); });
  ctFaceLayer('banner', 'Plain color banner', 'Use the sliders to pick a color.', view, () => [slide(0, 'Color', 359, 6), slide(1, 'Strength', 100, 4), slide(2, 'Brightness', 100, 4)], () => { const c = h('canvas', { width: 1350, height: 275 }), g = c.getContext('2d'); g.fillStyle = fromHsl(hsl); g.fillRect(0, 0, 1350, 275); return [ctJpeg(c), { color: fromHsl(hsl), hsl }, true]; }, 'h0'); paint();
  const l = layers.at(-1), again = l.facing; l.facing = () => { again(); paint(); };
}
