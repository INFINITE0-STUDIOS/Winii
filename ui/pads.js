// What each controller looks like, and its battery. Buttons are numbered the way browsers number them. Uses the helpers in app.js.
const svgNode = (t, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); e.append(...kids); return e; };
const PADBODY = {
  xbox: 'M150 72C200 60 362 60 412 72C478 80 500 130 520 210C536 276 526 312 492 312C452 312 436 262 396 262H166C126 262 110 312 70 312C36 312 26 276 42 210C62 130 84 80 150 72Z',
  ps: 'M140 78C180 66 215 70 230 74H332C347 70 382 66 422 78C482 92 500 140 518 214C532 274 524 312 494 312C460 312 440 264 408 256H154C122 264 102 312 68 312C38 312 30 274 44 214C62 140 80 92 140 78Z',
  pro: 'M150 66C220 52 342 52 412 66C472 74 494 116 512 196C530 272 516 310 486 310C452 310 436 268 400 258H162C126 268 110 310 76 310C46 310 32 272 50 196C68 116 90 74 150 66Z',
  snes: 'M140 90H422C480 90 522 132 522 186C522 240 480 282 424 282C384 282 356 262 342 244H220C206 262 178 282 138 282C82 282 40 240 40 186C40 132 82 90 140 90Z',
  bit: 'M140 78H422C484 78 524 118 524 178C524 246 486 296 440 296C404 296 392 270 366 270H196C170 270 158 296 122 296C76 296 38 246 38 178C38 118 78 78 140 78Z',
  n64: 'M150 82C190 70 240 84 281 84C322 84 372 70 412 82C480 92 512 130 520 200C526 262 512 306 488 306C458 306 452 250 420 214C392 214 340 206 324 214C318 270 306 322 281 322C256 322 244 270 238 214C222 206 170 214 142 214C110 250 104 306 74 306C50 306 36 262 42 200C50 130 82 92 150 82Z',
  genesis: 'M130 96C180 84 382 84 432 96C500 110 530 160 520 214C510 268 470 280 436 258C400 234 370 226 281 226C192 226 162 234 126 258C92 280 52 268 42 214C32 160 62 110 130 96Z',
  cube: 'M146 74C190 64 236 92 281 92C326 92 372 64 416 74C476 84 500 128 516 206C530 272 520 310 492 310C462 310 446 262 412 254C384 262 352 262 326 246H236C210 262 178 262 150 254C116 262 100 310 70 310C42 310 32 272 46 206C62 128 86 84 146 74Z',
  joy: 'M100 96H462V150C462 210 432 246 380 246H182C130 246 100 210 100 150Z',
  joyA: 'M120 60H190V300H120C76 300 52 270 52 226V134C52 90 76 60 120 60Z', joyB: 'M372 60H442C486 60 510 90 510 134V226C510 270 486 300 442 300H372Z', grip: 'M198 76H364V284H198Z',
  wii: 'M252 6H310C320 6 326 12 326 22V308C326 318 320 324 310 324H252C242 324 236 318 236 308V22C236 12 242 6 252 6Z',
  deck: 'M70 70H492C520 70 536 90 536 120V230C536 262 516 280 492 280H70C46 280 26 262 26 230V120C26 90 42 70 70 70Z', screen: 'M150 88H412V262H150Z',
  box: 'M70 60H492C510 60 520 70 520 88V272C520 290 510 300 492 300H70C52 300 42 290 42 272V88C42 70 52 60 70 60Z', panel: 'M206 74H356L370 168C376 204 392 232 398 254H164C170 232 186 204 192 168Z',
};
// Each button: label, x, y, then width and height, or just a radius for a round one, then its color
const padFace = (x, y, l, g = 30, r = 15, c = []) => ({ 0: [l[0], x, y + g, r, 0, c[0]], 1: [l[1], x + g, y, r, 0, c[1]], 2: [l[2], x - g, y, r, 0, c[2]], 3: [l[3], x, y - g, r, 0, c[3]] });
const padCross = (x, y, g = 24, r = 13) => ({ 12: ['↑', x, y - g, r], 13: ['↓', x, y + g, r], 14: ['←', x - g, y, r], 15: ['→', x + g, y, r] });
const padTop = (l = ['LB', 'RB', 'LT', 'RT'], y = 50) => ({ 4: [l[0], 150, y, 74, 20], 5: [l[1], 412, y, 74, 20], 6: [l[2], 150, y - 28, 60, 22], 7: [l[3], 412, y - 28, 60, 22] });
const ABXY = ['A', 'B', 'X', 'Y'], BAYX = ['B', 'A', 'Y', 'X'], SHAPES = ['✕', '○', '□', '△'], SONY = ['L1', 'R1', 'L2', 'R2'], NIN = ['L', 'R', 'ZL', 'ZR'], JOYBLUE = '#29b6e8aa', JOYRED = '#ff5a5aaa';
const twin = (labels, top, more) => ({ ...padFace(412, 138, labels), ...padCross(150, 138), ...padTop(top), 8: ['', 226, 100, 9], 9: ['', 336, 100, 9], 10: ['', 206, 214, 20], 11: ['', 356, 214, 20], 16: ['', 281, 214, 11], ...more });
const crossed = (labels, top, more) => ({ ...padFace(412, 138, labels), ...padCross(216, 214), ...padTop(top), 8: ['', 250, 138, 10], 9: ['', 312, 138, 10], 10: ['', 150, 138, 20], 11: ['', 346, 214, 20], 16: ['', 281, 98, 15], ...more });
const PADKINDS = {
  xbox: { name: 'Xbox Controller', d: ['xbox'], b: crossed(ABXY) },
  ps3: { name: 'DualShock 3', d: ['ps'], b: twin(SHAPES, SONY, { 8: ['', 246, 138, 18, 10], 9: ['', 316, 138, 18, 10], 16: ['', 281, 166, 11] }) },
  ps4: { name: 'DualShock 4', d: ['ps'], b: twin(SHAPES, SONY, { 8: ['', 190, 92, 8, 18], 9: ['', 372, 92, 8, 18], 17: ['', 281, 116, 150, 74] }) },
  ps5: { name: 'DualSense', d: ['ps', ['panel', '#0005']], b: twin(SHAPES, SONY, { 8: ['', 190, 92, 8, 18], 9: ['', 372, 92, 8, 18], 17: ['', 281, 116, 138, 74] }) },
  pro: { name: 'Switch Pro Controller', d: ['pro'], b: crossed(BAYX, NIN, { 8: ['', 232, 104, 9], 9: ['', 330, 104, 9], 16: ['', 306, 142, 10], 17: ['', 256, 142, 17, 17] }) },
  wiiu: { name: 'Wii U Pro Controller', d: ['pro'], b: { ...twin(BAYX, NIN), ...padFace(372, 212, BAYX, 26, 13), ...padCross(190, 212, 22, 12), 10: ['', 150, 128, 20], 11: ['', 412, 128, 20], 8: ['', 250, 170, 8], 9: ['', 312, 170, 8], 16: ['', 281, 170, 10] } },
  joyL: { name: 'Joy-Con (L)', d: [['joy', JOYBLUE]], b: { ...padFace(340, 166, ['←', '↓', '↑', '→'], 32), 4: ['SL', 200, 88, 60, 18], 5: ['SR', 362, 88, 60, 18], 10: ['', 206, 166, 20], 8: ['', 134, 130, 16, 7], 17: ['', 430, 166, 14, 14] } },
  joyR: { name: 'Joy-Con (R)', d: [['joy', JOYRED]], b: { ...padFace(362, 166, ['A', 'X', 'B', 'Y'], 32), 4: ['SL', 200, 88, 60, 18], 5: ['SR', 362, 88, 60, 18], 10: ['', 222, 166, 20], 9: ['', 436, 128, 8], 16: ['', 140, 166, 11] } },
  joys: { name: 'Joy-Cons', d: ['grip', ['joyA', JOYBLUE], ['joyB', JOYRED]], b: { ...padFace(441, 134, BAYX, 26, 13), ...padCross(121, 222, 24, 12), 4: ['L', 121, 46, 74, 20], 5: ['R', 441, 46, 74, 20], 6: ['ZL', 121, 18, 60, 22], 7: ['ZR', 441, 18, 60, 22], 8: ['', 172, 82, 16, 6], 9: ['', 390, 82, 7], 10: ['', 121, 134, 20], 11: ['', 441, 222, 20], 16: ['', 406, 276, 9], 17: ['', 156, 276, 14, 14] } },
  wii: { name: 'Wii Remote', d: ['wii'], b: { 0: ['A', 281, 112, 17], 1: ['B', 346, 112, 30, 34], 2: ['1', 281, 228, 13], 3: ['2', 281, 264, 13], ...padCross(281, 56, 19, 10), 8: ['−', 255, 164, 9], 9: ['+', 307, 164, 9], 16: ['', 281, 164, 9] } },
  snes: { name: 'SNES-style Controller', d: ['snes'], b: { ...padFace(424, 186, BAYX, 34, 18, ['#ffd23f99', '#ff5a5a99', '#3fcf8e99', '#4f8dff99']), ...padCross(138, 186, 28, 15), 4: ['L', 150, 74, 100, 20], 5: ['R', 412, 74, 100, 20], 8: ['', 252, 190, 34, 12], 9: ['', 310, 190, 34, 12] } },
  bit: { name: '8BitDo Controller', d: ['bit'], b: twin(BAYX, ['L', 'R', 'L2', 'R2'], { 8: ['', 246, 138, 20, 10], 9: ['', 316, 138, 20, 10], 16: ['', 281, 168, 10] }) },
  n64: { name: 'Nintendo 64 Controller', d: ['n64'], b: { 0: ['A', 372, 178, 16, 0, '#4f8dff99'], 1: ['B', 340, 146, 16, 0, '#3fcf8e99'], 4: ['L', 150, 60, 90, 20], 5: ['R', 412, 60, 90, 20], 6: ['Z', 281, 296, 13], ...padCross(130, 146, 24, 13), 9: ['', 281, 128, 11, 0, '#ff5a5a99'], 10: ['', 281, 206, 20], 2: ['', 410, 146, 11, 0, '#ffd23f99'], 3: ['', 436, 120, 11, 0, '#ffd23f99'] } },
  genesis: { name: 'Genesis-style Controller', d: ['genesis'], b: { ...padCross(134, 172, 28, 15), 0: ['A', 370, 200, 17], 1: ['B', 416, 184, 17], 5: ['C', 462, 168, 17], 2: ['X', 360, 154, 13], 3: ['Y', 402, 138, 13], 4: ['Z', 444, 122, 13], 9: ['', 281, 134, 40, 13] } },
  cube: { name: 'GameCube Controller', d: ['cube'], b: { 0: ['A', 416, 146, 25, 0, '#3fcf8e99'], 1: ['B', 372, 176, 13, 0, '#ff5a5a99'], 2: ['X', 460, 140, 18, 36], 3: ['Y', 406, 104, 40, 18], 6: ['L', 150, 48, 90, 20], 7: ['R', 412, 48, 90, 20], 5: ['Z', 420, 70, 74, 12, '#7a5cff99'], ...padCross(210, 218, 19, 10), 9: ['', 281, 146, 10], 10: ['', 150, 142, 20], 11: ['', 352, 218, 15, 0, '#ffd23f99'] } },
  steam: { name: 'Steam Controller', d: ['pro'], b: { ...crossed(ABXY), ...padFace(346, 214, ABXY, 24, 12), ...padCross(150, 136, 24, 11), 10: ['', 216, 214, 20], 11: ['', 412, 136, 28], 16: ['', 281, 138, 14], 8: ['', 240, 138, 9], 9: ['', 322, 138, 9] } },
  deck: { name: 'Steam Deck', d: ['deck', ['screen', '#0006']], b: { ...padFace(500, 116, ABXY, 15, 8), ...padCross(62, 116, 15, 8), 4: ['L1', 90, 56, 84, 18], 5: ['R1', 472, 56, 84, 18], 6: ['L2', 90, 30, 70, 20], 7: ['R2', 472, 30, 70, 20], 8: ['', 128, 86, 6], 9: ['', 434, 86, 6], 10: ['', 110, 150, 14], 11: ['', 452, 150, 14], 16: ['', 62, 256, 22, 9] } },
  stadia: { name: 'Stadia Controller', d: ['ps'], b: twin(ABXY, SONY) }, logi: { name: 'Logitech Gamepad', d: ['bit'], b: twin(ABXY) }, shield: { name: 'NVIDIA Shield Controller', d: ['ps'], b: twin(ABXY) }, luna: { name: 'Luna Controller', d: ['pro'], b: crossed(ABXY) },
  arcade: { name: 'Arcade stick', d: ['box'], b: { ...padCross(134, 184, 30, 14), 2: ['X', 252, 160, 21], 3: ['Y', 310, 146, 21], 5: ['RB', 368, 146, 21], 4: ['LB', 426, 160, 21], 0: ['A', 252, 222, 21], 1: ['B', 310, 208, 21], 7: ['RT', 368, 208, 21], 6: ['LT', 426, 222, 21], 8: ['', 430, 88, 9], 9: ['', 470, 88, 9], 16: ['', 390, 88, 9] } },
};
const PADIDS = {
  '057e': { 2006: 'joyL', 2067: 'joyL', 2007: 'joyR', 2066: 'joyR', '200e': 'joys', 2009: 'pro', 2069: 'pro', 2017: 'snes', 2019: 'n64', '201e': 'genesis', 2073: 'cube', '0337': 'cube', '0306': 'wii', '0330': 'wii' },
  '054c': { '0268': 'ps3', '05c4': 'ps4', '09cc': 'ps4', '0ba0': 'ps4', '0ce6': 'ps5', '0df2': 'ps5' }, '28de': { 1102: 'steam', 1142: 'steam', 1205: 'deck' }, '18d1': { 9400: 'stadia' }, '0955': { '*': 'shield' }, '1949': { '*': 'luna' }, '0079': { 1843: 'cube', 1844: 'cube', 1846: 'cube' }, '046d': { '*': 'logi' }, '045e': { '*': 'xbox' }, '2dc8': { '*': 'bit' },
};
/// Which drawing suits a controller. Its name decides first when the same number is used for several
function padKind(vendor, product, name = '') {
  if (/RVL-CNT-01-UC/i.test(name)) return 'wiiu'; if (/arcade|fight ?stick|fight ?pad stick/i.test(name)) return 'arcade'; if (vendor === '2dc8') { if (/64/.test(name)) return 'n64'; if (/\bM30/i.test(name)) return 'genesis'; if (/zero|micro|(sn|sf|n|f)30(?!.*pro)/i.test(name)) return 'snes'; }
  const known = PADIDS[vendor]; if (known?.[product] || known?.['*']) return known[product] || known['*'];
  return [[/joy-?con.*\(?L\)?$/i, 'joyL'], [/joy-?con.*\(?R\)?$/i, 'joyR'], [/gamecube/i, 'cube'], [/dualsense/i, 'ps5'], [/dualshock 4/i, 'ps4'], [/playstation|dualshock/i, 'ps3'], [/n64|nintendo 64/i, 'n64'], [/snes|super nintendo/i, 'snes'], [/genesis|mega ?drive/i, 'genesis'], [/steam deck/i, 'deck'], [/steam controller/i, 'steam'], [/8bitdo/i, 'bit'], [/stadia/i, 'stadia'], [/switch/i, 'pro'], [/logitech|f[357]10/i, 'logi']].find(([r]) => r.test(name))?.[1] || 'xbox';
}

