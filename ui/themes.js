// Themes the user makes. They choose six colors; everything else is worked out from those so text always stays readable.
const PARTS = [['sky', 'Sky', '--sky2'], ['water', 'Water', '--sea2'], ['panel', 'Panels', '--panel'], ['button', 'Buttons', '--accent'], ['line1', 'Outline 1', '--g1'], ['line2', 'Outline 2', '--g2']];
const myThemes = () => Array.isArray(S.settings.themes) ? S.settings.themes : [];
const isHex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const goodTheme = t => !!t && typeof t.name === 'string' && !!t.name.trim() && !!t.colors && PARTS.every(([k]) => isHex(t.colors[k]));

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex = v => '#' + v.map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
const blend = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
const light = c => { const [r, g, b] = rgb(c).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
// Text for a background: a tinted dark or near-white if it reads well, otherwise plain black or white
function textOn(bg) {
  const best = l => l.sort((a, b) => contrast(b, bg) - contrast(a, bg))[0], tinted = best([blend(bg, '#000000', .78), blend(bg, '#ffffff', .94)]);
  return contrast(tinted, bg) >= 6 ? tinted : best(['#000000', '#ffffff']);
}
// Shades a panel toward black or white, but only as far as text on it stays readable
function shade(panel, to, most, ink) { for (let k = most; k > .01; k -= .02) { const c = blend(panel, to, k); if (contrast(c, ink) >= 4.5) return c; } return panel; }
// The button icons have dark letters, so very dark outline colors are lightened for them
function lift(c) { for (let k = 0; k < 1; k += .04) { const t = blend(c, '#ffffff', k); if (contrast(t, '#0a1822') >= 4.5) return t; } return '#ffffff'; }
// How strong the white sheen on glass can be before light text on it gets hard to read
function sheen(panel, ink) { for (let k = .17; k > 0; k -= .01) if (contrast(blend(panel, '#ffffff', k), ink) >= 4.5) return +k.toFixed(2); return 0; }
// On light panels the glass is tinted with the first outline color, again only as far as text allows
function tintFor(c, ink) { for (let k = .3; k > 0; k -= .02) if (contrast(blend(c.panel, c.line1, k), ink) >= 4.5) return k; return 0; }
// What shows through a menu, at its darkest and lightest once blurred and dimmed, plus the water behind the game area
const behind = c => ['#101010', '#8c8c8c', c.water];
function seeThrough(c, ink) { for (let k = light(ink) > .5 ? .74 : .8; k < 1; k += .02) if (behind(c).every(b => contrast(blend(b, c.panel, k), ink) >= 4.5)) return k; return 1; }
function themeVars(c) {
  const ink = textOn(c.panel), dark = light(ink) > .5, nightSky = light(c.sky) < .2, deep = light(c.water) < .2;
  const shell1 = shade(c.panel, '#ffffff', dark ? .1 : .5, ink), shell2 = shade(c.panel, '#000000', dark ? .2 : .1, ink), glass = dark ? sheen(c.panel, ink) : .72, hue = dark ? 0 : tintFor(c, ink), all = [c.panel, shell1, shell2, dark ? blend(c.panel, '#ffffff', glass) : blend(c.panel, c.line1, hue)], see = seeThrough(c, ink);
  all.push(...behind(c).map(b => blend(b, c.panel, see)));
  let soft = ink; for (let k = .32; k > .01; k -= .03) { const t = blend(ink, c.panel, k); if (all.every(b => contrast(t, b) >= 4.5)) { soft = t; break; } }
  return { '--sky1': nightSky ? blend(c.sky, '#000000', .45) : blend(c.sky, '#ffffff', .7), '--sky2': c.sky, '--sea1': blend(c.water, '#ffffff', deep ? .18 : .65), '--sea2': c.water, '--shell1': shell1, '--shell2': shell2, '--panel': c.panel,
    '--ink': ink, '--soft': soft, '--slot': ink + '1a', '--accent': c.button, '--accent-ink': textOn(c.button), '--g1': c.line1, '--g2': c.line2, '--over': textOn(c.sky), '--dim': dark ? '#0007' : '#0b20284d', '--see': Math.round(see * 100) + '%', '--glass': glass, '--glass2': dark ? glass * .3 : .12, '--tint': dark ? 'transparent' : c.line1 + Math.round(hue * 255).toString(16).padStart(2, '0'),
    ...(dark ? { '--rim': 'inset 0 0 0 .08rem rgb(255 255 255/.5),inset 0 .12rem .22rem rgb(255 255 255/.32),0 .3rem .8rem #0004' } : {}), '--k1': lift(c.line1), '--k2': lift(c.line2) };
}

let DRAFT = null; // the theme being made; the whole screen previews it
function applyTheme() {
  const want = S.settings.theme || 'lagoon', mine = DRAFT || myThemes().find(t => 'my:' + t.id === want && goodTheme(t));
  const name = mine ? 'custom' : want.startsWith('my:') ? 'lagoon' : want, css = mine ? `body[data-theme=custom]{${Object.entries(themeVars(mine.colors)).map(([k, v]) => k + ':' + v).join(';')}}` : '';
  const el = $('#mytheme'); if (document.body.dataset.theme === name && el.textContent === css) return;
  el.textContent = css; document.body.dataset.theme = name; Plaza.recolor();
}
function themeRow() {
  const now = S.settings.theme || 'lagoon', pick = (id, name, c) => item('t-' + id, [h('i', { className: 'swatch', style: 'background:' + c }), name], () => { Sound.play('ok'); setting('theme', id); }, now === id ? 'on' : '');
  const mine = myThemes().filter(goodTheme), cur = mine.find(t => 'my:' + t.id === now);
  return [h('div', { className: 'row' }, THEMES.map(([id, n, c]) => pick(id, n, c)), mine.map(t => pick('my:' + t.id, t.name, `linear-gradient(135deg,${t.colors.panel} 50%,${t.colors.button} 50%)`))),
    h('div', { className: 'row' }, item('tnew', 'Make a theme', () => openMaker(null)), item('timport', 'Import theme', () => send('importTheme')), cur ? item('tedit', `Edit ${cur.name}`, () => openMaker(cur)) : null, cur ? item('texport', `Export ${cur.name}`, () => exportTheme(cur)) : null)];
}
const exportTheme = t => send('exportTheme', { name: t.name, text: JSON.stringify({ winiiTheme: 1, name: t.name, colors: t.colors }, null, 2) });
function keepThemes(list, now) { S.settings.themes = list; S.settings.theme = now; setting('themes', list); setting('theme', now); } // set here first so nothing flashes
const saveTheme = t => keepThemes([...myThemes().filter(x => x.id !== t.id), t], 'my:' + t.id);
const newId = () => Math.random().toString(36).slice(2, 10);
function importTheme(text) {
  let t = null; try { t = JSON.parse(text); } catch { }
  if (!goodTheme(t)) return toast('That isn\'t a Winii theme file', true);
  const clean = { id: newId(), name: t.name.trim().slice(0, 30), colors: Object.fromEntries(PARTS.map(([k]) => [k, t.colors[k].toLowerCase()])) };
  saveTheme(clean); toast(`${clean.name} added`);
}

// ---------- the maker ----------
function toHsl(c) {
  const [r, g, b] = rgb(c).map(v => v / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, hue = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(hue * 60) % 360, Math.round(s * 100), Math.round(l * 100)];
}
function fromHsl([hue, s, l]) { s /= 100; l /= 100; const f = n => { const k = (n + hue / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return hex([f(0), f(8), f(4)].map(v => v * 255)); }
function openMaker(from) {
  const style = getComputedStyle(document.body), read = v => { const c = style.getPropertyValue(v).trim(); return isHex(c) ? c : hex(rgb('#' + [...c.slice(1)].map(x => x + x).join(''))); };
  DRAFT = from ? { ...from, colors: { ...from.colors } } : { id: newId(), name: '', colors: Object.fromEntries(PARTS.map(([k, , v]) => [k, read(v)])) };
  let part = 'sky', hsl = toHsl(DRAFT.colors.sky);
  const paint = () => { // refresh the sliders and swatches without redrawing, so dragging stays smooth
    applyTheme(); const [a, b, c] = hsl, at = (x, y, z) => `hsl(${x} ${y}% ${z}%)`;
    const tracks = [`linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map(x => at(x, 90, 55)).join()})`, `linear-gradient(90deg,${at(a, 0, c)},${at(a, 100, c)})`, `linear-gradient(90deg,#000,${at(a, b, 50)},#fff)`];
    document.querySelectorAll('.slide-row input').forEach((e, i) => { e.style.background = tracks[i]; e.value = hsl[i]; });
    PARTS.forEach(([k]) => { const e = $(`[data-k="p-${k}"] .swatch`); if (e) e.style.background = DRAFT.colors[k]; });
  };
  const change = (i, v) => { hsl[i] = +v; DRAFT.colors[part] = fromHsl(hsl); paint(); };
  const slider = (i, name, max, step) => h('label', { className: 'field slide-row' }, name, h('span', { className: 'item box', data: { f: '', k: 'h' + i, step } }, h('input', { type: 'range', min: 0, max, value: hsl[i], ariaLabel: name, oninput: e => change(i, e.target.value) })));
  const named = () => { const n = DRAFT.name.trim(); if (!n) toast('Give your theme a name first', true); return n; };
  push(() => h('section', { className: 'panel maker' }, h('div', { className: 'scroll' }, h('h2', {}, from ? `Edit ${from.name}` : 'Make a theme'),
    h('label', { className: 'field' }, 'Name', h('span', { className: 'item box', data: { f: '', k: 'name' } }, h('input', { value: DRAFT.name, maxLength: 30, spellcheck: false, placeholder: 'My theme', oninput: e => DRAFT.name = e.target.value }))),
    h('div', { className: 'row' }, PARTS.map(([k, n]) => item('p-' + k, [h('i', { className: 'swatch', style: 'background:' + DRAFT.colors[k] }), n], () => { part = k; hsl = toHsl(DRAFT.colors[k]); Sound.play('ok'); drawLayer(); paint(); }, part === k ? 'on' : ''))),
    slider(0, 'Color', 359, 6), slider(1, 'Strength', 100, 4), slider(2, 'Brightness', 100, 4),
    h('div', { className: 'row' }, item('save', 'Save', () => { if (!named()) return; const t = { ...DRAFT, name: DRAFT.name.trim() }; saveTheme(t); toast(`${t.name} saved`); back(); }, 'go'),
      item('exp', 'Export', () => { if (named()) exportTheme({ ...DRAFT, name: DRAFT.name.trim() }); }),
      from ? item('del', 'Delete', () => { keepThemes(myThemes().filter(x => x.id !== from.id), 'lagoon'); toast(`${from.name} deleted`); back(); }) : null))), 'p-sky');
  Object.assign(layers.at(-1), { maker: true, close: () => { DRAFT = null; applyTheme(); } });
  paint();
}
// Left and right on a controller move the slider that is picked
function nudge(dir) {
  const box = focused(), e = box?.querySelector('input[type=range]'); if (!e || (dir !== 'left' && dir !== 'right')) return false;
  e.value = +e.value + (dir === 'right' ? 1 : -1) * box.dataset.step; e.dispatchEvent(new Event('input')); return true;
}