// What Windows says is connected: every controller's true make, the batteries of Xbox-style ones by slot, and Wii Remotes
let RAWPADS = { all: [], slots: [], wii: [] };
const padIds = id => { const m = /vendor:\s*([0-9a-f]{4}).*?product:\s*([0-9a-f]{4})/i.exec(id) || /^([0-9a-f]{4})-([0-9a-f]{4})/i.exec(id); return m ? [m[1].toLowerCase(), m[2].toLowerCase()] : null; };
/// Every controller with its drawing, name and battery
function padList() {
  const seen = [...navigator.getGamepads()].filter(Boolean).filter(p => { const i = padIds(p.id); return !(RAWPADS.wii.length && i?.[0] === '057e' && /^03[03][06]$/.test(i[1])); }), left = [...RAWPADS.all], take = f => { const i = left.findIndex(f); return i < 0 ? null : left.splice(i, 1)[0]; };
  const list = seen.map(p => { const i = padIds(p.id); return { p, i, raw: i && take(r => r.vendor === i[0] && r.product === i[1]) }; }), plain = list.filter(x => !x.i); // the browser calls every Xbox-style one the same thing, so those are matched up by what's left
  plain.forEach((x, n) => { if (left.length === plain.length - n) x.raw = left.shift(); x.slot = RAWPADS.slots.length === plain.length ? RAWPADS.slots[n] : null; });
  return [...list.map(({ p, i, raw, slot }) => {
    const [v, d] = i || (raw ? [raw.vendor, raw.product] : ['', '']), said = p.id.replace(/\s*\((?:STANDARD|Vendor|XInput).*$/i, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, ''), kind = padKind(v, d, `${said} ${raw?.name || ''}`.trim()), power = slot && slot.kind !== 'unknown' ? slot : raw && raw.kind !== 'unknown' ? raw : slot || raw;
    return { p, key: p.index, kind, power, name: PADIDS[v]?.[d] ? PADKINDS[kind].name : (i ? said : raw?.name) || said || PADKINDS[kind].name };
  }), ...RAWPADS.wii.map((w, n) => { const kind = padKind('057e', '0306', w.name); return { p: null, key: 'w' + n, kind, power: w, name: PADKINDS[kind].name }; })];
}
function batteryIcon(kind, level) {
  const s = svgNode('svg', { viewBox: '0 0 48 26', class: `batt ${kind === 'battery' ? 'l' + level : kind}`, 'aria-hidden': 'true' }, svgNode('rect', { x: 2, y: 3, width: 38, height: 20, rx: 6, class: 'bcase' }), svgNode('rect', { x: 42, y: 9, width: 4, height: 8, rx: 2, class: 'bfill' }));
  if (kind === 'wired') s.append(svgNode('path', { d: 'M23 5L13 14.5H20L18 21L29 11.5H22Z', class: 'bfill' })); else if (kind === 'battery') s.append(svgNode('rect', { x: 6, y: 7, width: [5, 10, 20, 30][level] ?? 30, height: 12, rx: 3, class: 'bfill' })); return s;
}
function padPicture(kind, key) {
  const k = PADKINDS[kind], s = svgNode('svg', { viewBox: kind === 'joyL' || kind === 'joyR' ? '60 30 442 270' : '0 0 562 330', class: 'padpic', 'data-pad': key, 'data-kind': kind, 'aria-hidden': 'true' });
  for (const d of k.d) s.append(svgNode('path', { class: 'pbody', d: PADBODY[Array.isArray(d) ? d[0] : d], style: Array.isArray(d) ? `--c:${d[1]}` : null }));
  for (const n in k.b) {
    const [label, x, y, w, t, c] = k.b[n], g = svgNode('g', { 'data-b': n, class: 'pbtn', style: c ? `--c:${c}` : null }); if (n === '10' || n === '11') g.append(svgNode('circle', { cx: x, cy: y, r: w * 1.55, class: 'pwell' }), svgNode('circle', { cx: x, cy: y, r: w, class: 'pstick' }));
    else g.append(t ? svgNode('rect', { x: x - w / 2, y: y - t / 2, width: w, height: t, rx: Math.min(9, t / 2) }) : svgNode('circle', { cx: x, cy: y, r: w }));
    if (label) { const tx = svgNode('text', { x, y: y + (w < 12 && !t ? 4 : 5), style: w < 12 && !t ? 'font-size:11px' : null }); tx.textContent = label; g.append(tx); } s.append(g);
  }
  return s;
}
/// The top bar only says that a controller is connected
function showPads() { const n = padList().length; $('#pad').textContent = n > 1 ? `${n} Controllers Connected` : n ? 'Controller Connected' : ''; }
function gamepadsMessage(m) { RAWPADS = m; if (ROLE === 'main') showPads(); const l = layers.at(-1); if (l?.padtest) { l.answered = true; const now = JSON.stringify([m.all, m.slots, m.wii]); if (l.drawn !== now) { l.drawn = now; l.count = padCount(); drawLayer(); } } }
const padCount = () => [...navigator.getGamepads()].filter(Boolean).length;

// ---------- the controllers page ----------
let padOut = 0;
function openGamepads() {
  padOut = 0; send('gamepads'); send('wiiListen', { on: true });
  push(() => { const l = padList(); return h('section', { className: 'panel gpads' }, h('div', { className: 'scroll' }, h('h2', {}, 'Controllers'), h('p', { className: 'note' }, l.length ? 'Press anything to test it. Hold B for a second to go back.' : 'No controller is connected. If one is, press any button on it.'),
    h('div', { className: 'gpadlist' }, l.map(x => h('div', { className: 'gpad' }, h('h3', {}, x.name), h('p', { className: 'pbat' }, x.power && x.power.kind !== 'unknown' ? batteryIcon(x.power.kind, x.power.level) : null, x.power?.words || (layers.at(-1)?.answered ? 'Battery not reported' : '')), padPicture(x.kind, x.key)))),
    h('div', { className: 'row' }, item('gback', 'Back', back, 'go')))); }, 'gback');
  Object.assign(layers.at(-1), { padtest: true, count: padCount(), asked: performance.now(), close: () => send('wiiListen', { on: false }) });
}
// A Wii Remote's buttons come from Windows instead of the browser: which bit each one is
const WIIBITS = { 0: 0x800, 1: 0x400, 2: 0x200, 3: 0x100, 12: 8, 13: 4, 14: 1, 15: 2, 8: 0x1000, 9: 0x10, 16: 0x8000 };
function wiiMessage(m) { if (!layers.at(-1)?.padtest) return; for (const n in WIIBITS) document.querySelector(`.padpic[data-pad="w${m.index}"] [data-b="${n}"]`)?.classList.toggle('down', !!(m.down & WIIBITS[n])); if (m.down && active) stirred(); }
// While that page is open, buttons light up instead of moving around Winii
function padTest(pads, now) {
  const l = layers.at(-1); if (pads.length !== l.count) { l.count = pads.length; send('gamepads'); drawLayer(); } if (now - l.asked > 30000) { l.asked = now; send('gamepads'); }
  let any = false, out = false;
  for (const p of pads) {
    const pic = document.querySelector(`.padpic[data-pad="${p.index}"]`); if (!pic) continue;
    p.buttons.forEach((b, i) => { const g = pic.querySelector(`[data-b="${i}"]`); if (!g) return; g.classList.toggle('down', b.pressed || b.value > .1); if (i === 6 || i === 7) g.style.setProperty('--deep', b.value); any ||= b.pressed; });
    for (const [n, x, y] of [[10, 0, 1], [11, 2, 3]]) { const k = pic.querySelector(`[data-b="${n}"] .pstick`), ax = p.axes[x] || 0, ay = p.axes[y] || 0; if (k) k.style.transform = `translate(${ax * 15}px,${ay * 15}px)`; any ||= Math.hypot(ax, ay) > .3; }
    out ||= p.buttons[1]?.pressed;
  }
  if (any && active) { stirred(); useDevice('pad'); } padOut = out && active ? padOut || now : 0;
  if (padOut && now - padOut > 1000) { padOut = 0; for (const a of PAD) if (a) held[a] = Infinity; Sound.play('back'); back(); } // whatever is still held doesn't also press something
}
